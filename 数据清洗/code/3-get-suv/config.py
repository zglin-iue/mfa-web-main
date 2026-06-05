"""配置模块 - getSUV 路径、API 及全局参数配置。"""

from pathlib import Path

# ============================================================
# 路径配置
# ============================================================

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent.parent

DEFAULT_MAPPING_CSV = (
    PROJECT_ROOT
    / "code"
    / "2-cmdCode-qtyUnitCode"
    / "tempmap"
    / "cmdCode_qtyUnitCode_mapping.csv"
)
DEFAULT_CMDCODE_CSV = PROJECT_ROOT / "code" / "配置文件" / "temp_cmdCode.csv"

DEFAULT_OUTPUT_DIR = SCRIPT_DIR / "tempsuv-map"
DEFAULT_OUTPUT_FILENAME = "suv_summary.csv"
DEFAULT_FAILED_LOG_FILENAME = "failed_cmdCodes_log.csv"


# ============================================================
# API 与业务配置
# ============================================================

DEFAULT_API_KEY = "4acd7ac0c9bf4581b38628c7ac762d41"
DEFAULT_PERIOD_YEARS = range(2005, 2026)
ALL_QTY_UNITS_GLOBAL = [8, 5, 2, 9, 36, 6, 11, 40, 21]

API_SUCCESS_SLEEP_SECONDS = 0.3
API_ERROR_SLEEP_SECONDS = 1.0
PROGRESS_PRINT_EVERY = 20
