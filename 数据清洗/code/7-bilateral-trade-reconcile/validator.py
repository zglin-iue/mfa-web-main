#!/usr/bin/env python3
"""
Validation utilities for Harvard-style mirror reconciliation outputs.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import pandas as pd


def _progress(msg: str) -> None:
    print(f"[validator] {msg}", file=sys.stderr, flush=True)


REQUIRED_OUTPUTS = {
    "mirror_reconciled_values.csv": [
        "refYear",
        "exporterISO",
        "importerISO",
        "cmdCode",
        "value_exporter",
        "value_importer",
        "value_final",
        "method",
    ],
    "country_reliability_scores.csv": [
        "refYear",
        "iso",
        "exporter_reliability",
        "importer_reliability",
        "acc_final",
    ],
    "mirror_discrepancy_report.csv": [
        "refYear",
        "exporterISO",
        "importerISO",
        "cmdCode",
        "value_final",
        "method",
        "manual_review_required",
    ],
    "unresolved_mirror_cases.csv": [
        "refYear",
        "exporterISO",
        "importerISO",
        "cmdCode",
        "field_name",
        "issue_type",
        "manual_review_required",
    ],
}


def _check_file(path: Path, required_cols: list[str]) -> list[str]:
    findings: list[str] = []
    if not path.exists():
        findings.append(f"FAIL 文件不存在：{path.name}")
        return findings

    df = pd.read_csv(path, nrows=1000, low_memory=False)
    missing = [col for col in required_cols if col not in df.columns]
    if missing:
        findings.append(f"FAIL {path.name} 缺少字段：{missing}")
    else:
        findings.append(f"PASS {path.name} 字段完整")
    return findings


def validate_output_dir(output_dir: Path) -> tuple[bool, list[str]]:
    _progress(f"验证输出目录: {output_dir}")
    findings: list[str] = []
    ok = True
    for filename, required_cols in REQUIRED_OUTPUTS.items():
        _progress(f"  检查: {filename}")
        file_findings = _check_file(output_dir / filename, required_cols)
        findings.extend(file_findings)
        ok = ok and all(item.startswith("PASS") for item in file_findings)

    reconciled_path = output_dir / "mirror_reconciled_values.csv"
    reliability_path = output_dir / "country_reliability_scores.csv"
    report_path = output_dir / "mirror_discrepancy_report.csv"

    if reconciled_path.exists():
        _progress("  检查重复键: mirror_reconciled_values.csv")
        df = pd.read_csv(reconciled_path, low_memory=False)
        key = ["refYear", "exporterISO", "importerISO", "cmdCode"]
        dup_count = int(df.duplicated(subset=key).sum())
        if dup_count:
            findings.append(f"FAIL mirror_reconciled_values.csv 存在重复键：{dup_count}")
            ok = False
        else:
            findings.append("PASS mirror_reconciled_values.csv 无重复键")

        missing_value_final = int(pd.to_numeric(df["value_final"], errors="coerce").isna().sum())
        findings.append(f"INFO value_final 缺失行数：{missing_value_final}")

    if reliability_path.exists():
        _progress("  检查重复键: country_reliability_scores.csv")
        rel = pd.read_csv(reliability_path, low_memory=False)
        dup_count = int(rel.duplicated(subset=["refYear", "iso"]).sum())
        if dup_count:
            findings.append(f"FAIL country_reliability_scores.csv 存在重复国家年度键：{dup_count}")
            ok = False
        else:
            findings.append("PASS country_reliability_scores.csv 国家年度键唯一")

    if report_path.exists():
        _progress("  检查报告: mirror_discrepancy_report.csv")
        report = pd.read_csv(report_path, low_memory=False)
        if "manual_review_required" in report.columns:
            review_count = int(report["manual_review_required"].fillna(False).astype(bool).sum())
            findings.append(f"INFO 需要人工复核记录数：{review_count}")
        if "is_hs87" in report.columns:
            hs87_count = int(report["is_hs87"].fillna(False).astype(bool).sum())
            findings.append(f"INFO HS87 重点标签记录数：{hs87_count}")
        if "is_middle_east_africa_pair" in report.columns:
            mea_count = int(report["is_middle_east_africa_pair"].fillna(False).astype(bool).sum())
            findings.append(f"INFO 中东和非洲贸易对标签记录数：{mea_count}")

    _progress(f"验证完成: {'通过' if ok else '存在问题'}")
    return ok, findings


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Validate mirror reconciliation outputs")
    parser.add_argument("output_dir", type=Path, help="镜像校准输出目录")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    _progress("=" * 60)
    _progress("镜像校准输出验证 — 启动")
    _progress("=" * 60)
    ok, findings = validate_output_dir(args.output_dir)
    for finding in findings:
        print(finding)
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
