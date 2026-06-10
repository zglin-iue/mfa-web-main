#!/usr/bin/env python3
"""UN Comtrade 轻量版 Web 下载器
使用 data/v1/get API 直接查询，无需下载 bulk .gz 文件
适用于数据量较小的场景，支持手动输入 cmdCode
"""

import os
import sys
import json
import re
import time
import tempfile
import threading
import subprocess
from datetime import datetime
from typing import Dict, List, Optional, Set, Tuple

import pandas as pd
import urllib3
from flask import Flask, render_template, request, jsonify

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from config import SUBSCRIPTION_KEY, CLASSIFICATION_CODE, COUNTRY_FILE, PROJECT_ROOT, OUTPUT_DIR
from download_trade_data_bulk_parallel import (
    load_reference_data,
    normalize_code,
    OUTPUT_COLUMNS,
    ALIGNED_FLOW_CODES,
    ALIGNED_CUSTOMS_CODE,
    ALIGNED_MOT_CODE,
    FLOW_DESC,
    CUSTOMS_DESC,
    MOT_DESC,
    find_existing_cmd_codes,
)

API_BASE = 'https://comtradeapi.un.org/data/v1/get/C/A'
MAX_RECORDS = 250000
REQUEST_INTERVAL = 1.1
MAX_RETRIES = 5
BASE_BACKOFF = 2.0
MAX_BACKOFF = 60.0

HTTP = urllib3.PoolManager(
    num_pools=4,
    maxsize=10,
    timeout=urllib3.Timeout(connect=30, read=120),
)

WEB_DIR = os.path.dirname(os.path.abspath(__file__))
app = Flask(__name__, template_folder=os.path.join(WEB_DIR, 'templates'))
app.config['SECRET_KEY'] = 'comtrade-light-secret-key'
app.config['UPLOAD_FOLDER'] = tempfile.mkdtemp()

download_progress = {
    'status': 'idle',
    'message': '等待开始',
    'rows_processed': 0,
    'queries_completed': 0,
    'queries_total': 0,
    'error': None,
    'output_dir': '',
}
download_logs = []
state_lock = threading.Lock()
stop_download = threading.Event()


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
    years = []
    for part in year_input.split(','):
        part = part.strip()
        if '-' in part:
            try:
                a, b = part.split('-', 1)
                years.extend(range(int(a.strip()), int(b.strip()) + 1))
            except ValueError:
                continue
        elif part:
            try:
                years.append(int(part))
            except ValueError:
                continue
    return sorted(set(years))


def parse_cmd_code_input(cmd_input: str) -> List[str]:
    codes = []
    if not cmd_input:
        return codes

    # 支持逗号、分号、空格、制表符和换行分隔，兼容手动逐行输入。
    for code in re.split(r'[\s,;，；]+', cmd_input):
        code = code.strip()
        if code:
            if code.endswith('.0'):
                code = code[:-2]
            codes.append(code)
    return sorted(set(codes))


def add_log(message: str) -> None:
    global download_logs
    timestamp = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    with state_lock:
        download_logs.append({'timestamp': timestamp, 'message': message})
        if len(download_logs) > 2000:
            download_logs = download_logs[-2000:]


def parse_retry_after(text: str) -> Optional[int]:
    if not text:
        return None
    m = re.search(r'try again in\s+(\d+)\s+seconds?', text, flags=re.IGNORECASE)
    return int(m.group(1)) if m else None


def fetch_data(
    period: str,
    cmd_codes: str,
    reporter_code: str = '',
    partner_code: str = '',
) -> Tuple[Optional[List[dict]], str]:
    url = f'{API_BASE}/{CLASSIFICATION_CODE}'
    fields: Dict[str, str] = {
        'subscription-key': SUBSCRIPTION_KEY,
        'period': period,
        'cmdCode': cmd_codes,
        'customsCode': ALIGNED_CUSTOMS_CODE,
        'motCode': ALIGNED_MOT_CODE,
        'maxrecords': str(MAX_RECORDS),
    }
    if reporter_code:
        fields['reporterCode'] = reporter_code
    if partner_code:
        fields['partnerCode'] = partner_code

    for attempt in range(MAX_RETRIES):
        if stop_download.is_set():
            return None, 'stopped'
        try:
            resp = HTTP.request('GET', url, fields=fields, timeout=120)
            status = resp.status
            text = resp.data.decode('utf-8', errors='ignore') if resp.data else ''

            if status == 200:
                try:
                    payload = json.loads(text)
                    return payload.get('data', []) or [], ''
                except json.JSONDecodeError:
                    return None, f'JSON parse error: {text[:200]}'

            if status in (429, 500, 502, 503, 504):
                retry_after = parse_retry_after(text)
                wait_s = retry_after if retry_after is not None else min(MAX_BACKOFF, BASE_BACKOFF * (2 ** attempt))
                add_log(f"HTTP {status}，等待 {wait_s}s 后重试 ({attempt + 1}/{MAX_RETRIES})")
                time.sleep(wait_s)
                continue

            return None, f'HTTP {status}: {text[:200]}'

        except (urllib3.exceptions.ProtocolError, urllib3.exceptions.HTTPError,
                ConnectionResetError, TimeoutError) as e:
            wait_s = min(MAX_BACKOFF, BASE_BACKOFF * (2 ** attempt))
            add_log(f"网络异常 {type(e).__name__}，等待 {wait_s}s 后重试")
            time.sleep(wait_s)
            continue

    return None, '达到最大重试次数'


def align_record(rec: dict, iso_map: Dict[str, str], name_map: Dict[str, str],
                 valid_iso3: Set[str], hs_set: Set[str]) -> Optional[dict]:
    flow = normalize_code(rec.get('flowCode'))
    customs = normalize_code(rec.get('customsCode'))
    mot = normalize_code(rec.get('motCode'))
    cmd = normalize_code(rec.get('cmdCode'))

    if flow not in ALIGNED_FLOW_CODES:
        return None
    if customs != ALIGNED_CUSTOMS_CODE:
        return None
    if mot != ALIGNED_MOT_CODE:
        return None
    if hs_set and cmd not in hs_set:
        return None

    reporter_m49 = normalize_code(rec.get('reporterCode'))
    partner_m49 = normalize_code(rec.get('partnerCode'))
    reporter_iso = iso_map.get(reporter_m49, normalize_code(rec.get('reporterISO', '')))
    partner_iso = iso_map.get(partner_m49, normalize_code(rec.get('partnerISO', '')))

    if valid_iso3 and (reporter_iso not in valid_iso3 or partner_iso not in valid_iso3):
        return None

    out = {}
    for col in OUTPUT_COLUMNS:
        if col == 'reporterISO':
            out[col] = reporter_iso
        elif col == 'partnerISO':
            out[col] = partner_iso
        elif col == 'partner2ISO':
            p2 = normalize_code(rec.get('partner2Code'))
            out[col] = iso_map.get(p2, normalize_code(rec.get('partner2ISO', '')))
        elif col == 'reporterDesc':
            out[col] = name_map.get(reporter_m49, normalize_code(rec.get('reporterDesc', '')))
        elif col == 'partnerDesc':
            out[col] = name_map.get(partner_m49, normalize_code(rec.get('partnerDesc', '')))
        elif col == 'partner2Desc':
            p2 = normalize_code(rec.get('partner2Code'))
            out[col] = name_map.get(p2, normalize_code(rec.get('partner2Desc', '')))
        elif col == 'flowDesc':
            out[col] = FLOW_DESC.get(flow, normalize_code(rec.get('flowDesc', '')))
        elif col == 'customsDesc':
            out[col] = CUSTOMS_DESC.get(customs, normalize_code(rec.get('customsDesc', '')))
        elif col == 'motDesc':
            out[col] = MOT_DESC.get(mot, normalize_code(rec.get('motDesc', '')))
        elif col == 'cifvalue':
            out[col] = normalize_code(rec.get('CIFValue', rec.get('cifvalue', '')))
        elif col == 'fobvalue':
            out[col] = normalize_code(rec.get('FOBValue', rec.get('fobvalue', '')))
        elif col == 'cmdDesc':
            out[col] = normalize_code(rec.get('cmdDesc', ''))
        elif col == 'qtyUnitAbbr':
            out[col] = normalize_code(rec.get('qtyUnitAbbr', ''))
        elif col == 'altQtyUnitAbbr':
            out[col] = normalize_code(rec.get('altQtyUnitAbbr', ''))
        elif col == 'aggrLevel':
            val = normalize_code(rec.get('aggrLevel', ''))
            if not val:
                digits = re.sub(r'\D', '', cmd)
                val = str(len(digits)) if digits else ''
            out[col] = val
        elif col in ('isOriginalClassification', 'isLeaf', 'isQtyEstimated',
                      'isAltQtyEstimated', 'isNetWgtEstimated', 'isGrossWgtEstimated',
                      'isReported', 'isAggregate'):
            raw = str(rec.get(col, '')).strip().lower()
            if raw in ('1', 'true'):
                out[col] = 'True'
            elif raw in ('0', 'false'):
                out[col] = 'False'
            else:
                out[col] = ''
        else:
            out[col] = normalize_code(rec.get(col, ''))

    return out


def chunk_list(lst: list, size: int) -> List[list]:
    return [lst[i:i + size] for i in range(0, len(lst), size)]


def download_worker(
    years: List[int],
    cmd_codes: List[str],
    countries: Set[str],
    output_dir: str,
) -> None:
    global download_progress, download_logs

    cmd_file = None
    try:
        with state_lock:
            download_progress.update({
                'status': 'running',
                'message': '下载任务已启动',
                'rows_processed': 0,
                'queries_completed': 0,
                'queries_total': 0,
                'error': None,
                'output_dir': output_dir,
            })
            download_logs = []
            stop_download.clear()

        add_log(f'开始轻量版下载，共 {len(years)} 年，{len(cmd_codes)} 个 cmdCode')

        cmd_file = os.path.join(app.config['UPLOAD_FOLDER'], 'light_cmd_codes.csv')
        with open(cmd_file, 'w') as f:
            f.write('cmdCode\n')
            for code in cmd_codes:
                f.write(f'{code}\n')

        valid_iso3, iso_map, name_map, hs_set = load_reference_data(cmd_file)
        add_log(f'参考数据加载完成，有效国家: {len(valid_iso3)}，cmdCode: {len(hs_set)}')

        if countries:
            valid_iso3 = valid_iso3.intersection(countries)
            add_log(f'国家筛选后: {len(valid_iso3)} 个国家')

        cmd_list = sorted(hs_set)

        # 少量编码时逐个查询，前端进度可以更直观地显示为 x/N；
        # 大批量时仍保留 20 个一组，避免请求数暴增。
        cmd_chunk_size = 1 if len(cmd_list) <= 5 else 20
        cmd_chunks = chunk_list(cmd_list, cmd_chunk_size)
        year_chunks = chunk_list(years, 5)
        total_queries = len(year_chunks) * len(cmd_chunks)
        query_count = 0
        all_records: List[dict] = []

        with state_lock:
            download_progress['queries_total'] = total_queries

        if cmd_chunk_size == 1:
            add_log('小批量模式：按单个 cmdCode 逐个查询，下载进度将按编码数量推进')
        else:
            add_log(f'批量模式：每次查询合并 {cmd_chunk_size} 个 cmdCode')

        os.makedirs(output_dir, exist_ok=True)

        for yc in year_chunks:
            if stop_download.is_set():
                break
            period_str = ','.join(str(y) for y in yc)
            for cc in cmd_chunks:
                if stop_download.is_set():
                    break
                cmd_str = ','.join(cc)
                query_count += 1
                desc = f'period={period_str}, cmd={cmd_str}'

                add_log(f'[{query_count}/{total_queries}] 查询: {desc}')
                with state_lock:
                    download_progress['message'] = f'查询 {query_count}/{total_queries}'

                data, err = fetch_data(period=period_str, cmd_codes=cmd_str)

                if data is None:
                    add_log(f'  查询失败: {err}')
                else:
                    matched = 0
                    for rec in data:
                        aligned = align_record(rec, iso_map, name_map, valid_iso3, hs_set)
                        if aligned:
                            all_records.append(aligned)
                            matched += 1
                    add_log(f'  返回 {len(data)} 条，匹配 {matched} 条')

                with state_lock:
                    download_progress['queries_completed'] = query_count
                    download_progress['rows_processed'] = len(all_records)

                if not stop_download.is_set():
                    time.sleep(REQUEST_INTERVAL)

            # 每批年份查询完，立即写入该批年份的文件
            batch_df = pd.DataFrame(all_records, columns=OUTPUT_COLUMNS)
            batch_years = batch_df[batch_df['refYear'].isin(yc)]
            if len(batch_years) > 0:
                for y in sorted(batch_years['refYear'].unique()):
                    year_df = batch_years[batch_years['refYear'] == y]
                    year_file = os.path.join(output_dir, f'{y}_all_data.csv')
                    if os.path.exists(year_file):
                        existing = pd.read_csv(year_file, dtype=str)
                        year_df = pd.concat([existing, year_df], ignore_index=True)
                        year_df.drop_duplicates(inplace=True)
                    year_df.to_csv(year_file, index=False)
                    add_log(f'  → {y} 年已写入 {len(year_df)} 行')

        if stop_download.is_set():
            with state_lock:
                download_progress['status'] = 'stopped'
                download_progress['message'] = '下载已停止'
            add_log('下载已停止')
            return

        add_log(f'查询完成，共匹配 {len(all_records)} 条记录')

        if not all_records:
            with state_lock:
                download_progress['status'] = 'completed'
                download_progress['message'] = '查询完成，无匹配数据'
            return

        df = pd.DataFrame(all_records, columns=OUTPUT_COLUMNS)

        all_file = os.path.join(output_dir, 'all_years_data.csv')
        df.to_csv(all_file, index=False)
        add_log(f'全部数据: {len(df)} 行 → {all_file}')
        add_log('[自动重组流程 v2] 开始执行下载后自动重组...')

        # ── 步骤1：验证下载文件 ──
        if not os.path.exists(all_file):
            raise FileNotFoundError(f"下载验证失败：输出文件不存在 {all_file}")
        file_size = os.path.getsize(all_file)
        if file_size == 0:
            raise ValueError("下载验证失败：输出文件为空")
        add_log(f'下载验证通过：文件大小 {file_size / 1024:.1f} KB')

        # ── 步骤2：执行重组脚本，按 cmdCode 转换 ──
        reorganize_script = os.path.join(
            os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
            'reorganize_by_cmdCode.py'
        )
        output_subdir = os.path.join(output_dir, 'sort_by_cmdCode')

        if not os.path.exists(reorganize_script):
            raise FileNotFoundError(f"重组脚本不存在: {reorganize_script}")

        add_log(f'开始按 cmdCode 重组数据...')
        try:
            result = subprocess.run(
                [
                    sys.executable, str(reorganize_script),
                    '--input', str(all_file),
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
            raise RuntimeError(f"重组脚本执行失败 (exit code {e.returncode}): {stderr_msg[:500]}")
        except subprocess.TimeoutExpired:
            raise RuntimeError("重组脚本执行超时（超过3600秒）")
        except FileNotFoundError as e:
            raise RuntimeError(f"无法启动重组脚本: {e}")

        # ── 步骤3：验证重组输出，然后删除原始文件 ──
        if not os.path.isdir(output_subdir):
            raise FileNotFoundError(f"重组验证失败：输出目录不存在 {output_subdir}")
        cmd_files = [f for f in os.listdir(output_subdir)
                     if f.endswith('.csv') and not f.startswith('._')]
        if not cmd_files:
            raise ValueError("重组验证失败：输出目录中没有生成 CSV 文件")
        add_log(f'重组验证通过：生成 {len(cmd_files)} 个 cmdCode 文件')

        try:
            os.remove(all_file)
            add_log(f'已删除原始文件: {all_file}')
        except PermissionError as e:
            add_log(f'删除原始文件失败（权限不足）: {e}')
        except OSError as e:
            add_log(f'删除原始文件失败: {e}')

        with state_lock:
            download_progress['status'] = 'completed'
            download_progress['message'] = ''
            download_progress['rows_processed'] = len(df)

    except Exception as e:
        with state_lock:
            download_progress['status'] = 'error'
            download_progress['message'] = '下载出错'
            download_progress['error'] = str(e)
        add_log(f'错误: {str(e)}')
        import traceback
        traceback.print_exc()
    finally:
        if cmd_file and os.path.exists(cmd_file):
            os.remove(cmd_file)


@app.route('/')
def index():
    return render_template('index_light.html', default_output_dir=OUTPUT_DIR)


@app.route('/upload', methods=['POST'])
def upload_file():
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
        for c in ['cmdCode', 'CmdCode', 'cmdcode', 'CMD_CODE', 'cmd_code',
                  'commodityCode', 'CommodityCode', 'HS', 'hs', 'HS6', 'hs6',
                  'productCode', 'ProductCode']:
            if c in df.columns:
                cmd_col = c
                break
        if not cmd_col:
            for col in df.columns:
                cl = col.lower().strip()
                if 'cmd' in cl or 'code' in cl or 'hs' in cl:
                    cmd_col = col
                    break
        if not cmd_col and len(df.columns) == 1:
            cmd_col = df.columns[0]
        if not cmd_col:
            return jsonify({'error': f'CSV 列名不匹配: {list(df.columns)}'})
        codes = df[cmd_col].dropna().astype(str).str.strip().unique().tolist()
        codes = [c for c in codes if c and c.lower() != 'nan']
        if not codes:
            return jsonify({'error': 'CSV 文件中未找到有效的编码数据'})
        return jsonify({'cmd_codes': codes})
    except Exception as e:
        return jsonify({'error': f'CSV 处理失败: {str(e)}'})


@app.route('/start_download', methods=['POST'])
def start_download():
    global download_progress, download_logs
    with state_lock:
        if download_progress.get('status') == 'running':
            return jsonify({'error': '已有下载任务正在运行'})

    year_input = request.form.get('year_range', '')
    cmd_input = request.form.get('cmd_codes', '')
    country_input = request.form.get('countries', '')
    output_dir = request.form.get('output_dir', '')

    years = parse_year_input(year_input)
    if not years:
        return jsonify({'error': '请输入有效的年份'})

    cmd_codes = parse_cmd_code_input(cmd_input)
    if not cmd_codes:
        return jsonify({'error': '请输入至少一个 cmdCode'})

    countries = set()
    if country_input:
        countries = {c.strip() for c in country_input.split(',') if c.strip()}

    output_dir = resolve_download_output_dir(output_dir)

    os.makedirs(output_dir, exist_ok=True)

    with state_lock:
        download_progress = {
            'status': 'idle',
            'message': '等待开始',
            'rows_processed': 0,
            'queries_completed': 0,
            'queries_total': 0,
            'error': None,
            'output_dir': output_dir,
        }
        download_logs = []

    thread = threading.Thread(target=download_worker,
                             args=(years, cmd_codes, countries, output_dir))
    thread.daemon = True
    thread.start()

    return jsonify({'status': 'started', 'output_dir': output_dir})


@app.route('/progress')
def progress():
    with state_lock:
        return jsonify(dict(download_progress))


@app.route('/logs')
def logs():
    with state_lock:
        return jsonify(list(download_logs))


@app.route('/stop_download', methods=['POST'])
def stop_download_route():
    stop_download.set()
    with state_lock:
        if download_progress.get('status') == 'running':
            download_progress['message'] = '正在停止...'
    add_log('收到停止请求')
    return jsonify({'status': 'stopping'})


if __name__ == '__main__':
    template_dir = os.path.join(os.path.dirname(__file__), 'templates')
    os.makedirs(template_dir, exist_ok=True)
    app.run(debug=False, host='0.0.0.0', port=8081)
