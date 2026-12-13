import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

const CORRIDORS = [
  [[116.4, 39.9], [117.2, 39.0], [118.0, 36.7], [119.0, 33.0], [120.3, 31.3], [121.5, 31.2]],
  [[116.4, 39.9], [114.5, 38.0], [113.6, 34.7], [113.3, 30.6], [113.0, 26.0], [113.3, 23.1]],
  [[116.4, 39.9], [118.0, 41.5], [120.5, 43.5], [123.5, 45.0], [126.6, 45.8]],
  [[121.5, 31.2], [119.0, 30.0], [116.5, 28.5], [113.0, 28.0], [110.0, 27.0], [106.5, 26.5], [104.0, 25.0], [102.7, 25.0]],
  [[104.0, 30.6], [105.5, 30.0], [106.5, 29.5]]
];

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

function hashUnit(value) {
  const result = Math.sin(value * 12.9898) * 43758.5453;
  return result - Math.floor(result);
}

function pointSegmentDistance(lon, lat, a, b) {
  const scale = Math.cos(lat * Math.PI / 180);
  const px = lon * scale;
  const py = lat;
  const ax = a[0] * scale;
  const ay = a[1];
  const bx = b[0] * scale;
  const by = b[1];
  const vx = bx - ax;
  const vy = by - ay;
  const lengthSq = vx * vx + vy * vy || 1e-9;
  const t = Math.min(1, Math.max(0, ((px - ax) * vx + (py - ay) * vy) / lengthSq));
  const dx = px - (ax + vx * t);
  const dy = py - (ay + vy * t);
  return Math.sqrt(dx * dx + dy * dy);
}

function corridorBoost(lon, lat) {
  let best = 0;
  for (const corridor of CORRIDORS) {
    let distance = Infinity;
    for (let index = 1; index < corridor.length; index += 1) {
      distance = Math.min(
        distance,
        pointSegmentDistance(lon, lat, corridor[index - 1], corridor[index])
      );
    }
    best = Math.max(best, Math.max(0, 1 - distance / 3.2));
  }
  return best;
}

function getFeatureMidpoint(feature) {
  let lonSum = 0;
  let latSum = 0;
  let count = 0;
  const geometry = feature?.geometry;
  if (!geometry) return { lon: 110, lat: 32 };
  const lines = geometry.type === 'LineString'
    ? [geometry.coordinates || []]
    : geometry.coordinates || [];
  for (const line of lines) {
    for (const point of line || []) {
      const lon = Number(point?.[0]);
      const lat = Number(point?.[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      lonSum += lon;
      latSum += lat;
      count += 1;
    }
  }
  return count > 0
    ? { lon: lonSum / count, lat: latSum / count }
    : { lon: 110, lat: 32 };
}

export function getFakeRailFlow(feature, index) {
  const { lon, lat } = getFeatureMidpoint(feature);
  const east = clamp01((lon - 75) / 60);
  const latitudeBias = clamp01((50 - lat) / 35);
  const corridor = corridorBoost(lon, lat);
  const noise = hashUnit(index * 17.13 + lon * 0.73 + lat * 1.91);
  const flow =
    8 +
    62 * Math.pow(east, 1.25) * (0.62 + 0.38 * noise) +
    corridor * 26 +
    latitudeBias * 6;
  return Math.round(Math.min(120, Math.max(5, flow)));
}

function flowColor(flow, target) {
  const amount = clamp01(flow / 120);
  const low = new THREE.Color('#38d5ff');
  const mid = new THREE.Color('#ffd166');
  const high = new THREE.Color('#ff5f6d');
  if (amount < 0.5) {
    return target.copy(low).lerp(mid, amount * 2);
  }
  return target.copy(mid).lerp(high, (amount - 0.5) * 2);
}

function spherePositionToLonLat(x, y, z, globeLonOffset = 0) {
  const radius = Math.hypot(x, y, z) || 1;
  let lon = Math.atan2(-z, x) * 180 / Math.PI - globeLonOffset;
  lon = ((lon + 180) % 360 + 360) % 360 - 180;
  return {
    lon,
    lat: Math.asin(y / radius) * 180 / Math.PI
  };
}

function lonToFlatX(lon, seamLon = -22.5) {
  const relative = ((lon - seamLon) % 360 + 360) % 360;
  return relative / 180 - 1;
}

export function createChinaRailFlow({
  segments,
  segmentFlows,
  featureCount,
  opacity,
  heightScale,
  flatZ,
  globeLonOffset = 0,
  seamLonAtLat = null,
  morphUniform,
  splitUniform,
  lightingUniforms
}) {
  const positions = [];
  const flatPositions = [];
  const topOffsets = [];
  const flatTopOffsets = [];
  const colors = [];
  const indices = [];
  const color = new THREE.Color();
  const heightUniform = { value: heightScale };
  let flowMin = Infinity;
  let flowMax = 0;
  const segmentCount = Math.floor(segments.length / 6);

  for (let segmentIndex = 0; segmentIndex < segmentCount; segmentIndex += 1) {
    const offset = segmentIndex * 6;
    const x0 = segments[offset];
    const y0 = segments[offset + 1];
    const z0 = segments[offset + 2];
    const x1 = segments[offset + 3];
    const y1 = segments[offset + 4];
    const z1 = segments[offset + 5];
    const p0 = new THREE.Vector3(x0, y0, z0);
    const p1 = new THREE.Vector3(x1, y1, z1);
    const radial0 = p0.clone().normalize();
    const radial1 = p1.clone().normalize();
    const flow = Number(segmentFlows?.[segmentIndex]) || 30;
    const baseHeight = 0.001 + Math.pow(clamp01(flow / 120), 0.85) * 0.011;
    const lonLat0 = spherePositionToLonLat(x0, y0, z0, globeLonOffset);
    const lonLat1 = spherePositionToLonLat(x1, y1, z1, globeLonOffset);
    const seam0 = typeof seamLonAtLat === "function" ? seamLonAtLat(lonLat0.lat) : -22.5;
    const seam1 = typeof seamLonAtLat === "function" ? seamLonAtLat(lonLat1.lat) : -22.5;
    const flatX0 = lonToFlatX(lonLat0.lon, seam0);
    const flatY0 = latToFlatY(lonLat0.lat);
    const flatX1 = lonToFlatX(lonLat1.lon, seam1);
    const flatY1 = latToFlatY(lonLat1.lat);
    const base = positions.length / 3;

    // Zero-thickness vertical face anchored exactly on the rail segment.
    positions.push(
      x0, y0, z0,
      x1, y1, z1,
      x0, y0, z0,
      x1, y1, z1
    );
    flatPositions.push(
      flatX0, flatY0, flatZ,
      flatX1, flatY1, flatZ,
      flatX0, flatY0, flatZ,
      flatX1, flatY1, flatZ
    );
    topOffsets.push(
      0, 0, 0,
      0, 0, 0,
      radial0.x * baseHeight,
      radial0.y * baseHeight,
      radial0.z * baseHeight,
      radial1.x * baseHeight,
      radial1.y * baseHeight,
      radial1.z * baseHeight
    );
    flatTopOffsets.push(
      0, 0, 0,
      0, 0, 0,
      0, 0, baseHeight,
      0, 0, baseHeight
    );

    flowColor(flow, color);
    const baseShade = 0.35;
    colors.push(
      color.r * baseShade, color.g * baseShade, color.b * baseShade,
      color.r * baseShade, color.g * baseShade, color.b * baseShade,
      color.r, color.g, color.b,
      color.r, color.g, color.b
    );
    indices.push(
      base + 0, base + 1, base + 2,
      base + 1, base + 3, base + 2
    );
    flowMin = Math.min(flowMin, flow);
    flowMax = Math.max(flowMax, flow);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aFlatPosition', new THREE.Float32BufferAttribute(flatPositions, 3));
  geometry.setAttribute('aTopOffset', new THREE.Float32BufferAttribute(topOffsets, 3));
  geometry.setAttribute('aFlatTopOffset', new THREE.Float32BufferAttribute(flatTopOffsets, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false,
    depthTest: true,
    toneMapped: false
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMorph = morphUniform;
    shader.uniforms.uSplit = splitUniform;
    shader.uniforms.uHeightScale = heightUniform;
    Object.assign(shader.uniforms, lightingUniforms);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uMorph;
      uniform float uSplit;
      uniform float uHeightScale;
      uniform vec3 uCountrySunDirection;
      attribute vec3 aFlatPosition;
      attribute vec3 aTopOffset;
      attribute vec3 aFlatTopOffset;
      varying float vFlowDotNL;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec3 flatPosition = aFlatPosition;
      flatPosition.x += sign(flatPosition.x) * uSplit * sin(3.141592653589793 * uMorph);
      vec3 basePosition = mix(position, flatPosition, uMorph);
      vec3 topOffset = mix(aTopOffset, aFlatTopOffset, uMorph);
      transformed = basePosition + topOffset * uHeightScale;
      vFlowDotNL = dot(
        normalize(mat3(modelMatrix) * position),
        normalize(uCountrySunDirection)
      );`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uCountryLightStrength;
      uniform float uCountryLightAmbient;
      uniform float uMorph;
      varying float vFlowDotNL;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float flowNdotL = max(vFlowDotNL, 0.0);
      float flowShaded = mix(uCountryLightAmbient, 1.0, pow(flowNdotL, 0.72));
      float flowLightFactor = mix(0.94, flowShaded, uCountryLightStrength);
      float flowNightFade = smoothstep(-0.08, 0.22, vFlowDotNL);
      flowLightFactor *= mix(0.035, 1.0, flowNightFade);
      flowLightFactor = mix(
        flowLightFactor,
        1.0,
        smoothstep(0.35, 0.65, uMorph)
      );
      diffuseColor.rgb *= clamp(flowLightFactor, 0.004, 1.0);`
    );
  };
  material.customProgramCacheKey = () => 'china-rail-flow-v3';

  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 5.6;
  mesh.frustumCulled = false;
  mesh.visible = true;
  mesh.userData.heightUniform = heightUniform;
  mesh.userData.flowMin = Number.isFinite(flowMin) ? flowMin : 0;
  mesh.userData.flowMax = flowMax;
  mesh.userData.featureCount = featureCount;
  return mesh;
}
