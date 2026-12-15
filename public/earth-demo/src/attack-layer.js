import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

const DEG2RAD = Math.PI / 180;
const BEIJING_LON = 116.4074;
const BEIJING_LAT = 39.9042;
const DOME_RADIUS = 0.06;
const DOME_PROJECTION_RADIUS = DOME_RADIUS * Math.PI / 2;
const DOME_BASE_RADIUS = 1.0045;
const HEX_OUTLINE_WIDTH = 0.00176;
const ATTACK_CYLINDER_SURFACE_RADIUS = 1.0095;
const ATTACK_CYLINDER_MAX_HEIGHT = 0.16;
const ATTACK_FLAT_SEAM_LON = -18.5;
const ATTACK_FLAT_Z = 0.006;
const ATTACK_FLAT_GROUND_Z = 0.004;
const SHIELD_RIPPLE_BASE_ANGLE = Math.asin(
  Math.min(1, DOME_RADIUS / DOME_BASE_RADIUS)
);
const SHIELD_RIPPLE_MAX_SCALE = 3;
const SHIELD_RIPPLE_MAX_ANGLE = SHIELD_RIPPLE_BASE_ANGLE * SHIELD_RIPPLE_MAX_SCALE;
const SHIELD_RIPPLE_SURFACE_RADIUS = DOME_BASE_RADIUS + 0.00075;
const SHIELD_ADDITIVE_BLEND_SCALE = 0.4;
const SHIELD_RIPPLE_SEGMENTS = 96;
const SHIELD_RIPPLE_RINGS = 48;
const SHIELD_RIPPLE_DENSITY_MULTIPLIER = 2;
const DEFAULT_LINE_WIDTH = 0.0024;
const DEFAULT_CURVE_SETTINGS = Object.freeze({
  nearArcHeight: 0.04,
  nearTakeoffAngle: 65,
  nearLandingAngle: 55,
  farArcHeight: 0.23,
  farTakeoffAngle: 55,
  farLandingAngle: 45
});

function normalizeCurveSettings(settings = {}) {
  const numberOr = (value, fallback) => {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : fallback;
  };
  const clampValue = (value, min, max) =>
    Math.min(max, Math.max(min, value));

  return {
    nearArcHeight: clampValue(
      numberOr(settings.nearArcHeight, DEFAULT_CURVE_SETTINGS.nearArcHeight),
      0.02,
      0.35
    ),
    nearTakeoffAngle: clampValue(
      numberOr(settings.nearTakeoffAngle, DEFAULT_CURVE_SETTINGS.nearTakeoffAngle),
      0,
      80
    ),
    nearLandingAngle: clampValue(
      numberOr(settings.nearLandingAngle, DEFAULT_CURVE_SETTINGS.nearLandingAngle),
      0,
      80
    ),
    farArcHeight: clampValue(
      numberOr(settings.farArcHeight, DEFAULT_CURVE_SETTINGS.farArcHeight),
      0.02,
      0.35
    ),
    farTakeoffAngle: clampValue(
      numberOr(settings.farTakeoffAngle, DEFAULT_CURVE_SETTINGS.farTakeoffAngle),
      0,
      80
    ),
    farLandingAngle: clampValue(
      numberOr(settings.farLandingAngle, DEFAULT_CURVE_SETTINGS.farLandingAngle),
      0,
      80
    )
  };
}

const WORLD_CITIES = Object.freeze([
  { name: 'New York', lon: -74.006, lat: 40.713, attacks: 1280 },
  { name: 'Los Angeles', lon: -118.244, lat: 34.052, attacks: 960 },
  { name: 'San Francisco', lon: -122.419, lat: 37.775, attacks: 720 },
  { name: 'Chicago', lon: -87.6298, lat: 41.8781, attacks: 640 },
  { name: 'London', lon: -0.128, lat: 51.507, attacks: 1150 },
  { name: 'Paris', lon: 2.352, lat: 48.857, attacks: 980 },
  { name: 'Berlin', lon: 13.405, lat: 52.52, attacks: 820 },
  { name: 'Rome', lon: 12.4964, lat: 41.9028, attacks: 560 },
  { name: 'Moscow', lon: 37.618, lat: 55.756, attacks: 760 },
  { name: 'Cairo', lon: 31.236, lat: 30.044, attacks: 280 },
  { name: 'Dubai', lon: 55.271, lat: 25.205, attacks: 320 },
  { name: 'Singapore', lon: 103.82, lat: 1.352, attacks: 450 },
  { name: 'Tokyo', lon: 139.692, lat: 35.69, attacks: 520 },
  { name: 'Seoul', lon: 126.978, lat: 37.566, attacks: 480 },
  { name: 'Sydney', lon: 151.209, lat: -33.869, attacks: 260 },
  { name: 'Sao Paulo', lon: -46.633, lat: -23.55, attacks: 220 }
]);
function getBeijingDirection(globeLonOffset) {
  return lonLatToVec3(
    BEIJING_LON,
    BEIJING_LAT,
    1,
    globeLonOffset
  ).normalize();
}

function getAttackReferenceEntries(globeLonOffset) {
  const beijing = getBeijingDirection(globeLonOffset);
  return WORLD_CITIES
    .map((city) => {
      const direction = lonLatToVec3(
        city.lon,
        city.lat,
        1,
        globeLonOffset
      ).normalize();
      const angle = Math.acos(
        THREE.MathUtils.clamp(direction.dot(beijing), -1, 1)
      );
      return { city, angle };
    })
    .sort((a, b) => a.angle - b.angle);
}

export function getAttackReferenceInfo(globeLonOffset = 0) {
  const entries = getAttackReferenceEntries(globeLonOffset);
  if (entries.length === 0) return null;
  const near = entries[0];
  const far = entries[entries.length - 1];
  return {
    near: {
      name: near.city.name,
      angleDegrees: near.angle / DEG2RAD
    },
    far: {
      name: far.city.name,
      angleDegrees: far.angle / DEG2RAD
    }
  };
}

function sphericalPositionToLonLat(position, globeLonOffset) {
  const radius = Math.max(position.length(), 1e-6);
  let lon =
    Math.atan2(-position.z, position.x) / DEG2RAD - globeLonOffset;
  lon = ((lon + 180) % 360 + 360) % 360 - 180;
  return {
    lon,
    lat: Math.asin(
      THREE.MathUtils.clamp(position.y / radius, -1, 1)
    ) / DEG2RAD
  };
}

function lonLatToFlatPosition(lon, lat, radius = 1, globeLonOffset = 0) {
  const relative =
    ((lon - ATTACK_FLAT_SEAM_LON) % 360 + 360) % 360;
  return new THREE.Vector3(
    relative / 180 - 1,
    latToFlatY(lat),
    ATTACK_FLAT_Z + Math.max(0, radius - 1)
  );
}

function sphericalPositionToFlat(position, globeLonOffset) {
  const { lon, lat } = sphericalPositionToLonLat(position, globeLonOffset);
  return lonLatToFlatPosition(lon, lat, position.length(), globeLonOffset);
}

function applyAttackFlatSplit(position, morph, split) {
  position.x += Math.sign(position.x) * split * Math.sin(Math.PI * morph);
  return position;
}
function applySphericalMirrorMaterial(material, mirrorUniforms) {
  if (!material || !mirrorUniforms?.spherical) return;
  if (!material.userData) material.userData = {};
  if (material.userData.sphericalMirrorApplied) return;

  const shaderUniforms = {
    uSphericalMirror: mirrorUniforms.spherical,
    uAttackReflectionPlanarMix: mirrorUniforms.planar,
    uAttackReflectionMirrorPlaneHeight: mirrorUniforms.planeHeight
  };

  if (material.isShaderMaterial) {
    const projectPattern =
      /gl_Position\s*=\s*projectionMatrix\s*\*\s*modelViewMatrix\s*\*\s*vec4\(([\s\S]*?),\s*1\.0\s*\)\s*;/;
    if (!projectPattern.test(material.vertexShader)) return;
    material.uniforms = material.uniforms || {};
    Object.assign(material.uniforms, shaderUniforms);
    material.vertexShader = `uniform float uSphericalMirror;
uniform float uAttackReflectionPlanarMix;
uniform float uAttackReflectionMirrorPlaneHeight;
varying float vAttackMirrorVisibility;
${material.vertexShader.replace(
      projectPattern,
      (match, objectPosition) => `vec3 sphericalMirrorObjectPosition = ${objectPosition};
      vec4 sphericalMirrorWorldPosition =
        modelMatrix * vec4(sphericalMirrorObjectPosition, 1.0);
      float sphericalMirrorLength = max(
        length(sphericalMirrorWorldPosition.xyz),
        0.0001
      );
      vec3 sphericalMirrorRadial =
        sphericalMirrorWorldPosition.xyz / sphericalMirrorLength;
      // Mirror across the globe's surface along the local radial direction:
      // r' = 2R - r, with the globe defined at R = 1.
      vec3 sphericalMirrorSurfacePosition =
        sphericalMirrorRadial * 2.0 - sphericalMirrorWorldPosition.xyz;
      vec3 sphericalMirrorPlanePosition = vec3(
        sphericalMirrorWorldPosition.xy,
        2.0 * uAttackReflectionMirrorPlaneHeight -
          sphericalMirrorWorldPosition.z
      );
      vec3 sphericalMirrorFinal = mix(
        sphericalMirrorSurfacePosition,
        sphericalMirrorPlanePosition,
        clamp(uAttackReflectionPlanarMix, 0.0, 1.0)
      );
      vec3 sphericalMirrorSurfaceNormal = normalize(
        sphericalMirrorWorldPosition.xyz
      );
      vec3 sphericalMirrorViewDirection = normalize(
        cameraPosition - sphericalMirrorSurfaceNormal
      );
      float sphericalMirrorFrontFacing = step(
        0.0,
        dot(sphericalMirrorSurfaceNormal, sphericalMirrorViewDirection)
      );
      vAttackMirrorVisibility = mix(
        sphericalMirrorFrontFacing,
        1.0,
        clamp(uAttackReflectionPlanarMix, 0.0, 1.0)
      );
      gl_Position =
        projectionMatrix * viewMatrix * vec4(sphericalMirrorFinal, 1.0);`
    )}`;
    material.fragmentShader = `varying float vAttackMirrorVisibility;
${material.fragmentShader.replace(
      /void\s+main\s*\(\s*\)\s*\{/,
      (match) => `${match}
      if (vAttackMirrorVisibility < 0.5) discard;`
    )}`;
  } else {
    const previousCompile = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      if (previousCompile) previousCompile.call(material, shader, renderer);
      Object.assign(shader.uniforms, shaderUniforms);
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
        uniform float uSphericalMirror;
        uniform float uAttackReflectionPlanarMix;
        uniform float uAttackReflectionMirrorPlaneHeight;
        varying float vAttackMirrorVisibility;`
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        `vec3 sphericalMirrorObjectPosition = transformed;
        vec4 sphericalMirrorWorldPosition =
          modelMatrix * vec4(sphericalMirrorObjectPosition, 1.0);
        float sphericalMirrorLength = max(
          length(sphericalMirrorWorldPosition.xyz),
          0.0001
        );
        vec3 sphericalMirrorRadial =
          sphericalMirrorWorldPosition.xyz / sphericalMirrorLength;
        // Reflect across the globe surface rather than using a reciprocal
        // inversion, so every source point and its mirror stay on one radial
        // axis and at the same screen-space anchor.
        vec3 sphericalMirrorSurfacePosition =
          sphericalMirrorRadial * 2.0 - sphericalMirrorWorldPosition.xyz;
        vec3 sphericalMirrorPlanePosition = vec3(
          sphericalMirrorWorldPosition.xy,
          2.0 * uAttackReflectionMirrorPlaneHeight -
            sphericalMirrorWorldPosition.z
        );
        vec3 sphericalMirrorFinal = mix(
          sphericalMirrorSurfacePosition,
          sphericalMirrorPlanePosition,
          clamp(uAttackReflectionPlanarMix, 0.0, 1.0)
        );
        vec3 sphericalMirrorSurfaceNormal = normalize(
          sphericalMirrorWorldPosition.xyz
        );
        vec3 sphericalMirrorViewDirection = normalize(
          cameraPosition - sphericalMirrorSurfaceNormal
        );
        float sphericalMirrorFrontFacing = step(
          0.0,
          dot(sphericalMirrorSurfaceNormal, sphericalMirrorViewDirection)
        );
        vAttackMirrorVisibility = mix(
          sphericalMirrorFrontFacing,
          1.0,
          clamp(uAttackReflectionPlanarMix, 0.0, 1.0)
        );
        vec4 mvPosition = viewMatrix * vec4(sphericalMirrorFinal, 1.0);
        gl_Position = projectionMatrix * mvPosition;`
      );
      shader.fragmentShader = `varying float vAttackMirrorVisibility;
${shader.fragmentShader.replace(
        /void\s+main\s*\(\s*\)\s*\{/,
        (match) => `${match}
        if (vAttackMirrorVisibility < 0.5) discard;`
      )}`;
    };
    const previousKey = material.customProgramCacheKey;
    material.customProgramCacheKey = () =>
      `${previousKey ? previousKey.call(material) : material.type}-surface-mirror-v3`;
  }

  material.userData.sphericalMirrorApplied = true;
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

function getLocalBasis(lon, lat, globeLonOffset) {
  const phi = (90 - lat) * DEG2RAD;
  const theta = (lon + globeLonOffset) * DEG2RAD;
  const radial = lonLatToVec3(lon, lat, 1, globeLonOffset).normalize();
  const north = new THREE.Vector3(
    -Math.cos(phi) * Math.cos(theta),
    Math.sin(phi),
    Math.cos(phi) * Math.sin(theta)
  );
  north.addScaledVector(radial, -north.dot(radial)).normalize();
  const east = new THREE.Vector3().crossVectors(north, radial).normalize();
  return { radial, north, east };
}

function createLineMaterial(uniforms, seed, endpointFade, flatCurve) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uLineGradient: uniforms.lineGradient,
      uFlowGradient: uniforms.flowGradient,
      uLineOpacity: uniforms.lineOpacity,
      uFlowOpacity: uniforms.flowOpacity,
      uFade: uniforms.fade,
      uTime: uniforms.time,
      uSeed: { value: seed },
      uFlowStyle: uniforms.flowStyle,
      uEndpointFade: { value: endpointFade },
      uAttackMorph: uniforms.attackMorph,
      uAttackSplit: uniforms.attackSplit,
      uAttackSizeScale: uniforms.attackSizeScale,
      uFlatStart: { value: flatCurve.start },
      uFlatControl: { value: flatCurve.control },
      uFlatEnd: { value: flatCurve.end },
      uAttackTargetCorrection: { value: new THREE.Vector3() }
    },
    vertexShader: `
      attribute vec3 aAttackCenter;
      uniform float uAttackMorph;
      uniform float uAttackSplit;
      uniform float uAttackSizeScale;
      uniform vec3 uFlatStart;
      uniform vec3 uFlatControl;
      uniform vec3 uFlatEnd;
      uniform vec3 uAttackTargetCorrection;
      varying vec2 vUv;

      vec3 flatAttackPosition(float t) {
        float oneMinusT = 1.0 - t;
        vec3 positionOnCurve =
          uFlatStart * oneMinusT * oneMinusT +
          uFlatControl * 2.0 * oneMinusT * t +
          uFlatEnd * t * t;
        positionOnCurve.x += sign(positionOnCurve.x) * uAttackSplit *
          sin(3.141592653589793 * uAttackMorph);
        return positionOnCurve;
      }

      void main() {
        vUv = uv;
        vec3 sphereOffset = position - aAttackCenter;
        vec3 spherePosition =
          aAttackCenter + sphereOffset * uAttackSizeScale;
        float pathT = clamp(uv.x, 0.0, 1.0);
        vec3 flatCenter = flatAttackPosition(pathT);
        vec3 flatPosition = flatCenter + sphereOffset * uAttackSizeScale;
        vec3 attackPosition = mix(
          spherePosition,
          flatPosition,
          uAttackMorph
        );
        attackPosition += uAttackTargetCorrection * pathT * pathT;
        gl_Position =
          projectionMatrix * modelViewMatrix * vec4(attackPosition, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uLineGradient;
      uniform sampler2D uFlowGradient;
      uniform float uLineOpacity;
      uniform float uFlowOpacity;
      uniform float uFade;
      uniform float uTime;
      uniform float uSeed;
      uniform float uFlowStyle;
      uniform float uEndpointFade;
      varying vec2 vUv;

      void main() {
        float trail = 0.0;
        float head = 0.0;
        float style = floor(uFlowStyle + 0.5);

        if (style < 0.5) {
          float age = fract(uTime - vUv.x + uSeed);
          trail = pow(max(0.0, 1.0 - age), 7.0);
          head = pow(max(0.0, 1.0 - age), 34.0);
        } else if (style < 1.5) {
          float wave = 0.5 + 0.5 * cos(
            (vUv.x * 3.0 - uTime * 0.9 + uSeed) * 6.2831853
          );
          head = pow(wave, 9.0);
          trail = pow(wave, 3.0) * 0.62;
        } else if (style < 2.5) {
          float dashPhase = fract(vUv.x * 14.0 - uTime * 1.4 + uSeed);
          float dash = smoothstep(0.0, 0.06, dashPhase) *
            (1.0 - smoothstep(0.34, 0.52, dashPhase));
          head = smoothstep(0.0, 0.045, dashPhase) *
            (1.0 - smoothstep(0.045, 0.13, dashPhase));
          trail = dash * 0.82;
        } else {
          float breath = 0.5 + 0.5 * sin(
            (uTime * 1.1 - vUv.x * 2.0 + uSeed * 0.75) * 6.2831853
          );
          head = pow(breath, 5.0) * 0.82;
          trail = pow(breath, 1.5) * 0.48;
        }
        float lineWeight = 0.085 * uLineOpacity;
        float flowWeight = (trail * 0.62 + head * 1.25) * uFlowOpacity;
        // Soften both ends of each arc so it emerges from the source city and
        // dissolves into the shield instead of ending on a hard tube cut.
        float endpointFade = smoothstep(0.0, uEndpointFade, vUv.x) *
          (1.0 - smoothstep(1.0 - uEndpointFade, 1.0, vUv.x));
        float alpha = uFade * (lineWeight + flowWeight) * endpointFade;
        if (alpha <= 0.002) discard;

        vec2 gradientUv = vec2(clamp(vUv.x, 0.0, 1.0), 0.5);
        vec3 lineColor = texture2D(uLineGradient, gradientUv).rgb;
        vec3 flowColor = texture2D(uFlowGradient, gradientUv).rgb;
        vec3 color = (
          lineColor * lineWeight +
          flowColor * flowWeight
        ) / max(lineWeight + flowWeight, 0.0001);
        gl_FragColor = vec4(color, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false
  });
  material.customProgramCacheKey = () => 'attack-flow-tube-lut-v10';
  return material;
}
class AttackArcCurve extends THREE.Curve {
  constructor({
    sourceDirection,
    targetDirection,
    sourceRadius,
    targetRadius,
    angle,
    arcHeight,
    startAngle,
    endAngle
  }) {
    super();
    this.sourceDirection = sourceDirection.clone().normalize();
    this.targetDirection = targetDirection.clone().normalize();
    this.sourceRadius = sourceRadius;
    this.targetRadius = targetRadius;
    this.angle = angle;
    this.sinAngle = Math.sin(angle);
    this.arcHeight = arcHeight;

    // A power arch has an exact common apex height and no overshoot. Higher
    // powers make the take-off/landing steeper without changing arc height.
    const angleNorm = THREE.MathUtils.clamp(
      angle / (Math.PI * 0.5),
      0,
      1
    );
    const startNormalized = THREE.MathUtils.clamp(
      startAngle / (Math.PI * 0.5),
      0,
      1
    );
    const endNormalized = THREE.MathUtils.clamp(
      endAngle / (Math.PI * 0.5),
      0,
      1
    );
    this.startPower = 2 + startNormalized * 3;
    this.endPower = 2 + endNormalized * 3;
    this.angleNorm = angleNorm;
  }

  heightAt(t) {
    if (t <= 0.5) {
      const u = t * 2;
      return this.arcHeight *
        (1 - Math.pow(1 - u, this.startPower));
    }
    const u = (t - 0.5) * 2;
    return this.arcHeight * (1 - Math.pow(u, this.endPower));
  }

  getPoint(t, target = new THREE.Vector3()) {
    let direction;

    if (this.sinAngle < 1e-5) {
      direction = this.sourceDirection
        .clone()
        .lerp(this.targetDirection, t)
        .normalize();
    } else {
      const a = Math.sin((1 - t) * this.angle) / this.sinAngle;
      const b = Math.sin(t * this.angle) / this.sinAngle;
      direction = this.sourceDirection
        .clone()
        .multiplyScalar(a)
        .addScaledVector(this.targetDirection, b)
        .normalize();
    }

    const baseRadius = THREE.MathUtils.lerp(
      this.sourceRadius,
      this.targetRadius,
      t
    );
    return target
      .copy(direction)
      .multiplyScalar(baseRadius + this.heightAt(t));
  }
}

function createAttackCurve(
  city,
  globeLonOffset,
  curveSettings,
  referenceEntries
) {
  const source = lonLatToVec3(city.lon, city.lat, 1.008, globeLonOffset);
  const sourceDirection = source.clone().normalize();
  const beijingBase = lonLatToVec3(
    BEIJING_LON,
    BEIJING_LAT,
    DOME_BASE_RADIUS,
    globeLonOffset
  );
  const beijingNormal = beijingBase.clone().normalize();
  const targetTangentToSource = source
    .clone()
    .sub(beijingBase)
    .addScaledVector(
      beijingNormal,
      -source.clone().sub(beijingBase).dot(beijingNormal)
    );

  if (targetTangentToSource.lengthSq() < 1e-8) {
    targetTangentToSource.set(0, 1, 0).addScaledVector(
      beijingNormal,
      -beijingNormal.y
    );
  }
  targetTangentToSource.normalize();

  const targetAzimuthOffset = DOME_RADIUS * 0.24;
  const targetHeight = Math.sqrt(
    Math.max(
      0,
      DOME_RADIUS * DOME_RADIUS -
        targetAzimuthOffset * targetAzimuthOffset
    )
  );
  const target = beijingBase
    .clone()
    .addScaledVector(targetTangentToSource, targetAzimuthOffset)
    .addScaledVector(beijingNormal, targetHeight);
  const targetDirection = target.clone().normalize();

  const angle = Math.acos(
    THREE.MathUtils.clamp(
      sourceDirection.dot(targetDirection),
      -1,
      1
    )
  );
  const nearAngle = referenceEntries[0]?.angle ?? 0;
  const farAngle = referenceEntries[referenceEntries.length - 1]?.angle ?? nearAngle;
  const normalizedDistance = farAngle > nearAngle
    ? THREE.MathUtils.smoothstep(angle, nearAngle, farAngle)
    : 0;
  const arcHeight = THREE.MathUtils.lerp(
    curveSettings.nearArcHeight,
    curveSettings.farArcHeight,
    normalizedDistance
  );
  const startAngle = THREE.MathUtils.lerp(
    curveSettings.nearTakeoffAngle,
    curveSettings.farTakeoffAngle,
    normalizedDistance
  ) * DEG2RAD;
  const endAngle = THREE.MathUtils.lerp(
    curveSettings.nearLandingAngle,
    curveSettings.farLandingAngle,
    normalizedDistance
  ) * DEG2RAD;

  return new AttackArcCurve({
    sourceDirection,
    targetDirection,
    sourceRadius: source.length(),
    targetRadius: target.length(),
    angle,
    arcHeight,
    startAngle,
    endAngle
  });
}

function createFlatAttackCurve(curve, globeLonOffset) {
  const start = sphericalPositionToFlat(
    curve.getPoint(0),
    globeLonOffset
  );
  const end = sphericalPositionToFlat(
    curve.getPoint(1),
    globeLonOffset
  );
  const control = start.clone().add(end).multiplyScalar(0.5);
  const chord = end.clone().sub(start);
  const chordLength = Math.hypot(chord.x, chord.y);
  const lateralBow = THREE.MathUtils.clamp(
    chordLength * 0.22 + curve.arcHeight * 0.18,
    0.06,
    0.24
  );
  control.y += lateralBow;
  control.z += Math.max(0.035, curve.arcHeight);
  return { start, control, end };
}
function addAttackTubeCenterAttribute(geometry, curve) {
  const uv = geometry.getAttribute('uv');
  const centers = new Float32Array(uv.count * 3);
  const center = new THREE.Vector3();

  for (let index = 0; index < uv.count; index += 1) {
    curve.getPoint(uv.getX(index), center);
    centers[index * 3] = center.x;
    centers[index * 3 + 1] = center.y;
    centers[index * 3 + 2] = center.z;
  }

  geometry.setAttribute(
    'aAttackCenter',
    new THREE.BufferAttribute(centers, 3)
  );
}

export function createAttackStyledRoute({
  source,
  target,
  globeLonOffset = 0,
  normalizedDistance = 0.5,
  lineWidth = DEFAULT_LINE_WIDTH,
  seed = 0.21,
  uniforms,
  curveSettings = DEFAULT_CURVE_SETTINGS
}) {
  const settings = normalizeCurveSettings(curveSettings);
  const sourcePosition = lonLatToVec3(
    source.lng,
    source.lat,
    1.008,
    globeLonOffset
  );
  const targetPosition = lonLatToVec3(
    target.lng,
    target.lat,
    1.008,
    globeLonOffset
  );
  const sourceDirection = sourcePosition.clone().normalize();
  const targetDirection = targetPosition.clone().normalize();
  const angle = Math.acos(
    THREE.MathUtils.clamp(sourceDirection.dot(targetDirection), -1, 1)
  );
  const distance = THREE.MathUtils.clamp(normalizedDistance, 0, 1);
  const curve = new AttackArcCurve({
    sourceDirection,
    targetDirection,
    sourceRadius: sourcePosition.length(),
    targetRadius: targetPosition.length(),
    angle,
    arcHeight: THREE.MathUtils.lerp(
      settings.nearArcHeight,
      settings.farArcHeight,
      distance
    ),
    startAngle: THREE.MathUtils.lerp(
      settings.nearTakeoffAngle,
      settings.farTakeoffAngle,
      distance
    ) * DEG2RAD,
    endAngle: THREE.MathUtils.lerp(
      settings.nearLandingAngle,
      settings.farLandingAngle,
      distance
    ) * DEG2RAD
  });
  const approximateLength =
    curve.angle * (curve.sourceRadius + curve.targetRadius) * 0.5 +
    curve.arcHeight;
  const endpointFade = THREE.MathUtils.clamp(
    0.014 / Math.max(approximateLength, 1e-4),
    0.008,
    0.06
  );
  const geometry = new THREE.TubeGeometry(
    curve,
    56,
    Math.max(0.0006, Number(lineWidth) || DEFAULT_LINE_WIDTH),
    5,
    false
  );
  addAttackTubeCenterAttribute(geometry, curve);
  const flatCurve = createFlatAttackCurve(curve, globeLonOffset);
  const material = createLineMaterial(
    uniforms,
    seed,
    endpointFade,
    flatCurve
  );
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 5.6;
  mesh.frustumCulled = false;
  return { curve, flatCurve, geometry, material, mesh };
}

function buildLineMeshes(
  lineGroup,
  uniforms,
  lineWidth,
  globeLonOffset,
  curveSettings
) {
  for (const child of [...lineGroup.children]) {
    lineGroup.remove(child);
    child.geometry?.dispose();
    child.material?.dispose();
  }

  const referenceEntries = getAttackReferenceEntries(globeLonOffset);

  WORLD_CITIES.forEach((city, index) => {
    const curve = createAttackCurve(
      city,
      globeLonOffset,
      curveSettings,
      referenceEntries
    );
    const seed = (index * 0.173 + 0.21) % 1;
    // Keep the fade length roughly constant in world space so long and short
    // arcs both dissolve smoothly instead of scaling with the whole arc.
    const approximateLength =
      curve.angle * (curve.sourceRadius + curve.targetRadius) * 0.5 +
      curve.arcHeight;
    const endpointFade = THREE.MathUtils.clamp(
      0.014 / Math.max(approximateLength, 1e-4),
      0.008,
      0.06
    );
    const flatCurve = createFlatAttackCurve(curve, globeLonOffset);
    const coreWidth = Math.max(0.0006, lineWidth);
    const coreGeometry = new THREE.TubeGeometry(curve, 56, coreWidth, 5, false);
    addAttackTubeCenterAttribute(coreGeometry, curve);
    const coreMaterial = createLineMaterial(
      uniforms,
      seed,
      endpointFade,
      flatCurve
    );
    coreMaterial.userData.attackFlatTarget = curve.getPoint(1);
    coreMaterial.userData.attackArcHeight = curve.arcHeight;
    const coreMesh = new THREE.Mesh(coreGeometry, coreMaterial);
    coreMesh.renderOrder = 5.6;
    coreMesh.frustumCulled = false;
    lineGroup.add(coreMesh);
  });
}
function createAttackSourceCylinders(globeLonOffset, morphUniform, splitUniform) {
  const group = new THREE.Group();
  group.name = 'attack-source-cylinders';

  const geometry = new THREE.CylinderGeometry(1, 1, 1, 20, 1, false);
  const uniforms = {
    uBottomColor: { value: new THREE.Color('#c0264d') },
    uTopColor: { value: new THREE.Color('#ffd166') },
    uOpacity: { value: 0.85 },
    uBottomOpacity: { value: 0.12 },
    uTopOpacity: { value: 0.95 },
    uGlow: { value: 1.2 }
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      varying float vCylinderHeight;

      void main() {
        vCylinderHeight = clamp(position.y + 0.5, 0.0, 1.0);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uBottomColor;
      uniform vec3 uTopColor;
      uniform float uOpacity;
      uniform float uBottomOpacity;
      uniform float uTopOpacity;
      uniform float uGlow;
      varying float vCylinderHeight;

      void main() {
        float heightRatio = clamp(vCylinderHeight, 0.0, 1.0);
        vec3 color = mix(
          uBottomColor,
          uTopColor,
          smoothstep(0.0, 1.0, heightRatio)
        );
        color *= 1.0 + uGlow * 0.28 * heightRatio;

        float alpha = mix(
          uBottomOpacity,
          uTopOpacity,
          pow(heightRatio, 0.88)
        ) * uOpacity;

        if (alpha <= 0.002) discard;
        gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });

  const maxAttacks = Math.max(...WORLD_CITIES.map((city) => city.attacks || 1));
  const meshes = [];
  const flatQuaternion = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, 1)
  );
  const spherePositionScratch = new THREE.Vector3();
  const flatPositionScratch = new THREE.Vector3();

  WORLD_CITIES.forEach((city, index) => {
    const sphereBase = lonLatToVec3(
      city.lon,
      city.lat,
      ATTACK_CYLINDER_SURFACE_RADIUS,
      globeLonOffset
    );
    const radial = sphereBase.clone().normalize();
    const sphereQuaternion = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      radial
    );
    const flatBase = sphericalPositionToFlat(sphereBase, globeLonOffset);
    flatBase.z = ATTACK_FLAT_GROUND_Z;
    const mesh = new THREE.Mesh(geometry, material);
    const normalizedCount = Math.max(
      0.001,
      (city.attacks || 1) / maxAttacks
    );

    mesh.userData.cylinder = {
      sphereBase,
      flatBase,
      radial,
      sphereQuaternion,
      normalizedCount,
      cityIndex: index
    };
    mesh.renderOrder = 5.25;
    mesh.frustumCulled = false;
    mesh.layers.enable(0);
    group.add(mesh);
    meshes.push(mesh);
  });

  return {
    group,
    apply(settings) {
      uniforms.uBottomColor.value.set(
        settings.attackCylinderBottomColor || '#c0264d'
      );
      uniforms.uTopColor.value.set(
        settings.attackCylinderTopColor || '#ffd166'
      );
      uniforms.uOpacity.value = Math.max(
        0,
        Math.min(1, Number(settings.attackCylinderOpacity ?? 0.85))
      );
      uniforms.uBottomOpacity.value = Math.max(
        0,
        Math.min(1, Number(settings.attackCylinderBottomOpacity ?? 0.12))
      );
      uniforms.uTopOpacity.value = Math.max(
        0,
        Math.min(1, Number(settings.attackCylinderTopOpacity ?? 0.95))
      );
      uniforms.uGlow.value = Math.max(
        0,
        Number(settings.attackCylinderGlow ?? 1.2)
      );
    },
    update(time, fade, morph, split, settings, sizeScale = 1) {
      group.visible = Boolean(settings.visible);
      if (!group.visible) return;

      const safeSizeScale = THREE.MathUtils.clamp(
        Number(sizeScale) || 1,
        0.05,
        4
      );
      const heightMultiplier = Math.max(
        0.1,
        Number(settings.attackCylinderHeight ?? 1)
      );
      const contrast = Math.max(
        0.3,
        Number(settings.attackCylinderContrast ?? 1.35)
      );
      const radius = Math.max(
        0.0004,
        Number(settings.attackCylinderRadius ?? 0.0032) * safeSizeScale
      );
      const safeMorph = THREE.MathUtils.clamp(Number(morph) || 0, 0, 1);
      const safeSplit = Math.max(0, Number(split) || 0);
      uniforms.uOpacity.value =
        Math.max(0, Math.min(1, Number(settings.attackCylinderOpacity ?? 0.85))) *
        Math.max(0, fade);

      for (const mesh of meshes) {
        const data = mesh.userData.cylinder;
        if (!data) continue;
        const height = Math.max(
          0.003,
          ATTACK_CYLINDER_MAX_HEIGHT *
            Math.pow(data.normalizedCount, contrast) *
            heightMultiplier
        ) * safeSizeScale;

        spherePositionScratch
          .copy(data.sphereBase)
          .addScaledVector(data.radial, height * 0.5);

        flatPositionScratch.copy(data.flatBase);
        flatPositionScratch.x +=
          Math.sign(flatPositionScratch.x) *
          safeSplit *
          Math.sin(Math.PI * safeMorph);
        flatPositionScratch.z += height * 0.5;

        mesh.position.lerpVectors(
          spherePositionScratch,
          flatPositionScratch,
          safeMorph
        );
        mesh.quaternion.slerpQuaternions(
          data.sphereQuaternion,
          flatQuaternion,
          safeMorph
        );
        mesh.scale.set(radius, height, radius);
      }
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    }
  };
}

function createSourceRipples(globeLonOffset, morphUniform, splitUniform) {
  const group = new THREE.Group();
  group.name = 'attack-source-ripples';
  const geometry = new THREE.PlaneGeometry(2, 2);
  const innerColor = { value: new THREE.Color('#ff5c6c') };
  const outerColor = { value: new THREE.Color('#ffb36b') };

  const timeUniform = { value: 0 };
  const opacityUniform = { value: 1 };
  const meshes = [];
  const baseMeshSize = 0.045;
  let currentScale = 1;
  const flatPositionScratch = new THREE.Vector3();

  WORLD_CITIES.forEach((city, cityIndex) => {
    const center = lonLatToVec3(city.lon, city.lat, 1.0085, globeLonOffset);
    const radial = center.clone().normalize();
    const phase = (cityIndex * 0.137 + 0.19) % 1;
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uInnerColor: innerColor,
        uOuterColor: outerColor,

        uTime: timeUniform,
        uOpacity: opacityUniform,
        uPhase: { value: phase }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uInnerColor;
        uniform vec3 uOuterColor;

        uniform float uTime;
        uniform float uOpacity;
        uniform float uPhase;
        varying vec2 vUv;

        void main() {
          vec2 centered = vUv * 2.0 - 1.0;
          float radius = length(centered);
          if (radius > 1.0) discard;

          vec3 gradientColor = mix(
            uInnerColor,
            uOuterColor,
            smoothstep(0.0, 1.0, radius)
          );
          float wave = 0.0;
          for (int index = 0; index < 3; index++) {
            float age = fract(uTime * 0.62 + uPhase + float(index) / 3.0);
            float ringDistance = abs(radius - age);
            float band = 1.0 - smoothstep(0.008, 0.042, ringDistance);
            wave += band * (1.0 - age);
          }

          float centerGlow = 1.0 - smoothstep(0.0, 0.42, radius);
          float edgeFade = 1.0 - smoothstep(0.86, 1.0, radius);
          float alpha = (
            centerGlow * 0.22 +
            (1.0 - radius) * 0.10 +
            wave * 0.95
          ) * edgeFade * uOpacity;

          if (alpha <= 0.002) discard;
          gl_FragColor = vec4(gradientColor, clamp(alpha, 0.0, 1.0));
        }
      `,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      toneMapped: false
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(center);
    const sphereQuaternion = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      radial
    );
    mesh.quaternion.copy(sphereQuaternion);
    const flatCenter = sphericalPositionToFlat(center, globeLonOffset);
    flatCenter.z = ATTACK_FLAT_GROUND_Z;
    mesh.userData.attackMorph = {
      spherePosition: center.clone(),
      flatPosition: flatCenter,
      sphereQuaternion: sphereQuaternion.clone(),
      flatQuaternion: new THREE.Quaternion()
    };
    mesh.scale.setScalar(baseMeshSize);
    mesh.renderOrder = 5.35;
    mesh.frustumCulled = false;
    mesh.layers.enable(0);
    group.add(mesh);
    meshes.push(mesh);
  });

  return {
    group,
    meshes,
    setColors(inner, outer) {
      innerColor.value.set(inner || '#ff5c6c');
      outerColor.value.set(outer || '#ffb36b');
    },
    setScale(scale) {
      currentScale = Math.max(0.05, Number(scale) || 1);
      for (const mesh of meshes) {
        mesh.scale.setScalar(baseMeshSize * currentScale);
      }
    },
    update(time, fade, opacity, sizeScale = 1) {
      timeUniform.value = time;
      opacityUniform.value = fade * opacity * 1.45;
      const safeSizeScale = THREE.MathUtils.clamp(
        Number(sizeScale) || 1,
        0.05,
        4
      );

      const morph = THREE.MathUtils.clamp(
        Number(morphUniform?.value) || 0,
        0,
        1
      );
      const split = Number(splitUniform?.value) || 0;

      for (const mesh of meshes) {
        const data = mesh.userData.attackMorph;
        if (!data) continue;
        const flatX =
          data.flatPosition.x +
          Math.sign(data.flatPosition.x) * split * Math.sin(Math.PI * morph);
        flatPositionScratch.copy(data.flatPosition);
        flatPositionScratch.x = flatX;
        mesh.position.lerpVectors(
          data.spherePosition,
          flatPositionScratch,
          morph
        );
        mesh.quaternion.slerpQuaternions(
          data.sphereQuaternion,
          data.flatQuaternion,
          morph
        );
        mesh.scale.setScalar(baseMeshSize * currentScale * safeSizeScale);
      }
    },
    dispose() {
      geometry.dispose();
      for (const mesh of meshes) mesh.material.dispose();
    }
  };
}
function clipPolygonToCircle(points, radius, segments = 96) {
  const boundary = [];
  for (let index = 0; index < segments; index += 1) {
    const angle = index / segments * Math.PI * 2;
    boundary.push({
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius
    });
  }

  let output = points.map((point) => ({ x: point.x, y: point.y }));

  for (let edgeIndex = 0; edgeIndex < boundary.length; edgeIndex += 1) {
    if (output.length === 0) break;
    const a = boundary[edgeIndex];
    const b = boundary[(edgeIndex + 1) % boundary.length];
    const input = output;
    output = [];

    const isInside = (point) =>
      (b.x - a.x) * (point.y - a.y) -
      (b.y - a.y) * (point.x - a.x) >= -1e-9;
    const intersect = (p, q) => {
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const denominator = dx * ey - dy * ex;
      if (Math.abs(denominator) < 1e-12) return { x: q.x, y: q.y };
      const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / denominator;
      return { x: p.x + dx * t, y: p.y + dy * t };
    };

    for (let index = 0; index < input.length; index += 1) {
      const current = input[index];
      const previous = input[(index + input.length - 1) % input.length];
      const currentInside = isInside(current);
      const previousInside = isInside(previous);

      if (currentInside) {
        if (!previousInside) output.push(intersect(previous, current));
        output.push(current);
      } else if (previousInside) {
        output.push(intersect(previous, current));
      }
    }
  }

  return output;
}

function applyShieldSweepMaterial(material, sweepUniforms, options = {}) {
  const hexVariationUniforms = options.hexVariationUniforms || null;
  const colorIndexBoost = Number(options.colorIndexBoost) || 0;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sweepUniforms);
    if (hexVariationUniforms) {
      Object.assign(shader.uniforms, hexVariationUniforms);
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uDomeBase;
        uniform vec3 uDomeRadial;
        uniform float uDomeRadius;
        uniform mat4 uShieldAnchorInverse;
        varying float vShieldHeight;
        ${hexVariationUniforms ? `
        attribute float aHexSeed;
        varying float vHexSeed;` : ''}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 shieldWorldPosition = (
          uShieldAnchorInverse * modelMatrix * vec4(position, 1.0)
        ).xyz;
        vShieldHeight = clamp(
          dot(shieldWorldPosition - uDomeBase, uDomeRadial) / uDomeRadius,
          0.0,
          1.0
        );
        ${hexVariationUniforms ? `
        vHexSeed = aHexSeed;` : ''}`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSweepProgress;
        uniform float uSweepWidth;
        uniform float uSweepStrength;
        uniform sampler2D uShieldGradientMap;
        varying float vShieldHeight;
        ${hexVariationUniforms ? `
        uniform float uFaceOpacityCap;
        uniform float uHexTime;
        varying float vHexSeed;` : ''}`
      )
      .replace(
        '#include <opaque_fragment>',
        `float shieldSweepDistance =
          abs(vShieldHeight - uSweepProgress);
        float shieldSweepBand = 1.0 - smoothstep(
          0.0,
          max(0.001, uSweepWidth),
          shieldSweepDistance
        );
        diffuseColor.a = clamp(
          diffuseColor.a * (1.0 + shieldSweepBand * uSweepStrength),
          0.0,
          1.0
        );
        ${hexVariationUniforms ? `
        float hexPeriod = mix(0.6, 1.2, vHexSeed);
        float hexWave = 0.5 + 0.5 * sin(
          uHexTime * 6.28318530718 / hexPeriod +
          vHexSeed * 6.28318530718
        );
        float hexDynamicOpacity = mix(0.10, 0.90, hexWave);
        diffuseColor.a = clamp(
          diffuseColor.a * hexDynamicOpacity,
          0.0,
          1.0
        );
        diffuseColor.a = min(
          diffuseColor.a,
          uFaceOpacityCap * (1.0 + shieldSweepBand * uSweepStrength)
        );` : ''}
        // Use the shield's height/sweep brightness and, for hex faces, the
        // per-cell opacity as the gradient lookup coordinate. This mirrors the
        // land shader's "brightness -> palette" mapping.
        float shieldColorIndex = clamp(
          0.12 + vShieldHeight * 0.58 + shieldSweepBand * 0.30 +
          ${colorIndexBoost.toFixed(3)},
          0.0,
          1.0
        );
        ${hexVariationUniforms ? `
        shieldColorIndex = clamp(
          shieldColorIndex * 0.35 + hexDynamicOpacity * 0.65,
          0.0,
          1.0
        );` : ''}
        outgoingLight = texture2D(
          uShieldGradientMap,
          vec2(shieldColorIndex, 0.5)
        ).rgb;
        #include <opaque_fragment>`
      );
  };
  material.customProgramCacheKey = () =>
    `shield-transparency-sweep-v7-${material.type}-${
      hexVariationUniforms ? 'varied' : 'plain'
    }-${colorIndexBoost.toFixed(3)}`;
}

function createShieldGroundRipple(globeLonOffset) {
  const { radial, north, east } = getLocalBasis(
    BEIJING_LON,
    BEIJING_LAT,
    globeLonOffset
  );
  const positions = [];
  const ringRadii = [];
  const tangentDirections = [];
  const indices = [];

  const addVertex = (direction, radius, tangentDirection) => {
    const index = positions.length / 3;
    const point = direction.clone().multiplyScalar(SHIELD_RIPPLE_SURFACE_RADIUS);
    positions.push(point.x, point.y, point.z);
    ringRadii.push(radius);
    tangentDirections.push(
      tangentDirection.x,
      tangentDirection.y,
      tangentDirection.z
    );
    return index;
  };

  // Start on the shield's bottom rim instead of the projection center, then
  // extend outward on the sphere surface.
  for (let ring = 0; ring <= SHIELD_RIPPLE_RINGS; ring += 1) {
    const ringRadius = ring / SHIELD_RIPPLE_RINGS;
    const polarAngle = THREE.MathUtils.lerp(
      SHIELD_RIPPLE_BASE_ANGLE,
      SHIELD_RIPPLE_MAX_ANGLE,
      ringRadius
    );

    for (let segment = 0; segment < SHIELD_RIPPLE_SEGMENTS; segment += 1) {
      const azimuth = (segment / SHIELD_RIPPLE_SEGMENTS) * Math.PI * 2;
      const tangentDirection = east
        .clone()
        .multiplyScalar(Math.cos(azimuth))
        .addScaledVector(north, Math.sin(azimuth))
        .normalize();
      const direction = radial
        .clone()
        .multiplyScalar(Math.cos(polarAngle))
        .addScaledVector(tangentDirection, Math.sin(polarAngle))
        .normalize();

      addVertex(direction, ringRadius, tangentDirection);
    }
  }

  for (let ring = 0; ring < SHIELD_RIPPLE_RINGS; ring += 1) {
    const innerStart = ring * SHIELD_RIPPLE_SEGMENTS;
    const outerStart = innerStart + SHIELD_RIPPLE_SEGMENTS;

    for (let segment = 0; segment < SHIELD_RIPPLE_SEGMENTS; segment += 1) {
      const next = (segment + 1) % SHIELD_RIPPLE_SEGMENTS;
      const innerA = innerStart + segment;
      const innerB = innerStart + next;
      const outerA = outerStart + segment;
      const outerB = outerStart + next;
      indices.push(innerA, outerA, innerB, innerB, outerA, outerB);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute(
    'aRippleRadius',
    new THREE.Float32BufferAttribute(ringRadii, 1)
  );
  geometry.setAttribute(
    'aRippleTangent',
    new THREE.Float32BufferAttribute(tangentDirections, 3)
  );
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  const uniforms = {
    uInnerColor: { value: new THREE.Color('#b9f6ff') },
    uOuterColor: { value: new THREE.Color('#2b8cff') },
    uTime: { value: 0 },
    uOpacity: { value: 0 },
    uSpeed: { value: 0.72 },
    uRingCount: { value: 4 * SHIELD_RIPPLE_DENSITY_MULTIPLIER },
    uBandWidth: { value: 0.035 },
    uActiveRadius: {
      value: 1.6 / SHIELD_RIPPLE_MAX_SCALE
    },
    uPhase: { value: 0.18 },
    uRippleRadial: { value: radial.clone() },
    uRippleBaseAngle: { value: SHIELD_RIPPLE_BASE_ANGLE },
    uRippleMaxAngle: { value: SHIELD_RIPPLE_MAX_ANGLE },
    uRippleSurfaceRadius: { value: SHIELD_RIPPLE_SURFACE_RADIUS },
    uRippleSizeScale: { value: 1 }
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute float aRippleRadius;
      attribute vec3 aRippleTangent;
      uniform vec3 uRippleRadial;
      uniform float uRippleBaseAngle;
      uniform float uRippleMaxAngle;
      uniform float uRippleSurfaceRadius;
      uniform float uRippleSizeScale;
      varying float vRippleRadius;

      void main() {
        vRippleRadius = aRippleRadius;
        float baseAngle = asin(clamp(
          sin(uRippleBaseAngle) * uRippleSizeScale,
          0.0,
          1.0
        ));
        float maxAngle = asin(clamp(
          sin(uRippleMaxAngle) * uRippleSizeScale,
          0.0,
          1.0
        ));
        float rippleAngle = mix(baseAngle, maxAngle, aRippleRadius);
        vec3 rippleDirection =
          uRippleRadial * cos(rippleAngle) +
          aRippleTangent * sin(rippleAngle);
        vec3 ripplePosition =
          rippleDirection * uRippleSurfaceRadius;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(
          ripplePosition,
          1.0
        );
      }
    `,
    fragmentShader: `
      uniform vec3 uInnerColor;
      uniform vec3 uOuterColor;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uSpeed;
      uniform float uRingCount;
      uniform float uBandWidth;
      uniform float uActiveRadius;
      uniform float uPhase;
      varying float vRippleRadius;

      void main() {
        if (vRippleRadius > uActiveRadius) discard;

        float radius = clamp(
          vRippleRadius / max(uActiveRadius, 0.0001),
          0.0,
          1.0
        );
        float wave = 0.0;

        for (int index = 0; index < 16; index++) {
          float ringIndex = float(index);
          float ringActive = step(ringIndex + 0.5, uRingCount);
          float age = fract(
            uTime * uSpeed +
            uPhase +
            ringIndex / max(uRingCount, 1.0)
          );
          float distanceToRing = abs(radius - age);
          float band = 1.0 - smoothstep(
            uBandWidth * 0.35,
            uBandWidth,
            distanceToRing
          );
          float trail = (1.0 - age) * (1.0 - age);
          wave += band * trail * ringActive;
        }

        float centerGlow = 1.0 - smoothstep(0.0, 0.17, radius);
        float edgeFade = smoothstep(0.0, 0.008, radius) *
          (1.0 - smoothstep(0.92, 1.0, radius));
        float alpha = (
          centerGlow * 0.25 +
          (1.0 - radius) * 0.06 +
          wave * 0.92
        ) * edgeFade * uOpacity;

        if (alpha <= 0.002) discard;

        vec3 color = mix(
          uInnerColor,
          uOuterColor,
          pow(radius, 0.8)
        );
        gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });

  material.customProgramCacheKey = () => 'shield-ground-ripple-v3';
  let configuredActiveRadius = uniforms.uActiveRadius.value;
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 5.96;
  mesh.frustumCulled = false;
  mesh.visible = true;
  mesh.layers.enable(0);

  return {
    mesh,
    uniforms,
    apply(settings) {
      const colorPair = [
        settings.shieldRippleInnerColor || '#b9f6ff',
        settings.shieldRippleOuterColor || '#2b8cff'
      ];
      uniforms.uInnerColor.value.set(colorPair[0]);
      uniforms.uOuterColor.value.set(colorPair[1]);

      const numberOr = (value, fallback) => {
        const numeric = Number(value);
        return Number.isFinite(numeric) ? numeric : fallback;
      };

      uniforms.uSpeed.value = Math.max(
        0.01,
        numberOr(settings.shieldRippleSpeed, 0.72)
      );
      const ringCount = Math.max(
        1,
        Math.min(8, Math.round(numberOr(settings.shieldRippleRingCount, 4)))
      );
      uniforms.uRingCount.value =
        ringCount * SHIELD_RIPPLE_DENSITY_MULTIPLIER;
      uniforms.uBandWidth.value = Math.max(
        0.004,
        numberOr(settings.shieldRippleBandWidth, 0.035)
      );
      const rippleScale = Math.max(
        0.25,
        Math.min(3, numberOr(settings.shieldRippleScale, 1.6))
      );
      configuredActiveRadius = rippleScale / SHIELD_RIPPLE_MAX_SCALE;
      uniforms.uActiveRadius.value = configuredActiveRadius;
      mesh.visible = settings.shieldRippleVisible !== false;
    },
    update(time, fade, opacity, sizeScale = 1) {
      const safeSizeScale = THREE.MathUtils.clamp(
        Number(sizeScale) || 1,
        0.05,
        4
      );
      uniforms.uTime.value = time;
      uniforms.uOpacity.value = Math.max(0, fade * opacity * 1.12);
      uniforms.uActiveRadius.value = configuredActiveRadius;
      uniforms.uRippleSizeScale.value = safeSizeScale;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    }
  };
}

function buildShield(globeLonOffset) {
  const shieldGroup = new THREE.Group();
  const { radial, north, east } = getLocalBasis(
    BEIJING_LON,
    BEIJING_LAT,
    globeLonOffset
  );
  const base = radial.clone().multiplyScalar(DOME_BASE_RADIUS);
  const fallbackGradientData = new Uint8Array([
    22, 91, 134, 255,
    143, 240, 255, 255
  ]);
  const fallbackGradientTexture = new THREE.DataTexture(
    fallbackGradientData,
    2,
    1,
    THREE.RGBAFormat
  );
  fallbackGradientTexture.colorSpace = THREE.SRGBColorSpace;
  fallbackGradientTexture.minFilter = THREE.LinearFilter;
  fallbackGradientTexture.magFilter = THREE.LinearFilter;
  fallbackGradientTexture.wrapS = THREE.ClampToEdgeWrapping;
  fallbackGradientTexture.wrapT = THREE.ClampToEdgeWrapping;
  fallbackGradientTexture.needsUpdate = true;
  const sweepUniforms = {
    uShieldAnchorInverse: { value: new THREE.Matrix4() },
    uSweepProgress: { value: 1 },
    uSweepWidth: { value: 0.15 },
    uSweepStrength: { value: 1.35 },
    uDomeBase: { value: base.clone() },
    uDomeRadial: { value: radial.clone() },
    uDomeRadius: { value: DOME_RADIUS },
    uShieldGradientMap: { value: fallbackGradientTexture }
  };
  const hexSize = DOME_RADIUS / 5.2;
  const range = Math.ceil(DOME_PROJECTION_RADIUS / hexSize) + 1;
  const cornerAngles = [];
  const facePositions = [];
  const faceIndices = [];
  const faceSeeds = [];
  const outlineEdges = [];
  const outlineEdgeKeys = new Set();
  const outlineVertexMap = new Map();
  const domeOutlinePositions = [];
  const hexVariationUniforms = {
    uHexTime: { value: 0 },
    uFaceOpacityCap: { value: 1 }
  };
  let hexCellIndex = 0;

  const cellRandom = (seed) => {
    const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
    return value - Math.floor(value);
  };

  for (let index = 0; index < 6; index += 1) {
    cornerAngles.push(index * Math.PI / 3);
  }

  // Smooth transparent shell makes the overall object read as one complete
  // hemisphere; the hexagonal grid remains as surface detail.
  const shellGeometry = new THREE.SphereGeometry(
    DOME_RADIUS,
    64,
    32,
    0,
    Math.PI * 2,
    0,
    Math.PI / 2
  );
  const shellMaterial = new THREE.MeshBasicMaterial({
    color: 0x46d8ff,
    transparent: true,
    opacity: 0.045,
    side: THREE.DoubleSide,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
  applyShieldSweepMaterial(shellMaterial, sweepUniforms);
  const shell = new THREE.Mesh(shellGeometry, shellMaterial);
  shell.scale.setScalar(1.003);
  shell.position.copy(base);
  shell.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    radial
  );
  shell.renderOrder = 6.0;
  shell.frustumCulled = false;
  shieldGroup.add(shell);

  // Base rim plus four meridian arcs define a clean semi-circular silhouette.
  const domeOutlineRadius = DOME_RADIUS * 1.004;
  const rimSegments = 128;
  for (let index = 0; index < rimSegments; index += 1) {
    const startAngle = index / rimSegments * Math.PI * 2;
    const endAngle = (index + 1) / rimSegments * Math.PI * 2;
    const start = base
      .clone()
      .addScaledVector(east, Math.cos(startAngle) * domeOutlineRadius)
      .addScaledVector(north, Math.sin(startAngle) * domeOutlineRadius);
    const end = base
      .clone()
      .addScaledVector(east, Math.cos(endAngle) * domeOutlineRadius)
      .addScaledVector(north, Math.sin(endAngle) * domeOutlineRadius);
    domeOutlinePositions.push(start.x, start.y, start.z, end.x, end.y, end.z);
  }

  for (let meridian = 0; meridian < 4; meridian += 1) {
    const azimuth = meridian * Math.PI / 4;
    const tangentDirection = east
      .clone()
      .multiplyScalar(Math.cos(azimuth))
      .addScaledVector(north, Math.sin(azimuth));
    const arcSegments = 64;
    for (let index = 0; index < arcSegments; index += 1) {
      const startAngle = index / arcSegments * Math.PI;
      const endAngle = (index + 1) / arcSegments * Math.PI;
      const start = base
        .clone()
        .addScaledVector(
          tangentDirection,
          Math.cos(startAngle) * domeOutlineRadius
        )
        .addScaledVector(
          radial,
          Math.sin(startAngle) * domeOutlineRadius
        );
      const end = base
        .clone()
        .addScaledVector(
          tangentDirection,
          Math.cos(endAngle) * domeOutlineRadius
        )
        .addScaledVector(
          radial,
          Math.sin(endAngle) * domeOutlineRadius
        );
      domeOutlinePositions.push(start.x, start.y, start.z, end.x, end.y, end.z);
    }
  }

  const domeOutlineGeometry = new THREE.BufferGeometry();
  domeOutlineGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(domeOutlinePositions, 3)
  );
  const domeOutlineMaterial = new THREE.LineBasicMaterial({
    color: 0x7be8ff,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
  applyShieldSweepMaterial(domeOutlineMaterial, sweepUniforms);
  const domeOutline = new THREE.LineSegments(
    domeOutlineGeometry,
    domeOutlineMaterial
  );
  domeOutline.renderOrder = 6.05;
  domeOutline.frustumCulled = false;
  shieldGroup.add(domeOutline);

  // Azimuthal-equidistant mapping preserves the radial spacing of the hex
  // cells all the way to the equator, so the outer cells stay much closer to
  // regular hexagons than an orthographic projection would allow.
  const pointOnDome = (x, y) => {
    const projectedLength = Math.hypot(x, y);
    const clampedLength = Math.min(
      DOME_PROJECTION_RADIUS * 0.9999,
      projectedLength
    );
    const polarAngle =
      (clampedLength / DOME_PROJECTION_RADIUS) * Math.PI * 0.5;
    const tangentDirection = new THREE.Vector3();
    if (projectedLength > 1e-9) {
      tangentDirection
        .copy(east)
        .multiplyScalar(x / projectedLength)
        .addScaledVector(north, y / projectedLength);
    } else {
      tangentDirection.copy(east);
    }
    return base
      .clone()
      .addScaledVector(radial, Math.cos(polarAngle) * DOME_RADIUS)
      .addScaledVector(tangentDirection, Math.sin(polarAngle) * DOME_RADIUS);
  };

  for (let q = -range; q <= range; q += 1) {
    for (let r = -range; r <= range; r += 1) {
      const centerX = 1.5 * hexSize * q;
      const centerY = Math.sqrt(3) * hexSize * (r + q * 0.5);
      if (
        Math.hypot(centerX, centerY) >
        DOME_PROJECTION_RADIUS - hexSize * 0.04
      ) {
        continue;
      }

      const corners = cornerAngles.map((angle) => ({
        x: centerX + Math.cos(angle) * hexSize,
        y: centerY + Math.sin(angle) * hexSize
      }));
      // Clip only the cells that cross the equator. This fills the complete
      // hemisphere without squashing their corners onto the rim.
      const clippedCorners = clipPolygonToCircle(
        corners,
        DOME_PROJECTION_RADIUS * 0.999
      );
      if (clippedCorners.length < 3) continue;

      const hexSeed = cellRandom(hexCellIndex * 3.17 + 1.23);
      hexCellIndex += 1;

      const centerPoint = pointOnDome(centerX, centerY);
      const centerIndex = facePositions.length / 3;
      facePositions.push(centerPoint.x, centerPoint.y, centerPoint.z);
      faceSeeds.push(hexSeed);

      const cornerPoints = clippedCorners.map((corner) =>
        pointOnDome(corner.x, corner.y)
      );
      cornerPoints.forEach((point) => {
        facePositions.push(point.x, point.y, point.z);
        faceSeeds.push(hexSeed);
      });

      for (let index = 0; index < cornerPoints.length; index += 1) {
        const next = (index + 1) % cornerPoints.length;
        faceIndices.push(
          centerIndex,
          centerIndex + 1 + index,
          centerIndex + 1 + next
        );

        const startPoint = cornerPoints[index];
        const endPoint = cornerPoints[next];
        const startKey = [
          startPoint.x.toFixed(5),
          startPoint.y.toFixed(5),
          startPoint.z.toFixed(5)
        ].join(',');
        const endKey = [
          endPoint.x.toFixed(5),
          endPoint.y.toFixed(5),
          endPoint.z.toFixed(5)
        ].join(',');
        if (!outlineVertexMap.has(startKey)) {
          outlineVertexMap.set(startKey, startPoint.clone());
        }
        if (!outlineVertexMap.has(endKey)) {
          outlineVertexMap.set(endKey, endPoint.clone());
        }

        const edgeKey = startKey < endKey
          ? `${startKey}|${endKey}`
          : `${endKey}|${startKey}`;
        if (!outlineEdgeKeys.has(edgeKey)) {
          outlineEdgeKeys.add(edgeKey);
          outlineEdges.push([startPoint, endPoint]);
        }
      }
    }
  }

  const faceGeometry = new THREE.BufferGeometry();
  faceGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(facePositions, 3)
  );
  faceGeometry.setIndex(faceIndices);
  faceGeometry.setAttribute(
    'aHexSeed',
    new THREE.Float32BufferAttribute(faceSeeds, 1)
  );
  const faceMaterial = new THREE.MeshBasicMaterial({
    color: 0x46d8ff,
    transparent: true,
    opacity: 0.12,
    side: THREE.DoubleSide,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
  applyShieldSweepMaterial(faceMaterial, sweepUniforms, {
    hexVariationUniforms
  });
  const faces = new THREE.Mesh(faceGeometry, faceMaterial);
  faces.renderOrder = 6.1;
  faces.frustumCulled = false;
  shieldGroup.add(faces);

  // Build thick ribbons instead of relying on LineBasicMaterial. WebGL does
  // not reliably render line widths greater than one pixel.
  const outlineVertexPositions = [];
  const halfOutlineWidth = HEX_OUTLINE_WIDTH * 0.5;
  const outlineSteps = 4;

  for (const [start, end] of outlineEdges) {
    const localStart = start.clone().sub(base);
    const localEnd = end.clone().sub(base);
    const edgeArcLength =
      localStart.clone().normalize().angleTo(localEnd.clone().normalize()) *
      (DOME_RADIUS + 0.00045);
    const edgeTrim = Math.min(
      0.28,
      halfOutlineWidth / Math.max(edgeArcLength, 1e-6)
    );
    let previousLeft = null;
    let previousRight = null;

    for (let step = 0; step <= outlineSteps; step += 1) {
      const t = edgeTrim + (1 - edgeTrim * 2) * (step / outlineSteps);
      const domeNormal = localStart
        .clone()
        .lerp(localEnd, t)
        .normalize();
      const point = base
        .clone()
        .addScaledVector(domeNormal, DOME_RADIUS + 0.00045);
      const edgeTangent = localEnd
        .clone()
        .sub(localStart)
        .addScaledVector(
          domeNormal,
          -localEnd.clone().sub(localStart).dot(domeNormal)
        );

      if (edgeTangent.lengthSq() < 1e-10) {
        continue;
      }
      edgeTangent.normalize();

      const side = new THREE.Vector3()
        .crossVectors(domeNormal, edgeTangent)
        .normalize()
        .multiplyScalar(halfOutlineWidth);
      const left = point.clone().add(side);
      const right = point.clone().sub(side);

      if (previousLeft && previousRight) {
        outlineVertexPositions.push(
          previousLeft.x, previousLeft.y, previousLeft.z,
          previousRight.x, previousRight.y, previousRight.z,
          left.x, left.y, left.z,

          previousRight.x, previousRight.y, previousRight.z,
          right.x, right.y, right.z,
          left.x, left.y, left.z
        );
      }

      previousLeft = left;
      previousRight = right;
    }
  }

  // Add a single round join at each unique hex vertex. The edge ribbons are
  // trimmed by half a stroke width, so these caps fill the joints without
  // repeatedly stacking translucent color at the intersections.
  const joinSegments = 10;
  for (const point of outlineVertexMap.values()) {
    const domeNormal = point.clone().sub(base).normalize();
    const helper = Math.abs(domeNormal.y) > 0.999
      ? new THREE.Vector3(1, 0, 0)
      : new THREE.Vector3(0, 1, 0);
    const tangent = new THREE.Vector3()
      .crossVectors(helper, domeNormal)
      .normalize();
    const bitangent = new THREE.Vector3()
      .crossVectors(domeNormal, tangent)
      .normalize();
    const center = point
      .clone()
      .addScaledVector(domeNormal, 0.00045);
    const ring = [];

    for (let index = 0; index <= joinSegments; index += 1) {
      const angle = index / joinSegments * Math.PI * 2;
      ring.push(
        center
          .clone()
          .addScaledVector(tangent, Math.cos(angle) * halfOutlineWidth)
          .addScaledVector(bitangent, Math.sin(angle) * halfOutlineWidth)
      );
    }

    for (let index = 0; index < joinSegments; index += 1) {
      outlineVertexPositions.push(
        center.x, center.y, center.z,
        ring[index].x, ring[index].y, ring[index].z,
        ring[index + 1].x, ring[index + 1].y, ring[index + 1].z
      );
    }
  }

  const outlineGeometry = new THREE.BufferGeometry();
  outlineGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(outlineVertexPositions, 3)
  );
  const outlineMaskMaterial = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp
  });
  const outlineMask = new THREE.Mesh(outlineGeometry, outlineMaskMaterial);
  outlineMask.renderOrder = 6.19;
  outlineMask.frustumCulled = false;
  shieldGroup.add(outlineMask);

  const outlineMaterial = new THREE.MeshBasicMaterial({
    color: 0x7be8ff,
    transparent: true,
    opacity: 0.82,
    side: THREE.DoubleSide,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    // Write the outline into a stencil mask first, then let only the first
    // visible fragment at each pixel contribute color.
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: THREE.EqualStencilFunc,
    stencilZPass: THREE.ZeroStencilOp,
    toneMapped: false
  });
  applyShieldSweepMaterial(outlineMaterial, sweepUniforms, {
    colorIndexBoost: 0.2
  });
  const outlines = new THREE.Mesh(outlineGeometry, outlineMaterial);
  outlines.renderOrder = 6.2;
  outlines.frustumCulled = false;
  shieldGroup.add(outlines);

  const markerMaterial = new THREE.MeshBasicMaterial({
    color: 0xb9f6ff,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
  const marker = new THREE.Mesh(
    new THREE.SphereGeometry(0.0048, 16, 10),
    markerMaterial
  );
  marker.position.copy(base).addScaledVector(radial, 0.006);
  marker.renderOrder = 6.3;
  marker.frustumCulled = false;
  shieldGroup.add(marker);

  const groundRipple = createShieldGroundRipple(globeLonOffset);

  return {
    shieldGroup,
    shellMaterial,
    sweepUniforms,
    hexVariationUniforms,
    domeOutlineMaterial,
    faceMaterial,
    outlineMaterial,
    markerMaterial,
    groundRipple
  };
}

export function createAttackLayer({
  globeLonOffset = 0,
  lineWidth = DEFAULT_LINE_WIDTH,
  curveSettings = DEFAULT_CURVE_SETTINGS,
  lineBloomLayer = 0,
  shieldBloomLayer = 0,
  sourceRippleBloomLayer = 0,
  sourceCylinderBloomLayer = 0,
  lineGradientTexture = null,
  flowGradientTexture = null,
  morphUniform = null,
  splitUniform = null,
  mirrorUniforms = null
} = {}) {
  const group = new THREE.Group();
  group.name = 'attack-beijing-layer';
  group.visible = false;

  const lineGroup = new THREE.Group();
  lineGroup.name = 'attack-beijing-lines';
  group.add(lineGroup);

  const uniforms = {
    lineGradient: { value: lineGradientTexture },
    flowGradient: { value: flowGradientTexture },
    lineOpacity: { value: 0.7 },
    flowOpacity: { value: 1 },
    flowStyle: { value: 0 },
    fade: { value: 1 },
    time: { value: 0 },
    attackMorph: { value: 0 },
    attackSplit: { value: 0 },
    attackSizeScale: { value: 1 }
  };
  let currentLineWidth = lineWidth;
  let currentCurveSettings = normalizeCurveSettings(curveSettings);
  buildLineMeshes(
    lineGroup,
    uniforms,
    currentLineWidth,
    globeLonOffset,
    currentCurveSettings
  );

  const sourceRipples = createSourceRipples(
    globeLonOffset,
    uniforms.attackMorph,
    uniforms.attackSplit
  );
  group.add(sourceRipples.group);

  const sourceCylinders = createAttackSourceCylinders(
    globeLonOffset,
    uniforms.attackMorph,
    uniforms.attackSplit
  );
  group.add(sourceCylinders.group);

  const shield = buildShield(globeLonOffset);
  const shieldAnchor = new THREE.Group();
  shieldAnchor.name = 'attack-shield-flat-anchor';
  shieldAnchor.add(shield.shieldGroup);
  group.add(shieldAnchor);

  const groundRippleAnchor = new THREE.Group();
  groundRippleAnchor.name = 'attack-shield-ground-ripple-anchor';
  groundRippleAnchor.add(shield.groundRipple.mesh);
  group.add(groundRippleAnchor);

  const shieldBasis = getLocalBasis(
    BEIJING_LON,
    BEIJING_LAT,
    globeLonOffset
  );
  const globeBasisMatrix = new THREE.Matrix4().makeBasis(
    shieldBasis.east,
    shieldBasis.north,
    shieldBasis.radial
  );
  const flatBasisMatrix = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, 1)
  );
  const shieldFlatRotation = new THREE.Matrix4().multiplyMatrices(
    flatBasisMatrix,
    globeBasisMatrix.clone().transpose()
  );
  const shieldFlatQuaternion = new THREE.Quaternion().setFromRotationMatrix(
    shieldFlatRotation
  );
  const shieldIdentityQuaternion = new THREE.Quaternion();
  const shieldSphereBase = shieldBasis.radial
    .clone()
    .multiplyScalar(DOME_BASE_RADIUS);
  const shieldFlatBase = sphericalPositionToFlat(
    shieldSphereBase,
    globeLonOffset
  );
  shieldFlatBase.z = ATTACK_FLAT_GROUND_Z;
  const shieldDesiredBase = new THREE.Vector3();
  const shieldAnchorRotation = new THREE.Quaternion();
  const shieldAnchorOffset = new THREE.Vector3();
  const groundRippleAnchorOffset = new THREE.Vector3();

  const lineFlatTarget = new THREE.Vector3();
  const lineFlatWithSplit = new THREE.Vector3();
  const lineShieldTarget = new THREE.Vector3();
  const lineBlendedTarget = new THREE.Vector3();

  const updateShieldAnchor = (morph, split, sizeScale) => {
    shieldDesiredBase
      .copy(shieldSphereBase)
      .lerp(shieldFlatBase, morph);
    shieldDesiredBase.x +=
      Math.sign(shieldFlatBase.x) * split * Math.sin(Math.PI * morph);

    shieldAnchorRotation
      .copy(shieldIdentityQuaternion)
      .slerp(shieldFlatQuaternion, morph);
    shieldAnchor.quaternion.copy(shieldAnchorRotation);
    shield.shieldGroup.scale.setScalar(sizeScale);
    shield.shieldGroup.updateMatrix();

    shieldAnchorOffset
      .copy(shieldSphereBase)
      .multiplyScalar(sizeScale)
      .applyQuaternion(shieldAnchorRotation);
    shieldAnchor.position.copy(shieldDesiredBase).sub(shieldAnchorOffset);
    shieldAnchor.updateMatrix();
    shieldAnchor.updateMatrixWorld(true);

    groundRippleAnchor.quaternion.copy(shieldAnchorRotation);
    groundRippleAnchorOffset
      .copy(shieldSphereBase)
      .applyQuaternion(shieldAnchorRotation);
    groundRippleAnchor.position
      .copy(shieldDesiredBase)
      .sub(groundRippleAnchorOffset);
    groundRippleAnchor.updateMatrix();

    shield.sweepUniforms.uShieldAnchorInverse.value
      .copy(shieldAnchor.matrix)
      .multiply(shield.shieldGroup.matrix)
      .invert();
  };
  const updateLineFlatEndpoints = (morph, split) => {
    const rawSplit = split * Math.sin(Math.PI * morph);

    for (const mesh of lineGroup.children) {
      const material = mesh.material;
      const target = material?.userData?.attackFlatTarget;
      if (!target || !material.uniforms?.uFlatEnd) continue;

      // Work in the attack layer's own coordinate space. The reflection
      // layer has a mirrored world matrix, so converting all the way to world
      // space here would flip the endpoint twice when the shader renders it.
      group.updateWorldMatrix(true, false);
      shield.shieldGroup.updateWorldMatrix(true, false);
      lineShieldTarget.copy(target);
      shield.shieldGroup.localToWorld(lineShieldTarget);
      group.worldToLocal(lineShieldTarget);

      lineFlatTarget.copy(lineShieldTarget);
      lineFlatTarget.x -=
        Math.sign(lineFlatTarget.x) * rawSplit;
      material.uniforms.uFlatEnd.value.copy(lineFlatTarget);

      lineFlatWithSplit.copy(lineFlatTarget);
      lineFlatWithSplit.x +=
        Math.sign(lineFlatTarget.x) * rawSplit;
      lineBlendedTarget.copy(target).lerp(lineFlatWithSplit, morph);

      material.uniforms.uAttackTargetCorrection.value
        .copy(lineShieldTarget)
        .sub(lineBlendedTarget);

      const start = material.uniforms.uFlatStart.value;
      const control = material.uniforms.uFlatControl.value;
      control.copy(start).add(lineFlatTarget).multiplyScalar(0.5);

      const chordLength = Math.hypot(
        lineFlatTarget.x - start.x,
        lineFlatTarget.y - start.y
      );
      const arcHeight = Number(material.userData.attackArcHeight) || 0;
      const lateralBow = THREE.MathUtils.clamp(
        chordLength * 0.22 + arcHeight * 0.18,
        0.06,
        0.24
      );
      control.y += lateralBow;
      control.z += Math.max(0.035, arcHeight);
    }
  };
  const applyMirrorMaterials = (root) => {
    if (!mirrorUniforms) return;
    root.traverse((object) => {
      if (!object.material) return;
      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      materials.forEach((material) => {
        applySphericalMirrorMaterial(material, mirrorUniforms);
      });
    });
  };

  group.userData.shieldSweepUniforms = shield.sweepUniforms;
  group.userData.shieldHexVariationUniforms = shield.hexVariationUniforms;

  lineGroup.traverse((object) => {
    object.layers.enable(0);
    if (lineBloomLayer > 0) object.layers.enable(lineBloomLayer);
  });
  const cylinderBloomLayer =
    sourceCylinderBloomLayer > 0 ? sourceCylinderBloomLayer : lineBloomLayer;
  sourceCylinders.group.traverse((object) => {
    object.layers.enable(0);
    if (cylinderBloomLayer > 0) object.layers.enable(cylinderBloomLayer);
  });
  if (sourceRippleBloomLayer > 0) {
    sourceRipples.group.traverse((object) => {
      object.layers.enable(0);
      object.layers.enable(sourceRippleBloomLayer);
    });
  }
  shield.shieldGroup.traverse((object) => {
    object.layers.enable(0);
    if (shieldBloomLayer > 0) object.layers.enable(shieldBloomLayer);
  });
  shield.groundRipple.mesh.layers.enable(0);
  if (shieldBloomLayer > 0) {
    shield.groundRipple.mesh.layers.enable(shieldBloomLayer);
  }

  applyMirrorMaterials(group);

  return {
    group,
    apply(settings, gradientTextures = null) {
      const nextWidth = Math.max(
        0.0006,
        Number(settings.lineWidth) || DEFAULT_LINE_WIDTH
      );
      const nextCurveSettings = normalizeCurveSettings(settings);
      const curveChanged = Object.keys(DEFAULT_CURVE_SETTINGS).some(
        (key) =>
          Math.abs(nextCurveSettings[key] - currentCurveSettings[key]) > 1e-7
      );
      const widthChanged = Math.abs(nextWidth - currentLineWidth) > 1e-7;

      if (widthChanged || curveChanged) {
        currentLineWidth = nextWidth;
        currentCurveSettings = nextCurveSettings;
        buildLineMeshes(
          lineGroup,
          uniforms,
          currentLineWidth,
          globeLonOffset,
          currentCurveSettings
        );
        applyMirrorMaterials(lineGroup);
      }
      if (gradientTextures?.lineGradient) {
        uniforms.lineGradient.value = gradientTextures.lineGradient;
      }
      if (gradientTextures?.flowGradient) {
        uniforms.flowGradient.value = gradientTextures.flowGradient;
      }
      sourceRipples.setColors(
        settings.sourceRippleInnerColor,
        settings.sourceRippleOuterColor
      );
      sourceRipples.setScale(settings.sourceRippleScale ?? 1);
      sourceCylinders.apply(settings);
      if (gradientTextures?.shieldGradient) {
        shield.sweepUniforms.uShieldGradientMap.value =
          gradientTextures.shieldGradient;
      }
      uniforms.flowStyle.value = Math.max(0, Math.min(3, Math.round(Number(settings.flowStyle) || 0)));
      uniforms.lineOpacity.value = settings.lineOpacity ?? settings.opacity ?? 0.7;
      uniforms.flowOpacity.value = settings.flowOpacity ?? 1;
      const sortedShieldStops = [
        ...(settings.shieldGradientStops || [])
      ].sort((a, b) => a.position - b.position);
      const shieldMarkerColor =
        sortedShieldStops[sortedShieldStops.length - 1]?.color ||
        settings.shieldBrightColor ||
        '#8ff0ff';
      shield.markerMaterial.color.set(shieldMarkerColor);
      shield.groundRipple.apply(settings);
    },
    update(time, fade, settings, sizeScale = 1) {
      const active = fade > 0.001 && (settings.visible || settings.shieldVisible);
      group.visible = active;
      if (!active) return;

      const morph = THREE.MathUtils.clamp(
        Number(morphUniform?.value) || 0,
        0,
        1
      );
      const split = Number(splitUniform?.value) || 0;
      const safeSizeScale = THREE.MathUtils.clamp(
        Number(sizeScale) || 1,
        0.05,
        4
      );
      uniforms.attackMorph.value = morph;
      uniforms.attackSplit.value = split;
      uniforms.attackSizeScale.value = safeSizeScale;
      updateShieldAnchor(morph, split, safeSizeScale);
      updateLineFlatEndpoints(morph, split);

      const flowTime = time * settings.speed;
      lineGroup.visible = settings.visible;
      sourceRipples.group.visible = settings.visible;
      sourceRipples.update(
        flowTime,
        fade,
        settings.sourceRippleOpacity,
        safeSizeScale
      );
      sourceCylinders.update(
        time,
        fade,
        morph,
        split,
        settings,
        safeSizeScale
      );
      uniforms.time.value = flowTime;
      uniforms.lineOpacity.value = settings.lineOpacity ?? settings.opacity ?? 0.7;
      uniforms.flowOpacity.value = settings.flowOpacity ?? 1;
      uniforms.fade.value = fade;

      shield.shieldGroup.visible = settings.shieldVisible;
      groundRippleAnchor.visible = settings.shieldVisible;
      if (settings.shieldVisible) {
        // Scan only from top to bottom. Fade in near the top and fade out
        // near the bottom so the loop reset is invisible.
        const sweepCycle = (flowTime * 1.8) % 1;
        const sweepProgress = 1 - sweepCycle;
        const sweepEnvelope =
          THREE.MathUtils.smoothstep(sweepCycle, 0, 0.14) *
          (1 - THREE.MathUtils.smoothstep(sweepCycle, 0.86, 1));
        const opacitySetting = (key, fallback) => {
          const numeric = Number(settings[key]);
          return Number.isFinite(numeric)
            ? THREE.MathUtils.clamp(numeric, 0, 1)
            : fallback;
        };
        const sweepStrength = Number(settings.shieldSweepStrength);
        const shieldOpacity =
          opacitySetting('shieldOpacity', 0.7) *
          SHIELD_ADDITIVE_BLEND_SCALE;
        const outlineOpacity =
          shieldOpacity * opacitySetting('shieldOutlineOpacity', 0.92);
        const faceOpacity =
          shieldOpacity * opacitySetting('shieldFaceOpacity', 0.64);

        shield.sweepUniforms.uSweepProgress.value = sweepProgress;
        shield.sweepUniforms.uSweepStrength.value =
          (Number.isFinite(sweepStrength)
            ? THREE.MathUtils.clamp(sweepStrength, 0, 4)
            : 1.35) * sweepEnvelope;
        shield.hexVariationUniforms.uHexTime.value = time;
        shield.shellMaterial.opacity =
          shieldOpacity * opacitySetting('shieldShellOpacity', 0.06);
        shield.domeOutlineMaterial.opacity =
          shieldOpacity * opacitySetting('shieldDomeOutlineOpacity', 0.42);
        shield.faceMaterial.opacity = faceOpacity;
        shield.outlineMaterial.opacity = outlineOpacity;
        // Keep the per-cell variation visually identical to the original
        // defaults while decoupling the face cap from the outline opacity.
        shield.hexVariationUniforms.uFaceOpacityCap.value =
          Math.min(1, faceOpacity * 1.29);
        shield.markerMaterial.opacity =
          shieldOpacity * opacitySetting('shieldMarkerOpacity', 1);

        shield.groundRipple.mesh.visible =
          settings.shieldRippleVisible !== false;
        if (shield.groundRipple.mesh.visible) {
          shield.groundRipple.update(
            time,
            fade,
            shieldOpacity * opacitySetting('shieldRippleOpacity', 0.85),
            safeSizeScale
          );
        }
      }
    }
  };
}