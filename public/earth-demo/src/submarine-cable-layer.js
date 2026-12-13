import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

// 海底光缆图层：TeleGeography（submarinecablemap.com）公开数据的只读演示层。
// 光缆用「屏幕空间四边形」画成恒定像素宽度的折线（WebGL 的 lineWidth 在多数平台被限制为 1px），
// 登陆站用 instanced billboard 光点。两者都按 uMorph 在球体/平面两套坐标之间插值，
// 所以展开平面时不需要 CPU 逐帧重算。

export const SUBMARINE_CABLE_STORAGE_KEY = 'tianditu-earth-submarine-cables-v1';

export const DEFAULT_SUBMARINE_CABLE_SETTINGS = Object.freeze({
  visible: true,
  cableOpacity: 0.9,
  cableColor: '#38d6ff',
  cableWidth: 1.6,
  showLandingPoints: true,
  landingSize: 3.2,
  landingColor: '#ffe3a3',
  landingGlow: 1.15,
  colorMode: 'era',
  // 数据流光：沿每根缆跑一个「彗星」，头亮尾淡，代表数据传输。
  flowVisible: true,
  flowSpeed: 0.18,
  flowLength: 0.14,
  flowIntensity: 1,
  // 流光颜色 × 混色强度：最终流光色 = mix(缆线颜色, flowColor, flowTint)。
  // 默认 #ffffff + 0.62 就是以前写死的「往白色掺 62%」，所以老配置/老观感完全不变。
  flowColor: '#ffffff',
  flowTint: 0.62,
  // 鼠标悬浮聚焦：悬浮某个登陆站/某条缆时，只留它和相关缆，其它压暗。
  hoverFocus: true,
  // 登陆站容量柱（2026-10-26 用户要求）：每个有缆的登陆站一根柱子，高度代表「设计容量」。
  // 数据文件里没有容量，按「该站所有缆的设计容量之和」估：单缆容量按投产年代给档（见
  // STATION_CAPACITY_ERA_TBPS），所以柱子高度既跟缆数走、也跟缆的新旧有关。
  showStationPillars: true,
  stationPillarHeight: 0.05,
  stationPillarWidth: 0.0035,
  stationPillarOpacity: 0.62,
  stationPillarColor: '#7fd8ff'
});

// 着色方式：单色 / 状态 / 启用年代 / 长度 / 所有者 / 承建商。
// 分类来自 data/submarine-cable-meta.json（TeleGeography 单缆详情：rfs、is_planned、length、owners、suppliers）。
export const CABLE_COLOR_MODES = Object.freeze([
  'single',
  'status',
  'era',
  'length',
  'owner',
  'supplier'
]);

const CABLE_DATA_URL = './data/submarine-cable-paths.geojson?v=20261026-1';
const LANDING_DATA_URL = './data/submarine-landing-points.geojson?v=20261026-1';
const META_DATA_URL = './data/submarine-cable-meta.json?v=20261026-1';

// 所有者 / 承建商的调色板顺序必须和 meta 里的 ownersTop / suppliersTop 一致（生成脚本按缆数降序）。
const OWNER_COLORS = [
  '#3373ff',
  '#38d6ff',
  '#2fd4a8',
  '#ffd166',
  '#ff9f43',
  '#ff6b6b',
  '#c77dff',
  '#8ec7ff',
  '#66d9a6',
  '#f2a1c0'
];
const SUPPLIER_COLORS = [
  '#3373ff',
  '#38d6ff',
  '#2fd4a8',
  '#ffd166',
  '#ff9f43',
  '#c77dff',
  '#ff6b6b'
];
const OTHER_COLOR = '#5c6674';
const UNKNOWN_COLOR = '#3d444e';

const ERA_BUCKETS = [
  { key: 'era-1', label: '1999 及以前', color: '#6f7bf7', max: 1999 },
  { key: 'era-2', label: '2000–2009', color: '#2f9bff', max: 2009 },
  { key: 'era-3', label: '2010–2014', color: '#22d3c5', max: 2014 },
  { key: 'era-4', label: '2015–2019', color: '#3ddc84', max: 2019 },
  { key: 'era-5', label: '2020–2024', color: '#ffc247', max: 2024 },
  { key: 'era-6', label: '2025 及以后', color: '#ff6b8a', max: Infinity }
];

const LENGTH_BUCKETS = [
  { key: 'len-1', label: '< 1,000 km', color: '#8aa0b8', max: 1000 },
  { key: 'len-2', label: '1,000–5,000 km', color: '#38bdf8', max: 5000 },
  { key: 'len-3', label: '5,000–10,000 km', color: '#a78bfa', max: 10000 },
  { key: 'len-4', label: '≥ 10,000 km', color: '#fb7185', max: Infinity }
];

const STATUS_BUCKETS = [
  { key: 'active', label: '已投产', color: '#38d6ff' },
  { key: 'planned', label: '规划中', color: '#ffb347' }
];

const DEG2RAD = Math.PI / 180;
const CABLE_RADIUS = 1.0022;
const LANDING_RADIUS = 1.0036;
const CABLE_FLAT_Z = 0.004;
const LANDING_FLAT_Z = 0.005;
const MAX_SEGMENT_DEGREES = 2;
const SEAM_LON = -18.5;

// ── 登陆站「设计容量」估算（2026-10-26，演示用编造值）──────────────────────────
// 数据里没有容量字段，按「每根缆的投产年代」给单缆设计容量，站点容量 = 该站所有缆之和：
//   ≤1999 → 5 Tbps，2000–2009 → 10，2010–2019 → 20，≥2020 → 40；年代缺失按 10（中间档）。
// 依据是公开资料的代际差异：早期 WDM 系统几 Tbps，2020 年代的 SDM 新缆单系统可达数十 Tbps。
// 因为多数站只有 1 根缆（1,587 个有缆站里 p50 = 1、p90 = 3、最多 19），柱子高度用 log 压缩映射，
// 否则「1 根缆」和「19 根缆」差 19 倍，绝大多数柱子会矮到看不见。
const STATION_CAPACITY_ERA_TBPS = [
  { maxYear: 1999, tbps: 5 },
  { maxYear: 2009, tbps: 10 },
  { maxYear: 2019, tbps: 20 },
  { maxYear: Infinity, tbps: 40 }
];
const STATION_CAPACITY_UNKNOWN_TBPS = 10;
// 柱子几何：六棱柱，单位高度、单位半径，靠实例属性缩放；顶部收到 55%（下粗上细）。
const STATION_PILLAR_SIDES = 6;
const STATION_PILLAR_TOP_SCALE = 0.55;
// 最矮的柱子也要占满「柱子高度」滑块的 16%，不然一根缆的小站会完全看不见。
const STATION_PILLAR_MIN_HEIGHT = 0.16;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function hashUnit(value) {
  const result = Math.sin(value * 12.9898 + 4.1414) * 43758.5453;
  return result - Math.floor(result);
}

function normalizeLongitude(lon) {
  return ((lon + 540) % 360) - 180;
}

function lonLatToVec3(lon, lat, radius, globeLonOffset) {
  const phi = (90 - lat) * DEG2RAD;
  const theta = (lon + globeLonOffset) * DEG2RAD;
  return new THREE.Vector3(
    radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    -radius * Math.sin(phi) * Math.sin(theta)
  );
}

function flatXAtSeam(lon, seam) {
  const relative = ((lon - seam) % 360 + 360) % 360;
  return relative / 180 - 1;
}

function wrapLongitudeDelta(delta) {
  return ((delta + 180) % 360 + 360) % 360 - 180;
}

function angularSpanDegrees(lon1, lat1, lon2, lat2) {
  const p1 = lonLatToVec3(lon1, lat1, 1, 0);
  const p2 = lonLatToVec3(lon2, lat2, 1, 0);
  const dot = clamp(p1.dot(p2), -1, 1);
  return Math.acos(dot) / DEG2RAD;
}

export function sanitizeSubmarineCableSettings(raw) {
  const settings = { ...DEFAULT_SUBMARINE_CABLE_SETTINGS };
  if (!raw || typeof raw !== 'object') return settings;
  if (typeof raw.visible === 'boolean') settings.visible = raw.visible;
  if (typeof raw.showLandingPoints === 'boolean') {
    settings.showLandingPoints = raw.showLandingPoints;
  }
  const opacity = Number(raw.cableOpacity);
  if (Number.isFinite(opacity)) settings.cableOpacity = clamp(opacity, 0, 1);
  const width = Number(raw.cableWidth);
  if (Number.isFinite(width)) settings.cableWidth = clamp(width, 0.4, 6);
  const size = Number(raw.landingSize);
  if (Number.isFinite(size)) settings.landingSize = clamp(size, 0, 14);
  const glow = Number(raw.landingGlow);
  if (Number.isFinite(glow)) settings.landingGlow = clamp(glow, 0.1, 4);
  if (typeof raw.cableColor === 'string' && /^#[0-9a-f]{6}$/i.test(raw.cableColor)) {
    settings.cableColor = raw.cableColor;
  }
  if (typeof raw.landingColor === 'string' && /^#[0-9a-f]{6}$/i.test(raw.landingColor)) {
    settings.landingColor = raw.landingColor;
  }
  if (CABLE_COLOR_MODES.includes(raw.colorMode)) settings.colorMode = raw.colorMode;
  if (typeof raw.flowVisible === 'boolean') settings.flowVisible = raw.flowVisible;
  const flowSpeed = Number(raw.flowSpeed);
  if (Number.isFinite(flowSpeed)) settings.flowSpeed = clamp(flowSpeed, 0.02, 1.2);
  const flowLength = Number(raw.flowLength);
  if (Number.isFinite(flowLength)) settings.flowLength = clamp(flowLength, 0.01, 0.5);
  const flowIntensity = Number(raw.flowIntensity);
  if (Number.isFinite(flowIntensity)) settings.flowIntensity = clamp(flowIntensity, 0, 2);
  if (typeof raw.flowColor === 'string' && /^#[0-9a-f]{6}$/i.test(raw.flowColor)) {
    settings.flowColor = raw.flowColor;
  }
  const flowTint = Number(raw.flowTint);
  if (Number.isFinite(flowTint)) settings.flowTint = clamp(flowTint, 0, 1);
  if (typeof raw.hoverFocus === 'boolean') settings.hoverFocus = raw.hoverFocus;
  if (typeof raw.showStationPillars === 'boolean') {
    settings.showStationPillars = raw.showStationPillars;
  }
  const pillarHeight = Number(raw.stationPillarHeight);
  if (Number.isFinite(pillarHeight)) {
    settings.stationPillarHeight = clamp(pillarHeight, 0, 0.2);
  }
  const pillarWidth = Number(raw.stationPillarWidth);
  if (Number.isFinite(pillarWidth)) {
    settings.stationPillarWidth = clamp(pillarWidth, 0.0005, 0.02);
  }
  const pillarOpacity = Number(raw.stationPillarOpacity);
  if (Number.isFinite(pillarOpacity)) {
    settings.stationPillarOpacity = clamp(pillarOpacity, 0, 1);
  }
  if (
    typeof raw.stationPillarColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(raw.stationPillarColor)
  ) {
    settings.stationPillarColor = raw.stationPillarColor;
  }
  return settings;
}

const CABLE_VERTEX_SHADER = `
attribute vec3 aStart;
attribute vec3 aEnd;
attribute vec3 aStartFlat;
attribute vec3 aEndFlat;
// aColor 是每条缆的分类颜色（单色模式下就是用户选的颜色），aTint 只用于单色模式的明暗微差。
attribute vec3 aColor;
attribute float aTint;
attribute float aAlong;
attribute float aCross;
// 数据流光：aFlow 是这一小段在整根缆上的起止归一化位置，aFlowPhase 是每根缆的随机相位。
attribute vec2 aFlow;
attribute float aFlowPhase;
// 悬浮聚焦：1 = 属于当前悬浮对象的相关线缆，0 = 其它（按 uFocusDim 压淡）。
attribute float aFocus;

uniform float uMorph;
uniform float uWidth;
uniform float uPixelScale;
uniform float uTintMix;
uniform float uTime;
uniform float uFlowSpeed;
uniform float uFlowLength;
uniform float uFlowGain;
uniform float uFocusEnabled;
uniform float uFocusDim;

varying vec3 vColor;
varying float vCross;
// 流光交给片元着色器算：缆的每一段在屏幕上可能长达几十像素（有 920 段 > 500 km、最长 5,650 km），
// 若只在顶点上评估彗星，形状就被压成「两个端点之间的线性插值」，表现是一整段亮/暗地跳，看着就是顿挫。
// 所以顶点只把「沿缆归一化位置」和「每根缆的相位」传下去，脉冲在片元里逐像素评估，长段也是连续移动的。
varying float vFlowU;
varying float vFlowPhase;
varying float vFocusAlpha;
varying float vFocusBoost;

void main() {
  vec3 startPos = mix(aStart, aStartFlat, uMorph);
  vec3 endPos = mix(aEnd, aEndFlat, uMorph);
  vec4 viewStart = modelViewMatrix * vec4(startPos, 1.0);
  vec4 viewEnd = modelViewMatrix * vec4(endPos, 1.0);

  vec3 axis = viewEnd.xyz - viewStart.xyz;
  float axisLength = length(axis);
  axis = axisLength > 1e-7 ? axis / axisLength : vec3(0.0, 0.0, 1.0);
  vec3 toCamera = normalize(-viewStart.xyz);
  vec3 side = cross(axis, toCamera);
  float sideLength = length(side);
  side = sideLength > 1e-7 ? side / sideLength : vec3(1.0, 0.0, 0.0);

  vec4 viewPosition = mix(viewStart, viewEnd, aAlong);
  float halfWidth = uWidth * uPixelScale * max(-viewPosition.z, 0.001) * 0.5;

  // 数据流光：每根缆两颗彗星（相位差半圈），沿缆从起点跑到终点，脉冲在片元里按像素计算（见上方说明）。
  vFlowU = mix(aFlow.x, aFlow.y, aAlong);
  vFlowPhase = aFlowPhase;
  // 悬浮聚焦：相关缆略加粗保持原样，其它缆压淡；没有聚焦时两者都是恒等变换。
  float focusBoost = aFocus * uFocusEnabled;
  halfWidth *= 1.0 + 0.35 * focusBoost;
  vFocusAlpha = mix(1.0, uFocusDim, uFocusEnabled * (1.0 - aFocus));
  vFocusBoost = focusBoost;

  viewPosition.xyz += side * halfWidth * aCross;

  vColor = aColor * mix(1.0, aTint, uTintMix);
  vCross = aCross;
  gl_Position = projectionMatrix * viewPosition;
}
`;

const CABLE_FRAGMENT_SHADER = `
uniform float uOpacity;
uniform float uTime;
uniform float uFlowSpeed;
uniform float uFlowLength;
uniform float uFlowGain;
// 流光颜色 + 混色强度（面板「流光颜色 / 流光混色强度」）：
// 最终流光色 = mix(缆线颜色, uFlowColor, uFlowTint)，默认 white × 0.62 与旧版写死的观感一致。
uniform vec3 uFlowColor;
uniform float uFlowTint;

varying vec3 vColor;
varying float vCross;
varying float vFlowU;
varying float vFlowPhase;
varying float vFocusAlpha;
varying float vFocusBoost;

// 一颗「彗星」在沿缆位置 u 处的强度：头部（behind=0）最亮，向后按 smoothstep 衰减到 0；
// behind < 0 表示这个像素还在光点前面没被扫到，不发光。写成无分支形式，片元里逐像素算也不贵。
float pulseAt(float u, float head, float tailSpan) {
  float behind = head - u;
  float t = clamp(1.0 - behind / tailSpan, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t) * step(0.0, behind);
}

void main() {
  float edge = 1.0 - smoothstep(0.55, 1.0, abs(vCross));
  // 逐像素算彗星：长段（最长 5,650 km）上也是连续移动的亮带，不再是整段一起闪。
  float tailSpan = max(uFlowLength, 0.002);
  float head1 = fract(uTime * uFlowSpeed + vFlowPhase);
  float head2 = fract(uTime * uFlowSpeed + vFlowPhase + 0.5);
  float glow = max(pulseAt(vFlowU, head1, tailSpan), pulseAt(vFlowU, head2, tailSpan) * 0.55);
  float coreSpan = max(tailSpan * 0.26, 0.004);
  float core = max(pulseAt(vFlowU, head1, coreSpan), pulseAt(vFlowU, head2, coreSpan) * 0.55);
  float flow = clamp((glow * 0.8 + core) * uFlowGain, 0.0, 2.0);
  float flowMix = clamp(flow, 0.0, 1.0);
  // 流光往 uFlowColor 偏（默认白），但按 uFlowTint 保留分类色的底子，所以开着分类着色也能看出哪一类在流动。
  vec3 flowTint = mix(vColor, uFlowColor, clamp(uFlowTint, 0.0, 1.0));
  vec3 color = mix(vColor, flowTint, flowMix);
  // 以前彗星靠顶点加宽（×1.9）来「有体积」，那在长段上会整段变粗地跳；改成纯亮度，
  // 亮度增益补到 1.6 倍，观感接近、但不再随段长跳变。
  float alpha = min(
    1.0,
    uOpacity * edge * (1.0 + flowMix * 1.6) * vFocusAlpha * (1.0 + 0.45 * vFocusBoost)
  );
  if (alpha <= 0.004) discard;
  gl_FragColor = vec4(color, alpha);
}
`;

/* 登陆站（海缆接入站）造型：高斯软核 + 软光晕 + 高斯软环，三团光叠在一起的发光点（边界是渐变的）。
   2026-10-26 按用户「点的样式改回一开始的样子 / 整枚站点回到改样式之前的软光点」**整段回退**到这套实现。
   中间曾经走过的「中心硬边实心点 + 外层等宽锐利细环」版本（DOT_RADIUS 0.261 / RING_CENTER 0.751 /
   RING_HALF_WIDTH 0.083 / RING_ALPHA 0.9 / ICON_SCALE 4.3、smoothstep 切边 + fwidth 抗锯齿）已整体删掉，
   想再要回去按下面这组数重写即可（快照也留在这段注释里）。
   比例（四边形半径 = 1）：core 高斯衰减 7.0、halo 衰减 2.4 且权重 0.5、软环中心 0.52 半宽 0.14 权重 0.45；
   点里按 core 掺最多 50% 白，所以中心最白、外圈是纯颜色。
   **uSize 的语义回到「整枚图标的直径（px）」**（不是中心点直径），默认 3.2 就等于 3.2px 的软光点。
   常量必须写在这两个着色器模板之前，模板字符串在定义时就会把 ${...} 求值。 */
const LANDING_CORE_FALLOFF = 7.0;
const LANDING_HALO_FALLOFF = 2.4;
const LANDING_HALO_GAIN = 0.5;
const LANDING_SOFT_RING_CENTER = 0.52;
const LANDING_SOFT_RING_WIDTH = 0.14;
const LANDING_SOFT_RING_GAIN = 0.45;

const LANDING_VERTEX_SHADER = `
attribute vec3 aPosition;
attribute vec3 aFlatPosition;
attribute float aScale;
attribute vec2 aQuad;
// 悬浮聚焦：1 = 当前悬浮的登陆站。
attribute float aFocus;

uniform float uMorph;
uniform float uPixelScale;
uniform float uSize;
uniform float uFocusEnabled;
uniform float uFocusDim;

varying vec2 vQuad;
varying float vTone;
varying float vFocusAlpha;
varying float vFocusBoost;

void main() {
  vec3 center = mix(aPosition, aFlatPosition, uMorph);
  vec4 viewPosition = modelViewMatrix * vec4(center, 1.0);
  // uSize = 整枚图标的直径（px），aScale 是逐点微调（0.85~1.25）。
  float iconPx = uSize * aScale;
  // 悬浮到的那枚站点放大一点，其余站点压淡。
  float focusBoost = aFocus * uFocusEnabled;
  iconPx *= 1.0 + 0.5 * focusBoost;
  float halfSize = iconPx * uPixelScale * max(-viewPosition.z, 0.001) * 0.5;
  viewPosition.xy += aQuad * halfSize;

  vQuad = aQuad;
  vTone = aScale;
  vFocusAlpha = mix(1.0, uFocusDim, uFocusEnabled * (1.0 - aFocus));
  vFocusBoost = focusBoost;
  gl_Position = projectionMatrix * viewPosition;
}
`;

const LANDING_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform float uGlow;

varying vec2 vQuad;
varying float vTone;
varying float vFocusAlpha;
varying float vFocusBoost;

const float CORE_FALLOFF = ${LANDING_CORE_FALLOFF.toFixed(2)};
const float HALO_FALLOFF = ${LANDING_HALO_FALLOFF.toFixed(2)};
const float HALO_GAIN = ${LANDING_HALO_GAIN.toFixed(2)};
const float SOFT_RING_CENTER = ${LANDING_SOFT_RING_CENTER.toFixed(2)};
const float SOFT_RING_WIDTH = ${LANDING_SOFT_RING_WIDTH.toFixed(2)};
const float SOFT_RING_GAIN = ${LANDING_SOFT_RING_GAIN.toFixed(2)};

void main() {
  float radius = length(vQuad);
  if (radius > 1.0) discard;

  // 三团光：中心软核、外围大光晕、一圈更淡的软环。全是高斯，没有硬边。
  float core = exp(-radius * radius * CORE_FALLOFF);
  float halo = exp(-radius * radius * HALO_FALLOFF) * HALO_GAIN;
  float ringBand = (radius - SOFT_RING_CENTER) / SOFT_RING_WIDTH;
  float ring = exp(-ringBand * ringBand) * SOFT_RING_GAIN;

  float alpha = (core + halo + ring) * uGlow;
  alpha *= vFocusAlpha * (1.0 + 0.65 * vFocusBoost);
  if (alpha <= 0.004) discard;

  vec3 tint = mix(uColor, vec3(1.0), clamp(core * 0.5, 0.0, 1.0));
  gl_FragColor = vec4(tint * vTone, clamp(alpha, 0.0, 1.0));
}
`;

// 登陆站容量柱（2026-10-26）：每个有缆登陆站一根柱子，高度 ∝ 该站设计容量（缆数 × 年代估算）。
// 柱子是**真几何体**（六棱柱、下粗上细），所以球体模式沿站点法线往外长、平面模式朝 +Z 长，
// 形变过程用 uMorph 插值；不用 billboard 是因为这里要的是「柱状图」的读数，而不是光晕。
const PILLAR_VERTEX_SHADER = `
attribute vec3 aBase;
attribute vec3 aBaseFlat;
attribute float aHeight;
attribute float aFocus;
attribute vec2 aRadial;

uniform float uMorph;
uniform float uHeight;
uniform float uWidth;
uniform float uFocusEnabled;
uniform float uFocusDim;

varying float vH;
varying float vFresnel;
varying float vFocusAlpha;
varying float vFocusBoost;

const float TOP_SCALE = ${STATION_PILLAR_TOP_SCALE.toFixed(2)};
const float MIN_HEIGHT = ${STATION_PILLAR_MIN_HEIGHT.toFixed(2)};

void main() {
  vec3 origin = mix(aBase, aBaseFlat, uMorph);
  // 球体：沿径向朝外；平面：朝 +Z。形变中途两者线性插值再归一化（顶点的位置用同一个 axis）。
  vec3 axis = normalize(mix(normalize(aBase), vec3(0.0, 0.0, 1.0), uMorph));
  // 与 axis 不平行的参考向量（极点附近 axis ≈ ±Y，所以那里换用 +X）。
  vec3 ref = abs(axis.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  vec3 right = normalize(cross(ref, axis));
  vec3 forward = cross(axis, right);

  float focusBoost = aFocus * uFocusEnabled;
  float barHeight = uHeight * (MIN_HEIGHT + (1.0 - MIN_HEIGHT) * aHeight);
  barHeight *= 1.0 + 0.22 * focusBoost;
  // 容量大的柱子略微更粗，枢纽一眼能认出来。
  float barRadius = uWidth * (0.72 + 0.45 * aHeight);
  float taper = mix(1.0, TOP_SCALE, position.y);

  vec3 radial = right * position.x + forward * position.z;
  vec3 world = origin + axis * (position.y * barHeight) + radial * barRadius * taper;
  vec4 viewPosition = modelViewMatrix * vec4(world, 1.0);

  vec3 normalWorld = normalize(right * aRadial.x + forward * aRadial.y);
  vec3 normalView = normalize(mat3(modelViewMatrix) * normalWorld);
  vFresnel = 1.0 - abs(normalView.z);
  vH = position.y;
  vFocusAlpha = mix(1.0, uFocusDim, uFocusEnabled * (1.0 - aFocus));
  vFocusBoost = focusBoost;
  gl_Position = projectionMatrix * viewPosition;
}
`;

const PILLAR_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform float uOpacity;

varying float vH;
varying float vFresnel;
varying float vFocusAlpha;
varying float vFocusBoost;

void main() {
  // 越往上越淡（光柱感），侧面轮廓（fresnel 大）稍亮一点，细柱子才不会像一块纯色。
  float heightFade = mix(1.0, 0.16, pow(clamp(vH, 0.0, 1.0), 1.55));
  float shade = 0.58 + 0.42 * vFresnel;
  float alpha = uOpacity * heightFade * shade * vFocusAlpha * (1.0 + 0.55 * vFocusBoost);
  if (alpha <= 0.004) discard;
  // 顶部往白里掺，读起来像「容量条」；整体再乘一点高度增益，柱子头更亮。
  vec3 color = mix(uColor, mix(uColor, vec3(1.0), 0.55), smoothstep(0.35, 1.0, vH));
  gl_FragColor = vec4(color * (0.85 + 0.45 * vH), clamp(alpha, 0.0, 1.0));
}
`;

function createQuadAttributes() {
  // 每条线拆成 4 个三角形（沿横向插值到中线），这样片元着色器可以拿到 |cross| 做边缘柔化。
  const along = [0, 0, 0, 1, 1, 1];
  const cross = [-1, 0, 1, -1, 0, 1];
  const index = [0, 1, 3, 1, 4, 3, 1, 2, 4, 2, 5, 4];
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(18), 3));
  geometry.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  geometry.setAttribute('aCross', new THREE.Float32BufferAttribute(cross, 1));
  geometry.setIndex(index);
  return geometry;
}

function createLandingQuad() {
  const positions = [
    -1, -1, 0, 1, -1, 0, -1, 1, 0,
    1, -1, 0, 1, 1, 0, -1, 1, 0
  ];
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute(
    'aQuad',
    new THREE.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1], 2)
  );
  return geometry;
}

// 容量柱的底模：六棱柱，单位高、单位半径，顶点里 position.xz 是单位圆方向、position.y 是 0/1，
// aRadial 把同一个方向再传一遍给法线用。逐站差异全在实例属性（aBase / aHeight / aFocus）里。
function createStationPillarGeometry() {
  const positions = [];
  const radials = [];
  const index = [];
  for (let side = 0; side < STATION_PILLAR_SIDES; side += 1) {
    const angle = (side / STATION_PILLAR_SIDES) * Math.PI * 2;
    const cx = Math.cos(angle);
    const cz = Math.sin(angle);
    positions.push(cx, 0, cz, cx, 1, cz);
    radials.push(cx, cz, cx, cz);
    const next = (side + 1) % STATION_PILLAR_SIDES;
    const bottom = side * 2;
    const top = bottom + 1;
    const nextBottom = next * 2;
    const nextTop = nextBottom + 1;
    index.push(bottom, top, nextTop, bottom, nextTop, nextBottom);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aRadial', new THREE.Float32BufferAttribute(radials, 2));
  geometry.setIndex(index);
  geometry.instanceCount = 0;
  return geometry;
}

export function createSubmarineCableLayer(options = {}) {
  const {
    morphUniform = { value: 0 },
    globeLonOffset = 0,
    seamLon = SEAM_LON
  } = options;

  const group = new THREE.Group();
  group.name = 'submarine-cable-layer';

  const settings = { ...DEFAULT_SUBMARINE_CABLE_SETTINGS };
  const data = {
    loaded: false,
    failed: false,
    error: null,
    cableCount: 0,
    segmentCount: 0,
    landingCount: 0,
    meta: null,
    metaFailed: false,
    colorMode: settings.colorMode,
    legend: []
  };

  // 分类元数据（data/submarine-cable-meta.json）：id → { r,p,l,o,s,c }。
  // 每个实例记录它在 cableIds 里的下标，这样切换着色方式时只要重写 aColor 一个属性。
  let cableIds = [];
  let instanceCableIndex = null;
  let cableColorArray = null;
  let lastColorFillKey = '';

  // 悬浮聚焦（鼠标悬浮某站点/某缆时只留相关缆）用到的数据：
  // - cablePick: 逐实例的球面/平面起止点（复用构建时的数组），用来做屏幕空间线段拾取；
  // - stationCables / cableStations: 登陆站 ↔ 缆 的对应关系（按缆端点最近站点生成）；
  // - focusArray / landingFocusArray: 逐实例 0/1 标记，写进 aFocus 属性。
  let cablePick = null;
  let cableNames = [];
  let cableEndpoints = [];
  let stationPositions = null;
  let stationFlatPositions = null;
  let stationNames = [];
  let stationScales = null;
  let stationCoords = [];
  let cableStations = new Map();
  let stationCables = new Map();
  let focusArray = null;
  let landingFocusArray = null;
  let focusTarget = null;
  let lastFocusKey = '';
  let landingFeatures = [];

  // 容量柱（2026-10-26）：只为「有缆的登陆站」建实例（无缆站没有容量、不该有柱子），
  // pillarStationIndex 记回原始站点下标，pillarFocusArray 是映射后的 aFocus。
  let pillarStationIndex = [];
  let pillarCapacities = [];
  let pillarFocusArray = null;

  const cableUniforms = {
    uMorph: morphUniform,
    uOpacity: { value: settings.cableOpacity },
    uWidth: { value: settings.cableWidth },
    uPixelScale: { value: 0.0026 },
    uTintMix: { value: settings.colorMode === 'single' ? 1 : 0 },
    uTime: { value: 0 },
    uFlowSpeed: { value: settings.flowSpeed },
    uFlowLength: { value: settings.flowLength },
    uFlowGain: { value: settings.flowVisible ? settings.flowIntensity : 0 },
    uFlowColor: { value: new THREE.Color(settings.flowColor) },
    uFlowTint: { value: settings.flowTint },
    uFocusEnabled: { value: 0 },
    uFocusDim: { value: 0.055 }
  };

  const landingUniforms = {
    uMorph: morphUniform,
    uColor: { value: new THREE.Color(settings.landingColor) },
    uGlow: { value: settings.landingGlow },
    uSize: { value: settings.landingSize },
    uPixelScale: { value: 0.0026 },
    uFocusEnabled: { value: 0 },
    uFocusDim: { value: 0.055 }
  };

  const pillarUniforms = {
    uMorph: morphUniform,
    uColor: { value: new THREE.Color(settings.stationPillarColor) },
    uHeight: { value: settings.stationPillarHeight },
    uWidth: { value: settings.stationPillarWidth },
    uOpacity: { value: settings.stationPillarOpacity },
    uFocusEnabled: { value: 0 },
    uFocusDim: { value: 0.055 }
  };

  const cableGeometry = createQuadAttributes();
  // 混合方式（2026-10-26 用户要求）：缆线从「普通 alpha 覆盖」改成**加法混合**（SRC_ALPHA / ONE），
  // 与登陆站点一致。效果：缆线不再把底下压暗，而是往画面里加光——深色海洋上几乎不变，
  // 亮陆地/城市灯上会明显提亮并发白；多根缆交叠处亮度累加（加法混合的固有特性）。
  // 因为 alpha 仍然乘在颜色上，uOpacity 依旧能整体控制强弱；depthWrite 仍为 false、renderOrder 仍是 6.5。
  const cableMaterial = new THREE.ShaderMaterial({
    uniforms: cableUniforms,
    vertexShader: CABLE_VERTEX_SHADER,
    fragmentShader: CABLE_FRAGMENT_SHADER,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });
  cableMaterial.customProgramCacheKey = () => 'submarine-cable-v3';
  const cableMesh = new THREE.Mesh(cableGeometry, cableMaterial);
  cableMesh.name = 'submarine-cables';
  cableMesh.frustumCulled = false;
  cableMesh.renderOrder = 6.5;
  cableMesh.visible = false;
  group.add(cableMesh);

  const landingGeometry = createLandingQuad();
  const landingMaterial = new THREE.ShaderMaterial({
    uniforms: landingUniforms,
    vertexShader: LANDING_VERTEX_SHADER,
    fragmentShader: LANDING_FRAGMENT_SHADER,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  landingMaterial.customProgramCacheKey = () => 'submarine-cable-landing-v3';
  const landingMesh = new THREE.Mesh(landingGeometry, landingMaterial);
  landingMesh.name = 'submarine-cable-landings';
  landingMesh.frustumCulled = false;
  landingMesh.renderOrder = 6.6;
  landingMesh.visible = false;
  group.add(landingMesh);

  // 登陆站容量柱：1,500 多根六棱柱、1 个 draw call；每帧只更新一个 uMorph。
  const pillarGeometry = createStationPillarGeometry();
  const pillarMaterial = new THREE.ShaderMaterial({
    uniforms: pillarUniforms,
    vertexShader: PILLAR_VERTEX_SHADER,
    fragmentShader: PILLAR_FRAGMENT_SHADER,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });
  pillarMaterial.customProgramCacheKey = () => 'submarine-cable-pillar-v1';
  const pillarMesh = new THREE.Mesh(pillarGeometry, pillarMaterial);
  pillarMesh.name = 'submarine-cable-station-pillars';
  pillarMesh.frustumCulled = false;
  pillarMesh.renderOrder = 6.55;
  pillarMesh.visible = false;
  group.add(pillarMesh);

  function buildCables(features) {
    const starts = [];
    const ends = [];
    const startsFlat = [];
    const endsFlat = [];
    const tints = [];
    const instanceFeature = [];
    const flowUs = [];
    const flowPhases = [];
    const featureEndpoints = [];
    let currentFeatureIndex = 0;
    let currentFlowPhase = 0;
    const bounds = {
      flatXMin: Infinity,
      flatXMax: -Infinity,
      flatYMin: Infinity,
      flatYMax: -Infinity,
      radiusMin: Infinity,
      radiusMax: -Infinity,
      seamJumpSegments: 0
    };

    const pushSegment = (lon1, lat1, lon2, lat2, flatX1, flatX2, u0, u1) => {
      const start = lonLatToVec3(lon1, lat1, CABLE_RADIUS, globeLonOffset);
      const end = lonLatToVec3(lon2, lat2, CABLE_RADIUS, globeLonOffset);
      starts.push(start.x, start.y, start.z);
      ends.push(end.x, end.y, end.z);
      const startX = flatX1 === null ? flatXAtSeam(lon1, seamLon) : flatX1;
      const endX = flatX2 === null ? flatXAtSeam(lon2, seamLon) : flatX2;
      const startY = latToFlatY(lat1);
      const endY = latToFlatY(lat2);
      startsFlat.push(startX, startY, CABLE_FLAT_Z);
      endsFlat.push(endX, endY, CABLE_FLAT_Z);
      bounds.flatXMin = Math.min(bounds.flatXMin, startX, endX);
      bounds.flatXMax = Math.max(bounds.flatXMax, startX, endX);
      bounds.flatYMin = Math.min(bounds.flatYMin, startY, endY);
      bounds.flatYMax = Math.max(bounds.flatYMax, startY, endY);
      bounds.radiusMin = Math.min(bounds.radiusMin, start.length(), end.length());
      bounds.radiusMax = Math.max(bounds.radiusMax, start.length(), end.length());
      if (Math.abs(endX - startX) > 0.5) bounds.seamJumpSegments += 1;
      instanceFeature.push(currentFeatureIndex);
      flowUs.push(u0, u1);
      flowPhases.push(currentFlowPhase);
    };

    features.forEach((feature, featureIndex) => {
      currentFeatureIndex = featureIndex;
      currentFlowPhase = hashUnit(featureIndex + 3.77);
      const lines = feature?.geometry?.coordinates || [];
      const tint = 0.82 + hashUnit(featureIndex + 1.37) * 0.32;
      // 先量一遍每根缆的总长度（度）和每段弧长，给流光的「沿缆进度」做归一化。
      // 用不到的话就是这 12.5k 段的一段额外循环，构建期一次，不影响每帧开销。
      const lineSpans = lines.map((line) => {
        const spans = [];
        for (let index = 1; index < line.length; index += 1) {
          const from = line[index - 1];
          const to = line[index];
          const lon1 = Number(from?.[0]);
          const lat1 = Number(from?.[1]);
          const lon2 = Number(to?.[0]);
          const lat2 = Number(to?.[1]);
          const span = [lon1, lat1, lon2, lat2].every(Number.isFinite)
            ? angularSpanDegrees(lon1, lat1, lon2, lat2)
            : 0;
          spans.push(Number.isFinite(span) && span > 0 ? span : 0);
        }
        return spans;
      });
      const cableLength = lineSpans.reduce(
        (sum, spans) => sum + spans.reduce((lineSum, span) => lineSum + span, 0),
        0
      );
      const safeLength = cableLength > 1e-6 ? cableLength : 1;
      let travelled = 0;
      const endpoints = [];
      lines.forEach((line, lineIndex) => {
        // 记录每条折线的首尾点，后面用「端点最近的登陆站」建立缆 ↔ 站点关系。
        [line[0], line[line.length - 1]].forEach((point) => {
          const lon = Number(point?.[0]);
          const lat = Number(point?.[1]);
          if (Number.isFinite(lon) && Number.isFinite(lat)) endpoints.push([lon, lat]);
        });
        const spans = lineSpans[lineIndex];
        for (let index = 1; index < line.length; index += 1) {
          const from = line[index - 1];
          const to = line[index];
          if (!from || !to) continue;
          const lon1 = Number(from[0]);
          const lat1 = Number(from[1]);
          const lon2 = Number(to[0]);
          const lat2 = Number(to[1]);
          if (![lon1, lat1, lon2, lat2].every(Number.isFinite)) continue;
          const span = spans[index - 1] || 0;
          if (!Number.isFinite(span) || span <= 0.0001) continue;
          const steps = Math.max(1, Math.ceil(span / MAX_SEGMENT_DEGREES));
          // 先拆成 <=2° 的小段，避免长段走成穿球的弦线。
          for (let step = 0; step < steps; step += 1) {
            const t0 = step / steps;
            const t1 = (step + 1) / steps;
            const u0 = (travelled + span * t0) / safeLength;
            const u1 = (travelled + span * t1) / safeLength;
            const aLon = step === 0 ? lon1 : lon1 + (lon2 - lon1) * t0;
            const aLat = step === 0 ? lat1 : lat1 + (lat2 - lat1) * t0;
            const bLon = step === steps - 1 ? lon2 : lon1 + (lon2 - lon1) * t1;
            const bLat = step === steps - 1 ? lat2 : lat1 + (lat2 - lat1) * t1;
            // 平面映射在接缝（经度 -18.5）处会从 x=1 跳到 x=-1，必须拆成两段并钉在缝两侧。
            const relative1 = ((aLon - seamLon) % 360 + 360) % 360;
            const relative2 = relative1 + wrapLongitudeDelta(bLon - aLon);
            if (relative2 > 360 || relative2 < 0) {
              const target = relative2 > 360 ? 360 : 0;
              const t = (target - relative1) / (relative2 - relative1 || 1);
              const crossLat = aLat + (bLat - aLat) * clamp(t, 0, 1);
              const crossLon = normalizeLongitude(seamLon + target);
              const seamX = target === 360 ? 1 : -1;
              const uSplit = (travelled + span * clamp(t0 + (t1 - t0) * clamp(t, 0, 1), 0, 1)) / safeLength;
              pushSegment(aLon, aLat, crossLon, crossLat, null, seamX, u0, uSplit);
              pushSegment(crossLon, crossLat, bLon, bLat, -seamX, null, uSplit, u1);
              tints.push(tint, tint);
              data.segmentCount += 2;
            } else {
              pushSegment(aLon, aLat, bLon, bLat, null, null, u0, u1);
              tints.push(tint);
              data.segmentCount += 1;
            }
          }
          travelled += span;
        }
      });
      featureEndpoints.push(endpoints);
    });

    const instanceCount = starts.length / 3;
    cableGeometry.setAttribute('aStart', new THREE.InstancedBufferAttribute(new Float32Array(starts), 3));
    cableGeometry.setAttribute('aEnd', new THREE.InstancedBufferAttribute(new Float32Array(ends), 3));
    cableGeometry.setAttribute('aStartFlat', new THREE.InstancedBufferAttribute(new Float32Array(startsFlat), 3));
    cableGeometry.setAttribute('aEndFlat', new THREE.InstancedBufferAttribute(new Float32Array(endsFlat), 3));
    cableGeometry.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(tints), 1));
    cableGeometry.setAttribute(
      'aFlow',
      new THREE.InstancedBufferAttribute(new Float32Array(flowUs), 2)
    );
    cableGeometry.setAttribute(
      'aFlowPhase',
      new THREE.InstancedBufferAttribute(new Float32Array(flowPhases), 1)
    );
    focusArray = new Float32Array(instanceCount);
    cableGeometry.setAttribute('aFocus', new THREE.InstancedBufferAttribute(focusArray, 1));
    cableGeometry.instanceCount = instanceCount;
    cableGeometry.computeBoundingSphere();
    cableIds = features.map((feature) => {
      const id = feature?.properties?.id;
      return id == null ? '' : String(id);
    });
    cableNames = features.map((feature) => String(feature?.properties?.name || ''));
    cableEndpoints = featureEndpoints;
    instanceCableIndex = Int32Array.from(instanceFeature);
    cableColorArray = new Float32Array(instanceCount * 3);
    cableGeometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(cableColorArray, 3));
    cablePick = {
      start: Float32Array.from(starts),
      end: Float32Array.from(ends),
      startFlat: Float32Array.from(startsFlat),
      endFlat: Float32Array.from(endsFlat)
    };
    lastColorFillKey = '';
    lastFocusKey = 'rebuild';
    setFocus(null);
    data.cableCount = features.length;
    data.bounds = bounds;
    data.loaded = true;
    refreshCableColors();
  }

  function buildLandings(features) {
    const positions = [];
    const flatPositions = [];
    const coords = [];
    const scales = [];
    features.forEach((feature, index) => {
      const coordinates = feature?.geometry?.coordinates;
      if (!Array.isArray(coordinates)) return;
      const lon = Number(coordinates[0]);
      const lat = Number(coordinates[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
      const point = lonLatToVec3(lon, lat, LANDING_RADIUS, globeLonOffset);
      positions.push(point.x, point.y, point.z);
      flatPositions.push(flatXAtSeam(lon, seamLon), latToFlatY(lat), LANDING_FLAT_Z);
      coords.push(lon, lat);
      scales.push(0.85 + hashUnit(index + 7.31) * 0.4);
    });
    landingGeometry.setAttribute(
      'aPosition',
      new THREE.InstancedBufferAttribute(new Float32Array(positions), 3)
    );
    landingGeometry.setAttribute(
      'aFlatPosition',
      new THREE.InstancedBufferAttribute(new Float32Array(flatPositions), 3)
    );
    landingGeometry.setAttribute(
      'aScale',
      new THREE.InstancedBufferAttribute(new Float32Array(scales), 1)
    );
    landingGeometry.instanceCount = scales.length;
    landingGeometry.computeBoundingSphere();
    data.landingCount = scales.length;

    // 拾取与悬浮聚焦用的原始数据（球面/平面各一份，坐标与 aPosition / aFlatPosition 完全一致）。
    stationPositions = Float32Array.from(positions);
    stationFlatPositions = Float32Array.from(flatPositions);
    stationScales = Float32Array.from(scales);
    stationCoords = coords;
    landingFeatures = features;
    stationNames = features.map((feature) => String(feature?.properties?.name || ''));
    landingFocusArray = new Float32Array(scales.length);
    landingGeometry.setAttribute(
      'aFocus',
      new THREE.InstancedBufferAttribute(landingFocusArray, 1)
    );
    buildStationLinks();
    buildStationPillars();
    lastFocusKey = 'landing-rebuild';
    if (focusTarget) setFocus(focusTarget);
  }

  // 缆 ↔ 登陆站：数据里没有显式对应关系，用「缆折线端点最近的那个登陆站（0.35° 内）」建立。
  // 站点先按 0.5° 网格分桶，端点只查自己周围 3×3 个桶，够快也不会串太远。
  function buildStationLinks() {
    cableStations = new Map();
    stationCables = new Map();
    if (!stationCoords.length) return;
    const cellSize = 0.5;
    const buckets = new Map();
    const cellOf = (lon, lat) => {
      const cx = Math.floor((((lon + 180) % 360) + 360) % 360 / cellSize);
      const cy = Math.floor((lat + 90) / cellSize);
      return `${cx}:${cy}`;
    };
    const count = stationCoords.length / 2;
    for (let index = 0; index < count; index += 1) {
      const key = cellOf(stationCoords[index * 2], stationCoords[index * 2 + 1]);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(index);
    }
    const cosLimit = Math.cos((0.35 * Math.PI) / 180);
    cableEndpoints.forEach((endpoints, featureIndex) => {
      const linked = [];
      endpoints.forEach(([lon, lat]) => {
        const point = lonLatToVec3(lon, lat, LANDING_RADIUS, globeLonOffset);
        const cx = Math.floor((((lon + 180) % 360) + 360) % 360 / cellSize);
        const cy = Math.floor((lat + 90) / cellSize);
        let best = -1;
        let bestDot = cosLimit;
        for (let dx = -1; dx <= 1; dx += 1) {
          for (let dy = -1; dy <= 1; dy += 1) {
            const list = buckets.get(`${cx + dx}:${cy + dy}`);
            if (!list) continue;
            list.forEach((stationIndex) => {
              const sx = stationPositions[stationIndex * 3];
              const sy = stationPositions[stationIndex * 3 + 1];
              const sz = stationPositions[stationIndex * 3 + 2];
              const dot = (point.x * sx + point.y * sy + point.z * sz) / (LANDING_RADIUS * LANDING_RADIUS);
              if (dot > bestDot) {
                bestDot = dot;
                best = stationIndex;
              }
            });
          }
        }
        if (best >= 0 && !linked.includes(best)) linked.push(best);
      });
      if (!linked.length) return;
      cableStations.set(featureIndex, linked);
      linked.forEach((stationIndex) => {
        if (!stationCables.has(stationIndex)) stationCables.set(stationIndex, []);
        stationCables.get(stationIndex).push(featureIndex);
      });
    });
  }

  // 单缆设计容量（Tbps）：按投产年代取档，年代缺失取中间档。
  function cableDesignCapacity(record) {
    const year = Number(record?.r);
    if (!Number.isFinite(year)) return STATION_CAPACITY_UNKNOWN_TBPS;
    for (const bucket of STATION_CAPACITY_ERA_TBPS) {
      if (year <= bucket.maxYear) return bucket.tbps;
    }
    return STATION_CAPACITY_UNKNOWN_TBPS;
  }

  // 容量柱：高度 = 该站所有缆的设计容量之和（同一根缆只算一次），再用 log 压缩到 0~1。
  // 只为「有缆的登陆站」建实例：没有缆的站（341 个）没有容量，出现一根 0 高度的柱子只是噪点。
  function buildStationPillars() {
    pillarStationIndex = [];
    pillarCapacities = [];
    pillarFocusArray = null;
    pillarGeometry.instanceCount = 0;
    pillarMesh.visible = false;
    if (!stationCables.size || !stationPositions || !stationFlatPositions) return;
    const stationIndexes = [...stationCables.keys()].sort((a, b) => a - b);
    const seenCables = new Set();
    const capacities = [];
    const bases = [];
    const basesFlat = [];
    stationIndexes.forEach((stationIndex) => {
      const cableIndexes = stationCables.get(stationIndex) || [];
      seenCables.clear();
      let capacity = 0;
      cableIndexes.forEach((cableIndex) => {
        // 数据里 19 个 id 有重复 feature，同一根缆在同一个站只能算一次。
        const cableId = cableIds[cableIndex] || `#${cableIndex}`;
        if (seenCables.has(cableId)) return;
        seenCables.add(cableId);
        capacity += cableDesignCapacity(metaForCable(cableId));
      });
      if (!(capacity > 0)) return;
      pillarStationIndex.push(stationIndex);
      capacities.push(capacity);
      bases.push(
        stationPositions[stationIndex * 3],
        stationPositions[stationIndex * 3 + 1],
        stationPositions[stationIndex * 3 + 2]
      );
      basesFlat.push(
        stationFlatPositions[stationIndex * 3],
        stationFlatPositions[stationIndex * 3 + 1],
        stationFlatPositions[stationIndex * 3 + 2]
      );
    });
    const count = capacities.length;
    if (!count) return;
    const maxCapacity = capacities.reduce((best, value) => Math.max(best, value), 0);
    const minCapacity = capacities.reduce((best, value) => Math.min(best, value), maxCapacity);
    // log 压缩：站点缆数 p50 = 1、最多 19，线性映射会让 1 根缆的柱子几乎贴地。
    const denominator = Math.max(minCapacity, 1);
    const span = Math.log1p(maxCapacity / denominator);
    const heights = new Float32Array(count);
    capacities.forEach((capacity, index) => {
      heights[index] =
        span > 0 ? clamp(Math.log1p(capacity / denominator) / span, 0, 1) : 1;
    });
    pillarGeometry.setAttribute(
      'aBase',
      new THREE.InstancedBufferAttribute(new Float32Array(bases), 3)
    );
    pillarGeometry.setAttribute(
      'aBaseFlat',
      new THREE.InstancedBufferAttribute(new Float32Array(basesFlat), 3)
    );
    pillarGeometry.setAttribute('aHeight', new THREE.InstancedBufferAttribute(heights, 1));
    pillarFocusArray = new Float32Array(count);
    pillarGeometry.setAttribute(
      'aFocus',
      new THREE.InstancedBufferAttribute(pillarFocusArray, 1)
    );
    pillarGeometry.instanceCount = count;
    pillarGeometry.computeBoundingSphere();
    pillarCapacities = capacities;
  }

  function metaForCable(cableId) {    const meta = data.meta;
    if (!meta || !meta.cables) return null;
    return meta.cables[cableId] || null;
  }

  function ownerCategory(record) {
    const meta = data.meta;
    if (!record || !Array.isArray(record.o) || record.o.length === 0) return 'unknown';
    const top = meta?.ownersTop || [];
    const names = meta?.owners || [];
    for (const ownerIndex of record.o) {
      const rank = top.indexOf(names[ownerIndex]);
      if (rank >= 0) return `owner-${rank}`;
    }
    return 'other';
  }

  function supplierCategory(record) {
    const meta = data.meta;
    if (!record || !Array.isArray(record.s) || record.s.length === 0) return 'unknown';
    const top = meta?.suppliersTop || [];
    const names = meta?.suppliers || [];
    for (const supplierIndex of record.s) {
      const rank = top.indexOf(names[supplierIndex]);
      if (rank >= 0) return `supplier-${rank}`;
    }
    return 'other';
  }

  // 把一个缆的分类元数据映射到图例里的档位 key；没有元数据时统一是 unknown（深灰）。
  function categorizeCable(mode, record) {
    if (mode === 'single') return 'single';
    if (!record) return 'unknown';
    if (mode === 'status') return record.p ? 'planned' : 'active';
    if (mode === 'era') {
      const year = record.r == null ? NaN : Number(record.r);
      if (!Number.isFinite(year)) return 'unknown';
      const bucket = ERA_BUCKETS.find((item) => year <= item.max);
      return bucket ? bucket.key : 'unknown';
    }
    if (mode === 'length') {
      const length = Number(record.l);
      if (!Number.isFinite(length) || length <= 0) return 'unknown';
      const bucket = LENGTH_BUCKETS.find((item) => length < item.max);
      return bucket ? bucket.key : 'unknown';
    }
    if (mode === 'owner') return ownerCategory(record);
    if (mode === 'supplier') return supplierCategory(record);
    return 'unknown';
  }

  function colorForCategory(mode, category) {
    if (category === 'other') return OTHER_COLOR;
    if (category === 'unknown') return UNKNOWN_COLOR;
    const bucketList =
      mode === 'status'
        ? STATUS_BUCKETS
        : mode === 'era'
          ? ERA_BUCKETS
          : mode === 'length'
            ? LENGTH_BUCKETS
            : null;
    if (bucketList) {
      const entry = bucketList.find((item) => item.key === category);
      if (entry) return entry.color;
    }
    if (mode === 'owner') {
      const rank = Number(String(category).replace('owner-', ''));
      if (Number.isInteger(rank) && rank >= 0) return OWNER_COLORS[rank % OWNER_COLORS.length];
    }
    if (mode === 'supplier') {
      const rank = Number(String(category).replace('supplier-', ''));
      if (Number.isInteger(rank) && rank >= 0) {
        return SUPPLIER_COLORS[rank % SUPPLIER_COLORS.length];
      }
    }
    return UNKNOWN_COLOR;
  }

  function buildLegend(mode, counts) {
    if (mode === 'single') return [];
    const meta = data.meta;
    const entries = [];
    const push = (key, label, color) => {
      const count = counts.get(key) || 0;
      if (count > 0) entries.push({ key, label, color, count });
    };
    if (mode === 'status') {
      STATUS_BUCKETS.forEach((bucket) => push(bucket.key, bucket.label, bucket.color));
    } else if (mode === 'era') {
      ERA_BUCKETS.forEach((bucket) => push(bucket.key, bucket.label, bucket.color));
    } else if (mode === 'length') {
      LENGTH_BUCKETS.forEach((bucket) => push(bucket.key, bucket.label, bucket.color));
    } else if (mode === 'owner') {
      (meta?.ownersTop || []).forEach((name, index) => {
        push(`owner-${index}`, name, OWNER_COLORS[index % OWNER_COLORS.length]);
      });
      push('other', '其他所有者', OTHER_COLOR);
    } else if (mode === 'supplier') {
      (meta?.suppliersTop || []).forEach((name, index) => {
        push(`supplier-${index}`, name, SUPPLIER_COLORS[index % SUPPLIER_COLORS.length]);
      });
      push('other', '其他承建商', OTHER_COLOR);
    }
    push('unknown', '未注明', UNKNOWN_COLOR);
    return entries;
  }

  // 重写逐实例颜色。切换着色方式、改单色颜色、元数据刚到时各调一次；同一组参数重复调用直接跳过。
  function refreshCableColors() {
    if (!data.loaded || !cableColorArray || !instanceCableIndex) return;
    const mode = CABLE_COLOR_MODES.includes(settings.colorMode) ? settings.colorMode : 'single';
    const metaStamp = data.meta ? data.meta.generatedAt || 'meta' : 'no-meta';
    const fillKey = `${mode}|${settings.cableColor}|${metaStamp}`;
    if (fillKey === lastColorFillKey) return;
    lastColorFillKey = fillKey;
    data.colorMode = mode;

    const singleColor = new THREE.Color(settings.cableColor);
    const cableColors = new Map();
    const counts = new Map();
    cableIds.forEach((cableId) => {
      if (cableColors.has(cableId)) return;
      const category = categorizeCable(mode, metaForCable(cableId));
      counts.set(category, (counts.get(category) || 0) + 1);
      const color =
        mode === 'single' ? singleColor : new THREE.Color(colorForCategory(mode, category));
      cableColors.set(cableId, [color.r, color.g, color.b]);
    });

    const fallback = [1, 1, 1];
    for (let index = 0; index < instanceCableIndex.length; index += 1) {
      const cableId = cableIds[instanceCableIndex[index]] || '';
      const color = cableColors.get(cableId) || fallback;
      const offset = index * 3;
      cableColorArray[offset] = color[0];
      cableColorArray[offset + 1] = color[1];
      cableColorArray[offset + 2] = color[2];
    }
    const colorAttribute = cableGeometry.getAttribute('aColor');
    if (colorAttribute) colorAttribute.needsUpdate = true;
    data.legend = buildLegend(mode, counts);
    data.categoryCounts = Object.fromEntries(counts);
  }

  function applySettings(nextSettings) {
    if (nextSettings) Object.assign(settings, nextSettings);
    cableUniforms.uTintMix.value = settings.colorMode === 'single' ? 1 : 0;
    cableUniforms.uOpacity.value = clamp(settings.cableOpacity, 0, 1);
    cableUniforms.uWidth.value = clamp(settings.cableWidth, 0.4, 6);
    cableUniforms.uFlowSpeed.value = clamp(settings.flowSpeed, 0.02, 1.2);
    cableUniforms.uFlowLength.value = clamp(settings.flowLength, 0.01, 0.5);
    cableUniforms.uFlowGain.value = settings.flowVisible
      ? clamp(settings.flowIntensity, 0, 2)
      : 0;
    cableUniforms.uFlowColor.value.set(settings.flowColor);
    cableUniforms.uFlowTint.value = clamp(settings.flowTint, 0, 1);
    landingUniforms.uColor.value.set(settings.landingColor);
    landingUniforms.uGlow.value = clamp(settings.landingGlow, 0.1, 4);
    landingUniforms.uSize.value = clamp(settings.landingSize, 0, 14);
    pillarUniforms.uColor.value.set(settings.stationPillarColor);
    pillarUniforms.uHeight.value = clamp(settings.stationPillarHeight, 0, 0.2);
    pillarUniforms.uWidth.value = clamp(settings.stationPillarWidth, 0.0005, 0.02);
    pillarUniforms.uOpacity.value = clamp(settings.stationPillarOpacity, 0, 1);
    cableMesh.visible = Boolean(settings.visible) && data.loaded;
    landingMesh.visible =
      Boolean(settings.visible) && Boolean(settings.showLandingPoints) && data.loaded;
    pillarMesh.visible =
      Boolean(settings.visible) &&
      Boolean(settings.showStationPillars) &&
      data.loaded &&
      pillarGeometry.instanceCount > 0;
    // 关掉图层 / 关掉悬浮聚焦时，顺手清掉遗留的聚焦状态，免得再打开时一片压暗。
    if (!settings.visible || !settings.hoverFocus) setFocus(null);
    refreshCableColors();
  }

  async function load() {
    try {
      const [cableResponse, landingResponse] = await Promise.all([
        fetch(CABLE_DATA_URL),
        fetch(LANDING_DATA_URL)
      ]);
      if (!cableResponse.ok || !landingResponse.ok) {
        throw new Error(
          `海底光缆数据加载失败（${cableResponse.status}/${landingResponse.status}）`
        );
      }
      const [cableJson, landingJson] = await Promise.all([
        cableResponse.json(),
        landingResponse.json()
      ]);
      // 分类元数据是可选增强：拉不到就退回单色，不影响光缆本身。
      try {
        const metaResponse = await fetch(META_DATA_URL);
        if (metaResponse.ok) {
          data.meta = await metaResponse.json();
          data.metaFailed = false;
        } else {
          data.metaFailed = true;
        }
      } catch (error) {
        data.meta = null;
        data.metaFailed = true;
      }
      buildCables(cableJson.features || []);
      buildLandings(landingJson.features || []);
      data.failed = false;
      data.error = null;
    } catch (error) {
      data.failed = true;
      data.error = error instanceof Error ? error.message : String(error);
    }
    applySettings();
    return getStatus();
  }

  // 屏幕空间拾取：把每个登陆站、每段缆投影到屏幕，取离鼠标最近且在阈值内的对象。
  // 站点优先（图标比线粗，先命中的更符合直觉）；球体模式下跳过背面（被地球挡住）的点。
  // 每帧只在 pointermove 时调用一次，17k 段大约 1~2ms，够用。
  const pickCameraDirection = new THREE.Vector3();
  const pickPointA = new THREE.Vector3();
  const pickPointB = new THREE.Vector3();
  const pickWorld = new THREE.Vector3();

  function screenDistanceSq(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    let t = lengthSq > 1e-6 ? ((px - ax) * dx + (py - ay) * dy) / lengthSq : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + dx * t - px;
    const qy = ay + dy * t - py;
    return qx * qx + qy * qy;
  }

  function pick(clientX, clientY, camera, canvasRect, morph = 0) {
    if (!data.loaded || !camera || !canvasRect) return null;
    if (!group.visible || !cableMesh.visible) return null;
    const mix = clamp(Number(morph) || 0, 0, 1);
    const sphereMode = mix < 0.85;
    const widthPx = Math.max(1, canvasRect.width);
    const heightPx = Math.max(1, canvasRect.height);
    camera.updateMatrixWorld();
    pickCameraDirection.copy(camera.position).normalize();
    const toScreenX = (ndcX) => canvasRect.left + (ndcX * 0.5 + 0.5) * widthPx;
    const toScreenY = (ndcY) => canvasRect.top + (-ndcY * 0.5 + 0.5) * heightPx;
    const isFront = (x, y, z) => {
      if (!sphereMode) return true;
      const radiusSq = x * x + y * y + z * z;
      return x * camera.position.x + y * camera.position.y + z * camera.position.z > radiusSq - 0.002;
    };

    // 站点优先。
    if (landingMesh.visible && stationPositions && landingFocusArray) {
      const radius = Math.max(9, landingUniforms.uSize.value * 1.5 + 4);
      const radiusSq = radius * radius;
      let bestStation = -1;
      let bestDistance = radiusSq;
      const count = stationPositions.length / 3;
      for (let index = 0; index < count; index += 1) {
        const sx = stationPositions[index * 3];
        const sy = stationPositions[index * 3 + 1];
        const sz = stationPositions[index * 3 + 2];
        if (!isFront(sx, sy, sz)) continue;
        const fx = stationFlatPositions[index * 3];
        const fy = stationFlatPositions[index * 3 + 1];
        const fz = stationFlatPositions[index * 3 + 2];
        pickPointA.set(sx + (fx - sx) * mix, sy + (fy - sy) * mix, sz + (fz - sz) * mix);
        pickPointA.project(camera);
        if (pickPointA.z < -1 || pickPointA.z > 1) continue;
        const dx = clientX - toScreenX(pickPointA.x);
        const dy = clientY - toScreenY(pickPointA.y);
        const distanceSq = dx * dx + dy * dy;
        if (distanceSq < bestDistance) {
          bestDistance = distanceSq;
          bestStation = index;
        }
      }
      if (bestStation >= 0) {
        return {
          type: 'station',
          stationIndex: bestStation,
          name: stationNames[bestStation] || '',
          cableCount: (stationCables.get(bestStation) || []).length
        };
      }
    }

    // 再找线缆：鼠标到每段投影线段的距离。
    if (!cablePick) return null;
    const reach = Math.max(5, cableUniforms.uWidth.value * 0.9 + 3);
    const reachSq = reach * reach;
    let bestCable = -1;
    let bestSegmentDistance = reachSq;
    for (let index = 0; index < instanceCableIndex.length; index += 1) {
      const o = index * 3;
      const sx = cablePick.start[o];
      const sy = cablePick.start[o + 1];
      const sz = cablePick.start[o + 2];
      const ex = cablePick.end[o];
      const ey = cablePick.end[o + 1];
      const ez = cablePick.end[o + 2];
      if (!isFront((sx + ex) * 0.5, (sy + ey) * 0.5, (sz + ez) * 0.5)) continue;
      pickPointA.set(
        sx + (cablePick.startFlat[o] - sx) * mix,
        sy + (cablePick.startFlat[o + 1] - sy) * mix,
        sz + (cablePick.startFlat[o + 2] - sz) * mix
      ).project(camera);
      if (pickPointA.z < -1 || pickPointA.z > 1) continue;
      pickPointB.set(
        ex + (cablePick.endFlat[o] - ex) * mix,
        ey + (cablePick.endFlat[o + 1] - ey) * mix,
        ez + (cablePick.endFlat[o + 2] - ez) * mix
      ).project(camera);
      if (pickPointB.z < -1 || pickPointB.z > 1) continue;
      const distanceSq = screenDistanceSq(
        clientX,
        clientY,
        toScreenX(pickPointA.x),
        toScreenY(pickPointA.y),
        toScreenX(pickPointB.x),
        toScreenY(pickPointB.y)
      );
      if (distanceSq < bestSegmentDistance) {
        bestSegmentDistance = distanceSq;
        bestCable = instanceCableIndex[index];
      }
    }
    if (bestCable >= 0) {
      return {
        type: 'cable',
        cableIndex: bestCable,
        id: cableIds[bestCable] || '',
        name: cableNames[bestCable] || '',
        stationCount: (cableStations.get(bestCable) || []).length
      };
    }
    return null;
  }

  // 悬浮聚焦：只保留相关缆 + 相关站点，其余按 uFocusDim 压淡。target 传 null 表示取消。
  function setFocus(target) {
    const next =
      target && (target.type === 'cable' || target.type === 'station') ? target : null;
    const key = next
      ? `${next.type}:${next.type === 'cable' ? next.cableIndex : next.stationIndex}`
      : '';
    if (key === lastFocusKey) return focusTarget;
    lastFocusKey = key;
    focusTarget = next;
    const cableAttr = cableGeometry.getAttribute('aFocus');
    const landingAttr = landingGeometry.getAttribute('aFocus');
    const pillarAttr = pillarGeometry.getAttribute('aFocus');
    if (!next || !focusArray || !landingFocusArray) {
      cableUniforms.uFocusEnabled.value = 0;
      landingUniforms.uFocusEnabled.value = 0;
      pillarUniforms.uFocusEnabled.value = 0;
      return null;
    }
    focusArray.fill(0);
    landingFocusArray.fill(0);
    if (next.type === 'station') {
      landingFocusArray[next.stationIndex] = 1;
      const cables = stationCables.get(next.stationIndex) || [];
      const wire = new Set(cables);
      for (let index = 0; index < focusArray.length; index += 1) {
        focusArray[index] = wire.has(instanceCableIndex[index]) ? 1 : 0;
      }
      // 这些缆另一端的登陆站也点亮（0.55：看得见、但比被悬浮的那个站点弱一档，主次分明）。
      cables.forEach((cableIndex) => {
        (cableStations.get(cableIndex) || []).forEach((stationIndex) => {
          if (landingFocusArray[stationIndex] === 0) landingFocusArray[stationIndex] = 0.55;
        });
      });
    } else {
      for (let index = 0; index < focusArray.length; index += 1) {
        focusArray[index] = instanceCableIndex[index] === next.cableIndex ? 1 : 0;
      }
      (cableStations.get(next.cableIndex) || []).forEach((stationIndex) => {
        landingFocusArray[stationIndex] = 1;
      });
    }
    if (cableAttr) cableAttr.needsUpdate = true;
    if (landingAttr) landingAttr.needsUpdate = true;
    // 柱子自己的 aFocus 是「按站点下标映射过」的一份，长度和站数不同，只能逐个搬。
    if (pillarFocusArray) {
      for (let index = 0; index < pillarFocusArray.length; index += 1) {
        pillarFocusArray[index] = landingFocusArray[pillarStationIndex[index]] || 0;
      }
      if (pillarAttr) pillarAttr.needsUpdate = true;
    }
    cableUniforms.uFocusEnabled.value = 1;
    landingUniforms.uFocusEnabled.value = 1;
    pillarUniforms.uFocusEnabled.value = 1;
    return focusTarget;
  }

  // 调试/验收用：当前视角下每个登陆站的屏幕坐标（只给正面的，方便探针直接点上去）。
  function getStationScreenPoints(camera, canvasRect, morph = 0) {
    if (!data.loaded || !camera || !canvasRect || !stationPositions) return [];
    const mix = clamp(Number(morph) || 0, 0, 1);
    const sphereMode = mix < 0.85;
    camera.updateMatrixWorld();
    const points = [];
    const count = stationPositions.length / 3;
    for (let index = 0; index < count; index += 1) {
      const sx = stationPositions[index * 3];
      const sy = stationPositions[index * 3 + 1];
      const sz = stationPositions[index * 3 + 2];
      if (sphereMode) {
        const radiusSq = sx * sx + sy * sy + sz * sz;
        if (sx * camera.position.x + sy * camera.position.y + sz * camera.position.z <= radiusSq) continue;
      }
      pickWorld
        .set(
          sx + (stationFlatPositions[index * 3] - sx) * mix,
          sy + (stationFlatPositions[index * 3 + 1] - sy) * mix,
          sz + (stationFlatPositions[index * 3 + 2] - sz) * mix
        )
        .project(camera);
      if (pickWorld.z < -1 || pickWorld.z > 1) continue;
      points.push({
        stationIndex: index,
        x: canvasRect.left + (pickWorld.x * 0.5 + 0.5) * canvasRect.width,
        y: canvasRect.top + (-pickWorld.y * 0.5 + 0.5) * canvasRect.height,
        name: stationNames[index] || '',
        cableCount: (stationCables.get(index) || []).length
      });
    }
    return points;
  }

  function updateViewport(camera, heightPx) {
    if (!camera || !camera.projectionMatrix) return;
    const elevation = camera.projectionMatrix.elements[5];
    if (!Number.isFinite(elevation) || elevation <= 0) return;
    const tanHalfFov = 1 / elevation;
    const height = Math.max(1, Number(heightPx) || 1);
    const pixelScale = (2 * tanHalfFov) / height;
    cableUniforms.uPixelScale.value = pixelScale;
    landingUniforms.uPixelScale.value = pixelScale;
    // 流光动画只需要一个时间 uniform：取 performance.now()，并按 1e5 秒取模，避免长时间后 float 精度掉光。
    cableUniforms.uTime.value = (performance.now() % 100000) / 1000;
  }

  function getStatus() {
    return {
      loaded: data.loaded,
      failed: data.failed,
      error: data.error,
      visible: cableMesh.visible,
      landingVisible: landingMesh.visible,
      cableCount: data.cableCount,
      segmentCount: data.segmentCount,
      landingCount: data.landingCount,
      opacity: cableUniforms.uOpacity.value,
      width: cableUniforms.uWidth.value,
      // 实测材质状态（不是写死的字符串）：验收时用来确认缆线确实是加法混合。
      cableBlending: cableMaterial.blending === THREE.AdditiveBlending ? 'additive' : 'normal',
      cableBlendSrc: cableMaterial.blending === THREE.AdditiveBlending ? 'SRC_ALPHA' : 'SRC_ALPHA_DST_ONE_MINUS_SRC_ALPHA',
      landingBlending: landingMaterial.blending === THREE.AdditiveBlending ? 'additive' : 'normal',
      cableColor: settings.cableColor,
      colorMode: data.colorMode,
      tintMix: cableUniforms.uTintMix.value,
      flowVisible: Boolean(settings.flowVisible),
      flowSpeed: cableUniforms.uFlowSpeed.value,
      flowLength: cableUniforms.uFlowLength.value,
      flowIntensity: cableUniforms.uFlowGain.value,
      flowColor: settings.flowColor,
      flowTint: cableUniforms.uFlowTint.value,
      // 实际喂给 uniform 的流光色（从 THREE.Color 回读成 sRGB 十六进制），方便验收对照。
      flowColorUniform: '#' + cableUniforms.uFlowColor.value.getHexString(),
      flowTime: cableUniforms.uTime.value,
      metaLoaded: Boolean(data.meta),
      metaFailed: data.metaFailed,
      metaCables: data.meta?.cables ? Object.keys(data.meta.cables).length : 0,
      legend: data.legend,
      categoryCounts: data.categoryCounts || null,
      hoverFocus: Boolean(settings.hoverFocus),
      focus: focusTarget
        ? {
            type: focusTarget.type,
            name: focusTarget.name || '',
            id: focusTarget.id || '',
            stationIndex: focusTarget.stationIndex ?? null,
            cableIndex: focusTarget.cableIndex ?? null,
            cableCount: focusTarget.cableCount ?? null,
            stationCount: focusTarget.stationCount ?? null,
            focusSegments: focusArray
              ? focusArray.reduce((sum, value) => sum + (value > 0 ? 1 : 0), 0)
              : 0,
            focusStations: landingFocusArray
              ? landingFocusArray.reduce((sum, value) => sum + (value > 0 ? 1 : 0), 0)
              : 0,
            // 悬浮站点时：1 个主站点 + 若干「缆连到的另一端站点」（aFocus 0.55）
            focusPrimaryStations: landingFocusArray
              ? landingFocusArray.reduce((sum, value) => sum + (value >= 0.999 ? 1 : 0), 0)
              : 0,
            focusConnectedStations: landingFocusArray
              ? landingFocusArray.reduce(
                  (sum, value) => sum + (value > 0 && value < 0.999 ? 1 : 0),
                  0
                )
              : 0,
            // 柱子的 aFocus 是按站点下标映射后的一份，这里统计一下真的点亮了几根柱子
            // （映射写错时会出现「有聚焦但一根柱子都没亮」）。
            focusPillars: pillarFocusArray
              ? pillarFocusArray.reduce((sum, value) => sum + (value > 0 ? 1 : 0), 0)
              : 0,
            focusPillarPrimary: pillarFocusArray
              ? pillarFocusArray.reduce((sum, value) => sum + (value >= 0.999 ? 1 : 0), 0)
              : 0
          }
        : null,
      focusEnabled: cableUniforms.uFocusEnabled.value > 0,
      focusDim: cableUniforms.uFocusDim.value,
      linkedStations: stationCables.size,
      linkedCables: cableStations.size,
      landingSize: landingUniforms.uSize.value,
      landingGlow: landingUniforms.uGlow.value,
      landingColor: `#${landingUniforms.uColor.value.getHexString()}`,
      // 容量柱：实测值 + 数据说明，验收时用来确认「柱子真的按容量分高矮」。
      stationPillars: (() => {
        const sorted = pillarCapacities.slice().sort((a, b) => a - b);
        const pick = (ratio) =>
          sorted.length
            ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * ratio))]
            : 0;
        const top = pillarCapacities
          .map((capacity, index) => ({
            name: stationNames[pillarStationIndex[index]] || '',
            capacityTbps: capacity,
            cables: new Set(stationCables.get(pillarStationIndex[index]) || []).size
          }))
          .sort((a, b) => b.capacityTbps - a.capacityTbps)
          .slice(0, 5);
        // 直接读 GPU 缓冲里的 aHeight：确认「归一化后的柱子高度」真的是一批不同的值，
        // 而不是全部 1（attribute 没接上时最典型的症状就是所有柱子一样高）。
        const heightAttr = pillarGeometry.getAttribute('aHeight');
        let heightHistogram = null;
        if (heightAttr && heightAttr.array && heightAttr.array.length) {
          const sortedHeights = Array.prototype.slice
            .call(heightAttr.array)
            .sort((a, b) => a - b);
          const at = (ratio) =>
            Number(
              sortedHeights[
                Math.min(sortedHeights.length - 1, Math.floor(sortedHeights.length * ratio))
              ].toFixed(3)
            );
          heightHistogram = {
            count: sortedHeights.length,
            min: Number(sortedHeights[0].toFixed(3)),
            p25: at(0.25),
            p50: at(0.5),
            p75: at(0.75),
            p90: at(0.9),
            max: Number(sortedHeights[sortedHeights.length - 1].toFixed(3))
          };
        }
        return {
          visible: pillarMesh.visible,
          instances: pillarGeometry.instanceCount || 0,
          stations: stationNames.length,
          maxCapacityTbps: sorted.length ? sorted[sorted.length - 1] : 0,
          minCapacityTbps: sorted.length ? sorted[0] : 0,
          medianCapacityTbps: pick(0.5),
          p90CapacityTbps: pick(0.9),
          height: pillarUniforms.uHeight.value,
          width: pillarUniforms.uWidth.value,
          opacity: pillarUniforms.uOpacity.value,
          color: `#${pillarUniforms.uColor.value.getHexString()}`,
          blending: pillarMaterial.blending === THREE.AdditiveBlending ? 'additive' : 'normal',
          geometry: 'hex-cylinder',
          segments: STATION_PILLAR_SIDES,
          vertices: pillarGeometry.getAttribute('position')?.count || 0,
          topScale: STATION_PILLAR_TOP_SCALE,
          heightFloor: STATION_PILLAR_MIN_HEIGHT,
          heightMap: 'log1p(capacity/min)/log1p(max/min)',
          heightHistogram,
          capacityRule: '单缆按投产年代 5/10/20/40 Tbps，站点 = 各缆之和（同 id 去重）',
          top
        };
      })(),
      morph: morphUniform.value,
      pixelScale: cableUniforms.uPixelScale.value,
      bounds: data.bounds
        ? {
            flatX: [data.bounds.flatXMin, data.bounds.flatXMax],
            flatY: [data.bounds.flatYMin, data.bounds.flatYMax],
            radius: [data.bounds.radiusMin, data.bounds.radiusMax],
            seamJumpSegments: data.bounds.seamJumpSegments
          }
        : null
    };
  }

  function dispose() {
    cableGeometry.dispose();
    landingGeometry.dispose();
    pillarGeometry.dispose();
    cableMaterial.dispose();
    landingMaterial.dispose();
    pillarMaterial.dispose();
  }

  applySettings(DEFAULT_SUBMARINE_CABLE_SETTINGS);

  return {
    group,
    cableMesh,
    landingMesh,
    pillarMesh,
    load,
    applySettings,
    updateViewport,
    getStatus,
    pick,
    setFocus,
    getFocus: () => focusTarget,
    getStationScreenPoints,
    getLegend: () => data.legend,
    dispose
  };
}
