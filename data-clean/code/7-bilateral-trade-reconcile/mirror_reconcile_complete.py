#!/usr/bin/env python3
"""
Run Harvard-style bilateral mirror reconciliation on project net-trade CSV files.

The script writes suggested reconciled primaryValue values and audit reports. It
does not overwrite the input CSV files.
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

import pandas as pd

from cif_fob_adjuster import adjust_cif_fob
from harvard_mirror_adapter import (
    add_priority_tags,
    load_and_aggregate_trade_csv,
    load_middle_east_africa_iso,
)
from reliability_scoring import compute_reliability_scores, reconcile_product_values


def _progress(msg: str) -> None:
    print(f"[mirror_reconcile] {msg}", file=sys.stderr, flush=True)


DEFAULT_INPUT = Path("/Volumes/SANMSUNGT5/data/output/hs_conversion")
DEFAULT_OUTPUT = Path("/Volumes/SANMSUNGT5/data/output/bilateral_trade_reconcile")
DEFAULT_WORKBOOK = Path("/Users/lzg/Library/CloudStorage/OneDrive-个人/CAS Trade Data Analysis Project05141830/需求清单/UN-comtrade贸易数据下载需求收集与管理.xlsx")


FINAL_COLUMNS = [
    "refYear",
    "exporterISO",
    "importerISO",
    "cmdCode",
    "value_exporter",
    "value_importer",
    "value_final",
    "method",
]

REPORT_COLUMNS = [
    "refYear",
    "exporterISO",
    "importerISO",
    "cmdCode",
    "value_exporter",
    "value_importer",
    "value_final",
    "method",
    "discrepancy_ratio",
    "weight_exporter",
    "weight_importer",
    "exporter_reliability_score",
    "importer_reliability_score",
    "exporter_reliable",
    "importer_reliable",
    "manual_review_required",
    "is_hs87",
    "is_middle_east_africa_pair",
    "priority_review_reason",
]


def discover_input_files(input_path: Path) -> list[Path]:
    if input_path.is_file():
        return [input_path]
    files = sorted(input_path.rglob("*_all_data_hs2022_net.csv"))
    if not files:
        files = sorted(input_path.rglob("*.csv"))
    return [
        p for p in files
        if "clean_report" not in p.name
        and "mirror_" not in p.name
        and not p.name.startswith("._")
    ]


def build_unresolved_report(
    reconciled: pd.DataFrame,
    quantity_issues: pd.DataFrame,
    mea_iso: set[str],
) -> pd.DataFrame:
    parts = []
    if not reconciled.empty:
        value_unresolved = reconciled.loc[
            reconciled["manual_review_required"].fillna(False)
            | reconciled["method"].astype("string").str.startswith("unresolved").fillna(False)
        ].copy()
        if not value_unresolved.empty:
            value_unresolved["field_name"] = "primaryValue"
            value_unresolved["issue_type"] = value_unresolved["method"]
            value_unresolved["issue_value"] = value_unresolved["value_final"]
            value_unresolved["source_file"] = "mirror_reconciled_values.csv"
            keep = [
                "refYear",
                "exporterISO",
                "importerISO",
                "cmdCode",
                "field_name",
                "issue_type",
                "issue_value",
                "method",
                "discrepancy_ratio",
                "manual_review_required",
                "is_hs87",
                "is_middle_east_africa_pair",
                "priority_review_reason",
                "source_file",
            ]
            parts.append(value_unresolved[keep])

    if not quantity_issues.empty:
        q = quantity_issues.copy()
        q["exporterISO"] = pd.NA
        q["importerISO"] = pd.NA
        export_mask = q["flowDesc"].eq("Export")
        import_mask = q["flowDesc"].eq("Import")
        q.loc[export_mask, "exporterISO"] = q.loc[export_mask, "reporterISO"]
        q.loc[export_mask, "importerISO"] = q.loc[export_mask, "partnerISO"]
        q.loc[import_mask, "exporterISO"] = q.loc[import_mask, "partnerISO"]
        q.loc[import_mask, "importerISO"] = q.loc[import_mask, "reporterISO"]
        q["method"] = "quantity_or_weight_not_repaired_in_mirror_stage"
        q["discrepancy_ratio"] = pd.NA
        q["manual_review_required"] = True
        q["is_hs87"] = q["cmdCode"].astype("string").str.startswith("87").fillna(False)
        if mea_iso:
            q["is_middle_east_africa_pair"] = (
                q["exporterISO"].isin(mea_iso) | q["importerISO"].isin(mea_iso)
            )
        else:
            q["is_middle_east_africa_pair"] = False
        q["priority_review_reason"] = q["is_hs87"].map({True: "hs87_priority", False: ""})
        keep = [
            "refYear",
            "exporterISO",
            "importerISO",
            "cmdCode",
            "field_name",
            "issue_type",
            "issue_value",
            "method",
            "discrepancy_ratio",
            "manual_review_required",
            "is_hs87",
            "is_middle_east_africa_pair",
            "priority_review_reason",
            "source_file",
        ]
        parts.append(q[keep])

    if not parts:
        return pd.DataFrame()
    parts = [part.dropna(axis=1, how="all") for part in parts if not part.empty]
    return pd.concat(parts, ignore_index=True) if parts else pd.DataFrame()


def write_csv(df: pd.DataFrame, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(path, index=False)


def run_mirror_reconciliation(
    input_path: Path,
    output_dir: Path,
    workbook_path: Path | None = DEFAULT_WORKBOOK,
    chunksize: int = 500_000,
) -> dict[str, Path]:
    t_start = time.perf_counter()

    _progress("=" * 60)
    _progress("Harvard 双边贸易镜像校准 — 启动")
    _progress(f"  输入路径: {input_path}")
    _progress(f"  输出目录: {output_dir}")
    _progress("=" * 60)

    _progress("[1/6] 发现输入文件...")
    files = discover_input_files(input_path)
    if not files:
        raise FileNotFoundError(f"未找到可处理 CSV：{input_path}")
    _progress(f"  找到 {len(files)} 个 CSV 文件")

    product_parts = []
    country_parts = []
    quantity_issue_parts = []

    for idx, file in enumerate(files, 1):
        _progress(f"[1/6] 读取并聚合 ({idx}/{len(files)}): {file.name}")
        t_file = time.perf_counter()
        product, country, quantity_issues = load_and_aggregate_trade_csv(file, chunksize=chunksize)
        if not product.empty:
            product["source_file"] = file.name
            product_parts.append(product)
        if not country.empty:
            country_parts.append(country)
        if not quantity_issues.empty:
            quantity_issue_parts.append(quantity_issues)
        _progress(f"  完成 ({idx}/{len(files)}), 耗时 {time.perf_counter() - t_file:.1f}s, "
                  f"产品对 {len(product)}, 国家对 {len(country)}")

    _progress("[2/6] 合并聚合结果...")
    product_pairs = pd.concat(product_parts, ignore_index=True) if product_parts else pd.DataFrame()
    country_pairs = pd.concat(country_parts, ignore_index=True) if country_parts else pd.DataFrame()
    quantity_issues = (
        pd.concat(quantity_issue_parts, ignore_index=True) if quantity_issue_parts else pd.DataFrame()
    )

    if product_pairs.empty or country_pairs.empty:
        raise ValueError("聚合后没有可镜像校准的双边贸易记录")

    _progress(f"  产品级记录: {len(product_pairs)}, 国家配对: {len(country_pairs)}")

    product_pairs = (
        product_pairs.groupby(["refYear", "exporterISO", "importerISO", "cmdCode"], observed=True)[
            ["value_exporter", "value_importer"]
        ]
        .sum(min_count=1)
        .reset_index()
    )
    country_pairs = (
        country_pairs.groupby(["refYear", "exporterISO", "importerISO"], observed=True)[
            ["export_value", "import_value"]
        ]
        .sum(min_count=1)
        .reset_index()
    )
    _progress(f"  去重后: 产品级 {len(product_pairs)}, 国家配对 {len(country_pairs)}")

    _progress("[3/6] CIF/FOB 调整：将进口 CIF 值转换为 FOB 等价...")
    t_step = time.perf_counter()
    product_pairs, country_pairs = adjust_cif_fob(product_pairs, country_pairs)
    _progress(f"  CIF/FOB 调整完成, 耗时 {time.perf_counter() - t_step:.1f}s")

    _progress("[4/6] 计算国家可靠分...")
    t_step = time.perf_counter()
    reliability = compute_reliability_scores(country_pairs)
    _progress(f"  可靠分计算完成, {len(reliability)} 个国家-年度记录, 耗时 {time.perf_counter() - t_step:.1f}s")

    _progress("[5/6] 执行产品级镜像校准...")
    t_step = time.perf_counter()
    reconciled = reconcile_product_values(product_pairs, reliability)
    mea_iso = load_middle_east_africa_iso(workbook_path)
    reconciled = add_priority_tags(reconciled, mea_iso)
    _progress(f"  镜像校准完成, {len(reconciled)} 条记录, 耗时 {time.perf_counter() - t_step:.1f}s")

    final_values = reconciled[FINAL_COLUMNS].copy()
    discrepancy_report = reconciled[[c for c in REPORT_COLUMNS if c in reconciled.columns]].copy()
    unresolved = build_unresolved_report(reconciled, quantity_issues, mea_iso)

    _progress("[6/6] 写入输出文件...")
    output_dir.mkdir(parents=True, exist_ok=True)
    paths = {
        "mirror_reconciled_values": output_dir / "mirror_reconciled_values.csv",
        "country_reliability_scores": output_dir / "country_reliability_scores.csv",
        "mirror_discrepancy_report": output_dir / "mirror_discrepancy_report.csv",
        "unresolved_mirror_cases": output_dir / "unresolved_mirror_cases.csv",
    }
    for name, path in paths.items():
        t_file = time.perf_counter()
        df_map = {
            "mirror_reconciled_values": final_values,
            "country_reliability_scores": reliability,
            "mirror_discrepancy_report": discrepancy_report,
            "unresolved_mirror_cases": unresolved,
        }
        write_csv(df_map[name], path)
        _progress(f"  已写入: {path.name} ({len(df_map[name])} 行, {time.perf_counter() - t_file:.1f}s)")

    total_sec = time.perf_counter() - t_start
    _progress("=" * 60)
    _progress(f"全部完成! 总耗时 {total_sec:.1f}s ({total_sec/60:.1f}min)")
    _progress(f"  最终校准值: {len(final_values)} 条")
    _progress(f"  需人工复核: {unresolved['manual_review_required'].sum() if not unresolved.empty else 0} 条")
    _progress("=" * 60)
    return paths


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Harvard-style bilateral mirror reconciliation")
    parser.add_argument("--input", type=Path, default=DEFAULT_INPUT, help="输入净贸易 CSV 文件或目录")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="输出目录")
    parser.add_argument("--workbook", type=Path, default=DEFAULT_WORKBOOK, help="需求清单 Excel，用于中东和非洲标签")
    parser.add_argument("--chunksize", type=int, default=500_000, help="CSV 分块读取行数")
    return parser.parse_args()


def _prompt_path(prompt: str, default: Path, must_exist: bool = True) -> Path:
    while True:
        user_input = input(f"{prompt}\n  [默认: {default}] \n  输入路径: ").strip()
        if not user_input:
            path = default
        else:
            path = Path(user_input).expanduser().resolve()

        if not must_exist:
            return path

        if path.exists():
            return path
        print(f"  ✗ 路径不存在: {path}", file=sys.stderr)


def main() -> None:
    _progress("=" * 60)
    _progress("Harvard 双边贸易镜像校准 — 交互模式")
    _progress("=" * 60)

    input_path = _prompt_path("请输入净贸易 CSV 文件或目录路径", DEFAULT_INPUT)
    output_dir = _prompt_path("请输入输出目录路径", DEFAULT_OUTPUT, must_exist=False)

    print(f"\n[mirror_reconcile] 使用输入路径: {input_path}")
    print(f"[mirror_reconcile] 使用输出路径: {output_dir}")

    workbook_input = input(f"\n是否使用需求清单 Excel 添加中东非洲标签？\n  [默认: 否 (直接回车)] \n  输入 y 使用: ").strip().lower()
    if workbook_input == "y":
        workbook_path = _prompt_path("请输入需求清单 Excel 路径", DEFAULT_WORKBOOK)
    else:
        _progress("  已跳过，将不使用中东非洲标签功能")
        workbook_path = None

    chunksize_input = input(f"\n请输入 CSV 分块读取行数\n  [默认: 500000] \n  输入行数: ").strip()
    chunksize = int(chunksize_input) if chunksize_input else 500_000

    print("", file=sys.stderr)

    paths = run_mirror_reconciliation(
        input_path=input_path,
        output_dir=output_dir,
        workbook_path=workbook_path,
        chunksize=chunksize,
    )
    print("\n输出文件:", file=sys.stderr)
    for name, path in paths.items():
        print(f"  {name}: {path}", file=sys.stderr)


if __name__ == "__main__":
    main()
