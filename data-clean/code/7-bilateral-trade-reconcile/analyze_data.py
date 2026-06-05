#!/usr/bin/env python3
"""
Small analysis helper for mirror reconciliation outputs.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import pandas as pd


def _progress(msg: str) -> None:
    print(f"[analyze] {msg}", file=sys.stderr, flush=True)


def summarize_output(output_dir: Path) -> pd.DataFrame:
    report_path = output_dir / "mirror_discrepancy_report.csv"
    if not report_path.exists():
        raise FileNotFoundError(f"找不到镜像差异报告：{report_path}")

    _progress(f"读取差异报告: {report_path}")
    df = pd.read_csv(report_path, low_memory=False)
    _progress(f"  共 {len(df)} 条记录, 按年份和方法汇总...")
    summary = (
        df.groupby(["refYear", "method"], observed=True)
        .agg(
            records=("method", "size"),
            manual_review_required=("manual_review_required", "sum"),
            mean_discrepancy_ratio=("discrepancy_ratio", "mean"),
            hs87_records=("is_hs87", "sum"),
            mea_pair_records=("is_middle_east_africa_pair", "sum"),
        )
        .reset_index()
        .sort_values(["refYear", "records"], ascending=[True, False])
    )
    _progress(f"汇总完成: {len(summary)} 个分组")
    return summary


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Summarize mirror reconciliation outputs")
    parser.add_argument("output_dir", type=Path, help="镜像校准输出目录")
    parser.add_argument("--save", type=Path, default=None, help="可选：保存摘要 CSV")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    _progress("=" * 60)
    _progress("镜像校准结果分析 — 启动")
    _progress(f"  输出目录: {args.output_dir}")
    _progress("=" * 60)
    summary = summarize_output(args.output_dir)
    print(summary.to_string(index=False))
    if args.save:
        args.save.parent.mkdir(parents=True, exist_ok=True)
        summary.to_csv(args.save, index=False)
        _progress(f"摘要已保存：{args.save}")


if __name__ == "__main__":
    main()
