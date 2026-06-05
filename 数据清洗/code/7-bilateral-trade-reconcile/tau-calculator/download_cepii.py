"""
CEPII GeoDist 距离数据下载器

CEPII GeoDist 数据库是全球双边贸易引力模型的标准距离数据来源。
由于 CEPII 官网 (cepii.fr) 偶有 502 故障，本脚本提供双路径获取：

路径 A (推荐, 抗故障): GitHub CRAN 镜像 → RDA 解析 → CSV
  python download_cepii.py --output-dir ./data/static/

路径 B (备用): CEPII 官网直下 (cepii.fr 恢复后可用)
  python download_cepii.py --output-dir ./data/static/ --source cepii

必需输出字段：
  iso_o / iso_d : ISO3 国家代码 (→ exporter / importer)
  contig        : 是否共享陆地边界 (1=是, 0=否)
  dist          : 简单地理距离 (km, 最人口城市间)
  distwces      : 人口加权地理距离 (km, theta=-1) — 哈佛原始使用此变量

引用：
  Mayer, T. & Zignago, S. (2011) Notes on CEPII's distances measures:
  the GeoDist Database. CEPII Working Paper 2011-25
"""

import os
import sys
import zipfile
import tempfile
from pathlib import Path
from urllib.request import urlretrieve

# ============================================================================
# 路径 A: GitHub CRAN 镜像 (通过 R 包 cepiigeodist 的 .rda 文件)
# ============================================================================

GITHUB_RDA_URL = (
    "https://raw.githubusercontent.com/pachadotdev/cepiigeodist/master/data/dist_cepii.rda"
)

# ============================================================================
# 路径 B: CEPII 官网 (cepii.fr 无故障时可用)
# ============================================================================

CEPII_ZIP_URL = "http://www.cepii.fr/distance/dist_cepii.zip"

EXPECTED_CSV_FILENAME = "dist_cepii.csv"


def download_via_github_rda(output_dir: str) -> str:
    """
    路径 A: 从 GitHub 下载 R 包的 .rda 文件，用 pyreadr 解析后导出为 CSV。

    Returns
    -------
    str: 生成的 CSV 文件路径
    """
    import pyreadr

    os.makedirs(output_dir, exist_ok=True)
    output_path = os.path.join(output_dir, EXPECTED_CSV_FILENAME)

    if os.path.exists(output_path):
        print(f"✓ CSV 已存在: {output_path}")
        return output_path

    rda_path = os.path.join(output_dir, "dist_cepii.rda")
    if not os.path.exists(rda_path):
        print(f"从 GitHub 下载 RDA 数据...")
        print(f"  {GITHUB_RDA_URL}")
        try:
            urlretrieve(GITHUB_RDA_URL, rda_path)
            print(f"  ✓ 下载完成 ({os.path.getsize(rda_path):,} bytes)")
        except Exception as e:
            raise RuntimeError(f"GitHub 下载失败: {e}")

    print("解析 RDA 文件...")
    result = pyreadr.read_r(rda_path)
    df = result["dist_cepii"]

    df.to_csv(output_path, index=False)
    print(f"  ✓ 已导出 CSV: {output_path}")
    print(f"    形状: {df.shape}")
    print(f"    国家数: {df['iso_o'].nunique()}")
    return output_path


def download_via_cepii_website(output_dir: str) -> str:
    """
    路径 B: 从 CEPII 官网下载 ZIP，解压后解析为 CSV。

    支持 .xls (当前格式) 和 .dta (历史格式)。
    """
    os.makedirs(output_dir, exist_ok=True)
    output_path = os.path.join(output_dir, EXPECTED_CSV_FILENAME)

    if os.path.exists(output_path):
        print(f"✓ CSV 已存在: {output_path}")
        return output_path

    print(f"从 CEPII 官网下载...")
    print(f"  {CEPII_ZIP_URL}")

    with tempfile.TemporaryDirectory() as tmpdir:
        zip_path = os.path.join(tmpdir, "dist_cepii.zip")
        try:
            urlretrieve(CEPII_ZIP_URL, zip_path)
            print("  ✓ 下载完成")
        except Exception as e:
            raise RuntimeError(
                f"CEPII 官网不可用 ({e})。\n"
                "请改用路径 A: python download_cepii.py --source github"
            )

        with zipfile.ZipFile(zip_path, "r") as zf:
            all_files = zf.namelist()
            print(f"  ZIP 内容: {all_files}")

            target = None
            for ext in [".xls", ".xlsx", ".dta", ".csv"]:
                candidates = [f for f in all_files if f.lower().endswith(ext)]
                if candidates:
                    target = candidates[0]
                    break

            if target is None:
                raise RuntimeError(
                    f"ZIP 中未找到支持的数据文件 (支持 .xls/.xlsx/.dta/.csv)\n"
                    f"内容: {all_files}"
                )

            zf.extract(target, tmpdir)
            extracted_path = os.path.join(tmpdir, target)

            import pandas as pd

            suffix = Path(target).suffix.lower()
            if suffix == ".dta":
                df = pd.read_stata(extracted_path)
            elif suffix in (".xls", ".xlsx"):
                df = pd.read_excel(extracted_path)
            elif suffix == ".csv":
                df = pd.read_csv(extracted_path, dtype={"iso_o": str, "iso_d": str})
            else:
                raise ValueError(f"不支持的文件格式: {suffix}")

        df.to_csv(output_path, index=False)
        print(f"  ✓ 已导出 CSV: {output_path}")
        print(f"    形状: {df.shape}")

    return output_path


def download_cepii(output_dir: str, source: str = "github") -> str:
    """
    下载 CEPII GeoDist 数据并导出为 CSV。

    Parameters
    ----------
    output_dir : str
        输出目录
    source : str
        "github" (推荐) 或 "cepii" (官网)

    Returns
    -------
    str: CSV 文件路径
    """
    if source == "github":
        try:
            return download_via_github_rda(output_dir)
        except Exception as e1:
            print(f"\n⚠ GitHub 路径失败: {e1}")
            print("尝试 CEPII 官网备用路径...")
            return download_via_cepii_website(output_dir)
    elif source == "cepii":
        try:
            return download_via_cepii_website(output_dir)
        except Exception as e2:
            print(f"\n⚠ CEPII 官网失败: {e2}")
            print("尝试 GitHub 镜像备用路径...")
            return download_via_github_rda(output_dir)
    else:
        raise ValueError(f"未知来源: {source}，请使用 'github' 或 'cepii'")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(
        description="CEPII GeoDist 距离数据下载器 (双路径: GitHub 镜像 / CEPII 官网)"
    )
    parser.add_argument(
        "--output-dir",
        type=str,
        default="./data/static/",
        help="输出目录 (默认: ./data/static/)",
    )
    parser.add_argument(
        "--source",
        type=str,
        default="github",
        choices=["github", "cepii"],
        help="数据来源: github (推荐) 或 cepii (官网)",
    )

    args = parser.parse_args()

    csv_path = download_cepii(args.output_dir, source=args.source)
    print(f"\nCEPII GeoDist 数据就绪: {csv_path}")
