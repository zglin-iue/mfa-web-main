import pandas as pd
import os

def detailed_iso_check():
    csv_dir = '/Users/linzg/Desktop/铝物质流20260420/UN-comtrade贸易数据下载需求收集与管理'
    data_file = '/Users/linzg/Desktop/铝物质流20260420/2005_all_data.csv'

    # 加载国家列表
    country_df = pd.read_csv(os.path.join(csv_dir, '国家列表.csv'))
    valid_iso3 = set(country_df['ISO3'].dropna().unique())
    valid_m49 = set(country_df['M49'].dropna().unique())

    print("=" * 80)
    print("国家ISO代码详细比对报告")
    print("=" * 80)

    # 加载下载数据
    df = pd.read_csv(data_file)

    # 获取数据中的ISO值
    data_reporters = set(df['reporterISO'].dropna().unique())
    data_partners = set(df['partnerISO'].dropna().unique())

    print(f"\n【国家列表】中的ISO3值 ({len(valid_iso3)} 个):")
    print(f"  {sorted(valid_iso3)}")

    print(f"\n【数据中】reporterISO 唯一值 ({len(data_reporters)} 个):")
    print(f"  {sorted(data_reporters)}")

    print(f"\n【数据中】partnerISO 唯一值 ({len(data_partners)} 个):")
    print(f"  {sorted(data_partners)}")

    # 检查reporterISO
    print("\n" + "=" * 80)
    print("reporterISO 比对结果")
    print("=" * 80)

    # 找出数据中的 reporterISO 与国家列表的交集（即存在于国家列表中的 reporterISO）
    reporter_in_country_list = data_reporters.intersection(valid_iso3)
    # 找出数据中的 reporterISO 与国家列表的差集（即不存在于国家列表中的 reporterISO）
    reporter_not_in_list = data_reporters - valid_iso3

    print(f"\n在国家列表中存在的 reporterISO: {len(reporter_in_country_list)} 个")
    print(f"不在国家列表中的 reporterISO: {len(reporter_not_in_list)} 个")

    if reporter_not_in_list:
        print(f"\n❌ 不符合要求的 reporterISO 值:")
        for iso in sorted(reporter_not_in_list):
            print(f"   - {iso}")
    else:
        print("\n✅ 所有 reporterISO 都存在于国家列表中")

    # 检查partnerISO
    print("\n" + "=" * 80)
    print("partnerISO 比对结果")
    print("=" * 80)

    partner_in_country_list = data_partners.intersection(valid_iso3)
    partner_not_in_list = data_partners - valid_iso3

    print(f"\n在国家列表中存在的 partnerISO: {len(partner_in_country_list)} 个")
    print(f"不在国家列表中的 partnerISO: {len(partner_not_in_list)} 个")

    if partner_not_in_list:
        print(f"\n❌ 不符合要求的 partnerISO 值:")
        for iso in sorted(partner_not_in_list):
            print(f"   - {iso}")
    else:
        print("\n✅ 所有 partnerISO 都存在于国家列表中")

    # 检查国家列表中哪些国家没有出现在数据中
    print("\n" + "=" * 80)
    print("国家列表中未出现在数据中的国家")
    print("=" * 80)

    all_data_isos = data_reporters.union(data_partners)
    countries_not_in_data = valid_iso3 - all_data_isos

    print(f"\n未出现在数据中的国家 ({len(countries_not_in_data)} 个):")
    for iso in sorted(countries_not_in_data):
        country_name = country_df[country_df['ISO3'] == iso]['Country'].values
        name = country_name[0] if len(country_name) > 0 else "未知"
        print(f"   - {iso} ({name})")

    # 最终结论
    print("\n" + "=" * 80)
    print("最终结论")
    print("=" * 80)

    if len(reporter_not_in_list) == 0 and len(partner_not_in_list) == 0:
        print("\n✅ 通过：所有数据的 reporterISO 和 partnerISO 都存在于国家列表中")
    else:
        print(f"\n❌ 不通过：")
        if reporter_not_in_list:
            print(f"   - {len(reporter_not_in_list)} 个 reporterISO 不在国家列表中")
        if partner_not_in_list:
            print(f"   - {len(partner_not_in_list)} 个 partnerISO 不在国家列表中")

if __name__ == "__main__":
    detailed_iso_check()
