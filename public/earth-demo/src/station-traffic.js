import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

const HUBS = [
  [116.38, 39.90, 1.00], [121.32, 31.20, 1.12], [113.26, 23.13, 1.00],
  [114.06, 22.55, 1.00], [104.07, 30.67, 0.82], [106.55, 29.56, 0.82],
  [114.30, 30.60, 0.80], [108.94, 34.34, 0.72], [120.16, 30.29, 0.78],
  [118.80, 32.06, 0.70], [113.65, 34.76, 0.70], [112.94, 28.23, 0.64],
  [117.20, 39.13, 0.62], [123.43, 41.80, 0.56], [125.32, 43.82, 0.48],
  [126.53, 45.80, 0.48], [119.30, 26.08, 0.58], [118.09, 24.48, 0.56],
  [102.71, 25.04, 0.52], [106.63, 26.65, 0.48], [108.37, 22.82, 0.46],
  [110.20, 20.04, 0.42], [121.50, 25.05, 0.58]
];

const DEG2RAD = Math.PI / 180;

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

function hashUnit(value) {
  const result = Math.sin(value * 12.9898) * 43758.5453;
  return result - Math.floor(result);
}

function distanceSq(lon1, lat1, lon2, lat2) {
  const scale = Math.cos((lat1 + lat2) * 0.5 * DEG2RAD);
  const dx = (lon1 - lon2) * scale;
  const dy = lat1 - lat2;
  return dx * dx + dy * dy;
}

export function getStationTrafficFlow(lon, lat, index) {
  let hub = 0;
  for (const [hubLon, hubLat, weight] of HUBS) {
    const distance = distanceSq(lon, lat, hubLon, hubLat);
    hub = Math.max(hub, weight * Math.exp(-distance / (2 * 2.1 * 2.1)));
  }
  const east = clamp01((lon - 75) / 60);
  const noise = hashUnit(index * 31.17 + lon * 1.31 + lat * 2.73);
  const flow =
    18 +
    38 * east +
    390 * hub +
    34 * noise +
    28 * east * noise;
  return Math.round(Math.min(650, Math.max(12, flow)));
}

export function getStationTrafficColor(flow, target) {
  const amount = clamp01(flow / 650);
  const low = new THREE.Color('#2d6dff');
  const midLow = new THREE.Color('#20d6d0');
  const midHigh = new THREE.Color('#ffd166');
  const high = new THREE.Color('#ff5f6d');
  if (amount < 0.33) {
    return target.copy(low).lerp(midLow, amount / 0.33);
  }
  if (amount < 0.68) {
    return target.copy(midLow).lerp(midHigh, (amount - 0.33) / 0.35);
  }
  return target.copy(midHigh).lerp(high, (amount - 0.68) / 0.32);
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

function lonToFlatX(lon, seamLon) {
  const relative = ((lon - seamLon) % 360 + 360) % 360;
  return relative / 180 - 1;
}

export function createStationTrafficBars({
  stations,
  opacity,
  heightScale,
  radius,
  flatZ,
  globeLonOffset,
  seamLon,
  seamLonAtLat = null,
  stationFilter,
  morphUniform,
  splitUniform,
  lightingUniforms,
  barRadius = 0.00048
}) {
  const count = stations.length;
  const baseGeometry = new THREE.CylinderGeometry(1, 1, 1, 8, 1, false);
  baseGeometry.translate(0, 0.5, 0);

  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = baseGeometry.index;
  geometry.setAttribute('position', baseGeometry.getAttribute('position'));
  geometry.setAttribute('normal', baseGeometry.getAttribute('normal'));
  geometry.setAttribute('uv', baseGeometry.getAttribute('uv'));
  geometry.instanceCount = count;

  const basePositions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const flatPositions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const heights = new Float32Array(count);
  const distances = new Float32Array(count);
  const color = new THREE.Color();
  const heightUniform = { value: heightScale };
  let flowMin = Infinity;
  let flowMax = 0;

  for (let index = 0; index < count; index += 1) {
    const station = stations[index];
    const lon = Number(station.lon);
    const lat = Number(station.lat);
    const position = lonLatToVec3(lon, lat, radius, globeLonOffset);
    const normal = position.clone().normalize();
    const flow = getStationTrafficFlow(lon, lat, index);
    const baseHeight = 0.001 + Math.pow(clamp01(flow / 650), 0.82) * 0.010;

    basePositions[index * 3] = position.x;
    basePositions[index * 3 + 1] = position.y;
    basePositions[index * 3 + 2] = position.z;
    normals[index * 3] = normal.x;
    normals[index * 3 + 1] = normal.y;
    normals[index * 3 + 2] = normal.z;
    const seam = typeof seamLonAtLat === "function" ? seamLonAtLat(lat) : seamLon;
    flatPositions[index * 3] = lonToFlatX(lon, seam);
    flatPositions[index * 3 + 1] = latToFlatY(lat);
    flatPositions[index * 3 + 2] = flatZ;

    getStationTrafficColor(flow, color);
    colors[index * 3] = color.r;
    colors[index * 3 + 1] = color.g;
    colors[index * 3 + 2] = color.b;
    heights[index] = baseHeight;
    distances[index] = Number(station.railDistanceKm) || 0;
    flowMin = Math.min(flowMin, flow);
    flowMax = Math.max(flowMax, flow);
  }

  geometry.setAttribute('aBasePosition', new THREE.InstancedBufferAttribute(basePositions, 3));
  geometry.setAttribute('aNormal', new THREE.InstancedBufferAttribute(normals, 3));
  geometry.setAttribute('aFlatPosition', new THREE.InstancedBufferAttribute(flatPositions, 3));
  geometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3));
  geometry.setAttribute('aHeight', new THREE.InstancedBufferAttribute(heights, 1));
  geometry.setAttribute('aRailDistance', new THREE.InstancedBufferAttribute(distances, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMorph: morphUniform,
      uSplit: splitUniform,
      uHeightScale: heightUniform,
      uOpacity: { value: opacity },
      uBarRadius: { value: barRadius },
      uStationFilterEnabled: stationFilter.enabled,
      uStationFilterDistance: stationFilter.distance,
      uCountrySunDirection: lightingUniforms.uCountrySunDirection,
      uCountryLightStrength: lightingUniforms.uCountryLightStrength,
      uCountryLightAmbient: lightingUniforms.uCountryLightAmbient
    },
    vertexShader: `
      attribute vec3 aBasePosition;
      attribute vec3 aNormal;
      attribute vec3 aFlatPosition;
      attribute vec3 aColor;
      attribute float aHeight;
      attribute float aRailDistance;
      uniform float uMorph;
      uniform float uSplit;
      uniform float uHeightScale;
      uniform float uBarRadius;
      uniform float uStationFilterEnabled;
      uniform float uStationFilterDistance;
      uniform vec3 uCountrySunDirection;
      varying vec3 vColor;
      varying float vBarT;
      varying float vVisibility;
      varying float vDotNL;
      void main() {
        vec3 radial = normalize(aNormal);
        vec3 base = mix(aBasePosition, aFlatPosition, uMorph);
        vec3 up = normalize(mix(radial, vec3(0.0, 0.0, 1.0), uMorph));
        vec3 helper = abs(up.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 tangent = normalize(cross(helper, up));
        vec3 bitangent = normalize(cross(up, tangent));
        float height = aHeight * uHeightScale;
        vec3 transformed =
          base +
          tangent * position.x * uBarRadius +
          bitangent * position.z * uBarRadius +
          up * position.y * height;
        transformed.x +=
          sign(aFlatPosition.x) * uSplit * sin(3.141592653589793 * uMorph) * uMorph;
        vVisibility =
          (uStationFilterEnabled < 0.5 || aRailDistance <= uStationFilterDistance)
            ? 1.0
            : 0.0;
        vBarT = clamp(position.y, 0.0, 1.0);
        vColor = aColor;
        vDotNL = dot(
          normalize(mat3(modelMatrix) * radial),
          normalize(uCountrySunDirection)
        );
        gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uMorph;
      uniform float uCountryLightStrength;
      uniform float uCountryLightAmbient;
      varying vec3 vColor;
      varying float vBarT;
      varying float vVisibility;
      varying float vDotNL;
      void main() {
        if (vVisibility < 0.5) discard;
        float alpha = mix(0.035, 0.95, pow(vBarT, 0.82)) * uOpacity;
        float ndotl = max(vDotNL, 0.0);
        float shade = mix(
          0.94,
          mix(uCountryLightAmbient, 1.0, pow(ndotl, 0.72)),
          uCountryLightStrength
        );
        float night = smoothstep(-0.08, 0.22, vDotNL);
        shade *= mix(0.035, 1.0, night);
        shade = mix(shade, 1.0, smoothstep(0.35, 0.65, uMorph));
        gl_FragColor = vec4(vColor * clamp(shade, 0.004, 1.0), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    toneMapped: false
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 5.75;
  mesh.frustumCulled = false;
  mesh.visible = true;
  mesh.userData.heightUniform = heightUniform;
  mesh.userData.flowMin = Number.isFinite(flowMin) ? flowMin : 0;
  mesh.userData.flowMax = flowMax;
  mesh.userData.count = count;
  return mesh;
}
