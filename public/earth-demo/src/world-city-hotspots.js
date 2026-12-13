import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

const DEG2RAD = Math.PI / 180;
const DEFAULT_SEAM_LON = -18.5;
const SURFACE_RADIUS = 1.0036;
const FLAT_Z = 0.0035;
const HOTSPOT_CITY_NAMES = Object.freeze([
  'Tokyo',
  'Delhi',
  'Shanghai',
  'Dhaka',
  'Sao Paulo',
  'Cairo',
  'Mexico City',
  'Beijing',
  'Mumbai',
  'Seoul',
  'Singapore',
  'Lagos',
  'Kinshasa',
  'New York'
]);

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

export function createWorldCityHotspots({
  globeLonOffset = 0,
  seamLon = DEFAULT_SEAM_LON,
  morphUniform,
  splitUniform,
  cities = [],
  color = '#7fe6ff',
  size = 3.2,
  opacity = 0.9,
  bloomLayer = 0
}) {
  const byName = new Map(cities.map((city) => [city.name, city]));
  const hotspots = HOTSPOT_CITY_NAMES
    .map((name) => byName.get(name))
    .filter(Boolean);
  const maxPopulation = Math.max(
    1,
    ...hotspots.map((city) => Number(city.population) || 0)
  );
  const count = hotspots.length;
  const spherePositions = new Float32Array(count * 3);
  const flatPositions = new Float32Array(count * 3);
  const scales = new Float32Array(count);

  hotspots.forEach((city, index) => {
    const lon = Number(city.lon);
    const lat = Number(city.lat);
    const sphere = lonLatToVec3(
      lon,
      lat,
      SURFACE_RADIUS,
      globeLonOffset
    );
    spherePositions[index * 3] = sphere.x;
    spherePositions[index * 3 + 1] = sphere.y;
    spherePositions[index * 3 + 2] = sphere.z;
    flatPositions[index * 3] = lonToFlatX(lon, seamLon);
    flatPositions[index * 3 + 1] = latToFlatY(lat);
    flatPositions[index * 3 + 2] = FLAT_Z;
    const populationRatio = Math.sqrt(
      THREE.MathUtils.clamp(
        (Number(city.population) || 0) / maxPopulation,
        0,
        1
      )
    );
    scales[index] = 0.9 + populationRatio * 0.4;
  });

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
    'aScale',
    new THREE.InstancedBufferAttribute(scales, 1)
  );
  geometry.instanceCount = count;
  baseGeometry.dispose();

  const uniforms = {
    uMorph: morphUniform,
    uSplit: splitUniform,
    uSize: { value: size },
    uOpacity: { value: opacity },
    uColor: { value: new THREE.Color(color) }
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute vec3 aSpherePosition;
      attribute vec3 aFlatPosition;
      attribute float aScale;
      uniform float uMorph;
      uniform float uSplit;
      uniform float uSize;
      varying float vScale;
      varying vec2 vQuadUv;

      void main() {
        vec3 center = mix(aSpherePosition, aFlatPosition, uMorph);
        center.x +=
          sign(aFlatPosition.x) * uSplit *
          sin(3.141592653589793 * uMorph) * uMorph;
        vec4 viewCenter = modelViewMatrix * vec4(center, 1.0);
        float distanceScale = clamp(
          -viewCenter.z / 2.8,
          0.62,
          2.6
        );
        float worldSize = uSize * 0.0023 * aScale * distanceScale;
        viewCenter.xy += position.xy * worldSize;
        gl_Position = projectionMatrix * viewCenter;
        vScale = aScale;
        vQuadUv = uv;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform vec3 uColor;
      varying float vScale;
      varying vec2 vQuadUv;

      void main() {
        vec2 point = vQuadUv * 2.0 - 1.0;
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
    toneMapped: false,
    side: THREE.DoubleSide
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'world-city-hotspots';
  mesh.renderOrder = 5.9;
  mesh.frustumCulled = false;
  mesh.layers.enable(0);
  if (bloomLayer > 0) mesh.layers.enable(bloomLayer);
  mesh.userData.uniforms = uniforms;
  mesh.userData.count = count;
  mesh.userData.cities = hotspots;
  return mesh;
}