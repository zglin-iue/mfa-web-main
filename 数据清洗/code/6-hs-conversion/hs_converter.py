#!/usr/bin/env python3
"""
HS 版本转换器 (完整移植 Harvard Growth Lab)

将清洗后的 UN Comtrade 贸易数据 (按 cmdCode 分组的 CSV, 原始 HS 版本记录在
classificationCode 列中) 统一转换到目标 HS 版本。

移植自:
    comtrade-downloader-main/downloader/src/download/converter.py
    comtrade-downloader-main/downloader/src/download/downloader.py
    comtrade-downloader-main/downloader/data/static/constants.py

核心改进 (相对于 Harvard 原版):
  1. qty × weight 而非 sum(qty) —— 避免 n:m 映射下 qty 被翻倍
  2. netWgt × weight —— 原版完全未处理 netWgt
  3. cifvalue, fobvalue 若存在则同样加权
  4. 输出字段按固定白名单 (output_columns) 截断为 16 列
  5. 兼容 import/export 下 primaryValue 与 cifvalue/fobvalue 的隐藏关系

转换流程:
  1. 按 classificationCode 拆分源 HS 版本 (H0, H1, ..., H6)
  2. 对每个源版本, 加载 → 链式乘入 → 归一化权重表
  3. 仅对详细级 (6 位 HS / 4 位 SITC) 记录进行转换
  4. merge 权重, 价值列/质量列全部 × weight
  5. 按 (reporter, partner, flow, year, 目标 cmdCode) 分组汇总
  6. 按输入字段集合与顺序输出统一版本的数据集

用法:
    # 单文件
    python hs_converter.py input.csv -o output.csv -t H6

    # 批量目录
    python hs_converter.py /data/input/ --batch -t H6

    # 默认 (测试 260600)
    python hs_converter.py
"""

import argparse
from datetime import datetime
import glob
import logging
import os
from pathlib import Path
import sys
from typing import Dict, List, Optional, Set, Tuple
import warnings

import numpy as np
import pandas as pd

warnings.filterwarnings('ignore', category=pd.errors.PerformanceWarning)


# =========================================================================
# 常量 (移植自 Harvard constants.py)
# =========================================================================

VERSION_ORDER: Dict[str, int] = {
    'S1': 0,
    'S2': 1,
    'S3': 2,
    'H0': 3,
    'H1': 4,
    'H2': 5,
    'H3': 6,
    'H4': 7,
    'H5': 8,
    'H6': 9,
}

CONVERSION_LINKS: List[str] = [
    'S1', 'S2', 'S3', 'H0', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
]

CLASSIFICATION_RELEASE_YEARS: Dict[str, int] = {
    'S1': 1962,
    'S2': 1976,
    'S3': 1988,
    'H0': 1992,
    'H1': 1996,
    'H2': 2002,
    'H3': 2007,
    'H4': 2012,
    'H5': 2017,
    'H6': 2022,
}

# 参与加权转换的候选数值列。
# 最终只会处理输入中实际存在的列；不会为了输出字段强制新增缺失列。
VALUE_COLS: List[str] = [
    'primaryValue',
    'qty',
    'altQty',
    'netWgt',
    'grossWgt',
    'cifvalue',
    'fobvalue',
    'originalPV',
    'mirrorPV',
    'originalQty',
    'mirrorQty',
    'originalNetWgt',
    'mirrorNetWgt',
]

# 标识列 —— 分组聚合时的 key
IDENTITY_COLS: List[str] = [
    'reporterCode', 'partnerCode', 'flowCode', 'refYear',
]

# 元数据列 —— 分组聚合时取 first()
META_COLS: List[str] = [
    'reporterISO', 'partnerISO', 'flowDesc',
]

# 历史版本中曾用于截断输出列的白名单, 当前已弃用。
# 实际输出字段由 convert_file() 中的 output_columns 控制。
OUTPUT_COLS: List[str] = []

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent.parent
DEFAULT_INPUT_DIR = PROJECT_ROOT / "output" / "5-reflow"
DEFAULT_OUTPUT_DIR = PROJECT_ROOT / "output" / "6-hs-conversion"
DEFAULT_WEIGHTS_DIR = SCRIPT_DIR / "conversion_weights"


# =========================================================================
# 日志
# =========================================================================

def setup_logger(name: str = 'hs_converter', level: int = logging.INFO) -> logging.Logger:
    logger = logging.getLogger(name)
    if logger.handlers:
        return logger
    logger.setLevel(level)
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter(
        '%(asctime)s [%(levelname)s] %(message)s',
        datefmt='%H:%M:%S',
    ))
    logger.addHandler(handler)
    return logger


# =========================================================================
# 工具函数
# =========================================================================

def normalize_cmd_code(series: pd.Series, level: int) -> pd.Series:
    """标准化商品代码: 去空 → 去尾部 .0 → zfill 到指定位数。

    移植自 Harvard converter.py:handle_product_code_string()
    source_class.startswith('H') → 6 位; SITC  → 4 位
    """
    s = series.astype(str).str.strip()
    s = s.str.replace(r'^﻿', '', regex=True)
    s = s.str.replace(r'\.0$', '', regex=True)
    s = s.str.replace(r'^\.0', '', regex=True)
    return s.str.zfill(level)


def classify_source_level(class_code: str) -> int:
    """根据分类代码返回详细级长度。"""
    return 6 if class_code.startswith('H') else 4


def product_level(col: str) -> int:
    return int(col.rstrip('digit'))


def to_float(col: pd.Series) -> pd.Series:
    return pd.to_numeric(col, errors='coerce').fillna(0.0)


# =========================================================================
# 权重链 —— 移植 Harvard converter.py:apply_weights()
# =========================================================================

def load_single_weight_table(
    weights_dir: Path,
    from_class: str,
    to_class: str,
) -> pd.DataFrame:
    """加载单步权重表 (相邻两个版本之间)。

    移植 Harvard 中:
        pd.read_csv(... conversion_weights_{from}_to_{to}.csv)
        + handle_product_code_string()
        + rename weight → weight_{from}_{to}
        + drop column group_id
    """
    fname = f'conversion_weights_{from_class}_to_{to_class}.csv'
    filepath = weights_dir / fname

    if not filepath.exists():
        raise FileNotFoundError(
            f"权重文件不存在: {filepath}\n"
            f"  无法完成 {from_class} → {to_class} 的转换"
        )

    from_level = classify_source_level(from_class)
    to_level = classify_source_level(to_class)

    df = pd.read_csv(filepath, dtype=str)
    df.columns = df.columns.str.strip()

    df[from_class] = normalize_cmd_code(df[from_class], from_level)
    df[to_class] = normalize_cmd_code(df[to_class], to_level)

    weight_col = 'weight'
    if weight_col not in df.columns:
        raise KeyError(
            f"权重文件 {fname} 缺少 weight 列, 实际列: {list(df.columns)}"
        )
    df[weight_col] = to_float(df[weight_col])

    # 去零 (移植 Harvard converter.py:apply_weights() 中的 weights[weights.weight != 0])
    df = df[df[weight_col] != 0].copy()

    new_col = f'weight_{from_class}_{to_class}'
    df = df.rename(columns={weight_col: new_col})
    df = df.drop(columns=['group_id'], errors='ignore')

    return df


def chain_weights(
    weights_dir: Path,
    source_class: str,
    target_class: str,
    logger: logging.Logger,
) -> pd.DataFrame:
    """链式乘入权重, 得到 source_class → target_class 的完整映射表。

    移植 Harvard converter.py:apply_weights() 的完整逻辑:

    前向 (source_pos < target_pos, 如 H0→H3):
      1. next_class = CONVERSION_LINKS[target_pos - 1]  # = H2
      2. conversion_link = LINKS[source_pos:target_pos-1], reversed  # [H1, H0]
      3. 初始 = H2→H3, 然后依次乘入 H1→H2, H0→H1

    反向 (source_pos > target_pos, 如 H3→H0):
      1. next_class = CONVERSION_LINKS[target_pos + 1]  # = H1
      2. conversion_link = LINKS[target_pos+2:source_pos+1]  # [H2, H3]
      3. 初始 = H1→H0, 然后依次乘入 H2→H1, H3→H2

    返回: DataFrame[source_class, target_class, weight], 且每个 source_code
          的权重和为 1 (归一化)。
    """
    source_pos = CONVERSION_LINKS.index(source_class)
    target_pos = CONVERSION_LINKS.index(target_class)

    # ---- 方向判定 + 路径构建 ----
    if source_pos < target_pos:
        next_class = CONVERSION_LINKS[target_pos - 1]
        conversion_link = CONVERSION_LINKS[source_pos:target_pos - 1]
        conversion_link.reverse()
        logger.debug(
            "  前向链: %s→%s  next=%s  link=%s",
            source_class, target_class, next_class, conversion_link,
        )
    else:
        next_class = CONVERSION_LINKS[target_pos + 1]
        conversion_link = CONVERSION_LINKS[
            target_pos + 2: source_pos + 1
        ]
        logger.debug(
            "  反向链: %s→%s  next=%s  link=%s",
            source_class, target_class, next_class, conversion_link,
        )

    # ---- Step 1: 加载初始权重 ----
    weights = load_single_weight_table(weights_dir, next_class, target_class)

    # ---- Step 2~N: 链式乘入 ----
    for seq_class in conversion_link:
        next_weights = load_single_weight_table(weights_dir, seq_class, next_class)

        merged = weights.merge(
            next_weights,
            on=next_class,
            how='right',
        )

        merged = merged.dropna(subset=[
            f'weight_{seq_class}_{next_class}',
            f'weight_{next_class}_{target_class}',
        ])

        # 链式乘: weight_{seq}_{next} × weight_{next}_{target}
        col_new = f'weight_{seq_class}_{target_class}'
        col_left = f'weight_{seq_class}_{next_class}'
        col_right = f'weight_{next_class}_{target_class}'
        merged[col_new] = merged[col_left] * merged[col_right]

        # 清理中间列
        merged = merged.drop(
            columns=[col_left, next_class, col_right],
            errors='ignore',
        )
        merged = merged.drop_duplicates()

        weights = merged
        next_class = seq_class

    # ---- Step 3: 过滤零权重 + 归一化 ----
    final_col = f'weight_{source_class}_{target_class}'
    weights = weights[weights[final_col] > 0].copy()

    # 归一化: 每个 source_code 的权重和 = 1
    weights['_wsum'] = (
        weights.groupby(source_class)[final_col].transform('sum')
    )
    weights[final_col] /= weights['_wsum'].replace(0, np.nan)
    weights = weights.drop(columns=['_wsum'])

    # 重命名为标准列名 weight
    weights = weights.rename(columns={final_col: 'weight'})

    # ---- 断言校验 (移植 Harvard) ----
    violations = weights.groupby(source_class)['weight'].sum()
    bad = violations[abs(violations - 1.0) >= 0.01]
    if not bad.empty:
        logger.warning(
            "权重和偏离 1.0 (最多显示 10 个): 源代码=%s",
            dict(bad.head(10)),
        )

    return weights


# =========================================================================
# HS 转换器
# =========================================================================

class HSConverter:
    """UN Comtrade 数据 HS 版本转换器。

    移植自 Harvard converter.py, 核心改进:
      - qty, netWgt 等实物量字段也按权重分配
      - 输入为用户清洗后的 CSV 格式
      - convert() 返回与输入字段一致的 DataFrame, 但最终输出由
        convert_file() 中的 output_columns 白名单截断为 16 列
      - cifvalue / fobvalue 若存在, 按 import/export 与 primaryValue 的关系补齐缺失值
    """

    def __init__(
        self,
        conversion_weights_dir: str,
        target_classification: str,
        logger: Optional[logging.Logger] = None,
    ):
        self.weights_dir = Path(conversion_weights_dir)
        self.target_class = target_classification
        self.logger = logger or setup_logger()

        if self.target_class not in VERSION_ORDER:
            raise ValueError(
                f"不支持的目标分类: {self.target_class}. "
                f"可选: {list(VERSION_ORDER.keys())}"
            )

        # 权重缓存: {source_class → weight_df}
        self._weight_cache: Dict[str, pd.DataFrame] = {}

    # ------------------------------------------------------------------
    # 公共接口
    # ------------------------------------------------------------------

    def convert(self, df: pd.DataFrame, keep_source_versions: bool = False) -> pd.DataFrame:
        """将输入 DataFrame 转换到目标 HS/SITC 版本。

        重要行为:
          1. 内部处理阶段保留输入全部字段, 最终写入时由 convert_file()
             的 output_columns 白名单截断为 16 列。
          2. 仅对输入中实际存在的数值列执行 weight 加权和 sum 聚合。
          3. 如果输入存在 cifvalue/fobvalue, 则根据 import/export 隐含关系用
             primaryValue 补齐缺失值；如果输入不存在, 不会新增到最终输出。
        """
        required = {'classificationCode', 'cmdCode'}
        missing = required - set(df.columns)
        if missing:
            raise KeyError(f"输入数据缺少必要列: {sorted(missing)}")

        # 记录原始输入字段。最终输出必须严格恢复为这些字段和顺序。
        input_columns = list(df.columns)

        # 内部适配 cifvalue/fobvalue。该步骤不会强制创建输入中不存在的列。
        df = self._prepare_trade_value_columns(df)

        # 1) 识别数据中存在的源分类, 按顺序处理
        present = sorted({
            s for s in df['classificationCode'].dropna().unique()
            if s in VERSION_ORDER
        }, key=lambda x: VERSION_ORDER[x])

        self.logger.info(
            "输入数据: %d 行, HS/SITC 版本=%s, 目标=%s",
            len(df), present, self.target_class,
        )

        if not present:
            self.logger.error("数据中未识别到任何支持的 HS/SITC 版本列")
            return pd.DataFrame(columns=input_columns)

        # 2) 分版本处理
        parts: List[pd.DataFrame] = []
        for src in present:
            sub = df[df['classificationCode'] == src].copy()

            if src == self.target_class:
                self.logger.info("  %s 无需转换, 直接透传 (%d 行)", src, len(sub))
                sub['classificationCode'] = self.target_class
                sub['_is_orig_target'] = True
                parts.append(sub)
                continue

            self.logger.info(
                "  转换 %s → %s (%d 行)...", src, self.target_class, len(sub)
            )
            converted = self._convert_subset(sub, src)
            if converted.empty:
                self.logger.warning("    %s → %s 结果为空", src, self.target_class)
            else:
                self.logger.info(
                    "    %s → %s 完成, 输出 %d 行", src, self.target_class, len(converted)
                )
                converted['_is_orig_target'] = False
                parts.append(converted)

        if not parts:
            return pd.DataFrame(columns=input_columns)

        result = pd.concat(parts, ignore_index=True)

        # ---- 去重: 同一笔流在不同 HS 版本下申报产生重复 ----
        # 完全重复（所有列一致）直接去重。
        n_before_dedup = len(result)
        result = result.drop_duplicates()
        n_exact_dup = n_before_dedup - len(result)
        if n_exact_dup > 0:
            self.logger.info(
                "  去除完全重复行: %d (%.1f%%)",
                n_exact_dup, n_exact_dup / n_before_dedup * 100,
            )

        if not keep_source_versions:
            dedup_keys = [c for c in IDENTITY_COLS + ['cmdCode'] if c in result.columns]
            if dedup_keys:
                n_before_key_dedup = len(result)
                result = result.sort_values('_is_orig_target', ascending=False)
                result = result.drop_duplicates(subset=dedup_keys, keep='first')
                n_key_dup = n_before_key_dedup - len(result)
                if n_key_dup > 0:
                    self.logger.warning(
                        "  同一流来自不同 HS/SITC 版本的近似重复: %d 行 "
                        "(已优先保留原始为 %s 的记录, "
                        "加 --keep-source-versions 可保留所有版本)",
                        n_key_dup, self.target_class,
                    )

        else:
            self.logger.info("  --keep-source-versions 生效: 保留来自不同 HS/SITC 版本的所有行")

        result = result.drop(columns=['_is_orig_target'])

        # 数值类型整理：只整理实际存在的加权数值列。
        for col in self._weighted_value_cols(result):
            if col in result.columns:
                result[col] = to_float(result[col])

        # 最终输出字段严格与输入字段一致，包括字段顺序。
        result = self._restore_input_columns(result, input_columns)

        return result

    # ------------------------------------------------------------------
    # 内部方法
    # ------------------------------------------------------------------

    def _convert_subset(self, df: pd.DataFrame, source_class: str) -> pd.DataFrame:
        """将单个源分类的子集转换到目标分类。"""
        src_level = classify_source_level(source_class)

        # ---- 1. 仅保留详细级记录 (移植 Harvard run_conversion 中的 source_product_level 过滤) ----
        cmd_raw = (
            df['cmdCode']
            .astype(str)
            .str.strip()
            .str.replace(r'^﻿', '', regex=True)
            .str.replace(r'\.0$', '', regex=True)
            .str.replace(r'^\.0', '', regex=True)
        )
        df_detail = df[cmd_raw.str.len() == src_level].copy()

        if df_detail.empty:
            self.logger.warning(
                "  %s 无 %d 位详细代码, 跳过", source_class, src_level
            )
            return pd.DataFrame()

        # ---- 2. 标准化商品代码 ----
        df_detail['cmdCode'] = normalize_cmd_code(df_detail['cmdCode'], src_level)

        # ---- 3. 加载权重 (带缓存) ----
        weight = self._get_weights(source_class)
        target_col = self.target_class

        # ---- 4. Merge 权重 ----
        merged = df_detail.merge(
            weight,
            left_on='cmdCode',
            right_on=source_class,
            how='left',
        )

        # 报告未匹配项
        unmatched = merged['weight'].isna()
        n_unmatched = unmatched.sum()
        if n_unmatched > 0:
            matched_pct = (1 - n_unmatched / len(merged)) * 100
            self.logger.debug(
                "  %s: %d 行/%d (%.1f%%) 匹配到权重, %d 行未匹配 (丢弃)",
                source_class, len(merged) - n_unmatched, len(merged),
                matched_pct, n_unmatched,
            )
            merged = merged[~unmatched].copy()

        if merged.empty:
            return pd.DataFrame()

        # ---- 5. 价值列 + 数量/重量列 × weight ----
        for col in self._weighted_value_cols(merged):
            merged[col] = to_float(merged[col]) * merged['weight']

        # ---- 6. 分组聚合 ----
        group_keys = [c for c in IDENTITY_COLS if c in merged.columns]
        if not group_keys:
            raise KeyError(
                "无法分组聚合: 输入数据缺少 reporterCode/partnerCode/flowCode/refYear 等标识列"
            )

        weighted_cols = self._weighted_value_cols(merged)

        agg_dict: Dict[str, str] = {}

        # 数值贸易指标：加权后求和。
        for col in weighted_cols:
            if col in merged.columns:
                agg_dict[col] = 'sum'

        # 其他输入字段：组内取第一条。
        # 注意排除原始 cmdCode/classificationCode 和权重链中间列，避免与目标 cmdCode 冲突。
        exclude_cols = set(
            group_keys
            + [target_col, source_class, 'weight', 'cmdCode', 'classificationCode']
        )
        for col in merged.columns:
            if col in exclude_cols:
                continue
            if col in agg_dict:
                continue
            if col in CONVERSION_LINKS:
                continue
            if col.startswith('weight_'):
                continue
            agg_dict[col] = 'first'

        converted = (
            merged
            .groupby(group_keys + [target_col], observed=True, dropna=False)
            .agg(agg_dict)
            .reset_index()
        )

        # ---- 7. 重命名目标分类列, 更新版本标识 ----
        converted = converted.rename(columns={target_col: 'cmdCode'})
        converted['classificationCode'] = self.target_class

        return converted

    def _prepare_trade_value_columns(self, df: pd.DataFrame) -> pd.DataFrame:
        """内部适配 cifvalue / fobvalue。

        隐含业务关系:
          - import: primaryValue = cifvalue
          - export: primaryValue = fobvalue

        实现原则:
          - 如果输入存在 cifvalue/fobvalue, 则按方向用 primaryValue 补齐缺失值。
          - 如果输入不存在 cifvalue/fobvalue, 不创建该列, 避免最终输出字段多于输入字段。
        """
        df = df.copy()

        if 'primaryValue' not in df.columns:
            return df

        primary = pd.to_numeric(df['primaryValue'], errors='coerce')

        flow_text = pd.Series('', index=df.index, dtype='object')
        if 'flowDesc' in df.columns:
            flow_text = flow_text.mask(
                df['flowDesc'].notna(),
                df['flowDesc'].astype(str).str.lower(),
            )

        if 'flowCode' in df.columns:
            flow_code = df['flowCode'].astype(str).str.strip().str.upper()
        else:
            flow_code = pd.Series('', index=df.index, dtype='object')

        # UN Comtrade 常见写法通常包含 Import/Export 字样；部分数据也可能使用 M/X。
        is_import = (
            flow_text.str.contains('import', na=False)
            | flow_code.isin(['M', '1'])
        )
        is_export = (
            flow_text.str.contains('export', na=False)
            | flow_code.isin(['X', '2'])
        )

        if 'cifvalue' in df.columns:
            cif = pd.to_numeric(df['cifvalue'], errors='coerce')
            fill_mask = is_import & cif.isna()
            df['cifvalue'] = cif
            df.loc[fill_mask, 'cifvalue'] = primary.loc[fill_mask]

        if 'fobvalue' in df.columns:
            fob = pd.to_numeric(df['fobvalue'], errors='coerce')
            fill_mask = is_export & fob.isna()
            df['fobvalue'] = fob
            df.loc[fill_mask, 'fobvalue'] = primary.loc[fill_mask]

        return df

    def _weighted_value_cols(self, df: pd.DataFrame) -> List[str]:
        """需要按 weight 分摊并在转换后 sum 的贸易数值列。"""
        return [c for c in VALUE_COLS if c in df.columns]

    def _restore_input_columns(
        self,
        result: pd.DataFrame,
        input_columns: List[str],
    ) -> pd.DataFrame:
        """内部中间步骤: 恢复输入字段集合与顺序, 供后续 convert_file() 截断。"""
        result = result.copy()

        for col in input_columns:
            if col not in result.columns:
                result[col] = np.nan

        return result[input_columns]

    def _get_weights(self, source_class: str) -> pd.DataFrame:
        """带缓存的权重链加载。"""
        if source_class not in self._weight_cache:
            self._weight_cache[source_class] = chain_weights(
                self.weights_dir, source_class, self.target_class, self.logger,
            )
        return self._weight_cache[source_class]


# =========================================================================
# 文件处理
# =========================================================================

def convert_file(
    input_path: str,
    output_path: str,
    converter: HSConverter,
    logger: logging.Logger,
    keep_source_versions: bool = False,
) -> Optional[Dict]:
    """处理单个 CSV 文件。"""
    fname = os.path.basename(input_path)
    logger.info("=" * 50)
    logger.info("文件: %s", fname)
    logger.info("=" * 50)

    try:
        df = pd.read_csv(input_path, low_memory=False)
    except Exception as e:
        logger.error("读取文件失败 %s: %s", input_path, e)
        return None

    logger.info("  输入行数: %d", len(df))

    t0 = datetime.now()
    result = converter.convert(df, keep_source_versions=keep_source_versions)
    elapsed = (datetime.now() - t0).total_seconds()

    if result.empty:
        logger.warning("  转换结果为空, 跳过输出")
        return {
            'file': fname,
            'input': len(df),
            'output': 0,
            'elapsed_s': elapsed,
        }

    # 检查输出路径是否为目录
    if os.path.isdir(output_path):
        # 如果是目录，自动生成文件名
        fname = os.path.basename(input_path)
        stem, ext = os.path.splitext(fname)
        output_path = os.path.join(output_path, f'{stem}_to_{converter.target_class}{ext}')
    
    # 按指定顺序排列输出字段
    output_columns = [
        'primaryValue', 'netWgt', 'qty', 'qtyUnitCode', 'cmdCode',
        'refYear', 'reporterCode', 'reporterISO', 'flowDesc',
        'partnerCode', 'partnerISO', 'partner2Code', 'qtyUnitAbbr',
        'isRawPV', 'isRawQty', 'isRawNetWgt',
    ]
    # 只保留存在的列，顺序按 output_columns
    result = result[[c for c in output_columns if c in result.columns]]

    os.makedirs(os.path.dirname(output_path), exist_ok=True)
    result.to_csv(output_path, index=False, encoding='utf-8-sig')
    logger.info("  输出: %s (%d 行, %.1fs)", output_path, len(result), elapsed)

    return {
        'file': fname,
        'input': len(df),
        'output': len(result),
        'elapsed_s': elapsed,
        'output_path': output_path,
    }


def convert_directory(
    input_dir: str,
    output_dir: str,
    converter: HSConverter,
    logger: logging.Logger,
    pattern: str = '*_clean_reflow_cleaned.csv',
    keep_source_versions: bool = False,
    skip_exists: bool = True,
) -> List[Dict]:
    """批量处理目录下所有匹配的文件。"""
    all_files = sorted(glob.glob(os.path.join(input_dir, pattern)))
    files = [f for f in all_files if not os.path.basename(f).startswith('.')]
    n_hidden = len(all_files) - len(files)
    if n_hidden > 0:
        logger.info("  已跳过 %d 个隐藏文件 (以 . 开头)", n_hidden)
    logger.info("批量模式: 匹配到 %d 个文件 (模式=%s)", len(files), pattern)

    stats_list: List[Dict] = []
    for input_path in files:
        fname = os.path.basename(input_path)
        output_path = os.path.join(
            output_dir,
            fname.replace('.csv', f'_to_{converter.target_class}.csv'),
        )
        if skip_exists and os.path.exists(output_path):
            logger.info("跳过已存在输出: %s", output_path)
            continue
        stats = convert_file(
            input_path,
            output_path,
            converter,
            logger,
            keep_source_versions=keep_source_versions,
        )
        if stats is not None:
            stats_list.append(stats)

    return stats_list


def _resolve_weights_dir(weights_arg: Optional[str]) -> str:
    if weights_arg is not None:
        return weights_arg
    return str(DEFAULT_WEIGHTS_DIR)


# =========================================================================
# 主入口
# =========================================================================

def main():
    parser = argparse.ArgumentParser(
        description='HS 版本转换器 (完整移植 Harvard Growth Lab)',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
示例:
  # 批量转换 (默认目录模式)
  python hs_converter.py

  # 指定输入输出目录
  python hs_converter.py --input /path/to/input --output /path/to/output

  # 单文件转换
  python hs_converter.py input.csv -o output.csv -t H6

  # 指定目标 HS 版本
  python hs_converter.py -t H0
        """,
    )
    parser.add_argument(
        '--input', default=str(DEFAULT_INPUT_DIR),
        help=f'输入 CSV 文件或目录路径 (默认: {DEFAULT_INPUT_DIR})',
    )
    parser.add_argument(
        '-o', '--output', default=str(DEFAULT_OUTPUT_DIR),
        help=f'输出路径/目录 (默认: {DEFAULT_OUTPUT_DIR})',
    )
    parser.add_argument(
        '-t', '--target', default='H6',
        help='目标 HS 版本 (默认: H6)',
    )
    parser.add_argument(
        '-w', '--weights', default=None,
        help='conversion_weights 目录 (默认: 脚本所在目录下的 conversion_weights/)',
    )
    parser.add_argument(
        '--single-file', action='store_true',
        help='单文件模式: input 为单个 CSV 文件路径',
    )
    parser.add_argument(
        '--debug', action='store_true',
        help='输出 DEBUG 级别日志',
    )
    parser.add_argument(
        '--keep-source-versions', action='store_true',
        help='保留同一贸易流来自不同 HS 版本的近似重复行 (默认只保留一个版本)',
    )

    args = parser.parse_args()

    log_level = logging.DEBUG if args.debug else logging.INFO
    logger = setup_logger(level=log_level)

    weights_dir = _resolve_weights_dir(args.weights)
    if not os.path.isdir(weights_dir):
        logger.error("权重目录不存在: %s", weights_dir)
        sys.exit(1)

    logger.info("=" * 60)
    logger.info("HS 版本转换器")
    logger.info("  目标版本: %s", args.target)
    logger.info("  权重目录: %s", weights_dir)
    logger.info("  输入路径: %s", args.input)
    logger.info("  输出路径: %s", args.output)
    logger.info("=" * 60)

    try:
        converter = HSConverter(weights_dir, args.target, logger)
    except ValueError as e:
        logger.error(e)
        sys.exit(1)

    if args.single_file:
        input_path = args.input
        if not os.path.isfile(input_path):
            logger.error("单文件模式下 input 必须是文件: %s", input_path)
            sys.exit(1)

        if args.output:
            output_path = args.output
        else:
            fname = os.path.basename(input_path)
            stem, ext = os.path.splitext(fname)
            out_dir = os.path.join(os.path.dirname(input_path), 'converted')
            os.makedirs(out_dir, exist_ok=True)
            output_path = os.path.join(out_dir, f'{stem}_to_{args.target}{ext}')

        stats = convert_file(
            input_path, output_path, converter, logger,
            keep_source_versions=args.keep_source_versions,
        )
        if stats:
            logger.info("单文件转换完成: 输入 %d 行 → 输出 %d 行 (%.1fs)",
                        stats['input'], stats['output'], stats['elapsed_s'])
    else:
        input_dir = args.input
        if not os.path.isdir(input_dir):
            logger.error("目录模式下 input 必须是目录: %s", input_dir)
            sys.exit(1)

        output_dir = args.output
        os.makedirs(output_dir, exist_ok=True)

        stats_list = convert_directory(
            input_dir,
            output_dir,
            converter,
            logger,
            keep_source_versions=args.keep_source_versions,
        )

        if stats_list:
            total_in = sum(s['input'] for s in stats_list if s)
            total_out = sum(s['output'] for s in stats_list if s)
            logger.info("=" * 60)
            logger.info("批量转换完成:")
            logger.info("  文件数: %d", len(stats_list))
            logger.info("  总输入: %d 行, 总输出: %d 行", total_in, total_out)
            logger.info("  输出目录: %s", output_dir)
        else:
            logger.warning("未处理任何文件")

    logger.info("=" * 60)


if __name__ == '__main__':
    main()
