#!/usr/bin/env python3
"""Feature building for ML fallback."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Iterable, List, Sequence

import numpy as np
import pandas as pd

from ml_config import TARGET_COLUMNS


BASE_REQUIRED_COLUMNS = [
    "cmdCode",
    "flowCode",
    "refYear",
    "reporterCode",
    "partnerCode",
    "qtyUnitCode",
    "qtyUnitAbbr",
    "primaryValue",
    "qty",
    "netWgt",
    "altQty",
    "altQtyUnitCode",
    "grossWgt",
    "mirrorPV",
    "mirrorQty",
    "mirrorNetWgt",
    "status",
    "isRawPV",
    "isRawQty",
    "isRawNetWgt",
    "actionPV",
    "actionQty",
    "actionNetWgt",
]


def resolve_input_files(path_like: str | Path) -> List[Path]:
    path = Path(path_like)
    if path.is_file():
        return [path]
    candidates = [
        file_path
        for file_path in path.iterdir()
        if file_path.is_file() and file_path.suffix.lower() == ".csv" and not file_path.name.startswith("._")
    ]
    clean_files = sorted(file_path for file_path in candidates if file_path.name.endswith("_clean.csv"))
    files = clean_files or sorted(candidates)
    if not files:
        raise FileNotFoundError(f"No CSV files found under {path}")
    return files


def load_dataset(path_like: str | Path, usecols: Sequence[str] | None = None) -> pd.DataFrame:
    files = resolve_input_files(path_like)
    frames = []
    for file_path in files:
        if usecols is None:
            df = read_csv_with_encoding(file_path, low_memory=False)
        else:
            selected = set(usecols)
            df = read_csv_with_encoding(file_path, usecols=lambda col: col in selected, low_memory=False)
        df["source_file"] = file_path.name
        frames.append(df)
    return pd.concat(frames, ignore_index=True) if len(frames) > 1 else frames[0]


def ensure_columns(df: pd.DataFrame, columns: Iterable[str]) -> pd.DataFrame:
    for col in columns:
        if col not in df.columns:
            df[col] = np.nan
    return df


def normalize_dtypes(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    string_cols = [
        "cmdCode",
        "flowCode",
        "reporterCode",
        "partnerCode",
        "qtyUnitAbbr",
        "status",
        "isRawPV",
        "isRawQty",
        "isRawNetWgt",
        "actionPV",
        "actionQty",
        "actionNetWgt",
    ]
    for col in string_cols:
        if col in df.columns:
            df[col] = df[col].astype("string").fillna("")
            if col == "cmdCode":
                df[col] = df[col].str.replace(r"\.0$", "", regex=True)
    numeric_cols = [
        "refYear",
        "qtyUnitCode",
        "primaryValue",
        "qty",
        "netWgt",
        "altQty",
        "altQtyUnitCode",
        "grossWgt",
        "mirrorPV",
        "mirrorQty",
        "mirrorNetWgt",
    ]
    for col in numeric_cols:
        if col in df.columns:
            df[col] = pd.to_numeric(df[col], errors="coerce")
    return df


def read_csv_with_encoding(file_path: str | Path, **kwargs) -> pd.DataFrame:
    """尝试多种编码读取 CSV"""
    encodings = ['utf-8', 'gb18030', 'gbk', 'latin-1']
    for encoding in encodings:
        try:
            return pd.read_csv(file_path, encoding=encoding, **kwargs)
        except UnicodeDecodeError:
            continue
    raise UnicodeDecodeError(f"无法解码文件: {file_path}，尝试了编码: {encodings}")


@lru_cache(maxsize=4)
def _load_prepared_suv_tables(suv_file: str) -> tuple[pd.DataFrame, pd.DataFrame]:
    suv = read_csv_with_encoding(suv_file, low_memory=False)
    suv["cmdCode"] = suv["cmdCode"].astype("string").str.replace(r"\.0$", "", regex=True)
    suv["flowCode"] = suv["flowCode"].astype("string")
    suv["period"] = pd.to_numeric(suv["period"], errors="coerce")
    suv["qtyUnitCode"] = pd.to_numeric(suv["qtyUnitCode"], errors="coerce")
    suv["suv"] = pd.to_numeric(suv["suv"], errors="coerce")
    suv["uvMin"] = pd.to_numeric(suv["uvMin"], errors="coerce")
    suv["uvMax"] = pd.to_numeric(suv["uvMax"], errors="coerce")
    suv["isUniModalDistribution"] = (
        suv["isUniModalDistribution"].astype("string").str.lower().eq("true").astype(int)
    )
    exact = suv[
        ["cmdCode", "period", "flowCode", "qtyUnitCode", "suv", "uvMin", "uvMax", "isUniModalDistribution"]
    ].rename(columns={"period": "refYear", "suv": "suv_current_unit"})
    kg = (
        suv.loc[suv["qtyUnitCode"] == 8, ["cmdCode", "period", "flowCode", "suv"]]
        .rename(columns={"period": "refYear", "suv": "SUV_kg"})
        .drop_duplicates(subset=["cmdCode", "refYear", "flowCode"])
    )
    return exact, kg


def build_suv_features(df: pd.DataFrame, suv_file: str | Path) -> pd.DataFrame:
    exact, kg = _load_prepared_suv_tables(str(Path(suv_file).resolve()))

    merged = df.merge(
        exact,
        how="left",
        on=["cmdCode", "refYear", "flowCode", "qtyUnitCode"],
    )
    merged = merged.merge(
        kg,
        how="left",
        on=["cmdCode", "refYear", "flowCode"],
    )
    return merged


# 所有可能的统计列名，用于保证 _group_positive_stats 返回一致的结构
_STAT_COLUMNS = [
    f"{col}_{stat}"
    for col in TARGET_COLUMNS
    for stat in ("median", "log_mean", "log_std", "p01", "p99")
] + ["median_UV", "median_UV_kg"]


def _aggregate_positive_stats(df: pd.DataFrame, group_cols: list[str]) -> pd.DataFrame:
    base_cols = list(dict.fromkeys(group_cols + list(TARGET_COLUMNS) + ["primaryValue", "qty", "netWgt"]))
    work = df[base_cols].copy()

    for col in TARGET_COLUMNS:
        pos_col = f"__{col}_pos"
        log_col = f"__{col}_log"
        log_sq_col = f"__{col}_log_sq"
        work[pos_col] = pd.to_numeric(work[col], errors="coerce").where(lambda s: s > 0)
        work[log_col] = np.log10(work[pos_col])
        work[log_sq_col] = np.square(work[log_col])

    work["__uv"] = (work["primaryValue"] / work["qty"]).where(
        (work["primaryValue"] > 0) & (work["qty"] > 0)
    )
    work["__uv_kg"] = (work["primaryValue"] / work["netWgt"]).where(
        (work["primaryValue"] > 0) & (work["netWgt"] > 0)
    )

    grouped = work.groupby(group_cols, dropna=False)
    result = grouped.size().reset_index().drop(columns=0)

    for col in TARGET_COLUMNS:
        pos_col = f"__{col}_pos"
        log_col = f"__{col}_log"
        log_sq_col = f"__{col}_log_sq"

        count = grouped[pos_col].count().rename("__count")
        median = grouped[pos_col].median().where(count >= 3, np.nan).rename(f"{col}_median")

        log_count = grouped[log_col].count()
        log_sum = grouped[log_col].sum()
        log_sumsq = grouped[log_sq_col].sum()
        log_mean = (log_sum / log_count).where(log_count >= 5, np.nan).rename(f"{col}_log_mean")
        log_var = ((log_sumsq / log_count) - np.square(log_sum / log_count)).clip(lower=0)
        log_std = np.sqrt(log_var).where(log_count >= 5, np.nan).rename(f"{col}_log_std")

        p01 = grouped[pos_col].quantile(0.01).where(count >= 5, np.nan).rename(f"{col}_p01")
        p99 = grouped[pos_col].quantile(0.99).where(count >= 5, np.nan).rename(f"{col}_p99")

        result = result.merge(median.reset_index(), how="left", on=group_cols)
        result = result.merge(log_mean.reset_index(), how="left", on=group_cols)
        result = result.merge(log_std.reset_index(), how="left", on=group_cols)
        result = result.merge(p01.reset_index(), how="left", on=group_cols)
        result = result.merge(p99.reset_index(), how="left", on=group_cols)

    uv_count = grouped["__uv"].count()
    uv_median = grouped["__uv"].median().where(uv_count >= 3, np.nan).rename("median_UV")
    uv_kg_count = grouped["__uv_kg"].count()
    uv_kg_median = grouped["__uv_kg"].median().where(uv_kg_count >= 3, np.nan).rename("median_UV_kg")

    result = result.merge(uv_median.reset_index(), how="left", on=group_cols)
    result = result.merge(uv_kg_median.reset_index(), how="left", on=group_cols)
    return result


def build_family_pool_features(df: pd.DataFrame) -> pd.DataFrame:
    keys = ["cmdCode", "qtyUnitCode"]
    by_unit = _aggregate_positive_stats(df, keys)
    by_cmd = _aggregate_positive_stats(df, ["cmdCode"])
    merged = df.merge(by_unit, how="left", on=keys)
    merged = merged.merge(by_cmd, how="left", on=["cmdCode"], suffixes=("", "_cmd"))

    fill_from_cmd = [
        "median_UV",
        "median_UV_kg",
        "qty_median",
        "netWgt_median",
        "primaryValue_median",
        "qty_log_mean",
        "qty_log_std",
        "qty_p01",
        "qty_p99",
        "netWgt_log_mean",
        "netWgt_log_std",
        "netWgt_p01",
        "netWgt_p99",
        "primaryValue_log_mean",
        "primaryValue_log_std",
        "primaryValue_p01",
        "primaryValue_p99",
    ]
    for col in fill_from_cmd:
        cmd_col = f"{col}_cmd"
        if cmd_col in merged.columns:
            merged[col] = merged[col].fillna(merged[cmd_col])
    drop_cols = [col for col in merged.columns if col.endswith("_cmd")]
    if drop_cols:
        merged = merged.drop(columns=drop_cols)
    return merged


def add_quality_flags(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    for target in TARGET_COLUMNS:
        df[f"bad_{target}"] = df[target].isna() | (df[target] <= 0)

    raw_cols = ["isRawPV", "isRawQty", "isRawNetWgt"]
    for col in raw_cols:
        if col in df.columns:
            df[col] = df[col].astype("string").str.lower().map({"true": True, "false": False})
    raw_all_true = (
        df.get("isRawPV", pd.Series(False, index=df.index)).fillna(False)
        & df.get("isRawQty", pd.Series(False, index=df.index)).fillna(False)
        & df.get("isRawNetWgt", pd.Series(False, index=df.index)).fillna(False)
    )

    df["eligible_for_ml"] = df[[f"bad_{target}" for target in TARGET_COLUMNS]].any(axis=1)
    df["excluded_flow"] = df["flowCode"].isin(["RM", "RX"])
    df["core_all_valid"] = ~df[[f"bad_{target}" for target in TARGET_COLUMNS]].any(axis=1)
    df["deferred_bilateral_conflict"] = (
        df["status"].astype("string").eq("unresolved") & raw_all_true & df["core_all_valid"]
    )
    df["eligible_train_normal"] = (
        (~df["excluded_flow"])
        & df["core_all_valid"]
        & df["status"].astype("string").eq("normal")
    )
    return df


def build_feature_frame(df: pd.DataFrame, suv_file: str | Path) -> pd.DataFrame:
    df = ensure_columns(df.copy(), BASE_REQUIRED_COLUMNS)
    df = normalize_dtypes(df)
    df = build_suv_features(df, suv_file)
    df = build_family_pool_features(df)
    df = add_quality_flags(df)
    return df
