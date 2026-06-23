#!/usr/bin/env python3
"""Final MFA imputer for residual zero/null trade values.

Supports in-place mode (--inplace), comprehensive statistics, and
parallel processing for batch jobs (1000+ files).
"""

from __future__ import annotations

import argparse
import math
import os
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

import numpy as np
import pandas as pd


TARGET_COLUMNS = ("qty", "netWgt", "primaryValue")
KEY_COLUMNS = ("cmdCode", "flowCode", "reporterCode", "partnerCode", "qtyUnitCode")
RATIO_COLUMNS = ("uv_qty", "uv_kg", "qty_per_kg")
EPS = 1e-12

_POOL_COLUMNS = {"cmdCode", "qtyUnitCode", "flowCode", "status", "qty", "netWgt", "primaryValue"}

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent.parent
DEFAULT_INPUT_DIR = PROJECT_ROOT / "output" / "4.1-clean"


@dataclass(frozen=True)
class RatioStats:
    uv_qty: float | None = None
    uv_kg: float | None = None
    qty_per_kg: float | None = None
    donor_count: int = 0


@dataclass
class ImputationStats:
    filled: dict[str, int]
    remaining_zero: dict[str, int]
    remaining_null: dict[str, int]
    total_bad_before: dict[str, int]
    elapsed: float = 0.0

    @classmethod
    def empty(cls) -> ImputationStats:
        return cls(
            filled={col: 0 for col in TARGET_COLUMNS},
            remaining_zero={col: 0 for col in TARGET_COLUMNS},
            remaining_null={col: 0 for col in TARGET_COLUMNS},
            total_bad_before={col: 0 for col in TARGET_COLUMNS},
        )


def read_csv_with_encoding(file_path: str | Path, **kwargs) -> pd.DataFrame:
    encodings = ("utf-8-sig", "utf-8", "gb18030", "gbk", "latin-1")
    for encoding in encodings:
        try:
            return pd.read_csv(file_path, encoding=encoding, **kwargs)
        except UnicodeDecodeError:
            continue
    raise ValueError(f"Cannot decode CSV: {file_path}")


def resolve_csv_files(path_like: str | Path) -> list[Path]:
    path = Path(path_like)
    if path.is_file():
        return [path]
    files = sorted(
        file_path
        for file_path in path.iterdir()
        if file_path.is_file() and file_path.suffix.lower() == ".csv" and not file_path.name.startswith("._")
    )
    if not files:
        raise FileNotFoundError(f"No CSV files found under {path}")
    return files


def normalize_core_columns(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    for col in TARGET_COLUMNS:
        if col not in df.columns:
            df[col] = np.nan
        df[col] = pd.to_numeric(df[col], errors="coerce")
    if "cmdCode" in df.columns:
        df["cmdCode"] = df["cmdCode"].astype("string").str.replace(r"\.0$", "", regex=True).fillna("")
    for col in ("flowCode", "reporterCode", "partnerCode"):
        if col in df.columns:
            df[col] = df[col].astype("string").fillna("")
    if "qtyUnitCode" in df.columns:
        df["qtyUnitCode"] = pd.to_numeric(df["qtyUnitCode"], errors="coerce")
    else:
        df["qtyUnitCode"] = np.nan
    return df


def is_bad(value: object) -> bool:
    return pd.isna(value) or float(value) <= 0


def valid_donor_mask(df: pd.DataFrame) -> pd.Series:
    mask = pd.Series(True, index=df.index)
    for col in TARGET_COLUMNS:
        mask &= pd.to_numeric(df[col], errors="coerce") > 0
    if "flowCode" in df.columns:
        mask &= ~df["flowCode"].astype("string").isin(["RM", "RX"])
    if "status" in df.columns:
        mask &= df["status"].astype("string").eq("normal")
    return mask


def robust_log_center(values: Iterable[float], min_count: int = 3) -> float | None:
    arr = pd.to_numeric(pd.Series(list(values)), errors="coerce").dropna().astype(float)
    arr = arr[arr > 0]
    if len(arr) < min_count:
        return None
    logs = np.log(arr.to_numpy())
    median = float(np.median(logs))
    mad = float(np.median(np.abs(logs - median)))
    if mad > 0:
        filtered = logs[np.abs(logs - median) <= 3.0 * 1.4826 * mad]
        if len(filtered) >= min_count:
            logs = filtered
    return float(np.exp(np.median(logs)))


def positive_floor(values: Iterable[float], default: float = EPS) -> float:
    arr = pd.to_numeric(pd.Series(list(values)), errors="coerce").dropna().astype(float)
    arr = arr[arr > 0]
    if arr.empty:
        return default
    return max(float(arr.quantile(0.05)), default)


def build_ratio_stats(donors: pd.DataFrame, min_count: int = 3) -> RatioStats:
    if donors.empty:
        return RatioStats()
    uv_qty = robust_log_center(donors["primaryValue"] / donors["qty"], min_count=min_count)
    uv_kg = robust_log_center(donors["primaryValue"] / donors["netWgt"], min_count=min_count)
    qty_per_kg = robust_log_center(donors["qty"] / donors["netWgt"], min_count=min_count)
    return RatioStats(uv_qty=uv_qty, uv_kg=uv_kg, qty_per_kg=qty_per_kg, donor_count=len(donors))


def hs_prefix(cmd_code: object, length: int) -> str:
    cmd = str(cmd_code or "")
    return cmd[:length] if len(cmd) >= length else cmd


# ── Global pools ─────────────────────────────────────────────────────────────


class GlobalPools:
    def __init__(self) -> None:
        self.hs4_by_unit: dict[tuple[str, float], RatioStats] = {}
        self.hs2_by_unit: dict[tuple[str, float], RatioStats] = {}
        self.all_by_unit: dict[float, RatioStats] = {}
        self.hs4_values: dict[str, dict[str, float]] = {}
        self.hs2_values: dict[str, dict[str, float]] = {}
        self.all_values: dict[str, float] = {}


def build_global_pools(files: list[Path]) -> GlobalPools:
    try:
        from tqdm import tqdm
        iterator = tqdm(files, desc="Reading files for pools", unit="file")
    except ImportError:
        iterator = files

    frames = []
    for file_path in iterator:
        df = normalize_core_columns(
            read_csv_with_encoding(file_path, usecols=lambda c: c in _POOL_COLUMNS, low_memory=False)
        )
        donors = df.loc[valid_donor_mask(df), ["cmdCode", "qtyUnitCode", *TARGET_COLUMNS]].copy()
        if donors.empty:
            continue
        donors["hs4"] = donors["cmdCode"].map(lambda value: hs_prefix(value, 4))
        donors["hs2"] = donors["cmdCode"].map(lambda value: hs_prefix(value, 2))
        frames.append(donors)

    pools = GlobalPools()
    if not frames:
        return pools

    all_donors = pd.concat(frames, ignore_index=True)
    for (hs4, unit), grp in all_donors.groupby(["hs4", "qtyUnitCode"], dropna=False):
        pools.hs4_by_unit[(hs4, unit)] = build_ratio_stats(grp)
    for (hs2, unit), grp in all_donors.groupby(["hs2", "qtyUnitCode"], dropna=False):
        pools.hs2_by_unit[(hs2, unit)] = build_ratio_stats(grp)
    for unit, grp in all_donors.groupby("qtyUnitCode", dropna=False):
        pools.all_by_unit[unit] = build_ratio_stats(grp)

    for hs4, grp in all_donors.groupby("hs4", dropna=False):
        pools.hs4_values[hs4] = {col: positive_floor(grp[col]) for col in TARGET_COLUMNS}
    for hs2, grp in all_donors.groupby("hs2", dropna=False):
        pools.hs2_values[hs2] = {col: positive_floor(grp[col]) for col in TARGET_COLUMNS}
    pools.all_values = {col: positive_floor(all_donors[col]) for col in TARGET_COLUMNS}
    return pools


# ── Local donor pool pre-computation (performance optimisation) ──────────────

_LOCAL_LEVELS = [
    ("flowCode", "reporterCode", "partnerCode", "qtyUnitCode"),
    ("flowCode", "reporterCode", "qtyUnitCode"),
    ("flowCode", "qtyUnitCode"),
    ("qtyUnitCode",),
]


def precompute_local_pools(donors: pd.DataFrame) -> dict:
    """Pre-compute RatioStats at each hierarchy level for O(1) per-row lookup."""
    level_pools: dict[tuple, dict] = {}
    for level_cols in _LOCAL_LEVELS:
        pools_at_level: dict[tuple, RatioStats] = {}
        for key, grp in donors.groupby(list(level_cols)):
            stats = build_ratio_stats(grp)
            if stats.donor_count >= 3:
                fixed_key = key if isinstance(key, tuple) else (key,)
                pools_at_level[fixed_key] = stats
        level_pools[level_cols] = pools_at_level

    all_stats = build_ratio_stats(donors)
    level_pools[tuple()] = {tuple(): all_stats} if all_stats.donor_count >= 3 else {}
    return level_pools


def lookup_local_candidates(row: pd.Series, level_pools: dict) -> list[RatioStats]:
    """Look up ratio candidates at each hierarchy level — O(1) per level."""
    candidates: list[RatioStats] = []
    for level_cols in _LOCAL_LEVELS:
        key = tuple(row.get(col) for col in level_cols)
        pool = level_pools.get(level_cols, {}).get(key)
        if pool is not None:
            candidates.append(pool)

    all_pool = level_pools.get(tuple(), {}).get(tuple())
    if all_pool is not None:
        candidates.append(all_pool)

    return candidates


# ── Ratio-based imputation helpers ───────────────────────────────────────────


def global_ratio_candidates(row: pd.Series, pools: GlobalPools) -> list[RatioStats]:
    cmd = row.get("cmdCode")
    unit = row.get("qtyUnitCode")
    hs4 = hs_prefix(cmd, 4)
    hs2 = hs_prefix(cmd, 2)
    candidates = [
        pools.hs4_by_unit.get((hs4, unit)),
        pools.hs2_by_unit.get((hs2, unit)),
        pools.all_by_unit.get(unit),
    ]
    return [candidate for candidate in candidates if candidate is not None]


def pick_ratio(candidates: list[RatioStats], attr: str) -> float | None:
    for stats in candidates:
        value = getattr(stats, attr)
        if value is not None and math.isfinite(value) and value > 0:
            return float(value)
    return None


def fill_with_ratios(row: pd.Series, candidates: list[RatioStats]) -> pd.Series:
    row = row.copy()

    for _ in range(3):
        qty = row["qty"]
        net = row["netWgt"]
        unit = row.get("qtyUnitCode")

        if is_bad(qty) and not is_bad(net) and pd.notna(unit) and int(unit) == 8:
            row["qty"] = float(net)
            continue

        if is_bad(net) and not is_bad(qty) and pd.notna(unit) and int(unit) == 8:
            row["netWgt"] = float(qty)
            continue

        if is_bad(row["primaryValue"]):
            uv_qty = pick_ratio(candidates, "uv_qty")
            uv_kg = pick_ratio(candidates, "uv_kg")
            if not is_bad(row["qty"]) and uv_qty:
                row["primaryValue"] = float(row["qty"]) * uv_qty
                continue
            if not is_bad(row["netWgt"]) and uv_kg:
                row["primaryValue"] = float(row["netWgt"]) * uv_kg
                continue

        if is_bad(row["qty"]):
            uv_qty = pick_ratio(candidates, "uv_qty")
            qty_per_kg = pick_ratio(candidates, "qty_per_kg")
            if not is_bad(row["primaryValue"]) and uv_qty:
                row["qty"] = float(row["primaryValue"]) / uv_qty
                continue
            if not is_bad(row["netWgt"]) and qty_per_kg:
                row["qty"] = float(row["netWgt"]) * qty_per_kg
                continue

        if is_bad(row["netWgt"]):
            uv_kg = pick_ratio(candidates, "uv_kg")
            qty_per_kg = pick_ratio(candidates, "qty_per_kg")
            if not is_bad(row["primaryValue"]) and uv_kg:
                row["netWgt"] = float(row["primaryValue"]) / uv_kg
                continue
            if not is_bad(row["qty"]) and qty_per_kg:
                row["netWgt"] = float(row["qty"]) / qty_per_kg
                continue

        break
    return row


# ── Per-file imputation ──────────────────────────────────────────────────────

_WORKER_POOLS: GlobalPools | None = None


def _init_worker(pools: GlobalPools) -> None:
    global _WORKER_POOLS
    _WORKER_POOLS = pools


def impute_file(input_file: Path, output_file: Path | None = None) -> ImputationStats:
    pools = _WORKER_POOLS
    if pools is None:
        raise RuntimeError("GlobalPools not initialised — call _init_worker first")

    t0 = time.perf_counter()

    df = normalize_core_columns(read_csv_with_encoding(input_file, low_memory=False))
    original_columns = list(df.columns)

    # ── Pre-compute donor information ────────────────────────────────────────
    donor_mask = valid_donor_mask(df)
    donors = df.loc[donor_mask]

    # Pre-compute local ratio pools (avoid re-filtering the DF for every bad row)
    local_pools = precompute_local_pools(donors) if not donors.empty else {}

    # Pre-compute local fallback (row-independent, safe to compute once)
    local_fallback: dict[str, float] | None = None
    if not donors.empty:
        local_fallback = {col: positive_floor(donors[col]) for col in TARGET_COLUMNS}

    # ── Identify bad rows ────────────────────────────────────────────────────
    bad_mask = pd.Series(False, index=df.index)
    for col in TARGET_COLUMNS:
        bad_mask |= df[col].isna() | (df[col] <= 0)

    stats = ImputationStats(
        filled={col: 0 for col in TARGET_COLUMNS},
        remaining_zero={col: 0 for col in TARGET_COLUMNS},
        remaining_null={col: 0 for col in TARGET_COLUMNS},
        total_bad_before={col: 0 for col in TARGET_COLUMNS},
    )

    for col in TARGET_COLUMNS:
        stats.total_bad_before[col] = int(bad_mask.sum() if col in TARGET_COLUMNS else 0)

    # ── Impute bad rows ──────────────────────────────────────────────────────
    if bad_mask.any():
        for idx in df.index[bad_mask]:
            row = df.loc[idx]

            candidates = lookup_local_candidates(row, local_pools)
            candidates += global_ratio_candidates(row, pools)

            filled = fill_with_ratios(row, candidates)

            for col in TARGET_COLUMNS:
                if is_bad(filled[col]):
                    if local_fallback is not None:
                        filled[col] = local_fallback.get(col, EPS)
                    else:
                        hs4 = hs_prefix(row.get("cmdCode"), 4)
                        hs2 = hs_prefix(row.get("cmdCode"), 2)
                        if hs4 in pools.hs4_values:
                            filled[col] = pools.hs4_values[hs4].get(col, EPS)
                        elif hs2 in pools.hs2_values:
                            filled[col] = pools.hs2_values[hs2].get(col, EPS)
                        else:
                            filled[col] = pools.all_values.get(col, EPS)

                if is_bad(filled[col]):
                    filled[col] = EPS

                if is_bad(df.at[idx, col]):
                    stats.filled[col] += 1

                df.at[idx, col] = float(filled[col])

    # ── Remaining zeros / nulls after imputation ─────────────────────────────
    for col in TARGET_COLUMNS:
        stats.remaining_zero[col] = int((df[col] <= 0).sum())
        stats.remaining_null[col] = int(df[col].isna().sum())

    # ── Write ────────────────────────────────────────────────────────────────
    out_path = output_file if output_file is not None else input_file
    df[original_columns].to_csv(out_path, index=False, encoding="utf-8-sig")

    stats.elapsed = time.perf_counter() - t0
    return stats


# ── Batch processing ─────────────────────────────────────────────────────────


def print_stats_summary(global_stats: ImputationStats, file_count: int, total_elapsed: float) -> None:
    sep = "─" * 60
    print(flush=True)
    print(sep, flush=True)
    print(f"  Imputation Summary ({file_count} file(s), {total_elapsed:.2f}s)", flush=True)
    print(sep, flush=True)

    row_tpl = "  {:<20s}  {:>10s}  {:>10s}  {:>10s}"
    print(row_tpl.format("Column", "Filled", "Remain ≤0", "Remain NaN"), flush=True)
    print(row_tpl.format("─" * 18, "─" * 10, "─" * 10, "─" * 10), flush=True)
    for col in TARGET_COLUMNS:
        print(
            row_tpl.format(
                col,
                f"{global_stats.filled[col]:,d}",
                f"{global_stats.remaining_zero[col]:,d}",
                f"{global_stats.remaining_null[col]:,d}",
            ),
            flush=True,
        )
    total_filled = sum(global_stats.filled.values())
    total_bad = sum(global_stats.total_bad_before.values())
    if total_bad > 0:
        print(flush=True)
        print(f"  Total bad cells before: {total_bad:,}", flush=True)
        print(f"  Total cells filled:     {total_filled:,}", flush=True)
        print(f"  Fill rate:              {total_filled / total_bad * 100:.1f}%", flush=True)
    print(sep, flush=True)


def _progress_desc(stats: ImputationStats) -> str:
    parts = []
    total = 0
    for col in TARGET_COLUMNS:
        if stats.filled[col]:
            parts.append(f"{col}={stats.filled[col]}")
            total += stats.filled[col]
    if total:
        return f"filled {', '.join(parts)}"
    return "no bad values"


def impute_batch(
    input_files: list[Path],
    output_dir: Path | None,
    *,
    inplace: bool = False,
    workers: int | None = None,
    verbose: bool = True,
) -> ImputationStats:
    """Impute a batch of files, optionally in parallel.

    Parameters
    ----------
    input_files : list[Path]
        Files to process.
    output_dir : Path | None
        Output directory (required unless *inplace* is True).
    inplace : bool
        Overwrite input files instead of writing to *output_dir*.
    workers : int or None
        Number of worker processes (default: ``os.cpu_count()``).
    verbose : bool
        Show progress bar and summary when True.
    """
    resolved_workers = workers if workers is not None else os.cpu_count()
    use_parallel = len(input_files) > 1 and resolved_workers is not None and resolved_workers > 1

    if inplace and output_dir is not None:
        raise ValueError("Cannot specify both --inplace and --output")

    # Build pools sequentially (reads only necessary columns)
    if verbose:
        print(f"Building global donor pools from {len(input_files)} file(s) ...", flush=True)
    t0 = time.perf_counter()
    pools = build_global_pools(input_files)
    pool_time = time.perf_counter() - t0
    if verbose:
        print(f"  Done ({pool_time:.2f}s)", flush=True)

    # Decide output paths
    file_pairs: list[tuple[Path, Path]] = []
    for input_file in input_files:
        if inplace:
            out_path = input_file
        else:
            out_path = output_dir / input_file.name if output_dir else input_file
        file_pairs.append((input_file, out_path))

    # Run
    t1 = time.perf_counter()
    global_stats = ImputationStats.empty()

    try:
        from tqdm import tqdm
        use_tqdm = verbose
    except ImportError:
        use_tqdm = False

    if use_parallel:
        if verbose:
            print(f"Imputing {len(input_files)} file(s) with {resolved_workers} worker(s) ...", flush=True)

        with ProcessPoolExecutor(max_workers=resolved_workers, initializer=_init_worker, initargs=(pools,)) as executor:
            fut_map = {executor.submit(impute_file, in_file, out_file): (in_file, out_file)
                       for in_file, out_file in file_pairs}

            iterator = tqdm(as_completed(fut_map), total=len(fut_map), desc="Imputing",
                            unit="file", disable=not use_tqdm) if use_tqdm else as_completed(fut_map)

            for future in iterator:
                in_file, out_file = fut_map[future]
                try:
                    stats = future.result()
                except Exception as exc:
                    if use_tqdm:
                        tqdm.write(f"  [ERROR] {in_file.name}: {exc}")
                    else:
                        print(f"  [ERROR] {in_file.name}: {exc}", flush=True)
                    continue

                for col in TARGET_COLUMNS:
                    global_stats.filled[col] += stats.filled[col]
                    global_stats.remaining_zero[col] += stats.remaining_zero[col]
                    global_stats.remaining_null[col] += stats.remaining_null[col]
                    global_stats.total_bad_before[col] += stats.total_bad_before[col]

                if use_tqdm:
                    iterator.set_postfix_str(f"{in_file.name} | {_progress_desc(stats)}")
    else:
        _init_worker(pools)
        iterator = tqdm(file_pairs, desc="Imputing", unit="file",
                        disable=not use_tqdm) if use_tqdm else file_pairs
        for in_file, out_file in iterator:
            try:
                stats = impute_file(in_file, out_file)
            except Exception as exc:
                msg = f"  [ERROR] {in_file.name}: {exc}"
                if use_tqdm:
                    tqdm.write(msg)
                else:
                    print(msg, flush=True)
                continue

            for col in TARGET_COLUMNS:
                global_stats.filled[col] += stats.filled[col]
                global_stats.remaining_zero[col] += stats.remaining_zero[col]
                global_stats.remaining_null[col] += stats.remaining_null[col]
                global_stats.total_bad_before[col] += stats.total_bad_before[col]

            if use_tqdm:
                iterator.set_postfix_str(f"{in_file.name} | {_progress_desc(stats)}")

    total_elapsed = time.perf_counter() - t1
    if verbose:
        print(f"\nImputation done ({total_elapsed:.2f}s).", flush=True)
        print_stats_summary(global_stats, len(input_files), total_elapsed + pool_time)

    return global_stats


# ── Interactive mode ─────────────────────────────────────────────────────────

# def run_interactive() -> None:
#     ...


# ── CLI ──────────────────────────────────────────────────────────────────────


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="No-zero / no-null imputer for MFA-ready trade CSVs.")
    parser.add_argument("--input", help="Cleaned CSV file or folder (默认使用 output/4.1-clean)")
    parser.add_argument("--output", help="Output CSV file or folder (与 --inplace 互斥)")
    parser.add_argument("--inplace", action="store_true", help="直接修改源文件，不产生新文件")
    parser.add_argument("--workers", type=int, default=None, help="并行进程数 (默认=cpu核数)")
    parser.add_argument("--quiet", action="store_true", help="不显示进度条和最终统计")
    parser.add_argument("-i", "--interactive", action="store_true", help="强制进入交互式模式")
    return parser.parse_args()


def main() -> int:
    args = parse_args()

    if args.interactive:
        print("交互式模式已禁用，请使用命令行参数指定输入路径。")
        return 1

    input_path = args.input if args.input else str(DEFAULT_INPUT_DIR)

    if args.inplace and args.output is not None:
        print("Error: --inplace 与 --output 不能同时使用", flush=True)
        return 1

    input_files = resolve_csv_files(input_path)
    output_dir = Path(args.output) if args.output else None
    if output_dir is not None and not args.inplace:
        output_dir.mkdir(parents=True, exist_ok=True)

    impute_batch(
        input_files,
        output_dir,
        inplace=args.output is None,
        workers=args.workers,
        verbose=not args.quiet,
    )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
