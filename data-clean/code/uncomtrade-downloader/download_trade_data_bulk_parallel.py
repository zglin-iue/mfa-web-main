import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from typing import Dict, List, Optional, Sequence, Set, Tuple

import pandas as pd
import polars as pl
import urllib3
from tqdm import tqdm

from config import (
    SUBSCRIPTION_KEY,
    COUNTRY_FILE,
    ALUMINUM_HS_FILE,
    PLASTIC_HS_FILE,
    PROJECT_ROOT,
    CLASSIFICATION_CODE,
    OUTPUT_DIR,
)

_POLARS_THREADS = max(1, os.cpu_count() or 4)

OUTPUT_COLUMNS = [
    'typeCode', 'freqCode', 'refPeriodId', 'refYear', 'refMonth', 'period',
    'reporterCode', 'reporterISO', 'reporterDesc', 'flowCode', 'flowDesc',
    'partnerCode', 'partnerISO', 'partnerDesc', 'partner2Code', 'partner2ISO',
    'partner2Desc', 'classificationCode', 'classificationSearchCode',
    'isOriginalClassification', 'cmdCode', 'cmdDesc', 'aggrLevel', 'isLeaf',
    'customsCode', 'customsDesc', 'mosCode', 'motCode', 'motDesc',
    'qtyUnitCode', 'qtyUnitAbbr', 'qty', 'isQtyEstimated', 'altQtyUnitCode',
    'altQtyUnitAbbr', 'altQty', 'isAltQtyEstimated', 'netWgt',
    'isNetWgtEstimated', 'grossWgt', 'isGrossWgtEstimated', 'cifvalue',
    'fobvalue', 'primaryValue', 'legacyEstimationFlag', 'isReported',
    'isAggregate'
]

FLOW_DESC = {
    'M': 'Import',
    'X': 'Export',
    'RM': 'Re-import',
    'RX': 'Re-export',
}
CUSTOMS_DESC = {
    'C00': 'TOTAL CPC',
}
MOT_DESC = {
    '0': 'TOTAL MOT',
}
ALIGNED_FLOW_CODES = {'M', 'X', 'RM', 'RX'}
ALIGNED_CUSTOMS_CODE = 'C00'
ALIGNED_MOT_CODE = '0'

MAX_RETRIES = 6
BASE_BACKOFF = 2.0
MAX_BACKOFF = 120.0
DEFAULT_CHUNK_SIZE = 2000000
DEFAULT_WORKERS = 16
DEFAULT_YEAR_WORKERS = 25
FAILED_RETRY_ROUNDS = 3
FAILED_RETRY_WORKERS = 4

HTTP = urllib3.PoolManager(
    num_pools=32,
    maxsize=200,
    block=True,
    timeout=urllib3.Timeout(connect=30, read=300),
)
LOG_LOCK = threading.Lock()


def ensure_dir(path: str) -> None:
    os.makedirs(path, exist_ok=True)


def log(msg: str) -> None:
    with LOG_LOCK:
        tqdm.write(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}] {msg}")


def normalize_code(v: object) -> str:
    if v is None:
        return ''
    s = str(v).strip()
    if not s or s.lower() == 'nan':
        return ''
    if s.endswith('.0'):
        s = s[:-2]
    return s


def parse_retry_after_seconds(text: str) -> Optional[int]:
    if not text:
        return None
    m = re.search(r'try again in\s+(\d+)\s+seconds?', text, flags=re.IGNORECASE)
    if m:
        return int(m.group(1))
    return None


def request_json(url: str, fields: Dict[str, str], expected: Sequence[int] = (200,)) -> Tuple[Optional[dict], int, str]:
    last_status = 0
    last_text = ''

    for attempt in range(MAX_RETRIES):
        resp = HTTP.request('GET', url, fields=fields, timeout=120)
        status = resp.status
        text = resp.data.decode('utf-8', errors='ignore') if resp.data else ''
        last_status = status
        last_text = text

        if status in expected:
            try:
                return json.loads(text), status, text
            except json.JSONDecodeError:
                return None, status, text

        if status in (429, 500, 502, 503, 504):
            retry_after = parse_retry_after_seconds(text)
            wait_s = retry_after if retry_after is not None else min(MAX_BACKOFF, BASE_BACKOFF * (2 ** attempt))
            log(f"HTTP {status}，等待 {wait_s}s 后重试 ({attempt + 1}/{MAX_RETRIES})")
            time.sleep(wait_s)
            continue

        break

    return None, last_status, last_text


def is_valid_gz(path: str) -> bool:
    try:
        with open(path, 'rb') as f:
            return f.read(2) == b'\x1f\x8b'
    except Exception:
        return False


def download_file(url: str, path: str) -> Tuple[bool, str]:
    ensure_dir(os.path.dirname(path))
    temp_path = path + '.tmp'
    last_error = 'unknown error'

    for attempt in range(MAX_RETRIES):
        try:
            resp = HTTP.request(
                'GET', url,
                fields={'subscription-key': SUBSCRIPTION_KEY},
                preload_content=False,
                timeout=180
            )
            status = resp.status

            if status == 200:
                try:
                    with open(temp_path, 'wb') as out:
                        shutil.copyfileobj(resp, out)
                finally:
                    resp.release_conn()
                if is_valid_gz(temp_path):
                    if os.path.exists(path):
                        os.remove(path)
                    os.rename(temp_path, path)
                    return True, ''
                else:
                    os.remove(temp_path)
                    last_error = 'invalid gzip magic bytes'
                    raise Exception("Downloaded file is not a valid gzip")

            body = ''
            try:
                body = resp.data.decode('utf-8', errors='ignore') if resp.data else ''
            except Exception:
                body = ''
            resp.release_conn()

            last_error = f'HTTP {status}: {body[:200]}'

            if status in (429, 500, 502, 503, 504):
                retry_after = parse_retry_after_seconds(body)
                wait_s = retry_after if retry_after is not None else min(MAX_BACKOFF, BASE_BACKOFF * (2 ** attempt))
                log(f"下载失败 HTTP {status}，等待 {wait_s}s 后重试 ({attempt + 1}/{MAX_RETRIES})")
                time.sleep(wait_s)
                continue

            log(f"下载失败 HTTP {status}: {url}")
            return False, last_error

        except (urllib3.exceptions.ProtocolError, urllib3.exceptions.HTTPError,
                ConnectionResetError, BrokenPipeError, TimeoutError) as e:
            last_error = f'{type(e).__name__}: {e}'
            log(f"网络异常 {type(e).__name__}，等待 {BASE_BACKOFF * (2 ** attempt):.0f}s 后重试 ({attempt + 1}/{MAX_RETRIES})")
            time.sleep(min(MAX_BACKOFF, BASE_BACKOFF * (2 ** attempt)))
            if os.path.exists(temp_path):
                try:
                    os.remove(temp_path)
                except OSError:
                    pass
            continue

    return False, last_error


def load_reference_data(cmd_code_file: str) -> Tuple[Set[str], Dict[str, str], Dict[str, str], Set[str]]:
    country_df = pd.read_csv(COUNTRY_FILE)
    iso_map = {}
    name_map = {}
    for _, row in country_df.iterrows():
        code = normalize_code(row.get('M49'))
        if code:
            iso_map[code] = normalize_code(row.get('ISO3'))
            name_map[code] = normalize_code(row.get('Country'))

    valid_iso3 = set(country_df['ISO3'].dropna().astype(str).str.strip().tolist())

    # Load cmdCode from specified file
    cmd_code_df = pd.read_csv(cmd_code_file)
    
    hs_set = set()
    if 'cmdCode' in cmd_code_df.columns:
        for c in cmd_code_df['cmdCode'].dropna().unique():
            hs = normalize_code(c)
            if hs:
                hs_set.add(hs)
    
    return valid_iso3, iso_map, name_map, hs_set


def _scan_dir_for_cmd_codes(directory: str) -> Set[str]:
    """Scan a directory for {cmdCode}.csv files and return the set of cmdCodes."""
    existing = set()
    if os.path.isdir(directory):
        for f in os.listdir(directory):
            if f.endswith('.csv') and not f.startswith('._'):
                code = f[:-4]  # Remove .csv extension
                if code:
                    existing.add(code)
    return existing


def find_existing_cmd_codes(output_dir: str) -> Set[str]:
    """Check for existing {cmdCode}.csv files.

    Smart path resolution:
      1. If output_dir itself contains .csv files → use it directly
         (user may have entered the sort_by_cmdCode path)
      2. If output_dir/sort_by_cmdCode/ exists → use that
      3. Otherwise → return empty set
    """
    # Case 1: the directory itself already has csv files (user entered sort_by_cmdCode path directly)
    codes = _scan_dir_for_cmd_codes(output_dir)
    if codes:
        return codes

    # Case 2: look for sort_by_cmdCode subdirectory
    sort_dir = os.path.join(output_dir, 'sort_by_cmdCode')
    return _scan_dir_for_cmd_codes(sort_dir)


def list_bulk_files_for_year(year: int) -> List[dict]:
    url = f'https://comtradeapi.un.org/bulk/v1/get/C/A/{CLASSIFICATION_CODE}'
    payload, status, text = request_json(
        url,
        fields={
            'period': str(year),
            'subscription-key': SUBSCRIPTION_KEY,
        },
        expected=(200,),
    )
    if payload is None:
        raise RuntimeError(f"获取 bulk 文件列表失败: year={year}, status={status}, body={text[:200]}")

    data = payload.get('data', []) or []
    data.sort(key=lambda x: (x.get('reporterCode', 0), x.get('classificationCode', ''), x.get('rowKey', '')))
    return data


def transform_and_write(
    gz_path: str,
    output_path: str,
    hs_set: Set[str],
    iso_map: Dict[str, str],
    name_map: Dict[str, str],
    valid_iso3: Set[str],
    filter_partner_iso3: bool = True,
) -> int:
    lf = pl.scan_csv(
        gz_path,
        separator='\t',
        has_header=True,
        infer_schema_length=0,
        truncate_ragged_lines=True,
        ignore_errors=True,
        glob=False,
    )

    schema_cols = lf.columns

    norm_exprs = []
    for col in ['cmdCode', 'reporterCode', 'partnerCode', 'partner2Code',
                'flowCode', 'customsCode', 'motCode']:
        if col in schema_cols:
            norm_exprs.append(
                pl.col(col).cast(pl.Utf8).str.strip_chars(None)
                .str.replace_all(r'\.0$', '')
                .replace_strict({'nan': ''}, default=pl.col(col))
                .alias(col)
            )
        else:
            norm_exprs.append(pl.lit('').alias(col))
    lf = lf.with_columns(norm_exprs)

    lf = lf.filter(
        pl.col('flowCode').is_in(list(ALIGNED_FLOW_CODES))
        & (pl.col('customsCode') == ALIGNED_CUSTOMS_CODE)
        & (pl.col('motCode') == ALIGNED_MOT_CODE)
        & pl.col('cmdCode').is_in(list(hs_set))
    )

    lf = lf.with_columns([
        pl.col('reporterCode').replace_strict(iso_map, default='').alias('reporterISO'),
        pl.col('partnerCode').replace_strict(iso_map, default='').alias('partnerISO'),
        pl.col('partner2Code').replace_strict(iso_map, default='').alias('partner2ISO'),
    ])

    country_filter = pl.col('reporterISO').is_in(list(valid_iso3))
    if filter_partner_iso3:
        country_filter &= pl.col('partnerISO').is_in(list(valid_iso3))
    lf = lf.filter(country_filter)

    lf = lf.with_columns([
        pl.col('reporterCode').replace_strict(name_map, default='').alias('reporterDesc'),
        pl.col('partnerCode').replace_strict(name_map, default='').alias('partnerDesc'),
        pl.col('partner2Code').replace_strict(name_map, default='').alias('partner2Desc'),
    ])

    if 'CIFValue' in schema_cols:
        lf = lf.with_columns(pl.col('CIFValue').alias('cifvalue'))
    else:
        lf = lf.with_columns(pl.lit('').alias('cifvalue'))
    if 'FOBValue' in schema_cols:
        lf = lf.with_columns(pl.col('FOBValue').alias('fobvalue'))
    else:
        lf = lf.with_columns(pl.lit('').alias('fobvalue'))

    fill_exprs = []
    remaining_out = [
        'typeCode', 'freqCode', 'refPeriodId', 'refYear', 'refMonth', 'period',
        'classificationCode', 'classificationSearchCode', 'isOriginalClassification',
        'aggrLevel', 'isLeaf', 'mosCode', 'qtyUnitCode', 'qty', 'isQtyEstimated',
        'altQtyUnitCode', 'altQty', 'isAltQtyEstimated', 'netWgt', 'isNetWgtEstimated',
        'grossWgt', 'isGrossWgtEstimated', 'primaryValue', 'legacyEstimationFlag',
        'isReported', 'isAggregate'
    ]
    for col in remaining_out:
        if col in schema_cols:
            fill_exprs.append(pl.col(col))
        else:
            fill_exprs.append(pl.lit('').alias(col))
    lf = lf.with_columns(fill_exprs)

    lf = lf.with_columns([
        pl.col('flowCode').replace_strict(FLOW_DESC, default='').alias('flowDesc'),
        pl.col('customsCode').replace_strict(CUSTOMS_DESC, default='').alias('customsDesc'),
        pl.col('motCode').replace_strict(MOT_DESC, default='').alias('motDesc'),
        pl.lit('').alias('cmdDesc'),
        pl.lit('').alias('qtyUnitAbbr'),
        pl.lit('').alias('altQtyUnitAbbr'),
    ])

    bool_cols = ['isOriginalClassification', 'isLeaf', 'isQtyEstimated',
                 'isAltQtyEstimated', 'isNetWgtEstimated', 'isGrossWgtEstimated',
                 'isReported', 'isAggregate']
    bool_exprs = []
    for col in bool_cols:
        bool_exprs.append(
            pl.when(pl.col(col).str.to_lowercase().is_in(['1', 'true']))
            .then(pl.lit('True'))
            .when(pl.col(col).str.to_lowercase().is_in(['0', 'false']))
            .then(pl.lit('False'))
            .otherwise(pl.lit(''))
            .alias(col)
        )
    lf = lf.with_columns(bool_exprs)

    inferred = pl.col('cmdCode').str.replace_all(r'\D', '').str.len_chars().cast(pl.Utf8)
    lf = lf.with_columns(
        pl.when((pl.col('aggrLevel') == '') | (pl.col('aggrLevel').str.to_lowercase() == 'nan'))
        .then(inferred)
        .otherwise(pl.col('aggrLevel'))
        .alias('aggrLevel')
    )

    lf = lf.select(OUTPUT_COLUMNS)
    result = lf.collect(streaming=True)

    if result.is_empty():
        return 0

    result.write_csv(output_path)
    return len(result)


def process_one_file(
    idx: int,
    item: dict,
    year: int,
    year_cache: str,
    temp_dir: str,
    hs_set: Set[str],
    iso_map: Dict[str, str],
    name_map: Dict[str, str],
    valid_iso3: Set[str],
    skip_existing_download: bool,
    delete_gz_after_process: bool,
    chunk_size: int,
    filter_partner_iso3: bool = True,
) -> Tuple[str, int, str]:
    file_url = item.get('fileUrl')
    if not file_url:
        return 'failed', 0, 'missing fileUrl'

    reporter = normalize_code(item.get('reporterCode')) or 'UNK'
    cls = normalize_code(item.get('classificationCode')) or 'HS'
    period = normalize_code(item.get('period')) or str(year)
    pub_date = normalize_code(item.get('publicationDate'))[:10] or '1900-01-01'
    file_name = f"COMTRADE-FINAL-CA{reporter.zfill(3)}{period}{cls}[{pub_date}].gz"
    local_gz = os.path.join(year_cache, file_name)
    file_desc = f"[{year}-{idx}] {reporter}"

    if not (skip_existing_download and os.path.exists(local_gz) and os.path.getsize(local_gz) > 0 and is_valid_gz(local_gz)):
        if os.path.exists(local_gz):
            try:
                os.remove(local_gz)
            except OSError:
                pass
        t0 = time.time()
        log(f"⬇ {file_desc} 下载 {file_name}")
        ok, err_detail = download_file(file_url, local_gz)
        if not ok:
            log(f"❌ {file_desc} 下载失败: {err_detail}")
            return 'failed', 0, f'download failed: {file_name} ({err_detail})'
        size_mb = os.path.getsize(local_gz) / (1024 * 1024)
        log(f"✅ {file_desc} 下载完成 ({time.time() - t0:.0f}s, {size_mb:.1f}MB)")

    temp_csv = os.path.join(temp_dir, f'part_{idx:04d}.csv')

    if not is_valid_gz(local_gz):
        return 'failed', 0, f'corrupted gz (invalid magic): {file_name}'

    try:
        t0 = time.time()
        log(f"🔄 {file_desc} 处理 {file_name}")
        rows_out = transform_and_write(
            local_gz,
            temp_csv,
            hs_set,
            iso_map,
            name_map,
            valid_iso3,
            filter_partner_iso3,
        )
        elapsed = time.time() - t0

        if rows_out == 0:
            if os.path.exists(temp_csv):
                os.remove(temp_csv)
            log(f"⏭ {file_desc} 无匹配数据 ({elapsed:.0f}s)")
        else:
            log(f"📊 {file_desc} 匹配 {rows_out} 行 ({elapsed:.0f}s)")

        if delete_gz_after_process and os.path.exists(local_gz):
            os.remove(local_gz)

        return 'ok', rows_out, temp_csv if rows_out > 0 else ''

    except Exception as e:
        err_msg = str(e)
        if 'Compressed file ended before' in err_msg or 'invalid gzip' in err_msg:
            if os.path.exists(local_gz):
                try:
                    os.remove(local_gz)
                except OSError:
                    pass
            return 'failed', 0, f'{file_name}: gzip corrupted, deleted for retry'
        return 'failed', 0, f'{file_name}: {e}'


def merge_temp_parts(year_out_file: str, part_files: List[str]) -> None:
    expected_header = ','.join(OUTPUT_COLUMNS)
    with open(year_out_file, 'a', encoding='utf-8') as out_f:
        for p in part_files:
            if not p or not os.path.exists(p):
                continue
            with open(p, 'r', encoding='utf-8') as in_f:
                first_line = in_f.readline()
                if first_line and first_line.rstrip('\r\n') != expected_header:
                    out_f.write(first_line)
                shutil.copyfileobj(in_f, out_f)


def remove_repeated_header_rows(csv_path: str) -> int:
    temp_path = f'{csv_path}.cleaning'
    removed = 0
    header = None

    with open(csv_path, 'r', encoding='utf-8', newline='') as in_f, open(temp_path, 'w', encoding='utf-8', newline='') as out_f:
        for line_no, line in enumerate(in_f, start=1):
            if line_no == 1:
                header = line.rstrip('\r\n')
                out_f.write(line)
                continue
            if line.rstrip('\r\n') == header:
                removed += 1
                continue
            out_f.write(line)

    os.replace(temp_path, csv_path)
    return removed


def process_year(
    year: int,
    cache_dir: str,
    output_dir: str,
    valid_iso3: Set[str],
    iso_map: Dict[str, str],
    name_map: Dict[str, str],
    hs_set: Set[str],
    skip_existing_download: bool,
    delete_gz_after_process: bool,
    workers: int,
    chunk_size: int,
    progress_callback: Optional[callable] = None,
    status_callback: Optional[callable] = None,
    stop_event: Optional[threading.Event] = None,
    reporter_iso3: Optional[Set[str]] = None,
    filter_partner_iso3: bool = True,
) -> Tuple[int, int, int]:
    year_cache = os.path.join(cache_dir, str(year))
    year_out_file = os.path.join(output_dir, f'{year}_all_data.csv')
    temp_dir = os.path.join(output_dir, '_tmp_parts', str(year))

    ensure_dir(year_cache)
    ensure_dir(output_dir)
    ensure_dir(temp_dir)

    if status_callback:
        status_callback(year, 'initializing', f'{year} 年：准备输出文件和临时目录')
    pd.DataFrame(columns=OUTPUT_COLUMNS).to_csv(year_out_file, index=False)

    if status_callback:
        status_callback(year, 'listing', f'{year} 年：正在获取 UN Comtrade bulk 文件列表')
    files = list_bulk_files_for_year(year)
    if reporter_iso3:
        files = [
            item for item in files
            if iso_map.get(normalize_code(item.get('reporterCode')), '') in reporter_iso3
        ]
    total_files = len(files)
    log(f"{year} 年 bulk 文件数: {total_files} | workers={workers} | chunk_size={chunk_size}")
    if status_callback:
        status_callback(year, 'processing', f'{year} 年：找到 {total_files} 个 bulk 文件，开始下载并处理')

    downloaded_ok = 0
    downloaded_fail = 0
    total_rows = 0
    part_files: List[str] = []
    failed_items: List[Tuple[int, dict]] = []

    with ThreadPoolExecutor(max_workers=workers) as executor:
        futures = {
            executor.submit(
                process_one_file,
                idx,
                item,
                year,
                year_cache,
                temp_dir,
                    hs_set,
                    iso_map,
                    name_map,
                    valid_iso3,
                    skip_existing_download,
                    delete_gz_after_process,
                    chunk_size,
                    filter_partner_iso3,
                ): (idx, item)
            for idx, item in enumerate(files, start=1)
        }

        completed_count = 0
        with tqdm(total=len(futures), desc=f'{year}年', unit='file') as pbar:
            for fut in as_completed(futures):
                if stop_event and stop_event.is_set():
                    log("检测到停止信号，正在取消剩余任务...")
                    executor.shutdown(wait=False, cancel_futures=True)
                    break
                    
                idx_item = futures[fut]
                status, rows, meta = fut.result()
                completed_count += 1
                
                if progress_callback:
                    file_name = meta if status == 'ok' and meta else 'unknown'
                    progress_callback(file_name, completed_count, total_files)
                
                if status == 'ok':
                    downloaded_ok += 1
                    total_rows += rows
                    if meta:
                        part_files.append(meta)
                    if status_callback:
                        status_callback(
                            year,
                            'processing',
                            f'{year} 年：已完成 {completed_count}/{total_files} 个 bulk 文件，本文件输出 {rows} 行，累计 {total_rows} 行'
                        )
                else:
                    downloaded_fail += 1
                    failed_items.append(idx_item)
                    log(f"文件处理失败: {meta}")
                    if status_callback:
                        status_callback(
                            year,
                            'processing',
                            f'{year} 年：已完成 {completed_count}/{total_files} 个 bulk 文件，本文件失败：{meta}'
                        )
                pbar.update(1)

    for retry_round in range(1, FAILED_RETRY_ROUNDS + 1):
        if not failed_items:
            break
        if stop_event and stop_event.is_set():
            break

        retry_count = len(failed_items)
        log(f"{year} 年第 {retry_round} 轮重试：共 {retry_count} 个失败文件")
        if status_callback:
            status_callback(year, 'retrying', f'{year} 年：第 {retry_round} 轮重试 {retry_count} 个失败文件')

        time.sleep(min(MAX_BACKOFF, BASE_BACKOFF * (2 ** (retry_round - 1))))

        still_failed: List[Tuple[int, dict]] = []
        with ThreadPoolExecutor(max_workers=FAILED_RETRY_WORKERS) as retry_executor:
            retry_futures = {
                retry_executor.submit(
                    process_one_file,
                    idx,
                    item,
                    year,
                    year_cache,
                    temp_dir,
                    hs_set,
                    iso_map,
                    name_map,
                    valid_iso3,
                    False,
                    delete_gz_after_process,
                    chunk_size,
                    filter_partner_iso3,
                ): (idx, item)
                for idx, item in failed_items
            }
            for fut in as_completed(retry_futures):
                if stop_event and stop_event.is_set():
                    retry_executor.shutdown(wait=False, cancel_futures=True)
                    break
                status, rows, meta = fut.result()
                if status == 'ok':
                    downloaded_ok += 1
                    downloaded_fail -= 1
                    total_rows += rows
                    if meta:
                        part_files.append(meta)
                    log(f"{year} 年重试成功: {meta}")
                else:
                    still_failed.append(retry_futures[fut])
                    log(f"{year} 年重试仍失败: {meta}")

        failed_items = still_failed
        if failed_items:
            log(f"{year} 年第 {retry_round} 轮重试后仍有 {len(failed_items)} 个失败文件")

    if failed_items:
        log(f"{year} 年最终仍有 {len(failed_items)} 个文件下载失败:")
        for idx, item in failed_items:
            reporter = normalize_code(item.get('reporterCode')) or 'UNK'
            log(f"  - [{idx}] reporter={reporter}, fileUrl={item.get('fileUrl', 'N/A')[:100]}")

    if stop_event is None or not stop_event.is_set():
        if status_callback:
            status_callback(year, 'merging', f'{year} 年：正在合并 {len(part_files)} 个临时结果文件')
        part_files.sort()
        merge_temp_parts(year_out_file, part_files)
        removed_headers = remove_repeated_header_rows(year_out_file)
        if removed_headers:
            log(f"{year} 年清理重复表头行: {removed_headers}")
            if status_callback:
                status_callback(year, 'merging', f'{year} 年：已清理 {removed_headers} 行重复表头')

        if status_callback:
            status_callback(year, 'cleanup', f'{year} 年：合并完成，正在清理临时文件')
        for p in part_files:
            try:
                os.remove(p)
            except OSError:
                pass
        try:
            os.rmdir(temp_dir)
        except OSError:
            pass
        if status_callback:
            status_callback(year, 'completed', f'{year} 年：处理完成，成功 {downloaded_ok} 个文件，失败 {downloaded_fail} 个文件，输出 {total_rows} 行')

    return downloaded_ok, downloaded_fail, total_rows


def main() -> None:
    # Default paths
    default_cmd_code_file = os.path.join(PROJECT_ROOT, '配置文件', 'all_unique_cmdCode.csv')
    default_output_dir = OUTPUT_DIR
    default_year_start = 2005
    default_year_end = 2024
    default_workers = DEFAULT_WORKERS
    default_year_workers = DEFAULT_YEAR_WORKERS
    default_chunk_size = DEFAULT_CHUNK_SIZE
    default_skip_existing_download = True
    default_delete_gz_after_process = False
    default_cache_dir = None

    print('=' * 80)
    print('UN Comtrade Bulk 并行下载器（输出格式对齐 parallel）')
    print('请输入配置参数（直接回车使用默认值）')
    print('=' * 80)

    # Get user inputs with defaults
    input_cmd_code_file = input(f'cmdCode 配置文件路径 [默认: {default_cmd_code_file}]: ').strip()
    input_output_dir = input(f'输出目录路径 [默认: {default_output_dir}]: ').strip()
    input_year_start = input(f'起始年份 [默认: {default_year_start}]: ').strip()
    input_year_end = input(f'结束年份 [默认: {default_year_end}]: ').strip()
    input_workers = input(f'单年内并行线程数 [默认: {default_workers}]: ').strip()
    input_year_workers = input(f'同时并行处理的年数 [默认: {default_year_workers}]: ').strip()
    input_chunk_size = input(f'分块大小 [默认: {default_chunk_size}]: ').strip()
    input_skip_download = input(f'跳过已存在的下载? (y/n) [默认: {"y" if default_skip_existing_download else "n"}]: ').strip().lower()
    input_delete_gz = input(f'处理完成后删除缓存 gz? (y/n) [默认: {"y" if default_delete_gz_after_process else "n"}]: ').strip().lower()
    input_cache_dir = input(f'缓存目录 [默认: 输出目录下的 bulk_cache_parallel]: ').strip()
    input_existing_dir = input(f'已下载 cmdCode 的目录（用于去重，直接回车跳过） [默认: 跳过去重]: ').strip()

    # Apply user inputs or defaults
    cmd_code_file = input_cmd_code_file if input_cmd_code_file else default_cmd_code_file
    output_dir = input_output_dir if input_output_dir else default_output_dir
    year_start = int(input_year_start) if input_year_start else default_year_start
    year_end = int(input_year_end) if input_year_end else default_year_end
    workers = int(input_workers) if input_workers else default_workers
    year_workers = int(input_year_workers) if input_year_workers else default_year_workers
    chunk_size = int(input_chunk_size) if input_chunk_size else default_chunk_size
    skip_existing_download = input_skip_download not in ['n', 'no'] if input_skip_download else default_skip_existing_download
    delete_gz_after_process = input_delete_gz in ['y', 'yes'] if input_delete_gz else default_delete_gz_after_process
    cache_dir = input_cache_dir if input_cache_dir else default_cache_dir
    existing_dir = input_existing_dir if input_existing_dir else None

    if not os.path.exists(cmd_code_file):
        raise FileNotFoundError(f"cmdCode 文件不存在: {cmd_code_file}")
    if not output_dir:
        raise ValueError("输出路径不能为空")

    # Set default cache directory if not provided
    if cache_dir is None:
        cache_dir = os.path.join(output_dir, 'bulk_cache_parallel')

    valid_iso3, iso_map, name_map, hs_set = load_reference_data(cmd_code_file)

    # Check for existing cmdCode files in user-specified directory
    if existing_dir:
        if os.path.isdir(existing_dir):
            existing_codes = find_existing_cmd_codes(existing_dir)
            if existing_codes:
                duplicate_codes = hs_set & existing_codes
                if duplicate_codes:
                    print(f"\n{'!' * 60}")
                    print(f"检测到 {len(duplicate_codes)} 个 cmdCode 已存在于 {existing_dir}/sort_by_cmdCode/ 目录中:")
                    for code in sorted(duplicate_codes):
                        print(f"  - {code}")
                    print(f"\n这些 cmdCode 将被跳过，不会重复下载")
                    print(f"{'!' * 60}\n")
                    hs_set -= duplicate_codes

                    if not hs_set:
                        print("所有 cmdCode 均已存在，无需下载。程序退出。")
                        return
                else:
                    print(f"未检测到与 {existing_dir}/sort_by_cmdCode/ 目录重复的 cmdCode")
            else:
                print(f"指定目录 {existing_dir}/sort_by_cmdCode/ 中没有已存在的 cmdCode 文件")
        else:
            print(f"⚠️ 指定的已下载目录不存在: {existing_dir}，跳过去重检查")
    else:
        print("未指定已下载目录，跳过去重检查")

    log('=' * 80)
    log('UN Comtrade Bulk 并行下载器（输出格式对齐 parallel）')
    log(f"年份范围: {year_start}-{year_end}")
    log(f"目标HS数量: {len(hs_set)}")
    log(f"输出目录: {output_dir}")
    log(f"Bulk缓存目录: {cache_dir}")
    log(f"并行线程: {workers} | 并行年数: {year_workers} | chunk_size: {chunk_size}")
    log(f"口径对齐: flowCode={sorted(ALIGNED_FLOW_CODES)}, customsCode={ALIGNED_CUSTOMS_CODE}, motCode={ALIGNED_MOT_CODE}")
    log("国家过滤: 严格国家列表（不含 W00）")
    log('=' * 80)

    years = list(range(year_start, year_end + 1))
    all_ok = 0
    all_fail = 0
    all_rows = 0
    results_lock = threading.Lock()

    def process_one_year(year: int) -> Tuple[int, int, int]:
        start_t = time.time()
        log(f"开始处理 {year} 年...")
        ok, fail, rows = process_year(
            year,
            cache_dir=cache_dir,
            output_dir=output_dir,
            valid_iso3=valid_iso3,
            iso_map=iso_map,
            name_map=name_map,
            hs_set=hs_set,
            skip_existing_download=skip_existing_download,
            delete_gz_after_process=delete_gz_after_process,
            workers=max(1, workers),
            chunk_size=max(50000, chunk_size),
        )
        elapsed = (time.time() - start_t) / 60.0
        log(f"{year} 年完成: 文件成功 {ok}, 失败 {fail}, 输出行数 {rows}, 耗时 {elapsed:.1f} 分钟")
        
        with results_lock:
            nonlocal all_ok, all_fail, all_rows
            all_ok += ok
            all_fail += fail
            all_rows += rows
        return ok, fail, rows

    with ThreadPoolExecutor(max_workers=year_workers) as year_executor:
        futures = {year_executor.submit(process_one_year, year): year for year in years}
        for fut in as_completed(futures):
            fut.result()

    log('\n' + '=' * 80)
    log('全部年份处理完成')
    log(f"总文件成功: {all_ok}")
    log(f"总文件失败: {all_fail}")
    log(f"总输出行数: {all_rows}")
    log('=' * 80)
    
    # 按年份下载完成后，对输出目录中的 CSV 文件按 cmdCode 重组
    csv_files = [
        f for f in os.listdir(output_dir)
        if f.endswith('.csv') and not f.startswith('._')
        and f != 'all_years_data.csv'
    ]
    if not csv_files:
        log("输出目录中没有找到下载的 CSV 文件，跳过重组步骤")
    else:
        log(f"输出目录中有 {len(csv_files)} 个 CSV 文件，开始按 cmdCode 重组...")
        reorganize_script = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'reorganize_by_cmdCode.py')
        output_subdir = os.path.join(output_dir, 'sort_by_cmdCode')

        if not os.path.exists(reorganize_script):
            log(f"重组脚本不存在: {reorganize_script}，跳过重组步骤")
        else:
            reorganize_ok = False
            try:
                result = subprocess.run(
                    [
                        sys.executable, str(reorganize_script),
                        '--input', str(output_dir),
                        '--output', str(output_subdir),
                        '--chunk-size', str(DEFAULT_CHUNK_SIZE),
                    ],
                    check=True,
                    capture_output=True,
                    text=True,
                    timeout=3600,
                )
                stdout_msg = result.stdout.strip() if result.stdout else ''
                if stdout_msg:
                    log(f"重组输出: {stdout_msg[-500:]}")
                log("按 cmdCode 重组数据完成")
                reorganize_ok = True
            except subprocess.CalledProcessError as e:
                stderr_msg = e.stderr.strip() if e.stderr else str(e)
                log(f"重组脚本执行失败 (exit code {e.returncode}): {stderr_msg[:500]}")
            except subprocess.TimeoutExpired:
                log("重组脚本执行超时（超过3600秒）")
            except FileNotFoundError as e:
                log(f"无法启动重组脚本: {e}")
            except Exception as e:
                log(f"重组过程出错: {str(e)}")

            if reorganize_ok:
                # 验证重组输出，然后删除原始年份 CSV 文件
                if os.path.isdir(output_subdir):
                    cmd_files = [f for f in os.listdir(output_subdir)
                                 if f.endswith('.csv') and not f.startswith('._')]
                    if cmd_files:
                        log(f"重组验证通过：生成 {len(cmd_files)} 个 cmdCode 文件")
                        deleted_count = 0
                        for f in csv_files:
                            fp = os.path.join(output_dir, f)
                            try:
                                os.remove(fp)
                                deleted_count += 1
                            except PermissionError:
                                log(f"删除文件失败（权限不足）: {f}")
                            except OSError as e:
                                log(f"删除文件失败: {f} - {e}")
                        log(f"已删除 {deleted_count} 个原始年份 CSV 文件")
                    else:
                        log("重组验证失败：输出目录中没有生成 CSV 文件，保留原始文件")
                else:
                    log("重组验证失败：输出目录不存在，保留原始文件")


if __name__ == '__main__':
    main()
