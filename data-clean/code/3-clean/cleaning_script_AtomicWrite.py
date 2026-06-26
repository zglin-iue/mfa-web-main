#!/usr/bin/env python3
"""
UN Comtrade 数据清洗脚本
对 sort_by_cmdCode 下 878 个 CSV 文件批量清洗

清洗策略:
  1. 跳过 reflow (flowCode=RM/RX)
  2. 异常检测: 镜像交叉验证 → SUV 偏离度 → 产品家族池统计量
  3. 修复: 镜像补值 → SUV 推算 → 池中位数推算 → 记录为 unresolved
  4. 保留所有行，标记动作

输出:
  sort_by_cmdCode_cleaned/  ← 清洗后 CSV (命名: 260600_clean.csv, 原始 47 列 + 6 个新增列)
  cleaning_logs/            ← 汇总报告
"""

import os
import sys
import json
import time
import logging
import subprocess
import importlib.util
import tempfile
import numpy as np
import pandas as pd
import urllib3
import config as app_config
from typing import Optional, Dict, List, Tuple, Any
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import datetime
from tqdm import tqdm
import multiprocessing

# Set multiprocessing start method to 'fork' on macOS to avoid FileNotFoundError
if sys.platform == 'darwin':
    multiprocessing.set_start_method('fork', force=True)

# =========================================================================
# 配置
# =========================================================================

SCRIPT_DIR = str(app_config.SCRIPT_DIR)
PROJECT_ROOT = str(app_config.PROJECT_ROOT)

DATA_DIR = str(app_config.DATA_DIR)
OUTPUT_DIR = str(app_config.OUTPUT_DIR)
CLEAN_LOG_DIR = str(app_config.CLEAN_LOG_DIR)
RELIABILITY_CACHE_FILE = str(app_config.RELIABILITY_CACHE_FILE)

SUV_FILE = str(app_config.SUV_FILE)
GET_SUV_SCRIPT = str(app_config.GET_SUV_SCRIPT)
CONVERSION_DIR = str(app_config.CONVERSION_DIR)
QTY_UNIT_MAPPING_FILE = str(app_config.QTY_UNIT_MAPPING_FILE)

COMTRADE_API_KEY = app_config.COMTRADE_API_KEY
CIF_RATE = app_config.CIF_RATE
SUV_API_RATE_LIMIT = app_config.SUV_API_RATE_LIMIT
SUV_API_CONNECT_TIMEOUT = app_config.SUV_API_CONNECT_TIMEOUT
SUV_API_READ_TIMEOUT = app_config.SUV_API_READ_TIMEOUT
EPSILON = app_config.EPSILON
MAX_FAMILY_DEPTH = app_config.MAX_FAMILY_DEPTH
COMMON_QTY_UNITS = app_config.COMMON_QTY_UNITS
FWD_TRACK_MIN_WEIGHT = app_config.FWD_TRACK_MIN_WEIGHT
REV_TRACK_MIN_WEIGHT = app_config.REV_TRACK_MIN_WEIGHT
UNIT8_STRONG_LOW = app_config.UNIT8_STRONG_LOW
UNIT8_STRONG_HIGH = app_config.UNIT8_STRONG_HIGH
UNIT8_WEAK_LOW = app_config.UNIT8_WEAK_LOW
UNIT8_WEAK_HIGH = app_config.UNIT8_WEAK_HIGH
UNIT_VOTE_MIN_SHARE = app_config.UNIT_VOTE_MIN_SHARE
QTY_SUV_UNIT_PRIORITY = app_config.QTY_SUV_UNIT_PRIORITY
HS_VERSION_ORDER = app_config.HS_VERSION_ORDER
MIRROR_RATIO_THRESHOLDS = app_config.MIRROR_RATIO_THRESHOLDS

REMOVED_MX_INVALID_RECORDS_FILE = os.path.join(CLEAN_LOG_DIR, "removed_mx_invalid_records.csv")
REMOVED_MX_INVALID_SUMMARY_FILE = os.path.join(CLEAN_LOG_DIR, "removed_mx_invalid_summary.txt")
LEGACY_REMOVED_MX_ZERO_RECORDS_FILE = os.path.join(CLEAN_LOG_DIR, "removed_mx_zero_records.csv")
LEGACY_REMOVED_MX_ZERO_SUMMARY_FILE = os.path.join(CLEAN_LOG_DIR, "removed_mx_zero_summary.txt")


# =========================================================================
# 性能辅助函数：避免在逐行热路径中反复构造 pandas Series
# =========================================================================

def atomic_write_csv(df_or_data, target_path: str, **kwargs) -> None:
    """
    原子写入 CSV：先写临时文件，再 os.replace() 替换目标文件。
    避免写入中途崩溃导致目标文件损坏。
    df_or_data: DataFrame 或可传给 pd.DataFrame() 的数据
    target_path: 目标文件路径
    **kwargs: 传给 df.to_csv() 的额外参数
    """
    if not isinstance(df_or_data, pd.DataFrame):
        df_or_data = pd.DataFrame(df_or_data)
    parent_dir = os.path.dirname(target_path)
    if parent_dir:
        os.makedirs(parent_dir, exist_ok=True)
    with tempfile.NamedTemporaryFile(
        mode='w', suffix='.csv', delete=False,
        dir=parent_dir or '.', encoding='utf-8-sig', newline=''
    ) as tmp:
        temp_path = tmp.name
    try:
        df_or_data.to_csv(temp_path, **kwargs)
        os.replace(temp_path, target_path)
    finally:
        if os.path.exists(temp_path):
            os.unlink(temp_path)


def num(x, default=np.nan) -> float:
    """快速标量数值转换，语义等价于 pd.to_numeric(..., errors='coerce') 的热路径用途。"""
    if x is None:
        return default
    try:
        if pd.isna(x):
            return default
    except Exception:
        pass
    try:
        return float(x)
    except Exception:
        return default


def pos_num(x) -> Optional[float]:
    v = num(x)
    return float(v) if pd.notna(v) and v > 0 else None


def int_or(x, default: int = -1) -> int:
    v = num(x)
    if pd.isna(v):
        return default
    try:
        return int(v)
    except Exception:
        return default


def mx_invalid_mask(df: pd.DataFrame) -> pd.Series:
    """Strictly identify M/X rows with NaN or non-positive core fields before reflow."""
    flow = df.get("flowCode", pd.Series("", index=df.index)).astype(str)
    invalid_core = pd.Series(False, index=df.index)
    for col in ("primaryValue", "qty", "netWgt"):
        if col in df.columns:
            values = pd.to_numeric(df[col], errors="coerce")
        else:
            values = pd.Series(np.nan, index=df.index)
        invalid_core |= values.isna() | (values <= 0)
    return flow.isin(["M", "X"]) & invalid_core


def append_removed_mx_invalid_records(removed: pd.DataFrame, source_file: str) -> None:
    if removed.empty:
        return

    detail = removed.copy()
    detail.insert(0, "source_file", source_file)
    detail.insert(1, "source_row_index", detail.index.astype(int))

    invalid_fields = []
    for _, row in removed.iterrows():
        fields = []
        for col in ("primaryValue", "qty", "netWgt"):
            value = num(row.get(col))
            if pd.isna(value):
                fields.append(f"{col}:NA")
            elif value < 0:
                fields.append(f"{col}:NEG")
            elif value == 0:
                fields.append(f"{col}:ZERO")
        invalid_fields.append(",".join(fields))
    detail.insert(2, "invalid_fields", invalid_fields)

    os.makedirs(CLEAN_LOG_DIR, exist_ok=True)
    write_header = not os.path.exists(REMOVED_MX_INVALID_RECORDS_FILE)
    detail.to_csv(
        REMOVED_MX_INVALID_RECORDS_FILE,
        mode="a",
        header=write_header,
        index=False,
        encoding="utf-8-sig",
    )


def write_removed_mx_invalid_summary(rows: List[dict]) -> None:
    os.makedirs(CLEAN_LOG_DIR, exist_ok=True)
    with open(REMOVED_MX_INVALID_SUMMARY_FILE, "w", encoding="utf-8") as f:
        f.write("cmdCode sum\n")
        for row in rows:
            removed = int(row.get("mx_invalid_removed", 0) or 0)
            if removed > 0:
                f.write(f"{row.get('cmdCode', '')} {removed}\n")


def load_qty_unit_mapping(mapping_file: str) -> Dict[str, Dict[str, Any]]:
    """Load cmdCode -> recommended qty unit mapping as the last fallback for missing units."""
    if not os.path.exists(mapping_file):
        return {}

    df = pd.read_csv(mapping_file, dtype={'cmdCode': str}, low_memory=False)
    mapping: Dict[str, Dict[str, Any]] = {}
    for row in df.to_dict('records'):
        cmd = str(row.get('cmdCode', '') or '').strip()
        if not cmd:
            continue
        recommended = int_or(row.get('recommended_qtyUnitCode'))
        if recommended <= 0:
            continue
        mapping[cmd] = {
            'recommended_qtyUnitCode': recommended,
            'recommended_qtyUnitAbbr': str(row.get('recommended_qtyUnitAbbr', '') or '').strip(),
            'source': str(row.get('source', '') or '').strip(),
        }
    return mapping


def prioritize_qty_suv_units(units: List[int]) -> List[int]:
    """Prefer kg over item count when both units have SUV and are used to infer qty."""
    clean_units = []
    seen = set()
    for unit in [*QTY_SUV_UNIT_PRIORITY, *units]:
        unit = int_or(unit)
        if unit > 0 and unit not in seen:
            clean_units.append(unit)
            seen.add(unit)
    return clean_units



class TqdmLoggingHandler(logging.Handler):
    """让 logging 输出与 tqdm 进度条兼容, 避免频繁换行破坏进度条"""

    def emit(self, record):
        try:
            msg = self.format(record)
            tqdm.write(msg)
        except Exception:
            self.handleError(record)


# =========================================================================
# SUV 本地表保障
# =========================================================================

def ensure_suv_file_exists(suv_file: str, logger: Optional[logging.Logger] = None) -> None:
    """
    确保本地 suv_summary.csv 存在。
    若不存在或为空，则触发 getSUV.py 建立本地 SUV 表。

    优先调用 getSUV.py 中的 build_suv_summary(out_path=...)；
    如果当前 getSUV.py 仍是旧版顶层脚本，则退回到 subprocess 执行脚本。
    """
    log = logger or logging.getLogger('suv_bootstrap')

    if os.path.exists(suv_file) and os.path.getsize(suv_file) > 0:
        return

    script_path = GET_SUV_SCRIPT
    if not os.path.exists(script_path):
        raise FileNotFoundError(
            "本地 SUV 表不存在，且未找到 getSUV.py，无法自动建立 SUV 表。\n"
            f"  SUV 表路径: {suv_file}\n"
            f"  getSUV.py 路径: {script_path}"
        )

    os.makedirs(os.path.dirname(suv_file), exist_ok=True)
    log.warning("本地 SUV 表不存在或为空，将调用 getSUV.py 自动建立: %s", suv_file)

    try:
        # 只有检测到函数化入口时才 import，避免旧版 getSUV.py 在 import 时直接全量执行。
        with open(script_path, 'r', encoding='utf-8') as f:
            script_text = f.read()

        if 'def build_suv_summary' in script_text:
            spec = importlib.util.spec_from_file_location('getSUV_runtime', script_path)
            if spec is None or spec.loader is None:
                raise RuntimeError(f"无法加载 getSUV.py: {script_path}")
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            generated_path = module.build_suv_summary(out_path=suv_file)
            log.info("getSUV.py 已生成 SUV 表: %s", generated_path)
        else:
            log.warning("getSUV.py 未发现 build_suv_summary()，将以子进程方式执行旧版脚本。")
            subprocess.run(
                [sys.executable, script_path],
                check=True,
                cwd=os.path.dirname(script_path),
            )
    except subprocess.CalledProcessError as exc:
        raise RuntimeError(
            "getSUV.py 执行失败，SUV 表未能建立。\n"
            f"  脚本路径: {script_path}\n"
            f"  返回码: {exc.returncode}"
        ) from exc
    except Exception as exc:
        raise RuntimeError(
            "自动建立 SUV 表失败。\n"
            f"  SUV 表路径: {suv_file}\n"
            f"  getSUV.py 路径: {script_path}\n"
            f"  错误: {exc}"
        ) from exc

    if not os.path.exists(suv_file) or os.path.getsize(suv_file) == 0:
        raise FileNotFoundError(
            "getSUV.py 已执行，但未生成有效的 SUV 表。\n"
            f"  期望路径: {suv_file}"
        )

# =========================================================================
# 1. SUV 查询
# =========================================================================

class SUVLookup:
    """SUV 查询: 本地文件 → API 回退 → 本地缓存"""

    def __init__(self, suv_file: str):
        self._suv_file = suv_file
        df = pd.read_csv(suv_file)
        self._suv_columns = list(df.columns)
        df['period'] = pd.to_numeric(df['period'], errors='coerce')
        df['qtyUnitCode'] = pd.to_numeric(df['qtyUnitCode'], errors='coerce').fillna(-1).astype(int)
        df['suv'] = pd.to_numeric(df['suv'], errors='coerce')
        df['uvMin'] = pd.to_numeric(df['uvMin'], errors='coerce')
        df['uvMax'] = pd.to_numeric(df['uvMax'], errors='coerce')
        df['_isUni'] = df['isUniModalDistribution'].astype(str).str.lower() == 'true'

        # 建索引 key: cmdCode|period|flowCode|qtyUnitCode
        df['_key'] = (
            df['cmdCode'].astype(str) + "|" +
            df['period'].astype(int).astype(str) + "|" +
            df['flowCode'].astype(str) + "|" +
            df['qtyUnitCode'].astype(str)
        )
        self._local = df.set_index('_key')['suv'].to_dict()
        self._local_bounds = df.set_index('_key')[['uvMin', 'uvMax', '_isUni']].to_dict('index')
        self._flow_any = {}  # 不分 flowCode 的降级缓存 (suv 值)
        self._flow_any_bounds = {}  # 降级缓存的边界信息
        self._api_cache = {}  # API 结果缓存
        self._api_writeback_rows = []
        self._unit_abbr_by_key = {}
        self._unit_abbr_by_code = {}
        self._periods_by_cmd_flow = defaultdict(set)
        self._periods_by_cmd_flow_unit = defaultdict(set)
        self._stats = {
            'local_count': len(self._local),
            'api_calls': 0,
            'api_hits': 0,
            'api_appended': 0,
            'api_failures': 0,
        }
        # 复用连接池，避免每次 SUV API 回退都创建 PoolManager
        self._http = urllib3.PoolManager(retries=False)

        # 可用单位索引: cmdCode|period|flowCode → set of qtyUnitCode
        self._available_units = defaultdict(set)
        for cmd, period, flow, unit, abbr in zip(
            df['cmdCode'].astype(str),
            df['period'].astype(int),
            df['flowCode'].astype(str),
            df['qtyUnitCode'].astype(int),
            df['qtyUnitAbbr'].fillna('').astype(str),
        ):
            ak = f"{cmd}|{period}|{flow}"
            self._available_units[ak].add(unit)
            self._unit_abbr_by_key[f"{cmd}|{period}|{flow}|{unit}"] = abbr
            self._periods_by_cmd_flow[(cmd, flow)].add(period)
            self._periods_by_cmd_flow_unit[(cmd, flow, unit)].add(period)
            if unit not in self._unit_abbr_by_code or not self._unit_abbr_by_code[unit]:
                self._unit_abbr_by_code[unit] = abbr

    def _forward_periods(self, cmdCode: str, period: int, flowCode: str, qtyUnitCode: Optional[int] = None) -> List[int]:
        periods = set()
        for fc in [flowCode, 'M', 'X']:
            if qtyUnitCode is None:
                periods.update(self._periods_by_cmd_flow.get((cmdCode, fc), set()))
            else:
                periods.update(self._periods_by_cmd_flow_unit.get((cmdCode, fc, int(qtyUnitCode)), set()))
        return sorted(p for p in periods if int(p) > int(period))

    def get(self, cmdCode: str, period: int, flowCode: str, qtyUnitCode: int) -> Optional[float]:
        """获取 SUV, 优先级: 本地文件 → 不分 flow 的本地文件 → API 回退"""
        # 整数化
        period = int(period) if pd.notna(period) else 0
        qtyUnitCode = int(qtyUnitCode) if pd.notna(qtyUnitCode) else -1

        # --- 第 1 层: 精确匹配本地 ---
        for fc in [flowCode, 'M', 'X']:
            key = f"{cmdCode}|{period}|{fc}|{qtyUnitCode}"
            val = self._local.get(key)
            if val is not None and pd.notna(val) and val > 0:
                return float(val)

        # --- 第 2 层: 不分 flowCode (用 M 或 X 均可) ---
        cache_key = f"{cmdCode}|{period}|{qtyUnitCode}"
        if cache_key in self._flow_any:
            return self._flow_any[cache_key]

        # --- 第 3 层: API 回退 ---
        # 3a. 若当前单位本身属于常见单位, 直接按常见单位优先级尝试
        # 3b. 若当前单位不属于常见单位, 再允许把“本记录自己的单位”作为保底尝试
        if qtyUnitCode > 0:
            candidate_cache_key = f"{cmdCode}|{period}|{qtyUnitCode}"
            if candidate_cache_key in self._flow_any:
                return self._flow_any[candidate_cache_key]

            api_key = f"{cmdCode}|{period}|{flowCode}|{qtyUnitCode}"
            if api_key in self._api_cache:
                cached_api_val = self._api_cache[api_key]
                if cached_api_val is not None and pd.notna(cached_api_val) and cached_api_val > 0:
                    return float(cached_api_val)
            else:
                # 先走常见单位路径；若当前单位不在常见集合内，再走“本记录自身单位”保底路径。
                # 注意这里不会拿“别的常见单位”替代当前单位去查 API，避免把错误单位的 SUV 拿来复用。
                if qtyUnitCode in COMMON_QTY_UNITS:
                    val = self._fetch_api_suv(
                        cmdCode,
                        period,
                        flowCode,
                        qtyUnitCode,
                        api_key,
                        candidate_cache_key,
                    )
                    if val is not None:
                        return val
                elif qtyUnitCode > 0:
                    val = self._fetch_api_suv(
                        cmdCode,
                        period,
                        flowCode,
                        qtyUnitCode,
                        api_key,
                        candidate_cache_key,
                    )
                    if val is not None:
                        return val

        return None

    def _fetch_api_suv(self, cmdCode: str, period: int, flowCode: str, qtyUnitCode: int,
                       api_key: str, cache_key: str) -> Optional[float]:
        """按 (cmdCode, year, flowCode, qtyUnitCode) 粒度受控调用 API，并把命中的结果回写本地 SUV 表。"""
        logger = logging.getLogger('suv_api')
        self._api_cache[api_key] = None  # 标记已尝试
        self._stats['api_calls'] += 1
        logger.info(
            "SUV API 回退查询: cmdCode=%s year=%s flow=%s qtyUnitCode=%s",
            cmdCode, period, flowCode, qtyUnitCode,
        )
        try:
            resp = self._http.request(
                "GET",
                "https://comtradeapi.un.org/data/v1/getSUV/C/A/HS",
                fields={
                    "period": str(period),
                    "cmdCode": cmdCode,
                    "qtyUnitCode": qtyUnitCode,
                    "flowCode": flowCode,
                    "subscription-key": COMTRADE_API_KEY,
                },
                timeout=urllib3.Timeout(
                    connect=SUV_API_CONNECT_TIMEOUT,
                    read=SUV_API_READ_TIMEOUT,
                ),
            )
            time.sleep(SUV_API_RATE_LIMIT)
            if resp.status != 200:
                self._stats['api_failures'] += 1
                logger.warning(
                    "SUV API 未命中/响应异常: status=%s cmdCode=%s year=%s flow=%s qtyUnitCode=%s",
                    resp.status, cmdCode, period, flowCode, qtyUnitCode,
                )
                return None

            payload = json.loads(resp.data)
            data = payload.get('data', []) if isinstance(payload, dict) else []
            if not data:
                logger.info(
                    "SUV API 返回空结果: cmdCode=%s year=%s flow=%s qtyUnitCode=%s",
                    cmdCode, period, flowCode, qtyUnitCode,
                )
                return None

            df_api = pd.DataFrame(data)
            suv_val = pd.to_numeric(df_api['suv'].iloc[0], errors='coerce')
            if pd.notna(suv_val) and suv_val > 0:
                val = float(suv_val)
                self._api_cache[api_key] = val
                self._flow_any[cache_key] = val
                self._stats['api_hits'] += 1
                self._store_api_result(cmdCode, period, flowCode, qtyUnitCode, df_api.iloc[0], val)
                logger.info(
                    "SUV API 命中并已写回本地表: cmdCode=%s year=%s flow=%s qtyUnitCode=%s suv=%s",
                    cmdCode, period, flowCode, qtyUnitCode, f"{val:.6g}",
                )
                return val
        except Exception as e:
            self._stats['api_failures'] += 1
            logger.warning(
                "SUV API 查询失败，已快速跳过: cmdCode=%s year=%s flow=%s qtyUnitCode=%s error=%s",
                cmdCode, period, flowCode, qtyUnitCode, e,
            )
            time.sleep(SUV_API_RATE_LIMIT)
        return None

    def _store_api_result(self, cmdCode: str, period: int, flowCode: str, qtyUnitCode: int,
                          api_row: pd.Series, suv_val: float) -> None:
        """把 API 命中的 SUV 同步进内存索引，并追加到本地 SUV 表。"""
        key = f"{cmdCode}|{period}|{flowCode}|{qtyUnitCode}"
        if key not in self._local:
            self._local[key] = suv_val

        uv_min = pd.to_numeric(api_row.get('uvMin'), errors='coerce')
        uv_max = pd.to_numeric(api_row.get('uvMax'), errors='coerce')
        is_uni_raw = api_row.get('isUniModalDistribution')
        if pd.isna(is_uni_raw):
            is_uni = None
        else:
            is_uni = str(is_uni_raw).strip().lower() == 'true'
        self._local_bounds[key] = {'uvMin': uv_min, 'uvMax': uv_max, '_isUni': is_uni}
        self._flow_any_bounds[f"{cmdCode}|{period}|{qtyUnitCode}"] = (suv_val, uv_min, uv_max, is_uni)

        unit_abbr = str(api_row.get('qtyUnitAbbr', '') or '')
        self._available_units[f"{cmdCode}|{period}|{flowCode}"].add(int(qtyUnitCode))
        self._unit_abbr_by_key[key] = unit_abbr
        if unit_abbr and (qtyUnitCode not in self._unit_abbr_by_code or not self._unit_abbr_by_code[qtyUnitCode]):
            self._unit_abbr_by_code[qtyUnitCode] = unit_abbr

        append_row = {}
        for col in self._suv_columns:
            if col == 'cmdCode':
                append_row[col] = cmdCode
            elif col == 'period':
                append_row[col] = period
            elif col == 'flowCode':
                append_row[col] = flowCode
            elif col == 'qtyUnitCode':
                append_row[col] = qtyUnitCode
            elif col == 'suv':
                append_row[col] = suv_val
            elif col == 'uvMin':
                append_row[col] = uv_min
            elif col == 'uvMax':
                append_row[col] = uv_max
            elif col == 'isUniModalDistribution':
                append_row[col] = api_row.get('isUniModalDistribution', '')
            else:
                append_row[col] = api_row.get(col, '')

        writeback_df = pd.DataFrame([append_row], columns=self._suv_columns)
        writeback_df.to_csv(self._suv_file, mode='a', header=False, index=False, encoding='utf-8-sig')
        self._api_writeback_rows.append(append_row)
        self._stats['api_appended'] += 1

    def get_kg(self, cmdCode: str, period: int, flowCode: str) -> Optional[float]:
        """快捷获取 qtyUnitCode=8 (每公斤) 的 SUV"""
        return self.get(cmdCode, period, flowCode, qtyUnitCode=8)

    def get_forward(self, cmdCode: str, period: int, flowCode: str, qtyUnitCode: int) -> Tuple[Optional[float], Optional[int]]:
        """当当前年份没有 SUV 时，顺延到后续年份查找同单位 SUV。"""
        qtyUnitCode = int(qtyUnitCode) if pd.notna(qtyUnitCode) else -1
        if qtyUnitCode <= 0:
            return None, None
        for future_period in self._forward_periods(cmdCode, period, flowCode, qtyUnitCode):
            for fc in [flowCode, 'M', 'X']:
                key = f"{cmdCode}|{future_period}|{fc}|{qtyUnitCode}"
                val = self._local.get(key)
                if val is not None and pd.notna(val) and val > 0:
                    return float(val), int(future_period)
        return None, None

    def get_bounds(self, cmdCode: str, period: int, flowCode: str, qtyUnitCode: int):
        """
        获取 SUV 及边界信息 (uvMin, uvMax, isUnimodal)
        返回: (suv, uvMin, uvMax, isUnimodal) | None
        """
        period = int(period) if pd.notna(period) else 0
        qtyUnitCode = int(qtyUnitCode) if pd.notna(qtyUnitCode) else -1

        for fc in [flowCode, 'M', 'X']:
            key = f"{cmdCode}|{period}|{fc}|{qtyUnitCode}"
            suv_val = self._local.get(key)
            if suv_val is not None and pd.notna(suv_val) and suv_val > 0:
                b = self._local_bounds.get(key, {})
                return (float(suv_val),
                        float(b['uvMin']) if pd.notna(b.get('uvMin')) else None,
                        float(b['uvMax']) if pd.notna(b.get('uvMax')) else None,
                        b.get('_isUni', True))

        cache_key = f"{cmdCode}|{period}|{qtyUnitCode}"
        if cache_key in self._flow_any_bounds:
            return self._flow_any_bounds[cache_key]

        suv_val = self.get(cmdCode, period, flowCode, qtyUnitCode)
        if suv_val is not None:
            result = (suv_val, None, None, None)
            self._flow_any_bounds[cache_key] = result
            return result

        return None

    def get_kg_bounds(self, cmdCode: str, period: int, flowCode: str):
        """快捷获取 qtyUnitCode=8 的 SUV 边界"""
        return self.get_bounds(cmdCode, period, flowCode, qtyUnitCode=8)

    def get_available_units(self, cmdCode: str, period: int, flowCode: str) -> List[int]:
        """返回该 cmdCode 在 SUV 本地表中有记录的 qtyUnitCode 列表"""
        period = int(period) if pd.notna(period) else 0
        units = set()
        for fc in [flowCode, 'M', 'X']:
            ak = f"{cmdCode}|{period}|{fc}"
            units.update(self._available_units.get(ak, set()))
        return sorted(units)

    def get_forward_available_units(self, cmdCode: str, period: int, flowCode: str) -> List[Tuple[int, int]]:
        """返回后续年份中可用的单位，按最近年份优先。"""
        results: List[Tuple[int, int]] = []
        seen_units = set()
        for future_period in self._forward_periods(cmdCode, period, flowCode):
            units = self.get_available_units(cmdCode, future_period, flowCode)
            for unit in units:
                if unit > 0 and unit not in seen_units:
                    results.append((unit, int(future_period)))
                    seen_units.add(unit)
        return results

    def get_unit_abbr(self, cmdCode: str, period: int, flowCode: str, qtyUnitCode: int) -> str:
        """获取单位缩写, 优先精确匹配, 否则按单位码回退"""
        period = int(period) if pd.notna(period) else 0
        qtyUnitCode = int(qtyUnitCode) if pd.notna(qtyUnitCode) else -1
        for fc in [flowCode, 'M', 'X']:
            key = f"{cmdCode}|{period}|{fc}|{qtyUnitCode}"
            abbr = self._unit_abbr_by_key.get(key)
            if abbr:
                return abbr
        return self._unit_abbr_by_code.get(qtyUnitCode, '')


# =========================================================================
# 2. 产品家族追踪 (HS 版本演变)
# =========================================================================

class ProductFamilyTracker:
    """通过 conversion_weights 追踪 cmdCode 的产品家族"""

    def __init__(self, conversion_dir: str):
        self.fwd = defaultdict(dict)   # {old_code: {new_code: weight}}
        self.rev = defaultdict(dict)   # {new_code: {old_code: weight}}
        self._cache = {}               # 已计算的产品家族缓存
        self._load(conversion_dir)

    def _normalize_code(self, val) -> str:
        """将 CSV 中的数值转成标准字符串代码 (846931.0 → '846931')"""
        if pd.isna(val):
            return ''
        s = str(val).strip()
        # 去掉末尾的 .0 (浮点数存储的整型代码)
        if s.endswith('.0'):
            s = s[:-2]
        return s

    def _load(self, conversion_dir: str):
        for fname in os.listdir(conversion_dir):
            if not fname.endswith('.csv'):
                continue
            parts = fname.replace('conversion_weights_', '').replace('.csv', '').split('_to_')
            if len(parts) != 2:
                continue
            from_ver, to_ver = parts
            if from_ver not in HS_VERSION_ORDER or to_ver not in HS_VERSION_ORDER:
                continue
            direction = self._classify_direction(from_ver, to_ver)
            if direction is None:
                continue
            filepath = os.path.join(conversion_dir, fname)
            try:
                df = pd.read_csv(filepath, dtype=str)
                col_from, col_to = df.columns[0], df.columns[1]
                for _, row in df.iterrows():
                    w = float(row.iloc[2]) if pd.notna(row.iloc[2]) else 0.0
                    if w <= 0:
                        continue
                    fc = self._normalize_code(row[col_from])
                    tc = self._normalize_code(row[col_to])
                    if not fc or not tc:
                        continue
                    if direction == 'forward':
                        self.fwd[fc][tc] = max(self.fwd[fc].get(tc, 0.0), w)
                    else:
                        self.rev[fc][tc] = max(self.rev[fc].get(tc, 0.0), w)
            except Exception:
                continue

    def _classify_direction(self, from_ver: str, to_ver: str) -> Optional[str]:
        """仅保留 HS 版本之间的相邻演化方向"""
        from_idx = HS_VERSION_ORDER[from_ver]
        to_idx = HS_VERSION_ORDER[to_ver]
        if to_idx == from_idx + 1:
            return 'forward'
        if to_idx == from_idx - 1:
            return 'reverse'
        return None

    def get_family(self, cmdCode: str) -> List[str]:
        if cmdCode in self._cache:
            return self._cache[cmdCode]
        # 在 HS 相邻版本之间做受约束的双向追踪:
        # - 前向: 保留非噪声的正权重边，尽量覆盖拆分后的后续编码
        # - 反向: 仅保留近乎 1:1 的纯历史链，避免把被合并进来的旧码拉入
        family = set()
        stack = [(cmdCode, 0)]
        while stack:
            code, depth = stack.pop()
            if code in family or depth > MAX_FAMILY_DEPTH:
                continue
            family.add(code)
            if depth == MAX_FAMILY_DEPTH:
                continue

            for next_code, weight in self.fwd.get(code, {}).items():
                if weight >= FWD_TRACK_MIN_WEIGHT and next_code not in family:
                    stack.append((next_code, depth + 1))

            for prev_code, weight in self.rev.get(code, {}).items():
                if weight >= REV_TRACK_MIN_WEIGHT and prev_code not in family:
                    stack.append((prev_code, depth + 1))

        # 至少包含自身
        if cmdCode not in family:
            family.add(cmdCode)
        result = sorted(family)
        self._cache[cmdCode] = result
        return result


# =========================================================================
# 3. 国家可靠分 (简化版 Harvard 方法)
# =========================================================================

def compute_country_reliability(data_dir: str, cache_file: Optional[str] = None) -> Dict[str, float]:
    """
    遍历所有非 reflow 记录:
    - 对每个 (cmdCode, year, reporter, partner) 配对 Export 和 Import
    - ratio = min(export_pv, import_pv) / max(export_pv, import_pv)
    - reliability[国家] = median(ratio)
    """
    logger = logging.getLogger('reliability')
    if cache_file and os.path.exists(cache_file):
        try:
            cached = pd.read_csv(cache_file, dtype={'country': str})
            cached['reliability'] = pd.to_numeric(cached['reliability'], errors='coerce')
            cached = cached.dropna(subset=['country', 'reliability'])
            if not cached.empty:
                reliability = dict(zip(cached['country'], cached['reliability'].astype(float)))
                logger.info(f"国家可靠分: 读取本地缓存 {cache_file} ({len(reliability)} 个国家)")
                return reliability
        except Exception:
            logger.warning("国家可靠分缓存读取失败, 将重新计算")

    files = sorted([f for f in os.listdir(data_dir)
                    if f.endswith('.csv') and not f.startswith('.')])

    logger.info(f"计算国家可靠分: 扫描 {len(files)} 个文件...")
    country_ratio_chunks = defaultdict(list)
    for fname in tqdm(files, desc="计算国家可靠分", unit="文件", file=sys.stdout):
        try:
            df = pd.read_csv(os.path.join(data_dir, fname),
                             usecols=['refYear', 'reporterCode', 'partnerCode',
                                      'flowCode', 'primaryValue', 'cmdCode'],
                             dtype={'reporterCode': str, 'partnerCode': str,
                                    'flowCode': str, 'cmdCode': str, 'refYear': 'Int64'})
        except Exception:
            continue
        df['primaryValue'] = pd.to_numeric(df['primaryValue'], errors='coerce')
        df = df[df['flowCode'].isin(['X', 'M']) & (df['primaryValue'] > 0)].copy()
        if df.empty:
            continue

        df = df.drop_duplicates(
            subset=['cmdCode', 'refYear', 'reporterCode', 'partnerCode', 'flowCode'],
            keep='last'
        )

        paired = df.pivot(
            index=['cmdCode', 'refYear', 'reporterCode', 'partnerCode'],
            columns='flowCode',
            values='primaryValue'
        )
        if 'X' not in paired.columns or 'M' not in paired.columns:
            continue
        paired = paired.dropna(subset=['X', 'M'])
        if paired.empty:
            continue

        export_vals = paired['X'].to_numpy(dtype=float, copy=False)
        import_vals = paired['M'].to_numpy(dtype=float, copy=False)
        ratios = np.minimum(export_vals, import_vals) / np.maximum(export_vals, import_vals)

        reporters = paired.index.get_level_values('reporterCode').to_numpy(dtype=str, copy=False)
        partners = paired.index.get_level_values('partnerCode').to_numpy(dtype=str, copy=False)

        rep_df = pd.DataFrame({'country': reporters, 'ratio': ratios})
        for country, grp in rep_df.groupby('country', sort=False):
            country_ratio_chunks[country].append(grp['ratio'].to_numpy(dtype=float, copy=False))

        par_df = pd.DataFrame({'country': partners, 'ratio': ratios})
        for country, grp in par_df.groupby('country', sort=False):
            country_ratio_chunks[country].append(grp['ratio'].to_numpy(dtype=float, copy=False))

    reliability = {}
    for country, chunks in country_ratio_chunks.items():
        merged = np.concatenate(chunks) if len(chunks) > 1 else chunks[0]
        reliability[country] = float(np.median(merged)) if len(merged) else 0.5

    if cache_file:
        try:
            atomic_write_csv(
                pd.DataFrame(sorted(reliability.items()), columns=['country', 'reliability']),
                cache_file, index=False, encoding='utf-8-sig'
            )
            logger.info(f"国家可靠分: 已缓存到 {cache_file}")
        except Exception:
            logger.warning("国家可靠分缓存保存失败")

    logger.info(f"国家可靠分: {len(reliability)} 个国家")
    return reliability


# =========================================================================
# 4. 数据池统计
# =========================================================================

def compute_pool_stats(pool: pd.DataFrame) -> Dict:
    """在产品家族数据池上预计算统计量"""
    stats = {}

    for qty_unit, grp in pool.groupby('qtyUnitCode'):
        qu = int(qty_unit) if pd.notna(qty_unit) else -1
        s = {}

        # implied_UV = primaryValue / qty
        valid = (grp['qty'] > 0) & (grp['primaryValue'] > 0)
        if valid.sum() >= 3:
            uv = grp.loc[valid, 'primaryValue'] / grp.loc[valid, 'qty']
            s['median_UV'] = float(uv.median())
            s['p01_UV'] = float(uv.quantile(0.01))
            s['p99_UV'] = float(uv.quantile(0.99))

        # implied_UV_kg = primaryValue / netWgt
        valid_kg = (grp['netWgt'] > 0) & (grp['primaryValue'] > 0)
        if valid_kg.sum() >= 3:
            uv_kg = grp.loc[valid_kg, 'primaryValue'] / grp.loc[valid_kg, 'netWgt']
            s['median_UV_kg'] = float(uv_kg.median())

        # 各列 log-stat
        for col in ['qty', 'netWgt', 'primaryValue']:
            vals = grp[col].dropna()
            pos = vals[vals > 0]
            if len(pos) >= 5:
                logs = np.log10(pos.values)
                s[f'{col}_log_mean'] = float(np.mean(logs))
                s[f'{col}_log_std'] = float(np.std(logs))
                s[f'{col}_p01'] = float(pos.quantile(0.01))
                s[f'{col}_p99'] = float(pos.quantile(0.99))
                s[f'{col}_median'] = float(pos.median())

        if s:
            stats[qu] = s

    # 全局回退统计
    g = {}
    for col in ['qty', 'netWgt', 'primaryValue']:
        vals = pool[col].dropna()
        pos = vals[vals > 0]
        if len(pos) >= 5:
            g[f'{col}_median'] = float(pos.median())
    if g:
        stats['global'] = g

    return stats


# =========================================================================
# 5. 异常检测
# =========================================================================

def _check_suv_deviation(implied: float, suv_val: float, uvMin: float, uvMax: float,
                          isUni: bool) -> Tuple[Optional[str], dict]:
    """
    SUV 偏离检测辅助
    根据 isUniModalDistribution 和 uvMin/uvMax 判断 implied UV 是否异常
    返回 (severity|None, detail_dict)
    """
    if uvMin is not None and uvMax is not None and uvMax > 0 and isUni is not None:
        if isUni:
            detail = dict(suv=suv_val, uvMin=uvMin, uvMax=uvMax, isUnimodal=True,
                          implied=round(implied, 6))
            if implied < uvMin * 0.5 or implied > uvMax * 2:
                return ('error', detail)
            if implied < uvMin or implied > uvMax:
                return ('warn', detail)
        else:
            detail = dict(suv=suv_val, uvMin=uvMin, uvMax=uvMax, isUnimodal=False,
                          implied=round(implied, 6))
            if implied < uvMin * 0.1 or implied > uvMax * 10:
                return ('warn', detail)
    else:
        if suv_val > 0:
            ratio = implied / suv_val
            detail = dict(suv=suv_val, implied=round(implied, 6), ratio=round(ratio, 3))
            if ratio > 0 and (ratio < 0.05 or ratio > 20):
                return ('error', detail)
            if ratio > 0 and (ratio < 0.1 or ratio > 10):
                return ('warn', detail)
    return (None, {})


def ratio_gap(a: Any, b: Any) -> Optional[float]:
    """返回较大值/较小值的倍数比, 仅适用于两个正值。"""
    a_num = num(a)
    b_num = num(b)
    if pd.isna(a_num) or pd.isna(b_num) or a_num <= 0 or b_num <= 0:
        return None
    hi = max(a_num, b_num)
    lo = min(a_num, b_num)
    if lo <= 0:
        return None
    return hi / lo


def mirror_ratio_severity(col: str, a: Any, b: Any) -> Tuple[Optional[str], Optional[float]]:
    """按倍数阈值判断镜像差异严重度。"""
    ratio = ratio_gap(a, b)
    if ratio is None:
        return None, None
    cfg = MIRROR_RATIO_THRESHOLDS[col]
    if ratio > cfg['warn']:
        return 'warn', ratio
    if ratio > cfg['info']:
        return 'info', ratio
    return None, ratio


def is_close_value(a: Any, b: Any, rel_tol: float = 0.01, abs_tol: float = 1e-9) -> bool:
    """金额字段是否近似相等。"""
    a_num = num(a)
    b_num = num(b)
    if pd.isna(a_num) or pd.isna(b_num):
        return False
    return np.isclose(a_num, b_num, rtol=rel_tol, atol=abs_tol)


def infer_value_basis(record: Any) -> str:
    """
    判断 primaryValue 更像哪种口径:
      - cif
      - fob
      - unknown
      - conflict
    """
    pv = num(record.get('primaryValue'))
    cif_v = num(record.get('cifvalue'))
    fob_v = num(record.get('fobvalue'))
    flow = str(record.get('flowCode', ''))

    if pd.isna(pv) or pv <= 0:
        return 'unknown'

    match_cif = pd.notna(cif_v) and cif_v > 0 and is_close_value(pv, cif_v)
    match_fob = pd.notna(fob_v) and fob_v > 0 and is_close_value(pv, fob_v)

    if match_cif and match_fob:
        return 'cif' if flow == 'M' else 'fob'
    if match_cif:
        return 'cif'
    if match_fob:
        return 'fob'

    has_cif = pd.notna(cif_v) and cif_v > 0
    has_fob = pd.notna(fob_v) and fob_v > 0
    if has_cif and has_fob:
        return 'conflict'
    return 'unknown'


def get_comparable_primary_values(row: pd.Series, mirror: Optional[dict]) -> Tuple[Optional[float], Optional[float], dict]:
    """
    返回当前记录与镜像记录在同一口径下可比较的 primaryValue。
    comparison_basis:
      - direct
      - mirror_fob_to_cif
      - mirror_cif_to_fob
      - unsupported
    """
    if not mirror:
        return None, None, {}

    pv = num(row.get('primaryValue'))
    mpv = num(mirror.get('primaryValue'))
    if pd.isna(pv) or pv <= 0 or pd.isna(mpv) or mpv <= 0:
        return None, None, {}

    current_basis = infer_value_basis(row)
    mirror_basis = infer_value_basis(mirror)
    detail = {
        'current_basis': current_basis,
        'mirror_basis': mirror_basis,
        'comparison_basis': 'unsupported',
    }

    if current_basis in ('conflict', 'unknown') and mirror_basis in ('conflict', 'unknown'):
        return None, None, detail

    if current_basis == 'unknown':
        current_basis = mirror_basis
    if mirror_basis == 'unknown':
        mirror_basis = current_basis

    if current_basis == mirror_basis and current_basis in ('cif', 'fob'):
        detail['comparison_basis'] = 'direct'
        return float(pv), float(mpv), detail

    if current_basis == 'cif' and mirror_basis == 'fob':
        detail['comparison_basis'] = 'mirror_fob_to_cif'
        return float(pv), float(mpv) * (1 + CIF_RATE), detail

    if current_basis == 'fob' and mirror_basis == 'cif':
        detail['comparison_basis'] = 'mirror_cif_to_fob'
        return float(pv), float(mpv) / (1 + CIF_RATE), detail

    if current_basis in ('cif', 'fob') and mirror_basis == current_basis:
        detail['comparison_basis'] = 'direct'
        return float(pv), float(mpv), detail

    return None, None, detail


def mirror_is_reliable(row: pd.Series, mirror: Optional[dict], suv: Optional[SUVLookup] = None) -> Tuple[bool, dict]:
    """
    统一判断镜像是否足够可靠, 可用于 primaryValue/qty/netWgt 镜像替换前的过滤。
    """
    if not mirror:
        return False, {'reason': 'no_mirror'}

    m_qty = num(mirror.get('qty'))
    m_nw = num(mirror.get('netWgt'))
    m_qu = int(mirror.get('qtyUnitCode', -1)) if pd.notna(mirror.get('qtyUnitCode')) else -1
    m_pv = num(mirror.get('primaryValue'))
    mirror_basis = infer_value_basis(mirror)

    if pd.isna(m_pv) or m_pv <= 0:
        return False, {'reason': 'mirror_bad_primary_value', 'mirror_basis': mirror_basis}

    if m_qu == 8 and pd.notna(m_qty) and m_qty > 0 and pd.notna(m_nw) and m_nw > 0:
        if not is_unit8_consistent(m_qty, m_nw):
            return False, {'reason': 'mirror_unit8_mismatch', 'mirror_basis': mirror_basis}

    if mirror_basis == 'conflict':
        return False, {'reason': 'mirror_value_basis_conflict', 'mirror_basis': mirror_basis}

    if suv is not None:
        current_suv_ok = record_suv_within_bounds(row, suv)
        mirror_suv_ok = record_suv_within_bounds(mirror, suv)

        # 保守规则：当前记录单位价值在 SUV 合理范围内，而镜像记录超出 SUV 范围时，
        # 不允许用镜像覆盖当前记录。否则会出现“可靠原始数量/净重被不可靠镜像替代”的问题。
        if current_suv_ok and not mirror_suv_ok:
            return False, {
                'reason': 'current_within_suv_bounds_mirror_outside',
                'mirror_basis': mirror_basis,
            }

        if current_suv_ok and mirror_suv_ok:
            return False, {
                'reason': 'both_records_within_suv_bounds',
                'mirror_basis': mirror_basis,
            }

    return True, {'reason': 'ok', 'mirror_basis': mirror_basis}


def record_suv_within_bounds(record: Any, suv: SUVLookup) -> bool:
    """
    判断一条记录根据自身 qty/netWgt 推导出的单位价值是否都落在 SUV 边界内。
    至少命中一个可检查的 SUV 边界才返回 True。
    """
    pv = num(record.get('primaryValue'))
    qty = num(record.get('qty'))
    nw = num(record.get('netWgt'))
    qu = int(record.get('qtyUnitCode', -1)) if pd.notna(record.get('qtyUnitCode')) else -1
    flow = str(record.get('flowCode', ''))
    cmd = str(record.get('cmdCode', ''))
    year = int(record.get('refYear')) if pd.notna(record.get('refYear')) else 0

    if pd.isna(pv) or pv <= 0:
        return False

    checks = []
    if pd.notna(nw) and nw > 0:
        bounds = suv.get_kg_bounds(cmd, year, flow)
        if bounds:
            suv_kg, uvMin_v, uvMax_v, isUni = bounds
            sev, _ = _check_suv_deviation(pv / nw, suv_kg, uvMin_v, uvMax_v, isUni)
            checks.append(sev is None)

    if pd.notna(qty) and qty > 0 and qu > 0:
        bounds = suv.get_bounds(cmd, year, flow, qu)
        if bounds:
            suv_q, uvMin_v, uvMax_v, isUni = bounds
            sev, _ = _check_suv_deviation(pv / qty, suv_q, uvMin_v, uvMax_v, isUni)
            checks.append(sev is None)

    return bool(checks) and all(checks)

def detect_anomalies(row: pd.Series, mirror: Optional[dict],
                     suv: SUVLookup, pool_stats: Dict) -> List[dict]:
    """
    返回异常列表，每条: {'col': str, 'type': str, 'severity': str, 'detail': dict}
    col: qty / netWgt / primaryValue / qty_and_netwgt / qty_or_pv / netWgt_or_pv
    """
    anomalies = []

    qty_unit = int(row['qtyUnitCode']) if pd.notna(row.get('qtyUnitCode')) else -1
    pv = num(row.get('primaryValue'))
    qty = num(row.get('qty'))
    nw = num(row.get('netWgt'))
    flow = str(row.get('flowCode', ''))
    cmd = str(row.get('cmdCode', ''))
    year = int(row['refYear']) if pd.notna(row.get('refYear')) else 0
    current_suv_ok = record_suv_within_bounds(row, suv) if mirror is not None else False
    mirror_suv_ok = record_suv_within_bounds(mirror, suv) if mirror is not None else False
    bilateral_suv_valid = bool(mirror is not None and current_suv_ok and mirror_suv_ok)

    # 当前记录 SUV 合理、镜像记录 SUV 不合理时，镜像差异只记为 info，
    # 不进入后续 warn/error 修复流程，避免用不可靠镜像覆盖当前记录。
    prefer_current_by_suv = bool(mirror is not None and current_suv_ok and not mirror_suv_ok)

    # ---- 5a. 镜像差异 ----
    if mirror is not None:
        m_pv = num(mirror.get('primaryValue'))
        m_qty = num(mirror.get('qty'))
        m_nw = num(mirror.get('netWgt'))
        m_qu = int(mirror.get('qtyUnitCode', -1)) if pd.notna(mirror.get('qtyUnitCode')) else -1

        # primaryValue 差 (先识别两边真实口径, 再决定是否转换)
        if pd.notna(pv) and pv > 0 and pd.notna(m_pv) and m_pv > 0:
            comparable_pv, comparable_mpv, basis_detail = get_comparable_primary_values(row, mirror)
            sev, ratio = mirror_ratio_severity('primaryValue', comparable_pv, comparable_mpv)
            if sev:
                anomalies.append(dict(col='primaryValue', type='mirror_diff',
                    severity='info' if (bilateral_suv_valid or prefer_current_by_suv) else sev,
                    detail=dict(
                        ratio=round(ratio, 3),
                        mirror_pv=m_pv,
                        bilateral_suv_valid=bilateral_suv_valid,
                        current_suv_ok=current_suv_ok,
                        mirror_suv_ok=mirror_suv_ok,
                        prefer_current_by_suv=prefer_current_by_suv,
                        **basis_detail
                    )))

        # qty 差 (同单位)
        if pd.notna(qty) and qty > 0 and pd.notna(m_qty) and m_qty > 0 and qty_unit == m_qu:
            sev, ratio = mirror_ratio_severity('qty', qty, m_qty)
            if sev:
                anomalies.append(dict(col='qty', type='mirror_diff',
                    severity='info' if (bilateral_suv_valid or prefer_current_by_suv) else sev,
                    detail=dict(
                        ratio=round(ratio, 3),
                        mirror_qty=m_qty,
                        bilateral_suv_valid=bilateral_suv_valid,
                        current_suv_ok=current_suv_ok,
                        mirror_suv_ok=mirror_suv_ok,
                        prefer_current_by_suv=prefer_current_by_suv
                    )))

        # netWgt 差 (无单位问题)
        if pd.notna(nw) and nw > 0 and pd.notna(m_nw) and m_nw > 0:
            sev, ratio = mirror_ratio_severity('netWgt', nw, m_nw)
            if sev:
                anomalies.append(dict(col='netWgt', type='mirror_diff',
                    severity='info' if (bilateral_suv_valid or prefer_current_by_suv) else sev,
                    detail=dict(
                        ratio=round(ratio, 3),
                        mirror_nw=m_nw,
                        bilateral_suv_valid=bilateral_suv_valid,
                        current_suv_ok=current_suv_ok,
                        mirror_suv_ok=mirror_suv_ok,
                        prefer_current_by_suv=prefer_current_by_suv
                    )))

    # ---- 5b. SUV 偏离检测 (基于 uvMin/uvMax 边界 + isUniModalDistribution) ----
    if pd.notna(pv) and pv > 0:
        # netWgt → SUV_kg
        if pd.notna(nw) and nw > 0:
            bounds = suv.get_kg_bounds(cmd, year, flow)
            if bounds:
                suv_kg, uvMin_v, uvMax_v, isUni = bounds
                implied = pv / nw
                sev, extra = _check_suv_deviation(implied, suv_kg, uvMin_v, uvMax_v, isUni)
                if sev:
                    anomalies.append(dict(col='netWgt_or_pv', type='suv_kg_deviation',
                        severity=sev, detail=extra))

        # qty → SUV_单位 (取决于 qtyUnitCode)
        if pd.notna(qty) and qty > 0 and qty_unit > 0:
            bounds = suv.get_bounds(cmd, year, flow, qty_unit)
            if bounds:
                suv_q, uvMin_v, uvMax_v, isUni = bounds
                implied = pv / qty
                sev, extra = _check_suv_deviation(implied, suv_q, uvMin_v, uvMax_v, isUni)
                if sev:
                    anomalies.append(dict(col='qty_or_pv', type='suv_deviation',
                        severity=sev, detail=extra))

    # ---- 5c. 产品家族池统计 ----
    cs = pool_stats.get(qty_unit, pool_stats.get('global', {}))
    if cs:
        for col, val in [('qty', qty), ('netWgt', nw), ('primaryValue', pv)]:
            if pd.isna(val) or val <= 0:
                continue

            # log-Zscore
            lm = cs.get(f'{col}_log_mean')
            ls = cs.get(f'{col}_log_std')
            if lm is not None and ls and ls > 0:
                z = abs(np.log10(max(val, EPSILON)) - lm) / ls
                if z > 3:
                    anomalies.append(dict(col=col, type='log_zscore',
                        severity='warn' if z > 4 else 'info',
                        detail=dict(zscore=round(z, 2))))

            # 分位数
            p01 = cs.get(f'{col}_p01')
            p99 = cs.get(f'{col}_p99')
            if p01 and 0 < val < p01:
                anomalies.append(dict(col=col, type='below_p01',
                    severity='info', detail=dict(val=val, p01=p01)))
            if p99 and val > p99:
                anomalies.append(dict(col=col, type='above_p99',
                    severity='info', detail=dict(val=val, p99=p99)))

    # ---- 5d. qtyUnitCode=8 时 qty vs netWgt ----
    if qty_unit == 8 and pd.notna(qty) and qty > 0 and pd.notna(nw) and nw > 0:
        r = qty / nw
        if r < 0.5 or r > 2.0:
            anomalies.append(dict(col='qty_and_netwgt', type='unit8_mismatch',
                severity='warn', detail=dict(ratio=round(r, 3), qty=qty, nw=nw)))

    return anomalies


# =========================================================================
# 6. 修复引擎
# =========================================================================

def repair_value(col: str, row: pd.Series, mirror: Optional[dict],
                 suv: SUVLookup, pool_stats: Dict) -> Tuple:
    """
    尝试修复单列
    返回: (新值|None, 方法标签)
    """
    pv = num(row.get('primaryValue'))
    qty = num(row.get('qty'))
    nw = num(row.get('netWgt'))
    qu = int(row['qtyUnitCode']) if pd.notna(row.get('qtyUnitCode')) else -1
    flow = str(row.get('flowCode', ''))
    cmd = str(row.get('cmdCode', ''))
    year = int(row['refYear']) if pd.notna(row.get('refYear')) else 0

    def _pool_uv(unit):
        s = pool_stats.get(unit, pool_stats.get('global', {}))
        return s.get('median_UV'), s.get('median_UV_kg')

    # ------ primaryValue ------
    if col == 'primaryValue':
        current_basis = infer_value_basis(row)

        # 1) 自身显式金额字段优先: 先常规口径, 缺失时允许回退另一字段
        preferred_fields = ['cifvalue', 'fobvalue'] if flow == 'M' else ['fobvalue', 'cifvalue']
        for field in preferred_fields:
            v = num(row.get(field))
            if pd.notna(v) and v > 0 and (pd.isna(pv) or pv <= 0):
                return float(v), 'cif替换' if field == 'cifvalue' else 'fob替换'

        # 2) 镜像: 仅当镜像可靠时才允许参与替换
        if mirror:
            reliable, detail = mirror_is_reliable(row, mirror, suv)
            comparable_pv, comparable_mpv, basis_detail = get_comparable_primary_values(row, mirror)
            if reliable and comparable_mpv is not None:
                mirror_basis = basis_detail.get('mirror_basis')
                # 当当前记录已有明确口径且与显式字段一致时, 仍允许镜像覆盖,
                # 但必须建立在镜像比较已达到 warn 且此函数正被异常修复路径调用。
                return float(comparable_mpv), '镜像替换'

        # 3) SUV 推算
        if pd.notna(qty) and qty > 0:
            sv = suv.get(cmd, year, flow, qu)
            if sv:
                return qty * sv, 'qty乘SUV算'
        if pd.notna(nw) and nw > 0:
            sv = suv.get_kg(cmd, year, flow)
            if sv:
                return nw * sv, '净重乘SUV算'

        # 4) 池中位数
        muv, muv_kg = _pool_uv(qu)
        if pd.notna(qty) and qty > 0 and muv:
            return qty * muv, 'qty乘池中位算'
        if pd.notna(nw) and nw > 0 and muv_kg:
            return nw * muv_kg, '净重乘池中位算'

        return None, '无法修复'

    # ------ qty ------
    elif col == 'qty':
        # 1) 镜像
        if mirror:
            mq = num(mirror.get('qty'))
            if pd.notna(mq) and mq > 0 and mirror_is_preferable_for_mass_fields(row, mirror, suv):
                mqu = int(mirror.get('qtyUnitCode', -1)) if pd.notna(mirror.get('qtyUnitCode')) else -1
                if qu == mqu:
                    return mq, '镜像替换'
                # 单位不同 → 通过 primaryValue 换算
                mpv = num(mirror.get('primaryValue'))
                if pd.notna(mpv) and mpv > 0 and pd.notna(pv) and pv > 0:
                    return pv / (mpv / mq), '镜像uv换算'

        # 2) SUV (优先于净重赋值: SUV 是统计校验的参考值，比来源不明的 netWgt 更可靠)
        if pd.notna(pv) and pv > 0:
            sv = suv.get(cmd, year, flow, qu)
            if sv:
                return pv / sv, 'PV除SUV算'

        # 2b) qu==8 时用 netWgt —— 但需校验 UV 合理性，防止 netWgt 数据错误导致 qty 异常放大
        if qu == 8 and pd.notna(nw) and nw > 0:
            if pd.notna(pv) and pv > 0:
                uv = pv / nw
                kg_bounds = suv.get_kg_bounds(cmd, year, flow)
                if kg_bounds is not None:
                    _, uv_min, uv_max, _ = kg_bounds
                    if uv_min is not None and uv < uv_min * 0.01:
                        pass
                    elif uv_max is not None and uv > uv_max * 100:
                        pass
                    else:
                        return nw, '净重赋值'
                else:
                    sv = suv.get_kg(cmd, year, flow)
                    if sv is not None and (uv < sv * 0.01 or uv > sv * 100):
                        pass
                    else:
                        return nw, '净重赋值'
            else:
                return nw, '净重赋值'

        # 3) 池
        muv, _ = _pool_uv(qu)
        if pd.notna(pv) and pv > 0 and muv:
            return pv / muv, 'PV除池中位算'

        return None, '无法修复'

    # ------ netWgt ------
    elif col == 'netWgt':
        # 1) 镜像
        if mirror:
            mn = num(mirror.get('netWgt'))
            if pd.notna(mn) and mn > 0 and mirror_is_preferable_for_mass_fields(row, mirror, suv):
                return mn, '镜像替换'

        # 2) SUV_kg (优先于 qty赋值: SUV 是统计校验的参考值，比来源不明的 altQty 更可靠)
        if pd.notna(pv) and pv > 0:
            sv = suv.get_kg(cmd, year, flow)
            if sv:
                return pv / sv, 'PV除SUV算'

        # 2b) qu==8 时用 qty —— 但需校验 UV 合理性，防止 altQty 数据错误导致 netWgt 异常放大
        if qu == 8 and pd.notna(qty) and qty > 0:
            if pd.notna(pv) and pv > 0:
                uv = pv / qty
                kg_bounds = suv.get_kg_bounds(cmd, year, flow)
                if kg_bounds is not None:
                    _, uv_min, uv_max, _ = kg_bounds
                    if uv_min is not None and uv < uv_min * 0.01:
                        pass
                    elif uv_max is not None and uv > uv_max * 100:
                        pass
                    else:
                        return qty, 'qty赋值'
                else:
                    sv = suv.get_kg(cmd, year, flow)
                    if sv is not None and (uv < sv * 0.01 or uv > sv * 100):
                        pass
                    else:
                        return qty, 'qty赋值'
            else:
                return qty, 'qty赋值'

        # 3) 池
        _, muv_kg = _pool_uv(qu)
        if pd.notna(pv) and pv > 0 and muv_kg:
            return pv / muv_kg, 'PV除池中位算'

        return None, '无法修复'

    return None, '无法修复'


def value_changed(old_val: Any, new_val: Any, rel_tol: float = 1e-9, abs_tol: float = 1e-9) -> bool:
    """判断数值是否发生了实际变化。"""
    old_num = num(old_val)
    new_num = num(new_val)
    if pd.isna(old_num) and pd.isna(new_num):
        return False
    if pd.isna(old_num) != pd.isna(new_num):
        return True
    return not np.isclose(old_num, new_num, rtol=rel_tol, atol=abs_tol, equal_nan=True)


def is_unit8_consistent(qty_val: Any, netwgt_val: Any) -> bool:
    """qtyUnitCode=8 时, qty 与 netWgt 是否基本一致。"""
    qty_num = num(qty_val)
    nw_num = num(netwgt_val)
    if pd.isna(qty_num) or pd.isna(nw_num) or qty_num <= 0 or nw_num <= 0:
        return False
    ratio = qty_num / nw_num
    return 0.5 <= ratio <= 2.0


def qty_netwgt_ratio(qty_val: Any, netwgt_val: Any) -> Optional[float]:
    """返回 qty/netWgt 比值。"""
    qty_num = num(qty_val)
    nw_num = num(netwgt_val)
    if pd.isna(qty_num) or pd.isna(nw_num) or qty_num <= 0 or nw_num <= 0:
        return None
    return qty_num / nw_num


def build_qty_unit_vote_maps(df: pd.DataFrame) -> Dict[str, Dict[Any, Tuple[int, float]]]:
    """
    构建 qtyUnitCode 投票映射。
    返回:
      {
        'year_flow': {(refYear, flowCode): (unit, share)},
        'flow': {flowCode: (unit, share)},
        'global': {'all': (unit, share)},
      }
    """
    valid = df.copy()
    valid['qtyUnitCode'] = pd.to_numeric(valid['qtyUnitCode'], errors='coerce')
    valid = valid[valid['qtyUnitCode'] > 0]
    result = {'year_flow': {}, 'flow': {}, 'global': {}}
    if valid.empty:
        return result

    def _top_vote(series: pd.Series) -> Tuple[int, float]:
        counts = series.value_counts()
        if counts.empty:
            return (-1, 0.0)
        top_unit = int(counts.index[0])
        share = float(counts.iloc[0] / counts.sum())
        return top_unit, share

    for (year, flow), grp in valid.groupby(['refYear', 'flowCode'], dropna=False):
        result['year_flow'][(int(year), str(flow))] = _top_vote(grp['qtyUnitCode'])
    for flow, grp in valid.groupby(['flowCode'], dropna=False):
        result['flow'][str(flow)] = _top_vote(grp['qtyUnitCode'])
    result['global']['all'] = _top_vote(valid['qtyUnitCode'])
    return result


def lookup_vote_unit(vote_maps: Dict[str, Dict[Any, Tuple[int, float]]], year: int, flow: str) -> Tuple[Optional[int], float]:
    """按 年份+流向 → 流向 → 全局 的顺序查找投票单位。"""
    for keyspace, key in [
        ('year_flow', (int(year), str(flow))),
        ('flow', str(flow)),
        ('global', 'all'),
    ]:
        top = vote_maps.get(keyspace, {}).get(key)
        if top:
            unit, share = top
            if unit > 0:
                return unit, share
    return None, 0.0


def infer_missing_qty_unit(row: pd.Series, mirror: Optional[dict], suv: SUVLookup,
                           vote_maps: Dict[str, Dict[Any, Tuple[int, float]]]) -> Tuple[Optional[int], str]:
    """
    为 qtyUnitCode<=0 的记录推断单位码。
    规则顺序:
      1) 强结构: qty/netWgt 极接近 1 -> 8
      2) 直接来源: 镜像替换/镜像uv换算/净重赋值
      3) 弱结构 + 投票法/镜像单位
      4) 单纯投票法
    """
    qu = int(row.get('qtyUnitCode', -1)) if pd.notna(row.get('qtyUnitCode')) else -1
    if qu > 0:
        return None, ''

    flow = str(row.get('flowCode', ''))
    year = int(row.get('refYear')) if pd.notna(row.get('refYear')) else 0
    action_qty = str(row.get('actionQty', '') or '')
    ratio = qty_netwgt_ratio(row.get('qty'), row.get('netWgt'))

    if ratio is not None and UNIT8_STRONG_LOW <= ratio <= UNIT8_STRONG_HIGH:
        return 8, '结构判定为kg'

    mirror_qu = None
    if mirror and pd.notna(mirror.get('qtyUnitCode')):
        try:
            mq = int(mirror.get('qtyUnitCode'))
            if mq > 0:
                mirror_qu = mq
        except Exception:
            mirror_qu = None

    if action_qty in ('镜像替换', '镜像uv换算') and mirror_qu is not None:
        return mirror_qu, '继承镜像单位'
    if action_qty == '净重赋值':
        return 8, '由净重推断为kg'

    voted_unit, voted_share = lookup_vote_unit(vote_maps, year, flow)
    if ratio is not None and UNIT8_WEAK_LOW <= ratio <= UNIT8_WEAK_HIGH:
        if voted_unit == 8 and voted_share >= UNIT_VOTE_MIN_SHARE:
            return 8, '结构候选+投票判定为kg'
        if mirror_qu == 8:
            return 8, '结构候选+镜像单位为kg'

    if voted_unit is not None and voted_share >= UNIT_VOTE_MIN_SHARE:
        return voted_unit, '多数投票补单位'

    return None, ''


def mirror_is_preferable_for_mass_fields(row: pd.Series, mirror: Optional[dict], suv: Optional[SUVLookup] = None) -> bool:
    """避免用一个自身明显不自洽的镜像记录去覆盖当前自洽记录的 qty/netWgt。"""
    reliable, _ = mirror_is_reliable(row, mirror, suv)
    if not reliable:
        return False
    qu = int(row['qtyUnitCode']) if pd.notna(row.get('qtyUnitCode')) else -1
    mqu = int(mirror.get('qtyUnitCode', -1)) if pd.notna(mirror.get('qtyUnitCode')) else -1
    if qu != 8 or mqu != 8:
        return True
    current_consistent = is_unit8_consistent(row.get('qty'), row.get('netWgt'))
    mirror_consistent = is_unit8_consistent(mirror.get('qty'), mirror.get('netWgt'))
    if current_consistent and not mirror_consistent:
        return False
    return True


# =========================================================================
# 7. 构建文件级镜像索引
# =========================================================================

def build_file_index(df: pd.DataFrame) -> dict:
    """将 DataFrame 建成 {(cmdCode, year, reporter, partner, flow): row_dict}"""
    idx = {}
    for r in df.itertuples(index=False):
        try:
            row_dict = r._asdict()
            key = (str(row_dict['cmdCode']), row_dict['refYear'], str(row_dict['reporterCode']),
                   str(row_dict['partnerCode']), str(row_dict['flowCode']))
            idx[key] = row_dict
        except Exception:
            continue
    return idx


def build_file_dual_index(df: pd.DataFrame) -> Tuple[dict, dict]:
    """同时构建精确索引和不含 cmdCode 的镜像索引，避免逐行扫描家族文件。"""
    exact_idx = {}
    pair_idx = {}
    for r in df.itertuples(index=False):
        try:
            row_dict = r._asdict()
            year = row_dict['refYear']
            reporter = str(row_dict['reporterCode'])
            partner = str(row_dict['partnerCode'])
            flow = str(row_dict['flowCode'])
            exact_key = (str(row_dict['cmdCode']), year, reporter, partner, flow)
            pair_key = (year, reporter, partner, flow)
            exact_idx[exact_key] = row_dict
            # 与原逻辑一致：同一 pair 多条时保留最后一条
            pair_idx[pair_key] = row_dict
        except Exception:
            continue
    return exact_idx, pair_idx


# =========================================================================
# 8. 预过滤：批量全文件夹一次性删除 reporterCode==partnerCode & partner2 汇总去重
# =========================================================================

def _prefilter_single_file(csv_path: str) -> dict:
    """
    对单个 CSV 文件执行预过滤（原地覆盖）:
      1. 物理删除 reporterCode == partnerCode 的记录
      2. partner2 汇总去重:
         - 同一 key 下若存在 partner2Code=0，直接删除该 key 下所有 partner2Code!=0 的明细行
         - 同一 key 下若不存在 partner2Code=0，保留所有明细行，记录 key 供终端提示
    返回统计信息 dict（含 detail_only_keys 列表）。
    """
    try:
        df = pd.read_csv(csv_path, low_memory=False)
    except Exception as exc:
        return dict(file=os.path.basename(csv_path), status='failed', error=str(exc),
                    self_trade_removed=0, partner2_removed=0, input_rows=0, output_rows=0,
                    detail_only_keys=[])

    input_rows = len(df)
    self_trade_removed = 0
    partner2_removed = 0
    detail_only_keys = []

    # ---- 1. 删除 reporterCode == partnerCode ----
    reporter = pd.to_numeric(df['reporterCode'], errors='coerce')
    partner = pd.to_numeric(df['partnerCode'], errors='coerce')
    valid = reporter.notna() & partner.notna()
    self_trade_mask = valid & (reporter == partner)
    self_trade_removed = int(self_trade_mask.sum())
    if self_trade_removed > 0:
        df = df.loc[~self_trade_mask].reset_index(drop=True)

    # ---- 2. partner2 汇总去重 ----
    # 同一 key(refYear,reporterCode,partnerCode,flowCode,cmdCode,classificationCode) 下:
    #   - 若存在 partner2Code=0 的汇总行 → 直接删除该 key 下所有 partner2Code!=0 的明细行
    #   - 若不存在 partner2Code=0 → 保留明细行，记录 key 供终端提示
    if 'partner2Code' in df.columns:
        _before_p2 = len(df)
        df['_p2num'] = pd.to_numeric(df['partner2Code'], errors='coerce').fillna(-1).astype(int)
        _dedup_key = ['refYear', 'reporterCode', 'partnerCode', 'flowCode', 'cmdCode', 'classificationCode']

        # 确保 key 列为字符串，避免数值型 groupby 产生浮点索引
        for _kc in ['reporterCode', 'partnerCode', 'cmdCode', 'classificationCode']:
            df[_kc] = df[_kc].astype(str)

        _is_summary = df['_p2num'] == 0
        _is_detail = df['_p2num'] != 0

        # 找出存在 partner2Code=0 的 key 集合
        _summary_keys = set(df.loc[_is_summary].set_index(_dedup_key).index)
        # 找出仅有 partner2Code!=0 的 key 集合（不含汇总行的明细 key）
        _detail_keys = set(df.loc[_is_detail].set_index(_dedup_key).index)

        # 有汇总行的 key：删除该 key 下所有明细行
        _has_summary_keys = _summary_keys & _detail_keys
        if _has_summary_keys:
            _key_index = pd.MultiIndex.from_frame(df[_dedup_key])
            _is_dup_key = _key_index.isin(_has_summary_keys)
            _drop_mask = _is_dup_key & _is_detail
            _rows_to_drop = df.index[_drop_mask].tolist()
            if _rows_to_drop:
                df.drop(index=_rows_to_drop, inplace=True)

        # 无汇总行、仅有明细的 key：保留，但记录下来用于终端提示
        _detail_only_keys = _detail_keys - _summary_keys
        if _detail_only_keys:
            for _k in sorted(_detail_only_keys):
                if isinstance(_k, tuple):
                    detail_only_keys.append(list(_k))
                else:
                    detail_only_keys.append([_k])

        df.drop(columns=['_p2num'], inplace=True)
        df.reset_index(drop=True, inplace=True)
        partner2_removed = _before_p2 - len(df)

    # ---- 原地覆盖写入（原子操作） ----
    total_removed = self_trade_removed + partner2_removed
    if total_removed > 0:
        parent_dir = os.path.dirname(csv_path)
        with tempfile.NamedTemporaryFile(
            mode='w', suffix='.csv', delete=False, dir=parent_dir,
            encoding='utf-8-sig', newline=''
        ) as tmp:
            temp_path = tmp.name
        try:
            df.to_csv(temp_path, index=False, encoding='utf-8-sig')
            os.replace(temp_path, csv_path)
        finally:
            if os.path.exists(temp_path):
                os.unlink(temp_path)

    return dict(
        file=os.path.basename(csv_path), status='success',
        self_trade_removed=self_trade_removed,
        partner2_removed=partner2_removed,
        input_rows=input_rows,
        output_rows=len(df),
        detail_only_keys=detail_only_keys,
    )


def batch_prefilter(data_dir: str,
                    logger: Optional[logging.Logger] = None) -> None:
    """
    批量预过滤：遍历 data_dir 下所有 CSV，一次性删除:
      1. reporterCode == partnerCode 的记录
      2. partner2 汇总去重（存在 partner2Code=0 时删除该 key 下所有明细行）
    多进程并行，原地覆盖文件。
    终端输出仅含明细行、无汇总行的 key 提示信息。
    """
    csv_files = sorted([
        os.path.join(data_dir, f)
        for f in os.listdir(data_dir)
        if f.endswith('.csv') and not f.startswith('._')
    ])

    if not csv_files:
        if logger:
            logger.info("[prefilter] 文件夹内无 CSV 文件，跳过预过滤")
        return

    num_workers = min(os.cpu_count() or 4, len(csv_files), 8)

    if logger:
        logger.info("[prefilter] 开始批量预过滤: %d 个文件, %d 进程",
                    len(csv_files), num_workers)

    total_self_trade = 0
    total_p2 = 0
    total_input = 0
    total_output = 0
    failed_files = []
    all_detail_only_keys = []

    with ProcessPoolExecutor(max_workers=num_workers) as executor:
        future_map = {
            executor.submit(_prefilter_single_file, p): p
            for p in csv_files
        }
        for future in as_completed(future_map):
            result = future.result()
            if result['status'] == 'success':
                total_self_trade += result['self_trade_removed']
                total_p2 += result['partner2_removed']
                total_input += result['input_rows']
                total_output += result['output_rows']
                if result.get('detail_only_keys'):
                    all_detail_only_keys.append((result['file'], result['detail_only_keys']))
                if logger and (result['self_trade_removed'] > 0 or result['partner2_removed'] > 0):
                    logger.info("[prefilter] %s: 自贸删除=%d partner2去重=%d",
                                result['file'], result['self_trade_removed'], result['partner2_removed'])
            else:
                failed_files.append(result)
                if logger:
                    logger.warning("[prefilter] %s: 失败 - %s", result['file'], result.get('error', ''))

    if logger:
        logger.info("[prefilter] 批量预过滤完成: 总输入=%s 自贸删除=%s partner2去重=%s 保留=%s 失败=%d",
                    f"{total_input:,}", f"{total_self_trade:,}", f"{total_p2:,}",
                    f"{total_output:,}", len(failed_files))

    # 终端输出：仅含明细行、无汇总行的 key 提示
    if all_detail_only_keys:
        _dedup_key_names = ['refYear', 'reporterCode', 'partnerCode', 'flowCode', 'cmdCode', 'classificationCode']
        print("\n" + "=" * 80)
        print("以下 key 仅有 partner2Code≠0 的明细行、无 partner2Code=0 的汇总行（已保留，未删除）:")
        print(f"  key 定义: ({', '.join(_dedup_key_names)})")
        print("-" * 80)
        for fname, keys in all_detail_only_keys:
            for k in keys:
                if isinstance(k, list):
                    key_str = ", ".join(str(v) for v in k)
                else:
                    key_str = str(k)
                print(f"  [{fname}] ({key_str})")
        print("=" * 80)


# =========================================================================
# 9. 处理单个文件
# =========================================================================

def process_one_file(fname: str, suv: SUVLookup, tracker: ProductFamilyTracker,
                     reliability: Dict[str, float],
                     qty_unit_mapping: Dict[str, Dict[str, Any]]) -> dict:
    """处理单个 cmdCode CSV 文件"""
    cmd = fname.replace('.csv', '')
    logger = logging.getLogger(cmd)

    _t_file_start = time.time()

    # ---- Stage: 读取主文件 ----
    logger.info("[stage] 开始处理文件 %s", fname)
    _t0 = time.time()
    df = pd.read_csv(os.path.join(DATA_DIR, fname))

    total = len(df)
    _t_read = time.time() - _t0
    logger.info("[stage] 读取主文件完成: rows=%s 耗时=%.2fs", f"{total:,}", _t_read)
    mapped_unit_info = qty_unit_mapping.get(cmd, {})

    # ---- Stage: 构建单位投票索引 ----
    _t0 = time.time()
    qty_unit_vote_maps = build_qty_unit_vote_maps(df)
    _t_vote = time.time() - _t0
    logger.info("[stage] 构建单位投票索引完成: 耗时=%.2fs", _t_vote)

    if 'qtyUnitAbbr' in df.columns:
        df['qtyUnitAbbr'] = df['qtyUnitAbbr'].astype('object')

    # ---- Stage: 构建当前文件镜像索引 ----
    _t0 = time.time()
    family = tracker.get_family(cmd)
    pool_parts = [df]
    fam_indexes = {}              # {cmdCode: exact_index_dict}
    fam_pair_indexes = {}         # {cmdCode: pair_index_dict_without_cmdCode}
    fam_indexes[cmd], fam_pair_indexes[cmd] = build_file_dual_index(df)
    _self_index_len = len(fam_indexes[cmd])
    _t_self_index = time.time() - _t0
    logger.info("[stage] 当前文件镜像索引完成: family_size=%d 索引行数=%s 耗时=%.2fs",
                len(family), f"{_self_index_len:,}", _t_self_index)

    # ---- Stage: 加载家族文件 ----
    _t0 = time.time()
    _fam_file_count = 0
    _fam_row_count = 0
    for fc in family:
        if fc == cmd:
            continue
        fp = os.path.join(DATA_DIR, f"{fc}.csv")
        if os.path.exists(fp):
            try:
                fdf = pd.read_csv(fp)
                pool_parts.append(fdf)
                fam_indexes[fc], fam_pair_indexes[fc] = build_file_dual_index(fdf)
                _fam_file_count += 1
                _fam_row_count += len(fdf)
            except Exception:
                continue
    _t_family_load = time.time() - _t0
    logger.info("[stage] 家族文件加载完成: files=%d rows=%s 耗时=%.2fs",
                _fam_file_count, f"{_fam_row_count:,}", _t_family_load)

    # ---- Stage: pool_stats ----
    _t0 = time.time()
    pool = pd.concat(pool_parts, ignore_index=True) if len(pool_parts) > 1 else df
    pool_stats = compute_pool_stats(pool)
    _pool_rows = len(pool)
    _qty_units = len([k for k in pool_stats.keys() if k != 'global'])
    _t_pool = time.time() - _t0
    logger.info("[stage] pool_stats 完成: pool_rows=%s qty_units=%d 耗时=%.2fs",
                f"{_pool_rows:,}", _qty_units, _t_pool)

    # 新增列
    df['status'] = 'normal'
    df['isRawPV'] = True
    df['isRawQty'] = True
    df['isRawNetWgt'] = True
    df['actionPV'] = ''
    df['actionQty'] = ''
    df['actionNetWgt'] = ''
    df['originalPV'] = df['primaryValue']
    df['mirrorPV'] = np.nan
    df['originalQty'] = df['qty']
    df['mirrorQty'] = np.nan
    df['originalNetWgt'] = df['netWgt']
    df['mirrorNetWgt'] = np.nan

    counts = dict(reflow=0, normal=0, fixed=0, unresolved=0)

    # ---- Stage: 逐行清洗 ----
    logger.info("[stage] 开始逐行清洗: rows=%s", f"{total:,}")
    _t_row_start = time.time()
    _api_calls_before = suv._stats['api_calls']
    _api_hits_before = suv._stats['api_hits']
    _api_failures_before = suv._stats['api_failures']
    _progress_interval = max(total // 10, 1000)
    _processed = 0

    for idx, row in enumerate(df.to_dict('records')):
        _processed += 1
        if _processed % _progress_interval == 0 or _processed == total:
            _elapsed_so_far = time.time() - _t_row_start
            logger.info("[stage] 逐行清洗进度: %s/%s (%.1f%%) 已耗时=%.2fs",
                        f"{_processed:,}", f"{total:,}",
                        _processed / total * 100, _elapsed_so_far)
        flow = str(row.get('flowCode', ''))
        year = int(row['refYear']) if pd.notna(row.get('refYear')) else 0
        special_status = ''

        # --- 跳过 reflow ---
        if flow in ('RM', 'RX'):
            df.at[idx, 'status'] = 'reflow_skipped'
            counts['reflow'] += 1
            continue

        # --- 查找镜像 (从家族中找) ---
        mirror = None
        target_cmd = str(row.get('cmdCode', ''))
        target_year = row.get('refYear')
        target_reporter = str(row.get('partnerCode', ''))
        target_partner = str(row.get('reporterCode', ''))
        target_flow = 'X' if flow == 'M' else 'M'

        mk = (target_cmd, target_year, target_reporter, target_partner, target_flow)
        pair_mk = (target_year, target_reporter, target_partner, target_flow)
        # 先在相同 cmdCode 精确索引中找
        mirror = fam_indexes.get(target_cmd, {}).get(mk)
        if mirror is None:
            # 再去家族其他索引中找；用 pair_idx 代替原来的全表扫描
            for fc in family:
                if fc == target_cmd:
                    continue
                mirror = fam_pair_indexes.get(fc, {}).get(pair_mk)
                if mirror is not None:
                    break

        if mirror is not None:
            df.at[idx, 'mirrorQty'] = num(mirror.get('qty'))
            df.at[idx, 'mirrorNetWgt'] = num(mirror.get('netWgt'))
            df.at[idx, 'mirrorPV'] = num(mirror.get('primaryValue'))

        # --- 单位统一: 使 qtyUnitCode 与 SUV 表可用单位对齐 ---
        # A. 当前单位在 SUV 中可用且 qty 缺失 → 用 PV/SUV 反推 qty
        # B. altQtyUnitCode 对应单位有 SUV → 用 altQty
        # C. SUV 有 kg 数据 → qty = netWgt, qtyUnitCode = 8
        # D. SUV 表有其他可用单位 → 用 PV/SUV 反推 qty
        # E. 顺延到后续年份寻找同商品同流向的可用单位/SUV
        # F. 外部映射表推荐单位 → 作为最后 fallback 尝试补 unit/qty
        qty_unit = int(row.get('qtyUnitCode', -1)) if pd.notna(row.get('qtyUnitCode')) else -1
        qty_val = num(row.get('qty'))
        needs_qty_repair = pd.isna(qty_val) or qty_val <= 0
        current_unit_has_suv = qty_unit > 0 and suv.get(cmd, year, flow, qty_unit) is not None
        if qty_unit <= 0 or not current_unit_has_suv or needs_qty_repair:
            target_qu = None
            new_qty = None
            new_abbr = ''
            unit_reason = ''
            pv_v = num(row.get('primaryValue'))

            # 路径 A: 当前单位有 SUV 且 qty 缺失 → 直接用 PV/SUV 反推 qty
            if qty_unit > 0 and current_unit_has_suv and needs_qty_repair and pd.notna(pv_v) and pv_v > 0:
                suv_v = suv.get(cmd, year, flow, qty_unit)
                if suv_v:
                    target_qu = qty_unit
                    new_qty = pv_v / suv_v
                    new_abbr = suv.get_unit_abbr(cmd, year, flow, qty_unit)
                    unit_reason = f'按当前单位{qty_unit}的SUV反推qty'

            # 路径 B: altQtyUnitCode 对应单位在 SUV 表中有记录 —— 但需校验 UV 合理性
            alt_qu = row.get('altQtyUnitCode')
            alt_q = row.get('altQty')
            if target_qu is None and pd.notna(alt_qu) and pd.notna(alt_q):
                aq = int(alt_qu)
                alt_q_float = float(alt_q)
                if aq > 0 and alt_q_float > 0 and suv.get(cmd, year, flow, aq) is not None:
                    alt_uv_ok = True
                    if pd.notna(pv_v) and pv_v > 0:
                        uv_alt = pv_v / alt_q_float
                        alt_bounds = suv.get_bounds(cmd, year, flow, aq)
                        if alt_bounds is not None:
                            _, uv_min_alt, uv_max_alt, _ = alt_bounds
                            if uv_min_alt is not None and uv_alt < uv_min_alt * 0.01:
                                alt_uv_ok = False
                            elif uv_max_alt is not None and uv_alt > uv_max_alt * 100:
                                alt_uv_ok = False
                        else:
                            suv_v_alt = suv.get(cmd, year, flow, aq)
                            if suv_v_alt is not None and (uv_alt < suv_v_alt * 0.01 or uv_alt > suv_v_alt * 100):
                                alt_uv_ok = False
                    if alt_uv_ok:
                        target_qu = aq
                        new_qty = alt_q_float
                        new_abbr = str(row.get('altQtyUnitAbbr', '') or '')
                        unit_reason = f'采用altQty单位{aq}'

            # 路径 C: SUV 有 kg 数据 → 用 netWgt 作为 qty
            if target_qu is None:
                nw_v = num(row.get('netWgt'))
                if pd.notna(nw_v) and nw_v > 0 and suv.get_kg(cmd, year, flow) is not None:
                    target_qu = 8
                    new_qty = float(nw_v)
                    new_abbr = suv.get_unit_abbr(cmd, year, flow, 8)
                    unit_reason = '采用kg SUV并以netWgt补qty'

            # 路径 D: SUV 表有其他可用单位 → 用 PV/SUV 反推 qty
            if target_qu is None:
                if pd.notna(pv_v) and pv_v > 0:
                    for au in prioritize_qty_suv_units(suv.get_available_units(cmd, year, flow)):
                        if au == qty_unit:
                            continue
                        suv_v = suv.get(cmd, year, flow, au)
                        if suv_v:
                            target_qu = au
                            new_qty = pv_v / suv_v
                            new_abbr = suv.get_unit_abbr(cmd, year, flow, au)
                            unit_reason = f'采用可用SUV单位{au}并由PV反推qty'
                            break

            # 路径 E: 顺延到后续年份寻找可用单位/SUV
            if target_qu is None:
                future_alt_q = float(alt_q) if pd.notna(alt_q) else None
                future_nw_v = num(row.get('netWgt'))

                if qty_unit > 0:
                    future_suv, future_year = suv.get_forward(cmd, year, flow, qty_unit)
                    if future_suv is not None and pd.notna(pv_v) and pv_v > 0:
                        target_qu = qty_unit
                        new_qty = pv_v / future_suv
                        new_abbr = suv.get_unit_abbr(cmd, future_year, flow, qty_unit)
                        unit_reason = f'顺延到{future_year}年沿用单位{qty_unit}并由PV反推qty'

                if target_qu is None and pd.notna(alt_qu) and future_alt_q is not None:
                    aq = int(alt_qu)
                    future_suv, future_year = suv.get_forward(cmd, year, flow, aq)
                    if aq > 0 and future_alt_q > 0 and future_suv is not None:
                        future_alt_uv_ok = True
                        if pd.notna(pv_v) and pv_v > 0:
                            uv_future_alt = pv_v / future_alt_q
                            if uv_future_alt < future_suv * 0.01 or uv_future_alt > future_suv * 100:
                                future_alt_uv_ok = False
                        if future_alt_uv_ok:
                            target_qu = aq
                            new_qty = future_alt_q
                            new_abbr = str(row.get('altQtyUnitAbbr', '') or '') or suv.get_unit_abbr(cmd, future_year, flow, aq)
                            unit_reason = f'顺延到{future_year}年采用altQty单位{aq}'

                if target_qu is None:
                    future_kg_suv, future_year = suv.get_forward(cmd, year, flow, 8)
                    if pd.notna(future_nw_v) and future_nw_v > 0 and future_kg_suv is not None:
                        target_qu = 8
                        new_qty = float(future_nw_v)
                        new_abbr = suv.get_unit_abbr(cmd, future_year, flow, 8)
                        unit_reason = f'顺延到{future_year}年采用kg SUV并以netWgt补qty'

                if target_qu is None and pd.notna(pv_v) and pv_v > 0:
                    future_units_by_priority: List[Tuple[int, int]] = []
                    future_units = suv.get_forward_available_units(cmd, year, flow)
                    future_year_by_unit = {unit: future_year for unit, future_year in future_units}
                    for au in prioritize_qty_suv_units([unit for unit, _ in future_units]):
                        future_year = future_year_by_unit.get(au)
                        if future_year is not None:
                            future_units_by_priority.append((au, future_year))

                    for au, future_year in future_units_by_priority:
                        future_suv, _ = suv.get_forward(cmd, year, flow, au)
                        if future_suv:
                            target_qu = au
                            new_qty = pv_v / future_suv
                            new_abbr = suv.get_unit_abbr(cmd, future_year, flow, au)
                            unit_reason = f'顺延到{future_year}年采用单位{au}并由PV反推qty'
                            break

            # 路径 F: 外部映射表推荐单位作为最后 fallback
            if target_qu is None and mapped_unit_info:
                mapped_qu = int_or(mapped_unit_info.get('recommended_qtyUnitCode'))
                mapped_abbr = str(mapped_unit_info.get('recommended_qtyUnitAbbr', '') or '')
                if mapped_qu > 0:
                    suv_v = suv.get(cmd, year, flow, mapped_qu)
                    if pd.notna(alt_q) and pd.notna(alt_qu) and int_or(alt_qu) == mapped_qu and float(alt_q) > 0:
                        mapped_alt_uv_ok = True
                        if pd.notna(pv_v) and pv_v > 0:
                            uv_mapped_alt = pv_v / float(alt_q)
                            if suv_v is not None and (uv_mapped_alt < suv_v * 0.01 or uv_mapped_alt > suv_v * 100):
                                mapped_alt_uv_ok = False
                        if mapped_alt_uv_ok:
                            target_qu = mapped_qu
                            new_qty = float(alt_q)
                            new_abbr = mapped_abbr or str(row.get('altQtyUnitAbbr', '') or '')
                            unit_reason = f'采用映射表推荐单位{mapped_qu}并使用altQty'
                    elif mapped_qu == 8:
                        nw_v = num(row.get('netWgt'))
                        if pd.notna(nw_v) and nw_v > 0 and suv_v is not None:
                            target_qu = mapped_qu
                            new_qty = float(nw_v)
                            new_abbr = mapped_abbr or suv.get_unit_abbr(cmd, year, flow, mapped_qu)
                            unit_reason = f'采用映射表推荐单位{mapped_qu}并使用netWgt'
                    if target_qu is None and suv_v is not None and pd.notna(pv_v) and pv_v > 0:
                        target_qu = mapped_qu
                        new_qty = pv_v / suv_v
                        new_abbr = mapped_abbr or suv.get_unit_abbr(cmd, year, flow, mapped_qu)
                        unit_reason = f'采用映射表推荐单位{mapped_qu}并由PV反推qty'
                    if target_qu is None:
                        target_qu = mapped_qu
                        new_abbr = mapped_abbr
                        unit_reason = f'采用映射表推荐单位{mapped_qu}'

            if target_qu is not None:
                df.at[idx, 'qtyUnitCode'] = target_qu
                row['qtyUnitCode'] = target_qu
                if new_abbr:
                    df.at[idx, 'qtyUnitAbbr'] = new_abbr
                    row['qtyUnitAbbr'] = new_abbr
                if new_qty is not None and new_qty > 0:
                    df.at[idx, 'qty'] = new_qty
                    row['qty'] = new_qty
                df.at[idx, 'isRawQty'] = False
                if unit_reason:
                    df.at[idx, 'actionQty'] = unit_reason

        # --- qtyUnitCode 缺失补全: 结构判定 / 来源判定 / 投票法 ---
        current_qu = int(row.get('qtyUnitCode', -1)) if pd.notna(row.get('qtyUnitCode')) else -1
        if current_qu <= 0:
            inferred_qu, inferred_reason = infer_missing_qty_unit(row, mirror, suv, qty_unit_vote_maps)
            if inferred_qu is not None and inferred_qu > 0:
                df.at[idx, 'qtyUnitCode'] = inferred_qu
                row['qtyUnitCode'] = inferred_qu
                inferred_abbr = suv.get_unit_abbr(cmd, year, flow, inferred_qu)
                if inferred_abbr:
                    df.at[idx, 'qtyUnitAbbr'] = inferred_abbr
                    row['qtyUnitAbbr'] = inferred_abbr
                df.at[idx, 'isRawQty'] = False
                if not str(df.at[idx, 'actionQty']).strip():
                    df.at[idx, 'actionQty'] = inferred_reason
            elif mapped_unit_info:
                mapped_qu = int_or(mapped_unit_info.get('recommended_qtyUnitCode'))
                mapped_abbr = str(mapped_unit_info.get('recommended_qtyUnitAbbr', '') or '')
                if mapped_qu > 0:
                    df.at[idx, 'qtyUnitCode'] = mapped_qu
                    row['qtyUnitCode'] = mapped_qu
                    if mapped_abbr:
                        df.at[idx, 'qtyUnitAbbr'] = mapped_abbr
                        row['qtyUnitAbbr'] = mapped_abbr
                    df.at[idx, 'isRawQty'] = False
                    if not str(df.at[idx, 'actionQty']).strip():
                        df.at[idx, 'actionQty'] = f'映射表推荐单位{mapped_qu}'

        # --- 异常检测 ---
        anomalies = detect_anomalies(row, mirror, suv, pool_stats)
        missing_core = any(
            pd.isna(num(row.get(col))) or num(row.get(col)) <= 0
            for col in ['primaryValue', 'qty', 'netWgt']
        )

        if not anomalies and not missing_core:
            counts['normal'] += 1
            continue

        # --- 修复 ---
        fixed_any = False
        # 列名映射: col -> (isRaw_flag, action_label)
        _COL_META = {
            'primaryValue': ('isRawPV', 'actionPV'),
            'qty': ('isRawQty', 'actionQty'),
            'netWgt': ('isRawNetWgt', 'actionNetWgt'),
        }
        for col in ['primaryValue', 'qty', 'netWgt']:
            cv = num(row.get(col))
            # 需修复: 缺失/零/或该列有异常标记
            col_anomaly = any(
                (a['col'] == col or a['col'].endswith(f'_{col}')) and a.get('severity') in ('warn', 'error')
                for a in anomalies
            )
            if pd.isna(cv) or cv <= 0 or col_anomaly:
                new_val, method = repair_value(col, row, mirror, suv, pool_stats)
                raw_col, act_col = _COL_META[col]
                if method != '无法修复' and new_val is not None:
                    if value_changed(cv, new_val):
                        df.at[idx, col] = new_val
                        row[col] = new_val
                        df.at[idx, raw_col] = False
                        df.at[idx, act_col] = method
                        fixed_any = True

        # --- 特殊: 镜像量级裁决 ---
        if mirror is not None and not fixed_any:
            current_suv_ok = record_suv_within_bounds(row, suv)
            mirror_suv_ok = record_suv_within_bounds(mirror, suv)
            bilateral_suv_valid = current_suv_ok and mirror_suv_ok
            prefer_current_by_suv = current_suv_ok and not mirror_suv_ok
            if bilateral_suv_valid or prefer_current_by_suv:
                special_status = 'unresolved'
            else:
                mpv = num(mirror.get('primaryValue'))
                cpv = num(df.at[idx, 'primaryValue'])
                if pd.notna(mpv) and mpv > 0 and pd.notna(cpv) and cpv > 0:
                    log_diff = abs(np.log10(cpv) - np.log10(mpv))
                    if log_diff > 1.0:  # >10 倍
                        rel_r = reliability.get(str(row.get('reporterCode', '')), 0.5)
                        rel_m = reliability.get(str(mirror.get('reporterCode', '')), 0.5)
                        if flow == 'X':
                            rel_r += 0.05
                        if rel_r >= rel_m:
                            special_status = 'kept_by_reliability'
                            fixed_any = True
                        else:
                            val = num(mirror.get('primaryValue'))
                            if pd.notna(val) and val > 0:
                                if flow == 'M':
                                    df.at[idx, 'primaryValue'] = val * (1 + CIF_RATE)
                                    row['primaryValue'] = val * (1 + CIF_RATE)
                                else:
                                    df.at[idx, 'primaryValue'] = val / (1 + CIF_RATE)
                                    row['primaryValue'] = val / (1 + CIF_RATE)
                                df.at[idx, 'isRawPV'] = False
                                df.at[idx, 'actionPV'] = '镜像可信替换'
                                special_status = 'replaced_by_reliability'
                                fixed_any = True

        if fixed_any:
            df.at[idx, 'status'] = special_status or 'fixed'
            counts['fixed'] += 1
        else:
            df.at[idx, 'status'] = special_status or 'unresolved'
            counts['unresolved'] += 1

    _t_row_loop = time.time() - _t_row_start
    _api_calls_delta = suv._stats['api_calls'] - _api_calls_before
    _api_hits_delta = suv._stats['api_hits'] - _api_hits_before
    _api_failures_delta = suv._stats['api_failures'] - _api_failures_before
    logger.info("[stage] 逐行清洗完成: 耗时=%.2fs API调用=%d 命中=%d 失败=%d",
                _t_row_loop, _api_calls_delta, _api_hits_delta, _api_failures_delta)

    # ---- Stage: 输出前剔除 M/X 无效核心字段记录 ----
    _t0 = time.time()
    remove_mask = mx_invalid_mask(df)
    mx_invalid_removed = int(remove_mask.sum())
    removed_mx_invalid = df.loc[remove_mask].copy()
    if mx_invalid_removed:
        df = df.loc[~remove_mask].copy()
        logger.info(
            "[stage] 输出前剔除 M/X 无效记录: removed=%d 明细将写入=%s",
            mx_invalid_removed,
            REMOVED_MX_INVALID_RECORDS_FILE,
        )
    _t_mx_invalid_filter = time.time() - _t0

    # ---- Stage: 写出结果（原子写入） ----
    _t0 = time.time()
    out_path = os.path.join(OUTPUT_DIR, fname.replace('.csv', '_clean.csv'))
    atomic_write_csv(df, out_path, index=False, encoding='utf-8-sig')
    append_removed_mx_invalid_records(removed_mx_invalid, fname)
    _t_write = time.time() - _t0
    logger.info("[stage] 写出结果完成: path=%s 耗时=%.2fs", out_path, _t_write)

    # ---- Stage: 文件汇总 ----
    _t_total = time.time() - _t_file_start
    logger.info("[stage] 文件汇总: total=%.2fs read=%.2fs vote=%.2fs self_index=%.2fs family_load=%.2fs pool=%.2fs row_loop=%.2fs mx_invalid_filter=%.2fs write=%.2fs",
                _t_total, _t_read, _t_vote, _t_self_index, _t_family_load, _t_pool, _t_row_loop, _t_mx_invalid_filter, _t_write)

    return dict(cmdCode=cmd, total=total, mx_invalid_removed=mx_invalid_removed, **counts)


def output_exists_for_input(fname: str) -> bool:
    """Return whether the cleaned output for an input cmdCode CSV already exists."""
    out_name = fname.replace('.csv', '_clean.csv')
    return os.path.exists(os.path.join(OUTPUT_DIR, out_name))


# =========================================================================
# 9. 交互式路径选择
# =========================================================================

# =========================================================================
# 10. 主入口
# =========================================================================

def main():
    # 直接使用全局默认路径，无需终端交互
    global RELIABILITY_CACHE_FILE
    RELIABILITY_CACHE_FILE = os.path.join(os.path.dirname(__file__), "country_reliability.csv")

    os.makedirs(OUTPUT_DIR, exist_ok=True)
    os.makedirs(CLEAN_LOG_DIR, exist_ok=True)
    for log_path in (
        REMOVED_MX_INVALID_RECORDS_FILE,
        REMOVED_MX_INVALID_SUMMARY_FILE,
        LEGACY_REMOVED_MX_ZERO_RECORDS_FILE,
        LEGACY_REMOVED_MX_ZERO_SUMMARY_FILE,
    ):
        if os.path.exists(log_path):
            os.remove(log_path)

    formatter = logging.Formatter(
        fmt='%(asctime)s [%(name)s] %(message)s',
        datefmt='%H:%M:%S',
    )
    root_logger = logging.getLogger()
    root_logger.handlers.clear()
    root_logger.setLevel(logging.INFO)
    console_handler = TqdmLoggingHandler()
    console_handler.setFormatter(formatter)
    root_logger.addHandler(console_handler)

    logger = logging.getLogger('main')
    logger.info("=" * 60)
    logger.info("UN Comtrade 数据清洗开始")
    logger.info(f"数据目录: {DATA_DIR}")
    logger.info(f"输出目录: {OUTPUT_DIR}")
    logger.info(f"清洗日志目录: {CLEAN_LOG_DIR}")
    logger.info("=" * 60)

    # ---- 预过滤：批量全文件夹一次性删除 reporterCode==partnerCode & partner2 汇总去重 ----
    t_prefilter_start = time.time()
    batch_prefilter(DATA_DIR, logger=logger)
    logger.info("[prefilter] 预过滤总耗时: %.1fs", time.time() - t_prefilter_start)

    # 加载 SUV
    logger.info("加载 SUV 文件...")
    ensure_suv_file_exists(SUV_FILE, logger=logger)
    suv = SUVLookup(SUV_FILE)
    logger.info(f"  SUV 本地条目: {suv._stats['local_count']}")

    # 加载 HS 转换权重
    logger.info("加载 HS 版本转换权重...")
    tracker = ProductFamilyTracker(CONVERSION_DIR)
    logger.info(f"  前向映射: {len(tracker.fwd)} 个代码")

    logger.info("加载 qtyUnitCode 映射表...")
    qty_unit_mapping = load_qty_unit_mapping(QTY_UNIT_MAPPING_FILE)
    logger.info(f"  映射表条目: {len(qty_unit_mapping)}")

    # 国家可靠分
    reliability = compute_country_reliability(DATA_DIR, cache_file=RELIABILITY_CACHE_FILE)

    # 遍历文件（批量模式）
    files = sorted([f for f in os.listdir(DATA_DIR)
                    if f.endswith('.csv') and not f.startswith('.')
                    and f != os.path.basename(__file__)])
    logger.info(f"共 {len(files)} 个文件待检查")

    pending_files = []
    skipped_existing = []
    for fname in files:
        if output_exists_for_input(fname):
            skipped_existing.append(fname)
        else:
            pending_files.append(fname)

    logger.info(f"已存在输出、将跳过: {len(skipped_existing)} 个文件")
    for fname in skipped_existing:
        logger.info(f"跳过已处理文件: {fname} -> {fname.replace('.csv', '_clean.csv')}")

    files = pending_files
    logger.info(f"实际待处理: {len(files)} 个文件")

    all_summary = []
    t_start = datetime.now()

    if not files:
        logger.info("没有需要处理的新文件，结束。")
        write_removed_mx_invalid_summary([])
        return

    for i, fname in enumerate(tqdm(files, desc="处理文件", unit="文件", file=sys.stdout)):
        t_file = datetime.now()
        logger.info(f"[{i+1}/{len(files)}] {fname} ...")

        result = process_one_file(fname, suv, tracker, reliability, qty_unit_mapping)

        elapsed = (datetime.now() - t_file).total_seconds()
        msg = f"  → 总{result['total']} | reflow:{result['reflow']} 正常:{result['normal']} 修复:{result['fixed']} 未解:{result['unresolved']} M/X无效剔除:{result['mx_invalid_removed']} ({elapsed:.1f}s)"
        logger.info(msg)

        all_summary.append(dict(
            cmdCode=result['cmdCode'],
            total=result['total'],
            reflow=result['reflow'],
            normal=result['normal'],
            fixed=result['fixed'],
            unresolved=result['unresolved'],
            mx_invalid_removed=result['mx_invalid_removed'],
        ))

    # 输出汇总
    logger.info("=" * 60)
    logger.info("生成清洗报告...")

    summary_df = pd.DataFrame(all_summary)
    tot = summary_df['total'].sum()
    reflow = summary_df['reflow'].sum()
    normal = summary_df['normal'].sum()
    fixed = summary_df['fixed'].sum()
    unrs = summary_df['unresolved'].sum()
    mx_invalid_removed = summary_df['mx_invalid_removed'].sum()
    fixable = tot - reflow
    write_removed_mx_invalid_summary(all_summary)

    # 打印总结
    elapsed_total = (datetime.now() - t_start).total_seconds()
    logger.info(f"清洗完成!")
    logger.info(f"  总行数: {tot:,}")
    logger.info(f"  reflow跳过: {reflow:,}")
    logger.info(f"  正常: {normal:,} ({normal/max(fixable,1)*100:.1f}%)")
    logger.info(f"  已修复: {fixed:,} ({fixed/max(fixable,1)*100:.1f}%)")
    logger.info(f"  未解决(需人工): {unrs:,} ({unrs/max(fixable,1)*100:.1f}%)")
    logger.info(f"  M/X 无效剔除: {mx_invalid_removed:,} (明细: {REMOVED_MX_INVALID_RECORDS_FILE})")
    logger.info(f"  M/X 无效剔除汇总: {REMOVED_MX_INVALID_SUMMARY_FILE}")
    logger.info(
        f"  API调用: {suv._stats['api_calls']}次 "
        f"(命中{suv._stats['api_hits']}次, 失败{suv._stats['api_failures']}次, 追加{suv._stats['api_appended']}次)"
    )
    logger.info(f"  耗时: {elapsed_total/60:.1f}分钟")
    logger.info("=" * 60)


if __name__ == '__main__':
    main()
