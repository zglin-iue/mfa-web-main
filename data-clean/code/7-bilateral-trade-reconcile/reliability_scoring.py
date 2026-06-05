#!/usr/bin/env python3
"""
Reliability scoring and mirror reconciliation adapted from Harvard Growth Lab.

The implementation follows the local Harvard mirroring code's core ideas:
- discrepancy = abs(exporter report - importer report) / total reported value
- iterative country reliability scores over the bilateral trade network
- reliability-weighted exporter/importer value reconciliation

It intentionally avoids the original full pipeline dependencies on FRED/WDI/IMF
and parquet intermediate directories.
"""

from __future__ import annotations

import sys

import numpy as np
import pandas as pd


def _progress(msg: str) -> None:
    print(f"[reliability] {msg}", file=sys.stderr, flush=True)


EPSILON = 1e-12
MAX_ITERATIONS = 25
MIN_TRADE_VALUE_FOR_RELIABILITY = 1_000.0
PERCENTILES = [0.10, 0.25, 0.50, 0.75, 0.90]


def _safe_sigmoid(value: pd.Series) -> pd.Series:
    clipped = value.clip(lower=-50, upper=50)
    return 1.0 / (1.0 + np.exp(-clipped))


def add_country_pair_discrepancy(country_pairs: pd.DataFrame) -> pd.DataFrame:
    df = country_pairs.copy()
    for col in ["export_value", "import_value"]:
        df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0.0)
        df.loc[df[col] < 0, col] = np.nan

    denom = df["export_value"].fillna(0.0) + df["import_value"].fillna(0.0)
    diff = (df["export_value"].fillna(0.0) - df["import_value"].fillna(0.0)).abs()
    df["reporting_discrepancy"] = np.where(denom > 0, diff / denom, 0.0)
    df["has_export_report"] = df["export_value"].fillna(0.0) > 0
    df["has_import_report"] = df["import_value"].fillna(0.0) > 0
    return df


def _normalize_reliability(series: pd.Series) -> pd.Series:
    series = pd.to_numeric(series, errors="coerce").replace([np.inf, -np.inf], np.nan)
    if series.notna().sum() == 0:
        return pd.Series(1.0, index=series.index)
    series = series.fillna(series.median())
    lo = series.quantile(0.01)
    hi = series.quantile(0.99)
    if pd.notna(lo) and pd.notna(hi) and hi > lo:
        series = series.clip(lo, hi)
    median = series.median()
    if median and pd.notna(median) and median > 0:
        series = series / median
    return series.fillna(1.0)


def compute_reliability_scores_for_year(country_pairs: pd.DataFrame, year: int) -> pd.DataFrame:
    """
    Compute exporter/importer reliability for one year.

    The iterative structure mirrors Harvard's TradeDataReconciler. Perfectly
    consistent networks can produce zero denominators; EPSILON and normalization
    keep the score usable for downstream weighting without changing the ranking
    intent.
    """
    df = add_country_pair_discrepancy(country_pairs)
    df = df[df["refYear"].eq(year)].copy()
    if df.empty:
        return pd.DataFrame(
            columns=[
                "refYear",
                "iso",
                "exporter_nflows",
                "importer_nflows",
                "exporter_discrepancy_avg",
                "importer_discrepancy_avg",
                "exporter_reliability",
                "importer_reliability",
                "acc_final",
            ]
        )

    active = (df["export_value"].fillna(0.0) >= MIN_TRADE_VALUE_FOR_RELIABILITY) | (
        df["import_value"].fillna(0.0) >= MIN_TRADE_VALUE_FOR_RELIABILITY
    )
    rel_df = df.loc[active].copy()
    if rel_df.empty:
        rel_df = df.copy()

    countries = sorted(set(rel_df["exporterISO"].dropna()) | set(rel_df["importerISO"].dropna()))
    if not countries:
        return pd.DataFrame()

    exporter_matrix = (
        rel_df.pivot_table(
            index="exporterISO",
            columns="importerISO",
            values="reporting_discrepancy",
            aggfunc="mean",
        )
        .reindex(index=countries, columns=countries)
        .fillna(0.0)
    )
    importer_matrix = (
        rel_df.pivot_table(
            index="importerISO",
            columns="exporterISO",
            values="reporting_discrepancy",
            aggfunc="mean",
        )
        .reindex(index=countries, columns=countries)
        .fillna(0.0)
    )

    flow_mask = (rel_df["export_value"].fillna(0.0) > 0) | (rel_df["import_value"].fillna(0.0) > 0)
    exporter_nflows = (
        rel_df.loc[flow_mask].groupby("exporterISO", observed=True).size().reindex(countries).fillna(0.0)
    )
    importer_nflows = (
        rel_df.loc[flow_mask].groupby("importerISO", observed=True).size().reindex(countries).fillna(0.0)
    )
    exporter_nflows = exporter_nflows.mask(exporter_nflows <= 0, 1.0)
    importer_nflows = importer_nflows.mask(importer_nflows <= 0, 1.0)

    exporter_rel = pd.Series(1.0, index=countries, dtype="float64")
    importer_rel = pd.Series(1.0, index=countries, dtype="float64")

    for _ in range(MAX_ITERATIONS):
        exporter_den = (importer_matrix @ importer_rel) / exporter_nflows
        importer_den = (exporter_matrix @ exporter_rel) / importer_nflows
        exporter_rel = 1.0 / (exporter_den + EPSILON)
        importer_rel = 1.0 / (importer_den + EPSILON)
        exporter_rel = _normalize_reliability(exporter_rel)
        importer_rel = _normalize_reliability(importer_rel)

    exporter_disc = exporter_matrix.sum(axis=1) / max(len(countries), 1)
    importer_disc = importer_matrix.sum(axis=1) / max(len(countries), 1)
    result = pd.DataFrame(
        {
            "refYear": year,
            "iso": countries,
            "exporter_nflows": exporter_nflows.reindex(countries).to_numpy(),
            "importer_nflows": importer_nflows.reindex(countries).to_numpy(),
            "exporter_discrepancy_avg": exporter_disc.reindex(countries).to_numpy(),
            "importer_discrepancy_avg": importer_disc.reindex(countries).to_numpy(),
            "exporter_reliability": exporter_rel.reindex(countries).to_numpy(),
            "importer_reliability": importer_rel.reindex(countries).to_numpy(),
        }
    )
    result["acc_final"] = (result["exporter_reliability"] + result["importer_reliability"]) / 2.0
    return result


def compute_reliability_scores(country_pairs: pd.DataFrame) -> pd.DataFrame:
    years = sorted(pd.to_numeric(country_pairs["refYear"], errors="coerce").dropna().astype(int).unique())
    _progress(f"计算国家可靠分, 共 {len(years)} 个年份: {years[0]}–{years[-1]}")
    parts = []
    for idx, year in enumerate(years, 1):
        _progress(f"[{idx}/{len(years)}] 计算 {year} 年...")
        part = compute_reliability_scores_for_year(country_pairs, year)
        if not part.empty:
            parts.append(part)
    parts = [part for part in parts if not part.empty]
    if not parts:
        return pd.DataFrame()
    result = pd.concat(parts, ignore_index=True)
    _progress(f"可靠分计算完成: {len(result)} 条记录, {result['iso'].nunique()} 个国家")
    return result


def _year_percentiles(reliability: pd.DataFrame) -> pd.DataFrame:
    if reliability.empty:
        return pd.DataFrame()
    rows = []
    for year, grp in reliability.groupby("refYear", observed=True):
        row = {"refYear": year}
        for role in ["exporter", "importer"]:
            col = f"{role}_reliability"
            for pct in PERCENTILES:
                row[f"{role}_p{int(pct * 100)}"] = grp[col].quantile(pct)
        rows.append(row)
    return pd.DataFrame(rows)


def attach_reliability(product_pairs: pd.DataFrame, reliability: pd.DataFrame) -> pd.DataFrame:
    df = product_pairs.copy()
    exp_rel = reliability[
        ["refYear", "iso", "exporter_reliability", "importer_reliability"]
    ].rename(
        columns={
            "iso": "exporterISO",
            "exporter_reliability": "exporter_reliability_score",
            "importer_reliability": "acc_imp_for_exporter",
        }
    )
    imp_rel = reliability[
        ["refYear", "iso", "exporter_reliability", "importer_reliability"]
    ].rename(
        columns={
            "iso": "importerISO",
            "exporter_reliability": "acc_exp_for_importer",
            "importer_reliability": "importer_reliability_score",
        }
    )
    df = df.merge(exp_rel, on=["refYear", "exporterISO"], how="left")
    df = df.merge(imp_rel, on=["refYear", "importerISO"], how="left")
    return df


def reconcile_product_values(product_pairs: pd.DataFrame, reliability: pd.DataFrame) -> pd.DataFrame:
    """
    Apply Harvard-style reliability-weighted reconciliation to product pairs.
    """
    df = attach_reliability(product_pairs, reliability)
    percentiles = _year_percentiles(reliability)
    df = df.merge(percentiles, on="refYear", how="left")

    for col in ["value_exporter", "value_importer"]:
        df[col] = pd.to_numeric(df[col], errors="coerce")
        df.loc[df[col] < 0, col] = np.nan

    df["has_exporter_value"] = df["value_exporter"].fillna(0.0) > 0
    df["has_importer_value"] = df["value_importer"].fillna(0.0) > 0
    df["discrepancy_ratio"] = np.where(
        (df["value_exporter"].fillna(0.0) + df["value_importer"].fillna(0.0)) > 0,
        (df["value_exporter"].fillna(0.0) - df["value_importer"].fillna(0.0)).abs()
        / (df["value_exporter"].fillna(0.0) + df["value_importer"].fillna(0.0)),
        np.nan,
    )

    df["weight_exporter"] = _safe_sigmoid(
        df["exporter_reliability_score"].fillna(1.0)
        - df["importer_reliability_score"].fillna(1.0)
    )
    df["weight_importer"] = 1.0 - df["weight_exporter"]

    df["exporter_reliable"] = (
        df["exporter_reliability_score"].notna()
        & (df["exporter_reliability_score"] > df["exporter_p10"])
    )
    df["importer_reliable"] = (
        df["importer_reliability_score"].notna()
        & (df["importer_reliability_score"] > df["importer_p10"])
    )

    df["value_final"] = np.nan
    df["method"] = ""

    both = df["has_exporter_value"] & df["has_importer_value"]
    df.loc[both, "value_final"] = (
        df.loc[both, "value_exporter"] * df.loc[both, "weight_exporter"]
        + df.loc[both, "value_importer"] * df.loc[both, "weight_importer"]
    )
    df.loc[both, "method"] = "reliability_weighted_average"

    only_exporter = df["has_exporter_value"] & ~df["has_importer_value"]
    only_importer = ~df["has_exporter_value"] & df["has_importer_value"]

    export_reliable = only_exporter & df["exporter_reliable"]
    import_reliable = only_importer & df["importer_reliable"]
    df.loc[export_reliable, "value_final"] = df.loc[export_reliable, "value_exporter"]
    df.loc[export_reliable, "method"] = "single_exporter_reliable"
    df.loc[import_reliable, "value_final"] = df.loc[import_reliable, "value_importer"]
    df.loc[import_reliable, "method"] = "single_importer_reliable"

    export_low = only_exporter & df["value_final"].isna()
    import_low = only_importer & df["value_final"].isna()
    df.loc[export_low, "value_final"] = df.loc[export_low, "value_exporter"]
    df.loc[export_low, "method"] = "single_exporter_low_confidence"
    df.loc[import_low, "value_final"] = df.loc[import_low, "value_importer"]
    df.loc[import_low, "method"] = "single_importer_low_confidence"

    missing = ~df["has_exporter_value"] & ~df["has_importer_value"]
    df.loc[missing, "method"] = "unresolved_no_reported_value"

    both_low = ~(df["exporter_reliable"] | df["importer_reliable"])
    high_discrepancy_both_reported = both & (df["discrepancy_ratio"].fillna(0.0) > 0.90)
    df["manual_review_required"] = (
        missing
        | df["method"].isin(["single_exporter_low_confidence", "single_importer_low_confidence"])
        | (both & both_low)
        | high_discrepancy_both_reported
    )

    return df
