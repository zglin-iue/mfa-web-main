import pandas as pd
import json

with open('e:/OneDrive/中科院/mfa-web-main0526/public/data/al-carbon-emissions.json', 'r', encoding='utf-8') as f:
    data = json.load(f)

table1 = data['table1_prod_cons_year']

aia_data = [row for row in table1 if row['location_code'] == 'AIA']

print(f"AIA地区总记录数: {len(aia_data)}")
if aia_data:
    years = sorted(set(row['year'] for row in aia_data))
    print(f"年份范围: {min(years)} - {max(years)}")
    print(f"年份数量: {len(years)}")
    print(f"年份列表: {years}")
    
print(f"\n表1总记录数: {len(table1)}")
all_years = sorted(set(row['year'] for row in table1))
print(f"总年份数: {len(all_years)}")
print(f"所有年份: {all_years}")
