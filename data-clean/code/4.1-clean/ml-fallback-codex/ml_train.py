#!/usr/bin/env python3
"""Training pipeline for ML fallback."""

from __future__ import annotations

import argparse
import json
import logging
import os
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Callable, Dict, Iterable, List, Tuple

import joblib
import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.feature_selection import mutual_info_regression
from sklearn.impute import SimpleImputer
from sklearn.metrics import mean_absolute_error, mean_squared_error, median_absolute_error, r2_score
from sklearn.multioutput import MultiOutputRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OrdinalEncoder
from tqdm import tqdm

from ml_config import (
    ARTIFACT_FILENAMES,
    BACKBONE_FEATURES,
    CANDIDATE_FEATURES,
    DEFAULT_FEATURE_SET_NAME,
    DEFAULT_MODEL_DIR,
    DEFAULT_REPORT_DIR,
    DEFAULT_SUV_FILE,
    MULTIOUTPUT_ARTIFACT_FILENAME,
    SMALL_SAMPLE_ABLATION_THRESHOLD,
    TARGET_COLUMNS,
)
from ml_feature_builder import BASE_REQUIRED_COLUMNS, build_feature_frame, load_dataset


LOGGER = logging.getLogger("ml_train")
StatusCallback = Callable[[str, str | None, dict | None], None]


def _progress_disabled() -> bool:
    return os.environ.get("ML_FALLBACK_QUIET") == "1"


class TqdmLoggingHandler(logging.Handler):
    """Keep logging compatible with tqdm."""

    def emit(self, record: logging.LogRecord) -> None:
        tqdm.write(self.format(record))


def setup_logging() -> None:
    if _progress_disabled():
        LOGGER.handlers.clear()
        LOGGER.propagate = False
        LOGGER.disabled = True
        return
    if LOGGER.handlers:
        return
    handler = TqdmLoggingHandler()
    handler.setFormatter(logging.Formatter("%(asctime)s [%(name)s] %(message)s", "%H:%M:%S"))
    LOGGER.addHandler(handler)
    LOGGER.setLevel(logging.INFO)


def _existing_features(df: pd.DataFrame, features: Iterable[str]) -> List[str]:
    return [feature for feature in features if feature in df.columns]


def _infer_column_types(df: pd.DataFrame, features: List[str]) -> Tuple[List[str], List[str]]:
    cat_cols = [col for col in features if df[col].dtype.name in ("object", "string", "category")]
    num_cols = [col for col in features if col not in cat_cols]
    return num_cols, cat_cols


def _build_model(df: pd.DataFrame, features: List[str]) -> Pipeline:
    num_cols, cat_cols = _infer_column_types(df, features)
    transformers = []
    if num_cols:
        transformers.append(("num", SimpleImputer(strategy="median"), num_cols))
    if cat_cols:
        cat_pipeline = Pipeline(
            steps=[
                ("imputer", SimpleImputer(strategy="most_frequent")),
                ("encoder", OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=-1)),
            ]
        )
        transformers.append(("cat", cat_pipeline, cat_cols))
    preprocessor = ColumnTransformer(transformers=transformers, remainder="drop")
    model = HistGradientBoostingRegressor(
        early_stopping=True,
        learning_rate=0.05,
        max_depth=8,
        max_iter=300,
        min_samples_leaf=50,
        n_iter_no_change=15,
        random_state=42,
        validation_fraction=0.1,
    )
    return Pipeline(steps=[("prep", preprocessor), ("model", model)])


def _base_hist_gradient_boosting(random_state: int = 42) -> HistGradientBoostingRegressor:
    return HistGradientBoostingRegressor(
        early_stopping=True,
        learning_rate=0.05,
        max_depth=8,
        max_iter=300,
        min_samples_leaf=50,
        n_iter_no_change=15,
        random_state=random_state,
        validation_fraction=0.1,
    )


def _build_multioutput_model(df: pd.DataFrame, features: List[str]) -> Pipeline:
    num_cols, cat_cols = _infer_column_types(df, features)
    transformers = []
    if num_cols:
        transformers.append(("num", SimpleImputer(strategy="median"), num_cols))
    if cat_cols:
        cat_pipeline = Pipeline(
            steps=[
                ("imputer", SimpleImputer(strategy="most_frequent")),
                ("encoder", OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=-1)),
            ]
        )
        transformers.append(("cat", cat_pipeline, cat_cols))
    preprocessor = ColumnTransformer(transformers=transformers, remainder="drop")
    model = MultiOutputRegressor(_base_hist_gradient_boosting())
    return Pipeline(steps=[("prep", preprocessor), ("model", model)])


def _split_train_valid(df: pd.DataFrame) -> Tuple[pd.DataFrame, pd.DataFrame]:
    years = sorted(df["refYear"].dropna().unique().tolist())
    if len(years) >= 2:
        valid_year = years[-1]
        train_df = df[df["refYear"] < valid_year].copy()
        valid_df = df[df["refYear"] == valid_year].copy()
        if len(train_df) >= 100 and len(valid_df) >= 50:
            return train_df, valid_df
    shuffled = df.sample(frac=1.0, random_state=42)
    split_idx = int(len(shuffled) * 0.8)
    return shuffled.iloc[:split_idx].copy(), shuffled.iloc[split_idx:].copy()


def _metrics(y_true: np.ndarray, y_pred: np.ndarray) -> Dict[str, float]:
    return {
        "rmse": float(np.sqrt(mean_squared_error(y_true, y_pred))),
        "mae": float(mean_absolute_error(y_true, y_pred)),
        "median_ae": float(median_absolute_error(y_true, y_pred)),
        "r2": float(r2_score(y_true, y_pred)),
    }


def _small_value_mae(y_true: pd.Series, y_pred: np.ndarray) -> float:
    threshold = y_true.quantile(0.25)
    mask = y_true <= threshold
    if mask.sum() == 0:
        return float("nan")
    return float(mean_absolute_error(y_true[mask], y_pred[mask]))


def _train_mask(df: pd.DataFrame, target: str) -> pd.Series:
    return (
        (~df["excluded_flow"])
        & (df[target] > 0)
        & df["status"].astype("string").eq("normal")
        & (~df.get("deferred_bilateral_conflict", pd.Series(False, index=df.index)).fillna(False))
    )


def _multioutput_train_mask(df: pd.DataFrame) -> pd.Series:
    mask = (
        (~df["excluded_flow"])
        & df["status"].astype("string").eq("normal")
        & (~df.get("deferred_bilateral_conflict", pd.Series(False, index=df.index)).fillna(False))
    )
    for target in TARGET_COLUMNS:
        mask &= df[target] > 0
    return mask


def _log_dataset_semantics(df: pd.DataFrame) -> None:
    deferred = int(df.get("deferred_bilateral_conflict", pd.Series(False, index=df.index)).sum())
    unresolved = int(df["status"].astype("string").eq("unresolved").sum()) if "status" in df.columns else 0
    normal = int(df["status"].astype("string").eq("normal").sum()) if "status" in df.columns else 0
    fixed = int(df["status"].astype("string").eq("fixed").sum()) if "status" in df.columns else 0
    LOGGER.info(
        "训练语义检查: normal=%s fixed=%s unresolved=%s deferred_bilateral_conflict=%s",
        normal,
        fixed,
        unresolved,
        deferred,
    )


def screen_candidate_features(df: pd.DataFrame, target: str) -> pd.DataFrame:
    base_features = _existing_features(df, BACKBONE_FEATURES[target])
    predict_mask = df["eligible_for_ml"] & (~df["excluded_flow"]) & df[f"bad_{target}"]
    train_df = df[_train_mask(df, target)].copy()
    rows = []
    y_log = np.log1p(train_df[target].astype(float))
    for feature in [*base_features, *CANDIDATE_FEATURES]:
        if feature not in df.columns:
            continue
        coverage_train = float(train_df[feature].notna().mean())
        coverage_predict = float(df.loc[predict_mask, feature].notna().mean()) if predict_mask.any() else 0.0
        value = train_df[feature]
        if value.dtype.name in ("object", "string", "category"):
            encoded = value.astype("string").fillna("MISSING").astype("category").cat.codes
            mi = float(mutual_info_regression(encoded.to_frame(), y_log, random_state=42)[0])
            score = np.nan
            score_type = "mutual_info"
        else:
            valid = value.notna() & y_log.notna()
            if valid.sum() > 5 and value[valid].nunique(dropna=True) > 1:
                score = float(spearmanr(value[valid], y_log[valid]).statistic)
            else:
                score = np.nan
            mi = float(mutual_info_regression(value.fillna(value.median()).to_frame(), y_log, random_state=42)[0])
            score_type = "spearman"
        rows.append(
            {
                "target": target,
                "feature": feature,
                "coverage_train": coverage_train,
                "coverage_predict": coverage_predict,
                "score_type": score_type,
                "score": score,
                "mutual_info": mi,
            }
        )
    return pd.DataFrame(rows).sort_values(["coverage_predict", "mutual_info"], ascending=False)


def run_ablation(df: pd.DataFrame, target: str, status_callback: StatusCallback | None = None) -> pd.DataFrame:
    train_df = df[_train_mask(df, target)].copy()
    train_df = train_df.dropna(subset=["refYear"])
    train_df, valid_df = _split_train_valid(train_df)
    base = _existing_features(df, BACKBONE_FEATURES[target])
    experiments = {
        "backbone": base,
        "backbone_plus_altQty": base + _existing_features(df, ["altQty"]),
        "backbone_plus_altQty_altQtyUnitCode": base + _existing_features(df, ["altQty", "altQtyUnitCode"]),
        "backbone_plus_grossWgt": base + _existing_features(df, ["grossWgt"]),
        "backbone_plus_altQty_grossWgt": base + _existing_features(df, ["altQty", "grossWgt"]),
        "backbone_plus_all_candidates": base + _existing_features(df, list(CANDIDATE_FEATURES)),
    }
    rows = []
    experiment_items = list(experiments.items())
    for idx, (name, features) in enumerate(
        tqdm(
            experiment_items,
            desc=f"消融 {target}",
            unit="组",
            disable=_progress_disabled(),
        ),
        start=1,
    ):
        if status_callback:
            status_callback(f"消融实验 {idx}/{len(experiment_items)}: {name}", target, None)
        features = list(dict.fromkeys(features))
        model = _build_model(train_df, features)
        y_train = np.log1p(train_df[target].astype(float))
        model.fit(train_df[features], y_train)
        pred = np.expm1(model.predict(valid_df[features]))
        metrics = _metrics(valid_df[target].values, pred)
        metrics["small_value_mae"] = _small_value_mae(valid_df[target], pred)
        rows.append({"target": target, "experiment": name, "features": features, **metrics})
    return pd.DataFrame(rows).sort_values(["mae", "rmse"])


def _default_feature_candidates(df: pd.DataFrame, target: str) -> List[str]:
    return list(dict.fromkeys(BACKBONE_FEATURES[target] + list(CANDIDATE_FEATURES)))


def _multioutput_feature_candidates(df: pd.DataFrame) -> List[str]:
    features: list[str] = []
    for target in TARGET_COLUMNS:
        features.extend(BACKBONE_FEATURES[target])
    features.extend(CANDIDATE_FEATURES)
    return _existing_features(df, [feature for feature in dict.fromkeys(features) if feature not in TARGET_COLUMNS])


def _small_sample_feature_plan(df: pd.DataFrame, target: str) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    train_df = df[_train_mask(df, target)].copy()
    features = _existing_features(df, _default_feature_candidates(df, target))
    screen_df = pd.DataFrame(
        [
            {
                "target": target,
                "feature": feature,
                "coverage_train": float(train_df[feature].notna().mean()),
                "coverage_predict": float("nan"),
                "score_type": "skipped_small_sample",
                "score": np.nan,
                "mutual_info": np.nan,
            }
            for feature in features
        ]
    )
    ablation_df = pd.DataFrame(
        [
            {
                "target": target,
                "experiment": DEFAULT_FEATURE_SET_NAME,
                "features": features,
                "rmse": np.nan,
                "mae": np.nan,
                "median_ae": np.nan,
                "r2": np.nan,
                "small_value_mae": np.nan,
                "note": f"skipped_ablation_train_rows_lt_{SMALL_SAMPLE_ABLATION_THRESHOLD}",
            }
        ]
    )
    return train_df, screen_df, ablation_df


@dataclass
class TrainResult:
    target: str
    artifact_path: Path
    metrics: Dict[str, float]
    feature_count: int


def train_single_target(
    df: pd.DataFrame,
    target: str,
    output_dir: Path,
    report_dir: Path,
    status_callback: StatusCallback | None = None,
) -> TrainResult:
    LOGGER.info("开始训练 %s 模型", target)
    if status_callback:
        status_callback("准备训练样本", target, None)
    train_df = df[_train_mask(df, target)].copy()
    if len(train_df) < SMALL_SAMPLE_ABLATION_THRESHOLD:
        if status_callback:
            status_callback("小样本，跳过特征筛选和消融", target, {"train_rows": int(len(train_df))})
        _, screen_df, ablation_df = _small_sample_feature_plan(df, target)
        features = _existing_features(df, _default_feature_candidates(df, target))
        best_metrics = {}
        LOGGER.info(
            "目标 %s 训练样本=%s，小于阈值 %s，跳过特征筛选与消融，使用默认特征集",
            target,
            len(train_df),
            SMALL_SAMPLE_ABLATION_THRESHOLD,
        )
    else:
        if status_callback:
            status_callback("特征筛选", target, {"train_rows": int(len(train_df))})
        screen_df = screen_candidate_features(df, target)
        ablation_df = run_ablation(df, target, status_callback=status_callback)
        best_row = ablation_df.iloc[0].to_dict()
        features = best_row["features"]
        best_metrics = {
            k: float(v)
            for k, v in best_row.items()
            if k in {"rmse", "mae", "median_ae", "r2", "small_value_mae"}
        }

    if status_callback:
        status_callback("最终训练", target, {"feature_count": len(features), "train_rows": int(len(train_df))})
    model = _build_model(train_df, features)
    y_train = np.log1p(train_df[target].astype(float))
    model.fit(train_df[features], y_train)

    artifact = {
        "target": target,
        "features": features,
        "model": model,
        "metrics": best_metrics,
        "screening": screen_df.to_dict(orient="records"),
        "ablation": ablation_df.to_dict(orient="records"),
        "trained_at": datetime.now().isoformat(timespec="seconds"),
        "train_rows": int(len(train_df)),
        "feature_version": "v1_backbone_plus_candidates",
        "model_name": "HistGradientBoostingRegressor(log1p target)",
    }

    output_dir.mkdir(parents=True, exist_ok=True)
    report_dir.mkdir(parents=True, exist_ok=True)
    artifact_path = output_dir / ARTIFACT_FILENAMES[target]
    if status_callback:
        status_callback("写出模型", target, {"artifact": str(artifact_path)})
    joblib.dump(artifact, artifact_path)
    screen_df.to_csv(report_dir / f"{target}_feature_screening.csv", index=False, encoding="utf-8-sig")
    ablation_df.to_csv(report_dir / f"{target}_ablation_report.csv", index=False, encoding="utf-8-sig")
    if status_callback:
        status_callback("目标完成", target, {"artifact": str(artifact_path)})
    LOGGER.info("完成训练 %s, 样本=%s, 特征=%s", target, len(train_df), len(features))
    return TrainResult(
        target=target,
        artifact_path=artifact_path,
        metrics=artifact["metrics"],
        feature_count=len(features),
    )


def train_multioutput_model(
    df: pd.DataFrame,
    output_dir: Path,
    report_dir: Path,
    status_callback: StatusCallback | None = None,
) -> TrainResult:
    LOGGER.info("开始训练多输出模型")
    if status_callback:
        status_callback("准备多输出训练样本", None, None)
    train_df = df[_multioutput_train_mask(df)].copy()
    if len(train_df) < 50:
        raise ValueError(f"多输出模型可训练完整样本不足: {len(train_df)}")

    features = _multioutput_feature_candidates(df)
    if status_callback:
        status_callback("划分验证集", None, {"train_rows": int(len(train_df)), "feature_count": len(features)})
    fit_df, valid_df = _split_train_valid(train_df)
    if status_callback:
        status_callback("验证训练", None, {"fit_rows": int(len(fit_df)), "valid_rows": int(len(valid_df))})
    model = _build_multioutput_model(fit_df, features)
    y_train = np.log1p(fit_df[list(TARGET_COLUMNS)].astype(float))
    model.fit(fit_df[features], y_train)

    pred = np.expm1(model.predict(valid_df[features]))
    metrics = {}
    metric_rows = []
    for idx, target in enumerate(TARGET_COLUMNS):
        if status_callback:
            status_callback("计算验证指标", target, None)
        target_metrics = _metrics(valid_df[target].values, pred[:, idx])
        target_metrics["small_value_mae"] = _small_value_mae(valid_df[target], pred[:, idx])
        metrics[target] = target_metrics
        metric_rows.append({"target": target, **target_metrics})

    if status_callback:
        status_callback("最终训练多输出模型", None, {"train_rows": int(len(train_df)), "feature_count": len(features)})
    final_model = _build_multioutput_model(train_df, features)
    final_y = np.log1p(train_df[list(TARGET_COLUMNS)].astype(float))
    final_model.fit(train_df[features], final_y)

    artifact = {
        "target": "multioutput",
        "targets": list(TARGET_COLUMNS),
        "features": features,
        "model": final_model,
        "metrics": metrics,
        "trained_at": datetime.now().isoformat(timespec="seconds"),
        "train_rows": int(len(train_df)),
        "feature_version": "v1_multioutput_shared_features_no_target_leakage",
        "model_name": "MultiOutputRegressor(HistGradientBoostingRegressor log1p targets)",
    }

    output_dir.mkdir(parents=True, exist_ok=True)
    report_dir.mkdir(parents=True, exist_ok=True)
    artifact_path = output_dir / MULTIOUTPUT_ARTIFACT_FILENAME
    if status_callback:
        status_callback("写出多输出模型", None, {"artifact": str(artifact_path)})
    joblib.dump(artifact, artifact_path)
    pd.DataFrame(metric_rows).to_csv(report_dir / "multioutput_validation_report.csv", index=False, encoding="utf-8-sig")
    pd.DataFrame({"feature": features}).to_csv(report_dir / "multioutput_features.csv", index=False, encoding="utf-8-sig")
    LOGGER.info("完成多输出训练, 样本=%s, 特征=%s", len(train_df), len(features))
    if status_callback:
        status_callback("多输出模型完成", None, {"artifact": str(artifact_path)})
    return TrainResult(
        target="multioutput",
        artifact_path=artifact_path,
        metrics={target: metrics[target] for target in TARGET_COLUMNS},
        feature_count=len(features),
    )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Train ML fallback models.")
    parser.add_argument("--input", required=True, help="Cleaned CSV file or directory.")
    parser.add_argument("--suv-file", default=str(DEFAULT_SUV_FILE))
    parser.add_argument("--output-dir", default=str(DEFAULT_MODEL_DIR))
    parser.add_argument("--report-dir", default=str(DEFAULT_REPORT_DIR))
    parser.add_argument("--targets", nargs="+", default=list(TARGET_COLUMNS), choices=list(TARGET_COLUMNS))
    return parser.parse_args()


def main() -> None:
    setup_logging()
    args = parse_args()
    
    print("=" * 60)
    print("ML 训练阶段")
    print("=" * 60)
    
    print("📊 加载数据...")
    raw_df = load_dataset(args.input, usecols=BASE_REQUIRED_COLUMNS)
    print("✅ 数据加载完成")
    
    print("🔧 构建特征...")
    feature_df = build_feature_frame(raw_df, args.suv_file)
    print("✅ 特征构建完成")
    
    _log_dataset_semantics(feature_df)
    
    print(f"\n🎯 开始训练 {len(args.targets)} 个目标模型...")
    results = []
    for i, target in enumerate(args.targets, 1):
        print(f"\n--- 模型 {i}/{len(args.targets)}: {target} ---")
        results.append(
            train_single_target(
                feature_df,
                target=target,
                output_dir=Path(args.output_dir),
                report_dir=Path(args.report_dir),
            )
        )
    
    print("\n" + "=" * 60)
    print("✅ 训练完成！")
    print("=" * 60)
    
    summary = [
        {
            "target": result.target,
            "artifact_path": str(result.artifact_path),
            "feature_count": result.feature_count,
            **result.metrics,
        }
        for result in results
    ]
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
