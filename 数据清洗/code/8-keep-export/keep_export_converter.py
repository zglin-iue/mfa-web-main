#!/usr/bin/env python3
"""
8-keep-export: 统一 Export 视角转换器

功能：
  将 bilateral_trade_reconcile 的输出统一转换为 Export 视角，
  确保每个贸易流 (exporter→importer) 都有完整的时间序列，无年份缺失。

核心逻辑：
  1. 识别 Import 方向的记录（镜像记录）
  2. 将 Import 转换为 Export 视角（交换 reporter/partner）
  3. 执行 CIF → FOB 价格基准转换
  4. 输出纯 Export 视角的完整数据集

CIF/FOB 转换原理：
  - UN Comtrade 标准：Export 报告 FOB 价，Import 报告 CIF 价
  - CIF = FOB + 国际运费 + 保险费
  - 转换公式：FOB = CIF × (1 − τ)
  - τ (tau)：贸易成本率，默认 0.06 (6%)

使用方式：
  - 交互模式：直接运行 python keep_export_converter.py
  - 命令行模式：python keep_export_converter.py --input <路径> --output-dir <路径>

输入：
  7-bilateral-trade-reconcile 输出的 *_bilateral_reconciled.csv

输出：
  统一 Export 视角的 CSV，字段与输入保持一致
"""

from __future__ import annotations

import argparse
import logging
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path
from typing import Optional

import numpy as np
import pandas as pd

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger("keep_export")

def _progress(msg: str) -> None:
    print(f"[keep-export] {msg}", file=sys.stderr, flush=True)


# ============================================================================
# 默认配置
# ============================================================================

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent.parent

DEFAULT_TAU = 0.06
DEFAULT_INPUT_DIR = PROJECT_ROOT / "output" / "7-bilateral-trade-reconcile"
DEFAULT_OUTPUT_DIR = PROJECT_ROOT / "output" / "8-keep-export"
DEFAULT_WORKERS = 4
DEFAULT_ENCODING = "utf-8-sig"

OUTPUT_COLUMNS = [
    "primaryValue", "netWgt", "qty", "qtyUnitCode", "cmdCode", "refYear",
    "reporterCode", "reporterISO", "flowDesc", "partnerCode", "partnerISO",
    "qtyUnitAbbr",
]


# ============================================================================
# 核心转换函数
# ============================================================================

def convert_import_to_export(
    df: pd.DataFrame,
    tau: float = DEFAULT_TAU,
) -> pd.DataFrame:
    if df.empty:
        return df

    out = df.copy()

    original_reporter_iso = out["reporterISO"].copy()
    original_partner_iso = out["partnerISO"].copy()
    original_reporter_code = out.get("reporterCode", pd.Series(dtype=object))
    original_partner_code = out.get("partnerCode", pd.Series(dtype=object))

    out["reporterISO"] = original_partner_iso
    out["partnerISO"] = original_reporter_iso

    if "reporterCode" in out.columns:
        out["reporterCode"] = original_partner_code
    if "partnerCode" in out.columns:
        out["partnerCode"] = original_reporter_code

    out["flowDesc"] = "Export"

    if "primaryValue" in out.columns:
        out["primaryValue"] = out["primaryValue"] * (1 - tau)
        _progress(
            f"  CIF→FOB 转换: τ={tau:.2%}, "
            f"{len(out)} 条 Import 记录已调整"
        )

    return out


def unify_to_export_view(
    df: pd.DataFrame,
    tau: float = DEFAULT_TAU,
) -> pd.DataFrame:
    _progress(f"开始统一 Export 视角转换 (τ={tau:.2%})")
    _progress(f"  输入记录数: {len(df)}")

    if df.empty:
        return pd.DataFrame(columns=OUTPUT_COLUMNS)

    is_export = df["flowDesc"].str.lower() == "export"
    is_import = df["flowDesc"].str.lower() == "import"

    export_records = df[is_export].copy()
    import_records = df[is_import].copy()

    _progress(f"  Export 记录: {len(export_records)} 条")
    _progress(f"  Import 记录: {len(import_records)} 条 (需转换)")

    converted_imports = convert_import_to_export(import_records, tau=tau)

    unified = pd.concat([export_records, converted_imports], ignore_index=True)

    for col in OUTPUT_COLUMNS:
        if col not in unified.columns:
            unified[col] = pd.NA

    result = unified[OUTPUT_COLUMNS].copy()

    _progress(
        f"  输出记录数: {len(result)} "
        f"(Export原始 {len(export_records)} + 转换后 {len(converted_imports)})"
    )

    return result


# ============================================================================
# 文件处理函数
# ============================================================================

def process_file(
    input_path: Path,
    output_path: Path,
    tau: float = DEFAULT_TAU,
    encoding: str = DEFAULT_ENCODING,
) -> dict:
    start_time = time.perf_counter()

    _progress(f"\n处理文件: {input_path.name}")

    df = pd.read_csv(input_path, low_memory=False)
    _progress(f"  读取 {len(df)} 行")

    result = unify_to_export_view(df, tau=tau)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = output_path.with_suffix(output_path.suffix + ".tmp")
    result.to_csv(tmp_path, index=False, encoding=encoding)
    os.replace(tmp_path, output_path)

    elapsed = round(time.perf_counter() - start_time, 3)

    stats = {
        "file": input_path.name,
        "input_rows": len(df),
        "output_rows": len(result),
        "original_exports": len(df[df["flowDesc"].str.lower() == "export"]),
        "converted_imports": len(df[df["flowDesc"].str.lower() == "import"]),
        "tau_used": tau,
        "seconds": elapsed,
    }

    _progress(
        f"  完成: {input_path.name} -> {output_path.name} "
        f"({stats['input_rows']} -> {stats['output_rows']} 行, {elapsed}s)"
    )

    return stats


def process_directory(
    input_dir: Path,
    output_dir: Path,
    tau: float = DEFAULT_TAU,
    workers: int = DEFAULT_WORKERS,
    encoding: str = DEFAULT_ENCODING,
) -> list[dict]:
    input_files = sorted(
        p for p in input_dir.glob("*.csv")
        if not p.name.startswith(".") and not p.name.startswith("._")
    )

    if not input_files:
        raise FileNotFoundError(f"未找到 CSV 文件: {input_dir}")

    _progress(f"发现 {len(input_files)} 个文件待处理")

    results = []
    if workers > 1 and len(input_files) > 1:
        with ProcessPoolExecutor(max_workers=workers) as executor:
            futures = {
                executor.submit(
                    process_file,
                    inp,
                    output_dir / _default_output_name(inp),
                    tau,
                    encoding,
                ): inp
                for inp in input_files
            }
            for future in as_completed(futures):
                try:
                    stats = future.result()
                    results.append(stats)
                except Exception as e:
                    _progress(f"  错误: {futures[future].name} - {e}")
    else:
        for inp in input_files:
            try:
                stats = process_file(
                    inp,
                    output_dir / _default_output_name(inp),
                    tau,
                    encoding,
                )
                results.append(stats)
            except Exception as e:
                _progress(f"  错误: {inp.name} - {e}")

    return results


def _default_output_name(input_file: Path) -> str:
    stem = input_file.stem
    if stem.endswith("_bilateral_reconciled"):
        stem = stem[: -len("_bilateral_reconciled")]
    return f"{stem}_export_unified.csv"


# ============================================================================
# ============================================================================
# CLI 接口
# ============================================================================

def main():
    parser = argparse.ArgumentParser(
        description="8-keep-export: 统一贸易数据为 Export 视角",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
示例用法:
  # 默认模式 (批量处理)
  python keep_export_converter.py

  # 自定义参数
  python keep_export_converter.py \\
      --input /path/to/input \\
      --output-dir /path/to/output \\
      --tau 0.08 \\
      --workers 8
        """,
    )

    parser.add_argument(
        "--input",
        type=Path, default=DEFAULT_INPUT_DIR,
        help=f"输入文件或目录 (默认: {DEFAULT_INPUT_DIR})",
    )
    parser.add_argument(
        "--output-dir",
        type=Path, default=DEFAULT_OUTPUT_DIR,
        help=f"输出目录 (默认: {DEFAULT_OUTPUT_DIR})",
    )
    parser.add_argument(
        "--tau",
        type=float, default=DEFAULT_TAU,
        help=f"贸易成本率 τ (默认: {DEFAULT_TAU})",
    )
    parser.add_argument(
        "--workers",
        type=int, default=DEFAULT_WORKERS,
        help=f"并行处理进程数 (默认: {DEFAULT_WORKERS})",
    )
    parser.add_argument(
        "--encoding",
        type=str, default=DEFAULT_ENCODING,
        help=f"文件编码 (默认: {DEFAULT_ENCODING})",
    )

    args = parser.parse_args()

    _progress("=" * 80)
    _progress("8-keep-export: 统一 Export 视角转换器")
    _progress(f"参数: τ={args.tau:.2%}, 并行数={args.workers}")
    _progress(f"输入: {args.input}")
    _progress(f"输出: {args.output_dir}")
    _progress("=" * 80)

    start_total = time.perf_counter()

    if args.input.is_file():
        args.output_dir.mkdir(parents=True, exist_ok=True)
        output_path = args.output_dir / _default_output_name(args.input)
        results = [process_file(args.input, output_path, args.tau, args.encoding)]
    elif args.input.is_dir():
        args.output_dir.mkdir(parents=True, exist_ok=True)
        results = process_directory(
            args.input, args.output_dir, args.tau, args.workers, args.encoding
        )
    else:
        parser.error(f"输入不存在: {args.input}")
        sys.exit(1)

    elapsed_total = round(time.perf_counter() - start_total, 3)

    _progress("\n" + "=" * 80)
    _progress("处理完成汇总:")
    _progress("=" * 80)
    total_in = sum(r["input_rows"] for r in results)
    total_out = sum(r["output_rows"] for r in results)
    total_converted = sum(r["converted_imports"] for r in results)

    _progress(f"总处理文件数: {len(results)}")
    _progress(f"总输入记录数: {total_in:,}")
    _progress(f"总输出记录数: {total_out:,}")
    _progress(f"Import→Export 转换: {total_converted:,} 条 ({total_converted/max(total_in,1)*100:.1f}%)")
    _progress(f"总耗时: {elapsed_total:.2f}s")


if __name__ == "__main__":
    main()
