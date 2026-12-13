import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

// 全球地震图层：USGS 清单（`scripts/fetch-earthquakes.mjs` 生成 data/earthquakes.json）
// 用一批**贴着地表的**光点画出来——中心亮核 + 外圈锐利描边环 + 持续扩散的波圈，
// 半径按震级、颜色按震源深度渐变，最近 24 小时的事件额外带一层快脉冲。
// 2026-10-26（用户要求「地震点平行于地球表面」）：四边形不再正对摄像机，而是铺在站点切平面上
// （球体模式沿径向法线、平面模式朝 +Z，形变过程插值），所以光点像贴在地球表面的一枚枚圆片，
// 球面边缘的点会被透视压扁。尺寸仍是世界单位，不随缩放进退。
// 2026-10-26（用户「每个点加个外圈描边环，边缘锐利，等级越大半径越大」）：片元里加了一条
// 贴边描边环（局部半径 1.0 = quad 边界），带宽取「半径 12% / 2.2 像素」的较大值（像素尺度来自
// fwidth），内缘半像素抗锯齿、外缘由 quad 边界裁齐，所以两头都是硬边；因为环半径就是 aScale，
// 震级越大描边环越大。
// 2026-10-26（用户给出 `Group 1.svg` 作为地震点位）：形状改成 SVG 的比例——
// 46×46 的 viewBox 里是「r=8 的实心白圆 + r=22、stroke-width=2 的细白环」，
// 归一化到 quad（局部半径 1.0 = 外径）就是 **实心圆半径 0.348 + 环带 0.913→1.0（带宽 0.087）**，
// 两者之间留空，只让扩散波圈从实心圆外缘走到环内侧。描边环带宽再兜一个 ~1.1 像素下限
// （震级小的点只有 3～4 px，0.087 的环会细到看不见），上限 0.42。
// 2026-10-26（用户「地震也加上时间轴，根据时间轴播放地震演进」）：加时间轴——
// 每个实例多带一个 `aTime`（0..1，相对数据总跨度的归一化时刻），片元里拿 `uNow`（播放头）比：
//   ① `aTime > uNow` 的还没发生，直接 discard（缓冲不重建，拖进度条只改一个 uniform）；
//   ② 刚出生的一瞬间有「出生闪光 + 一圈冲击波」——`birth = exp(-since / uBirthWindow)`，
//      冲击环半径随 `since` 从 0.12 扩到 1.07、同时淡出，播到哪儿都能看见「又震了一下」；
//   ③ 「新震高亮」用 `fresh = exp(-since / uFreshWindow)`（面板按小时调）替代原来写死的「最近 24h」，
//      所以越新的地震波圈越快越亮，越久越暗（原来的 aFresh / aAge 在静态模式下照旧）。
// 时间轴打开时**忽略「最多显示」截断**（否则播放头在 30 天前时缓冲里只有最新 600 条，前面一片空），
// 和台风那套「时间轴打开就不按 maxStorms 截断」是同一个道理。
// 要点：所有实例属性一次性灌进 InstancedBufferGeometry，每帧只改 uTime / uMorph 两个 uniform，
// 所以 2000 条地震也只有 1 次 draw call、0 次 CPU 循环；球体 / 平面两套位置都写进缓冲，
// 形变过程由顶点着色器插值，展开平面时自动落到平面坐标上。

const DEG2RAD = Math.PI / 180;
const FLAT_SEAM_LON = -18.5;
const QUAKE_RADIUS = 1.0032;
const QUAKE_FLAT_Z = 0.008;
// 时间轴：出生闪光持续多久（小时）。播放速度 2 天/秒时，12 小时≈0.25 秒，刚好是一次「闪一下」。
const TIME_BIRTH_HOURS = 12;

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

function createQuadGeometry() {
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

// 震源深度 → 0..1（对数刻度：0km、70km 浅源边界、300km 中深源边界、700km 最深）
function depthToUnit(depthKm) {
  const depth = Math.max(0, Number(depthKm) || 0);
  const normalized = Math.log1p(depth) / Math.log1p(700);
  return Math.min(1, Math.max(0, normalized));
}

// 震级 → 世界单位半径（地球半径 = 1）：M2.5 约 0.004，M7.7 约 0.033
function magnitudeToScale(magnitude) {
  const mag = Number(magnitude) || 0;
  const growth = Math.pow(Math.max(0, mag - 2), 1.5);
  return 0.0032 + growth * 0.0021;
}

function createMaterial() {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uSpeed: { value: 0.55 },
      uOpacity: { value: 0.85 },
      uGlow: { value: 1 },
      uMorph: { value: 0 },
      uVisible: { value: 1 },
      uPointScale: { value: 1 },
      // 时间轴：uTimeAxis 0/1 开关、uNow 播放头（0..1，相对数据总跨度）、
      // uFreshWindow / uBirthWindow 也是「归一化时间」（小时数 / 总跨度小时数）
      uTimeAxis: { value: 0 },
      uNow: { value: 1 },
      uFreshWindow: { value: 24 / (30 * 24) },
      uBirthWindow: { value: TIME_BIRTH_HOURS / (30 * 24) },
      // 拖尾窗口（归一化天数）：0 = 保留播放头之前的全部地震
      uTailWindow: { value: 0 },
      uColorShallow: { value: new THREE.Color('#ff7b87') },
      uColorMid: { value: new THREE.Color('#ffb36b') },
      uColorDeep: { value: new THREE.Color('#8ec7ff') }
    },
    vertexShader: /* glsl */ `
      uniform float uMorph;
      uniform float uPointScale;
      attribute vec3 aOrigin;
      attribute vec3 aFlatOrigin;
      attribute float aScale;
      attribute float aPhase;
      attribute float aDepth;
      attribute float aFresh;
      attribute float aAge;
      attribute float aTime;
      varying vec2 vQuad;
      varying float vPhase;
      varying float vDepth;
      varying float vFresh;
      varying float vAge;
      varying float vTime;
      void main() {
        vec3 worldPosition = mix(aOrigin, aFlatOrigin, uMorph);
        // 光点铺在「地表切平面」上，不再正对摄像机：球体模式用站点法线（径向）建坐标系，
        // 平面模式法线朝 +Z，形变过程两者插值，所以展开平面时仍然是平贴在地图上。
        vec3 normal = normalize(mix(normalize(aOrigin), vec3(0.0, 0.0, 1.0), uMorph));
        // 与法线不平行的参考向量（极区法线 ≈ ±Y，那里换用 +X，避免叉积退化）。
        vec3 reference = abs(normal.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
        vec3 tangentX = normalize(cross(reference, normal));
        vec3 tangentY = cross(normal, tangentX);
        vec3 offset = (tangentX * position.x + tangentY * position.y) * aScale * uPointScale;
        vec4 viewPosition = modelViewMatrix * vec4(worldPosition + offset, 1.0);
        gl_Position = projectionMatrix * viewPosition;
        vQuad = position.xy;
        vPhase = aPhase;
        vDepth = aDepth;
        vFresh = aFresh;
        vAge = aAge;
        vTime = aTime;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uSpeed;
      uniform float uOpacity;
      uniform float uGlow;
      uniform float uVisible;
      uniform float uTimeAxis;
      uniform float uNow;
      uniform float uFreshWindow;
      uniform float uBirthWindow;
      uniform float uTailWindow;
      uniform vec3 uColorShallow;
      uniform vec3 uColorMid;
      uniform vec3 uColorDeep;
      varying vec2 vQuad;
      varying float vPhase;
      varying float vDepth;
      varying float vFresh;
      varying float vAge;
      varying float vTime;

      void main() {
        float radius = length(vQuad);
        if (radius > 1.0) discard;

        // 深度配色：浅源暖红 → 中源橙 → 深源冷蓝
        vec3 tint = mix(uColorShallow, uColorMid, smoothstep(0.08, 0.42, vDepth));
        tint = mix(tint, uColorDeep, smoothstep(0.44, 1.0, vDepth));

        // 「局部半径 / 像素」：给硬边留半像素抗锯齿，并保证细环不会在小点上整圈糊掉
        float px = max(fwidth(radius), 1e-4);

        // 中心实心圆点：对齐 SVG 里 r=8 的实心白圆（8/23 = 外径的 0.348），硬边 + 半像素 AA
        float coreEdge = 1.0 - smoothstep(0.348 - 0.7 * px, 0.348 + 0.7 * px, radius);

        // 外圈细描边环：SVG 里 r=22、stroke-width=2（带宽占外径 4.3% → 归一化 0.087），
        // 也就是从 0.913 起、到 quad 边界 1.0 收齐；下限再兜 ~1.1 像素，上限 0.42 防糊死。
        float band = clamp(max(0.087, 1.10 * px), 0.087, 0.42);
        float inner = 1.0 - band;
        float rim = smoothstep(inner - 0.5 * px, inner + 0.5 * px, radius);

        // ---- 时间轴（关掉时 axisOn = 0，下面全部退化成 0，和静态版完全一致）----
        float axisOn = step(0.5, uTimeAxis);
        float since = uNow - vTime;                  // 归一化时间：播放头 - 这次地震的时刻
        if (axisOn > 0.5 && since < 0.0) discard;    // 还没发生的地震不画
        // 拖尾窗口：只保留「播放头之前 N 天」内的地震（uTailWindow = 0 表示全都留着）。
        // 地震是瞬时事件，严格只画「此刻」那一帧几乎是空的，所以留一段拖尾看余震序列。
        float tailOn = step(1.0e-6, uTailWindow) * axisOn;
        if (tailOn > 0.5 && since > uTailWindow) discard;
        // 窗口边缘不要硬切一刀，最后 25% 的拖尾长度里渐隐
        float tailFade = mix(
          1.0,
          1.0 - smoothstep(uTailWindow * 0.75, max(uTailWindow, 1.0e-4), since),
          tailOn
        );
        float sinceSafe = clamp(since, 0.0, 1.0e6);
        // 出生闪光：1 → 0，出生后的这一小段里点更亮、更大一圈
        float birth = exp(-sinceSafe / max(uBirthWindow, 1.0e-4)) * axisOn;
        // 新震高亮：越新越亮，波圈越快；替代原来写死的「最近 24 小时」
        float fresh = exp(-sinceSafe / max(uFreshWindow, 1.0e-4));
        float freshMix = mix(vFresh, fresh, axisOn);
        float ageMix = mix(vAge, clamp(since, 0.0, 1.0), axisOn);
        // 出生冲击波：一圈从圆心炸出去，越往外越淡，不与常态波圈混在一起
        float birthPhase = clamp(sinceSafe / max(uBirthWindow * 3.0, 1.0e-4), 0.0, 1.0) * axisOn;
        float birthRing =
          exp(-pow((radius - (0.12 + 0.95 * birthPhase)) / (0.09 + 0.10 * birthPhase), 2.0)) *
          (1.0 - birthPhase) * birth;

        // 波圈：按相位从实心圆外缘持续外扩到描边环内侧，越往外越淡
        float pulse = fract(uTime * uSpeed + vPhase);
        float ringRadius = 0.40 + pulse * 0.50;
        float ringWidth = 0.07 + pulse * 0.08;
        float wave = exp(-pow((radius - ringRadius) / ringWidth, 2.0)) * (1.0 - pulse);
        wave *= 0.45 + 1.05 * freshMix;

        // 轻微外发光，仍由面板「光晕强度」控制（SVG 本身没有发光，所以权重压得很低）
        float halo = exp(-pow(radius / 0.72, 2.0)) * 0.10 * uGlow;

        float alpha =
          (coreEdge * (1.15 + 1.30 * birth) +
            rim * (1.0 + 0.55 * birth) +
            wave * 0.75 +
            birthRing * 0.90 +
            halo) *
          uOpacity * uVisible;
        alpha *= 1.0 - 0.45 * ageMix;
        alpha *= tailFade;
        // 只留 1 像素抗锯齿，外缘由 quad 边界裁齐（硬边，不是渐隐）
        alpha *= 1.0 - smoothstep(1.0 - px, 1.0, radius);
        if (alpha < 0.004) discard;

        vec3 color = mix(
          tint,
          vec3(1.0),
          coreEdge * 0.10 + rim * 0.18 + wave * 0.20 + birthRing * 0.35 + birth * 0.30
        );
        gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
      }
    `
  });
  // 着色器改过就要换 cache key，否则浏览器会复用上一次编译的程序（本项目的老坑）。
  material.customProgramCacheKey = () => 'earthquake-time-axis-1';
  return material;
}

export function createEarthquakeLayer({
  globeLonOffset = 0,
  morphUniform = null,
  bloomLayer = 0
} = {}) {
  const group = new THREE.Group();
  group.name = 'global-earthquake-layer';
  group.visible = false;

  const material = createMaterial();
  const mesh = new THREE.Mesh(createQuadGeometry(), material);
  mesh.name = 'global-earthquake-points';
  mesh.frustumCulled = false;
  mesh.renderOrder = 5.05;
  mesh.layers.enable(0);
  if (bloomLayer > 0) mesh.layers.enable(bloomLayer);
  group.add(mesh);

  let quakes = [];
  let meta = null;
  let shownCount = 0;
  let lastSettings = null;
  // 播放头独立存一份：时间轴播放时每帧只改这个值 + 一个 uniform，不走 apply（不重建缓冲）
  let playhead = 1;
  let freshestTime = 0;
  let oldestTime = 0;
  // 实例时刻（毫秒，升序）——时间轴播放时用它二分出「播放头之前发生了多少条」
  let instanceTimes = new Float64Array(0);

  const disposeGeometry = () => {
    const geometry = mesh.geometry;
    if (geometry && geometry !== null) geometry.dispose();
  };

  const rebuild = (visibleQuakes) => {
    const count = visibleQuakes.length;
    const geometry = createQuadGeometry();
    if (count > 0) {
      const origins = new Float32Array(count * 3);
      const flatOrigins = new Float32Array(count * 3);
      const scales = new Float32Array(count);
      const phases = new Float32Array(count);
      const depths = new Float32Array(count);
      const fresh = new Float32Array(count);
      const ages = new Float32Array(count);
      const times = new Float32Array(count);
      const span = Math.max(1, freshestTime - oldestTime);

      for (let index = 0; index < count; index += 1) {
        const quake = visibleQuakes[index];
        const unit = lonLatToUnit(quake.lon, quake.lat, globeLonOffset);
        origins[index * 3] = unit.x * QUAKE_RADIUS;
        origins[index * 3 + 1] = unit.y * QUAKE_RADIUS;
        origins[index * 3 + 2] = unit.z * QUAKE_RADIUS;
        flatOrigins[index * 3] = flatX(quake.lon);
        flatOrigins[index * 3 + 1] = latToFlatY(quake.lat);
        flatOrigins[index * 3 + 2] = QUAKE_FLAT_Z;
        scales[index] = magnitudeToScale(quake.mag);
        // 相位用位置散列，避免所有点同步扩散成同心圆
        phases[index] = ((quake.lon * 0.37 + quake.lat * 0.61) % 1 + 1) % 1;
        depths[index] = depthToUnit(quake.depth);
        fresh[index] = quake.time >= freshestTime - 86400000 ? 1 : 0;
        ages[index] = Math.min(1, Math.max(0, (freshestTime - quake.time) / span));
        // 时间轴用：这次地震在数据总跨度里的归一化时刻（0 = 最早，1 = 最新）
        times[index] = Math.min(1, Math.max(0, (quake.time - oldestTime) / span));
      }

      // 时刻表按毫秒升序排好，播放时二分统计「已发生条数」，不碰实例缓冲
      const sortedTimes = new Float64Array(count);
      for (let index = 0; index < count; index += 1) {
        sortedTimes[index] = visibleQuakes[index].time;
      }
      sortedTimes.sort();
      instanceTimes = sortedTimes;

      geometry.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(origins, 3));
      geometry.setAttribute(
        'aFlatOrigin',
        new THREE.InstancedBufferAttribute(flatOrigins, 3)
      );
      geometry.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 1));
      geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
      geometry.setAttribute('aDepth', new THREE.InstancedBufferAttribute(depths, 1));
      geometry.setAttribute('aFresh', new THREE.InstancedBufferAttribute(fresh, 1));
      geometry.setAttribute('aAge', new THREE.InstancedBufferAttribute(ages, 1));
      geometry.setAttribute('aTime', new THREE.InstancedBufferAttribute(times, 1));
      geometry.instanceCount = count;
    } else {
      geometry.instanceCount = 0;
      instanceTimes = new Float64Array(0);
    }
    disposeGeometry();
    mesh.geometry = geometry;
    shownCount = count;
  };

  // 数据：USGS 紧凑数组 [[lon, lat, depthKm, mag, timeMs], …]
  const setData = (payload) => {
    if (!payload || !Array.isArray(payload.quakes)) {
      throw new Error('地震数据格式无效');
    }
    quakes = payload.quakes
      .map((item) => ({
        lon: Number(item[0]),
        lat: Number(item[1]),
        depth: Number(item[2]) || 0,
        mag: Number(item[3]) || 0,
        time: Number(item[4]) || 0
      }))
      .filter(
        (quake) =>
          Number.isFinite(quake.lon) &&
          Number.isFinite(quake.lat) &&
          Math.abs(quake.lat) <= 90
      );
    meta = {
      source: payload.source || 'USGS',
      feed: payload.feed || '',
      generatedAt: payload.generatedAt || '',
      total: quakes.length
    };
    freshestTime = quakes.reduce((latest, quake) => Math.max(latest, quake.time), 0);
    oldestTime = quakes.reduce(
      (earliest, quake) => Math.min(earliest, quake.time),
      Number.POSITIVE_INFINITY
    );
    if (!Number.isFinite(oldestTime)) oldestTime = freshestTime;
    if (lastSettings) apply(lastSettings);
    return getInfo();
  };

  const apply = (settings = {}) => {
    lastSettings = { ...settings };
    const visible = settings.visible !== false;
    const minMagnitude = Number.isFinite(settings.minMagnitude)
      ? settings.minMagnitude
      : 4;
    const maxCount = Number.isFinite(settings.maxCount) ? settings.maxCount : 600;
    const pointSize = Number.isFinite(settings.pointSize) ? settings.pointSize : 1;
    const morph = Number.isFinite(settings.morph)
      ? settings.morph
      : clamp01(morphUniform?.value);
    // 时间轴：打开时按播放头裁剪（着色器里做），并且**不再按 maxCount 截断**——
    // 否则播放头停在 30 天前时缓冲里只剩最新那 600 条，前面一大段时间一片空白。
    const timeAxis = settings.timeAxis === true;
    const now = clamp01(settings.now);
    const freshHours = clampRange(settings.freshHours, 1, 240, 24);
    const tailDays = clampRange(settings.tailDays, 0, 60, 0);
    playhead = now;

    const byMagnitude = quakes
      .filter((quake) => quake.mag >= minMagnitude)
      .sort((a, b) => b.time - a.time);
    const filtered = timeAxis
      ? byMagnitude
      : byMagnitude.slice(0, Math.max(1, Math.round(maxCount)));

    rebuild(filtered);

    const spanMs = Math.max(1, freshestTime - oldestTime);
    material.uniforms.uTimeAxis.value = timeAxis ? 1 : 0;
    material.uniforms.uNow.value = now;
    // 小时数换算成「相对总跨度的归一化时长」，和 aTime / uNow 同一个量纲
    material.uniforms.uFreshWindow.value = Math.max(
      1e-4,
      (freshHours * 3600000) / spanMs
    );
    material.uniforms.uBirthWindow.value = Math.max(
      1e-4,
      (TIME_BIRTH_HOURS * 3600000) / spanMs
    );
    // 拖尾窗口：0 表示不做时间裁剪（静态观感），>0 时只留播放头之前 tailDays 天内的地震
    material.uniforms.uTailWindow.value =
      tailDays > 0 ? Math.max(1e-4, (tailDays * 86400000) / spanMs) : 0;

    material.uniforms.uOpacity.value = Number.isFinite(settings.opacity)
      ? Math.min(1, Math.max(0, settings.opacity))
      : 0.85;
    material.uniforms.uSpeed.value = Number.isFinite(settings.pulseSpeed)
      ? Math.max(0.02, settings.pulseSpeed)
      : 0.55;
    material.uniforms.uGlow.value = Number.isFinite(settings.glow)
      ? Math.max(0, settings.glow)
      : 1;
    material.uniforms.uVisible.value = visible ? 1 : 0;
    material.uniforms.uMorph.value = morph;
    material.uniforms.uColorShallow.value.set(settings.colorShallow || '#ff7b87');
    material.uniforms.uColorMid.value.set(settings.colorMid || '#ffb36b');
    material.uniforms.uColorDeep.value.set(settings.colorDeep || '#8ec7ff');
    material.uniforms.uPointScale.value = Math.max(0.2, pointSize);

    group.visible = visible && filtered.length > 0;
    return getInfo();
  };

  const update = ({ time, morph, now, timeAxis, freshHours, tailDays } = {}) => {
    if (Number.isFinite(time)) material.uniforms.uTime.value = time;
    if (Number.isFinite(morph)) material.uniforms.uMorph.value = morph;
    else if (morphUniform) material.uniforms.uMorph.value = clamp01(morphUniform.value);
    // 播放头：只改一个 uniform，拖进度条不会重建 2000 个实例
    if (Number.isFinite(now)) {
      playhead = clamp01(now);
      material.uniforms.uNow.value = playhead;
    }
    if (typeof timeAxis === 'boolean') {
      material.uniforms.uTimeAxis.value = timeAxis ? 1 : 0;
    }
    // 「新震高亮」窗口同理，只是一个 uniform
    if (Number.isFinite(freshHours)) {
      const value = clampRange(freshHours, 1, 240, 24);
      const spanMs = Math.max(1, freshestTime - oldestTime);
      material.uniforms.uFreshWindow.value = Math.max(
        1e-4,
        (value * 3600000) / spanMs
      );
      if (lastSettings) lastSettings.freshHours = value;
    }
    // 「拖尾天数」同理：0 = 不裁剪
    if (Number.isFinite(tailDays)) {
      const value = clampRange(tailDays, 0, 60, 0);
      const spanMs = Math.max(1, freshestTime - oldestTime);
      material.uniforms.uTailWindow.value =
        value > 0 ? Math.max(1e-4, (value * 86400000) / spanMs) : 0;
      if (lastSettings) lastSettings.tailDays = value;
    }
  };

  // 有多少条地震发生在 nowMs 之前（含）—— 实例时刻表已升序，二分即可，O(log n)
  const countUpTo = (nowMs) => {
    const total = instanceTimes.length;
    if (!total) return 0;
    let low = 0;
    let high = total;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (instanceTimes[mid] <= nowMs) low = mid + 1;
      else high = mid;
    }
    return low;
  };

  // 拖尾窗口内（nowMs - tailMs, nowMs] 有多少条
  const countInWindow = (nowMs, tailMs) => {
    const upper = countUpTo(nowMs);
    if (!(tailMs > 0)) return upper;
    return upper - countUpTo(nowMs - tailMs);
  };

  const timeSnapshot = (position) => {
    const spanMs = Math.max(1, freshestTime - oldestTime);
    const value = clamp01(position);
    const nowMs = oldestTime + spanMs * value;
    return {
      axis: lastSettings?.timeAxis === true,
      playing: lastSettings?.timePlaying === true,
      position: Number(value.toFixed(6)),
      nowMs: Math.round(nowMs),
      nowIso: new Date(nowMs).toISOString(),
      oldestMs: Math.round(oldestTime),
      freshestMs: Math.round(freshestTime),
      spanDays: Number((spanMs / 86400000).toFixed(3)),
      freshHours: clampRange(lastSettings?.freshHours, 1, 240, 24),
      birthHours: TIME_BIRTH_HOURS,
      // 拖尾窗口（天）：0 = 播放头之前的全部地震都留着
      tailDays: clampRange(lastSettings?.tailDays, 0, 60, 0),
      // 窗口内条数（画面上真正能看到的）与累计发生条数
      alive: countInWindow(
        nowMs,
        clampRange(lastSettings?.tailDays, 0, 60, 0) * 86400000
      ),
      occurred: countUpTo(nowMs),
      shown: shownCount,
      total: quakes.length
    };
  };

  const getInfo = () => ({
    visible: Boolean(group.visible),
    total: quakes.length,
    shown: shownCount,
    minMagnitude: lastSettings?.minMagnitude ?? 4,
    maxCount: lastSettings?.maxCount ?? 600,
    freshest: freshestTime ? new Date(freshestTime).toISOString() : null,
    oldest: oldestTime ? new Date(oldestTime).toISOString() : null,
    meta,
    // 时间轴状态：播放头、对应 UTC 时刻、已发生条数（静态模式下 position 恒为 1）
    time: timeSnapshot(playhead),
    probeTime(position) {
      return timeSnapshot(position);
    },
    style: {
      opacity: material.uniforms.uOpacity.value,
      pulseSpeed: material.uniforms.uSpeed.value,
      glow: material.uniforms.uGlow.value,
      morph: material.uniforms.uMorph.value,
      // 时间轴 uniform（归一化）：播放头 / 拖尾窗口 / 新震高亮 / 出生闪光
      timeUniforms: {
        axis: material.uniforms.uTimeAxis.value,
        now: material.uniforms.uNow.value,
        tailWindow: material.uniforms.uTailWindow.value,
        freshWindow: material.uniforms.uFreshWindow.value,
        birthWindow: material.uniforms.uBirthWindow.value
      },
      // 2026-10-26：四边形铺在切平面上（与地表平行），不再是正对摄像机的 billboard。
      orientation: 'surface-tangent',
      // 2026-10-26：点位形状按用户给的 Group 1.svg —— 中心实心圆 + 贴边细描边环。
      marker: {
        source: 'Group 1.svg',
        viewBox: 46,
        coreRadius: 0.348,
        ringInner: 0.913,
        ringOuter: 1,
        ringBandRatio: 0.087,
        ringMinBandPx: 1.1,
        ringMaxBand: 0.42
      },
      // 波圈外扩区间（从实心圆外缘到描边环内侧，不越过边界）。
      pulseRingRange: [0.40, 0.90],
      colors: [
        `#${material.uniforms.uColorShallow.value.getHexString()}`,
        `#${material.uniforms.uColorMid.value.getHexString()}`,
        `#${material.uniforms.uColorDeep.value.getHexString()}`
      ]
    }
  });

  const dispose = () => {
    disposeGeometry();
    material.dispose();
  };

  return { group, mesh, setData, apply, update, getInfo, dispose };
}

function clamp01(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(1, Math.max(0, number));
}

function clampRange(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}
