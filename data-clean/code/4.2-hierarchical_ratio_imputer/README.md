# Hierarchical Ratio Imputer

Hierarchical ratio imputer for residual zero/null values in cleaned UN Comtrade CSVs.

It fills only these core numeric columns:

- `qty`
- `netWgt`
- `primaryValue`

The script does not add audit columns. It preserves the input columns and writes complete CSVs where these three fields are forced to positive values.

## Method

The imputer uses hierarchical hot deck donor pools with robust log-ratio statistics:

- `primaryValue / qty`
- `primaryValue / netWgt`
- `qty / netWgt`

Donors are complete rows where `qty`, `netWgt`, and `primaryValue` are all positive, with `status == normal` when the column exists, excluding `flowCode` values `RM` and `RX`.

For `qtyUnitCode == 8`, `qty` and `netWgt` can fill each other first because both are kilogram-based.

The donor fallback order is:

1. Same `flowCode + reporterCode + partnerCode + qtyUnitCode`
2. Same `flowCode + reporterCode + qtyUnitCode`
3. Same `flowCode + qtyUnitCode`
4. Same `qtyUnitCode`
5. Same `cmdCode`
6. Same HS4 prefix + `qtyUnitCode`
7. Same HS2 prefix + `qtyUnitCode`
8. All products with same `qtyUnitCode`

If ratios still cannot fill a value, the script uses conservative positive floors from the closest available donor pool.

## Usage

```bash
python /Volumes/SANMSUNGT5/CAS\ Trade\ Data\ Analysis\ Project/code/clean/hierarchical_ratio_imputer/hierarchical_ratio_imputer.py \
  --input /Volumes/SANMSUNGT5/data/output/sort_by_cmdCode_cleaned \
  --output /Volumes/SANMSUNGT5/data/output/sort_by_cmdCode_mfa_final
```
