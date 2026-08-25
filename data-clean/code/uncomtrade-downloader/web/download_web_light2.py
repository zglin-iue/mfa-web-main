#!/usr/bin/env python3
"""UN Comtrade 轻量版下载器 —— 终端命令行版（无网页界面）

与 download_web_light.py 共享同一套核心下载/对齐/重组逻辑，但：
  * 不启动 Flask，不占用任何端口，可在终端直接 `python3 download_web_light2.py ...` 运行；
  * 与网页端(8080/8081)独立进程、互不干扰；
  * 默认输出目录使用 /Users/lzg/Desktop/output_cli/download，避免与网页端默认目录冲突。

用法示例：
  python3 download_web_light2.py -y 2024 -c "391510,391520,391530"
  python3 download_web_light2.py -y 2020-2024 -c "740200,260300" -n CHN,USA -o /tmp/myoutput
  python3 download_web_light2.py -y 2024 --cmd-file codes.csv --interval 2.0
"""

import os
import sys
import re
import io
import csv
import time
import json
import argparse
import tempfile
import subprocess
from datetime import datetime
from typing import Dict, List, Optional, Set, Tuple

import pandas as pd
import urllib3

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
MAX_RETRIES = 5
BASE_BACKOFF = 2.0
MAX_BACKOFF = 60.0
DEFAULT_OUTPUT = '/Users/lzg/Desktop/output_cli/download'

HTTP = urllib3.PoolManager(
    num_pools=4,
    maxsize=10,
    timeout=urllib3.Timeout(connect=30, read=120),
)


# ───────────────────────────── 日志 ─────────────────────────────
def log(message: str) -> None:
    ts = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    print(f'[{ts}] {message}', flush=True)


# ───────────────────────────── 参数解析 ─────────────────────────────
def resolve_download_output_dir(selected_path: str) -> str:
    raw_path = (selected_path or '').strip()
    if not raw_path:
        return DEFAULT_OUTPUT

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
    for code in re.split(r'[\s,;，；]+', cmd_input):
        code = code.strip()
        if code:
            if code.endswith('.0'):
                code = code[:-2]
            codes.append(code)
    return sorted(set(codes))


def normalize_uploaded_code(value):
    if pd.isna(value):
        return None
    text = str(value).strip().lstrip("'")
    if re.fullmatch(r'\d+\.0', text):
        text = text[:-2]
    return text or None


def extract_uploaded_cmd_codes(df):
    candidate_names = {
        'cmdcode', 'commoditycode', 'hscode', 'hs', 'hs6', 'productcode',
        '商品编码', '海关编码', '税则号', '编码',
    }
    for col in df.columns:
        normalized_name = re.sub(r'[\s_-]+', '', str(col).strip().lower())
        if normalized_name in candidate_names:
            values = [normalize_uploaded_code(value) for value in df[col].tolist()]
            return [value for value in values if value]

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
    return best_codes


def read_cmd_codes_from_file(path: str) -> List[str]:
    if path.lower().endswith('.xlsx'):
        df = pd.read_excel(path, dtype=str)
    else:
        raw = open(path, 'rb').read()
        df = None
        last_err = None
        for enc in ('utf-8-sig', 'utf-16', 'gb18030', 'cp1252'):
            try:
                text = raw.decode(enc)
            except UnicodeDecodeError as e:
                last_err = e
                continue
            try:
                try:
                    delimiter = csv.Sniffer().sniff(text[:4096], delimiters=',;\t|').delimiter
                except csv.Error:
                    delimiter = ','
                df = pd.read_csv(io.StringIO(text), sep=delimiter, engine='python', dtype=str)
                break
            except Exception as e:
                last_err = e
                continue
        if df is None:
            raise ValueError(f'CSV 无法解析: {last_err}')
    codes = extract_uploaded_cmd_codes(df)
    codes = list(dict.fromkeys(codes))
    if not codes:
        raise ValueError('文件中未找到有效的 HS Code')
    return codes


# ───────────────────────────── 核心下载逻辑 ─────────────────────────────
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
                log(f"HTTP {status}，等待 {wait_s}s 后重试 ({attempt + 1}/{MAX_RETRIES})")
                time.sleep(wait_s)
                continue

            return None, f'HTTP {status}: {text[:200]}'

        except (urllib3.exceptions.ProtocolError, urllib3.exceptions.HTTPError,
                ConnectionResetError, TimeoutError) as e:
            wait_s = min(MAX_BACKOFF, BASE_BACKOFF * (2 ** attempt))
            log(f"网络异常 {type(e).__name__}，等待 {wait_s}s 后重试")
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


def run_download(
    years: List[int],
    cmd_codes: List[str],
    countries: Set[str],
    output_dir: str,
    request_interval: float = 1.1,
    cmd_chunk_size: int = 20,
    year_chunk_size: int = 5,
) -> None:
    cmd_file = None
    try:
        log(f'开始轻量版(终端)下载，共 {len(years)} 年，{len(cmd_codes)} 个 cmdCode')
        log(f'输出目录: {output_dir}')

        tmp_dir = tempfile.mkdtemp(prefix='light2_')
        cmd_file = os.path.join(tmp_dir, 'light_cmd_codes.csv')
        with open(cmd_file, 'w') as f:
            f.write('cmdCode\n')
            for code in cmd_codes:
                f.write(f'{code}\n')

        valid_iso3, iso_map, name_map, hs_set = load_reference_data(cmd_file)
        log(f'参考数据加载完成，有效国家: {len(valid_iso3)}，cmdCode: {len(hs_set)}')

        if countries:
            valid_iso3 = valid_iso3.intersection(countries)
            log(f'国家筛选后: {len(valid_iso3)} 个国家 (仅过滤 reporter 维度)')

        cmd_list = sorted(hs_set)
        # 少量编码时逐个查询，进度更直观；大批量仍保留合并，避免请求数暴增。
        effective_cmd_chunk = 1 if len(cmd_list) <= 5 else cmd_chunk_size
        cmd_chunks = chunk_list(cmd_list, effective_cmd_chunk)
        year_chunks = chunk_list(years, year_chunk_size)
        total_queries = len(year_chunks) * len(cmd_chunks)
        query_count = 0
        all_records: List[dict] = []

        os.makedirs(output_dir, exist_ok=True)

        if effective_cmd_chunk == 1:
            log('小批量模式：按单个 cmdCode 逐个查询')
        else:
            log(f'批量模式：每次查询合并 {effective_cmd_chunk} 个 cmdCode')
        log(f'总查询数: {total_queries}，请求间隔: {request_interval}s')

        for yc in year_chunks:
            period_str = ','.join(str(y) for y in yc)
            for cc in cmd_chunks:
                query_count += 1
                cmd_str = ','.join(cc)
                desc = f'period={period_str}, cmd={cmd_str}'
                log(f'[{query_count}/{total_queries}] 查询: {desc}')

                data, err = fetch_data(period=period_str, cmd_codes=cmd_str)

                if data is None:
                    log(f'  查询失败: {err}')
                else:
                    matched = 0
                    for rec in data:
                        aligned = align_record(rec, iso_map, name_map, valid_iso3, hs_set)
                        if aligned:
                            all_records.append(aligned)
                            matched += 1
                    log(f'  返回 {len(data)} 条，匹配 {matched} 条')

                pct = round(query_count / total_queries * 100, 1)
                log(f'  进度 {pct}%，累计匹配 {len(all_records)} 条')

                if query_count < total_queries:
                    time.sleep(request_interval)

            # 每批年份查询完，立即写入该批年份的中间文件（中断也不丢已完成年份）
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
                    log(f'  → {y} 年已写入 {len(year_df)} 行 (中间文件)')

        if not all_records:
            log('查询完成，无匹配数据，不生成结果文件')
            return

        df = pd.DataFrame(all_records, columns=OUTPUT_COLUMNS)
        all_file = os.path.join(output_dir, 'all_years_data.csv')
        df.to_csv(all_file, index=False)
        log(f'全部数据: {len(df)} 行 → {all_file}')
        log('开始执行下载后自动重组(按 cmdCode 拆分)...')

        # ── 步骤1：验证下载文件 ──
        if not os.path.exists(all_file):
            raise FileNotFoundError(f"下载验证失败：输出文件不存在 {all_file}")
        file_size = os.path.getsize(all_file)
        if file_size == 0:
            raise ValueError("下载验证失败：输出文件为空")
        log(f'下载验证通过：文件大小 {file_size / 1024:.1f} KB')

        # ── 步骤2：执行重组脚本 ──
        reorganize_script = os.path.join(
            os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
            'reorganize_by_cmdCode.py'
        )
        output_subdir = os.path.join(output_dir, 'sort_by_cmdCode')
        if not os.path.exists(reorganize_script):
            raise FileNotFoundError(f"重组脚本不存在: {reorganize_script}")

        log('开始按 cmdCode 重组数据...')
        try:
            result = subprocess.run(
                [sys.executable, str(reorganize_script), '--input', str(all_file),
                 '--output', str(output_subdir)],
                check=True, capture_output=True, text=True, timeout=3600,
            )
            if result.stdout:
                log(f'重组输出: {result.stdout.strip()[-500:]}')
            log('按 cmdCode 重组数据完成')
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
        log(f'重组验证通过：生成 {len(cmd_files)} 个 cmdCode 文件')

        try:
            os.remove(all_file)
            log(f'已删除原始文件: {all_file}')
        except OSError as e:
            log(f'删除原始文件失败: {e}')

        log('========== 下载完成 ==========')
        log(f'总匹配行数: {len(df)}')
        log(f'结果目录: {output_subdir}')

    except Exception as e:
        log(f'错误: {str(e)}')
        import traceback
        traceback.print_exc()
        sys.exit(1)
    finally:
        if cmd_file and os.path.exists(cmd_file):
            try:
                os.remove(cmd_file)
                os.rmdir(os.path.dirname(cmd_file))
            except OSError:
                pass


# ───────────────────────────── 命令行入口 ─────────────────────────────
def main():
    parser = argparse.ArgumentParser(
        description='UN Comtrade 轻量版下载器(终端命令行版，无网页界面)',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=__doc__,
    )
    parser.add_argument('-y', '--years', required=True,
                        help='年份范围，例如 2024 / 2020-2024 / 2020,2022,2024')
    parser.add_argument('-c', '--cmd', default='',
                        help='cmdCode 列表，逗号/分号/空格分隔，例如 "391510,391520"')
    parser.add_argument('--cmd-file', default='',
                        help='从 CSV/XLSX 文件读取 cmdCode（与 -c 二选一或并用）')
    parser.add_argument('-n', '--countries', default='',
                        help='国家 ISO3 代码（可选，仅过滤 reporter 维度），逗号分隔，例如 CHN,USA')
    parser.add_argument('-o', '--output', default=DEFAULT_OUTPUT,
                        help=f'输出目录 (默认: {DEFAULT_OUTPUT})')
    parser.add_argument('--interval', type=float, default=1.1,
                        help='每次 API 请求之间的间隔秒数 (默认 1.1，多进程并发时建议调大)')
    parser.add_argument('--cmd-chunk', type=int, default=20,
                        help='批量模式每次合并的 cmdCode 数量 (默认 20，cmdCode<=5 时自动改为 1)')
    parser.add_argument('--year-chunk', type=int, default=5,
                        help='每批并发请求的年份数量 (默认 5)')
    args = parser.parse_args()

    years = parse_year_input(args.years)
    if not years:
        parser.error('无效的年份输入，请用 -y 指定，例如 2024 或 2020-2024')

    cmd_codes = parse_cmd_code_input(args.cmd)
    if args.cmd_file:
        try:
            cmd_codes += read_cmd_codes_from_file(args.cmd_file)
        except Exception as e:
            parser.error(f'读取 --cmd-file 失败: {e}')
    if not cmd_codes:
        parser.error('未提供任何 cmdCode，请用 -c 或 --cmd-file 指定')

    cmd_codes = sorted(set(cmd_codes))
    countries = {c.strip() for c in args.countries.split(',') if c.strip()} if args.countries else set()
    output_dir = resolve_download_output_dir(args.output)

    log('===== 参数确认 =====')
    log(f'年份: {years}')
    log(f'cmdCode 数量: {len(cmd_codes)}')
    log(f'国家筛选: {sorted(countries) if countries else "无(全部)"}')
    log(f'输出目录: {output_dir}')
    log(f'请求间隔: {args.interval}s')
    log('====================')

    run_download(
        years=years,
        cmd_codes=cmd_codes,
        countries=countries,
        output_dir=output_dir,
        request_interval=args.interval,
        cmd_chunk_size=args.cmd_chunk,
        year_chunk_size=args.year_chunk,
    )


if __name__ == '__main__':
    main()
