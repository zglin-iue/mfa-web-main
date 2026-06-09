#!/usr/bin/env python3
"""Build a UN Comtrade cmdCode -> qtyUnitCode knowledge base.

数据来源: 按 cmdCode 分类的 CSV 文件 (如 260600.csv 包含该 cmdCode 在 2005-2024 年
期间的所有贸易记录)。每个文件对应一个 HS 6 位编码的所有历史贸易数据。

处理逻辑:
  1. 优先使用本地记录中 qtyUnitCode != -1 的观测数据
  2. 对每个 cmdCode，按行数对所有非 -1 的 qtyUnitCode 进行投票排序
  3. 当提供 --api-key 时，逐个调用 UN Comtrade getSUV API 验证候选编码
  4. 选择通过 API 验证的最高频候选；未提供 API key 时直接采用最高频候选
  5. 对于完全无本地观测数据的 cmdCode，回退至官方 HS standardUnitAbbr 映射

输出: 仅生成一份主表 CSV 文件 cmdCode_qtyUnitCode_mapping.csv，保存至 map 目录。
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
import time
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import pandas as pd
from tqdm import tqdm
from config import (
    API_RATE_LIMIT_SECONDS,
    DEFAULT_API_KEY,
    DEFAULT_CHUNKSIZE,
    DEFAULT_INPUT_DIR,
    DEFAULT_MAPPING_FILENAME,
    DEFAULT_OUTPUT_DIR,
    DEFAULT_PERIOD_YEARS,
    DEFAULT_TARGET_FILE,
    HS_REFERENCE_URL,
    NA_UNIT_SENTINEL,
    QUANTITY_UNITS_URL,
    USECOLS,
)

try:
    import comtradeapicall
    HAS_COMTRADE_API = True
except ImportError:
    comtradeapicall = None  # type: ignore[assignment]
    HAS_COMTRADE_API = False



def normalize_cmd_code(value: Any) -> str:
    """Keep numeric HS codes stable as strings, including leading zeros."""
    text = "" if pd.isna(value) else str(value).strip()
    if not text:
        return ""
    if text.endswith(".0") and text[:-2].isdigit():
        text = text[:-2]
    return text.zfill(6) if text.isdigit() and len(text) <= 6 else text


def load_target_codes(target_file: Path) -> set[str]:
    if not target_file.exists():
        raise FileNotFoundError(f"Target file not found: {target_file}")

    df = pd.read_csv(target_file, dtype=str)
    target_codes: set[str] = set()

    for row in df.itertuples(index=False):
        data = dict(zip(df.columns, row))
        code = normalize_cmd_code(data.get("cmdCode", ""))
        if not (code.isdigit() and len(code) == 6):
            continue
        target_codes.add(code)

    return target_codes


def download_json(url: str, output_path: Path) -> dict[str, Any]:
    with urllib.request.urlopen(url, timeout=60) as response:
        data = json.loads(response.read().decode("utf-8-sig"))
    output_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return data


def load_or_download_reference(name: str, url: str, output_dir: Path, refresh: bool) -> dict[str, Any]:
    path = output_dir / name
    if path.exists() and not refresh:
        return json.loads(path.read_text(encoding="utf-8"))
    return download_json(url, path)


def counter_to_json(counter: Counter[int]) -> str:
    items = {str(k): int(v) for k, v in sorted(counter.items(), key=lambda kv: kv[0])}
    return json.dumps(items, ensure_ascii=False, separators=(",", ":"))


def rank_candidates(counter: Counter[int]) -> list[tuple[int, int]]:
    """Return all non-missing qtyUnitCode values sorted by frequency (descending).

    Returns a list of (unit_code, count) tuples. When frequencies tie,
    lower unit code wins. Returns an empty list if there are no non-missing
    units.
    """
    non_missing = [
        (unit, count) for unit, count in counter.items()
        if unit not in (-1, NA_UNIT_SENTINEL)
    ]
    non_missing.sort(key=lambda item: (-item[1], item[0]))
    return non_missing


def get_official_unit_code(
    code: str,
    hs_by_code: dict[str, dict[str, Any]],
    code_by_abbr: dict[str, int],
) -> int | None:
    """Look up the officially recommended qtyUnitCode for an HS code.

    Uses UN Comtrade HS.json's standardUnitAbbr field mapped through
    QuantityUnits.json. Returns None if the code has no standardUnitAbbr
    or the abbreviation is not mappable to a known qtyUnitCode.
    """
    official_hs = hs_by_code.get(code, {})
    official_abbr = str(official_hs.get("standardUnitAbbr", "") or "").strip()
    if not official_abbr or official_abbr.lower() in ("", "n/a"):
        return None
    return code_by_abbr.get(official_abbr.lower())


def verify_candidate_via_api(
    code: str,
    qty_unit: int,
    api_key: str,
    period_str: str,
) -> bool:
    """Call UN Comtrade getSUV API to verify a qtyUnitCode for a cmdCode.

    Uses the comtradeapicall.getSUV() function to actually retrieve SUV
    (Standard Unit Value) data from UN Comtrade. If the API returns non-empty
    results, the qtyUnitCode is considered valid for this cmdCode.
    """
    if not api_key or not HAS_COMTRADE_API:
        return False
    if qty_unit <= 0:
        return False
    if not period_str:
        period_str = ",".join(str(y) for y in DEFAULT_PERIOD_YEARS)
    try:
        df = comtradeapicall.getSUV(
            subscription_key=api_key,
            period=period_str,
            cmdCode=code,
            qtyUnitCode=qty_unit,
        )
        time.sleep(API_RATE_LIMIT_SECONDS)
        return df is not None and not df.empty
    except Exception:
        return False


def build_reference_maps(output_dir: Path, refresh: bool) -> tuple[dict[int, dict[str, Any]], dict[str, dict[str, Any]], dict[str, int]]:
    units_json = load_or_download_reference(
        "official_UNComtrade_QuantityUnits.json", QUANTITY_UNITS_URL, output_dir, refresh
    )
    hs_json = load_or_download_reference(
        "official_UNComtrade_HS.json", HS_REFERENCE_URL, output_dir, refresh
    )

    unit_by_code = {int(row["qtyCode"]): row for row in units_json.get("results", [])}
    hs_by_code = {str(row["id"]): row for row in hs_json.get("results", [])}
    code_by_abbr = {
        str(row["qtyAbbr"]).strip().lower(): int(row["qtyCode"])
        for row in units_json.get("results", [])
        if row.get("qtyAbbr") is not None
    }
    return unit_by_code, hs_by_code, code_by_abbr


def write_quantity_units_reference(unit_by_code: dict[int, dict[str, Any]], output_dir: Path) -> None:
    out = output_dir / "qty_unit_codes_reference.csv"
    with out.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=["qtyCode", "qtyAbbr", "qtyDescription"])
        writer.writeheader()
        for code in sorted(unit_by_code):
            writer.writerow(unit_by_code[code])


def scan_local_data(input_dir: Path, chunksize: int, target_codes: set[str]) -> tuple[
    dict[str, Counter[int]],
    dict[tuple[str, int], Counter[int]],
    dict[str, str],
    dict[int, int],
    int,
    list[str],
]:
    # 获取所有非隐藏的 csv 文件，文件名即为 cmdCode (如 260600.csv)
    all_csv_files = sorted(
        f for f in input_dir.glob("*.csv")
        if not f.name.startswith("._")
    )
    if not all_csv_files:
        raise FileNotFoundError(f"No CSV files found in {input_dir}")

    # 如果有目标 cmdCode 限定，只处理匹配的文件
    if target_codes:
        files = [
            f for f in all_csv_files
            if f.stem in target_codes
        ]
        if not files:
            raise FileNotFoundError(
                f"No CSV files matching target cmdCodes found in {input_dir}"
            )
    else:
        files = all_csv_files

    print(f"[1/4] 开始扫描本地数据...")
    print(f"  输入目录: {input_dir}")
    print(f"  发现 {len(all_csv_files)} 个 cmdCode 文件，筛选后处理 {len(files)} 个")
    print(f"  目标 cmdCode 数量: {len(target_codes) if target_codes else '(无限制)'}")
    print()

    cmd_unit_counts: dict[str, Counter[int]] = defaultdict(Counter)
    cmd_year_unit_counts: dict[tuple[str, int], Counter[int]] = defaultdict(Counter)
    cmd_desc: dict[str, str] = {}
    rows_by_year: dict[int, int] = {}
    total_rows = 0
    started = time.time()

    dtype = {
        "refYear": "Int64",
        "cmdCode": "string",
        "cmdDesc": "string",
        "qtyUnitCode": "Int64",
    }

    pbar = tqdm(files, desc="扫描 cmdCode 文件", unit="file", ncols=100)
    for fp in pbar:
        code_from_filename = fp.stem
        file_rows = 0
        year_counts: dict[int, int] = defaultdict(int)
        for chunk in pd.read_csv(
            fp,
            usecols=USECOLS,
            dtype=dtype,
            chunksize=chunksize,
            low_memory=False,
        ):
            chunk["cmdCode"] = chunk["cmdCode"].map(normalize_cmd_code)
            chunk = chunk[chunk["cmdCode"] != ""]
            if chunk.empty:
                continue

            file_rows += len(chunk)
            total_rows += len(chunk)

            for c, desc in (
                chunk.dropna(subset=["cmdDesc"])
                .drop_duplicates("cmdCode")[["cmdCode", "cmdDesc"]]
                .itertuples(index=False)
            ):
                if str(desc) not in ("", "<NA>", "nan"):
                    cmd_desc.setdefault(str(c), str(desc))

            grouped = chunk.groupby(["cmdCode", "refYear", "qtyUnitCode"], dropna=False).size()
            for (c, year, unit), count in grouped.items():
                unit_code = NA_UNIT_SENTINEL if pd.isna(unit) else int(unit)
                year_int = int(year)
                count_int = int(count)
                cmd_unit_counts[str(c)][unit_code] += count_int
                cmd_year_unit_counts[(str(c), year_int)][unit_code] += count_int
                year_counts[year_int] += count_int

        for year, count in year_counts.items():
            rows_by_year[year] = rows_by_year.get(year, 0) + count

        pbar.set_postfix_str(f"{code_from_filename}: {file_rows:,} rows")

    pbar.close()
    print(f"  扫描完成! 共处理 {len(files)} 个文件，{total_rows:,} 行记录，耗时 {time.time() - started:.1f}s")
    print()
    return cmd_unit_counts, cmd_year_unit_counts, cmd_desc, rows_by_year, total_rows, [str(p) for p in files]


def build_global_mapping(
    cmd_unit_counts: dict[str, Counter[int]],
    cmd_year_unit_counts: dict[tuple[str, int], Counter[int]],
    cmd_desc: dict[str, str],
    target_codes: set[str],
    unit_by_code: dict[int, dict[str, Any]],
    hs_by_code: dict[str, dict[str, Any]],
    code_by_abbr: dict[str, int],
    api_key: str = "",
    suv_failed_records: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    years_by_cmd: dict[str, set[int]] = defaultdict(set)
    observed_years_by_cmd_unit: dict[tuple[str, int], set[int]] = defaultdict(set)

    for (code, year), counter in cmd_year_unit_counts.items():
        years_by_cmd[code].add(year)
        for unit, count in counter.items():
            if count > 0 and unit not in (-1, NA_UNIT_SENTINEL):
                observed_years_by_cmd_unit[(code, unit)].add(year)

    rows: list[dict[str, Any]] = []
    mapping_codes = target_codes if target_codes else set(cmd_unit_counts)
    sorted_codes = sorted(mapping_codes)
    total_codes = len(sorted_codes)

    print(f"\n[2/4] 开始构建 cmdCode → qtyUnitCode 全局映射...")
    print(f"  待处理 cmdCode 数量: {total_codes}")
    if api_key:
        print(f"  SUV API 验证: 已启用 (API key 已提供)")
    else:
        print(f"  SUV API 验证: 已禁用 (未提供 API key)")
    print()

    started_global = time.time()
    verified_success = 0
    verified_failed = 0

    pbar = tqdm(sorted_codes, desc="构建全局映射", unit="cmdCode", ncols=100)
    for code in pbar:
        counter = cmd_unit_counts.get(code, Counter())
        candidates = rank_candidates(counter)
        official_hs = hs_by_code.get(code, {})
        official_abbr = str(official_hs.get("standardUnitAbbr", "") or "").strip()
        official_unit = code_by_abbr.get(official_abbr.lower())
        official_unit_code = get_official_unit_code(code, hs_by_code, code_by_abbr)
        official_hs_text = official_hs.get("text", "")
        notes = ""
        verification_detail = ""

        if candidates:
            # ── Priority chain: vote (frequency) + verify via UN Comtrade SUV API ──
            chosen_unit = None
            observed_count = 0
            source = "unresolved"
            best_candidate_unit, best_candidate_count = candidates[0]
            period_str = ",".join(str(y) for y in sorted(years_by_cmd.get(code, set())))

            if api_key and HAS_COMTRADE_API:
                # Real verification: call UN Comtrade getSUV API for each candidate
                for candidate_rank, (candidate_unit, candidate_count) in enumerate(candidates, 1):
                    pbar.set_postfix_str(f"{code} → 验证 qtyUnitCode={candidate_unit}")
                    is_valid = verify_candidate_via_api(
                        code, candidate_unit, api_key, period_str
                    )
                    if is_valid:
                        chosen_unit = candidate_unit
                        observed_count = candidate_count
                        source = "observed_mode_verified_via_api_suv"
                        verification_detail = (
                            f"Verified via UN Comtrade SUV API: "
                            f"cmdCode={code} qtyUnitCode={candidate_unit} returned data."
                        )
                        notes = (
                            "Voting (frequency) picked this unit; verified by "
                            "calling UN Comtrade getSUV API."
                        )
                        verified_success += 1
                        break
                    else:
                        verified_failed += 1
                        if suv_failed_records is not None:
                            suv_failed_records.append({
                                "cmdCode": code,
                                "qtyUnitCode": candidate_unit,
                                "qtyUnitAbbr": unit_by_code.get(candidate_unit, {}).get("qtyAbbr", ""),
                                "observed_rows": candidate_count,
                                "period": period_str,
                                "failure_type": "candidate_failed" if candidate_rank < len(candidates) else "all_candidates_failed",
                                "candidate_rank": candidate_rank,
                                "total_candidates": len(candidates),
                            })

            if chosen_unit is None and api_key and HAS_COMTRADE_API:
                # All candidates failed API verification
                chosen_unit = best_candidate_unit
                observed_count = best_candidate_count
                source = "observed_mode_api_verification_failed"
                verification_detail = (
                    f"All {len(candidates)} candidate(s) failed UN Comtrade "
                    f"SUV API verification; using most frequent candidate "
                    f"qtyUnitCode={chosen_unit}."
                )
                notes = (
                    "All candidates failed UN Comtrade SUV API verification; "
                    "falling back to most frequent local qtyUnitCode."
                )

            if chosen_unit is None and not (api_key and HAS_COMTRADE_API):
                # No API key or comtradeapicall not available — use most frequent
                chosen_unit = best_candidate_unit
                observed_count = best_candidate_count
                if not api_key:
                    source = "observed_mode_no_api_key"
                    verification_detail = (
                        "No UN Comtrade API key provided; "
                        "verification skipped, using most frequent candidate."
                    )
                    notes = (
                        "No API key provided; selected by frequency only. "
                        "Pass --api-key to enable SUV API verification."
                    )
                else:
                    source = "observed_mode_no_api_library"
                    verification_detail = (
                        "comtradeapicall library not installed; "
                        "verification skipped, using most frequent candidate."
                    )
                    notes = (
                        "comtradeapicall library not available; "
                        "selected by frequency only. "
                        "Install with: pip install comtradeapicall"
                    )
        else:
            # ── No local observed data, fall back to official references ────
            if official_unit is not None and official_unit != -1:
                chosen_unit = official_unit
                source = "official_hs_standard_unit"
                observed_count = 0
                notes = "No local non--1 qtyUnitCode observations; filled from UN Comtrade HS standardUnitAbbr."
            else:
                heading = code[:4]
                sibling_rows = [
                    row
                    for key, row in hs_by_code.items()
                    if key.isdigit()
                    and len(key) == 6
                    and key.startswith(heading)
                    and str(row.get("standardUnitAbbr", "")).strip().lower() not in {"", "n/a"}
                ]
                sibling_abbrs = {
                    str(row.get("standardUnitAbbr", "")).strip().lower()
                    for row in sibling_rows
                }
                if len(sibling_abbrs) == 1:
                    official_abbr = next(iter(sibling_abbrs))
                    official_unit = code_by_abbr.get(official_abbr)
                    if official_unit is not None and official_unit != -1:
                        chosen_unit = official_unit
                        source = "official_heading_consensus_standard_unit"
                        observed_count = 0
                        official_hs_text = (
                            f"{code} not found as exact UN Comtrade HS item; "
                            f"heading {heading} leaf items consistently use standardUnitAbbr={official_abbr}."
                        )
                        notes = (
                            "No local non--1 qtyUnitCode observations and no exact official HS item; "
                            "filled from official heading-level consensus across leaf items."
                        )
                    else:
                        chosen_unit = -1
                        source = "unresolved_no_official_unit"
                        notes = "No local non--1 observations and no usable official heading consensus mapping."
                else:
                    chosen_unit = -1
                    source = "unresolved_no_official_unit"
                    notes = "No local non--1 observations and no usable official standardUnitAbbr mapping."

        unit_row = unit_by_code.get(chosen_unit, {})
        non_missing_units = [
            unit for unit, count in counter.items() if unit not in (-1, NA_UNIT_SENTINEL) and count > 0
        ]
        non_missing_rows = sum(counter[unit] for unit in non_missing_units)
        minus1_rows = int(counter.get(-1, 0))
        na_rows = int(counter.get(NA_UNIT_SENTINEL, 0))
        chosen_years = sorted(observed_years_by_cmd_unit.get((code, chosen_unit), set()))
        rows.append(
            {
                "cmdCode": code,
                "cmdDesc_local": cmd_desc.get(code, ""),
                "recommended_qtyUnitCode": chosen_unit,
                "recommended_qtyUnitAbbr": unit_row.get("qtyAbbr", ""),
                "recommended_qtyUnitDescription": unit_row.get("qtyDescription", ""),
                "source": source,
                "observed_non_minus1_rows": non_missing_rows,
                "observed_minus1_rows": minus1_rows,
                "observed_null_unit_rows": na_rows,
                "observed_years": ",".join(map(str, sorted(years_by_cmd.get(code, set())))),
                "chosen_unit_observed_years": ",".join(map(str, chosen_years)),
                "chosen_unit_observed_rows": observed_count,
                "unit_conflict": len(non_missing_units) > 1,
                "observed_units_json": counter_to_json(counter),
                "candidates_ranked_json": (
                    json.dumps({str(u): c for u, c in candidates})
                    if candidates else "{}"
                ),
                "official_standardUnitCode": official_unit_code if official_unit_code is not None else "",
                "official_standardUnitAbbr": official_abbr,
                "official_hs_text": official_hs_text,
                "verification_detail": verification_detail,
                "notes": notes,
            }
        )

        pbar.set_postfix_str(f"{code} ✓")

    pbar.close()
    elapsed_global = time.time() - started_global
    print(f"  [2/4] 全局映射构建完成! 总耗时: {elapsed_global:.1f}s")
    if api_key and HAS_COMTRADE_API:
        print(f"  SUV API 验证统计: {verified_success}/{total_codes} 个 cmdCode 通过 API 验证, "
              f"共调用 API {verified_success + verified_failed} 次, 失败 {verified_failed} 次")
    print()

    return rows


def build_year_mapping(
    cmd_year_unit_counts: dict[tuple[str, int], Counter[int]],
    global_by_cmd: dict[str, dict[str, Any]],
    unit_by_code: dict[int, dict[str, Any]],
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for (code, year), counter in sorted(cmd_year_unit_counts.items()):
        yr_candidates = rank_candidates(counter)
        observed_unit = yr_candidates[0][0] if yr_candidates else None
        observed_count = yr_candidates[0][1] if yr_candidates else 0
        if observed_unit is None:
            final_unit = int(global_by_cmd[code]["recommended_qtyUnitCode"])
            source = "filled_from_cmd_global"
        else:
            final_unit = observed_unit
            source = "observed_year_mode"

        unit_row = unit_by_code.get(final_unit, {})
        observed_unit_row = unit_by_code.get(observed_unit or -1, {})
        non_missing_rows = sum(
            count for unit, count in counter.items() if unit not in (-1, NA_UNIT_SENTINEL)
        )

        rows.append(
            {
                "cmdCode": code,
                "refYear": year,
                "qtyUnitCode_observed_mode": "" if observed_unit is None else observed_unit,
                "qtyUnitAbbr_observed_mode": "" if observed_unit is None else observed_unit_row.get("qtyAbbr", ""),
                "qtyUnitCode_final": final_unit,
                "qtyUnitAbbr_final": unit_row.get("qtyAbbr", ""),
                "qtyUnitDescription_final": unit_row.get("qtyDescription", ""),
                "source": source,
                "global_source": global_by_cmd[code]["source"],
                "observed_non_minus1_rows": non_missing_rows,
                "observed_minus1_rows": int(counter.get(-1, 0)),
                "observed_null_unit_rows": int(counter.get(NA_UNIT_SENTINEL, 0)),
                "observed_units_json": counter_to_json(counter),
                "observed_mode_rows": observed_count,
            }
        )
    return rows


def build_observed_forms(
    cmd_unit_counts: dict[str, Counter[int]],
    cmd_year_unit_counts: dict[tuple[str, int], Counter[int]],
    global_by_cmd: dict[str, dict[str, Any]],
    unit_by_code: dict[int, dict[str, Any]],
    hs_by_code: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Write every observed non--1 qtyUnitCode form, not just the recommendation."""
    years_by_cmd_unit: dict[tuple[str, int], set[int]] = defaultdict(set)
    rows_by_cmd_unit: dict[tuple[str, int], int] = defaultdict(int)

    for (code, year), counter in cmd_year_unit_counts.items():
        for unit, count in counter.items():
            if unit not in (-1, NA_UNIT_SENTINEL) and count > 0:
                years_by_cmd_unit[(code, unit)].add(year)
                rows_by_cmd_unit[(code, unit)] += int(count)

    rows: list[dict[str, Any]] = []
    for code in sorted(global_by_cmd):
        global_row = global_by_cmd[code]
        recommended_unit = int(global_row["recommended_qtyUnitCode"])
        non_missing_total = int(global_row["observed_non_minus1_rows"])
        observed_units = [
            unit
            for unit, count in cmd_unit_counts.get(code, Counter()).items()
            if unit not in (-1, NA_UNIT_SENTINEL) and count > 0
        ]

        for unit in sorted(observed_units):
            unit_row = unit_by_code.get(unit, {})
            observed_rows = rows_by_cmd_unit[(code, unit)]
            rows.append(
                {
                    "cmdCode": code,
                    "cmdDesc_local": global_row["cmdDesc_local"],
                    "qtyUnitCode": unit,
                    "qtyUnitAbbr": unit_row.get("qtyAbbr", ""),
                    "qtyUnitDescription": unit_row.get("qtyDescription", ""),
                    "observed_rows": observed_rows,
                    "observed_years": ",".join(map(str, sorted(years_by_cmd_unit[(code, unit)]))),
                    "observed_year_count": len(years_by_cmd_unit[(code, unit)]),
                    "share_of_cmd_non_minus1_rows": (
                        observed_rows / non_missing_total if non_missing_total else 0
                    ),
                    "is_global_recommendation": unit == recommended_unit,
                    "global_recommended_qtyUnitCode": recommended_unit,
                    "global_source": global_row["source"],
                    "official_standardUnitAbbr": global_row["official_standardUnitAbbr"],
                    "official_hs_text": global_row["official_hs_text"],
                }
            )

        if not observed_units and global_row["source"].startswith("official_"):
            unit_row = unit_by_code.get(recommended_unit, {})
            official_hs = hs_by_code.get(code, {})
            rows.append(
                {
                    "cmdCode": code,
                    "cmdDesc_local": global_row["cmdDesc_local"],
                    "qtyUnitCode": recommended_unit,
                    "qtyUnitAbbr": unit_row.get("qtyAbbr", ""),
                    "qtyUnitDescription": unit_row.get("qtyDescription", ""),
                    "observed_rows": 0,
                    "observed_years": "",
                    "observed_year_count": 0,
                    "share_of_cmd_non_minus1_rows": 0,
                    "is_global_recommendation": True,
                    "global_recommended_qtyUnitCode": recommended_unit,
                    "global_source": global_row["source"],
                    "official_standardUnitAbbr": global_row["official_standardUnitAbbr"]
                    or official_hs.get("standardUnitAbbr", ""),
                    "official_hs_text": global_row["official_hs_text"] or official_hs.get("text", ""),
                }
            )

    return rows


def write_csv(path: Path, rows: list[dict[str, Any]]) -> None:
    if not rows:
        raise ValueError(f"No rows to write for {path}")
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)


def print_intro():
    print("=" * 60)
    print("cmdCode → qtyUnitCode 映射表构建脚本")
    print("=" * 60)
    print()
    print("【脚本用途】")
    print("  根据 UN Comtrade 历史贸易数据，为每个 cmdCode (HS 6位商品编码)")
    print("  确定最合适的 qtyUnitCode (计量单位代码)")
    print()
    print("【输出文件】")
    print("  cmdCode_qtyUnitCode_mapping.csv")
    print("  路径: <脚本目录>/map/cmdCode_qtyUnitCode_mapping.csv")
    print()
    print("【输出文件用途】")
    print("  该 CSV 文件包含以下关键字段:")
    print("  - cmdCode: 商品代码 (HS 6位编码)")
    print("  - recommended_qtyUnitCode: 推荐的计量单位代码")
    print("  - recommended_qtyUnitAbbr: 计量单位缩写 (如 'kg', 'm' 等)")
    print("  - observed_units_json: 该 cmdCode 在历史数据中出现的所有计量单位及其频次")
    print()
    print("  此文件会被 getSUV.py 脚本使用，用于确定获取 SUV (标准单价) 数据时")
    print("  应该使用哪个计量单位进行查询")
    print()
    print("=" * 60)
    print()


def main() -> int:
    print_intro()
    
    parser = argparse.ArgumentParser()
    parser.add_argument("--input-dir", type=Path, default=DEFAULT_INPUT_DIR)
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT_DIR)
    parser.add_argument("--target-file", type=Path, default=None, dest="target_file",
                        help=f"cmdCode 列表文件路径，默认使用 {DEFAULT_TARGET_FILE}")
    parser.add_argument("--chunksize", type=int, default=DEFAULT_CHUNKSIZE)
    parser.add_argument("--refresh-official", action="store_true")
    parser.add_argument("--api-key", type=str, default=DEFAULT_API_KEY,
                        help="UN Comtrade API subscription key for SUV verification. "
                             "When provided, each candidate qtyUnitCode is verified by "
                             "calling comtradeapicall.getSUV() to confirm it returns data.")
    parser.add_argument("--incremental", action="store_true",
                        help="增量模式：跳过已有映射的 cmdCode，仅处理新增项")
    args = parser.parse_args()

    target_file = args.target_file or DEFAULT_TARGET_FILE

    args.output_dir.mkdir(parents=True, exist_ok=True)
    target_codes = load_target_codes(target_file)
    print(f'已加载 {len(target_codes)} 个目标 cmdCode')

    # ── 增量模式：加载已有映射，跳过已处理的 cmdCode ──
    existing_rows: list[dict[str, Any]] = []
    existing_codes: set[str] = set()
    output_file = args.output_dir / DEFAULT_MAPPING_FILENAME

    if args.incremental and output_file.exists():
        with output_file.open("r", encoding="utf-8-sig") as f:
            reader = csv.DictReader(f)
            for row in reader:
                existing_rows.append(row)
                code = row.get("cmdCode", "").strip()
                if code:
                    existing_codes.add(code)
        print(f'[增量模式] 已有 {len(existing_codes)} 个 cmdCode 映射，将跳过')

    # 从目标集合中移除已映射的 cmdCode
    new_target_codes = target_codes - existing_codes
    skipped = len(target_codes) - len(new_target_codes)
    if skipped > 0:
        print(f'[增量模式] 跳过 {skipped} 个已映射 cmdCode，剩余 {len(new_target_codes)} 个待处理')
    target_codes = new_target_codes

    if not target_codes:
        print('[增量模式] 所有 cmdCode 均已有映射，无需处理')
        return 0

    unit_by_code, hs_by_code, code_by_abbr = build_reference_maps(
        args.output_dir, args.refresh_official
    )

    (
        cmd_unit_counts,
        cmd_year_unit_counts,
        cmd_desc,
        _rows_by_year,
        total_rows,
        _input_files,
    ) = scan_local_data(args.input_dir, args.chunksize, target_codes)
    del _rows_by_year, _input_files

    suv_failed_records: list[dict[str, Any]] = []
    global_rows = build_global_mapping(
        cmd_unit_counts,
        cmd_year_unit_counts,
        cmd_desc,
        target_codes,
        unit_by_code,
        hs_by_code,
        code_by_abbr,
        api_key=args.api_key,
        suv_failed_records=suv_failed_records,
    )
    # global_by_cmd 仅在辅助文件生成函数中使用，目前已禁用
    # global_by_cmd = {row["cmdCode"]: row for row in global_rows}

    # ============================================================
    # 仅保留一份主表 CSV 作为最终输出，其他辅助文件已禁用
    # ============================================================
    # year_rows = build_year_mapping(cmd_year_unit_counts, global_by_cmd, unit_by_code)
    # observed_form_rows = build_observed_forms(
    #     cmd_unit_counts, cmd_year_unit_counts, global_by_cmd, unit_by_code, hs_by_code
    # )
    # fallback_rows = [row for row in global_rows if not row["source"].startswith("observed_")]

    # write_csv(args.output_dir / "target_cmdCodes_from_demand_lists.csv", target_rows)
    output_file = args.output_dir / DEFAULT_MAPPING_FILENAME
    # 合并已有行和新行
    merged_rows = existing_rows + global_rows
    write_csv(output_file, merged_rows)
    # write_csv(args.output_dir / "cmdCode_year_qtyUnitCode_mapping.csv", year_rows)
    # write_csv(args.output_dir / "cmdCode_qtyUnitCode_observed_forms.csv", observed_form_rows)
    # write_csv(args.output_dir / "cmdCode_official_fallback_rows.csv", fallback_rows)

    print(f"\n主表已保存至: {output_file.resolve()}")
    print(f"本批次新增 {len(global_rows)} 个 cmdCode，合计 {len(merged_rows)} 个，扫描 {total_rows:,} 行记录")

    # ── SUV API 验证失败记录日志 ──
    if suv_failed_records and args.api_key and HAS_COMTRADE_API:
        log_path = args.output_dir / "log.txt"
        timestamp = time.strftime("%Y-%m-%d %H:%M:%S")
        with log_path.open("w", encoding="utf-8") as f:
            f.write(f"UN Comtrade SUV API 验证失败记录\n")
            f.write(f"生成时间: {timestamp}\n")
            f.write(f"输入目录: {args.input_dir}\n")
            f.write(f"失败总数: {len(suv_failed_records)}\n")
            f.write("=" * 100 + "\n")
            f.write(f"{'cmdCode':<10} {'qtyUnitCode':<12} {'qtyUnitAbbr':<12} "
                    f"{'observed_rows':<14} {'failure_type':<24} {'candidate_rank/total':<20}\n")
            f.write("=" * 100 + "\n")
            for rec in sorted(suv_failed_records, key=lambda r: (r["cmdCode"], r["qtyUnitCode"])):
                rank_info = f"{rec['candidate_rank']}/{rec['total_candidates']}"
                f.write(f"{rec['cmdCode']:<10} {rec['qtyUnitCode']:<12} {rec['qtyUnitAbbr']:<12} "
                        f"{rec['observed_rows']:<14} {rec['failure_type']:<24} {rank_info:<20}\n")
            f.write("=" * 100 + "\n")
        print(f"SUV API 失败记录已保存至: {log_path.resolve()}")
    elif suv_failed_records and not (args.api_key and HAS_COMTRADE_API):
        print("SUV API 验证未启用（未提供 API key 或 comtradeapicall 库不可用），跳过失败日志。")
    else:
        print("SUV API 验证全部通过！")

    return 0


if __name__ == "__main__":
    sys.exit(main())
