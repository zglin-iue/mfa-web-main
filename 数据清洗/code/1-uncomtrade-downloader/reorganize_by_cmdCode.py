#!/usr/bin/env python3
"""
将 CSV 文件按 cmdCode 重组为按商品维度组织的 CSV 文件。

支持两种输入形式：
  1. 单个 CSV 文件 → 按其中的 cmdCode 拆分
  2. 文件夹         → 将该文件夹下所有 CSV 文件合并后按 cmdCode 拆分

输出为 sort_by_cmdCode 目录，其中每个 cmdCode 对应一个 CSV 文件。
"""

from __future__ import annotations

import argparse
import gc
import shutil
import time
from pathlib import Path

import pandas as pd
from tqdm import tqdm


CHUNK_SIZE = 800_000


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="将 CSV 文件按 cmdCode 重组为商品维度 CSV",
    )
    parser.add_argument(
        "--input", type=Path,
        help="输入路径（单个 CSV 文件或包含 CSV 的文件夹）",
    )
    parser.add_argument(
        "--output", type=Path,
        help="输出目录路径",
    )
    parser.add_argument(
        "--chunk-size", type=int, default=CHUNK_SIZE,
        help=f"pandas 分块行数，默认 {CHUNK_SIZE}",
    )
    parser.add_argument(
        "--keep-build-dir", action="store_true",
        help="调试用：完成后保留构建目录，不替换正式输出目录",
    )
    return parser.parse_args()


def strip_quotes(text: str) -> str:
    """去掉路径两端的单引号或双引号"""
    text = text.strip()
    if len(text) >= 2 and text[0] == text[-1] and text[0] in ("'", '"'):
        return text[1:-1]
    return text


def collect_input_files(input_path: Path) -> list[Path]:
    if input_path.is_file():
        return [input_path]
    elif input_path.is_dir():
        # 收集CSV和XLSX文件
        csv_files = list(input_path.glob("*.csv"))
        xlsx_files = list(input_path.glob("*.xlsx"))
        files = sorted(
            f for f in csv_files + xlsx_files
            if not f.name.startswith("._")
        )
        if not files:
            raise FileNotFoundError(f"目录 {input_path} 中没有 CSV 或 XLSX 文件")
        return files
    else:
        raise FileNotFoundError(f"路径不存在: {input_path}")


def prepare_output_dir(output_dir: Path) -> None:
    if output_dir.exists():
        shutil.rmtree(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)


def normalize_cmdcode_series(series: pd.Series) -> pd.Series:
    values = series.astype("string").str.strip()
    return values.fillna("")


def append_group_to_csv(group: pd.DataFrame, out_path: Path) -> None:
    file_exists = out_path.exists()
    group.to_csv(out_path, mode="a", index=False, header=not file_exists)


def process_input_file(
    file_path: Path, output_dir: Path, chunk_size: int
) -> tuple[int, set[str]]:
    rows_written = 0
    unique_cmds: set[str] = set()

    # 根据文件扩展名选择读取方式
    if file_path.suffix.lower() == '.csv':
        reader = pd.read_csv(
            file_path,
            dtype={
                "cmdCode": str,
                "partner2ISO": str,
                "partner2Desc": str,
            },
            chunksize=chunk_size,
            low_memory=True,
        )
        chunks = reader
    elif file_path.suffix.lower() == '.xlsx':
        # Excel文件不支持分块读取，一次性读取
        df = pd.read_excel(
            file_path,
            dtype={
                "cmdCode": str,
                "partner2ISO": str,
                "partner2Desc": str,
            }
        )
        # 模拟分块读取的迭代器
        chunks = [df[i:i+chunk_size] for i in range(0, len(df), chunk_size)]
    else:
        raise ValueError(f"不支持的文件格式: {file_path.suffix}")

    for chunk in tqdm(chunks, desc=file_path.stem, unit="chunk"):
        chunk["cmdCode"] = normalize_cmdcode_series(chunk["cmdCode"])
        chunk = chunk[chunk["cmdCode"] != ""]
        if chunk.empty:
            continue

        for cmd_code, group in chunk.groupby("cmdCode", sort=False):
            out_path = output_dir / f"{cmd_code}.csv"
            append_group_to_csv(group, out_path)
            unique_cmds.add(str(cmd_code))

        rows_written += len(chunk)

    return rows_written, unique_cmds


def main() -> None:
    args = parse_args()

    print("=" * 72)
    print("CSV 按 cmdCode 重组工具")
    print("=" * 72)
    print()
    print("说明: 输入可以是单个 CSV 文件，也可以是包含多个 CSV 的文件夹。")
    print("      程序会按 cmdCode 列将所有记录分组输出。")
    print()

    # ── 交互式输入输入路径 ──
    if args.input:
        input_path = args.input
        print(f"输入路径 (来自命令行参数): {input_path}")
    else:
        raw = strip_quotes(
            input("请输入输入路径（单个 CSV 文件或包含 CSV 的文件夹）: ")
        )
        if not raw:
            raise ValueError("输入路径不能为空")
        input_path = Path(raw)

    if not input_path.exists():
        raise FileNotFoundError(f"路径不存在: {input_path}")

    files = collect_input_files(input_path)
    print(f"  共找到 {len(files)} 个 CSV 文件")
    print()

    # ── 交互式输入输出路径 ──
    # 基于脚本文件所在目录的绝对路径，跨设备可移植
    SCRIPT_DIR = Path(__file__).parent
    PROJECT_ROOT = SCRIPT_DIR.parent.parent
    DEFAULT_OUTPUT_DIR = PROJECT_ROOT / "output/1-download/sort_by_cmdCode"
    
    if args.output:
        output_dir = args.output
        print(f"输出路径 (来自命令行参数): {output_dir}")
    else:
        print(f"使用默认输出路径: {DEFAULT_OUTPUT_DIR}")
        output_dir = DEFAULT_OUTPUT_DIR

    build_dir = output_dir.parent / f"{output_dir.name}__building"

    print()
    print("=" * 72)
    print("按 cmdCode 重组 CSV 数据")
    print("=" * 72)
    print(f"输入 : {input_path}")
    print(f"文件数 : {len(files)}")
    print(f"输出 : {output_dir}")
    print(f"构建 : {build_dir}")
    print(f"chunk size: {args.chunk_size:,}")

    prepare_output_dir(build_dir)

    total_rows = 0
    seen_cmds: set[str] = set()
    start_time = time.time()

    for file_path in files:
        file_start = time.time()
        file_rows, file_cmds = process_input_file(file_path, build_dir, args.chunk_size)
        total_rows += file_rows

        for csv_path in build_dir.glob("*.csv"):
            seen_cmds.add(csv_path.stem)

        elapsed = time.time() - file_start
        print(
            f"  完成 {file_path.name}: 写入 {file_rows:,} 行, "
            f"涉及 {len(file_cmds):,} 个 cmdCode, 耗时 {elapsed:.1f}s"
        )
        gc.collect()

    elapsed_total = time.time() - start_time
    print(f"\n构建完成: {len(seen_cmds):,} 个 cmdCode 文件, 共 {total_rows:,} 行")
    print(f"总耗时: {elapsed_total / 60:.1f} 分钟")

    if args.keep_build_dir:
        print(f"保留构建目录用于检查: {build_dir}")
        return

    if output_dir.exists():
        shutil.rmtree(output_dir)
    build_dir.rename(output_dir)
    print(f"已替换输出目录: {output_dir}")


if __name__ == "__main__":
    main()
