"""
Harvard Growth Lab CIF/FOB 动态 τ 计算器 —— 完整移植版

原始来源: comtrade-mirroring/mirror/src/utils/CIF_calculations.py
论文引用: Lukaszuk, P. & Torun, D. (2022) "Harmonizing the Harmonized System"
         Harvard Growth Lab SEPS Discussion Paper 2022-12

本模块将原始算法完整移植，仅将数据输入从 Parquet 改为 UN Comtrade CSV 格式。
所有超参数、逻辑流程、边界处理与原实现完全一致。
"""

import os
import sys
import logging
from pathlib import Path
from typing import Optional

import numpy as np
import pandas as pd
from scipy.stats.mstats import winsorize


def _progress(msg: str) -> None:
    print(f"[tau_calc] {msg}", file=sys.stderr, flush=True)

# ============================================================================
# 超参数 —— 与原始 CIF_calculations.py 完全一致
# ============================================================================

TRADE_FLOOR = 10**6
TRADE_VALUE_FLOOR_PERCENTILE = 0.01
TAU_UPPER_LIMIT = 0.2
CIF_FOB_EQUIVALENCE_THRESHOLD = 0.05

# ============================================================================
# 日志配置
# ============================================================================

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger("tau_calculator")


# ============================================================================
# 字段映射：UN Comtrade CSV → 内部变量
# ============================================================================

CSV_FIELD_MAP = {
    "refYear": "year",
    "reporterISO": "reporter_iso",
    "partnerISO": "partner_iso",
    "flowCode": "flow_code",
    "cifvalue": "cifvalue",
    "fobvalue": "fobvalue",
    "aggrLevel": "aggr_level",
    "cmdCode": "cmd_code",
    "primaryValue": "primary_value",
}


def load_uncomtrade_csv(csv_path: str) -> pd.DataFrame:
    """
    读取 UN Comtrade CSV 数据，执行字段映射与基础清洗。

    Parameters
    ----------
    csv_path : str
        UN Comtrade 下载的 CSV 文件路径

    Returns
    -------
    pd.DataFrame
        包含映射后字段的 DataFrame:
        year, reporter_iso, partner_iso, flow_code, cifvalue, fobvalue
    """
    logger.info(f"正在读取 CSV: {csv_path}")

    dtype_dict = {
        "refYear": "Int64",
        "reporterISO": str,
        "partnerISO": str,
        "flowCode": str,
        "cifvalue": float,
        "fobvalue": float,
        "aggrLevel": "Int64",
        "cmdCode": str,
    }

    usecols = list(CSV_FIELD_MAP.keys())

    try:
        df = pd.read_csv(
            csv_path,
            usecols=usecols,
            dtype=dtype_dict,
            low_memory=False,
        )
    except ValueError:
        df = pd.read_csv(
            csv_path,
            usecols=lambda c: c in usecols,
            dtype={k: v for k, v in dtype_dict.items() if k in usecols},
            low_memory=False,
        )

    df = df.rename(columns=CSV_FIELD_MAP)

    initial_rows = len(df)
    df = df.dropna(subset=["reporter_iso", "partner_iso"])
    logger.info(f"  读取 {initial_rows} 行, 删除缺失 ISO 后剩余 {len(df)} 行")

    return df


def build_bilateral_trade_matrix(df: pd.DataFrame) -> pd.DataFrame:
    """
    将 UN Comtrade 的 (reporter, partner, flow) 三元组
    转换为 (exporter, importer, export_value_fob, import_value_cif) 双边矩阵。

    逻辑完全对标原始 AggregateTrade.create_bilateral_trade_matrix():

    - Export flow (X): reporterISO = exporter, partnerISO = importer
      → export_value_fob = sum(fobvalue)
    - Import flow (M): reporterISO = importer, partnerISO = exporter
      → import_value_cif = sum(cifvalue)

    注意: 仅使用 M 和 X 流，过滤掉 RM (再进口)/RX (再出口)，
    这与原始 Harvard 代码中 trade_flow.isin([1, 2]) 的行为一致。
    """
    logger.info("正在构建双边贸易矩阵...")

    df = df.copy()

    # 仅保留 M (Import) 和 X (Export)，对标原始代码 : trade_flow ∈ {1, 2}
    valid_flows = {"M", "X"}
    before = len(df)
    df = df[df["flow_code"].isin(valid_flows)]
    logger.info(f"  过滤非标准流 (RM/RX): {before} → {len(df)} 行")

    df["fobvalue"] = df["fobvalue"].fillna(0.0)
    df["cifvalue"] = df["cifvalue"].fillna(0.0)

    exports = (
        df[df["flow_code"] == "X"]
        .groupby(["reporter_iso", "partner_iso"], as_index=False)
        .agg(export_value_fob=("fobvalue", "sum"))
        .rename(columns={"reporter_iso": "exporter", "partner_iso": "importer"})
    )

    imports = (
        df[df["flow_code"] == "M"]
        .groupby(["reporter_iso", "partner_iso"], as_index=False)
        .agg(import_value_cif=("cifvalue", "sum"))
        .rename(columns={"reporter_iso": "importer", "partner_iso": "exporter"})
    )

    bilateral = exports.merge(imports, on=["exporter", "importer"], how="outer")
    bilateral[["export_value_fob", "import_value_cif"]] = bilateral[
        ["export_value_fob", "import_value_cif"]
    ].fillna(0.0)

    logger.info(
        f"  构建完成: {len(bilateral)} 对国家对 "
        f"(出口国: {bilateral['exporter'].nunique()}, 进口国: {bilateral['importer'].nunique()})"
    )
    return bilateral


def load_cepii_distance(cepii_path: str) -> pd.DataFrame:
    """
    加载 CEPII GeoDist 距离数据。

    支持 .dta (Stata) 和 .csv 格式。
    必需字段: iso_o, iso_d, distwces, dist, contig

    Parameters
    ----------
    cepii_path : str
        CEPII dist_cepii 文件路径

    Returns
    -------
    pd.DataFrame
        包含 exporter, importer, distwces, dist, contig 列的距离表
    """
    file_path = Path(cepii_path)

    if not file_path.exists():
        raise FileNotFoundError(
            f"CEPII 距离文件未找到: {cepii_path}\n"
            "请运行 download_cepii.py 下载，或从以下网址手动下载:\n"
            "http://www.cepii.fr/CEPII/en/bdd_modele/bdd_modele_item.asp?id=6\n"
            "下载后放到 data/static/ 目录下"
        )

    logger.info(f"正在加载 CEPII 距离数据: {cepii_path}")

    if file_path.suffix.lower() == ".dta":
        dist = pd.read_stata(cepii_path)
    elif file_path.suffix.lower() == ".csv":
        dist = pd.read_csv(cepii_path, dtype={"iso_o": str, "iso_d": str})
    else:
        raise ValueError(f"不支持的 CEPII 文件格式: {file_path.suffix}，请使用 .dta 或 .csv")

    dist = dist.rename(
        columns={
            "iso_o": "exporter",
            "iso_d": "importer",
        }
    )

    required_cols = ["exporter", "importer", "distwces", "dist", "contig"]
    missing = [c for c in required_cols if c not in dist.columns]
    if missing:
        raise ValueError(f"CEPII 距离数据缺少必要字段: {missing}")

    dist = dist[required_cols].copy()
    logger.info(f"  CEPII 数据加载完成: {len(dist)} 对国家对")
    return dist


def standardize_romania_codes(df: pd.DataFrame) -> pd.DataFrame:
    """
    罗马尼亚 ISO 码转换: ROU → ROM
    原始 CEPII 数据使用 ROM，而 UN Comtrade 使用 ROU，
    需要在合并距离数据前做此转换。
    """
    df = df.copy()
    df.loc[df["exporter"] == "ROU", "exporter"] = "ROM"
    df.loc[df["importer"] == "ROU", "importer"] = "ROM"
    return df


def modernize_romania_codes(df: pd.DataFrame) -> pd.DataFrame:
    """
    罗马尼亚 ISO 码还原: ROM → ROU
    距离合并后恢复为现代 ISO 码。
    """
    df = df.copy()
    df.loc[df["exporter"] == "ROM", "exporter"] = "ROU"
    df.loc[df["importer"] == "ROM", "importer"] = "ROU"
    return df


def compute_reghdfe(df: pd.DataFrame) -> dict:
    """
    高维固定效应回归 —— 完整移植自原始 compute_reghdfe()。

    模型: lnoneplust ~ 1 + lndist + contig | exporter + importer
    其中 exporter 和 importer 作为固定效应吸收不可观测的国家异质性。

    Parameters
    ----------
    df : pd.DataFrame
        包含 lnoneplust, lndist, contig, exporter, importer 列的回归数据

    Returns
    -------
    dict
        c: 隐含常数项
        beta_dist: 距离系数
        se_dist: 距离系数标准误
        beta_contig: 接壤系数
    """
    import pyfixest as pf

    df = df.copy()
    df["idc_o"] = pd.Categorical(df["exporter"]).codes
    df["idc_d"] = pd.Categorical(df["importer"]).codes

    model = pf.feols(
        "lnoneplust ~ 1 + lndist + contig | idc_o + idc_d",
        data=df,
        vcov="iid",
    )

    coeff = model.coef()
    se = model.se()

    y_resid = df["lnoneplust"].values
    X = df[["lndist", "contig"]].values
    pred_no_fe = X @ np.array([coeff["lndist"], coeff["contig"]])
    implicit_constant = float((y_resid - pred_no_fe).mean())

    result = {
        "c": implicit_constant,
        "beta_dist": float(coeff["lndist"]),
        "se_dist": float(se["lndist"]),
        "beta_contig": float(coeff["contig"]),
    }

    logger.info(
        f"  回归结果: c={result['c']:.4f}, "
        f"beta_dist={result['beta_dist']:.4f} (se={result['se_dist']:.4f}), "
        f"beta_contig={result['beta_contig']:.4f}"
    )
    return result


def compute_dynamic_tau(
    trade_df: pd.DataFrame,
    dist_df: pd.DataFrame,
    year: int,
) -> pd.DataFrame:
    """
    动态 τ 计算核心函数 —— 完整移植自原始 compute_distance()。

    算法流程:
    1. 合并贸易数据与 CEPII 地理距离数据
    2. 计算 ln(CIF/FOB) = ln(import_value_cif / export_value_fob)
    3. 过滤小规模贸易流以避免回归偏误
    4. Winsorize 双侧各 10% 尾部极端值
    5. 高维固定效应回归: lnoneplust ~ lndist + contig | exporter + importer
    6. 对每条贸易记录计算 τ = c + β₁·lndist + β₂·contig
    7. τ ∈ [0, 0.2] 硬截断，缺失值用均值填充
    8. 应用 τ 将 CIF 转换为 FOB:
       - CIF ≈ FOB (|ln(CIF/FOB)| < 5%): 视为等价
       - CIF > FOB: FOB = CIF × (1 - τ)
       - CIF < FOB (数据异常): FOB = CIF

    Parameters
    ----------
    trade_df : pd.DataFrame
        双边贸易数据，包含 exporter, importer, export_value_fob, import_value_cif
    dist_df : pd.DataFrame
        CEPII 距离数据，包含 exporter, importer, distwces, dist, contig
    year : int
        目标年份

    Returns
    -------
    pd.DataFrame
        year, exporter, importer, export_value_fob, import_value_cif,
        import_value_fob, tau
    """
    logger.info(f"开始计算 {year} 年动态 τ...")

    df = trade_df.copy()
    df["year"] = year

    # 步骤 1: 罗马尼亚 ISO 码适配 CEPII，合并距离
    dist = standardize_romania_codes(dist_df.copy())
    df = df.merge(dist, on=["exporter", "importer"], how="left")
    df = modernize_romania_codes(df)

    # 步骤 2: 计算回归变量
    df["lndist"] = np.log(df["distwces"])
    df.loc[(df["lndist"].isna()) & (df["dist"].notna()), "lndist"] = np.log(
        df["dist"]
    )
    df["oneplust"] = df["import_value_cif"] / df["export_value_fob"]
    df["lnoneplust"] = np.log(df["oneplust"])
    df["tau"] = np.nan

    # 步骤 3: 过滤小规模贸易流
    compute_dist_df = df.copy(deep=True)

    exp_p1 = max(
        compute_dist_df["export_value_fob"].quantile(TRADE_VALUE_FLOOR_PERCENTILE),
        TRADE_FLOOR,
    )
    imp_p1 = max(
        compute_dist_df["import_value_cif"].quantile(TRADE_VALUE_FLOOR_PERCENTILE),
        TRADE_FLOOR,
    )

    n_before_filter = len(compute_dist_df)
    compute_dist_df = compute_dist_df[
        ~(
            (compute_dist_df["export_value_fob"] < exp_p1)
            & (compute_dist_df["import_value_cif"] < imp_p1)
        )
    ]
    logger.info(
        f"  过滤小规模贸易: {n_before_filter} → {len(compute_dist_df)} "
        f"(阈值: exp>{exp_p1:.0f}, imp>{imp_p1:.0f})"
    )

    # 步骤 4: 过滤无效 lnoneplust (inf / nan)
    compute_dist_df = compute_dist_df[
        compute_dist_df["lnoneplust"].notna()
        & ~np.isinf(compute_dist_df["lnoneplust"])
    ]

    # 步骤 5: Winsorize 处理异常值 (双侧各 10%)
    compute_dist_df["lnoneplust"] = winsorize(
        compute_dist_df["lnoneplust"].values, limits=[0.1, 0.1]
    )

    # 步骤 6: 填充缺失
    compute_dist_df[["lnoneplust", "lndist", "contig"]] = compute_dist_df[
        ["lnoneplust", "lndist", "contig"]
    ].fillna(0.0)

    # 步骤 7: 高维固定效应回归
    res = compute_reghdfe(compute_dist_df)

    del compute_dist_df

    # 步骤 8: 为每条贸易记录计算 τ
    df.loc[df["year"] == year, "tau"] = (
        res["c"]
        + (res["beta_dist"] * df["lndist"])
        + (res["beta_contig"] * df["contig"])
    )

    # 步骤 9: τ 边界约束 —— 与原始完全一致
    df.loc[(df["year"] == year) & (df["tau"] < 0) & (df["tau"].notna()), "tau"] = 0.0
    df.loc[
        (df["year"] == year) & (df["tau"] > TAU_UPPER_LIMIT) & (df["tau"].notna()),
        "tau",
    ] = TAU_UPPER_LIMIT

    tau_mean = df[df["year"] == year]["tau"].mean()
    df.loc[(df["year"] == year) & (df["tau"].isna()), "tau"] = tau_mean

    logger.info(
        f"  τ 范围: [{df['tau'].min():.4f}, {df['tau'].max():.4f}], "
        f"均值: {df['tau'].mean():.4f}, 中位数: {df['tau'].median():.4f}"
    )

    # 步骤 10: 仅保留目标年份
    df = df[df["year"] == year].copy()

    # 步骤 11: 应用 τ 进行 CIF → FOB 转换
    df["import_value_fob"] = np.nan

    equiv_mask = abs(df["lnoneplust"]) < CIF_FOB_EQUIVALENCE_THRESHOLD
    df.loc[equiv_mask, "import_value_fob"] = df.loc[equiv_mask, "import_value_cif"]

    cif_gt_fob_mask = (df["lnoneplust"] > 0) | (df["lnoneplust"].isna())
    fob_still_na = df["import_value_fob"].isna()
    df.loc[cif_gt_fob_mask & fob_still_na, "import_value_fob"] = (
        df.loc[cif_gt_fob_mask & fob_still_na, "import_value_cif"]
        * (1 - df.loc[cif_gt_fob_mask & fob_still_na, "tau"])
    )

    cif_lt_fob_mask = df["lnoneplust"] < 0
    fob_still_na = df["import_value_fob"].isna()
    df.loc[cif_lt_fob_mask & fob_still_na, "import_value_fob"] = df.loc[
        cif_lt_fob_mask & fob_still_na, "import_value_cif"
    ]

    logger.info(
        f"  转换完成: {df['import_value_fob'].notna().sum()} 条 FOB 值已计算"
    )

    return df[
        [
            "year",
            "exporter",
            "importer",
            "export_value_fob",
            "import_value_cif",
            "import_value_fob",
            "tau",
        ]
    ]


def run_tau_pipeline(
    csv_path: str,
    cepii_path: str,
    year: int,
    output_dir: Optional[str] = None,
) -> pd.DataFrame:
    """
    τ 计算完整流水线入口。

    Parameters
    ----------
    csv_path : str
        UN Comtrade CSV 数据文件路径
    cepii_path : str
        CEPII GeoDist 距离文件路径 (.dta 或 .csv)
    year : int
        目标计算年份
    output_dir : str, optional
        输出目录，默认为 CSV 同目录下的 output 子目录

    Returns
    -------
    pd.DataFrame
        包含 tau 和 import_value_fob 的完整结果
    """
    _progress(f"{'='*60}")
    _progress(f"τ 计算流水线启动: 年份={year}")
    _progress(f"  数据: {csv_path}")
    _progress(f"  距离: {cepii_path}")
    _progress(f"{'='*60}")

    # 1. 读取 CSV
    _progress("[1/4] 读取 UN Comtrade CSV...")
    raw_df = load_uncomtrade_csv(csv_path)

    # 2. 构建双边贸易矩阵
    _progress("[2/4] 构建双边贸易矩阵...")
    bilateral = build_bilateral_trade_matrix(raw_df)

    # 3. 加载 CEPII 距离
    _progress("[3/4] 加载 CEPII 距离数据...")
    dist = load_cepii_distance(cepii_path)

    # 4. 计算动态 τ
    _progress("[4/4] 计算动态 τ...")
    result = compute_dynamic_tau(bilateral, dist, year)

    # 5. 保存结果
    if output_dir is None:
        output_dir = str(Path(csv_path).parent / "output")
    os.makedirs(output_dir, exist_ok=True)

    output_path = os.path.join(output_dir, f"tau_result_{year}.csv")
    result.to_csv(output_path, index=False)
    _progress(f"结果已保存至: {output_path}")

    # 6. 输出汇总统计
    _progress(f"\n{'='*60}")
    _progress(f"汇总统计 (年份={year})")
    _progress(f"{'='*60}")
    _progress(f"  贸易对总数:        {len(result)}")
    _progress(f"  出口国数:          {result['exporter'].nunique()}")
    _progress(f"  进口国数:          {result['importer'].nunique()}")
    _progress(f"  τ 均值:            {result['tau'].mean():.4f}")
    _progress(f"  τ 中位数:          {result['tau'].median():.4f}")
    _progress(f"  τ 标准差:          {result['tau'].std():.4f}")
    _progress(f"  τ 范围:            [{result['tau'].min():.4f}, {result['tau'].max():.4f}]")
    _progress(f"  CIF 总额 (M$):     {result['import_value_cif'].sum()/1e6:.2f}")
    _progress(f"  FOB 总额 (M$):     {result['import_value_fob'].sum()/1e6:.2f}")
    _progress(f"  总运费率:           {(result['import_value_cif'].sum()/result['import_value_fob'].sum() - 1):.4f}")
    _progress(f"{'='*60}")

    return result


# ============================================================================
# 命令行入口
# ============================================================================

if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(
        description="Harvard Growth Lab 动态 τ (CIF/FOB 调整因子) 计算器"
    )
    parser.add_argument(
        "--csv",
        type=str,
        required=True,
        help="UN Comtrade CSV 数据文件路径",
    )
    parser.add_argument(
        "--cepii",
        type=str,
        required=True,
        help="CEPII GeoDist 距离文件路径 (.dta 或 .csv)",
    )
    parser.add_argument(
        "--year",
        type=int,
        required=True,
        help="目标计算年份",
    )
    parser.add_argument(
        "--output-dir",
        type=str,
        default=None,
        help="输出目录 (默认: CSV 同目录下的 output 子目录)",
    )

    args = parser.parse_args()

    result = run_tau_pipeline(
        csv_path=args.csv,
        cepii_path=args.cepii,
        year=args.year,
        output_dir=args.output_dir,
    )

    _progress(f"\n结果预览 (前 10 行):")
    print(result.head(10).to_string(index=False))
