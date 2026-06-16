"""
从 al_result_v18.8.xlsx (table6_bilateral_export_year) 生成 country-trade-summary.json。
所有数据来自 al_result_v18.8.xlsx，不再依赖外部 CSV。
"""
import pandas as pd
import json
import os
from datetime import datetime, timezone

EXCEL_PATH = os.path.join(os.path.dirname(__file__), "..", "al_result_v18.8.xlsx")
CENTROIDS_PATH = os.path.join(os.path.dirname(__file__), "..", "public", "data", "country-centroids.json")
OUTPUT_PATH = os.path.join(os.path.dirname(__file__), "..", "public", "data", "country-trade-summary.json")

# 加载 centroids 获取有效的国家列表（只有能在地图上显示的国家才纳入汇总）
with open(CENTROIDS_PATH) as f:
    centroids = json.load(f)
valid_isos = set(centroids.keys())

print(f"加载 centroids: {len(valid_isos)} 个国家")

# 加载 Excel table6
xl = pd.ExcelFile(EXCEL_PATH)
df = pd.read_excel(xl, "table6_bilateral_export_year")

print(f"加载 table6: {len(df)} 行")
print(f"列名: {list(df.columns)}")

# 获取所有出现在 table6 中的国家
importers = set(df["importer_location_code"].unique())
exporters = set(df["exporter_location_code"].unique())
all_codes = importers | exporters

print(f"table6 进口方: {len(importers)}")
print(f"table6 出口方: {len(exporters)}")
print(f"table6 合计: {len(all_codes)}")

# 只保留同时有 centroid 数据的国家
valid_countries = sorted(all_codes & valid_isos)
print(f"与 centroids 交集: {len(valid_countries)} 个国家")

# 按年份导出量纲以便格式化
YEARS = sorted(df["year"].unique())
print(f"年份范围: {min(YEARS)}-{max(YEARS)} ({len(YEARS)} 年)")


def format_kg(v: float) -> float:
    """保持原始 kg 值，前端自行转换单位"""
    return float(v)


countries = {}

for code in valid_countries:
    # 该国作为进口方：聚合所有出口方 -> 该国的排放
    imp_rows = df[df["importer_location_code"] == code]
    # 该国作为出口方：聚合该国 -> 所有进口方的排放
    exp_rows = df[df["exporter_location_code"] == code]

    # === 全量汇总 ===
    imp_carbon = float(imp_rows["embodied_exports_kgco2e"].sum())
    exp_carbon = float(exp_rows["embodied_exports_kgco2e"].sum())
    imp_weight = float(imp_rows["export_qty_eq_t"].sum())
    exp_weight = float(exp_rows["export_qty_eq_t"].sum())

    # === top 进口来源（谁出口到该国的碳排最多）===
    top_import_sources = (
        imp_rows.groupby("exporter_location_code")["embodied_exports_kgco2e"]
        .sum()
        .sort_values(ascending=False)
    )
    topImportPartners = [
        {"key": k, "value": float(v)} for k, v in top_import_sources.head(10).items()
    ]

    # === top 出口目的（该国出口到谁的碳排最多）===
    top_export_partners = (
        exp_rows.groupby("importer_location_code")["embodied_exports_kgco2e"]
        .sum()
        .sort_values(ascending=False)
    )
    topExportPartners = [
        {"key": k, "value": float(v)} for k, v in top_export_partners.head(10).items()
    ]

    # === 按年汇总 ===
    yearly = {}
    for year in YEARS:
        y_imp = imp_rows[imp_rows["year"] == year]
        y_exp = exp_rows[exp_rows["year"] == year]

        y_imp_carbon = float(y_imp["embodied_exports_kgco2e"].sum())
        y_exp_carbon = float(y_exp["embodied_exports_kgco2e"].sum())
        y_imp_weight = float(y_imp["export_qty_eq_t"].sum())
        y_exp_weight = float(y_exp["export_qty_eq_t"].sum())

        yearly[str(year)] = {
            "exportValue": format_kg(y_exp_carbon),
            "importValue": format_kg(y_imp_carbon),
            "exportWeight": format_kg(y_exp_weight),
            "importWeight": format_kg(y_imp_weight),
        }

    countries[code] = {
        "iso3": code,
        "exportValue": format_kg(exp_carbon),
        "importValue": format_kg(imp_carbon),
        "exportWeight": format_kg(exp_weight),
        "importWeight": format_kg(imp_weight),
        "topExportPartners": topExportPartners,
        "topImportPartners": topImportPartners,
        "yearly": yearly,
    }

result = {
    "generatedAt": datetime.now(timezone.utc).isoformat(),
    "source": "al_result_v18.8.xlsx → table6_bilateral_export_year",
    "countryCount": len(countries),
    "yearRange": [int(min(YEARS)), int(max(YEARS))],
    "countries": countries,
}

with open(OUTPUT_PATH, "w", encoding="utf-8") as f:
    json.dump(result, f, ensure_ascii=False)

print(f"\n✅ 写入 {OUTPUT_PATH}")
print(f"   countryCount: {result['countryCount']}")
print(f"   yearRange: {result['yearRange']}")
print(f"   文件大小: {os.path.getsize(OUTPUT_PATH) / 1024:.1f} KB")

# 打印几个样本验证
for sample in ["CHN", "AUS", "USA"]:
    if sample in countries:
        c = countries[sample]
        print(f"\n  {sample}:")
        print(f"    进口碳排: {c['importValue']/1e9:.2f} MtCO₂e")
        print(f"    出口碳排: {c['exportValue']/1e9:.2f} MtCO₂e")
        print(f"    top 进口来源(前3): {[p['key'] for p in c['topImportPartners'][:3]]}")
        print(f"    top 出口目的(前3): {[p['key'] for p in c['topExportPartners'][:3]]}")
        print(f"    yearly 年份数: {len(c['yearly'])}")
