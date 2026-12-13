import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

const DEG2RAD = Math.PI / 180;
const DEFAULT_SEAM_LON = -18.5;
const SURFACE_RADIUS = 1.0012;
const FLAT_Z = 0.001;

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

function configureTexture(texture) {
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function createWorldPopulationTextureFromCanvas(canvas, source = '') {
  const texture = new THREE.CanvasTexture(canvas);
  texture.userData.source = source;
  return configureTexture(texture);
}

export function createWorldPopulationFallbackTexture(
  cities = [],
  width = 1024,
  height = 512
) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, width, height);
  context.globalCompositeOperation = 'lighter';

  const validCities = cities.filter((city) =>
    Number.isFinite(Number(city.lon)) &&
    Number.isFinite(Number(city.lat)) &&
    Number(city.population) > 0
  );
  const maxPopulation = Math.max(
    1,
    ...validCities.map((city) => Number(city.population) || 0)
  );

  for (const city of validCities) {
    const ratio = Math.sqrt(
      THREE.MathUtils.clamp(Number(city.population) / maxPopulation, 0, 1)
    );
    const lon = Number(city.lon);
    const lat = Number(city.lat);
    const x = (lon + 180) / 360 * width;
    const y = (90 - lat) / 180 * height;
    const radius = 7 + ratio * 25;
    const alpha = 0.16 + ratio * 0.64;

    for (const offsetX of [-width, 0, width]) {
      if (Math.abs(x + offsetX - width / 2) > width / 2 + radius) continue;
      const gradient = context.createRadialGradient(
        x + offsetX,
        y,
        0,
        x + offsetX,
        y,
        radius
      );
      gradient.addColorStop(0, `rgba(255,255,255,${alpha})`);
      gradient.addColorStop(0.34, `rgba(255,255,255,${alpha * 0.62})`);
      gradient.addColorStop(0.72, `rgba(255,255,255,${alpha * 0.16})`);
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      context.fillStyle = gradient;
      context.fillRect(
        x + offsetX - radius,
        y - radius,
        radius * 2,
        radius * 2
      );
    }
  }

  context.globalCompositeOperation = 'source-over';
  return createWorldPopulationTextureFromCanvas(
    canvas,
    'world-city-agglomeration-fallback'
  );
}

function createHeatmapGeometry(globeLonOffset, seamLon) {
  const lonSegments = 192;
  const latSegments = 96;
  const seamU = (((seamLon + 180) % 360) + 360) % 360 / 360;
  const positions = [];
  const flatPositions = [];
  const mapUvs = [];
  const indices = [];

  for (let y = 0; y <= latSegments; y += 1) {
    const v = y / latSegments;
    const lat = 90 - v * 180;
    for (let x = 0; x <= lonSegments; x += 1) {
      const u = x / lonSegments;
      const lon = seamLon + u * 360;
      const sphere = lonLatToVec3(
        lon,
        lat,
        SURFACE_RADIUS,
        globeLonOffset
      );
      positions.push(sphere.x, sphere.y, sphere.z);
      flatPositions.push(
        x === lonSegments ? 1 : lonToFlatX(lon, seamLon),
        latToFlatY(lat),
        FLAT_Z
      );
      mapUvs.push(seamU + u, 1 - v);
    }
  }

  const row = lonSegments + 1;
  for (let y = 0; y < latSegments; y += 1) {
    for (let x = 0; x < lonSegments; x += 1) {
      const a = y * row + x;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geometry.setAttribute(
    'aFlatPosition',
    new THREE.Float32BufferAttribute(flatPositions, 3)
  );
  geometry.setAttribute(
    'aMapUv',
    new THREE.Float32BufferAttribute(mapUvs, 2)
  );
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

export function createWorldPopulationHeatmap({
  globeLonOffset = 0,
  seamLon = DEFAULT_SEAM_LON,
  morphUniform,
  splitUniform,
  lightingUniforms,
  texture,
  opacity = 0.55,
  intensity = 1,
  glow = 1.1,
  gradientTexture = null,
  opacityTexture = null,
  bloomLayer = 0
}) {
  const geometry = createHeatmapGeometry(globeLonOffset, seamLon);
  const uniforms = {
    uPopulationMap: { value: texture || null },
    uMorph: morphUniform,
    uSplit: splitUniform,
    uOpacity: { value: opacity },
    uIntensity: { value: intensity },
    uGlow: { value: glow },
    uReveal: { value: 1 },
    uHeatmapGradient: { value: gradientTexture || null },
    uOpacityGradient: { value: opacityTexture || null },
    uCountrySunDirection: lightingUniforms.uCountrySunDirection,
    uCountryLightStrength: lightingUniforms.uCountryLightStrength,
    uCountryLightAmbient: lightingUniforms.uCountryLightAmbient
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute vec3 aFlatPosition;
      attribute vec2 aMapUv;
      uniform float uMorph;
      uniform float uSplit;
      uniform vec3 uCountrySunDirection;
      varying vec2 vMapUv;
      varying float vDotNL;
      varying float vMorph;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;

      void main() {
        vec3 radial = normalize(position);
        vec3 transformed = mix(position, aFlatPosition, uMorph);
        transformed.x +=
          sign(aFlatPosition.x) * uSplit *
          sin(3.141592653589793 * uMorph) * uMorph;
        vMapUv = aMapUv;
        vMorph = uMorph;
        vWorldNormal = normalize(
          mat3(modelMatrix) *
          normalize(mix(radial, vec3(0.0, 0.0, 1.0), uMorph))
        );
        vWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vDotNL = dot(
          normalize(mat3(modelMatrix) * radial),
          normalize(uCountrySunDirection)
        );
        gl_Position = projectionMatrix * modelViewMatrix *
          vec4(transformed, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uPopulationMap;
      uniform float uOpacity;
      uniform float uIntensity;
      uniform float uGlow;
      uniform float uReveal;
      uniform sampler2D uHeatmapGradient;
      uniform sampler2D uOpacityGradient;
      uniform float uCountryLightStrength;
      uniform float uCountryLightAmbient;
      varying vec2 vMapUv;
      varying float vDotNL;
      varying float vMorph;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;

      void main() {
        vec4 populationSample = texture2D(uPopulationMap, vMapUv);
        float luma = max(
          populationSample.r,
          max(populationSample.g, populationSample.b)
        );
        float density = pow(clamp(luma, 0.0, 1.0), 0.72) *
          populationSample.a * uIntensity;
        if (populationSample.a <= 0.001) discard;

        float heat = smoothstep(0.008, 0.9, density);
        vec3 color = texture2D(
          uHeatmapGradient,
          vec2(clamp(heat, 0.0, 1.0), 0.5)
        ).rgb;

        float ndotl = max(vDotNL, 0.0);
        float shade = mix(
          0.96,
          mix(uCountryLightAmbient, 1.0, pow(ndotl, 0.72)),
          uCountryLightStrength
        );
        float night = smoothstep(-0.14, 0.24, vDotNL);
        shade *= mix(0.18, 1.0, night);
        shade = mix(shade, 0.82, smoothstep(0.35, 0.65, vMorph));
        // Keep 75% of the original lighting response.
        shade = mix(1.0, shade, 0.75);

        float alpha = clamp(density, 0.0, 1.0);
        alpha = texture2D(
          uOpacityGradient,
          vec2(alpha, 0.5)
        ).r * uOpacity;
        float revealThreshold = mix(
          0.92,
          -0.08,
          clamp(uReveal, 0.0, 1.0)
        );
        alpha *= smoothstep(
          revealThreshold - 0.03,
          revealThreshold + 0.03,
          heat
        );
        vec3 viewDirection = normalize(cameraPosition - vWorldPosition);
        float facing = dot(normalize(vWorldNormal), viewDirection);
        alpha *= smoothstep(-0.08, 0.22, facing);
        if (alpha <= 0.001) discard;
        gl_FragColor = vec4(
          color * clamp(shade, 0.06, 1.0) *
            (1.0 + max(uGlow, 0.0) * 0.18),
          alpha
        );
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    toneMapped: false
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'world-population-heatmap';
  mesh.renderOrder = 2.8;
  mesh.frustumCulled = false;
  mesh.layers.enable(0);
  if (bloomLayer > 0) mesh.layers.enable(bloomLayer);
  mesh.userData.uniforms = uniforms;
  mesh.userData.source = texture?.userData?.source || '';

  mesh.setTexture = (nextTexture) => {
    const previous = uniforms.uPopulationMap.value;
    uniforms.uPopulationMap.value = nextTexture || null;
    mesh.userData.source = nextTexture?.userData?.source || '';
    if (previous && previous !== nextTexture) previous.dispose();
  };

  return mesh;
}