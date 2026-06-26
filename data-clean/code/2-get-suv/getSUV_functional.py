"""批量获取 UN Comtrade SUV (Standard Unit Values) 数据。

默认从 all_unique_cmdCode.csv 读取所有 cmdCode；也支持从按 cmdCode
分类的输入目录中直接读取文件名作为 cmdCode。
根据 cmdCode_qtyUnitCode_mapping.csv 中的 recommended_qtyUnitCode 和
observed_units_json 确定每个 cmdCode 的 qtyUnitCode 优先级，按优先级
尝试获取 SUV 数据，每个 cmdCode 一次性请求 2005-2025 全部年份，
最终汇总输出 CSV 至 suv-map 目录。

本文件同时支持两种用法：
1. 作为脚本直接运行：python getSUV_functional.py
2. 被清洗脚本调用：build_suv_summary(out_path=...)
"""
import json
import time
from typing import Any, Optional

from pathlib import Path
import pandas as pd
import comtradeapicall
from config import (
    ALL_QTY_UNITS_GLOBAL,
    API_ERROR_SLEEP_SECONDS,
    API_SUCCESS_SLEEP_SECONDS,
    DEFAULT_API_KEY,
    DEFAULT_CMDCODE_CSV,
    DEFAULT_FAILED_LOG_FILENAME,
    DEFAULT_MAPPING_CSV,
    DEFAULT_OUTPUT_DIR,
    DEFAULT_OUTPUT_FILENAME,
    DEFAULT_PERIOD_YEARS,
    PROGRESS_PRINT_EVERY,
)


def _normalize_cmd_code_token(value: Any) -> str:
    """归一化 cmdCode 字符串：去除浮点后缀 '.0'，数字补齐到 6 位。"""
    text = "" if value is None else str(value).strip()
    if not text or text.lower() == "nan":
        return ""
    if text.endswith(".0") and text[:-2].isdigit():
        text = text[:-2]
    return text.zfill(6) if text.isdigit() and len(text) <= 6 else text


def check_required_files(input_dir: Optional[Path] = None) -> bool:
    missing = []
    if not DEFAULT_MAPPING_CSV.exists():
        missing.append(
            f"  - cmdCode_qtyUnitCode_mapping.csv\n"
            f"    路径: {DEFAULT_MAPPING_CSV}\n"
            f"    用途: 存储每个 cmdCode 的推荐计量单位和历史计量单位数据"
        )
    if input_dir is None and not DEFAULT_CMDCODE_CSV.exists():
        missing.append(
            f"  - all_unique_cmdCode.csv\n"
            f"    路径: {DEFAULT_CMDCODE_CSV}\n"
            f"    用途: 存储需要获取 SUV 数据的 cmdCode 列表"
        )
    if missing:
        print("=" * 60)
        print("缺少必需配置文件，请先准备以下文件：")
        print("=" * 60)
        for msg in missing:
            print(msg)
        print("=" * 60)
        return False
    return True


def load_cmd_codes(input_dir: Optional[Path] = None) -> list[str]:
    if input_dir is not None:
        if not input_dir.exists():
            raise FileNotFoundError(f"输入目录不存在: {input_dir}")

        cmd_codes = sorted(
            {
                normalized
                for fp in input_dir.glob("*.csv")
                if not fp.name.startswith("._")
                for normalized in [_normalize_cmd_code_token(fp.stem)]
                if normalized
            }
        )
        if not cmd_codes:
            raise FileNotFoundError(f"输入目录中未找到可用的 cmdCode CSV 文件: {input_dir}")
        print(f"从输入目录提取 {len(cmd_codes)} 个唯一 cmdCode")
        print(f"输入目录: {input_dir}")
        return cmd_codes

    df_cmd = pd.read_csv(DEFAULT_CMDCODE_CSV)
    return sorted(
        {
            normalized
            for value in df_cmd["cmdCode"].dropna().unique()
            for normalized in [_normalize_cmd_code_token(value)]
            if normalized
        }
    )


def load_cmdcode_priorities() -> dict[str, list[int]]:
    df = pd.read_csv(DEFAULT_MAPPING_CSV)
    priorities: dict[str, list[int]] = {}
    for _, row in df.iterrows():
        code = str(row["cmdCode"]).strip()
        if not code:
            continue

        recommended = row.get("recommended_qtyUnitCode")
        recommended_unit = int(recommended) if pd.notna(recommended) else None

        observed_json = row.get("observed_units_json")
        candidate_units: list[int] = []

        if pd.notna(observed_json) and observed_json:
            try:
                units_dict = json.loads(observed_json)
                sorted_units = sorted(
                    [(int(k), v) for k, v in units_dict.items() if int(k) != -1],
                    key=lambda x: -x[1],
                )
                candidate_units = [u[0] for u in sorted_units]
            except Exception:
                pass

        priority: list[int] = []

        for global_unit in ALL_QTY_UNITS_GLOBAL[:2]:
            if global_unit not in priority:
                priority.append(global_unit)

        if recommended_unit and recommended_unit not in priority:
            priority.append(recommended_unit)

        for cu in candidate_units:
            if cu not in priority:
                priority.append(cu)

        for global_unit in ALL_QTY_UNITS_GLOBAL[2:]:
            if global_unit not in priority:
                priority.append(global_unit)

        priorities[code] = priority

    return priorities


def build_suv_summary(
    out_path: Optional[str] = None,
    period: Optional[str] = None,
    api_key: Optional[str] = None,
    incremental: bool = False,
    input_dir: Optional[str] = None,
) -> str:
    """
    批量获取 UN Comtrade SUV 数据并生成 suv_summary.csv。

    参数：
      out_path: 输出 CSV 路径；默认写入当前目录下 suv-map/suv_summary.csv。
      period: Comtrade period 参数；默认使用 config.py 中的年份范围。
      api_key: API Key；默认使用 config.py 中的 DEFAULT_API_KEY。
      incremental: 增量模式 — 跳过已有 SUV 数据的 cmdCode，仅获取新增项。
      input_dir: 可选；按 cmdCode 分类的目录，优先从目录文件名提取 cmdCode。

    返回：
      生成的 suv_summary.csv 路径。
    """
    input_dir_path = Path(input_dir).resolve() if input_dir else None

    if not check_required_files(input_dir=input_dir_path):
        raise FileNotFoundError("缺少 getSUV_functional.py 运行所需配置文件，无法生成 SUV 表。")

    cmd_codes = load_cmd_codes(input_dir=input_dir_path)
    print(f"共提取 {len(cmd_codes)} 个唯一 cmdCode")
    print(f"代码列表: {cmd_codes[:20]}{'...' if len(cmd_codes) > 20 else ''}")

    if out_path is None:
        out_dir = DEFAULT_OUTPUT_DIR
        out_path_obj = out_dir / DEFAULT_OUTPUT_FILENAME
    else:
        out_path_obj = Path(out_path)
        out_dir = out_path_obj.parent

    out_path = str(out_path_obj)

    # ── 增量模式：加载已有 SUV 数据，跳过已处理的 cmdCode ──
    existing_df: Optional[pd.DataFrame] = None
    existing_codes: set[str] = set()

    if incremental and out_path_obj.exists():
        existing_df = pd.read_csv(out_path_obj, encoding="utf-8-sig", dtype=str)
        if "source_cmdCode" in existing_df.columns:
            existing_codes = {
                _normalize_cmd_code_token(c)
                for c in existing_df["source_cmdCode"].dropna().astype(str).str.strip()
                if c
            }
        print(f"[增量模式] 已有 {len(existing_codes)} 个 cmdCode 的 SUV 数据，将跳过")

        # 快速检测：如果所有 cmdCode 都已有数据，立即返回，跳过耗时的优先级加载
        required_codes = {_normalize_cmd_code_token(str(c)) for c in cmd_codes}
        if required_codes.issubset(existing_codes):
            print("[增量模式] 所有 cmdCode 均已有 SUV 数据，无需获取，跳过优先级加载")
            return out_path

    # 仅在有 cmdCode 需要获取时才加载优先级（耗时操作）
    cmd_priorities = load_cmdcode_priorities()
    print(f"\n已加载 {len(cmd_priorities)} 个 cmdCode 的 qtyUnitCode 优先级配置")

    period_arg = period or ",".join(str(y) for y in DEFAULT_PERIOD_YEARS)
    subscription_key = api_key or DEFAULT_API_KEY

    # 从待处理列表中移除已有的 cmdCode（用归一化后的字符串比较）
    original_count = len(cmd_codes)
    cmd_codes = [c for c in cmd_codes if _normalize_cmd_code_token(str(c)) not in existing_codes]
    skipped = original_count - len(cmd_codes)
    if skipped > 0:
        print(f"[增量模式] 跳过 {skipped} 个已有 SUV 的 cmdCode，剩余 {len(cmd_codes)} 个待获取")

    if not cmd_codes:
        print("[增量模式] 所有 cmdCode 均已有 SUV 数据，无需获取")
        return out_path

    all_rows = []
    failed_codes: list[dict[str, Any]] = []
    total = len(cmd_codes)

    for i, code in enumerate(cmd_codes, start=1):
        priority_units = cmd_priorities.get(str(code), ALL_QTY_UNITS_GLOBAL)
        success = False

        if i % PROGRESS_PRINT_EVERY == 0 or i == total:
            print(f"  进度: {i}/{total} ({i / max(total, 1):.1%})")

        for qty_unit in priority_units:
            try:
                df = comtradeapicall.getSUV(
                    subscription_key=subscription_key,
                    period=period_arg,
                    cmdCode=code,
                    qtyUnitCode=qty_unit,
                )
                if df is not None and not df.empty:
                    df["source_cmdCode"] = code
                    df["source_qtyUnitCode"] = qty_unit
                    all_rows.append(df)
                    success = True
                    break
                time.sleep(API_SUCCESS_SLEEP_SECONDS)
            except Exception as exc:
                print(f"  [WARN] cmdCode={code} qtyUnitCode={qty_unit}: {exc}")
                time.sleep(API_ERROR_SLEEP_SECONDS)

        if not success:
            print(f"  [WARN] cmdCode={code}: 所有 qtyUnitCode 都失败了")
            failed_codes.append({
                "cmdCode": code,
                "tried_qtyUnitCodes": priority_units,
                "failure_type": "all_qtyUnits_failed",
            })

    out_dir.mkdir(parents=True, exist_ok=True)

    if all_rows:
        new_result = pd.concat(all_rows, ignore_index=True)
        # 合并已有数据和新数据
        if existing_df is not None:
            result = pd.concat([existing_df, new_result], ignore_index=True)
        else:
            result = new_result
        result.to_csv(out_path_obj, index=False, encoding="utf-8-sig")
        print(f"\n完成! 新增 {len(new_result)} 条，合计 {len(result)} 条记录, 保存至:\n  {out_path}")
    elif existing_df is not None:
        # 没有新数据但有已有数据（增量模式全部跳过的情况已提前返回，此处为安全兜底）
        print("\n未获取到新数据，保留已有映射文件。")
    else:
        print("\n未获取到任何数据。")
        raise RuntimeError("未获取到任何 SUV 数据，suv_summary.csv 未生成。")

    if failed_codes:
        log_path = out_dir / DEFAULT_FAILED_LOG_FILENAME
        log_df = pd.DataFrame(failed_codes)
        log_df["tried_qtyUnitCodes"] = log_df["tried_qtyUnitCodes"].apply(
            lambda x: json.dumps(x)
        )
        log_df.to_csv(log_path, index=False, encoding="utf-8-sig")
        print(f"失败记录: 共 {len(failed_codes)} 个 cmdCode, 日志保存至:\n  {log_path}")
    else:
        print("失败记录: 无")

    return out_path


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="批量获取 UN Comtrade SUV 数据")
    parser.add_argument("--input-dir", type=Path,
                        help="按 cmdCode 分类的输入目录；若提供，则从目录文件名提取 cmdCode")
    parser.add_argument("--incremental", action="store_true",
                        help="增量模式：跳过已有 SUV 数据的 cmdCode，仅获取新增项")
    args = parser.parse_args()
    build_suv_summary(
        incremental=args.incremental,
        input_dir=str(args.input_dir) if args.input_dir else None,
    )
