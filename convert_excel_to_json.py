import pandas as pd
import json

xl = pd.ExcelFile('al_result_v18.8.xlsx')

data = {}

for sheet in xl.sheet_names:
    df = pd.read_excel(xl, sheet)
    data[sheet] = df.to_dict(orient='records')

with open('public/data/al-carbon-emissions.json', 'w', encoding='utf-8') as f:
    json.dump(data, f, ensure_ascii=False, indent=2)

print("Data exported successfully")
for sheet, records in data.items():
    print(f"  {sheet}: {len(records)} records")

