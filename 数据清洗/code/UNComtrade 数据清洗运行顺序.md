1. 按年份分类下载数据：code/uncomtrade-downloader/download_trade_data_bulk_parallel.py
2. 将年份分类数据重新组织为按 cmdCode 分类的数据：code/uncomtrade-downloader/reorganize_by_cmdCode.py
3. 建立商品编码的 qtyUnitCode 映射表，用于解决原始数据中某些贸易记录的 qtyUnitCode=-1，此时可哦用该映射表获取推荐的qtyUnitCode：code/cmdCode-qtyUnitCode/build_cmdcode_qtyUnitCode.py
4. 建立suv映射表，用于获取每个 cmdCode 的单位价值（suv），suv 用于将异常值检测与修复，缺失值预测：code/get-suv/getSUV_functional.py
5. 清洗脚本：code/clean/cleaning_script_AtomicWrite.py，用镜像法、suv 法检测原始数据中的异常值和缺失值：code/clean/hierarchical_ratio_imputer/hierarchical_ratio_imputer.py
6. 基于分层回退（hierarchical fallback）比值估算的多级 donor pool 插补方法，解决执行cleaning_script_AtomicWrite.py后剩余的 0 值、空值字段：code/clean/hierarchical_ratio_imputer/hierarchical_ratio_imputer.py
7. 清理 re-import 和 re-export：code/reflow/reflow_clean.py
8. hs版本转换：code/hs-conversion/hs_converter_keep_input_columns.py
9. 双边贸易不一致：code/7-bilateral-trade-reconcile/mirror_reconcile_fast.py
