1. 按年份分类下载数据：code/uncomtrade-downloader/download_trade_data_bulk_parallel.py
2. 将年份分类数据重新组织为按 cmdCode 分类的数据：code/uncomtrade-downloader/reorganize_by_cmdCode.py
3. 建立商品编码的 qtyUnitCode 映射表，用于解决原始数据中某些贸易记录的 qtyUnitCode=-1，此时可哦用该映射表获取推荐的qtyUnitCode：code/1-cmdCode-qtyUnitCode/build_cmdcode_qtyUnitCode.py
4. 建立suv映射表，用于获取每个 cmdCode 的单位价值（suv），suv 用于将异常值检测与修复，缺失值预测：code/2-get-suv/getSUV_functional.py
5. 清洗脚本：code/3-clean/cleaning_script_AtomicWrite.py，用镜像法、suv 法检测原始数据中的异常值和缺失值，并在输出前剔除 M/X 中 primaryValue、qty、netWgt 任一字段为空或非正的记录
6. 清理 re-import 和 re-export：code/4-reflow/reflow_clean.py
7. hs版本转换：code/5-hs-conversion/hs_converter.py
8. 双边贸易不一致：code/6-bilateral-trade-reconcile/mirror_reconcile_fast.py
