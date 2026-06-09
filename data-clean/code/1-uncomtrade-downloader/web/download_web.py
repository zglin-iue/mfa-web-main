#!/usr/bin/env python3
"""UN Comtrade Web Downloader with GUI Interface"""

import os
import sys
import json
import time
import shutil
import subprocess
import tempfile
import threading
import webbrowser
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from datetime import datetime
from typing import Dict, List, Set, Tuple, Optional

import pandas as pd
import flask
from flask import Flask, render_template, request, jsonify, send_file, redirect, url_for

# Add parent directory to path for imports
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from download_trade_data_bulk_parallel import (
    load_reference_data,
    process_year,
    OUTPUT_COLUMNS,
    ALIGNED_FLOW_CODES,
    ALIGNED_CUSTOMS_CODE,
    ALIGNED_MOT_CODE,
    DEFAULT_WORKERS,
    DEFAULT_CHUNK_SIZE,
    DEFAULT_YEAR_WORKERS,
    find_existing_cmd_codes,
    OUTPUT_DIR,
    PROJECT_ROOT,
)

WEB_DIR = os.path.dirname(os.path.abspath(__file__))
app = Flask(__name__, template_folder=os.path.join(WEB_DIR, 'templates'))
app.config['SECRET_KEY'] = 'comtrade-web-secret-key'
app.config['UPLOAD_FOLDER'] = tempfile.mkdtemp()

# Global state for download progress
download_progress = {
    'status': 'idle',
    'message': '等待开始',
    'current_year': 0,
    'total_years': 0,
    'files_processed': 0,
    'total_files': 0,
    'rows_processed': 0,
    'error': None,
    'output_dir': '',
    'active_years': [],
    'year_status': {}
}

# Global state for logs
download_logs = []
state_lock = threading.Lock()

# Global flag for stopping download (use Event for thread-safe cross-process signaling)
stop_download = threading.Event()

# Global state for detailed progress
detailed_progress = {
    'current_file': '',
    'total_files': 0,
    'completed_files': 0,
    'progress_percent': 0,
    'year': None
}

def resolve_download_output_dir(selected_path: str) -> str:
    raw_path = (selected_path or '').strip()
    if not raw_path:
        return OUTPUT_DIR

    normalized = os.path.abspath(os.path.expanduser(raw_path))
    parts = os.path.normpath(normalized).split(os.sep)
    last = parts[-1] if parts else ''
    prev = parts[-2] if len(parts) >= 2 else ''

    if last == 'sort_by_cmdCode' and prev == '1-download':
        return os.path.dirname(normalized)
    if last == '1-download' and prev == 'output':
        return normalized
    if last == 'output':
        return os.path.join(normalized, '1-download')
    return os.path.join(normalized, 'output', '1-download')


def parse_year_input(year_input: str) -> List[int]:
    """Parse year input string to list of years"""
    years = []
    parts = year_input.split(',')
    
    for part in parts:
        part = part.strip()
        if '-' in part:
            start, end = part.split('-')
            try:
                start_year = int(start.strip())
                end_year = int(end.strip())
                years.extend(range(start_year, end_year + 1))
            except ValueError:
                continue
        else:
            try:
                year = int(part)
                years.append(year)
            except ValueError:
                continue
    
    return sorted(list(set(years)))

def parse_cmd_code_input(cmd_input: str) -> Set[str]:
    """Parse cmdCode input string to set of codes"""
    cmd_codes = set()
    
    if not cmd_input:
        return cmd_codes
    
    codes = cmd_input.split(',')
    for code in codes:
        code = code.strip()
        if code:
            cmd_codes.add(code)
    
    return cmd_codes

def add_log(message: str) -> None:
    """Add log message to global logs list"""
    global download_logs
    timestamp = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    with state_lock:
        download_logs.append({'timestamp': timestamp, 'message': message})
        if len(download_logs) > 2000:
            download_logs = download_logs[-2000:]

def update_progress(current_file: str, completed: int, total: int, year: Optional[int] = None) -> None:
    """Update detailed progress information"""
    global detailed_progress
    with state_lock:
        detailed_progress['current_file'] = current_file
        detailed_progress['completed_files'] = completed
        detailed_progress['total_files'] = total
        detailed_progress['year'] = year
        if total > 0:
            detailed_progress['progress_percent'] = round((completed / total) * 100, 1)
        else:
            detailed_progress['progress_percent'] = 0

def update_year_status(year: int, phase: str, message: str) -> None:
    """Record a year-level status update for the web UI."""
    with state_lock:
        download_progress['year_status'][str(year)] = {
            'phase': phase,
            'message': message,
            'updated_at': datetime.now().strftime('%Y-%m-%d %H:%M:%S')
        }
        if download_progress.get('status') == 'running':
            download_progress['message'] = message
    add_log(message)

def download_worker(
    years: List[int],
    cmd_codes: Set[str],
    countries: Set[str],
    output_dir: str
) -> None:
    """Background worker for downloading trade data"""
    global download_progress
    global download_logs
    global stop_download
    
    try:
        with state_lock:
            download_progress['status'] = 'running'
            download_progress['message'] = '下载任务已启动'
            download_progress['total_years'] = len(years)
            download_progress['current_year'] = 0
            download_progress['files_processed'] = 0
            download_progress['total_files'] = 0
            download_progress['rows_processed'] = 0
            download_progress['error'] = None
            download_progress['active_years'] = []
            download_progress['year_status'] = {}
            detailed_progress.update({
                'current_file': '',
                'total_files': 0,
                'completed_files': 0,
                'progress_percent': 0,
                'year': None,
            })
            download_logs = []
            stop_download.clear()
        
        add_log(f'开始下载任务，共 {len(years)} 年数据')
        add_log(f'编码数量: {len(cmd_codes)}')
        if countries:
            add_log(f'国家筛选: {len(countries)} 个国家')
        add_log(f'输出目录: {output_dir}')
        
        # Create temporary cmdCode file
        cmd_file = os.path.join(app.config['UPLOAD_FOLDER'], 'cmd_codes.csv')
        add_log(f'创建临时编码文件: {cmd_file}')
        with open(cmd_file, 'w') as f:
            f.write('cmdCode\n')
            for code in cmd_codes:
                f.write(f'{code}\n')
        
        # Load reference data
        add_log('加载参考数据...')
        valid_iso3, iso_map, name_map, hs_set = load_reference_data(cmd_file)
        add_log(f'参考数据加载完成，有效国家数量: {len(valid_iso3)}')
        
        # Filter countries if specified
        if countries:
            valid_iso3 = valid_iso3.intersection(countries)
            add_log(f'应用国家筛选后，有效国家数量: {len(valid_iso3)}')
        
        # Process years in parallel
        total_rows = 0
        progress_lock = threading.Lock()
        active_years = set()
        
        def process_single_year(year: int) -> Tuple[int, int, int]:
            nonlocal total_rows
            if stop_download.is_set():
                return 0, 0, 0
            with progress_lock:
                active_years.add(year)
            update_year_status(year, 'started', f'{year} 年：开始处理')
            with state_lock:
                download_progress['active_years'] = sorted(active_years)
            try:
                ok, fail, rows = process_year(
                    year,
                    cache_dir=os.path.join(output_dir, 'bulk_cache_parallel'),
                    output_dir=output_dir,
                    valid_iso3=valid_iso3,
                    iso_map=iso_map,
                    name_map=name_map,
                    hs_set=hs_set,
                    skip_existing_download=True,
                    delete_gz_after_process=False,
                    workers=DEFAULT_WORKERS,
                    chunk_size=DEFAULT_CHUNK_SIZE,
                    progress_callback=lambda current_file, completed, total, y=year: update_progress(current_file, completed, total, y),
                    status_callback=update_year_status,
                    stop_event=stop_download
                )
                add_log(f'{year} 年处理完成: 成功 {ok} 个文件, 失败 {fail} 个文件, 共 {rows} 行数据')
                with progress_lock:
                    total_rows += rows
                return ok, fail, rows
            finally:
                with progress_lock:
                    active_years.discard(year)
                    active_snapshot = sorted(active_years)
                with state_lock:
                    download_progress['active_years'] = active_snapshot
        
        with ThreadPoolExecutor(max_workers=DEFAULT_YEAR_WORKERS) as year_executor:
            futures = {year_executor.submit(process_single_year, year): year for year in years}
            for fut in as_completed(futures):
                finished_year = futures[fut]
                if stop_download.is_set():
                    add_log('检测到停止信号，正在取消剩余任务...')
                    year_executor.shutdown(wait=False, cancel_futures=True)
                    with state_lock:
                        download_progress['status'] = 'stopped'
                        download_progress['message'] = '下载已停止'
                    break
                try:
                    fut.result()
                except Exception as exc:
                    add_log(f'{finished_year} 年处理失败: {exc}')
                    with state_lock:
                        download_progress['status'] = 'error'
                        download_progress['message'] = f'{finished_year} 年处理失败'
                        download_progress['error'] = str(exc)
                    year_executor.shutdown(wait=False, cancel_futures=True)
                    raise

                with progress_lock:
                    active_snapshot = sorted(active_years)
                with state_lock:
                    download_progress['files_processed'] += 1
                    download_progress['rows_processed'] = total_rows
                    download_progress['active_years'] = active_snapshot
                    if active_years:
                        download_progress['message'] = f'并行处理中: {active_snapshot}'
                    else:
                        download_progress['message'] = '所有年份任务已完成，正在收尾'
        
        if not stop_download.is_set():
            # ── 步骤1：验证下载输出 ──
            csv_files = [
                f for f in os.listdir(output_dir)
                if f.endswith('.csv') and not f.startswith('._')
                and f != 'all_years_data.csv'
            ]
            if not csv_files:
                add_log('警告：输出目录中没有找到下载的 CSV 文件')
            else:
                add_log(f'下载验证通过：输出目录中有 {len(csv_files)} 个 CSV 文件')

                # ── 步骤2：执行重组脚本，按 cmdCode 转换 ──
                reorganize_script = os.path.join(
                    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                    'reorganize_by_cmdCode.py'
                )
                output_subdir = os.path.join(output_dir, 'sort_by_cmdCode')

                if not os.path.exists(reorganize_script):
                    add_log(f'警告：重组脚本不存在: {reorganize_script}，跳过重组步骤')
                else:
                    add_log('开始按 cmdCode 重组数据...')
                    try:
                        result = subprocess.run(
                            [
                                sys.executable, str(reorganize_script),
                                '--input', str(output_dir),
                                '--output', str(output_subdir),
                            ],
                            check=True,
                            capture_output=True,
                            text=True,
                            timeout=3600,
                        )
                        stdout_msg = result.stdout.strip() if result.stdout else ''
                        if stdout_msg:
                            add_log(f'重组输出: {stdout_msg[-500:]}')
                        add_log('按 cmdCode 重组数据完成')
                    except subprocess.CalledProcessError as e:
                        stderr_msg = e.stderr.strip() if e.stderr else str(e)
                        add_log(f'重组脚本执行失败 (exit code {e.returncode}): {stderr_msg[:500]}')
                    except subprocess.TimeoutExpired:
                        add_log('重组脚本执行超时（超过3600秒）')
                    except FileNotFoundError as e:
                        add_log(f'无法启动重组脚本: {e}')
                    except Exception as e:
                        add_log(f'重组过程出错: {e}')
                    else:
                        # ── 步骤3：验证重组输出，然后删除原始年份 CSV ──
                        if os.path.isdir(output_subdir):
                            cmd_files = [f for f in os.listdir(output_subdir)
                                         if f.endswith('.csv') and not f.startswith('._')]
                            if cmd_files:
                                add_log(f'重组验证通过：生成 {len(cmd_files)} 个 cmdCode 文件')
                                # 删除原始年份 CSV 文件
                                deleted_count = 0
                                for f in csv_files:
                                    fp = os.path.join(output_dir, f)
                                    try:
                                        os.remove(fp)
                                        deleted_count += 1
                                    except PermissionError:
                                        add_log(f'删除文件失败（权限不足）: {f}')
                                    except OSError as e:
                                        add_log(f'删除文件失败: {f} - {e}')
                                add_log(f'已删除 {deleted_count} 个原始年份 CSV 文件')
                            else:
                                add_log('重组验证失败：输出目录中没有生成 CSV 文件，保留原始文件')
                        else:
                            add_log('重组验证失败：输出目录不存在，保留原始文件')

            with state_lock:
                download_progress['status'] = 'completed'
                download_progress['message'] = '下载并重组完成'
                download_progress['rows_processed'] = total_rows
                download_progress['active_years'] = []
            add_log('========== 下载完成 ==========')
            add_log(f'总处理行数: {total_rows}')
        
    except Exception as e:
        with state_lock:
            download_progress['status'] = 'error'
            download_progress['message'] = '下载出错'
            download_progress['error'] = str(e)
        add_log(f'错误: {str(e)}')
        import traceback
        traceback.print_exc()
    finally:
        # Clean up temporary files
        if os.path.exists(cmd_file):
            os.remove(cmd_file)

@app.route('/')
def index():
    """Main page"""
    return render_template('index.html', default_output_dir=OUTPUT_DIR)

@app.route('/upload', methods=['POST'])
def upload_file():
    """Handle CSV file upload for cmdCodes"""
    if 'file' not in request.files:
        return jsonify({'error': 'No file part'})
    
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'No selected file'})
    
    if not file.filename.endswith('.csv'):
        return jsonify({'error': '请上传 CSV 格式文件'})
    
    try:
        df = pd.read_csv(file)
        
        cmd_col = None
        candidate_cols = ['cmdCode', 'CmdCode', 'cmdcode', 'CMD_CODE', 'cmd_code',
                          'commodityCode', 'CommodityCode', 'HS', 'hs', 'HS6', 'hs6',
                          'productCode', 'ProductCode']
        for col in candidate_cols:
            if col in df.columns:
                cmd_col = col
                break
        
        if not cmd_col:
            for col in df.columns:
                col_lower = col.lower().strip()
                if 'cmd' in col_lower or 'code' in col_lower or 'hs' in col_lower:
                    cmd_col = col
                    break
        
        if not cmd_col and len(df.columns) == 1:
            cmd_col = df.columns[0]
        
        if not cmd_col:
            return jsonify({
                'error': f'CSV 列名不匹配。当前列名: {list(df.columns)}。'
                         f'请确保有一列名为 cmdCode，或包含 code/hs 关键词的列'
            })
        
        cmd_codes = df[cmd_col].dropna().astype(str).str.strip().unique().tolist()
        cmd_codes = [c for c in cmd_codes if c and c.lower() != 'nan']
        
        if not cmd_codes:
            return jsonify({'error': 'CSV 文件中未找到有效的编码数据'})
        
        return jsonify({'cmd_codes': cmd_codes})
    except Exception as e:
        return jsonify({'error': f'CSV 处理失败: {str(e)}'})

@app.route('/upload_country', methods=['POST'])
def upload_country():
    """Handle CSV file upload for countries"""
    if 'file' not in request.files:
        return jsonify({'error': 'No file part'})
    
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'No selected file'})
    
    if file and file.filename.endswith('.csv'):
        try:
            df = pd.read_csv(file)
            # Check for common country column names
            country_columns = ['country', 'Country', 'iso', 'ISO', 'iso3', 'ISO3', 'reporterISO', 'ReporterISO']
            country_col = None
            for col in country_columns:
                if col in df.columns:
                    country_col = col
                    break
            
            if not country_col:
                return jsonify({'error': 'CSV file must contain country code column (e.g., country, ISO, iso3)'})
            
            countries = df[country_col].dropna().astype(str).str.strip().unique().tolist()
            countries = [c for c in countries if c]
            return jsonify({'countries': countries})
        except Exception as e:
            return jsonify({'error': f'Error processing CSV: {str(e)}'})
    
    return jsonify({'error': 'Invalid file format. Please upload CSV file.'})

@app.route('/check_duplicates', methods=['POST'])
def check_duplicates():
    """Check for duplicate cmdCodes against an existing download directory"""
    cmd_input = request.form.get('cmd_codes', '')
    existing_dir = request.form.get('existing_dir', '')
    
    if not cmd_input:
        return jsonify({
            'duplicate_codes': [],
            'total_input': 0,
            'unique_codes': 0,
            'existing_dir': existing_dir
        })
    
    if not existing_dir:
        return jsonify({
            'duplicate_codes': [],
            'total_input': len(parse_cmd_code_input(cmd_input)),
            'unique_codes': len(parse_cmd_code_input(cmd_input)),
            'existing_dir': ''
        })
    
    cmd_codes = parse_cmd_code_input(cmd_input)
    existing_codes = find_existing_cmd_codes(existing_dir)
    duplicate_codes = sorted(list(cmd_codes & existing_codes))
    
    return jsonify({
        'duplicate_codes': duplicate_codes,
        'total_input': len(cmd_codes),
        'unique_codes': len(cmd_codes) - len(duplicate_codes),
        'existing_dir': existing_dir
    })

@app.route('/start_download', methods=['POST'])
def start_download():
    """Start download process"""
    global download_progress, download_logs, detailed_progress
    with state_lock:
        if download_progress.get('status') == 'running':
            return jsonify({'error': '已有下载任务正在运行，请先停止或等待完成'})
    
    # Reset progress
    with state_lock:
        download_progress = {
            'status': 'idle',
            'message': '等待开始',
            'current_year': 0,
            'total_years': 0,
            'files_processed': 0,
            'total_files': 0,
            'rows_processed': 0,
            'error': None,
            'output_dir': '',
            'active_years': [],
            'year_status': {}
        }
        detailed_progress = {
            'current_file': '',
            'total_files': 0,
            'completed_files': 0,
            'progress_percent': 0,
            'year': None
        }
        download_logs = []
    
    # Get form data
    year_input = request.form.get('year_range', '')
    cmd_input = request.form.get('cmd_codes', '')
    country_input = request.form.get('countries', '')
    output_dir = request.form.get('output_dir', '')
    
    # Parse inputs
    years = parse_year_input(year_input)
    if not years:
        return jsonify({'error': 'Invalid year input'})
    
    cmd_codes = parse_cmd_code_input(cmd_input)
    if not cmd_codes:
        return jsonify({'error': 'Please provide at least one cmdCode'})
    
    countries = set()
    if country_input:
        countries = set([c.strip() for c in country_input.split(',') if c.strip()])
    
    # Create output directory if not exists
    output_dir = resolve_download_output_dir(output_dir)
    
    os.makedirs(output_dir, exist_ok=True)
    with state_lock:
        download_progress['output_dir'] = output_dir
        download_progress['status'] = 'running'
        download_progress['message'] = '正在启动后台下载线程'
    
    # Start download in background thread
    thread = threading.Thread(target=download_worker,
                             args=(years, cmd_codes, countries, output_dir))
    thread.daemon = True
    thread.start()
    
    return jsonify({'status': 'started', 'output_dir': output_dir})

@app.route('/progress')
def progress():
    """Return download progress"""
    with state_lock:
        return jsonify(dict(download_progress))

@app.route('/logs')
def logs():
    """Return download logs"""
    global download_logs
    with state_lock:
        return jsonify(list(download_logs))

@app.route('/stop_download', methods=['POST'])
def stop_download_route():
    """Stop the download process"""
    global stop_download
    stop_download.set()
    with state_lock:
        if download_progress.get('status') == 'running':
            download_progress['message'] = '正在停止，等待当前文件处理结束'
    add_log('收到停止下载请求')
    return jsonify({'status': 'stopping'})

@app.route('/detailed_progress')
def detailed_progress_route():
    """Return detailed download progress"""
    global detailed_progress
    with state_lock:
        return jsonify(dict(detailed_progress))

@app.errorhandler(404)
def download_complete():
    """Download complete page"""
    return render_template('complete.html')

@app.errorhandler(404)
def not_found(error):
    return render_template('error.html', error='Page not found'), 404

@app.errorhandler(500)
def internal_error(error):
    return render_template('error.html', error='Internal server error'), 500

if __name__ == '__main__':
    # Create templates directory if not exists
    template_dir = os.path.join(os.path.dirname(__file__), 'templates')
    os.makedirs(template_dir, exist_ok=True)
    
    # Create index.html template
    index_html = '''
<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>UN Comtrade 数据下载器</title>
    <style>
        body {
            font-family: Arial, sans-serif;
            max-width: 800px;
            margin: 0 auto;
            padding: 20px;
            background-color: #f5f5f5;
        }
        .container {
            background-color: white;
            padding: 30px;
            border-radius: 8px;
            box-shadow: 0 2px 10px rgba(0,0,0,0.1);
        }
        h1 {
            color: #2c3e50;
            border-bottom: 2px solid #3498db;
            padding-bottom: 10px;
        }
        .form-group {
            margin-bottom: 20px;
        }
        label {
            display: block;
            margin-bottom: 5px;
            font-weight: bold;
            color: #34495e;
        }
        input[type="text"], textarea, select {
            width: 100%;
            padding: 10px;
            border: 1px solid #ddd;
            border-radius: 4px;
            font-size: 16px;
        }
        textarea {
            height: 150px;
            resize: vertical;
        }
        .help-text {
            color: #7f8c8d;
            font-size: 14px;
            margin-top: 5px;
        }
        .btn {
            background-color: #3498db;
            color: white;
            padding: 12px 20px;
            border: none;
            border-radius: 4px;
            font-size: 16px;
            cursor: pointer;
            margin-right: 10px;
        }
        .btn:hover {
            background-color: #2980b9;
        }
        .btn-stop {
            background-color: #e74c3c;
        }
        .btn-stop:hover {
            background-color: #c0392b;
        }
        .progress-container {
            margin-top: 20px;
            display: none;
        }
        .progress-bar {
            width: 100%;
            height: 20px;
            background-color: #ecf0f1;
            border-radius: 10px;
            overflow: hidden;
        }
        .progress-fill {
            height: 100%;
            background-color: #27ae60;
            width: 0%;
            transition: width 0.3s ease;
        }
        .status-message {
            margin-top: 10px;
            font-weight: bold;
            color: #2c3e50;
        }
        .upload-section {
            margin-top: 15px;
            padding: 15px;
            background-color: #f8f9fa;
            border-radius: 4px;
        }
        .log-container {
            margin-top: 20px;
            display: none;
            border: 1px solid #ddd;
            border-radius: 4px;
            overflow: hidden;
        }
        .log-header {
            background-color: #2c3e50;
            color: white;
            padding: 10px 15px;
            font-weight: bold;
        }
        .log-content {
            height: 300px;
            overflow-y: auto;
            padding: 10px;
            background-color: #1a1a1a;
            font-family: 'Courier New', monospace;
            font-size: 14px;
            line-height: 1.5;
        }
        .log-entry {
            color: #ecf0f1;
            margin-bottom: 2px;
        }
        .log-timestamp {
            color: #7f8c8d;
            margin-right: 10px;
        }
        .detailed-progress {
            margin-top: 10px;
            padding: 10px;
            background-color: #f8f9fa;
            border-radius: 4px;
            font-size: 14px;
        }
        .detailed-progress-bar {
            width: 100%;
            height: 15px;
            background-color: #e9ecef;
            border-radius: 8px;
            overflow: hidden;
            margin-top: 5px;
        }
        .detailed-progress-fill {
            height: 100%;
            background-color: #3498db;
            width: 0%;
            transition: width 0.3s ease;
        }
        .duplicate-section {
            margin-top: 20px;
            padding: 20px;
            background-color: #fff8e1;
            border: 2px solid #f39c12;
            border-radius: 8px;
            display: none;
        }
        .duplicate-header {
            font-size: 16px;
            font-weight: bold;
            color: #e67e22;
            margin-bottom: 10px;
        }
        .duplicate-info {
            color: #555;
            font-size: 14px;
            margin-bottom: 10px;
        }
        .duplicate-list {
            max-height: 200px;
            overflow-y: auto;
            background-color: #fff;
            border: 1px solid #ddd;
            border-radius: 4px;
            padding: 10px;
            margin-bottom: 15px;
            font-family: 'Courier New', monospace;
            font-size: 13px;
            line-height: 1.6;
            color: #c0392b;
        }
        .duplicate-actions {
            display: flex;
            gap: 10px;
        }
        .btn-confirm {
            background-color: #27ae60;
        }
        .btn-confirm:hover {
            background-color: #219a52;
        }
    </style>
</head>
<body>
    <div class="container">
        <h1>UN Comtrade 数据下载器</h1>
        
        <form id="downloadForm">
            <div class="form-group">
                <label for="year_range">年份范围</label>
                <input type="text" id="year_range" name="year_range" placeholder="例如：2001,2005-2010" required>
                <div class="help-text">支持格式：单一年份（2023）或范围（2001-2005），多值用逗号分隔</div>
            </div>
            
            <div class="form-group">
                <label for="cmd_codes">编码数据</label>
                <textarea id="cmd_codes" name="cmd_codes" placeholder="请输入编码数据（例如：391510,391520,391530）"></textarea>
                <div class="upload-section">
                    <label>或上传 CSV 文件：</label>
                    <input type="file" id="cmd_file" accept=".csv">
                    <button type="button" id="uploadBtn" class="btn">上传</button>
                </div>
                <div class="help-text">请输入编码或上传 CSV 文件，二选一即可</div>
            </div>
            
            <div class="form-group">
                <label for="countries">国家代码（可选）</label>
                <input type="text" id="countries" name="countries" placeholder="例如：CHN,USA,JPN">
                <div class="upload-section">
                    <label>或上传 CSV 文件：</label>
                    <input type="file" id="country_file" accept=".csv">
                    <button type="button" id="uploadCountryBtn" class="btn">上传</button>
                </div>
                <div class="help-text">使用 UN Comtrade 官方 ISO 代码，多个用逗号分隔</div>
            </div>
            
            <div class="form-group">
                <label for="output_dir">输出目录（可选）</label>
                <input type="text" id="output_dir" name="output_dir" placeholder="../output/1-download">
            </div>
            
            <div class="form-group">
                <label for="existing_dir">已下载目录（去重用，可选）</label>
                <input type="text" id="existing_dir" name="existing_dir" placeholder="留空则跳过去重检查">
                <div class="help-text">可输入包含 cmdCode.csv 文件的目录（如 sort_by_cmdCode），或其上级目录（系统自动查找 sort_by_cmdCode 子目录）</div>
            </div>
            
            <button type="submit" class="btn">开始下载</button>
            <button type="button" class="btn btn-stop" id="stopBtn" style="display: none;">停止下载</button>
        </form>
        
        <div class="duplicate-section" id="duplicateSection">
            <div class="duplicate-header">⚠️ 检测到重复的 cmdCode</div>
            <div class="duplicate-info" id="duplicateInfo"></div>
            <div class="duplicate-list" id="duplicateList"></div>
            <div class="duplicate-actions">
                <button type="button" id="confirmDedupBtn" class="btn btn-confirm">确认下载（去重后）</button>
                <button type="button" id="cancelDedupBtn" class="btn btn-stop">取消</button>
            </div>
        </div>
        
        <div class="progress-container" id="progressContainer">
            <div class="progress-bar">
                <div class="progress-fill" id="progressFill"></div>
            </div>
            <div class="status-message" id="statusMessage"></div>
            <div class="detailed-progress" id="detailedProgress">
                <div id="currentFileInfo">当前文件: -</div>
                <div id="fileProgressInfo">文件进度: 0/0 (0%)</div>
                <div class="detailed-progress-bar">
                    <div class="detailed-progress-fill" id="detailedProgressFill"></div>
                </div>
            </div>
        </div>
        
        <div class="log-container" id="logContainer">
            <div class="log-header">📋 运行日志</div>
            <div class="log-content" id="logContent"></div>
        </div>
    </div>
    
    <script>
        function showToast(msg, type) {
            var existing = document.getElementById('toastMsg');
            if (existing) existing.remove();
            var div = document.createElement('div');
            div.id = 'toastMsg';
            div.style.cssText = 'position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:9999;'
                + 'padding:12px 24px;border-radius:6px;font-size:15px;font-weight:bold;box-shadow:0 4px 12px rgba(0,0,0,0.2);'
                + 'transition:opacity 0.3s;max-width:80%;text-align:center;';
            if (type === 'success') {
                div.style.backgroundColor = '#27ae60'; div.style.color = '#fff';
            } else if (type === 'error') {
                div.style.backgroundColor = '#e74c3c'; div.style.color = '#fff';
            } else {
                div.style.backgroundColor = '#3498db'; div.style.color = '#fff';
            }
            div.textContent = msg;
            document.body.appendChild(div);
            setTimeout(function() { div.style.opacity = '0'; }, 2500);
            setTimeout(function() { if (div.parentNode) div.remove(); }, 3000);
        }

        document.getElementById('uploadBtn').addEventListener('click', function() {
            var fileInput = document.getElementById('cmd_file');
            if (!fileInput.files[0]) { showToast('请先选择一个 CSV 文件', 'error'); return; }
            var btn = this;
            btn.disabled = true; btn.textContent = '上传中...';
            var formData = new FormData();
            formData.append('file', fileInput.files[0]);
            fetch('/upload', { method: 'POST', body: formData })
            .then(function(r) { return r.json(); })
            .then(function(data) {
                btn.disabled = false; btn.textContent = '上传';
                if (data.error) {
                    showToast(data.error, 'error');
                } else {
                    document.getElementById('cmd_codes').value = data.cmd_codes.join(',');
                    showToast('上传成功，已填入 ' + data.cmd_codes.length + ' 个编码', 'success');
                }
            })
            .catch(function(err) {
                btn.disabled = false; btn.textContent = '上传';
                showToast('上传失败：' + err, 'error');
            });
        });

        document.getElementById('uploadCountryBtn').addEventListener('click', function() {
            var fileInput = document.getElementById('country_file');
            if (!fileInput.files[0]) { showToast('请先选择一个 CSV 文件', 'error'); return; }
            var btn = this;
            btn.disabled = true; btn.textContent = '上传中...';
            var formData = new FormData();
            formData.append('file', fileInput.files[0]);
            fetch('/upload_country', { method: 'POST', body: formData })
            .then(function(r) { return r.json(); })
            .then(function(data) {
                btn.disabled = false; btn.textContent = '上传';
                if (data.error) {
                    showToast(data.error, 'error');
                } else {
                    document.getElementById('countries').value = data.countries.join(',');
                    showToast('上传成功，已填入 ' + data.countries.length + ' 个国家', 'success');
                }
            })
            .catch(function(err) {
                btn.disabled = false; btn.textContent = '上传';
                showToast('上传失败：' + err, 'error');
            });
        });

        document.getElementById('stopBtn').addEventListener('click', function() {
            if (confirm('确定要停止下载吗？')) {
                fetch('/stop_download', {
                    method: 'POST'
                })
                .then(function(r) { return r.json(); })
                .then(function() {
                    document.getElementById('stopBtn').textContent = '停止中...';
                    document.getElementById('stopBtn').disabled = true;
                });
            }
        });

        document.getElementById('downloadForm').addEventListener('submit', function(e) {
            e.preventDefault();

            var formData = new FormData(this);
            var startBtn = document.querySelector('button[type="submit"]');
            startBtn.disabled = true;
            startBtn.textContent = '检查中...';

            // First check for duplicates
            var checkData = new FormData();
            checkData.append('cmd_codes', formData.get('cmd_codes') || '');
            checkData.append('existing_dir', formData.get('existing_dir') || '');

            fetch('/check_duplicates', {
                method: 'POST',
                body: new URLSearchParams(checkData)
            })
            .then(function(r) { return r.json(); })
            .then(function(data) {
                startBtn.disabled = false;
                startBtn.textContent = '开始下载';

                if (data.duplicate_codes && data.duplicate_codes.length > 0) {
                    // Show duplicate section
                    var dupSection = document.getElementById('duplicateSection');
                    var dupInfo = document.getElementById('duplicateInfo');
                    var dupList = document.getElementById('duplicateList');

                    dupInfo.innerHTML = '以下 <strong>' + data.duplicate_codes.length + '</strong> 个 cmdCode 已存在于参考目录中，将被跳过。<br>'
                        + '输入 cmdCode 总数: ' + data.total_input + '，去重后剩余: ' + data.unique_codes;

                    dupList.textContent = data.duplicate_codes.join(', ');
                    dupSection.style.display = 'block';
                    dupSection.scrollIntoView({ behavior: 'smooth' });

                    // Store filtered cmd_codes for later use
                    var inputCodes = (formData.get('cmd_codes') || '').split(',');
                    var duplicateSet = new Set(data.duplicate_codes);
                    var filteredCodes = inputCodes.map(function(c) { return c.trim(); }).filter(function(c) {
                        return c && !duplicateSet.has(c);
                    });
                    window._pendingDownload = {
                        formData: formData,
                        filteredCmdCodes: filteredCodes
                    };
                } else {
                    // No duplicates, proceed directly
                    window._pendingDownload = null;
                    doStartDownload(formData);
                }
            })
            .catch(function(err) {
                startBtn.disabled = false;
                startBtn.textContent = '开始下载';
                showToast('检查重复失败：' + err, 'error');
            });
        });

        document.getElementById('confirmDedupBtn').addEventListener('click', function() {
            var pending = window._pendingDownload;
            if (!pending) return;

            document.getElementById('duplicateSection').style.display = 'none';

            if (pending.filteredCmdCodes.length === 0) {
                showToast('所有 cmdCode 均已存在，无需下载', 'error');
                return;
            }

            // Replace cmd_codes with filtered list
            pending.formData.set('cmd_codes', pending.filteredCmdCodes.join(','));
            doStartDownload(pending.formData);
            window._pendingDownload = null;
        });

        document.getElementById('cancelDedupBtn').addEventListener('click', function() {
            document.getElementById('duplicateSection').style.display = 'none';
            window._pendingDownload = null;
        });

        function doStartDownload(formData) {
            var startBtn = document.querySelector('button[type="submit"]');
            startBtn.disabled = true;
            startBtn.textContent = '启动中...';

            fetch('/start_download', {
                method: 'POST',
                body: new URLSearchParams(formData)
            })
            .then(function(r) { return r.json(); })
            .then(function(data) {
                startBtn.disabled = false;
                startBtn.textContent = '开始下载';
                if (data.error) {
                    alert(data.error);
                } else {
                    document.getElementById('progressContainer').style.display = 'block';
                    document.getElementById('logContainer').style.display = 'block';
                    document.getElementById('stopBtn').style.display = 'inline-block';
                    startBtn.style.display = 'none';
                    checkProgress();
                    checkLogs();
                    checkDetailedProgress();
                }
            })
            .catch(function(err) {
                startBtn.disabled = false;
                startBtn.textContent = '开始下载';
                alert('下载启动失败：' + err);
            });
        }

        var download_progress = {};

        function checkProgress() {
            fetch('/progress')
            .then(function(r) { return r.json(); })
            .then(function(data) {
                download_progress = data;
                var progressFill = document.getElementById('progressFill');
                var statusMessage = document.getElementById('statusMessage');

                if (data.status === 'running') {
                    var progress = (data.files_processed / data.total_years) * 100;
                    progressFill.style.width = progress + '%';
                    setTimeout(checkProgress, 1000);
                } else if (data.status === 'completed') {
                    progressFill.style.width = '100%';
                    statusMessage.textContent = '下载完成！';
                    var outputDir = data.output_dir || '默认目录';
                    setTimeout(function() {
                        alert('下载完毕！文件保存在：\\n' + outputDir + '\\n\\n若要按商品编码分类，请执行 reorganize_by_cmdCode.py');
                        window.location.href = '/download_complete';
                    }, 1000);
                } else if (data.status === 'error') {
                    statusMessage.textContent = '错误：' + data.error;
                    statusMessage.style.color = '#e74c3c';
                } else if (data.status === 'stopped') {
                    statusMessage.textContent = '下载已停止';
                    statusMessage.style.color = '#f39c12';
                }
            });
        }

        function checkDetailedProgress() {
            fetch('/detailed_progress')
            .then(function(r) { return r.json(); })
            .then(function(data) {
                var currentFileInfo = document.getElementById('currentFileInfo');
                var fileProgressInfo = document.getElementById('fileProgressInfo');
                var detailedProgressFill = document.getElementById('detailedProgressFill');

                if (data.current_file) {
                    currentFileInfo.textContent = '\u5F53\u524D\u6587\u4EF6: ' + data.current_file;
                }
                fileProgressInfo.textContent = '\u6587\u4EF6\u8FDB\u5EA6: ' + data.completed_files + '/' + data.total_files + ' (' + data.progress_percent + '%)';
                detailedProgressFill.style.width = data.progress_percent + '%';

                var progressData = download_progress || {};
                if (progressData.status !== 'completed' && progressData.status !== 'error' && progressData.status !== 'stopped') {
                    setTimeout(checkDetailedProgress, 300);
                }
            });
        }

        var lastLogCount = 0;
        function checkLogs() {
            fetch('/logs')
            .then(function(r) { return r.json(); })
            .then(function(data) {
                var logContent = document.getElementById('logContent');
                if (data.length > lastLogCount) {
                    var newLogs = data.slice(lastLogCount);
                    newLogs.forEach(function(log) {
                        var logEntry = document.createElement('div');
                        logEntry.className = 'log-entry';
                        logEntry.innerHTML = '<span class="log-timestamp">[' + log.timestamp + ']</span>' + log.message;
                        logContent.appendChild(logEntry);
                    });
                    lastLogCount = data.length;
                    logContent.scrollTop = logContent.scrollHeight;
                }

                var progressData = download_progress || {};
                if (progressData.status !== 'completed' && progressData.status !== 'error') {
                    setTimeout(checkLogs, 500);
                }
            });
        }
    </script>
</body>
</html>
    '''
    
    # Create complete.html template
    complete_html = '''
<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>下载完成</title>
    <style>
        body {
            font-family: Arial, sans-serif;
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
            text-align: center;
            background-color: #f5f5f5;
        }
        .container {
            background-color: white;
            padding: 40px;
            border-radius: 8px;
            box-shadow: 0 2px 10px rgba(0,0,0,0.1);
        }
        h1 {
            color: #27ae60;
        }
        .checkmark {
            font-size: 100px;
            color: #27ae60;
            margin-bottom: 20px;
        }
        .message {
            font-size: 18px;
            margin-bottom: 30px;
            color: #2c3e50;
        }
        .btn {
            background-color: #3498db;
            color: white;
            padding: 12px 20px;
            border: none;
            border-radius: 4px;
            font-size: 16px;
            cursor: pointer;
            text-decoration: none;
            display: inline-block;
        }
        .btn:hover {
            background-color: #2980b9;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="checkmark">✓</div>
        <h1>下载完成！</h1>
        <div class="message">
            贸易数据已成功下载并保存到指定目录。
        </div>
        <a href="/" class="btn">返回首页</a>
    </div>
</body>
</html>
    '''
    
    # Create error.html template
    error_html = '''
<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>错误</title>
    <style>
        body {
            font-family: Arial, sans-serif;
            max-width: 600px;
            margin: 0 auto;
            padding: 20px;
            text-align: center;
            background-color: #f5f5f5;
        }
        .container {
            background-color: white;
            padding: 40px;
            border-radius: 8px;
            box-shadow: 0 2px 10px rgba(0,0,0,0.1);
        }
        h1 {
            color: #e74c3c;
        }
        .error-message {
            font-size: 18px;
            margin-bottom: 30px;
            color: #c0392b;
        }
        .btn {
            background-color: #3498db;
            color: white;
            padding: 12px 20px;
            border: none;
            border-radius: 4px;
            font-size: 16px;
            cursor: pointer;
            text-decoration: none;
            display: inline-block;
        }
        .btn:hover {
            background-color: #2980b9;
        }
    </style>
</head>
<body>
    <div class="container">
        <h1>发生错误</h1>
        <div class="error-message">
            {{ error }}
        </div>
        <a href="/" class="btn">返回首页</a>
    </div>
</body>
</html>
    '''
    
    # Write templates only if they don't already exist
    index_path = os.path.join(template_dir, 'index.html')
    if not os.path.exists(index_path):
        with open(index_path, 'w', encoding='utf-8') as f:
            f.write(index_html)
    
    complete_path = os.path.join(template_dir, 'complete.html')
    if not os.path.exists(complete_path):
        with open(complete_path, 'w', encoding='utf-8') as f:
            f.write(complete_html)
    
    error_path = os.path.join(template_dir, 'error.html')
    if not os.path.exists(error_path):
        with open(error_path, 'w', encoding='utf-8') as f:
            f.write(error_html)
    
    # Run the app
    print('Starting Comtrade Web Downloader...')
    print('Open http://localhost:8080 in your browser')
    import logging
    log = logging.getLogger('werkzeug')
    log.setLevel(logging.ERROR)
    app.run(debug=False, host='0.0.0.0', port=8080)
