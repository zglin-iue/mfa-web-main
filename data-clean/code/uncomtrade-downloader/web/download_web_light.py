#!/usr/bin/env python3
"""UN Comtrade 轻量版 Web 下载器
使用 data/v1/get API 直接查询，无需下载 bulk .gz 文件
适用于数据量较小的场景，支持手动输入 cmdCode
"""

import os
import sys
import json
import csv
import io
import re
import time
import tempfile
import threading
import subprocess
import shutil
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
FLUSH_THRESHOLD = 100_000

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

    if last == 'sort_by_cmdCode' and prev == 'download':
        return os.path.dirname(normalized)
    if last == 'download' and prev == 'output':
        return normalized
    if last == 'output':
        return os.path.join(normalized, 'download')
    return os.path.join(normalized, 'output', 'download')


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

    # 国家筛选只约束报告国(reporter)；伙伴国(partner)不做限制，否则指定国家后会全部被丢弃
    if valid_iso3 and reporter_iso not in valid_iso3:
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

        _, iso_map, name_map, hs_set = load_reference_data(cmd_file)
        add_log(f'参考数据加载完成，cmdCode: {len(hs_set)}')

        if countries:
            valid_iso3 = countries
            add_log(f'指定 {len(valid_iso3)} 个国家，仅保留这些国家作为报告国的数据')
        else:
            valid_iso3 = set()
            add_log('未指定国家，下载全部报告国数据（不做国家筛选）')

        cmd_list = sorted(hs_set)

        # 少量编码时逐个查询，前端进度可以更直观地显示为 x/N；
        # 大批量时仍保留 20 个一组，避免请求数暴增。
        cmd_chunk_size = 1 if len(cmd_list) <= 5 else 20
        cmd_chunks = chunk_list(cmd_list, cmd_chunk_size)
        year_chunks = chunk_list(years, 5)
        total_queries = len(year_chunks) * len(cmd_chunks)
        query_count = 0
        year_buffers: Dict[str, List[dict]] = {}
        buffered_count = 0
        _total_rows = 0

        with state_lock:
            download_progress['queries_total'] = total_queries

        if cmd_chunk_size == 1:
            add_log('小批量模式：按单个 cmdCode 逐个查询，下载进度将按编码数量推进')
        else:
            add_log(f'批量模式：每次查询合并 {cmd_chunk_size} 个 cmdCode')

        os.makedirs(output_dir, exist_ok=True)

        # 清理本次年份范围的旧中间文件，避免重复数据累积（不影响其他年份）
        for y in years:
            old_fp = os.path.join(output_dir, f'{y}_all_data.csv')
            if os.path.exists(old_fp):
                try:
                    os.remove(old_fp)
                    add_log(f'已清理旧中间文件: {y}_all_data.csv')
                except OSError:
                    pass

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
                    total_data = len(data)
                    # tqdm 风格：按数据量自适应输出间隔，避免海量数据刷屏又保证可见进度
                    log_interval = max(1, total_data // 20) if total_data > 1000 else max(1, total_data // 5) if total_data > 100 else 1
                    for idx, rec in enumerate(data):
                        aligned = align_record(rec, iso_map, name_map, valid_iso3, hs_set)
                        if aligned:
                            y = str(aligned.get('refYear', '')).strip()
                            if not re.fullmatch(r'\d{4}', y):
                                y = 'unknown'
                            buf = year_buffers.setdefault(y, [])
                            buf.append(aligned)
                            buffered_count += 1
                            matched += 1
                            if len(buf) >= FLUSH_THRESHOLD:
                                n = flush_year_buffer(y, buf, output_dir)
                                _total_rows += n
                                buffered_count -= n
                        if (idx + 1) % log_interval == 0 or idx == total_data - 1:
                            add_log(f'  处理中 {idx+1}/{total_data} 条原始数据 → 已匹配 {matched} 条')
                    add_log(f'  查询完成: 返回 {total_data} 条原始数据，最终匹配 {matched} 条')

                with state_lock:
                    rows_so_far = _total_rows + buffered_count
                    download_progress['queries_completed'] = query_count
                    download_progress['rows_processed'] = rows_so_far

                if not stop_download.is_set():
                    time.sleep(REQUEST_INTERVAL)

            # 每批年份查询完，立即将本批年份的缓冲落盘（中断也不丢已完成年份）
            for y in yc:
                buf = year_buffers.get(str(y))
                if buf:
                    n = flush_year_buffer(str(y), buf, output_dir)
                    _total_rows += n
                    buffered_count -= n
                    add_log(f'  → {y} 年本批写入 {n} 行 (中间文件)')

        if stop_download.is_set():
            with state_lock:
                download_progress['status'] = 'stopped'
                download_progress['message'] = '下载已停止'
            add_log('下载已停止')
            return

        # 兜底：写空所有剩余缓冲（含 refYear 异常的 unknown 桶）
        for y, buf in list(year_buffers.items()):
            if buf:
                n = flush_year_buffer(y, buf, output_dir)
                _total_rows += n
                buffered_count -= n
                add_log(f'  → {y} 年最后写入 {n} 行 (中间文件)')

        total_matched = _total_rows + buffered_count
        add_log(f'查询完成，共匹配 {total_matched} 条记录')

        if total_matched == 0:
            with state_lock:
                download_progress['status'] = 'completed'
                download_progress['message'] = '查询完成，无匹配数据'
            return

        add_log(f'全部数据: {_total_rows} 行 → {output_dir} 下的各年份文件')
        add_log('[自动重组流程 v2] 开始执行下载后自动重组...')

        # ── 步骤1：验证下载文件 ──
        expected_keys = {str(y) for y in years} | {'unknown'}
        year_files = [
            os.path.join(output_dir, f) for f in sorted(os.listdir(output_dir))
            if f.endswith('.csv') and not f.startswith('._')
            and f[:-len('_all_data.csv')] in expected_keys
        ]
        if not year_files:
            raise FileNotFoundError(f"下载验证失败：输出目录中没有生成数据文件 {output_dir}")
        total_size = sum(os.path.getsize(p) for p in year_files)
        if total_size == 0:
            raise ValueError("下载验证失败：输出文件为空")
        add_log(f'下载验证通过：{len(year_files)} 个年份文件，共 {total_size / (1024 * 1024):.1f} MB')

        # ── 步骤2：执行重组脚本，按 cmdCode 转换 ──
        reorganize_script = os.path.join(
            os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
            'reorganize_by_cmdCode.py'
        )
        output_subdir = os.path.join(output_dir, 'sort_by_cmdCode')

        if not os.path.exists(reorganize_script):
            raise FileNotFoundError(f"重组脚本不存在: {reorganize_script}")

        add_log(f'开始按 cmdCode 重组数据...')
        # 用软链接临时目录作为重组输入，只重组本次下载的年份文件
        merge_dir = tempfile.mkdtemp(prefix='light_reorg_')
        try:
            for fp in year_files:
                link = os.path.join(merge_dir, os.path.basename(fp))
                try:
                    os.symlink(fp, link)
                except OSError:
                    shutil.copy2(fp, link)
            result = subprocess.run(
                [
                    sys.executable, str(reorganize_script),
                    '--input', str(merge_dir),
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

        deleted = 0
        for fp in year_files:
            try:
                os.remove(fp)
                deleted += 1
            except PermissionError as e:
                add_log(f'删除原始文件失败（权限不足）: {os.path.basename(fp)}: {e}')
            except OSError as e:
                add_log(f'删除原始文件失败: {os.path.basename(fp)}: {e}')
        if deleted:
            add_log(f'已删除 {deleted} 个原始年份文件')

        with state_lock:
            download_progress['status'] = 'completed'
            download_progress['message'] = ''
            download_progress['rows_processed'] = total_matched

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


def flush_year_buffer(year_key: str, records: List[dict], output_dir: str) -> int:
    """将某年份缓冲中的记录追加写入 {year}_all_data.csv，并清空缓冲。"""
    if not records:
        return 0
    year_file = os.path.join(output_dir, f'{year_key}_all_data.csv')
    header = not (os.path.exists(year_file) and os.path.getsize(year_file) > 0)
    df = pd.DataFrame(records, columns=OUTPUT_COLUMNS)
    df.to_csv(year_file, mode='a', header=header, index=False)
    n = len(records)
    records.clear()
    return n


def normalize_uploaded_code(value):
    """把 Excel/pandas 中的单元格值转成稳定的代码字符串。"""
    if pd.isna(value):
        return None
    text = str(value).strip().lstrip("'")
    if re.fullmatch(r'\d+\.0', text):
        text = text[:-2]
    return text or None


def extract_uploaded_cmd_codes(df):
    """同时兼容有 HSCode 表头和无表头的纯代码文件。"""
    candidate_names = {
        'cmdcode', 'commoditycode', 'hscode', 'hs', 'hs6', 'productcode',
        '商品编码', '海关编码', '税则号', '编码',
    }

    for col in df.columns:
        normalized_name = re.sub(r'[\s_-]+', '', str(col).strip().lower())
        if normalized_name in candidate_names:
            values = [normalize_uploaded_code(value) for value in df[col].tolist()]
            return [value for value in values if value]

    # 无表头文件会把第一个 HS Code 当成列名，因此要把列名也放回
    # 候选数据中，再选择“数字代码占比最高”的一列。
    best_codes = []
    best_score = (-1.0, -1)
    for col in df.columns:
        values = [normalize_uploaded_code(col)]
        values.extend(normalize_uploaded_code(value) for value in df[col].tolist())
        values = [value for value in values if value]
        numeric_codes = [value for value in values if re.fullmatch(r'\d{2,10}', value)]
        if not numeric_codes:
            continue
        score = (len(numeric_codes) / len(values), len(numeric_codes))
        if score > best_score:
            best_score = score
            best_codes = numeric_codes

    if best_codes:
        return best_codes
    return []


@app.route('/upload', methods=['POST'])
def upload_file():
    if 'file' not in request.files:
        return jsonify({'error': 'No file part'})
    file = request.files['file']
    if file.filename == '':
        return jsonify({'error': 'No selected file'})
    filename_lower = file.filename.lower()
    if not (filename_lower.endswith('.csv') or filename_lower.endswith('.xlsx')):
        return jsonify({'error': '请上传 CSV 或 XLSX 格式文件'})
    try:
        if filename_lower.endswith('.xlsx'):
            sheet_dfs = pd.read_excel(file, sheet_name=None, dtype=str)
        else:
            # Excel 导出的 CSV 常见 UTF-8、UTF-16 和 GB18030；先严格解码，
            # 再让 pandas 自动判断逗号/制表符等分隔符。
            raw = file.read()
            df = None
            last_err = None
            encodings = ('utf-8-sig', 'utf-16', 'gb18030', 'cp1252')
            for enc in encodings:
                try:
                    text = raw.decode(enc)
                except UnicodeDecodeError as e:
                    last_err = e
                    continue

                try:
                    try:
                        delimiter = csv.Sniffer().sniff(
                            text[:4096], delimiters=',;\t|'
                        ).delimiter
                    except csv.Error:
                        delimiter = ','
                    df = pd.read_csv(
                        io.StringIO(text), sep=delimiter, engine='python', dtype=str
                    )
                    break
                except Exception as e:
                    last_err = e
                    continue
            if df is None:
                detail = str(last_err) if last_err else '未知错误'
                raise ValueError(
                    f'CSV 无法解析（已尝试 UTF-8、UTF-16、GB18030 和 Windows 编码）: {detail}'
                )
            sheet_dfs = {'csv': df}

        # 遍历所有 sheet，提取 HS Code 后合并去重
        codes = []
        for _sheet_name, df in sheet_dfs.items():
            codes.extend(extract_uploaded_cmd_codes(df))
        codes = list(dict.fromkeys(codes))
        if not codes:
            return jsonify({
                'error': '文件中未找到有效的 HS Code。'
                         '请使用 HSCode/cmdCode 列，或上传单列纯数字代码。'
            })
        return jsonify({'cmd_codes': codes})
    except Exception as e:
        return jsonify({'error': f'文件处理失败: {str(e)}'})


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
