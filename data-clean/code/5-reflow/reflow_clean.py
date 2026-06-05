#!/usr/bin/env python3
"""再进口/再出口处理优化模块（简化版）
================================

核心逻辑：
  1. 删除结构性汇总行（partnerCode==0, WORLD, aggrLevel<6, TOTAL/ALL）
  2. 按 key_cols + flowCode 处理重复记录；禁止对 partner2 展示重复记录求和
  3. 拆分四类流：M(Import), X(Export), RM(Re-import), RX(Re-export)
  4. 仅对 M/X 中 primaryValue、netWgt、qty 全部为非空正值的记录执行扣减：
     - 对应 RM/RX 的这三个字段全部非空 → M-RM, X-RX（各字段对应相减），删除 R 记录
     - 对应 RM/RX 的任一字段为空 → 取消扣减，仅删除 R 记录
  5. 无匹配 M/X 的 R 记录直接删除
  6. 其他流向保留不变"""

from __future__ import annotations

import argparse
import json
import logging
import math
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

import pandas as pd


# ============================================================================
# 常量定义
# ============================================================================

KEY_COLS: list[str] = [
    "refYear",
    "reporterCode",
    "partnerCode",
    "cmdCode",
    "classificationCode",
]

FLOW_COL = "flowCode"
FLOW_DESC_COL = "flowDesc"

FLOW_IMPORT = "M"
FLOW_EXPORT = "X"
FLOW_REIMPORT = "RM"
FLOW_REEXPORT = "RX"
VALID_FLOWS = {FLOW_IMPORT, FLOW_EXPORT, FLOW_REIMPORT, FLOW_REEXPORT}
FLOW_DESC_TO_CODE = {
    "IMPORT": FLOW_IMPORT,
    "EXPORT": FLOW_EXPORT,
    "RE-IMPORT": FLOW_REIMPORT,
    "RE-EXPORT": FLOW_REEXPORT,
}

MONETARY_COLS: list[str] = ["primaryValue", "cifvalue", "fobvalue"]
WEIGHT_COLS: list[str] = ["netWgt"]
QTY_COLS: list[str] = ["qty"]
PHYSICAL_COLS: list[str] = WEIGHT_COLS + QTY_COLS

OUTPUT_COLS: list[str] = [
    "refYear",
    "reporterCode",
    "reporterISO",
    "flowDesc",
    "partnerCode",
    "partnerISO",
    "cmdCode",
    "primaryValue",
    "netWgt",
    "qty",
    "qtyUnitCode",
    "qtyUnitAbbr",
    "isRawPV",
    "isRawQty",
    "isRawNetWgt",
]

EXCLUDED_OUTPUT_COLS: set[str] = {
    "status",
    "actionPV",
    "actionQty",
    "actionNetWgt",
    "originalPV",
    "mirrorPV",
    "originalQty",
    "mirrorQty",
    "originalNetWgt",
    "mirrorNetWgt",
}

# 兼容旧变量名；最终输出严格使用 OUTPUT_COLS 中存在的列。
RECOMMENDED_INPUT_COLS = OUTPUT_COLS

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent.parent
DEFAULT_INPUT_ROOT = PROJECT_ROOT / "output" / "4-clean"
DEFAULT_OUTPUT_ROOT = PROJECT_ROOT / "output" / "5-reflow"




# ============================================================================
# 数据类：处理汇总
# ============================================================================




@dataclass
class ProcessingSummary:
    """处理结果汇总统计。"""

    input_rows: int = 0
    output_rows: int = 0
    deleted_rows: int = 0

    import_rows: int = 0
    export_rows: int = 0
    reimport_rows: int = 0
    reexport_rows: int = 0
    other_flow_rows: int = 0

    structural_filtered_rows: int = 0
    self_trade_filtered_rows: int = 0

    dedup_groups: int = 0
    dedup_rows_reduced: int = 0

    rm_matched_keys: int = 0
    rm_dropped_no_match_keys: int = 0
    rm_subtracted_rows: int = 0
    rm_skipped_rows: int = 0
    rm_equal_value_protected_rows: int = 0

    rx_matched_keys: int = 0
    rx_dropped_no_match_keys: int = 0
    rx_subtracted_rows: int = 0
    rx_skipped_rows: int = 0
    rx_equal_value_protected_rows: int = 0

    start_time: float = 0.0
    end_time: float = 0.0

    @property
    def elapsed_seconds(self) -> float:
        return self.end_time - self.start_time

    def as_dict(self) -> dict[str, Any]:
        return {
            "input_rows": self.input_rows,
            "output_rows": self.output_rows,
            "deleted_rows": self.deleted_rows,
            "import_rows": self.import_rows,
            "export_rows": self.export_rows,
            "reimport_rows": self.reimport_rows,
            "reexport_rows": self.reexport_rows,
            "other_flow_rows": self.other_flow_rows,
            "structural_filtered_rows": self.structural_filtered_rows,
            "self_trade_filtered_rows": self.self_trade_filtered_rows,
            "dedup_groups": self.dedup_groups,
            "dedup_rows_reduced": self.dedup_rows_reduced,
            "rm_matched_keys": self.rm_matched_keys,
            "rm_dropped_no_match_keys": self.rm_dropped_no_match_keys,
            "rm_subtracted_rows": self.rm_subtracted_rows,
            "rm_skipped_rows": self.rm_skipped_rows,
            "rm_equal_value_protected_rows": self.rm_equal_value_protected_rows,
            "rx_matched_keys": self.rx_matched_keys,
            "rx_dropped_no_match_keys": self.rx_dropped_no_match_keys,
            "rx_subtracted_rows": self.rx_subtracted_rows,
            "rx_skipped_rows": self.rx_skipped_rows,
            "rx_equal_value_protected_rows": self.rx_equal_value_protected_rows,
            "elapsed_seconds": round(self.elapsed_seconds, 3),
        }


# ============================================================================
# 工具函数
# ============================================================================

def _as_code(series: pd.Series) -> pd.Series:
    result = series.astype(str).str.strip()
    dot_zero_mask = result.str.endswith(".0")
    if dot_zero_mask.any():
        result = result.where(~dot_zero_mask, result.str.slice(stop=-2))
    return result.str.zfill(6)


def _read_csv_fast(path: Path, **kwargs) -> pd.DataFrame:
    """读取 CSV 文件，优先使用 pyarrow 引擎以加速解析（约 2-5x）。"""
    try:
        return pd.read_csv(path, engine="pyarrow", **kwargs)
    except Exception:
        return pd.read_csv(path, **kwargs)


def _safe_numeric(df: pd.DataFrame, columns: list[str]) -> None:
    for col in columns:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors="coerce")


def _resolve_key_cols(df: pd.DataFrame, key_cols: list[str]) -> list[str]:
    """根据输入列动态解析实际使用的匹配键。

    轻量 cmdCode 流程的上游文件可能不再携带 classificationCode。
    这种情况下自动退化为现有键列，保持对旧全量格式的兼容。
    """
    available = [col for col in key_cols if col in df.columns]
    missing = [col for col in key_cols if col not in df.columns]
    if not available:
        raise ValueError(f"输入数据缺少全部匹配键列: {key_cols}")
    if missing:
        logging.info("输入缺少键列 %s，自动使用现有键列: %s", missing, available)
    return available


def _hydrate_flow_code_from_desc(df: pd.DataFrame) -> None:
    """当轻量上游未保留 flowCode 时，从 flowDesc 回填标准流向编码。"""
    if FLOW_COL not in df.columns:
        return
    flow_code = df[FLOW_COL].astype("string").str.strip().str.upper()
    missing_mask = flow_code.isna() | flow_code.eq("") | ~flow_code.isin(VALID_FLOWS)
    if not missing_mask.any() or FLOW_DESC_COL not in df.columns:
        df[FLOW_COL] = flow_code
        return

    flow_desc = df[FLOW_DESC_COL].astype("string").str.strip().str.upper()
    inferred = flow_desc.map(FLOW_DESC_TO_CODE)
    fill_mask = missing_mask & inferred.notna()
    if fill_mask.any():
        df.loc[fill_mask, FLOW_COL] = inferred.loc[fill_mask]
        logging.info("根据 flowDesc 回填了 %s 行 flowCode", int(fill_mask.sum()))
    df[FLOW_COL] = df[FLOW_COL].astype("string").str.strip().str.upper()


def _set_raw_flags_after_reflow_subtraction(df: pd.DataFrame, mask: pd.Series, subtracted_cols: list[str]) -> None:
    """扣减发生后，将受影响字段的 isRaw* 标记更新为 False。

    status/action*/original*/mirror* 等审计字段不参与相减，也不在这里改写。
    """
    raw_flag_by_value_col = {
        "primaryValue": "isRawPV",
        "qty": "isRawQty",
        "netWgt": "isRawNetWgt",
    }
    for value_col in subtracted_cols:
        flag_col = raw_flag_by_value_col.get(value_col)
        if flag_col in df.columns:
            df.loc[mask, flag_col] = False


# ============================================================================
# 终端进度显示
# ============================================================================

class ProgressDisplay:
    """终端实时进度显示，向用户展示处理进度、已完成比例、预计剩余时间。"""

    def __init__(self, total: int, desc: str = "处理中"):
        self.total = total
        self.desc = desc
        self.current = 0
        self.start_time = time.time()
        self._last_print_len = 0

    def update(self, n: int = 1) -> None:
        self.current += n
        elapsed = time.time() - self.start_time
        if self.total > 0:
            progress = self.current / self.total
            eta = elapsed / progress - elapsed if progress > 0 else 0
            bar_len = 30
            filled = int(bar_len * progress)
            bar = "█" * filled + "░" * (bar_len - filled)
            msg = (
                f"\r  {self.desc}: |{bar}| {self.current:,}/{self.total:,} "
                f"({progress * 100:.1f}%) ETA: {eta:.0f}s"
            )
        else:
            msg = f"\r  {self.desc}: {self.current:,} 条 已处理"
        if len(msg) < self._last_print_len:
            msg = msg.ljust(self._last_print_len)
        self._last_print_len = len(msg)
        sys.stdout.write(msg)
        sys.stdout.flush()

    def close(self) -> None:
        elapsed = time.time() - self.start_time
        msg = (
            f"\r  {self.desc}: 完成 {self.current:,}/{self.total:,} 条 "
            f"耗时 {elapsed:.1f}s" + " " * 10 + "\n"
        )
        sys.stdout.write(msg)
        sys.stdout.flush()


# ============================================================================
# 核心处理逻辑
# ============================================================================

def _build_structural_aggregate_mask(df: pd.DataFrame) -> pd.Series:
    """识别明确结构性汇总行。

    删除条件（来自 final_plan.md）：
      - partnerCode == 0
      - partnerISO / partnerDesc == WORLD
      - aggrLevel < 6
      - cmdCode == TOTAL / ALL
    """
    mask = pd.Series(False, index=df.index)

    if "partnerCode" in df.columns:
        partner_code = pd.to_numeric(df["partnerCode"], errors="coerce")
        mask |= partner_code.eq(0)

    for col in ["partnerISO", "partnerDesc"]:
        if col in df.columns:
            text = df[col].astype("string").str.strip().str.upper()
            mask |= text.isin(["WORLD", "WLD", "WRL", "ALL", "TOTAL"])

    if "aggrLevel" in df.columns:
        aggr_level = pd.to_numeric(df["aggrLevel"], errors="coerce")
        mask |= aggr_level.lt(6)

    if "cmdCode" in df.columns:
        cmd = df["cmdCode"].astype("string").str.strip().str.upper()
        mask |= cmd.isin(["TOTAL", "ALL"])

    return mask.fillna(False)


def _build_self_trade_mask(df: pd.DataFrame) -> pd.Series:
    """识别 reporterCode == partnerCode 的本国-本国贸易记录。

    这类记录不属于标准双边贸易记录。若保留进入 RM/RX 扣减流程，
    容易出现 M 与 RM、X 与 RX 在同一本国-本国 key 下完全抵消，
    从而产生 primaryValue/netWgt/qty 为 0 的净额记录。
    """
    required_cols = {"reporterCode", "partnerCode"}
    missing_cols = required_cols - set(df.columns)
    if missing_cols:
        raise ValueError(f"输入数据缺少必要字段: {sorted(missing_cols)}")

    reporter = pd.to_numeric(df["reporterCode"], errors="coerce")
    partner = pd.to_numeric(df["partnerCode"], errors="coerce")
    return reporter.eq(partner).fillna(False)


def _aggregate_trade_rows(
    df: pd.DataFrame,
    key_cols: list[str] | None = None,
) -> tuple[pd.DataFrame, int, int]:
    """按 key_cols + flowCode 处理重复记录，但不再对数值字段求和。

    原版本会把同一 key + flowCode 下的 primaryValue/netWgt/qty 等字段直接求和。
    在 UN Comtrade Plus 数据中，partner2Code 不同但其他字段完全一致或代表总计口径
    的记录可能并列出现，直接求和会造成重复计量。

    新规则：
    1. 同一 key + flowCode 只有 1 行：原样保留。
    2. 同组多行且存在 partner2Code == 0：优先保留 partner2Code == 0 的第一行。
       这是当前输出不保留 partner2 维度时的标准双边贸易口径。
    3. 同组多行但不存在 partner2Code == 0：
       - 若除 partner2Code/partner2ISO/partner2Desc 外完全一致，只保留第一行。
       - 若仍有差异，保留全部行，禁止求和，避免静默放大或丢失数据。

    返回 (处理后 DataFrame, 涉及重复的原始行数, 减少的行数)。
    """
    if key_cols is None:
        key_cols = KEY_COLS

    if df.empty:
        return df, 0, 0

    dedup_keys = [col for col in key_cols + [FLOW_COL] if col in df.columns]
    if not dedup_keys:
        return df, 0, 0

    n_before = len(df)
    dup_mask = df.duplicated(subset=dedup_keys, keep=False)
    if not dup_mask.any():
        return df, 0, 0

    partner2_cols = ["partner2Code", "partner2ISO", "partner2Desc"]
    compare_cols = [c for c in df.columns if c not in partner2_cols]

    keep_indices: list[int] = []
    duplicated_rows_involved = int(dup_mask.sum())

    for _, group in df.groupby(dedup_keys, dropna=False, sort=False):
        if len(group) == 1:
            keep_indices.append(group.index[0])
            continue

        if "partner2Code" in group.columns:
            partner2_numeric = pd.to_numeric(group["partner2Code"], errors="coerce")
            zero_mask = partner2_numeric.eq(0)
            if zero_mask.any():
                # 对标准双边输出，优先保留 partner2Code=0 的总计/未指定口径行。
                keep_indices.append(group.loc[zero_mask].index[0])
                continue

        # 没有 partner2Code=0 时，如果除 partner2 维度外完全一致，则只保留一行，不求和。
        if len(group[compare_cols].drop_duplicates()) == 1:
            keep_indices.append(group.index[0])
        else:
            # 存在真实差异时不自动聚合，保留全部，留给后续质量检查导出冲突。
            keep_indices.extend(group.index.tolist())

    result = df.loc[sorted(keep_indices)].copy()

    if "cmdCode" in result.columns:
        result["cmdCode"] = _as_code(result["cmdCode"])
    if FLOW_COL in result.columns:
        result[FLOW_COL] = result[FLOW_COL].astype("string").str.strip()

    original_col_order = [c for c in df.columns if c in result.columns]
    result = result[original_col_order]

    n_reduced = n_before - len(result)
    return result, duplicated_rows_involved, n_reduced

def _subtract_reflow(
    base_df: pd.DataFrame,
    re_df: pd.DataFrame,
    key_cols: list[str],
    base_flow: str,
    re_flow: str,
    summary: ProcessingSummary,
) -> tuple[pd.DataFrame, list[pd.DataFrame]]:
    """将 re_df (RM/RX) 从 base_df (M/X) 中扣除。

    简化规则（仅处理一种正常情况）：
      仅当 base 记录的 primaryValue、netWgt、qty 全部为非空正值时，才允许进入扣减判断：
      - 若 base 与 RM/RX 的 primaryValue、netWgt、qty 任一对应字段相等 → 取消扣减，仅删除 R 记录
      - 否则 RM/RX 的三个字段全部非空且扣减后非负 → base - reflow（各字段对应相减），删除 R
      - RM/RX 的任一字段为空或扣减后会出现负值 → 取消扣减，仅删除 R 记录
      无匹配 M/X 的 R 记录直接删除。
    """
    SUBTRACT_COLS = ["primaryValue", "netWgt", "qty"]
    deducted_pairs = []

    if re_df.empty:
        return base_df.copy(), deducted_pairs

    re_keys = re_df[key_cols].drop_duplicates()
    base_keys = base_df[key_cols].drop_duplicates()

    matched_keys = re_keys.merge(base_keys, on=key_cols, how="inner")
    unmatched_keys = (
        re_keys
        .merge(base_keys, on=key_cols, how="left", indicator=True)
        .query('_merge == "left_only"')
        .drop(columns="_merge")
    )

    n_matched_keys = len(matched_keys)
    n_unmatched_keys = len(unmatched_keys)

    logging.info(
        "  [%s→%s] %s 共 %s 行，有匹配 %s 键，无匹配 %s 键",
        re_flow, base_flow, re_flow,
        f"{len(re_df):,}",
        f"{n_matched_keys:,}", f"{n_unmatched_keys:,}",
    )

    if re_flow == FLOW_REIMPORT:
        summary.rm_matched_keys = n_matched_keys
        summary.rm_dropped_no_match_keys = n_unmatched_keys
    else:
        summary.rx_matched_keys = n_matched_keys
        summary.rx_dropped_no_match_keys = n_unmatched_keys

    if n_matched_keys == 0:
        logging.info("  [%s→%s] 无匹配键，跳过减法", re_flow, base_flow)
        return base_df.copy(), deducted_pairs

    # Aggregate R records by key (sum)
    re_matched = re_df.merge(matched_keys, on=key_cols, how="inner")
    re_grouped = re_matched.groupby(key_cols, observed=True, sort=False)

    available_cols = [c for c in SUBTRACT_COLS if c in base_df.columns and c in re_df.columns]
    if available_cols:
        re_agg = (
            re_grouped[available_cols]
            .sum(min_count=1)
            .reset_index()
            .rename(columns={c: f"{c}_re" for c in available_cols})
        )
    else:
        re_agg = matched_keys.copy()

    base_merged = base_df.merge(re_agg, on=key_cols, how="left")

    # Mark which base rows have a matching R record
    _flag_col = "_matched_flag_tmp"
    ref_flag = matched_keys.copy()
    ref_flag[_flag_col] = True
    merged_flag = base_merged[key_cols].merge(ref_flag, on=key_cols, how="left")
    flag_values = merged_flag[_flag_col].eq(True)
    base_merged[_flag_col] = flag_values
    matched_flag = base_merged[_flag_col]

    # Condition 1: base record has all 3 fields non-null AND positive
    base_valid = matched_flag.copy()
    for c in SUBTRACT_COLS:
        if c in base_merged.columns:
            base_valid &= base_merged[c].notna() & (base_merged[c] > 0)

    # Condition 2: R record has all 3 fields non-null (regardless of value)
    re_valid = matched_flag.copy()
    for c in SUBTRACT_COLS:
        re_col = f"{c}_re"
        if re_col in base_merged.columns:
            re_valid &= base_merged[re_col].notna()

    # Protection: if any one of the corresponding core values is equal,
    # do NOT subtract. Keep base M/X unchanged and delete RM/RX records.
    # This avoids creating artificial zero rows when M==RM or X==RX on one or more fields.
    any_equal_core_value = pd.Series(False, index=base_merged.index)
    if available_cols:
        for c in available_cols:
            re_col = f"{c}_re"
            if re_col in base_merged.columns:
                any_equal_core_value |= (
                    base_merged[c].notna()
                    & base_merged[re_col].notna()
                    & base_merged[c].eq(base_merged[re_col])
                )
    any_equal_core_value &= matched_flag & base_valid & re_valid

    # Subtract only when all post-subtraction values remain non-negative.
    nonnegative_after_subtract = matched_flag.copy()
    if available_cols:
        for c in available_cols:
            re_col = f"{c}_re"
            if re_col in base_merged.columns:
                candidate = base_merged[c] - base_merged[re_col]
                nonnegative_after_subtract &= candidate.notna() & (candidate >= 0)

    # Subtract: base valid AND re valid AND no negative result AND no equal protected core value
    subtract_mask = base_valid & re_valid & nonnegative_after_subtract & ~any_equal_core_value
    n_subtracted = 0
    if subtract_mask.any():
        n_subtracted = int(subtract_mask.sum())
        
        # 记录扣减前的贸易对数据（原始值）
        # 获取扣减前的base记录
        subtracted_base = base_merged.loc[subtract_mask].copy()
        
        # 获取对应的re记录（原始值，未聚合）
        subtracted_re = re_df.merge(subtracted_base[key_cols], on=key_cols, how="inner")
        
        # 选择需要的列
        required_cols = [
            "refYear", "reporterCode", "reporterISO", "flowDesc", 
            "partnerCode", "partnerISO", "partner2Code", "cmdCode",
            "netWgt", "primaryValue", "qtyUnitCode", "qtyUnitAbbr", "qty"
        ]
        
        # 确保列存在
        base_cols = [col for col in required_cols if col in subtracted_base.columns]
        re_cols = [col for col in required_cols if col in subtracted_re.columns]
        
        # 添加扣减前的记录到列表
        deducted_pairs.append(subtracted_base[base_cols])
        deducted_pairs.append(subtracted_re[re_cols])
        
        # 执行扣减
        for c in available_cols:
            re_col = f"{c}_re"
            base_merged.loc[subtract_mask, c] = (
                base_merged.loc[subtract_mask, c] - base_merged.loc[subtract_mask, re_col]
            )
        _set_raw_flags_after_reflow_subtraction(base_merged, subtract_mask, available_cols)

    # Skipped: equal-value protection, R has null field(s), or subtraction would create negatives.
    equal_protected_mask = any_equal_core_value
    other_skip_mask = base_valid & (~re_valid | ~nonnegative_after_subtract) & ~equal_protected_mask
    skip_mask = equal_protected_mask | other_skip_mask
    n_equal_protected = int(equal_protected_mask.sum()) if equal_protected_mask.any() else 0
    n_skipped = int(skip_mask.sum()) if skip_mask.any() else 0

    if re_flow == FLOW_REIMPORT:
        summary.rm_subtracted_rows = n_subtracted
        summary.rm_skipped_rows = n_skipped
        summary.rm_equal_value_protected_rows = n_equal_protected
    else:
        summary.rx_subtracted_rows = n_subtracted
        summary.rx_skipped_rows = n_skipped
        summary.rx_equal_value_protected_rows = n_equal_protected

    logging.info(
        "    [%s→%s] 执行扣减 %s 行，跳过 %s 行，其中任一核心字段相等保护 %s 行",
        re_flow, base_flow, n_subtracted, n_skipped, n_equal_protected,
    )

    drop_cols = [c for c in base_merged.columns if c.endswith("_re") or c == _flag_col]
    result = base_merged.drop(columns=drop_cols, errors="ignore")

    if FLOW_DESC_COL in result.columns:
        flow_desc_map = {FLOW_IMPORT: "Import", FLOW_EXPORT: "Export"}
        result[FLOW_DESC_COL] = result[FLOW_COL].map(flow_desc_map).fillna(result[FLOW_DESC_COL])

    return result, deducted_pairs


def clean_reflow_dataframe(
    df: pd.DataFrame,
    key_cols: list[str] | None = None,
    progress_callback: Callable[[str, float], None] | None = None,
) -> tuple[pd.DataFrame, ProcessingSummary, list[pd.DataFrame]]:
    """对单个 DataFrame 执行再进口/再出口清洗。"""
    if key_cols is None:
        key_cols = KEY_COLS

    summary = ProcessingSummary()
    summary.start_time = time.time()
    summary.input_rows = len(df)

    # 保存原始输入字段
    input_columns = df.columns.tolist()
    
    data = df.copy()
    key_cols = _resolve_key_cols(data, key_cols)

    if FLOW_COL not in data.columns:
        raise ValueError("输入数据必须包含 flowCode 列")

    if progress_callback:
        progress_callback("数据类型转换与列预处理", 0.03)

    _safe_numeric(data, MONETARY_COLS + PHYSICAL_COLS + ["reporterCode", "partnerCode", "refYear", "aggrLevel", "qtyUnitCode"])
    data[FLOW_COL] = data[FLOW_COL].astype("string").str.strip()
    _hydrate_flow_code_from_desc(data)
    if "classificationCode" in data.columns:
        data["classificationCode"] = data["classificationCode"].astype("string").str.strip()
    data["cmdCode"] = _as_code(data["cmdCode"])

    if progress_callback:
        progress_callback("过滤结构性汇总行", 0.08)

    structural_mask = _build_structural_aggregate_mask(data)
    n_structural = int(structural_mask.sum())
    summary.structural_filtered_rows = n_structural
    data = data.loc[~structural_mask].copy()

    if progress_callback:
        progress_callback("删除本国-本国记录(reporterCode==partnerCode)", 0.12)

    self_trade_mask = _build_self_trade_mask(data)
    n_self_trade = int(self_trade_mask.sum())
    summary.self_trade_filtered_rows = n_self_trade
    if n_self_trade:
        if FLOW_COL in data.columns:
            flow_counts = (
                data.loc[self_trade_mask, FLOW_COL]
                .astype("string")
                .str.strip()
                .str.upper()
                .value_counts(dropna=False)
                .to_dict()
            )
            logging.info(
                "删除 reporterCode == partnerCode 的本国-本国记录: %s 行，按 flowCode 分布: %s",
                f"{n_self_trade:,}", flow_counts,
            )
        else:
            logging.info("删除 reporterCode == partnerCode 的本国-本国记录: %s 行", f"{n_self_trade:,}")
    data = data.loc[~self_trade_mask].copy()

    if progress_callback:
        progress_callback("partner2/重复记录筛选（不求和）", 0.18)

    aggregated, n_groups, n_reduced = _aggregate_trade_rows(data, key_cols)
    summary.dedup_groups = n_groups
    summary.dedup_rows_reduced = n_reduced

    if progress_callback:
        progress_callback("拆分流类型(M/X/RM/RX)", 0.25)

    import_df = aggregated[aggregated[FLOW_COL] == FLOW_IMPORT].copy()
    export_df = aggregated[aggregated[FLOW_COL] == FLOW_EXPORT].copy()
    reimport_df = aggregated[aggregated[FLOW_COL] == FLOW_REIMPORT].copy()
    reexport_df = aggregated[aggregated[FLOW_COL] == FLOW_REEXPORT].copy()
    other_df = aggregated[
        ~aggregated[FLOW_COL].isin([FLOW_IMPORT, FLOW_EXPORT, FLOW_REIMPORT, FLOW_REEXPORT])
    ].copy()

    summary.import_rows = len(import_df)
    summary.export_rows = len(export_df)
    summary.reimport_rows = len(reimport_df)
    summary.reexport_rows = len(reexport_df)
    summary.other_flow_rows = len(other_df)

    if progress_callback:
        progress_callback("RM→M 扣减处理", 0.40)

    import_df, rm_deducted = _subtract_reflow(import_df, reimport_df, key_cols, FLOW_IMPORT, FLOW_REIMPORT, summary)

    if progress_callback:
        progress_callback("RX→X 扣减处理", 0.62)

    export_df, rx_deducted = _subtract_reflow(export_df, reexport_df, key_cols, FLOW_EXPORT, FLOW_REEXPORT, summary)
    
    # 合并所有扣减对
    deducted_pairs = rm_deducted + rx_deducted

    if progress_callback:
        progress_callback("合并结果", 0.78)

    result = pd.concat([import_df, export_df, other_df], ignore_index=True, sort=False)

    if progress_callback:
        progress_callback("后处理去重", 0.85)

    result, _, _ = _aggregate_trade_rows(result, key_cols)

    summary.output_rows = len(result)
    summary.deleted_rows = max(summary.input_rows - summary.output_rows, 0)

    if progress_callback:
        progress_callback("输出列排序", 0.95)

    # 严格按照原始输入字段顺序输出
    # 确保所有原始输入字段都在结果中，如果缺失的话填充空值
    for col in input_columns:
        if col not in result.columns:
            result[col] = df[col].iloc[:len(result)] if col in df.columns else None
    
    # 只保留原始输入字段并按原始顺序排序，排除不需要输出的列
    result = result[[c for c in input_columns if c in result.columns and c not in EXCLUDED_OUTPUT_COLS]]

    summary.end_time = time.time()

    if progress_callback:
        progress_callback("完成", 1.0)

    return result, summary, deducted_pairs


# ============================================================================
# 日志系统
# ============================================================================

def write_deducted_pairs(
    output_dir: Path,
    deducted_pairs: list[pd.DataFrame],
    input_path: Path,
) -> None:
    """写入扣减的贸易对数据到CSV文件。"""
    if not deducted_pairs:
        return
    
    output_path = output_dir / f"deducted_pairs_{input_path.stem}.csv"
    
    # 合并所有扣减对数据
    all_pairs = pd.concat(deducted_pairs, ignore_index=True)
    
    # 确保需要的列存在
    required_cols = [
        "refYear", "reporterCode", "reporterISO", "flowDesc", 
        "partnerCode", "partnerISO", "partner2Code", "cmdCode",
        "netWgt", "primaryValue", "qtyUnitCode", "qtyUnitAbbr", "qty"
    ]
    
    available_cols = [col for col in required_cols if col in all_pairs.columns]
    all_pairs = all_pairs[available_cols]
    
    # 写入CSV文件
    all_pairs.to_csv(output_path, index=False, na_rep="")
    print(f"  扣减贸易对已保存: {output_path}")


def write_clean_reflow_log(
    output_dir: Path,
    summary: ProcessingSummary,
    input_path: Path,
    output_path: Path,
) -> None:
    """写入 cleanReflow_log.txt 处理日志。"""
    lines = [
        "=" * 60,
        "再进口/再出口处理日志 (cleanReflow_log)",
        "=" * 60,
        "",
        f"运行开始时间: {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(summary.start_time))}",
        f"运行结束时间: {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(summary.end_time))}",
        f"耗时: {summary.elapsed_seconds:.3f} 秒",
        "",
        f"输入文件路径: {input_path}",
        f"输出文件路径: {output_path}",
        "",
        "─" * 40,
        "处理统计",
        "─" * 40,
        f"输入行数: {summary.input_rows:,}",
        f"输出行数: {summary.output_rows:,}",
        f"删除行数: {summary.deleted_rows:,}",
        "",
        f"Import (M) 行数: {summary.import_rows:,}",
        f"Export (X) 行数: {summary.export_rows:,}",
        f"Re-import (RM) 行数: {summary.reimport_rows:,}",
        f"Re-export (RX) 行数: {summary.reexport_rows:,}",
        f"其他流向行数: {summary.other_flow_rows:,}",
        f"本国-本国记录过滤(reporterCode==partnerCode): {summary.self_trade_filtered_rows:,}",
        "",
        "─" * 40,
        "扣减统计",
        "─" * 40,
        f"RM 匹配扣减: {summary.rm_subtracted_rows} 行, 跳过: {summary.rm_skipped_rows} 行, 任一字段相等保护: {summary.rm_equal_value_protected_rows} 行",
        f"RX 匹配扣减: {summary.rx_subtracted_rows} 行, 跳过: {summary.rx_skipped_rows} 行, 任一字段相等保护: {summary.rx_equal_value_protected_rows} 行",
        "",
        "JSON_SUMMARY:",
        json.dumps(summary.as_dict(), ensure_ascii=False, indent=2),
        "",
        "=" * 60,
    ]

    log_path = output_dir / "cleanReflow_log.txt"
    log_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def write_stage_log(
    log_path: Path,
    input_path: Path,
    output_path: Path,
    summary: ProcessingSummary,
) -> None:
    """写入阶段日志文件。"""
    hard_deleted_rows = (
        summary.structural_filtered_rows
        + summary.self_trade_filtered_rows
        + summary.rm_dropped_no_match_keys
        + summary.rx_dropped_no_match_keys
    )

    lines = [
        "=" * 60,
        "再进口/再出口处理阶段日志",
        "=" * 60,
        "",
        f"运行开始时间: {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(summary.start_time))}",
        f"运行结束时间: {time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(summary.end_time))}",
        f"耗时: {summary.elapsed_seconds:.3f} 秒",
        "",
        f"输入文件路径: {input_path}",
        f"输出文件路径: {output_path}",
        "",
        "─" * 40,
        "数据量统计",
        "─" * 40,
        f"输入行数: {summary.input_rows:,}",
        f"输出行数: {summary.output_rows:,}",
        f"删除行数: {summary.deleted_rows:,}",
        "",
        f"Import (M) 行数: {summary.import_rows:,}",
        f"Export (X) 行数: {summary.export_rows:,}",
        f"Re-import (RM) 行数: {summary.reimport_rows:,}",
        f"Re-export (RX) 行数: {summary.reexport_rows:,}",
        f"其他流向行数: {summary.other_flow_rows:,}",
        f"本国-本国记录过滤(reporterCode==partnerCode): {summary.self_trade_filtered_rows:,}",
        "",
        "─" * 40,
        "处理过程统计",
        "─" * 40,
        f"结构性汇总行过滤: {summary.structural_filtered_rows:,} 行",
        f"本国-本国记录过滤(reporterCode==partnerCode): {summary.self_trade_filtered_rows:,} 行",
        f"重复记录筛选: 涉及 {summary.dedup_groups:,} 行, 减少 {summary.dedup_rows_reduced:,} 行",
        "",
        f"RM 匹配扣减: {summary.rm_subtracted_rows} 行, 跳过: {summary.rm_skipped_rows} 行, 任一字段相等保护: {summary.rm_equal_value_protected_rows} 行",
        f"RX 匹配扣减: {summary.rx_subtracted_rows} 行, 跳过: {summary.rx_skipped_rows} 行, 任一字段相等保护: {summary.rx_equal_value_protected_rows} 行",
        "",
        f"硬删除行数(汇总行+无匹配R): {hard_deleted_rows:,}",
        "",
        "JSON_SUMMARY:",
        json.dumps(summary.as_dict(), ensure_ascii=False, indent=2),
        "",
        "=" * 60,
    ]

    log_path.parent.mkdir(parents=True, exist_ok=True)
    log_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


# ============================================================================
# 文件级处理
# ============================================================================

def _count_csv_data_rows(input_path: Path) -> int:
    newline_count = 0
    with input_path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            newline_count += chunk.count(b"\n")
    if newline_count == 0:
        return 0
    return max(newline_count - 1, 0)


def _print_terminal_summary(summary: ProcessingSummary) -> None:
    print("\n" + "=" * 60)
    print("  再进口/再出口处理结果摘要")
    print("=" * 60)
    print(f"  输入行数       : {summary.input_rows:,}")
    print(f"  输出行数       : {summary.output_rows:,}")
    print(f"  删除行数       : {summary.deleted_rows:,}")
    print(f"  耗时           : {summary.elapsed_seconds:.1f} 秒")
    print()
    print(f"  Import (M)     : {summary.import_rows:,} 行")
    print(f"  Export (X)     : {summary.export_rows:,} 行")
    print(f"  Re-import (RM) : {summary.reimport_rows:,} 行")
    print(f"  Re-export (RX) : {summary.reexport_rows:,} 行")
    print()
    print(f"  RM 匹配扣减    : {summary.rm_subtracted_rows} 行")
    print(f"  RM 跳过        : {summary.rm_skipped_rows} 行")
    print(f"  RM 字段相等保护: {summary.rm_equal_value_protected_rows} 行")
    print(f"  RX 匹配扣减    : {summary.rx_subtracted_rows} 行")
    print(f"  RX 跳过        : {summary.rx_skipped_rows} 行")
    print(f"  RX 字段相等保护: {summary.rx_equal_value_protected_rows} 行")
    print()
    print("=" * 60)


def process_file(
    input_path: str | Path,
    output_dir: str | Path = DEFAULT_OUTPUT_ROOT,
    key_cols: list[str] | None = None,
    chunksize: int | None = 500_000,
) -> dict[str, Any]:
    """处理单个 CSV 文件，执行再进口/再出口清洗。

    参数
    ----
    input_path : 输入 CSV 文件路径（predict_primaryValue 产出的单个 cmdCode 文件）
    output_dir : 输出目录
    key_cols : 匹配键列
    chunksize : 分块读取行数；None 或 <=0 表示整表读取
    """
    if key_cols is None:
        key_cols = KEY_COLS

    input_path = Path(input_path)
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)

    output_path = output_dir / f"{input_path.stem}_reflow_cleaned.csv"
    main_log_name = f"logs_reflow_cleaning_{input_path.stem}.txt"
    main_log_path = output_dir / main_log_name

    print("\n" + "=" * 60)
    print("  再进口/再出口处理优化模块")
    print("=" * 60)
    print(f"  输入文件: {input_path}")
    print(f"  输出文件: {output_path}")
    print(f"  日志文件: {main_log_path}")
    print(f"  匹配键列: {key_cols}")
    print(f"  分块大小: {chunksize or '整表读取'}")
    print("=" * 60)

    if output_path.exists():
        output_path.unlink()

    def _make_progress_callback():
        cb_start = time.time()
        def _cb(step_name: str, _pct_ignored: float) -> None:
            elapsed = time.time() - cb_start
            print(f"    [{step_name}] ({elapsed:.1f}s)")
        return _cb

    # 小文件自动使用整表模式，避免分块/按年拆分的额外开销
    _file_size_mb = input_path.stat().st_size / (1024 * 1024)
    if chunksize is None or chunksize <= 0 or _file_size_mb < 200:
        print("\n[整表读取模式]")
        df = _read_csv_fast(input_path, low_memory=False)
        effective_key_cols = _resolve_key_cols(df, key_cols)
        print(f"  读取完成: {len(df):,} 行 × {len(df.columns)} 列")

        result, summary, deducted_pairs = clean_reflow_dataframe(df, key_cols=effective_key_cols, progress_callback=_make_progress_callback())

        result = _round_trade_value_outputs(result)
        result.to_csv(output_path, index=False)
        print(f"\n  输出已保存: {output_path}")
    else:
        print("\n[分块处理模式]")
        total_rows = _count_csv_data_rows(input_path)
        total_chunks = math.ceil(total_rows / chunksize) if chunksize > 0 else None
        print(f"  预计总行数: {total_rows:,}")
        print(f"  预计分块数: {total_chunks or '未知'}")

        year_data: dict[int, list[pd.DataFrame]] = {}
        chunk_idx = 0
        progress = ProgressDisplay(total_chunks or 0, "读取分块")

        for chunk in pd.read_csv(input_path, chunksize=chunksize, low_memory=False):
            chunk_idx += 1
            progress.update(1)

            if "refYear" not in chunk.columns:
                year_data.setdefault(0, []).append(chunk)
                continue

            for year, group in chunk.groupby("refYear", dropna=False):
                year_data.setdefault(int(year) if not pd.isna(year) else 0, []).append(group)

        progress.close()

        years = sorted(year_data.keys())
        print(f"\n  检测到 {len(years)} 个年份: {years}")

        all_results: list[pd.DataFrame] = []
        all_deducted_pairs: list[pd.DataFrame] = []
        combined_summary = ProcessingSummary()
        combined_summary.start_time = time.time()

        for year in years:
            year_df = pd.concat(year_data[year], ignore_index=True)
            effective_key_cols = _resolve_key_cols(year_df, key_cols)
            logging.info("处理年份 %s: %s 行", year, f"{len(year_df):,}")
            print(f"\n━━━ 处理年份 {year}: {len(year_df):,} 行 ━━━")

            result, summary, deducted_pairs = clean_reflow_dataframe(year_df, key_cols=effective_key_cols, progress_callback=_make_progress_callback())
            all_results.append(result)
            all_deducted_pairs.extend(deducted_pairs)

            for attr in [
                "input_rows", "output_rows", "deleted_rows",
                "import_rows", "export_rows", "reimport_rows", "reexport_rows", "other_flow_rows",
                "structural_filtered_rows", "self_trade_filtered_rows",
                "dedup_groups", "dedup_rows_reduced",
                "rm_matched_keys", "rm_dropped_no_match_keys",
                "rm_subtracted_rows", "rm_skipped_rows", "rm_equal_value_protected_rows",
                "rx_matched_keys", "rx_dropped_no_match_keys",
                "rx_subtracted_rows", "rx_skipped_rows", "rx_equal_value_protected_rows",
            ]:
                setattr(combined_summary, attr, getattr(combined_summary, attr) + getattr(summary, attr))

        progress.close()

        if all_results:
            final_result = pd.concat(all_results, ignore_index=True)
        else:
            final_result = pd.DataFrame()

        if not final_result.empty:
            effective_key_cols = _resolve_key_cols(final_result, key_cols)
            dedup_keys = [col for col in effective_key_cols + [FLOW_COL] if col in final_result.columns]
            if dedup_keys:
                dup_mask = final_result.duplicated(subset=dedup_keys, keep=False)
                if dup_mask.any():
                    n_before = len(final_result)
                    final_result, _, _ = _aggregate_trade_rows(final_result, effective_key_cols)
                    logging.info(
                        "全局后处理去重: %s -> %s 行",
                        f"{n_before:,}", f"{len(final_result):,}",
                    )

        final_result = _round_trade_value_outputs(final_result)
        final_result.to_csv(output_path, index=False)
        print(f"\n  输出已保存: {output_path}")
        
        summary = combined_summary

    summary.end_time = time.time()

    _print_terminal_summary(summary)

    return {
        "output_path": output_path,
        "log_path": main_log_path,
        "summary": summary.as_dict(),
    }


def _round_trade_value_outputs(df: pd.DataFrame) -> pd.DataFrame:
    result = df.copy()
    result = _sync_qty_and_netwgt_for_kg_output(result)
    return result


def _flag_is_true(series: pd.Series) -> pd.Series:
    """兼容 bool/字符串/0-1 表示的布尔列解析。"""
    text = series.astype("string").str.strip().str.lower()
    return text.isin({"true", "1", "1.0", "yes", "y", "t"})


def _sync_qty_and_netwgt_for_kg_output(df: pd.DataFrame) -> pd.DataFrame:
    """仅在最终输出前，确保 qtyUnitCode=8 时 qty 与 netWgt 一致。"""
    required_cols = {"qtyUnitCode", "qty", "netWgt"}
    if not required_cols.issubset(df.columns):
        return df

    result = df.copy()
    qty_unit = pd.to_numeric(result["qtyUnitCode"], errors="coerce")
    kg_mask = qty_unit.eq(8)
    if not kg_mask.any():
        return result

    qty_numeric = pd.to_numeric(result["qty"], errors="coerce")
    netwgt_numeric = pd.to_numeric(result["netWgt"], errors="coerce")

    raw_netwgt = _flag_is_true(result["isRawNetWgt"]) if "isRawNetWgt" in result.columns else pd.Series(False, index=result.index)
    raw_qty = _flag_is_true(result["isRawQty"]) if "isRawQty" in result.columns else pd.Series(False, index=result.index)

    # 规则优先级：
    # 1. isRawNetWgt=True 时，优先用 netWgt 覆盖 qty（即使 isRawQty 也为 True）
    # 2. isRawNetWgt=False 且 isRawQty=True 时，用 qty 覆盖 netWgt
    # 3. 其他情况默认仍以 netWgt 为准，确保最终 qty/netWgt 一致
    prefer_netwgt_mask = kg_mask & (raw_netwgt | ~raw_qty)
    prefer_qty_mask = kg_mask & ~raw_netwgt & raw_qty

    if prefer_netwgt_mask.any():
        result.loc[prefer_netwgt_mask, "qty"] = netwgt_numeric.loc[prefer_netwgt_mask]
    if prefer_qty_mask.any():
        result.loc[prefer_qty_mask, "netWgt"] = qty_numeric.loc[prefer_qty_mask]

    return result


def _process_file_worker(input_path, output_dir, key_cols, chunksize):
    """并行处理 worker：抑制终端输出，避免多进程交叉显示。"""
    import io
    import contextlib
    import logging

    # 子进程只输出 WARNING 及以上级别的日志，避免 INFO 刷屏
    logging.basicConfig(level=logging.WARNING, format="%(asctime)s [%(levelname)s] %(message)s")

    with contextlib.redirect_stdout(io.StringIO()):
        return process_file(
            input_path,
            output_dir=output_dir,
            key_cols=key_cols,
            chunksize=chunksize,
        )


def process_directory(
    input_dir: str | Path,
    output_dir: str | Path = DEFAULT_OUTPUT_ROOT,
    key_cols: list[str] | None = None,
    chunksize: int | None = 500_000,
    max_workers: int | None = None,
) -> list[dict[str, Any]]:
    """批量处理目录下所有 cmdCode CSV 文件。

    参数
    ----
    max_workers : 并行进程数；None 表示自动（=min(CPU核心数, 8)），
                  1 表示顺序执行（兼容旧行为）。
    """
    import os

    input_dir = Path(input_dir)
    csv_files = sorted(input_dir.glob("*.csv"))
    csv_files = [f for f in csv_files if not f.name.startswith("._")]
    if not csv_files:
        logging.warning("目录中未找到 CSV 文件: %s", input_dir)
        return []

    print(f"\n在目录中找到 {len(csv_files)} 个 cmdCode CSV 文件:")
    for i, f in enumerate(csv_files, 1):
        print(f"  {i}. {f.name}")

    if max_workers is None or max_workers > 1:
        # ── 并行处理模式 ──
        effective_workers = max_workers or min(os.cpu_count() or 4, 8)
        effective_workers = min(effective_workers, len(csv_files))
        print(f"\n  并行模式: {effective_workers} 个进程同时处理")

        results = []
        completed = 0
        with ProcessPoolExecutor(max_workers=effective_workers) as executor:
            futures = {
                executor.submit(
                    _process_file_worker, csv_file, output_dir, key_cols, chunksize
                ): csv_file
                for csv_file in csv_files
            }
            for future in as_completed(futures):
                csv_file = futures[future]
                completed += 1
                try:
                    result = future.result()
                    results.append(result)
                    print(f"  [{completed}/{len(csv_files)}] ✓ {csv_file.name}")
                except Exception as e:
                    logging.error("处理文件失败 %s: %s", csv_file.name, e)
                    print(f"  [{completed}/{len(csv_files)}] ✗ {csv_file.name}: {e}")

        print(f"\n{'═' * 60}")
        print(f"  批量处理完成 | 成功: {len(results)}/{len(csv_files)}")
        print(f"  并行进程数: {effective_workers}")
        print(f"  输出目录: {output_dir}")
        print(f"  {'═' * 60}")

        return results

    # ── 顺序处理模式（max_workers == 1，兼容旧行为）──
    results = []
    for i, csv_file in enumerate(csv_files, 1):
        print(f"\n{'━' * 60}")
        print(f"  处理 cmdCode 文件 {i}/{len(csv_files)}: {csv_file.name}")
        print(f"{'━' * 60}")
        try:
            result = process_file(
                csv_file,
                output_dir=output_dir,
                key_cols=key_cols,
                chunksize=chunksize,
            )
            results.append(result)
        except Exception as e:
            logging.error("处理文件失败 %s: %s", csv_file.name, e)
            print(f"  ERROR: 处理文件 {csv_file.name} 失败: {e}")

    print(f"\n{'═' * 60}")
    print(f"  批量处理完成 | 成功: {len(results)}/{len(csv_files)}")
    print(f"  输出目录: {output_dir}")
    print(f"  {'═' * 60}")

    return results


# ============================================================================
# 命令行入口
# ============================================================================

def main() -> None:
    parser = argparse.ArgumentParser(
        description="再进口/再出口处理优化模块 - 根据 final_plan.md 第 3 章规范实现"
    )
    parser.add_argument("--input", help="输入 CSV 文件或目录路径 (默认使用 output/4-clean)")
    parser.add_argument(
        "--output-dir",
        default=str(DEFAULT_OUTPUT_ROOT),
        help="输出目录",
    )
    parser.add_argument(
        "--chunksize",
        type=int,
        default=0,
        help="分块读取行数；<=0 表示整表读取（默认整表，适合 <20万行/文件）",
    )
    parser.add_argument(
        "--mode",
        choices=["file", "dir"],
        default="dir",
        help="输入类型: file(文件) / dir(目录, 默认)",
    )
    parser.add_argument(
        "--max-workers",
        type=int,
        default=None,
        help="并行进程数（仅目录模式有效）；默认自动=CPU核心数，1=顺序执行",
    )
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(message)s",
    )

    chunksize = None if args.chunksize <= 0 else args.chunksize
    input_path = Path(args.input) if args.input else DEFAULT_INPUT_ROOT
    output_dir = Path(args.output_dir)
    mode = args.mode

    if mode == "file":
        if not input_path.exists():
            print(f"  错误: 文件不存在: {input_path}")
            return 1
        process_file(
            input_path,
            output_dir=output_dir,
            chunksize=chunksize,
        )
    elif mode == "dir":
        if not input_path.exists():
            print(f"  错误: 目录不存在: {input_path}")
            return 1
        process_directory(
            input_path,
            output_dir=output_dir,
            chunksize=chunksize,
            max_workers=args.max_workers,
        )

    return 0


if __name__ == "__main__":
    main()
