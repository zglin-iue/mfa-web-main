#!/usr/bin/env python3
"""Unified CLI for ML fallback training and inference — parallel version."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
import time
import warnings
from concurrent.futures import FIRST_COMPLETED, ProcessPoolExecutor, wait
from pathlib import Path

import pandas as pd

from ml_config import ARTIFACT_FILENAMES, ml_output_filename


BASE_DIR = Path(__file__).resolve().parent
DEFAULT_MODEL_DIR = Path("/Volumes/SANMSUNGT5/data/output/机器学习权重")
DEFAULT_REPORT_DIR = DEFAULT_MODEL_DIR / "reports"
TARGET_COLUMNS = ("primaryValue", "qty", "netWgt")
ML_FLAG_COLUMNS = ("isMLPredictPV", "isMLPredictQty", "isMLPredictNetWgt")
STRATEGY_SINGLE = "single"
STRATEGY_MULTIOUTPUT = "multioutput"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _default_workers() -> int:
    """混合 CPU/IO 任务默认保守并发，避免多进程互相争抢磁盘与内存带宽。"""
    return max(1, min(6, os.cpu_count() - 1))


def print_location_info(model_dir: Path, report_dir: Path) -> None:
    print(f"机器学习权重存放位置: {model_dir}")
    print(f"Reports 存放位置: {report_dir}")
    print()


def _default_report_root_for(model_root: Path) -> Path:
    return model_root.parent / "reports"


def resolve_input_files(path_like: str | Path) -> list[Path]:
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


def _artifact_key(file_path: Path) -> str:
    stem = file_path.stem
    return stem.removesuffix("_clean")


def _has_complete_weights(weights_dir: Path, key: str) -> bool:
    """检查目录下是否有完整的单策略模型权重文件 (primaryValue / qty / netWgt)。"""
    dir_path = weights_dir / key
    if not dir_path.exists():
        return False
    return all((dir_path / fname).exists() for fname in ARTIFACT_FILENAMES.values())


def read_csv_with_encoding(file_path: str | Path, **kwargs) -> pd.DataFrame:
    encodings = ["utf-8", "gb18030", "gbk", "latin-1"]
    for encoding in encodings:
        try:
            return pd.read_csv(file_path, encoding=encoding, **kwargs)
        except UnicodeDecodeError:
            continue
    raise ValueError(f"无法解码文件: {file_path}，尝试了编码: {encodings}")


def training_counts(input_file: Path) -> dict[str, int]:
    needed = {"flowCode", "status", *TARGET_COLUMNS}
    df = read_csv_with_encoding(input_file, usecols=lambda col: col in needed, low_memory=False)
    return training_counts_from_df(df)


def training_counts_from_df(df: pd.DataFrame) -> dict[str, int]:
    flow = df.get("flowCode", pd.Series("", index=df.index)).astype("string")
    status = df.get("status", pd.Series("", index=df.index)).astype("string")
    base_mask = (~flow.isin(["RM", "RX"])) & status.eq("normal")
    counts = {}
    for target in TARGET_COLUMNS:
        values = pd.to_numeric(df.get(target, pd.Series(float("nan"), index=df.index)), errors="coerce")
        counts[target] = int((base_mask & (values > 0)).sum())
    return counts


def write_passthrough_output(input_file: Path, output_file: Path) -> None:
    df = read_csv_with_encoding(input_file, low_memory=False)
    for col in ML_FLAG_COLUMNS:
        df[col] = False
    output_file.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(output_file, index=False, encoding="utf-8-sig")


# ---------------------------------------------------------------------------
# Worker functions (must be top-level for pickling in ProcessPoolExecutor)
# ---------------------------------------------------------------------------

def _ensure_module_path() -> None:
    """确保子进程可以 import 同目录下的模块。"""
    pkg_dir = str(BASE_DIR)
    if pkg_dir not in sys.path:
        sys.path.insert(0, pkg_dir)


def _worker_setup() -> None:
    _ensure_module_path()
    os.environ["ML_FALLBACK_QUIET"] = "1"
    warnings.filterwarnings("ignore", category=FutureWarning)


def _print_parallel_status(
    mode_label: str,
    completed: int,
    total: int,
    running: int,
    queued: int,
    failed: int,
    key: str | None = None,
    state: str | None = None,
) -> None:
    prefix = f"[{mode_label}]"
    counters = f"完成 {completed}/{total} | 运行中 {running} | 排队 {queued} | 失败 {failed}"
    if key and state:
        print(f"{prefix} {state}: {key} | {counters}")
    elif state:
        print(f"{prefix} {state} | {counters}")
    else:
        print(f"{prefix} {counters}")


def _write_task_status(
    status_file: str | None,
    *,
    phase: str,
    step: str,
    target: str | None = None,
    extra: dict | None = None,
) -> None:
    if not status_file:
        return
    path = Path(status_file)
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {"phase": phase, "step": step, "target": target or "", "updated_at": int(time.time())}
    if extra:
        payload.update(extra)
    path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")


def _running_task_state_summaries(futures: dict) -> tuple[list[tuple[str, int]], list[tuple[str, str]]]:
    stage_counts: dict[str, int] = {}
    samples: list[tuple[str, str]] = []
    for task in futures.values():
        status_file = task.get("status_file")
        if not status_file:
            continue
        path = Path(status_file)
        if not path.exists():
            stage = "未上报"
        else:
            try:
                payload = json.loads(path.read_text(encoding="utf-8"))
            except Exception:
                stage = "状态读取失败"
            else:
                phase = payload.get("phase", "")
                step = payload.get("step", "")
                target = payload.get("target", "")
                stage = " / ".join(part for part in [phase, step, target] if part)
        stage_counts[stage] = stage_counts.get(stage, 0) + 1
        if len(samples) < 3:
            samples.append((task["key"], stage))

    ordered_counts = sorted(stage_counts.items(), key=lambda item: (-item[1], item[0]))
    return ordered_counts, samples


def _print_running_task_states(mode_label: str, futures: dict) -> None:
    stage_counts, samples = _running_task_state_summaries(futures)
    if stage_counts:
        print(f"[{mode_label}] 当前阶段:")
        for stage, count in stage_counts:
            print(f"  - {count} 个任务: {stage}")
    if samples:
        print(f"[{mode_label}] 运行样例:")
        for key, stage in samples:
            print(f"  - {key}: {stage}")


def _run_parallel_tasks(mode_label: str, tasks: list[dict], workers: int, worker_fn) -> int:
    total = len(tasks)
    if total == 0:
        _print_parallel_status(mode_label, completed=0, total=0, running=0, queued=0, failed=0)
        return 0

    failed = 0
    completed = 0
    task_iter = iter(tasks)
    futures: dict = {}

    with ProcessPoolExecutor(max_workers=workers) as pool:
        for _ in range(min(workers, total)):
            task = next(task_iter)
            future = pool.submit(worker_fn, task)
            futures[future] = task
            _print_parallel_status(
                mode_label,
                completed=0,
                total=total,
                running=len(futures),
                queued=max(0, total - len(futures)),
                failed=0,
                key=task["key"],
                state="启动",
            )

        print(f"[{mode_label}] 首批任务已全部启动")

        while futures:
            done, _ = wait(futures.keys(), timeout=30, return_when=FIRST_COMPLETED)
            if not done:
                queued = max(0, total - completed - len(futures))
                print(f"[{mode_label}] {completed}/{total} 完成，{len(futures)} 个运行中，{queued} 个排队，{failed} 个失败")
                _print_running_task_states(mode_label, futures)
                continue

            future = done.pop()
            task_info = futures.pop(future)
            key = task_info["key"]
            result_key, code, msg = future.result()
            completed += 1
            if code != 0:
                failed += 1
            print(msg)

            try:
                task = next(task_iter)
            except StopIteration:
                task = None

            if task is not None:
                new_future = pool.submit(worker_fn, task)
                futures[new_future] = task
                _print_parallel_status(
                    mode_label,
                    completed=completed,
                    total=total,
                    running=len(futures),
                    queued=max(0, total - completed - len(futures)),
                    failed=failed,
                    key=task["key"],
                    state="启动",
                )
            else:
                _print_parallel_status(
                    mode_label,
                    completed=completed,
                    total=total,
                    running=len(futures),
                    queued=0,
                    failed=failed,
                    key=result_key or key,
                    state="完成",
                )

    return failed


def _worker_train_one(task: dict) -> tuple[str, int, str]:
    """在子进程中训练单个 cmdCode 文件。返回 (key, return_code, message)。"""
    _worker_setup()
    import ml_train
    ml_train.setup_logging()

    key = task["key"]
    train_file = task["train_file"]
    model_dir = task["model_dir"]
    report_dir = task["report_dir"]
    suv_file = task.get("suv_file")
    targets = task.get("targets")

    try:
        raw_df = ml_train.load_dataset(str(train_file), usecols=ml_train.BASE_REQUIRED_COLUMNS)
        counts = training_counts_from_df(raw_df)
        if not all(count > 0 for count in counts.values()):
            return (key, 0, f"⏭️ {key} 跳过训练，可训练样本不足: {counts}")
        feature_df = ml_train.build_feature_frame(raw_df, suv_file or str(ml_train.DEFAULT_SUV_FILE))

        targets_to_train = targets or list(TARGET_COLUMNS)
        for target in targets_to_train:
            ml_train.train_single_target(feature_df, target, Path(model_dir), Path(report_dir))

        return (key, 0, f"✅ {key} 训练完成")
    except Exception as exc:
        return (key, 1, f"❌ {key} 训练失败: {exc}")


def _remove_file_if_exists(file_path: str | None) -> None:
    if not file_path:
        return
    path = Path(file_path)
    if path.exists():
        path.unlink()


def _remove_task_status(status_file: str | None) -> None:
    _remove_file_if_exists(status_file)


def _worker_train_stage_one(task: dict) -> tuple[str, int, str]:
    """train-and-apply 的训练阶段：训练模型，并在可复用时缓存 prepared data。"""
    _worker_setup()
    import joblib
    import ml_predict
    import ml_train

    ml_train.setup_logging()

    key = task["key"]
    train_file = task["train_file"]
    apply_file = task["apply_file"]
    model_dir = task["model_dir"]
    report_dir = task["report_dir"]
    suv_file = task.get("suv_file")
    targets = task.get("targets")
    cache_file = task.get("cache_file")
    success_marker = task.get("success_marker")
    status_file = task.get("status_file")
    strategy = task.get("strategy", STRATEGY_SINGLE)

    try:
        _write_task_status(status_file, phase="训练", step="读取输入")
        shared_file = Path(train_file).resolve() == Path(apply_file).resolve()
        full_apply_df = None
        if shared_file and cache_file:
            full_apply_df = ml_predict.read_csv_with_encoding(apply_file, low_memory=False)
            raw_df = full_apply_df[[col for col in ml_train.BASE_REQUIRED_COLUMNS if col in full_apply_df.columns]].copy()
        else:
            raw_df = ml_train.load_dataset(str(train_file), usecols=ml_train.BASE_REQUIRED_COLUMNS)

        _write_task_status(status_file, phase="训练", step="检查样本")
        counts = training_counts_from_df(raw_df)
        if not all(count > 0 for count in counts.values()):
            _remove_file_if_exists(cache_file)
            _remove_file_if_exists(success_marker)
            _write_task_status(status_file, phase="训练", step="样本不足", extra={"counts": counts})
            return (key, 0, f"⏭️ {key} 跳过训练，可训练样本不足: {counts}")

        _write_task_status(status_file, phase="训练", step="构建特征")
        feature_df = ml_train.build_feature_frame(raw_df, suv_file or str(ml_train.DEFAULT_SUV_FILE))
        if shared_file and full_apply_df is not None and cache_file:
            _write_task_status(status_file, phase="训练", step="缓存复用数据")
            cache_path = Path(cache_file)
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            joblib.dump({"full_df": full_apply_df, "feature_df": feature_df}, cache_path)

        if strategy == STRATEGY_MULTIOUTPUT:
            def update_multioutput_status(step: str, target: str | None = None, extra: dict | None = None) -> None:
                _write_task_status(status_file, phase="训练", step=step, target=target, extra=extra)

            ml_train.train_multioutput_model(
                feature_df,
                Path(model_dir),
                Path(report_dir),
                status_callback=update_multioutput_status,
            )
        else:
            targets_to_train = targets or list(TARGET_COLUMNS)
            for target in targets_to_train:
                def update_single_status(step: str, target_name: str | None = None, extra: dict | None = None, *, _target=target) -> None:
                    _write_task_status(status_file, phase="训练", step=step, target=target_name or _target, extra=extra)

                ml_train.train_single_target(
                    feature_df,
                    target,
                    Path(model_dir),
                    Path(report_dir),
                    status_callback=update_single_status,
                )

        if success_marker:
            marker_path = Path(success_marker)
            marker_path.parent.mkdir(parents=True, exist_ok=True)
            marker_path.write_text("ok", encoding="utf-8")
        _write_task_status(status_file, phase="训练", step="完成，等待预测")
        return (key, 0, f"✅ {key} 训练完成")
    except Exception as exc:
        _remove_file_if_exists(cache_file)
        _remove_file_if_exists(success_marker)
        _write_task_status(status_file, phase="训练", step="失败", extra={"error": str(exc)})
        return (key, 1, f"❌ {key} 训练失败: {exc}")


def _worker_apply_one(task: dict) -> tuple[str, int, str]:
    """在子进程中预测单个 cmdCode 文件。返回 (key, return_code, message)。"""
    _worker_setup()
    import ml_predict

    key = task["key"]
    input_file = task["input_file"]
    output_file = task["output_file"]
    model_dir = task["model_dir"]
    suv_file = task.get("suv_file")

    try:
        models = ml_predict.load_models(model_dir)
        summary = ml_predict.process_single_file(
            Path(input_file), Path(output_file), models, suv_file or str(ml_predict.DEFAULT_SUV_FILE)
        )
        return (key, 0, f"✅ {key} 预测完成, 结果: {summary}")
    except Exception as exc:
        return (key, 1, f"❌ {key} 预测失败: {exc}")


def _worker_apply_stage_two(task: dict) -> tuple[str, int, str]:
    """train-and-apply 的预测阶段：优先复用训练阶段缓存的 prepared data。"""
    _worker_setup()
    import joblib
    import ml_predict

    key = task["key"]
    input_file = task["input_file"]
    output_file = task["output_file"]
    model_dir = task["model_dir"]
    suv_file = task.get("suv_file")
    cache_file = task.get("cache_file")
    success_marker = task.get("success_marker")
    status_file = task.get("status_file")
    strategy = task.get("strategy", STRATEGY_SINGLE)

    try:
        _write_task_status(status_file, phase="预测", step="加载模型")
        model_payload = (
            ml_predict.load_multioutput_model(model_dir)
            if strategy == STRATEGY_MULTIOUTPUT
            else ml_predict.load_models(model_dir)
        )
        cache_path = Path(cache_file) if cache_file else None
        if cache_path and cache_path.exists():
            _write_task_status(status_file, phase="预测", step="复用缓存特征")
            payload = joblib.load(cache_path)
            if strategy == STRATEGY_MULTIOUTPUT:
                summary = ml_predict.process_dataframe_multioutput(
                    payload["full_df"],
                    Path(output_file),
                    model_payload,
                    suv_file or str(ml_predict.DEFAULT_SUV_FILE),
                    Path(input_file).name,
                    feature_df=payload["feature_df"],
                )
            else:
                summary = ml_predict.process_dataframe(
                    payload["full_df"],
                    Path(output_file),
                    model_payload,
                    suv_file or str(ml_predict.DEFAULT_SUV_FILE),
                    Path(input_file).name,
                    feature_df=payload["feature_df"],
                )
            cache_path.unlink(missing_ok=True)
        else:
            _write_task_status(status_file, phase="预测", step="重建特征并写出")
            if strategy == STRATEGY_MULTIOUTPUT:
                summary = ml_predict.process_single_file_multioutput(
                    Path(input_file), Path(output_file), model_payload, suv_file or str(ml_predict.DEFAULT_SUV_FILE)
                )
            else:
                summary = ml_predict.process_single_file(
                    Path(input_file), Path(output_file), model_payload, suv_file or str(ml_predict.DEFAULT_SUV_FILE)
                )

        _remove_file_if_exists(success_marker)
        _write_task_status(status_file, phase="预测", step="完成")
        _remove_task_status(status_file)
        return (key, 0, f"✅ {key} 预测完成, 结果: {summary}")
    except Exception as exc:
        _remove_file_if_exists(cache_file)
        _remove_file_if_exists(success_marker)
        _write_task_status(status_file, phase="预测", step="失败", extra={"error": str(exc)})
        return (key, 1, f"❌ {key} 预测失败: {exc}")


def _worker_train_and_apply_one(task: dict) -> tuple[str, int, str]:
    """兼容旧逻辑：在子进程中训练+预测单个 cmdCode 文件。返回 (key, return_code, message)。"""
    _worker_setup()
    import ml_train
    import ml_predict
    ml_train.setup_logging()

    key = task["key"]
    train_file = task["train_file"]
    apply_file = task["apply_file"]
    output_file = task["output_file"]
    model_dir = task["model_dir"]
    report_dir = task["report_dir"]
    suv_file = task.get("suv_file")
    targets = task.get("targets")

    try:
        shared_file = Path(train_file).resolve() == Path(apply_file).resolve()
        full_apply_df = None
        if shared_file:
            full_apply_df = ml_predict.read_csv_with_encoding(apply_file, low_memory=False)
            raw_df = full_apply_df[[col for col in ml_train.BASE_REQUIRED_COLUMNS if col in full_apply_df.columns]].copy()
        else:
            raw_df = ml_train.load_dataset(str(train_file), usecols=ml_train.BASE_REQUIRED_COLUMNS)

        # --- 训练 ---
        counts = training_counts_from_df(raw_df)
        if not all(count > 0 for count in counts.values()):
            write_passthrough_output(Path(apply_file), Path(output_file))
            return (key, 0, f"⏭️ {key} 跳过训练并直接透传输出，可训练样本不足: {counts}")
        feature_df = ml_train.build_feature_frame(raw_df, suv_file or str(ml_train.DEFAULT_SUV_FILE))

        targets_to_train = targets or list(TARGET_COLUMNS)
        for target in targets_to_train:
            ml_train.train_single_target(feature_df, target, Path(model_dir), Path(report_dir))

        # --- 预测 ---
        models = ml_predict.load_models(model_dir)
        if shared_file and full_apply_df is not None:
            summary = ml_predict.process_dataframe(
                full_apply_df,
                Path(output_file),
                models,
                suv_file or str(ml_predict.DEFAULT_SUV_FILE),
                Path(apply_file).name,
                feature_df=feature_df,
            )
        else:
            summary = ml_predict.process_single_file(
                Path(apply_file), Path(output_file), models, suv_file or str(ml_predict.DEFAULT_SUV_FILE)
            )
        return (key, 0, f"✅ {key} 训练+预测完成, 结果: {summary}")
    except Exception as exc:
        return (key, 1, f"❌ {key} 训练+预测失败: {exc}")


# ---------------------------------------------------------------------------
# Parallel folder processors
# ---------------------------------------------------------------------------

def train_folder_isolated(args: argparse.Namespace) -> int:
    train_files = resolve_input_files(args.input)
    model_root = Path(args.output_dir) if args.output_dir else DEFAULT_MODEL_DIR / "by_cmdCode"
    report_root = Path(args.report_dir) if args.report_dir else _default_report_root_for(model_root)
    workers = args.workers or _default_workers()

    model_root.mkdir(parents=True, exist_ok=True)
    report_root.mkdir(parents=True, exist_ok=True)

    print("=" * 60)
    print("ML 隔离训练模式 (并行)")
    print("=" * 60)
    print_location_info(model_root, report_root)
    print(f"共 {len(train_files)} 个文件，使用 {workers} 个工作进程")

    tasks = []
    for train_file in train_files:
        key = _artifact_key(train_file)
        model_dir = model_root / key
        report_dir = report_root / key
        tasks.append({
            "key": key,
            "train_file": str(train_file),
            "model_dir": str(model_dir),
            "report_dir": str(report_dir),
            "suv_file": args.suv_file,
            "targets": args.targets,
        })

    print(f"已入队任务: {len(tasks)}")

    failed = _run_parallel_tasks("训练", tasks, workers, _worker_train_one)

    print("\n" + "=" * 60)
    if failed:
        print(f"⚠️ 隔离训练完成，{failed} 个任务失败")
    else:
        print("✅ 隔离训练完成")
    print("=" * 60)
    return 1 if failed else 0


def apply_folder_isolated(args: argparse.Namespace) -> int:
    input_files = resolve_input_files(args.input)
    output_dir = Path(args.output)
    model_root = Path(args.model_dir) if args.model_dir else DEFAULT_MODEL_DIR / "by_cmdCode"
    workers = args.workers or _default_workers()

    output_dir.mkdir(parents=True, exist_ok=True)

    print("=" * 60)
    print("ML 隔离预测模式 (并行)")
    print("=" * 60)
    print_location_info(model_root, DEFAULT_REPORT_DIR)
    print(f"共 {len(input_files)} 个文件，使用 {workers} 个工作进程")

    tasks = []
    skipped = 0
    for input_file in input_files:
        key = _artifact_key(input_file)
        model_dir = model_root / key
        output_file = output_dir / ml_output_filename(input_file.name)
        if not model_dir.exists():
            print(f"WARNING: 缺少 {key} 的模型目录，输出未预测版本: {model_dir}", file=sys.stderr)
            write_passthrough_output(input_file, output_file)
            skipped += 1
            continue
        tasks.append({
            "key": key,
            "input_file": str(input_file),
            "output_file": str(output_file),
            "model_dir": str(model_dir),
            "suv_file": args.suv_file,
        })

    print(f"有效任务: {len(tasks)}，跳过: {skipped}")

    failed = _run_parallel_tasks("预测", tasks, workers, _worker_apply_one)

    print("\n" + "=" * 60)
    if failed:
        print(f"⚠️ 隔离预测完成，{failed} 个任务失败")
    else:
        print("✅ 隔离预测完成")
    print("=" * 60)
    return 1 if failed else 0


def train_and_apply_folder_isolated(args: argparse.Namespace) -> int:
    train_files = resolve_input_files(args.train_input)
    apply_dir = Path(args.apply_input)
    output_dir = Path(args.output)

    # 标准化输出路径：默认 <output>/model/<cmdCode>/ 和 <output>/reports/<cmdCode>/
    model_root = Path(args.model_dir) if args.model_dir else output_dir / "model"
    report_root = Path(args.report_dir) if args.report_dir else output_dir / "reports"

    workers = args.workers or _default_workers()

    output_dir.mkdir(parents=True, exist_ok=True)
    model_root.mkdir(parents=True, exist_ok=True)
    report_root.mkdir(parents=True, exist_ok=True)

    print("=" * 60)
    print("ML 隔离批处理模式 (并行)")
    print("=" * 60)
    print_location_info(model_root, report_root)
    print(f"共 {len(train_files)} 个文件，使用 {workers} 个工作进程")
    print(f"训练策略: {args.strategy}")

    # 检查已有权重目录
    existing_weights_dir = args.existing_weights_dir
    if existing_weights_dir:
        existing_path = Path(existing_weights_dir)
        if not existing_path.exists():
            print(f"⚠️ 指定的权重目录不存在: {existing_path}，将全部重新训练")
            existing_weights_dir = None
        else:
            print(f"🔍 已指定已有权重目录: {existing_path}")
    else:
        try:
            user_input = input(
                "\n请输入已有训练权重的目录（如无可直接回车跳过）\n"
                "提示：输入到 <cmdCode> 的父一级，例如 /Volumes/.../model\n"
                "代码将查找 <你输入的目录>/260600/model_primaryValue.pkl: "
            ).strip()
            if user_input:
                user_path = Path(user_input)
                if user_path.exists():
                    existing_weights_dir = str(user_path)
                    print(f"🔍 使用已有权重目录: {user_path}")
                else:
                    print(f"⚠️ 目录不存在: {user_path}，将全部重新训练")
        except (EOFError, KeyboardInterrupt):
            pass

    apply_files = {file_path.name: file_path for file_path in resolve_input_files(apply_dir)}
    cache_root = report_root / "_prepared_cache"
    status_root = report_root / "_task_status"
    run_token = f"run_{int(time.time())}_{os.getpid()}"

    all_entries = []       # 所有条目（预测阶段使用）
    train_queue = []       # 需要实际训练的任务
    pre_trained_count = 0  # 已有权重跳过训练的任务数

    for train_file in train_files:
        apply_file = apply_files.get(train_file.name)
        if apply_file is None:
            print(f"ERROR: apply 输入目录缺少同名文件: {apply_dir / train_file.name}", file=sys.stderr)
            return 1

        key = _artifact_key(train_file)
        model_dir = model_root / key
        report_dir = report_root / key
        cache_file = cache_root / f"{key}.joblib" if train_file.resolve() == apply_file.resolve() else None
        success_marker = report_dir / f".{run_token}.ok"
        status_file = status_root / f"{key}.json"

        entry = {
            "key": key,
            "train_file": str(train_file),
            "apply_file": str(apply_file),
            "model_dir": str(model_dir),
            "report_dir": str(report_dir),
            "suv_file": args.suv_file,
            "targets": args.targets,
            "cache_file": str(cache_file) if cache_file else None,
            "success_marker": str(success_marker),
            "status_file": str(status_file),
            "strategy": args.strategy,
        }

        # 检查是否已有训练好的权重，有则跳过训练直接复制
        if existing_weights_dir and _has_complete_weights(Path(existing_weights_dir), key):
            print(f"🔍 {key} 发现已有权重，跳过训练")
            model_dir.mkdir(parents=True, exist_ok=True)
            src_dir = Path(existing_weights_dir) / key
            if src_dir.resolve() != model_dir.resolve():
                for fname in ARTIFACT_FILENAMES.values():
                    src_file = src_dir / fname
                    if src_file.exists():
                        shutil.copy2(src_file, model_dir / fname)
            # 创建训练成功标记，预测阶段据此判断是否可进入 ML 预测
            success_marker.parent.mkdir(parents=True, exist_ok=True)
            success_marker.write_text("ok", encoding="utf-8")
            pre_trained_count += 1
        else:
            train_queue.append(entry)

        all_entries.append(entry)

    print(f"训练阶段: {len(train_queue)} 个需要训练，{pre_trained_count} 个已有权重已跳过")

    # ---- 训练阶段（仅需训练的任务） ----
    train_failed = 0
    if train_queue:
        train_failed = _run_parallel_tasks("训练", train_queue, workers, _worker_train_stage_one)
    else:
        print("[训练] 所有任务均已有权重，无需训练")

    print(f"\n[训练+预测] 训练阶段完成，失败 {train_failed} 个任务，开始预测阶段")

    # ---- 预测阶段（所有任务） ----
    apply_tasks = []
    skipped = 0
    for entry in all_entries:
        key = entry["key"]
        apply_file = Path(entry["apply_file"])
        output_file = output_dir / ml_output_filename(apply_file.name)
        model_dir = Path(entry["model_dir"])
        success_marker = Path(entry["success_marker"])
        if not success_marker.exists():
            write_passthrough_output(apply_file, output_file)
            _remove_file_if_exists(entry.get("cache_file"))
            _remove_task_status(entry.get("status_file"))
            skipped += 1
            continue
        apply_tasks.append({
            "key": key,
            "input_file": str(apply_file),
            "output_file": str(output_file),
            "model_dir": str(model_dir),
            "suv_file": args.suv_file,
            "cache_file": entry.get("cache_file"),
            "success_marker": entry.get("success_marker"),
            "status_file": entry.get("status_file"),
            "strategy": args.strategy,
        })

    print(f"预测阶段有效任务: {len(apply_tasks)}，透传输出: {skipped}")
    apply_failed = _run_parallel_tasks("预测", apply_tasks, workers, _worker_apply_stage_two)
    failed = train_failed + apply_failed

    print("\n" + "=" * 60)
    if failed:
        print(f"⚠️ 隔离批处理完成，{failed} 个任务失败")
    else:
        print("✅ 隔离批处理完成")
    print("=" * 60)
    return 1 if failed else 0


# ---------------------------------------------------------------------------
# Single-file modes (unchanged logic, still subprocess for simplicity)
# ---------------------------------------------------------------------------

def _run(script_name: str, extra_args: list[str]) -> int:
    import subprocess
    cmd = [sys.executable, str(BASE_DIR / script_name), *extra_args]
    return subprocess.call(cmd)


def _append_common_train_options(base: list[str], args: argparse.Namespace) -> list[str]:
    if args.suv_file:
        base += ["--suv-file", args.suv_file]
    if args.targets:
        base += ["--targets", *args.targets]
    return base


def _append_common_apply_options(base: list[str], args: argparse.Namespace) -> list[str]:
    if args.suv_file:
        base += ["--suv-file", args.suv_file]
    return base


def train_and_apply_single(args: argparse.Namespace) -> int:
    model_dir = Path(args.model_dir) if args.model_dir else DEFAULT_MODEL_DIR
    report_dir = Path(args.report_dir) if args.report_dir else _default_report_root_for(model_dir)
    print_location_info(model_dir, report_dir)
    train_path = Path(args.train_input)
    apply_path = Path(args.apply_input)
    output_path = Path(args.output)
    if train_path.is_file() and apply_path.is_file():
        counts = training_counts(train_path)
        if not all(count > 0 for count in counts.values()):
            print(f"WARNING: 跳过训练 {train_path.name}，可训练样本不足: {counts}", file=sys.stderr)
            write_passthrough_output(apply_path, output_path)
            return 0

    train_args = ["--input", args.train_input]
    if args.model_dir:
        train_args += ["--output-dir", args.model_dir]
    if args.report_dir:
        train_args += ["--report-dir", args.report_dir]
    train_code = _run("ml_train.py", _append_common_train_options(train_args, args))
    if train_code != 0:
        return train_code

    apply_args = ["--input", args.apply_input, "--output", args.output]
    if args.model_dir:
        apply_args += ["--model-dir", args.model_dir]
    return _run("ml_predict.py", _append_common_apply_options(apply_args, args))


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="ML fallback pipeline entrypoint (parallel version).")
    subparsers = parser.add_subparsers(dest="command", required=True)

    train = subparsers.add_parser("train", help="Train models.")
    train.add_argument("--input", required=True)
    train.add_argument("--suv-file")
    train.add_argument("--output-dir")
    train.add_argument("--report-dir")
    train.add_argument("--targets", nargs="+")
    train.add_argument("--workers", type=int, default=0, help="并行工作进程数 (默认=CPU核数-1)")

    apply = subparsers.add_parser("apply", help="Apply trained models.")
    apply.add_argument("--input", required=True)
    apply.add_argument("--model-dir")
    apply.add_argument("--suv-file")
    apply.add_argument("--output", required=True)
    apply.add_argument("--workers", type=int, default=0, help="并行工作进程数 (默认=CPU核数-1)")

    both = subparsers.add_parser("train-and-apply", help="Train then apply.")
    both.add_argument("--train-input", required=True)
    both.add_argument("--apply-input", required=True)
    both.add_argument("--output", required=True)
    both.add_argument("--suv-file")
    both.add_argument("--model-dir")
    both.add_argument("--report-dir")
    both.add_argument("--targets", nargs="+")
    both.add_argument("--workers", type=int, default=0, help="并行工作进程数 (默认=CPU核数-1)")
    both.add_argument(
        "--existing-weights-dir",
        help="已有训练权重根目录（其下应包含 <cmdCode>/ 子目录及 .pkl 模型文件），"
        "匹配成功则跳过该 cmdCode 的训练，直接复制权重并进入预测阶段",
    )
    both.add_argument(
        "--strategy",
        choices=[STRATEGY_SINGLE, STRATEGY_MULTIOUTPUT],
        default=STRATEGY_SINGLE,
        help="训练/预测策略: single=三个独立模型, multioutput=一个多输出模型",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    if args.command == "train":
        model_dir = Path(args.output_dir) if args.output_dir else DEFAULT_MODEL_DIR
        report_dir = Path(args.report_dir) if args.report_dir else _default_report_root_for(model_dir)
        print_location_info(model_dir, report_dir)
        if Path(args.input).is_dir():
            return train_folder_isolated(args)
        counts = training_counts(Path(args.input))
        if not all(count > 0 for count in counts.values()):
            print(f"WARNING: 跳过训练 {Path(args.input).name}，可训练样本不足: {counts}", file=sys.stderr)
            return 0
        extra = ["--input", args.input]
        if args.suv_file:
            extra += ["--suv-file", args.suv_file]
        if args.output_dir:
            extra += ["--output-dir", args.output_dir]
        if args.report_dir:
            extra += ["--report-dir", args.report_dir]
        if args.targets:
            extra += ["--targets", *args.targets]
        return _run("ml_train.py", extra)

    if args.command == "apply":
        model_dir = Path(args.model_dir) if args.model_dir else DEFAULT_MODEL_DIR
        print_location_info(model_dir, DEFAULT_REPORT_DIR)
        if Path(args.input).is_dir():
            return apply_folder_isolated(args)
        extra = ["--input", args.input, "--output", args.output]
        if args.model_dir:
            extra += ["--model-dir", args.model_dir]
        if args.suv_file:
            extra += ["--suv-file", args.suv_file]
        return _run("ml_predict.py", extra)

    if args.command == "train-and-apply":
        model_dir = Path(args.model_dir) if args.model_dir else DEFAULT_MODEL_DIR
        report_dir = Path(args.report_dir) if args.report_dir else _default_report_root_for(model_dir)
        print_location_info(model_dir, report_dir)
        train_path = Path(args.train_input)
        apply_path = Path(args.apply_input)
        if train_path.is_dir() and apply_path.is_dir():
            return train_and_apply_folder_isolated(args)
        if args.strategy == STRATEGY_MULTIOUTPUT:
            print("ERROR: --strategy multioutput 当前仅支持目录模式 train-and-apply", file=sys.stderr)
            return 1
        return train_and_apply_single(args)

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
