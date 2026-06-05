#!/usr/bin/env python3
"""Inference and write-back for ML fallback."""

from __future__ import annotations

import argparse
import json
import os
from functools import lru_cache
from pathlib import Path
from typing import Dict, List

import joblib
import numpy as np
import pandas as pd
from tqdm import tqdm

from ml_config import (
    ARTIFACT_FILENAMES,
    DEFAULT_MODEL_DIR,
    DEFAULT_SUV_FILE,
    ML_ACTION_LABELS,
    ML_CONFIDENCE_COLUMNS,
    ML_MODEL_COLUMNS,
    MULTIOUTPUT_ARTIFACT_FILENAME,
    TARGET_COLUMNS,
    ml_output_filename,
)
from ml_feature_builder import BASE_REQUIRED_COLUMNS, build_feature_frame, load_dataset, resolve_input_files


def _progress_disabled() -> bool:
    return os.environ.get("ML_FALLBACK_QUIET") == "1"


@lru_cache(maxsize=256)
def _load_models_cached(model_dir: str) -> Dict[str, dict]:
    model_path = Path(model_dir)
    models = {}
    for target in TARGET_COLUMNS:
        file_path = model_path / ARTIFACT_FILENAMES[target]
        if file_path.exists():
            models[target] = joblib.load(file_path)
    missing = [target for target in TARGET_COLUMNS if target not in models]
    if missing:
        raise FileNotFoundError(f"Missing model files for: {', '.join(missing)}")
    return models


def load_models(model_dir: str | Path) -> Dict[str, dict]:
    return _load_models_cached(str(Path(model_dir).resolve()))


@lru_cache(maxsize=256)
def _load_multioutput_model_cached(model_dir: str) -> dict:
    file_path = Path(model_dir) / MULTIOUTPUT_ARTIFACT_FILENAME
    if not file_path.exists():
        raise FileNotFoundError(f"Missing multioutput model file: {file_path}")
    return joblib.load(file_path)


def load_multioutput_model(model_dir: str | Path) -> dict:
    return _load_multioutput_model_cached(str(Path(model_dir).resolve()))


def _safe_ratio(numerator: pd.Series, denominator: pd.Series) -> pd.Series:
    return numerator.astype(float) / denominator.replace(0, np.nan).astype(float)


def _within_band(value: pd.Series, low: pd.Series, high: pd.Series, multiplier: float = 1.0) -> pd.Series:
    mask = value.notna() & low.notna() & high.notna() & (high > 0)
    out = pd.Series(True, index=value.index)
    out.loc[mask] = (value.loc[mask] >= low.loc[mask] / multiplier) & (value.loc[mask] <= high.loc[mask] * multiplier)
    return out


def audit_predictions(df: pd.DataFrame, target: str, preds: pd.Series) -> pd.DataFrame:
    audit = pd.DataFrame(index=df.index)
    audit["finite_positive"] = preds.notna() & np.isfinite(preds) & (preds > 0)

    p99_col = f"{target}_p99"
    median_col = f"{target}_median"
    upper_ref = df[p99_col].fillna(df[median_col] * 20) if p99_col in df.columns and median_col in df.columns else np.nan
    audit["range_ok"] = upper_ref.isna() | (preds <= upper_ref.clip(lower=1))

    if target == "primaryValue":
        ratio_kg = _safe_ratio(preds, df["netWgt"])
        ratio_qty = _safe_ratio(preds, df["qty"])
        audit["kg_uv_ok"] = _within_band(ratio_kg, df["uvMin"], df["uvMax"], multiplier=2.0)
        audit["qty_uv_ok"] = _within_band(ratio_qty, df["uvMin"], df["uvMax"], multiplier=2.0)
        mirror = df["mirrorPV"]
    elif target == "qty":
        ratio_unit8 = _safe_ratio(preds, df["netWgt"])
        ratio_pv = _safe_ratio(df["primaryValue"], preds)
        audit["unit8_ok"] = (df["qtyUnitCode"] != 8) | ((ratio_unit8 >= 0.5) & (ratio_unit8 <= 2.0))
        audit["pv_uv_ok"] = _within_band(ratio_pv, df["uvMin"], df["uvMax"], multiplier=2.0)
        mirror = df["mirrorQty"]
    else:
        ratio_unit8 = _safe_ratio(df["qty"], preds)
        ratio_pv = _safe_ratio(df["primaryValue"], preds)
        audit["unit8_ok"] = (df["qtyUnitCode"] != 8) | ((ratio_unit8 >= 0.5) & (ratio_unit8 <= 2.0))
        audit["pv_uv_ok"] = _within_band(ratio_pv, df["uvMin"], df["uvMax"], multiplier=2.0)
        mirror = df["mirrorNetWgt"]

    mirror_ok = pd.Series(True, index=df.index)
    valid_mirror = mirror.notna() & (mirror > 0)
    mirror_ok.loc[valid_mirror] = np.abs(np.log10(preds.loc[valid_mirror] / mirror.loc[valid_mirror])) <= 3
    audit["mirror_ok"] = mirror_ok
    audit["approved"] = audit.all(axis=1)
    audit["confidence"] = audit.mean(axis=1).round(4)
    return audit


def apply_ml_fallback(df: pd.DataFrame, models: Dict[str, dict]) -> tuple[pd.DataFrame, List[dict]]:
    df = df.copy()
    summary: List[dict] = []
    for target in tqdm(TARGET_COLUMNS, desc="ML补值", unit="字段", disable=_progress_disabled()):
        df[target] = pd.to_numeric(df[target], errors="coerce").astype(float)
        model_info = models[target]
        features = model_info["features"]
        needs_fix = df["eligible_for_ml"] & (~df["excluded_flow"]) & df[f"bad_{target}"]
        if not needs_fix.any():
            summary.append({"target": target, "requested": 0, "filled": 0, "rejected": 0})
            continue

        pred = pd.Series(np.expm1(model_info["model"].predict(df.loc[needs_fix, features])), index=df.index[needs_fix])
        audit = audit_predictions(df.loc[needs_fix], target, pred)
        approved_idx = audit.index[audit["approved"]]
        rejected = int((~audit["approved"]).sum())

        df.loc[approved_idx, target] = pred.loc[approved_idx]
        df.loc[approved_idx, ML_ACTION_LABELS[target]] = "机器学习补值"
        df.loc[approved_idx, ML_CONFIDENCE_COLUMNS[target]] = audit.loc[approved_idx, "confidence"]
        df.loc[approved_idx, ML_MODEL_COLUMNS[target]] = model_info["model_name"]
        df.loc[approved_idx, "status"] = "fixed"

        summary.append(
            {
                "target": target,
                "requested": int(needs_fix.sum()),
                "filled": int(len(approved_idx)),
                "rejected": rejected,
                "model": model_info["model_name"],
            }
        )
    return df, summary


def apply_multioutput_fallback(df: pd.DataFrame, model_info: dict) -> tuple[pd.DataFrame, List[dict]]:
    df = df.copy()
    features = model_info["features"]
    targets = model_info.get("targets", list(TARGET_COLUMNS))
    summary: List[dict] = []

    for target in TARGET_COLUMNS:
        df[target] = pd.to_numeric(df[target], errors="coerce").astype(float)

    needs_any = pd.Series(False, index=df.index)
    needs_by_target = {}
    for target in TARGET_COLUMNS:
        needs_fix = df["eligible_for_ml"] & (~df["excluded_flow"]) & df[f"bad_{target}"]
        needs_by_target[target] = needs_fix
        needs_any |= needs_fix

    if not needs_any.any():
        return df, [{"target": target, "requested": 0, "filled": 0, "rejected": 0} for target in TARGET_COLUMNS]

    pred_matrix = np.expm1(model_info["model"].predict(df.loc[needs_any, features]))
    pred_df = pd.DataFrame(pred_matrix, index=df.index[needs_any], columns=targets)

    for target in tqdm(TARGET_COLUMNS, desc="ML多输出补值", unit="字段", disable=_progress_disabled()):
        needs_fix = needs_by_target[target]
        requested_idx = df.index[needs_fix]
        if len(requested_idx) == 0:
            summary.append({"target": target, "requested": 0, "filled": 0, "rejected": 0})
            continue

        pred = pred_df.loc[requested_idx, target]
        audit = audit_predictions(df.loc[requested_idx], target, pred)
        approved_idx = audit.index[audit["approved"]]
        rejected = int((~audit["approved"]).sum())

        df.loc[approved_idx, target] = pred.loc[approved_idx]
        df.loc[approved_idx, ML_ACTION_LABELS[target]] = "机器学习补值"
        df.loc[approved_idx, ML_CONFIDENCE_COLUMNS[target]] = audit.loc[approved_idx, "confidence"]
        df.loc[approved_idx, ML_MODEL_COLUMNS[target]] = model_info["model_name"]
        df.loc[approved_idx, "status"] = "fixed"

        summary.append(
            {
                "target": target,
                "requested": int(needs_fix.sum()),
                "filled": int(len(approved_idx)),
                "rejected": rejected,
                "model": model_info["model_name"],
            }
        )
    return df, summary


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Apply ML fallback to cleaned CSV data.")
    parser.add_argument("--input", required=True, help="Cleaned CSV file or directory.")
    parser.add_argument("--model-dir", default=str(DEFAULT_MODEL_DIR))
    parser.add_argument("--suv-file", default=str(DEFAULT_SUV_FILE))
    parser.add_argument("--output", required=True, help="Output CSV path or directory.")
    return parser.parse_args()


def read_csv_with_encoding(file_path: str | Path, **kwargs) -> pd.DataFrame:
    """尝试多种编码读取 CSV"""
    encodings = ['utf-8', 'gb18030', 'gbk', 'latin-1']
    for encoding in encodings:
        try:
            return pd.read_csv(file_path, encoding=encoding, **kwargs)
        except UnicodeDecodeError:
            continue
    raise UnicodeDecodeError(f"无法解码文件: {file_path}，尝试了编码: {encodings}")


def _build_feature_frame_from_full_df(full_df: pd.DataFrame, suv_file: str) -> pd.DataFrame:
    ml_cols = [col for col in BASE_REQUIRED_COLUMNS if col in full_df.columns]
    raw_df = full_df[ml_cols].copy()
    feature_df = build_feature_frame(raw_df, suv_file)
    for col in ML_CONFIDENCE_COLUMNS.values():
        if col not in feature_df.columns:
            feature_df[col] = np.nan
    for col in ML_MODEL_COLUMNS.values():
        if col not in feature_df.columns:
            feature_df[col] = ""
    return feature_df


def process_dataframe(
    full_df: pd.DataFrame,
    output_file: Path,
    models: dict,
    suv_file: str,
    source_name: str,
    feature_df: pd.DataFrame | None = None,
) -> List[dict]:
    """处理已加载的 DataFrame 并保存结果"""
    original_columns = full_df.columns.tolist()
    prepared_feature_df = feature_df if feature_df is not None else _build_feature_frame_from_full_df(full_df, suv_file)

    scored_df, summary = apply_ml_fallback(prepared_feature_df, models)

    # Initialize isMLPredict* flags
    flag_cols = ["isMLPredictPV", "isMLPredictQty", "isMLPredictNetWgt"]
    for col in flag_cols:
        full_df[col] = False

    # Transfer ML-predicted values back and set flags
    for target, flag_col in zip(TARGET_COLUMNS, flag_cols):
        action_col = ML_ACTION_LABELS[target]
        mask = scored_df[action_col] == "机器学习补值"
        if mask.any():
            full_df.loc[mask.index[mask.values], target] = scored_df.loc[mask, target]
            full_df.loc[mask.index[mask.values], flag_col] = True

    # Output: only original columns + 3 flag columns
    output_columns = original_columns + flag_cols
    output_file.parent.mkdir(parents=True, exist_ok=True)
    full_df[output_columns].to_csv(output_file, index=False, encoding="utf-8-sig")
    
    # 为每个summary项添加文件名
    for item in summary:
        item["file"] = source_name
    return summary


def process_dataframe_multioutput(
    full_df: pd.DataFrame,
    output_file: Path,
    model_info: dict,
    suv_file: str,
    source_name: str,
    feature_df: pd.DataFrame | None = None,
) -> List[dict]:
    """处理已加载的 DataFrame，并使用多输出模型保存结果"""
    original_columns = full_df.columns.tolist()
    prepared_feature_df = feature_df if feature_df is not None else _build_feature_frame_from_full_df(full_df, suv_file)

    scored_df, summary = apply_multioutput_fallback(prepared_feature_df, model_info)

    flag_cols = ["isMLPredictPV", "isMLPredictQty", "isMLPredictNetWgt"]
    for col in flag_cols:
        full_df[col] = False

    for target, flag_col in zip(TARGET_COLUMNS, flag_cols):
        action_col = ML_ACTION_LABELS[target]
        mask = scored_df[action_col] == "机器学习补值"
        if mask.any():
            full_df.loc[mask.index[mask.values], target] = scored_df.loc[mask, target]
            full_df.loc[mask.index[mask.values], flag_col] = True

    output_columns = original_columns + flag_cols
    output_file.parent.mkdir(parents=True, exist_ok=True)
    full_df[output_columns].to_csv(output_file, index=False, encoding="utf-8-sig")

    for item in summary:
        item["file"] = source_name
    return summary


def process_single_file(input_file: Path, output_file: Path, models: dict, suv_file: str) -> List[dict]:
    """处理单个文件并保存结果"""
    full_df = read_csv_with_encoding(input_file, low_memory=False)
    return process_dataframe(full_df, output_file, models, suv_file, input_file.name)


def process_single_file_multioutput(input_file: Path, output_file: Path, model_info: dict, suv_file: str) -> List[dict]:
    """使用多输出模型处理单个文件并保存结果"""
    full_df = read_csv_with_encoding(input_file, low_memory=False)
    return process_dataframe_multioutput(full_df, output_file, model_info, suv_file, input_file.name)


def main() -> None:
    args = parse_args()
    
    print("=" * 60)
    print("ML 预测阶段")
    print("=" * 60)
    
    print("📦 加载模型...")
    models = load_models(args.model_dir)
    print("✅ 模型加载完成")
    
    input_path = Path(args.input)
    output_path = Path(args.output)
    
    all_summaries = []
    
    if input_path.is_file():
        print(f"📄 处理单个文件: {input_path.name}")
        if output_path.is_dir():
            output_file = output_path / ml_output_filename(input_path.name)
        else:
            output_file = output_path
        summary = process_single_file(input_path, output_file, models, args.suv_file)
        all_summaries.extend(summary)
    else:
        input_files = resolve_input_files(args.input)
        print(f"📂 处理文件夹，共 {len(input_files)} 个文件")
        output_path.mkdir(parents=True, exist_ok=True)
        
        for input_file in tqdm(input_files, desc="处理进度", unit="文件"):
            output_file = output_path / ml_output_filename(input_file.name)
            summary = process_single_file(input_file, output_file, models, args.suv_file)
            all_summaries.extend(summary)
    
    print("\n✅ 所有文件处理完成！")
    print("=" * 60)
    print(json.dumps(all_summaries, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
