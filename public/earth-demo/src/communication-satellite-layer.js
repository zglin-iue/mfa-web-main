import * as THREE from 'three';
import { createSatelliteModelInstances } from './satellite-model.js?v=silver-metal-1';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';
import { GROUND_STATION_SPRITE } from './ground-station-sprite-data.js?v=station-pillar-7';
import {
  QIANFAN_META,
  QIANFAN_SATELLITES
} from './qianfan-constellation-data.js?v=qianfan-20261023-1';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EARTH_RADIUS_KM = 6371.0088;
const EARTH_MU = 398600.4418;
const TWO_PI = Math.PI * 2;
// 卫星壳层离地高度是“视觉放大”过的：真实高度按 1,076 km / 6371 km ≈ 0.169 倍地球半径，
// 画出来几乎贴着地表。这里用 0.56 的视觉系数，等于把高度放大到约 3.3 倍真实比例
// （相对最早版本的 0.28 再翻一倍），纯粹为了画面好看，不改变轨道数据和链路计算。
const SATELLITE_RADIUS_SCALE = 0.56;
// 只画主网壳：QIANFAN_SATELLITES 里 40 颗试验星在 804–1049 km，主网壳在 1075.6–1076.1 km。
// 数据文件完整保留 238 颗，这里只是显示过滤（想连试验星一起画，把这个值调小即可）。
const MAIN_SHELL_MIN_ALTITUDE_KM = 1060;
const ORBIT_PLANE_SEGMENTS = 96;
const NEIGHBORS_PER_SATELLITE = 2;
// 星间链路按圆弧绘制，每段链路细分这么多段（越大越平滑）
const INTER_LINK_SEGMENTS = 12;
const LINK_REBUILD_SIM_SECONDS = 20;
const LINK_REBUILD_WALL_MS = 250;
// 地面站动画素材：scripts/pack-ground-station-sprite.py 生成的雪碧图 + 清单
const STATION_SPRITE_BASE = './tex/ground-station/';
const STATION_SPRITE_SIZE = 0.2;
const STATION_GLOW_GAIN = 1.25;
// AE 素材大部分是低透明度细线（实测 93% 像素透明、淡光 ≤ 0.2），直接按原 alpha 画在地表上几乎看不见；
// 用 gamma < 1 把淡部抬起来，形状和层次都保留。
// 淡部提亮的兜底指数：1 = 完全按素材原 alpha（和 AE 一致），<1 抬高低透明度区域，>1 压暗淡部
const STATION_ALPHA_BOOST = 1;
const STATION_ATLAS_FPS_FALLBACK = 30;
const STATION_MARKER_SIZE = 0.07;
const STATION_MARKER_SPEED = 0.42;
// 贴地序列帧沿法线抬起的比例（相对自身尺寸），避免边缘插进球面。
// 只抬地球半径的千分之一点五，纯防 z-fighting（0.55 会让贴图浮起来，不再“贴地”）
const STATION_SURFACE_LIFT = 0.0015;
// 贴地四边形沿球面弯曲的细分数：4 段足够贴合曲率，12 个站只多 360 个三角形
const STATION_SURFACE_SEGMENTS = 4;
// 地面站光柱：单位空间里的光锥（底面半径 1、高度 1），每帧用实例矩阵缩放到实际粗细/高度。
// 24 段 × 10 环 = 480 个三角形，12 个站仍是 1 次 draw call。
// 光片半宽 = 光柱粗细 × HALO：亮芯只占窄窄一条，其余全是化开的光晕
const STATION_PILLAR_HALO = 6.0;
// 沿地表法线抬一点点，避免光片底边和地表 z-fighting
const STATION_PILLAR_LIFT = 0.0012;
// 顶端半径占比：0.14 = 下粗上细的锥形
const STATION_PILLAR_HEIGHT = 0.08;
const STATION_PILLAR_WIDTH = 0.012;
const STATION_PILLAR_OPACITY = 0.4;
// 光柱边缘柔和度（片元里 |dot(N,V)| 的指数）：越大边缘越早化开
const STATION_PILLAR_SOFTNESS = 1.45;

// 演示地面站：千帆真实的信关站清单与精确坐标未公开，这里用 12 个全球大城市代表地面接入点，
// 只用于计算“卫星是否在站点可见范围内”和地面链路数量，不代表真实站址。
const GROUND_STATIONS = Object.freeze([
  { name: 'Beijing', lon: 116.4, lat: 39.9 },
  { name: 'Shanghai', lon: 121.5, lat: 31.2 },
  { name: 'Shenzhen', lon: 114.06, lat: 22.54 },
  { name: 'Singapore', lon: 103.82, lat: 1.35 },
  { name: 'Tokyo', lon: 139.69, lat: 35.68 },
  { name: 'Dubai', lon: 55.27, lat: 25.2 },
  { name: 'London', lon: -0.13, lat: 51.51 },
  { name: 'New York', lon: -74.01, lat: 40.71 },
  { name: 'Los Angeles', lon: -118.24, lat: 34.05 },
  { name: 'Sydney', lon: 151.21, lat: -33.87 },
  { name: 'Sao Paulo', lon: -46.63, lat: -23.55 },
  { name: 'Johannesburg', lon: 28.05, lat: -26.2 }
]);

function normalizeLongitude(lon) {
  return ((lon + 540) % 360) - 180;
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
  const relative = ((lon - seamLon) % 360 + 360) % 360;
  return relative / 180 - 1;
}

function lonLatToEcefKm(lon, lat, altitudeKm = 0) {
  const radius = EARTH_RADIUS_KM + altitudeKm;
  const phi = lat * DEG2RAD;
  const lambda = lon * DEG2RAD;
  return new THREE.Vector3(
    radius * Math.cos(phi) * Math.cos(lambda),
    radius * Math.cos(phi) * Math.sin(lambda),
    radius * Math.sin(phi)
  );
}

function gmstRadians(timestampMs) {
  const julianDate = timestampMs / 86400000 + 2440587.5;
  const days = julianDate - 2451545.0;
  const centuries = days / 36525;
  const degrees =
    280.46061837 +
    360.98564736629 * days +
    0.000387933 * centuries * centuries -
    centuries * centuries * centuries / 38710000;
  return (degrees % 360 + 360) % 360 * DEG2RAD;
}

/**
 * 把千帆 TLE 快照转成运行时星历对象。
 * 数据行：[名称, NORAD, 倾角°, 升交点赤经°, 偏心率, 近地点幅角°, 平近点角°, 平均运动(圈/天), epoch(Unix 秒), 轨道面]
 */
function buildQianfanCatalog() {
  const MAIN_SHELL_ROWS = QIANFAN_SATELLITES.filter((row) => {
    const meanMotion = Number(row[7]) * TWO_PI / 86400;
    const altitude = Math.cbrt(EARTH_MU / (meanMotion * meanMotion)) - EARTH_RADIUS_KM;
    return altitude >= MAIN_SHELL_MIN_ALTITUDE_KM;
  });

  const satellites = MAIN_SHELL_ROWS.map((row, index) => {
    const [
      name,
      norad,
      inclinationDeg,
      raanDeg,
      eccentricity,
      argPerigeeDeg,
      meanAnomalyDeg,
      meanMotionPerDay,
      epochSeconds,
      planeIndex
    ] = row;
    const meanMotion = meanMotionPerDay * TWO_PI / 86400;
    const semiMajorAxis = Math.cbrt(EARTH_MU / (meanMotion * meanMotion));
    const altitude = semiMajorAxis - EARTH_RADIUS_KM;
    return {
      index,
      name,
      norad,
      plane: planeIndex,
      inclination: inclinationDeg * DEG2RAD,
      raan: raanDeg * DEG2RAD,
      eccentricity,
      argPerigee: argPerigeeDeg * DEG2RAD,
      meanAnomaly: meanAnomalyDeg * DEG2RAD,
      meanMotion,
      semiMajorAxis,
      altitude,
      epochSeconds,
      visualRadius: 1 + altitude / EARTH_RADIUS_KM * SATELLITE_RADIUS_SCALE
    };
  });

  // 轨道面：同一高度层、同一升交点赤经的一片卫星
  const planeMap = new Map();
  for (const satellite of satellites) {
    if (!planeMap.has(satellite.plane)) {
      planeMap.set(satellite.plane, {
        index: satellite.plane,
        raan: 0,
        inclination: 0,
        altitude: 0,
        count: 0
      });
    }
    const plane = planeMap.get(satellite.plane);
    plane.raan += satellite.raan;
    plane.inclination += satellite.inclination;
    plane.altitude += satellite.altitude;
    plane.count += 1;
  }
  // 对齐轨道面：把每颗卫星的 RAAN、倾角吸附到本面均值，只保留沿轨相位，
  // 这样 197 颗会精确落在画出来的轨道面白圈上（真实 TLE 的面内散度最大约 1.7°）。
  let planeSnapMaxDeviationDeg = 0;
  let planeSnapCorrectedCount = 0;
  for (const satellite of satellites) {
    const plane = planeMap.get(satellite.plane);
    if (!plane || plane.count < 2) continue;
    const meanRaan = plane.raan / plane.count;
    const meanInclination = plane.inclination / plane.count;
    const raanDelta = Math.abs(
      (((satellite.raan - meanRaan + Math.PI) % TWO_PI + TWO_PI) % TWO_PI) - Math.PI
    ) * RAD2DEG;
    const inclinationDelta = Math.abs(satellite.inclination - meanInclination) * RAD2DEG;
    const deviation = Math.hypot(raanDelta, inclinationDelta);
    if (deviation > planeSnapMaxDeviationDeg) planeSnapMaxDeviationDeg = deviation;
    if (deviation > 0.1) planeSnapCorrectedCount += 1;
    satellite.raan = meanRaan;
    satellite.inclination = meanInclination;
  }

  const planes = [...planeMap.values()]
    .map((plane) => ({
      index: plane.index,
      raan: plane.raan / plane.count,
      inclination: plane.inclination / plane.count,
      altitude: plane.altitude / plane.count,
      count: plane.count,
      visualRadius:
        1 + plane.altitude / plane.count / EARTH_RADIUS_KM * SATELLITE_RADIUS_SCALE
    }))
    .sort((left, right) => left.raan - right.raan);

  const stationData = GROUND_STATIONS.map((station, stationIndex) => ({
    ...station,
    index: stationIndex,
    ecef: lonLatToEcefKm(station.lon, station.lat, 0)
  }));

  return {
    satellites,
    planes,
    stations: stationData,
    planeSnap: { maxDeviationDeg: planeSnapMaxDeviationDeg, correctedCount: planeSnapCorrectedCount }
  };
}

function solveEccentricAnomaly(meanAnomaly, eccentricity) {
  let eccentricAnomaly = meanAnomaly;
  for (let iteration = 0; iteration < 4; iteration += 1) {
    const residual =
      eccentricAnomaly -
      eccentricity * Math.sin(eccentricAnomaly) -
      meanAnomaly;
    eccentricAnomaly -=
      residual / (1 - eccentricity * Math.cos(eccentricAnomaly));
  }
  return eccentricAnomaly;
}

/**
 * 开普勒根数 → ECEF 位置（km）。忽略 J2 长期摄动：
 * 对可视化尺度（小时级、天级）误差可忽略；换成真实星历请改这里。
 */
function satelliteEcefAt(satellite, unixSeconds, siderealAngle, target) {
  const elapsed = unixSeconds - satellite.epochSeconds;
  const meanAnomaly = satellite.meanAnomaly + satellite.meanMotion * elapsed;
  const eccentricAnomaly = solveEccentricAnomaly(
    meanAnomaly,
    satellite.eccentricity
  );
  const cosE = Math.cos(eccentricAnomaly);
  const sinE = Math.sin(eccentricAnomaly);
  const radius =
    satellite.semiMajorAxis * (1 - satellite.eccentricity * cosE);
  const trueAnomaly = Math.atan2(
    Math.sqrt(1 - satellite.eccentricity * satellite.eccentricity) * sinE,
    cosE - satellite.eccentricity
  );
  const argumentOfLatitude = satellite.argPerigee + trueAnomaly;
  const cosU = Math.cos(argumentOfLatitude);
  const sinU = Math.sin(argumentOfLatitude);
  const cosI = Math.cos(satellite.inclination);
  const sinI = Math.sin(satellite.inclination);
  const cosO = Math.cos(satellite.raan);
  const sinO = Math.sin(satellite.raan);

  const eciX = radius * (cosO * cosU - sinO * sinU * cosI);
  const eciY = radius * (sinO * cosU + cosO * sinU * cosI);
  const eciZ = radius * sinU * sinI;

  const gmstCos = Math.cos(siderealAngle);
  const gmstSin = Math.sin(siderealAngle);
  target.set(
    eciX * gmstCos + eciY * gmstSin,
    -eciX * gmstSin + eciY * gmstCos,
    eciZ
  );
  return target;
}

function createPointMaterial({ size, opacity, pixelRatio, inactiveFactor = 0.32 }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMorph: { value: 0 },
      uSplit: { value: 0 },
      uSize: { value: size },
      uOpacity: { value: opacity },
      uPixelRatio: { value: pixelRatio },
      uInactiveFactor: { value: inactiveFactor }
    },
    vertexShader: `
      attribute vec3 aFlatPosition;
      attribute vec3 aColor;
      attribute float aActive;
      attribute float aVisible;
      uniform float uMorph;
      uniform float uSplit;
      uniform float uSize;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vActive;
      varying float vVisible;

      void main() {
        vec3 transformed = mix(position, aFlatPosition, uMorph);
        transformed.x +=
          sign(aFlatPosition.x) * uSplit *
          sin(3.141592653589793 * uMorph) * uMorph;
        vec4 viewPosition = modelViewMatrix * vec4(transformed, 1.0);
        gl_PointSize = aVisible > 0.5
          ? clamp(
              uSize * uPixelRatio * (3.0 / max(0.8, -viewPosition.z)),
              1.4,
              18.0
            )
          : 0.0;
        gl_Position = projectionMatrix * viewPosition;
        vColor = aColor;
        vActive = aActive;
        vVisible = aVisible;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uInactiveFactor;
      varying vec3 vColor;
      varying float vActive;
      varying float vVisible;

      void main() {
        if (vVisible <= 0.5) discard;
        vec2 point = gl_PointCoord * 2.0 - 1.0;
        float distanceToCenter = length(point);
        if (distanceToCenter > 1.0) discard;
        float core = 1.0 - smoothstep(0.12, 0.46, distanceToCenter);
        float halo = 1.0 - smoothstep(0.2, 1.0, distanceToCenter);
        float alpha = (core + halo * 0.35) * uOpacity;
        vec3 inactiveColor = vColor * uInactiveFactor;
        vec3 color = mix(inactiveColor, vColor, vActive);
        color = mix(color, vec3(1.0), core * 0.45 * vActive);
        gl_FragColor = vec4(color, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
}

function createLineMaterial(color, opacity) {
  return new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
}

// 沿「卫星所在球面」连线：两端看成同一球面上的两点，走的是球面最短路径（大圆弧）。
// amount=1 → 严丝合缝贴在这个球面上；amount=0 → 两点直连的弦线；>1 → 鼓出球面（视觉夸张用）。
function arcPointAt(from, to, t, amount, target) {
  const chordX = from.x + (to.x - from.x) * t;
  const chordY = from.y + (to.y - from.y) * t;
  const chordZ = from.z + (to.z - from.z) * t;
  if (amount <= 0) {
    target.set(chordX, chordY, chordZ);
    return target;
  }
  const lengthFrom = from.length();
  const lengthTo = to.length();
  if (lengthFrom < 1e-6 || lengthTo < 1e-6) {
    target.set(chordX, chordY, chordZ);
    return target;
  }
  const ax = from.x / lengthFrom;
  const ay = from.y / lengthFrom;
  const az = from.z / lengthFrom;
  const bx = to.x / lengthTo;
  const by = to.y / lengthTo;
  const bz = to.z / lengthTo;
  const cosine = Math.min(1, Math.max(-1, ax * bx + ay * by + az * bz));
  const theta = Math.acos(cosine);
  const radius = lengthFrom * (1 - t) + lengthTo * t;
  let arcX;
  let arcY;
  let arcZ;
  if (theta < 1e-5) {
    arcX = chordX;
    arcY = chordY;
    arcZ = chordZ;
  } else {
    // 等角度球面插值（slerp），所以折线在球面上分布均匀
    const sine = Math.sin(theta);
    const weightFrom = Math.sin((1 - t) * theta) / sine;
    const weightTo = Math.sin(t * theta) / sine;
    arcX = (ax * weightFrom + bx * weightTo) * radius;
    arcY = (ay * weightFrom + by * weightTo) * radius;
    arcZ = (az * weightFrom + bz * weightTo) * radius;
  }
  target.set(
    chordX + (arcX - chordX) * amount,
    chordY + (arcY - chordY) * amount,
    chordZ + (arcZ - chordZ) * amount
  );
  return target;
}

function createDynamicLineGeometry(maxSegments) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(maxSegments * 6);
  const attribute = new THREE.BufferAttribute(positions, 3);
  attribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', attribute);
  geometry.setDrawRange(0, 0);
  return { geometry, positions, attribute };
}

// 地面站光柱：一块「永远朝向摄像机」的软光片（billboard）。
// 早先是实体光锥 + 锥面法线做软边，但光柱在屏幕上只有几个像素宽，
// 法线方向在这么窄的范围内几乎不变，看上去只是整体变淡，看不到软边也看不到亮芯。
// 换成屏幕空间的光片后，横向衰减可以在任意宽度上铺开：
// 中间一条窄高斯 = 亮芯，外面一层宽高斯 = 边缘化开的光晕，竖向再乘高度渐隐。
function createStationPillarQuad() {
  // 单位四边形：x ∈ [-1, 1]（横向，0 = 中轴），y ∈ [0, 1]（从地面往上的高度）
  const positions = new Float32Array([
    -1, 0, 0,
    1, 0, 0,
    1, 1, 0,
    -1, 0, 0,
    1, 1, 0,
    -1, 1, 0
  ]);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.instanceCount = 0;
  return geometry;
}

export function createCommunicationSatelliteLayer({
  globeLonOffset = 0,
  seamLon = -18.5,
  morphUniform,
  splitUniform,
  pixelRatio = 1,
  sunDirection = new THREE.Vector3(0, 0, 1),
  settings
}) {
  const group = new THREE.Group();
  const useUniformHeight = () => settings.uniformOrbitHeight !== false;
  group.name = 'qianfan-communication-satellites';
  const catalog = buildQianfanCatalog();
  // 主网壳半径：默认把试验星也抬到这一层，整个星座落在同一球面上
  const uniformVisualRadius = catalog.satellites.reduce(
    (max, satellite) => Math.max(max, satellite.visualRadius),
    1
  );
  const { satellites, planes, stations } = catalog;
  const satelliteCount = satellites.length;

  const stationSpheres = stations.map((station) =>
    lonLatToVec3(station.lon, station.lat, 1.0028, globeLonOffset)
  );
  const stationFlats = stations.map(
    (station) =>
      new THREE.Vector3(lonToFlatX(station.lon, seamLon), latToFlatY(station.lat), 0.0045)
  );
  const stationEcef = stations.map((station) => station.ecef);

  const satelliteSpherePositions = new Float32Array(satelliteCount * 3);
  const satelliteFlatPositions = new Float32Array(satelliteCount * 3);
  const satelliteActive = new Float32Array(satelliteCount);
  const satelliteVisible = new Float32Array(satelliteCount).fill(1);
  const satelliteColors = new Float32Array(satelliteCount * 3);
  const satelliteEcef = satellites.map(() => new THREE.Vector3());
  const satelliteLonLat = satellites.map(() => ({ lon: 0, lat: 0 }));

  const satelliteColor = new THREE.Color(settings.satelliteColor);
  for (const satellite of satellites) {
    satelliteColors[satellite.index * 3] = satelliteColor.r;
    satelliteColors[satellite.index * 3 + 1] = satelliteColor.g;
    satelliteColors[satellite.index * 3 + 2] = satelliteColor.b;
  }

  const stationSpherePositions = new Float32Array(stations.length * 3);
  const stationFlatPositions = new Float32Array(stations.length * 3);
  const stationActive = new Float32Array(stations.length).fill(1);
  const stationVisible = new Float32Array(stations.length).fill(1);
  const stationColors = new Float32Array(stations.length * 3);
  const stationColor = new THREE.Color(settings.stationColor);
  for (let stationIndex = 0; stationIndex < stations.length; stationIndex += 1) {
    stationColors[stationIndex * 3] = stationColor.r;
    stationColors[stationIndex * 3 + 1] = stationColor.g;
    stationColors[stationIndex * 3 + 2] = stationColor.b;
  }
  stationSpherePositions.set(
    stationSpheres.flatMap((value) => [value.x, value.y, value.z])
  );
  stationFlatPositions.set(
    stationFlats.flatMap((value) => [value.x, value.y, value.z])
  );

  const satelliteGeometry = new THREE.BufferGeometry();
  satelliteGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(satelliteSpherePositions, 3).setUsage(THREE.DynamicDrawUsage)
  );
  satelliteGeometry.setAttribute(
    'aFlatPosition',
    new THREE.BufferAttribute(satelliteFlatPositions, 3).setUsage(THREE.DynamicDrawUsage)
  );
  satelliteGeometry.setAttribute(
    'aActive',
    new THREE.BufferAttribute(satelliteActive, 1).setUsage(THREE.DynamicDrawUsage)
  );
  satelliteGeometry.setAttribute(
    'aVisible',
    new THREE.BufferAttribute(satelliteVisible, 1).setUsage(THREE.DynamicDrawUsage)
  );
  satelliteGeometry.setAttribute(
    'aColor',
    new THREE.BufferAttribute(satelliteColors, 3).setUsage(THREE.DynamicDrawUsage)
  );

  const stationGeometry = new THREE.BufferGeometry();
  stationGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(stationSpherePositions, 3)
  );
  stationGeometry.setAttribute(
    'aFlatPosition',
    new THREE.BufferAttribute(stationFlatPositions, 3)
  );
  stationGeometry.setAttribute('aActive', new THREE.BufferAttribute(stationActive, 1));
  stationGeometry.setAttribute('aVisible', new THREE.BufferAttribute(stationVisible, 1));
  stationGeometry.setAttribute('aColor', new THREE.BufferAttribute(stationColors, 3));

  const satelliteMaterial = createPointMaterial({
    size: settings.pointSize,
    opacity: settings.opacity,
    pixelRatio,
    inactiveFactor: 0.32
  });
  const stationMaterial = createPointMaterial({
    size: 3,
    opacity: 0.95,
    pixelRatio,
    inactiveFactor: 1
  });
  satelliteMaterial.uniforms.uMorph = morphUniform;
  satelliteMaterial.uniforms.uSplit = splitUniform;
  stationMaterial.uniforms.uMorph = morphUniform;
  stationMaterial.uniforms.uSplit = splitUniform;

  const satellitePoints = new THREE.Points(satelliteGeometry, satelliteMaterial);
  satellitePoints.name = 'qianfan-satellite-points';
  satellitePoints.renderOrder = 7.2;
  satellitePoints.frustumCulled = false;

  const stationPoints = new THREE.Points(stationGeometry, stationMaterial);
  stationPoints.name = 'qianfan-ground-stations';
  stationPoints.renderOrder = 7.3;
  stationPoints.frustumCulled = false;

  // 着色器动画标记：单次 draw call，12 个实例各自错开相位。
  // 一个中心光点 + 两圈向外扩散的脉冲环，颜色跟随「地面站颜色」，任意缩放下都清晰。
  const stationMarkerGroup = new THREE.Group();
  stationMarkerGroup.name = 'qianfan-ground-station-markers';
  const markerGeometry = new THREE.InstancedBufferGeometry();
  // 四边形细分：序列帧要沿球面弯下去，2 个三角形只能在顶点处贴合，中间会“鼓”起来。
  const markerSegments = STATION_SURFACE_SEGMENTS;
  {
    const positions = [];
    const uvs = [];
    const indices = [];
    for (let row = 0; row <= markerSegments; row += 1) {
      for (let column = 0; column <= markerSegments; column += 1) {
        const u = column / markerSegments;
        const v = row / markerSegments;
        positions.push(u - 0.5, v - 0.5, 0);
        uvs.push(u, v);
      }
    }
    for (let row = 0; row < markerSegments; row += 1) {
      for (let column = 0; column < markerSegments; column += 1) {
        const a = row * (markerSegments + 1) + column;
        const b = a + 1;
        const c = a + markerSegments + 1;
        const d = c + 1;
        indices.push(a, b, d, a, d, c);
      }
    }
    markerGeometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(positions), 3)
    );
    markerGeometry.setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array(uvs), 2)
    );
    markerGeometry.setIndex(indices);
  }
  const markerCenters = new Float32Array(stations.length * 3);
  const markerCenterAttribute = new THREE.InstancedBufferAttribute(
    markerCenters,
    3
  );
  markerCenterAttribute.setUsage(THREE.DynamicDrawUsage);
  markerGeometry.setAttribute('aCenter', markerCenterAttribute);
  markerGeometry.setAttribute(
    'aPhase',
    new THREE.InstancedBufferAttribute(
      new Float32Array(stations.map((station, index) => index / stations.length)),
      1
    )
  );
  // 地表法线：序列帧要躺在球面/平面切平面上，而不是始终朝向摄像机。
  const markerNormals = new Float32Array(stations.length * 3);
  const markerNormalAttribute = new THREE.InstancedBufferAttribute(
    markerNormals,
    3
  );
  markerNormalAttribute.setUsage(THREE.DynamicDrawUsage);
  markerGeometry.setAttribute('aNormal', markerNormalAttribute);
  // 弯曲权重：球体模式沿球面弯（1），平面模式保持平的（0）。
  const markerBends = new Float32Array(stations.length).fill(1);
  const markerBendAttribute = new THREE.InstancedBufferAttribute(
    markerBends,
    1
  );
  markerBendAttribute.setUsage(THREE.DynamicDrawUsage);
  markerGeometry.setAttribute('aBend', markerBendAttribute);

  markerGeometry.instanceCount = stations.length;
  markerGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);

  const markerMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(settings.stationColor) },
      uColorLow: { value: new THREE.Color(settings.stationColor) },
      uColorHigh: { value: new THREE.Color(settings.stationColor) },
      uGradientPos: { value: 0.5 },
      uOpacity: { value: 1 },
      uSize: { value: settings.stationMarkerSize || STATION_MARKER_SIZE },
      uSpeed: { value: STATION_MARKER_SPEED }
    },
    vertexShader: `
      attribute vec3 aCenter;
      attribute float aPhase;
      uniform float uSize;
      varying vec2 vUv;
      varying float vPhase;

      void main() {
        vec4 viewCenter = modelViewMatrix * vec4(aCenter, 1.0);
        viewCenter.xy += position.xy * uSize;
        gl_Position = projectionMatrix * viewCenter;
        vUv = uv;
        vPhase = aPhase;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uColorLow;
      uniform vec3 uColorHigh;
      uniform float uGradientPos;
      uniform float uOpacity;
      uniform float uSpeed;
      varying vec2 vUv;
      varying float vPhase;

      void main() {
        vec2 point = vUv - 0.5;
        float distanceToCenter = length(point) * 2.0;
        if (distanceToCenter > 1.0) discard;

        float phase = uTime * uSpeed + vPhase;
        float outward = fract(phase);
        float ringRadius = mix(0.08, 1.0, outward);
        float ringWidth = mix(0.1, 0.03, outward);
        float ring = smoothstep(ringWidth, 0.0, abs(distanceToCenter - ringRadius));
        ring *= 1.0 - outward;

        float outwardSecond = fract(phase + 0.5);
        float secondRadius = mix(0.08, 1.0, outwardSecond);
        float secondWidth = mix(0.08, 0.03, outwardSecond);
        float secondRing =
          smoothstep(secondWidth, 0.0, abs(distanceToCenter - secondRadius)) *
          (1.0 - outwardSecond) * 0.55;

        float breathing = 0.82 + 0.18 * sin(uTime * 2.2 + vPhase * 6.2831);
        float halo = exp(-distanceToCenter * distanceToCenter * 5.0) * 0.55 * breathing;
        float core = smoothstep(0.2, 0.0, distanceToCenter);

        float alpha = (ring * 0.95 + secondRing + halo + core * 0.85) * uOpacity;
        // 渐变映射：按这一点的明度（发光强度）在「淡部色 → 亮部色」之间取色
        float energy = clamp(ring * 0.95 + secondRing + halo + core * 0.85, 0.0, 1.0);
        float mixT = smoothstep(uGradientPos - 0.35, uGradientPos + 0.35, energy);
        vec3 tint = mix(uColorLow, uColorHigh, mixT);
        vec3 color = mix(tint, vec3(1.0), core * 0.5);
        gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
  const stationMarkers = new THREE.Mesh(markerGeometry, markerMaterial);
  stationMarkers.name = 'qianfan-ground-station-marker-mesh';
  stationMarkers.renderOrder = 7.35;
  stationMarkers.frustumCulled = false;
  stationMarkerGroup.add(stationMarkers);
  const stationMarkerStartedAt = performance.now() / 1000;

  // AE 序列帧通道：与上面的着色器标记共用同一份实例几何（aCenter / aPhase），只换材质——
  // 单张贴图 + 单次 draw call，12 个站各自错开帧相位，不再为每站克隆一张贴图。
  const stationAtlasGroup = new THREE.Group();
  stationAtlasGroup.name = 'qianfan-ground-station-atlas';
  stationAtlasGroup.visible = false;
  const stationAtlasUniforms = {
    uMap: { value: null },
    uFrames: { value: 1 },
    uColumns: { value: 1 },
    uRows: { value: 1 },
    uFps: { value: STATION_ATLAS_FPS_FALLBACK },
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(settings.stationColor) },
    uColorLow: { value: new THREE.Color(settings.stationColor) },
    uColorHigh: { value: new THREE.Color(settings.stationColor) },
    uGradientPos: { value: 0.5 },
    uOpacity: { value: 1 },
    uGlowGain: {
      value: Number(settings.stationGlowGain) || STATION_GLOW_GAIN
    },
    uAlphaBoost: { value: STATION_ALPHA_BOOST },
    uSize: { value: settings.stationMarkerSize || STATION_SPRITE_SIZE },
    uLift: { value: STATION_SURFACE_LIFT }
  };
  let stationSheetFrames = 0;

  const stationAtlasMaterial = new THREE.ShaderMaterial({
    uniforms: stationAtlasUniforms,
    vertexShader: `
      attribute vec3 aCenter;
      attribute vec3 aNormal;
      attribute float aBend;
      attribute float aPhase;
      uniform float uSize;
      uniform float uLift;
      varying vec2 vUv;
      varying float vPhase;

      void main() {
        // 贴地显示：四边形铺在地表切平面上，再按球面法向把每个顶点投影回球面，
        // 这样整张贴图是“弯”在地表上的，而不是浮在切平面上。
        vec3 n = normalize(aNormal);
        vec3 helper = abs(n.y) > 0.98 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
        vec3 tangent = normalize(cross(helper, n));
        vec3 bitangent = normalize(cross(n, tangent));
        vec3 offset = (position.x * tangent + position.y * bitangent) * uSize;
        float radius = max(length(aCenter), 0.0001);
        vec3 planar = aCenter + offset;
        vec3 curved = normalize(aCenter + offset) * radius;
        vec3 displaced = mix(planar, curved, clamp(aBend, 0.0, 1.0));
        // 只抬起极小的一层（地球半径的千分之一量级），纯粹为了不和地表 z-fighting。
        displaced += n * (radius * uLift);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
        vUv = uv;
        vPhase = aPhase;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uFrames;
      uniform float uColumns;
      uniform float uRows;
      uniform float uFps;
      uniform float uTime;
      uniform vec3 uColor;
      uniform vec3 uColorLow;
      uniform vec3 uColorHigh;
      uniform float uGradientPos;
      uniform float uOpacity;
      uniform float uGlowGain;
      uniform float uAlphaBoost;
      varying vec2 vUv;
      varying float vPhase;

      void main() {
        float frame = mod(floor(uTime * uFps + vPhase * uFrames), uFrames);
        float column = mod(frame, uColumns);
        float row = floor(frame / uColumns);
        vec2 cellUv = vec2(
          (column + vUv.x) / uColumns,
          (row + (1.0 - vUv.y)) / uRows
        );
        // 雪碧图在打包阶段已归一成预乘 alpha（RGB 已乘过 A），所以这里直接用 RGB，
        // 配合 One/One 相加混合：淡光的贡献就是它本身的亮度，不会被 alpha 再压一次。
        vec4 texel = texture2D(uMap, cellUv);
        // 贴图按 sRGB 原值采样（不预解码），预乘色先在同一色彩空间里除回原色；
        // 如果在解码后的线性空间里除，会把淡部的亮度再压掉一大截（越淡压得越狠）。
        vec3 straight = min(texel.rgb / max(texel.a, 0.004), vec3(1.0));
        // uColor 是线性色，直接写给画布需要转回 sRGB
        // 渐变映射：按这一点的透明度/明度在「淡部色 → 亮部色」之间取色
        float density = clamp(pow(texel.a, uAlphaBoost) * uGlowGain, 0.0, 1.0);
        float mixT = smoothstep(uGradientPos - 0.35, uGradientPos + 0.35, density);
        vec3 tint = pow(mix(uColorLow, uColorHigh, mixT), vec3(0.4545));
        float alpha = pow(texel.a, uAlphaBoost) * uOpacity;
        gl_FragColor = vec4(straight * tint * uGlowGain * alpha, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    // 预乘 over（和 AE 把素材叠在画面上一致）：src=1, dst=1-srcAlpha。
    // 相加混合在亮地表上几乎看不出淡部，改成常规合成后，半透明的地方会真的以金色“盖”在地表上。
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquation: THREE.AddEquation,
    toneMapped: false
  });
  const stationAtlas = new THREE.Mesh(markerGeometry, stationAtlasMaterial);
  stationAtlas.name = 'qianfan-ground-station-atlas-mesh';
  stationAtlas.renderOrder = 7.35;
  stationAtlas.frustumCulled = false;
  stationAtlasGroup.add(stationAtlas);

  // 素材自带 fps，播放速度用乘子调（面板「地面站动画速度」）
  let stationAtlasBaseFps = 0;
  const applyStationSpeed = () => {
    const raw = Number(settings.stationAnimSpeed);
    const speed = Number.isFinite(raw) && raw > 0 ? raw : 1;
    if (stationAtlasBaseFps > 0) stationAtlasUniforms.uFps.value = stationAtlasBaseFps * speed;
  };

  const setupStationSheet = (uniforms, texture, manifest) => {
    texture.flipY = false;
    // 不预解码：预乘色在 sRGB 空间里除 alpha 才拿得回原色
    texture.colorSpace = THREE.NoColorSpace;
    // 预乘数据的 mipmap 平均是正确的；开着它，缩小到十几个像素时淡光才不会闪烁丢失。
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 4;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    const frames = Math.max(1, Math.round(Number(manifest.frames) || 1));
    uniforms.uMap.value = texture;
    uniforms.uFrames.value = frames;
    uniforms.uColumns.value = Math.max(
      1,
      Math.round(Number(manifest.columns) || 1)
    );
    uniforms.uRows.value = Math.max(
      1,
      Math.round(Number(manifest.rows) || 1)
    );
    uniforms.uFps.value =
      Number(manifest.fps) > 0 ? Number(manifest.fps) : STATION_ATLAS_FPS_FALLBACK;
    stationAtlasBaseFps = uniforms.uFps.value;
    applyStationSpeed();
    texture.needsUpdate = true;
    return frames;
  };

  // 素材信息由 scripts/pack-ground-station-sprite.py 写进数据模块（静态 import，不探测、不产生 404）。
  // 贴图必须带版本号：静态资源默认 public, max-age=3600，换了雪碧图却沿用旧 URL 时，
  // 浏览器会拿回旧图，而清单里的帧数/行列已经是新的 —— 行列对不上就会把相邻几格一起采出来
  // （用户看到的“一个站点同时出现三张/三圈”就是这么来的）。版本号从清单派生，换素材自动变。
  const stationSheetVersion = (manifest) => {
    // 优先用打包脚本写的内容指纹：帧数/行列没变、只是画面变了也能换 URL
    if (manifest.digest) return String(manifest.digest);
    return [
      Math.max(1, Math.round(Number(manifest.frames) || 1)),
      Math.max(1, Math.round(Number(manifest.columns) || 1)),
      Math.max(1, Math.round(Number(manifest.rows) || 1)),
      Number(manifest.fps) || 0
    ].join('-');
  };
  let stationSheetUrl = null;
  if (GROUND_STATION_SPRITE && GROUND_STATION_SPRITE.file) {
    stationSheetUrl = `${STATION_SPRITE_BASE}${GROUND_STATION_SPRITE.file}?v=${stationSheetVersion(GROUND_STATION_SPRITE)}`;
    new THREE.TextureLoader().load(
      stationSheetUrl,
      (texture) => {
        stationSheetFrames = setupStationSheet(stationAtlasUniforms, texture, GROUND_STATION_SPRITE);
      },
      undefined,
      () => {}
    );
  }


  const maxGroundSegments = stations.length * 6;
  const maxInterSegments =
    satelliteCount * NEIGHBORS_PER_SATELLITE * 2 * INTER_LINK_SEGMENTS;
  const groundLineData = createDynamicLineGeometry(maxGroundSegments);
  const interLineData = createDynamicLineGeometry(maxInterSegments);
  // 圆弧插值用的复用缓冲，避免每帧 new Vector3
  const interLinkEnds = new Float32Array(6);
  const linkStart = new THREE.Vector3();
  const linkEnd = new THREE.Vector3();
  const arcA = new THREE.Vector3();
  const arcB = new THREE.Vector3();
  // 验收用：记录第一条星间链路的两个端点和弧线中点
  const linkSample = {
    from: new THREE.Vector3(),
    to: new THREE.Vector3(),
    mid: new THREE.Vector3(),
    radii: []
  };
  const interLineColors = new Float32Array(maxInterSegments * 6);
  interLineData.geometry.setAttribute(
    'color',
    new THREE.BufferAttribute(interLineColors, 3).setUsage(THREE.DynamicDrawUsage)
  );
  const groundLineMaterial = createLineMaterial(
    settings.groundLineColor || settings.lineColor,
    settings.lineOpacity
  );
  const interLineMaterial = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: settings.lineOpacity * 0.82,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
  const groundLines = new THREE.LineSegments(groundLineData.geometry, groundLineMaterial);
  groundLines.name = 'qianfan-ground-links';
  groundLines.renderOrder = 7;
  groundLines.frustumCulled = false;
  const interLines = new THREE.LineSegments(interLineData.geometry, interLineMaterial);
  interLines.name = 'qianfan-inter-satellite-links';
  interLines.renderOrder = 6.9;
  interLines.frustumCulled = false;

  // 地面站三角面：每个站 + 它最近的两颗卫星 = 三个点，把这三条链路围成的三角填充成半透明面。
  // 三条边都是直边（两点直连的弦线），所以一个站就是一个平面三角形，容量就是站数。
  const stationTriangleGeometry = new THREE.BufferGeometry();
  const maxStationTriangles = stations.length;
  const stationTrianglePositions = new Float32Array(maxStationTriangles * 9);
  const stationTriangleAttribute = new THREE.BufferAttribute(stationTrianglePositions, 3);
  stationTriangleAttribute.setUsage(THREE.DynamicDrawUsage);
  stationTriangleGeometry.setAttribute('position', stationTriangleAttribute);
  stationTriangleGeometry.setDrawRange(0, 0);
  const stationTriangleMaterial = new THREE.MeshBasicMaterial({
    color: settings.groundLineColor || settings.lineColor,
    transparent: true,
    opacity: Number.isFinite(Number(settings.stationTriangleOpacity))
      ? Number(settings.stationTriangleOpacity)
      : 0.18,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    toneMapped: false
  });
  const stationTriangles = new THREE.Mesh(
    stationTriangleGeometry,
    stationTriangleMaterial
  );
  stationTriangles.name = 'qianfan-station-triangles';
  stationTriangles.renderOrder = 6.8;
  stationTriangles.frustumCulled = false;
  stationTriangles.visible = Boolean(settings.showStationTriangle);
  let stationTriangleCount = 0;

  // 每个地面站一根光柱：一块朝向摄像机的软光片，从地表沿法线立起来。
  // 实例属性只有「底边中心」和「朝上方向」，面朝摄像机的那一半在顶点着色器里算，
  // 所以每帧只更新 12 组向量，1 次 draw call、每站 2 个三角形。
  const stationPillarGeometry = createStationPillarQuad();
  const pillarOrigins = new Float32Array(stations.length * 3);
  const pillarUps = new Float32Array(stations.length * 3);
  const pillarOriginAttribute = new THREE.InstancedBufferAttribute(pillarOrigins, 3);
  const pillarUpAttribute = new THREE.InstancedBufferAttribute(pillarUps, 3);
  pillarOriginAttribute.setUsage(THREE.DynamicDrawUsage);
  pillarUpAttribute.setUsage(THREE.DynamicDrawUsage);
  stationPillarGeometry.setAttribute('aOrigin', pillarOriginAttribute);
  stationPillarGeometry.setAttribute('aUp', pillarUpAttribute);
  stationPillarGeometry.instanceCount = stations.length;
  const stationPillarMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(settings.stationColor) },
      uColorLow: { value: new THREE.Color(settings.stationColor) },
      uColorHigh: { value: new THREE.Color(settings.stationColor) },
      uGradientPos: { value: 0.5 },
      uOpacity: {
        value: Number.isFinite(Number(settings.stationPillarOpacity))
          ? Number(settings.stationPillarOpacity)
          : STATION_PILLAR_OPACITY
      },
      // 柔和度：光晕横向高斯的宽度（越大越宽、边缘化得越开）
      uSoftness: {
        value: Number.isFinite(Number(settings.stationPillarSoftness))
          ? Number(settings.stationPillarSoftness)
          : STATION_PILLAR_SOFTNESS
      },
      uWidth: { value: STATION_PILLAR_WIDTH },
      uHeight: { value: STATION_PILLAR_HEIGHT },
      uHalo: { value: STATION_PILLAR_HALO }
    },
    vertexShader: `
      attribute vec3 aOrigin;
      attribute vec3 aUp;
      uniform float uWidth;
      uniform float uHeight;
      uniform float uHalo;
      varying float vLateral;
      varying float vHeight;
      void main() {
        // 先在观察空间里把光片转成「正对摄像机」：竖轴 = 光柱朝上方向在观察空间的投影，
        // 横轴 = 竖轴 × 指向摄像机的方向，于是不管视角怎么转，光片永远正面朝人。
        vec4 viewOrigin = modelViewMatrix * vec4(aOrigin, 1.0);
        vec3 up = normalize(mat3(modelViewMatrix) * aUp);
        vec3 toCamera = normalize(-viewOrigin.xyz);
        vec3 right = cross(up, toCamera);
        float rightLength = length(right);
        right = rightLength > 1e-5 ? right / rightLength : vec3(1.0, 0.0, 0.0);
        // 光片半宽 = 核心粗细 × uHalo：亮芯只占其中窄窄一条，其余全是化开的光晕
        vec4 viewPosition = viewOrigin
          + vec4(right * (position.x * uWidth * uHalo) + up * (position.y * uHeight), 0.0);
        vLateral = position.x;
        vHeight = position.y;
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform vec3 uColorLow;
      uniform vec3 uColorHigh;
      uniform float uGradientPos;
      uniform float uOpacity;
      uniform float uSoftness;
      varying float vLateral;
      varying float vHeight;
      void main() {
        float lateral = vLateral;
        float lateral2 = lateral * lateral;
        // 柔和度 → 光晕高斯的宽度：0.4 以上是「软边」区间（0.4 最紧、3.5 最散），
        // 0～0.4 是后加的「更硬」区间（0 = 只剩亮芯，几乎看不到光晕），两段在 0.4 处连续
        float softT = clamp((uSoftness - 0.4) / 3.1, 0.0, 1.0);
        float haloSigma = uSoftness < 0.4
          ? mix(0.055, 0.16, clamp(uSoftness / 0.4, 0.0, 1.0))
          : mix(0.16, 0.62, softT);
        float halo = exp(-lateral2 / (haloSigma * haloSigma));
        // 到光片边缘一定收到 0，避免出现硬切口
        halo *= 1.0 - smoothstep(0.82, 1.0, abs(lateral));
        float core = exp(-lateral2 / 0.01);
        float height = clamp(vHeight, 0.0, 1.0);
        float heightFade = pow(1.0 - height, 1.55);
        // 底部再压一个热斑，读起来是「下方核心在发光」
        float baseGlow = 1.0 + 0.85 * exp(-height * 11.0);
        float alpha = (halo * 0.5 + core * 0.95) * heightFade * baseGlow * uOpacity;
        alpha = clamp(alpha, 0.0, 1.0);
        if (alpha < 0.003) discard;
        // 渐变映射：按这一点的明度（发光强度）在「淡部色 → 亮部色」之间取色
        float energy = clamp((halo * 0.5 + core * 0.95) * heightFade * baseGlow * 0.7, 0.0, 1.0);
        float mixT = smoothstep(uGradientPos - 0.35, uGradientPos + 0.35, energy);
        vec3 tint = mix(uColorLow, uColorHigh, mixT);
        gl_FragColor = vec4(mix(tint, vec3(1.0), core * 0.45), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
  const stationPillarMesh = new THREE.Mesh(stationPillarGeometry, stationPillarMaterial);
  stationPillarMesh.name = 'qianfan-station-pillars';
  stationPillarMesh.renderOrder = 7.1;
  stationPillarMesh.frustumCulled = false;
  stationPillarMesh.visible = settings.showStationPillar !== false;
  // 验收用：把光片的形状参数报出来，方便核对「软边 + 亮芯」是否按预期生效
  const stationPillarProfile = {
    style: 'billboard-glow',
    triangles: 2 * stations.length,
    coreSigma: 0.1,
    haloSigmaRange: [0.055, 0.62],
    haloHalfWidthFactor: STATION_PILLAR_HALO,
    lift: STATION_PILLAR_LIFT
  };

  // 每帧复用：当前站已经画出来的卫星位置（最多取 2 个，其余用不上）
  const stationTriangleSats = [];
  const triangleScratch = new Float32Array(3);
  const triangleStation = new THREE.Vector3();
  const triangleLeft = new THREE.Vector3();
  const triangleRight = new THREE.Vector3();
  // 验收用：记录第一个三角面的三个角点和直边中点（中点的地心距应低于卫星球壳，说明边是直的）
  const triangleSample = {
    station: new THREE.Vector3(),
    left: new THREE.Vector3(),
    right: new THREE.Vector3(),
    arcMid: new THREE.Vector3(),
    valid: false
  };

  const orbitPlanesGeometry = new THREE.BufferGeometry();
  const orbitPlanePositions = new Float32Array(
    planes.length * ORBIT_PLANE_SEGMENTS * 6
  );
  const orbitPlaneAttribute = new THREE.BufferAttribute(orbitPlanePositions, 3);
  orbitPlaneAttribute.setUsage(THREE.DynamicDrawUsage);
  orbitPlanesGeometry.setAttribute('position', orbitPlaneAttribute);
  orbitPlanesGeometry.setDrawRange(0, 0);
  const orbitPlanesMaterial = new THREE.LineBasicMaterial({
    color: settings.orbitColor || settings.satelliteColor,
    transparent: true,
    opacity: settings.orbitPlaneOpacity,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
  const orbitPlanes = new THREE.LineSegments(
    orbitPlanesGeometry,
    orbitPlanesMaterial
  );
  orbitPlanes.name = 'qianfan-orbit-planes';
  orbitPlanes.renderOrder = 6.3;
  orbitPlanes.frustumCulled = false;

  const satelliteModels = createSatelliteModelInstances({
    count: satelliteCount, morphUniform, sunDirection
  });
  group.add(
    orbitPlanes,
    interLines,
    groundLines,
    stationTriangles,
    stationPillarMesh,
    satellitePoints,
    stationPoints,
    stationMarkerGroup,
    stationAtlasGroup,
    satelliteModels.group
  );

  const firstEpochSeconds = satellites.reduce(
    (earliest, satellite) => Math.min(earliest, satellite.epochSeconds),
    Infinity
  );
  const baseTimestampMs = Math.max(
    Date.now(),
    (Number.isFinite(firstEpochSeconds) ? firstEpochSeconds : Date.now() / 1000) * 1000
  );
  let simulatedSeconds = 0;
  let lastUpdate = 0;
  let lastMorph = -1;
  let activeSatelliteCount = 0;
  let groundLinkCount = 0;
  let interLinkCount = 0;
  let interLinkSegmentCount = 0;
  let lastArcAmount = 0;
  let linkPairs = [];
  let lastLinkRebuildSimSeconds = -Infinity;
  let lastLinkRebuildWall = -Infinity;

  const linkColorBase = new THREE.Color(settings.lineColor);
  const linkColor = new THREE.Color();

  const writeMorphedPosition = (target, offset, sphere, flat, morph, split) => {
    target[offset] =
      THREE.MathUtils.lerp(sphere.x, flat.x, morph) +
      Math.sign(flat.x) * split * Math.sin(Math.PI * morph) * morph;
    target[offset + 1] = THREE.MathUtils.lerp(sphere.y, flat.y, morph);
    target[offset + 2] = THREE.MathUtils.lerp(sphere.z, flat.z, morph);
  };

  const rebuildLinkPairs = (now) => {
    if (
      now - lastLinkRebuildWall < LINK_REBUILD_WALL_MS ||
      simulatedSeconds - lastLinkRebuildSimSeconds < LINK_REBUILD_SIM_SECONDS
    ) {
      return;
    }
    lastLinkRebuildWall = now;
    lastLinkRebuildSimSeconds = simulatedSeconds;

    const limit = Math.max(1, Number(settings.interLinkRange) || 0);
    const limitSquared = limit * limit;
    const seen = new Set();
    const pairs = [];
    for (let left = 0; left < satelliteCount; left += 1) {
      const origin = satelliteEcef[left];
      const best = [];
      for (let right = 0; right < satelliteCount; right += 1) {
        if (right === left) continue;
        const distanceSquared = origin.distanceToSquared(satelliteEcef[right]);
        if (distanceSquared > limitSquared) continue;
        if (best.length < NEIGHBORS_PER_SATELLITE) {
          best.push({ index: right, distanceSquared });
          best.sort((a, b) => a.distanceSquared - b.distanceSquared);
        } else if (distanceSquared < best[best.length - 1].distanceSquared) {
          best[best.length - 1] = { index: right, distanceSquared };
          best.sort((a, b) => a.distanceSquared - b.distanceSquared);
        }
      }
      for (const neighbor of best) {
        const low = Math.min(left, neighbor.index);
        const high = Math.max(left, neighbor.index);
        const key = `${low}:${high}`;
        if (seen.has(key)) continue;
        seen.add(key);
        pairs.push([low, high]);
      }
    }
    linkPairs = pairs;
  };

  const updateOrbitPlanes = (morph, split, siderealAngle) => {
    orbitPlanes.visible =
      settings.showOrbitPlanes !== false && Boolean(planes.length);
    orbitPlanesMaterial.opacity = settings.orbitPlaneOpacity;
    if (!orbitPlanes.visible) return;

    let segmentIndex = 0;
    for (const plane of planes) {
      if (plane.count < 3) continue;
      const orbitalRadius = EARTH_RADIUS_KM + plane.altitude;
      for (let step = 0; step < ORBIT_PLANE_SEGMENTS; step += 1) {
        for (const angle of [
          (step / ORBIT_PLANE_SEGMENTS) * TWO_PI,
          ((step + 1) / ORBIT_PLANE_SEGMENTS) * TWO_PI
        ]) {
          const inPlaneX = orbitalRadius * Math.cos(angle);
          const inPlaneY = orbitalRadius * Math.sin(angle);
          const tiltedY = inPlaneY * Math.cos(plane.inclination);
          const tiltedZ = inPlaneY * Math.sin(plane.inclination);
          const raanCos = Math.cos(plane.raan);
          const raanSin = Math.sin(plane.raan);
          const eciX = inPlaneX * raanCos - tiltedY * raanSin;
          const eciY = inPlaneX * raanSin + tiltedY * raanCos;
          const eciZ = tiltedZ;
          const gmstCos = Math.cos(siderealAngle);
          const gmstSin = Math.sin(siderealAngle);
          const ecefX = eciX * gmstCos + eciY * gmstSin;
          const ecefY = -eciX * gmstSin + eciY * gmstCos;
          const lon = normalizeLongitude(Math.atan2(ecefY, ecefX) * RAD2DEG);
          const lat = Math.asin(eciZ / orbitalRadius) * RAD2DEG;
          const planeVisualRadius = useUniformHeight()
            ? uniformVisualRadius
            : plane.visualRadius;
          const sphere = lonLatToVec3(lon, lat, planeVisualRadius, globeLonOffset);
          const flat = new THREE.Vector3(
            lonToFlatX(lon, seamLon),
            latToFlatY(lat),
            0.017 + (planeVisualRadius - 1) * 0.05
          );
          writeMorphedPosition(
            orbitPlanePositions,
            segmentIndex * 3,
            sphere,
            flat,
            morph,
            split
          );
          segmentIndex += 1;
        }
      }
    }
    orbitPlanesGeometry.setDrawRange(0, segmentIndex);
    orbitPlaneAttribute.needsUpdate = true;
  };

  const updateStationMarkers = (morph) => {
    const showAnimation = settings.showStationSprite !== false;
    const useSheet = showAnimation && stationSheetFrames > 0;
    stationAtlasGroup.visible = useSheet;
    stationMarkerGroup.visible = showAnimation && !useSheet;
    stationPoints.visible = !showAnimation;
    if (!showAnimation) return;
    const split = splitUniform.value;
    const elapsed = performance.now() / 1000 - stationMarkerStartedAt;
    for (let index = 0; index < stations.length; index += 1) {
      const sphere = stationSpheres[index];
      const flat = stationFlats[index];
      markerCenters[index * 3] =
        THREE.MathUtils.lerp(sphere.x, flat.x, morph) +
        Math.sign(flat.x) * split * Math.sin(Math.PI * morph) * morph;
      markerCenters[index * 3 + 1] = THREE.MathUtils.lerp(sphere.y, flat.y, morph);
      markerCenters[index * 3 + 2] = THREE.MathUtils.lerp(sphere.z, flat.z, morph);
      // 法线：球体取半径方向，平面取 +Z，随形变插值后再归一化。
      const sphereLength = Math.hypot(sphere.x, sphere.y, sphere.z) || 1;
      const nx = THREE.MathUtils.lerp(sphere.x / sphereLength, 0, morph);
      const ny = THREE.MathUtils.lerp(sphere.y / sphereLength, 0, morph);
      const nz = THREE.MathUtils.lerp(sphere.z / sphereLength, 1, morph);
      const normalLength = Math.hypot(nx, ny, nz) || 1;
      markerNormals[index * 3] = nx / normalLength;
      markerNormals[index * 3 + 1] = ny / normalLength;
      markerNormals[index * 3 + 2] = nz / normalLength;
      // 球体模式沿球面弯，平面模式展平
      markerBends[index] = Math.min(1, Math.max(0, 1 - morph));
    }
    markerCenterAttribute.needsUpdate = true;
    markerNormalAttribute.needsUpdate = true;
    markerBendAttribute.needsUpdate = true;
    markerMaterial.uniforms.uTime.value = elapsed;
    stationAtlasUniforms.uTime.value = elapsed;
  };

  // 光柱跟着形变走：底边中心 = 站点位置（沿法线抬起一点点避免和地表打架），
  // 朝上方向 = 球体半径方向 → 平面 +Z，和地面站标记用的是同一套插值。
  const updateStationPillars = (morph) => {
    const visible = settings.showStationPillar !== false;
    stationPillarMesh.visible = visible;
    if (!visible) return;
    const split = splitUniform.value;
    const heightSetting = Number(settings.stationPillarHeight);
    const widthSetting = Number(settings.stationPillarWidth);
    const height = Number.isFinite(heightSetting)
      ? Math.max(0.001, heightSetting)
      : STATION_PILLAR_HEIGHT;
    const width = Number.isFinite(widthSetting)
      ? Math.max(0.0005, widthSetting)
      : STATION_PILLAR_WIDTH;
    stationPillarMaterial.uniforms.uHeight.value = height;
    stationPillarMaterial.uniforms.uWidth.value = width;
    for (let index = 0; index < stations.length; index += 1) {
      const sphere = stationSpheres[index];
      const flat = stationFlats[index];
      const sphereLength = Math.hypot(sphere.x, sphere.y, sphere.z) || 1;
      const nx = THREE.MathUtils.lerp(sphere.x / sphereLength, 0, morph);
      const ny = THREE.MathUtils.lerp(sphere.y / sphereLength, 0, morph);
      const nz = THREE.MathUtils.lerp(sphere.z / sphereLength, 1, morph);
      const normalLength = Math.hypot(nx, ny, nz) || 1;
      const ux = nx / normalLength;
      const uy = ny / normalLength;
      const uz = nz / normalLength;
      const offset = index * 3;
      pillarOrigins[offset] =
        THREE.MathUtils.lerp(sphere.x, flat.x, morph) +
          Math.sign(flat.x) * split * Math.sin(Math.PI * morph) * morph +
          ux * STATION_PILLAR_LIFT;
      pillarOrigins[offset + 1] =
        THREE.MathUtils.lerp(sphere.y, flat.y, morph) + uy * STATION_PILLAR_LIFT;
      pillarOrigins[offset + 2] =
        THREE.MathUtils.lerp(sphere.z, flat.z, morph) + uz * STATION_PILLAR_LIFT;
      pillarUps[offset] = ux;
      pillarUps[offset + 1] = uy;
      pillarUps[offset + 2] = uz;
    }
    pillarOriginAttribute.needsUpdate = true;
    pillarUpAttribute.needsUpdate = true;
  };

  const update = (delta, force = false) => {
    simulatedSeconds += Math.max(0, Number(delta) || 0) * settings.timeScale;
    const morph = morphUniform.value;
    updateStationMarkers(morph);
    updateStationPillars(morph);
    const now = performance.now();
    const morphChanged = Math.abs(morph - lastMorph) > 0.0015;
    if (!force && !morphChanged && now - lastUpdate < 120) return;
    lastUpdate = now;
    lastMorph = morph;
    const split = splitUniform.value;
    const timestamp = baseTimestampMs + simulatedSeconds * 1000;
    const siderealAngle = gmstRadians(timestamp);

    satelliteActive.fill(0);
    const activeCandidatesByStation = stations.map(() => []);

    for (const satellite of satellites) {
      satelliteEcefAt(
        satellite,
        timestamp / 1000,
        siderealAngle,
        satelliteEcef[satellite.index]
      );
      const ecef = satelliteEcef[satellite.index];
      const lon = normalizeLongitude(Math.atan2(ecef.y, ecef.x) * RAD2DEG);
      const lat = Math.asin(ecef.z / ecef.length()) * RAD2DEG;
      satelliteLonLat[satellite.index] = { lon, lat };

      const satelliteVisualRadius = useUniformHeight()
        ? uniformVisualRadius
        : satellite.visualRadius;
      const sphere = lonLatToVec3(lon, lat, satelliteVisualRadius, globeLonOffset);
      const flat = new THREE.Vector3(
        lonToFlatX(lon, seamLon),
        latToFlatY(lat),
        0.018 + (satelliteVisualRadius - 1) * 0.05
      );
      satelliteSpherePositions[satellite.index * 3] = sphere.x;
      satelliteSpherePositions[satellite.index * 3 + 1] = sphere.y;
      satelliteSpherePositions[satellite.index * 3 + 2] = sphere.z;
      satelliteFlatPositions[satellite.index * 3] = flat.x;
      satelliteFlatPositions[satellite.index * 3 + 1] = flat.y;
      satelliteFlatPositions[satellite.index * 3 + 2] = flat.z;
    }

    updateOrbitPlanes(morph, split, siderealAngle);

    stationTriangleSats.length = 0;
    triangleSample.valid = false;

    for (let stationIndex = 0; stationIndex < stations.length; stationIndex += 1) {
      const stationEcefPosition = stationEcef[stationIndex];
      const up = stationEcefPosition.clone().normalize();
      const candidates = [];
      for (const satellite of satellites) {
        const satellitePosition = satelliteEcef[satellite.index];
        const lineOfSight = satellitePosition.clone().sub(stationEcefPosition);
        const elevation =
          Math.asin(
            THREE.MathUtils.clamp(lineOfSight.normalize().dot(up), -1, 1)
          ) * RAD2DEG;
        if (elevation < settings.minElevation) continue;
        candidates.push({
          satellite,
          elevation,
          distance: satellitePosition.distanceTo(stationEcefPosition)
        });
      }
      candidates.sort((left, right) => right.elevation - left.elevation);
      for (const candidate of candidates) {
        satelliteActive[candidate.satellite.index] = 1;
      }
      activeCandidatesByStation[stationIndex] = candidates.slice(
        0,
        settings.maxGroundLinks
      );
    }

    let groundSegmentCount = 0;
    stationTriangleCount = 0;
    for (let stationIndex = 0; stationIndex < stations.length; stationIndex += 1) {
      stationTriangleSats.length = 0;
      for (const candidate of activeCandidatesByStation[stationIndex]) {
        const satellite = candidate.satellite;
        const sphere = new THREE.Vector3(
          satelliteSpherePositions[satellite.index * 3],
          satelliteSpherePositions[satellite.index * 3 + 1],
          satelliteSpherePositions[satellite.index * 3 + 2]
        );
        const flat = new THREE.Vector3(
          satelliteFlatPositions[satellite.index * 3],
          satelliteFlatPositions[satellite.index * 3 + 1],
          satelliteFlatPositions[satellite.index * 3 + 2]
        );
        if (
          morph > 0.5 &&
          Math.abs(stationFlats[stationIndex].x - flat.x) > 1.05
        ) {
          continue;
        }
        writeMorphedPosition(
          groundLineData.positions,
          groundSegmentCount * 6,
          stationSpheres[stationIndex],
          stationFlats[stationIndex],
          morph,
          split
        );
        writeMorphedPosition(
          groundLineData.positions,
          groundSegmentCount * 6 + 3,
          sphere,
          flat,
          morph,
          split
        );
        groundSegmentCount += 1;
        if (stationTriangleSats.length < 2) {
          stationTriangleSats.push({ sphere, flat });
        }
      }
      // 两个卫星都画出来了才围得成三角形；点顺序不影响（材质双面）。
      // 三条边全部是直边：站到两颗卫星是地面链路本身的直线弦，卫星到卫星也是两点直连（不再走大圆弧）。
      if (
        stationTriangleSats.length === 2 &&
        stationTriangleCount < maxStationTriangles
      ) {
        writeMorphedPosition(
          triangleScratch,
          0,
          stationSpheres[stationIndex],
          stationFlats[stationIndex],
          morph,
          split
        );
        triangleStation.fromArray(triangleScratch, 0);
        writeMorphedPosition(
          triangleScratch,
          0,
          stationTriangleSats[0].sphere,
          stationTriangleSats[0].flat,
          morph,
          split
        );
        triangleLeft.fromArray(triangleScratch, 0);
        writeMorphedPosition(
          triangleScratch,
          0,
          stationTriangleSats[1].sphere,
          stationTriangleSats[1].flat,
          morph,
          split
        );
        triangleRight.fromArray(triangleScratch, 0);
        const base = stationTriangleCount * 9;
        stationTrianglePositions[base] = triangleStation.x;
        stationTrianglePositions[base + 1] = triangleStation.y;
        stationTrianglePositions[base + 2] = triangleStation.z;
        stationTrianglePositions[base + 3] = triangleLeft.x;
        stationTrianglePositions[base + 4] = triangleLeft.y;
        stationTrianglePositions[base + 5] = triangleLeft.z;
        stationTrianglePositions[base + 6] = triangleRight.x;
        stationTrianglePositions[base + 7] = triangleRight.y;
        stationTrianglePositions[base + 8] = triangleRight.z;
        if (!triangleSample.valid) {
          triangleSample.station.copy(triangleStation);
          triangleSample.left.copy(triangleLeft);
          triangleSample.right.copy(triangleRight);
          // 直边中点：地心距应低于卫星球壳，用它证明这条边没有鼓成弧
          triangleSample.arcMid.copy(triangleLeft).add(triangleRight).multiplyScalar(0.5);
          triangleSample.valid = true;
        }
        stationTriangleCount += 1;
      }
    }
    stationTriangleGeometry.setDrawRange(0, stationTriangleCount * 3);
    stationTriangleAttribute.needsUpdate = true;

    rebuildLinkPairs(now);

    linkColor.copy(linkColorBase).lerp(satelliteColor, 0.25);
    let interSegmentCount = 0;
    let interLinkPairCount = 0;
    const linkLimit = Math.max(1, Number(settings.interLinkRange) || 0);
    // 星间链路画成「同心圆弧」：圆心在地心、半径取卫星所在球壳，曲率和地表同源，
    // 所以看上去是绕着地球弯的，不是一刀直的弦线。平面展开（morph→1）时曲率淡出成直线。
    const linkCurve = Number(settings.interLinkCurve);
    const arcAmount =
      Math.max(0, Math.min(1, 1 - morph)) * Math.max(0, Number.isFinite(linkCurve) ? linkCurve : 1);
    lastArcAmount = arcAmount;
    for (const [leftIndex, rightIndex] of linkPairs) {
      const distance = satelliteEcef[leftIndex].distanceTo(
        satelliteEcef[rightIndex]
      );
      if (distance > linkLimit) continue;
      if (
        morph > 0.5 &&
        Math.abs(
          satelliteFlatPositions[leftIndex * 3] -
          satelliteFlatPositions[rightIndex * 3]
        ) > 1.05
      ) {
        continue;
      }
      const leftSphere = new THREE.Vector3(
        satelliteSpherePositions[leftIndex * 3],
        satelliteSpherePositions[leftIndex * 3 + 1],
        satelliteSpherePositions[leftIndex * 3 + 2]
      );
      const leftFlat = new THREE.Vector3(
        satelliteFlatPositions[leftIndex * 3],
        satelliteFlatPositions[leftIndex * 3 + 1],
        satelliteFlatPositions[leftIndex * 3 + 2]
      );
      const rightSphere = new THREE.Vector3(
        satelliteSpherePositions[rightIndex * 3],
        satelliteSpherePositions[rightIndex * 3 + 1],
        satelliteSpherePositions[rightIndex * 3 + 2]
      );
      const rightFlat = new THREE.Vector3(
        satelliteFlatPositions[rightIndex * 3],
        satelliteFlatPositions[rightIndex * 3 + 1],
        satelliteFlatPositions[rightIndex * 3 + 2]
      );
      writeMorphedPosition(
        interLinkEnds,
        0,
        leftSphere,
        leftFlat,
        morph,
        split
      );
      writeMorphedPosition(
        interLinkEnds,
        3,
        rightSphere,
        rightFlat,
        morph,
        split
      );
      linkStart.fromArray(interLinkEnds, 0);
      linkEnd.fromArray(interLinkEnds, 3);
      for (let step = 0; step < INTER_LINK_SEGMENTS; step += 1) {
        arcPointAt(linkStart, linkEnd, step / INTER_LINK_SEGMENTS, arcAmount, arcA);
        arcPointAt(linkStart, linkEnd, (step + 1) / INTER_LINK_SEGMENTS, arcAmount, arcB);
        if (interLinkPairCount === 0) {
          if (step === 0) {
            linkSample.radii.length = 0;
            linkSample.from.copy(linkStart);
            linkSample.to.copy(linkEnd);
          }
          linkSample.radii.push(+arcA.length().toFixed(4));
          if (step === INTER_LINK_SEGMENTS - 1) {
            linkSample.radii.push(+arcB.length().toFixed(4));
          }
          if (step === INTER_LINK_SEGMENTS / 2 - 1) {
            linkSample.mid.copy(arcB);
          }
        }
        const positionOffset = interSegmentCount * 6;
        interLineData.positions[positionOffset] = arcA.x;
        interLineData.positions[positionOffset + 1] = arcA.y;
        interLineData.positions[positionOffset + 2] = arcA.z;
        interLineData.positions[positionOffset + 3] = arcB.x;
        interLineData.positions[positionOffset + 4] = arcB.y;
        interLineData.positions[positionOffset + 5] = arcB.z;
        for (let vertex = 0; vertex < 2; vertex += 1) {
          const colorOffset = interSegmentCount * 6 + vertex * 3;
          interLineColors[colorOffset] = linkColor.r;
          interLineColors[colorOffset + 1] = linkColor.g;
          interLineColors[colorOffset + 2] = linkColor.b;
        }
        interSegmentCount += 1;
      }
      interLinkPairCount += 1;
    }


    satelliteModels.update({
      sphere: satelliteSpherePositions, flat: satelliteFlatPositions,
      active: satelliteActive, morph, split, settings
    });
    satellitePoints.visible = !satelliteModels.getStatus().ready;
    satelliteGeometry.attributes.position.needsUpdate = true;
    satelliteGeometry.attributes.aFlatPosition.needsUpdate = true;
    satelliteGeometry.attributes.aActive.needsUpdate = true;
    satelliteGeometry.attributes.aVisible.needsUpdate = true;
    groundLineData.geometry.setDrawRange(0, groundSegmentCount * 2);
    interLineData.geometry.setDrawRange(0, interSegmentCount * 2);
    groundLineData.attribute.needsUpdate = true;
    interLineData.attribute.needsUpdate = true;
    interLineData.geometry.attributes.color.needsUpdate = true;
    activeSatelliteCount = satelliteActive.reduce((total, value) => total + value, 0);
    groundLinkCount = groundSegmentCount;
    interLinkCount = interLinkPairCount;
    interLinkSegmentCount = interSegmentCount;
  };

  const applySettings = (nextSettings) => {
    Object.assign(settings, nextSettings);
    group.visible = Boolean(nextSettings.visible);
    satelliteMaterial.uniforms.uSize.value = nextSettings.pointSize;
    satelliteMaterial.uniforms.uOpacity.value = nextSettings.opacity;

    const nextSatelliteColor = new THREE.Color(nextSettings.satelliteColor);
    for (const satellite of satellites) {
      satelliteColors[satellite.index * 3] = nextSatelliteColor.r;
      satelliteColors[satellite.index * 3 + 1] = nextSatelliteColor.g;
      satelliteColors[satellite.index * 3 + 2] = nextSatelliteColor.b;
    }
    satelliteGeometry.attributes.aColor.needsUpdate = true;

    const nextStationColor = new THREE.Color(nextSettings.stationColor);
    for (let stationIndex = 0; stationIndex < stations.length; stationIndex += 1) {
      stationColors[stationIndex * 3] = nextStationColor.r;
      stationColors[stationIndex * 3 + 1] = nextStationColor.g;
      stationColors[stationIndex * 3 + 2] = nextStationColor.b;
    }
    stationGeometry.attributes.aColor.needsUpdate = true;

    markerMaterial.uniforms.uColor.value.set(nextSettings.stationColor);
    markerMaterial.uniforms.uOpacity.value = nextSettings.opacity;
    stationAtlasUniforms.uColor.value.set(nextSettings.stationColor);
    stationAtlasUniforms.uOpacity.value = nextSettings.opacity;
    // 渐变映射：色块为空时回落到「地面站颜色」，两个色块相同就等于纯色
    const stationGradLow = nextSettings.stationGradientLow || nextSettings.stationColor;
    const stationGradHigh = nextSettings.stationGradientHigh || nextSettings.stationColor;
    const stationGradPos = Number.isFinite(Number(nextSettings.stationGradientPos))
      ? Math.min(0.95, Math.max(0.05, Number(nextSettings.stationGradientPos)))
      : 0.5;
    markerMaterial.uniforms.uColorLow.value.set(stationGradLow);
    markerMaterial.uniforms.uColorHigh.value.set(stationGradHigh);
    markerMaterial.uniforms.uGradientPos.value = stationGradPos;
    stationAtlasUniforms.uColorLow.value.set(stationGradLow);
    stationAtlasUniforms.uColorHigh.value.set(stationGradHigh);
    stationAtlasUniforms.uGradientPos.value = stationGradPos;
    const stationSize = Number(nextSettings.stationMarkerSize);
    if (Number.isFinite(stationSize)) {
      stationAtlasUniforms.uSize.value = stationSize;
      markerMaterial.uniforms.uSize.value = stationSize;
    }
    const stationGlow = Number(nextSettings.stationGlowGain);
    if (Number.isFinite(stationGlow)) {
      stationAtlasUniforms.uGlowGain.value = stationGlow;
    }
    const stationAlphaBoost = Number(nextSettings.stationAlphaBoost);
    if (Number.isFinite(stationAlphaBoost)) {
      stationAtlasUniforms.uAlphaBoost.value = Math.min(2, Math.max(0.1, stationAlphaBoost));
    }
    applyStationSpeed();

    linkColorBase.set(nextSettings.lineColor);
    groundLineMaterial.color.set(
      nextSettings.groundLineColor || nextSettings.lineColor
    );
    groundLineMaterial.opacity = nextSettings.lineOpacity;
    interLineMaterial.opacity = nextSettings.lineOpacity * 0.82;
    groundLines.visible = Boolean(nextSettings.showGroundLinks);
    const triangleOpacity = Number(nextSettings.stationTriangleOpacity);
    if (Number.isFinite(triangleOpacity)) {
      stationTriangleMaterial.opacity = Math.min(1, Math.max(0, triangleOpacity));
    }
    stationTriangleMaterial.color.set(
      nextSettings.groundLineColor || nextSettings.lineColor
    );
    const pillarOpacity = Number(nextSettings.stationPillarOpacity);
    if (Number.isFinite(pillarOpacity)) {
      stationPillarMaterial.uniforms.uOpacity.value = Math.min(
        1,
        Math.max(0, pillarOpacity)
      );
    }
    stationPillarMaterial.uniforms.uColor.value.set(nextSettings.stationColor);
    // 光柱渐变：色块为空时回落到「地面站颜色」
    const pillarGradLow = nextSettings.pillarGradientLow || nextSettings.stationColor;
    const pillarGradHigh = nextSettings.pillarGradientHigh || nextSettings.stationColor;
    const pillarGradPos = Number.isFinite(Number(nextSettings.pillarGradientPos))
      ? Math.min(0.95, Math.max(0.05, Number(nextSettings.pillarGradientPos)))
      : 0.5;
    stationPillarMaterial.uniforms.uColorLow.value.set(pillarGradLow);
    stationPillarMaterial.uniforms.uColorHigh.value.set(pillarGradHigh);
    stationPillarMaterial.uniforms.uGradientPos.value = pillarGradPos;
    const pillarSoftness = Number(nextSettings.stationPillarSoftness);
    if (Number.isFinite(pillarSoftness)) {
      stationPillarMaterial.uniforms.uSoftness.value = Math.min(
        6,
        Math.max(0, pillarSoftness)
      );
    }
    stationPillarMesh.visible = nextSettings.showStationPillar !== false;
    stationTriangles.visible =
      Boolean(nextSettings.showGroundLinks) && nextSettings.showStationTriangle !== false;
    interLines.visible = Boolean(nextSettings.showInterSatelliteLinks);
    orbitPlanesMaterial.color.set(
      nextSettings.orbitColor || nextSettings.satelliteColor
    );
    orbitPlanesMaterial.opacity = nextSettings.orbitPlaneOpacity;
    lastLinkRebuildWall = -Infinity;
    lastLinkRebuildSimSeconds = -Infinity;
    update(0, true);
  };

  const getStatus = () => {
    // 对齐后残差：卫星自己根数的 RAAN/倾角与轨道面白圈用的均值之差（应恒为 0）
    const planeByIndex = new Map(planes.map((plane) => [plane.index, plane]));
    let planeAlignmentMaxDeg = 0;
    for (const satellite of satellites) {
      const plane = planeByIndex.get(satellite.plane);
      if (!plane) continue;
      const raanDelta = Math.abs(
        (((satellite.raan - plane.raan + Math.PI) % TWO_PI + TWO_PI) % TWO_PI) - Math.PI
      ) * RAD2DEG;
      const inclinationDelta = Math.abs(satellite.inclination - plane.inclination) * RAD2DEG;
      planeAlignmentMaxDeg = Math.max(planeAlignmentMaxDeg, raanDelta, inclinationDelta);
    }
    const mainPlanes = planes.filter((plane) => plane.count >= 10);
    const mainSatellites = mainPlanes.reduce(
      (total, plane) => total + plane.count,
      0
    );
    return {
      constellation: QIANFAN_META.source,
      epoch: QIANFAN_META.epoch,
      totalSatellites: satelliteCount,
      model: satelliteModels.getStatus(),
      planes: mainPlanes.length,
      mainSatellites,
      trialSatellites: satelliteCount - mainSatellites,
      activeSatellites: activeSatelliteCount,
      groundLinks: groundLinkCount,
      stationTriangleCount,
      stationTriangleVisible: Boolean(stationTriangles.visible),
      stationTriangleOpacity: stationTriangleMaterial.opacity,
      stationPillarVisible: Boolean(stationPillarMesh.visible),
      stationPillarCount: stations.length,
      stationPillarHeight: stationPillarMaterial.uniforms.uHeight.value,
      stationPillarWidth: stationPillarMaterial.uniforms.uWidth.value,
      stationPillarOpacity: stationPillarMaterial.uniforms.uOpacity.value,
      stationPillarStyle: stationPillarProfile.style,
    stationPillarGradient: {
      low: `#${stationPillarMaterial.uniforms.uColorLow.value.getHexString()}`,
      high: `#${stationPillarMaterial.uniforms.uColorHigh.value.getHexString()}`,
      pos: stationPillarMaterial.uniforms.uGradientPos.value
    },
      stationPillarSoftness: stationPillarMaterial.uniforms.uSoftness.value,
      stationPillarTriangles: stationPillarProfile.triangles,
      stationPillarProfile,
      stationPillarSample: (() => {
        if (!stationPillarMesh.visible || stations.length === 0) return null;
        const origin = new THREE.Vector3().fromArray(pillarOrigins, 0);
        const up = new THREE.Vector3().fromArray(pillarUps, 0);
        return {
          origin: origin.toArray().map((v) => +v.toFixed(4)),
          up: up.toArray().map((v) => +v.toFixed(4)),
          width: +stationPillarMaterial.uniforms.uWidth.value.toFixed(4),
          height: +stationPillarMaterial.uniforms.uHeight.value.toFixed(4),
          haloHalfWidth: +(stationPillarMaterial.uniforms.uWidth.value *
            STATION_PILLAR_HALO).toFixed(4),
          distanceFromCenter: +origin.length().toFixed(4)
        };
      })(),
      stationTriangleSegments: 1,
      stationTriangleArcAmount: 0,
      stationTriangleEdges: 'straight',
      stationTriangleSample: (() => {
        if (!triangleSample.valid) return null;
        const { station, left, right, arcMid } = triangleSample;
        return {
          station: station.toArray(),
          satellites: [left.toArray(), right.toArray()],
          arcMid: arcMid.toArray(),
          radii: [station.length(), left.length(), right.length(), arcMid.length()],
          edges: [
            station.distanceTo(left),
            left.distanceTo(right),
            right.distanceTo(station)
          ]
        };
      })(),
      interSatelliteLinks: interLinkCount,
      interLinkSegments: interLinkSegmentCount,
      interLinkCurveSegments: INTER_LINK_SEGMENTS,
      interLinkCurve: Math.max(0, Number.isFinite(Number(settings.interLinkCurve)) ? Number(settings.interLinkCurve) : 1),
      interLinkArcAmount: lastArcAmount,
      interLinkSample: {
        from: linkSample.from.toArray(),
        to: linkSample.to.toArray(),
        radii: linkSample.radii.slice(0, INTER_LINK_SEGMENTS + 1),
        mid: linkSample.mid.toArray()
      },
      linkColors: {
        ground: `#${groundLineMaterial.color.getHexString()}`,
        interBase: `#${linkColorBase.getHexString()}`,
        interVertex: Array.from(interLineColors.subarray(0, 3)),
        orbit: `#${orbitPlanesMaterial.color.getHexString()}`
      },
      stations: stations.length,
      groundStationSource: '演示站点（非千帆真实信关站）',
      groundStationNames: stations.map((station) => station.name),
      stationSheetFrames,
      stationAnimSpeed: Number(settings.stationAnimSpeed) || 1,
      stationAtlasSrc: stationAtlasUniforms.uMap.value?.image?.currentSrc?.split('/').pop() ?? null,
      stationSheetUrl,
      stationSheetMatchesManifest: (() => {
        const image = stationAtlasUniforms.uMap.value?.image;
        if (!image || !GROUND_STATION_SPRITE) return null;
        const expectedWidth = Math.max(1, Math.round(Number(GROUND_STATION_SPRITE.columns) || 1)) *
          Math.max(1, Math.round(Number(GROUND_STATION_SPRITE.cellWidth) || 1));
        const expectedHeight = Math.max(1, Math.round(Number(GROUND_STATION_SPRITE.rows) || 1)) *
          Math.max(1, Math.round(Number(GROUND_STATION_SPRITE.cellHeight) || 1));
        return image.width === expectedWidth && image.height === expectedHeight;
      })(),
      stationAtlasFrameNow: Math.floor(stationAtlasUniforms.uTime.value * stationAtlasUniforms.uFps.value) % Math.max(1, stationAtlasUniforms.uFrames.value),
      stationAtlasVisible: Boolean(stationAtlasGroup.visible),
      stationMarkerGroupVisible: Boolean(stationMarkerGroup.visible),
      stationPointsVisible: Boolean(stationPoints.visible),
      stationAtlasMapLoaded: Boolean(stationAtlasUniforms.uMap.value),
      stationAtlasMapSize: stationAtlasUniforms.uMap.value
        ? [
            stationAtlasUniforms.uMap.value.image.width,
            stationAtlasUniforms.uMap.value.image.height
          ]
        : null,
      stationAtlasColumns: stationAtlasUniforms.uColumns.value,
      stationAtlasRows: stationAtlasUniforms.uRows.value,
      stationAtlasFps: stationAtlasUniforms.uFps.value,
      stationAtlasSharesUniforms:
        stationAtlasMaterial.uniforms === stationAtlasUniforms,
      stationMarkerTime: markerMaterial.uniforms.uTime.value,
      stationAtlasOrientation: 'surface-wrapped',
      stationAtlasLift: stationAtlasUniforms.uLift.value,
      stationAtlasBend: Array.from(markerBends.subarray(0, 3)),
      stationAtlasSegments: markerSegments,
      stationAtlasNormal: Array.from(markerNormals.subarray(0, 3)),
      stationAtlasTime: stationAtlasUniforms.uTime.value,
      stationAtlasSize: stationAtlasUniforms.uSize.value,
      stationAtlasOpacity: stationAtlasUniforms.uOpacity.value,
      stationAtlasGlow: stationAtlasUniforms.uGlowGain.value,
    stationGradient: {
      low: `#${stationAtlasUniforms.uColorLow.value.getHexString()}`,
      high: `#${stationAtlasUniforms.uColorHigh.value.getHexString()}`,
      pos: stationAtlasUniforms.uGradientPos.value
    },
      stationAtlasAlphaBoost: stationAtlasUniforms.uAlphaBoost.value,
      stationMarkerMode: settings.showStationSprite === false
        ? 'points'
        : stationSheetFrames > 0
          ? 'sprite'
          : 'shader',
      planeSnapMaxDeviationDeg: catalog.planeSnap.maxDeviationDeg,
      planeSnapCorrected: catalog.planeSnap.correctedCount,
      planeAlignmentMaxDeg,
      uniformOrbitHeight: useUniformHeight(),
      uniformVisualRadius,
      visualRadius: {
        min: useUniformHeight()
          ? uniformVisualRadius
          : Math.min(...satellites.map((satellite) => satellite.visualRadius)),
        max: useUniformHeight()
          ? uniformVisualRadius
          : Math.max(...satellites.map((satellite) => satellite.visualRadius))
      },
      simulatedSeconds,
      interLinkRange: settings.interLinkRange
    };
  };

  const dispose = () => {
    satelliteModels.dispose();
    stationAtlasMaterial.dispose();
    stationAtlasUniforms.uMap.value?.dispose();
    stationAtlasGroup.clear();
    markerGeometry.dispose();
    markerMaterial.dispose();
    stationMarkerGroup.clear();
    group.remove(
      orbitPlanes,
      interLines,
      groundLines,
      stationTriangles,
      stationPillarMesh,
      satellitePoints,
      stationPoints,
      stationMarkerGroup,
      stationAtlasGroup
    );
    satelliteGeometry.dispose();
    stationGeometry.dispose();
    orbitPlanesGeometry.dispose();
    stationPillarGeometry.dispose();
    stationPillarMaterial.dispose();
    stationTriangleGeometry.dispose();
    stationTriangleMaterial.dispose();
    groundLineData.geometry.dispose();
    interLineData.geometry.dispose();
    satelliteMaterial.dispose();
    stationMaterial.dispose();
    orbitPlanesMaterial.dispose();
    groundLineMaterial.dispose();
    interLineMaterial.dispose();
    group.clear();
  };

  update(0, true);

  return {
    group,
    satellitePoints,
    stationPoints,
    groundLines,
    interLines,
    orbitPlanes,
    applySettings,
    update,
    getStatus,
    dispose,
    count: satelliteCount,
    meta: QIANFAN_META
  };
}
