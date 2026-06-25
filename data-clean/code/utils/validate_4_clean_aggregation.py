#!/usr/bin/env python3
"""Validate whether 4-clean files mix aggregate and detail records.

This is a read-only diagnostic for UN Comtrade cleaned CSV files. It checks
the dimensions where isAggregate=True can create double counting if aggregate
and detail levels are mixed in the same analytical input.
"""

from __future__ import annotations

import argparse
import csv
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import pandas as pd


CORE_KEY = ["period", "reporterCode", "partnerCode", "flowCode", "cmdCode"]
FULL_DIM_KEY = [
    "period",
    "reporterCode",
    "partnerCode",
    "partner2Code",
    "flowCode",
    "classificationCode",
    "cmdCode",
    "customsCode",
    "mosCode",
    "motCode",
]
WATCH_COLS = [
    "period",
    "reporterCode",
    "cmdCode",
    "aggrLevel",
    "isLeaf",
    "partnerCode",
    "partner2Code",
    "customsCode",
    "mosCode",
    "motCode",
    "classificationCode",
    "flowCode",
    "isReported",
    "isAggregate",
    "netWgt",
]


def norm_bool(value: Any) -> bool | None:
    if pd.isna(value):
        return None
    text = str(value).strip().lower()
    if text in {"true", "1", "yes", "y"}:
        return True
    if text in {"false", "0", "no", "n"}:
        return False
    return None


def norm_code(value: Any) -> str:
    if pd.isna(value):
        return ""
    text = str(value).strip()
    if text.endswith(".0"):
        text = text[:-2]
    return text


def safe_sorted(values: set[str], limit: int = 12) -> str:
    clean = sorted(v for v in values if v != "")
    suffix = "" if len(clean) <= limit else f"...(+{len(clean) - limit})"
    return "|".join(clean[:limit]) + suffix


def add_issue(issues: list[str], code: str, condition: bool) -> None:
    if condition:
        issues.append(code)


def load_group_codes() -> tuple[set[int], set[int]]:
    """Load official UN Comtrade group reporters/partners when available."""
    try:
        import comtradeapicall

        partner_ref = comtradeapicall.getReference("partner")
        reporter_ref = comtradeapicall.getReference("reporter")
        partner_groups = set(
            pd.to_numeric(
                partner_ref.loc[partner_ref["isGroup"].fillna(False), "PartnerCode"],
                errors="coerce",
            )
            .dropna()
            .astype(int)
            .tolist()
        )
        reporter_groups = set(
            pd.to_numeric(
                reporter_ref.loc[reporter_ref["isGroup"].fillna(False), "reporterCode"],
                errors="coerce",
            )
            .dropna()
            .astype(int)
            .tolist()
        )
        return partner_groups, reporter_groups
    except Exception:
        return set(), set()


def validate_file(path: Path, partner_groups: set[int], reporter_groups: set[int], chunksize: int) -> dict[str, Any]:
    header = pd.read_csv(path, nrows=0).columns.tolist()
    wanted = list(dict.fromkeys([*CORE_KEY, *FULL_DIM_KEY, *WATCH_COLS]))
    usecols = [col for col in wanted if col in header]
    missing_core = [col for col in CORE_KEY if col not in header]
    missing_full = [col for col in FULL_DIM_KEY if col not in header]

    stats: dict[str, Any] = {
        "file": path.name,
        "rows": 0,
        "isAggregate_true": 0,
        "isReported_true": 0,
        "netWgt_sum": 0.0,
        "netWgt_na": 0,
        "core_duplicate_rows": 0,
        "core_duplicate_groups": 0,
        "full_dim_duplicate_rows": 0,
        "full_dim_duplicate_groups": 0,
        "partner_world_rows": 0,
        "partner_group_rows": 0,
        "reporter_group_rows": 0,
        "nonzero_partner2_rows": 0,
        "issues": "",
    }
    values: dict[str, set[str]] = defaultdict(set)
    agg_reported_cross = Counter()
    core_seen: set[tuple[Any, ...]] = set()
    core_dups: set[tuple[Any, ...]] = set()
    full_seen: set[tuple[Any, ...]] = set()
    full_dups: set[tuple[Any, ...]] = set()

    if missing_core:
        stats["issues"] = f"missing_core_columns:{','.join(missing_core)}"
        return stats

    for chunk in pd.read_csv(path, usecols=usecols, chunksize=chunksize, low_memory=False):
        stats["rows"] += len(chunk)

        for col in usecols:
            if col in {"netWgt"}:
                continue
            vals = (
                chunk[col]
                .dropna()
                .astype(str)
                .str.strip()
                .str.replace(r"\.0$", "", regex=True)
                .unique()
                .tolist()
            )
            values[col].update(vals[:5000])

        if "isAggregate" in chunk and "isReported" in chunk:
            ag = chunk["isAggregate"].map(norm_bool)
            rp = chunk["isReported"].map(norm_bool)
            stats["isAggregate_true"] += int(ag.fillna(False).sum())
            stats["isReported_true"] += int(rp.fillna(False).sum())
            agg_reported_cross.update(zip(rp.fillna("NA"), ag.fillna("NA")))
        elif "isAggregate" in chunk:
            ag = chunk["isAggregate"].map(norm_bool)
            stats["isAggregate_true"] += int(ag.fillna(False).sum())

        if "netWgt" in chunk:
            net = pd.to_numeric(chunk["netWgt"], errors="coerce")
            stats["netWgt_sum"] += float(net.sum(skipna=True))
            stats["netWgt_na"] += int(net.isna().sum())

        if "partnerCode" in chunk:
            partner = pd.to_numeric(chunk["partnerCode"], errors="coerce")
            stats["partner_world_rows"] += int(partner.eq(0).sum())
            if partner_groups:
                stats["partner_group_rows"] += int(partner.isin(partner_groups).sum())

        if "reporterCode" in chunk and reporter_groups:
            reporter = pd.to_numeric(chunk["reporterCode"], errors="coerce")
            stats["reporter_group_rows"] += int(reporter.isin(reporter_groups).sum())

        if "partner2Code" in chunk:
            partner2 = pd.to_numeric(chunk["partner2Code"], errors="coerce")
            stats["nonzero_partner2_rows"] += int(partner2.fillna(0).ne(0).sum())

        for key_cols, seen, dups in (
            (CORE_KEY, core_seen, core_dups),
            (FULL_DIM_KEY, full_seen, full_dups),
        ):
            if any(col not in chunk.columns for col in key_cols):
                continue
            for key in chunk[key_cols].itertuples(index=False, name=None):
                if key in seen:
                    dups.add(key)
                else:
                    seen.add(key)

    stats["core_duplicate_groups"] = len(core_dups)
    stats["full_dim_duplicate_groups"] = len(full_dups)
    stats["core_duplicate_rows"] = sum(1 for key in core_seen if key in core_dups)
    stats["full_dim_duplicate_rows"] = sum(1 for key in full_seen if key in full_dups)

    issues: list[str] = []
    cmd_values = values.get("cmdCode", set())
    aggr_values = values.get("aggrLevel", set())
    partner2_values = values.get("partner2Code", set())
    customs_values = values.get("customsCode", set())
    mot_values = values.get("motCode", set())
    mos_values = values.get("mosCode", set())

    add_issue(issues, "multiple_cmdCode", len(cmd_values) > 1)
    add_issue(issues, "multiple_aggrLevel", len(aggr_values) > 1)
    add_issue(issues, "partner_world_rows", stats["partner_world_rows"] > 0)
    add_issue(issues, "partner_group_rows", stats["partner_group_rows"] > 0)
    add_issue(issues, "reporter_group_rows", stats["reporter_group_rows"] > 0)
    add_issue(issues, "nonzero_partner2_rows", stats["nonzero_partner2_rows"] > 0)
    add_issue(issues, "mixed_partner2_total_and_detail", "0" in partner2_values and len(partner2_values - {"0"}) > 0)
    add_issue(issues, "mixed_customs_total_and_detail", "C00" in customs_values and len(customs_values - {"C00"}) > 0)
    add_issue(issues, "mixed_mot_total_and_detail", "0" in mot_values and len(mot_values - {"0"}) > 0)
    add_issue(issues, "mixed_mos_total_and_detail", "0" in mos_values and len(mos_values - {"0"}) > 0)
    add_issue(issues, "core_duplicate_key", stats["core_duplicate_groups"] > 0)
    add_issue(issues, "full_dim_duplicate_key", stats["full_dim_duplicate_groups"] > 0)
    add_issue(issues, "missing_full_dim_columns", bool(missing_full))

    stats.update(
        {
            "cmdCode_values": safe_sorted(cmd_values),
            "aggrLevel_values": safe_sorted(aggr_values),
            "partner2Code_values": safe_sorted(partner2_values),
            "customsCode_values": safe_sorted(customs_values),
            "motCode_values": safe_sorted(mot_values),
            "mosCode_values": safe_sorted(mos_values),
            "flowCode_values": safe_sorted(values.get("flowCode", set())),
            "classificationCode_values": safe_sorted(values.get("classificationCode", set())),
            "isReported_false_isAggregate_true": agg_reported_cross[(False, True)],
            "isReported_true_isAggregate_true": agg_reported_cross[(True, True)],
            "issues": ";".join(issues),
        }
    )
    return stats


def write_csv(path: Path, rows: list[dict[str, Any]]) -> None:
    if not rows:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = list(rows[0].keys())
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--input-dir",
        default="/Volumes/Samsung SSD T5/output/4-clean",
        help="Directory containing *_clean.csv files.",
    )
    parser.add_argument(
        "--report-dir",
        default="/Volumes/Samsung SSD T5/output/4-clean-logs",
        help="Directory for validation reports.",
    )
    parser.add_argument("--chunksize", type=int, default=200_000)
    args = parser.parse_args()

    input_dir = Path(args.input_dir)
    report_dir = Path(args.report_dir)
    files = sorted(input_dir.glob("*.csv"))
    if not files:
        raise FileNotFoundError(f"No CSV files found in {input_dir}")

    partner_groups, reporter_groups = load_group_codes()
    print(
        f"files={len(files)} partner_group_codes={len(partner_groups)} "
        f"reporter_group_codes={len(reporter_groups)}",
        flush=True,
    )

    rows: list[dict[str, Any]] = []
    for idx, path in enumerate(files, 1):
        row = validate_file(path, partner_groups, reporter_groups, args.chunksize)
        rows.append(row)
        if idx % 10 == 0 or row["issues"]:
            print(f"[{idx}/{len(files)}] {path.name} rows={row['rows']} issues={row['issues'] or '-'}", flush=True)

    issue_rows = [row for row in rows if row["issues"]]
    write_csv(report_dir / "aggregation_validation_all_files.csv", rows)
    write_csv(report_dir / "aggregation_validation_issue_files.csv", issue_rows)

    total_rows = sum(int(row["rows"]) for row in rows)
    total_ag = sum(int(row["isAggregate_true"]) for row in rows)
    total_world = sum(int(row["partner_world_rows"]) for row in rows)
    total_core_dup_groups = sum(int(row["core_duplicate_groups"]) for row in rows)
    total_full_dup_groups = sum(int(row["full_dim_duplicate_groups"]) for row in rows)

    print("\nSummary", flush=True)
    print(f"files_checked={len(rows)}")
    print(f"files_with_issues={len(issue_rows)}")
    print(f"rows={total_rows}")
    print(f"isAggregate_true_rows={total_ag}")
    print(f"partner_world_rows={total_world}")
    print(f"core_duplicate_groups={total_core_dup_groups}")
    print(f"full_dim_duplicate_groups={total_full_dup_groups}")
    print(f"all_report={report_dir / 'aggregation_validation_all_files.csv'}")
    print(f"issue_report={report_dir / 'aggregation_validation_issue_files.csv'}")

    if issue_rows:
        print("\nIssue counts")
        counts = Counter()
        for row in issue_rows:
            counts.update(row["issues"].split(";"))
        for issue, count in counts.most_common():
            print(f"{issue}: {count}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
