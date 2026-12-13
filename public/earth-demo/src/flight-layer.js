import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

const DEG2RAD = Math.PI / 180;
const FLAT_SEAM_LON = -18.5;
const AIRPORT_RADIUS = 1.0042;
const ROUTE_RADIUS = 1.006;
const AIRPORT_FLAT_Z = 0.012;

// 机场光柱：屏幕空间软光片，和地面站光柱同一套做法
// （横向高斯 = 亮芯 + 化开的光晕，竖向渐隐，宽度在屏幕空间摊开）。
const AIRPORT_PILLAR_HALO = 6;
const AIRPORT_PILLAR_HEIGHT = 0.05;
const AIRPORT_PILLAR_WIDTH = 0.01;
const AIRPORT_PILLAR_OPACITY = 0.35;
const AIRPORT_PILLAR_SOFTNESS = 1.45;
const ROUTE_FLAT_Z = 0.01;
const EPSILON = 1e-6;
const MAX_DURATION_SECONDS = 86400;

function lonLatToUnit(lon, lat, globeLonOffset = 0) {
  const phi = (90 - lat) * DEG2RAD;
  const theta = (lon + globeLonOffset) * DEG2RAD;
  return new THREE.Vector3(
    Math.sin(phi) * Math.cos(theta),
    Math.cos(phi),
    -Math.sin(phi) * Math.sin(theta)
  ).normalize();
}

function sphericalPoint(lon, lat, altitude, globeLonOffset) {
  return lonLatToUnit(lon, lat, globeLonOffset)
    .multiplyScalar(ROUTE_RADIUS + altitude);
}

function flatX(lon) {
  const relative = ((lon - FLAT_SEAM_LON) % 360 + 360) % 360;
  return relative / 180 - 1;
}

function flatPoint(lon, lat, altitude) {
  return new THREE.Vector3(
    flatX(lon),
    latToFlatY(lat),
    ROUTE_FLAT_Z + altitude * 0.72
  );
}

function shortestLongitudeDelta(from, to) {
  let delta = to - from;
  while (delta > 180) delta -= 360;
  while (delta < -180) delta += 360;
  return delta;
}

function slerpDirection(from, to, t) {
  const dot = THREE.MathUtils.clamp(from.dot(to), -1, 1);
  const angle = Math.acos(dot);
  if (angle < 1e-5) {
    return from.clone().lerp(to, t).normalize();
  }
  const sinAngle = Math.sin(angle);
  return from
    .clone()
    .multiplyScalar(Math.sin((1 - t) * angle) / sinAngle)
    .addScaledVector(to, Math.sin(t * angle) / sinAngle)
    .normalize();
}

function createRouteMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMorph: { value: 0 },
      uTimeSeconds: { value: 0 },
      uDurationSeconds: { value: MAX_DURATION_SECONDS },
      uLineWidth: { value: 0.0009 },
      uRouteVisible: { value: 1 },
      uActiveVisible: { value: 1 },
      uRouteOpacity: { value: 0.08 },
      uActiveOpacity: { value: 0.92 },
      uTrailSeconds: { value: 900 },
      uRouteColor: { value: new THREE.Color('#3f8db7') },
      uActiveColor: { value: new THREE.Color('#8ff5ff') },
      uHeadColor: { value: new THREE.Color('#ffffff') },
      uHoverAirport: { value: -1 }
    },
    vertexShader: `
      attribute vec3 aFlatPosition;
      attribute vec3 aSideSphere;
      attribute vec3 aSideFlat;
      attribute float aSide;
      attribute float aPath;
      attribute float aDeparture;
      attribute float aDuration;
      attribute float aSeed;
      attribute float aHideOnFlat;
      attribute float aFromAirport;
      attribute float aToAirport;
      uniform float uHoverAirport;
      uniform float uMorph;
      uniform float uLineWidth;
      varying float vPath;
      varying float vDeparture;
      varying float vDuration;
      varying float vSeed;
      varying float vSide;
      varying float vSeamVisibility;
      varying float vAirportConnected;
      varying float vHoverActive;

      void main() {
        vec3 spherePosition =
          position + aSideSphere * aSide * uLineWidth * 0.5;
        vec3 flatPosition =
          aFlatPosition + aSideFlat * aSide * uLineWidth * 0.5;
        vec3 transformed = mix(spherePosition, flatPosition, uMorph);
        vPath = aPath;
        vDeparture = aDeparture;
        vDuration = max(aDuration, 1.0);
        vSeed = aSeed;
        vSide = aSide;
        vSeamVisibility = mix(
          1.0,
          1.0 - smoothstep(0.02, 0.45, uMorph),
          aHideOnFlat
        );
        float fromMatch = 1.0 - step(
          0.5,
          abs(aFromAirport - uHoverAirport)
        );
        float toMatch = 1.0 - step(
          0.5,
          abs(aToAirport - uHoverAirport)
        );
        vHoverActive = step(0.0, uHoverAirport);
        vAirportConnected = max(fromMatch, toMatch) * vHoverActive;
        gl_Position = projectionMatrix * modelViewMatrix *
          vec4(transformed, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTimeSeconds;
      uniform float uDurationSeconds;
      uniform float uRouteVisible;
      uniform float uActiveVisible;
      uniform float uRouteOpacity;
      uniform float uActiveOpacity;
      uniform float uTrailSeconds;
      uniform vec3 uRouteColor;
      uniform vec3 uActiveColor;
      uniform vec3 uHeadColor;
      varying float vPath;
      varying float vDeparture;
      varying float vDuration;
      varying float vSeed;
      varying float vSide;
      varying float vSeamVisibility;
      varying float vAirportConnected;
      varying float vHoverActive;

      void main() {
        float progress = (uTimeSeconds - vDeparture) / vDuration;
        float flightActive = step(0.0, progress) * step(progress, 1.0);
        float trailFraction = clamp(uTrailSeconds / vDuration, 0.015, 0.75);
        float trailStart = max(0.0, progress - trailFraction);
        float inTrail = step(trailStart, vPath) * step(vPath, progress);
        float trailSpan = max(progress - trailStart, 0.0001);
        float trailFade = smoothstep(
          0.0,
          1.0,
          clamp((vPath - trailStart) / trailSpan, 0.0, 1.0)
        );
        float head = smoothstep(
          max(0.0, progress - 0.025),
          max(0.0001, progress),
          vPath
        ) * inTrail;
        float edge = 1.0 - smoothstep(0.62, 1.0, abs(vSide));
        float routePulse = 0.72 + 0.28 * sin(vSeed * 19.0 + vPath * 8.0);
        float hoverVisibility = mix(1.0, vAirportConnected, vHoverActive);
        float hoverRouteVisible = mix(
          uRouteVisible,
          1.0,
          vAirportConnected * vHoverActive
        );
        float hoveredRouteOpacity = mix(
          uRouteOpacity,
          max(uRouteOpacity, 0.12),
          vAirportConnected * vHoverActive
        );
        float hoveredRoutePulse = mix(
          routePulse,
          1.0,
          vAirportConnected * vHoverActive
        );
        float routeAlpha =
          hoverRouteVisible * hoveredRouteOpacity * hoveredRoutePulse *
          hoverVisibility;
        float activeAlpha =
          uActiveVisible * flightActive * inTrail * uActiveOpacity *
          trailFade * hoverVisibility;
        float alpha =
          (routeAlpha + activeAlpha * (0.52 + head * 0.85)) *
          edge *
          vSeamVisibility;
        if (alpha <= 0.002) discard;

        vec3 color = mix(uRouteColor, uActiveColor, clamp(flightActive * 0.9, 0.0, 1.0));
        color = mix(color, uHeadColor, head * uActiveVisible * 0.65);
        gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false
  });
}

function createAirportMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMorph: { value: 0 },
      uSizePx: { value: 2.4 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uVisible: { value: 1 },
      uHoverActive: { value: 0 },
      uOpacity: { value: 0.82 },
      uColor: { value: new THREE.Color('#7fe6ff') }
    },
    vertexShader: `
      attribute vec3 aFlatPosition;
      attribute float aScale;
      attribute float aHighlight;
      uniform float uMorph;
      uniform float uSizePx;
      uniform float uPixelRatio;
      varying float vScale;
      varying float vHighlight;
      void main() {
        vec3 transformed = mix(position, aFlatPosition, uMorph);
        vScale = aScale;
        vHighlight = clamp(aHighlight, 0.0, 1.0);
        float selected = step(0.99, vHighlight);
        gl_PointSize = max(
          1.5,
          uSizePx * uPixelRatio * aScale * (1.0 + selected * 0.5)
        );
        gl_Position = projectionMatrix * modelViewMatrix *
          vec4(transformed, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uVisible;
      uniform float uHoverActive;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying float vScale;
      varying float vHighlight;
      void main() {
        if (uVisible < 0.5) discard;
        if (uHoverActive > 0.5 && vHighlight < 0.01) discard;
        vec2 point = gl_PointCoord * 2.0 - 1.0;
        float distanceToCenter = length(point);
        if (distanceToCenter > 1.0) discard;
        float core = 1.0 - smoothstep(0.16, 0.5, distanceToCenter);
        float halo = 1.0 - smoothstep(0.2, 1.0, distanceToCenter);
        float alpha = (core + halo * 0.42) * uOpacity;
        vec3 color = mix(uColor, vec3(1.0), core * 0.55);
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

// 单位四边形：x ∈ [-1, 1]（横向，0 = 中轴），y ∈ [0, 1]（从机场往上的高度）
function createAirportPillarQuad() {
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

// 与地面站光柱同一个着色器思路：观察空间里搭正对摄像机的坐标系，
// 横向两层高斯（窄=亮芯、宽=光晕），竖向渐隐，底部加一点热斑。
function createAirportPillarMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMorph: { value: 0 },
      uVisible: { value: 1 },
      uColor: { value: new THREE.Color('#7fe6ff') },
      uOpacity: { value: AIRPORT_PILLAR_OPACITY },
      uSoftness: { value: AIRPORT_PILLAR_SOFTNESS },
      uWidth: { value: AIRPORT_PILLAR_WIDTH },
      uHeight: { value: AIRPORT_PILLAR_HEIGHT },
      uHalo: { value: AIRPORT_PILLAR_HALO }
    },
    vertexShader: `
      attribute vec3 aOrigin;
      attribute vec3 aFlatOrigin;
      attribute float aScale;
      uniform float uMorph;
      uniform float uWidth;
      uniform float uHeight;
      uniform float uHalo;
      varying float vLateral;
      varying float vHeight;
      void main() {
        // 球体 ↔ 平面两套位置/朝上方向插值，和机场点位完全同步
        vec3 sphereOrigin = aOrigin;
        vec4 origin = mix(vec4(sphereOrigin, 1.0), vec4(aFlatOrigin, 1.0), uMorph);
        vec3 up = normalize(mix(normalize(sphereOrigin), vec3(0.0, 0.0, 1.0), uMorph));
        float scale = max(0.35, aScale);
        vec4 viewOrigin = modelViewMatrix * origin;
        vec3 upView = normalize(mat3(modelViewMatrix) * up);
        vec3 toCamera = normalize(-viewOrigin.xyz);
        vec3 right = cross(upView, toCamera);
        float rightLength = length(right);
        right = rightLength > 1e-5 ? right / rightLength : vec3(1.0, 0.0, 0.0);
        vec4 viewPosition = viewOrigin + vec4(
          right * (position.x * uWidth * uHalo * scale) +
          upView * (position.y * uHeight * scale),
          0.0
        );
        vLateral = position.x;
        vHeight = position.y;
        gl_Position = projectionMatrix * viewPosition;
      }
    `,
    fragmentShader: `
      uniform float uVisible;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uSoftness;
      varying float vLateral;
      varying float vHeight;
      void main() {
        if (uVisible < 0.5) discard;
        float lateral = vLateral;
        float lateral2 = lateral * lateral;
        float softT = clamp((uSoftness - 0.4) / 3.1, 0.0, 1.0);
        float haloSigma = mix(0.16, 0.62, softT);
        float halo = exp(-lateral2 / (haloSigma * haloSigma));
        halo *= 1.0 - smoothstep(0.82, 1.0, abs(lateral));
        float core = exp(-lateral2 / 0.01);
        float height = clamp(vHeight, 0.0, 1.0);
        float heightFade = pow(1.0 - height, 1.55);
        float baseGlow = 1.0 + 0.85 * exp(-height * 11.0);
        float alpha = (halo * 0.5 + core * 0.95) * heightFade * baseGlow * uOpacity;
        alpha = clamp(alpha, 0.0, 1.0);
        if (alpha < 0.003) discard;
        gl_FragColor = vec4(mix(uColor, vec3(1.0), core * 0.45), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
}

function createSideVector(tangent, normal) {
  const side = new THREE.Vector3().crossVectors(tangent, normal);
  if (side.lengthSq() < EPSILON) {
    side.set(0, 0, 1).cross(normal);
  }
  if (side.lengthSq() < EPSILON) side.set(0, 1, 0);
  return side.normalize();
}

function createFlatSideVector(tangent) {
  const side = new THREE.Vector3(-tangent.y, tangent.x, 0);
  if (side.lengthSq() < EPSILON) side.set(1, 0, 0);
  return side.normalize();
}

function disposeGeometry(mesh) {
  if (!mesh) return;
  mesh.geometry?.dispose();
}

export function createFlightLayer({
  globeLonOffset = 0,
  morphUniform = null,
  bloomLayer = 0
} = {}) {
  const group = new THREE.Group();
  group.name = 'historical-flight-layer';
  group.visible = false;

  const routeMaterial = createRouteMaterial();
  const airportMaterial = createAirportMaterial();
  const routeMesh = new THREE.Mesh(new THREE.BufferGeometry(), routeMaterial);
  routeMesh.name = 'historical-flight-routes';
  routeMesh.frustumCulled = false;
  routeMesh.renderOrder = 5.15;
  const airportMesh = new THREE.Points(
    new THREE.BufferGeometry(),
    airportMaterial
  );
  airportMesh.name = 'historical-airport-points';
  airportMesh.frustumCulled = false;
  airportMesh.renderOrder = 5.2;

  for (const object of [routeMesh, airportMesh]) {
    object.layers.enable(0);
    if (bloomLayer > 0) object.layers.enable(bloomLayer);
  }
  const airportPillarMaterial = createAirportPillarMaterial();
  const airportPillarMesh = new THREE.Mesh(
    createAirportPillarQuad(),
    airportPillarMaterial
  );
  airportPillarMesh.name = 'historical-airport-pillars';
  airportPillarMesh.frustumCulled = false;
  airportPillarMesh.renderOrder = 5.21;
  airportPillarMesh.visible = false;
  airportPillarMesh.layers.enable(0);
  if (bloomLayer > 0) airportPillarMesh.layers.enable(bloomLayer);
  group.add(routeMesh, airportMesh, airportPillarMesh);

  let dataInfo = null;
  let lastSettings = null;
  let airportsByIndex = [];
  let airportIndexByCode = new Map();
  let airportConnections = new Map();
  let airportPickData = [];
  let hoveredAirportCode = null;
  let hoveredAirportIndex = -1;

  const setData = (data) => {
    if (!data || !Array.isArray(data.airports) || !Array.isArray(data.flights)) {
      throw new Error('航班数据格式无效');
    }

    const airports = data.airports
      .map((airport) => ({
        ...airport,
        lon: Number(airport.lon),
        lat: Number(airport.lat),
        traffic: Number(airport.traffic) || 0,
        scale: Number(airport.scale) || 1
      }))
      .filter((airport) =>
        airport.code &&
        Number.isFinite(airport.lon) &&
        Number.isFinite(airport.lat) &&
        Math.abs(airport.lat) <= 90
      );
    const airportByCode = new Map(
      airports.map((airport) => [airport.code, airport])
    );

    const traffic = new Map(airports.map((airport) => [airport.code, 0]));
    const flights = data.flights.filter((flight) => {
      const valid =
        airportByCode.has(flight.from) &&
        airportByCode.has(flight.to) &&
        Number.isFinite(Number(flight.departure)) &&
        Number.isFinite(Number(flight.duration));
      if (valid) {
        traffic.set(flight.from, (traffic.get(flight.from) || 0) + 1);
        traffic.set(flight.to, (traffic.get(flight.to) || 0) + 1);
      }
      return valid;
    });
    airportsByIndex = airports;
    airportIndexByCode = new Map(
      airports.map((airport, index) => [airport.code, index])
    );
    airportConnections = new Map(
      airports.map((airport) => [airport.code, new Set()])
    );
    flights.forEach((flight) => {
      airportConnections.get(flight.from)?.add(flight.to);
      airportConnections.get(flight.to)?.add(flight.from);
    });
    hoveredAirportCode = null;
    hoveredAirportIndex = -1;
    routeMaterial.uniforms.uHoverAirport.value = -1;
    airportMaterial.uniforms.uHoverActive.value = 0;

    const maxTraffic = Math.max(1, ...traffic.values());

    const airportPositions = [];
    const airportFlatPositions = [];
    const airportScales = [];
    const airportHighlights = new Float32Array(airports.length);
    airportPickData = [];
    for (const airport of airports) {
      const altitude = 0.0005;
      const direction = lonLatToUnit(
        airport.lon,
        airport.lat,
        globeLonOffset
      );
      airportPositions.push(
        direction.x * (AIRPORT_RADIUS + altitude),
        direction.y * (AIRPORT_RADIUS + altitude),
        direction.z * (AIRPORT_RADIUS + altitude)
      );
      const flatPosition = new THREE.Vector3(
        flatX(airport.lon),
        latToFlatY(airport.lat),
        AIRPORT_FLAT_Z
      );
      airportFlatPositions.push(
        flatPosition.x,
        flatPosition.y,
        flatPosition.z
      );
      airportPickData.push({
        code: airport.code,
        direction,
        spherePosition: direction
          .clone()
          .multiplyScalar(AIRPORT_RADIUS + altitude),
        flatPosition,
        scale: 1
      });
      const calculatedScale = 0.62 + Math.sqrt(
        (traffic.get(airport.code) || 0) / maxTraffic
      ) * 0.78;
      const finalScale = Number.isFinite(airport.scale)
        ? THREE.MathUtils.clamp(airport.scale, 0.55, 1.8)
        : calculatedScale;
      airportScales.push(finalScale);
      airportPickData[airportPickData.length - 1].scale = finalScale;
    }

    const airportGeometry = new THREE.BufferGeometry();
    airportGeometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(airportPositions, 3)
    );
    airportGeometry.setAttribute(
      'aFlatPosition',
      new THREE.Float32BufferAttribute(airportFlatPositions, 3)
    );
    airportGeometry.setAttribute(
      'aScale',
      new THREE.Float32BufferAttribute(airportScales, 1)
    );
    airportGeometry.setAttribute(
      'aHighlight',
      new THREE.BufferAttribute(airportHighlights, 1)
    );
    airportGeometry.computeBoundingSphere();

    const positions = [];
    const flatPositions = [];
    const sideSphere = [];
    const sideFlat = [];
    const sides = [];
    const paths = [];
    const departures = [];
    const durations = [];
    const seeds = [];
    const hideOnFlat = [];
    const fromAirports = [];
    const toAirports = [];

    for (let flightIndex = 0; flightIndex < flights.length; flightIndex += 1) {
      const flight = flights[flightIndex];
      const from = airportByCode.get(flight.from);
      const to = airportByCode.get(flight.to);
      if (!from || !to) continue;
      const fromAirportIndex = airportIndexByCode.get(flight.from);
      const toAirportIndex = airportIndexByCode.get(flight.to);

      const fromDirection = lonLatToUnit(from.lon, from.lat, globeLonOffset);
      const toDirection = lonLatToUnit(to.lon, to.lat, globeLonOffset);
      const angle = Math.acos(
        THREE.MathUtils.clamp(fromDirection.dot(toDirection), -1, 1)
      );
      if (!Number.isFinite(angle) || angle < 1e-5) continue;

      const segmentCount = THREE.MathUtils.clamp(
        Math.ceil(angle * 21),
        10,
        30
      );
      const arcHeight = 0.012 + angle * 0.045;
      const lonDelta = shortestLongitudeDelta(from.lon, to.lon);
      const departure = THREE.MathUtils.clamp(
        Number(flight.departure) || 0,
        0,
        MAX_DURATION_SECONDS
      );
      const duration = Math.max(1, Number(flight.duration) || 1) * 60;
      const seed = (
        (flightIndex * 0.61803398875) +
        (String(flight.id || '').length * 0.071)
      ) % 1;

      for (let segment = 0; segment < segmentCount; segment += 1) {
        const t0 = segment / segmentCount;
        const t1 = (segment + 1) / segmentCount;
        const altitude0 = Math.sin(Math.PI * t0) * arcHeight;
        const altitude1 = Math.sin(Math.PI * t1) * arcHeight;
        const direction0 = slerpDirection(fromDirection, toDirection, t0);
        const direction1 = slerpDirection(fromDirection, toDirection, t1);
        const sphere0 = direction0.clone().multiplyScalar(ROUTE_RADIUS + altitude0);
        const sphere1 = direction1.clone().multiplyScalar(ROUTE_RADIUS + altitude1);

        const lon0 = from.lon + lonDelta * t0;
        const lon1 = from.lon + lonDelta * t1;
        const lat0 = THREE.MathUtils.lerp(from.lat, to.lat, t0);
        const lat1 = THREE.MathUtils.lerp(from.lat, to.lat, t1);
        const flat0 = flatPoint(lon0, lat0, altitude0);
        const flat1 = flatPoint(lon1, lat1, altitude1);

        // Keep the segment in the globe geometry so routes remain continuous
        // across the visual seam. It is faded out only while morphing into the
        // flat map, where a ribbon crossing the seam would stretch.
        const hideSegmentOnFlat = Math.abs(flat1.x - flat0.x) > 1.05;

        const sphereTangent = sphere1.clone().sub(sphere0);
        const flatTangent = flat1.clone().sub(flat0);
        const sphereSide = createSideVector(
          sphereTangent,
          direction0.clone().add(direction1).normalize()
        );
        const flatSide = createFlatSideVector(flatTangent);

        const pushVertex = (spherePosition, flatPosition, side, path, edge) => {
          positions.push(spherePosition.x, spherePosition.y, spherePosition.z);
          flatPositions.push(flatPosition.x, flatPosition.y, flatPosition.z);
          sideSphere.push(sphereSide.x, sphereSide.y, sphereSide.z);
          sideFlat.push(flatSide.x, flatSide.y, flatSide.z);
          sides.push(edge);
          paths.push(path);
          departures.push(departure);
          durations.push(duration);
          seeds.push(seed);
          hideOnFlat.push(hideSegmentOnFlat ? 1 : 0);
          fromAirports.push(fromAirportIndex);
          toAirports.push(toAirportIndex);
        };

        pushVertex(sphere0, flat0, sphereSide, t0, -1);
        pushVertex(sphere0, flat0, sphereSide, t0, 1);
        pushVertex(sphere1, flat1, sphereSide, t1, 1);
        pushVertex(sphere0, flat0, sphereSide, t0, -1);
        pushVertex(sphere1, flat1, sphereSide, t1, 1);
        pushVertex(sphere1, flat1, sphereSide, t1, -1);
      }
    }

    const routeGeometry = new THREE.BufferGeometry();
    routeGeometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3)
    );
    routeGeometry.setAttribute(
      'aFlatPosition',
      new THREE.Float32BufferAttribute(flatPositions, 3)
    );
    routeGeometry.setAttribute(
      'aSideSphere',
      new THREE.Float32BufferAttribute(sideSphere, 3)
    );
    routeGeometry.setAttribute(
      'aSideFlat',
      new THREE.Float32BufferAttribute(sideFlat, 3)
    );
    routeGeometry.setAttribute(
      'aSide',
      new THREE.Float32BufferAttribute(sides, 1)
    );
    routeGeometry.setAttribute(
      'aPath',
      new THREE.Float32BufferAttribute(paths, 1)
    );
    routeGeometry.setAttribute(
      'aDeparture',
      new THREE.Float32BufferAttribute(departures, 1)
    );
    routeGeometry.setAttribute(
      'aDuration',
      new THREE.Float32BufferAttribute(durations, 1)
    );
    routeGeometry.setAttribute(
      'aSeed',
      new THREE.Float32BufferAttribute(seeds, 1)
    );
    routeGeometry.setAttribute(
      'aHideOnFlat',
      new THREE.Float32BufferAttribute(hideOnFlat, 1)
    );
    routeGeometry.setAttribute(
      'aFromAirport',
      new THREE.Float32BufferAttribute(fromAirports, 1)
    );
    routeGeometry.setAttribute(
      'aToAirport',
      new THREE.Float32BufferAttribute(toAirports, 1)
    );
    routeGeometry.computeBoundingSphere();

    disposeGeometry(routeMesh);
    disposeGeometry(airportMesh);
    disposeGeometry(airportPillarMesh);
    routeMesh.geometry = routeGeometry;
    airportMesh.geometry = airportGeometry;
    // 每个机场一根光柱：位置/平面位置/大小一次性灌进实例属性，之后只改 uMorph
    const airportPillarGeometry = createAirportPillarQuad();
    airportPillarGeometry.setAttribute(
      'aOrigin',
      new THREE.InstancedBufferAttribute(new Float32Array(airportPositions), 3)
    );
    airportPillarGeometry.setAttribute(
      'aFlatOrigin',
      new THREE.InstancedBufferAttribute(
        new Float32Array(airportFlatPositions),
        3
      )
    );
    airportPillarGeometry.setAttribute(
      'aScale',
      new THREE.InstancedBufferAttribute(new Float32Array(airportScales), 1)
    );
    airportPillarGeometry.instanceCount = airports.length;
    airportPillarGeometry.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(),
      2
    );
    airportPillarMesh.geometry = airportPillarGeometry;

    dataInfo = {
      airports: airports.length,
      flights: flights.length,
      label: data.label || '',
      isSimulated: data.isSimulated === true,
      notice: data.notice || ''
    };
    if (lastSettings) apply(lastSettings);
  };

  const setHoveredAirport = (code = null) => {
    const nextCode =
      code && airportIndexByCode.has(code) ? code : null;
    if (nextCode === hoveredAirportCode) return hoveredAirportCode;

    hoveredAirportCode = nextCode;
    hoveredAirportIndex = nextCode
      ? airportIndexByCode.get(nextCode)
      : -1;
    routeMaterial.uniforms.uHoverAirport.value = hoveredAirportIndex;
    airportMaterial.uniforms.uHoverActive.value =
      hoveredAirportIndex >= 0 ? 1 : 0;

    const highlightAttribute =
      airportMesh.geometry.getAttribute('aHighlight');
    if (highlightAttribute) {
      const connected = nextCode
        ? airportConnections.get(nextCode)
        : null;
      for (let index = 0; index < airportsByIndex.length; index += 1) {
        const airport = airportsByIndex[index];
        let value = 0;
        if (index === hoveredAirportIndex) {
          value = 1;
        } else if (connected?.has(airport.code)) {
          value = 0.58;
        }
        highlightAttribute.setX(index, value);
      }
      highlightAttribute.needsUpdate = true;
    }
    return hoveredAirportCode;
  };

  const pickWorldPosition = new THREE.Vector3();
  const pickProjectedPosition = new THREE.Vector3();
  const pickCameraDirection = new THREE.Vector3();
  const pickAirport = (
    clientX,
    clientY,
    camera,
    canvasRect,
    morph = 0
  ) => {
    if (!airportPickData.length || !camera || !canvasRect) return null;

    const safeMorph = THREE.MathUtils.clamp(Number(morph) || 0, 0, 1);
    const useSphere = safeMorph < 0.999;
    const pointSize = airportMaterial.uniforms.uSizePx.value;
    camera.updateMatrixWorld();
    pickCameraDirection.copy(camera.position).normalize();

    let pickedCode = null;
    let closestDistanceSq = Infinity;
    for (const airport of airportPickData) {
      if (
        useSphere &&
        airport.direction.dot(pickCameraDirection) <= 0.02
      ) {
        continue;
      }

      pickWorldPosition
        .copy(airport.spherePosition)
        .lerp(airport.flatPosition, safeMorph);
      pickProjectedPosition.copy(pickWorldPosition).project(camera);
      if (
        pickProjectedPosition.z < -1 ||
        pickProjectedPosition.z > 1
      ) {
        continue;
      }

      const screenX =
        canvasRect.left +
        (pickProjectedPosition.x * 0.5 + 0.5) * canvasRect.width;
      const screenY =
        canvasRect.top +
        (-pickProjectedPosition.y * 0.5 + 0.5) * canvasRect.height;
      const hitRadius = Math.max(
        8,
        6 + pointSize * airport.scale * 1.5
      );
      const dx = clientX - screenX;
      const dy = clientY - screenY;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq <= hitRadius * hitRadius && distanceSq < closestDistanceSq) {
        closestDistanceSq = distanceSq;
        pickedCode = airport.code;
      }
    }
    return pickedCode;
  };

  const apply = (settings = {}) => {
    lastSettings = settings;
    routeMaterial.uniforms.uMorph.value = Number(morphUniform?.value) || 0;
    routeMaterial.uniforms.uLineWidth.value = THREE.MathUtils.clamp(
      Number(settings.routeWidth) || 0.0009,
      0.00015,
      0.008
    );
    routeMaterial.uniforms.uRouteVisible.value =
      settings.routesVisible !== false ? 1 : 0;
    routeMaterial.uniforms.uActiveVisible.value =
      settings.activeVisible !== false ? 1 : 0;
    routeMaterial.uniforms.uRouteOpacity.value = THREE.MathUtils.clamp(
      Number(settings.routeOpacity) || 0,
      0,
      1
    );
    routeMaterial.uniforms.uActiveOpacity.value = THREE.MathUtils.clamp(
      Number(settings.activeOpacity) || 0,
      0,
      1
    );
    routeMaterial.uniforms.uTrailSeconds.value = THREE.MathUtils.clamp(
      Number(settings.trailMinutes) || 15,
      1,
      120
    ) * 60;
    routeMaterial.uniforms.uRouteColor.value.set(
      settings.routeColor || '#3f8db7'
    );
    routeMaterial.uniforms.uActiveColor.value.set(
      settings.activeColor || '#8ff5ff'
    );

    airportMaterial.uniforms.uVisible.value =
      settings.airportsVisible !== false ? 1 : 0;
    airportMaterial.uniforms.uOpacity.value = THREE.MathUtils.clamp(
      Number(settings.airportOpacity) || 0,
      0,
      1
    );
    airportMaterial.uniforms.uSizePx.value = THREE.MathUtils.clamp(
      Number(settings.airportSize) || 2.4,
      0.8,
      10
    );
    airportMaterial.uniforms.uColor.value.set(
      settings.airportColor || '#7fe6ff'
    );

    airportPillarMaterial.uniforms.uMorph.value =
      Number(morphUniform?.value) || 0;
    airportPillarMaterial.uniforms.uColor.value.set(
      settings.airportColor || '#7fe6ff'
    );
    airportPillarMaterial.uniforms.uOpacity.value = THREE.MathUtils.clamp(
      Number(settings.airportPillarOpacity) || AIRPORT_PILLAR_OPACITY,
      0,
      1
    );
    airportPillarMaterial.uniforms.uWidth.value = THREE.MathUtils.clamp(
      Number(settings.airportPillarWidth) || AIRPORT_PILLAR_WIDTH,
      0.0005,
      0.08
    );
    airportPillarMaterial.uniforms.uHeight.value = THREE.MathUtils.clamp(
      Number(settings.airportPillarHeight) || AIRPORT_PILLAR_HEIGHT,
      0.002,
      0.4
    );
    airportPillarMaterial.uniforms.uSoftness.value = THREE.MathUtils.clamp(
      Number(settings.airportPillarSoftness) || AIRPORT_PILLAR_SOFTNESS,
      0.15,
      6
    );
    airportPillarMaterial.uniforms.uVisible.value =
      settings.airportsVisible !== false &&
      settings.airportPillarVisible !== false
        ? 1
        : 0;

    routeMesh.visible =
      Boolean(dataInfo) &&
      (settings.routesVisible !== false || settings.activeVisible !== false);
    airportMesh.visible =
      Boolean(dataInfo) && settings.airportsVisible !== false;
    airportPillarMesh.visible =
      Boolean(dataInfo) &&
      settings.airportsVisible !== false &&
      settings.airportPillarVisible !== false;
    group.visible = Boolean(settings.visible && dataInfo);
  };

  const update = ({ timeSeconds = 0, morph = 0 } = {}) => {
    const safeMorph = THREE.MathUtils.clamp(Number(morph) || 0, 0, 1);
    routeMaterial.uniforms.uMorph.value = safeMorph;
    airportMaterial.uniforms.uMorph.value = safeMorph;
    airportPillarMaterial.uniforms.uMorph.value = safeMorph;
    routeMaterial.uniforms.uTimeSeconds.value =
      ((Number(timeSeconds) || 0) % MAX_DURATION_SECONDS +
        MAX_DURATION_SECONDS) % MAX_DURATION_SECONDS;
    airportMaterial.uniforms.uPixelRatio.value = Math.min(
      window.devicePixelRatio || 1,
      2
    );
  };

  const dispose = () => {
    disposeGeometry(routeMesh);
    disposeGeometry(airportMesh);
    disposeGeometry(airportPillarMesh);
    routeMaterial.dispose();
    airportMaterial.dispose();
    airportPillarMaterial.dispose();
    group.clear();
  };

  return {
    group,
    setData,
    apply,
    update,
    setHoveredAirport,
    pickAirport,
    getPillarStatus: () => ({
      visible: Boolean(airportPillarMesh.visible),
      instances: airportPillarMesh.geometry.instanceCount || 0,
      vertices: airportPillarMesh.geometry.getAttribute('position')?.count || 0,
      opacity: airportPillarMaterial.uniforms.uOpacity.value,
      width: airportPillarMaterial.uniforms.uWidth.value,
      height: airportPillarMaterial.uniforms.uHeight.value,
      softness: airportPillarMaterial.uniforms.uSoftness.value,
      halo: airportPillarMaterial.uniforms.uHalo.value,
      morph: airportPillarMaterial.uniforms.uMorph.value,
      color: '#' + airportPillarMaterial.uniforms.uColor.value.getHexString()
    }),
    getHoveredAirport: () => hoveredAirportCode,
    dispose,
    getInfo: () => dataInfo
  };
}