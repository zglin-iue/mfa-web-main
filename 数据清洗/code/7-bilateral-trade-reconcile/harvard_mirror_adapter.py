#!/usr/bin/env python3
"""
Harvard Growth Lab mirror-method adapter for current net-trade CSV files.

This module converts the project's post re-import/re-export CSV schema into the
exporter/importer view used by Harvard Growth Lab's mirroring pipeline. It keeps
the source CSV read-only and returns compact product-level and country-pair
tables for reconciliation.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Iterable

import pandas as pd


def _progress(msg: str) -> None:
    print(f"[mirror_adapter] {msg}", file=sys.stderr, flush=True)


REQUIRED_COLUMNS = [
    "refYear",
    "reporterISO",
    "partnerISO",
    "flowDesc",
    "cmdCode",
    "primaryValue",
]

OPTIONAL_AUDIT_COLUMNS = [
    "netWgt",
    "qty",
    "qtyUnitCode",
    "qtyUnitAbbr",
]

PRODUCT_KEY_COLUMNS = ["refYear", "exporterISO", "importerISO", "cmdCode"]
COUNTRY_KEY_COLUMNS = ["refYear", "exporterISO", "importerISO"]


def normalize_cmd_code(series: pd.Series) -> pd.Series:
    """Return HS-like codes as zero-padded strings while preserving non-numeric codes."""
    cmd = series.astype("string").str.strip()
    numeric = cmd.str.fullmatch(r"\d+").fillna(False)
    cmd = cmd.mask(numeric, cmd.str.zfill(6))
    return cmd


def normalize_flow_desc(series: pd.Series) -> pd.Series:
    """Normalize flow labels from either UN Comtrade flowDesc or flowCode values."""
    flow = series.astype("string").str.strip()
    flow_upper = flow.str.upper()
    return flow_upper.map(
        {
            "EXPORT": "Export",
            "X": "Export",
            "IMPORT": "Import",
            "M": "Import",
        }
    ).fillna(flow)


def validate_input_columns(columns: Iterable[str]) -> None:
    columns_set = set(columns)
    missing = [col for col in REQUIRED_COLUMNS if col not in columns_set]
    if missing:
        raise ValueError(f"输入文件缺少必需字段：{missing}")


def _read_mea_iso_from_workbook(workbook_path: Path | None) -> set[str]:
    if workbook_path is None or not workbook_path.exists():
        return set()

    df = pd.read_excel(workbook_path, sheet_name="国家列表（未删除版）")
    if "Region" not in df.columns or "ISO3" not in df.columns:
        return set()
    mask = df["Region"].astype("string").str.strip().eq("Middle East and Africa")
    return set(df.loc[mask, "ISO3"].dropna().astype(str).str.strip())


def load_middle_east_africa_iso(workbook_path: str | Path | None) -> set[str]:
    """Load Middle East and Africa ISO3 codes from the project demand workbook."""
    if workbook_path is None:
        return set()
    return _read_mea_iso_from_workbook(Path(workbook_path))


def _prepare_chunk(chunk: pd.DataFrame) -> pd.DataFrame:
    validate_input_columns(chunk.columns)
    chunk = chunk.copy()
    chunk["refYear"] = pd.to_numeric(chunk["refYear"], errors="coerce").astype("Int64")
    chunk["reporterISO"] = chunk["reporterISO"].astype("string").str.strip()
    chunk["partnerISO"] = chunk["partnerISO"].astype("string").str.strip()
    chunk["flowDesc"] = normalize_flow_desc(chunk["flowDesc"])
    chunk["cmdCode"] = normalize_cmd_code(chunk["cmdCode"])
    chunk["primaryValue"] = pd.to_numeric(chunk["primaryValue"], errors="coerce")

    valid = (
        chunk["refYear"].notna()
        & chunk["reporterISO"].notna()
        & chunk["partnerISO"].notna()
        & chunk["cmdCode"].notna()
        & chunk["flowDesc"].isin(["Import", "Export"])
    )
    chunk = chunk.loc[valid].copy()
    chunk = chunk[chunk["reporterISO"].ne(chunk["partnerISO"])]
    chunk = chunk[~chunk["reporterISO"].isin(["WLD", "nan", "NAN", ""])]
    chunk = chunk[~chunk["partnerISO"].isin(["WLD", "nan", "NAN", ""])]
    return chunk


def _aggregate_product_chunk(chunk: pd.DataFrame) -> pd.DataFrame:
    exports = chunk.loc[chunk["flowDesc"].eq("Export")].copy()
    exports["exporterISO"] = exports["reporterISO"]
    exports["importerISO"] = exports["partnerISO"]
    exports = (
        exports.groupby(PRODUCT_KEY_COLUMNS, observed=True)["primaryValue"]
        .sum()
        .reset_index(name="value_exporter")
    )

    imports = chunk.loc[chunk["flowDesc"].eq("Import")].copy()
    imports["exporterISO"] = imports["partnerISO"]
    imports["importerISO"] = imports["reporterISO"]
    imports = (
        imports.groupby(PRODUCT_KEY_COLUMNS, observed=True)["primaryValue"]
        .sum()
        .reset_index(name="value_importer")
    )

    return exports.merge(imports, on=PRODUCT_KEY_COLUMNS, how="outer")


def _aggregate_quantity_issues(chunk: pd.DataFrame) -> pd.DataFrame:
    audit_cols = [c for c in OPTIONAL_AUDIT_COLUMNS if c in chunk.columns]
    if not audit_cols:
        return pd.DataFrame()

    rows = []
    for col in audit_cols:
        if col not in chunk.columns:
            continue
        values = pd.to_numeric(chunk[col], errors="coerce")
        issue_mask = values.isna() | values.eq(0)
        if not issue_mask.any():
            continue
        issue = chunk.loc[issue_mask, ["refYear", "reporterISO", "partnerISO", "flowDesc", "cmdCode"]].copy()
        issue["field_name"] = col
        issue["issue_type"] = values.loc[issue_mask].isna().map({True: "missing", False: "zero"}).to_numpy()
        issue["issue_value"] = values.loc[issue_mask].to_numpy()
        rows.append(issue)
    if not rows:
        return pd.DataFrame()
    return pd.concat(rows, ignore_index=True)


def load_and_aggregate_trade_csv(
    input_path: str | Path,
    chunksize: int = 500_000,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """
    Read one net-trade CSV and return product pairs, country pairs, and quantity issues.

    The returned product table has one row per
    refYear-exporterISO-importerISO-cmdCode with value_exporter/value_importer.
    """
    input_path = Path(input_path)
    product_parts: list[pd.DataFrame] = []
    issue_parts: list[pd.DataFrame] = []

    _progress(f"分块读取: {input_path.name} (chunksize={chunksize:,})")
    chunk_idx = 0
    for chunk in pd.read_csv(input_path, chunksize=chunksize, low_memory=False, encoding="utf-8"):
        chunk_idx += 1
        prepared = _prepare_chunk(chunk)
        if prepared.empty:
            continue
        product_parts.append(_aggregate_product_chunk(prepared))
        issues = _aggregate_quantity_issues(prepared)
        if not issues.empty:
            issues["source_file"] = input_path.name
            issue_parts.append(issues)
        if chunk_idx % 5 == 0:
            _progress(f"  已处理 {chunk_idx} 个分块...")

    _progress(f"  共处理 {chunk_idx} 个分块, 聚合中...")

    if not product_parts:
        empty_product = pd.DataFrame(columns=PRODUCT_KEY_COLUMNS + ["value_exporter", "value_importer"])
        empty_country = pd.DataFrame(columns=COUNTRY_KEY_COLUMNS + ["export_value", "import_value"])
        return empty_product, empty_country, pd.DataFrame()

    product = pd.concat(product_parts, ignore_index=True)
    product = (
        product.groupby(PRODUCT_KEY_COLUMNS, observed=True)[["value_exporter", "value_importer"]]
        .sum(min_count=1)
        .reset_index()
    )

    country = (
        product.groupby(COUNTRY_KEY_COLUMNS, observed=True)[["value_exporter", "value_importer"]]
        .sum(min_count=1)
        .reset_index()
        .rename(columns={"value_exporter": "export_value", "value_importer": "import_value"})
    )

    quantity_issues = pd.concat(issue_parts, ignore_index=True) if issue_parts else pd.DataFrame()
    return product, country, quantity_issues


def add_priority_tags(df: pd.DataFrame, mea_iso: set[str]) -> pd.DataFrame:
    """Add non-mutating review tags for HS87 and Middle East/Africa pairs."""
    if df.empty:
        return df.copy()

    out = df.copy()
    out["is_hs87"] = out["cmdCode"].astype("string").str.startswith("87").fillna(False)
    if mea_iso:
        out["is_middle_east_africa_pair"] = (
            out["exporterISO"].isin(mea_iso) | out["importerISO"].isin(mea_iso)
        )
    else:
        out["is_middle_east_africa_pair"] = False

    reasons = []
    for hs87, mea in zip(out["is_hs87"], out["is_middle_east_africa_pair"]):
        parts = []
        if hs87:
            parts.append("hs87_priority")
        if mea:
            parts.append("middle_east_africa_pair")
        reasons.append("|".join(parts))
    out["priority_review_reason"] = reasons
    return out
