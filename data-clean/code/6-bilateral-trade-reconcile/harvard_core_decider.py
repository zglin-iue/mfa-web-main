#!/usr/bin/env python3
"""High-throughput reported-only bilateral trade discrepancy decider.

Purpose
-------
For cleaned HS6 files, keep exactly one original trade record from each
export/import mirror pair. The selected row is written unchanged. No audit files,
no appended audit fields, no CIF/FOB conversion, no imputation, and no value
averaging are performed.

Selection policy
----------------
1. Orient records into (refYear, exporterISO, importerISO, cmdCode, side).
2. If exactly one side of a mirror pair has a fully raw record
   (isRawPV & isRawQty & isRawNetWgt), keep that side.
3. Otherwise use the Harvard Growth Lab core reliability/discrepancy logic,
   translated into a keep Export/Import decision.
4. Output only the requested main table columns in the requested order.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path
from typing import Iterable

import numpy as np
import pandas as pd


def _progress(msg: str) -> None:
    print(f"[harvard_core] {msg}", file=sys.stderr, flush=True)


def _load_qty_unit_map() -> dict[int, str]:
    json_path = Path(__file__).resolve().parent / "official_UNComtrade_QuantityUnits.json"
    with open(json_path, encoding="utf-8") as f:
        data = json.load(f)
    return {item["qtyCode"]: item["qtyAbbr"] for item in data.get("results", [])}


_QTY_UNIT_MAP: dict[int, str] = _load_qty_unit_map()

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent.parent
DEFAULT_INPUT_DIR = PROJECT_ROOT / "output" / "5-hs-conversion"
DEFAULT_OUTPUT_DIR = PROJECT_ROOT / "output" / "6-bilateral-trade-reconcile"

OUTPUT_COLUMNS = [
    "primaryValue", "netWgt", "qty", "qtyUnitCode", "cmdCode", "refYear",
    "reporterCode", "reporterISO", "flowDesc", "partnerCode", "partnerISO",
    "qtyUnitAbbr",
]
READ_COLUMNS = set(OUTPUT_COLUMNS) | {"flowCode", "isRawPV", "isRawQty", "isRawNetWgt"}

KEY = ["refYear", "exporterISO", "importerISO", "cmdCode"]
PAIR_KEY = ["refYear", "exporterISO", "importerISO"]
INVALID_ISO = {"", "NAN", "nan", "WLD", "WORLD", "None", "NONE", "<NA>"}
MIN_TRADE_VAL = 1_000.0
MAX_ITERATIONS = 25
EPS = 1e-12


def _to_bool_series(s: pd.Series) -> pd.Series:
    """Robust bool parser for TRUE/False/1/0 values."""
    if s.dtype == bool:
        return s.fillna(False)
    txt = s.astype("string").str.strip().str.lower()
    return txt.isin(["true", "1", "t", "yes", "y"])


def _num(s: pd.Series) -> pd.Series:
    return pd.to_numeric(s, errors="coerce")


def _normalize_cmd_code(s: pd.Series) -> pd.Series:
    out = s.astype("string").str.strip()
    mask = out.str.fullmatch(r"\d+").fillna(False)
    return out.mask(mask, out.str.zfill(6))


def _normalize_flow(df: pd.DataFrame) -> pd.Series:
    code = df.get("flowCode", pd.Series(index=df.index, dtype="object")).astype("string").str.strip().str.upper()
    desc = df.get("flowDesc", pd.Series(index=df.index, dtype="object")).astype("string").str.strip().str.upper()
    out = pd.Series(pd.NA, index=df.index, dtype="string")
    out.loc[code.isin(["X", "EXPORT", "EXPORTS"]) | desc.isin(["EXPORT", "EXPORTS"])] = "Export"
    out.loc[code.isin(["M", "IMPORT", "IMPORTS"]) | desc.isin(["IMPORT", "IMPORTS"])] = "Import"
    return out


def _prepare_rows(df: pd.DataFrame) -> pd.DataFrame:
    required = ["refYear", "reporterISO", "partnerISO", "cmdCode", "primaryValue"]
    missing = [c for c in required if c not in df.columns]
    if missing:
        raise ValueError(f"missing required columns: {missing}")

    out = df.copy()
    out["_source_order"] = np.arange(len(out), dtype=np.int64)
    out["refYear"] = _num(out["refYear"]).astype("Int64")
    out["cmdCode"] = _normalize_cmd_code(out["cmdCode"])
    out["primaryValue"] = _num(out["primaryValue"])
    for col in ["netWgt", "qty", "qtyUnitCode", "reporterCode", "partnerCode"]:
        if col in out.columns:
            out[col] = _num(out[col])
    out["reporterISO"] = out["reporterISO"].astype("string").str.strip()
    out["partnerISO"] = out["partnerISO"].astype("string").str.strip()
    out["side"] = _normalize_flow(out)

    for flag in ["isRawPV", "isRawQty", "isRawNetWgt"]:
        if flag not in out.columns:
            out[flag] = False
        out[flag] = _to_bool_series(out[flag])
    out["_all_raw"] = out["isRawPV"] & out["isRawQty"] & out["isRawNetWgt"]

    valid = (
        out["refYear"].notna()
        & out["cmdCode"].notna()
        & out["reporterISO"].notna()
        & out["partnerISO"].notna()
        & out["side"].isin(["Export", "Import"])
        & out["primaryValue"].gt(0)
        & ~out["reporterISO"].isin(INVALID_ISO)
        & ~out["partnerISO"].isin(INVALID_ISO)
        & out["reporterISO"].ne(out["partnerISO"])
    )
    out = out.loc[valid].copy()
    is_export = out["side"].eq("Export")
    out["exporterISO"] = np.where(is_export, out["reporterISO"], out["partnerISO"])
    out["importerISO"] = np.where(is_export, out["partnerISO"], out["reporterISO"])
    return out


def _build_side_table(rows: pd.DataFrame) -> pd.DataFrame:
    """One representative row and one aggregate value per key-side."""
    if rows.empty:
        return pd.DataFrame()

    values = (
        rows.groupby(KEY + ["side"], observed=True, sort=False)
        .agg(side_value=("primaryValue", "sum"), side_has_all_raw=("_all_raw", "max"))
        .reset_index()
    )

    # Representative output row: raw-complete first, then larger value, then later row.
    sort_cols = KEY + ["side", "_all_raw", "primaryValue", "_source_order"]
    reps = rows.sort_values(sort_cols).groupby(KEY + ["side"], observed=True, sort=False).tail(1)
    return values.merge(reps, on=KEY + ["side"], how="left", suffixes=("", "_rep"))


def _build_product_pairs(side_table: pd.DataFrame) -> pd.DataFrame:
    exp = side_table.loc[side_table["side"].eq("Export"), KEY + ["side_value", "side_has_all_raw"]].rename(
        columns={"side_value": "export_value", "side_has_all_raw": "export_all_raw"}
    )
    imp = side_table.loc[side_table["side"].eq("Import"), KEY + ["side_value", "side_has_all_raw"]].rename(
        columns={"side_value": "import_value", "side_has_all_raw": "import_all_raw"}
    )
    pp = exp.merge(imp, on=KEY, how="outer")
    pp[["export_value", "import_value"]] = pp[["export_value", "import_value"]].fillna(0.0)
    pp["export_all_raw"] = pp["export_all_raw"].where(pp["export_all_raw"].notna(), False).astype(bool)
    pp["import_all_raw"] = pp["import_all_raw"].where(pp["import_all_raw"].notna(), False).astype(bool)
    return pp


def _build_country_pairs(product_pairs: pd.DataFrame) -> pd.DataFrame:
    if product_pairs.empty:
        return pd.DataFrame(columns=PAIR_KEY + ["export_value", "import_value"])
    return product_pairs.groupby(PAIR_KEY, observed=True, sort=False)[["export_value", "import_value"]].sum().reset_index()


def _add_discrepancy(country_pairs: pd.DataFrame) -> pd.DataFrame:
    df = country_pairs.copy()
    denom = df["export_value"].fillna(0.0) + df["import_value"].fillna(0.0)
    df["reporting_discrepancy"] = np.where(
        denom.gt(0), (df["export_value"].fillna(0.0) - df["import_value"].fillna(0.0)).abs() / denom, 0.0
    )
    df["exporter_nflows"] = df.groupby(["refYear", "exporterISO"], observed=True, sort=False)["importerISO"].transform("nunique").clip(lower=1)
    df["importer_nflows"] = df.groupby(["refYear", "importerISO"], observed=True, sort=False)["exporterISO"].transform("nunique").clip(lower=1)
    return df


def _sanitize_reliability(values: pd.Series) -> pd.Series:
    s = pd.to_numeric(values, errors="coerce").replace([np.inf, -np.inf], np.nan)
    finite = s[np.isfinite(s)]
    if finite.empty:
        return pd.Series(1.0, index=s.index)
    cap = finite.quantile(0.99)
    if not np.isfinite(cap) or cap <= 0:
        cap = max(float(finite.max()), 1.0)
    return s.fillna(cap).clip(lower=0.0, upper=max(float(cap), 1.0))


def _compute_reliability(country_pairs: pd.DataFrame) -> pd.DataFrame:
    ccy = _add_discrepancy(country_pairs)
    parts = []
    for year, yr in ccy.groupby("refYear", observed=True, sort=False):
        rel_input = yr.loc[(yr["export_value"].ge(MIN_TRADE_VAL)) | (yr["import_value"].ge(MIN_TRADE_VAL))]
        if rel_input.empty:
            rel_input = yr
        countries = sorted(set(rel_input["exporterISO"].dropna()) | set(rel_input["importerISO"].dropna()))
        if not countries:
            continue
        exp_mat = rel_input.pivot_table(index="exporterISO", columns="importerISO", values="reporting_discrepancy", aggfunc="mean").reindex(index=countries, columns=countries).fillna(0.0)
        imp_mat = rel_input.pivot_table(index="importerISO", columns="exporterISO", values="reporting_discrepancy", aggfunc="mean").reindex(index=countries, columns=countries).fillna(0.0)
        exp_n = rel_input.groupby("exporterISO", observed=True, sort=False)["exporter_nflows"].first().reindex(countries).fillna(1.0).replace(0, 1.0)
        imp_n = rel_input.groupby("importerISO", observed=True, sort=False)["importer_nflows"].first().reindex(countries).fillna(1.0).replace(0, 1.0)
        exp_rel = pd.Series(1.0, index=countries)
        imp_rel = pd.Series(1.0, index=countries)
        for _ in range(MAX_ITERATIONS):
            with np.errstate(divide="ignore", invalid="ignore"):
                exp_rel = 1.0 / (((imp_mat @ imp_rel) / exp_n) + EPS)
                imp_rel = 1.0 / (((exp_mat @ exp_rel) / imp_n) + EPS)
            exp_rel = _sanitize_reliability(exp_rel)
            imp_rel = _sanitize_reliability(imp_rel)
        parts.append(pd.DataFrame({
            "refYear": int(year),
            "iso": countries,
            "exporter_reliability": exp_rel.reindex(countries).to_numpy(),
            "importer_reliability": imp_rel.reindex(countries).to_numpy(),
        }))
    if not parts:
        return pd.DataFrame(columns=["refYear", "iso", "exporter_reliability", "importer_reliability"])
    return pd.concat(parts, ignore_index=True)


def _attach_country_reliability(country_pairs: pd.DataFrame, rel: pd.DataFrame) -> pd.DataFrame:
    df = _add_discrepancy(country_pairs)
    exp = rel[["refYear", "iso", "exporter_reliability"]].rename(
        columns={"iso": "exporterISO", "exporter_reliability": "exporter_reliability_score"}
    )
    imp = rel[["refYear", "iso", "importer_reliability"]].rename(
        columns={"iso": "importerISO", "importer_reliability": "importer_reliability_score"}
    )
    return df.merge(exp, on=["refYear", "exporterISO"], how="left").merge(imp, on=["refYear", "importerISO"], how="left")


def _softmax_export_weight(exp_rel: pd.Series, imp_rel: pd.Series) -> pd.Series:
    a = pd.to_numeric(exp_rel, errors="coerce").fillna(1.0).clip(-50, 50)
    b = pd.to_numeric(imp_rel, errors="coerce").fillna(1.0).clip(-50, 50)
    m = np.maximum(a, b)
    ea = np.exp(a - m)
    eb = np.exp(b - m)
    return ea / (ea + eb)


def _country_decisions(country_pairs: pd.DataFrame, rel: pd.DataFrame) -> pd.DataFrame:
    df = _attach_country_reliability(country_pairs, rel)
    if df.empty:
        df["country_side"] = pd.Series(dtype="string")
        return df

    pct_rows = []
    for year, grp in rel.groupby("refYear", observed=True, sort=False):
        pct_rows.append({
            "refYear": int(year),
            "exporter_p10": grp["exporter_reliability"].quantile(0.10),
            "exporter_p25": grp["exporter_reliability"].quantile(0.25),
            "exporter_p50": grp["exporter_reliability"].quantile(0.50),
            "exporter_p75": grp["exporter_reliability"].quantile(0.75),
            "exporter_p90": grp["exporter_reliability"].quantile(0.90),
            "importer_p10": grp["importer_reliability"].quantile(0.10),
            "importer_p25": grp["importer_reliability"].quantile(0.25),
            "importer_p50": grp["importer_reliability"].quantile(0.50),
            "importer_p75": grp["importer_reliability"].quantile(0.75),
            "importer_p90": grp["importer_reliability"].quantile(0.90),
        })
    pct = pd.DataFrame(pct_rows)
    df = df.merge(pct, on="refYear", how="left")
    df["weight"] = _softmax_export_weight(df["exporter_reliability_score"], df["importer_reliability_score"])
    df["exporter_weight"] = (df["exporter_reliability_score"] > df["exporter_p10"]).astype(np.int8)
    df["importer_weight"] = (df["importer_reliability_score"] > df["importer_p10"]).astype(np.int8)
    df["country_side"] = pd.Series(pd.NA, index=df.index, dtype="string")

    exp_eligible = df["export_value"].where(df["export_value"].ge(MIN_TRADE_VAL))
    imp_eligible = df["import_value"].where(df["import_value"].ge(MIN_TRADE_VAL))
    both = exp_eligible.notna() & imp_eligible.notna() & df["exporter_reliability_score"].notna() & df["importer_reliability_score"].notna()
    target = exp_eligible * df["weight"] + imp_eligible * (1 - df["weight"])
    exp_dist = (df["export_value"] - target).abs()
    imp_dist = (df["import_value"] - target).abs()
    df.loc[both, "country_side"] = np.where(exp_dist.loc[both] <= imp_dist.loc[both], "Export", "Import")

    base = df["country_side"].isna()
    ordered_rules = [
        ((df["exporter_reliability_score"] < df["exporter_p50"]) & (df["importer_reliability_score"] >= df["importer_p90"]), "Import"),
        ((df["exporter_reliability_score"] >= df["exporter_p90"]) & (df["importer_reliability_score"] < df["importer_p50"]), "Export"),
        ((df["exporter_reliability_score"] < df["exporter_p25"]) & (df["importer_reliability_score"] >= df["importer_p75"]), "Import"),
        ((df["exporter_reliability_score"] >= df["exporter_p75"]) & (df["importer_reliability_score"] < df["importer_p25"]), "Export"),
    ]
    for cond, side in ordered_rules:
        m = base & cond & df["country_side"].isna()
        df.loc[m, "country_side"] = side

    m = df["country_side"].isna() & df["exporter_weight"].eq(1) & df["importer_weight"].eq(1)
    df.loc[m, "country_side"] = np.where(df.loc[m, "export_value"] >= df.loc[m, "import_value"], "Export", "Import")
    m = df["country_side"].isna() & df["importer_weight"].eq(1)
    df.loc[m, "country_side"] = "Import"
    m = df["country_side"].isna() & df["exporter_weight"].eq(1)
    df.loc[m, "country_side"] = "Export"
    m = df["country_side"].isna()
    df.loc[m, "country_side"] = np.where(df.loc[m, "export_value"] <= df.loc[m, "import_value"], "Export", "Import")
    return df


def _product_decisions(product_pairs: pd.DataFrame, country_decisions: pd.DataFrame) -> pd.DataFrame:
    # Raw-complete shortcut first. Exactly one raw-complete side wins.
    df = product_pairs.merge(
        country_decisions[PAIR_KEY + ["country_side", "exporter_weight", "importer_weight"]],
        on=PAIR_KEY,
        how="left",
    )
    df["keep_side"] = pd.Series(pd.NA, index=df.index, dtype="string")
    one_raw_export = df["export_all_raw"] & ~df["import_all_raw"]
    one_raw_import = df["import_all_raw"] & ~df["export_all_raw"]
    df.loc[one_raw_export, "keep_side"] = "Export"
    df.loc[one_raw_import, "keep_side"] = "Import"

    unresolved = df["keep_side"].isna()
    trade_score = (((df["export_value"] > 0).astype(np.int8) + (df["import_value"] > 0).astype(np.int8)) > 1).astype(np.int8) + (df["export_value"] > 0).astype(np.int8) + 2 * (df["import_value"] > 0).astype(np.int8)
    reliability = (((df["exporter_weight"] > 0).astype(np.int8) + (df["importer_weight"] > 0).astype(np.int8)) > 1).astype(np.int8) + (df["exporter_weight"] > 0).astype(np.int8) + 2 * (df["importer_weight"] > 0).astype(np.int8)

    # Harvard product rule translated to side retention.
    m = unresolved & (trade_score == 4) & (reliability == 4)
    df.loc[m, "keep_side"] = df.loc[m, "country_side"]
    m = unresolved & (trade_score == 2)
    df.loc[m, "keep_side"] = "Import"
    m = unresolved & (trade_score == 1)
    df.loc[m, "keep_side"] = "Export"
    m = unresolved & (trade_score == 4) & (reliability == 2)
    df.loc[m, "keep_side"] = "Import"
    m = unresolved & (trade_score == 4) & (reliability == 1)
    df.loc[m, "keep_side"] = "Export"
    m = unresolved & (trade_score == 4) & (reliability == 0)
    df.loc[m, "keep_side"] = np.where(df.loc[m, "export_value"] >= df.loc[m, "import_value"], "Export", "Import")
    m = df["keep_side"].isna()
    df.loc[m, "keep_side"] = np.where(df.loc[m, "export_value"] >= df.loc[m, "import_value"], "Export", "Import")
    return df[KEY + ["keep_side"]]


def reconcile_dataframe(df: pd.DataFrame) -> pd.DataFrame:
    rows = _prepare_rows(df)
    if rows.empty:
        return pd.DataFrame(columns=OUTPUT_COLUMNS)
    side_table = _build_side_table(rows)
    product_pairs = _build_product_pairs(side_table)
    country_pairs = _build_country_pairs(product_pairs)
    rel = _compute_reliability(country_pairs)
    country = _country_decisions(country_pairs, rel)
    decisions = _product_decisions(product_pairs, country)

    selected = decisions.rename(columns={"keep_side": "side"}).merge(side_table, on=KEY + ["side"], how="left")
    for col in OUTPUT_COLUMNS:
        if col not in selected.columns:
            selected[col] = pd.NA

    missing_abbr = selected["qtyUnitAbbr"].isna() & selected["qtyUnitCode"].notna()
    if missing_abbr.any():
        code_to_abbr = selected.loc[missing_abbr, "qtyUnitCode"].map(_QTY_UNIT_MAP)
        selected.loc[missing_abbr, "qtyUnitAbbr"] = code_to_abbr

    return selected[OUTPUT_COLUMNS].copy()


def reconcile_file(input_file: Path, output_file: Path, encoding: str = "utf-8-sig") -> dict:
    start = time.perf_counter()
    _progress(f"读取: {input_file.name}")
    df = pd.read_csv(
        input_file,
        low_memory=False,
        dtype={"cmdCode": "string"},
        usecols=lambda c: c in READ_COLUMNS,
    )
    _progress(f"  读取 {len(df)} 行, 开始校准...")
    out = reconcile_dataframe(df)
    output_file.parent.mkdir(parents=True, exist_ok=True)
    tmp = output_file.with_suffix(output_file.suffix + ".tmp")
    out.to_csv(tmp, index=False, encoding=encoding)
    os.replace(tmp, output_file)
    elapsed = round(time.perf_counter() - start, 3)
    _progress(f"  完成: {input_file.name} → {output_file.name} "
              f"(输入 {len(df)} 行 → 输出 {len(out)} 行, {elapsed}s)")
    return {"file": input_file.name, "input_rows": len(df), "output_rows": len(out), "seconds": elapsed}


def _discover_csvs(input_path: Path) -> list[Path]:
    if input_path.is_file():
        return [input_path]
    files = sorted(p for p in input_path.glob("*.csv") if not p.name.startswith(".") and not p.name.startswith("._"))
    if not files:
        raise FileNotFoundError(f"no csv files found under {input_path}")
    return files


def _default_output_name(input_file: Path) -> str:
    stem = input_file.stem
    if stem.endswith("_clean_reflow_cleaned_to_H6"):
        stem = stem[: -len("_clean_reflow_cleaned_to_H6")]
    elif stem.endswith("_clean_reflow_cleaned"):
        stem = stem[: -len("_clean_reflow_cleaned")]
    return f"{stem}_bilateral_reconciled.csv"


def run(input_path: Path, output_dir: Path, workers: int = 1) -> list[dict]:
    files = _discover_csvs(input_path)
    _progress(f"发现 {len(files)} 个 CSV 文件")
    output_dir.mkdir(parents=True, exist_ok=True)
    jobs = [(f, output_dir / _default_output_name(f)) for f in files]
    if workers <= 1 or len(jobs) == 1:
        _progress(f"单进程处理 {len(jobs)} 个文件...")
        results = []
        for idx, (inp, out) in enumerate(jobs, 1):
            _progress(f"[{idx}/{len(jobs)}] 处理: {inp.name}")
            results.append(reconcile_file(inp, out))
        return results
    _progress(f"多进程处理 {len(jobs)} 个文件 (workers={workers})...")
    results = []
    with ProcessPoolExecutor(max_workers=workers) as ex:
        futures = {ex.submit(reconcile_file, inp, out): inp.name for inp, out in jobs}
        done_count = 0
        for fut in as_completed(futures):
            done_count += 1
            _progress(f"[{done_count}/{len(jobs)}] 完成: {futures[fut]}")
            results.append(fut.result())
    return results


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Harvard Core 双边贸易镜像校准 — 仅保留双边镜像对中最优的一方记录",
    )
    parser.add_argument(
        "--input", default=str(DEFAULT_INPUT_DIR),
        help=f"HS6 CSV 文件或目录路径 (默认: {DEFAULT_INPUT_DIR})",
    )
    parser.add_argument(
        "-o", "--output", default=str(DEFAULT_OUTPUT_DIR),
        help=f"输出目录路径 (默认: {DEFAULT_OUTPUT_DIR})",
    )
    parser.add_argument(
        "--workers", type=int, default=4,
        help="并行进程数 (默认: 4)",
    )
    args = parser.parse_args()

    input_path = Path(args.input)
    output_dir = Path(args.output)
    workers = args.workers

    t_start = time.perf_counter()
    _progress("=" * 60)
    _progress("Harvard Core 双边贸易去重校准 — 启动")
    _progress(f"  输入: {input_path}")
    _progress(f"  输出: {output_dir}")
    _progress(f"  并行进程: {workers}")
    _progress("=" * 60)

    results = run(input_path, output_dir, workers)
    total_in = sum(r["input_rows"] for r in results)
    total_out = sum(r["output_rows"] for r in results)
    total_sec = sum(r["seconds"] for r in results)
    wall_sec = time.perf_counter() - t_start

    _progress("=" * 60)
    _progress(f"全部完成! 总耗时 {wall_sec:.1f}s ({wall_sec/60:.1f}min)")
    _progress(f"  处理文件: {len(results)}")
    _progress(f"  输入行数: {total_in:,}")
    _progress(f"  输出行数: {total_out:,}")
    if total_in:
        _progress(f"  压缩率:   {total_out/total_in*100:.1f}%")
    _progress("=" * 60)


if __name__ == "__main__":
    main()
