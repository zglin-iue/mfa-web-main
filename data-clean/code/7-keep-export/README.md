# 7-keep-export: 统一 Export 视角转换器

## 📌 功能概述

将 `6-bilateral-trade-reconcile` 的输出统一转换为 **纯 Export 视角**，确保每个贸易流都有**完整的年份时间序列，无任何缺失**。

## 🔧 解决的问题

### 问题场景
经过双边贸易协调（步骤7）后，数据集包含混合的 Export/Import 记录：
```python
# 示例：MOZ ↔ GBR 原铝贸易
2011: MOZ Export → GBR  (Export视角)
2012: GBR Import ← MOZ  (Import视角)  ❌ 如果只查Export会缺失！
2013: GBR Import ← MOZ  (Import视角)  ❌ 同上
```

**问题**: 查询 `reporterISO='MOZ' AND flowDesc='Export'` 会丢失部分年份数据！

### 解决方案
✅ **统一转换为 Export 视角**：
- Import 记录 → 翻转为 Export 记录
- 执行 CIF→FOB 价格基准转换
- 输出 **100% Export 视角** 的完整数据集

---

## 💡 核心技术：CIF vs FOB 转换

### UN Comtrade 数据标准

| 流向 | primaryValue 含义 | 价格基础 | 说明 |
|------|------------------|---------|------|
| **Export (出口)** | FOB Value | **离岸价格** | 出口国港口/边境价值 |
| **Import (进口)** | CIF Value | **到岸价格** | FOB + 国际运费 + 保险费 |

### 为什么必须转换？

❌ **错误做法**：直接翻转视角，不调整 primaryValue
```python
# 原始 Import 记录
GBR reports: Import from MOZ = $100M (CIF价)

# 直接翻转（错误！）
MOZ exports to GBR = $100M  # ⚠️ 这实际上是CIF价，不是FOB价！
```

✅ **正确做法**：执行 CIF → FOB 转换
```python
# 原始 Import 记录
GBR reports: Import from MOZ = $100M (CIF价)

# 转换公式
FOB_value = CIF_value × (1 - τ)
         = $100M × (1 - 0.06)
         = $94M  # ✅ 正确的FOB价
```

### τ (tau) 参数说明

**τ = 贸易成本率** (Trade Cost Rate)：
- **定义**: `(CIF - FOB) / CIF`
- **含义**: 国际运费+保险费占CIF价值的比例
- **典型值**: 0.05 ~ 0.10 (5% - 10%)
- **默认值**: **0.06 (6%)** [来自项目经验值]

#### 影响 τ 的因素：
1. **运输距离** (距离越远，τ越大)
2. **运输方式** (海运 < 空运 < 陆运)
3. **货物价值密度** (高价值货物τ较低)
4. **贸易路线成熟度**

---

## 📦 文件结构

```
code/7-keep-export/
├── keep_export_converter.py   # 主转换脚本
├── test_conversion.py          # 测试脚本（MOZ↔GBR示例）
└── README.md                   # 本文档
```

---

## 🚀 使用方法

### 1. 单文件处理

```bash
python keep_export_converter.py \
  --input ../上游填表20260515/data/bilateral_trade_reconcile/760110_bilateral_reconciled.csv \
  --output-dir ../上游填表20260515/data/export_unified/
```

**输出文件**: `760110_export_unified.csv`

### 2. 批量处理目录

```bash
python keep_export_converter.py \
  --input ../上游填表20260515/data/bilateral_trade_reconcile/ \
  --output-dir ../上游填表20260515/data/export_unified/ \
  --workers 8
```

### 3. 自定义 τ 参数

```bash
# 使用更高的贸易成本率（适用于远距离贸易）
python keep_export_converter.py \
  --input data/input.csv \
  --output-dir data/output/ \
  --tau 0.08
```

---

## 📊 转换示例：MOZ ↔ GBR 原铝贸易

### 转换前（混合视角）

| 年份 | 方向 | 报告国 | 伙伴国 | primaryValue | 价格类型 |
|------|------|--------|--------|-------------|---------|
| 2005 | Import | GBR | MOZ | $119.3M | **CIF** |
| ... | ... | ... | ... | ... | ... |
| 2011 | **Export** | **MOZ** | **GBR** | $189.4M | **FOB** |
| 2012 | Import | GBR | MOZ | $62.4M | **CIF** |
| ... | ... | ... | ... | ... | ... |
| 2024 | **Export** | **MOZ** | **GBR** | $310.4M | **FOB** |

**问题**: 只有6条是 Export 视角，14条是 Import 视角

### 转换后（统一 Export 视角）

| 年份 | 方向 | 出口国 | 进口国 | primaryValue | 价格类型 | 变化 |
|------|------|--------|--------|-------------|---------|------|
| 2005 | **Export** | **MOZ** | **GBR** | **$112.1M** | **FOB** | ✅ CIF→FOB (-6%) |
| 2006 | **Export** | **MOZ** | **GBR** | **$218.5M** | **FOB** | ✅ CIF→FOB (-6%) |
| ... | ... | ... | ... | ... | ... | ... |
| 2011 | Export | MOZ | GBR | $189.4M | FOB | 无变化 |
| 2012 | **Export** | **MOZ** | **GBR** | **$58.7M** | **FOB** | ✅ CIF→FOB (-6%) |
| ... | ... | ... | ... | ... | ... | ... |
| 2024 | Export | MOZ | GBR | $310.4M | FOB | 无变化 |

**结果**: 
- ✅ **20条记录全部为 Export 视角**
- ✅ **2005-2024年完整覆盖**
- ✅ **Import记录已正确转换为FOB价格基准**

---

## 🔍 转换规则详解

### 1. 字段映射变换

| 字段 | Export记录 | Import记录 | 转换后 |
|------|-----------|-----------|--------|
| reporterISO | 出口国 (MOZ) | 进口国 (GBR) | → **出口国 (MOZ)** |
| partnerISO | 进口国 (GBR) | 出口国 (MOZ) | → **进口国 (GBR)** |
| reporterCode | 对应代码 | 对应代码 | → **交换** |
| partnerCode | 对应代码 | 对应代码 | → **交换** |
| flowDesc | "Export" | "Import" | → **"Export"** |
| primaryValue | FOB值 | CIF值 | → **CIF × (1-τ)** |
| qty | 物理量 | 物理量 | → **不变** |
| netWgt | 净重 | 净重 | → **不变** |
| qtyUnitCode | 单位代码 | 单位代码 | → **不变** |
| cmdCode | HS编码 | HS编码 | → **不变** |
| refYear | 年份 | 年份 | → **不变** |

### 2. 价格转换公式

$$
\text{FOB}_{\text{adjusted}} = \text{CIF}_{\text{original}} \times (1 - \tau)
$$

其中：
- $\text{CIF}_{\text{original}}$: 原始 Import 记录的 primaryValue
- $\tau$: 贸易成本率（默认0.06）
- $\text{FOB}_{\text{adjusted}}$: 调整后的 Export 视角 primaryValue

### 3. 物理量保持不变的原因

**qty (数量)** 和 **netWgt (净重)** 是客观物理量：
- 无论从出口侧还是进口侧报告，同一批货物的物理量相同
- 不受价格口径（CIF/FOB）影响
- 因此无需调整

---

## ⚙️ 高级配置

### 动态 τ 计算（可选扩展）

当前实现使用固定 τ=0.06。如需更精确的转换，可集成重力模型：

```python
# 来自 code/6-bilateral-trade-reconcile/tau-calculator/
from tau_calculator import compute_dynamic_tau

# 基于国家对距离动态计算 τ
tau_dynamic = compute_dynamic_tau(exporter="MOZ", importer="GBR", year=2020)
# 结果可能因距离不同而变化
```

**建议**:
- 对于大多数应用，**固定 τ=0.06 已足够准确**
- 如需发表学术论文或高精度分析，考虑使用动态 τ

---

## ✅ 验证检查清单

运行测试脚本验证转换效果：

```bash
python test_conversion.py
```

**预期输出**:
```
✓ 读取原始数据: 20 条记录
✓ 筛选 MOZ↔GBR: 20 条记录
✓ Export 视角: 6 条
✓ Import 视角: 14 条 (需转换)
✓ CIF→FOB 转换: τ=6.00%, 14 条 Import 记录已调整
✓ 输出记录数: 20 (Export原始 6 + 转换后 14)
✓ 年份覆盖: 20 / 20 年
✅ 2005-2024年完整覆盖！无缺失！
✅ CIF→FOB 转换正确!
```

---

## 📈 性能指标

基于测试数据 (MOZ↔GBR, 20条记录):

| 指标 | 数值 |
|------|------|
| 输入记录数 | 20 |
| 原始 Export | 6 (30%) |
| 需转换 Import | 14 (70%) |
| 输出记录数 | 20 |
| 年份覆盖率 | **100% (20/20)** |
| 处理耗时 | < 1秒 |

---

## 🔄 在数据流水线中的位置

```
原始数据 (UN Comtrade CSV)
    ↓
[1] 下载与整理
    ↓
[2] cmdCode-qtyUnitCode 映射
    ↓
[3] SUV 计算
    ↓
[4] 清洗 (ML + 层次化补值)
    ↓
[5] Reflow 重流处理
    ↓
[6] HS 编码转换
    ↓
[7] 双边贸易协调 (bilateral-reconcile)
    ↓  输出: 混合 Export/Import 记录
[8] ★ 统一 Export 视角 (keep-export)  ← 本模块
    ↓  输出: 纯 Export 视角, 完整时间序列
[下游分析] 物质流计算、可视化等
```

---

## 🛠️ 故障排除

### 问题1: 转换后 primaryValue 变小了？

**正常现象！** CIF → FOB 转换会减少约6%的价值。

**原因**: CIF 包含国际运费和保险费，FOB 不包含这些成本。

**验证**: 
```python
# 检查转换比例
ratio = after_conversion / before_conversion
# 应该接近 0.94 (即 1 - 0.06)
```

### 问题2: 某些年份仍然缺失？

**可能原因**:
1. 输入数据本身缺少该年份（步骤7未保留）
2. 该年份在原始 Comtrade 数据中就不存在

**解决方案**:
- 检查步骤7的输入数据
- 在 UN Comtrade 数据库查询原始记录

### 问题3: τ 应该设为多少？

**推荐值**:
- **全球平均**: 0.06 (6%)
- **短距离贸易** (邻国): 0.03-0.05
- **长距离贸易** (跨洲): 0.08-0.12
- **高价值/低重量货物** (电子产品): 0.02-0.04
- **低价值/高重量货物** (原材料): 0.07-0.10

对于原铝 (HS 760110)，建议使用 **0.06-0.08**。

---

## 📚 参考资料

1. **UN Comtrade 数据标准**: https://comtradeplus.un.org/
2. **Harvard Growth Lab CIF/FOB 方法论**: Lukaszuk & Torun (2022)
3. **CEPII 地理距离数据库**: 用于动态 τ 计算
4. **国际贸易术语**: Incoterms 2020 (CIF/FOB 定义)

---

## 👥 维护信息

- **创建日期**: 2026-05-17
- **适用范围**: 步骤7之后的 bilateral_reconciled 数据
- **依赖项**: pandas, numpy (Python 3.8+)
- **兼容性**: Windows/Linux/macOS
