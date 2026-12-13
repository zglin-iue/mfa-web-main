// 全球电厂图层：WRI Global Power Plant Database（CC BY 4.0）的点位可视化。
// 数据量 3 万 +，全部塞进一个 Points 几何（1 次 draw call）：
// 颜色按燃料类型烘进顶点色，点大小按装机容量开方缩放，筛选（最低容量 / 燃料类型）
// 只改 uniform + 顶点里判废，不重建缓冲——拖滑块不掉帧。
import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

const DEG2RAD = Math.PI / 180;
const DEFAULT_SEAM_LON = -18.5;
const SURFACE_RADIUS = 1.0041;
const FLAT_Z = 0.0042;

// 与数据文件 data/power-plants.json 的 fuels 顺序一一对应（main.js 的图例也用这份）。
export const POWER_FUEL_PALETTE = Object.freeze([
  { key: 'coal', label: '煤电', color: '#8892a6' },
  { key: 'gas', label: '天然气', color: '#f0a24b' },
  { key: 'hydro', label: '水电', color: '#3fa7ff' },
  { key: 'solar', label: '光伏', color: '#ffd166' },
  { key: 'wind', label: '风电', color: '#5fe3b0' },
  { key: 'nuclear', label: '核电', color: '#c084fc' },
  { key: 'oil', label: '油电', color: '#ff6b6b' },
  { key: 'biomass', label: '生物质', color: '#a3e635' },
  { key: 'geothermal', label: '地热', color: '#ff8fab' },
  { key: 'other', label: '其他', color: '#94a3b8' }
]);

const FUEL_COUNT = POWER_FUEL_PALETTE.length;

function lonLatToVec3(lon, lat, radius, globeLonOffset = 0) {
  const phi = (90 - lat) * DEG2RAD;
  const theta = (lon + globeLonOffset) * DEG2RAD;
  return new THREE.Vector3(
    radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    -radius * Math.sin(phi) * Math.sin(theta)
  );
}

function lonToFlatX(lon, seamLon) {
  const relative = (((lon - seamLon) % 360) + 360) % 360;
  return relative / 180 - 1;
}

export function createPowerPlantLayer({
  globeLonOffset = 0,
  seamLon = DEFAULT_SEAM_LON,
  morphUniform,
  splitUniform,
  lightingUniforms
}) {
  const group = new THREE.Group();
  group.name = 'power-plant-layer';

  const fuelColors = POWER_FUEL_PALETTE.map((item) => new THREE.Color(item.color));
  // 燃料开关用 10 位位掩码（1023 = 全开）传给着色器，而不是 uniform 数组：
  // 数组下标在顶点着色器里要循环展开，一个 float 位掩码更省、也不依赖驱动的数组实现。
  let fuelMask = (1 << FUEL_COUNT) - 1;
  let lastFuelVisible = new Array(FUEL_COUNT).fill(true);
  const uniforms = {
    uMorph: morphUniform,
    uSplit: splitUniform,
    uOpacity: { value: 0.85 },
    uSize: { value: 2.2 },
    uGlow: { value: 1.1 },
    uDpr: { value: Math.min(2, window.devicePixelRatio || 1) },
    uMinCapacity: { value: 1 },
    uFuelMask: { value: fuelMask },
    uCountrySunDirection: lightingUniforms?.uCountrySunDirection || {
      value: new THREE.Vector3(1, 0, 0)
    },
    uCountryLightStrength: lightingUniforms?.uCountryLightStrength || { value: 1 },
    uCountryLightAmbient: lightingUniforms?.uCountryLightAmbient || { value: 0.1 }
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute vec3 aFlatPosition;
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aFuel;
      attribute float aCapacity;
      uniform float uMorph;
      uniform float uSplit;
      uniform float uSize;
      uniform float uDpr;
      uniform float uMinCapacity;
      uniform float uFuelMask;
      uniform vec3 uCountrySunDirection;
      uniform float uCountryLightStrength;
      uniform float uCountryLightAmbient;
      varying vec3 vColor;
      varying float vNight;

      void main() {
        // 燃料 / 容量筛选：不满足的把点压到裁剪空间外（不写 return —— 顶点着色器里的
        // 提前 return 在 ANGLE/SwiftShader 上会整支失效，实测所有点都不画）。
        float fuelIndex = floor(aFuel + 0.5);
        float fuelVisible = mod(floor(uFuelMask / exp2(fuelIndex)), 2.0);
        float capacityVisible = step(uMinCapacity - 0.0001, aCapacity);
        float visible = step(0.5, fuelVisible * capacityVisible);

        vec3 flatPosition = aFlatPosition;
        flatPosition.x += sign(flatPosition.x) * uSplit * sin(3.141592653589793 * uMorph);
        vec3 morphed = mix(position, flatPosition, uMorph);
        vec4 mvPosition = modelViewMatrix * vec4(morphed, 1.0);
        vec4 clipPosition = projectionMatrix * mvPosition;
        gl_Position = mix(vec4(2.0, 2.0, 2.0, 1.0), clipPosition, visible);
        // 屏幕像素恒定大小（和「世界城市」「机场」那几层一致）。早先按 1/z 衰减，
        // 但相机到球心实测 8.4 个世界单位（不是注释里假设的 2.8），2.2 px 被缩到 0.73 px，
        // 加色混合后直接被量化掉，整层「画了但看不见」。
        float sizePx = max(1.5, uSize * aSize * uDpr);
        gl_PointSize = sizePx * visible;

        vec3 normal = normalize(mix(normalize(position), vec3(0.0, 0.0, 1.0), uMorph));
        float dotNL = dot(normal, normalize(uCountrySunDirection));
        float shaded = mix(uCountryLightAmbient, 1.0, pow(max(dotNL, 0.0), 0.72));
        float lightFactor = mix(0.94, shaded, uCountryLightStrength);
        lightFactor = mix(lightFactor, 1.0, smoothstep(0.35, 0.65, uMorph));
        vNight = mix(0.42, 1.0, lightFactor);
        vColor = aColor;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uGlow;
      varying vec3 vColor;
      varying float vNight;

      void main() {
        vec2 point = gl_PointCoord * 2.0 - 1.0;
        float distanceToCenter = length(point);
        if (distanceToCenter > 1.0) discard;
        float core = 1.0 - smoothstep(0.16, 0.52, distanceToCenter);
        float halo = 1.0 - smoothstep(0.16, 1.0, distanceToCenter);
        float alpha = (core * 0.92 + halo * halo * uGlow * 0.62) * uOpacity * vNight;
        if (alpha <= 0.003) discard;
        vec3 color = mix(vColor, vec3(1.0), core * 0.42);
        gl_FragColor = vec4(color, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    side: THREE.DoubleSide
  });

  const geometry = new THREE.BufferGeometry();
  const mesh = new THREE.Points(geometry, material);
  mesh.name = 'power-plants';
  mesh.renderOrder = 5.4;
  mesh.frustumCulled = false;
  mesh.visible = false;
  group.add(mesh);

  let plants = [];
  let meta = null;
  let stats = emptyStats();

  function emptyStats() {
    return {
      total: 0,
      capacityGW: 0,
      shown: 0,
      shownCapacityGW: 0,
      byFuel: new Array(FUEL_COUNT).fill(0),
      capacityByFuel: new Array(FUEL_COUNT).fill(0)
    };
  }

  // 每座电厂相对「参考容量」的比例，容量用开方压缩：1000MW 的煤电不会把 20MW 的
  // 小水电彻底盖掉，但大厂仍然明显更大。
  const REFERENCE_CAPACITY = 1200;
  function sizeRatio(capacityMW) {
    const ratio = THREE.MathUtils.clamp(capacityMW / REFERENCE_CAPACITY, 0, 1);
    return 0.34 + 0.66 * Math.sqrt(ratio);
  }

  function buildGeometry(list, fuelIndex) {
    // 每次造一份新 geometry 再挂到 mesh 上（旧的那份 dispose）：属性是数据到了才建的，
    // 换对象比往同一个 BufferGeometry 上反复 setAttribute 更保险，反正只加载一次。
    const next = new THREE.BufferGeometry();
    const count = list.length;
    const positions = new Float32Array(count * 3);
    const flatPositions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const fuels = new Float32Array(count);
    const capacities = new Float32Array(count);
    const vector = new THREE.Vector3();

    for (let index = 0; index < count; index += 1) {
      const [lon, lat, capacityMW, fuel] = list[index];
      const fuelIdx = Number.isFinite(fuel) ? fuel : fuelIndex(index);
      lonLatToVec3(lon, lat, SURFACE_RADIUS, globeLonOffset).toArray(positions, index * 3);
      flatPositions[index * 3] = lonToFlatX(lon, seamLon);
      flatPositions[index * 3 + 1] = latToFlatY(lat);
      flatPositions[index * 3 + 2] = FLAT_Z;
      const color = fuelColors[fuelIdx] || fuelColors[FUEL_COUNT - 1];
      colors[index * 3] = color.r;
      colors[index * 3 + 1] = color.g;
      colors[index * 3 + 2] = color.b;
      sizes[index] = sizeRatio(capacityMW);
      fuels[index] = fuelIdx;
      capacities[index] = capacityMW;
    }
    vector.set(0, 0, 0);

    next.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    next.setAttribute('aFlatPosition', new THREE.BufferAttribute(flatPositions, 3));
    next.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    next.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    next.setAttribute('aFuel', new THREE.BufferAttribute(fuels, 1));
    next.setAttribute('aCapacity', new THREE.BufferAttribute(capacities, 1));
    next.computeBoundingSphere();
    return next;
  }

  // 数据结构：[lon, lat, capacityMW, fuelIndex]（见 scripts/build-power-plants.mjs）
  function setData(payload) {
    if (!payload || !Array.isArray(payload.plants)) {
      throw new Error('电厂数据格式无效');
    }
    plants = payload.plants.filter(
      (item) =>
        Array.isArray(item) &&
        item.length >= 4 &&
        Number.isFinite(item[0]) &&
        Number.isFinite(item[1]) &&
        Math.abs(item[1]) <= 90 &&
        Number.isFinite(item[2]) &&
        item[2] > 0
    );
    meta = payload.meta || null;
    stats = emptyStats();
    for (const item of plants) {
      const fuel = Math.round(item[3]);
      const capacity = item[2];
      stats.total += 1;
      stats.capacityGW += capacity;
      if (fuel >= 0 && fuel < FUEL_COUNT) {
        stats.byFuel[fuel] += 1;
        stats.capacityByFuel[fuel] += capacity;
      }
    }
    stats.capacityGW /= 1000;
    const previous = mesh.geometry;
    mesh.geometry = buildGeometry(plants, () => FUEL_COUNT - 1);
    if (previous) previous.dispose();
    recomputeShown();
    return getInfo();
  }

  function fuelVisibleList(settings) {
    const list = settings?.fuelVisible;
    if (!Array.isArray(list) || list.length !== FUEL_COUNT) return new Array(FUEL_COUNT).fill(true);
    return list.map((value) => value !== false);
  }

  function recomputeShown(settings) {
    const minCapacity = Number.isFinite(settings?.minCapacity) ? settings.minCapacity : 0;
    const visible = fuelVisibleList(settings);
    let shown = 0;
    let capacity = 0;
    for (const item of plants) {
      const fuel = Math.round(item[3]);
      if (!visible[fuel]) continue;
      if (item[2] < minCapacity) continue;
      shown += 1;
      capacity += item[2];
    }
    stats.shown = shown;
    stats.shownCapacityGW = capacity / 1000;
    return stats;
  }

  function apply(settings = {}) {
    const minCapacity = Number.isFinite(settings.minCapacity)
      ? Math.max(0, settings.minCapacity)
      : 0;
    const visible = settings.visible !== false;
    const fuelVisible = fuelVisibleList(settings);
    fuelMask = 0;
    for (let index = 0; index < FUEL_COUNT; index += 1) {
      if (fuelVisible[index]) fuelMask |= 1 << index;
    }
    uniforms.uFuelMask.value = fuelMask;
    lastFuelVisible = fuelVisible.slice();
    uniforms.uMinCapacity.value = minCapacity;
    uniforms.uOpacity.value = THREE.MathUtils.clamp(
      Number.isFinite(settings.opacity) ? settings.opacity : 0.85,
      0,
      1
    );
    uniforms.uSize.value = THREE.MathUtils.clamp(
      Number.isFinite(settings.pointSize) ? settings.pointSize : 2.2,
      0.4,
      12
    );
    uniforms.uGlow.value = THREE.MathUtils.clamp(
      Number.isFinite(settings.glow) ? settings.glow : 1.1,
      0,
      4
    );
    uniforms.uDpr.value = Math.min(2, window.devicePixelRatio || 1);
    mesh.visible = visible && plants.length > 0;
    // group 是图层总开关的抓手：main.js 关总开关时会把 group 压成 false，
    // 重新打开时要能自己恢复，否则「关一次总开关就再也不显示」。
    group.visible = mesh.visible;
    recomputeShown({ minCapacity, fuelVisible });
    return getInfo();
  }

  function getInfo() {
    return {
      total: stats.total,
      capacityGW: Number(stats.capacityGW.toFixed(1)),
      shown: stats.shown,
      shownCapacityGW: Number(stats.shownCapacityGW.toFixed(1)),
      byFuel: stats.byFuel.slice(),
      capacityByFuel: stats.capacityByFuel.map((value) => Number((value / 1000).toFixed(1))),
      fuels: POWER_FUEL_PALETTE.map((item, index) => ({
        key: item.key,
        label: item.label,
        color: item.color,
        count: stats.byFuel[index] || 0,
        capacityGW: Number(((stats.capacityByFuel[index] || 0) / 1000).toFixed(1))
      })),
      sample: plants.slice(0, 3),
      meta,
      style: {
        radius: SURFACE_RADIUS,
        flatZ: FLAT_Z,
        referenceCapacityMW: REFERENCE_CAPACITY,
        sizeRange: [sizeRatio(1), sizeRatio(REFERENCE_CAPACITY)]
      },
      uniforms: {
        opacity: uniforms.uOpacity.value,
        size: uniforms.uSize.value,
        glow: uniforms.uGlow.value,
        dpr: uniforms.uDpr.value,
        minCapacity: uniforms.uMinCapacity.value,
        fuelMask,
        fuelVisible: lastFuelVisible.slice(),
        sun: uniforms.uCountrySunDirection.value.toArray(),
        lightStrength: uniforms.uCountryLightStrength.value,
        lightAmbient: uniforms.uCountryLightAmbient.value
      },
      attributes: {
        count: mesh.geometry.getAttribute('position')?.count ?? 0,
        firstFuels: Array.from({ length: 5 }, (_, index) =>
          Number(mesh.geometry.getAttribute('aFuel')?.getX(index) ?? -1)
        ),
        firstSizes: Array.from({ length: 5 }, (_, index) =>
          Number((mesh.geometry.getAttribute('aSize')?.getX(index) ?? 0).toFixed(3))
        ),
        firstFlat: mesh.geometry.getAttribute('aFlatPosition')
          ? [
              Number(mesh.geometry.getAttribute('aFlatPosition').getX(0).toFixed(4)),
              Number(mesh.geometry.getAttribute('aFlatPosition').getY(0).toFixed(4)),
              Number(mesh.geometry.getAttribute('aFlatPosition').getZ(0).toFixed(4))
            ]
          : null
      }
    };
  }

  function dispose() {
    mesh.geometry?.dispose();
    material.dispose();
  }

  return { group, mesh, setData, apply, getInfo, dispose };
}
