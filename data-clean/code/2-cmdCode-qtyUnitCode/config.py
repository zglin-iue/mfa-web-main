"""配置模块 - 路径、API 地址及全局参数配置

所有配置集中于此，方便修改和维护。
"""

from pathlib import Path

# ============================================================
# 路径配置
# ============================================================

# 项目根目录: code/ 的上级目录
PROJECT_ROOT = Path(__file__).resolve().parent.parent

# 脚本目录
SCRIPT_DIR = Path(__file__).resolve().parent

# 输入目录: 按 cmdCode 分类的 CSV 文件 (如 260600.csv 包含该 cmdCode 2005-2024 年所有记录)
DEFAULT_INPUT_DIR = PROJECT_ROOT / "output" / "1-download" / "sort_by_cmdCode"

# 输出目录: 统一保存至 map 子目录
DEFAULT_OUTPUT_DIR = SCRIPT_DIR / "map"

# 目标 cmdCode 列表文件
DEFAULT_TARGET_FILE = PROJECT_ROOT / "配置文件" / "all_unique_cmdCode.csv"


# ============================================================
# UN Comtrade API 配置
# ============================================================

QUANTITY_UNITS_URL = (
    "https://comtradeapi.un.org/files/v1/app/reference/QuantityUnits.json"
)
HS_REFERENCE_URL = "https://comtradeapi.un.org/files/v1/app/reference/HS.json"

# API 验证默认 key（可覆盖）
DEFAULT_API_KEY = "4acd7ac0c9bf4581b38628c7ac762d41"

# API 速率限制（秒），避免触发 UN Comtrade API 限流
API_RATE_LIMIT_SECONDS = 0.2


# ============================================================
# 数据处理配置
# ============================================================

# CSV 读取时指定的列
USECOLS = ["refYear", "cmdCode", "cmdDesc", "qtyUnitCode"]

# 空值/缺失计量单位的哨兵值
NA_UNIT_SENTINEL = -9999

# CSV 分块读取大小
DEFAULT_CHUNKSIZE = 500_000

# 映射文件名
DEFAULT_MAPPING_FILENAME = "cmdCode_qtyUnitCode_mapping.csv"

# UN Comtrade API 默认查询年份范围
DEFAULT_PERIOD_YEARS = list(range(2005, 2025))


# ============================================================
# 辅助函数
# ============================================================

def get_input_dir() -> Path:
    """获取输入目录，兼容相对路径和绝对路径。"""
    return DEFAULT_INPUT_DIR


def get_output_dir() -> Path:
    """获取输出目录。"""
    return DEFAULT_OUTPUT_DIR


def get_target_file() -> Path:
    """获取目标 cmdCode 列表文件。"""
    return DEFAULT_TARGET_FILE
