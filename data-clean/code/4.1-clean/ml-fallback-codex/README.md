# ML Fallback Codex

机器学习补值模块，用于贸易数据清洗中的缺失值和异常值修复。

## 概述

该模块使用 HistGradientBoostingRegressor 模型对三个核心字段进行预测补值：

- `primaryValue` - 主要价值
- `qty` - 数量
- `netWgt` - 净重

## 目录结构

```
ml-fallback-codex/
├── model/                 # 训练好的模型文件
│   ├── model_primaryValue.pkl
│   ├── model_qty.pkl
│   └── model_netWgt.pkl
├── reports/                # 训练报告
│   ├── primaryValue_feature_screening.csv
│   ├── primaryValue_ablation_report.csv
│   ├── qty_feature_screening.csv
│   ├── qty_ablation_report.csv
│   ├── netWgt_feature_screening.csv
│   └── netWgt_ablation_report.csv
├── ml_config.py            # 配置文件
├── ml_feature_builder.py   # 特征工程模块
├── ml_train.py             # 模型训练脚本
├── ml_predict.py           # 模型预测脚本
└── ml_fallback.py          # 统一入口（推荐使用）
```

## 快速开始

### 1. 训练并应用模型（推荐）

一条命令完成训练和应用：

```bash
python ml_fallback.py train-and-apply \
    --train-input /Volumes/SANMSUNGT5/data/output/sort_by_cmdCode_cleaned \
    --apply-input /Volumes/SANMSUNGT5/data/output/sort_by_cmdCode_cleaned \
    --output /Volumes/SANMSUNGT5/data/output/ml-predict
```

当 `--train-input` 和 `--apply-input` 都是文件夹时，程序会按同名 CSV 串行隔离处理：

```bash
python ml_fallback.py train-and-apply \
    --train-input /path/to/sort_by_cmdCode_cleaned \
    --apply-input /path/to/sort_by_cmdCode_cleaned \
    --output /path/to/ml-predict
```

文件夹模式下，每个 `*_clean.csv` 会单独训练、单独预测，不会合并不同 `cmdCode` 的训练数据。默认模型和报告会分别写入：

- `model/by_cmdCode/<cmdCode>/`
- `reports/by_cmdCode/<cmdCode>/`

### 2. 仅训练模型

支持单个文件或文件夹输入。文件夹输入会按 `*_clean.csv` 逐个训练，不合并不同 `cmdCode`：

```bash
python ml_fallback.py train --input /path/to/training_data.csv
# 或
python ml_fallback.py train --input /path/to/training_folder
```

可选参数：

- `--suv-file`: SUV 文件路径
- `--output-dir`: 模型输出目录（默认 model/）
- `--report-dir`: 报告输出目录（默认 reports/）
- `--targets`: 指定训练目标（primaryValue/qty/netWgt）

### 3. 仅应用已有模型

支持单个文件或文件夹输入/输出。文件夹输入会按文件名寻找对应的 `by_cmdCode/<cmdCode>/` 模型目录：

```bash
# 单个文件
python ml_fallback.py apply \
    --input /path/to/test_data.csv \
    --output /path/to/result.csv

# 文件夹输入（自动处理所有 CSV 文件）
python ml_fallback.py apply \
    --input /path/to/input_folder \
    --output /path/to/output_folder
```

可选参数：

- `--model-dir`: 模型目录（默认 model/）
- `--suv-file`: SUV 文件路径

## 数据要求

输入 CSV 需要包含以下字段：

| 字段                                | 说明             |
| ----------------------------------- | ---------------- |
| cmdCode                             | 商品编码         |
| flowCode                            | 流向代码         |
| refYear                             | 年份             |
| reporterCode                        | 报告国代码       |
| partnerCode                         | 伙伴国代码       |
| qtyUnitCode                         | 数量单位代码     |
| primaryValue                        | 主要价值         |
| qty                                 | 数量             |
| netWgt                              | 净重             |
| altQty                              | 替代数量         |
| altQtyUnitCode                      | 替代数量单位代码 |
| grossWgt                            | 毛重             |
| mirrorPV                            | 镜像价值         |
| mirrorQty                           | 镜像数量         |
| mirrorNetWgt                        | 镜像净重         |
| status                              | 状态             |
| isRawPV / isRawQty / isRawNetWgt    | 是否原始值标志   |
| actionPV / actionQty / actionNetWgt | 操作标志         |

## 输出说明

应用模型后，输出 CSV 会在原始字段基础上增加：

- `isMLPredictPV`: 是否使用 ML 预测 primaryValue
- `isMLPredictQty`: 是否使用 ML 预测 qty
- `isMLPredictNetWgt`: 是否使用 ML 预测 netWgt

## 模型特点

1. **特征工程**：融合 SUV（标准单位价值）和家庭池统计特征
2. **特征筛选**：通过互信息和斯皮尔曼相关系数筛选特征
3. **消融实验**：自动选择最佳特征组合
4. **预测验证**：多维度审核预测结果合理性
5. **目标转换**：对目标变量使用 log1p 转换处理长尾分布
