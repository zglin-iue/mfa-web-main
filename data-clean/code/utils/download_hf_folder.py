"""
下载 Hugging Face 数据集文件夹到本地
数据集: lzgcas/UNComtradeDataset
文件夹: 铝产品与塑料05-24
"""

from huggingface_hub import snapshot_download
import os

REPO_ID = "lzgcas/UNComtradeDataset"
FOLDER_PATH = "铝产品与塑料05-24/2024"
LOCAL_DIR = "/Users/linzg/Desktop/铝产品与塑料05-24"

os.makedirs(LOCAL_DIR, exist_ok=True)

print(f"开始下载文件夹: {FOLDER_PATH}")
print(f"目标路径: {LOCAL_DIR}")
print(f"数据集: {REPO_ID}")
print("-" * 50)

snapshot_download(
    repo_id=REPO_ID,
    repo_type="dataset",
    local_dir=LOCAL_DIR,
    allow_patterns=f"{FOLDER_PATH}/*",
    ignore_patterns=["*.git*", "**/.git/**"],
)

print(f"\n✅ 下载完成！文件已保存到: {LOCAL_DIR}")
