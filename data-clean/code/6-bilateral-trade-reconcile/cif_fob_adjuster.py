"""
CIF/FOB adjustment — import-side CIF → FOB-equivalent via τ (trade cost rate).

τ = predicted ln(CIF/FOB) estimated via gravity model:
    ln(CIF/FOB) ~ lndist + contig | exporter + importer FE

Processing logic mirrors Harvard Growth Lab's CIF_calculations.py:
    1. Build CIF/FOB matrix from aggregated country-pair data
    2. Merge with CEPII geographic distance data
    3. Winsorize and filter extreme trade ratios
    4. High-dimensional fixed-effects regression → τ
    5. Apply τ: value_importer_adjusted = value_importer × (1 - τ)

Input CSV schema constraint:
    - Export rows:  primaryValue = FOB  (exporter reports FOB)
    - Import rows:  primaryValue = CIF (importer reports CIF)
    No separate cifvalue / fobvalue columns exist in the source data.

Dependencies (optional): tau-calculator module with pyfixest, scipy.
"""

from __future__ import annotations

import logging
import sys
from pathlib import Path
from typing import Optional

import numpy as np
import pandas as pd

logger = logging.getLogger("cif_fob_adjuster")


def _progress(msg: str) -> None:
    print(f"[cif_fob] {msg}", file=sys.stderr, flush=True)

# ============================================================================
# tau-calculator import (attempt)
# ============================================================================

_TAU_CALC_DIR = Path(__file__).resolve().parent / "tau-calculator"
if str(_TAU_CALC_DIR) not in sys.path:
    sys.path.insert(0, str(_TAU_CALC_DIR))

try:
    from tau_calculator import (
        compute_dynamic_tau,
        load_cepii_distance,
        compute_reghdfe,
        standardize_romania_codes,
        modernize_romania_codes,
    )
    from tau_calculator import TAU_UPPER_LIMIT

    TAU_CALC_AVAILABLE = True
    logger.info("cif_fob_adjuster: tau-calculator loaded")
except ImportError:
    TAU_CALC_AVAILABLE = False
    logger.info("cif_fob_adjuster: tau-calculator not available, using embedded fallback")

# ============================================================================
# Constants
# ============================================================================

FALLBACK_TAU = 0.06          # global median trade cost rate
MIN_OBS_FOR_REGRESSION = 20  # minimum country pairs to attempt regression
DEFAULT_CEPII_PATH = _TAU_CALC_DIR / "data" / "static" / "dist_cepii.csv"

# HGL constants (duplicated here in case tau-calculator not loaded)
_TRADE_FLOOR = 10**6
_TRADE_VALUE_FLOOR_PERCENTILE = 0.01
_WINSORIZE_LIMITS = [0.1, 0.1]
_CIF_FOB_EQUIVALENCE_THRESHOLD = 0.05


# ============================================================================
# CIF/FOB matrix builder  (adapts tau-calculator's build_bilateral_trade_matrix)
# ============================================================================

def build_country_cif_fob_matrix(df: pd.DataFrame) -> pd.DataFrame:
    """Convert country-pair data into (exporter, importer, export_value_fob, import_value_cif).

    In our CSV format:
      - export_value  = FOB (exporter reports primaryValue as Export, i.e. FOB)
      - import_value  = CIF (importer reports primaryValue as Import, i.e. CIF)

    Only rows where BOTH sides report non-zero are kept — the regression
    requires the ratio CIF/FOB to be defined.
    """
    needed = {"refYear", "exporterISO", "importerISO", "export_value", "import_value"}
    if not needed.issubset(df.columns):
        missing = needed - set(df.columns)
        logger.error("build_country_cif_fob_matrix: missing columns %s", missing)
        return pd.DataFrame()

    pairs = df[["refYear", "exporterISO", "importerISO", "export_value", "import_value"]].copy()

    # keep only rows where both sides reported trade
    pairs["export_value"] = pd.to_numeric(pairs["export_value"], errors="coerce").fillna(0.0)
    pairs["import_value"] = pd.to_numeric(pairs["import_value"], errors="coerce").fillna(0.0)
    pairs = pairs.loc[
        (pairs["export_value"] > 0) & (pairs["import_value"] > 0)
    ].copy()

    if pairs.empty:
        return pd.DataFrame()

    # aggregate & deduplicate (input may already be at country-pair level, but be safe)
    pairs = (
        pairs.groupby(["refYear", "exporterISO", "importerISO"], observed=True)
        .agg(export_value=("export_value", "sum"), import_value=("import_value", "sum"))
        .reset_index()
    )

    pairs = pairs.rename(columns={
        "exporterISO": "exporter",
        "importerISO": "importer",
        "export_value": "export_value_fob",
        "import_value": "import_value_cif",
    })
    return pairs


# ============================================================================
# Fallback regression (used when tau-calculator import fails)
# ============================================================================

def _prepare_tau_features(df: pd.DataFrame, dist: pd.DataFrame) -> pd.DataFrame:
    """Merge distance data and compute regression features."""
    df = df.copy()
    _dist = _standardize_romania(dist.copy())
    df = df.merge(_dist, on=["exporter", "importer"], how="left")
    df = _modernize_romania(df)

    df["lndist"] = np.log(df["distwces"])
    df.loc[df["lndist"].isna() & df["dist"].notna(), "lndist"] = np.log(df["dist"])
    df["oneplust"] = df["import_value_cif"] / df["export_value_fob"].replace(0, np.nan)
    df["lnoneplust"] = np.log(df["oneplust"])
    return df


def _train_tau_coeffs(trade_df: pd.DataFrame, dist: pd.DataFrame) -> dict | None:
    """Train τ gravity model on trade data, return coefficient dict.

    Returns {c, beta_dist, beta_contig} or None if insufficient data.
    """
    df = _prepare_tau_features(trade_df, dist)
    df["tau"] = np.nan

    # filter small trade values
    compute_df = df.copy()
    exp_p1 = max(
        compute_df["export_value_fob"].quantile(_TRADE_VALUE_FLOOR_PERCENTILE),
        _TRADE_FLOOR,
    )
    imp_p1 = max(
        compute_df["import_value_cif"].quantile(_TRADE_VALUE_FLOOR_PERCENTILE),
        _TRADE_FLOOR,
    )
    compute_df = compute_df[
        ~(
            (compute_df["export_value_fob"] < exp_p1)
            & (compute_df["import_value_cif"] < imp_p1)
        )
    ]

    compute_df = compute_df[
        compute_df["lnoneplust"].notna() & ~np.isinf(compute_df["lnoneplust"])
    ]
    if len(compute_df) < MIN_OBS_FOR_REGRESSION:
        return None

    from scipy.stats.mstats import winsorize
    compute_df["lnoneplust"] = winsorize(compute_df["lnoneplust"].values, limits=_WINSORIZE_LIMITS)
    compute_df[["lnoneplust", "lndist", "contig"]] = compute_df[
        ["lnoneplust", "lndist", "contig"]
    ].fillna(0.0)

    # OLS with exporter + importer FE (via dummy encoding)
    import statsmodels.api as sm
    fe_exporter = pd.get_dummies(compute_df["exporter"], prefix="fe_exp")
    fe_importer = pd.get_dummies(compute_df["importer"], prefix="fe_imp")
    X = pd.concat([
        sm.add_constant(compute_df[["lndist", "contig"]]), fe_exporter, fe_importer
    ], axis=1)
    y = compute_df["lnoneplust"].values

    model = sm.OLS(y, X.astype(float)).fit()
    return {
        "c": float(model.params["const"]),
        "beta_dist": float(model.params["lndist"]),
        "beta_contig": float(model.params["contig"]),
    }


def _predict_tau(pairs_df: pd.DataFrame, dist: pd.DataFrame, coeffs: dict) -> pd.DataFrame:
    """Apply τ coefficients to predict τ for given country pairs."""
    df = _prepare_tau_features(pairs_df, dist)
    df["tau"] = coeffs["c"] + coeffs["beta_dist"] * df["lndist"] + coeffs["beta_contig"] * df["contig"]
    df.loc[df["tau"] < 0, "tau"] = 0.0
    df.loc[df["tau"] > 0.20, "tau"] = 0.20
    tau_mean = df["tau"].mean()
    df["tau"] = df["tau"].fillna(tau_mean)
    return df[["exporter", "importer", "tau"]].copy()


def _fallback_load_cepii(path: str | Path) -> pd.DataFrame:
    """Load CEPII distance data with robust numeric type coercion."""
    dist = pd.read_csv(path, dtype={"iso_o": str, "iso_d": str})
    dist = dist.rename(columns={"iso_o": "exporter", "iso_d": "importer"})
    for col in ["distwces", "distw", "dist", "contig"]:
        if col in dist.columns:
            dist[col] = pd.to_numeric(dist[col], errors="coerce")
    needed = {"exporter", "importer", "distwces", "dist", "contig"}
    missing = needed - set(dist.columns)
    if missing:
        raise ValueError(f"CEPII missing columns: {missing}")
    return dist[list(needed)].copy()


def _standardize_romania(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df.loc[df["exporter"] == "ROU", "exporter"] = "ROM"
    df.loc[df["importer"] == "ROU", "importer"] = "ROM"
    return df


def _modernize_romania(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    df.loc[df["exporter"] == "ROM", "exporter"] = "ROU"
    df.loc[df["importer"] == "ROM", "importer"] = "ROU"
    return df


# ============================================================================
# Public API
# ============================================================================

def _load_cepii_robust(path: str | Path) -> pd.DataFrame:
    """Load CEPII data and coerce distance columns to numeric (CSV can store them as strings)."""
    dist = pd.read_csv(path, dtype={"iso_o": str, "iso_d": str})
    dist = dist.rename(columns={"iso_o": "exporter", "iso_d": "importer"})
    # ensure numeric columns used by the regression
    for col in ["distwces", "distw", "dist", "contig"]:
        if col in dist.columns:
            dist[col] = pd.to_numeric(dist[col], errors="coerce")
    return dist


def compute_tau(
    country_pairs: pd.DataFrame,
    cepii_path: str | Path | None = None,
) -> pd.DataFrame:
    """Compute τ per (refYear, exporterISO, importerISO) using 3-year window.

    For each target year y, trains the gravity model on data from
    [y-1, y, y+1] to maximise regression sample size, then predicts τ
    for y's country pairs.  Year boundaries use whatever window is
    available (e.g. first year uses [y, y+1]).

    Parameters
    ----------
    country_pairs : pd.DataFrame
        Country-level trade pairs with columns:
        refYear, exporterISO, importerISO, export_value, import_value.
    cepii_path : str | Path | None
        Path to CEPII GeoDist CSV.  Defaults to tau-calculator/static/ dist_cepii.csv.

    Returns
    -------
    pd.DataFrame
        Columns: refYear, exporterISO, importerISO, tau
        Empty DataFrame if computation is not possible.
    """
    if country_pairs.empty:
        logger.warning("compute_tau: empty country_pairs")
        return pd.DataFrame()

    cepii_path = cepii_path or DEFAULT_CEPII_PATH
    parts: list[pd.DataFrame] = []
    years = sorted(
        pd.to_numeric(country_pairs["refYear"], errors="coerce").dropna().unique()
    )
    year_set = set(years)

    _progress(f"开始计算 τ, 共 {len(years)} 个年份: {years[0]}–{years[-1]}")

    # load CEPII data once (same for all years)
    dist = _load_cepii_robust(cepii_path)

    for idx, year in enumerate(years, 1):
        year_int = int(year)
        _progress(f"[{idx}/{len(years)}] 计算 {year_int} 年 τ...")
        year_df = country_pairs[country_pairs["refYear"] == year_int].copy()

        # training window: [y-1, y, y+1] (clipped to available years)
        window_years = sorted(
            {year_int - 1, year_int, year_int + 1} & year_set
        )
        window_df = country_pairs[country_pairs["refYear"].isin(window_years)]
        cif_fob_window = build_country_cif_fob_matrix(window_df)

        if cif_fob_window.empty:
            logger.info("Year %d: no valid CIF/FOB pairs in window %s, skipping τ",
                        year_int, window_years)
            continue

        obs_count = len(cif_fob_window)
        target_years_desc = f"{window_years}" if window_years != [year_int] else str(year_int)
        logger.info("Year %d: training τ on %d pairs from window %s",
                    year_int, obs_count, target_years_desc)

        try:
            if obs_count >= MIN_OBS_FOR_REGRESSION:
                # --- train model on window data ---
                coeffs = _train_tau_coeffs(cif_fob_window, dist)
                if coeffs is None:
                    raise ValueError("tau training returned None (insufficient obs after filtering)")

                # --- predict τ for target year pairs ---
                cif_fob_target = build_country_cif_fob_matrix(year_df)
                if cif_fob_target.empty:
                    # fallback: predict for any year_df row that has distance data
                    _part = year_df[["exporterISO", "importerISO"]].drop_duplicates().copy()
                    _part["refYear"] = year_int
                    _part["tau"] = FALLBACK_TAU
                else:
                    pred = _predict_tau(cif_fob_target, dist, coeffs)
                    _part = pred.rename(columns={
                        "exporter": "exporterISO",
                        "importer": "importerISO",
                    })
                    _part["refYear"] = year_int
            else:
                logger.warning(
                    "Year %d: only %d CIF/FOB pairs in window (< %d), using fallback τ=%.3f",
                    year_int, obs_count, MIN_OBS_FOR_REGRESSION, FALLBACK_TAU,
                )
                _part = year_df[["exporterISO", "importerISO"]].drop_duplicates().copy()
                _part["refYear"] = year_int
                _part["tau"] = FALLBACK_TAU

        except Exception as exc:
            logger.warning("Year %d τ computation failed: %s", year_int, exc)
            _part = year_df[["exporterISO", "importerISO"]].drop_duplicates().copy()
            _part["refYear"] = year_int
            _part["tau"] = FALLBACK_TAU

        if _part is not None and not _part.empty:
            parts.append(_part)

    if not parts:
        logger.warning("compute_tau: no τ could be computed for any year")
        return pd.DataFrame()

    result = pd.concat(parts, ignore_index=True)
    tau_global = result["tau"].median()
    logger.info(
        "τ computed for %d pairs across %d years (median τ=%.4f)",
        len(result), result["refYear"].nunique(), tau_global,
    )
    return result


def apply_adjustment(
    product_pairs: pd.DataFrame,
    country_pairs: pd.DataFrame,
    tau_data: pd.DataFrame,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Apply τ adjustment to import-side values (CIF → FOB-equivalent).

    Adjusts:
      - product_pairs.value_importer  →  value_importer × (1 - τ)
      - country_pairs.import_value    →  import_value × (1 - τ)

    Missing τ values for a (year, exporter, importer) are filled with the
    global median τ from tau_data.  If tau_data is empty, returns data
    unchanged.
    """
    if tau_data.empty:
        logger.info("apply_adjustment: no τ data, skipping")
        return product_pairs, country_pairs

    tau_median = tau_data["tau"].median()
    tau_for_merge = (
        tau_data[["refYear", "exporterISO", "importerISO", "tau"]]
        .drop_duplicates(subset=["refYear", "exporterISO", "importerISO"])
        .copy()
    )

    out_product = product_pairs.copy()
    out_country = country_pairs.copy()

    # --- adjust product_pairs.value_importer ---
    n_before = out_product["value_importer"].notna().sum()
    out_product = out_product.merge(tau_for_merge, on=["refYear", "exporterISO", "importerISO"], how="left")
    out_product["tau"] = out_product["tau"].fillna(tau_median)
    out_product["value_importer"] = (
        pd.to_numeric(out_product["value_importer"], errors="coerce")
        * (1.0 - out_product["tau"])
    )
    out_product = out_product.drop(columns=["tau"])
    n_after = out_product["value_importer"].notna().sum()
    logger.info("CIF adjusted product_pairs.value_importer: %d → %d non-null", n_before, n_after)

    # --- adjust country_pairs.import_value ---
    n_before = out_country["import_value"].notna().sum()
    out_country = out_country.merge(tau_for_merge, on=["refYear", "exporterISO", "importerISO"], how="left")
    out_country["tau"] = out_country["tau"].fillna(tau_median)
    out_country["import_value"] = (
        pd.to_numeric(out_country["import_value"], errors="coerce")
        * (1.0 - out_country["tau"])
    )
    out_country = out_country.drop(columns=["tau"])
    n_after = out_country["import_value"].notna().sum()
    logger.info("CIF adjusted country_pairs.import_value: %d → %d non-null", n_before, n_after)

    return out_product, out_country


def adjust_cif_fob(
    product_pairs: pd.DataFrame,
    country_pairs: pd.DataFrame,
    cepii_path: str | Path | None = None,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Convenience: compute τ then apply adjustment in one call."""
    tau_data = compute_tau(country_pairs, cepii_path)
    return apply_adjustment(product_pairs, country_pairs, tau_data)
