#!/usr/bin/env python3
"""
9-sort-by-cmdCode: 清洗后数据按 cmdCode 重新分类

功能：
  读取 8-keep-export 输出的 CSV，按 cmdCode 字段分组，
  每个 cmdCode 输出一个独立 CSV（保持与输入完全相同的列）。

背景：
  6-hs-conversion 步骤会因 HS 版本变化把不同 cmdCode 合并到同一文件
  （例如 843050_clean_reflow_cleaned_to_H6.csv 实际包含 843050/854939/854931）。
  本步骤在流水线的最后做一次"按 cmdCode 归类"，输出干净、按 cmdCode 切分的目录。

使用方式：
  python sort_by_cmdCode.py --input <8-keep-export 目录> --output-dir <output/9-sort-by-cmdCode>
"""

from __future__ import annotations

import argparse
import logging
import shutil
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

import pandas as pd
from tqdm import tqdm

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger("sort_by_cmdcode")

CHUNK_SIZE = 800_000
FINAL_NUMERIC_COLUMNS = ("netWgt", "primaryValue", "qty")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="将 8-keep-export 输出按 cmdCode 重新分类",
    )
    parser.add_argument(
        "--input", type=Path, required=True,
        help="输入目录 (8-keep-export 输出)",
    )
    parser.add_argument(
        "--output-dir", type=Path, required=True,
        help="输出目录 (output/9-sort-by-cmdCode)",
    )
    parser.add_argument(
        "--chunk-size", type=int, default=CHUNK_SIZE,
        help=f"pandas 分块行数，默认 {CHUNK_SIZE}",
    )
    return parser.parse_args()


def collect_input_files(input_dir: Path) -> list[Path]:
    files = sorted(
        f for f in input_dir.glob("*.csv")
        if not f.name.startswith("._")
    )
    if not files:
        raise FileNotFoundError(f"目录 {input_dir} 中没有 CSV 文件")
    return files


def prepare_output_dir(output_dir: Path) -> None:
    if output_dir.exists():
        shutil.rmtree(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)


def _normalize_cmdcode(value) -> str:
    """归一化 cmdCode：去除浮点后缀、补齐 6 位"""
    if value is None:
        return ""
    text = str(value).strip()
    if not text or text.lower() == "nan":
        return ""
    if text.endswith(".0") and text[:-2].isdigit():
        text = text[:-2]
    if text.isdigit() and len(text) <= 6:
        return text.zfill(6)
    return text


def _format_final_number(value) -> str:
    """Final CSV display format: keep up to 6 decimals without padding integers."""
    if pd.isna(value):
        return ""
    numeric = float(value)
    if numeric != 0 and abs(numeric) < 0.0000005:
        numeric = 0.000001 if numeric > 0 else -0.000001
    text = f"{numeric:.6f}".rstrip("0").rstrip(".")
    return "0" if text == "-0" else text


def _format_final_numeric_columns(df: pd.DataFrame) -> pd.DataFrame:
    """Format final trade measures without changing sorting/grouping logic."""
    result = df.copy()
    for col in FINAL_NUMERIC_COLUMNS:
        if col not in result.columns:
            continue
        numeric = pd.to_numeric(result[col], errors="coerce")
        result[col] = numeric.map(_format_final_number)
    return result


def process_input_file(
    file_path: Path, output_dir: Path, chunk_size: int
) -> tuple[int, set[str]]:
    """读取单个 CSV，按 cmdCode 分组追加到对应输出文件，返回 (写入行数, cmdCode 集合)"""
    rows_written = 0
    unique_cmds: set[str] = set()

    # 只对 ID/编码类字段强制字符串，避免被转 float；数值字段 (netWgt/qty/primaryValue 等)
    # 让 pandas 自动推断为数值类型，WPS/Excel 打开后可正常排序与求和。
    string_columns = {
        "cmdCode", "reporterCode", "partnerCode", "partner2Code",
        "refPeriodId", "refMonth", "period", "flowCode",
        "classificationCode", "classificationSearchCode", "isOriginalClassification",
        "aggrLevel", "isLeaf", "customsCode", "mosCode", "motCode",
        "qtyUnitCode", "altQtyUnitCode", "qtyUnitAbbr", "altQtyUnitAbbr",
        "isQtyEstimated", "isAltQtyEstimated", "isNetWgtEstimated",
        "isGrossWgtEstimated", "isReported", "isAggregate",
        "isRawPV", "isRawQty", "isRawNetWgt", "legacyEstimationFlag",
        "reporterISO", "partnerISO", "partner2ISO",
        "reporterDesc", "partnerDesc", "partner2Desc", "cmdDesc",
        "flowDesc", "motDesc", "customsDesc", "freqCode", "typeCode",
    }

    # 先 peek 表头，构造只包含存在列的 dtype 字典
    header_df = pd.read_csv(file_path, nrows=0)
    dtype_map = {c: str for c in header_df.columns if c in string_columns}

    reader = pd.read_csv(
        file_path,
        dtype=dtype_map,
        chunksize=chunk_size,
        low_memory=False,
    )

    for chunk in tqdm(reader, desc=file_path.stem, unit="chunk"):
        if "cmdCode" not in chunk.columns:
            logger.warning(f"{file_path.name} 缺少 cmdCode 列，跳过")
            continue

        # 强制把 ID/编码类字段转回字符串（防止 pandas 推断为 int/float）
        for col in dtype_map.keys():
            if col in chunk.columns:
                chunk[col] = chunk[col].astype("string").fillna("").str.strip()

        # 归一化 cmdCode：去浮点后缀、补齐 6 位
        chunk["cmdCode"] = chunk["cmdCode"].map(_normalize_cmdcode)
        chunk = chunk[chunk["cmdCode"] != ""]
        if chunk.empty:
            continue

        # 保留与输入完全相同的列顺序
        for cmd_code, group in chunk.groupby("cmdCode", sort=False):
            out_path = output_dir / f"{cmd_code}.csv"
            file_exists = out_path.exists()
            group = _format_final_numeric_columns(group)
            group.to_csv(out_path, mode="a", index=False, header=not file_exists)
            unique_cmds.add(cmd_code)

        rows_written += len(chunk)

    return rows_written, unique_cmds


def main() -> None:
    args = parse_args()

    input_dir: Path = args.input
    output_dir: Path = args.output_dir

    if not input_dir.exists():
        raise FileNotFoundError(f"输入目录不存在: {input_dir}")

    print("=" * 72)
    print("9-sort-by-cmdCode: 按 cmdCode 重新分类")
    print("=" * 72)
    print(f"输入目录: {input_dir}")
    print(f"输出目录: {output_dir}")

    files = collect_input_files(input_dir)
    print(f"共找到 {len(files)} 个 CSV 文件\n")

    prepare_output_dir(output_dir)

    total_rows = 0
    all_cmds: set[str] = set()

    # 文件数 <= 4 时用单进程，避免多进程开销
    workers = min(len(files), 4) if len(files) > 1 else 1
    if workers > 1:
        with ProcessPoolExecutor(max_workers=workers) as executor:
            futures = {
                executor.submit(process_input_file, f, output_dir, args.chunk_size): f
                for f in files
            }
            for future in tqdm(as_completed(futures), total=len(futures), desc="files"):
                rows, cmds = future.result()
                total_rows += rows
                all_cmds.update(cmds)
    else:
        for f in files:
            rows, cmds = process_input_file(f, output_dir, args.chunk_size)
            total_rows += rows
            all_cmds.update(cmds)

    print()
    print("=" * 72)
    print("完成")
    print("=" * 72)
    print(f"处理文件:    {len(files)}")
    print(f"总写入行数:  {total_rows:,}")
    print(f"cmdCode 数:  {len(all_cmds)}")
    print(f"输出目录:    {output_dir}")


if __name__ == "__main__":
    main()
