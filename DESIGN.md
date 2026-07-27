# DESIGN.md

> 用“统一职责分层 + 横切治理 + 独立技术视图”呈现一张可答辩、可审查、分类严格的 MFA-Web 学术架构总图。

## 1. Visual Theme & Atmosphere

**Style**: Academic Systems Blueprint（学术系统蓝图）
**Keywords**: 严谨、复杂、秩序、科技、可信、层次清晰、可审查、可投屏
**Tone**: 高信息密度但结构稳定，突出软件工程分类 — NOT 炫技堆栈、概念混排、微服务幻觉
**Feel**: 像一张经过架构评审委员会签字的研究平台总图，而不是功能清单海报。

**Interaction Tier**: L1 精致静态
**Dependencies**: CSS only

架构表达采用三种互不混用的视觉语法：

1. 水平堆叠区仅表达“软件职责层级”；
2. 垂直侧栏仅表达“横切治理能力”；
3. 底部附录区表达“关键机制、技术实现与部署资源”，明确标注不参与逻辑分层。

## 2. Color Palette & Roles

```css
:root {
  /* Backgrounds */
  --bg: #071426;
  --surface: #FFFFFF;
  --surface-alt: #F4F8FC;
  --surface-hover: #EEF5FC;
  --canvas: #0D2440;
  --canvas-deep: #081A30;

  /* Borders */
  --border: #C9D7E6;
  --border-hover: #7BA7D1;
  --border-strong: #274C77;

  /* Text */
  --text: #102A43;
  --text-secondary: #486581;
  --text-tertiary: #829AB1;
  --text-on-dark: #F6FAFD;

  /* Layer accents */
  --presentation: #1677FF;
  --application: #0E9F6E;
  --processing: #7C3AED;
  --data: #D97706;
  --infrastructure: #C2413B;

  /* Cross-cutting accents */
  --governance: #0891B2;
  --security: #BE123C;
  --operations: #4F46E5;

  /* Accent */
  --accent: #22D3EE;
  --accent-hover: #67E8F9;

  /* RGB variants for rgba() */
  --bg-rgb: 7, 20, 38;
  --accent-rgb: 34, 211, 238;
  --presentation-rgb: 22, 119, 255;
  --application-rgb: 14, 159, 110;
  --processing-rgb: 124, 58, 237;
  --data-rgb: 217, 119, 6;
  --infrastructure-rgb: 194, 65, 59;

  /* Semantic */
  --success: #15803D;
  --error: #B91C1C;
  --warning: #B45309;
}
```

**Color Rules:**

- 所有颜色必须通过 CSS 变量引用，组件内部禁止硬编码十六进制颜色。
- 五个逻辑层一层一色；颜色只表示职责层级，不表示技术栈或成熟度。
- 横切能力使用独立色系和纵向布局，禁止与水平层混排。
- “规划/目标能力”通过虚线边框和 `TARGET` 标签表达，不通过降低透明度表达。
- 深色只用于页面背景、标题区和技术附录；核心分层区保持浅色高可读。

## 3. Typography Rules

**Font Stack:**

```css
@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@500;600&family=Noto+Sans+SC:wght@400;500;600;700;800;900&display=swap');
```

| Role | Font | Size | Weight | Line Height | Letter Spacing |
|------|------|------|--------|-------------|----------------|
| Hero H1 | Noto Sans SC | clamp(30px, 2.5vw, 46px) | 900 | 1.18 | 0.04em |
| Section H2 | Noto Sans SC | 22px | 800 | 1.3 | 0.02em |
| H3 | Noto Sans SC | 16px | 700 | 1.4 | — |
| Body | Noto Sans SC | 13px | 500 | 1.65 | — |
| Label | IBM Plex Mono, Noto Sans SC | 11px | 600 | 1.4 | 0.1em |
| Mono/Code | IBM Plex Mono | 12px | 500 | 1.5 | — |

**Typography Rules:**

- 架构层名称必须使用 800 以上字重，组件名称使用 600–700。
- 中英文技术名词间保留半角空格。
- 所有层级名称同时提供中文主标题和英文/序号辅助标签。
- **NEVER use**: Comic Sans、手写体、楷体、装饰性衬线体。

**Text Decoration:**

- Hero H1：允许青蓝色渐变字，但不叠加文字投影。
- Section H2：纯色，不使用渐变和投影。
- 层级编号：使用细线、圆点与等宽字体，不使用拟物图标。
- 正文及组件名称：不使用任何文字装饰。

## 4. Component Stylings

### Buttons

页面为报告型交付，仅保留“打印/返回顶部”等可选工具按钮。

```css
.tool-button {
  min-height: 44px;
  padding: 0 16px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text);
  font: 600 13px/1 "Noto Sans SC", sans-serif;
  cursor: pointer;
  transition: transform 160ms ease, border-color 160ms ease, background 160ms ease;
}
.tool-button:hover {
  border-color: var(--border-hover);
  background: var(--surface-hover);
  transform: translateY(-1px);
}
.tool-button:active { transform: translateY(0); }
.tool-button:focus-visible {
  outline: 3px solid rgba(var(--accent-rgb), 0.28);
  outline-offset: 2px;
}
.tool-button:disabled {
  cursor: not-allowed;
  opacity: 0.45;
  transform: none;
}
```

### Layer Cards

```css
.layer-card {
  position: relative;
  border: 1px solid var(--border);
  border-left: 8px solid var(--layer-color);
  border-radius: 14px;
  background: var(--surface);
  box-shadow: var(--shadow-subtle);
  transition: transform 180ms ease, box-shadow 180ms ease, border-color 180ms ease;
}
.layer-card:hover {
  transform: translateY(-2px);
  border-color: var(--border-hover);
  box-shadow: var(--shadow-elevated);
}
.layer-card:focus-within {
  outline: 3px solid rgba(var(--accent-rgb), 0.2);
  outline-offset: 2px;
}
```

### Capability Cards

```css
.capability {
  min-height: 68px;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface-alt);
  color: var(--text);
}
.capability:hover {
  border-color: var(--border-hover);
  background: var(--surface-hover);
}
.capability strong {
  display: block;
  margin-bottom: 4px;
  font-size: 14px;
}
.capability small {
  color: var(--text-secondary);
  font-size: 11px;
}
```

### Navigation / Metadata Ribbon

```css
.meta-ribbon {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  padding: 10px 14px;
  border: 1px solid rgba(var(--accent-rgb), 0.2);
  border-radius: 12px;
  background: rgba(var(--accent-rgb), 0.07);
}
.meta-ribbon:hover {
  border-color: rgba(var(--accent-rgb), 0.42);
}
```

### Links

```css
a {
  color: var(--accent);
  text-decoration: none;
  text-underline-offset: 4px;
}
a:hover { text-decoration: underline; }
a:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
  border-radius: 3px;
}
```

### Tags / Badges

```css
.badge {
  display: inline-flex;
  align-items: center;
  min-height: 24px;
  padding: 3px 9px;
  border: 1px solid currentColor;
  border-radius: 999px;
  font: 600 10px/1 "IBM Plex Mono", monospace;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.badge--target { border-style: dashed; }
.badge--crosscut { color: var(--governance); }
```

### Cross-cutting Rails

```css
.crosscut-rail {
  display: grid;
  align-content: center;
  gap: 12px;
  min-width: 150px;
  padding: 18px 14px;
  border: 1px solid var(--border);
  border-top: 5px solid var(--rail-color);
  border-radius: 14px;
  background: linear-gradient(180deg, var(--surface), var(--surface-alt));
}
.crosscut-rail:hover {
  border-color: var(--border-hover);
}
```

### Dependency Connectors

```css
.dependency {
  position: relative;
  height: 24px;
  color: var(--text-tertiary);
  text-align: center;
  font: 600 10px/24px "IBM Plex Mono", monospace;
  letter-spacing: 0.08em;
}
.dependency::before {
  content: "";
  position: absolute;
  left: 50%;
  top: 2px;
  bottom: 2px;
  border-left: 1px dashed var(--border-strong);
}
.dependency::after {
  content: "▼";
  position: relative;
  z-index: 1;
  padding: 0 8px;
  background: var(--canvas-deep);
}
```

## 5. Layout Principles

**Container:**

- Max width: 1880px
- Desktop padding: 28px
- Narrow text variant: 920px
- Print target: landscape, one-page-first，必要时允许附录落入第二页

**Spacing Scale:**

- Section padding: 18px–24px
- Component gap: 12px–16px
- Card internal padding: 14px–18px

**Grid:**

```css
.architecture-shell {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 176px;
  gap: 18px;
}
.layer-stack { display: grid; gap: 0; }
.capability-grid {
  display: grid;
  grid-template-columns: repeat(var(--columns, 4), minmax(0, 1fr));
  gap: 12px;
}
.appendix-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  gap: 18px;
}
```

逻辑层从上到下严格采用：

1. 交互展示层（Presentation）
2. 应用与领域服务层（Application & Domain Services）
3. 数据处理与集成层（Data Processing & Integration）
4. 数据资产与存储层（Data Assets & Storage）
5. 基础设施与运行平台层（Infrastructure & Runtime）

横切能力固定为：

- 安全与合规
- 数据治理与质量
- 可观测性与运维

关键 Agent 流程、清洗算法和技术栈放入“机制与实现附录”，禁止伪装成逻辑层。

## 6. Depth & Elevation

```css
:root {
  --shadow-flat: none;
  --shadow-subtle: 0 8px 24px rgba(var(--bg-rgb), 0.12);
  --shadow-elevated: 0 14px 34px rgba(var(--bg-rgb), 0.18);
  --shadow-hero: 0 24px 70px rgba(var(--bg-rgb), 0.32);
}
```

| Level | Treatment | Use |
|-------|-----------|-----|
| Flat | 无阴影 | 标签、连接线、图例 |
| Subtle | 轻阴影 | 逻辑层、横切能力 |
| Elevated | 中阴影 | hover、机制附录 |
| Hero | 深色大面积阴影 | 总体画布 |

## 7. Animation & Interaction

**Motion Philosophy**: 报告优先，动效只用于建立阅读顺序，不参与表达架构语义。
**Tier**: L1

### Dependencies

```html
<!-- CSS only; no runtime dependency -->
```

### Entrance Animation

```css
@keyframes report-enter {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: translateY(0); }
}
.report-header,
.layer-card,
.crosscut-rail,
.appendix-panel {
  animation: report-enter 480ms cubic-bezier(.2,.8,.2,1) both;
}
.layer-card:nth-child(2) { animation-delay: 60ms; }
.layer-card:nth-child(3) { animation-delay: 120ms; }
.layer-card:nth-child(4) { animation-delay: 180ms; }
.layer-card:nth-child(5) { animation-delay: 240ms; }
```

### Scroll Behavior

```css
html { scroll-behavior: smooth; }
```

### Hover & Focus States

```css
@media (hover: hover) {
  .capability,
  .layer-card,
  .crosscut-rail,
  .appendix-panel {
    transition: transform 180ms ease, box-shadow 180ms ease, border-color 180ms ease;
  }
}
:focus-visible {
  outline: 3px solid rgba(var(--accent-rgb), 0.32);
  outline-offset: 3px;
}
```

### Reduced Motion

```css
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    scroll-behavior: auto !important;
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
```

## 8. Do's and Don'ts

### Do

- 每个水平层只包含同一抽象维度的软件职责。
- 用“组件/能力”而不是“微服务”命名尚未声明独立部署的模块。
- 明确标注“目标架构 / 学术展示”，允许目标技术能力存在。
- 将技术选型放入独立实现视图，不作为架构层。
- 将算法流程放入机制附录，并标注其服务于哪个逻辑层。
- 让所有依赖箭头具有明确方向和图例。
- 让安全、治理、运维贯穿全部层。
- 保留 DB、CACHE、OSS、SLB 等高技术含量元素，但放入基础设施层并用 `TARGET` 标识。

### Don't

- ❌ 不要把业务功能、技术框架、算法流程和物理资源放在同一级。
- ❌ 不要再使用“应用层 → 业务应用层”的同义嵌套。
- ❌ 不要使用“公共服务层”作为无法分类内容的兜底容器。
- ❌ 不要把 Next.js、Flask、ECharts 命名为“技术服务层”。
- ❌ 不要把数据处理动作和数据资产并列在同一个子层。
- ❌ 不要把安全防护仅画成底层资源节点。
- ❌ 不要使用无语义的五组重复箭头。
- ❌ 不要把前端组件误标为可独立部署服务。
- ❌ 不要使用过多渐变、发光或装饰图标遮蔽层级关系。
- ❌ 不要省略架构状态、视图类型、图例、版本和日期。

## 9. Responsive Behavior

**Breakpoints:**

| Name | Width | Key Changes |
|------|-------|-------------|
| Wide Desktop | > 1440px | 五层主栈 + 右侧横切能力并排 |
| Desktop/Tablet | 900–1440px | 主栈保持；横切能力改为顶部三列 |
| Mobile | < 900px | 单列阅读；横切能力和附录依次排列 |

**Touch Targets:** minimum 44 × 44px
**Collapsing Strategy:** 能力卡片从 5/4 列依次折叠为 2 列和 1 列；不允许整体画布通过固定宽度造成横向滚动。

```css
@media (max-width: 1440px) {
  .architecture-shell { grid-template-columns: 1fr; }
  .crosscut-group {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
@media (max-width: 900px) {
  body { padding: 12px; }
  .capability-grid,
  .appendix-grid,
  .crosscut-group {
    grid-template-columns: 1fr;
  }
  .layer-card { border-left-width: 5px; }
}
@media print {
  body { background: #FFFFFF; padding: 0; }
  .tool-button { display: none; }
  .report-canvas { box-shadow: none; }
  .layer-card,
  .appendix-panel { break-inside: avoid; }
}
```
