"""配置模块 - 数据清洗脚本的路径、API 与规则参数。"""

import os
from pathlib import Path

# =========================================================================
# 路径
# =========================================================================

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent.parent

# 支持通过环境变量 DATA_CLEAN_OUTPUT_ROOT 覆盖 output 目录
_OUTPUT_ROOT = Path(os.environ.get("DATA_CLEAN_OUTPUT_ROOT", str(PROJECT_ROOT / "output")))

DATA_DIR = _OUTPUT_ROOT / "1-download" / "sort_by_cmdCode"
OUTPUT_DIR = _OUTPUT_ROOT / "4-clean"
CLEAN_LOG_DIR = _OUTPUT_ROOT / "4-clean-logs"
RELIABILITY_CACHE_FILE = SCRIPT_DIR / "country_reliability.csv"

SUV_FILE = PROJECT_ROOT / "code" / "3-get-suv" / "suv-map" / "suv_summary.csv"
GET_SUV_SCRIPT = PROJECT_ROOT / "code" / "3-get-suv" / "getSUV_functional.py"
CONVERSION_DIR = PROJECT_ROOT / "code" / "6-hs-conversion" / "conversion_weights"
QTY_UNIT_MAPPING_FILE = (
    PROJECT_ROOT
    / "code"
    / "2-cmdCode-qtyUnitCode"
    / "map"
    / "cmdCode_qtyUnitCode_mapping.csv"
)


# =========================================================================
# API / 数值参数
# =========================================================================

COMTRADE_API_KEY = "4acd7ac0c9bf4581b38628c7ac762d41"
CIF_RATE = 0.10
SUV_API_RATE_LIMIT = 0.3
SUV_API_CONNECT_TIMEOUT = 3.0
SUV_API_READ_TIMEOUT = 5.0
EPSILON = 1e-12
MAX_FAMILY_DEPTH = 6
COMMON_QTY_UNITS = [8, 5, 2, 1, 9, 36, 6, 11, 40, 21]
FWD_TRACK_MIN_WEIGHT = 1e-6
REV_TRACK_MIN_WEIGHT = 0.99
UNIT8_STRONG_LOW = 0.95
UNIT8_STRONG_HIGH = 1.05
UNIT8_WEAK_LOW = 0.85
UNIT8_WEAK_HIGH = 1.15
UNIT_VOTE_MIN_SHARE = 0.60
QTY_SUV_UNIT_PRIORITY = [8, 5]

HS_VERSION_ORDER = {
    "H0": 0,
    "H1": 1,
    "H2": 2,
    "H3": 3,
    "H4": 4,
    "H5": 5,
    "H6": 6,
}

MIRROR_RATIO_THRESHOLDS = {
    "primaryValue": {"info": 1.5, "warn": 2.0},
    "qty": {"info": 2.0, "warn": 5.0},
    "netWgt": {"info": 2.0, "warn": 5.0},
}
