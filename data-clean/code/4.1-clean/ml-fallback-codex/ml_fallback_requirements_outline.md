# 机器学习兜底需求大纲

## 1. 任务背景

当前清洗主流程已经包含规则法修复，核心文件为：

- `/Volumes/SANMSUNGT5/CAS Trade Data Analysis Project/code/clean/cleaning_script.py`

规则法已经覆盖：

- 镜像匹配
- SUV 查询与边界检测
- 产品家族池统计
- 单位统一
- 国家可靠分

但规则法运行后，仍可能存在少量贸易记录在以下 3 个核心数值字段上残留坏值：

- `qty`
- `netWgt`
- `primaryValue`

这里的“坏值”只定义为：

- 空值 / NaN
- `<= 0` 的值
- 包括负值

注意：

- 本轮机器学习兜底只关注上述坏值，不对所有 `status = unresolved` 的情况都做机器学习替代。
- `status = unresolved` 不等于一定异常；只有当 `qty / netWgt / primaryValue` 里仍有空值、零值、负值时，才进入 ML 兜底流程。

---

## 2. 机器学习兜底的定位

### 2.1 定位原则

机器学习不是主清洗方法，而是：

- 规则法之后的最后一层兜底
- 只处理规则法没有修好的坏值
- 只对 `qty / netWgt / primaryValue` 做补值

### 2.2 非目标

机器学习模块不负责：

- 替代整套规则法
- 覆盖所有 `unresolved`
- 强行消灭所有极小值
- 修复逻辑冲突但非坏值的记录

### 2.3 基本流程

建议流程：

1. 先运行现有 `cleaning_script.py`
2. 找出规则法之后仍有坏值的记录
3. 只对坏值字段调用对应 ML 模型
4. 预测结果必须再经过规则一致性审查
5. 通过审查才回填
6. 回填后明确标注为“机器学习补值”

---

## 3. 需要处理的记录范围

### 3.1 进入 ML 兜底的记录

仅当满足以下条件之一时，记录进入 ML 兜底：

- `qty` 为空或 `<= 0`
- `netWgt` 为空或 `<= 0`
- `primaryValue` 为空或 `<= 0`

### 3.2 不进入 ML 的记录

以下记录原则上不进入 ML：

- `flowCode in ('RM', 'RX')`
- 三个核心字段都已有效且 `> 0`
- 仅仅是 `status = unresolved`，但核心字段并无坏值

### 3.3 建议单字段处理

不要一条记录整体“重建三列”，而是逐字段判断：

- 只补坏掉的那个字段
- 其他已有效字段作为输入特征使用

例如：

- `primaryValue` 坏，但 `qty` 和 `netWgt` 正常，则只预测 `primaryValue`
- `qty` 坏，但 `primaryValue` 与 `netWgt` 正常，则只预测 `qty`

---

## 4. 模型总体方案

### 4.1 模型设计原则

建议做 3 个独立回归模型：

- `model_primaryValue`
- `model_qty`
- `model_netWgt`

原因：

- 三个目标变量的数据分布不同
- 物理含义不同
- 可用输入特征不同
- 审核规则不同

### 4.2 推荐模型

如果允许使用更适合大样本树模型的库，优先级建议：

1. `LightGBM`
2. `XGBoost`
3. `HistGradientBoostingRegressor`

如果受限于现有依赖，只用 sklearn：

1. `GradientBoostingRegressor`
2. `RandomForestRegressor`
3. `Ridge` 作为 baseline 对照

### 4.3 不推荐作为主模型

- `SVR`
  原因：千万级数据下训练和预测成本太高

- 纯线性回归作为唯一主模型
  原因：难以处理强非线性、长尾分布、类别交互

### 4.4 目标变量变换

强烈建议对目标变量使用：

- `y_train = log1p(y)`
- 预测后 `pred = expm1(pred_log)`

适用目标：

- `primaryValue`
- `qty`
- `netWgt`

原因：

- 贸易量值长尾明显
- 可减轻极端大值支配
- 对小值和大值混合场景更稳

---

## 5. 训练数据构造

### 5.1 训练样本来源

训练集不要直接用全体记录，建议优先使用高质量样本：

- `status = normal` 优先
- 如样本不足，可考虑加入部分 `status = fixed`，但需谨慎
- 目标字段必须 `> 0`
- 关键输入特征尽量非空

### 5.2 训练集筛选建议

建议排除：

- `flowCode in ('RM', 'RX')`
- 明显无效或结构异常记录
- 若 `isAggregate = TRUE` 会显著扰动数值分布，可先排除训练集

### 5.3 每个模型的训练标签

- `model_primaryValue`：只用 `primaryValue > 0` 的样本训练
- `model_qty`：只用 `qty > 0` 的样本训练
- `model_netWgt`：只用 `netWgt > 0` 的样本训练

### 5.4 训练数据分层建议

建议至少按以下维度分层评估，而不是只做整体随机切分：

- 年份分层
- 流向分层（`M` / `X`）
- 产品代码分层（高频 / 低频）
- 单位代码分层（`qtyUnitCode`）

如可行，可采用：

- 时间切分
- Group K-Fold（按 `cmdCode` / `reporterCode` 等）

---

## 6. 特征工程总原则

### 6.1 特征选择策略

不要只依赖人工猜测，也不要只靠简单相关系数。

采用“两层策略”：

1. 人工确定强特征主干，直接保留
2. 候选特征池通过数据驱动筛选决定是否纳入

### 6.2 不建议只看 Pearson 相关系数

原因：

- 类别变量很多
- 关系可能是非线性的
- 变量之间存在交互
- 长尾分布会扭曲线性相关性

更合适的评估方式包括：

- Spearman 相关
- Mutual Information
- 树模型特征重要性
- Permutation importance
- SHAP importance
- 消融实验

---

## 7. 第一层：强特征主干

以下特征建议作为第一版固定保留特征，不参与删选：

- `cmdCode`
- `flowCode`
- `refYear`
- `reporterCode`
- `partnerCode`
- `qtyUnitCode`
- `mirrorPV`
- `mirrorQty`
- `mirrorNetWgt`
- `SUV 当前单位`
- `SUV_kg`
- `uvMin`
- `uvMax`
- `isUniModalDistribution`
- 家族池统计量

### 7.1 家族池统计量建议包括

优先考虑：

- `median_UV`
- `median_UV_kg`
- `qty_median`
- `netWgt_median`
- `primaryValue_median`
- 如已有 `log_mean/log_std/p01/p99`，也可作为候选衍生特征

---

## 8. 第二层：候选特征池

这些特征不一定默认保留，但建议纳入候选池，做数据驱动筛选：

- `altQty`
- `altQtyUnitCode`
- `grossWgt`

### 8.1 对候选特征的判断

#### `altQty`

建议作为高优先级候选特征。

原因：

- 可能对 `qty`、`netWgt` 很有帮助
- 在主数量缺失时尤其重要

#### `altQtyUnitCode`

建议作为高优先级候选特征。

原因：

- 决定 `altQty` 的物理含义
- 和 `altQty` 联合使用效果更可能稳定

#### `grossWgt`

建议作为高优先级候选特征。

原因：

- 可能和 `netWgt` 有稳定结构关系
- 对部分产品也可能帮助 `qty`

#### `altQtyUnitAbbr`

不建议直接作为第一版核心特征。

原因：

- 本质上与 `altQtyUnitCode` 重复
- 文本字段更脏、更不稳定
- 若要使用，建议先映射成标准化类别

---

## 9. 暂不建议纳入第一版模型的特征

以下特征建议先不要作为第一版主模型输入：

- `classificationCode`
- `customsCode`
- `motCode`
- `isAggregate`
- `isReported`
- `cifvalue`
- `fobvalue`

### 9.1 原因说明

#### `classificationCode`

如果大多数数据都在同一 HS 体系下，通常信息量有限。

#### `customsCode`

更偏申报口径，不一定稳定解释量值。

#### `motCode`

若大量为 `0 / TOTAL MOT`，信息量偏低。

#### `isAggregate`

更适合做样本筛选或风险标签，而不是主预测特征。

#### `isReported`

更适合做数据质量标签，而不是主预测特征。

#### `cifvalue / fobvalue`

它们与 `primaryValue` 在特定流向下近似等价，规则法中已经优先使用，不适合作为第一版 ML 主输入，尤其不适合预测 `primaryValue`。

---

## 10. 针对不同目标的特征建议

### 10.1 预测 `primaryValue`

固定主干：

- `cmdCode`
- `flowCode`
- `refYear`
- `reporterCode`
- `partnerCode`
- `qtyUnitCode`
- `qty`
- `netWgt`
- `mirrorPV`
- `mirrorQty`
- `mirrorNetWgt`
- `SUV 当前单位`
- `SUV_kg`
- `uvMin`
- `uvMax`
- `isUniModalDistribution`
- 家族池统计量

候选补充：

- `altQty`
- `altQtyUnitCode`
- `grossWgt`

### 10.2 预测 `qty`

固定主干：

- `cmdCode`
- `flowCode`
- `refYear`
- `reporterCode`
- `partnerCode`
- `qtyUnitCode`
- `primaryValue`
- `netWgt`
- `mirrorQty`
- `mirrorPV`
- `mirrorNetWgt`
- `SUV 当前单位`
- `SUV_kg`
- `uvMin`
- `uvMax`
- `isUniModalDistribution`
- 家族池统计量

候选补充：

- `altQty`
- `altQtyUnitCode`
- `grossWgt`

### 10.3 预测 `netWgt`

固定主干：

- `cmdCode`
- `flowCode`
- `refYear`
- `reporterCode`
- `partnerCode`
- `qtyUnitCode`
- `primaryValue`
- `qty`
- `mirrorNetWgt`
- `mirrorQty`
- `mirrorPV`
- `SUV_kg`
- `SUV 当前单位`
- `uvMin`
- `uvMax`
- `isUniModalDistribution`
- 家族池统计量

候选补充：

- `altQty`
- `altQtyUnitCode`
- `grossWgt`

---

## 11. 目标泄漏控制

必须严格避免目标泄漏。

### 11.1 原则

预测哪个字段，就不能把该字段本身或直接由该字段构造出的派生值当输入。

### 11.2 例子

#### 预测 `primaryValue`

可用：

- `qty`
- `netWgt`
- `mirrorPV`
- SUV 相关

不可用：

- 当前记录自身的 `primaryValue` 派生对数值

#### 预测 `qty`

可用：

- `primaryValue`
- `netWgt`
- `mirrorQty`

不可用：

- 当前记录自身 `qty` 派生比值

#### 预测 `netWgt`

可用：

- `primaryValue`
- `qty`
- `grossWgt`
- `mirrorNetWgt`

不可用：

- 当前记录自身 `netWgt` 派生比值

---

## 12. 数据驱动特征筛选方案

### 12.1 推荐流程

对每个目标模型分别做：

1. 缺失覆盖率分析
2. 单变量信息量分析
3. 树模型重要性分析
4. 消融实验

### 12.2 缺失覆盖率分析

先统计候选特征在训练样本和待补值样本中的非空比例。

如果某特征在待补值记录中几乎都为空，则即使训练中有相关性，也未必有实际价值。

### 12.3 单变量分析

建议：

- 数值型：Spearman 相关
- 类别型：Mutual Information

目标变量建议用 `log1p(y)` 后再分析。

### 12.4 模型内重要性

建议至少做一种：

- permutation importance
- gain importance
- SHAP importance

### 12.5 消融实验

这是最终是否保留候选特征的核心依据。

例如：

- 主干特征
- 主干 + `altQty`
- 主干 + `altQty + altQtyUnitCode`
- 主干 + `grossWgt`
- 主干 + `altQty + grossWgt`

比较验证集上的：

- RMSE
- MAE
- 中位绝对误差
- 对小值样本的误差表现

---

## 13. 预测后审核规则

机器学习预测结果不能直接回填，必须再做规则审核。

### 13.1 通用审核

预测值必须满足：

- 非空
- `> 0`
- 非 `inf`
- 非明显离群的极端值

### 13.2 `primaryValue` 预测审核

若可用：

- `pred_primaryValue / netWgt` 不应远离 `SUV_kg` 太多
- `pred_primaryValue / qty` 不应远离当前单位 SUV 太多
- 若有 `mirrorPV`，不应与镜像相差多个数量级

### 13.3 `qty` 预测审核

若 `qtyUnitCode = 8` 且 `netWgt > 0`：

- `pred_qty / netWgt` 应处于合理范围

若有 `primaryValue` 与 SUV：

- `primaryValue / pred_qty` 应处于合理 SUV 区间附近

### 13.4 `netWgt` 预测审核

若 `qtyUnitCode = 8` 且 `qty > 0`：

- `qty / pred_netWgt` 应处于合理范围

若有 `primaryValue` 与 `SUV_kg`：

- `primaryValue / pred_netWgt` 应处于合理范围

### 13.5 不通过审核的处理

如果预测结果未通过审核：

- 不回填
- 保留原值
- 状态继续为 `unresolved`

---

## 14. 输出标记要求

机器学习回填后必须明确标识来源。

建议：

- `actionPV = 机器学习补值`
- `actionQty = 机器学习补值`
- `actionNetWgt = 机器学习补值`

可选新增：

- `mlConfidencePV`
- `mlConfidenceQty`
- `mlConfidenceNetWgt`

也可增加：

- `mlModelPV`
- `mlModelQty`
- `mlModelNetWgt`

---

## 15. 与现有清洗脚本的衔接方式

### 15.1 推荐架构

不要把 ML 训练逻辑直接塞进 `cleaning_script.py` 主循环。

建议拆分为独立模块，例如：

- `ml_fallback.py`
- `ml_feature_builder.py`
- `ml_train.py`
- `ml_predict.py`

### 15.2 推荐流程

#### 方案 A：两阶段离线模式

1. `cleaning_script.py` 先输出规则法结果
2. 单独脚本读取清洗结果
3. 训练 / 加载模型
4. 对坏值记录做 ML 兜底
5. 输出最终补值结果

#### 方案 B：主流程内调用已训练模型

1. 预先训练并保存模型
2. `cleaning_script.py` 中只负责加载模型并推理
3. 避免每次运行都重新训练

建议优先采用方案 B，用于正式大规模跑批。

---

## 16. 模型训练与持久化

### 16.1 模型持久化建议

建议保存：

- `model_primaryValue.pkl`
- `model_qty.pkl`
- `model_netWgt.pkl`

以及：

- 特征列表
- 类别编码映射
- 训练元信息
- 训练时间
- 数据版本签名

### 16.2 版本控制建议

建议记录：

- 输入数据时间范围
- 训练样本规模
- 使用的特征版本
- 模型参数
- 评估结果

---

## 17. 性能优化要求

### 17.1 总原则

数据量是千万级甚至更高，必须优先考虑性能。

### 17.2 严禁的低效做法

尽量避免：

- 在超大表上大量使用 `iterrows()`
- 重复读取同一文件
- 每条记录单独做复杂 Python 逻辑
- 在主循环中频繁打印日志
- 训练时无控制地做全量高成本交叉验证

### 17.3 推荐优化方向

#### 数据读取

- 指定 `usecols`
- 指定 `dtype`
- 只读取需要的列

#### 批量处理

- 尽量使用 pandas / numpy 向量化
- 对坏值记录做子集预测，而不是全表逐行预测

#### 分块处理

如果内存压力大，考虑：

- 按文件分块
- 按 `cmdCode` 分块
- 按年份分块

#### 模型推理

- 只对需要补值的记录推理
- 不要对全量记录做无意义预测

#### 特征预计算

- SUV 特征、家族池统计量、镜像字段尽量提前准备
- 不要在 ML 模块里重复做规则法已经算过的事情

### 17.4 可接受的训练策略

对于训练阶段：

- 可先从高质量样本中抽样做原型
- 正式版再扩到全量训练
- 可对高频 `cmdCode` 优先训练主模型

---

## 18. 终端进度条与日志要求

### 18.1 必须有进度条

大规模运行时，必须让用户清楚看到进度。

推荐使用：

- `tqdm`

### 18.2 进度条不能一直换行

必须注意：

- 普通 `print()` 和 `logger.info()` 容易与 `tqdm` 冲突
- 冲突后进度条会频繁换行，终端体验很差

### 18.3 日志与 tqdm 兼容要求

推荐做法：

1. 高频状态不要用 `print`
2. 与进度条同时输出的信息，用 `tqdm.write(...)`
3. 或者将日志频率大幅降低，仅在关键阶段输出
4. 若使用 logging，可考虑自定义 handler，避免直接破坏进度条

### 18.4 建议输出粒度

不要每条记录都输出日志。

建议只在以下节点输出：

- 开始加载数据
- 开始构建训练集
- 开始训练每个模型
- 训练完成
- 开始预测
- 预测完成
- 通过审核的回填数
- 未通过审核数

---

## 19. 评估指标建议

每个目标模型建议至少评估：

- RMSE
- MAE
- 中位绝对误差
- R²

另外建议单独关注：

- 小值区间样本的误差
- 大值区间样本的误差
- 不同 `flowCode` 的误差
- 不同 `qtyUnitCode` 的误差

---

## 20. 推荐开发顺序

### 阶段 1：原型验证

1. 先只做 `primaryValue` 模型
2. 用固定主干特征
3. 再逐步加入候选特征：
   - `altQty`
   - `altQtyUnitCode`
   - `grossWgt`
4. 做特征重要性与消融实验

### 阶段 2：扩展到 `qty` 和 `netWgt`

1. 分别建立独立模型
2. 分别做目标泄漏控制
3. 建立各自审核规则

### 阶段 3：集成到清洗流程

1. 训练模型并持久化
2. 在清洗后只对坏值记录做推理
3. 输出回填标记与统计信息

---

## 21. 最终落地要求总结

需要最终实现：

1. 规则法之后的最后一层机器学习兜底
2. 仅处理 `qty / netWgt / primaryValue` 的空值、零值、负值
3. 不覆盖所有 `unresolved`
4. 三个目标分别建模
5. 保留人工选定强特征主干
6. 对 `altQty / altQtyUnitCode / grossWgt` 做数据驱动筛选
7. 不把 `classificationCode / customsCode / motCode / cifvalue / fobvalue` 默认纳入第一版模型
8. 预测结果必须经过规则审核后才能回填
9. 必须明确标注机器学习补值来源
10. 必须考虑千万级数据性能
11. 必须有稳定、不乱换行的终端进度条

---

## 22. 给下一轮对话窗口的直接指令

下一轮开发请基于本文件要求，完成：

1. 设计 ML 兜底模块整体代码结构
2. 明确三个模型各自的最终特征清单
3. 实现数据驱动特征筛选流程
4. 实现训练、保存、加载、推理、审核、回填的完整链路
5. 全程注意性能优化
6. 全程注意 `tqdm` 与日志兼容，避免进度条频繁换行

