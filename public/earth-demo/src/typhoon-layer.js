import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

// 台风 / 气旋路径图层：IBTrACS 近 3 年最佳路径快照（`scripts/fetch-typhoons.mjs` 生成 data/typhoons.json）。
// 两种几何、两个 draw call：
//   1) 路径色带 trackMesh —— 每段路径一个屏幕空间四边形（按视角投影后横向加宽，所以任意缩放都是同样粗细），
//      颜色按该点的最大风速在「弱 / 中 / 强」三色之间插值，路径末端（最新位置）更亮，
//      另有一颗「彗星头」沿整条路径反复扫过，用来看出台风的移动方向；
//   2) 气旋图标 markerMesh —— 每个系统一个正对摄像机的四边形，片元里画 2 条对数螺线臂 + 台风眼 + 外扩环，
//      南半球自动反向旋转，尺寸随强度增大。
// 球体 / 平面两套坐标都写进实例属性，顶点着色器用 uMorph 插值，展开平面时自动落到平面坐标上；
// 平面模式下跨越 -18.5° 接缝的线段会淡出（平面会把那段拉成横穿整张地图的长条）。
// 所有属性一次性灌进 InstancedBufferGeometry，每帧只改 uTime / uMorph / uNow 等 uniform，CPU 零循环。
//
// 时间轴（uTimeAxis = 0 时完全不生效，等于旧版的「整段历史静态展示」）：
//   - 每个路径段带 aTime0 / aTime1（整段数据范围归一化成 0..1）与所属系统的 aStormEnd；
//   - 片元里 `vAlong > vGrow` 的部分直接 discard，所以轨迹是随播放头一点点长出来的，末端就是当前时刻的台风位置；
//   - 系统结束后按 uFadeWindow（由「历史保留天数」换算）淡出，否则拖到最新时刻会把 3 年的线全糊在球上；
//   - 图标几何**复用路径段的实例属性**（属性同时挂到两个 geometry 上），顶点着色器取「当前时刻所在的那一段」
//     在 aStart→aEnd 之间插值，所以图标沿路径连续移动；静态模式下取 aTail 段（每个系统的最后一段），
//     固定在最后一次记录的位置，观感与旧版一致。
//
// 聚焦模式（「只看这一个系统」，默认 2016 年的莫兰蒂 MERANTI）：
//   - `setFocus()` 吃 `data/typhoon-focus.json`（`scripts/fetch-typhoon-focus.mjs` 从 IBTrACS 整表里
//     用 HTTP Range 二分抽出单个系统，带 USA_R34/R50/R64 四象限风圈半径），只画这一个系统；
//   - 时间轴范围改为**这个系统自己的生命周期**（axisMin/axisMax 不再是全量范围），所以播放头 0→1
//     就是「从生成到消散」的完整过程；
//   - 预报轨迹：把播放头之后的那几段路径画成虚线，并叠一条越远越宽的半透明锥（`FORECAST_*`），
//     两者都直接复用路径段的实例属性，只多 2 次 draw call。**注意：IBTrACS 只有最佳路径、没有当年的
//     预报存档，这里的「预报轨迹」是最佳路径后续点的示意（回放用），不是真实预报；**
//   - 影响范围：34 / 50 / 64 kt 三层风圈（七级 / 十级 / 十二级），数据是 IBTrACS 的四象限半径，
//     几何是一个 48 扇区的实例化圆盘，顶点按四个象限半径做角度插值，再贴到球面（或平面）上。

const DEG2RAD = Math.PI / 180;
const FLAT_SEAM_LON = -18.5;
const TRACK_RADIUS = 1.004;
const TRACK_FLAT_Z = 0.009;
const MARKER_RADIUS = 1.009;
const WEAK_WIND = 34; // 热带风暴下限（kt）
const STRONG_WIND = 140; // 五级飓风下限（kt）
// 聚焦模式：影响范围（风圈）与预报轨迹
const RADII_RADIUS = 1.0016; // 风圈面片贴地高度（在国界 1.0022 之下）
const FORECAST_RADIUS = 1.004; // 预报轨迹与实际路径同层（两者画的段不重叠）
const EARTH_RADIUS_NM = 3440.065; // 地球半径（海里），风圈 nm → 世界单位
const FAN_SEGMENTS = 48; // 风圈圆盘的扇区数
const FORECAST_CONE_GROW = 7.5; // 预报锥在终点处相对路径宽度的倍数

function clamp01(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(1, Math.max(0, number));
}

function smoothstep01(t) {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

function lonLatToUnit(lon, lat, globeLonOffset = 0) {
  const phi = (90 - lat) * DEG2RAD;
  const theta = (lon + globeLonOffset) * DEG2RAD;
  return new THREE.Vector3(
    Math.sin(phi) * Math.cos(theta),
    Math.cos(phi),
    -Math.sin(phi) * Math.sin(theta)
  ).normalize();
}

function flatX(lon) {
  const relative = ((lon - FLAT_SEAM_LON) % 360 + 360) % 360;
  return relative / 180 - 1;
}

// 一段路径的四边形（6 顶点，position.x 当横向 -1/+1，position.y 当纵向 0/1）
function createSegmentGeometry() {
  const geometry = new THREE.InstancedBufferGeometry();
  const corners = new Float32Array([
    -1, -1, 0,
    1, -1, 0,
    1, 1, 0,
    -1, -1, 0,
    1, 1, 0,
    -1, 1, 0
  ]);
  geometry.setAttribute('position', new THREE.BufferAttribute(corners, 3));
  geometry.instanceCount = 0;
  return geometry;
}

function createMarkerGeometry() {
  const geometry = new THREE.InstancedBufferGeometry();
  const corners = new Float32Array([
    -1, -1, 0,
    1, -1, 0,
    1, 1, 0,
    -1, -1, 0,
    1, 1, 0,
    -1, 1, 0
  ]);
  geometry.setAttribute('position', new THREE.BufferAttribute(corners, 3));
  geometry.instanceCount = 0;
  return geometry;
}

const TRACK_VERTEX = /* glsl */ `
  attribute vec3 aStart;
  attribute vec3 aEnd;
  attribute vec3 aStartFlat;
  attribute vec3 aEndFlat;
  attribute float aWindStart;
  attribute float aWindEnd;
  attribute float aSeam;
  attribute float aFlowStart;
  attribute float aFlowEnd;
  attribute float aPhase;
  // 时间轴：段起止时刻（整段数据范围归一化到 0..1）与所属系统的结束时刻
  attribute float aTime0;
  attribute float aTime1;
  attribute float aStormEnd;

  uniform float uMorph;
  uniform float uWidth;
  uniform float uNow;
  uniform float uTimeAxis;
  uniform float uFadeWindow;
  uniform vec3 uColorWeak;
  uniform vec3 uColorMid;
  uniform vec3 uColorStrong;

  varying float vSide;
  varying float vFlow;
  varying float vPhase;
  varying float vAlpha;
  varying float vAlong;
  varying float vGrow;
  varying vec3 vColor;

  vec3 intensityColor(float wind) {
    float t = clamp((wind - ${WEAK_WIND.toFixed(1)}) / ${(STRONG_WIND - WEAK_WIND).toFixed(1)}, 0.0, 1.0);
    return t < 0.5
      ? mix(uColorWeak, uColorMid, t * 2.0)
      : mix(uColorMid, uColorStrong, (t - 0.5) * 2.0);
  }

  void main() {
    float along = position.y * 0.5 + 0.5;
    vec3 start = mix(aStart, aStartFlat, uMorph);
    vec3 end = mix(aEnd, aEndFlat, uMorph);
    vec4 viewStart = modelViewMatrix * vec4(start, 1.0);
    vec4 viewEnd = modelViewMatrix * vec4(end, 1.0);
    vec2 delta = viewEnd.xy - viewStart.xy;
    float len = length(delta);
    vec2 normal = len > 0.000001 ? vec2(-delta.y, delta.x) / len : vec2(0.0, 1.0);
    vec4 viewPosition = mix(viewStart, viewEnd, along);
    viewPosition.xy += normal * position.x * uWidth;
    gl_Position = projectionMatrix * viewPosition;

    vSide = position.x;
    vFlow = mix(aFlowStart, aFlowEnd, along);
    vPhase = aPhase;
    vColor = intensityColor(mix(aWindStart, aWindEnd, along));
    // 时间轴：本段已经走过的比例（0 = 还没到，1 = 整段画完）
    vAlong = along;
    vGrow = clamp((uNow - aTime0) / max(aTime1 - aTime0, 1e-5), 0.0, 1.0);
    float started = step(aTime0, uNow);
    // 系统结束后的一段时间内保留历史轨迹，再慢慢淡掉，避免 3 年的线全糊在球上
    float life = 1.0 - smoothstep(0.0, max(uFadeWindow, 1e-4), uNow - aStormEnd);
    // 平面模式下跨越接缝的段淡出，避免横穿整张地图的长条
    vAlpha = mix(1.0, aSeam, smoothstep(0.25, 0.85, uMorph)) *
      mix(1.0, started * life, uTimeAxis);
  }
`;

const TRACK_FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  uniform float uTime;
  uniform float uFlowSpeed;
  uniform float uVisible;
  uniform float uTimeAxis;

  varying float vSide;
  varying float vFlow;
  varying float vPhase;
  varying float vAlpha;
  varying float vAlong;
  varying float vGrow;
  varying vec3 vColor;

  void main() {
    if (uVisible < 0.5) discard;
    // 时间轴打开时，只画「已经走到」的那一截，末端就是当前时刻的台风位置
    if (uTimeAxis > 0.5 && vAlong > vGrow) discard;
    // 横向软边：中间实、两侧化开
    float edge = 1.0 - smoothstep(0.28, 1.0, abs(vSide));
    // 彗星头：沿整条路径反复扫过，用来看出台风往哪儿走
    float head = fract(uTime * uFlowSpeed + vPhase * 0.13);
    float pulse = exp(-pow((vFlow - head) * 5.5, 2.0));
    // 越靠近最新位置越亮，老路径自然变淡
    float recency = 0.42 + 0.58 * vFlow;
    float alpha = edge * vAlpha * uOpacity * (recency + pulse * 1.25);
    if (alpha < 0.004) discard;
    vec3 color = mix(vColor, vec3(1.0), pulse * 0.55);
    gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
  }
`;

const MARKER_VERTEX = /* glsl */ `
  // 图标不再单独一套实例：直接复用路径段的实例属性，取「当前时刻所在的段」，
  // 所以图标会沿着路径连续移动（时间轴打开时），而静态模式下固定在最后一段的末端。
  attribute vec3 aStart;
  attribute vec3 aEnd;
  attribute vec3 aStartFlat;
  attribute vec3 aEndFlat;
  attribute float aWindStart;
  attribute float aWindEnd;
  attribute float aTime0;
  attribute float aTime1;
  attribute float aStormEnd;
  attribute float aTail;
  attribute float aPhase;

  uniform float uMorph;
  uniform float uMarkerSize;
  uniform float uNow;
  uniform float uTimeAxis;
  uniform float uFadeWindow;
  uniform vec3 uColorWeak;
  uniform vec3 uColorMid;
  uniform vec3 uColorStrong;

  varying vec2 vLocal;
  varying vec3 vColor;
  varying float vSpin;
  varying float vPhase;
  varying float vAlpha;

  vec3 intensityColor(float wind) {
    float t = clamp((wind - ${WEAK_WIND.toFixed(1)}) / ${(STRONG_WIND - WEAK_WIND).toFixed(1)}, 0.0, 1.0);
    return t < 0.5
      ? mix(uColorWeak, uColorMid, t * 2.0)
      : mix(uColorMid, uColorStrong, (t - 0.5) * 2.0);
  }

  void main() {
    float inside = step(aTime0 - 1e-6, uNow) * (1.0 - step(aTime1, uNow));
    float tailAlive = aTail * step(aTime0 - 1e-6, uNow);
    // 静态模式（uTimeAxis = 0）只有每个系统的最后一段显示图标，和旧版完全一致
    // 注意：变量不能叫 active —— 它是 GLSL 保留字，ANGLE 会直接拒绝编译整个着色器。
    float markerActive = mix(aTail, max(inside, tailAlive), uTimeAxis);
    float head = mix(1.0, clamp((uNow - aTime0) / max(aTime1 - aTime0, 1e-5), 0.0, 1.0), uTimeAxis);

    vec3 sphere = normalize(mix(aStart, aEnd, head)) * ${(MARKER_RADIUS / TRACK_RADIUS).toFixed(5)};
    vec3 flatPos = mix(aStartFlat, aEndFlat, head) + vec3(0.0, 0.0, 0.002);
    vec3 origin = mix(sphere, flatPos, uMorph);

    float wind = mix(aWindStart, aWindEnd, head);
    float strength = clamp((wind - ${WEAK_WIND.toFixed(1)}) / ${(STRONG_WIND - WEAK_WIND).toFixed(1)}, 0.0, 1.0);
    float scale = 0.016 + strength * 0.026;

    vec4 viewPosition = modelViewMatrix * vec4(origin, 1.0);
    viewPosition.xy += position.xy * scale * uMarkerSize * markerActive;
    gl_Position = projectionMatrix * viewPosition;

    float life = 1.0 - smoothstep(0.0, max(uFadeWindow, 1e-4), uNow - aStormEnd);
    vAlpha = markerActive * mix(1.0, life, uTimeAxis);
    vLocal = position.xy;
    vColor = intensityColor(wind);
    // 南半球顺时针、北半球逆时针：用球面方向的 y 判断，与球面/平面形变无关
    vSpin = normalize(mix(aStart, aEnd, head)).y >= 0.0 ? 1.0 : -1.0;
    vPhase = aPhase;
  }
`;

const MARKER_FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  uniform float uTime;
  uniform float uSpinSpeed;
  uniform float uVisible;

  varying vec2 vLocal;
  varying vec3 vColor;
  varying float vSpin;
  varying float vPhase;
  varying float vAlpha;

  void main() {
    if (uVisible < 0.5) discard;
    if (vAlpha < 0.004) discard;
    float r = length(vLocal);
    if (r > 1.0) discard;

    float angle = atan(vLocal.y, vLocal.x);
    // 对数螺线：角度 + ln(r) 才卷得起来；两条臂相差 PI
    float spiral = angle * 2.0 - vSpin * uTime * uSpinSpeed - log(max(r, 0.12)) * 3.2 + vPhase;
    float armA = pow(0.5 + 0.5 * cos(spiral), 4.0);
    float armB = pow(0.5 + 0.5 * cos(spiral + 3.14159265), 4.0);
    float arms = max(armA, armB);

    float body = smoothstep(1.0, 0.12, r) * smoothstep(0.06, 0.2, r);
    float eye = exp(-pow((r - 0.17) / 0.07, 2.0));
    float glow = exp(-pow(r / 0.6, 2.0)) * 0.55;
    // 外扩环：最新位置一圈圈荡出去
    float ringT = fract(uTime * 0.42 + vPhase * 0.31);
    float ring = exp(-pow((r - ringT) / 0.055, 2.0)) * (1.0 - ringT) * 0.75;

    float alpha = (arms * 0.85 + eye * 0.75 + glow + ring) * body * uOpacity * vAlpha;
    if (alpha < 0.004) discard;
    vec3 color = mix(vColor, vec3(1.0), arms * 0.28 + eye * 0.55 + ring * 0.4);
    gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
  }
`;

// 风圈圆盘：48 个扇区拼成的单位圆。position 是单位圆上的方向，aRim 0 = 圆心 / 1 = 边缘，
// 顶点着色器再按「该方向的四象限风圈半径」把边缘顶点推出去，所以一片几何就能画任意形状的风圈。
function createFanGeometry() {
  const geometry = new THREE.InstancedBufferGeometry();
  const positions = new Float32Array(FAN_SEGMENTS * 3 * 2);
  const angles = new Float32Array(FAN_SEGMENTS * 3);
  const rims = new Float32Array(FAN_SEGMENTS * 3);
  for (let index = 0; index < FAN_SEGMENTS; index += 1) {
    const start = (index / FAN_SEGMENTS) * Math.PI * 2;
    const end = ((index + 1) / FAN_SEGMENTS) * Math.PI * 2;
    const base = index * 3;
    const write = (slot, angle, rim) => {
      positions[(base + slot) * 2] = Math.cos(angle);
      positions[(base + slot) * 2 + 1] = Math.sin(angle);
      angles[base + slot] = angle;
      rims[base + slot] = rim;
    };
    write(0, 0, 0);
    write(1, start, 1);
    write(2, end, 1);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 2));
  geometry.setAttribute('aAngle', new THREE.BufferAttribute(angles, 1));
  geometry.setAttribute('aRim', new THREE.BufferAttribute(rims, 1));
  geometry.instanceCount = 0;
  return geometry;
}

// 影响范围（风圈）：每条时间步一个实例，四个象限半径在角度上线性过渡
const RADII_VERTEX = /* glsl */ `
  attribute vec3 aRadiiCenter;
  attribute vec3 aRadiiFlat;
  attribute vec4 aR34;
  attribute vec4 aR50;
  attribute vec4 aR64;
  attribute float aRadiiTime;
  attribute float aRadiiSpan;
  attribute float aAngle;
  attribute float aRim;

  uniform float uMorph;
  uniform float uNow;
  uniform float uTimeAxis;
  uniform float uSet;
  uniform float uRadiusScale;

  varying float vRim;
  varying float vWeight;

  void main() {
    vec4 quad = uSet < 0.5 ? aR34 : (uSet < 1.5 ? aR50 : aR64);
    // 象限中心在 45°(NE) / 135°(NW) / 225°(SW) / 315°(SE)，相邻象限之间线性过渡
    float slot = mod(degrees(aAngle) - 45.0, 360.0) / 90.0;
    float cell = floor(slot);
    float mixT = slot - cell;
    vec4 wgt = vec4(
      (cell < 0.5 ? 1.0 - mixT : (cell > 2.5 ? mixT : 0.0)),
      (cell > 0.5 && cell < 1.5 ? 1.0 - mixT : (cell < 0.5 ? mixT : 0.0)),
      (cell > 1.5 && cell < 2.5 ? 1.0 - mixT : (cell > 0.5 && cell < 1.5 ? mixT : 0.0)),
      (cell > 2.5 ? 1.0 - mixT : (cell > 1.5 && cell < 2.5 ? mixT : 0.0))
    );
    float radiusNm = dot(quad, wgt);
    float weight = 1.0 - smoothstep(0.0, max(aRadiiSpan, 1e-4), abs(uNow - aRadiiTime));
    weight *= step(1.0, radiusNm) * uTimeAxis;
    // 权重为 0 时半径压成 0，三角形退化（不产生像素）
    float radius = (radiusNm * step(0.001, weight)) / ${EARTH_RADIUS_NM.toFixed(3)} * uRadiusScale;

    vec3 center = normalize(aRadiiCenter);
    vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), center));
    vec3 north = cross(center, east);
    vec3 tangent = east * cos(aAngle) + north * sin(aAngle);
    // 沿球面走 radius 弧度（不是切平面对角外推），风圈再大也不会穿进地球
    vec3 sphere = normalize(center * cos(radius) + tangent * sin(radius)) * ${RADII_RADIUS.toFixed(5)};
    // 平面：1 世界单位 = 180° 经度；纬度按 latToFlatY 的比例（90° → 1/1.5）
    vec3 flatPos = aRadiiFlat + vec3(
      cos(aAngle) * radius * ${(1 / Math.PI).toFixed(8)},
      sin(aAngle) * radius * ${(180 / (Math.PI * 135)).toFixed(8)},
      0.0
    );

    vec3 origin = mix(sphere, flatPos, uMorph);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(origin, 1.0);
    vRim = aRim;
    vWeight = weight;
  }
`;

const RADII_FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  uniform float uVisible;
  uniform float uFill;
  uniform float uEdge;
  uniform vec3 uColor;

  varying float vRim;
  varying float vWeight;

  void main() {
    if (uVisible < 0.5 || vWeight < 0.004) discard;
    // vRim 从圆心 0 插值到边缘 1，靠近边缘的一圈画成亮边
    float band = smoothstep(0.84, 1.0, vRim);
    float alpha = mix(uFill, uEdge, band) * vWeight * uOpacity;
    if (alpha < 0.003) discard;
    gl_FragColor = vec4(mix(uColor, vec3(1.0), band * 0.35), clamp(alpha, 0.0, 1.0));
  }
`;

// 预报轨迹：只画播放头之后的段，虚线 + 越远越宽的锥
const FORECAST_VERTEX = /* glsl */ `
  attribute vec3 aStart;
  attribute vec3 aEnd;
  attribute vec3 aStartFlat;
  attribute vec3 aEndFlat;
  attribute float aFlowStart;
  attribute float aFlowEnd;
  attribute float aTime0;
  attribute float aTime1;

  uniform float uMorph;
  uniform float uWidth;
  uniform float uNow;
  uniform float uTimeAxis;
  uniform float uForecast;
  uniform float uGrowBase;
  uniform float uGrowTip;

  varying float vSide;
  varying float vFlow;
  varying float vLead;
  varying float vAlpha;

  void main() {
    float along = position.y * 0.5 + 0.5;
    // 本段在「当前时刻」之后多远：0 = 紧接着当前位置，1 = 路径终点
    float lead = clamp((aTime0 - uNow) / max(1.0 - uNow, 1e-4), 0.0, 1.0);
    vec3 start = mix(aStart, aStartFlat, uMorph);
    vec3 end = mix(aEnd, aEndFlat, uMorph);
    vec4 viewStart = modelViewMatrix * vec4(start, 1.0);
    vec4 viewEnd = modelViewMatrix * vec4(end, 1.0);
    vec2 delta = viewEnd.xy - viewStart.xy;
    float len = length(delta);
    vec2 normal = len > 0.000001 ? vec2(-delta.y, delta.x) / len : vec2(0.0, 1.0);
    vec4 viewPosition = mix(viewStart, viewEnd, along);
    viewPosition.xy += normal * position.x * uWidth * mix(uGrowBase, uGrowTip, lead);
    gl_Position = projectionMatrix * viewPosition;

    vSide = position.x;
    vFlow = mix(aFlowStart, aFlowEnd, along);
    vLead = lead;
    // 只画当前位置之后的段；时间轴关掉 / 预报关掉时整块不画
    vAlpha = step(uNow + 1e-5, aTime0) * uForecast * uTimeAxis * (1.0 - 0.5 * smoothstep(0.7, 1.0, lead));
  }
`;

const FORECAST_FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  uniform float uVisible;
  uniform float uDash;
  uniform float uDashScale;
  uniform vec3 uColor;

  varying float vSide;
  varying float vFlow;
  varying float vLead;
  varying float vAlpha;

  void main() {
    if (uVisible < 0.5 || vAlpha < 0.004) discard;
    float edge = 1.0 - smoothstep(0.35, 1.0, abs(vSide));
    float dash = uDash > 0.5 ? step(0.45, fract(vFlow * uDashScale)) : 1.0;
    float alpha = edge * dash * vAlpha * uOpacity;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(mix(uColor, vec3(1.0), edge * 0.3), clamp(alpha, 0.0, 1.0));
  }
`;

export function createTyphoonLayer({ globeLonOffset = 0, morphUniform = null } = {}) {
  const group = new THREE.Group();
  group.name = 'typhoon-layer';
  group.visible = false;

  const trackGeometry = createSegmentGeometry();
  const markerGeometry = createMarkerGeometry();
  const forecastGeometry = createSegmentGeometry();
  const radiiGeometry = createFanGeometry();

  const trackUniforms = {
    uTime: { value: 0 },
    uMorph: { value: 0 },
    uWidth: { value: 0.0055 },
    uOpacity: { value: 0.9 },
    uFlowSpeed: { value: 0.5 },
    uVisible: { value: 1 },
    // 时间轴：uNow 是归一化到 0..1 的播放头，uTimeAxis = 0 时完全不生效（回到「整段历史静态展示」）
    uNow: { value: 1 },
    uTimeAxis: { value: 0 },
    uFadeWindow: { value: 0.03 },
    uColorWeak: { value: new THREE.Color('#74e0ff') },
    uColorMid: { value: new THREE.Color('#ffd166') },
    uColorStrong: { value: new THREE.Color('#ff5b7f') }
  };
  const markerUniforms = {
    uTime: { value: 0 },
    uMorph: { value: 0 },
    uMarkerSize: { value: 1 },
    uOpacity: { value: 0.9 },
    uSpinSpeed: { value: 1.2 },
    uVisible: { value: 1 },
    uNow: { value: 1 },
    uTimeAxis: { value: 0 },
    uFadeWindow: { value: 0.03 },
    uColorWeak: { value: trackUniforms.uColorWeak.value.clone() },
    uColorMid: { value: trackUniforms.uColorMid.value.clone() },
    uColorStrong: { value: trackUniforms.uColorStrong.value.clone() }
  };

  const trackMaterial = new THREE.ShaderMaterial({
    uniforms: trackUniforms,
    vertexShader: TRACK_VERTEX,
    fragmentShader: TRACK_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });
  const markerMaterial = new THREE.ShaderMaterial({
    uniforms: markerUniforms,
    vertexShader: MARKER_VERTEX,
    fragmentShader: MARKER_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });
  trackMaterial.customProgramCacheKey = () => 'typhoon-track-v2';
  markerMaterial.customProgramCacheKey = () => 'typhoon-marker-v2';

  const trackMesh = new THREE.Mesh(trackGeometry, trackMaterial);
  trackMesh.frustumCulled = false;
  trackMesh.renderOrder = 6.4;
  const markerMesh = new THREE.Mesh(markerGeometry, markerMaterial);
  markerMesh.frustumCulled = false;
  markerMesh.renderOrder = 6.6;
  group.add(trackMesh, markerMesh);
  trackMesh.visible = false;
  markerMesh.visible = false;

  // ---------- 聚焦模式：预报轨迹（虚线 + 宽锥）与影响范围（风圈） ----------
  const makeForecastUniforms = ({ growBase, growTip, opacity, dash }) => ({
    uMorph: { value: 0 },
    uWidth: { value: 0.0055 },
    uNow: { value: 1 },
    uTimeAxis: { value: 0 },
    uForecast: { value: 0 },
    uGrowBase: { value: growBase },
    uGrowTip: { value: growTip },
    uOpacity: { value: opacity },
    uVisible: { value: 1 },
    uDash: { value: dash },
    uDashScale: { value: 150 },
    uColor: { value: new THREE.Color('#ffd166') }
  });
  const forecastLineUniforms = makeForecastUniforms({
    growBase: 1,
    growTip: 1,
    opacity: 0.55,
    dash: 1
  });
  const forecastConeUniforms = makeForecastUniforms({
    growBase: 0.45,
    growTip: FORECAST_CONE_GROW,
    opacity: 0.3,
    dash: 0
  });

  const makeForecastMaterial = (uniforms, key) => {
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: FORECAST_VERTEX,
      fragmentShader: FORECAST_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
    material.customProgramCacheKey = () => key;
    return material;
  };
  const forecastConeMaterial = makeForecastMaterial(forecastConeUniforms, 'typhoon-forecast-cone-v1');
  const forecastLineMaterial = makeForecastMaterial(forecastLineUniforms, 'typhoon-forecast-line-v1');

  // 预报锥与实际路径同层，但两者画的段不重叠（一个画未来、一个画已发生），所以不会打架
  const forecastConeMesh = new THREE.Mesh(forecastGeometry, forecastConeMaterial);
  forecastConeMesh.frustumCulled = false;
  forecastConeMesh.renderOrder = 6.3;
  const forecastLineMesh = new THREE.Mesh(forecastGeometry, forecastLineMaterial);
  forecastLineMesh.frustumCulled = false;
  forecastLineMesh.renderOrder = 6.5;
  for (const mesh of [forecastConeMesh, forecastLineMesh]) {
    mesh.visible = false;
    group.add(mesh);
  }

  const radiiAttributes = {
    aRadiiCenter: new THREE.InstancedBufferAttribute(new Float32Array(0), 3),
    aRadiiFlat: new THREE.InstancedBufferAttribute(new Float32Array(0), 3),
    aR34: new THREE.InstancedBufferAttribute(new Float32Array(0), 4),
    aR50: new THREE.InstancedBufferAttribute(new Float32Array(0), 4),
    aR64: new THREE.InstancedBufferAttribute(new Float32Array(0), 4),
    aRadiiTime: new THREE.InstancedBufferAttribute(new Float32Array(0), 1),
    aRadiiSpan: new THREE.InstancedBufferAttribute(new Float32Array(0), 1)
  };
  const bindRadiiAttributes = () => {
    for (const [name, attribute] of Object.entries(radiiAttributes)) {
      radiiGeometry.setAttribute(name, attribute);
    }
  };
  bindRadiiAttributes();

  // 三层风圈：34 kt = 热带风暴级（七级风）、50 kt（十级）、64 kt（十二级）
  const RADII_SETS = [
    { threshold: 34, color: '#7fd4ff', fill: 0.07, edge: 0.3 },
    { threshold: 50, color: '#ffd166', fill: 0, edge: 0.34 },
    { threshold: 64, color: '#ff5b7f', fill: 0, edge: 0.42 }
  ];
  const radiiMaterials = RADII_SETS.map((set, index) => {
    const uniforms = {
      uMorph: { value: 0 },
      uNow: { value: 1 },
      uTimeAxis: { value: 0 },
      uSet: { value: index },
      uRadiusScale: { value: 1 },
      uOpacity: { value: 0.5 },
      uVisible: { value: 1 },
      uFill: { value: set.fill },
      uEdge: { value: set.edge },
      uColor: { value: new THREE.Color(set.color) }
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: RADII_VERTEX,
      fragmentShader: RADII_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    });
    material.customProgramCacheKey = () => `typhoon-radii-${set.threshold}-v1`;
    return material;
  });
  const radiiMeshes = radiiMaterials.map((material) => {
    const mesh = new THREE.Mesh(radiiGeometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6.2;
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  });
  // 每帧只同步时间/形变这几项，所以把「跟时间走」的 uniform 集合收在一起
  const timeSets = [
    trackUniforms,
    markerUniforms,
    forecastLineUniforms,
    forecastConeUniforms,
    ...radiiMaterials.map((material) => material.uniforms)
  ];

  // 段属性（容量按全部数据预留，筛选只改 instanceCount）
  // 图标几何直接共用这套属性（见 MARKER_VERTEX），所以只需要在这里维护一份。
  const trackAttributes = {
    aStart: new THREE.InstancedBufferAttribute(new Float32Array(0), 3),
    aEnd: new THREE.InstancedBufferAttribute(new Float32Array(0), 3),
    aStartFlat: new THREE.InstancedBufferAttribute(new Float32Array(0), 3),
    aEndFlat: new THREE.InstancedBufferAttribute(new Float32Array(0), 3),
    aWindStart: new THREE.InstancedBufferAttribute(new Float32Array(0), 1),
    aWindEnd: new THREE.InstancedBufferAttribute(new Float32Array(0), 1),
    aSeam: new THREE.InstancedBufferAttribute(new Float32Array(0), 1),
    aFlowStart: new THREE.InstancedBufferAttribute(new Float32Array(0), 1),
    aFlowEnd: new THREE.InstancedBufferAttribute(new Float32Array(0), 1),
    aPhase: new THREE.InstancedBufferAttribute(new Float32Array(0), 1),
    aTime0: new THREE.InstancedBufferAttribute(new Float32Array(0), 1),
    aTime1: new THREE.InstancedBufferAttribute(new Float32Array(0), 1),
    aStormEnd: new THREE.InstancedBufferAttribute(new Float32Array(0), 1),
    aTail: new THREE.InstancedBufferAttribute(new Float32Array(0), 1)
  };
  const bindAttributes = () => {
    for (const [name, attribute] of Object.entries(trackAttributes)) {
      trackGeometry.setAttribute(name, attribute);
      markerGeometry.setAttribute(name, attribute);
      forecastGeometry.setAttribute(name, attribute);
    }
  };
  bindAttributes();

  let stormRecords = []; // 预处理后的全部系统
  let stormMeta = null;
  let trackCapacity = 0;
  let trackCapacityTotal = 0;
  let shownStorms = 0;
  let shownPoints = 0;
  let shownSegments = 0;
  let stormTailSegments = []; // 每个系统最后一段的实例下标（图标 + 探针用）
  let timeMinMs = 0;
  let timeMaxMs = 1;
  // 时间轴当前的归一化基准：普通模式 = 全部数据范围；聚焦模式 = 那个系统自己的生命周期
  let axisMinMs = 0;
  let axisMaxMs = 1;
  let focusStorm = null; // 聚焦系统（带风圈半径）
  let focusMeta = null; // 聚焦数据的元信息（来源 / 峰值 / 登陆点…）
  let focusActive = false;
  let radiiCount = 0;
  let lastSettings = {};

  const buildTrackBuffers = (capacity) => {
    trackCapacity = capacity;
    const make = (size) =>
      new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size);
    trackAttributes.aStart = make(3);
    trackAttributes.aEnd = make(3);
    trackAttributes.aStartFlat = make(3);
    trackAttributes.aEndFlat = make(3);
    trackAttributes.aWindStart = make(1);
    trackAttributes.aWindEnd = make(1);
    trackAttributes.aSeam = make(1);
    trackAttributes.aFlowStart = make(1);
    trackAttributes.aFlowEnd = make(1);
    trackAttributes.aPhase = make(1);
    trackAttributes.aTime0 = make(1);
    trackAttributes.aTime1 = make(1);
    trackAttributes.aStormEnd = make(1);
    trackAttributes.aTail = make(1);
    bindAttributes();
  };

  const setData = (payload) => {
    const storms = Array.isArray(payload?.storms) ? payload.storms : [];
    stormMeta = {
      source: payload?.source || 'IBTrACS',
      feed: payload?.feed || '',
      generatedAt: payload?.generatedAt || '',
      stormCount: Number(payload?.stormCount) || storms.length,
      pointCount: Number(payload?.pointCount) || 0,
      basins: Array.isArray(payload?.basins) ? payload.basins : [],
      seasons: Array.isArray(payload?.seasons) ? payload.seasons : []
    };

    stormRecords = storms.map((storm) => {
      const raw = Array.isArray(storm.points) ? storm.points : [];
      const points = [];
      for (const point of raw) {
        const lon = Number(point[0]);
        const lat = Number(point[1]);
        const wind = Number(point[2]);
        const timeSeconds = Number(point[4]);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        const globe = lonLatToUnit(lon, lat, globeLonOffset).multiplyScalar(TRACK_RADIUS);
        points.push({
          lon,
          lat,
          wind: Number.isFinite(wind) ? wind : 0,
          time: Number.isFinite(timeSeconds) ? timeSeconds * 1000 : 0,
          globe: [globe.x, globe.y, globe.z],
          flat: [flatX(lon), latToFlatY(lat), TRACK_FLAT_Z]
        });
      }
      if (points.length < 2) return null;

      // 沿路径累计「距离」，用来给彗星头定位（0 = 起点，1 = 最新位置）
      const cumulative = [0];
      for (let index = 1; index < points.length; index += 1) {
        const previous = points[index - 1];
        const current = points[index];
        const dx = current.globe[0] - previous.globe[0];
        const dy = current.globe[1] - previous.globe[1];
        const dz = current.globe[2] - previous.globe[2];
        cumulative.push(cumulative[index - 1] + Math.hypot(dx, dy, dz));
      }
      const total = cumulative[cumulative.length - 1] || 1;
      const flow = cumulative.map((value) => value / total);

      const maxWind = points.reduce((best, point) => Math.max(best, point.wind), 0);
      const latest = points[points.length - 1];
      return {
        id: storm.id,
        name: storm.name,
        basin: storm.basin,
        season: storm.season,
        startMs: Number(storm.startMs) || points[0].time,
        endMs: Number(storm.endMs) || latest.time,
        maxWind: Number(storm.maxWind) || maxWind,
        points,
        flow
      };
    }).filter(Boolean);

    // 时间轴范围：取全部路径点的最早/最晚时刻，跟筛选无关，所以拖动进度条时坐标轴不会跳
    timeMinMs = Infinity;
    timeMaxMs = -Infinity;
    for (const storm of stormRecords) {
      for (const point of storm.points) {
        if (point.time < timeMinMs) timeMinMs = point.time;
        if (point.time > timeMaxMs) timeMaxMs = point.time;
      }
    }
    if (!Number.isFinite(timeMinMs) || !Number.isFinite(timeMaxMs) || timeMaxMs <= timeMinMs) {
      timeMinMs = 0;
      timeMaxMs = 1;
    }
    axisMinMs = timeMinMs;
    axisMaxMs = timeMaxMs;

    trackCapacityTotal = stormRecords.reduce(
      (sum, storm) => sum + Math.max(0, storm.points.length - 1),
      0
    );
    buildTrackBuffers(trackCapacityTotal);
    // 系统配色相位：让同一时刻的图标转速/扩散环错开
    stormRecords.forEach((storm, index) => {
      storm.phase = ((index * 0.618) % 1) * 6.283;
    });
    return getInfo();
  };

  const timeSpanMs = () => Math.max(1, axisMaxMs - axisMinMs);
  // 毫秒 → 归一化播放头位置（0 = 时间轴起点，1 = 终点）
  const timeToNormalized = (ms) =>
    Math.min(1, Math.max(0, (Number(ms) - axisMinMs) / timeSpanMs()));
  const normalizedToTime = (value) =>
    axisMinMs + Math.min(1, Math.max(0, Number(value) || 0)) * timeSpanMs();

  // 风圈实例：每个「有风圈数据」的时间步一个圆盘；权重在相邻两层之间线性淡入淡出
  const buildRadiiGeometry = (storm) => {
    const steps = storm
      ? storm.points.filter((point) => point.r34 || point.r50 || point.r64)
      : [];
    const count = steps.length;
    radiiCount = count;
    const make = (size) =>
      new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, count) * size), size);
    radiiAttributes.aRadiiCenter = make(3);
    radiiAttributes.aRadiiFlat = make(3);
    radiiAttributes.aR34 = make(4);
    radiiAttributes.aR50 = make(4);
    radiiAttributes.aR64 = make(4);
    radiiAttributes.aRadiiTime = make(1);
    radiiAttributes.aRadiiSpan = make(1);
    bindRadiiAttributes();

    // 数据里是 [NE, SE, SW, NW]，着色器按 [NE, NW, SW, SE]（45°→135°→225°→315°）取值
    const quad = (values) =>
      values && values.length === 4 ? [values[0], values[3], values[2], values[1]] : [0, 0, 0, 0];
    const times = steps.map((point) => timeToNormalized(point.time));
    steps.forEach((point, index) => {
      const offset3 = index * 3;
      const offset4 = index * 4;
      radiiAttributes.aRadiiCenter.array[offset3] = point.globe[0];
      radiiAttributes.aRadiiCenter.array[offset3 + 1] = point.globe[1];
      radiiAttributes.aRadiiCenter.array[offset3 + 2] = point.globe[2];
      radiiAttributes.aRadiiFlat.array[offset3] = point.flat[0];
      radiiAttributes.aRadiiFlat.array[offset3 + 1] = point.flat[1];
      radiiAttributes.aRadiiFlat.array[offset3 + 2] = point.flat[2] + 0.0006;
      const r34 = quad(point.r34);
      const r50 = quad(point.r50);
      const r64 = quad(point.r64);
      for (let slot = 0; slot < 4; slot += 1) {
        radiiAttributes.aR34.array[offset4 + slot] = r34[slot];
        radiiAttributes.aR50.array[offset4 + slot] = r50[slot];
        radiiAttributes.aR64.array[offset4 + slot] = r64[slot];
      }
      const previous = times[Math.max(0, index - 1)];
      const next = times[Math.min(count - 1, index + 1)];
      radiiAttributes.aRadiiTime.array[index] = times[index];
      radiiAttributes.aRadiiSpan.array[index] = Math.max(1e-4, (next - previous) / 2);
    });
    radiiGeometry.instanceCount = count;
    for (const attribute of Object.values(radiiAttributes)) attribute.needsUpdate = true;
  };

  // 聚焦系统：只画这一个台风（data/typhoon-focus.json，带四象限风圈半径）
  const setFocus = (payload) => {
    const storm = payload?.storm;
    const raw = Array.isArray(storm?.points) ? storm.points : [];
    const points = [];
    for (const point of raw) {
      const lon = Number(point.lon);
      const lat = Number(point.lat);
      const time = Number(point.t);
      if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(time)) continue;
      const globe = lonLatToUnit(lon, lat, globeLonOffset).multiplyScalar(TRACK_RADIUS);
      points.push({
        lon,
        lat,
        wind: Number.isFinite(Number(point.wind)) ? Number(point.wind) : 0,
        pres: Number.isFinite(Number(point.pres)) ? Number(point.pres) : -1,
        time,
        globe: [globe.x, globe.y, globe.z],
        flat: [flatX(lon), latToFlatY(lat), TRACK_FLAT_Z],
        r34: Array.isArray(point.r34) ? point.r34.map(Number) : null,
        r50: Array.isArray(point.r50) ? point.r50.map(Number) : null,
        r64: Array.isArray(point.r64) ? point.r64.map(Number) : null,
        lf: Number(point.lf) === 1
      });
    }
    if (points.length < 2) {
      focusStorm = null;
      focusMeta = null;
      radiiCount = 0;
      return getInfo();
    }
    points.sort((left, right) => left.time - right.time);
    // 沿路径累计距离（彗星头 / 预报虚线的节拍都用它）
    const cumulative = [0];
    for (let index = 1; index < points.length; index += 1) {
      const previous = points[index - 1];
      const current = points[index];
      cumulative.push(
        cumulative[index - 1] +
          Math.hypot(
            current.globe[0] - previous.globe[0],
            current.globe[1] - previous.globe[1],
            current.globe[2] - previous.globe[2]
          )
      );
    }
    const total = cumulative[cumulative.length - 1] || 1;
    const maxWind = points.reduce((best, point) => Math.max(best, point.wind), 0);
    focusStorm = {
      id: storm.id || '',
      name: storm.name || '',
      basin: storm.basin || '',
      season: Number(storm.season) || 0,
      startMs: Number(storm.startMs) || points[0].time,
      endMs: Number(storm.endMs) || points[points.length - 1].time,
      maxWind: Number(storm.maxWind) || maxWind,
      points,
      flow: cumulative.map((value) => value / total),
      phase: 0
    };
    focusMeta = {
      source: payload?.source || 'IBTrACS',
      feed: payload?.feed || '',
      generatedAt: payload?.generatedAt || '',
      minPressure: Number(storm.minPressure) || -1,
      peakMs: Number(storm.peakMs) || focusStorm.startMs,
      radiusPoints: points.filter((point) => point.r34 || point.r50 || point.r64).length,
      landfallCount: Number(storm.landfallCount) || 0,
      query: payload?.query || null
    };
    return getInfo();
  };

  const rebuild = (stormList) => {
    const aStart = trackAttributes.aStart.array;
    const aEnd = trackAttributes.aEnd.array;
    const aStartFlat = trackAttributes.aStartFlat.array;
    const aEndFlat = trackAttributes.aEndFlat.array;
    const aWindStart = trackAttributes.aWindStart.array;
    const aWindEnd = trackAttributes.aWindEnd.array;
    const aSeam = trackAttributes.aSeam.array;
    const aFlowStart = trackAttributes.aFlowStart.array;
    const aFlowEnd = trackAttributes.aFlowEnd.array;
    const aPhase = trackAttributes.aPhase.array;
    const aTime0 = trackAttributes.aTime0.array;
    const aTime1 = trackAttributes.aTime1.array;
    const aStormEnd = trackAttributes.aStormEnd.array;
    const aTail = trackAttributes.aTail.array;

    let segment = 0;
    let pointsShown = 0;
    stormTailSegments = [];
    for (const storm of stormList) {
      const phase = storm.phase || 0;
      const stormEnd = timeToNormalized(storm.endMs);
      const lastSegment = Math.max(0, storm.points.length - 2);
      for (let index = 1; index < storm.points.length; index += 1) {
        const previous = storm.points[index - 1];
        const current = storm.points[index];
        if (segment >= trackCapacity) break;
        const offset3 = segment * 3;
        aStart[offset3] = previous.globe[0];
        aStart[offset3 + 1] = previous.globe[1];
        aStart[offset3 + 2] = previous.globe[2];
        aEnd[offset3] = current.globe[0];
        aEnd[offset3 + 1] = current.globe[1];
        aEnd[offset3 + 2] = current.globe[2];
        aStartFlat[offset3] = previous.flat[0];
        aStartFlat[offset3 + 1] = previous.flat[1];
        aStartFlat[offset3 + 2] = previous.flat[2];
        aEndFlat[offset3] = current.flat[0];
        aEndFlat[offset3 + 1] = current.flat[1];
        aEndFlat[offset3 + 2] = current.flat[2];
        aWindStart[segment] = previous.wind;
        aWindEnd[segment] = current.wind;
        // 平面下跨接缝的段（|Δx| > 0.5）标 0，展开时淡出
        aSeam[segment] = Math.abs(current.flat[0] - previous.flat[0]) > 0.5 ? 0 : 1;
        aFlowStart[segment] = storm.flow[index - 1];
        aFlowEnd[segment] = storm.flow[index];
        aPhase[segment] = phase;
        // 时间轴：本段的起止时刻（同一系统相邻段首尾相接，所以任一刻只会命中一段）
        aTime0[segment] = timeToNormalized(previous.time);
        aTime1[segment] = timeToNormalized(current.time);
        aStormEnd[segment] = stormEnd;
        aTail[segment] = index - 1 === lastSegment ? 1 : 0;
        segment += 1;
      }
      pointsShown += storm.points.length;
      if (segment > 0) stormTailSegments.push(segment - 1);
    }

    trackGeometry.instanceCount = segment;
    // 图标几何与路径共用同一批实例属性，实例数同步
    markerGeometry.instanceCount = segment;
    // 预报轨迹（线 + 锥）也复用这批段实例，靠 aTime0 > uNow 只画未来那段。
    // 忘了同步 instanceCount 时仍是 0，three.js 直接跳过绘制 —— 静默不显示，很难查。
    forecastGeometry.instanceCount = segment;
    for (const attribute of Object.values(trackAttributes)) attribute.needsUpdate = true;

    shownStorms = stormList.length;
    shownPoints = pointsShown;
    shownSegments = segment;
  };

  const apply = (settings = {}) => {
    lastSettings = { ...settings };
    const visible = settings.visible !== false;
    const maxStorms = Number.isFinite(settings.maxStorms)
      ? Math.max(1, Math.round(settings.maxStorms))
      : 36;
    const minWind = Number.isFinite(settings.minWind) ? settings.minWind : WEAK_WIND;
    const morph = Number.isFinite(settings.morph)
      ? settings.morph
      : clamp01(morphUniform?.value);

    // 时间轴打开时不再按「最新 N 个」截断（否则拖到 2024 年一个系统都没有），
    // 而是按最低强度保留全部系统，靠「历史保留时长」淡出控制同时可见的数量。
    const timeAxis = settings.timeAxis === true;
    // 聚焦模式：只画这一个系统，且时间轴范围换成它自己的生命周期
    focusActive = settings.focus === true && focusStorm != null;
    if (focusActive) {
      axisMinMs = focusStorm.startMs;
      axisMaxMs = focusStorm.endMs;
    } else {
      axisMinMs = timeMinMs;
      axisMaxMs = timeMaxMs;
    }
    const filtered = stormRecords
      .filter((storm) => storm.maxWind >= minWind)
      .sort((a, b) => b.endMs - a.endMs);
    const visibleStorms = focusActive
      ? [focusStorm]
      : timeAxis
        ? filtered
        : filtered.slice(0, maxStorms);

    rebuild(visibleStorms);
    buildRadiiGeometry(focusActive ? focusStorm : null);

    const now = Number.isFinite(settings.timePosition) ? clamp01(settings.timePosition) : 1;
    const tailDays = Number.isFinite(settings.timeTailDays) ? settings.timeTailDays : 30;
    // 只看一个系统时不做「历史保留」淡出，否则播到末尾整条路径会淡掉
    const fadeWindow = focusActive
      ? 1e-4
      : Math.min(1, Math.max(1e-4, (tailDays * 86400000) / timeSpanMs()));
    trackUniforms.uOpacity.value = Number.isFinite(settings.opacity)
      ? clamp01(settings.opacity)
      : 0.9;
    trackUniforms.uWidth.value = Number.isFinite(settings.lineWidth)
      ? Math.max(0.0006, settings.lineWidth)
      : 0.0055;
    trackUniforms.uFlowSpeed.value = Number.isFinite(settings.flowSpeed)
      ? Math.max(0, settings.flowSpeed)
      : 0.5;
    trackUniforms.uMorph.value = morph;
    trackUniforms.uColorWeak.value.set(settings.colorWeak || '#74e0ff');
    trackUniforms.uColorMid.value.set(settings.colorMid || '#ffd166');
    trackUniforms.uColorStrong.value.set(settings.colorStrong || '#ff5b7f');
    trackUniforms.uVisible.value = visible ? 1 : 0;
    trackUniforms.uNow.value = now;
    trackUniforms.uTimeAxis.value = timeAxis ? 1 : 0;
    trackUniforms.uFadeWindow.value = fadeWindow;

    markerUniforms.uOpacity.value = trackUniforms.uOpacity.value;
    markerUniforms.uMarkerSize.value = Number.isFinite(settings.markerSize)
      ? Math.max(0.1, settings.markerSize)
      : 1;
    markerUniforms.uSpinSpeed.value = Number.isFinite(settings.spinSpeed)
      ? Math.max(0, settings.spinSpeed)
      : 1.2;
    markerUniforms.uMorph.value = morph;
    markerUniforms.uColorWeak.value.copy(trackUniforms.uColorWeak.value);
    markerUniforms.uColorMid.value.copy(trackUniforms.uColorMid.value);
    markerUniforms.uColorStrong.value.copy(trackUniforms.uColorStrong.value);
    markerUniforms.uVisible.value = trackUniforms.uVisible.value;
    markerUniforms.uNow.value = now;
    markerUniforms.uTimeAxis.value = timeAxis ? 1 : 0;
    markerUniforms.uFadeWindow.value = fadeWindow;

    // 预报轨迹：只在「聚焦 + 时间轴打开」时出现，画的是播放头之后的那几段
    const forecastOn = focusActive && settings.forecast !== false && timeAxis;
    const forecastOpacity = clamp01(settings.forecastOpacity ?? 0.55);
    for (const [uniforms, scale] of [
      [forecastLineUniforms, 1],
      [forecastConeUniforms, 0.55]
    ]) {
      uniforms.uMorph.value = morph;
      uniforms.uWidth.value = trackUniforms.uWidth.value;
      uniforms.uNow.value = now;
      uniforms.uTimeAxis.value = timeAxis ? 1 : 0;
      uniforms.uForecast.value = forecastOn ? 1 : 0;
      uniforms.uOpacity.value = forecastOpacity * scale;
      uniforms.uVisible.value = trackUniforms.uVisible.value;
    }

    // 影响范围：三层风圈共用一片扇区几何，各一套材质
    const radiiOn = focusActive && settings.windRadii !== false;
    const radiiOpacity = clamp01(settings.windRadiiOpacity ?? 0.45);
    for (const material of radiiMaterials) {
      material.uniforms.uMorph.value = morph;
      material.uniforms.uNow.value = now;
      material.uniforms.uTimeAxis.value = timeAxis ? 1 : 0;
      material.uniforms.uRadiusScale.value = Number.isFinite(settings.windRadiiScale)
        ? Math.max(0.2, settings.windRadiiScale)
        : 1;
      material.uniforms.uOpacity.value = radiiOpacity;
      material.uniforms.uVisible.value = trackUniforms.uVisible.value;
    }
    // 验收用的临时改色（面板不暴露）：把预报轨迹 / 风圈染成只可能来自本图层的颜色，
    // 截图后按颜色计数就能证明它们真的画出来了（见 AGENTS「像素验证法」）。
    if (typeof settings.forecastColor === 'string') {
      forecastLineUniforms.uColor.value.set(settings.forecastColor);
      forecastConeUniforms.uColor.value.set(settings.forecastColor);
    }
    if (Array.isArray(settings.windRadiiColors)) {
      settings.windRadiiColors.slice(0, radiiMaterials.length).forEach((color, index) => {
        if (typeof color === 'string') radiiMaterials[index].uniforms.uColor.value.set(color);
      });
    }

    group.visible = visible && visibleStorms.length > 0;
    trackMesh.visible = group.visible && shownSegments > 0;
    markerMesh.visible = group.visible && shownSegments > 0;
    forecastLineMesh.visible = group.visible && forecastOn && shownSegments > 1;
    forecastConeMesh.visible = group.visible && forecastOn && shownSegments > 1;
    for (const mesh of radiiMeshes) mesh.visible = group.visible && radiiOn && radiiCount > 0;
    return getInfo();
  };

  const update = ({ time, morph, now, timeAxis, fadeDays } = {}) => {
    if (Number.isFinite(time)) {
      for (const set of timeSets) if (set.uTime) set.uTime.value = time;
    }
    if (Number.isFinite(morph)) {
      for (const set of timeSets) set.uMorph.value = morph;
    } else if (morphUniform) {
      const value = clamp01(morphUniform.value);
      for (const set of timeSets) set.uMorph.value = value;
    }
    if (Number.isFinite(now)) {
      const value = clamp01(now);
      for (const set of timeSets) if (set.uNow) set.uNow.value = value;
    }
    if (timeAxis !== undefined) {
      const value = timeAxis ? 1 : 0;
      for (const set of timeSets) if (set.uTimeAxis) set.uTimeAxis.value = value;
    }
    if (Number.isFinite(fadeDays) && !focusActive) {
      const value = Math.min(1, Math.max(1e-4, (fadeDays * 86400000) / timeSpanMs()));
      trackUniforms.uFadeWindow.value = value;
      markerUniforms.uFadeWindow.value = value;
    }
  };

  // 渲染与探针都要按「当前实际在画哪些系统」来算：聚焦模式只有那一个
  const activeStorms = () => (focusActive && focusStorm ? [focusStorm] : stormRecords);

  const getInfo = () => ({
    visible: Boolean(group.visible),
    totalStorms: stormRecords.length,
    totalPoints: trackCapacityTotal + stormRecords.length,
    shownStorms,
    shownPoints,
    shownSegments,
    maxStorms: lastSettings?.maxStorms ?? 36,
    minWind: lastSettings?.minWind ?? WEAK_WIND,
    meta: stormMeta,
    newest: stormRecords.length ? new Date(stormRecords[0].endMs).toISOString() : null,
    // 聚焦系统（只画这一个台风时）：名字 / 生命周期 / 播放头处的强度与进度 / 风圈与预报的开关状态
    focus: focusStorm
      ? (() => {
          const now = trackUniforms.uNow.value;
          const target = normalizedToTime(now);
          const points = focusStorm.points;
          let index = 1;
          while (index < points.length - 1 && points[index].time < target) index += 1;
          const a = points[index - 1];
          const b = points[index];
          const span = Math.max(1, b.time - a.time);
          const t = Math.min(1, Math.max(0, (target - a.time) / span));
          const head = [
            a.globe[0] + (b.globe[0] - a.globe[0]) * t,
            a.globe[1] + (b.globe[1] - a.globe[1]) * t,
            a.globe[2] + (b.globe[2] - a.globe[2]) * t
          ];
          const headFlat = [
            a.flat[0] + (b.flat[0] - a.flat[0]) * t,
            a.flat[1] + (b.flat[1] - a.flat[1]) * t,
            a.flat[2] + (b.flat[2] - a.flat[2]) * t
          ];
          // 经度差按最短路径取（跨 180° 时不会补一圈）
          const lonDelta = (((b.lon - a.lon + 540) % 360) + 360) % 360 - 180;
          const lon = a.lon + lonDelta * t;
          const lat = a.lat + (b.lat - a.lat) * t;
          return {
            active: focusActive,
            name: focusStorm.name,
            id: focusStorm.id,
            basin: focusStorm.basin,
            season: focusStorm.season,
            maxWind: focusStorm.maxWind,
            minPressure: focusMeta?.minPressure ?? -1,
            peakMs: focusMeta?.peakMs ?? focusStorm.startMs,
            landfallCount: focusMeta?.landfallCount ?? 0,
            points: points.length,
            radiusPoints: focusMeta?.radiusPoints ?? 0,
            startMs: focusStorm.startMs,
            endMs: focusStorm.endMs,
            spanDays: (focusStorm.endMs - focusStorm.startMs) / 86400000,
            progress: Number(
              ((index - 1 + t) / Math.max(1, points.length - 1)).toFixed(3)
            ),
            wind: Math.round(a.wind + (b.wind - a.wind) * t),
            pres: Math.round(a.pres + (b.pres - a.pres) * t),
            head,
            headFlat,
            lon,
            lat,
            tail: points[points.length - 1].globe,
            nowMs: target,
            forecast: {
              enabled: lastSettings?.forecast !== false,
              visible: Boolean(forecastLineMesh.visible),
              opacity: forecastLineUniforms.uOpacity.value,
              coneGrow: FORECAST_CONE_GROW,
              leadHours: (focusStorm.endMs - target) / 3600000
            },
            radii: {
              enabled: lastSettings?.windRadii !== false,
              visible: Boolean(radiiMeshes[0].visible),
              opacity: radiiMaterials[0].uniforms.uOpacity.value,
              instances: radiiCount,
              thresholds: RADII_SETS.map((set) => set.threshold),
              current: (() => {
                let best = null;
                for (const point of points) {
                  if (!point.r34 && !point.r50 && !point.r64) continue;
                  const distance = Math.abs(point.time - target);
                  if (!best || distance < best.distance) best = { distance, point };
                }
                if (!best) return null;
                const pick = best.point;
                const toValue = (quad) => (quad ? [...quad] : null);
                return {
                  timeMs: pick.time,
                  r34: toValue(pick.r34),
                  r50: toValue(pick.r50),
                  r64: toValue(pick.r64)
                };
              })()
            }
          };
        })()
      : null,
    time: (() => {
      const now = trackUniforms.uNow.value;
      const axis = trackUniforms.uTimeAxis.value > 0.5;
      const playing = lastSettings?.timePlaying === true;
      const tailDays = Number.isFinite(lastSettings?.timeTailDays)
        ? lastSettings.timeTailDays
        : 30;
      return {
        scope: focusActive ? 'focus' : 'archive',
        startMs: axisMinMs,
        endMs: axisMaxMs,
        start: new Date(axisMinMs).toISOString(),
        end: new Date(axisMaxMs).toISOString(),
        days: timeSpanMs() / 86400000,
        axis,
        playing,
        position: now,
        // 播放头对应的真实时刻（ISO）与日期文本，UI 与调试都从这里取
        nowMs: normalizedToTime(now),
        now: new Date(normalizedToTime(now)).toISOString(),
        tailDays,
        // 时间轴窗口宽度（归一化）：系统结束后多久淡出
        fadeWindow: trackUniforms.uFadeWindow.value
      };
    })(),
    // 同一时刻的可见统计（CPU 侧重算，不读 GPU，验收用）
    probeTime(position = trackUniforms.uNow.value) {
      const now = clamp01(position);
      const fade = trackUniforms.uFadeWindow.value;
      let started = 0;
      let active = 0;
      let finishedVisible = 0;
      let future = 0;
      for (const storm of activeStorms()) {
        const start = timeToNormalized(storm.startMs);
        const end = timeToNormalized(storm.endMs);
        if (now < start) {
          future += 1;
        } else if (now <= end) {
          active += 1;
          started += 1;
        } else {
          started += 1;
          if (1 - smoothstep01((now - end) / Math.max(fade, 1e-4)) > 0.02) finishedVisible += 1;
        }
      }
      return {
        position: now,
        nowMs: normalizedToTime(now),
        total: activeStorms().length,
        started,
        active,
        finishedVisible,
        future,
        visible: active + finishedVisible
      };
    },
    style: {
      opacity: trackUniforms.uOpacity.value,
      lineWidth: trackUniforms.uWidth.value,
      flowSpeed: trackUniforms.uFlowSpeed.value,
      markerSize: markerUniforms.uMarkerSize.value,
      spinSpeed: markerUniforms.uSpinSpeed.value,
      morph: trackUniforms.uMorph.value,
      palette: [
        `#${trackUniforms.uColorWeak.value.getHexString()}`,
        `#${trackUniforms.uColorMid.value.getHexString()}`,
        `#${trackUniforms.uColorStrong.value.getHexString()}`
      ]
    },
    // 验收用：读回第一段路径的球面半径 / 平面坐标 / 风速色阶点位 / 时间
    probeTrack(limit = 4) {
      const count = Math.min(limit, trackGeometry.instanceCount);
      const samples = [];
      for (let index = 0; index < count; index += 1) {
        const offset3 = index * 3;
        samples.push({
          radius: Math.hypot(
            trackAttributes.aStart.array[offset3],
            trackAttributes.aStart.array[offset3 + 1],
            trackAttributes.aStart.array[offset3 + 2]
          ),
          flat: [
            trackAttributes.aStartFlat.array[offset3],
            trackAttributes.aStartFlat.array[offset3 + 1]
          ],
          wind: [trackAttributes.aWindStart.array[index], trackAttributes.aWindEnd.array[index]],
          time: [trackAttributes.aTime0.array[index], trackAttributes.aTime1.array[index]],
          tail: trackAttributes.aTail.array[index]
        });
      }
      return samples;
    },
    // 图标现在挂在「当前时刻所在的那一段」上，所以探针返回每个系统尾段（静态模式下的图标位置）
    probeMarkers(limit = 4) {      const samples = [];
      const shown = stormTailSegments.slice(0, Math.max(0, limit));
      for (const index of shown) {
        const offset3 = index * 3;
        const wind = trackAttributes.aWindEnd.array[index];
        samples.push({
          segment: index,
          radius: Math.hypot(
            trackAttributes.aStart.array[offset3],
            trackAttributes.aStart.array[offset3 + 1],
            trackAttributes.aStart.array[offset3 + 2]
          ),
          scale: 0.016 + clamp01((wind - WEAK_WIND) / (STRONG_WIND - WEAK_WIND)) * 0.026,
          spin: trackAttributes.aEnd.array[offset3 + 1] >= 0 ? 1 : -1,
          wind,
          time: trackAttributes.aTime1.array[index]
        });
      }
      return samples;
    },
    // 验收用：正在进行中的系统在「当前播放头」那一刻的位置（图标就该在这里），
    // 以及它的最终位置（这段路径还没画出来）。UI 与像素验证都靠这一对坐标。
    probeHeads(limit = 4, position = trackUniforms.uNow.value) {
      const now = clamp01(position);
      const target = normalizedToTime(now);
      const samples = [];
      for (const storm of activeStorms()) {
        if (samples.length >= limit) break;
        const start = timeToNormalized(storm.startMs);
        const end = timeToNormalized(storm.endMs);
        if (now < start || now > end) continue;
        const points = storm.points;
        let index = 1;
        while (index < points.length - 1 && points[index].time < target) index += 1;
        const a = points[index - 1];
        const b = points[index];
        const span = Math.max(1, b.time - a.time);
        const t = Math.min(1, Math.max(0, (target - a.time) / span));
        const head = [
          a.globe[0] + (b.globe[0] - a.globe[0]) * t,
          a.globe[1] + (b.globe[1] - a.globe[1]) * t,
          a.globe[2] + (b.globe[2] - a.globe[2]) * t
        ];
        const headFlat = [
          a.flat[0] + (b.flat[0] - a.flat[0]) * t,
          a.flat[1] + (b.flat[1] - a.flat[1]) * t,
          a.flat[2] + (b.flat[2] - a.flat[2]) * t
        ];
        const last = points[points.length - 1];
        samples.push({
          name: storm.name,
          basin: storm.basin,
          progress: Number(
            ((points.indexOf(a) + t) / Math.max(1, points.length - 1)).toFixed(3)
          ),
          head,
          headFlat,
          tail: last.globe,
          tailFlat: last.flat,
          wind: a.wind + (b.wind - a.wind) * t
        });
      }
      samples.sort((left, right) => right.progress - left.progress);
      return samples;
    },
    // 风圈探针：当前播放头附近生效的那几层风圈（实例下标、时刻、四象限半径、权重）
    probeRadii(position = trackUniforms.uNow.value) {
      const now = clamp01(position);
      const steps = [];
      for (let index = 0; index < radiiCount; index += 1) {
        const time = radiiAttributes.aRadiiTime.array[index];
        const span = radiiAttributes.aRadiiSpan.array[index];
        const weight = 1 - smoothstep01(Math.abs(now - time) / Math.max(span, 1e-4));
        if (weight <= 0.01) continue;
        const read = (attribute) => Array.from(attribute.array.slice(index * 4, index * 4 + 4));
        steps.push({
          index,
          time,
          weight: Number(weight.toFixed(3)),
          r34: read(radiiAttributes.aR34),
          r50: read(radiiAttributes.aR50),
          r64: read(radiiAttributes.aR64),
          center: Array.from(radiiAttributes.aRadiiCenter.array.slice(index * 3, index * 3 + 3)).map(
            (value) => Number(value.toFixed(4))
          )
        });
      }
      return {
        instances: radiiCount,
        visible: Boolean(radiiMeshes[0].visible),
        opacity: radiiMaterials[0].uniforms.uOpacity.value,
        radiusScale: radiiMaterials[0].uniforms.uRadiusScale.value,
        morph: radiiMaterials[0].uniforms.uMorph.value,
        timeAxis: radiiMaterials[0].uniforms.uTimeAxis.value,
        thresholds: RADII_SETS.map((set) => set.threshold),
        active: steps
      };
    }
  });

  const dispose = () => {
    trackGeometry.dispose();
    markerGeometry.dispose();
    forecastGeometry.dispose();
    radiiGeometry.dispose();
    trackMaterial.dispose();
    markerMaterial.dispose();
    forecastLineMaterial.dispose();
    forecastConeMaterial.dispose();
    for (const material of radiiMaterials) material.dispose();
    group.clear();
  };

  return {
    group,
    trackMesh,
    markerMesh,
    forecastLineMesh,
    forecastConeMesh,
    radiiMeshes,
    setData,
    setFocus,
    apply,
    update,
    getInfo,
    dispose
  };
}

export const TYPHOON_WIND_WEAK = WEAK_WIND;
export const TYPHOON_WIND_STRONG = STRONG_WIND;
