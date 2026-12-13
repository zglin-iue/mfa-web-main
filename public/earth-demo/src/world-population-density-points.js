import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

const DEG2RAD = Math.PI / 180;
const DEFAULT_SEAM_LON = -18.5;
const SURFACE_RADIUS = 1.003;
const FLAT_Z = 0.002;
const DEFAULT_SAMPLE_WIDTH = 1024;
const DEFAULT_SAMPLE_HEIGHT = 512;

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

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function samplePopulationGrid(texture, width, height) {
  const image = texture?.image;
  if (!image) return null;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;

  context.clearRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  const cumulative = new Float64Array(width * height);
  let total = 0;

  for (let index = 0; index < cumulative.length; index += 1) {
    const offset = index * 4;
    const alpha = pixels[offset + 3] / 255;
    const density =
      Math.max(
        pixels[offset],
        pixels[offset + 1],
        pixels[offset + 2]
      ) / 255 * alpha;
    const weight = Math.pow(Math.max(0, density - 0.004), 1.55);
    total += weight;
    cumulative[index] = total;
  }

  return { cumulative, pixels, total, width, height };
}

function findWeightedIndex(cumulative, total, randomValue) {
  let low = 0;
  let high = cumulative.length - 1;
  const target = randomValue * total;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (cumulative[middle] < target) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

export function createWorldPopulationDensityPoints({
  globeLonOffset = 0,
  seamLon = DEFAULT_SEAM_LON,
  morphUniform,
  splitUniform,
  texture,
  gradientTexture = null,
  count = 42000,
  pointSize = 2.8,
  opacity = 0.82,
  glow = 1.6,
  pixelRatio = 1,
  bloomLayer = 0,
  sampleWidth = DEFAULT_SAMPLE_WIDTH,
  sampleHeight = DEFAULT_SAMPLE_HEIGHT,
  seed = 0x91e10da5
}) {
  const grid = samplePopulationGrid(texture, sampleWidth, sampleHeight);
  const pointCount = grid?.total > 0
    ? Math.max(0, Math.floor(count))
    : 0;
  const spherePositions = new Float32Array(pointCount * 3);
  const flatPositions = new Float32Array(pointCount * 3);
  const densities = new Float32Array(pointCount);

  if (grid && pointCount > 0) {
    const random = mulberry32(seed);
    const { cumulative, pixels, total, width, height } = grid;

    for (let index = 0; index < pointCount; index += 1) {
      const pixelIndex = findWeightedIndex(cumulative, total, random());
      const pixelX = pixelIndex % width;
      const pixelY = Math.floor(pixelIndex / width);
      const jitterX = random() * 0.94 - 0.47;
      const jitterY = random() * 0.94 - 0.47;
      const u = THREE.MathUtils.clamp(
        (pixelX + 0.5 + jitterX) / width,
        0,
        1
      );
      const v = THREE.MathUtils.clamp(
        (pixelY + 0.5 + jitterY) / height,
        0,
        1
      );
      const lon = -180 + u * 360;
      const lat = 90 - v * 180;
      const sphere = lonLatToVec3(
        lon,
        lat,
        SURFACE_RADIUS,
        globeLonOffset
      );
      const offset = pixelIndex * 4;
      const density =
        Math.max(pixels[offset], pixels[offset + 1], pixels[offset + 2]) /
        255;

      spherePositions[index * 3] = sphere.x;
      spherePositions[index * 3 + 1] = sphere.y;
      spherePositions[index * 3 + 2] = sphere.z;
      flatPositions[index * 3] = lonToFlatX(lon, seamLon);
      flatPositions[index * 3 + 1] = latToFlatY(lat);
      flatPositions[index * 3 + 2] = FLAT_Z;
      densities[index] = density;
    }
  }

  const baseGeometry = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = baseGeometry.index;
  geometry.setAttribute('position', baseGeometry.getAttribute('position'));
  geometry.setAttribute('uv', baseGeometry.getAttribute('uv'));
  geometry.setAttribute(
    'aSpherePosition',
    new THREE.InstancedBufferAttribute(spherePositions, 3)
  );
  geometry.setAttribute(
    'aFlatPosition',
    new THREE.InstancedBufferAttribute(flatPositions, 3)
  );
  geometry.setAttribute(
    'aDensity',
    new THREE.InstancedBufferAttribute(densities, 1)
  );
  geometry.instanceCount = pointCount;
  baseGeometry.dispose();

  const uniforms = {
    uMorph: morphUniform,
    uSplit: splitUniform,
    uPointSize: { value: pointSize },
    uOpacity: { value: opacity },
    uGlow: { value: glow },
    uPixelRatio: { value: Math.max(1, pixelRatio) },
    uGradient: { value: gradientTexture || null }
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute vec3 aSpherePosition;
      attribute vec3 aFlatPosition;
      attribute float aDensity;
      uniform float uMorph;
      uniform float uSplit;
      uniform float uPointSize;
      uniform float uPixelRatio;
      varying float vDensity;
      varying vec2 vQuadUv;

      void main() {
        vec3 center = mix(aSpherePosition, aFlatPosition, uMorph);
        center.x +=
          sign(aFlatPosition.x) * uSplit *
          sin(3.141592653589793 * uMorph) * uMorph;
        vec4 viewCenter = modelViewMatrix * vec4(center, 1.0);
        float worldSize =
          uPointSize * uPixelRatio * 0.0028 *
          mix(0.82, 1.5, clamp(aDensity, 0.0, 1.0));
        worldSize *= mix(
          1.0,
          0.75,
          smoothstep(0.35, 0.65, clamp(uMorph, 0.0, 1.0))
        );
        viewCenter.xy += position.xy * worldSize;
        gl_Position = projectionMatrix * viewCenter;
        vDensity = clamp(aDensity, 0.0, 1.0);
        vQuadUv = uv;
      }
    `,
    fragmentShader: `
      uniform sampler2D uGradient;
      uniform float uOpacity;
      uniform float uGlow;
      uniform float uMorph;
      varying float vDensity;
      varying vec2 vQuadUv;

      void main() {
        vec2 centered = vQuadUv * 2.0 - 1.0;
        float radiusSquared = dot(centered, centered);
        if (radiusSquared > 1.0) discard;

        vec3 color = texture2D(
          uGradient,
          vec2(clamp(vDensity, 0.0, 1.0), 0.5)
        ).rgb;
        // Keep the point body solid and only anti-alias the last pixel.
        float disc = 1.0 - smoothstep(0.9, 1.0, radiusSquared);
        float center = 1.0 - smoothstep(0.08, 0.72, radiusSquared);
        float alpha = disc * uOpacity * (0.9 + center * 0.1);
        color *= (1.0 + max(uGlow, 0.0) * 0.32) *
          (0.9 + center * 0.28);
        color *= mix(
          1.0,
          0.865,
          smoothstep(0.35, 0.65, clamp(uMorph, 0.0, 1.0))
        );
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

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'world-population-density-points';
  mesh.renderOrder = 3.1;
  mesh.frustumCulled = false;
  mesh.layers.enable(0);
  if (bloomLayer > 0) mesh.layers.enable(bloomLayer);
  mesh.userData.uniforms = uniforms;
  mesh.userData.pointCount = pointCount;
  return mesh;
}