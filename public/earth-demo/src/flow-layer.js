// 风场 / 洋流粒子图层。
//
// 做法不是 GPGPU ping-pong，而是「预积分流线 + 着色器里跑虚线」：
// 1. 数据侧拿到一张经纬网格的 u/v（m/s），见 scripts/fetch-flow-field.mjs；
// 2. 建表时在每个种子点沿速度方向积分出 6 段折线（步长固定 0.62°，所以慢的地方
//    线短、快的地方线长——长度本身就是速度信息）；
// 3. 每条流线做成一条贴地的细带（2 个顶点 / 点），顶点属性带「侧向单位向量」，
//    片元里 `fract(along * dashes - time * speed)` 算出一段沿流线滑动的彗星，
//    拖速度 / 透明度只改 uniform，**不重建几何、CPU 每帧 0 次循环**；
// 4. 球体 / 平面两套坐标一起存，跟着 uMorph 插值，和国界、人口那套完全同步。
import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

const DEG2RAD = Math.PI / 180;
const DEFAULT_SEAM_LON = -18.5;
const WIND_RADIUS = 1.0029;
const CURRENT_RADIUS = 1.0021;
const WIND_FLAT_Z = 0.0040;
const CURRENT_FLAT_Z = 0.0034;
const SEGMENTS = 6;
const STEP_DEG = 0.62;
const MIN_WIND_SPEED = 0.6; // m/s
const MIN_CURRENT_SPEED = 0.02; // m/s

export const FLOW_DENSITY_PRESETS = Object.freeze([
  { key: 'sparse', label: '稀疏', wind: 3600, current: 2000 },
  { key: 'normal', label: '标准', wind: 7200, current: 4000 },
  { key: 'dense', label: '密集', wind: 11000, current: 6200 }
]);

function mulberry32(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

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

export function createFlowLayer({
  globeLonOffset = 0,
  seamLon = DEFAULT_SEAM_LON,
  morphUniform,
  splitUniform,
  lightingUniforms
}) {
  const group = new THREE.Group();
  group.name = 'flow-layer';

  const lightUniforms = {
    uCountrySunDirection: lightingUniforms?.uCountrySunDirection || {
      value: new THREE.Vector3(1, 0, 0)
    },
    uCountryLightStrength: lightingUniforms?.uCountryLightStrength || { value: 1 },
    uCountryLightAmbient: lightingUniforms?.uCountryLightAmbient || { value: 0.1 }
  };

  function createMaterial({ colorA, colorB }) {
    const uniforms = {
      uMorph: morphUniform,
      uSplit: splitUniform,
      uTime: { value: 0 },
      uSpeed: { value: 1 },
      uOpacity: { value: 0.8 },
      uWidth: { value: 0.0016 },
      uDashes: { value: 2.4 },
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) },
      ...lightUniforms
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `
        attribute vec3 aFlatPosition;
        attribute vec3 aSide;
        attribute vec3 aFlatSide;
        attribute float aAlong;
        attribute float aSign;
        attribute float aPhase;
        attribute float aSpeed;
        uniform float uMorph;
        uniform float uSplit;
        uniform float uWidth;
        uniform vec3 uCountrySunDirection;
        uniform float uCountryLightStrength;
        uniform float uCountryLightAmbient;
        varying float vAlong;
        varying float vSign;
        varying float vPhase;
        varying float vSpeed;
        varying float vLight;

        void main() {
          vec3 flatPosition = aFlatPosition;
          flatPosition.x += sign(flatPosition.x) * uSplit * sin(3.141592653589793 * uMorph) * uMorph;
          vec3 base = mix(position, flatPosition, uMorph);
          vec3 side = mix(aSide, aFlatSide, uMorph);
          vec3 morphed = base + side * uWidth * aSign;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(morphed, 1.0);

          vec3 normal = normalize(mix(normalize(position), vec3(0.0, 0.0, 1.0), uMorph));
          float dotNL = dot(normal, normalize(uCountrySunDirection));
          float shaded = mix(uCountryLightAmbient, 1.0, pow(max(dotNL, 0.0), 0.72));
          float lightFactor = mix(0.94, shaded, uCountryLightStrength);
          lightFactor = mix(lightFactor, 1.0, smoothstep(0.35, 0.65, uMorph));
          // 粒子是数据图层，夜里也留着，只是压暗到 45%。
          vLight = mix(0.45, 1.0, lightFactor);

          vAlong = aAlong;
          vSign = aSign;
          vPhase = aPhase;
          vSpeed = aSpeed;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uSpeed;
        uniform float uOpacity;
        uniform float uDashes;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        varying float vAlong;
        varying float vSign;
        varying float vPhase;
        varying float vSpeed;
        varying float vLight;

        void main() {
          float edge = 1.0 - smoothstep(0.18, 1.0, abs(vSign));
          // 彗星：沿 vAlong 方向滑动的一段亮带，尾巴淡出。
          float travel = fract(vAlong * uDashes - uTime * uSpeed * (0.35 + vSpeed) + vPhase);
          float head = smoothstep(0.05, 0.62, travel) * (1.0 - smoothstep(0.84, 1.0, travel));
          float endFade = smoothstep(0.0, 0.10, vAlong) * (1.0 - smoothstep(0.90, 1.0, vAlong));
          float alpha = edge * head * endFade * uOpacity * vLight;
          if (alpha <= 0.003) discard;
          vec3 color = mix(uColorA, uColorB, clamp(vSpeed, 0.0, 1.0));
          gl_FragColor = vec4(color * (0.6 + 0.7 * head), alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      side: THREE.DoubleSide
    });
    return { material, uniforms };
  }

  const wind = createMaterial({ colorA: '#6fd7ff', colorB: '#e8faff' });
  const current = createMaterial({ colorA: '#2f8bff', colorB: '#9ff8d8' });

  function createMesh(kind, material) {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.name = `flow-${kind}`;
    mesh.renderOrder = kind === 'wind' ? 3.5 : 3.3;
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  }

  const meshes = {
    wind: createMesh('wind', wind.material),
    current: createMesh('current', current.material)
  };

  let field = null;
  let settings = {};
  let streamStats = {
    wind: { particles: 0, segments: 0, speedMin: 0, speedMax: 0, speedMean: 0 },
    current: { particles: 0, segments: 0, speedMin: 0, speedMax: 0, speedMean: 0 }
  };

  function parseField(payload) {
    if (!payload || !payload.grid) throw new Error('风场数据格式无效');
    const grid = payload.grid;
    const nx = Number(grid.nx);
    const ny = Number(grid.ny);
    const lon0 = Number(grid.lon0);
    const lat0 = Number(grid.lat0);
    const dlon = Number(grid.dlon);
    const dlat = Number(grid.dlat);
    if (![nx, ny, dlon, dlat].every((value) => Number.isFinite(value)) || nx < 2 || ny < 2) {
      throw new Error('风场网格参数无效');
    }
    const windValues = Array.isArray(payload.wind) ? payload.wind : [];
    const currentValues = Array.isArray(payload.current) ? payload.current : [];
    const land = Array.isArray(payload.land) ? payload.land : [];
    return {
      nx,
      ny,
      lon0,
      lat0,
      dlon,
      dlat,
      lonMax: lon0 + (nx - 1) * dlon,
      latMax: lat0 + (ny - 1) * dlat,
      meta: payload.meta || null,
      wind: Float32Array.from(windValues.length ? windValues : new Float32Array(nx * ny * 2)),
      current: Float32Array.from(currentValues.length ? currentValues : new Float32Array(nx * ny * 2)),
      land: land.length ? Uint8Array.from(land) : new Uint8Array(nx * ny)
    };
  }

  function cellValue(kind, ix, iy, component) {
    const clampedX = Math.min(field.nx - 1, Math.max(0, ix));
    const clampedY = Math.min(field.ny - 1, Math.max(0, iy));
    const index = (clampedY * field.nx + clampedX) * 2 + component;
    return (kind === 'wind' ? field.wind : field.current)[index] || 0;
  }

  function isLand(lon, lat) {
    const ix = Math.round((lon - field.lon0) / field.dlon);
    const iy = Math.round((lat - field.lat0) / field.dlat);
    const clampedX = Math.min(field.nx - 1, Math.max(0, ix));
    const clampedY = Math.min(field.ny - 1, Math.max(0, iy));
    return field.land[clampedY * field.nx + clampedX] === 1;
  }

  // 双线性插值：返回 { u, v, speed, angle }，缺数据的格子返回 speed 0。
  function sampleField(kind, lon, lat) {
    const fx = (lon - field.lon0) / field.dlon;
    const fy = (lat - field.lat0) / field.dlat;
    if (fx < 0 || fy < 0 || fx > field.nx - 1 || fy > field.ny - 1) return null;
    const ix0 = Math.min(field.nx - 2, Math.floor(fx));
    const iy0 = Math.min(field.ny - 2, Math.floor(fy));
    const tx = fx - ix0;
    const ty = fy - iy0;
    const w00 = (1 - tx) * (1 - ty);
    const w10 = tx * (1 - ty);
    const w01 = (1 - tx) * ty;
    const w11 = tx * ty;
    const u =
      cellValue(kind, ix0, iy0, 0) * w00 +
      cellValue(kind, ix0 + 1, iy0, 0) * w10 +
      cellValue(kind, ix0, iy0 + 1, 0) * w01 +
      cellValue(kind, ix0 + 1, iy0 + 1, 0) * w11;
    const v =
      cellValue(kind, ix0, iy0, 1) * w00 +
      cellValue(kind, ix0 + 1, iy0, 1) * w10 +
      cellValue(kind, ix0, iy0 + 1, 1) * w01 +
      cellValue(kind, ix0 + 1, iy0 + 1, 1) * w11;
    return { u, v, speed: Math.hypot(u, v) };
  }

  function integrateStreamline(kind, startLon, startLat) {
    const minimum = kind === 'wind' ? MIN_WIND_SPEED : MIN_CURRENT_SPEED;
    const points = [{ lon: startLon, lat: startLat, speed: 0 }];
    let lon = startLon;
    let lat = startLat;
    let speedSum = 0;
    let speedMax = 0;
    for (let step = 0; step < SEGMENTS; step += 1) {
      const sample = sampleField(kind, lon, lat);
      if (!sample || sample.speed < minimum) break;
      const dirX = sample.u / sample.speed;
      const dirY = sample.v / sample.speed;
      const boost = kind === 'wind' ? 1 : 1;
      const dLat = dirY * STEP_DEG * boost;
      const latNext = THREE.MathUtils.clamp(lat + dLat, -88, 88);
      const cosLat = Math.max(0.18, Math.cos(lat * DEG2RAD));
      const dLon = (dirX * STEP_DEG * boost) / cosLat;
      let lonNext = lon + dLon;
      // 跨 180° 时折回去（粒子图层不关心哪一侧，只要位置连续）
      if (lonNext > 180) lonNext -= 360;
      if (lonNext < -180) lonNext += 360;
      const nextSample = sampleField(kind, lonNext, latNext);
      if (!nextSample || nextSample.speed < minimum) break;
      if (kind === 'current' && isLand(lonNext, latNext)) break;
      lon = lonNext;
      lat = latNext;
      const speedNow = Math.max(sample.speed, nextSample.speed);
      speedSum += speedNow;
      speedMax = Math.max(speedMax, speedNow);
      points.push({ lon, lat, speed: speedNow });
    }
    if (points.length < 2) return null;
    const mean = speedSum / Math.max(1, points.length - 1);
    points.forEach((point) => {
      point.speed = point.speed || mean;
    });
    return { points, mean, max: speedMax };
  }

  function seedStreamlines(kind, count, random) {
    const referenceSpeed = kind === 'wind' ? 11 : 0.85;
    const minimum = kind === 'wind' ? MIN_WIND_SPEED : MIN_CURRENT_SPEED;
    const streamlines = [];
    let attempts = 0;
    const maxAttempts = count * 60;
    while (streamlines.length < count && attempts < maxAttempts) {
      attempts += 1;
      const lon = -180 + random() * 360;
      const lat = -76 + random() * 152;
      if (kind === 'current' && isLand(lon, lat)) continue;
      const sample = sampleField(kind, lon, lat);
      if (!sample || sample.speed < minimum) continue;
      const line = integrateStreamline(kind, lon, lat);
      if (!line) continue;
      const normalized = THREE.MathUtils.clamp(line.mean / referenceSpeed, 0, 1.6);
      streamlines.push({
        points: line.points,
        speed: normalized,
        mean: line.mean,
        max: line.max,
        phase: random()
      });
    }
    return streamlines;
  }

  function buildGeometry(streamlines, radius, flatZ) {
    let vertexCount = 0;
    let indexCount = 0;
    for (const line of streamlines) {
      const n = line.points.length;
      vertexCount += n * 2;
      indexCount += (n - 1) * 6;
    }
    const positions = new Float32Array(vertexCount * 3);
    const flatPositions = new Float32Array(vertexCount * 3);
    const sides = new Float32Array(vertexCount * 3);
    const flatSides = new Float32Array(vertexCount * 3);
    const alongs = new Float32Array(vertexCount);
    const signs = new Float32Array(vertexCount);
    const phases = new Float32Array(vertexCount);
    const speeds = new Float32Array(vertexCount);
    const indices = vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);

    const spherePoints = [];
    const flatPoints = [];
    let vertexOffset = 0;
    let indexOffset = 0;
    let segmentTotal = 0;
    let speedSum = 0;
    let speedMax = 0;
    let speedMin = Infinity;

    for (const line of streamlines) {
      const n = line.points.length;
      spherePoints.length = 0;
      flatPoints.length = 0;
      for (const point of line.points) {
        spherePoints.push(lonLatToVec3(point.lon, point.lat, radius, globeLonOffset));
        flatPoints.push(
          new THREE.Vector3(lonToFlatX(point.lon, seamLon), latToFlatY(point.lat), flatZ)
        );
      }
      for (let i = 0; i < n; i += 1) {
        const prev = spherePoints[Math.max(0, i - 1)];
        const next = spherePoints[Math.min(n - 1, i + 1)];
        const current = spherePoints[i];
        const tangent = new THREE.Vector3().subVectors(next, prev);
        const normal = current.clone().normalize();
        const side = new THREE.Vector3().crossVectors(normal, tangent).normalize();
        if (!Number.isFinite(side.x) || side.lengthSq() < 1e-9) side.set(0, 0, 1);

        const flatPrev = flatPoints[Math.max(0, i - 1)];
        const flatNext = flatPoints[Math.min(n - 1, i + 1)];
        const flatTangent = new THREE.Vector3().subVectors(flatNext, flatPrev);
        const flatSide = new THREE.Vector3(-flatTangent.y, flatTangent.x, 0).normalize();
        if (!Number.isFinite(flatSide.x) || flatSide.lengthSq() < 1e-9) flatSide.set(0, 1, 0);

        const along = n === 1 ? 0 : i / (n - 1);
        for (let sign = -1; sign <= 1; sign += 2) {
          const vertex = vertexOffset + (i * 2 + (sign > 0 ? 1 : 0));
          positions[vertex * 3] = current.x;
          positions[vertex * 3 + 1] = current.y;
          positions[vertex * 3 + 2] = current.z;
          flatPositions[vertex * 3] = flatPoints[i].x;
          flatPositions[vertex * 3 + 1] = flatPoints[i].y;
          flatPositions[vertex * 3 + 2] = flatPoints[i].z;
          sides[vertex * 3] = side.x;
          sides[vertex * 3 + 1] = side.y;
          sides[vertex * 3 + 2] = side.z;
          flatSides[vertex * 3] = flatSide.x;
          flatSides[vertex * 3 + 1] = flatSide.y;
          flatSides[vertex * 3 + 2] = flatSide.z;
          alongs[vertex] = along;
          signs[vertex] = sign;
          phases[vertex] = line.phase;
          speeds[vertex] = line.speed;
        }
      }
      for (let i = 0; i < n - 1; i += 1) {
        const base = vertexOffset + i * 2;
        indices[indexOffset] = base;
        indices[indexOffset + 1] = base + 1;
        indices[indexOffset + 2] = base + 3;
        indices[indexOffset + 3] = base;
        indices[indexOffset + 4] = base + 3;
        indices[indexOffset + 5] = base + 2;
        indexOffset += 6;
      }
      vertexOffset += n * 2;
      segmentTotal += n - 1;
      speedSum += line.mean;
      speedMax = Math.max(speedMax, line.max);
      speedMin = Math.min(speedMin, line.mean);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aFlatPosition', new THREE.BufferAttribute(flatPositions, 3));
    geometry.setAttribute('aSide', new THREE.BufferAttribute(sides, 3));
    geometry.setAttribute('aFlatSide', new THREE.BufferAttribute(flatSides, 3));
    geometry.setAttribute('aAlong', new THREE.BufferAttribute(alongs, 1));
    geometry.setAttribute('aSign', new THREE.BufferAttribute(signs, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeBoundingSphere();

    return {
      geometry,
      stats: {
        particles: streamlines.length,
        segments: segmentTotal,
        speedMin: Number.isFinite(speedMin) ? Number(speedMin.toFixed(3)) : 0,
        speedMax: Number(speedMax.toFixed(3)),
        speedMean: streamlines.length ? Number((speedSum / streamlines.length).toFixed(3)) : 0
      }
    };
  }

  function densityCounts() {
    const preset =
      FLOW_DENSITY_PRESETS.find((item) => item.key === settings.density) ||
      FLOW_DENSITY_PRESETS[1];
    return preset;
  }

  function rebuild() {
    if (!field) return;
    const preset = densityCounts();
    const seed = Number.isFinite(settings.seed) ? settings.seed : 20261026;
    const windRandom = mulberry32(seed);
    const currentRandom = mulberry32(seed + 7919);
    const windLines = seedStreamlines('wind', preset.wind, windRandom);
    const currentLines = seedStreamlines('current', preset.current, currentRandom);

    const windBuilt = buildGeometry(windLines, WIND_RADIUS, WIND_FLAT_Z);
    const currentBuilt = buildGeometry(currentLines, CURRENT_RADIUS, CURRENT_FLAT_Z);

    meshes.wind.geometry.dispose();
    meshes.current.geometry.dispose();
    meshes.wind.geometry = windBuilt.geometry;
    meshes.current.geometry = currentBuilt.geometry;

    streamStats = { wind: windBuilt.stats, current: currentBuilt.stats };
  }

  function setData(payload) {
    field = parseField(payload);
    rebuild();
    apply(settings);
    return getInfo();
  }

  function apply(nextSettings = {}) {
    const previous = settings;
    settings = { ...nextSettings };
    const visible = settings.visible !== false;
    const showWind = visible && settings.wind !== false;
    const showCurrent = visible && settings.current !== false;

    const rebuiltNeeded =
      previous.density !== settings.density ||
      previous.seed !== settings.seed ||
      (!streamStats.wind.particles && !streamStats.current.particles);
    if (rebuiltNeeded) rebuild();

    const opacity = THREE.MathUtils.clamp(
      Number.isFinite(settings.opacity) ? settings.opacity : 0.8,
      0,
      1
    );
    const speed = THREE.MathUtils.clamp(
      Number.isFinite(settings.speed) ? settings.speed : 1,
      0,
      6
    );
    const lineWidth = THREE.MathUtils.clamp(
      Number.isFinite(settings.lineWidth) ? settings.lineWidth : 1,
      0.2,
      4
    );
    const dashes = THREE.MathUtils.clamp(
      Number.isFinite(settings.dashes) ? settings.dashes : 2.4,
      0.3,
      8
    );

    wind.uniforms.uOpacity.value = opacity;
    current.uniforms.uOpacity.value = opacity * 0.9;
    wind.uniforms.uSpeed.value = speed;
    current.uniforms.uSpeed.value = speed * 0.7;
    wind.uniforms.uDashes.value = dashes;
    current.uniforms.uDashes.value = dashes * 0.85;
    wind.uniforms.uWidth.value = 0.00155 * lineWidth;
    current.uniforms.uWidth.value = 0.00175 * lineWidth;
    if (settings.windColor) wind.uniforms.uColorA.value.set(settings.windColor);
    if (settings.windColorBright) wind.uniforms.uColorB.value.set(settings.windColorBright);
    if (settings.currentColor) current.uniforms.uColorA.value.set(settings.currentColor);
    if (settings.currentColorBright) {
      current.uniforms.uColorB.value.set(settings.currentColorBright);
    }

    meshes.wind.visible = showWind && streamStats.wind.particles > 0;
    meshes.current.visible = showCurrent && streamStats.current.particles > 0;
    group.visible = meshes.wind.visible || meshes.current.visible;
    return getInfo();
  }

  let elapsed = 0;
  function update({ delta = 0 } = {}) {
    const step = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.1) : 0;
    elapsed = (elapsed + step) % 100000;
    wind.uniforms.uTime.value = elapsed;
    current.uniforms.uTime.value = elapsed;
  }

  function getInfo() {
    return {
      settings: { ...settings },
      type: 'flow',
      mode: {
        wind: meshes.wind.visible,
        current: meshes.current.visible
      },
      grid: field
        ? {
            nx: field.nx,
            ny: field.ny,
            lon0: field.lon0,
            lat0: field.lat0,
            dlon: field.dlon,
            dlat: field.dlat,
            lonMax: field.lonMax,
            latMax: field.latMax,
            landCells: field.land.reduce((sum, value) => sum + (value === 1 ? 1 : 0), 0)
          }
        : null,
      fieldMeta: field?.meta || null,
      stats: {
        wind: { ...streamStats.wind },
        current: { ...streamStats.current }
      },
      style: {
        windRadius: WIND_RADIUS,
        currentRadius: CURRENT_RADIUS,
        segments: SEGMENTS,
        stepDeg: STEP_DEG,
        densities: FLOW_DENSITY_PRESETS.map((item) => item.key)
      },
      time: elapsed
    };
  }

  function dispose() {
    meshes.wind.geometry.dispose();
    meshes.current.geometry.dispose();
    wind.material.dispose();
    current.material.dispose();
  }

  return { group, meshes, setData, apply, update, getInfo, dispose };
}
