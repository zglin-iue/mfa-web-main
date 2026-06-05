#!/usr/bin/env python3
"""ML fallback configuration."""

from __future__ import annotations

from pathlib import Path


BASE_DIR = Path(__file__).resolve().parent
DEFAULT_MODEL_DIR = BASE_DIR / "model"
DEFAULT_REPORT_DIR = BASE_DIR / "reports"
DEFAULT_SUV_FILE = Path(
    "/Volumes/SANMSUNGT5/CAS Trade Data Analysis Project/code/get-suv/suv-map/"
    "suv_summary.csv"
)

TARGET_COLUMNS = ("primaryValue", "qty", "netWgt")
CANDIDATE_FEATURES = ("altQty", "altQtyUnitCode", "grossWgt")
DEFAULT_FEATURE_SET_NAME = "backbone_plus_all_candidates"
SMALL_SAMPLE_ABLATION_THRESHOLD = 2000
EXCLUDED_V1_FEATURES = (
    "classificationCode",
    "customsCode",
    "motCode",
    "isAggregate",
    "isReported",
    "cifvalue",
    "fobvalue",
)

BACKBONE_FEATURES = {
    "primaryValue": [
        "cmdCode",
        "flowCode",
        "refYear",
        "reporterCode",
        "partnerCode",
        "qtyUnitCode",
        "qty",
        "netWgt",
        "mirrorPV",
        "mirrorQty",
        "mirrorNetWgt",
        "suv_current_unit",
        "SUV_kg",
        "uvMin",
        "uvMax",
        "isUniModalDistribution",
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
    ],
    "qty": [
        "cmdCode",
        "flowCode",
        "refYear",
        "reporterCode",
        "partnerCode",
        "qtyUnitCode",
        "primaryValue",
        "netWgt",
        "mirrorQty",
        "mirrorPV",
        "mirrorNetWgt",
        "suv_current_unit",
        "SUV_kg",
        "uvMin",
        "uvMax",
        "isUniModalDistribution",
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
    ],
    "netWgt": [
        "cmdCode",
        "flowCode",
        "refYear",
        "reporterCode",
        "partnerCode",
        "qtyUnitCode",
        "primaryValue",
        "qty",
        "mirrorNetWgt",
        "mirrorQty",
        "mirrorPV",
        "suv_current_unit",
        "SUV_kg",
        "uvMin",
        "uvMax",
        "isUniModalDistribution",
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
    ],
}

ARTIFACT_FILENAMES = {
    "primaryValue": "model_primaryValue.pkl",
    "qty": "model_qty.pkl",
    "netWgt": "model_netWgt.pkl",
}
MULTIOUTPUT_ARTIFACT_FILENAME = "model_multioutput.pkl"

ML_ACTION_LABELS = {
    "primaryValue": "actionPV",
    "qty": "actionQty",
    "netWgt": "actionNetWgt",
}

ML_CONFIDENCE_COLUMNS = {
    "primaryValue": "mlConfidencePV",
    "qty": "mlConfidenceQty",
    "netWgt": "mlConfidenceNetWgt",
}

ML_MODEL_COLUMNS = {
    "primaryValue": "mlModelPV",
    "qty": "mlModelQty",
    "netWgt": "mlModelNetWgt",
}


def ml_output_filename(filename: str) -> str:
    """将 '260600_clean.csv' 转换为 '260600_clean_ML.csv'"""
    if filename.endswith('.csv'):
        return filename[:-4] + '_ML.csv'
    return filename + '_ML.csv'
