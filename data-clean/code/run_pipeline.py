#!/usr/bin/env python3
"""数据清洗流水线运行器

顺序执行所有清洗步骤，支持自定义输出目录和进度追踪。

用法:
    python run_pipeline.py --output-root /path/to/output
    python run_pipeline.py --output-root /path/to/output --steps 2 3 4
"""

from __future__ import annotations

import argparse
import json
import os
import signal
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any

# ── 常量 ──────────────────────────────────────────────

CODE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = CODE_DIR.parent

STATUS_FILE = Path("/tmp/data-clean-pipeline-status.json")
LOG_FILE = Path("/tmp/data-clean-pipeline-logs.json")
PID_FILE = Path("/tmp/data-clean-pipeline.pid")

# ── 流水线步骤定义 ────────────────────────────────────

PIPELINE_STEPS: list[dict[str, Any]] = [
    {
        "id": 1,
        "name": "建立数量单位映射",
        "script": "2-cmdCode-qtyUnitCode/build_cmdcode_qtyUnitCode.py",
        "arg_template": ["--input-dir", "{output_root}/1-download/sort_by_cmdCode",
                         "--incremental"],
        "env_var": False,
    },
    {
        "id": 2,
        "name": "建立单位价值映射 (SUV)",
        "script": "3-get-suv/getSUV_functional.py",
        "arg_template": ["--input-dir", "{output_root}/1-download/sort_by_cmdCode",
                         "--incremental"],
        "env_var": False,
    },
    {
        "id": 3,
        "name": "数据清洗",
        "script": "4.1-clean/cleaning_script_AtomicWrite.py",
        "arg_template": [],
        "env_var": True,
    },
    {
        "id": 4,
        "name": "分层回退插补",
        "script": "4.2-hierarchical_ratio_imputer/hierarchical_ratio_imputer.py",
        "arg_template": ["--input", "{output_root}/4.1-clean",
                         "--output", "{output_root}/4.2-hierarchical_ratio_imputer"],
        "env_var": False,
    },
    {
        "id": 5,
        "name": "清理再进出口",
        "script": "5-reflow/reflow_clean.py",
        "arg_template": ["--input", "{output_root}/4.2-hierarchical_ratio_imputer",
                         "--output-dir", "{output_root}/5-reflow"],
        "env_var": False,
    },
    {
        "id": 6,
        "name": "HS 版本转换",
        "script": "6-hs-conversion/hs_converter.py",
        "arg_template": ["--input", "{output_root}/5-reflow",
                         "--output", "{output_root}/6-hs-conversion"],
        "env_var": False,
    },
    {
        "id": 7,
        "name": "双边贸易一致化",
        "script": "7-bilateral-trade-reconcile/mirror_reconcile_fast.py",
        "arg_template": ["--input", "{output_root}/6-hs-conversion",
                         "--output", "{output_root}/7-bilateral-trade-reconcile"],
        "env_var": False,
    },
    {
        "id": 8,
        "name": "统一 Export 视角",
        "script": "8-keep-export/keep_export_converter.py",
        "arg_template": ["--input", "{output_root}/7-bilateral-trade-reconcile",
                         "--output-dir", "{output_root}/8-keep-export"],
        "env_var": False,
    },
    {
        "id": 9,
        "name": "按 cmdCode 重新分类 (final)",
        "script": "9-sort-by-cmdCode/sort_by_cmdCode.py",
        "arg_template": ["--input", "{output_root}/8-keep-export",
                         "--output-dir", "{output_root}/9-sort-by-cmdCode"],
        "env_var": False,
    },
]


# ── 状态管理 ──────────────────────────────────────────

def write_status(status: dict[str, Any]) -> None:
    """写入状态文件"""
    with open(STATUS_FILE, "w", encoding="utf-8") as f:
        json.dump(status, f, ensure_ascii=False, indent=2)


def append_log(message: str, level: str = "info") -> None:
    """追加日志"""
    entry = {
        "timestamp": datetime.now().strftime("%H:%M:%S"),
        "level": level,
        "message": message,
    }
    logs: list[dict] = []
    if LOG_FILE.exists():
        try:
            with open(LOG_FILE, "r", encoding="utf-8") as f:
                logs = json.load(f)
        except (json.JSONDecodeError, IOError):
            logs = []
    logs.append(entry)
    with open(LOG_FILE, "w", encoding="utf-8") as f:
        json.dump(logs, f, ensure_ascii=False)


def clear_status_files() -> None:
    """清除状态和日志文件"""
    for p in [STATUS_FILE, LOG_FILE, PID_FILE]:
        if p.exists():
            p.unlink()


# ── 执行逻辑 ──────────────────────────────────────────

def build_args(arg_template: list[str], output_root: str) -> list[str]:
    """将 arg_template 中的 {output_root} 替换为实际路径"""
    return [a.replace("{output_root}", output_root) for a in arg_template]


def run_step(step: dict[str, Any], output_root: str) -> bool:
    """执行单个清洗步骤，返回是否成功"""
    script_path = CODE_DIR / step["script"]
    if not script_path.exists():
        append_log(f"脚本不存在: {script_path}", "error")
        return False

    args = build_args(step["arg_template"], output_root)
    cmd = [sys.executable, str(script_path)] + args

    append_log(f"▶ 开始执行: {step['name']}")
    append_log(f"  命令: {' '.join(cmd)}")

    # 设置环境变量
    env = os.environ.copy()
    if step["env_var"]:
        env["DATA_CLEAN_OUTPUT_ROOT"] = output_root

    try:
        proc = subprocess.Popen(
            cmd,
            cwd=str(script_path.parent),
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )
        # 实时逐行读取子进程输出，转发到日志
        assert proc.stdout is not None
        for line in proc.stdout:
            append_log(line.rstrip())
        proc.wait()
        if proc.returncode == 0:
            append_log(f"✔ 完成: {step['name']}")
            return True
        else:
            append_log(f"✘ 失败 (exit code {proc.returncode}): {step['name']}", "error")
            return False
    except Exception as e:
        append_log(f"✘ 异常: {step['name']} - {e}", "error")
        return False


def main() -> int:
    parser = argparse.ArgumentParser(description="数据清洗流水线运行器")
    parser.add_argument(
        "--output-root", type=str, required=True,
        help="输出根目录（即 output 目录的路径）",
    )
    parser.add_argument(
        "--steps", type=int, nargs="+",
        help="只执行指定步骤编号（1-9），不指定则执行全部",
    )
    args = parser.parse_args()

    output_root = Path(args.output_root).resolve()

    # 确保 output_root 目录存在
    output_root.mkdir(parents=True, exist_ok=True)

    # 清理旧状态
    clear_status_files()

    # 记录 PID
    PID_FILE.write_text(str(os.getpid()))

    # 筛选步骤
    steps = PIPELINE_STEPS
    if args.steps:
        steps = [s for s in PIPELINE_STEPS if s["id"] in args.steps]

    total = len(steps)
    append_log(f"流水线启动，共 {total} 个步骤，输出目录: {output_root}")

    # 初始状态
    write_status({
        "status": "running",
        "current_step": 0,
        "total_steps": total,
        "step_name": "初始化",
        "progress": 0,
        "message": "流水线启动中...",
        "output_root": str(output_root),
        "error": None,
    })

    # 逐步执行
    for i, step in enumerate(steps):
        # 检查是否被停止
        if not PID_FILE.exists():
            write_status({
                "status": "stopped",
                "current_step": i + 1,
                "total_steps": total,
                "step_name": step["name"],
                "progress": round(i / total * 100),
                "message": f"流水线在第 {i+1} 步被停止",
                "output_root": str(output_root),
                "error": None,
            })
            append_log("流水线被手动停止", "warn")
            return 1

        write_status({
            "status": "running",
            "current_step": i + 1,
            "total_steps": total,
            "step_name": step["name"],
            "progress": round(i / total * 100),
            "message": f"正在执行第 {i+1}/{total} 步: {step['name']}",
            "output_root": str(output_root),
            "error": None,
        })

        success = run_step(step, str(output_root))

        if not success:
            write_status({
                "status": "error",
                "current_step": i + 1,
                "total_steps": total,
                "step_name": step["name"],
                "progress": round(i / total * 100),
                "message": f"第 {i+1} 步失败: {step['name']}",
                "output_root": str(output_root),
                "error": f"步骤 {i+1} ({step['name']}) 执行失败",
            })
            append_log(f"流水线在第 {i+1} 步失败，已终止", "error")
            return 1

    # 完成
    write_status({
        "status": "completed",
        "current_step": total,
        "total_steps": total,
        "step_name": "全部完成",
        "progress": 100,
        "message": "所有清洗步骤已完成",
        "output_root": str(output_root),
        "error": None,
    })
    append_log("✔ 流水线全部完成!")
    return 0


if __name__ == "__main__":
    sys.exit(main())
