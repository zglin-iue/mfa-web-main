"""配置模块 - 步骤 9 (按 cmdCode 重新分类) 的路径配置"""

from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent.parent

# 输入：7-keep-export 输出的 Export 视角 CSV
DEFAULT_INPUT_DIR = PROJECT_ROOT / "output" / "7-keep-export"

# 输出：按 cmdCode 切分的最终目录
DEFAULT_OUTPUT_DIR = PROJECT_ROOT / "output" / "8-sort-by-cmdCode"

CHUNK_SIZE = 800_000
