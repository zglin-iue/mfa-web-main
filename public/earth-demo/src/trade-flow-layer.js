import * as THREE from 'three';
import { createAttackStyledRoute } from './attack-layer.js?v=attack-style-1';

const DEG2RAD = Math.PI / 180;
const PICK_RADIUS_PX = 13;
const PICK_SAMPLE_COUNT = 56;
const DEFAULT_ATTACK_CURVE_SETTINGS = Object.freeze({
  nearArcHeight: 0.04,
  nearTakeoffAngle: 65,
  nearLandingAngle: 55,
  farArcHeight: 0.23,
  farTakeoffAngle: 55,
  farLandingAngle: 45
});
const CURVE_SETTING_KEYS = Object.keys(DEFAULT_ATTACK_CURVE_SETTINGS);

function lonLatToDirection(lon, lat, globeLonOffset) {
  const phi = (90 - lat) * DEG2RAD;
  const theta = (lon + globeLonOffset) * DEG2RAD;
  return new THREE.Vector3(
    Math.sin(phi) * Math.cos(theta),
    Math.cos(phi),
    -Math.sin(phi) * Math.sin(theta)
  ).normalize();
}

function screenDistanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared > 0
    ? THREE.MathUtils.clamp(((px - ax) * dx + (py - ay) * dy) / lengthSquared, 0, 1)
    : 0;
  const x = ax + dx * t;
  const y = ay + dy * t;
  const distanceX = px - x;
  const distanceY = py - y;
  return distanceX * distanceX + distanceY * distanceY;
}

function getFlatCurvePoint(curve, t, target) {
  const oneMinusT = 1 - t;
  return target
    .copy(curve.start)
    .multiplyScalar(oneMinusT * oneMinusT)
    .addScaledVector(curve.control, 2 * oneMinusT * t)
    .addScaledVector(curve.end, t * t);
}

function normalizeAttackSettings(settings = {}) {
  const numberOr = (value, fallback) => {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : fallback;
  };
  const curveSettings = Object.fromEntries(
    CURVE_SETTING_KEYS.map((key) => [
      key,
      numberOr(settings[key], DEFAULT_ATTACK_CURVE_SETTINGS[key])
    ])
  );

  return {
    lineWidth: Math.max(0.0006, numberOr(settings.lineWidth, 0.0024)),
    lineOpacity: numberOr(settings.lineOpacity, numberOr(settings.opacity, 0.7)),
    flowOpacity: numberOr(settings.flowOpacity, 1),
    flowStyle: Math.round(THREE.MathUtils.clamp(numberOr(settings.flowStyle, 0), 0, 3)),
    speed: numberOr(settings.speed, 0.42),
    curveSettings
  };
}

function geometrySettingsChanged(previous, next) {
  return Math.abs(previous.lineWidth - next.lineWidth) > 1e-7 ||
    CURVE_SETTING_KEYS.some((key) =>
      Math.abs(previous.curveSettings[key] - next.curveSettings[key]) > 1e-7
    );
}

export function createTradeFlowLayer({
  globeLonOffset = 0,
  lineGradientTexture = null,
  flowGradientTexture = null,
  morphUniform = null,
  splitUniform = null,
  settings = {}
} = {}) {
  const group = new THREE.Group();
  group.name = 'trade-flow-layer';
  group.visible = false;

  const styleUniforms = {
    lineGradient: { value: lineGradientTexture },
    flowGradient: { value: flowGradientTexture },
    lineOpacity: { value: 0.7 },
    flowOpacity: { value: 1 },
    time: { value: 0 },
    flowStyle: { value: 0 },
    attackMorph: morphUniform || { value: 0 },
    attackSplit: splitUniform || { value: 0 },
    attackSizeScale: { value: 1 }
  };
  const screenPoint = new THREE.Vector3();
  const firstPoint = new THREE.Vector3();
  const secondPoint = new THREE.Vector3();
  const cameraDirection = new THREE.Vector3();
  const routes = [];
  let routeItems = [];
  let currentSettings = normalizeAttackSettings(settings);
  let morph = 0;
  let fallbackClock = 0;

  function disposeRoutes() {
    for (const route of routes) {
      group.remove(route.mesh);
      route.geometry.dispose();
      route.material.dispose();
    }
    routes.length = 0;
  }

  function buildRoutes() {
    disposeRoutes();
    if (routeItems.length === 0) {
      group.visible = false;
      return;
    }

    const routeAngles = routeItems.map((item) => {
      const source = lonLatToDirection(
        item.source.lng,
        item.source.lat,
        globeLonOffset
      );
      const target = lonLatToDirection(
        item.target.lng,
        item.target.lat,
        globeLonOffset
      );
      return Math.acos(THREE.MathUtils.clamp(source.dot(target), -1, 1));
    });
    const minAngle = Math.min(...routeAngles);
    const maxAngle = Math.max(...routeAngles);

    routeItems.forEach((item, index) => {
      const normalizedDistance = maxAngle > minAngle
        ? THREE.MathUtils.smoothstep(routeAngles[index], minAngle, maxAngle)
        : 0.5;
      const routeUniforms = {
        ...styleUniforms,
        fade: { value: 1 }
      };
      const styledRoute = createAttackStyledRoute({
        source: item.source,
        target: item.target,
        globeLonOffset,
        normalizedDistance,
        lineWidth: currentSettings.lineWidth,
        seed: (index * 0.173 + 0.21) % 1,
        uniforms: routeUniforms,
        curveSettings: currentSettings.curveSettings
      });
      const { curve, flatCurve, geometry, material, mesh } = styledRoute;
      mesh.name = `trade-route-${item.id}`;
      mesh.userData.routeId = item.id;
      group.add(mesh);

      const samples = Array.from({ length: PICK_SAMPLE_COUNT + 1 }, (_, sampleIndex) =>
        curve.getPoint(sampleIndex / PICK_SAMPLE_COUNT)
      );
      const flatSamples = Array.from({ length: PICK_SAMPLE_COUNT + 1 }, (_, sampleIndex) =>
        getFlatCurvePoint(
          flatCurve,
          sampleIndex / PICK_SAMPLE_COUNT,
          new THREE.Vector3()
        )
      );
      routes.push({
        id: item.id,
        curve,
        geometry,
        material,
        mesh,
        samples,
        flatSamples
      });
    });

    group.visible = routes.length > 0;
  }

  function setRoutes(items = []) {
    routeItems = items.filter((item) =>
      item &&
      typeof item.id === 'string' &&
      item.source &&
      item.target &&
      Number.isFinite(item.source.lng) &&
      Number.isFinite(item.source.lat) &&
      Number.isFinite(item.target.lng) &&
      Number.isFinite(item.target.lat)
    );
    buildRoutes();
  }

  function setFocusedCountry() {
    group.visible = routes.length > 0;
  }

  function setHoveredRoute(id) {
    return routes.some((route) => route.id === id) ? id : null;
  }

  function pickRoute(clientX, clientY, camera, rect, mapMorph = 0) {
    if (!routes.length || !camera || !rect) return null;

    const morphAmount = THREE.MathUtils.clamp(Number(mapMorph) || 0, 0, 1);
    const splitOffset =
      (Number(styleUniforms.attackSplit.value) || 0) * Math.sin(Math.PI * morphAmount);
    camera.updateMatrixWorld();
    cameraDirection.copy(camera.position).normalize();
    const pointerX = clientX - rect.left;
    const pointerY = clientY - rect.top;
    let picked = null;
    let closestDistanceSquared = PICK_RADIUS_PX * PICK_RADIUS_PX;

    for (const route of routes) {
      for (let index = 0; index < route.samples.length - 1; index += 1) {
        const firstSphere = route.samples[index];
        const secondSphere = route.samples[index + 1];
        const firstFlat = route.flatSamples[index];
        const secondFlat = route.flatSamples[index + 1];
        if (morphAmount < 0.5) {
          const firstFacing = firstSphere.dot(cameraDirection) / firstSphere.length();
          const secondFacing = secondSphere.dot(cameraDirection) / secondSphere.length();
          if (firstFacing <= 0.015 && secondFacing <= 0.015) continue;
        }

        firstPoint.copy(firstSphere).lerp(firstFlat, morphAmount);
        secondPoint.copy(secondSphere).lerp(secondFlat, morphAmount);
        firstPoint.x += Math.sign(firstFlat.x) * splitOffset;
        secondPoint.x += Math.sign(secondFlat.x) * splitOffset;

        const firstProjected = screenPoint.copy(firstPoint).project(camera);
        if (firstProjected.z < -1 || firstProjected.z > 1) continue;
        const ax = (firstProjected.x * 0.5 + 0.5) * rect.width;
        const ay = (-firstProjected.y * 0.5 + 0.5) * rect.height;

        const secondProjected = screenPoint.copy(secondPoint).project(camera);
        if (secondProjected.z < -1 || secondProjected.z > 1) continue;
        const bx = (secondProjected.x * 0.5 + 0.5) * rect.width;
        const by = (-secondProjected.y * 0.5 + 0.5) * rect.height;
        const distanceSquared = screenDistanceToSegment(
          pointerX,
          pointerY,
          ax,
          ay,
          bx,
          by
        );
        if (distanceSquared < closestDistanceSquared) {
          closestDistanceSquared = distanceSquared;
          picked = route.id;
        }
      }
    }
    return picked;
  }

  function update(delta, mapMorph = 0, attackSettings = {}, animationTime = null, sizeScale = 1) {
    const nextSettings = normalizeAttackSettings(attackSettings);
    const rebuildGeometry = geometrySettingsChanged(currentSettings, nextSettings);
    currentSettings = nextSettings;
    morph = THREE.MathUtils.clamp(Number(mapMorph) || 0, 0, 1);

    const speed = currentSettings.speed;
    if (Number.isFinite(animationTime)) {
      styleUniforms.time.value = animationTime * speed;
    } else {
      fallbackClock += Math.max(0, Number(delta) || 0);
      styleUniforms.time.value = fallbackClock * speed;
    }
    styleUniforms.lineOpacity.value = currentSettings.lineOpacity;
    styleUniforms.flowOpacity.value = currentSettings.flowOpacity;
    styleUniforms.flowStyle.value = currentSettings.flowStyle;
    styleUniforms.attackSizeScale.value = THREE.MathUtils.clamp(
      Number(sizeScale) || 1,
      0.05,
      4
    );

    if (rebuildGeometry) buildRoutes();
    group.visible = routes.length > 0;
  }

  return {
    group,
    setRoutes,
    setFocusedCountry,
    setHoveredRoute,
    pickRoute,
    update,
    disposeRoutes
  };
}
