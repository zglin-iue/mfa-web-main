import * as THREE from 'three';
import { latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

const DEG2RAD = Math.PI / 180;
const DEFAULT_SEAM_LON = -18.5;
const SURFACE_RADIUS = 1.0025;
const FLAT_Z = 0.012;

// Approximate urban-agglomeration populations, expressed in people.
export const WORLD_MAJOR_CITIES = Object.freeze([
  { name: 'Tokyo', country: 'Japan', lon: 139.69, lat: 35.69, population: 37200000 },
  { name: 'Delhi', country: 'India', lon: 77.21, lat: 28.61, population: 33800000 },
  { name: 'Shanghai', country: 'China', lon: 121.47, lat: 31.23, population: 29200000 },
  { name: 'Dhaka', country: 'Bangladesh', lon: 90.41, lat: 23.81, population: 23900000 },
  { name: 'Sao Paulo', country: 'Brazil', lon: -46.63, lat: -23.55, population: 22800000 },
  { name: 'Cairo', country: 'Egypt', lon: 31.24, lat: 30.04, population: 22600000 },
  { name: 'Mexico City', country: 'Mexico', lon: -99.13, lat: 19.43, population: 22500000 },
  { name: 'Beijing', country: 'China', lon: 116.41, lat: 39.90, population: 22200000 },
  { name: 'Mumbai', country: 'India', lon: 72.88, lat: 19.08, population: 21700000 },
  { name: 'New York', country: 'United States', lon: -74.01, lat: 40.71, population: 19000000 },
  { name: 'Osaka', country: 'Japan', lon: 135.50, lat: 34.69, population: 18900000 },
  { name: 'Chongqing', country: 'China', lon: 106.55, lat: 29.56, population: 17800000 },
  { name: 'Karachi', country: 'Pakistan', lon: 67.01, lat: 24.86, population: 17600000 },
  { name: 'Kinshasa', country: 'DR Congo', lon: 15.31, lat: -4.32, population: 17000000 },
  { name: 'Lagos', country: 'Nigeria', lon: 3.39, lat: 6.52, population: 16500000 },
  { name: 'Istanbul', country: 'Turkey', lon: 28.98, lat: 41.01, population: 16000000 },
  { name: 'Buenos Aires', country: 'Argentina', lon: -58.38, lat: -34.60, population: 15600000 },
  { name: 'Kolkata', country: 'India', lon: 88.36, lat: 22.57, population: 15600000 },
  { name: 'Manila', country: 'Philippines', lon: 120.98, lat: 14.60, population: 14900000 },
  { name: 'Guangzhou', country: 'China', lon: 113.26, lat: 23.13, population: 14600000 },
  { name: 'Tianjin', country: 'China', lon: 117.20, lat: 39.13, population: 14200000 },
  { name: 'Lahore', country: 'Pakistan', lon: 74.36, lat: 31.55, population: 14000000 },
  { name: 'Bangalore', country: 'India', lon: 77.59, lat: 12.97, population: 13600000 },
  { name: 'Rio de Janeiro', country: 'Brazil', lon: -43.17, lat: -22.91, population: 13600000 },
  { name: 'Shenzhen', country: 'China', lon: 114.06, lat: 22.55, population: 13100000 },
  { name: 'Moscow', country: 'Russia', lon: 37.62, lat: 55.75, population: 12700000 },
  { name: 'Los Angeles', country: 'United States', lon: -118.24, lat: 34.05, population: 12500000 },
  { name: 'Chennai', country: 'India', lon: 80.27, lat: 13.08, population: 12100000 },
  { name: 'Bogota', country: 'Colombia', lon: -74.07, lat: 4.71, population: 11700000 },
  { name: 'Paris', country: 'France', lon: 2.35, lat: 48.86, population: 11300000 },
  { name: 'Jakarta', country: 'Indonesia', lon: 106.85, lat: -6.21, population: 11200000 },
  { name: 'Lima', country: 'Peru', lon: -77.04, lat: -12.05, population: 11200000 },
  { name: 'Bangkok', country: 'Thailand', lon: 100.50, lat: 13.76, population: 11100000 },
  { name: 'Hyderabad', country: 'India', lon: 78.49, lat: 17.39, population: 11000000 },
  { name: 'Seoul', country: 'South Korea', lon: 126.98, lat: 37.57, population: 10000000 },
  { name: 'London', country: 'United Kingdom', lon: -0.13, lat: 51.51, population: 9800000 },
  { name: 'Nagoya', country: 'Japan', lon: 136.91, lat: 35.18, population: 9600000 },
  { name: 'Tehran', country: 'Iran', lon: 51.39, lat: 35.69, population: 9600000 },
  { name: 'Chicago', country: 'United States', lon: -87.63, lat: 41.88, population: 9000000 },
  { name: 'Ho Chi Minh City', country: 'Vietnam', lon: 106.63, lat: 10.82, population: 9000000 },
  { name: 'Luanda', country: 'Angola', lon: 13.23, lat: -8.84, population: 9000000 },
  { name: 'Wuhan', country: 'China', lon: 114.30, lat: 30.60, population: 8900000 },
  { name: 'Riyadh', country: 'Saudi Arabia', lon: 46.67, lat: 24.71, population: 7700000 },
  { name: 'Baghdad', country: 'Iraq', lon: 44.37, lat: 33.31, population: 7600000 },
  { name: 'Dallas', country: 'United States', lon: -96.80, lat: 32.78, population: 7600000 },
  { name: 'Dar es Salaam', country: 'Tanzania', lon: 39.21, lat: -6.79, population: 7400000 },
  { name: 'Santiago', country: 'Chile', lon: -70.67, lat: -33.45, population: 6900000 },
  { name: 'Houston', country: 'United States', lon: -95.37, lat: 29.76, population: 6800000 },
  { name: 'Madrid', country: 'Spain', lon: -3.70, lat: 40.42, population: 6700000 },
  { name: 'Toronto', country: 'Canada', lon: -79.38, lat: 43.65, population: 6400000 },
  { name: 'Johannesburg', country: 'South Africa', lon: 28.05, lat: -26.20, population: 6200000 },
  { name: 'Miami', country: 'United States', lon: -80.19, lat: 25.76, population: 6200000 },
  { name: 'Khartoum', country: 'Sudan', lon: 32.56, lat: 15.50, population: 6200000 },
  { name: 'Singapore', country: 'Singapore', lon: 103.82, lat: 1.35, population: 6100000 },
  { name: 'Atlanta', country: 'United States', lon: -84.39, lat: 33.75, population: 6100000 },
  { name: 'Belo Horizonte', country: 'Brazil', lon: -43.94, lat: -19.92, population: 6100000 },
  { name: 'Philadelphia', country: 'United States', lon: -75.17, lat: 39.95, population: 5800000 },
  { name: 'Abidjan', country: 'Ivory Coast', lon: -4.01, lat: 5.36, population: 5600000 },
  { name: 'Barcelona', country: 'Spain', lon: 2.17, lat: 41.39, population: 5600000 },
  { name: 'Saint Petersburg', country: 'Russia', lon: 30.34, lat: 59.93, population: 5500000 },
  { name: 'Washington DC', country: 'United States', lon: -77.04, lat: 38.91, population: 5400000 },
  { name: 'Nairobi', country: 'Kenya', lon: 36.82, lat: -1.29, population: 5200000 },
  { name: 'Addis Ababa', country: 'Ethiopia', lon: 38.75, lat: 9.02, population: 5200000 },
  { name: 'Sydney', country: 'Australia', lon: 151.21, lat: -33.87, population: 5100000 },
  { name: 'Melbourne', country: 'Australia', lon: 144.96, lat: -37.81, population: 5100000 }
]);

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

export function createWorldCityPopulationBars({
  globeLonOffset = 0,
  seamLon = DEFAULT_SEAM_LON,
  morphUniform,
  splitUniform,
  opacity = 0.86,
  heightScale = 1,
  barRadius = 0.0032,
  glow = 1.2,
  lowColor = '#2d6dff',
  highColor = '#ffb347',
  bloomLayer = 0,
  cities = WORLD_MAJOR_CITIES
}) {
  const count = cities.length;
  const populations = cities.map((city) => Number(city.population) || 0);
  const minPopulation = Math.min(...populations);
  const maxPopulation = Math.max(...populations);
  const populationSpan = Math.max(1, maxPopulation - minPopulation);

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
  const heights = new Float32Array(count);
  const ratios = new Float32Array(count);

  for (let index = 0; index < count; index += 1) {
    const city = cities[index];
    const lon = Number(city.lon);
    const lat = Number(city.lat);
    const position = lonLatToVec3(lon, lat, SURFACE_RADIUS, globeLonOffset);
    const normal = position.clone().normalize();
    const ratio = THREE.MathUtils.clamp(
      (Number(city.population) - minPopulation) / populationSpan,
      0,
      1
    );

    basePositions[index * 3] = position.x;
    basePositions[index * 3 + 1] = position.y;
    basePositions[index * 3 + 2] = position.z;
    normals[index * 3] = normal.x;
    normals[index * 3 + 1] = normal.y;
    normals[index * 3 + 2] = normal.z;
    flatPositions[index * 3] = lonToFlatX(lon, seamLon);
    flatPositions[index * 3 + 1] = latToFlatY(lat);
    flatPositions[index * 3 + 2] = FLAT_Z;
    heights[index] = 0.006 + Math.pow(ratio, 0.9) * 0.135;
    ratios[index] = ratio;
  }

  geometry.setAttribute(
    'aBasePosition',
    new THREE.InstancedBufferAttribute(basePositions, 3)
  );
  geometry.setAttribute(
    'aNormal',
    new THREE.InstancedBufferAttribute(normals, 3)
  );
  geometry.setAttribute(
    'aFlatPosition',
    new THREE.InstancedBufferAttribute(flatPositions, 3)
  );
  geometry.setAttribute(
    'aHeight',
    new THREE.InstancedBufferAttribute(heights, 1)
  );
  geometry.setAttribute(
    'aPopulationRatio',
    new THREE.InstancedBufferAttribute(ratios, 1)
  );

  const uniforms = {
    uMorph: morphUniform,
    uSplit: splitUniform,
    uOpacity: { value: opacity },
    uHeightScale: { value: heightScale },
    uBarRadius: { value: barRadius },
    uGlow: { value: glow },
    uLowColor: { value: new THREE.Color(lowColor) },
    uHighColor: { value: new THREE.Color(highColor) }
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `
      attribute vec3 aBasePosition;
      attribute vec3 aNormal;
      attribute vec3 aFlatPosition;
      attribute float aHeight;
      attribute float aPopulationRatio;
      uniform float uMorph;
      uniform float uSplit;
      uniform float uHeightScale;
      uniform float uBarRadius;
      varying float vBarT;
      varying float vPopulationRatio;
      void main() {
        vec3 radial = normalize(aNormal);
        vec3 base = mix(aBasePosition, aFlatPosition, uMorph);
        vec3 up = normalize(mix(radial, vec3(0.0, 0.0, 1.0), uMorph));
        vec3 helper = abs(up.y) < 0.99
          ? vec3(0.0, 1.0, 0.0)
          : vec3(1.0, 0.0, 0.0);
        vec3 tangent = normalize(cross(helper, up));
        vec3 bitangent = normalize(cross(up, tangent));
        float height = aHeight * uHeightScale;
        vec3 transformed =
          base +
          tangent * position.x * uBarRadius +
          bitangent * position.z * uBarRadius +
          up * position.y * height;
        transformed.x +=
          sign(aFlatPosition.x) * uSplit *
          sin(3.141592653589793 * uMorph) * uMorph;
        vBarT = clamp(position.y, 0.0, 1.0);
        vPopulationRatio = aPopulationRatio;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uMorph;
      uniform float uGlow;
      uniform vec3 uLowColor;
      uniform vec3 uHighColor;
      varying float vBarT;
      varying float vPopulationRatio;
      void main() {
        float alpha = mix(0.16, 0.96, pow(vBarT, 0.78)) * uOpacity;
        vec3 color = mix(
          uLowColor,
          uHighColor,
          smoothstep(0.0, 1.0, vPopulationRatio)
        );
        color *= mix(0.82, 1.12, pow(vBarT, 0.8));
        color *= 1.0 + max(uGlow, 0.0) * 0.18;
        gl_FragColor = vec4(color, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    toneMapped: false
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'world-major-city-population-bars';
  mesh.renderOrder = 5.82;
  mesh.frustumCulled = false;
  mesh.layers.enable(0);
  if (bloomLayer > 0) mesh.layers.enable(bloomLayer);
  mesh.userData.uniforms = uniforms;
  mesh.userData.count = count;
  mesh.userData.minPopulation = minPopulation;
  mesh.userData.maxPopulation = maxPopulation;
  mesh.userData.cities = cities;
  return mesh;
}