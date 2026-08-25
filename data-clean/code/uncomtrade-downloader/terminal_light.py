#!/usr/bin/env python3
"""
UN Comtrade 轻量下载器（命令行终端版）

本脚本从网页轻量下载版 `web/download_web_light.py` 中抽象而来，
保留其核心逻辑（直接调用 UN Comtrade Data API 逐条查询 + 口径对齐），
做成一个不依赖父目录其它模块的、可直接运行的独立终端脚本。

核心逻辑：
  - fetch_data(year, cmd_code, ...): 按 (年, cmdCode, 贸易流) 分页拉取 API 原始数据
  - align_record(row):               将原始记录对齐成统一输出列（flowCode=M/X/RM/RX 等口径）
  - load_reference_data():           读取国家列表，做 ISO/名称映射与有效国家过滤
  - 将结果写出为 {year}_all_data.csv

用法示例：
  # 使用默认配置（年份 2005-2025，铝产品 + 塑料产品 HS 代码）
  python3 terminal_light.py

  # 指定年份范围与产品 HS 代码文件
  python3 terminal_light.py --year-start 2010 --year-end 2020 \
      --hs-file /path/to/铝产品贸易代码.csv \
      --output ./output/download

  # 关闭严格国家过滤（保留 W00 等聚合国家）
  python3 terminal_light.py --no-strict-country
"""

import argparse
import csv
import json
import os
import re
import sys
import time
from datetime import datetime
from typing import Dict, Iterable, List, Optional, Set, Tuple

import pandas as pd
import urllib3

# --------------------------------------------------------------------------
# 配置（原 web/download_web_light.py / config.py 中的相关常量，内联到此脚本）
# --------------------------------------------------------------------------
# UN Comtrade API 订阅密钥
SUBSCRIPTION_KEY = '4acd7ac0c9bf4581b38628c7ac762d41'

# 本脚本所在目录 = data-clean/code/uncomtrade-downloader/terminal_light.py
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CODE_ROOT = BASE_DIR          # 自包含后，脚本即为代码根
PROJECT_ROOT = os.path.dirname(CODE_ROOT)

# 参考文件与输出目录的默认路径（与项目结构保持一致）
CONFIG_DIR = os.path.join(CODE_ROOT, '配置文件')
COUNTRY_FILE = os.path.join(CONFIG_DIR, '国家列表.csv')        # 国家列表 CSV
ALUMINUM_HS_FILE = os.path.join(CODE_ROOT, 'csv_data', '铝产品贸易代码.csv')
PLASTIC_HS_FILE = os.path.join(CODE_ROOT, 'csv_data', '塑料产品贸易代码.csv')
DEFAULT_OUTPUT_DIR = os.path.join(PROJECT_ROOT, 'output', 'download')

CLASSIFICATION_CODE = 'HS'
API_SLEEP_INTERVAL = 0.5      # API 调用间隔（秒），控制频率避免被封
MAX_RECORDS_PER_CALL = 250000

# 口径对齐常量
ALIGNED_FLOW_CODES = {'M', 'X', 'RM', 'RX'}
ALIGNED_CUSTOMS_CODE = 'C00'
ALIGNED_MOT_CODE = '0'

FLOW_DESC = {'M': 'Import', 'X': 'Export', 'RM': 'Re-import', 'RX': 'Re-export'}
CUSTOMS_DESC = {'C00': 'TOTAL CPC'}
MOT_DESC = {'0': 'TOTAL MOT'}

# 输出列（对齐 bulk 并行下载器的输出格式）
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

# HTTP 重试参数
MAX_RETRIES = 6
BASE_BACKOFF = 2.0
MAX_BACKOFF = 120.0

HTTP = urllib3.PoolManager(
    num_pools=16,
    maxsize=64,
    block=True,
    timeout=urllib3.Timeout(connect=30, read=300),
)


# --------------------------------------------------------------------------
# 工具函数
# --------------------------------------------------------------------------
def log(msg: str) -> None:
    ts = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    print(f"[{ts}] {msg}", flush=True)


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
    return int(m.group(1)) if m else None


def request_json(url: str, fields: Dict[str, str],
                 expected: Iterable[int] = (200,)) -> Tuple[Optional[dict], int, str]:
    last_status, last_text = 0, ''
    for attempt in range(MAX_RETRIES):
        resp = HTTP.request('GET', url, fields=fields, timeout=120)
        status = resp.status
        text = resp.data.decode('utf-8', errors='ignore') if resp.data else ''
        last_status, last_text = status, text

        if status in expected:
            try:
                return json.loads(text), status, text
            except json.JSONDecodeError:
                return None, status, text

        if status in (429, 500, 502, 503, 504):
            retry_after = parse_retry_after_seconds(text)
            wait_s = retry_after if retry_after is not None \
                else min(MAX_BACKOFF, BASE_BACKOFF * (2 ** attempt))
            log(f"HTTP {status}，等待 {wait_s}s 后重试 ({attempt + 1}/{MAX_RETRIES})")
            time.sleep(wait_s)
            continue
        break
    return None, last_status, last_text


# --------------------------------------------------------------------------
# 参考国家数据加载（原 download_trade_data_bulk_parallel.load_reference_data）
# --------------------------------------------------------------------------
def load_reference_data() -> Tuple[Set[str], Dict[str, str], Dict[str, str], Set[str]]:
    country_df = pd.read_csv(COUNTRY_FILE)
    iso_map: Dict[str, str] = {}
    name_map: Dict[str, str] = {}
    for _, row in country_df.iterrows():
        code = normalize_code(row.get('M49'))
        if code:
            iso_map[code] = normalize_code(row.get('ISO3'))
            name_map[code] = normalize_code(row.get('Country'))

    valid_iso3 = set(country_df['ISO3'].dropna().astype(str).str.strip().tolist())
    return valid_iso3, iso_map, name_map, set()


# --------------------------------------------------------------------------
# 核心逻辑：从网页轻量版 download_web_light.py 抽取
# --------------------------------------------------------------------------
def fetch_data(year: int, cmd_code: str, reporter_code: Optional[str] = None,
               partner_code: Optional[str] = None,
               flow_codes: Tuple[str, ...] = ('M', 'X'),
               freq: str = 'A') -> List[dict]:
    """按 (年份, cmdCode, 各贸易流) 分页拉取 UN Comtrade Data API 数据。

    返回经口径过滤后的原始 record 列表。
    """
    all_data: List[dict] = []
    for flow in flow_codes:
        offset = 0
        while True:
            time.sleep(API_SLEEP_INTERVAL)
            fields = {
                'subscription-key': SUBSCRIPTION_KEY,
                'freq': freq,
                'px': CLASSIFICATION_CODE,
                'ps': str(year),
                'r': reporter_code or 'all',
                'p': partner_code or 'all',
                'rg': flow,
                'cc': cmd_code,
                'max': str(MAX_RECORDS_PER_CALL),
                'offset': str(offset),
                'fmt': 'json',
            }
            payload, status, text = request_json(
                'https://comtradeapi.un.org/data/v1/get/tariffline',
                fields=fields,
                expected=(200,),
            )
            if payload is None:
                log(f"  API 查询失败 year={year} cmdCode={cmd_code} flow={flow} "
                    f"status={status}")
                break

            records = payload.get('data', []) or []
            # 口径过滤：仅保留对齐口径内的 flow/customs/mot（轻量版仅需保证 flow 在口径内）
            records = [r for r in records if str(r.get('flowCode', '')).upper() in ALIGNED_FLOW_CODES]
            all_data.extend(records)

            total = payload.get('datasetCount')
            if total is not None:
                try:
                    total = int(total)
                except (TypeError, ValueError):
                    total = None
            if not records or total is None or offset + len(records) >= total:
                break
            offset += len(records)
    return all_data


def align_record(row: dict, iso_map: Dict[str, str],
                 name_map: Dict[str, str]) -> dict:
    """将单条原始 record 对齐成统一输出列（与 bulk 版口径一致）。"""
    reporter_code = normalize_code(row.get('reporterCode'))
    partner_code = normalize_code(row.get('partnerCode'))
    partner2_code = normalize_code(row.get('partner2Code'))
    flow_code = normalize_code(row.get('flowCode')).upper()
    customs_code = normalize_code(row.get('customsCode')) or ALIGNED_CUSTOMS_CODE
    mot_code = normalize_code(row.get('motCode')) or ALIGNED_MOT_CODE
    cmd_code = normalize_code(row.get('cmdCode'))
    is_leaf = normalize_code(row.get('isLeaf'))
    if is_leaf == '':
        is_leaf = 'True' if cmd_code else ''
    aggr_level = normalize_code(row.get('aggrLevel'))
    if aggr_level == '':
        aggr_level = str(len(re.sub(r'\D', '', cmd_code)))

    def to_bool(v: object) -> str:
        s = normalize_code(v).lower()
        return 'True' if s in ('1', 'true') else ('False' if s in ('0', 'false') else '')

    return {
        'typeCode': normalize_code(row.get('typeCode')),
        'freqCode': normalize_code(row.get('freqCode')),
        'refPeriodId': normalize_code(row.get('refPeriodId')),
        'refYear': normalize_code(row.get('refYear')),
        'refMonth': normalize_code(row.get('refMonth')),
        'period': normalize_code(row.get('period')),
        'reporterCode': reporter_code,
        'reporterISO': iso_map.get(reporter_code, ''),
        'reporterDesc': name_map.get(reporter_code, ''),
        'flowCode': flow_code,
        'flowDesc': FLOW_DESC.get(flow_code, ''),
        'partnerCode': partner_code,
        'partnerISO': iso_map.get(partner_code, ''),
        'partnerDesc': name_map.get(partner_code, ''),
        'partner2Code': partner2_code,
        'partner2ISO': iso_map.get(partner2_code, ''),
        'partner2Desc': name_map.get(partner2_code, ''),
        'classificationCode': normalize_code(row.get('classificationCode')),
        'classificationSearchCode': normalize_code(row.get('classificationSearchCode')),
        'isOriginalClassification': to_bool(row.get('isOriginalClassification')),
        'cmdCode': cmd_code,
        'cmdDesc': normalize_code(row.get('cmdDesc')),
        'aggrLevel': aggr_level,
        'isLeaf': is_leaf,
        'customsCode': customs_code,
        'customsDesc': CUSTOMS_DESC.get(customs_code, ''),
        'mosCode': normalize_code(row.get('mosCode')),
        'motCode': mot_code,
        'motDesc': MOT_DESC.get(mot_code, ''),
        'qtyUnitCode': normalize_code(row.get('qtyUnitCode')),
        'qtyUnitAbbr': normalize_code(row.get('qtyUnitAbbr')),
        'qty': normalize_code(row.get('qty')),
        'isQtyEstimated': to_bool(row.get('isQtyEstimated')),
        'altQtyUnitCode': normalize_code(row.get('altQtyUnitCode')),
        'altQtyUnitAbbr': normalize_code(row.get('altQtyUnitAbbr')),
        'altQty': normalize_code(row.get('altQty')),
        'isAltQtyEstimated': to_bool(row.get('isAltQtyEstimated')),
        'netWgt': normalize_code(row.get('netWgt')),
        'isNetWgtEstimated': to_bool(row.get('isNetWgtEstimated')),
        'grossWgt': normalize_code(row.get('grossWgt')),
        'isGrossWgtEstimated': to_bool(row.get('isGrossWgtEstimated')),
        'cifvalue': normalize_code(row.get('cifvalue') or row.get('CIFValue')),
        'fobvalue': normalize_code(row.get('fobvalue') or row.get('FOBValue')),
        'primaryValue': normalize_code(row.get('primaryValue')),
        'legacyEstimationFlag': normalize_code(row.get('legacyEstimationFlag')),
        'isReported': to_bool(row.get('isReported')),
        'isAggregate': to_bool(row.get('isAggregate')),
    }


# --------------------------------------------------------------------------
# 主流程
# --------------------------------------------------------------------------
def load_hs_codes(hs_files: List[str]) -> Set[str]:
    hs_set: Set[str] = set()
    for f in hs_files:
        if not f or not os.path.exists(f):
            log(f"警告：HS 代码文件不存在，已跳过: {f}")
            continue
        df = pd.read_csv(f)
        if 'cmdCode' in df.columns:
            for c in df['cmdCode'].dropna().unique():
                hs = normalize_code(c)
                if hs:
                    hs_set.add(hs)
    return hs_set


def process_year(year: int, hs_set: Set[str], valid_iso3: Set[str],
                 iso_map: Dict[str, str], name_map: Dict[str, str],
                 output_dir: str, strict_country: bool) -> int:
    os.makedirs(output_dir, exist_ok=True)
    out_file = os.path.join(output_dir, f'{year}_all_data.csv')

    total_rows = 0
    with open(out_file, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=OUTPUT_COLUMNS)
        writer.writeheader()
        for cmd_code in sorted(hs_set):
            records = fetch_data(year, cmd_code, flow_codes=('M', 'X'))
            for row in records:
                aligned = align_record(row, iso_map, name_map)
                if strict_country:
                    if aligned['reporterISO'] not in valid_iso3 \
                            or aligned['partnerISO'] not in valid_iso3:
                        continue
                writer.writerow(aligned)
                total_rows += 1
            log(f"  {year} 年 cmdCode={cmd_code}: 已写入累计 {total_rows} 行")
    log(f"{year} 年完成，输出 {total_rows} 行 -> {out_file}")
    return total_rows


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description='UN Comtrade 轻量下载器（终端版，源自网页轻量下载）')
    p.add_argument('--year-start', type=int, default=2005,
                   help='起始年份（默认 2005）')
    p.add_argument('--year-end', type=int, default=2025,
                   help='结束年份（默认 2025）')
    p.add_argument('--hs-file', action='append', default=None,
                   help='HS 产品代码 CSV 文件（可多次指定；'
                        '默认使用铝产品 + 塑料产品代码）')
    p.add_argument('--output', default=DEFAULT_OUTPUT_DIR,
                   help='输出目录（默认 data-clean/output/download）')
    p.add_argument('--freq', default='A', choices=['A', 'M'],
                   help='频率 A=年度, M=月度（默认 A）')
    p.add_argument('--flow', default='M,X',
                   help='贸易流，逗号分隔 M/X/RM/RX（默认 M,X）')
    p.add_argument('--no-strict-country', action='store_true',
                   help='关闭严格国家过滤（保留 W00 等聚合国家）')
    p.add_argument('--country-file', default=COUNTRY_FILE,
                   help='国家列表 CSV 路径')
    return p.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> None:
    args = parse_args(argv)

    global COUNTRY_FILE
    COUNTRY_FILE = args.country_file
    if not os.path.exists(COUNTRY_FILE):
        log(f"错误：国家列表文件不存在: {COUNTRY_FILE}")
        sys.exit(1)

    hs_files = args.hs_file or [ALUMINUM_HS_FILE, PLASTIC_HS_FILE]
    hs_set = load_hs_codes(hs_files)
    if not hs_set:
        log("错误：未加载到任何 HS 代码，请检查 --hs-file 参数")
        sys.exit(1)

    valid_iso3, iso_map, name_map, _ = load_reference_data()
    flow_codes = tuple(c.strip().upper() for c in args.flow.split(',') if c.strip())

    log('=' * 80)
    log('UN Comtrade 轻量下载器（终端版，源自网页轻量下载）')
    log(f"年份范围: {args.year_start}-{args.year_end}")
    log(f"目标 HS 数量: {len(hs_set)}")
    log(f"输出目录: {args.output}")
    log(f"频率: {args.freq} | 贸易流: {flow_codes}")
    log(f"严格国家过滤: {not args.no_strict_country}")
    log('=' * 80)

    os.makedirs(args.output, exist_ok=True)
    grand_total = 0
    for year in range(args.year_start, args.year_end + 1):
        t0 = time.time()
        rows = process_year(
            year, hs_set, valid_iso3, iso_map, name_map,
            args.output, strict_country=not args.no_strict_country)
        grand_total += rows
        log(f"{year} 年耗时 {(time.time() - t0) / 60.0:.1f} 分钟")

    log('=' * 80)
    log(f"全部完成，总输出行数: {grand_total}")
    log('=' * 80)


if __name__ == '__main__':
    main()
