from pathlib import Path
import hashlib
import json
import pandas as pd


def md5_file(path: Path) -> str:
    h = hashlib.md5()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def read_csv_as_str(path: Path) -> pd.DataFrame:
    """
    用字符串方式读取，避免 pandas 自动推断类型造成虚假差异。
    例如 001、1.0、空值等都按原始文本逻辑比较。
    """
    return pd.read_csv(
        path,
        dtype=str,
        keep_default_na=False,
        na_filter=False,
        encoding="utf-8-sig",
    )


def is_valid_csv_file(path: Path) -> bool:
    """
    判断是否为有效 CSV 文件。
    排除 macOS 自动生成的资源分叉文件，例如：
    ._260600_clean.csv
    """
    return (
        path.is_file()
        and path.suffix.lower() == ".csv"
        and not path.name.startswith("._")
    )


def ask_path(prompt_text: str) -> Path:
    while True:
        raw = input(prompt_text).strip().strip('"').strip("'")
        if raw:
            return Path(raw).expanduser()


def ask_mode() -> str:
    print("请选择比较模式：")
    print("  1 = 单文件 CSV 比较")
    print("  2 = 文件夹同名 CSV 批量比较")

    while True:
        choice = input("请输入 1 或 2：").strip()
        if choice == "1":
            return "file"
        if choice == "2":
            return "folder"
        print("输入无效，请重新输入 1 或 2。")


def ask_output_dir() -> Path:
    raw = input("请输入报告输出目录，直接回车默认为 compare_result：").strip().strip('"').strip("'")
    if not raw:
        raw = "compare_result"
    return Path(raw).expanduser()


def ask_max_diff_rows() -> int:
    raw = input("请输入每个文件最多输出多少条差异明细，直接回车默认为 1000：").strip()
    if not raw:
        return 1000

    try:
        value = int(raw)
        if value <= 0:
            print("输入值小于等于 0，已使用默认值 1000。")
            return 1000
        return value
    except ValueError:
        print("输入不是整数，已使用默认值 1000。")
        return 1000


def compare_one_csv(
    left_file: Path,
    right_file: Path,
    diff_dir: Path,
    max_diff_rows: int = 1000,
) -> dict:
    result = {
        "file_name": left_file.name,
        "left_file": str(left_file),
        "right_file": str(right_file),
        "status": "UNKNOWN",
        "left_rows": None,
        "right_rows": None,
        "left_cols": None,
        "right_cols": None,
        "columns_equal": False,
        "shape_equal": False,
        "data_equal": False,
        "md5_equal": False,
        "left_md5": None,
        "right_md5": None,
        "diff_cell_count": None,
        "diff_column_count": None,
        "diff_columns": "",
        "diff_detail_file": "",
        "error": "",
    }

    try:
        result["left_md5"] = md5_file(left_file)
        result["right_md5"] = md5_file(right_file)
        result["md5_equal"] = result["left_md5"] == result["right_md5"]

        df_left = read_csv_as_str(left_file)
        df_right = read_csv_as_str(right_file)

        result["left_rows"], result["left_cols"] = df_left.shape
        result["right_rows"], result["right_cols"] = df_right.shape

        result["shape_equal"] = df_left.shape == df_right.shape
        result["columns_equal"] = list(df_left.columns) == list(df_right.columns)

        if not result["shape_equal"]:
            result["status"] = "DIFF_SHAPE"
            return result

        if not result["columns_equal"]:
            result["status"] = "DIFF_COLUMNS"

            left_cols = list(df_left.columns)
            right_cols = list(df_right.columns)

            max_len = max(len(left_cols), len(right_cols))
            rows = []

            for i in range(max_len):
                left_col = left_cols[i] if i < len(left_cols) else ""
                right_col = right_cols[i] if i < len(right_cols) else ""

                rows.append({
                    "position": i,
                    "left_column": left_col,
                    "right_column": right_col,
                    "same": left_col == right_col,
                })

            diff_file = diff_dir / f"{left_file.stem}__column_diff.csv"
            pd.DataFrame(rows).to_csv(diff_file, index=False, encoding="utf-8-sig")

            result["diff_detail_file"] = str(diff_file)
            return result

        neq = df_left.ne(df_right)
        diff_cell_count = int(neq.to_numpy().sum())

        result["diff_cell_count"] = diff_cell_count
        result["data_equal"] = diff_cell_count == 0

        if diff_cell_count == 0:
            result["status"] = "IDENTICAL"
            return result

        diff_columns = neq.columns[neq.any(axis=0)].tolist()

        result["diff_column_count"] = len(diff_columns)
        result["diff_columns"] = "|".join(diff_columns)
        result["status"] = "DIFF_DATA"

        detail_rows = []
        diff_positions = neq.stack()
        diff_positions = diff_positions[diff_positions].index.tolist()

        for row_idx, col in diff_positions[:max_diff_rows]:
            detail_rows.append({
                "row_index": row_idx,
                "column": col,
                "left_value": df_left.at[row_idx, col],
                "right_value": df_right.at[row_idx, col],
            })

        diff_file = diff_dir / f"{left_file.stem}__cell_diff.csv"
        pd.DataFrame(detail_rows).to_csv(diff_file, index=False, encoding="utf-8-sig")

        result["diff_detail_file"] = str(diff_file)
        return result

    except Exception as e:
        result["status"] = "ERROR"
        result["error"] = repr(e)
        return result


def compare_single_file(
    left_file: Path,
    right_file: Path,
    output_dir: Path,
    max_diff_rows: int,
) -> list[dict]:
    if not left_file.exists():
        raise FileNotFoundError(f"左侧文件不存在：{left_file}")

    if not right_file.exists():
        raise FileNotFoundError(f"右侧文件不存在：{right_file}")

    if not left_file.is_file():
        raise ValueError(f"左侧路径不是文件：{left_file}")

    if not right_file.is_file():
        raise ValueError(f"右侧路径不是文件：{right_file}")

    if left_file.name.startswith("._") or right_file.name.startswith("._"):
        raise ValueError("输入文件是 macOS 资源分叉文件，文件名以 ._ 开头，请选择真实 CSV 文件。")

    if left_file.suffix.lower() != ".csv" or right_file.suffix.lower() != ".csv":
        raise ValueError("单文件比较模式下，左右两侧都必须是 .csv 文件。")

    output_dir.mkdir(parents=True, exist_ok=True)

    diff_dir = output_dir / "diff_details"
    diff_dir.mkdir(parents=True, exist_ok=True)

    return [
        compare_one_csv(
            left_file=left_file,
            right_file=right_file,
            diff_dir=diff_dir,
            max_diff_rows=max_diff_rows,
        )
    ]


def compare_folder(
    left_dir: Path,
    right_dir: Path,
    output_dir: Path,
    max_diff_rows: int,
) -> list[dict]:
    if not left_dir.exists():
        raise FileNotFoundError(f"左侧文件夹不存在：{left_dir}")

    if not right_dir.exists():
        raise FileNotFoundError(f"右侧文件夹不存在：{right_dir}")

    if not left_dir.is_dir():
        raise NotADirectoryError(f"左侧路径不是文件夹：{left_dir}")

    if not right_dir.is_dir():
        raise NotADirectoryError(f"右侧路径不是文件夹：{right_dir}")

    output_dir.mkdir(parents=True, exist_ok=True)

    diff_dir = output_dir / "diff_details"
    diff_dir.mkdir(parents=True, exist_ok=True)

    left_files = {
        p.name: p
        for p in left_dir.iterdir()
        if is_valid_csv_file(p)
    }

    right_files = {
        p.name: p
        for p in right_dir.iterdir()
        if is_valid_csv_file(p)
    }

    all_names = sorted(set(left_files) | set(right_files))

    results = []

    for idx, name in enumerate(all_names, start=1):
        print(f"[{idx}/{len(all_names)}] 正在比较：{name}")

        left_file = left_files.get(name)
        right_file = right_files.get(name)

        if left_file is None:
            results.append({
                "file_name": name,
                "left_file": "",
                "right_file": str(right_file),
                "status": "ONLY_IN_RIGHT",
                "left_rows": None,
                "right_rows": None,
                "left_cols": None,
                "right_cols": None,
                "columns_equal": False,
                "shape_equal": False,
                "data_equal": False,
                "md5_equal": False,
                "left_md5": "",
                "right_md5": md5_file(right_file),
                "diff_cell_count": None,
                "diff_column_count": None,
                "diff_columns": "",
                "diff_detail_file": "",
                "error": "",
            })
            continue

        if right_file is None:
            results.append({
                "file_name": name,
                "left_file": str(left_file),
                "right_file": "",
                "status": "ONLY_IN_LEFT",
                "left_rows": None,
                "right_rows": None,
                "left_cols": None,
                "right_cols": None,
                "columns_equal": False,
                "shape_equal": False,
                "data_equal": False,
                "md5_equal": False,
                "left_md5": md5_file(left_file),
                "right_md5": "",
                "diff_cell_count": None,
                "diff_column_count": None,
                "diff_columns": "",
                "diff_detail_file": "",
                "error": "",
            })
            continue

        results.append(
            compare_one_csv(
                left_file=left_file,
                right_file=right_file,
                diff_dir=diff_dir,
                max_diff_rows=max_diff_rows,
            )
        )

    return results


def write_reports(results: list[dict], output_dir: Path):
    output_dir.mkdir(parents=True, exist_ok=True)

    summary_file = output_dir / "compare_summary.csv"
    summary_json = output_dir / "compare_summary.json"

    df = pd.DataFrame(results)
    df.to_csv(summary_file, index=False, encoding="utf-8-sig")

    status_counts = df["status"].value_counts(dropna=False).to_dict() if len(df) else {}

    report = {
        "total_files": len(results),
        "status_counts": status_counts,
        "all_identical": (
            len(results) > 0
            and all(item["status"] == "IDENTICAL" for item in results)
        ),
        "summary_csv": str(summary_file),
        "summary_json": str(summary_json),
        "diff_details_dir": str(output_dir / "diff_details"),
    }

    with summary_json.open("w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)

    print("\n========== 比较完成 ==========")
    print(f"总文件数：{report['total_files']}")

    print("状态统计：")
    if status_counts:
        for k, v in status_counts.items():
            print(f"  {k}: {v}")
    else:
        print("  无可比较 CSV 文件")

    print(f"\n汇总 CSV：{summary_file}")
    print(f"汇总 JSON：{summary_json}")
    print(f"差异明细目录：{output_dir / 'diff_details'}")

    if report["all_identical"]:
        print("\n结论：所有 CSV 完全一致。")
    else:
        print("\n结论：存在不一致文件，或存在只在一侧出现的文件。请查看 compare_summary.csv 和 diff_details 目录。")


def main():
    print("========== CSV 输出一致性比较工具 ==========\n")

    mode = ask_mode()

    if mode == "file":
        left = ask_path("请输入左侧 CSV 文件路径：")
        right = ask_path("请输入右侧 CSV 文件路径：")
    else:
        left = ask_path("请输入左侧文件夹路径：")
        right = ask_path("请输入右侧文件夹路径：")

    output_dir = ask_output_dir()
    max_diff_rows = ask_max_diff_rows()

    print("\n========== 当前配置 ==========")
    print(f"比较模式：{'单文件比较' if mode == 'file' else '文件夹批量比较'}")
    print(f"左侧路径：{left}")
    print(f"右侧路径：{right}")
    print(f"报告输出目录：{output_dir}")
    print(f"每个文件最多输出差异明细：{max_diff_rows}")

    confirm = input("\n确认开始比较？输入 y 开始，其他任意键退出：").strip().lower()
    if confirm != "y":
        print("已取消。")
        return

    if mode == "file":
        results = compare_single_file(
            left_file=left,
            right_file=right,
            output_dir=output_dir,
            max_diff_rows=max_diff_rows,
        )
    else:
        results = compare_folder(
            left_dir=left,
            right_dir=right,
            output_dir=output_dir,
            max_diff_rows=max_diff_rows,
        )

    write_reports(results, output_dir)


if __name__ == "__main__":
    main()