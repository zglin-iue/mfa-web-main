import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createChinaPopulationBars } from './population-bars.js?v=20261021-002';
import { createChinaRailFlow, getFakeRailFlow } from './rail-flow.js?v=20261021-002';
import { createStationTrafficBars } from './station-traffic.js?v=20261021-002';
import { createWorldCityPopulationBars, WORLD_MAJOR_CITIES } from './world-city-population.js?v=20261021-glow-controls-3';
import { createWorldPopulationHeatmap, createWorldPopulationFallbackTexture, createWorldPopulationTextureFromCanvas } from './world-population-heatmap.js?v=20261021-flat-heatmap-brightness-20';
import { createWorldPopulationDensityPoints } from './world-population-density-points.js?v=20261021-flat-point-size-22';
import { createWorldCityHotspots } from './world-city-hotspots.js?v=20261021-city-hotspots-23';
import { createCloudLayer } from './cloud-layer.js?v=20261022-cloud-id-labels-3';
import { createCommunicationSatelliteLayer } from './communication-satellite-layer.js?v=gradient-map-1';
import { createAttackLayer, getAttackReferenceInfo } from './attack-layer.js?v=attack-style-1';
import { createFlightLayer } from './flight-layer.js?v=airport-pillar-1';
import { createEarthquakeLayer } from './earthquake-layer.js?v=quake-tail-window-1';
import { createTyphoonLayer } from './typhoon-layer.js?v=typhoon-focus-2';
import { createFlowLayer, FLOW_DENSITY_PRESETS } from './flow-layer.js?v=flow-layer-2';
import { createPowerPlantLayer, POWER_FUEL_PALETTE } from './power-plant-layer.js?v=power-plant-layer-15';
import { createNightLightsEffect } from './night-lights.js?v=night-lights-5';
import { createTradeFlowLayer } from './trade-flow-layer.js?v=trade-flow-3';
import {
  createSubmarineCableLayer,
  sanitizeSubmarineCableSettings,
  SUBMARINE_CABLE_STORAGE_KEY
} from './submarine-cable-layer.js?v=cable-capacity-pillar-1';
import { createSelectiveBloom } from './selective-bloom.js?v=20261021-world-cities-emissive-1';
import { FLAT_MAP_HALF_HEIGHT, latToFlatY } from './flat-map-metrics.js?v=flat-aspect-1-5';

const STORAGE_KEY = 'tianditu-earth-tk';
// 按用户要求：项目里不再内置天地图 Key（源码 / 备份 / 页面预填值都不带）。
// 每次打开由用户自己填，且不落 localStorage（见 readSavedKey / saveKey）。
const DEFAULT_TIANDITU_KEY = '';
const CACHE_NAME = 'tianditu-earth-tiles-v1';
const TILE_SIZE = 256;
const GLOBAL_TEXTURE_URLS = ['./tex/tianditu-global-8k.jpg'];
const GLOBAL_TEXTURE_SEGMENTS = 256;
// Keep the always-loaded base map within a practical GPU budget. Detail tiles
// still provide close-range resolution, while this prevents context loss on
// machines with modest VRAM.
const GLOBAL_TEXTURE_MAX_WIDTH = 4096;
const GLOBAL_TEXTURE_ANTARCTICA_SEGMENTS = 64;
const TERRAIN_HEIGHT_URL = './data/srtm_bump_4096.jpg';
const TERRAIN_CACHE_NAME = 'tianditu-earth-terrain-v1';
const TERRAIN_BUMP_BASE = 0.055;
const DEFAULT_TERRAIN_BUMP = 1;
const DEFAULT_TERRAIN_BUMP_THRESHOLD = 0;
const TERRAIN_TILE_SIZE = 256;
const TERRAIN_TILE_MIN_LEVEL = 4;
const TERRAIN_SOURCE_MAX_LEVEL = 14;
const TERRAIN_SOURCE_CACHE_LIMIT = 320;
const TERRAIN_TILE_CACHE_LIMIT = 320;
const TERRAIN_FETCH_CONCURRENCY = 6;
const TERRAIN_MAX_ELEVATION = 9000;
const TERRAIN_HEIGHT_GAMMA = 0.9;
const TERRAIN_TILE_URL_TEMPLATES = [
  './api/terrain?z={z}&x={x}&y={y}',
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png'
];
const MAX_CONCURRENCY = 8;
const MAX_TEXTURES = 450;
const SPLIT_FACTOR = 1.1;
const ROOT_LEVEL = 1;
const FLAT_MAP_LEVEL = 4;
// The sphere transform stays rigid. Only the flat-map cut follows this curve,
// so moving the seam never rotates the globe or its lighting.
const GLOBE_LON_OFFSET = 101;
const FLAT_SEAM_LON = -18.5;
const FLAT_SEAM_SOUTH_LON = FLAT_SEAM_LON;
const FLAT_SEAM_NORTH_LON = FLAT_SEAM_LON;
const FLAT_SEAM_STEP_LAT = 90;
const DEFAULT_MAX_LEVEL = 11;
// 80mm full-frame equivalent: vertical FOV = 2 * atan(24mm / (2 * 80mm)).
const CAMERA_FOCAL_LENGTH_MM = 80;
const CAMERA_SENSOR_HEIGHT_MM = 24;
const CAMERA_FOV =
  2 * Math.atan(CAMERA_SENSOR_HEIGHT_MM / (2 * CAMERA_FOCAL_LENGTH_MM)) *
  180 / Math.PI;
// Keep the previous on-screen framing while increasing the virtual focal length.
const CAMERA_DISTANCE_SCALE =
  Math.tan(35 * Math.PI / 360) / Math.tan(CAMERA_FOV * Math.PI / 360);
// Distances are measured from the globe centre. The unit sphere has radius 1,
// so this limit keeps the camera just outside the surface and allows deep
// wheel zoom into higher tile levels (z9-z11 at normal viewport sizes).
const MIN_DISTANCE = 1.10;
const MAX_DISTANCE = 10 * CAMERA_DISTANCE_SCALE;
const VIEW_LON = 105;
const VIEW_LAT = 28;
const VIEW_DISTANCE = 4.0 * CAMERA_DISTANCE_SCALE;
// 默认视角：用户可以把「当前摆放好的视角」存成默认，之后刷新 / 点「重置视角」都回到这里。
// 没存过时用上面 VIEW_LON / VIEW_LAT / VIEW_DISTANCE 这组内置值（行为与以前完全一致）。
const DEFAULT_VIEW_STORAGE_KEY = 'tianditu-earth-default-view-v1';
let savedDefaultView = readSavedDefaultView();
const FLAT_VIEW_DISTANCE = 2.5 * CAMERA_DISTANCE_SCALE;
// The flat map is a 2 x 1 world-unit plane, so this allows close map drill-down.
const FLAT_MIN_DISTANCE = 0.28;
const FLAT_MAX_DISTANCE = 5.5 * CAMERA_DISTANCE_SCALE;
const BASE_ROTATE_SPEED = 0.45;
const DEG2RAD = Math.PI / 180;
// The plane always opens from this fixed elevation angle.
const FLAT_CAMERA_PITCH = 40 * DEG2RAD;
const SPECULAR_HIGHLIGHT_AZIMUTH = 48 * DEG2RAD;
const SPECULAR_HIGHLIGHT_ELEVATION = 43 * DEG2RAD;
const FLAT_MAX_PITCH = 70 * DEG2RAD;
const ATMOSPHERE_FADE_MS = 300;
const MAP_MORPH_DURATION_MS = 800;
const REFLECTION_MORPH_FADE_MS = 200;

const MAX_GRADIENT_STOPS = 16;
const GRADIENT_LUT_SIZE = 256;
const SURFACE_STORAGE_KEY = 'tianditu-earth-surface-v1';
const GRATICULE_STORAGE_KEY = 'tianditu-earth-graticule';
const DEFAULT_GRATICULE_SETTINGS = Object.freeze({
  visible: true,
  labelsVisible: true,
  spacing: 15,
  color: '#8dc8ff',
  opacity: 0.3
});
const GRATICULE_LABEL_RADIUS = 1.0028;
const LEGACY_LIGHT_STORAGE_KEY = 'tianditu-earth-lighting';
const LIGHT_STORAGE_KEYS = Object.freeze({
  globe: 'tianditu-earth-lighting-globe-v1',
  flat: 'tianditu-earth-lighting-flat-v1'
});
const LIGHT_SETTINGS_VERSION = 8;
const DEFAULT_LIGHT_SETTINGS = Object.freeze({
  // Keep diffuse lighting and the terminator tied to the real light angle.
  azimuth: -20,
  elevation: 30,
  intensity: 2.7,
  fillIntensity: 0.3,
  ambientIntensity: 0.24,
  fillColor: '#8fb7ff',
  ambientColor: '#7b99c0',
  backgroundColor: '#03060d',
  specularAzimuth: 48,
  specularElevation: 43,
  exposure: 1.05,
  terminatorSoftness: 0.5,
  color: '#ffffff'
});

const DEFAULT_OUTER_HALO_LAYER = Object.freeze({
  visible: true,
  outward: true,
  color: '#7fc4ff',
  opacity: 0.36,
  radius: 1.072,
  softness: 0.72,
  lightResponse: 0.85
});
const SCAN_STORAGE_KEY = 'tianditu-earth-surface-scan-v1';
const DEFAULT_SCAN_SETTINGS = Object.freeze({
  visible: true,
  color: '#8fe8ff',
  opacity: 0.75,
  speed: 0.12,
  rings: 13,
  lineWidthPx: 1.5,
  scanWidth: 0.025,
  trailLength: 0.25
});
const ORBIT_STORAGE_KEY = 'tianditu-earth-orbit-rings-v1';
const DEFAULT_ORBIT_SETTINGS = Object.freeze({
  visible: true,
  ringColor: '#6fd6ff',
  ringThickness: 1,
  angleMinA: -35,
  angleMaxA: 35,
  angleMinB: -60,
  angleMaxB: 60,
  dotColor: '#eaffff',
  opacity: 0.85,
  speed: 1,
  dotCount: 18,
  dotSizePx: 6
});
const ORBIT_RING_RADIUS_A = 1.215;
const ORBIT_RING_RADIUS_B = 1.285;
const ORBIT_CORE_TUBE_RADIUS = 0.0032;
const ORBIT_GLOW_TUBE_RADIUS = 0.013;
const SURFACE_POINTS_STORAGE_KEY = 'tianditu-earth-surface-points-v1';
const DEFAULT_SURFACE_POINTS_SETTINGS = Object.freeze({
  visible: true,
  color: '#b9efff',
  opacity: 0.65,
  sizePx: 1.6,
  count: 30000,
  twinkle: 0.2,
  twinkleSpeed: 0.7
});
const SURFACE_POINTS_RADIUS = 1.0008;
// 国家着色（动效）：白色半透明填充，每个国家在自己的透明度区间里随机摆动。
const COUNTRY_FILL_STORAGE_KEY = 'tianditu-earth-country-fill-v1';
const DEFAULT_COUNTRY_FILL_SETTINGS = Object.freeze({
  visible: true,
  color: '#ffffff',
  minOpacity: 0.03,
  maxOpacity: 0.2,
  speed: 0.35,
  randomness: 0.6
});
// 比地表高一点点，但比国界线（1.0022 / 1.0026）低，线仍然压在填充上面。
const COUNTRY_FILL_RADIUS = 1.0016;
const COUNTRY_FILL_FLAT_Z = 0.0012;
const COUNTRY_FILL_SEAM_LON = FLAT_SEAM_LON;
const FLIGHT_STORAGE_KEY = 'tianditu-earth-flight-history-v1';
const FLIGHT_MANIFEST_URL = './data/flights/manifest.json';
const FLIGHT_BLOOM_LAYER = 12;
const WORLD_CITY_BLOOM_LAYER = 13;
const HEATMAP_BLOOM_LAYER = 14;
const WORLD_POPULATION_POINTS_BLOOM_LAYER = 15;
const WORLD_HEATMAP_REVEAL_DURATION_MS = 2000;
const FLIGHT_DEFAULT_TIME_SECONDS = 12 * 60 * 60;
const DEFAULT_FLIGHT_SETTINGS = Object.freeze({
  visible: false,
  dateId: 'sample-01',
  airportsVisible: true,
  airportColor: '#7fe6ff',
  airportSize: 2.4,
  airportOpacity: 0.82,
  airportPillarVisible: true,
  airportPillarHeight: 0.05,
  airportPillarWidth: 0.01,
  airportPillarOpacity: 0.35,
  airportPillarSoftness: 1.45,
  routesVisible: true,
  routeColor: '#3f8db7',
  routeOpacity: 0.08,
  routeWidth: 0.0009,
  activeVisible: true,
  activeColor: '#8ff5ff',
  activeOpacity: 0.92,
  trailMinutes: 15,
  activeGlow: 1.1,
  playing: true,
  speed: 600,
  timeSeconds: FLIGHT_DEFAULT_TIME_SECONDS
});
const DEFAULT_WORLD_HEATMAP_STOPS = Object.freeze([
  Object.freeze({ position: 0, color: '#1646a8' }),
  Object.freeze({ position: 0.42, color: '#00d7ff' }),
  Object.freeze({ position: 0.72, color: '#ffe56d' }),
  Object.freeze({ position: 1, color: '#ff4b2f' })
]);
const DEFAULT_WORLD_HEATMAP_ALPHA_STOPS = Object.freeze([
  Object.freeze({ position: 0, opacity: 0.02 }),
  Object.freeze({ position: 0.24, opacity: 0.12 }),
  Object.freeze({ position: 0.62, opacity: 0.5 }),
  Object.freeze({ position: 1, opacity: 1 })
]);
const WORLD_CITY_POPULATION_STORAGE_KEY =
  'tianditu-earth-world-city-population-v1';
const WORLD_CITY_POPULATION_STORAGE_VERSION = 4;
const WORLD_POPULATION_POINTS_STYLE_VERSION = 3;
const DEFAULT_WORLD_CITY_POPULATION_SETTINGS = Object.freeze({
  visible: true,
  opacity: 0.86,
  heightScale: 1,
  barRadius: 0.0032,
  glow: 1.2,
  lowColor: '#2d6dff',
  highColor: '#ffb347',
  heatmapVisible: true,
  heatmapOpacity: 0.55,
  heatmapIntensity: 1,
  heatmapGlow: 1.1,
  heatmapPointsVisible: true,
  heatmapPointSize: 2.8,
  heatmapPointOpacity: 0.82,
  heatmapPointGlow: 1.6,
  markersVisible: true,
  markerColor: '#7fe6ff',
  markerSize: 3.2,
  markerOpacity: 0.9,
  heatmapGradientStops: DEFAULT_WORLD_HEATMAP_STOPS,
  heatmapOpacityStops: DEFAULT_WORLD_HEATMAP_ALPHA_STOPS
});
const COMMUNICATION_SATELLITE_STORAGE_KEY = 'tianditu-earth-communication-satellites-v1';
const DEFAULT_COMMUNICATION_SATELLITE_SETTINGS = Object.freeze({
  visible: true,
  showGroundLinks: true,
  showStationTriangle: true,
  showStationPillar: true,
  showInterSatelliteLinks: true,
  showOrbitPlanes: true,
  showStationSprite: true,
  uniformOrbitHeight: true,
  orbitPlaneOpacity: 0.2,
  opacity: 0.88,
  lineOpacity: 0.52,
  stationTriangleOpacity: 0.18,
  stationPillarHeight: 0.08,
  stationPillarWidth: 0.012,
  stationPillarOpacity: 0.4,
  stationPillarSoftness: 1.45,
  pointSize: 2.4,
  stationMarkerSize: 0.2,
  stationGlowGain: 1.25,
    stationAlphaBoost: 1,
  stationAnimSpeed: 1,
  minElevation: 10,
  maxGroundLinks: 2,
  interLinkRange: 2600,
  interLinkCurve: 1,
  timeScale: 12,
  satelliteColor: '#7fe8ff',
  orbitColor: '#7fe8ff',
  stationColor: '#ffd166',
  // 渐变映射（按透明度/明度把颜色从「淡部色」插值到「亮部色」）：
  // 颜色留空 = 跟随 stationColor，等于关闭渐变，观感和旧版一致
  stationGradientLow: '',
  stationGradientHigh: '',
  stationGradientPos: 0.5,
  pillarGradientLow: '',
  pillarGradientHigh: '',
  pillarGradientPos: 0.5,
  lineColor: '#58d7ff',
  groundLineColor: '#58d7ff'
});
const CLOUD_STORAGE_KEY = 'tianditu-earth-cloud-layer-v1';
const DEFAULT_CLOUD_SETTINGS = Object.freeze({
  visible: true,
  opacity: 0.62,
  coverage: 0.54,
  windSpeed: 1,
  windDirection: 0,
  evolutionSpeed: 1,
  scale: 0.2,
  softness: 0.12,
  height: 0,
  lightStrength: 0.75,
  noiseScale: 24,
  noiseInfluence: 0.16,
  noiseSpeed: 1,
  flatEdgeFadeWidth: 0.12,
  dayColor: '#f4fbff',
  nightColor: '#526884',
  terminatorColor: '#ffd2a6'
});
const CLOUD_BASE_TEXTURE_URL =
  './data/cloud_texture_ea_1_4096.jpg?v=20261022-cloud-ea-1';
const CLOUD_CLUMP_TEXTURE_URL =
  './data/cloud_clumps_ea_1_2048.png?v=20261022-cloud-clumps-1';
const CLOUD_CLUMP_PARAMS_URL =
  './data/cloud_clump_params_ea_1.png?v=20261022-cloud-clumps-neighbor-stagger-3';
const CLOUD_BLUR_TEXTURE_URL =
  './data/cloud_texture_ea_1_low_512.png?v=20261022-cloud-blur-1';
const CLOUD_DETAIL_NOISE_URL =
  './data/cloud_noise_512.png?v=20261022-cloud-noise-isotropic-2';
const CLOUD_CLUMP_LABELS_URL =
  './data/cloud_clump_labels_4096.png?v=20261022-cloud-labels-1';
const ATTACK_STORAGE_KEY = 'tianditu-earth-attack-beijing-v1';
const LAYER_MASTER_STORAGE_KEY = 'tianditu-earth-layer-masters-v1';
const LAYER_MASTER_CATEGORIES = Object.freeze([
  'population',
  'transport',
  'cables',
  'attack',
  'flight',
  'worldCities',
  'satellites',
  'earthquake',
  'typhoon',
  'flow',
  'powerPlants'
]);
const DEFAULT_LAYER_MASTER_STATES = Object.freeze({
  population: true,
  transport: true,
  cables: true,
  attack: true,
  flight: true,
  worldCities: true,
  satellites: true,
  earthquake: true,
  typhoon: true,
  flow: true,
  powerPlants: true
});
const ATTACK_LINE_BLOOM_LAYER = 2;
const DEFAULT_ATTACK_LINE_STOPS = Object.freeze([
  Object.freeze({ position: 0, color: '#ff5c6c' }),
  Object.freeze({ position: 1, color: '#ffb36b' })
]);
const DEFAULT_ATTACK_FLOW_STOPS = Object.freeze([
  Object.freeze({ position: 0, color: '#ffb36b' }),
  Object.freeze({ position: 0.45, color: '#ffffff' }),
  Object.freeze({ position: 1, color: '#8ff6ff' })
]);
const DEFAULT_ATTACK_SHIELD_STOPS = Object.freeze([
  Object.freeze({ position: 0, color: '#0b2b40' }),
  Object.freeze({ position: 0.52, color: '#165b86' }),
  Object.freeze({ position: 1, color: '#8ff0ff' })
]);
const ATTACK_SHIELD_BLOOM_LAYER = 4;
const ATTACK_OCCLUDER_LAYER = 3;
const ATTACK_SOURCE_BLOOM_LAYER = 8;
const ATTACK_CYLINDER_BLOOM_LAYER = 9;
const ATTACK_REFLECTION_LINE_BLOOM_LAYER = 6;
const ATTACK_REFLECTION_SHIELD_BLOOM_LAYER = 7;
const ATTACK_REFLECTION_SOURCE_BLOOM_LAYER = 10;
const ATTACK_REFLECTION_CYLINDER_BLOOM_LAYER = 11;
const DEFAULT_ATTACK_SETTINGS = Object.freeze({
  visible: true,
  startColor: '#ff5c6c',
  endColor: '#ffb36b',
  headColor: '#ffffff',
  lineGlow: 1.2,
  shieldGlow: 1.2,
  flowStyle: 0,
  lineGradientStops: DEFAULT_ATTACK_LINE_STOPS,
  flowGradientStops: DEFAULT_ATTACK_FLOW_STOPS,
  shieldGradientStops: DEFAULT_ATTACK_SHIELD_STOPS,
  lineOpacity: 0.7,
  flowOpacity: 1,
  opacity: 0.86,
  speed: 0.42,
  lineWidth: 0.0024,
  nearArcHeight: 0.04,
  nearTakeoffAngle: 65,
  nearLandingAngle: 55,
  farArcHeight: 0.23,
  farTakeoffAngle: 55,
  farLandingAngle: 45,
  sourceRippleInnerColor: '#ff5c6c',
  sourceRippleOuterColor: '#ffb36b',
  sourceRippleOpacity: 0.9,
  sourceRippleScale: 1,
  attackCylinderVisible: true,
  attackCylinderBottomColor: '#c0264d',
  attackCylinderTopColor: '#ffd166',
  attackCylinderOpacity: 0.85,
  attackCylinderBottomOpacity: 0.12,
  attackCylinderTopOpacity: 0.95,
  attackCylinderHeight: 1,
  attackCylinderContrast: 1.35,
  attackCylinderRadius: 0.0032,
  attackCylinderGlow: 1.2,
  shieldVisible: true,
  shieldColor: '#165b86',
  shieldBrightColor: '#8ff0ff',
  shieldOpacity: 0.7,
  shieldShellOpacity: 0.06,
  shieldDomeOutlineOpacity: 0.42,
  shieldFaceOpacity: 0.64,
  shieldOutlineOpacity: 0.92,
  shieldMarkerOpacity: 1,
  shieldSweepStrength: 1.35,
  shieldRippleVisible: true,
  shieldRippleInnerColor: '#b9f6ff',
  shieldRippleOuterColor: '#2b8cff',
  shieldRippleOpacity: 0.85,
  shieldRippleScale: 1.6,
  shieldRippleSpeed: 0.72,
  shieldRippleRingCount: 4,
  shieldRippleBandWidth: 0.035
});
const IMAGE_HALO_STORAGE_KEY = 'tianditu-earth-image-halo-v1';
const DEFAULT_IMAGE_HALO_STOPS = Object.freeze([
  Object.freeze({ position: 0, color: '#0b2a4a' }),
  Object.freeze({ position: 0.5, color: '#2b8cff' }),
  Object.freeze({ position: 1, color: '#ffffff' })
]);
const DEFAULT_IMAGE_HALO_SETTINGS = Object.freeze({
  visible: true,
  opacity: 0.85,
  scale: 1
});
const HALO_STORAGE_KEY = 'tianditu-earth-halos-v1';
const EARTH_TEMPLATE_STORAGE_KEY = 'tianditu-earth-style-templates-v1';
const EARTH_ACTIVE_TEMPLATE_STORAGE_KEY = 'tianditu-earth-active-style-template-v1';
const EARTH_TEMPLATE_STORAGE_VERSION = 3;
// 效果模板快照自身的版本：5 = 多了国家着色（snapshot.countryFill），
// 6 = 多了风场 / 洋流、全球电厂、夜间灯光（snapshot.flow / powerPlants / nightLights）
const EARTH_TEMPLATE_SNAPSHOT_VERSION = 6;
const CLOUD_TEMPLATE_SYNC_VERSION_KEY = 'tianditu-earth-cloud-template-sync-v1';
const CLOUD_TEMPLATE_SYNC_VERSION = '1';
const MAX_EARTH_TEMPLATES = 50;
const HALO_STORAGE_VERSION = 2;
const MAX_HALO_LAYERS = 5;
const DEFAULT_HALO_LAYER = Object.freeze({
  visible: true,
  outward: false,
  color: '#58a8ff',
  opacity: 0.4,
  radius: 1.012,
  softness: 0.6,
  lightResponse: 0.9
});
let haloLayerSeed = 0;
let earthTemplateSeed = 0;
const DEFAULT_MATERIAL_SETTINGS = Object.freeze({
  land: {
    roughness: 0.72,
    specularIntensity: 0.3,
    reflectionIntensity: 0.35
  },
  ocean: {
    roughness: 0.22,
    specularIntensity: 0.85,
    reflectionIntensity: 1.0
  }
});
const LIGHT_LIMITS = Object.freeze({
  azimuth: [-180, 180],
  elevation: [0, 89],
  intensity: [0, 5],
  fillIntensity: [0, 2],
  ambientIntensity: [0, 2],
  specularAzimuth: [-180, 180],
  specularElevation: [0, 89],
  exposure: [0.5, 2],
  terminatorSoftness: [0, 1]
});

const DEFAULT_LAND_STOPS = [
  { position: 0.0, color: '#15271d' },
  { position: 0.52, color: '#4a6b43' },
  { position: 1.0, color: '#b9a36a' }
];

const DEFAULT_OCEAN_STOPS = [
  { position: 0.0, color: '#03182b' },
  { position: 0.55, color: '#0b4f73' },
  { position: 1.0, color: '#1d7fa0' }
];

const DEFAULT_ATTACK_REFLECTION_SETTINGS = Object.freeze({
  strength: 0.6,
  lineWeight: 1,
  shieldWeight: 1,
  sourceWeight: 1,
  cylinderWeight: 1,
  distortion: 0.025,
  blurAmount: 0.35,
  fresnelPower: 3,
  baseAmount: 0.35,
  roughnessFloor: 0.25,
  mirrorStrength: 1,
  mirrorPlaneHeight: 0,
  mirrorDepthFade: 0.18,
  mirrorOffsetX: 0,
  mirrorOffsetY: 0
});
const DEFAULT_ATTACK_REFLECTION_STRENGTH =
  DEFAULT_ATTACK_REFLECTION_SETTINGS.strength;

const DEFAULT_FLAT_GRID_SETTINGS = Object.freeze({
  size: 3.2,
  color: '#ffffff',
  opacity: 0.55
});
const DEFAULT_FLAT_OCEAN_SETTINGS = Object.freeze({
  color: '#4f93b1',
  opacity: 0.95,
  fadeWidth: 6,
  edgeFade: 0.06
});

const savedSurfaceSettings = readSavedSurfaceSettings();

const COUNTRY_STORAGE_KEY = 'tianditu-earth-borders';
const DEFAULT_COUNTRY_SETTINGS = Object.freeze({
  worldVisible: true,
  worldColor: '#55b8ff',
  worldOpacity: 0.55,
  chinaVisible: true,
  chinaColor: '#ffd166',
  chinaOpacity: 0.95,
  southChinaSeaVisible: true,
  southChinaSeaColor: '#ff8a65',
  southChinaSeaOpacity: 0.95,
  provincesVisible: true,
  provinceColor: '#7fe0ff',
  provinceOpacity: 0.72,
  labelsVisible: true,
  labelColor: '#f5fbff',
  labelOpacity: 0.82,
  labelSize: 12
});
const SOUTH_CHINA_SEA_DASH_URL = './data/south-china-sea-ten-dash-line.geojson';
const SOUTH_CHINA_SEA_DASH_RADIUS = 1.0028;
const COUNTRY_BOUNDARY_URLS = [
  { url: './data/ne_50m_admin_0_countries.geojson', label: 'Natural Earth 50m' },
  { url: 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_50m_admin_0_countries.geojson', label: 'Natural Earth 50m' },
  { url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson', label: 'Natural Earth 50m' },
  { url: 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_110m_admin_0_countries.geojson', label: 'Natural Earth 110m' },
  { url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson', label: 'Natural Earth 110m' }
];
const COUNTRY_BOUNDARY_RADIUS = 1.0022;
const CHINA_PROVINCE_BOUNDARY_RADIUS = 1.0024;
const CHINA_BOUNDARY_RADIUS = 1.0026;
const CHINA_PROVINCE_BOUNDARY_URL = './data/china_province_boundaries.geojson';
const CHINA_HIGH_SPEED_RAIL_URL = './data/china_high_speed_rail.geojson?v=20261021-002';
const CHINA_HIGH_SPEED_RAIL_RADIUS = 1.0055;
const CHINA_HIGH_SPEED_RAIL_STATION_URL = './data/china_high_speed_rail_stations.geojson?v=20261021-002';
const CHINA_HIGH_SPEED_RAIL_STATION_RADIUS = 1.006;
const CHINA_RAIL_FLOW_FLAT_Z = 0.0042;
const RAIL_FLOW_CORRIDORS = Object.freeze([
  [[116.4, 39.9], [117.2, 39.0], [118.0, 36.7], [119.0, 33.0], [120.3, 31.3], [121.5, 31.2]],
  [[116.4, 39.9], [114.5, 38.0], [113.6, 34.7], [113.3, 30.6], [113.0, 26.0], [113.3, 23.1]],
  [[116.4, 39.9], [118.0, 41.5], [120.5, 43.5], [123.5, 45.0], [126.6, 45.8]],
  [[121.5, 31.2], [119.0, 30.0], [116.5, 28.5], [113.0, 28.0], [110.0, 27.0], [106.5, 26.5], [104.0, 25.0], [102.7, 25.0]],
  [[104.0, 30.6], [105.5, 30.0], [106.5, 29.5]]
]);
const RAIL_STORAGE_KEY = 'tianditu-earth-rail-v1';
const OVERPASS_RAIL_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter'
];
const OVERPASS_RAIL_QUERY = `[out:json][timeout:180];
area["ISO3166-1"="CN"][admin_level=2]->.a;
(
  way["railway"="rail"]["highspeed"="yes"](area.a);
  way["railway"="rail"]["maxspeed"~"^(2[0-9]{2}|3[0-9]{2})$"](area.a);
)->.lines;
(
  .lines;
  node["railway"="station"](around.lines:5000);
  node["railway"="halt"](around.lines:5000);
);
out geom;`;

const DEFAULT_RAIL_SETTINGS = Object.freeze({
  visible: true,
  color: '#ff5f7a',
  opacity: 0.92,
  stationsVisible: true,
  stationColor: '#ffe08a',
  stationOpacity: 0.95,
  stationSize: 0.008,
  stationNearbyOnly: true,
  stationNearbyDistance: 10,
  flowVisible: true,
  flowOpacity: 0.58,
  flowHeight: 1,
  stationTrafficVisible: true,
  stationTrafficOpacity: 0.7,
  stationTrafficHeight: 1
});
const COUNTRY_LABEL_RADIUS = 1.0032;
const COUNTRY_LABEL_CANVAS_HEIGHT = 64;
const COUNTRY_LABEL_FONT_SIZE = 40;
const COUNTRY_LABEL_FLAT_SCALE = 0.8;
const LAND_BOUNDARY_URLS = [
  { url: './data/ne_10m_land.geojson', label: 'Natural Earth 10m' },
  { url: 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_10m_land.geojson', label: 'Natural Earth 10m' },
  { url: 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_land.geojson', label: 'Natural Earth 10m' },
  { url: 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_50m_land.geojson', label: 'Natural Earth 50m' },
  { url: 'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_110m_land.geojson', label: 'Natural Earth 110m' }
];

const POPULATION_STORAGE_KEY = 'tianditu-earth-population-v1';
const POPULATION_CACHE_NAME = 'tianditu-earth-population-tiles-v1';
const POPULATION_TILE_SIZE = 256;
const GLOBAL_POPULATION_HEATMAP_ZOOM = 3;
const GLOBAL_POPULATION_HEATMAP_SIZE = 4096;
const DEFAULT_POPULATION_STOPS = Object.freeze([
  Object.freeze({ position: 0, color: '#163a8a' }),
  Object.freeze({ position: 0.2, color: '#2d6dff' }),
  Object.freeze({ position: 0.45, color: '#20d6d0' }),
  Object.freeze({ position: 0.68, color: '#ff5f9e' }),
  Object.freeze({ position: 0.86, color: '#ff7a2f' }),
  Object.freeze({ position: 1, color: '#ffd166' })
]);
const POPULATION_STYLE_VERSION = 3;
const DEFAULT_POPULATION_SETTINGS = Object.freeze({
  visible: false,
  opacity: 0.78,
  displayStyle: 'points',
  barHeight: 1,
  filterMin: 0,
  filterMax: null,
  pointSize: 1,
  glowIntensity: 0.225,
  gradientStops: DEFAULT_POPULATION_STOPS,
  styleVersion: POPULATION_STYLE_VERSION
});
const POPULATION_WMS_SOURCES = Object.freeze([
  { id: 'ghsl', label: 'GHSL' },
  { id: 'gpw', label: 'SEDAC GPWv4' }
]);
const CHINA_POPULATION_BOUNDS = Object.freeze({
  west: 73,
  south: 18,
  east: 135,
  north: 54
});
const CHINA_POPULATION_ZOOM = 5;
const CHINA_POPULATION_SAMPLE_STEP = 1;
const CHINA_POPULATION_MAX_POINTS = 60000;
const CHINA_POPULATION_POINT_RADIUS = 1.0012;
const CHINA_POPULATION_BASE_POINT_SIZE = 0.016;
const CHINA_POPULATION_BAR_HALF_WIDTH = 0.00036;
const CHINA_POPULATION_BAR_RADIUS = 1.0015;
const POPULATION_FILTER_SLIDER_MAX = 1000;
const POPULATION_HEAT_STOPS = Object.freeze([
  Object.freeze({ position: 0, color: '#3f8dff' }),
  Object.freeze({ position: 0.34, color: '#ff5f9e' }),
  Object.freeze({ position: 0.68, color: '#ff7a45' }),
  Object.freeze({ position: 1, color: '#ffe08a' })
]);
const landLut = createGradientLutTexture();
const oceanLut = createGradientLutTexture();
const haloImageLut = createGradientLutTexture();
const attackLineLut = createGradientLutTexture();
const attackFlowLut = createGradientLutTexture();
const attackShieldLut = createGradientLutTexture();
const worldHeatmapLut = createGradientLutTexture();
const worldHeatmapAlphaLut = createOpacityLutTexture();

const oceanSurfaceReadyUniform = { value: 0 };
const oceanSurfaceTexture = new THREE.TextureLoader().load(
  './data/globe_ocean_surface_ea_1_2048.jpg?v=20261022-ocean-surface-3',
  () => {
    oceanSurfaceReadyUniform.value = 1;
  },
  undefined,
  (error) => {
    console.warn('球体海洋贴图加载失败', error);
  }
);
oceanSurfaceTexture.colorSpace = THREE.SRGBColorSpace;
oceanSurfaceTexture.wrapS = THREE.ClampToEdgeWrapping;
oceanSurfaceTexture.wrapT = THREE.ClampToEdgeWrapping;
oceanSurfaceTexture.minFilter = THREE.LinearMipmapLinearFilter;
oceanSurfaceTexture.magFilter = THREE.LinearFilter;
oceanSurfaceTexture.generateMipmaps = true;

const gradientUniforms = {
  uLandGradient: { value: landLut.texture },
  uOceanSurfaceMap: { value: oceanSurfaceTexture },
  uOceanSurfaceReady: oceanSurfaceReadyUniform,
  uOceanSurfaceStrength: { value: 1 },
  uOceanMapEdgeFade: { value: DEFAULT_FLAT_OCEAN_SETTINGS.edgeFade },
  uOceanGradient: { value: oceanLut.texture },
  uLandMask: { value: createEmptyLandMaskTexture() },
  uUseLandMask: { value: 0 },
  uMorph: { value: 0 },
  uSplit: { value: 0 },
  uGradientStrength: { value: 1 },
  uWaterThreshold: { value: 0.02 }
};
const terminatorUniforms = {
  uTerminatorSoftness: { value: DEFAULT_LIGHT_SETTINGS.terminatorSoftness }
};
const oceanTileDetailUniform = { value: 1 };
let oceanTileMeshesVisible = true;
const terrainBumpUniforms = {
  uTerrainHeightMap: { value: createFlatHeightTexture() },
  uTerrainBumpScale: { value: DEFAULT_TERRAIN_BUMP * TERRAIN_BUMP_BASE },
  uTerrainBumpThreshold: { value: DEFAULT_TERRAIN_BUMP_THRESHOLD },
  uTerrainBumpReady: { value: 0 }
};
const terrainBumpTileCache = new Map();
const terrainSourceTileCache = new Map();
const terrainSourceQueue = [];
let terrainSourceActive = 0;
let terrainTileWarningLogged = false;
const canvas = document.getElementById('scene');
const keyPanel = document.getElementById('key-panel');
const keyInput = document.getElementById('key-input');
const useGlobalTextureInput = document.getElementById('use-global-texture');
const startButton = document.getElementById('start-button');
const errorText = document.getElementById('error');
const transportHint = document.getElementById('transport-hint');
const loadingPanel = document.getElementById('loading-panel');
const statusText = document.getElementById('status');
const progressBar = document.getElementById('progress-bar');
const progressText = document.getElementById('progress-text');
const loadingTitle = document.getElementById('loading-title');
const sceneStatus = document.getElementById('scene-status');
const levelButtons = [...document.querySelectorAll('[data-level]')];
const resetViewButton = document.getElementById('reset-view');
const saveDefaultViewButton = document.getElementById('save-default-view');
let defaultViewFlashTimer = 0;
const mapModeButton = document.getElementById('toggle-map-mode');
const toggleRotateButton = document.getElementById('toggle-rotate');
const labelButton = document.getElementById('toggle-labels');
const reloadKeyButton = document.getElementById('reload-key');
const exportButton = document.getElementById('export-4k');
const downloadGlobalTextureButton = document.getElementById('download-global-texture');
const downloadProgress = document.getElementById('download-progress');
const downloadProgressLabel = document.getElementById('download-progress-label');
const downloadProgressValue = document.getElementById('download-progress-value');
const downloadProgressBar = document.getElementById('download-progress-bar');
const downloadProgressLink = document.getElementById('download-progress-link');
let downloadResultUrl = null;
const colorPanelButton = document.getElementById('toggle-color-panel');
const colorPanel = document.getElementById('color-panel');
const landGradientBar = document.getElementById('land-gradient-bar');
const landGradientHandles = document.getElementById('land-gradient-handles');
const landSelectedColor = document.getElementById('land-selected-color');
const landSelectedPosition = document.getElementById('land-selected-position');
const landSelectedPositionValue = document.getElementById('land-selected-position-value');
const landDeleteStopButton = document.getElementById('land-delete-stop');
const oceanGradientBar = document.getElementById('ocean-gradient-bar');
const oceanGradientHandles = document.getElementById('ocean-gradient-handles');
const oceanSelectedColor = document.getElementById('ocean-selected-color');
const oceanSelectedPosition = document.getElementById('ocean-selected-position');
const oceanSelectedPositionValue = document.getElementById('ocean-selected-position-value');
const oceanDeleteStopButton = document.getElementById('ocean-delete-stop');
const zoomLandButton = document.getElementById('zoom-land-gradient');
const zoomOceanButton = document.getElementById('zoom-ocean-gradient');
const gradientZoomPanel = document.getElementById('gradient-zoom-panel');
const gradientZoomTitle = document.getElementById('gradient-zoom-title');
const gradientZoomBar = document.getElementById('gradient-zoom-bar');
const gradientZoomHandles = document.getElementById('gradient-zoom-handles');
const gradientZoomColor = document.getElementById('gradient-zoom-color');
const gradientZoomPosition = document.getElementById('gradient-zoom-position');
const gradientZoomPositionValue = document.getElementById('gradient-zoom-position-value');
const gradientZoomDelete = document.getElementById('gradient-zoom-delete');
const gradientZoomAdd = document.getElementById('gradient-zoom-add');
const gradientZoomClose = document.getElementById('gradient-zoom-close');
const addLandStopButton = document.getElementById('add-land-stop');
const addOceanStopButton = document.getElementById('add-ocean-stop');
const gradientStrengthInput = document.getElementById('gradient-strength');
const gradientStrengthValue = document.getElementById('gradient-strength-value');
const waterThresholdInput = document.getElementById('water-threshold');
const waterThresholdValue = document.getElementById('water-threshold-value');
const flatGridSizeInput = document.getElementById('flat-grid-size');
const flatGridSizeValue = document.getElementById('flat-grid-size-value');
const flatGridColorInput = document.getElementById('flat-grid-color');
const flatGridOpacityInput = document.getElementById('flat-grid-opacity');
const flatGridOpacityValue = document.getElementById('flat-grid-opacity-value');
const flatOceanColorInput = document.getElementById('flat-ocean-color');
const flatOceanOpacityInput = document.getElementById('flat-ocean-opacity');
const flatOceanOpacityValue = document.getElementById('flat-ocean-opacity-value');
const flatOceanFadeInput = document.getElementById('flat-ocean-fade');
const flatOceanFadeValue = document.getElementById('flat-ocean-fade-value');
const flatOceanEdgeFadeInput = document.getElementById('flat-ocean-edge-fade');
const flatOceanEdgeFadeValue = document.getElementById('flat-ocean-edge-fade-value');
const attackReflectionStrengthInput = document.getElementById('attack-reflection-strength');
const attackReflectionStrengthValue = document.getElementById('attack-reflection-strength-value');
const attackReflectionLineWeightInput = document.getElementById('attack-reflection-line-weight');
const attackReflectionLineWeightValue = document.getElementById('attack-reflection-line-weight-value');
const attackReflectionShieldWeightInput = document.getElementById('attack-reflection-shield-weight');
const attackReflectionShieldWeightValue = document.getElementById('attack-reflection-shield-weight-value');
const attackReflectionSourceWeightInput = document.getElementById('attack-reflection-source-weight');
const attackReflectionSourceWeightValue = document.getElementById('attack-reflection-source-weight-value');
const attackReflectionCylinderWeightInput = document.getElementById('attack-reflection-cylinder-weight');
const attackReflectionCylinderWeightValue = document.getElementById('attack-reflection-cylinder-weight-value');
const attackReflectionDistortionInput = document.getElementById('attack-reflection-distortion');
const attackReflectionDistortionValue = document.getElementById('attack-reflection-distortion-value');
const attackReflectionBlurInput = document.getElementById('attack-reflection-blur');
const attackReflectionBlurValue = document.getElementById('attack-reflection-blur-value');
const attackReflectionFresnelPowerInput = document.getElementById('attack-reflection-fresnel-power');
const attackReflectionFresnelPowerValue = document.getElementById('attack-reflection-fresnel-power-value');
const attackReflectionBaseInput = document.getElementById('attack-reflection-base');
const attackReflectionBaseValue = document.getElementById('attack-reflection-base-value');
const attackReflectionRoughnessFloorInput = document.getElementById('attack-reflection-roughness-floor');
const attackReflectionRoughnessFloorValue = document.getElementById('attack-reflection-roughness-floor-value');
const attackReflectionMirrorStrengthInput = document.getElementById('attack-reflection-mirror-strength');
const attackReflectionMirrorStrengthValue = document.getElementById('attack-reflection-mirror-strength-value');
const attackReflectionMirrorPlaneHeightInput = document.getElementById('attack-reflection-mirror-plane-height');
const attackReflectionMirrorPlaneHeightValue = document.getElementById('attack-reflection-mirror-plane-height-value');
const attackReflectionDepthFadeInput = document.getElementById('attack-reflection-depth-fade');
const attackReflectionDepthFadeValue = document.getElementById('attack-reflection-depth-fade-value');
const attackReflectionMirrorOffsetYInput = document.getElementById('attack-reflection-mirror-offset-y');
const attackReflectionMirrorOffsetYValue = document.getElementById('attack-reflection-mirror-offset-y-value');
const gradientToggleButton = document.getElementById('gradient-toggle');
const colorResetButton = document.getElementById('color-reset');
const maskStatus = document.getElementById('mask-status');
const lightPanelButton = document.getElementById('toggle-light-panel');
const lightPanel = document.getElementById('light-panel');
const lightPad = document.getElementById('light-pad');
const lightPadHandle = document.getElementById('light-pad-handle');
const lightAzimuthInput = document.getElementById('light-azimuth');
const lightElevationInput = document.getElementById('light-elevation');
const lightIntensityInput = document.getElementById('light-intensity');
const lightFillIntensityInput = document.getElementById('light-fill-intensity');
const lightAmbientIntensityInput = document.getElementById('light-ambient-intensity');
const lightExposureInput = document.getElementById('light-exposure');
const lightTerminatorSoftnessInput = document.getElementById('light-terminator-softness');
const lightColorInput = document.getElementById('light-color');
const lightFillColorInput = document.getElementById('light-fill-color');
const lightAmbientColorInput = document.getElementById('light-ambient-color');
const lightBackgroundColorInput = document.getElementById('light-background-color');
const lightSpecularElevationInput = document.getElementById('light-specular-elevation');
const lightSpecularAzimuthValue = document.getElementById('light-specular-azimuth-value');
const lightSpecularElevationValue = document.getElementById('light-specular-elevation-value');
const lightAzimuthValue = document.getElementById('light-azimuth-value');
const lightElevationValue = document.getElementById('light-elevation-value');
const lightAzimuthReadout = document.getElementById('light-azimuth-readout');
const lightElevationReadout = document.getElementById('light-elevation-readout');
const lightIntensityValue = document.getElementById('light-intensity-value');
const lightFillIntensityValue = document.getElementById('light-fill-intensity-value');
const lightAmbientIntensityValue = document.getElementById('light-ambient-intensity-value');
const lightExposureValue = document.getElementById('light-exposure-value');
const lightTerminatorSoftnessValue = document.getElementById('light-terminator-softness-value');
const lightResetButton = document.getElementById('light-reset');
const haloPanelButton = document.getElementById('toggle-halo-panel');
const haloPanel = document.getElementById('halo-panel');
const cloudPanelButton = document.getElementById('toggle-cloud-panel');
const cloudPanel = document.getElementById('cloud-panel');
const haloLayersContainer = document.getElementById('halo-layers');
const addHaloLayerButton = document.getElementById('add-halo-layer');
const haloResetButton = document.getElementById('halo-reset');
const imageHaloVisibleInput = document.getElementById('image-halo-visible');
const imageHaloOpacityInput = document.getElementById('image-halo-opacity');
const imageHaloOpacityValue = document.getElementById('image-halo-opacity-value');
const imageHaloScaleInput = document.getElementById('image-halo-scale');
const imageHaloScaleValue = document.getElementById('image-halo-scale-value');
const imageHaloGradientBar = document.getElementById('image-halo-gradient-bar');
const imageHaloGradientHandles = document.getElementById('image-halo-gradient-handles');
const imageHaloSelectedColor = document.getElementById('image-halo-selected-color');
const imageHaloSelectedPosition = document.getElementById('image-halo-selected-position');
const imageHaloSelectedPositionValue = document.getElementById('image-halo-selected-position-value');
const imageHaloDeleteStopButton = document.getElementById('image-halo-delete-stop');
const imageHaloAddStopButton = document.getElementById('add-image-halo-stop');
const imageHaloGradientZoomButton = document.getElementById('zoom-image-halo-gradient');
const countryPanelButton = document.getElementById('toggle-country-panel');
const countryPanel = document.getElementById('country-panel');
const countryWorldVisibleInput = document.getElementById('country-world-visible');
const countryWorldColorInput = document.getElementById('country-world-color');
const countryWorldOpacityInput = document.getElementById('country-world-opacity');
const countryWorldOpacityValue = document.getElementById('country-world-opacity-value');
const countryChinaVisibleInput = document.getElementById('country-china-visible');
const countryChinaColorInput = document.getElementById('country-china-color');
const countryChinaOpacityInput = document.getElementById('country-china-opacity');
const countryChinaOpacityValue = document.getElementById('country-china-opacity-value');
const countrySouthChinaSeaVisibleInput = document.getElementById('country-south-china-sea-visible');
const countrySouthChinaSeaColorInput = document.getElementById('country-south-china-sea-color');
const countrySouthChinaSeaOpacityInput = document.getElementById('country-south-china-sea-opacity');
const countrySouthChinaSeaOpacityValue = document.getElementById('country-south-china-sea-opacity-value');
const countrySouthChinaSeaStatus = document.getElementById('country-south-china-sea-status');
const countryProvincesVisibleInput = document.getElementById('country-provinces-visible');
const countryProvincesColorInput = document.getElementById('country-provinces-color');
const countryProvincesOpacityInput = document.getElementById('country-provinces-opacity');
const countryProvincesOpacityValue = document.getElementById('country-provinces-opacity-value');
const countryProvincesStatus = document.getElementById('country-provinces-status');
const countryLabelsVisibleInput = document.getElementById('country-labels-visible');
const countryLabelColorInput = document.getElementById('country-label-color');
const countryLabelOpacityInput = document.getElementById('country-label-opacity');
const countryLabelOpacityValue = document.getElementById('country-label-opacity-value');
const countryLabelSizeInput = document.getElementById('country-label-size');
const countryLabelSizeValue = document.getElementById('country-label-size-value');
const countryStatus = document.getElementById('country-status');
const countryResetButton = document.getElementById('country-reset');
const layersPanel = document.getElementById('layers-panel');
const layersPanelCloseButton = document.getElementById('close-layers-panel');
const layersPanelTitle = document.getElementById('layers-panel-title');
const layersCategoryButtons = [...document.querySelectorAll('#layer-tabs [data-layer-category]')];
const layersSubmenus = [...document.querySelectorAll('#layers-panel .layers-submenu')];
// 全球地震图层控件
const earthquakeVisibleInput = document.getElementById('earthquake-visible');
const earthquakeStatus = document.getElementById('earthquake-status');
const earthquakeReloadButton = document.getElementById('earthquake-reload');
const earthquakeResetButton = document.getElementById('earthquake-reset');
const earthquakeMinMagnitudeInput = document.getElementById('earthquake-min-magnitude');
const earthquakeMinMagnitudeValue = document.getElementById('earthquake-min-magnitude-value');
const earthquakeMaxCountInput = document.getElementById('earthquake-max-count');
const earthquakeMaxCountValue = document.getElementById('earthquake-max-count-value');
const earthquakePointSizeInput = document.getElementById('earthquake-point-size');
const earthquakePointSizeValue = document.getElementById('earthquake-point-size-value');
const earthquakePulseSpeedInput = document.getElementById('earthquake-pulse-speed');
const earthquakePulseSpeedValue = document.getElementById('earthquake-pulse-speed-value');
const earthquakeOpacityInput = document.getElementById('earthquake-opacity');
const earthquakeOpacityValue = document.getElementById('earthquake-opacity-value');
const earthquakeGlowInput = document.getElementById('earthquake-glow');
const earthquakeGlowValue = document.getElementById('earthquake-glow-value');
const earthquakeColorShallowInput = document.getElementById('earthquake-color-shallow');
const earthquakeColorMidInput = document.getElementById('earthquake-color-mid');
const earthquakeColorDeepInput = document.getElementById('earthquake-color-deep');
// 地震时间轴控件
const earthquakeTimeAxisInput = document.getElementById('earthquake-time-axis');
const earthquakeTimeInput = document.getElementById('earthquake-time');
const earthquakeTimeValue = document.getElementById('earthquake-time-value');
const earthquakeTimeCount = document.getElementById('earthquake-time-count');
const earthquakeTimePlayButton = document.getElementById('earthquake-time-play');
const earthquakeTimeLatestButton = document.getElementById('earthquake-time-latest');
const earthquakeTimeSpeedInput = document.getElementById('earthquake-time-speed');
const earthquakeTimeSpeedValue = document.getElementById('earthquake-time-speed-value');
const earthquakeTimeFreshInput = document.getElementById('earthquake-time-fresh');
const earthquakeTimeFreshValue = document.getElementById('earthquake-time-fresh-value');
const earthquakeTimeTailInput = document.getElementById('earthquake-time-tail');
const earthquakeTimeTailValue = document.getElementById('earthquake-time-tail-value');
// 台风 / 气旋图层控件
const typhoonVisibleInput = document.getElementById('typhoon-visible');
const typhoonStatus = document.getElementById('typhoon-status');
const typhoonReloadButton = document.getElementById('typhoon-reload');
const typhoonResetButton = document.getElementById('typhoon-reset');
const typhoonMaxStormsInput = document.getElementById('typhoon-max-storms');
const typhoonMaxStormsValue = document.getElementById('typhoon-max-storms-value');
const typhoonMinWindInput = document.getElementById('typhoon-min-wind');
const typhoonMinWindValue = document.getElementById('typhoon-min-wind-value');
const typhoonLineWidthInput = document.getElementById('typhoon-line-width');
const typhoonLineWidthValue = document.getElementById('typhoon-line-width-value');
const typhoonOpacityInput = document.getElementById('typhoon-opacity');
const typhoonOpacityValue = document.getElementById('typhoon-opacity-value');
const typhoonFlowSpeedInput = document.getElementById('typhoon-flow-speed');
const typhoonFlowSpeedValue = document.getElementById('typhoon-flow-speed-value');
const typhoonMarkerSizeInput = document.getElementById('typhoon-marker-size');
const typhoonMarkerSizeValue = document.getElementById('typhoon-marker-size-value');
const typhoonSpinSpeedInput = document.getElementById('typhoon-spin-speed');
const typhoonSpinSpeedValue = document.getElementById('typhoon-spin-speed-value');
const typhoonColorWeakInput = document.getElementById('typhoon-color-weak');
const typhoonColorMidInput = document.getElementById('typhoon-color-mid');
const typhoonColorStrongInput = document.getElementById('typhoon-color-strong');
// 台风时间轴
const typhoonTimeAxisInput = document.getElementById('typhoon-time-axis');
const typhoonTimeInput = document.getElementById('typhoon-time');
const typhoonTimeValue = document.getElementById('typhoon-time-value');
const typhoonTimeCount = document.getElementById('typhoon-time-count');
const typhoonTimePlayButton = document.getElementById('typhoon-time-play');
const typhoonTimeLatestButton = document.getElementById('typhoon-time-latest');
const typhoonTimeSpeedInput = document.getElementById('typhoon-time-speed');
const typhoonTimeSpeedValue = document.getElementById('typhoon-time-speed-value');
const typhoonTimeTailInput = document.getElementById('typhoon-time-tail');
const typhoonTimeTailValue = document.getElementById('typhoon-time-tail-value');
// 台风聚焦系统（只画一个系统 + 预报轨迹 + 影响范围）
const typhoonFocusInput = document.getElementById('typhoon-focus');
const typhoonFocusState = document.getElementById('typhoon-focus-state');
const typhoonFocusInfo = document.getElementById('typhoon-focus-info');
const typhoonFocusAimButton = document.getElementById('typhoon-focus-aim');
const typhoonForecastInput = document.getElementById('typhoon-forecast');
const typhoonForecastOpacityInput = document.getElementById('typhoon-forecast-opacity');
const typhoonForecastOpacityValue = document.getElementById('typhoon-forecast-opacity-value');
const typhoonWindRadiiInput = document.getElementById('typhoon-wind-radii');
const typhoonWindRadiiOpacityInput = document.getElementById('typhoon-wind-radii-opacity');
const typhoonWindRadiiOpacityValue = document.getElementById('typhoon-wind-radii-opacity-value');
const typhoonWindRadiiScaleInput = document.getElementById('typhoon-wind-radii-scale');
const typhoonWindRadiiScaleValue = document.getElementById('typhoon-wind-radii-scale-value');
// 图层总开关从图层面板里的复选行搬到了顶部 tab 右侧（ON / OFF 按钮）
const layerMasterSwitches = Object.fromEntries(
  [...document.querySelectorAll('[data-layer-master-switch]')].map(
    (button) => [button.dataset.layerMasterSwitch, button]
  )
);
const cableVisibleInput = document.getElementById('cable-visible');
const cableColorInput = document.getElementById('cable-color');
const cableOpacityInput = document.getElementById('cable-opacity');
const cableOpacityValue = document.getElementById('cable-opacity-value');
const cableWidthInput = document.getElementById('cable-width');
const cableWidthValue = document.getElementById('cable-width-value');
const cableStatus = document.getElementById('cable-status');
const cableLandingVisibleInput = document.getElementById('cable-landing-visible');
const cableLandingColorInput = document.getElementById('cable-landing-color');
const cableLandingSizeInput = document.getElementById('cable-landing-size');
const cableLandingSizeValue = document.getElementById('cable-landing-size-value');
const cableLandingGlowInput = document.getElementById('cable-landing-glow');
const cableLandingGlowValue = document.getElementById('cable-landing-glow-value');
const cableLandingStatus = document.getElementById('cable-landing-status');
const cableStationPillarVisibleInput = document.getElementById('cable-station-pillar-visible');
const cableStationPillarColorInput = document.getElementById('cable-station-pillar-color');
const cableStationPillarHeightInput = document.getElementById('cable-station-pillar-height');
const cableStationPillarHeightValue = document.getElementById('cable-station-pillar-height-value');
const cableStationPillarWidthInput = document.getElementById('cable-station-pillar-width');
const cableStationPillarWidthValue = document.getElementById('cable-station-pillar-width-value');
const cableStationPillarOpacityInput = document.getElementById('cable-station-pillar-opacity');
const cableStationPillarOpacityValue = document.getElementById('cable-station-pillar-opacity-value');
const cableStationPillarStatus = document.getElementById('cable-station-pillar-status');
const cableColorModeSelect = document.getElementById('cable-color-mode');
const cableLegend = document.getElementById('cable-legend');
const cableFlowVisibleInput = document.getElementById('cable-flow-visible');
const cableFlowSpeedInput = document.getElementById('cable-flow-speed');
const cableFlowSpeedValue = document.getElementById('cable-flow-speed-value');
const cableFlowLengthInput = document.getElementById('cable-flow-length');
const cableFlowLengthValue = document.getElementById('cable-flow-length-value');
const cableFlowIntensityInput = document.getElementById('cable-flow-intensity');
const cableFlowIntensityValue = document.getElementById('cable-flow-intensity-value');
const cableFlowColorInput = document.getElementById('cable-flow-color');
const cableFlowTintInput = document.getElementById('cable-flow-tint');
const cableFlowTintValue = document.getElementById('cable-flow-tint-value');
const cableHoverFocusInput = document.getElementById('cable-hover-focus');
const effectsPanelButton = document.getElementById('toggle-effects-panel');
const effectsPanel = document.getElementById('effects-panel');
const effectsPanelCloseButton = document.getElementById('close-effects-panel');
const effectsCategoryButtons = [...document.querySelectorAll('#effects-panel [data-effect-category]')];
const effectsSubmenus = [...document.querySelectorAll('#effects-panel [data-effect-content]')];
const scanVisibleInput = document.getElementById('scan-visible');
const scanColorInput = document.getElementById('scan-color');
const scanOpacityInput = document.getElementById('scan-opacity');
const scanOpacityValue = document.getElementById('scan-opacity-value');
const scanSpeedInput = document.getElementById('scan-speed');
const scanSpeedValue = document.getElementById('scan-speed-value');
const scanRingsInput = document.getElementById('scan-rings');
const scanRingsValue = document.getElementById('scan-rings-value');
const scanLineWidthInput = document.getElementById('scan-line-width');
const scanLineWidthValue = document.getElementById('scan-line-width-value');
const scanBandWidthInput = document.getElementById('scan-band-width');
const scanBandWidthValue = document.getElementById('scan-band-width-value');
const scanTrailInput = document.getElementById('scan-trail');
const scanTrailValue = document.getElementById('scan-trail-value');
const orbitVisibleInput = document.getElementById('orbit-visible');
const orbitRingColorInput = document.getElementById('orbit-ring-color');
const orbitRingThicknessInput = document.getElementById('orbit-ring-thickness');
const orbitRingThicknessValue = document.getElementById('orbit-ring-thickness-value');
const orbitAngleAMinInput = document.getElementById('orbit-angle-a-min');
const orbitAngleAMinValue = document.getElementById('orbit-angle-a-min-value');
const orbitAngleAMaxInput = document.getElementById('orbit-angle-a-max');
const orbitAngleAMaxValue = document.getElementById('orbit-angle-a-max-value');
const orbitAngleBMinInput = document.getElementById('orbit-angle-b-min');
const orbitAngleBMinValue = document.getElementById('orbit-angle-b-min-value');
const orbitAngleBMaxInput = document.getElementById('orbit-angle-b-max');
const orbitAngleBMaxValue = document.getElementById('orbit-angle-b-max-value');
const orbitDotColorInput = document.getElementById('orbit-dot-color');
const orbitOpacityInput = document.getElementById('orbit-opacity');
const orbitOpacityValue = document.getElementById('orbit-opacity-value');
const orbitSpeedInput = document.getElementById('orbit-speed');
const orbitSpeedValue = document.getElementById('orbit-speed-value');
const orbitDotCountInput = document.getElementById('orbit-dot-count');
const orbitDotCountValue = document.getElementById('orbit-dot-count-value');
const orbitDotSizeInput = document.getElementById('orbit-dot-size');
const orbitDotSizeValue = document.getElementById('orbit-dot-size-value');
const surfacePointsVisibleInput = document.getElementById('surface-points-visible');
const surfacePointsColorInput = document.getElementById('surface-points-color');
const surfacePointsOpacityInput = document.getElementById('surface-points-opacity');
const surfacePointsOpacityValue = document.getElementById('surface-points-opacity-value');
const surfacePointsSizeInput = document.getElementById('surface-points-size');
const surfacePointsSizeValue = document.getElementById('surface-points-size-value');
const surfacePointsCountInput = document.getElementById('surface-points-count');
const surfacePointsCountValue = document.getElementById('surface-points-count-value');
const surfacePointsTwinkleInput = document.getElementById('surface-points-twinkle');
const surfacePointsTwinkleValue = document.getElementById('surface-points-twinkle-value');
const surfacePointsTwinkleSpeedInput = document.getElementById('surface-points-twinkle-speed');
const surfacePointsTwinkleSpeedValue = document.getElementById('surface-points-twinkle-speed-value');
const countryFillVisibleInput = document.getElementById('country-fill-visible');
const countryFillColorInput = document.getElementById('country-fill-color');
const countryFillMinInput = document.getElementById('country-fill-min-opacity');
const countryFillMinValue = document.getElementById('country-fill-min-opacity-value');
const countryFillMaxInput = document.getElementById('country-fill-max-opacity');
const countryFillMaxValue = document.getElementById('country-fill-max-opacity-value');
const countryFillSpeedInput = document.getElementById('country-fill-speed');
const countryFillSpeedValue = document.getElementById('country-fill-speed-value');
const countryFillRandomnessInput = document.getElementById('country-fill-randomness');
const countryFillRandomnessValue = document.getElementById('country-fill-randomness-value');
const countryFillStatus = document.getElementById('country-fill-status');
const countryFillReloadButton = document.getElementById('country-fill-reload');

// 风场 / 洋流面板（id 用 wind-flow-* 前缀，避免和「高铁车流面」那套 flow-* 撞车）
const windFlowVisibleInput = document.getElementById('wind-flow-visible');
const flowShowWindInput = document.getElementById('flow-show-wind');
const flowShowCurrentInput = document.getElementById('flow-show-current');
const windFlowOpacityInput = document.getElementById('wind-flow-opacity');
const windFlowOpacityValue = document.getElementById('wind-flow-opacity-value');
const flowSpeedInput = document.getElementById('flow-speed');
const flowSpeedValue = document.getElementById('flow-speed-value');
const flowWidthInput = document.getElementById('flow-width');
const flowWidthValue = document.getElementById('flow-width-value');
const flowDashesInput = document.getElementById('flow-dashes');
const flowDashesValue = document.getElementById('flow-dashes-value');
const flowDensityButtons = Array.from(document.querySelectorAll('[data-flow-density]'));
const flowWindColorInput = document.getElementById('flow-wind-color');
const flowCurrentColorInput = document.getElementById('flow-current-color');
const windFlowStatus = document.getElementById('wind-flow-status');

// 全球电厂面板
const powerVisibleInput = document.getElementById('power-visible');
const powerOpacityInput = document.getElementById('power-opacity');
const powerOpacityValue = document.getElementById('power-opacity-value');
const powerSizeInput = document.getElementById('power-size');
const powerSizeValue = document.getElementById('power-size-value');
const powerGlowInput = document.getElementById('power-glow');
const powerGlowValue = document.getElementById('power-glow-value');
const powerMinCapacityInput = document.getElementById('power-min-capacity');
const powerMinCapacityValue = document.getElementById('power-min-capacity-value');
const powerFuelsAllButton = document.getElementById('power-fuels-all');
const powerFuelGrid = document.getElementById('power-fuel-grid');
const powerStatus = document.getElementById('power-status');

// 夜间灯光（动效第 5 类）
const nightLightsVisibleInput = document.getElementById('night-lights-visible');
const nightLightsColorInput = document.getElementById('night-lights-color');
const nightLightsIntensityInput = document.getElementById('night-lights-intensity');
const nightLightsIntensityValue = document.getElementById('night-lights-intensity-value');
const nightLightsShimmerInput = document.getElementById('night-lights-shimmer');
const nightLightsShimmerValue = document.getElementById('night-lights-shimmer-value');
const nightLightsSpeedInput = document.getElementById('night-lights-speed');
const nightLightsSpeedValue = document.getElementById('night-lights-speed-value');
const nightLightsStatus = document.getElementById('night-lights-status');
const flightVisibleInput = document.getElementById('flight-visible');
const flightDateSelect = document.getElementById('flight-date');
const flightDateCount = document.getElementById('flight-date-count');
const flightStatus = document.getElementById('flight-status');
const flightAirportsVisibleInput = document.getElementById('flight-airports-visible');
const flightAirportColorInput = document.getElementById('flight-airport-color');
const flightAirportSizeInput = document.getElementById('flight-airport-size');
const flightAirportSizeValue = document.getElementById('flight-airport-size-value');
const flightAirportOpacityInput = document.getElementById('flight-airport-opacity');
const flightAirportOpacityValue = document.getElementById('flight-airport-opacity-value');
const flightAirportPillarVisibleInput = document.getElementById('flight-airport-pillar-visible');
const flightAirportPillarHeightInput = document.getElementById('flight-airport-pillar-height');
const flightAirportPillarHeightValue = document.getElementById('flight-airport-pillar-height-value');
const flightAirportPillarWidthInput = document.getElementById('flight-airport-pillar-width');
const flightAirportPillarWidthValue = document.getElementById('flight-airport-pillar-width-value');
const flightAirportPillarOpacityInput = document.getElementById('flight-airport-pillar-opacity');
const flightAirportPillarOpacityValue = document.getElementById('flight-airport-pillar-opacity-value');
const flightAirportPillarSoftnessInput = document.getElementById('flight-airport-pillar-softness');
const flightAirportPillarSoftnessValue = document.getElementById('flight-airport-pillar-softness-value');
const flightRoutesVisibleInput = document.getElementById('flight-routes-visible');
const flightRouteColorInput = document.getElementById('flight-route-color');
const flightRouteOpacityInput = document.getElementById('flight-route-opacity');
const flightRouteOpacityValue = document.getElementById('flight-route-opacity-value');
const flightRouteWidthInput = document.getElementById('flight-route-width');
const flightRouteWidthValue = document.getElementById('flight-route-width-value');
const flightActiveVisibleInput = document.getElementById('flight-active-visible');
const flightActiveColorInput = document.getElementById('flight-active-color');
const flightActiveOpacityInput = document.getElementById('flight-active-opacity');
const flightActiveOpacityValue = document.getElementById('flight-active-opacity-value');
const flightTrailMinutesInput = document.getElementById('flight-trail-minutes');
const flightTrailMinutesValue = document.getElementById('flight-trail-minutes-value');
const flightActiveGlowInput = document.getElementById('flight-active-glow');
const flightActiveGlowValue = document.getElementById('flight-active-glow-value');
const flightPlayButton = document.getElementById('flight-play');
const flightResetButton = document.getElementById('flight-reset');
const flightTimeInput = document.getElementById('flight-time');
const flightTimeValue = document.getElementById('flight-time-value');
const flightSpeedInput = document.getElementById('flight-speed');
const flightSpeedValue = document.getElementById('flight-speed-value');
const flightCount = document.getElementById('flight-count');
const worldCityPopulationVisibleInput = document.getElementById('world-city-population-visible');
const worldCityPopulationOpacityInput = document.getElementById('world-city-population-opacity');
const worldCityPopulationOpacityValue = document.getElementById('world-city-population-opacity-value');
const worldCityPopulationHeightInput = document.getElementById('world-city-population-height');
const worldCityPopulationHeightValue = document.getElementById('world-city-population-height-value');
const worldCityPopulationRadiusInput = document.getElementById('world-city-population-radius');
const worldCityPopulationRadiusValue = document.getElementById('world-city-population-radius-value');
const worldCityPopulationGlowInput = document.getElementById('world-city-population-glow');
const worldCityPopulationGlowValue = document.getElementById('world-city-population-glow-value');
const worldCityPopulationLowColorInput = document.getElementById('world-city-population-low-color');
const worldCityPopulationHighColorInput = document.getElementById('world-city-population-high-color');
const worldPopulationHeatmapVisibleInput = document.getElementById('world-population-heatmap-visible');
const worldPopulationHeatmapOpacityInput = document.getElementById('world-population-heatmap-opacity');
const worldPopulationHeatmapOpacityValue = document.getElementById('world-population-heatmap-opacity-value');
const worldPopulationHeatmapIntensityInput = document.getElementById('world-population-heatmap-intensity');
const worldPopulationHeatmapIntensityValue = document.getElementById('world-population-heatmap-intensity-value');
const worldPopulationHeatmapGlowInput = document.getElementById('world-population-heatmap-glow');
const worldPopulationHeatmapGlowValue = document.getElementById('world-population-heatmap-glow-value');
const worldPopulationPointsVisibleInput = document.getElementById('world-population-points-visible');
const worldPopulationPointsSizeInput = document.getElementById('world-population-points-size');
const worldPopulationPointsSizeValue = document.getElementById('world-population-points-size-value');
const worldPopulationPointsOpacityInput = document.getElementById('world-population-points-opacity');
const worldPopulationPointsOpacityValue = document.getElementById('world-population-points-opacity-value');
const worldPopulationPointsGlowInput = document.getElementById('world-population-points-glow');
const worldPopulationPointsGlowValue = document.getElementById('world-population-points-glow-value');
const worldPopulationPointsStatus = document.getElementById('world-population-points-status');
const worldCityHotspotsVisibleInput = document.getElementById('world-city-hotspots-visible');
const worldCityHotspotsColorInput = document.getElementById('world-city-hotspots-color');
const worldCityHotspotsSizeInput = document.getElementById('world-city-hotspots-size');
const worldCityHotspotsSizeValue = document.getElementById('world-city-hotspots-size-value');
const worldCityHotspotsOpacityInput = document.getElementById('world-city-hotspots-opacity');
const worldCityHotspotsOpacityValue = document.getElementById('world-city-hotspots-opacity-value');
const satelliteVisibleInput = document.getElementById('satellite-visible');
const satelliteOrbitPlanesInput = document.getElementById('satellite-orbit-planes');
const satelliteOrbitOpacityInput = document.getElementById('satellite-orbit-opacity');
const satelliteOrbitOpacityValue = document.getElementById('satellite-orbit-opacity-value');
const satelliteGroundLinksInput = document.getElementById('satellite-ground-links');
const satelliteStationTriangleInput = document.getElementById('satellite-station-triangle');
const satelliteTriangleOpacityInput = document.getElementById('satellite-triangle-opacity');
const satelliteTriangleOpacityValue = document.getElementById('satellite-triangle-opacity-value');
const satelliteStationPillarInput = document.getElementById('satellite-station-pillar');
const satellitePillarHeightInput = document.getElementById('satellite-pillar-height');
const satellitePillarHeightValue = document.getElementById('satellite-pillar-height-value');
const satellitePillarWidthInput = document.getElementById('satellite-pillar-width');
const satellitePillarWidthValue = document.getElementById('satellite-pillar-width-value');
const satellitePillarOpacityInput = document.getElementById('satellite-pillar-opacity');
const satellitePillarOpacityValue = document.getElementById('satellite-pillar-opacity-value');
const satellitePillarSoftnessInput = document.getElementById('satellite-pillar-softness');
const satellitePillarSoftnessValue = document.getElementById('satellite-pillar-softness-value');
const satelliteInterLinksInput = document.getElementById('satellite-inter-links');
const satelliteStationSpriteInput = document.getElementById('satellite-station-sprite');
const satelliteUniformHeightInput = document.getElementById('satellite-uniform-height');
const satelliteOpacityInput = document.getElementById('satellite-opacity');
const satelliteOpacityValue = document.getElementById('satellite-opacity-value');
const satelliteLineOpacityInput = document.getElementById('satellite-line-opacity');
const satelliteLineOpacityValue = document.getElementById('satellite-line-opacity-value');
const satellitePointSizeInput = document.getElementById('satellite-point-size');
const satellitePointSizeValue = document.getElementById('satellite-point-size-value');
const satelliteStationSizeInput = document.getElementById('satellite-station-size');
const satelliteStationSizeValue = document.getElementById('satellite-station-size-value');
const satelliteStationGlowInput = document.getElementById('satellite-station-glow');
const satelliteStationGlowValue = document.getElementById('satellite-station-glow-value');
const satelliteStationAlphaBoostInput = document.getElementById('satellite-station-alpha-boost');
const satelliteStationAlphaBoostValue = document.getElementById('satellite-station-alpha-boost-value');
const satelliteStationSpeedInput = document.getElementById('satellite-station-speed');
const satelliteStationSpeedValue = document.getElementById('satellite-station-speed-value');
const satelliteMinElevationInput = document.getElementById('satellite-min-elevation');
const satelliteMinElevationValue = document.getElementById('satellite-min-elevation-value');
const satelliteMaxGroundLinksInput = document.getElementById('satellite-max-ground-links');
const satelliteMaxGroundLinksValue = document.getElementById('satellite-max-ground-links-value');
const satelliteLinkRangeInput = document.getElementById('satellite-link-range');
const satelliteLinkRangeValue = document.getElementById('satellite-link-range-value');
const satelliteLinkCurveInput = document.getElementById('satellite-link-curve');
const satelliteLinkCurveValue = document.getElementById('satellite-link-curve-value');
const satelliteTimeScaleInput = document.getElementById('satellite-time-scale');
const satelliteTimeScaleValue = document.getElementById('satellite-time-scale-value');
const satelliteColorInput = document.getElementById('satellite-color');
const satelliteOrbitColorInput = document.getElementById('satellite-orbit-color');
const satelliteStationColorInput = document.getElementById('satellite-station-color');
const satelliteLineColorInput = document.getElementById('satellite-line-color');
const satelliteGroundLineColorInput = document.getElementById('satellite-ground-line-color');
const satelliteStationGradLowInput = document.getElementById('satellite-station-grad-low');
const satelliteStationGradHighInput = document.getElementById('satellite-station-grad-high');
const satelliteStationGradPosInput = document.getElementById('satellite-station-grad-pos');
const satelliteStationGradPosValue = document.getElementById('satellite-station-grad-pos-value');
const satellitePillarGradLowInput = document.getElementById('satellite-pillar-grad-low');
const satellitePillarGradHighInput = document.getElementById('satellite-pillar-grad-high');
const satellitePillarGradPosInput = document.getElementById('satellite-pillar-grad-pos');
const satellitePillarGradPosValue = document.getElementById('satellite-pillar-grad-pos-value');
const satelliteStatus = document.getElementById('satellite-status');
const cloudVisibleInput = document.getElementById('cloud-visible');
const cloudShowClumpIdsInput = document.getElementById('cloud-show-clump-ids');
const cloudOpacityInput = document.getElementById('cloud-opacity');
const cloudOpacityValue = document.getElementById('cloud-opacity-value');
const cloudCoverageInput = document.getElementById('cloud-coverage');
const cloudCoverageValue = document.getElementById('cloud-coverage-value');
const cloudSpeedInput = document.getElementById('cloud-speed');
const cloudSpeedValue = document.getElementById('cloud-speed-value');
const cloudDirectionInput = document.getElementById('cloud-direction');
const cloudDirectionValue = document.getElementById('cloud-direction-value');
const cloudEvolutionInput = document.getElementById('cloud-evolution');
const cloudEvolutionValue = document.getElementById('cloud-evolution-value');
const cloudScaleInput = document.getElementById('cloud-scale');
const cloudScaleValue = document.getElementById('cloud-scale-value');
const cloudSoftnessInput = document.getElementById('cloud-softness');
const cloudSoftnessValue = document.getElementById('cloud-softness-value');
const cloudHeightInput = document.getElementById('cloud-height');
const cloudHeightValue = document.getElementById('cloud-height-value');
const cloudLightStrengthInput = document.getElementById('cloud-light-strength');
const cloudLightStrengthValue = document.getElementById('cloud-light-strength-value');
const cloudNoiseScaleInput = document.getElementById('cloud-noise-scale');
const cloudNoiseScaleValue = document.getElementById('cloud-noise-scale-value');
const cloudNoiseInfluenceInput = document.getElementById('cloud-noise-influence');
const cloudNoiseInfluenceValue = document.getElementById('cloud-noise-influence-value');
const cloudNoiseSpeedInput = document.getElementById('cloud-noise-speed');
const cloudNoiseSpeedValue = document.getElementById('cloud-noise-speed-value');
const cloudFlatEdgeInput = document.getElementById('cloud-flat-edge');
const cloudFlatEdgeValue = document.getElementById('cloud-flat-edge-value');
const cloudDayColorInput = document.getElementById('cloud-day-color');
const cloudNightColorInput = document.getElementById('cloud-night-color');
const cloudTerminatorColorInput = document.getElementById('cloud-terminator-color');
const cloudStatus = document.getElementById('cloud-status');
let cloudClumpIdsVisible = false;
const worldHeatmapGradientBar = document.getElementById('world-heatmap-gradient-bar');
const worldHeatmapGradientHandles = document.getElementById('world-heatmap-gradient-handles');
const worldHeatmapSelectedColor = document.getElementById('world-heatmap-selected-color');
const worldHeatmapSelectedPosition = document.getElementById('world-heatmap-selected-position');
const worldHeatmapSelectedPositionValue = document.getElementById('world-heatmap-selected-position-value');
const worldHeatmapDeleteStopButton = document.getElementById('world-heatmap-delete-stop');
const addWorldHeatmapStopButton = document.getElementById('add-world-heatmap-stop');
const worldHeatmapAlphaBar = document.getElementById('world-heatmap-alpha-bar');
const worldHeatmapAlphaHandles = document.getElementById('world-heatmap-alpha-handles');
const worldHeatmapAlphaAddStopButton = document.getElementById('world-heatmap-alpha-add-stop');
const worldHeatmapAlphaSelectedPosition = document.getElementById('world-heatmap-alpha-selected-position');
const worldHeatmapAlphaSelectedPositionValue = document.getElementById('world-heatmap-alpha-selected-position-value');
const worldHeatmapAlphaSelectedOpacity = document.getElementById('world-heatmap-alpha-selected-opacity');
const worldHeatmapAlphaSelectedOpacityValue = document.getElementById('world-heatmap-alpha-selected-opacity-value');
const worldHeatmapAlphaDeleteStopButton = document.getElementById('world-heatmap-alpha-delete-stop');
const worldHeatmapGradientZoomButton = document.getElementById('zoom-world-heatmap-gradient');
const worldPopulationHeatmapReloadButton = document.getElementById('world-population-heatmap-reload');
const worldPopulationHeatmapStatus = document.getElementById('world-population-heatmap-status');
const worldCityPopulationStatus = document.getElementById('world-city-population-status');
const attackVisibleInput = document.getElementById('attack-visible');
const attackGlowInput = document.getElementById('attack-glow');
const attackGlowValue = document.getElementById('attack-glow-value');
const attackShieldGlowInput = document.getElementById('attack-shield-glow');
const attackShieldGlowValue = document.getElementById('attack-shield-glow-value');
const attackFlowStyleInput = document.getElementById('attack-flow-style');
const attackLineGradientBar = document.getElementById('attack-line-gradient-bar');
const attackLineGradientHandles = document.getElementById('attack-line-gradient-handles');
const attackLineSelectedColor = document.getElementById('attack-line-selected-color');
const attackLineSelectedPosition = document.getElementById('attack-line-selected-position');
const attackLineSelectedPositionValue = document.getElementById('attack-line-selected-position-value');
const attackLineDeleteStopButton = document.getElementById('attack-line-delete-stop');
const addAttackLineStopButton = document.getElementById('add-attack-line-stop');
const attackLineGradientZoomButton = document.getElementById('zoom-attack-line-gradient');
const attackFlowGradientBar = document.getElementById('attack-flow-gradient-bar');
const attackFlowGradientHandles = document.getElementById('attack-flow-gradient-handles');
const attackFlowSelectedColor = document.getElementById('attack-flow-selected-color');
const attackFlowSelectedPosition = document.getElementById('attack-flow-selected-position');
const attackFlowSelectedPositionValue = document.getElementById('attack-flow-selected-position-value');
const attackFlowDeleteStopButton = document.getElementById('attack-flow-delete-stop');
const addAttackFlowStopButton = document.getElementById('add-attack-flow-stop');
const attackFlowGradientZoomButton = document.getElementById('zoom-attack-flow-gradient');
const attackFlowOpacityInput = document.getElementById('attack-flow-opacity');
const attackFlowOpacityValue = document.getElementById('attack-flow-opacity-value');
const attackSourceRippleInnerColorInput = document.getElementById('attack-source-ripple-inner-color');
const attackSourceRippleOuterColorInput = document.getElementById('attack-source-ripple-outer-color');
const attackSourceRippleOpacityInput = document.getElementById('attack-source-ripple-opacity');
const attackSourceRippleOpacityValue = document.getElementById('attack-source-ripple-opacity-value');
const attackSourceRippleScaleInput = document.getElementById('attack-source-ripple-scale');
const attackSourceRippleScaleValue = document.getElementById('attack-source-ripple-scale-value');
const attackCylinderVisibleInput = document.getElementById('attack-cylinder-visible');
const attackCylinderBottomColorInput = document.getElementById('attack-cylinder-bottom-color');
const attackCylinderTopColorInput = document.getElementById('attack-cylinder-top-color');
const attackCylinderOpacityInput = document.getElementById('attack-cylinder-opacity');
const attackCylinderOpacityValue = document.getElementById('attack-cylinder-opacity-value');
const attackCylinderBottomOpacityInput = document.getElementById('attack-cylinder-bottom-opacity');
const attackCylinderBottomOpacityValue = document.getElementById('attack-cylinder-bottom-opacity-value');
const attackCylinderTopOpacityInput = document.getElementById('attack-cylinder-top-opacity');
const attackCylinderTopOpacityValue = document.getElementById('attack-cylinder-top-opacity-value');
const attackCylinderHeightInput = document.getElementById('attack-cylinder-height');
const attackCylinderHeightValue = document.getElementById('attack-cylinder-height-value');
const attackCylinderContrastInput = document.getElementById('attack-cylinder-contrast');
const attackCylinderContrastValue = document.getElementById('attack-cylinder-contrast-value');
const attackCylinderRadiusInput = document.getElementById('attack-cylinder-radius');
const attackCylinderRadiusValue = document.getElementById('attack-cylinder-radius-value');
const attackCylinderGlowInput = document.getElementById('attack-cylinder-glow');
const attackCylinderGlowValue = document.getElementById('attack-cylinder-glow-value');
const ATTACK_CYLINDER_CONTROLS = [
  [attackCylinderOpacityInput, attackCylinderOpacityValue, 'attackCylinderOpacity', 0, 1, 'percent'],
  [attackCylinderBottomOpacityInput, attackCylinderBottomOpacityValue, 'attackCylinderBottomOpacity', 0, 1, 'percent'],
  [attackCylinderTopOpacityInput, attackCylinderTopOpacityValue, 'attackCylinderTopOpacity', 0, 1, 'percent'],
  [attackCylinderHeightInput, attackCylinderHeightValue, 'attackCylinderHeight', 0.25, 3, 'multiplier'],
  [attackCylinderContrastInput, attackCylinderContrastValue, 'attackCylinderContrast', 0.5, 2.5, 'decimal2'],
  [attackCylinderRadiusInput, attackCylinderRadiusValue, 'attackCylinderRadius', 0.0008, 0.008, 'decimal4'],
  [attackCylinderGlowInput, attackCylinderGlowValue, 'attackCylinderGlow', 0, 3, 'decimal2']
];
const attackOpacityInput = document.getElementById('attack-opacity');
const attackOpacityValue = document.getElementById('attack-opacity-value');
const attackSpeedInput = document.getElementById('attack-speed');
const attackSpeedValue = document.getElementById('attack-speed-value');
const attackLineWidthInput = document.getElementById('attack-line-width');
const attackLineWidthValue = document.getElementById('attack-line-width-value');
const attackNearReferenceLabel = document.getElementById('attack-near-reference');
const attackFarReferenceLabel = document.getElementById('attack-far-reference');
const attackNearArcHeightInput = document.getElementById('attack-near-arc-height');
const attackNearArcHeightValue = document.getElementById('attack-near-arc-height-value');
const attackNearTakeoffInput = document.getElementById('attack-near-takeoff');
const attackNearTakeoffValue = document.getElementById('attack-near-takeoff-value');
const attackNearLandingInput = document.getElementById('attack-near-landing');
const attackNearLandingValue = document.getElementById('attack-near-landing-value');
const attackFarArcHeightInput = document.getElementById('attack-far-arc-height');
const attackFarArcHeightValue = document.getElementById('attack-far-arc-height-value');
const attackFarTakeoffInput = document.getElementById('attack-far-takeoff');
const attackFarTakeoffValue = document.getElementById('attack-far-takeoff-value');
const attackFarLandingInput = document.getElementById('attack-far-landing');
const attackFarLandingValue = document.getElementById('attack-far-landing-value');
const attackShieldVisibleInput = document.getElementById('attack-shield-visible');
const attackShieldGradientBar = document.getElementById('attack-shield-gradient-bar');
const attackShieldGradientHandles = document.getElementById('attack-shield-gradient-handles');
const attackShieldSelectedColor = document.getElementById('attack-shield-selected-color');
const attackShieldSelectedPosition = document.getElementById('attack-shield-selected-position');
const attackShieldSelectedPositionValue = document.getElementById('attack-shield-selected-position-value');
const attackShieldDeleteStopButton = document.getElementById('attack-shield-delete-stop');
const addAttackShieldStopButton = document.getElementById('add-attack-shield-stop');
const attackShieldGradientZoomButton = document.getElementById('zoom-attack-shield-gradient');
const attackShieldOpacityInput = document.getElementById('attack-shield-opacity');
const attackShieldOpacityValue = document.getElementById('attack-shield-opacity-value');
const attackShieldShellOpacityInput = document.getElementById('attack-shield-shell-opacity');
const attackShieldShellOpacityValue = document.getElementById('attack-shield-shell-opacity-value');
const attackShieldDomeOutlineOpacityInput = document.getElementById('attack-shield-dome-outline-opacity');
const attackShieldDomeOutlineOpacityValue = document.getElementById('attack-shield-dome-outline-opacity-value');
const attackShieldFaceOpacityInput = document.getElementById('attack-shield-face-opacity');
const attackShieldFaceOpacityValue = document.getElementById('attack-shield-face-opacity-value');
const attackShieldOutlineOpacityInput = document.getElementById('attack-shield-outline-opacity');
const attackShieldOutlineOpacityValue = document.getElementById('attack-shield-outline-opacity-value');
const attackShieldMarkerOpacityInput = document.getElementById('attack-shield-marker-opacity');
const attackShieldMarkerOpacityValue = document.getElementById('attack-shield-marker-opacity-value');
const attackShieldSweepStrengthInput = document.getElementById('attack-shield-sweep-strength');
const attackShieldSweepStrengthValue = document.getElementById('attack-shield-sweep-strength-value');
const attackShieldRippleVisibleInput = document.getElementById('attack-shield-ripple-visible');
const attackShieldRippleInnerColorInput = document.getElementById('attack-shield-ripple-inner-color');
const attackShieldRippleOuterColorInput = document.getElementById('attack-shield-ripple-outer-color');
const attackShieldRippleOpacityInput = document.getElementById('attack-shield-ripple-opacity');
const attackShieldRippleOpacityValue = document.getElementById('attack-shield-ripple-opacity-value');
const attackShieldRippleScaleInput = document.getElementById('attack-shield-ripple-scale');
const attackShieldRippleScaleValue = document.getElementById('attack-shield-ripple-scale-value');
const attackShieldRippleSpeedInput = document.getElementById('attack-shield-ripple-speed');
const attackShieldRippleSpeedValue = document.getElementById('attack-shield-ripple-speed-value');
const attackShieldRippleRingCountInput = document.getElementById('attack-shield-ripple-ring-count');
const attackShieldRippleRingCountValue = document.getElementById('attack-shield-ripple-ring-count-value');
const attackShieldRippleBandWidthInput = document.getElementById('attack-shield-ripple-band-width');
const attackShieldRippleBandWidthValue = document.getElementById('attack-shield-ripple-band-width-value');
const ATTACK_SHIELD_COMPONENT_CONTROLS = [
  [attackShieldShellOpacityInput, attackShieldShellOpacityValue, 'shieldShellOpacity', 0, 1, 'percent'],
  [attackShieldDomeOutlineOpacityInput, attackShieldDomeOutlineOpacityValue, 'shieldDomeOutlineOpacity', 0, 1, 'percent'],
  [attackShieldFaceOpacityInput, attackShieldFaceOpacityValue, 'shieldFaceOpacity', 0, 1, 'percent'],
  [attackShieldOutlineOpacityInput, attackShieldOutlineOpacityValue, 'shieldOutlineOpacity', 0, 1, 'percent'],
  [attackShieldMarkerOpacityInput, attackShieldMarkerOpacityValue, 'shieldMarkerOpacity', 0, 1, 'percent'],
  [attackShieldSweepStrengthInput, attackShieldSweepStrengthValue, 'shieldSweepStrength', 0, 4, 'multiplier']
];
const ATTACK_SHIELD_RIPPLE_CONTROLS = [
  [attackShieldRippleOpacityInput, attackShieldRippleOpacityValue, 'shieldRippleOpacity', 0, 1, 'percent'],
  [attackShieldRippleScaleInput, attackShieldRippleScaleValue, 'shieldRippleScale', 0.25, 3, 'multiplier'],
  [attackShieldRippleSpeedInput, attackShieldRippleSpeedValue, 'shieldRippleSpeed', 0.05, 2, 'multiplier'],
  [attackShieldRippleRingCountInput, attackShieldRippleRingCountValue, 'shieldRippleRingCount', 1, 8, 'integer'],
  [attackShieldRippleBandWidthInput, attackShieldRippleBandWidthValue, 'shieldRippleBandWidth', 0.004, 0.12, 'decimal']
];
const railVisibleInput = document.getElementById('rail-visible');
const railColorInput = document.getElementById('rail-color');
const railOpacityInput = document.getElementById('rail-opacity');
const railOpacityValue = document.getElementById('rail-opacity-value');
const railStatus = document.getElementById('rail-status');
const stationsVisibleInput = document.getElementById('stations-visible');
const stationsColorInput = document.getElementById('stations-color');
const stationsSizeInput = document.getElementById('stations-size');
const stationsSizeValue = document.getElementById('stations-size-value');
const stationsOpacityInput = document.getElementById('stations-opacity');
const stationsOpacityValue = document.getElementById('stations-opacity-value');
const stationsNearbyInput = document.getElementById('stations-nearby');
const stationsNearbyDistanceInput = document.getElementById('stations-nearby-distance');
const stationsNearbyDistanceValue = document.getElementById('stations-nearby-distance-value');
const stationsStatus = document.getElementById('stations-status');
const flowVisibleInput = document.getElementById('flow-visible');
const flowOpacityInput = document.getElementById('flow-opacity');
const flowOpacityValue = document.getElementById('flow-opacity-value');
const flowHeightInput = document.getElementById('flow-height');
const flowHeightValue = document.getElementById('flow-height-value');
const flowStatus = document.getElementById('flow-status');
const stationTrafficVisibleInput = document.getElementById('station-traffic-visible');
const stationTrafficOpacityInput = document.getElementById('station-traffic-opacity');
const stationTrafficOpacityValue = document.getElementById('station-traffic-opacity-value');
const stationTrafficHeightInput = document.getElementById('station-traffic-height');
const stationTrafficHeightValue = document.getElementById('station-traffic-height-value');
const stationTrafficStatus = document.getElementById('station-traffic-status');
const railOnlineRefreshButton = document.getElementById('rail-online-refresh');
const railOnlineStatus = document.getElementById('rail-online-status');
const populationPanel = document.getElementById('population-panel');
const populationVisibleInput = document.getElementById('population-visible');
const populationOpacityInput = document.getElementById('population-opacity');
const populationOpacityValue = document.getElementById('population-opacity-value');
const populationPointSizeInput = document.getElementById('population-point-size');
const populationPointSizeValue = document.getElementById('population-point-size-value');
const populationGlowInput = document.getElementById('population-glow');
const populationGlowValue = document.getElementById('population-glow-value');
const populationStylePointsButton = document.getElementById('population-style-points');
const populationStyleBarsButton = document.getElementById('population-style-bars');
const populationBarHeightInput = document.getElementById('population-bar-height');
const populationBarHeightValue = document.getElementById('population-bar-height-value');
const populationFilterPanel = document.querySelector('.population-filter-panel');
const populationFilterMinInput = document.getElementById('population-filter-min');
const populationFilterMaxInput = document.getElementById('population-filter-max');
const populationFilterMinValue = document.getElementById('population-filter-min-value');
const populationFilterMaxValue = document.getElementById('population-filter-max-value');
const populationFilterCount = document.getElementById('population-filter-count');
const populationFilterResetButton = document.getElementById('population-filter-reset');
const populationGradientBar = document.getElementById('population-gradient-bar');
const populationGradientHandles = document.getElementById('population-gradient-handles');
const populationSelectedColor = document.getElementById('population-selected-color');
const populationSelectedPosition = document.getElementById('population-selected-position');
const populationSelectedPositionValue = document.getElementById('population-selected-position-value');
const populationDeleteStopButton = document.getElementById('population-delete-stop');
const addPopulationStopButton = document.getElementById('add-population-stop');
const zoomPopulationButton = document.getElementById('zoom-population-gradient');
const populationStatus = document.getElementById('population-status');
const populationChinaStatus = document.getElementById('population-china-status');
const populationChinaGenerateButton = document.getElementById('population-china-generate');
const populationChinaDownloadButton = document.getElementById('population-china-download');
const populationResetButton = document.getElementById('population-reset');
const templatePanelButton = document.getElementById('toggle-template-panel');
const templatePanel = document.getElementById('template-panel');
const templateNameInput = document.getElementById('template-name-input');
const templateSaveButton = document.getElementById('template-save-button');
const templateUpdateButton = document.getElementById('template-update-button');
const templateList = document.getElementById('template-list');
const templateStatus = document.getElementById('template-status');
const templateClearAllButton = document.getElementById('template-clear-all');
const templateCloudSyncButton = document.getElementById('template-cloud-sync');
const templateCountryFillSyncButton = document.getElementById(
  'template-country-fill-sync'
);
const materialRoughnessInput = document.getElementById('material-roughness');
const materialRoughnessValue = document.getElementById('material-roughness-value');
const materialSpecularInput = document.getElementById('material-specular');
const materialSpecularValue = document.getElementById('material-specular-value');
const materialReflectionInput = document.getElementById('material-reflection');
const materialReflectionValue = document.getElementById('material-reflection-value');
const materialResetButton = document.getElementById('material-reset');
const materialTargetLand = document.getElementById('material-target-land');
const materialTargetOcean = document.getElementById('material-target-ocean');
const terrainBumpInput = document.getElementById('terrain-bump');
const terrainBumpValue = document.getElementById('terrain-bump-value');
const terrainBumpThresholdInput = document.getElementById('terrain-bump-threshold');
const terrainBumpThresholdValue = document.getElementById('terrain-bump-threshold-value');

let selectedMaxLevel = savedSurfaceSettings.maxLevel;
let currentKey = readSavedKey();
keyInput.value = currentKey;
saveKey(currentKey);
let tileGlobe = null;
let labelsEnabled = savedSurfaceSettings.labelsEnabled;
let building = false;
let gradientEnabled = savedSurfaceSettings.gradientEnabled;
let landStops = cloneGradientStops(savedSurfaceSettings.landStops);
let oceanStops = cloneGradientStops(savedSurfaceSettings.oceanStops);
let selectedLandStop = null;
let selectedOceanStop = null;
let zoomKind = 'land';
let surfaceSaveTimer = null;
const savedGlobeLightSettings = readSavedLightSettings('globe');
const lightSettingsByMode = {
  globe: savedGlobeLightSettings,
  flat: readSavedLightSettings('flat', savedGlobeLightSettings)
};
let activeLightScene = 'globe';
let lightSettings = lightSettingsByMode[activeLightScene];
const effectiveLightSettings = { ...DEFAULT_LIGHT_SETTINGS };
let lastLightTransitionMorph = -1;
let lastLightPanelSyncAt = 0;
let layerMasterStates = readSavedLayerMasterStates();
let countrySettings = readSavedCountrySettings();
let countryWorldLine = null;
let countryChinaLine = null;
let countrySouthChinaSeaLine = null;
let countryProvinceLine = null;
let countryProvinceGeoJsonData = null;
let highSpeedRailLine = null;
let highSpeedRailGeoJsonData = null;
let highSpeedRailStations = null;
let highSpeedRailStationGeoJsonData = null;
let highSpeedRailFlow = null;
let stationTrafficBars = null;
let worldCityPopulationBars = null;
let worldPopulationHeatmap = null;
let worldPopulationHeatmapTexture = null;
let worldPopulationDensityPoints = null;
let worldCityHotspots = null;
let cloudLayer = null;
let communicationSatelliteLayer = null;
let worldPopulationHeatmapFallbackTexture = null;
let worldPopulationHeatmapLoading = false;
let worldPopulationHeatmapLoaded = false;
let worldPopulationHeatmapLoadPromise = null;
let worldPopulationHeatmapLoadFailed = false;
let worldHeatmapRevealAnimation = null;
let worldCityPointStyleMigrated = false;
let worldCityPopulationSettings = readSavedWorldCityPopulationSettings();
let cloudSettings = readSavedCloudSettings();
let communicationSatelliteSettings = readSavedCommunicationSatelliteSettings();
if (
  worldCityPointStyleMigrated &&
  worldCityPopulationSettings.heatmapPointsVisible
) {
  layerMasterStates.worldCities = true;
  saveLayerMasterStates();
}
let worldHeatmapStops = cloneGradientStops(
  worldCityPopulationSettings.heatmapGradientStops
);
let selectedWorldHeatmapStop =
  worldHeatmapStops[1] || worldHeatmapStops[0];
let worldHeatmapAlphaStops = cloneWorldHeatmapAlphaStops(
  worldCityPopulationSettings.heatmapOpacityStops
);
let selectedWorldHeatmapAlphaStop =
  worldHeatmapAlphaStops[1] || worldHeatmapAlphaStops[0];
drawOpacityGradientLut(worldHeatmapAlphaLut, worldHeatmapAlphaStops);
let railSettings = readSavedRailSettings();
let railOnlineLoading = false;
let railDataOnline = false;
let countryLabels = [];
let countryOverlayLoaded = false;
let graticuleSettings = readSavedGraticuleSettings();
const graticuleCameraDirection = new THREE.Vector3();
const graticuleViewDirection = new THREE.Vector3();
let haloSettings = readSavedHaloSettings();
let haloMeshes = [];
let imageHaloSettings = readSavedImageHaloSettings();
let imageHaloStops = cloneGradientStops(
  imageHaloSettings.stops || DEFAULT_IMAGE_HALO_STOPS
);
let selectedImageHaloStop = imageHaloStops[1] || imageHaloStops[0];
let imageHaloTextureLoaded = false;
let scanSettings = readSavedScanSettings();
const scanOffsetUniform = { value: 0 };
let orbitSettings = readSavedOrbitSettings();
let orbitAnimationTime = 0;
// 显示千帆卫星时，轨道光环临时让位（不改动用户保存的可见性偏好）
let orbitRingsHiddenBySatellites = false;
let surfacePointsSettings = readSavedSurfacePointsSettings();
let countryFillSettings = readSavedCountryFillSettings();
let countryFillAnimationTime = 0;
let countryFillBuildState = 'idle';
let countryFillBuildPromise = null;
let countryFillSourceLabel = '';
let countryFillStats = null;
let countryFillCountries = [];
let attackSettings = readSavedAttackSettings(
  savedSurfaceSettings.attackReflection,
  savedSurfaceSettings.attackReflectionStrength
);
let attackLineStops = cloneGradientStops(attackSettings.lineGradientStops);
let attackFlowStops = cloneGradientStops(attackSettings.flowGradientStops);
let selectedAttackLineStop = attackLineStops[1] || attackLineStops[0];
let selectedAttackFlowStop = attackFlowStops[1] || attackFlowStops[0];
let shieldStops = cloneGradientStops(attackSettings.shieldGradientStops);
let selectedShieldStop = shieldStops[1] || shieldStops[0];
let attackAnimationTime = 0;
let attackAnimationPaused = false;
let attackEffectLayer = null;
let attackReflectionLayer = null;
let tradeFlowLayer = null;
let hoveredTradeRouteId = null;
let lastTradeHoverMessageAt = 0;
let tradeCameraTransition = null;
let pendingTradeCountryFocus = null;
let flightSettings = readSavedFlightSettings();
let flightLayer = null;
let flightManifest = null;
let flightData = null;
let flightManifestPromise = null;
let flightDataRequestId = 0;
let submarineCableSettings = readSavedSubmarineCableSettings();
let submarineCableLayer = null;
const EARTHQUAKE_STORAGE_KEY = 'tianditu-earth-earthquake-v1';
const EARTHQUAKE_DATA_URL = './data/earthquakes.json?v=earthquake-layer-1';
const EARTHQUAKE_DEFAULTS = Object.freeze({
  visible: true,
  minMagnitude: 4,
  maxCount: 600,
  pointSize: 1,
  pulseSpeed: 0.55,
  opacity: 0.85,
  glow: 1,
  colorShallow: '#ff7b87',
  colorMid: '#ffb36b',
  colorDeep: '#8ec7ff',
  // 时间轴：默认按时间演进（和台风一致），停在最新时刻 = 现在这样静态摊开
  timeAxis: true,
  timePlaying: false,
  timePosition: 1,
  timeSpeed: 2,
  timeFreshHours: 24,
  // 拖尾窗口（天）：只显示播放头之前这么多天内的地震，0 = 全部保留
  timeTailDays: 7
});
let earthquakeSettings = readSavedEarthquakeSettings();
let earthquakeLayer = null;
let earthquakeMeta = null;
let earthquakeLoadPromise = null;
let earthquakeLoadFailed = false;
let earthquakeAnimationTime = 0;
let earthquakeTimeSpanDays = 1;
let earthquakeTimeUiStamp = '';
const TYPHOON_STORAGE_KEY = 'tianditu-earth-typhoon-v1';
const TYPHOON_DATA_URL = './data/typhoons.json?v=typhoon-layer-1';
// 聚焦系统：单个台风的完整一生（含四象限风圈半径），由 scripts/fetch-typhoon-focus.mjs 从 IBTrACS 抽出
const TYPHOON_FOCUS_URL = './data/typhoon-focus.json?v=typhoon-focus-1';
const TYPHOON_DEFAULTS = Object.freeze({
  visible: true,
  maxStorms: 36,
  minWind: 34,
  lineWidth: 0.0055,
  opacity: 0.9,
  flowSpeed: 0.5,
  markerSize: 1,
  spinSpeed: 1.2,
  colorWeak: '#74e0ff',
  colorMid: '#ffd166',
  colorStrong: '#ff5b7f',
  // 时间轴：默认打开、播放头停在最新时刻；「历史保留」= 系统结束后还能看见多少天
  timeAxis: true,
  timePlaying: false,
  timeSpeed: 30, // 天 / 秒（全域模式）
  timeTailDays: 120,
  timePosition: 1,
  // 聚焦系统：默认只看莫兰蒂，时间轴换成本系统的一生，播放速度也换成天数级的慢速档
  focus: true,
  focusSpeed: 0.8, // 天 / 秒（聚焦模式）
  focusPosition: 0, // 聚焦模式的播放头单独存，切回全域不会跳到末尾
  forecast: true,
  forecastOpacity: 0.55,
  windRadii: true,
  windRadiiOpacity: 0.45,
  windRadiiScale: 1.6
});
let typhoonSettings = readSavedTyphoonSettings();
let typhoonLayer = null;
let typhoonMeta = null;
let typhoonLoadPromise = null;
let typhoonFocusPayload = null;
let typhoonFocusPromise = null;
let typhoonLoadFailed = false;
let typhoonAnimationTime = 0;
// 时间轴跨度（天），由 apply() 从图层读回，播放推进时用
let typhoonTimeSpanDays = 1;
// 时间轴 UI 上次写入的指纹，避免每帧重写 DOM
let typhoonTimeUiStamp = '';

// 风场 / 洋流粒子：数据是 Open-Meteo 的 6° 网格（scripts/fetch-flow-field.mjs 生成），
// 粒子沿预积分流线滑动，拖滑块只改 uniform，不重建几何。
const FLOW_STORAGE_KEY = 'tianditu-earth-flow-v1';
const FLOW_DATA_URL = './data/flow-field.json?v=flow-field-1';
const FLOW_DEFAULTS = Object.freeze({
  visible: true,
  wind: true,
  current: true,
  opacity: 0.8,
  speed: 1,
  lineWidth: 1,
  dashes: 2.4,
  density: 'normal',
  seed: 20261026,
  windColor: '#6fd7ff',
  windColorBright: '#e8faff',
  currentColor: '#2f8bff',
  currentColorBright: '#9ff8d8'
});
let flowSettings = readSavedFlowSettings();
let flowLayer = null;
let flowMeta = null;
let flowLoadPromise = null;
let flowLoadFailed = false;

// 全球电厂：WRI Global Power Plant Database（CC BY 4.0），一个 Points 图层，
// 筛选（最低容量 + 燃料）全部走 uniform + 顶点丢弃。
const POWER_PLANT_STORAGE_KEY = 'tianditu-earth-power-plants-v1';
const POWER_PLANT_DATA_URL = './data/power-plants.json?v=power-plant-layer-1';
const POWER_PLANT_DEFAULTS = Object.freeze({
  visible: true,
  opacity: 0.85,
  pointSize: 2.2,
  glow: 1.1,
  minCapacity: 1,
  fuelVisible: [true, true, true, true, true, true, true, true, true, true]
});
let powerPlantSettings = readSavedPowerPlantSettings();
let powerPlantLayer = null;
let powerPlantMeta = null;
let powerPlantLoadPromise = null;
let powerPlantLoadFailed = false;

// 夜间灯光：动效面板第 5 类，NASA Black Marble 贴图叠在夜半球。
const NIGHT_LIGHTS_STORAGE_KEY = 'tianditu-earth-night-lights-v1';
const NIGHT_LIGHTS_DEFAULTS = Object.freeze({
  // 2026-10-27：夜间灯光默认关闭（含效果模板），需要时在动效面板里手动打开。
  visible: false,
  intensity: 1,
  shimmer: 0.45,
  speed: 0.8,
  color: '#ffd9a0'
});
let nightLightsSettings = readSavedNightLightsSettings();
let nightLightsEffect = null;
// 状态行文字指纹：只在变化时写 DOM（updateNightLightsStatus 会读它）
let nightLightsStatusText = '';
// 贴图加载状态指纹：贴图是异步加载的，从「加载中」变成 ready 时补一次 apply
let nightLightsLastTextureState = null;
const SUBMARINE_CABLE_COLOR_MODE_LABELS = {
  single: '单色',
  status: '状态',
  era: '启用年代',
  length: '长度',
  owner: '所有者',
  supplier: '承建商'
};
const flightDayCache = new Map();
let surfacePointsAnimationTime = 0;

// 2026-10-27：夜间灯光在效果模板里默认关闭。
// 老模板里存的是 visible:true（那会儿默认开），一次性改写成 false，缺这个字段的补一份默认值；
// 用独立标记键保证只迁一次，之后用户自己保存的模板按快照走（capture 也固定写 false）。
const NIGHT_LIGHTS_TEMPLATE_MIGRATION_KEY = 'tianditu-earth-night-lights-template-off-v1';

function migrateNightLightsInTemplates() {
  try {
    if (localStorage.getItem(NIGHT_LIGHTS_TEMPLATE_MIGRATION_KEY) === '1') return;
  } catch {
    return;
  }
  try {
    const raw = JSON.parse(localStorage.getItem(EARTH_TEMPLATE_STORAGE_KEY) || 'null');
    const templates = Array.isArray(raw) ? raw : raw?.templates;
    if (Array.isArray(templates) && templates.length > 0) {
      let changed = false;
      for (const template of templates) {
        const snapshot = template && typeof template === 'object' ? template.snapshot : null;
        if (!snapshot || typeof snapshot !== 'object') continue;
        const current = snapshot.nightLights;
        if (!current || typeof current !== 'object') {
          snapshot.nightLights = { ...NIGHT_LIGHTS_DEFAULTS, visible: false };
          changed = true;
        } else if (current.visible !== false) {
          current.visible = false;
          changed = true;
        }
      }
      if (changed) {
        localStorage.setItem(
          EARTH_TEMPLATE_STORAGE_KEY,
          JSON.stringify({ version: EARTH_TEMPLATE_STORAGE_VERSION, templates })
        );
      }
    }
    localStorage.setItem(NIGHT_LIGHTS_TEMPLATE_MIGRATION_KEY, '1');
  } catch {
    // 隐私模式 / 配额失败：下次加载再试，不能影响页面启动。
  }
}

migrateNightLightsInTemplates();
let earthTemplates = readSavedEarthTemplates();
let activeEarthTemplateId = readSavedActiveEarthTemplateId();
let countryGeoJsonData = null;
let countryGeoSourceLabel = '';
let countryGeoJsonPromise = null;
let populationSettings = readSavedPopulationSettings();
let selectedPopulationStop = populationSettings.gradientStops[1] || populationSettings.gradientStops[0];
let populationService = null;
let populationServicePromise = null;
let populationServiceError = null;
let populationServiceRetryAt = 0;
let chinaPopulationGeoJson = null;
let chinaPopulationPoints = null;
let chinaPopulationBars = null;
let chinaPopulationBarCellCount = 0;
let chinaPopulationGenerating = false;
let chinaPopulationSourceLabel = '';
let materialSettings = {
  land: { ...savedSurfaceSettings.material.land },
  ocean: { ...savedSurfaceSettings.material.ocean }
};
let materialTarget = 'land';
let mapMode = 'globe';
let mapModePreparing = false;
let mapTransition = null;
let savedGlobeView = null;
let terrainBumpStrength = savedSurfaceSettings.terrainBump;
let terrainBumpThreshold = savedSurfaceSettings.terrainBumpThreshold;
let flatGridSettings = { ...savedSurfaceSettings.flatGrid };
let flatOceanSettings = { ...savedSurfaceSettings.flatOcean };
let attackReflectionSettings = {
  ...attackSettings.reflection
};
attackSettings.reflection = { ...attackReflectionSettings };
saveAttackSettings();

gradientStrengthInput.value = String(savedSurfaceSettings.gradientStrength);
waterThresholdInput.value = String(savedSurfaceSettings.waterThreshold);
gradientToggleButton.textContent = gradientEnabled ? '关闭渐变' : '开启渐变';
if (labelButton) {
  labelButton.textContent = labelsEnabled ? '隐藏注记' : '显示注记';
}
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  preserveDrawingBuffer: true,
  powerPreference: 'high-performance',
  stencil: true
});

renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
oceanSurfaceTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.setClearColor(0x03060d, 1);
let webglContextLost = false;
renderer.domElement.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  webglContextLost = true;
  sceneStatus.textContent = 'WebGL 显存中断，正在恢复…';
});
renderer.domElement.addEventListener('webglcontextrestored', () => {
  webglContextLost = false;
  oceanSurfaceTexture.needsUpdate = true;
  if (tileGlobe?.texture) tileGlobe.texture.needsUpdate = true;
  if (tileGlobe) tileGlobe.dirty = true;
  sceneStatus.textContent = 'WebGL 已恢复';
});
window.__earthBooted = true;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x03060d);
try {
  scene.environment = createSpaceEnvironment(renderer);
} catch (error) {
  console.warn('环境反射生成失败', error);
}

const camera = new THREE.PerspectiveCamera(
  CAMERA_FOV,
  window.innerWidth / window.innerHeight,
  0.02,
  150
);

const attackReflectionBlackTexture = new THREE.DataTexture(
  new Uint8Array([0, 0, 0, 255]),
  1,
  1,
  THREE.RGBAFormat
);
attackReflectionBlackTexture.needsUpdate = true;

const attackReflectionResolution = new THREE.Vector2(1, 1);
const ATTACK_CUBE_RESOLUTION = 256;
const createAttackCubeTarget = () => {
  const target = new THREE.WebGLCubeRenderTarget(
    ATTACK_CUBE_RESOLUTION,
    {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter
    }
  );
  target.texture.colorSpace = THREE.NoColorSpace;
  return target;
};
const attackLineCubeTarget = createAttackCubeTarget();
const attackShieldCubeTarget = createAttackCubeTarget();
const attackSourceCubeTarget = createAttackCubeTarget();
const attackCylinderCubeTarget = createAttackCubeTarget();
const attackLineCubeCamera = new THREE.CubeCamera(
  0.05,
  20,
  attackLineCubeTarget
);
const attackShieldCubeCamera = new THREE.CubeCamera(
  0.05,
  20,
  attackShieldCubeTarget
);
const attackSourceCubeCamera = new THREE.CubeCamera(
  0.05,
  20,
  attackSourceCubeTarget
);
const attackCylinderCubeCamera = new THREE.CubeCamera(
  0.05,
  20,
  attackCylinderCubeTarget
);
attackLineCubeCamera.children.forEach((cubeView) => {
  cubeView.layers.set(ATTACK_LINE_BLOOM_LAYER);
});
attackShieldCubeCamera.children.forEach((cubeView) => {
  cubeView.layers.set(ATTACK_SHIELD_BLOOM_LAYER);
});
attackSourceCubeCamera.children.forEach((cubeView) => {
  cubeView.layers.set(ATTACK_SOURCE_BLOOM_LAYER);
});
attackCylinderCubeCamera.children.forEach((cubeView) => {
  cubeView.layers.set(ATTACK_CYLINDER_BLOOM_LAYER);
});
scene.add(attackLineCubeCamera);
scene.add(attackShieldCubeCamera);
scene.add(attackSourceCubeCamera);
scene.add(attackCylinderCubeCamera);

const attackReflectionUniforms = {
  uAttackReflectionLine: { value: attackReflectionBlackTexture },
  uAttackReflectionShield: { value: attackReflectionBlackTexture },
  uAttackReflectionLineMirror: { value: attackReflectionBlackTexture },
  uAttackReflectionShieldMirror: { value: attackReflectionBlackTexture },
  uAttackReflectionSourceMirror: { value: attackReflectionBlackTexture },
  uAttackReflectionCylinderMirror: { value: attackReflectionBlackTexture },
  uAttackReflectionDepthLineMirror: { value: attackReflectionBlackTexture },
  uAttackReflectionDepthShieldMirror: { value: attackReflectionBlackTexture },
  uAttackReflectionDepthSourceMirror: { value: attackReflectionBlackTexture },
  uAttackReflectionDepthCylinderMirror: { value: attackReflectionBlackTexture },
  uAttackReflectionCubeLine: { value: attackLineCubeTarget.texture },
  uAttackReflectionCubeShield: { value: attackShieldCubeTarget.texture },
  uAttackReflectionCubeSource: { value: attackSourceCubeTarget.texture },
  uAttackReflectionCubeCylinder: { value: attackCylinderCubeTarget.texture },
  uAttackReflectionPlanarMix: { value: 0 },
  uAttackReflectionSphericalMix: { value: 1 },
  uAttackReflectionTransitionOpacity: { value: 1 },
  uAttackReflectionCameraMatrix: { value: new THREE.Matrix4() },
  uAttackReflectionProjectionInverse: { value: new THREE.Matrix4() },
  uAttackReflectionMirrorPlaneHeight: {
    value: attackReflectionSettings.mirrorPlaneHeight
  },
  uAttackReflectionDepthFade: {
    value: attackReflectionSettings.mirrorDepthFade
  },
  uAttackReflectionResolution: { value: attackReflectionResolution },
  uAttackReflectionStrength: {
    value: attackReflectionSettings.strength
  },
  uAttackReflectionLineWeight: {
    value: attackReflectionSettings.lineWeight
  },
  uAttackReflectionShieldWeight: {
    value: attackReflectionSettings.shieldWeight
  },
  uAttackReflectionSourceWeight: {
    value: attackReflectionSettings.sourceWeight
  },
  uAttackReflectionCylinderWeight: {
    value: attackReflectionSettings.cylinderWeight
  },
  uAttackReflectionDistortion: {
    value: attackReflectionSettings.distortion
  },
  uAttackReflectionFresnelPower: {
    value: attackReflectionSettings.fresnelPower
  },
  uAttackReflectionBaseAmount: {
    value: attackReflectionSettings.baseAmount
  },
  uAttackReflectionRoughnessFloor: {
    value: attackReflectionSettings.roughnessFloor
  },
  uAttackReflectionMirrorStrength: {
    value: attackReflectionSettings.mirrorStrength
  },
  uAttackReflectionMirrorOffset: {
    value: new THREE.Vector2(
      attackReflectionSettings.mirrorOffsetX,
      attackReflectionSettings.mirrorOffsetY
    )
  }
};
const lineBloom = createSelectiveBloom(renderer, {
  layer: ATTACK_LINE_BLOOM_LAYER,
  occluderLayer: ATTACK_OCCLUDER_LAYER,
  resolutionScale: 0.5,
  blurIterations: 2
});
const shieldBloom = createSelectiveBloom(renderer, {
  layer: ATTACK_SHIELD_BLOOM_LAYER,
  occluderLayer: ATTACK_OCCLUDER_LAYER,
  resolutionScale: 0.5,
  blurIterations: 2
});
const reflectionLineBloom = createSelectiveBloom(renderer, {
  layer: ATTACK_REFLECTION_LINE_BLOOM_LAYER,
  occluderLayer: -1,
  resolutionScale: 0.5,
  blurIterations: 1,
  composite: false,
  withDepthTexture: true,
  depthRootGetter: () => attackReflectionLayer?.group
});
const reflectionShieldBloom = createSelectiveBloom(renderer, {
  layer: ATTACK_REFLECTION_SHIELD_BLOOM_LAYER,
  occluderLayer: -1,
  resolutionScale: 0.5,
  blurIterations: 1,
  composite: false,
  withDepthTexture: true,
  depthRootGetter: () => attackReflectionLayer?.group
});
const reflectionSourceBloom = createSelectiveBloom(renderer, {
  layer: ATTACK_REFLECTION_SOURCE_BLOOM_LAYER,
  occluderLayer: -1,
  resolutionScale: 0.5,
  blurIterations: 1,
  composite: false,
  withDepthTexture: true,
  depthRootGetter: () => attackReflectionLayer?.group
});
const reflectionCylinderBloom = createSelectiveBloom(renderer, {
  layer: ATTACK_REFLECTION_CYLINDER_BLOOM_LAYER,
  occluderLayer: -1,
  resolutionScale: 1,
  blurIterations: 1,
  composite: false,
  withDepthTexture: true,
  depthRootGetter: () => attackReflectionLayer?.group
});

attackReflectionUniforms.uAttackReflectionDepthLineMirror.value =
  reflectionLineBloom.getDepthTexture();
attackReflectionUniforms.uAttackReflectionDepthShieldMirror.value =
  reflectionShieldBloom.getDepthTexture();
attackReflectionUniforms.uAttackReflectionDepthSourceMirror.value =
  reflectionSourceBloom.getDepthTexture();
attackReflectionUniforms.uAttackReflectionDepthCylinderMirror.value =
  reflectionCylinderBloom.getDepthTexture();

// This sphere is invisible in the normal scene render (it only exists on the
// occluder layer). The selective bloom pass renders its depth first so glow
// from attack objects behind the globe is rejected.
const attackDepthOccluder = new THREE.Mesh(
  new THREE.SphereGeometry(1, 96, 48),
  new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true
  })
);
attackDepthOccluder.layers.set(ATTACK_OCCLUDER_LAYER);
attackDepthOccluder.frustumCulled = false;
scene.add(attackDepthOccluder);

const flightBloom = createSelectiveBloom(renderer, {
  layer: FLIGHT_BLOOM_LAYER,
  occluderLayer: ATTACK_OCCLUDER_LAYER,
  resolutionScale: 0.5,
  blurIterations: 2
});
const worldCityBloom = createSelectiveBloom(renderer, {
  layer: WORLD_CITY_BLOOM_LAYER,
  occluderLayer: ATTACK_OCCLUDER_LAYER,
  resolutionScale: 0.5,
  blurIterations: 2
});
const worldPopulationHeatmapBloom = createSelectiveBloom(renderer, {
  layer: HEATMAP_BLOOM_LAYER,
  occluderLayer: ATTACK_OCCLUDER_LAYER,
  resolutionScale: 0.5,
  blurIterations: 2
});
const worldPopulationPointsBloom = createSelectiveBloom(renderer, {
  layer: WORLD_POPULATION_POINTS_BLOOM_LAYER,
  occluderLayer: ATTACK_OCCLUDER_LAYER,
  resolutionScale: 0.5,
  blurIterations: 3,
  blurScale: 1.15
});

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.055;
controls.rotateSpeed = BASE_ROTATE_SPEED;
controls.zoomSpeed = 1.6;
controls.enablePan = false;
controls.minDistance = MIN_DISTANCE;
controls.maxDistance = MAX_DISTANCE;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.28;

controls.addEventListener('change', () => {
  if (tileGlobe) tileGlobe.dirty = true;
  updateRotateSensitivity();
});

controls.addEventListener('end', () => {
  if (!tileGlobe) return;
  tileGlobe.failed.clear();
  tileGlobe.dirty = true;
  tileGlobe.update();
});

controls.addEventListener('start', () => {
  if (controls.autoRotate) {
    controls.autoRotate = false;
    toggleRotateButton.textContent = '开始旋转';
  }
});

const sun = new THREE.DirectionalLight(0xffffff, 2.7);
sun.position.set(-4, 2.5, -3);
scene.add(sun);

const fill = new THREE.DirectionalLight(0x8fb7ff, 0.3);
fill.position.set(4, -1.5, 4);
scene.add(fill);

const ambient = new THREE.AmbientLight(0x7b99c0, 0.24);
scene.add(ambient);

const lightForward = new THREE.Vector3();
const lightRight = new THREE.Vector3();
const lightUp = new THREE.Vector3();
const lightViewDirection = new THREE.Vector3();
const lightScreenDirection = new THREE.Vector3();
const specularNormalWorld = new THREE.Vector3();
const specularLightDirectionWorld = new THREE.Vector3();
const countryLabelLightNormal = new THREE.Vector3();
const specularLightingUniforms = {
  uSpecularLightDirection: { value: new THREE.Vector3(0, 0, 1) },
  uUseVirtualSpecular: { value: 1 }
};const countryLightingUniforms = {
  uCountrySunDirection: { value: sun.position.clone().normalize() },
  uCountryLightStrength: { value: 1 },
  uCountryLightAmbient: { value: 0.24 }
};

const haloLayerGroup = new THREE.Group();
haloLayerGroup.name = 'multi-layer-halos';
scene.add(haloLayerGroup);

const haloSharedGeometry = new THREE.SphereGeometry(1, 256, 128);
const haloSunDirection = new THREE.Vector3(0, 0, 1);

const haloScreenRight = new THREE.Vector3();
const haloScreenUp = new THREE.Vector3();
const haloOverlayColor = new THREE.Color();
const haloGlobalFadeUniform = { value: 1 };
const HALO_OUTER_PLANE_SCALE = 1.2;
const haloOverlayUniforms = {
  uPlaneScale: { value: HALO_OUTER_PLANE_SCALE },
  uSunScreenDirection: { value: new THREE.Vector2(1, 0) },
  uSunLateral: { value: 1 },
  uGlobalFade: haloGlobalFadeUniform,
  uLayerColorOpacity: {
    value: Array.from(
      { length: MAX_HALO_LAYERS },
      () => new THREE.Vector4(0, 0, 0, 0)
    )
  },
  uLayerParams: {
    value: Array.from(
      { length: MAX_HALO_LAYERS },
      () => new THREE.Vector4(1, 0, 0, 0)
    )
  }
};
const haloOverlayMaterial = new THREE.ShaderMaterial({
  uniforms: haloOverlayUniforms,
  vertexShader: `
    varying vec2 vLocal;

    void main() {
      vLocal = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    varying vec2 vLocal;
    uniform float uPlaneScale;
    uniform vec2 uSunScreenDirection;
    uniform float uSunLateral;
    uniform float uGlobalFade;
    uniform vec4 uLayerColorOpacity[${MAX_HALO_LAYERS}];
    uniform vec4 uLayerParams[${MAX_HALO_LAYERS}];

    void main() {
      float radius = length(vLocal) * uPlaneScale;
      float globeRadius = 1.0;
      float innerHaloRadius = globeRadius * 0.998;

      if (radius < innerHaloRadius || uGlobalFade <= 0.001) discard;

      vec2 radialDirection = normalize(vLocal);
      float sunDot = dot(radialDirection, uSunScreenDirection);
      float lit = smoothstep(-0.65, 0.8, sunDot);
      float lateral = smoothstep(0.05, 0.35, uSunLateral);
      vec3 glow = vec3(0.0);
      float alphaSum = 0.0;

      for (int i = 0; i < ${MAX_HALO_LAYERS}; i++) {
        vec4 colorOpacity = uLayerColorOpacity[i];
        vec4 params = uLayerParams[i];

        if (colorOpacity.a > 0.001 && params.w > 0.5) {
          float outerRadius = params.x;

          if (radius <= outerRadius) {
            float t = (radius - innerHaloRadius) /
              max(0.0001, outerRadius - innerHaloRadius);
            float softness = clamp(params.y, 0.0, 1.0);
            // A wide inner ramp is required because the globe depth buffer
            // clips the overlay exactly at its silhouette. A narrow ramp turns
            // that occlusion boundary into a visible hard ring.
            float fadeIn = smoothstep(
              0.0,
              mix(0.08, 0.55, softness),
              t
            );
            float fadeOut = pow(
              max(0.0, 1.0 - t),
              mix(3.0, 0.8, softness)
            );
            float shape = fadeIn * fadeOut;
            float lightFactor = mix(
              1.0,
              mix(0.06, 1.0, lit),
              clamp(params.z, 0.0, 1.0) * lateral
            );
            float alpha = shape * colorOpacity.a * uGlobalFade * lightFactor;

            glow += colorOpacity.rgb * alpha;
            alphaSum += alpha;
          }
        }
      }

      if (alphaSum <= 0.001) discard;

      gl_FragColor = vec4(glow, 1.0);
    }
  `,
  transparent: true,
  depthWrite: false,
  depthTest: true,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneFactor,
  blendEquation: THREE.AddEquation,
  toneMapped: false
});
const haloOverlayMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(2, 2),
  haloOverlayMaterial
);
haloOverlayMesh.renderOrder = 15;
haloOverlayMesh.frustumCulled = false;
scene.add(haloOverlayMesh);

const imageHaloMaterial = new THREE.ShaderMaterial({
  uniforms: {
    uHaloMap: { value: new THREE.Texture() },
    uHaloGradient: { value: haloImageLut.texture },
    uOpacity: { value: imageHaloSettings.opacity },
    uGlobalFade: haloGlobalFadeUniform
  },
  vertexShader: `
    varying vec2 vUv;

    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D uHaloMap;
    uniform sampler2D uHaloGradient;
    uniform float uOpacity;
    uniform float uGlobalFade;
    varying vec2 vUv;

    void main() {
      vec4 source = texture2D(uHaloMap, vUv);
      float luminance = clamp(
        dot(source.rgb, vec3(0.299, 0.587, 0.114)),
        0.0,
        1.0
      );
      vec3 mapped = texture2D(uHaloGradient, vec2(luminance, 0.5)).rgb;
      float alpha = source.a * uOpacity * uGlobalFade;
      if (alpha <= 0.001) discard;
      gl_FragColor = vec4(mapped, alpha);
    }
  `,
  transparent: true,
  depthTest: false,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  toneMapped: false
});

const imageHaloMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(3.0, 3.0),
  imageHaloMaterial
);
imageHaloMesh.position.set(0, 0, 0);
imageHaloMesh.renderOrder = 30;
imageHaloMesh.frustumCulled = false;
imageHaloMesh.visible = false;
haloLayerGroup.add(imageHaloMesh);

new THREE.TextureLoader().load(
  `${encodeURI('./tex/光晕.png')}?v=20261021-002`,
  (texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    texture.needsUpdate = true;

    imageHaloMaterial.uniforms.uHaloMap.value = texture;
    imageHaloTextureLoaded = true;
    applyImageHaloSettings();
  },
  undefined,
  (error) => {
    console.warn('图片光晕加载失败', error);
  }
);

const baseGlobeMaterial = new THREE.MeshPhysicalMaterial({
  color: 0x03182b,
  transparent: true,
  opacity: 1,
  roughness: materialSettings.ocean.roughness,
  metalness: 0,
  specularIntensity: materialSettings.ocean.specularIntensity,
  specularColor: 0xd8ecff,
  envMapIntensity: materialSettings.ocean.reflectionIntensity
});
const baseGlobe = new THREE.Mesh(
  new THREE.SphereGeometry(0.996, 128, 64),
  baseGlobeMaterial
);
scene.add(baseGlobe);
baseGlobe.visible = false;

const stars = createStars();
scene.add(stars);
const countryOverlay = new THREE.Group();
countryOverlay.name = 'country-borders-and-labels';
scene.add(countryOverlay);

cloudLayer = createCloudLayer({
  globeLonOffset: GLOBE_LON_OFFSET,
  seamLon: FLAT_SEAM_LON,
  morphUniform: gradientUniforms.uMorph,
  splitUniform: gradientUniforms.uSplit,
  lightingUniforms: countryLightingUniforms,
  settings: cloudSettings
});
countryOverlay.add(cloudLayer.group);
cloudLayer.applySettings(cloudSettings);
syncCloudPanel();
updateCloudStatus();
void cloudLayer.loadTextures({
  baseUrl: CLOUD_BASE_TEXTURE_URL,
  clumpUrl: CLOUD_CLUMP_TEXTURE_URL,
  paramsUrl: CLOUD_CLUMP_PARAMS_URL,
  blurUrl: CLOUD_BLUR_TEXTURE_URL,
  noiseUrl: CLOUD_DETAIL_NOISE_URL,
  anisotropy: renderer.capabilities.getMaxAnisotropy()
}).then(() => {
  applyCloudSettings();
  updateCloudStatus();
}).catch((error) => {
  console.warn('云层纹理加载失败', error);
  updateCloudStatus('动态云层：纹理加载失败');
});

communicationSatelliteLayer = createCommunicationSatelliteLayer({
  globeLonOffset: GLOBE_LON_OFFSET,
  seamLon: FLAT_SEAM_LON,
  morphUniform: gradientUniforms.uMorph,
  splitUniform: gradientUniforms.uSplit,
  pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
  settings: communicationSatelliteSettings,
  sunDirection: haloSunDirection
});
countryOverlay.add(communicationSatelliteLayer.group);
applyCommunicationSatelliteSettings();

worldPopulationHeatmapFallbackTexture = createWorldPopulationFallbackTexture(
  WORLD_MAJOR_CITIES
);
worldPopulationHeatmap = createWorldPopulationHeatmap({
  globeLonOffset: GLOBE_LON_OFFSET,
  seamLon: FLAT_SEAM_LON,
  morphUniform: gradientUniforms.uMorph,
  splitUniform: gradientUniforms.uSplit,
  lightingUniforms: countryLightingUniforms,
  texture: worldPopulationHeatmapFallbackTexture,
  opacity: worldCityPopulationSettings.heatmapOpacity,
  intensity: worldCityPopulationSettings.heatmapIntensity,
  glow: worldCityPopulationSettings.heatmapGlow,
  gradientTexture: worldHeatmapLut.texture,
  opacityTexture: worldHeatmapAlphaLut.texture,
  bloomLayer: HEATMAP_BLOOM_LAYER
});
countryOverlay.add(worldPopulationHeatmap);

worldPopulationDensityPoints = createWorldPopulationDensityPoints({
  globeLonOffset: GLOBE_LON_OFFSET,
  seamLon: FLAT_SEAM_LON,
  morphUniform: gradientUniforms.uMorph,
  splitUniform: gradientUniforms.uSplit,
  texture: worldPopulationHeatmapFallbackTexture,
  gradientTexture: worldHeatmapLut.texture,
  pointSize: worldCityPopulationSettings.heatmapPointSize,
  opacity: worldCityPopulationSettings.heatmapPointOpacity,
  glow: worldCityPopulationSettings.heatmapPointGlow,
  pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
  bloomLayer: WORLD_POPULATION_POINTS_BLOOM_LAYER
});
countryOverlay.add(worldPopulationDensityPoints);

worldCityHotspots = createWorldCityHotspots({
  globeLonOffset: GLOBE_LON_OFFSET,
  seamLon: FLAT_SEAM_LON,
  morphUniform: gradientUniforms.uMorph,
  splitUniform: gradientUniforms.uSplit,
  cities: WORLD_MAJOR_CITIES,
  color: worldCityPopulationSettings.markerColor,
  size: worldCityPopulationSettings.markerSize,
  opacity: worldCityPopulationSettings.markerOpacity,
  bloomLayer: WORLD_CITY_BLOOM_LAYER
});
countryOverlay.add(worldCityHotspots);

worldCityPopulationBars = createWorldCityPopulationBars({
  globeLonOffset: GLOBE_LON_OFFSET,
  seamLon: FLAT_SEAM_LON,
  morphUniform: gradientUniforms.uMorph,
  splitUniform: gradientUniforms.uSplit,
  opacity: worldCityPopulationSettings.opacity,
  heightScale: worldCityPopulationSettings.heightScale,
  barRadius: worldCityPopulationSettings.barRadius,
  glow: worldCityPopulationSettings.glow,
  lowColor: worldCityPopulationSettings.lowColor,
  highColor: worldCityPopulationSettings.highColor,
  bloomLayer: WORLD_CITY_BLOOM_LAYER
});
countryOverlay.add(worldCityPopulationBars);
applyWorldCityPopulationSettings();

const scanWorldNode = {
  bounds: { west: -180, east: 180, north: 90, south: -90 }
};
const scanGeometry = createPatchGeometry(scanWorldNode, 1.004, 256);
const scanFlatPositions = scanGeometry.getAttribute('aFlatPosition');
for (let index = 0; index < scanFlatPositions.count; index += 1) {
  scanFlatPositions.setZ(index, 0.004);
}
scanFlatPositions.needsUpdate = true;
scanGeometry.computeBoundingSphere();

const scanMaterial = new THREE.ShaderMaterial({
  uniforms: {
    uLineColor: { value: new THREE.Color(scanSettings.color) },
    uOpacity: { value: scanSettings.opacity },
    uScanProgress: scanOffsetUniform,
    uMorph: gradientUniforms.uMorph,
    uRingCount: { value: scanSettings.rings },
    uLineWidthPx: { value: scanSettings.lineWidthPx },
    uScanWidth: { value: scanSettings.scanWidth },
    uTrailLength: { value: scanSettings.trailLength }
  },
  vertexShader: `
    uniform float uMorph;
    attribute vec3 aFlatPosition;
    varying vec2 vUv;

    void main() {
      vUv = uv;
      vec3 transformed = mix(position, aFlatPosition, uMorph);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
    }
  `,
  fragmentShader: `
    uniform vec3 uLineColor;
    uniform float uOpacity;
    uniform float uScanProgress;
    uniform float uRingCount;
    uniform float uLineWidthPx;
    uniform float uScanWidth;
    uniform float uTrailLength;
    varying vec2 vUv;

    void main() {
      float ringCoord = vUv.y * uRingCount;
      float ringDistance = abs(fract(ringCoord + 0.5) - 0.5);
      float coordDerivative = max(fwidth(ringCoord), 0.0001);
      float lineHalfWidth = max(
        uLineWidthPx * 0.5 * coordDerivative,
        0.0001
      );
      float antialiasWidth = coordDerivative * 0.75;
      float lineEnabled = step(0.0001, uLineWidthPx);
      float rings = lineEnabled * (1.0 - smoothstep(
        lineHalfWidth,
        lineHalfWidth + antialiasWidth,
        ringDistance
      ));

      float scanY = 1.0 - fract(uScanProgress);
      float distanceToScan = vUv.y - scanY;
      float scanSoftness = max(0.05, uScanWidth * 2.0);
      float band = 1.0 - smoothstep(
        uScanWidth,
        uScanWidth + scanSoftness,
        abs(distanceToScan)
      );
      float trailFalloff = mix(18.0, 2.0, clamp(uTrailLength, 0.0, 1.0));
      float trail = step(0.0, distanceToScan) *
        exp(-max(0.0, distanceToScan) * trailFalloff) *
        clamp(uTrailLength, 0.0, 1.0);
      float scan = max(band, trail * 0.35);

      float alpha = rings * scan * uOpacity;
      if (alpha <= 0.001) discard;
      gl_FragColor = vec4(uLineColor, alpha);
    }
  `,
  transparent: true,
  depthWrite: false,
  depthTest: true,
  blending: THREE.AdditiveBlending,
  side: THREE.FrontSide,
  toneMapped: false
});
scanMaterial.customProgramCacheKey = () => 'surface-scan-procedural-v1';

const scanMesh = new THREE.Mesh(scanGeometry, scanMaterial);
scanMesh.renderOrder = 4.5;
scanMesh.frustumCulled = false;
scanMesh.visible = false;
scene.add(scanMesh);

const orbitEffectGroup = new THREE.Group();
orbitEffectGroup.name = 'orbit-light-rings';
orbitEffectGroup.visible = false;
scene.add(orbitEffectGroup);

const orbitRingStates = [
  createOrbitRing({
    radius: ORBIT_RING_RADIUS_A,
    angleMinKey: 'angleMinA',
    angleMaxKey: 'angleMaxA',
    tiltX: THREE.MathUtils.degToRad(58),
    tiltZ: THREE.MathUtils.degToRad(12),
    motionDirection: 1,
    phase: 0.0,
    dotAngularSpeed: 0.23,
    dotDirection: 1
  }),
  createOrbitRing({
    radius: ORBIT_RING_RADIUS_B,
    angleMinKey: 'angleMinB',
    angleMaxKey: 'angleMaxB',
    tiltX: THREE.MathUtils.degToRad(-48),
    tiltZ: THREE.MathUtils.degToRad(-26),
    motionDirection: -1,
    phase: 1.7,
    dotAngularSpeed: 0.17,
    dotDirection: -1
  })
];

let surfacePointsGeometry = createSurfacePointsGeometry(
  surfacePointsSettings.count
);
const surfacePointsMaterial = new THREE.ShaderMaterial({
  uniforms: {
    uColor: { value: new THREE.Color(surfacePointsSettings.color) },
    uOpacity: { value: surfacePointsSettings.opacity },
    uSizePx: { value: surfacePointsSettings.sizePx },
    uViewportHeight: { value: window.innerHeight },
    uFovTan: { value: Math.tan(CAMERA_FOV * Math.PI / 360) },
    uRadius: { value: SURFACE_POINTS_RADIUS },
    uTime: { value: 0 },
    uTwinkle: { value: surfacePointsSettings.twinkle },
    uZoomScale: { value: 1 },
    uFade: { value: 0 }
  },
  vertexShader: `
    attribute vec3 aCenter;
    attribute float aPhase;
    uniform float uSizePx;
    uniform float uViewportHeight;
    uniform float uFovTan;
    uniform float uRadius;
    uniform float uTime;
    uniform float uTwinkle;
    uniform float uZoomScale;
    uniform float uFade;
    varying vec2 vPointUv;
    varying float vFade;

    void main() {
      vec3 sphereNormal = normalize(aCenter);
      vec3 helper = abs(sphereNormal.y) > 0.999
        ? vec3(1.0, 0.0, 0.0)
        : vec3(0.0, 1.0, 0.0);
      vec3 tangent = normalize(cross(helper, sphereNormal));
      vec3 bitangent = cross(sphereNormal, tangent);
      vec3 center = sphereNormal * uRadius;
      vec4 centerViewPosition = modelViewMatrix * vec4(center, 1.0);

      // Keep the default-view size as the 1x baseline, then enlarge the
      // tangent-space dot quad as the camera moves closer to the globe.
      float viewDistance = max(0.001, -centerViewPosition.z);
      float worldSize = uSizePx * max(1.0, uZoomScale) *
        (2.0 * viewDistance * uFovTan) /
        max(1.0, uViewportHeight);
      vec3 surfacePosition =
        center +
        tangent * (position.x * worldSize) +
        bitangent * (position.y * worldSize);

      gl_Position = projectionMatrix * modelViewMatrix *
        vec4(surfacePosition, 1.0);
      vPointUv = uv;
      float pulse = 1.0 - uTwinkle * 0.5 +
        sin(uTime + aPhase) * uTwinkle * 0.5;
      vFade = uFade * pulse;
    }
  `,
  fragmentShader: `
    uniform vec3 uColor;
    uniform float uOpacity;
    varying vec2 vPointUv;
    varying float vFade;

    void main() {
      vec2 centered = vPointUv * 2.0 - 1.0;
      float distanceToCenter = length(centered);
      if (distanceToCenter > 1.0) discard;
      float shape = 1.0 - smoothstep(0.58, 1.0, distanceToCenter);
      float alpha = shape * uOpacity * vFade;
      if (alpha <= 0.002) discard;
      gl_FragColor = vec4(uColor, alpha);
    }
  `,
  transparent: true,
  depthTest: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  toneMapped: false
});
const surfacePointsMesh = new THREE.Mesh(
  surfacePointsGeometry,
  surfacePointsMaterial
);
surfacePointsMesh.renderOrder = 4.2;
surfacePointsMesh.frustumCulled = false;
surfacePointsMesh.visible = false;
scene.add(surfacePointsMesh);

// 动效 · 国家着色：白色半透明国家面片。透明度在片元里用「每国一个相位 + 频率」
// 的三重正弦混合算出来，所以区间内摆动是逐国的、且相邻国家不同步；
// 顶点同时带球体/平面两套坐标，跟着 uMorph 一起形变。
const countryFillGroup = new THREE.Group();
countryFillGroup.name = 'country-fill-effect';
scene.add(countryFillGroup);

const countryFillMaterial = new THREE.ShaderMaterial({
  uniforms: {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(DEFAULT_COUNTRY_FILL_SETTINGS.color) },
    uMinOpacity: { value: DEFAULT_COUNTRY_FILL_SETTINGS.minOpacity },
    uMaxOpacity: { value: DEFAULT_COUNTRY_FILL_SETTINGS.maxOpacity },
    uRandomness: { value: DEFAULT_COUNTRY_FILL_SETTINGS.randomness },
    uMorph: gradientUniforms.uMorph,
    uCountrySunDirection: countryLightingUniforms.uCountrySunDirection,
    uCountryLightStrength: countryLightingUniforms.uCountryLightStrength,
    uCountryLightAmbient: countryLightingUniforms.uCountryLightAmbient
  },
  vertexShader: `
    uniform float uMorph;
    attribute vec3 aFlatPosition;
    attribute float aPhase;
    attribute float aFreq;
    varying float vPhase;
    varying float vFreq;
    varying vec3 vSphereNormal;
    varying vec3 vWorldPosition;

    void main() {
      vPhase = aPhase;
      vFreq = aFreq;
      vSphereNormal = normalize(mat3(modelMatrix) * position);
      vec4 morphed = vec4(mix(position, aFlatPosition, uMorph), 1.0);
      vWorldPosition = (modelMatrix * morphed).xyz;
      gl_Position = projectionMatrix * viewMatrix * morphed;
    }
  `,
  fragmentShader: `
    uniform float uTime;
    uniform vec3 uColor;
    uniform float uMinOpacity;
    uniform float uMaxOpacity;
    uniform float uRandomness;
    uniform float uMorph;
    uniform vec3 uCountrySunDirection;
    uniform float uCountryLightStrength;
    uniform float uCountryLightAmbient;
    varying float vPhase;
    varying float vFreq;
    varying vec3 vSphereNormal;
    varying vec3 vWorldPosition;

    void main() {
      // 三重不同频率的正弦叠加：单一正弦看不出「随机」，叠加后像各自在呼吸。
      float waveA = 0.5 + 0.5 * sin(uTime * vFreq + vPhase);
      float waveB = 0.5 + 0.5 * sin(uTime * vFreq * 1.73 + vPhase * 2.11 + 1.7);
      float waveC = 0.5 + 0.5 * sin(uTime * vFreq * 0.43 + vPhase * 0.37 + 4.2);
      float layered = waveA * 0.55 + waveB * 0.30 + waveC * 0.15;
      float swing = mix(waveA, layered, clamp(uRandomness, 0.0, 1.0));
      float alpha = mix(uMinOpacity, uMaxOpacity, swing);

      // 球体模式跟昼夜走，平面模式均匀照亮（与国界线同一套配方）。
      vec3 normal = normalize(vSphereNormal);
      float dotNL = dot(normal, normalize(uCountrySunDirection));
      float shaded = mix(uCountryLightAmbient, 1.0, pow(max(dotNL, 0.0), 0.72));
      float lightFactor = mix(0.94, shaded, uCountryLightStrength);
      lightFactor *= mix(0.06, 1.0, smoothstep(-0.08, 0.22, dotNL));
      lightFactor = mix(lightFactor, 1.0, smoothstep(0.35, 0.65, uMorph));

      // 边缘朝向淡出，避免贴着球体轮廓出现硬边。
      vec3 viewDirection = normalize(cameraPosition - vWorldPosition);
      float limbFade = smoothstep(0.03, 0.18, dot(normal, viewDirection));
      limbFade = mix(1.0, limbFade, 1.0 - smoothstep(0.02, 0.35, uMorph));

      // 南极在平面图里会被拉长，跟随地表一起淡出。
      float antarcticaMask = 1.0 - smoothstep(-0.8660, -0.8387, normal.y);
      float antarcticaFade = 1.0 - smoothstep(0.02, 0.70, uMorph) * antarcticaMask;

      float finalAlpha = clamp(alpha * lightFactor * limbFade * antarcticaFade, 0.0, 1.0);
      if (finalAlpha < 0.002) discard;
      gl_FragColor = vec4(uColor, finalAlpha);
    }
  `,
  transparent: true,
  depthTest: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  toneMapped: false
});

const countryFillMesh = new THREE.Mesh(
  new THREE.BufferGeometry(),
  countryFillMaterial
);
countryFillMesh.renderOrder = 2.8;
countryFillMesh.frustumCulled = false;
countryFillMesh.visible = false;
countryFillGroup.add(countryFillMesh);

attackEffectLayer = createAttackLayer({
  globeLonOffset: GLOBE_LON_OFFSET,
  lineWidth: attackSettings.lineWidth,
  curveSettings: attackSettings,
  lineBloomLayer: ATTACK_LINE_BLOOM_LAYER,
  shieldBloomLayer: ATTACK_SHIELD_BLOOM_LAYER,
  sourceRippleBloomLayer: ATTACK_SOURCE_BLOOM_LAYER,
  sourceCylinderBloomLayer: ATTACK_CYLINDER_BLOOM_LAYER,
  lineGradientTexture: attackLineLut.texture,
  flowGradientTexture: attackFlowLut.texture,
  morphUniform: gradientUniforms.uMorph,
  splitUniform: gradientUniforms.uSplit
});
scene.add(attackEffectLayer.group);

tradeFlowLayer = createTradeFlowLayer({
  globeLonOffset: GLOBE_LON_OFFSET,
  lineGradientTexture: attackLineLut.texture,
  flowGradientTexture: attackFlowLut.texture,
  morphUniform: gradientUniforms.uMorph,
  splitUniform: gradientUniforms.uSplit,
  settings: attackSettings
});
scene.add(tradeFlowLayer.group);

function postTradeBridgeMessage(type, payload = {}) {
  if (window.parent === window) return;
  window.parent.postMessage(
    { channel: 'trade-globe', type, ...payload },
    window.location.origin
  );
}

window.addEventListener('message', (event) => {
  if (event.source !== window.parent || event.origin !== window.location.origin) return;
  const message = event.data;
  if (!message || message.channel !== 'trade-globe') return;

  if (message.type === 'routes') {
    tradeFlowLayer.setRoutes(Array.isArray(message.routes) ? message.routes : []);
    tradeFlowLayer.setFocusedCountry(
      message.focusedCountry || null,
      message.focusedCoordinate || null
    );
    if (message.focus) focusTradeCountry(message.focus);
  } else if (message.type === 'focus-country') {
    focusTradeCountry(message.country);
  } else if (message.type === 'set-hover') {
    tradeFlowLayer.setHoveredRoute(message.routeId || null);
  }
});

postTradeBridgeMessage('ready');

function updateTradeRouteHover(event) {
  if (!tradeFlowLayer) return;
  const now = performance.now();
  if (now - lastTradeHoverMessageAt < 28) return;
  lastTradeHoverMessageAt = now;

  const rect = renderer.domElement.getBoundingClientRect();
  const routeId = tradeFlowLayer.pickRoute(
    event.clientX,
    event.clientY,
    camera,
    rect,
    gradientUniforms.uMorph.value
  );
  if (routeId !== hoveredTradeRouteId) {
    hoveredTradeRouteId = routeId;
    tradeFlowLayer.setHoveredRoute(routeId);
  }
  postTradeBridgeMessage('route-hover', {
    routeId,
    x: event.clientX - rect.left,
    y: event.clientY - rect.top
  });
}

function clearTradeRouteHover() {
  hoveredTradeRouteId = null;
  tradeFlowLayer?.setHoveredRoute(null);
  postTradeBridgeMessage('route-hover', { routeId: null });
}

renderer.domElement.addEventListener('pointermove', updateTradeRouteHover);
renderer.domElement.addEventListener('pointerleave', clearTradeRouteHover);
renderer.domElement.addEventListener('pointercancel', clearTradeRouteHover);
renderer.domElement.addEventListener('click', (event) => {
  const rect = renderer.domElement.getBoundingClientRect();
  const routeId = tradeFlowLayer?.pickRoute(
    event.clientX,
    event.clientY,
    camera,
    rect,
    gradientUniforms.uMorph.value
  ) || null;
  postTradeBridgeMessage('route-select', {
    routeId,
    x: event.clientX - rect.left,
    y: event.clientY - rect.top
  });
});

attackReflectionLayer = createAttackLayer({
  globeLonOffset: GLOBE_LON_OFFSET,
  lineWidth: attackSettings.lineWidth,
  curveSettings: attackSettings,
  lineBloomLayer: ATTACK_REFLECTION_LINE_BLOOM_LAYER,
  shieldBloomLayer: ATTACK_REFLECTION_SHIELD_BLOOM_LAYER,
  sourceRippleBloomLayer: ATTACK_REFLECTION_SOURCE_BLOOM_LAYER,
  sourceCylinderBloomLayer: ATTACK_REFLECTION_CYLINDER_BLOOM_LAYER,
  lineGradientTexture: attackLineLut.texture,
  flowGradientTexture: attackFlowLut.texture,
  morphUniform: gradientUniforms.uMorph,
  splitUniform: gradientUniforms.uSplit,
  mirrorUniforms: {
    spherical: attackReflectionUniforms.uAttackReflectionSphericalMix,
    planar: attackReflectionUniforms.uAttackReflectionPlanarMix,
    planeHeight: attackReflectionUniforms.uAttackReflectionMirrorPlaneHeight
  }
});
attackReflectionLayer.group.name = 'attack-reflection-mirror-layer';
// All mirroring is performed in the vertex shader. Keeping the reflection
// layer transform at identity prevents a second Z flip/offset for any object.
attackReflectionLayer.group.position.set(0, 0, 0);
attackReflectionLayer.group.scale.set(1, 1, 1);
attackReflectionLayer.group.traverse((object) => {
  object.layers.disable(0);
  if (object.material) {
    const materials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    materials.forEach((material) => {
      material.side = THREE.DoubleSide;
    });
  }
});
scene.add(attackReflectionLayer.group);
applyAttackSettings();

flightLayer = createFlightLayer({
  globeLonOffset: GLOBE_LON_OFFSET,
  morphUniform: gradientUniforms.uMorph,
  bloomLayer: FLIGHT_BLOOM_LAYER
});
scene.add(flightLayer.group);
applyFlightSettings();

submarineCableLayer = createSubmarineCableLayer({
  globeLonOffset: GLOBE_LON_OFFSET,
  morphUniform: gradientUniforms.uMorph
});
scene.add(submarineCableLayer.group);
applySubmarineCableSettings();
void submarineCableLayer.load().then(() => {
  applySubmarineCableSettings();
});

earthquakeLayer = createEarthquakeLayer({
  globeLonOffset: GLOBE_LON_OFFSET,
  morphUniform: gradientUniforms.uMorph
});
scene.add(earthquakeLayer.group);
applyEarthquakeSettings();
void loadEarthquakeData();

typhoonLayer = createTyphoonLayer({
  globeLonOffset: GLOBE_LON_OFFSET,
  morphUniform: gradientUniforms.uMorph
});
scene.add(typhoonLayer.group);
applyTyphoonSettings();
void loadTyphoonData();
// 聚焦系统默认就是「只看莫兰蒂」，所以这份数据跟全量快照并行拉（小文件，几百 ms）
void loadTyphoonFocusData().catch(() => {});

// 风场 / 洋流：预积分流线的贴地细带，跟着 uMorph 一起球/平面形变
flowLayer = createFlowLayer({
  globeLonOffset: GLOBE_LON_OFFSET,
  seamLon: FLAT_SEAM_LON,
  morphUniform: gradientUniforms.uMorph,
  splitUniform: gradientUniforms.uSplit,
  lightingUniforms: countryLightingUniforms
});
scene.add(flowLayer.group);
applyFlowSettings();
void loadFlowData();

// 全球电厂：一个 Points 图层，筛选全走 uniform
powerPlantLayer = createPowerPlantLayer({
  globeLonOffset: GLOBE_LON_OFFSET,
  seamLon: FLAT_SEAM_LON,
  morphUniform: gradientUniforms.uMorph,
  splitUniform: gradientUniforms.uSplit,
  lightingUniforms: countryLightingUniforms
});
scene.add(powerPlantLayer.group);
renderPowerFuelGrid();
applyPowerPlantSettings();
void loadPowerPlantData();

// 夜间灯光：动效第 5 类，贴地一层，只在夜半球叠加
nightLightsEffect = createNightLightsEffect({
  globeLonOffset: GLOBE_LON_OFFSET,
  seamLon: FLAT_SEAM_LON,
  morphUniform: gradientUniforms.uMorph,
  splitUniform: gradientUniforms.uSplit,
  lightingUniforms: countryLightingUniforms
});
scene.add(nightLightsEffect.group);
nightLightsEffect.load();
applyNightLightsSettings();

function updateFlightAirportHover(event) {
  if (!flightLayer) return;
  if (!layerMasterStates.flight || !flightSettings.visible) {
    flightLayer.setHoveredAirport(null);
    return;
  }
  const rect = renderer.domElement.getBoundingClientRect();
  const airportCode = flightLayer.pickAirport(
    event.clientX,
    event.clientY,
    camera,
    rect,
    gradientUniforms.uMorph.value
  );
  flightLayer.setHoveredAirport(airportCode);
}

renderer.domElement.addEventListener('pointermove', updateFlightAirportHover);
renderer.domElement.addEventListener('pointerleave', () => {
  flightLayer?.setHoveredAirport(null);
});
renderer.domElement.addEventListener('pointercancel', () => {
  flightLayer?.setHoveredAirport(null);
});

// 悬浮聚焦：鼠标停在某个登陆站或某条光缆上时，只留它和相关光缆，其余压暗。
// 拾取要在 1.7 万段上走一遍（1~3ms），所以按时间节流；这里不用 requestAnimationFrame
// （后台标签页/无头环境里 rAF 可能被饿死，表现为悬浮一直不生效）。
let lastCableHoverPickAt = 0;
// 验收探针用：记录悬浮事件与拾取次数，判断「事件没到」还是「拾取没命中」。
const cableHoverStats = { events: 0, picks: 0, targets: 0, cleared: 0 };

function hoverCableAt(clientX, clientY) {
  if (!submarineCableLayer) return null;
  cableHoverStats.picks += 1;
  const active =
    layerMasterStates.cables !== false &&
    submarineCableSettings.visible &&
    submarineCableSettings.hoverFocus;
  if (!active) {
    submarineCableLayer.setFocus(null);
    renderer.domElement.style.cursor = '';
    return null;
  }
  const rect = renderer.domElement.getBoundingClientRect();
  const target = submarineCableLayer.pick(
    clientX,
    clientY,
    camera,
    rect,
    gradientUniforms.uMorph.value
  );
  if (target) cableHoverStats.targets += 1;
  submarineCableLayer.setFocus(target);
  renderer.domElement.style.cursor = target ? 'pointer' : '';
  return target;
}

function updateSubmarineCableHover(event) {
  if (!submarineCableLayer) return;
  cableHoverStats.events += 1;
  const now = performance.now();
  if (now - lastCableHoverPickAt < 22) return;
  lastCableHoverPickAt = now;
  hoverCableAt(event.clientX, event.clientY);
}

function clearSubmarineCableHover() {
  cableHoverStats.cleared += 1;
  lastCableHoverPickAt = 0;
  submarineCableLayer?.setFocus(null);
  renderer.domElement.style.cursor = '';
}

renderer.domElement.addEventListener('pointermove', updateSubmarineCableHover);
renderer.domElement.addEventListener('pointerleave', clearSubmarineCableHover);
renderer.domElement.addEventListener('pointercancel', clearSubmarineCableHover);

const flatOceanBase = createFlatOceanBase();
flatOceanBase.visible = false;
scene.add(flatOceanBase);

const flatGridPlane = createFlatGridPlane();
scene.add(flatGridPlane);
applyFlatGridSettings();
applyFlatOceanSettings();

const countryCameraDirection = new THREE.Vector3();
const countryLabelDirection = new THREE.Vector3();

// 开场就落到「默认视角」：有保存过就用保存的（连当时是否暂停自转一起恢复），没有就用内置视角。
applySavedDefaultView({ restoreRotation: true });
updateRotateSensitivity();
selectMaxLevel(selectedMaxLevel);
applyLightSettings();
syncAttackReflectionSettings();
applyCountrySettings();
applyHaloSettings();
renderHaloEditor();
syncImageHaloPanel();
syncScanPanel();
syncOrbitPanel();
syncSurfacePointsPanel();
syncCountryFillPanel();
syncAttackPanel();

if (location.protocol === 'file:') {
  transportHint.textContent = '当前通过 file:// 打开。动态瓦片需要本地服务器代理，请运行 start.cmd 后访问 http://127.0.0.1:4173。';
}

levelButtons.forEach((button) => {
  button.addEventListener('click', () => {
    selectMaxLevel(Number(button.dataset.level));
  });
});

function syncTextureSourceUI() {
  const useGlobalTexture = useGlobalTextureInput?.checked ?? true;
  if (keyInput) keyInput.disabled = useGlobalTexture;
  if (labelButton) labelButton.disabled = useGlobalTexture;
  for (const button of levelButtons) button.disabled = useGlobalTexture;
}

useGlobalTextureInput?.addEventListener('change', syncTextureSourceUI);
syncTextureSourceUI();

startButton.addEventListener('click', async () => {
  if (building) return;

  const useGlobalTexture = useGlobalTextureInput?.checked ?? true;
  const tk = keyInput.value.trim();

  if (!useGlobalTexture && !tk) {
    showError('请先填写天地图 Key，或勾选“使用全球贴图”。');
    return;
  }

  if (tk) {
    currentKey = tk;
    saveKey(tk);
  }

  await startGlobe(selectedMaxLevel, tk);
});

resetViewButton.addEventListener('click', () => {
  if (mapMode === 'flat') {
    controls.target.copy(mapFlatCameraTarget);
    camera.position.copy(mapFlatCameraPosition);
    controls.update();
  } else {
    // 有保存过的默认视角就回那里，否则回内置视角（与以前行为一致）。
    applySavedDefaultView();
  }
});

saveDefaultViewButton?.addEventListener('click', () => {
  if (mapMode === 'flat') {
    flashDefaultViewButton('请先回到球体');
    return;
  }
  saveCurrentViewAsDefault();
  flashDefaultViewButton('已保存为默认');
});

// 双击恢复系统内置视角（保存过的默认视角会被清掉）。
saveDefaultViewButton?.addEventListener('dblclick', () => {
  clearSavedDefaultView();
  flashDefaultViewButton('已恢复内置');
});

mapModeButton.addEventListener('click', () => {
  setMapMode(mapMode === 'globe' ? 'flat' : 'globe');
});
toggleRotateButton.addEventListener('click', () => {
  controls.autoRotate = !controls.autoRotate;
  toggleRotateButton.textContent = controls.autoRotate ? '暂停旋转' : '开始旋转';
});

colorPanelButton.addEventListener('click', () => {
  toggleSidePanel(colorPanel, colorPanelButton);
});
lightPanelButton.addEventListener('click', () => {
  toggleSidePanel(lightPanel, lightPanelButton);
});
countryPanelButton.addEventListener('click', () => {
  toggleSidePanel(countryPanel, countryPanelButton);
});
haloPanelButton.addEventListener('click', () => {
  toggleSidePanel(haloPanel, haloPanelButton);
});
cloudPanelButton.addEventListener('click', () => {
  toggleSidePanel(cloudPanel, cloudPanelButton);
});

templatePanelButton.addEventListener('click', () => {
  toggleSidePanel(templatePanel, templatePanelButton);
});

templateSaveButton.addEventListener('click', saveCurrentEarthStyleTemplate);
templateUpdateButton.addEventListener('click', updateActiveEarthStyleTemplate);
templateCloudSyncButton.addEventListener('click', () => {
  if (!syncCurrentCloudSettingsToAllTemplates()) return;
  renderTemplateList();
  setTemplateStatus(
    `已将当前云层参数同步到 ${earthTemplates.length} 个效果模板。`
  );
});

if (templateCountryFillSyncButton) {
  templateCountryFillSyncButton.addEventListener('click', () => {
    const count = syncCurrentCountryFillToAllTemplates();
    if (!count) return;
    renderTemplateList();
    const settings = countryFillSettings;
    setTemplateStatus(
      `已将当前国家着色（${settings.color} · ${Math.round(settings.minOpacity * 100)}%–${Math.round(settings.maxOpacity * 100)}% · 速度 ${settings.speed.toFixed(2)}×）同步到 ${count} 个效果模板。`
    );
  });
}

templateNameInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    saveCurrentEarthStyleTemplate();
  }
});

templateClearAllButton.addEventListener('click', () => {
  // 清空也走两段式确认：第一次点按钮自己改文案，再点一次才真的清空
  requestTemplateConfirm({
    element: templateClearAllButton,
    actionId: 'clear-all-templates',
    confirmText: '再点一次清空全部模板',
    confirmTitle: '再点一次即清空所有效果模板，此操作无法撤销',
    restoreText: '清空全部模板',
    restoreTitle: '',
    onConfirm: clearAllEarthStyleTemplates
  });
});

addHaloLayerButton.addEventListener('click', () => {
  if (haloSettings.length >= MAX_HALO_LAYERS) return;
  const base = haloSettings[haloSettings.length - 1] || DEFAULT_HALO_LAYER;
  haloSettings.push(createHaloLayer(haloSettings.length, base));
  applyHaloSettings();
  saveHaloSettings();
  renderHaloEditor();
});

haloResetButton.addEventListener('click', () => {
  haloSettings = createDefaultHaloLayers();
  applyHaloSettings();
  saveHaloSettings();
  renderHaloEditor();
});

imageHaloVisibleInput.addEventListener('change', () => {
  imageHaloSettings.visible = imageHaloVisibleInput.checked;
  applyImageHaloSettings();
  saveImageHaloSettings();
});

imageHaloOpacityInput.addEventListener('input', () => {
  imageHaloSettings.opacity = clamp01(Number(imageHaloOpacityInput.value));
  imageHaloOpacityValue.textContent =
    `${Math.round(imageHaloSettings.opacity * 100)}%`;
  applyImageHaloSettings();
  saveImageHaloSettings();
});

imageHaloScaleInput.addEventListener('input', () => {
  imageHaloSettings.scale = clampLightValue(
    Number(imageHaloScaleInput.value),
    0.5,
    2.5
  );
  imageHaloScaleValue.textContent =
    `${Math.round(imageHaloSettings.scale * 100)}%`;
  applyImageHaloSettings();
  saveImageHaloSettings();
});

imageHaloAddStopButton.addEventListener('click', () => {
  addGradientStop('haloImage');
});

imageHaloDeleteStopButton.addEventListener('click', () => {
  removeSelectedStop('haloImage');
});

imageHaloGradientBar.addEventListener('dblclick', (event) => {
  addStopAtPointer(event, 'haloImage', imageHaloGradientBar);
});

imageHaloSelectedColor.addEventListener('input', () => {
  updateSelectedStopColor('haloImage', imageHaloSelectedColor.value);
});

imageHaloSelectedPosition.addEventListener('input', () => {
  updateSelectedStopPosition(
    'haloImage',
    Number(imageHaloSelectedPosition.value)
  );
});

imageHaloGradientZoomButton.addEventListener('click', () => {
  openGradientZoom('haloImage');
});
attackLineGradientBar.addEventListener('dblclick', (event) => {
  addStopAtPointer(event, 'attackLine', attackLineGradientBar);
});
addAttackLineStopButton.addEventListener('click', () => {
  addGradientStop('attackLine');
});
attackLineDeleteStopButton.addEventListener('click', () => {
  removeSelectedStop('attackLine');
});
attackLineSelectedColor.addEventListener('input', () => {
  updateSelectedStopColor('attackLine', attackLineSelectedColor.value);
});
attackLineSelectedPosition.addEventListener('input', () => {
  updateSelectedStopPosition(
    'attackLine',
    Number(attackLineSelectedPosition.value)
  );
});
attackLineGradientZoomButton.addEventListener('click', () => {
  openGradientZoom('attackLine');
});

attackFlowGradientBar.addEventListener('dblclick', (event) => {
  addStopAtPointer(event, 'attackFlow', attackFlowGradientBar);
});
addAttackFlowStopButton.addEventListener('click', () => {
  addGradientStop('attackFlow');
});
attackFlowDeleteStopButton.addEventListener('click', () => {
  removeSelectedStop('attackFlow');
});
attackFlowSelectedColor.addEventListener('input', () => {
  updateSelectedStopColor('attackFlow', attackFlowSelectedColor.value);
});
attackFlowSelectedPosition.addEventListener('input', () => {
  updateSelectedStopPosition(
    'attackFlow',
    Number(attackFlowSelectedPosition.value)
  );
});
attackFlowGradientZoomButton.addEventListener('click', () => {
  openGradientZoom('attackFlow');
});
layersPanelCloseButton.addEventListener('click', closeLayersMenu);
layersCategoryButtons.forEach((button) => {
  button.addEventListener('click', () => {
    const category = button.dataset.layerCategory;
    const willClose =
      button.classList.contains('active') &&
      !layersPanel.classList.contains('hidden');

    setLayersCategory(category);
    if (willClose) {
      closeLayersMenu();
    } else {
      openLayersMenu();
    }
  });
});
Object.entries(layerMasterSwitches).forEach(([category, button]) => {
  button.addEventListener('click', () => {
    // 缺省（没存过）视为开启，所以「当前不是 false」就是要关掉
    layerMasterStates[category] = layerMasterStates[category] === false;
    saveLayerMasterStates();
    syncLayerMasterPanel();
    applyLayerMasterVisibility(category);
    // 关掉光缆总开关时清掉悬浮聚焦，免得再打开时整屏还压着暗。
    if (category === 'cables' && !layerMasterStates.cables) {
      submarineCableLayer?.setFocus(null);
      renderer.domElement.style.cursor = '';
    }
  });
});
syncLayerMasterPanel();
for (const category of LAYER_MASTER_CATEGORIES) {
  if (!layerMasterStates[category]) {
    applyLayerMasterVisibility(category);
  }
}

effectsPanelButton.addEventListener('click', () => {
  toggleSidePanel(effectsPanel, effectsPanelButton);
});
effectsPanelCloseButton.addEventListener('click', closeEffectsMenu);
effectsCategoryButtons.forEach((button) => {
  button.addEventListener('click', () => {
    setEffectsCategory(button.dataset.effectCategory);
  });
});

attackVisibleInput.addEventListener('change', () => {
  attackSettings.visible = attackVisibleInput.checked;
  applyAttackSettings();
  saveAttackSettings();
});

attackGlowInput.addEventListener('input', () => {
  attackSettings.lineGlow = clampLightValue(
    Number(attackGlowInput.value),
    0,
    3
  );
  attackGlowValue.textContent = attackSettings.lineGlow.toFixed(2);
  attackFlowStyleInput.value = String(attackSettings.flowStyle);
  saveAttackSettings();
});
attackGlowInput.addEventListener('change', saveAttackSettings);

attackShieldGlowInput.addEventListener('input', () => {
  attackSettings.shieldGlow = clampLightValue(
    Number(attackShieldGlowInput.value),
    0,
    3
  );
  attackShieldGlowValue.textContent = attackSettings.shieldGlow.toFixed(2);
  saveAttackSettings();
});
attackShieldGlowInput.addEventListener('change', saveAttackSettings);

attackFlowStyleInput.addEventListener('change', () => {
  attackSettings.flowStyle = Math.round(
    clampLightValue(Number(attackFlowStyleInput.value), 0, 3)
  );
  applyAttackSettings();
  saveAttackSettings();
});

attackOpacityInput.addEventListener('input', () => {
  attackSettings.lineOpacity = clamp01(Number(attackOpacityInput.value));
  attackOpacityValue.textContent =
    `${Math.round(attackSettings.lineOpacity * 100)}%`;
  applyAttackSettings();
});
attackOpacityInput.addEventListener('change', saveAttackSettings);

attackFlowOpacityInput.addEventListener('input', () => {
  attackSettings.flowOpacity = clamp01(Number(attackFlowOpacityInput.value));
  attackFlowOpacityValue.textContent =
    `${Math.round(attackSettings.flowOpacity * 100)}%`;
  applyAttackSettings();
});
attackFlowOpacityInput.addEventListener('change', saveAttackSettings);

attackSourceRippleInnerColorInput.addEventListener('input', () => {
  attackSettings.sourceRippleInnerColor = attackSourceRippleInnerColorInput.value;
  applyAttackSettings();
});
attackSourceRippleInnerColorInput.addEventListener('change', saveAttackSettings);

attackSourceRippleOuterColorInput.addEventListener('input', () => {
  attackSettings.sourceRippleOuterColor = attackSourceRippleOuterColorInput.value;
  applyAttackSettings();
});
attackSourceRippleOuterColorInput.addEventListener('change', saveAttackSettings);

attackSourceRippleOpacityInput.addEventListener('input', () => {
  attackSettings.sourceRippleOpacity = clamp01(
    Number(attackSourceRippleOpacityInput.value)
  );
  attackSourceRippleOpacityValue.textContent =
    `${Math.round(attackSettings.sourceRippleOpacity * 100)}%`;
  applyAttackSettings();
});
attackSourceRippleOpacityInput.addEventListener('change', saveAttackSettings);
attackSourceRippleScaleInput.addEventListener('input', () => {
  attackSettings.sourceRippleScale = clampLightValue(
    Number(attackSourceRippleScaleInput.value),
    0.25,
    3
  );
  attackSourceRippleScaleValue.textContent =
    `${attackSettings.sourceRippleScale.toFixed(2)}×`;
  applyAttackSettings();
});
attackSourceRippleScaleInput.addEventListener('change', saveAttackSettings);

attackCylinderVisibleInput.addEventListener('change', () => {
  attackSettings.attackCylinderVisible = attackCylinderVisibleInput.checked;
  applyAttackSettings();
  saveAttackSettings();
});

attackCylinderBottomColorInput.addEventListener('input', () => {
  attackSettings.attackCylinderBottomColor =
    attackCylinderBottomColorInput.value;
  applyAttackSettings();
});
attackCylinderBottomColorInput.addEventListener('change', saveAttackSettings);

attackCylinderTopColorInput.addEventListener('input', () => {
  attackSettings.attackCylinderTopColor =
    attackCylinderTopColorInput.value;
  applyAttackSettings();
});
attackCylinderTopColorInput.addEventListener('change', saveAttackSettings);

ATTACK_CYLINDER_CONTROLS.forEach(
  ([input, valueLabel, key, min, max, format]) => {
    input.addEventListener('input', () => {
      attackSettings[key] = clampLightValue(Number(input.value), min, max);
      valueLabel.textContent = format === 'percent'
        ? `${Math.round(attackSettings[key] * 100)}%`
        : format === 'decimal4'
          ? attackSettings[key].toFixed(4)
          : format === 'decimal2'
            ? attackSettings[key].toFixed(2)
            : `${attackSettings[key].toFixed(2)}×`;
      applyAttackSettings();
    });
    input.addEventListener('change', saveAttackSettings);
  }
);

attackSpeedInput.addEventListener('input', () => {
  attackSettings.speed = clampLightValue(Number(attackSpeedInput.value), 0.05, 2);
  attackSpeedValue.textContent = `${attackSettings.speed.toFixed(2)}×`;
  saveAttackSettings();
});

attackLineWidthInput.addEventListener('input', () => {
  attackSettings.lineWidth = clampLightValue(
    Number(attackLineWidthInput.value),
    0.0006,
    0.008
  );
  attackLineWidthValue.textContent = attackSettings.lineWidth.toFixed(4);
  applyAttackSettings();
});
attackLineWidthInput.addEventListener('change', saveAttackSettings);

[
  [attackNearArcHeightInput, attackNearArcHeightValue, 'nearArcHeight', 0.02, 0.35, 'height'],
  [attackNearTakeoffInput, attackNearTakeoffValue, 'nearTakeoffAngle', 0, 80, 'angle'],
  [attackNearLandingInput, attackNearLandingValue, 'nearLandingAngle', 0, 80, 'angle'],
  [attackFarArcHeightInput, attackFarArcHeightValue, 'farArcHeight', 0.02, 0.35, 'height'],
  [attackFarTakeoffInput, attackFarTakeoffValue, 'farTakeoffAngle', 0, 80, 'angle'],
  [attackFarLandingInput, attackFarLandingValue, 'farLandingAngle', 0, 80, 'angle']
].forEach(([input, valueElement, key, min, max, type]) => {
  input.addEventListener('input', () => {
    attackSettings[key] = clampLightValue(Number(input.value), min, max);
    valueElement.textContent = type === 'angle'
      ? `${Math.round(attackSettings[key])}°`
      : attackSettings[key].toFixed(3);
    applyAttackSettings();
  });
  input.addEventListener('change', saveAttackSettings);
});

attackShieldVisibleInput.addEventListener('change', () => {
  attackSettings.shieldVisible = attackShieldVisibleInput.checked;
  saveAttackSettings();
});

attackShieldRippleVisibleInput.addEventListener('change', () => {
  attackSettings.shieldRippleVisible = attackShieldRippleVisibleInput.checked;
  applyAttackSettings();
  saveAttackSettings();
});

attackShieldRippleInnerColorInput.addEventListener('input', () => {
  attackSettings.shieldRippleInnerColor =
    attackShieldRippleInnerColorInput.value;
  applyAttackSettings();
});
attackShieldRippleInnerColorInput.addEventListener('change', saveAttackSettings);

attackShieldRippleOuterColorInput.addEventListener('input', () => {
  attackSettings.shieldRippleOuterColor =
    attackShieldRippleOuterColorInput.value;
  applyAttackSettings();
});
attackShieldRippleOuterColorInput.addEventListener('change', saveAttackSettings);

ATTACK_SHIELD_RIPPLE_CONTROLS.forEach(
  ([input, valueLabel, key, min, max, format]) => {
    input.addEventListener('input', () => {
      const numeric = clampLightValue(Number(input.value), min, max);
      attackSettings[key] = format === 'integer'
        ? Math.round(numeric)
        : numeric;
      valueLabel.textContent = format === 'percent'
        ? `${Math.round(attackSettings[key] * 100)}%`
        : format === 'integer'
          ? String(attackSettings[key])
          : format === 'decimal'
            ? attackSettings[key].toFixed(3)
            : `${attackSettings[key].toFixed(2)}×`;
      applyAttackSettings();
    });
    input.addEventListener('change', saveAttackSettings);
  }
);

attackShieldGradientBar.addEventListener('dblclick', (event) => {
  addStopAtPointer(event, 'shield', attackShieldGradientBar);
});
addAttackShieldStopButton.addEventListener('click', () => {
  addGradientStop('shield');
});
attackShieldDeleteStopButton.addEventListener('click', () => {
  removeSelectedStop('shield');
});
attackShieldSelectedColor.addEventListener('input', () => {
  updateSelectedStopColor('shield', attackShieldSelectedColor.value);
});
attackShieldSelectedPosition.addEventListener('input', () => {
  updateSelectedStopPosition(
    'shield',
    Number(attackShieldSelectedPosition.value)
  );
});
attackShieldGradientZoomButton.addEventListener('click', () => {
  openGradientZoom('shield');
});

attackShieldOpacityInput.addEventListener('input', () => {
  attackSettings.shieldOpacity = clamp01(Number(attackShieldOpacityInput.value));
  attackShieldOpacityValue.textContent =
    `${Math.round(attackSettings.shieldOpacity * 100)}%`;
  saveAttackSettings();
});

ATTACK_SHIELD_COMPONENT_CONTROLS.forEach(
  ([input, valueLabel, key, min, max, format]) => {
    input.addEventListener('input', () => {
      attackSettings[key] = clampLightValue(Number(input.value), min, max);
      valueLabel.textContent = format === 'percent'
        ? `${Math.round(attackSettings[key] * 100)}%`
        : `${attackSettings[key].toFixed(2)}×`;
      saveAttackSettings();
    });
    input.addEventListener('change', saveAttackSettings);
  }
);

flightVisibleInput.addEventListener('change', () => {
  flightSettings.visible = flightVisibleInput.checked;
  applyFlightSettings();
  saveFlightSettings();
  if (flightSettings.visible) {
    void loadFlightDay(flightSettings.dateId);
  }
});

flightDateSelect.addEventListener('change', () => {
  const dateId = flightDateSelect.value;
  if (!dateId) return;
  flightSettings.dateId = dateId;
  flightSettings.timeSeconds = FLIGHT_DEFAULT_TIME_SECONDS;
  saveFlightSettings();
  if (flightSettings.visible) {
    void loadFlightDay(dateId);
  } else {
    updateFlightStatus();
  }
});

flightAirportsVisibleInput.addEventListener('change', () => {
  flightSettings.airportsVisible = flightAirportsVisibleInput.checked;
  applyFlightSettings();
  saveFlightSettings();
});

flightAirportColorInput.addEventListener('input', () => {
  flightSettings.airportColor = flightAirportColorInput.value;
  applyFlightSettings();
});

flightAirportColorInput.addEventListener('change', saveFlightSettings);

flightAirportSizeInput.addEventListener('input', () => {
  flightSettings.airportSize = clampLightValue(
    Number(flightAirportSizeInput.value),
    0.8,
    10
  );
  flightAirportSizeValue.textContent =
    `${flightSettings.airportSize.toFixed(2)} px`;
  applyFlightSettings();
});

flightAirportSizeInput.addEventListener('change', saveFlightSettings);

flightAirportOpacityInput.addEventListener('input', () => {
  flightSettings.airportOpacity = clamp01(
    Number(flightAirportOpacityInput.value)
  );
  flightAirportOpacityValue.textContent =
    `${Math.round(flightSettings.airportOpacity * 100)}%`;
  flightAirportPillarVisibleInput.checked = flightSettings.airportPillarVisible;
  flightAirportPillarHeightInput.value = String(flightSettings.airportPillarHeight);
  flightAirportPillarHeightValue.textContent =
    flightSettings.airportPillarHeight.toFixed(3);
  flightAirportPillarWidthInput.value = String(flightSettings.airportPillarWidth);
  flightAirportPillarWidthValue.textContent =
    flightSettings.airportPillarWidth.toFixed(4);
  flightAirportPillarOpacityInput.value = String(flightSettings.airportPillarOpacity);
  flightAirportPillarOpacityValue.textContent =
    `${Math.round(flightSettings.airportPillarOpacity * 100)}%`;
  flightAirportPillarSoftnessInput.value = String(flightSettings.airportPillarSoftness);
  flightAirportPillarSoftnessValue.textContent =
    flightSettings.airportPillarSoftness.toFixed(2);
  applyFlightSettings();
});

flightAirportOpacityInput.addEventListener('change', saveFlightSettings);

flightAirportPillarVisibleInput.addEventListener('change', () => {
  flightSettings.airportPillarVisible = flightAirportPillarVisibleInput.checked;
  applyFlightSettings();
  saveFlightSettings();
});

[
  [flightAirportPillarHeightInput, flightAirportPillarHeightValue, 'airportPillarHeight',
    0.002, 0.4, (value) => value.toFixed(3)],
  [flightAirportPillarWidthInput, flightAirportPillarWidthValue, 'airportPillarWidth',
    0.0005, 0.08, (value) => value.toFixed(4)],
  [flightAirportPillarOpacityInput, flightAirportPillarOpacityValue, 'airportPillarOpacity',
    0, 1, (value) => `${Math.round(value * 100)}%`],
  [flightAirportPillarSoftnessInput, flightAirportPillarSoftnessValue, 'airportPillarSoftness',
    0.15, 6, (value) => value.toFixed(2)]
].forEach(([input, valueLabel, key, min, max, format]) => {
  input.addEventListener('input', () => {
    flightSettings[key] = clampLightValue(Number(input.value), min, max);
    valueLabel.textContent = format(flightSettings[key]);
    applyFlightSettings();
  });
  input.addEventListener('change', saveFlightSettings);
});

flightRoutesVisibleInput.addEventListener('change', () => {
  flightSettings.routesVisible = flightRoutesVisibleInput.checked;
  applyFlightSettings();
  saveFlightSettings();
});

flightRouteColorInput.addEventListener('input', () => {
  flightSettings.routeColor = flightRouteColorInput.value;
  applyFlightSettings();
});

flightRouteColorInput.addEventListener('change', saveFlightSettings);

flightRouteOpacityInput.addEventListener('input', () => {
  flightSettings.routeOpacity = clampLightValue(
    Number(flightRouteOpacityInput.value),
    0,
    0.5
  );
  flightRouteOpacityValue.textContent =
    `${Math.round(flightSettings.routeOpacity * 100)}%`;
  applyFlightSettings();
});

flightRouteOpacityInput.addEventListener('change', saveFlightSettings);

flightRouteWidthInput.addEventListener('input', () => {
  flightSettings.routeWidth = clampLightValue(
    Number(flightRouteWidthInput.value),
    0.00015,
    0.008
  );
  flightRouteWidthValue.textContent =
    flightSettings.routeWidth.toFixed(5);
  applyFlightSettings();
});

flightRouteWidthInput.addEventListener('change', saveFlightSettings);

flightActiveVisibleInput.addEventListener('change', () => {
  flightSettings.activeVisible = flightActiveVisibleInput.checked;
  applyFlightSettings();
  saveFlightSettings();
});

flightActiveColorInput.addEventListener('input', () => {
  flightSettings.activeColor = flightActiveColorInput.value;
  applyFlightSettings();
});

flightActiveColorInput.addEventListener('change', saveFlightSettings);

flightActiveOpacityInput.addEventListener('input', () => {
  flightSettings.activeOpacity = clamp01(
    Number(flightActiveOpacityInput.value)
  );
  flightActiveOpacityValue.textContent =
    `${Math.round(flightSettings.activeOpacity * 100)}%`;
  applyFlightSettings();
});

flightActiveOpacityInput.addEventListener('change', saveFlightSettings);

flightTrailMinutesInput.addEventListener('input', () => {
  flightSettings.trailMinutes = clampLightValue(
    Number(flightTrailMinutesInput.value),
    1,
    90
  );
  flightTrailMinutesValue.textContent =
    `${Math.round(flightSettings.trailMinutes)} 分钟`;
  applyFlightSettings();
});

flightTrailMinutesInput.addEventListener('change', saveFlightSettings);

flightActiveGlowInput.addEventListener('input', () => {
  flightSettings.activeGlow = clampLightValue(
    Number(flightActiveGlowInput.value),
    0,
    3
  );
  flightActiveGlowValue.textContent =
    flightSettings.activeGlow.toFixed(2);
  saveFlightSettings();
});

flightTimeInput.addEventListener('input', () => {
  flightSettings.timeSeconds = clampLightValue(
    Number(flightTimeInput.value),
    0,
    86400
  );
  flightSettings.playing = false;
  applyFlightSettings();
  saveFlightSettings();
});

flightPlayButton.addEventListener('click', () => {
  flightSettings.playing = !flightSettings.playing;
  applyFlightSettings();
  saveFlightSettings();
});

flightResetButton.addEventListener('click', () => {
  flightSettings.timeSeconds = FLIGHT_DEFAULT_TIME_SECONDS;
  flightSettings.playing = true;
  applyFlightSettings();
  saveFlightSettings();
});

flightSpeedInput.addEventListener('input', () => {
  flightSettings.speed = clampLightValue(
    Number(flightSpeedInput.value),
    30,
    3600
  );
  flightSpeedValue.textContent = `${Math.round(flightSettings.speed)}×`;
  saveFlightSettings();
});

worldPopulationHeatmapVisibleInput.addEventListener('change', () => {
  worldCityPopulationSettings.heatmapVisible =
    worldPopulationHeatmapVisibleInput.checked;
  applyWorldCityPopulationSettings();
  saveWorldCityPopulationSettings();
  if (worldCityPopulationSettings.heatmapVisible) {
    void loadGlobalPopulationHeatmap();
  }
});

worldPopulationHeatmapOpacityInput.addEventListener('input', () => {
  worldCityPopulationSettings.heatmapOpacity = clampLightValue(
    Number(worldPopulationHeatmapOpacityInput.value),
    0,
    1
  );
  worldPopulationHeatmapOpacityValue.textContent =
    `${Math.round(worldCityPopulationSettings.heatmapOpacity * 100)}%`;
  applyWorldCityPopulationSettings();
});

worldPopulationHeatmapOpacityInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

worldPopulationHeatmapIntensityInput.addEventListener('input', () => {
  worldCityPopulationSettings.heatmapIntensity = clampLightValue(
    Number(worldPopulationHeatmapIntensityInput.value),
    0.2,
    3
  );
  worldPopulationHeatmapIntensityValue.textContent =
    `${worldCityPopulationSettings.heatmapIntensity.toFixed(2)}×`;
  applyWorldCityPopulationSettings();
});

worldPopulationHeatmapIntensityInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

worldPopulationHeatmapGlowInput.addEventListener('input', () => {
  worldCityPopulationSettings.heatmapGlow = clampLightValue(
    Number(worldPopulationHeatmapGlowInput.value),
    0,
    3
  );
  worldPopulationHeatmapGlowValue.textContent =
    `${worldCityPopulationSettings.heatmapGlow.toFixed(2)}×`;
  applyWorldCityPopulationSettings();
  saveWorldCityPopulationSettings();
});

worldPopulationHeatmapGlowInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

worldPopulationPointsVisibleInput.addEventListener('change', () => {
  worldCityPopulationSettings.heatmapPointsVisible =
    worldPopulationPointsVisibleInput.checked;
  if (
    worldCityPopulationSettings.heatmapPointsVisible &&
    layerMasterStates.worldCities === false
  ) {
    layerMasterStates.worldCities = true;
    saveLayerMasterStates();
    syncLayerMasterPanel();
  }
  applyWorldCityPopulationSettings();
  saveWorldCityPopulationSettings();
});

worldPopulationPointsSizeInput.addEventListener('input', () => {
  worldCityPopulationSettings.heatmapPointSize = clampLightValue(
    Number(worldPopulationPointsSizeInput.value),
    0,
    4
  );
  worldPopulationPointsSizeValue.textContent =
    worldCityPopulationSettings.heatmapPointSize.toFixed(2);
  applyWorldCityPopulationSettings();
});

worldPopulationPointsSizeInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

worldPopulationPointsOpacityInput.addEventListener('input', () => {
  worldCityPopulationSettings.heatmapPointOpacity = clampLightValue(
    Number(worldPopulationPointsOpacityInput.value),
    0,
    1
  );
  worldPopulationPointsOpacityValue.textContent =
    `${Math.round(worldCityPopulationSettings.heatmapPointOpacity * 100)}%`;
  applyWorldCityPopulationSettings();
});

worldPopulationPointsOpacityInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

worldPopulationPointsGlowInput.addEventListener('input', () => {
  worldCityPopulationSettings.heatmapPointGlow = clampLightValue(
    Number(worldPopulationPointsGlowInput.value),
    0,
    3
  );
  worldPopulationPointsGlowValue.textContent =
    `${worldCityPopulationSettings.heatmapPointGlow.toFixed(2)}×`;
  applyWorldCityPopulationSettings();
});

worldPopulationPointsGlowInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

worldCityHotspotsVisibleInput.addEventListener('change', () => {
  worldCityPopulationSettings.markersVisible =
    worldCityHotspotsVisibleInput.checked;
  applyWorldCityPopulationSettings();
  saveWorldCityPopulationSettings();
});

worldCityHotspotsSizeInput.addEventListener('input', () => {
  worldCityPopulationSettings.markerSize = clampLightValue(
    Number(worldCityHotspotsSizeInput.value),
    0.5,
    8
  );
  worldCityHotspotsSizeValue.textContent =
    worldCityPopulationSettings.markerSize.toFixed(2);
  applyWorldCityPopulationSettings();
});

worldCityHotspotsSizeInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

worldCityHotspotsOpacityInput.addEventListener('input', () => {
  worldCityPopulationSettings.markerOpacity = clampLightValue(
    Number(worldCityHotspotsOpacityInput.value),
    0,
    1
  );
  worldCityHotspotsOpacityValue.textContent =
    `${Math.round(worldCityPopulationSettings.markerOpacity * 100)}%`;
  applyWorldCityPopulationSettings();
});

worldCityHotspotsOpacityInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

worldCityHotspotsColorInput.addEventListener('input', () => {
  worldCityPopulationSettings.markerColor =
    worldCityHotspotsColorInput.value;
  applyWorldCityPopulationSettings();
});

worldCityHotspotsColorInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

cloudVisibleInput.addEventListener('change', () => {
  cloudSettings.visible = cloudVisibleInput.checked;
  applyCloudSettings();
  saveCloudSettings();
});

cloudShowClumpIdsInput.addEventListener('change', async () => {
  cloudClumpIdsVisible = cloudShowClumpIdsInput.checked;
  cloudLayer?.setClumpLabelsVisible(cloudClumpIdsVisible);
  if (!cloudClumpIdsVisible || !cloudLayer || cloudLayer.hasClumpLabels()) {
    updateCloudStatus();
    return;
  }
  updateCloudStatus('动态云层：正在加载云团编号…');
  try {
    await cloudLayer.loadClumpLabels(
      CLOUD_CLUMP_LABELS_URL,
      Math.min(4, renderer.capabilities.getMaxAnisotropy())
    );
    updateCloudStatus('动态云层：云团编号已显示');
  } catch (error) {
    console.warn('云团编号纹理加载失败', error);
    cloudShowClumpIdsInput.checked = false;
    cloudClumpIdsVisible = false;
    cloudLayer.setClumpLabelsVisible(false);
    updateCloudStatus('动态云层：云团编号加载失败');
  }
});

satelliteVisibleInput.addEventListener('change', () => {
  communicationSatelliteSettings.visible = satelliteVisibleInput.checked;
  applyCommunicationSatelliteSettings();
  saveCommunicationSatelliteSettings();
});
satelliteOrbitPlanesInput.addEventListener('change', () => {
  communicationSatelliteSettings.showOrbitPlanes =
    satelliteOrbitPlanesInput.checked;
  applyCommunicationSatelliteSettings();
  saveCommunicationSatelliteSettings();
});
satelliteGroundLinksInput.addEventListener('change', () => {
  communicationSatelliteSettings.showGroundLinks =
    satelliteGroundLinksInput.checked;
  applyCommunicationSatelliteSettings();
  saveCommunicationSatelliteSettings();
});
satelliteStationTriangleInput.addEventListener('change', () => {
  communicationSatelliteSettings.showStationTriangle =
    satelliteStationTriangleInput.checked;
  applyCommunicationSatelliteSettings();
  saveCommunicationSatelliteSettings();
});
satelliteInterLinksInput.addEventListener('change', () => {
  communicationSatelliteSettings.showInterSatelliteLinks =
    satelliteInterLinksInput.checked;
  applyCommunicationSatelliteSettings();
  saveCommunicationSatelliteSettings();
});
satelliteStationSpriteInput.addEventListener('change', () => {
  communicationSatelliteSettings.showStationSprite =
    satelliteStationSpriteInput.checked;
  applyCommunicationSatelliteSettings();
  saveCommunicationSatelliteSettings();
});
satelliteStationPillarInput.addEventListener('change', () => {
  communicationSatelliteSettings.showStationPillar =
    satelliteStationPillarInput.checked;
  applyCommunicationSatelliteSettings();
  saveCommunicationSatelliteSettings();
});
satelliteUniformHeightInput.addEventListener('change', () => {
  communicationSatelliteSettings.uniformOrbitHeight =
    satelliteUniformHeightInput.checked;
  applyCommunicationSatelliteSettings();
  saveCommunicationSatelliteSettings();
});

[
  [satelliteOpacityInput, satelliteOpacityValue, 'opacity', 0, 1,
    (value) => `${Math.round(value * 100)}%`],
  [satelliteLineOpacityInput, satelliteLineOpacityValue, 'lineOpacity', 0, 1,
    (value) => `${Math.round(value * 100)}%`],
  [satellitePointSizeInput, satellitePointSizeValue, 'pointSize', 0.5, 10,
    (value) => value.toFixed(2)],
  [satelliteStationSizeInput, satelliteStationSizeValue, 'stationMarkerSize', 0.02, 0.6,
    (value) => value.toFixed(2)],
  [satelliteStationGlowInput, satelliteStationGlowValue, 'stationGlowGain', 0.2, 4,
    (value) => value.toFixed(2)],
  [satelliteStationAlphaBoostInput, satelliteStationAlphaBoostValue, 'stationAlphaBoost',
    0.1, 2, (value) => value.toFixed(2)],
  [satelliteStationSpeedInput, satelliteStationSpeedValue, 'stationAnimSpeed', 0.2, 3,
    (value) => `${value.toFixed(2)}×`],
  [satelliteMinElevationInput, satelliteMinElevationValue, 'minElevation', 0, 60,
    (value) => `${Math.round(value)}°`],
  [satelliteMaxGroundLinksInput, satelliteMaxGroundLinksValue, 'maxGroundLinks', 1, 6,
    (value) => `${Math.round(value)}`],
  [satelliteLinkCurveInput, satelliteLinkCurveValue, 'interLinkCurve', 0, 3,
    (value) => `${value.toFixed(2)}×`],
  [satelliteLinkRangeInput, satelliteLinkRangeValue, 'interLinkRange', 1000, 8000,
    (value) => `${Math.round(value)} km`],
  [satelliteTimeScaleInput, satelliteTimeScaleValue, 'timeScale', 0, 300,
    (value) => `${value.toFixed(1)}×`],
  [satelliteOrbitOpacityInput, satelliteOrbitOpacityValue, 'orbitPlaneOpacity', 0, 1,
    (value) => `${Math.round(value * 100)}%`],
  [satelliteTriangleOpacityInput, satelliteTriangleOpacityValue, 'stationTriangleOpacity',
    0, 0.8, (value) => `${Math.round(value * 100)}%`],
  [satellitePillarHeightInput, satellitePillarHeightValue, 'stationPillarHeight',
    0.005, 0.3, (value) => value.toFixed(3)],
  [satellitePillarWidthInput, satellitePillarWidthValue, 'stationPillarWidth',
    0.002, 0.05, (value) => value.toFixed(3)],
  [satellitePillarOpacityInput, satellitePillarOpacityValue, 'stationPillarOpacity',
    0, 1, (value) => `${Math.round(value * 100)}%`],
  [satellitePillarSoftnessInput, satellitePillarSoftnessValue, 'stationPillarSoftness',
    0, 3.5, (value) => value.toFixed(2)],
  [satelliteStationGradPosInput, satelliteStationGradPosValue, 'stationGradientPos',
    0.05, 0.95, (value) => value.toFixed(2)],
  [satellitePillarGradPosInput, satellitePillarGradPosValue, 'pillarGradientPos',
    0.05, 0.95, (value) => value.toFixed(2)]
].forEach(([input, valueLabel, key, min, max, format]) => {
  input.addEventListener('input', () => {
    communicationSatelliteSettings[key] = clampLightValue(
      Number(input.value),
      min,
      max
    );
    valueLabel.textContent = format(communicationSatelliteSettings[key]);
    applyCommunicationSatelliteSettings();
  });
  input.addEventListener('change', saveCommunicationSatelliteSettings);
});

[
  [satelliteColorInput, 'satelliteColor'],
  [satelliteOrbitColorInput, 'orbitColor'],
  [satelliteStationColorInput, 'stationColor'],
  [satelliteLineColorInput, 'lineColor'],
  [satelliteGroundLineColorInput, 'groundLineColor'],
  [satelliteStationGradLowInput, 'stationGradientLow'],
  [satelliteStationGradHighInput, 'stationGradientHigh'],
  [satellitePillarGradLowInput, 'pillarGradientLow'],
  [satellitePillarGradHighInput, 'pillarGradientHigh']
].forEach(([input, key]) => {
  input.addEventListener('input', () => {
    if (/^#[0-9a-f]{6}$/i.test(input.value)) {
      communicationSatelliteSettings[key] = input.value.toLowerCase();
      applyCommunicationSatelliteSettings();
    }
  });
  input.addEventListener('change', saveCommunicationSatelliteSettings);
});

const cloudRangeBindings = [
  [cloudOpacityInput, cloudOpacityValue, 'opacity', 0, 1,
    (value) => `${Math.round(value * 100)}%`],
  [cloudCoverageInput, cloudCoverageValue, 'coverage', 0, 0.8,
    (value) => `${Math.round(value * 100)}%`],
  [cloudSpeedInput, cloudSpeedValue, 'windSpeed', 0, 5,
    (value) => `${value.toFixed(2)}×`],
  [cloudDirectionInput, cloudDirectionValue, 'windDirection', 0, 360,
    (value) => `${Math.round(value)}°`],
  [cloudEvolutionInput, cloudEvolutionValue, 'evolutionSpeed', 0, 3,
    (value) => `${value.toFixed(2)}×`],
  [cloudSoftnessInput, cloudSoftnessValue, 'softness', 0.02, 1,
    (value) => `${Math.round(value * 100)}%`],
  [cloudHeightInput, cloudHeightValue, 'height', 0, 0.006,
    (value) => value.toFixed(4)],
  [cloudLightStrengthInput, cloudLightStrengthValue, 'lightStrength', 0, 1,
    (value) => `${Math.round(value * 100)}%`],
  [cloudNoiseScaleInput, cloudNoiseScaleValue, 'noiseScale', 2, 80,
    (value) => value.toFixed(0)],
  [cloudNoiseInfluenceInput, cloudNoiseInfluenceValue, 'noiseInfluence', 0, 0.5,
    (value) => `${Math.round(value * 100)}%`],
  [cloudNoiseSpeedInput, cloudNoiseSpeedValue, 'noiseSpeed', 0, 10,
    (value) => `${value.toFixed(2)}×`],
  [cloudFlatEdgeInput, cloudFlatEdgeValue, 'flatEdgeFadeWidth', 0.01, 0.3,
    (value) => `${Math.round(value * 100)}%`]
];

cloudScaleInput.addEventListener('input', () => {
  const percent = clampLightValue(Number(cloudScaleInput.value), 0, 100);
  cloudSettings.scale = percent / 100;
  cloudScaleValue.textContent = `${Math.round(percent)}%`;
  applyCloudSettings();
});
cloudScaleInput.addEventListener('change', saveCloudSettings);

for (const [input, output, key, min, max, format] of cloudRangeBindings) {
  input.addEventListener('input', () => {
    cloudSettings[key] = clampLightValue(Number(input.value), min, max);
    output.textContent = format(cloudSettings[key]);
    applyCloudSettings();
  });
  input.addEventListener('change', saveCloudSettings);
}

for (const [input, key] of [
  [cloudDayColorInput, 'dayColor'],
  [cloudNightColorInput, 'nightColor'],
  [cloudTerminatorColorInput, 'terminatorColor']
]) {
  input.addEventListener('input', () => {
    cloudSettings[key] = input.value;
    applyCloudSettings();
  });
  input.addEventListener('change', saveCloudSettings);
}

addWorldHeatmapStopButton.addEventListener('click', () => {
  addGradientStop('worldHeatmap');
});

worldHeatmapGradientBar.addEventListener('dblclick', (event) => {
  addStopAtPointer(event, 'worldHeatmap');
});

worldHeatmapSelectedColor.addEventListener('input', () => {
  updateSelectedStopColor('worldHeatmap', worldHeatmapSelectedColor.value);
});

worldHeatmapSelectedPosition.addEventListener('input', () => {
  updateSelectedStopPosition(
    'worldHeatmap',
    Number(worldHeatmapSelectedPosition.value)
  );
});

worldHeatmapDeleteStopButton.addEventListener('click', () => {
  removeSelectedStop('worldHeatmap');
});

worldHeatmapGradientZoomButton.addEventListener('click', () => {
  openGradientZoom('worldHeatmap');
});

worldHeatmapAlphaAddStopButton.addEventListener('click', () => {
  addWorldHeatmapAlphaStopAtLargestGap();
});

worldHeatmapAlphaBar.addEventListener('dblclick', (event) => {
  const rect = worldHeatmapAlphaBar.getBoundingClientRect();
  addWorldHeatmapAlphaStop(
    clamp01((event.clientX - rect.left) / rect.width)
  );
});

worldHeatmapAlphaSelectedPosition.addEventListener('input', () => {
  if (!selectedWorldHeatmapAlphaStop) return;
  selectedWorldHeatmapAlphaStop.position = clamp01(
    Number(worldHeatmapAlphaSelectedPosition.value)
  );
  commitWorldHeatmapAlphaGradient();
});

worldHeatmapAlphaSelectedOpacity.addEventListener('input', () => {
  if (!selectedWorldHeatmapAlphaStop) return;
  selectedWorldHeatmapAlphaStop.opacity = clamp01(
    Number(worldHeatmapAlphaSelectedOpacity.value)
  );
  commitWorldHeatmapAlphaGradient();
});

worldHeatmapAlphaDeleteStopButton.addEventListener('click', () => {
  removeSelectedWorldHeatmapAlphaStop();
});

worldPopulationHeatmapReloadButton.addEventListener('click', () => {
  if (worldPopulationHeatmapLoading) return;
  populationService = null;
  populationServicePromise = null;
  populationServiceError = null;
  populationServiceRetryAt = 0;
  worldPopulationHeatmapLoadFailed = false;
  void loadGlobalPopulationHeatmap({ force: true });
});

worldCityPopulationVisibleInput.addEventListener('change', () => {
  worldCityPopulationSettings.visible = worldCityPopulationVisibleInput.checked;
  applyWorldCityPopulationSettings();
  saveWorldCityPopulationSettings();
});

worldCityPopulationOpacityInput.addEventListener('input', () => {
  worldCityPopulationSettings.opacity = clampLightValue(
    Number(worldCityPopulationOpacityInput.value),
    0,
    1
  );
  worldCityPopulationOpacityValue.textContent =
    `${Math.round(worldCityPopulationSettings.opacity * 100)}%`;
  applyWorldCityPopulationSettings();
});

worldCityPopulationOpacityInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

worldCityPopulationHeightInput.addEventListener('input', () => {
  worldCityPopulationSettings.heightScale = clampLightValue(
    Number(worldCityPopulationHeightInput.value),
    0.2,
    3
  );
  worldCityPopulationHeightValue.textContent =
    `${worldCityPopulationSettings.heightScale.toFixed(2)}×`;
  applyWorldCityPopulationSettings();
});

worldCityPopulationHeightInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

worldCityPopulationRadiusInput.addEventListener('input', () => {
  worldCityPopulationSettings.barRadius = clampLightValue(
    Number(worldCityPopulationRadiusInput.value),
    0.001,
    0.008
  );
  worldCityPopulationRadiusValue.textContent =
    worldCityPopulationSettings.barRadius.toFixed(4);
  applyWorldCityPopulationSettings();
});

worldCityPopulationRadiusInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

worldCityPopulationGlowInput.addEventListener('input', () => {
  worldCityPopulationSettings.glow = clampLightValue(
    Number(worldCityPopulationGlowInput.value),
    0,
    3
  );
  worldCityPopulationGlowValue.textContent =
    `${worldCityPopulationSettings.glow.toFixed(2)}×`;
  applyWorldCityPopulationSettings();
  saveWorldCityPopulationSettings();
});

worldCityPopulationGlowInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

worldCityPopulationLowColorInput.addEventListener('input', () => {
  worldCityPopulationSettings.lowColor = worldCityPopulationLowColorInput.value;
  applyWorldCityPopulationSettings();
});

worldCityPopulationLowColorInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

worldCityPopulationHighColorInput.addEventListener('input', () => {
  worldCityPopulationSettings.highColor = worldCityPopulationHighColorInput.value;
  applyWorldCityPopulationSettings();
});

worldCityPopulationHighColorInput.addEventListener(
  'change',
  saveWorldCityPopulationSettings
);

railVisibleInput.addEventListener('change', () => {
  railSettings.visible = railVisibleInput.checked;
  applyRailSettings();
  saveRailSettings();
});

scanVisibleInput.addEventListener('change', () => {
  scanSettings.visible = scanVisibleInput.checked;
  applyScanSettings();
  saveScanSettings();
});

scanColorInput.addEventListener('input', () => {
  scanSettings.color = scanColorInput.value;
  applyScanSettings();
});
scanColorInput.addEventListener('change', saveScanSettings);

scanOpacityInput.addEventListener('input', () => {
  scanSettings.opacity = clamp01(Number(scanOpacityInput.value));
  scanOpacityValue.textContent =
    `${Math.round(scanSettings.opacity * 100)}%`;
  applyScanSettings();
  saveScanSettings();
});

scanSpeedInput.addEventListener('input', () => {
  scanSettings.speed = clampLightValue(
    Number(scanSpeedInput.value),
    0.01,
    0.5
  );
  scanSpeedValue.textContent = scanSettings.speed.toFixed(2);
  saveScanSettings();
});

scanRingsInput.addEventListener('input', () => {
  scanSettings.rings = Math.round(
    clampLightValue(Number(scanRingsInput.value), 4, 300)
  );
  scanRingsValue.textContent = String(scanSettings.rings);
  applyScanSettings();
  saveScanSettings();
});

scanLineWidthInput.addEventListener('input', () => {
  scanSettings.lineWidthPx = clampLightValue(
    Number(scanLineWidthInput.value),
    0,
    8
  );
  scanLineWidthValue.textContent =
    `${scanSettings.lineWidthPx.toFixed(1)}px`;
  applyScanSettings();
  saveScanSettings();
});

scanBandWidthInput.addEventListener('input', () => {
  scanSettings.scanWidth = clampLightValue(
    Number(scanBandWidthInput.value),
    0.005,
    0.15
  );
  scanBandWidthValue.textContent = scanSettings.scanWidth.toFixed(3);
  applyScanSettings();
  saveScanSettings();
});

scanTrailInput.addEventListener('input', () => {
  scanSettings.trailLength = clamp01(Number(scanTrailInput.value));
  scanTrailValue.textContent =
    `${Math.round(scanSettings.trailLength * 100)}%`;
  applyScanSettings();
  saveScanSettings();
});

orbitVisibleInput.addEventListener('change', () => {
  orbitSettings.visible = orbitVisibleInput.checked;
  applyOrbitSettings();
  saveOrbitSettings();
});

orbitRingColorInput.addEventListener('input', () => {
  orbitSettings.ringColor = orbitRingColorInput.value;
  applyOrbitSettings();
});
orbitRingColorInput.addEventListener('change', saveOrbitSettings);

orbitRingThicknessInput.addEventListener('input', () => {
  orbitSettings.ringThickness = clampLightValue(
    Number(orbitRingThicknessInput.value),
    0.2,
    3
  );
  orbitRingThicknessValue.textContent =
    `${orbitSettings.ringThickness.toFixed(1)}×`;
  applyOrbitSettings();
  saveOrbitSettings();
});

bindOrbitAnglePair(
  orbitAngleAMinInput,
  orbitAngleAMinValue,
  orbitAngleAMaxInput,
  orbitAngleAMaxValue,
  'angleMinA',
  'angleMaxA'
);
bindOrbitAnglePair(
  orbitAngleBMinInput,
  orbitAngleBMinValue,
  orbitAngleBMaxInput,
  orbitAngleBMaxValue,
  'angleMinB',
  'angleMaxB'
);

orbitDotColorInput.addEventListener('input', () => {
  orbitSettings.dotColor = orbitDotColorInput.value;
  applyOrbitSettings();
});
orbitDotColorInput.addEventListener('change', saveOrbitSettings);

orbitOpacityInput.addEventListener('input', () => {
  orbitSettings.opacity = clamp01(Number(orbitOpacityInput.value));
  orbitOpacityValue.textContent =
    `${Math.round(orbitSettings.opacity * 100)}%`;
  applyOrbitSettings();
  saveOrbitSettings();
});

orbitSpeedInput.addEventListener('input', () => {
  orbitSettings.speed = clampLightValue(Number(orbitSpeedInput.value), 0, 3);
  orbitSpeedValue.textContent = `${orbitSettings.speed.toFixed(2)}×`;
  saveOrbitSettings();
});

orbitDotCountInput.addEventListener('input', () => {
  orbitSettings.dotCount = Math.round(
    clampLightValue(Number(orbitDotCountInput.value), 3, 48)
  );
  orbitDotCountValue.textContent = String(orbitSettings.dotCount);
  applyOrbitSettings();
  saveOrbitSettings();
});

orbitDotSizeInput.addEventListener('input', () => {
  orbitSettings.dotSizePx = clampLightValue(
    Number(orbitDotSizeInput.value),
    1,
    12
  );
  orbitDotSizeValue.textContent = `${orbitSettings.dotSizePx.toFixed(1)}px`;
  applyOrbitSettings();
  saveOrbitSettings();
});

surfacePointsVisibleInput.addEventListener('change', () => {
  surfacePointsSettings.visible = surfacePointsVisibleInput.checked;
  applySurfacePointsSettings();
  saveSurfacePointsSettings();
});

surfacePointsColorInput.addEventListener('input', () => {
  surfacePointsSettings.color = surfacePointsColorInput.value;
  applySurfacePointsSettings();
});
surfacePointsColorInput.addEventListener('change', saveSurfacePointsSettings);

surfacePointsOpacityInput.addEventListener('input', () => {
  surfacePointsSettings.opacity = clamp01(
    Number(surfacePointsOpacityInput.value)
  );
  surfacePointsOpacityValue.textContent =
    `${Math.round(surfacePointsSettings.opacity * 100)}%`;
  applySurfacePointsSettings();
  saveSurfacePointsSettings();
});

surfacePointsSizeInput.addEventListener('input', () => {
  surfacePointsSettings.sizePx = clampLightValue(
    Number(surfacePointsSizeInput.value),
    0.5,
    6
  );
  surfacePointsSizeValue.textContent =
    `${surfacePointsSettings.sizePx.toFixed(1)}px`;
  applySurfacePointsSettings();
  saveSurfacePointsSettings();
});

surfacePointsCountInput.addEventListener('input', () => {
  surfacePointsSettings.count = Math.round(
    clampLightValue(Number(surfacePointsCountInput.value), 1000, 120000)
  );
  surfacePointsCountValue.textContent = String(surfacePointsSettings.count);
  applySurfacePointsSettings();
  saveSurfacePointsSettings();
});

surfacePointsTwinkleInput.addEventListener('input', () => {
  surfacePointsSettings.twinkle = clamp01(
    Number(surfacePointsTwinkleInput.value)
  );
  surfacePointsTwinkleValue.textContent =
    `${Math.round(surfacePointsSettings.twinkle * 100)}%`;
  applySurfacePointsSettings();
  saveSurfacePointsSettings();
});

surfacePointsTwinkleSpeedInput.addEventListener('input', () => {
  surfacePointsSettings.twinkleSpeed = clampLightValue(
    Number(surfacePointsTwinkleSpeedInput.value),
    0,
    3
  );
  surfacePointsTwinkleSpeedValue.textContent =
    `${surfacePointsSettings.twinkleSpeed.toFixed(2)}×`;
  saveSurfacePointsSettings();
});

countryFillVisibleInput.addEventListener('change', () => {
  countryFillSettings.visible = countryFillVisibleInput.checked;
  applyCountryFillSettings();
  saveCountryFillSettings();
});

countryFillColorInput.addEventListener('input', () => {
  countryFillSettings.color = countryFillColorInput.value;
  applyCountryFillSettings();
});
countryFillColorInput.addEventListener('change', saveCountryFillSettings);

countryFillMinInput.addEventListener('input', () => {
  const value = clamp01(Number(countryFillMinInput.value));
  // 两个手柄不能交叉：拖过上限就停在哪儿（跟常见双滑块一致）。
  countryFillSettings.minOpacity = Math.min(value, countryFillSettings.maxOpacity);
  countryFillMinInput.value = String(countryFillSettings.minOpacity);
  countryFillMinValue.textContent =
    `${Math.round(countryFillSettings.minOpacity * 100)}%`;
  applyCountryFillSettings();
});
countryFillMinInput.addEventListener('change', saveCountryFillSettings);

countryFillMaxInput.addEventListener('input', () => {
  const value = clamp01(Number(countryFillMaxInput.value));
  countryFillSettings.maxOpacity = Math.max(value, countryFillSettings.minOpacity);
  countryFillMaxInput.value = String(countryFillSettings.maxOpacity);
  countryFillMaxValue.textContent =
    `${Math.round(countryFillSettings.maxOpacity * 100)}%`;
  applyCountryFillSettings();
});
countryFillMaxInput.addEventListener('change', saveCountryFillSettings);

countryFillSpeedInput.addEventListener('input', () => {
  countryFillSettings.speed = clampLightValue(
    Number(countryFillSpeedInput.value),
    0,
    2
  );
  countryFillSpeedValue.textContent =
    `${countryFillSettings.speed.toFixed(2)}×`;
  applyCountryFillSettings();
});
countryFillSpeedInput.addEventListener('change', saveCountryFillSettings);

countryFillRandomnessInput.addEventListener('input', () => {
  countryFillSettings.randomness = clamp01(
    Number(countryFillRandomnessInput.value)
  );
  countryFillRandomnessValue.textContent =
    `${Math.round(countryFillSettings.randomness * 100)}%`;
  applyCountryFillSettings();
});
countryFillRandomnessInput.addEventListener('change', saveCountryFillSettings);

if (countryFillReloadButton) {
  countryFillReloadButton.addEventListener('click', () => {
    countryFillBuildState = 'idle';
    if (countryFillBuildPromise) return;
    countryFillMesh.geometry?.dispose();
    countryFillMesh.geometry = new THREE.BufferGeometry();
    countryFillStats = null;
    countryFillCountries = [];
    updateCountryFillStatus('国家着色：等待重新生成');
    void ensureCountryFillGeometry(true);
  });
}

railColorInput.addEventListener('input', () => {
  railSettings.color = railColorInput.value;
  applyRailSettings();
});
railColorInput.addEventListener('change', saveRailSettings);

railOpacityInput.addEventListener('input', () => {
  railSettings.opacity = Number(railOpacityInput.value);
  applyRailSettings();
});
railOpacityInput.addEventListener('change', saveRailSettings);

stationsVisibleInput.addEventListener('change', () => {
  railSettings.stationsVisible = stationsVisibleInput.checked;
  applyRailSettings();
  saveRailSettings();
});

stationsColorInput.addEventListener('input', () => {
  railSettings.stationColor = stationsColorInput.value;
  applyRailSettings();
});
stationsColorInput.addEventListener('change', saveRailSettings);

stationsSizeInput.addEventListener('input', () => {
  railSettings.stationSize = Number(stationsSizeInput.value);
  applyRailSettings();
});
stationsSizeInput.addEventListener('change', saveRailSettings);

stationsOpacityInput.addEventListener('input', () => {
  railSettings.stationOpacity = Number(stationsOpacityInput.value);
  applyRailSettings();
});
stationsOpacityInput.addEventListener('change', saveRailSettings);

stationsNearbyInput.addEventListener('change', () => {
  railSettings.stationNearbyOnly = stationsNearbyInput.checked;
  applyRailSettings();
  saveRailSettings();
});

stationsNearbyDistanceInput.addEventListener('input', () => {
  railSettings.stationNearbyDistance = Number(stationsNearbyDistanceInput.value);
  applyRailSettings();
});
stationsNearbyDistanceInput.addEventListener('change', saveRailSettings);

flowVisibleInput.addEventListener('change', () => {
  railSettings.flowVisible = flowVisibleInput.checked;
  applyRailSettings();
  saveRailSettings();
});

flowOpacityInput.addEventListener('input', () => {
  railSettings.flowOpacity = Number(flowOpacityInput.value);
  applyRailSettings();
});
flowOpacityInput.addEventListener('change', saveRailSettings);

flowHeightInput.addEventListener('input', () => {
  railSettings.flowHeight = Number(flowHeightInput.value);
  applyRailSettings();
});
flowHeightInput.addEventListener('change', saveRailSettings);

stationTrafficVisibleInput.addEventListener('change', () => {
  railSettings.stationTrafficVisible = stationTrafficVisibleInput.checked;
  applyRailSettings();
  saveRailSettings();
});

stationTrafficOpacityInput.addEventListener('input', () => {
  railSettings.stationTrafficOpacity = Number(stationTrafficOpacityInput.value);
  applyRailSettings();
});
stationTrafficOpacityInput.addEventListener('change', saveRailSettings);

stationTrafficHeightInput.addEventListener('input', () => {
  railSettings.stationTrafficHeight = Number(stationTrafficHeightInput.value);
  applyRailSettings();
});
stationTrafficHeightInput.addEventListener('change', saveRailSettings);

railOnlineRefreshButton.addEventListener('click', refreshOnlineRailData);

cableVisibleInput?.addEventListener('change', () => {
  submarineCableSettings.visible = cableVisibleInput.checked;
  applySubmarineCableSettings();
  saveSubmarineCableSettings();
});

cableColorInput?.addEventListener('input', () => {
  submarineCableSettings.cableColor = cableColorInput.value;
  applySubmarineCableSettings();
});
cableColorInput?.addEventListener('change', saveSubmarineCableSettings);

cableOpacityInput?.addEventListener('input', () => {
  submarineCableSettings.cableOpacity = Number(cableOpacityInput.value);
  applySubmarineCableSettings();
});
cableOpacityInput?.addEventListener('change', saveSubmarineCableSettings);

cableWidthInput?.addEventListener('input', () => {
  submarineCableSettings.cableWidth = Number(cableWidthInput.value);
  applySubmarineCableSettings();
});
cableWidthInput?.addEventListener('change', saveSubmarineCableSettings);

cableLandingVisibleInput?.addEventListener('change', () => {
  submarineCableSettings.showLandingPoints = cableLandingVisibleInput.checked;
  applySubmarineCableSettings();
  saveSubmarineCableSettings();
});

cableLandingColorInput?.addEventListener('input', () => {
  submarineCableSettings.landingColor = cableLandingColorInput.value;
  applySubmarineCableSettings();
});
cableLandingColorInput?.addEventListener('change', saveSubmarineCableSettings);

cableLandingSizeInput?.addEventListener('input', () => {
  submarineCableSettings.landingSize = Number(cableLandingSizeInput.value);
  applySubmarineCableSettings();
});
cableLandingSizeInput?.addEventListener('change', saveSubmarineCableSettings);

cableLandingGlowInput?.addEventListener('input', () => {
  submarineCableSettings.landingGlow = Number(cableLandingGlowInput.value);
  applySubmarineCableSettings();
});
cableLandingGlowInput?.addEventListener('change', saveSubmarineCableSettings);

// 登陆站容量柱（2026-10-26）：高度/粗细/亮度/颜色，全部写 localStorage。
cableStationPillarVisibleInput?.addEventListener('change', () => {
  submarineCableSettings.showStationPillars = cableStationPillarVisibleInput.checked;
  applySubmarineCableSettings();
  saveSubmarineCableSettings();
});
cableStationPillarColorInput?.addEventListener('input', () => {
  submarineCableSettings.stationPillarColor = cableStationPillarColorInput.value;
  applySubmarineCableSettings();
});
cableStationPillarColorInput?.addEventListener('change', saveSubmarineCableSettings);
cableStationPillarHeightInput?.addEventListener('input', () => {
  submarineCableSettings.stationPillarHeight = Number(cableStationPillarHeightInput.value);
  applySubmarineCableSettings();
});
cableStationPillarHeightInput?.addEventListener('change', saveSubmarineCableSettings);
cableStationPillarWidthInput?.addEventListener('input', () => {
  submarineCableSettings.stationPillarWidth = Number(cableStationPillarWidthInput.value);
  applySubmarineCableSettings();
});
cableStationPillarWidthInput?.addEventListener('change', saveSubmarineCableSettings);
cableStationPillarOpacityInput?.addEventListener('input', () => {
  submarineCableSettings.stationPillarOpacity = Number(cableStationPillarOpacityInput.value);
  applySubmarineCableSettings();
});
cableStationPillarOpacityInput?.addEventListener('change', saveSubmarineCableSettings);

cableColorModeSelect?.addEventListener('change', () => {
  submarineCableSettings.colorMode = cableColorModeSelect.value;
  applySubmarineCableSettings();
  saveSubmarineCableSettings();
});

cableFlowVisibleInput?.addEventListener('change', () => {
  submarineCableSettings.flowVisible = cableFlowVisibleInput.checked;
  applySubmarineCableSettings();
  saveSubmarineCableSettings();
});
cableFlowSpeedInput?.addEventListener('input', () => {
  submarineCableSettings.flowSpeed = Number(cableFlowSpeedInput.value);
  applySubmarineCableSettings();
});
cableFlowSpeedInput?.addEventListener('change', saveSubmarineCableSettings);
cableFlowLengthInput?.addEventListener('input', () => {
  submarineCableSettings.flowLength = Number(cableFlowLengthInput.value);
  applySubmarineCableSettings();
});
cableFlowLengthInput?.addEventListener('change', saveSubmarineCableSettings);
cableFlowIntensityInput?.addEventListener('input', () => {
  submarineCableSettings.flowIntensity = Number(cableFlowIntensityInput.value);
  applySubmarineCableSettings();
});
cableFlowIntensityInput?.addEventListener('change', saveSubmarineCableSettings);
cableFlowColorInput?.addEventListener('input', () => {
  submarineCableSettings.flowColor = cableFlowColorInput.value;
  applySubmarineCableSettings();
});
cableFlowColorInput?.addEventListener('change', saveSubmarineCableSettings);
cableFlowTintInput?.addEventListener('input', () => {
  submarineCableSettings.flowTint = Number(cableFlowTintInput.value);
  applySubmarineCableSettings();
});
cableFlowTintInput?.addEventListener('change', saveSubmarineCableSettings);

cableHoverFocusInput?.addEventListener('change', () => {
  submarineCableSettings.hoverFocus = cableHoverFocusInput.checked;
  applySubmarineCableSettings();
  saveSubmarineCableSettings();
});

addLandStopButton.addEventListener('click', () => addGradientStop('land'));
addOceanStopButton.addEventListener('click', () => addGradientStop('ocean'));
landGradientBar.addEventListener('dblclick', (event) => {
  addStopAtPointer(event, 'land');
});

oceanGradientBar.addEventListener('dblclick', (event) => {
  addStopAtPointer(event, 'ocean');
});

landSelectedColor.addEventListener('input', () => {
  updateSelectedStopColor('land', landSelectedColor.value);
});

oceanSelectedColor.addEventListener('input', () => {
  updateSelectedStopColor('ocean', oceanSelectedColor.value);
});

landSelectedPosition.addEventListener('input', () => {
  updateSelectedStopPosition('land', Number(landSelectedPosition.value));
});

oceanSelectedPosition.addEventListener('input', () => {
  updateSelectedStopPosition('ocean', Number(oceanSelectedPosition.value));
});

landDeleteStopButton.addEventListener('click', () => {
  removeSelectedStop('land');
});

oceanDeleteStopButton.addEventListener('click', () => {
  removeSelectedStop('ocean');
});

gradientStrengthInput.addEventListener('input', syncGradientUniforms);

flatGridSizeInput.addEventListener('input', () => {
  flatGridSettings.size = clampLightValue(
    Number(flatGridSizeInput.value),
    0.1,
    8
  );
  applyFlatGridSettings();
});
flatGridSizeInput.addEventListener('change', saveSurfaceSettings);

flatGridColorInput.addEventListener('input', () => {
  if (/^#[0-9a-f]{6}$/i.test(flatGridColorInput.value)) {
    flatGridSettings.color = flatGridColorInput.value.toLowerCase();
    applyFlatGridSettings();
  }
});
flatGridColorInput.addEventListener('change', saveSurfaceSettings);

flatGridOpacityInput.addEventListener('input', () => {
  flatGridSettings.opacity = clampLightValue(
    Number(flatGridOpacityInput.value),
    0,
    1
  );
  flatGridOpacityValue.textContent =
    `${Math.round(flatGridSettings.opacity * 100)}%`;
  updateOceanDetailLayer();
});
flatGridOpacityInput.addEventListener('change', saveSurfaceSettings);

flatOceanColorInput.addEventListener('input', () => {
  if (/^#[0-9a-f]{6}$/i.test(flatOceanColorInput.value)) {
    flatOceanSettings.color = flatOceanColorInput.value.toLowerCase();
    applyFlatOceanSettings();
  }
});
flatOceanColorInput.addEventListener('change', saveSurfaceSettings);

flatOceanOpacityInput.addEventListener('input', () => {
  flatOceanSettings.opacity = clampLightValue(
    Number(flatOceanOpacityInput.value),
    0,
    1
  );
  flatOceanOpacityValue.textContent =
    `${Math.round(flatOceanSettings.opacity * 100)}%`;
  updateOceanDetailLayer();
});
flatOceanOpacityInput.addEventListener('change', saveSurfaceSettings);

flatOceanFadeInput.addEventListener('input', () => {
  flatOceanSettings.fadeWidth = clampLightValue(
    Number(flatOceanFadeInput.value),
    0.5,
    12
  );
  flatOceanFadeValue.textContent = flatOceanSettings.fadeWidth.toFixed(1);
  applyFlatOceanSettings();
});
flatOceanFadeInput.addEventListener('change', saveSurfaceSettings);

flatOceanEdgeFadeInput.addEventListener('input', () => {
  flatOceanSettings.edgeFade = clampLightValue(
    Number(flatOceanEdgeFadeInput.value),
    0.01,
    0.3
  );
  flatOceanEdgeFadeValue.textContent =
    `${Math.round(flatOceanSettings.edgeFade * 100)}%`;
  applyFlatOceanSettings();
});
flatOceanEdgeFadeInput.addEventListener('change', saveSurfaceSettings);

[
  [attackReflectionStrengthInput, 'strength', 0, 1],
  [attackReflectionLineWeightInput, 'lineWeight', 0, 2],
  [attackReflectionShieldWeightInput, 'shieldWeight', 0, 2],
  [attackReflectionSourceWeightInput, 'sourceWeight', 0, 2],
  [attackReflectionCylinderWeightInput, 'cylinderWeight', 0, 2],
  [attackReflectionDistortionInput, 'distortion', 0, 0.12],
  [attackReflectionBlurInput, 'blurAmount', 0, 1],
  [attackReflectionFresnelPowerInput, 'fresnelPower', 0.5, 8],
  [attackReflectionBaseInput, 'baseAmount', 0, 1],
  [attackReflectionRoughnessFloorInput, 'roughnessFloor', 0, 1],
  [attackReflectionMirrorStrengthInput, 'mirrorStrength', 0, 2],
  [attackReflectionMirrorPlaneHeightInput, 'mirrorPlaneHeight', -0.05, 0.05],
  [attackReflectionDepthFadeInput, 'mirrorDepthFade', 0.01, 0.5],
  [attackReflectionMirrorOffsetYInput, 'mirrorOffsetY', -0.1, 0.1]
].forEach(([input, key, min, max]) => {
  input.addEventListener('input', () => {
    attackReflectionSettings[key] = clampLightValue(
      Number(input.value),
      min,
      max
    );
    syncAttackReflectionSettings();
  });
  input.addEventListener('change', saveAttackReflectionSettings);
});
waterThresholdInput.addEventListener('input', syncGradientUniforms);

gradientToggleButton.addEventListener('click', () => {
  gradientEnabled = !gradientEnabled;
  gradientToggleButton.textContent = gradientEnabled ? '关闭渐变' : '开启渐变';

  syncGradientUniforms();
});

colorResetButton.addEventListener('click', resetGradientColors);
zoomLandButton.addEventListener('click', () => {
  openGradientZoom('land');
});

zoomOceanButton.addEventListener('click', () => {
  openGradientZoom('ocean');
});

gradientZoomClose.addEventListener('click', closeGradientZoom);

gradientZoomBar.addEventListener('dblclick', (event) => {
  addStopAtPointer(event, zoomKind, gradientZoomBar);
});

gradientZoomColor.addEventListener('input', () => {
  updateSelectedStopColor(zoomKind, gradientZoomColor.value);
});

gradientZoomPosition.addEventListener('input', () => {
  updateSelectedStopPosition(zoomKind, Number(gradientZoomPosition.value));
});

gradientZoomDelete.addEventListener('click', () => {
  removeSelectedStop(zoomKind);
});

gradientZoomAdd.addEventListener('click', () => {
  addGradientStop(zoomKind);
});

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeGradientZoom();
});

[
  [lightAzimuthInput, 'azimuth'],
  [lightElevationInput, 'elevation'],
  [lightIntensityInput, 'intensity'],
  [lightFillIntensityInput, 'fillIntensity'],
  [lightAmbientIntensityInput, 'ambientIntensity'],
  [lightSpecularElevationInput, 'specularElevation'],
  [lightExposureInput, 'exposure'],
  [lightTerminatorSoftnessInput, 'terminatorSoftness']
].forEach(([input, key]) => {
  input.addEventListener('input', () => {
    lightSettings[key] = Number(input.value);
    applyLightSettings();
  });
  input.addEventListener('change', saveLightSettings);
});

lightColorInput.addEventListener('input', () => {
  lightSettings.color = lightColorInput.value;
  applyLightSettings();
});
lightColorInput.addEventListener('change', saveLightSettings);

lightFillColorInput.addEventListener('input', () => {
  lightSettings.fillColor = lightFillColorInput.value;
  applyLightSettings();
});
lightFillColorInput.addEventListener('change', saveLightSettings);

lightAmbientColorInput.addEventListener('input', () => {
  lightSettings.ambientColor = lightAmbientColorInput.value;
  applyLightSettings();
});
lightAmbientColorInput.addEventListener('change', saveLightSettings);

lightBackgroundColorInput.addEventListener('input', () => {
  lightSettings.backgroundColor = lightBackgroundColorInput.value;
  applyLightSettings();
});
lightBackgroundColorInput.addEventListener('change', saveLightSettings);

lightResetButton.addEventListener('click', () => {
  lightSettings = { ...DEFAULT_LIGHT_SETTINGS };
  lightSettingsByMode[activeLightScene] = lightSettings;
  applyLightSettings();
  saveLightSettings();
});
materialRoughnessInput.addEventListener('input', () => {
  materialSettings[materialTarget].roughness = Number(materialRoughnessInput.value);
  syncMaterialSettings();
});

materialSpecularInput.addEventListener('input', () => {
  materialSettings[materialTarget].specularIntensity = Number(materialSpecularInput.value);
  syncMaterialSettings();
});

materialReflectionInput.addEventListener('input', () => {
  materialSettings[materialTarget].reflectionIntensity = Number(materialReflectionInput.value);
  syncMaterialSettings();
});

materialResetButton.addEventListener('click', () => {
  materialSettings = {
    land: { ...DEFAULT_MATERIAL_SETTINGS.land },
    ocean: { ...DEFAULT_MATERIAL_SETTINGS.ocean }
  };
  syncMaterialSettings();
});

materialTargetLand.addEventListener('click', () => {
  materialTarget = 'land';
  syncMaterialSettings();
});

materialTargetOcean.addEventListener('click', () => {
  materialTarget = 'ocean';
  syncMaterialSettings();
});

terrainBumpInput.addEventListener('input', () => {
  terrainBumpStrength = Number(terrainBumpInput.value);
  syncTerrainBumpSettings();
});

terrainBumpThresholdInput.addEventListener('input', () => {
  terrainBumpThreshold = Number(terrainBumpThresholdInput.value);
  syncTerrainBumpSettings();
});
lightPad.addEventListener('pointerdown', startLightPadDrag);
lightPad.addEventListener('pointermove', moveLightPadDrag);
lightPad.addEventListener('pointerup', endLightPadDrag);
lightPad.addEventListener('pointercancel', endLightPadDrag);
lightPad.addEventListener('keydown', handleLightPadKeydown);

[
  [countryWorldVisibleInput, 'worldVisible'],
  [countryChinaVisibleInput, 'chinaVisible'],
  [countrySouthChinaSeaVisibleInput, 'southChinaSeaVisible'],
  [countryProvincesVisibleInput, 'provincesVisible'],
  [countryLabelsVisibleInput, 'labelsVisible']
].forEach(([input, key]) => {
  input.addEventListener('change', () => {
    countrySettings[key] = input.checked;
    applyCountrySettings();
    saveCountrySettings();
  });
});

[
  [countryWorldColorInput, 'worldColor'],
  [countryChinaColorInput, 'chinaColor'],
  [countrySouthChinaSeaColorInput, 'southChinaSeaColor'],
  [countryProvincesColorInput, 'provinceColor'],
  [countryLabelColorInput, 'labelColor']
].forEach(([input, key]) => {
  input.addEventListener('input', () => {
    countrySettings[key] = input.value;
    applyCountrySettings();
  });
  input.addEventListener('change', saveCountrySettings);
});

[
  [countryWorldOpacityInput, 'worldOpacity'],
  [countryChinaOpacityInput, 'chinaOpacity'],
  [countrySouthChinaSeaOpacityInput, 'southChinaSeaOpacity'],
  [countryProvincesOpacityInput, 'provinceOpacity'],
  [countryLabelOpacityInput, 'labelOpacity'],
  [countryLabelSizeInput, 'labelSize']
].forEach(([input, key]) => {
  input.addEventListener('input', () => {
    countrySettings[key] = Number(input.value);
    applyCountrySettings();
  });
  input.addEventListener('change', saveCountrySettings);
});

countryResetButton.addEventListener('click', () => {
  countrySettings = { ...DEFAULT_COUNTRY_SETTINGS };
  applyCountrySettings();
  saveCountrySettings();
});

populationVisibleInput.addEventListener('change', () => {
  setPopulationVisibility(populationVisibleInput.checked);
});

populationOpacityInput.addEventListener('input', () => {
  populationSettings.opacity = Number(populationOpacityInput.value);
  populationOpacityValue.textContent = `${Math.round(populationSettings.opacity * 100)}%`;
  updateChinaPopulationStyle();
  savePopulationSettings();
});

populationPointSizeInput.addEventListener('input', () => {
  populationSettings.pointSize = Number(populationPointSizeInput.value);
  populationPointSizeValue.textContent = `${populationSettings.pointSize.toFixed(2)}×`;
  updateChinaPopulationStyle();
  applyPopulationVisibility();
  savePopulationSettings();
});

populationGlowInput.addEventListener('input', () => {
  populationSettings.glowIntensity = Number(populationGlowInput.value);
  populationGlowValue.textContent = `${populationSettings.glowIntensity.toFixed(3)}×`;
  updateChinaPopulationStyle();
  savePopulationSettings();
});

populationStylePointsButton.addEventListener('click', () => {
  setPopulationDisplayStyle('points');
});

populationStyleBarsButton.addEventListener('click', () => {
  setPopulationDisplayStyle('bars');
});

populationBarHeightInput.addEventListener('input', () => {
  populationSettings.barHeight = Number(populationBarHeightInput.value);
  populationBarHeightValue.textContent = `${populationSettings.barHeight.toFixed(2)}×`;
  updateChinaPopulationStyle();
  applyPopulationVisibility();
  savePopulationSettings();
});

populationFilterMinInput.addEventListener('input', () => {
  setPopulationFilterFromSliders('min');
});

populationFilterMaxInput.addEventListener('input', () => {
  setPopulationFilterFromSliders('max');
});

populationFilterResetButton.addEventListener('click', () => {
  resetPopulationFilter();
});

addPopulationStopButton.addEventListener('click', () => {
  addGradientStop('population');
});

zoomPopulationButton.addEventListener('click', () => {
  openGradientZoom('population');
});

populationGradientBar.addEventListener('dblclick', (event) => {
  addStopAtPointer(event, 'population');
});

populationSelectedColor.addEventListener('input', () => {
  updateSelectedStopColor('population', populationSelectedColor.value);
});

populationSelectedPosition.addEventListener('input', () => {
  updateSelectedStopPosition(
    'population',
    Number(populationSelectedPosition.value)
  );
});

populationDeleteStopButton.addEventListener('click', () => {
  removeSelectedStop('population');
});

populationChinaGenerateButton.addEventListener('click', () => {
  generateChinaPopulationGeoJson();
});

populationChinaDownloadButton.addEventListener('click', () => {
  downloadChinaPopulationGeoJson();
});

populationResetButton.addEventListener('click', () => {
  populationSettings = {
    ...DEFAULT_POPULATION_SETTINGS,
    gradientStops: cloneGradientStops(DEFAULT_POPULATION_STOPS)
  };
  selectedPopulationStop =
    populationSettings.gradientStops[1] || populationSettings.gradientStops[0];
  populationVisibleInput.checked = populationSettings.visible;
  populationOpacityInput.value = String(populationSettings.opacity);
  populationOpacityValue.textContent = `${Math.round(populationSettings.opacity * 100)}%`;
  populationPointSizeInput.value = String(populationSettings.pointSize);
  populationPointSizeValue.textContent = `${populationSettings.pointSize.toFixed(2)}×`;
  populationGlowInput.value = String(populationSettings.glowIntensity);
  populationGlowValue.textContent = `${populationSettings.glowIntensity.toFixed(3)}×`;
  populationBarHeightInput.value = String(populationSettings.barHeight);
  populationBarHeightValue.textContent = `${populationSettings.barHeight.toFixed(2)}×`;
  renderGradientEditor();
  syncPopulationPanel();
  updateChinaPopulationStyle();
  updateChinaPopulationColors();
  applyPopulationVisibility();
  updatePopulationStatus();
  updateChinaPopulationStatus();
  savePopulationSettings();
});

void loadFlightManifest()
  .then(() => {
    if (flightSettings.visible) {
      void loadFlightDay(flightSettings.dateId);
    }
  })
  .catch(() => {});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
oceanSurfaceTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  if (tileGlobe) tileGlobe.dirty = true;
});

window.addEventListener('beforeunload', () => {
  saveSubmarineCableSettings();
  saveHaloSettings();
  saveCountrySettings();
  saveSurfaceSettings();
  saveSurfacePointsSettings();
  saveFlightSettings();
  tileGlobe?.dispose();
  lineBloom.dispose();
  shieldBloom.dispose();
  reflectionLineBloom.dispose();
  reflectionShieldBloom.dispose();
  reflectionSourceBloom.dispose();
  reflectionCylinderBloom.dispose();
  flightBloom.dispose();
  worldCityBloom.dispose();
  worldPopulationHeatmapBloom.dispose();
  worldPopulationPointsBloom.dispose();
  worldPopulationDensityPoints?.geometry.dispose();
  worldPopulationDensityPoints?.material.dispose();
  worldCityHotspots?.geometry.dispose();
  worldCityHotspots?.material.dispose();
  cloudLayer?.dispose();
  communicationSatelliteLayer?.dispose();
  flightLayer?.dispose();
  earthquakeLayer?.dispose();
  typhoonLayer?.dispose();
  flowLayer?.dispose();
  powerPlantLayer?.dispose();
  nightLightsEffect?.dispose();
  attackLineCubeTarget.dispose();
  attackShieldCubeTarget.dispose();
  attackSourceCubeTarget.dispose();
  attackCylinderCubeTarget.dispose();
  attackDepthOccluder.geometry.dispose();
  attackDepthOccluder.material.dispose();
});

let attackCubeFrameCounter = 0;
const attackCubePreviousClearColor = new THREE.Color();

function updateAttackReflectionCubes() {
  const previousTarget = renderer.getRenderTarget();
  const previousAutoClear = renderer.autoClear;
  const previousClearAlpha = renderer.getClearAlpha();
  const previousBackground = scene.background;
  renderer.getClearColor(attackCubePreviousClearColor);
  scene.background = null;
  renderer.setClearColor(0x000000, 1);
  renderer.autoClear = true;

  attackLineCubeCamera.update(renderer, scene);
  attackShieldCubeCamera.update(renderer, scene);
  attackSourceCubeCamera.update(renderer, scene);
  attackCylinderCubeCamera.update(renderer, scene);

  renderer.setRenderTarget(previousTarget);
  renderer.setClearColor(attackCubePreviousClearColor, previousClearAlpha);
  renderer.autoClear = previousAutoClear;
  scene.background = previousBackground;
}

function updateAttackReflectionCubesIfNeeded() {
  attackCubeFrameCounter = (attackCubeFrameCounter + 1) % 2;
  if (attackCubeFrameCounter === 0) {
    updateAttackReflectionCubes();
  }
}
function renderSceneFrame() {
  renderer.getDrawingBufferSize(
    attackReflectionUniforms.uAttackReflectionResolution.value
  );
  camera.updateMatrixWorld();
  attackReflectionUniforms.uAttackReflectionCameraMatrix.value.copy(
    camera.matrixWorld
  );
  attackReflectionUniforms.uAttackReflectionProjectionInverse.value.copy(
    camera.projectionMatrixInverse
  );

  if (!attackEffectLayer?.group?.visible) {
    attackReflectionUniforms.uAttackReflectionLine.value =
      attackReflectionBlackTexture;
    attackReflectionUniforms.uAttackReflectionShield.value =
      attackReflectionBlackTexture;
    attackReflectionUniforms.uAttackReflectionLineMirror.value =
      attackReflectionBlackTexture;
    attackReflectionUniforms.uAttackReflectionShieldMirror.value =
      attackReflectionBlackTexture;
    attackReflectionUniforms.uAttackReflectionSourceMirror.value =
      attackReflectionBlackTexture;
    attackReflectionUniforms.uAttackReflectionCylinderMirror.value =
      attackReflectionBlackTexture;
    renderer.render(scene, camera);
    if (
      layerMasterStates.flight &&
      flightSettings.visible &&
      flightLayer?.group.visible &&
      flightSettings.activeGlow > 0.001
    ) {
      flightBloom.render(scene, camera, flightSettings.activeGlow);
    }
    return;
  }

  // Refresh every mirrored reflection before the ground is rendered. Otherwise
  // the ground samples the previous frame's camera-aligned reflection textures,
  // which makes thin column reflections lag, break apart, and shimmer in motion.
  const mirrorActive = Boolean(attackReflectionLayer?.group?.visible);
  if (mirrorActive && attackSettings.visible && attackSettings.lineGlow > 0.001) {
    reflectionLineBloom.render(scene, camera, attackSettings.lineGlow);
    attackReflectionUniforms.uAttackReflectionLineMirror.value =
      reflectionLineBloom.getTexture() || attackReflectionBlackTexture;
  } else {
    attackReflectionUniforms.uAttackReflectionLineMirror.value =
      attackReflectionBlackTexture;
  }
  if (
    mirrorActive &&
    attackSettings.shieldVisible &&
    attackSettings.shieldGlow > 0.001
  ) {
    reflectionShieldBloom.render(scene, camera, attackSettings.shieldGlow);
    attackReflectionUniforms.uAttackReflectionShieldMirror.value =
      reflectionShieldBloom.getTexture() || attackReflectionBlackTexture;
  } else {
    attackReflectionUniforms.uAttackReflectionShieldMirror.value =
      attackReflectionBlackTexture;
  }
  if (mirrorActive && attackSettings.visible && attackSettings.lineGlow > 0.001) {
    reflectionSourceBloom.render(scene, camera, attackSettings.lineGlow);
    attackReflectionUniforms.uAttackReflectionSourceMirror.value =
      reflectionSourceBloom.getTexture() || attackReflectionBlackTexture;
    reflectionCylinderBloom.render(scene, camera, attackSettings.lineGlow);
    attackReflectionUniforms.uAttackReflectionCylinderMirror.value =
      reflectionCylinderBloom.getTexture() || attackReflectionBlackTexture;
  } else {
    attackReflectionUniforms.uAttackReflectionSourceMirror.value =
      attackReflectionBlackTexture;
    attackReflectionUniforms.uAttackReflectionCylinderMirror.value =
      attackReflectionBlackTexture;
  }

  // Render the Earth after the reflection textures are ready for this frame.
  renderer.render(scene, camera);

  // These two passes composite their glow directly onto the screen, so they
  // must stay after the main scene render.
  if (attackSettings.visible && attackSettings.lineGlow > 0.001) {
    lineBloom.render(scene, camera, attackSettings.lineGlow);
    attackReflectionUniforms.uAttackReflectionLine.value =
      lineBloom.getTexture() || attackReflectionBlackTexture;
  } else {
    attackReflectionUniforms.uAttackReflectionLine.value =
      attackReflectionBlackTexture;
  }

  if (attackSettings.shieldVisible && attackSettings.shieldGlow > 0.001) {
    shieldBloom.render(scene, camera, attackSettings.shieldGlow);
    attackReflectionUniforms.uAttackReflectionShield.value =
      shieldBloom.getTexture() || attackReflectionBlackTexture;
  } else {
    attackReflectionUniforms.uAttackReflectionShield.value =
      attackReflectionBlackTexture;
  }

  if (
    (worldCityPopulationBars?.visible || worldCityHotspots?.visible) &&
    worldCityPopulationSettings.glow > 0.001
  ) {
    worldCityBloom.render(
      scene,
      camera,
      worldCityPopulationSettings.glow
    );
  }

  if (
    worldPopulationHeatmap?.visible &&
    worldCityPopulationSettings.heatmapGlow > 0.001
  ) {
    worldPopulationHeatmapBloom.render(
      scene,
      camera,
      worldCityPopulationSettings.heatmapGlow
    );
  }

  if (
    worldPopulationDensityPoints?.visible &&
    worldCityPopulationSettings.heatmapPointGlow > 0.001
  ) {
    worldPopulationPointsBloom.render(
      scene,
      camera,
      worldCityPopulationSettings.heatmapPointGlow
    );
  }

  if (
    layerMasterStates.flight &&
    flightSettings.visible &&
    flightLayer?.group.visible &&
    flightSettings.activeGlow > 0.001
  ) {
    flightBloom.render(scene, camera, flightSettings.activeGlow);
  }
}
const clock = new THREE.Clock();
let lastTileUpdate = 0;
let lastSatelliteStatusUpdate = 0;

function animate() {
  requestAnimationFrame(animate);

  const now = performance.now();
  const delta = clock.getDelta();

  stars.rotation.y += delta * 0.003;

  if (mapTransition) {
    updateMapTransition(now);
  } else if (tradeCameraTransition) {
    updateTradeCameraTransition(now);
  } else {
    controls.update();
    enforceFlatCamera();
  }

  updateScanAnimation(delta);
  updateOrbitAnimation(delta);
  updateSurfacePointsAnimation(delta);
  updateCountryFillAnimation(delta);
  updateAttackAnimation(delta);
  tradeFlowLayer?.update(
    delta,
    gradientUniforms.uMorph.value,
    attackSettings,
    attackAnimationTime
  );
  updateFlightAnimation(delta);
  updateEarthquakeAnimation(delta);
  updateTyphoonAnimation(delta);
  updateFlowAnimation(delta);
  updateNightLightsAnimation(delta);
  submarineCableLayer?.updateViewport(camera, renderer.domElement.clientHeight);
  updateWorldHeatmapReveal(now);
  cloudLayer?.update(delta);
  if (
    layerMasterStates.satellites !== false &&
    communicationSatelliteSettings.visible &&
    communicationSatelliteLayer?.group.visible
  ) {
    communicationSatelliteLayer.update(delta);
  }
  if (now - lastSatelliteStatusUpdate > 500) {
    lastSatelliteStatusUpdate = now;
    updateCommunicationSatelliteStatus();
  }
  updateLightTransition(now);
  updateLightRig();
  updateCountryLabels();

  if (tileGlobe && (tileGlobe.dirty || now - lastTileUpdate > 120)) {
    tileGlobe.update();
    lastTileUpdate = now;
  }

  updateOceanDetailLayer();
  updateHaloOuterLayer();
  renderSceneFrame();
}

animate();



class TileGlobe {
  constructor({ scene, camera, renderer, key, maxLevel, onStatus }) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.key = key;
    this.maxLevel = maxLevel;
    this.onStatus = onStatus;
    this.projectionMode = 'globe';
    this.suppressStatus = false;

    this.nodes = new Map();
    this.textures = new Map();
    this.meshes = new Map();
    this.queue = [];
    this.pending = new Set();
    this.failed = new Map();
    this.activeRequests = 0;
    this.maxConcurrent = MAX_CONCURRENCY;
    this.maxTextures = MAX_TEXTURES;
    this.labelsVisible = false;
    this.disposed = false;
    this.dirty = true;
    this.maxRequestedZ = ROOT_LEVEL;
    this.priorityZ = null;

    this.rootNodes = [this.getNode(ROOT_LEVEL, 0, 0), this.getNode(ROOT_LEVEL, 1, 0)];
  }

  getNode(z, x, y) {
    if (z < ROOT_LEVEL) return null;

    const cols = 2 ** z;
    const rows = 2 ** (z - 1);

    if (x < 0 || x >= cols || y < 0 || y >= rows) return null;

    const key = `${z}/${x}/${y}`;
    const cached = this.nodes.get(key);
    if (cached) return cached;

    const span = 360 / (2 ** z);
    const west = -180 + x * span;
    const east = west + span;
    const north = 90 - y * span;
    const south = north - span;

    const centerLon = (west + east) * 0.5;
    const centerLat = (north + south) * 0.5;
    const center = lonLatToVec3(centerLon, centerLat, 1);
    const angular = span * DEG2RAD;
    const chord = 2 * Math.sin(angular * 0.5);

    const node = {
      z,
      x,
      y,
      key,
      bounds: { west, east, north, south },
      center,
      angular,
      chord,
      sphere: new THREE.Sphere(center, chord * 1.5 + 0.0005)
    };

    this.nodes.set(key, node);
    return node;
  }

  update() {
    if (this.disposed) return;

    this.camera.updateMatrixWorld();

    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(
        this.camera.projectionMatrix,
        this.camera.matrixWorldInverse
      )
    );

    const wanted = [];
    const viewportHeight = this.renderer.domElement.height || window.innerHeight;
    const fovRad = this.camera.fov * DEG2RAD;
    const splitPixels = TILE_SIZE * SPLIT_FACTOR;

    const visit = (node) => {
      if (!node || !frustum.intersectsSphere(node.sphere)) return;

      const distance = this.camera.position.distanceTo(node.center);
      const projectedPixels =
        node.chord * viewportHeight /
        (2 * distance * Math.tan(fovRad * 0.5));

      if (node.z < this.maxLevel && projectedPixels > splitPixels) {
        this.enqueueTexture('img', node);
        for (let dy = 0; dy < 2; dy += 1) {
          for (let dx = 0; dx < 2; dx += 1) {
            visit(this.getNode(node.z + 1, node.x * 2 + dx, node.y * 2 + dy));
          }
        }
      } else {
        wanted.push(node);
        this.enqueueTexture('img', node);
      }
    };

    if (this.projectionMode === 'flat') {
      const flatLevel = Math.min(FLAT_MAP_LEVEL, this.maxLevel);
      const cols = 2 ** flatLevel;
      const rows = 2 ** (flatLevel - 1);
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          const node = this.getNode(flatLevel, x, y);
          if (!node) continue;
          let ancestor = node;
          while (ancestor) {
            this.enqueueTexture('img', ancestor);
            if (ancestor.z <= ROOT_LEVEL) break;
            ancestor = this.getNode(
              ancestor.z - 1,
              Math.floor(ancestor.x / 2),
              Math.floor(ancestor.y / 2)
            );
          }
          wanted.push(node);
          this.enqueueTexture('img', node);
        }
      }
    } else {
      for (const root of this.rootNodes) visit(root);
    }

    this.maxRequestedZ = wanted.reduce(
      (value, node) => Math.max(value, node.z),
      ROOT_LEVEL
    );

    const visible = new Map();

    for (const node of wanted) {
      const loaded = this.findLoadedAncestor('img', node);

      if (loaded) {
        const key = this.textureKey('img', loaded);
        const exact = loaded.key === node.key;
        const existing = visible.get(key);

        if (!existing || (existing.fallback && exact)) {
          visible.set(key, {
            layer: 'img',
            node: loaded,
            fallback: !exact
          });
        }

        if (exact && this.labelsVisible) {
          const labelKey = this.textureKey('cia', node);

          if (this.textures.has(labelKey)) {
            visible.set(labelKey, {
              layer: 'cia',
              node,
              fallback: false
            });
          } else {
            this.enqueueTexture('cia', node);
          }
        }
      }
    }

    for (const [key, info] of visible) {
      this.ensureMesh(key, info);
    }

    for (const key of [...this.meshes.keys()]) {
      if (!visible.has(key)) this.removeMesh(key);
    }

    const now = performance.now();
    for (const key of visible.keys()) {
      const item = this.textures.get(key);
      if (item) item.lastUsed = now;
    }

    this.evictTextures();
    this.emitStatus(visible);
    this.dirty = false;
  }

  textureKey(layer, node) {
    return `${layer}:${node.key}`;
  }

  segmentsForLevel(z) {
    return Math.max(8, 64 >> Math.max(0, z - 2));
  }

  ensureMesh(key, info) {
    const item = this.textures.get(key);
    if (!item) return;

    const heightTile = info.layer === 'img' ? getTerrainBumpTile(info.node) : null;
    let object = this.meshes.get(key);

    if (!object) {
      const geometry = createPatchGeometry(
        info.node,
        1,
        this.segmentsForLevel(info.node.z)
      );

      if (info.layer === 'img') {
        const group = new THREE.Group();
        const landMesh = new THREE.Mesh(
          geometry,
          createTileMaterial(item.texture, 'land', heightTile, {
            fadeAntarctica: info.node.bounds.south <= -55
          })
        );
        const oceanMesh = new THREE.Mesh(
          geometry,
          createTileMaterial(item.texture, 'ocean', heightTile)
        );

        landMesh.userData.layer = 'land';
        oceanMesh.userData.layer = 'ocean';
        landMesh.frustumCulled = false;
        oceanMesh.frustumCulled = false;
        landMesh.renderOrder = 0;
        oceanMesh.renderOrder = 0;
        oceanMesh.visible = oceanTileMeshesVisible;

        group.add(landMesh, oceanMesh);

        group.userData.geometry = geometry;
        group.userData.oceanMesh = oceanMesh;
        object = group;
      } else {
        object = new THREE.Mesh(
          geometry,
          createTileLabelMaterial(item.texture)
        );
        object.renderOrder = 2;
        object.frustumCulled = false;
      }

      object.matrixAutoUpdate = false;
      this.scene.add(object);
      this.meshes.set(key, object);
    }

    const scale = info.layer === 'img'
      ? (info.fallback ? 0.9999 : 1)
      : 1.0015;

    object.scale.setScalar(scale);
    object.updateMatrix();
  }

  removeMesh(key) {
    const object = this.meshes.get(key);
    if (!object) return;

    this.scene.remove(object);

    if (object.isGroup) {
      for (const child of object.children) {
        child.material?.dispose();
      }
      object.userData.geometry?.dispose();
    } else {
      object.geometry?.dispose();
      object.material?.dispose();
    }

    this.meshes.delete(key);
  }
  enqueueTexture(layer, node) {
    const key = this.textureKey(layer, node);
    const failedAt = this.failed.get(key);

    if (
      this.disposed ||
      this.textures.has(key) ||
      this.pending.has(key) ||
      (failedAt && performance.now() - failedAt < 5000)
    ) {
      return;
    }

    this.pending.add(key);
    this.queue.push({ layer, node, key });
    this.dirty = true;
    this.pump();
  }

  pump() {
    while (
      !this.disposed &&
      this.activeRequests < this.maxConcurrent &&
      this.queue.length > 0
    ) {
      let nextIndex = 0;
      for (let index = 1; index < this.queue.length; index += 1) {
        const candidate = this.queue[index];
        const current = this.queue[nextIndex];

        if (this.priorityZ !== null) {
          const candidatePreferred = candidate.node.z === this.priorityZ;
          const currentPreferred = current.node.z === this.priorityZ;
          if (candidatePreferred !== currentPreferred) {
            if (candidatePreferred) nextIndex = index;
            continue;
          }
        }

        if (candidate.node.z > current.node.z) {
          nextIndex = index;
        }
      }
      const [job] = this.queue.splice(nextIndex, 1);
      this.activeRequests += 1;

      loadTile(job.layer, job.node.z, job.node.x, job.node.y, this.key)
        .then((bitmap) => {
          if (this.disposed) {
            bitmap.close?.();
            return;
          }

          const texture = bitmapToTexture(bitmap, this.renderer);
          this.textures.set(job.key, {
            texture,
            lastUsed: performance.now()
          });
          this.dirty = true;
        })
        .catch((error) => {
          this.failed.set(job.key, performance.now());
          if (!this.disposed) {
            console.warn(`瓦片加载失败 ${job.layer} ${job.node.key}`, error);
          }
        })
        .finally(() => {
          this.pending.delete(job.key);
          this.activeRequests -= 1;
          if (!this.disposed) this.pump();
        });
    }
  }

  findLoadedAncestor(layer, node) {
    let current = node;

    while (current) {
      if (this.textures.has(this.textureKey(layer, current))) {
        return current;
      }

      if (current.z <= ROOT_LEVEL) return null;

      current = this.getNode(
        current.z - 1,
        Math.floor(current.x / 2),
        Math.floor(current.y / 2)
      );
    }

    return null;
  }

  evictTextures() {
    if (this.textures.size <= this.maxTextures) return;

    const entries = [...this.textures.entries()].sort(
      (a, b) => a[1].lastUsed - b[1].lastUsed
    );

    for (const [key, item] of entries) {
      if (this.textures.size <= this.maxTextures) break;
      if (this.meshes.has(key)) continue;

      this.textures.delete(key);
      item.texture.dispose();
    }
  }

  emitStatus(visible) {
    const imageEntries = [...visible.entries()].filter(
      ([, info]) => info.layer === 'img'
    );

    const maxZ = imageEntries.reduce(
      (value, [, info]) => Math.max(value, info.node.z),
      0
    );

    const loading = this.pending.size;

    if (imageEntries.length === 0 && loading === 0) {
      this.onStatus?.('未加载到瓦片：请用 http://127.0.0.1:4173 打开，并检查天地图 Key / 网络');
      return;
    }

    this.onStatus?.(
      `动态瓦片 · d${this.camera.position.length().toFixed(2)} · z${maxZ}/${this.maxRequestedZ} · 显示 ${imageEntries.length} 张` +
      `${loading > 0 ? ` · 加载 ${loading}` : ''}` +
      `${this.failed.size > 0 ? ` · 失败 ${this.failed.size}` : ''}` +
      ` · 缓存 ${this.textures.size}`
    );
  }

  setLabelsVisible(visible) {
    this.labelsVisible = visible;
    this.dirty = true;

    if (!visible) {
      for (const key of [...this.meshes.keys()]) {
        if (key.startsWith('cia:')) this.removeMesh(key);
      }
    }
  }

  updateMaterials(settings) {
    for (const object of this.meshes.values()) {
      if (!object.isGroup) continue;

      for (const child of object.children) {
        const layer = child.userData.layer;
        const layerSettings = settings[layer];
        const material = child.material;

        if (
          !layerSettings ||
          !material ||
          !material.isMeshPhysicalMaterial
        ) {
          continue;
        }

        material.roughness = layerSettings.roughness;
        material.specularIntensity = layerSettings.specularIntensity;
        material.envMapIntensity = layerSettings.reflectionIntensity;
      }
    }
  }
  prepareFlatLevel(level, onProgress) {
    // A deep globe zoom can leave many queued tile requests. They would starve
    // the flat z4 tiles, so drop not-yet-started work and prioritise this level.
    for (const job of this.queue) this.pending.delete(job.key);
    this.queue.length = 0;
    this.priorityZ = level;

    const cols = 2 ** level;
    const rows = 2 ** (level - 1);
    const keys = [];

    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const node = this.getNode(level, x, y);
        if (!node) continue;

        keys.push(this.textureKey('img', node));
        this.enqueueTexture('img', node);

        if (this.labelsVisible) {
          keys.push(this.textureKey('cia', node));
          this.enqueueTexture('cia', node);
        }
      }
    }

    this.suppressStatus = true;

    return new Promise((resolve) => {
      let settled = false;
      let timeoutId = null;

      const finish = (timedOut) => {
        if (settled) return;
        settled = true;
        if (timeoutId !== null) window.clearTimeout(timeoutId);
        this.priorityZ = null;
        this.suppressStatus = false;
        resolve({ timedOut, total: keys.length });
      };

      // Do not leave the UI stuck on “准备中…” when tiles are slow or fail.
      // The flat view can start with the already loaded ancestors and refine
      // in the background as the remaining z4 tiles arrive.
      timeoutId = window.setTimeout(() => finish(true), 5000);

      const check = () => {
        if (settled) return;
        if (this.disposed) {
          finish(true);
          return;
        }

        const done = keys.filter(
          (key) => this.textures.has(key) || this.failed.has(key)
        ).length;

        onProgress?.(done, keys.length);

        if (done >= keys.length) {
          finish(false);
          return;
        }

        window.setTimeout(check, 120);
      };

      check();
    });
  }
  setProjectionMode(mode) {
    this.projectionMode = mode;
    this.failed.clear();
    this.dirty = true;
    this.update();
  }

  setMaxLevel(level) {
    this.maxLevel = level;
    this.failed.clear();
    this.dirty = true;
  }

  dispose() {
    this.disposed = true;
    this.queue.length = 0;

    for (const object of this.meshes.values()) {
      this.scene.remove(object);

      if (object.isGroup) {
        for (const child of object.children) {
          child.material?.dispose();
        }
        object.userData.geometry?.dispose();
      } else {
        object.geometry?.dispose();
        object.material?.dispose();
      }
    }

    this.meshes.clear();

    for (const item of this.textures.values()) {
      item.texture.dispose();
    }

    this.textures.clear();
    this.pending.clear();
    this.failed.clear();
    this.nodes.clear();
  }
}
function prepareGlobalTexture(texture) {
  const applySettings = (target) => {
    target.colorSpace = THREE.SRGBColorSpace;
    target.flipY = true;
    target.wrapS = THREE.RepeatWrapping;
    target.wrapT = THREE.ClampToEdgeWrapping;
    target.minFilter = THREE.LinearMipmapLinearFilter;
    target.magFilter = THREE.LinearFilter;
    target.generateMipmaps = true;
    target.anisotropy = renderer.capabilities.getMaxAnisotropy();
    target.needsUpdate = true;
  };

  applySettings(texture);

  const image = texture.image;
  const maxTextureSize = Math.min(
    GLOBAL_TEXTURE_MAX_WIDTH,
    renderer.capabilities.maxTextureSize
  );
  if (
    image &&
    (image.width > maxTextureSize || image.height > maxTextureSize)
  ) {
    const scale = Math.min(
      maxTextureSize / image.width,
      maxTextureSize / image.height
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(image.width * scale));
    canvas.height = Math.max(1, Math.floor(image.height * scale));
    canvas.getContext('2d').drawImage(
      image,
      0,
      0,
      canvas.width,
      canvas.height
    );

    texture.dispose();
    const scaled = new THREE.CanvasTexture(canvas);
    applySettings(scaled);
    return scaled;
  }

  return texture;
}

async function loadGlobalTexture() {
  const loader = new THREE.TextureLoader();
  let lastError = null;

  for (const source of GLOBAL_TEXTURE_URLS) {
    try {
      const url = `${encodeURI(source)}?v=20261021-002`;
      const texture = await loader.loadAsync(url);
      return prepareGlobalTexture(texture);
    } catch (error) {
      lastError = error;
      console.warn('全球贴图加载失败，尝试下一张', source, error);
    }
  }

  throw lastError || new Error('全球贴图加载失败');
}

class GlobalTextureGlobe {
  constructor({ scene, camera, renderer, texture, onStatus }) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.texture = texture;
    this.onStatus = onStatus;
    this.projectionMode = 'globe';
    this.dirty = false;
    this.disposed = false;
    this.priorityZ = null;
    this.maxRequestedZ = 0;
    this.failed = new Map();
    this.meshes = new Map();
    this.labelsVisible = false;

    const worldNode = {
      bounds: { west: -180, east: 180, north: 90, south: -90 }
    };
    const antarcticaNode = {
      bounds: { west: -180, east: 180, north: -60, south: -90 }
    };

    this.geometry = createPatchGeometry(
      worldNode,
      1,
      GLOBAL_TEXTURE_SEGMENTS
    );
    this.capGeometry = createPatchGeometry(
      antarcticaNode,
      1,
      GLOBAL_TEXTURE_ANTARCTICA_SEGMENTS
    );
    this.setGlobalUv(this.geometry);
    this.setGlobalUv(this.capGeometry);

    this.landMaterial = createTileMaterial(this.texture, 'land', null, {
      discardAntarctica: true
    });
    this.oceanMaterial = createTileMaterial(this.texture, 'ocean', null);
    this.capMaterial = createTileMaterial(this.texture, 'land', null, {
      fadeAntarctica: true,
      fadeWholeAntarctica: true
    });

    this.landMesh = new THREE.Mesh(this.geometry, this.landMaterial);
    this.oceanMesh = new THREE.Mesh(this.geometry, this.oceanMaterial);
    this.capMesh = new THREE.Mesh(this.capGeometry, this.capMaterial);

    for (const mesh of [this.landMesh, this.oceanMesh, this.capMesh]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 0;
    }

    this.landMesh.userData.layer = 'land';
    this.oceanMesh.userData.layer = 'ocean';
    this.capMesh.userData.layer = 'land';

    this.group = new THREE.Group();
    this.group.add(this.landMesh, this.oceanMesh, this.capMesh);
    this.group.userData.geometry = this.geometry;
    this.group.userData.oceanMesh = this.oceanMesh;
    this.meshes.set('global', this.group);
    this.scene.add(this.group);
    this.updateStatus();
  }

  setGlobalUv(geometry) {
    const maskUv = geometry.getAttribute('aMaskUv');
    const uv = geometry.getAttribute('uv');

    for (let index = 0; index < uv.count; index += 1) {
      uv.setXY(index, maskUv.getX(index), maskUv.getY(index));
    }

    uv.needsUpdate = true;
  }

  updateStatus() {
    const image = this.texture?.image;
    const size = image ? `${image.width}×${image.height}` : '单张纹理';
    this.onStatus?.(`全球贴图 · ${size} · 1 张 · 3 个网格`);
  }

  update() {
    this.dirty = false;
  }

  setProjectionMode(mode) {
    this.projectionMode = mode;
    this.updateStatus();
  }

  setLabelsVisible(visible) {
    this.labelsVisible = visible;
  }

  setMaxLevel() {}

  prepareFlatLevel() {
    return Promise.resolve({ timedOut: false, total: 0 });
  }

  updateMaterials(settings) {
    for (const child of this.group.children) {
      const layerSettings = settings[child.userData.layer];
      const material = child.material;

      if (
        !layerSettings ||
        !material ||
        !material.isMeshPhysicalMaterial
      ) {
        continue;
      }

      material.roughness = layerSettings.roughness;
      material.specularIntensity = layerSettings.specularIntensity;
      material.envMapIntensity = layerSettings.reflectionIntensity;
    }
  }

  dispose() {
    this.disposed = true;
    this.scene.remove(this.group);
    this.geometry.dispose();
    this.capGeometry.dispose();
    this.landMaterial.dispose();
    this.oceanMaterial.dispose();
    this.capMaterial.dispose();
    this.texture.dispose();
    this.meshes.clear();
  }
}

async function startGlobe(level, tk) {
  if (building || mapModePreparing) return;

  const useGlobalTexture = useGlobalTextureInput?.checked ?? true;

  building = true;
  startButton.disabled = true;
  errorText.textContent = '';
  keyPanel.classList.add('hidden');
  setLoading(true);
  progressBar.style.width = '100%';
  loadingTitle.textContent = useGlobalTexture
    ? '正在加载全球贴图'
    : '正在连接天地图';
  progressText.textContent = useGlobalTexture
    ? '正在加载全球贴图…'
    : '正在验证天地图 Key…';
  statusText.textContent = progressText.textContent;

  try {
    let globalTexture = null;

    if (useGlobalTexture) {
      globalTexture = await loadGlobalTexture();
    } else {
      const probe = await loadTile('img', ROOT_LEVEL, 0, 0, tk);
      probe.close?.();

      progressText.textContent = '正在加载地形高度贴图…';
      statusText.textContent = '正在加载地形高度贴图…';
      await loadTerrainHeightTexture();
    }

    if (tileGlobe) {
      tileGlobe.dispose();
      tileGlobe = null;
    }

    tileGlobe = useGlobalTexture
      ? new GlobalTextureGlobe({
          scene,
          camera,
          renderer,
          texture: globalTexture,
          onStatus: setSceneStatus
        })
      : new TileGlobe({
          scene,
          camera,
          renderer,
          key: tk,
          maxLevel: level,
          onStatus: setSceneStatus
        });

    const initialMorph = mapMode === 'flat' ? 1 : 0;
    tileGlobe.setProjectionMode(mapMode);
    gradientUniforms.uMorph.value = initialMorph;
    baseGlobe.visible = mapMode === 'globe';
    setHaloGlobalFade(mapMode === 'globe' ? 1 : 0);

    if (mapMode === 'flat') {
      controls.target.copy(mapFlatCameraTarget);
      camera.position.copy(mapFlatCameraPosition);
    }

    configureControlsForMode(mapMode);
    controls.enabled = true;
    tileGlobe.setLabelsVisible(labelsEnabled);
    applyScanSettings();
    applyOrbitSettings();
    applySurfacePointsSettings();
    applyPopulationVisibility();
    if (labelButton) {
      labelButton.textContent = labelsEnabled ? '隐藏注记' : '显示注记';
    }
    setLoading(false);
    tileGlobe.dirty = true;
    tileGlobe.update();
  } catch (error) {
    console.error(error);
    setLoading(false);
    keyPanel.classList.remove('hidden');
    showError(error.message || String(error));
  } finally {
    building = false;
    startButton.disabled = false;
  }
}

function resetDownloadResult() {
  if (downloadResultUrl) {
    URL.revokeObjectURL(downloadResultUrl);
    downloadResultUrl = null;
  }

  if (downloadProgressLink) {
    downloadProgressLink.href = '#';
    downloadProgressLink.classList.add('hidden');
  }
}

function showDownloadProgress(done, total, label = '正在下载天地图 8K 贴图') {
  if (!downloadProgress) return;
  const percent = total > 0 ? Math.min(100, (done / total) * 100) : 0;
  downloadProgress.classList.remove('hidden');
  downloadProgressLabel.textContent = label;
  downloadProgressValue.textContent = `${done} / ${total}`;
  downloadProgressBar.style.width = `${percent}%`;
}

function hideDownloadProgress(delay = 0) {
  if (!downloadProgress) return;
  window.setTimeout(() => downloadProgress.classList.add('hidden'), delay);
}

function createMosaicCanvas(preferredWidth, preferredHeight) {
  const attempts = [
    { width: preferredWidth, height: preferredHeight, scale: 1 },
    {
      width: Math.max(1, Math.floor(preferredWidth / 2)),
      height: Math.max(1, Math.floor(preferredHeight / 2)),
      scale: 0.5
    }
  ];

  for (const attempt of attempts) {
    const canvas = document.createElement('canvas');
    canvas.width = attempt.width;
    canvas.height = attempt.height;
    const context = canvas.getContext('2d', {
      alpha: false,
      desynchronized: true
    });

    if (context) {
      return { canvas, context, scale: attempt.scale };
    }
  }

  throw new Error('浏览器无法创建用于拼接的 Canvas');
}

function canvasToJpegBlob(canvas) {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', 0.92);
  });
}

async function downloadTiandituGlobalTexture() {
  const tk = keyInput.value.trim() || currentKey || DEFAULT_TIANDITU_KEY;

  if (!tk) {
    setSceneStatus('请先填写天地图 Key');
    return;
  }

  if (downloadGlobalTextureButton.disabled) return;

  const level = 5;
  const tileSize = 256;
  const cols = 2 ** level;
  const rows = 2 ** (level - 1);
  const width = cols * tileSize;
  const height = rows * tileSize;
  const total = cols * rows;
  let mosaic;

  try {
    mosaic = createMosaicCanvas(width, height);
  } catch (error) {
    const message = error?.message || String(error);
    setSceneStatus(`8K 贴图拼接画布创建失败：${message}`);
    showDownloadProgress(0, total, '无法创建 8K 拼接画布');
    hideDownloadProgress(8000);
    return;
  }

  const {
    canvas,
    context,
    scale: mosaicScale
  } = mosaic;
  context.fillStyle = '#000000';
  context.fillRect(0, 0, canvas.width, canvas.height);

  let nextIndex = 0;
  let completed = 0;
  let batchSource = null;
  const failedTiles = [];
  resetDownloadResult();
  downloadGlobalTextureButton.disabled = true;
  downloadGlobalTextureButton.textContent = `0 / ${total}`;
  showDownloadProgress(0, total);
  setSceneStatus(`正在下载天地图 8K 贴图 · 0/${total}`);

  const worker = async () => {
    while (nextIndex < total) {
      const index = nextIndex;
      nextIndex += 1;
      const x = index % cols;
      const y = Math.floor(index / cols);
      let bitmap = null;
      let lastError = null;

      for (let attempt = 0; attempt < 3 && !bitmap; attempt += 1) {
        try {
          const tileOptions = attempt === 0 && batchSource
            ? { timeoutMs: 10000, source: batchSource }
            : { timeoutMs: 10000 };
          bitmap = await loadTile('img', level, x, y, tk, tileOptions);
        } catch (error) {
          lastError = error;
          if (attempt < 2) {
            await new Promise((resolve) =>
              window.setTimeout(resolve, 350 * (attempt + 1))
            );
          }
        }
      }

      if (!bitmap) {
        failedTiles.push({ x, y, error: lastError });
        completed += 1;
        downloadGlobalTextureButton.textContent = `${completed} / ${total}`;
        showDownloadProgress(completed, total);
        continue;
      }

      context.drawImage(
        bitmap,
        x * tileSize * mosaicScale,
        y * tileSize * mosaicScale,
        tileSize * mosaicScale,
        tileSize * mosaicScale
      );
      bitmap.close?.();
      completed += 1;

      downloadGlobalTextureButton.textContent = `${completed} / ${total}`;
      showDownloadProgress(completed, total);
      setSceneStatus(`正在下载天地图 8K 贴图 · ${completed}/${total}`);
    }
  };

  try {
    const probe = await loadTile(
      'img',
      level,
      Math.floor(cols / 2),
      Math.floor(rows / 2),
      tk,
      { timeoutMs: 10000 }
    );
    probe.close?.();
    batchSource = lastTileSource;

    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () => worker())
    );
    const failed = results.find((result) => result.status === 'rejected');

    if (failed) throw failed.reason;
    if (failedTiles.length >= total) {
      throw new Error('全部瓦片下载失败');
    }

    if (failedTiles.length > 0 && failedTiles.length <= 32) {
      const retryList = failedTiles.splice(0);
      showDownloadProgress(
        total,
        total,
        `正在重试 ${retryList.length} 张失败瓦片…`
      );

      for (const item of retryList) {
        try {
          const bitmap = await loadTile(
            'img',
            level,
            item.x,
            item.y,
            tk,
            { timeoutMs: 15000 }
          );
          context.drawImage(
            bitmap,
            item.x * tileSize * mosaicScale,
            item.y * tileSize * mosaicScale,
            tileSize * mosaicScale,
            tileSize * mosaicScale
          );
          bitmap.close?.();
        } catch {
          failedTiles.push(item);
        }
      }
    }

    showDownloadProgress(total, total, '正在编码 JPEG…');
    let blob = await canvasToJpegBlob(canvas);
    let outputScale = mosaicScale;

    if (!blob && canvas.width > 4096) {
      const fallback = document.createElement('canvas');
      fallback.width = Math.max(1, Math.floor(canvas.width / 2));
      fallback.height = Math.max(1, Math.floor(canvas.height / 2));
      const fallbackContext = fallback.getContext('2d', { alpha: false });
      if (fallbackContext) {
        fallbackContext.drawImage(
          canvas,
          0,
          0,
          fallback.width,
          fallback.height
        );
        blob = await canvasToJpegBlob(fallback);
        outputScale *= 0.5;
      }
    }

    if (!blob) throw new Error('无法生成 JPEG');

    downloadResultUrl = URL.createObjectURL(blob);
    const resolutionName = outputScale >= 1 ? '8k' : '4k';
    const fileName = failedTiles.length > 0
      ? `tianditu-global-${resolutionName}-partial.jpg`
      : `tianditu-global-${resolutionName}.jpg`;
    downloadProgressLink.href = downloadResultUrl;
    downloadProgressLink.download = fileName;
    downloadProgressLink.classList.remove('hidden');
    downloadProgressLink.click();

    const resolutionText = outputScale >= 1 ? '8192×4096' : '4096×2048';
    const resultLabel = failedTiles.length > 0
      ? `已生成 ${resolutionText}，${failedTiles.length} 张瓦片失败，可点击下方链接保存`
      : `已生成 ${resolutionText} 贴图，可点击下方链接保存`;
    setSceneStatus(
      failedTiles.length > 0
        ? `已生成 ${resolutionText} 贴图（${failedTiles.length} 张瓦片失败）`
        : `已生成 ${resolutionText} 天地图全球贴图`
    );
    showDownloadProgress(total, total, resultLabel);
  } catch (error) {
    console.error(error);
    const message = error?.message || String(error);
    console.error('8K 贴图生成失败', error, failedTiles);
    setSceneStatus(`天地图 8K 贴图下载失败：${message}`);
    showDownloadProgress(
      completed,
      total,
      failedTiles.length > 0
        ? `${failedTiles.length} 张瓦片失败，无法完成拼接`
        : `下载失败：${message}`
    );
    hideDownloadProgress(8000);
  } finally {
    downloadGlobalTextureButton.disabled = false;
    downloadGlobalTextureButton.textContent = '下载8K贴图';
  }
}

async function export4K() {
  if (!tileGlobe) {
    setSceneStatus('请先生成地球');
    return;
  }

  const previousSize = renderer.getSize(new THREE.Vector2());
  const previousPixelRatio = renderer.getPixelRatio();
  const previousAspect = camera.aspect;

  exportButton.disabled = true;
  setSceneStatus('正在渲染 3840×2160…');

  try {
    renderer.setPixelRatio(1);
    renderer.setSize(3840, 2160, false);
    camera.aspect = 3840 / 2160;
    camera.updateProjectionMatrix();
    updateLightRig();
    tileGlobe.dirty = true;
    tileGlobe.update();
    updateOceanDetailLayer();
    updateHaloOuterLayer();
    renderSceneFrame();

    const blob = await new Promise((resolve) => {
      renderer.domElement.toBlob(resolve, 'image/png');
    });

    if (!blob) throw new Error('无法生成 PNG');

    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = `tianditu-earth-4k-${Date.now()}.png`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSceneStatus('已导出 3840×2160 PNG');
  } catch (error) {
    console.error(error);
    setSceneStatus('4K 导出失败');
  } finally {
    renderer.setPixelRatio(previousPixelRatio);
    renderer.setSize(previousSize.x, previousSize.y, false);
    camera.aspect = previousAspect;
    camera.updateProjectionMatrix();
    updateOceanDetailLayer();
    updateHaloOuterLayer();
    renderSceneFrame();
    exportButton.disabled = false;
  }
}

function hashString(value) {
  let hash = 5381;

  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash) ^ value.charCodeAt(i);
  }

  return (hash >>> 0).toString(36);
}
let lastTileSource = null;

async function loadTile(layer, z, x, y, tk, options = {}) {
  const cacheKey = `tianditu-cache/${hashString(tk)}/${layer}-c/${z}/${x}/${y}`;
  const proxyUrl = `/api/tianditu?z=${z}&x=${x}&y=${y}&layer=${layer}&matrixSet=c&tk=${encodeURIComponent(tk)}`;
  const sub = (x + y) % 8;
  const directUrl =
    `https://t${sub}.tianditu.gov.cn/${layer}_c/wmts?` +
    `SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0` +
    `&LAYER=${layer}&STYLE=default&TILEMATRIXSET=c&FORMAT=tiles` +
    `&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}` +
    `&tk=${encodeURIComponent(tk)}`;

  let response = null;

  if ('caches' in window) {
    try {
      const cache = await caches.open(CACHE_NAME);
      response = await cache.match(cacheKey);
    } catch {
      response = null;
    }
  }

  if (!response) {
    let lastError = null;
    let candidates;

    if (options.source === 'proxy') {
      candidates = [proxyUrl];
    } else if (options.source === 'direct') {
      candidates = [directUrl];
    } else {
      candidates = options.preferProxy
        ? [proxyUrl, directUrl]
        : [directUrl, proxyUrl];
    }
    const timeoutMs = Number(options.timeoutMs) || 15000;

    for (const candidate of candidates) {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

      try {
        let result;

        try {
          result = await fetch(candidate, {
            credentials: 'omit',
            mode: 'cors',
            signal: controller.signal
          });
        } finally {
          window.clearTimeout(timeoutId);
        }

        if (!result.ok) {
          lastError = new Error(`HTTP ${result.status}`);
          continue;
        }

        const contentType = result.headers.get('content-type') || '';
        if (!contentType.startsWith('image/')) {
          lastError = new Error(`not image: ${contentType || 'unknown'}`);
          continue;
        }

        response = result;
        lastTileSource = candidate === proxyUrl ? 'proxy' : 'direct';
        break;
      } catch (error) {
        lastError = error;
      }
    }

    if (!response) {
      throw new Error(
        `瓦片加载失败：${z}/${x}/${y}（${lastError ? lastError.message : 'network'}）`
      );
    }

    if ('caches' in window) {
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(cacheKey, response.clone());
      } catch {
        // Ignore cache quota errors.
      }
    }
  }

  if (!response.ok) {
    throw new Error(`瓦片加载失败：${z}/${x}/${y}（HTTP ${response.status}）`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.startsWith('image/')) {
    throw new Error(`瓦片返回的不是图片：${contentType || 'unknown'}`);
  }

  const blob = await response.blob();
  return createImageBitmap(blob);
}

function bitmapToTexture(bitmap, renderer) {
  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = bitmap.width;
  tileCanvas.height = bitmap.height;

  const context = tileCanvas.getContext('2d');
  context.drawImage(bitmap, 0, 0);
  bitmap.close?.();

  const texture = new THREE.CanvasTexture(tileCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;

  return texture;
}

function wrapLongitudeDelta(delta) {
  return ((delta + 180) % 360 + 360) % 360 - 180;
}

function seamLonAtLat(lat) {
  return FLAT_SEAM_LON;
}

function getSeamSignedOffset(lon, lat) {
  return wrapLongitudeDelta(lon - seamLonAtLat(lat));
}

function findSeamCrossing(lon1, lat1, lon2, lat2) {
  const seam1 = seamLonAtLat(lat1);
  const seam2 = seamLonAtLat(lat2);
  const lonDelta = wrapLongitudeDelta(lon2 - lon1);
  const relative1 = wrapLongitudeDelta(lon1 - seam1);
  // Keep the second endpoint on the same longitude branch as the first.
  const relative2 = relative1 + lonDelta - (seam2 - seam1);
  const epsilon = 1e-7;

  if (
    !((relative1 < -epsilon && relative2 > epsilon) ||
      (relative1 > epsilon && relative2 < -epsilon))
  ) {
    return null;
  }

  let low = 0;
  let high = 1;
  const curveValue = (t) => {
    const lat = lat1 + (lat2 - lat1) * t;
    return relative1 + lonDelta * t - (seamLonAtLat(lat) - seam1);
  };

  for (let iteration = 0; iteration < 18; iteration += 1) {
    const middle = (low + high) * 0.5;
    if (curveValue(middle) * relative1 <= 0) high = middle;
    else low = middle;
  }

  const lat = lat1 + (lat2 - lat1) * (low + high) * 0.5;
  return {
    lon: seamLonAtLat(lat),
    lat,
    startSeamSide: relative1 < 0 ? 1 : -1,
    endSeamSide: relative2 < 0 ? 1 : -1
  };
}

function createPatchGeometry(node, radius, segments) {
  const { west, east, north, south } = node.bounds;
  const positions = [];
  const normals = [];
  const uvs = [];
  const maskUvs = [];
  const flatPositions = [];
  const indices = [];
  const seamEpsilon = 1e-6;

  const addVertex = (lon, lat, flatX) => {
    const point = lonLatToVec3(lon, lat, radius);
    const normal = point.clone().normalize();
    const u = (lon - west) / (east - west);
    const v = (north - lat) / (north - south);
    const index = positions.length / 3;

    positions.push(point.x, point.y, point.z);
    normals.push(normal.x, normal.y, normal.z);
    uvs.push(u, 1 - v);
    maskUvs.push((lon + 180) / 360, (lat + 90) / 180);
    flatPositions.push(flatX, latToFlatY(lat), 0);
    return index;
  };

  const addPolygon = (polygon, seamSide = 0, seamOverride = null) => {
    if (polygon.length < 3) return;

    let area = 0;
    for (let index = 0; index < polygon.length; index += 1) {
      const current = polygon[index];
      const next = polygon[(index + 1) % polygon.length];
      area += current.lon * next.lat - next.lon * current.lat;
    }
    if (Math.abs(area) < 1e-10) return;

    const first = positions.length / 3;
    for (const vertex of polygon) {
      const seamLon = seamOverride === null
        ? seamLonAtLat(vertex.lat)
        : seamOverride;
      const onSeam =
        vertex.onSeam ||
        Math.abs(wrapLongitudeDelta(vertex.lon - seamLon)) < seamEpsilon;
      const flatX = seamSide !== 0 && onSeam
        ? seamSide
        : lonToFlatX(vertex.lon, vertex.lat, seamOverride);
      addVertex(vertex.lon, vertex.lat, flatX);
    }

    for (let index = 1; index < polygon.length - 1; index += 1) {
      indices.push(first, first + index, first + index + 1);
    }
  };

  const addPolygonMapped = (polygon, mapper) => {
    if (polygon.length < 3) return;

    let area = 0;
    for (let index = 0; index < polygon.length; index += 1) {
      const current = polygon[index];
      const next = polygon[(index + 1) % polygon.length];
      area += current.lon * next.lat - next.lon * current.lat;
    }
    if (Math.abs(area) < 1e-10) return;

    const first = positions.length / 3;
    for (const vertex of polygon) {
      addVertex(vertex.lon, vertex.lat, mapper(vertex.lon));
    }

    for (let index = 1; index < polygon.length - 1; index += 1) {
      indices.push(first, first + index, first + index + 1);
    }
  };

  const seamOffsetNear = (lon, lat, referenceOffset, seamOverride = null) => {
    const seamLon = seamOverride === null ? seamLonAtLat(lat) : seamOverride;
    const rawOffset = lon - seamLon;
    return rawOffset - 360 * Math.round((rawOffset - referenceOffset) / 360);
  };

  const intersectSeam = (start, end, referenceOffset, seamOverride = null) => {
    const startValue = seamOffsetNear(
      start.lon,
      start.lat,
      referenceOffset,
      seamOverride
    );
    const endValue = seamOffsetNear(
      end.lon,
      end.lat,
      referenceOffset,
      seamOverride
    );
    const lonDelta = wrapLongitudeDelta(end.lon - start.lon);

    if (Math.abs(startValue) < seamEpsilon) {
      return { lon: start.lon, lat: start.lat, onSeam: true };
    }
    if (Math.abs(endValue) < seamEpsilon) {
      return { lon: end.lon, lat: end.lat, onSeam: true };
    }

    let low = 0;
    let high = 1;
    for (let iteration = 0; iteration < 16; iteration += 1) {
      const middle = (low + high) * 0.5;
      const lon = start.lon + lonDelta * middle;
      const lat = start.lat + (end.lat - start.lat) * middle;
      const value = seamOffsetNear(
        lon,
        lat,
        referenceOffset,
        seamOverride
      );
      if ((value < 0) === (startValue < 0)) low = middle;
      else high = middle;
    }

    const lat = start.lat + (end.lat - start.lat) * (low + high) * 0.5;
    return {
      lon: seamOverride === null ? seamLonAtLat(lat) : seamOverride,
      lat,
      onSeam: true
    };
  };

  const clipToSide = (polygon, keepEast, referenceOffset, seamOverride = null) => {
    const result = [];

    for (let index = 0; index < polygon.length; index += 1) {
      const start = polygon[(index + polygon.length - 1) % polygon.length];
      const end = polygon[index];
      const startValue = seamOffsetNear(
        start.lon,
        start.lat,
        referenceOffset,
        seamOverride
      );
      const endValue = seamOffsetNear(
        end.lon,
        end.lat,
        referenceOffset,
        seamOverride
      );
      const startInside = keepEast
        ? startValue >= -seamEpsilon
        : startValue <= seamEpsilon;
      const endInside = keepEast
        ? endValue >= -seamEpsilon
        : endValue <= seamEpsilon;

      if (endInside) {
        if (!startInside) {
          result.push(
            intersectSeam(start, end, referenceOffset, seamOverride)
          );
        }
        result.push(end);
      } else if (startInside) {
        result.push(
          intersectSeam(start, end, referenceOffset, seamOverride)
        );
      }
    }

    return result;
  };

  const cellCrossesSeam = (
    lonWest,
    lonEast,
    latNorth,
    latSouth,
    referenceOffset,
    seamOverride = null
  ) => {
    const latitudes = [
      latNorth,
      (latNorth * 3 + latSouth) * 0.25,
      (latNorth + latSouth) * 0.5,
      (latNorth + latSouth * 3) * 0.25,
      latSouth
    ];
    const longitudes = [lonWest, (lonWest + lonEast) * 0.5, lonEast];
    let minimum = Infinity;
    let maximum = -Infinity;

    for (const lat of latitudes) {
      for (const lon of longitudes) {
        const value = seamOffsetNear(
          lon,
          lat,
          referenceOffset,
          seamOverride
        );
        minimum = Math.min(minimum, value);
        maximum = Math.max(maximum, value);
      }
    }

    return minimum <= seamEpsilon && maximum >= -seamEpsilon;
  };
  for (let iy = 0; iy < segments; iy += 1) {
    const topV = iy / segments;
    const bottomV = (iy + 1) / segments;
    const latNorth = north + (south - north) * topV;
    const latSouth = north + (south - north) * bottomV;

    for (let ix = 0; ix < segments; ix += 1) {
      const leftU = ix / segments;
      const rightU = (ix + 1) / segments;
      const lonWest = west + (east - west) * leftU;
      const lonEast = west + (east - west) * rightU;
      const boundaries = [lonWest];
      if (
        FLAT_SEAM_LON > lonWest + 1e-9 &&
        FLAT_SEAM_LON < lonEast - 1e-9
      ) {
        boundaries.push(FLAT_SEAM_LON);
      }
      boundaries.push(lonEast);

      for (let part = 0; part < boundaries.length - 1; part += 1) {
        const partWest = boundaries[part];
        const partEast = boundaries[part + 1];
        const middleLon = (partWest + partEast) * 0.5;
        const mapper = middleLon < FLAT_SEAM_LON
          ? southWestFlatX
          : southEastFlatX;
        const quad = [
          { lon: partWest, lat: latNorth },
          { lon: partWest, lat: latSouth },
          { lon: partEast, lat: latSouth },
          { lon: partEast, lat: latNorth }
        ];
        addPolygonMapped(quad, mapper);
      }
    }
  }


  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aMaskUv', new THREE.Float32BufferAttribute(maskUvs, 2));
  geometry.setAttribute('aFlatPosition', new THREE.Float32BufferAttribute(flatPositions, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  return geometry;
}
function lonLatToVec3(lon, lat, radius) {
  const phi = (90 - lat) * DEG2RAD;
  const theta = (lon + GLOBE_LON_OFFSET) * DEG2RAD;

  // Negative Z keeps east on the screen-right side when +Y is up.
  return new THREE.Vector3(
    radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    -radius * Math.sin(phi) * Math.sin(theta)
  );
}

function flatXAtSeam(lon, seam) {
  const relative = ((lon - seam) % 360 + 360) % 360;
  return (relative / 180) - 1;
}

function northSlitFlatX(lon) {
  if (lon < FLAT_SEAM_SOUTH_LON - 1e-9) {
    return flatXAtSeam(lon, FLAT_SEAM_SOUTH_LON);
  }
  if (lon <= FLAT_SEAM_SOUTH_LON + 1e-9) {
    return 1;
  }
  if (lon < FLAT_SEAM_NORTH_LON - 1e-9) {
    const t =
      (lon - FLAT_SEAM_SOUTH_LON) /
      (FLAT_SEAM_NORTH_LON - FLAT_SEAM_SOUTH_LON);
    const stripSpan = Math.abs(
      FLAT_SEAM_NORTH_LON - FLAT_SEAM_SOUTH_LON
    ) / 180;
    return 1 - t * stripSpan;
  }
  return flatXAtSeam(lon, FLAT_SEAM_SOUTH_LON);
}

function southWestFlatX(lon) {
  if (lon >= FLAT_SEAM_SOUTH_LON - 1e-9) return 1;
  return flatXAtSeam(lon, FLAT_SEAM_SOUTH_LON);
}

function southEastFlatX(lon) {
  return flatXAtSeam(lon, FLAT_SEAM_SOUTH_LON);
}

function northStripFlatX(lon) {
  const span = Math.abs(FLAT_SEAM_NORTH_LON - FLAT_SEAM_SOUTH_LON) / 180;
  if (lon <= FLAT_SEAM_SOUTH_LON + 1e-9) return 1;
  if (lon >= FLAT_SEAM_NORTH_LON - 1e-9) return 1 - span;
  const t =
    (lon - FLAT_SEAM_SOUTH_LON) /
    (FLAT_SEAM_NORTH_LON - FLAT_SEAM_SOUTH_LON);
  return 1 - t * span;
}

function lonToFlatX(lon, lat = 0, seamOverride = null) {
  return flatXAtSeam(
    lon,
    seamOverride === null ? FLAT_SEAM_LON : seamOverride
  );
}

function appendMorphLineSegment(
  positions,
  flatPositions,
  lon1,
  lat1,
  lon2,
  lat2,
  radius,
  z
) {
  const pushPoint = (lon, lat, seamSide = 0) => {
    const point = lonLatToVec3(lon, lat, radius);
    positions.push(point.x, point.y, point.z);
    flatPositions.push(
      seamSide !== 0 ? seamSide : lonToFlatX(lon, lat),
      latToFlatY(lat),
      z
    );
  };

  const flatX1 = lonToFlatX(lon1, lat1);
  const flatX2 = lonToFlatX(lon2, lat2);
  const crossing = findSeamCrossing(lon1, lat1, lon2, lat2);

  if (!crossing) {
    if (Math.abs(flatX2 - flatX1) > 0.5) return;
    pushPoint(lon1, lat1);
    pushPoint(lon2, lat2);
    return;
  }

  // Keep each side only when its endpoints stay close in flat-map space.
  // This removes a long cross-plane segment when the other endpoint lies
  // inside the 20W-10W slit.
  if (Math.abs(flatX1 - crossing.startSeamSide) <= 0.5) {
    pushPoint(lon1, lat1);
    pushPoint(crossing.lon, crossing.lat, crossing.startSeamSide);
  }
  if (Math.abs(crossing.endSeamSide - flatX2) <= 0.5) {
    pushPoint(crossing.lon, crossing.lat, crossing.endSeamSide);
    pushPoint(lon2, lat2);
  }
}
// 经纬线图层已于 2026-10-26 下线（HUD 按钮与设置面板一起删除）。
// 下面这一整段实现保留但不再被任何地方调用，仅作参考；需要恢复时再重新接线。
function readSavedGraticuleSettings() {
  const settings = { ...DEFAULT_GRATICULE_SETTINGS };

  try {
    const raw = localStorage.getItem(GRATICULE_STORAGE_KEY);
    if (raw === '0' || raw === '1') {
      settings.visible = raw === '1';
      return settings;
    }

    const saved = JSON.parse(raw || 'null');
    if (!saved || typeof saved !== 'object') return settings;

    if (typeof saved.visible === 'boolean') settings.visible = saved.visible;
    if (typeof saved.labelsVisible === 'boolean') {
      settings.labelsVisible = saved.labelsVisible;
    }

    const spacing = Number(saved.spacing);
    if (Number.isFinite(spacing)) {
      settings.spacing = Math.round(clampLightValue(spacing, 1, 60));
    }

    if (typeof saved.color === 'string' && /^#[0-9a-f]{6}$/i.test(saved.color)) {
      settings.color = saved.color.toLowerCase();
    }

    if (
      typeof saved.fillColor === 'string' &&
      /^#[0-9a-f]{6}$/i.test(saved.fillColor)
    ) {
      settings.fillColor = saved.fillColor.toLowerCase();
    }

    if (
      typeof saved.ambientColor === 'string' &&
      /^#[0-9a-f]{6}$/i.test(saved.ambientColor)
    ) {
      settings.ambientColor = saved.ambientColor.toLowerCase();
    }

    const opacity = Number(saved.opacity);
    if (Number.isFinite(opacity)) {
      settings.opacity = clampLightValue(opacity, 0, 1);
    }
  } catch {
    // Ignore unavailable or malformed local storage.
  }

  return settings;
}

function saveGraticuleSettings() {
  try {
    localStorage.setItem(
      GRATICULE_STORAGE_KEY,
      JSON.stringify({ version: 1, ...graticuleSettings })
    );
  } catch {
    // Ignore storage quota/privacy errors.
  }
}
function createGraticule(settings = graticuleSettings) {
  const positions = [];
  const flatPositions = [];
  const radius = 1.0025;
  const latitudeStep = 2;
  const spacing = clampLightValue(settings.spacing, 1, 60);

  const addSegment = (lon1, lat1, lon2, lat2) => {
    appendMorphLineSegment(
      positions,
      flatPositions,
      lon1,
      lat1,
      lon2,
      lat2,
      radius,
      0.002
    );
  };

  for (let lon = -180; lon < 180; lon += spacing) {
    let previousLat = null;

    for (let lat = -90; lat <= 90; lat += latitudeStep) {
      if (previousLat !== null) {
        addSegment(lon, previousLat, lon, lat);
      }
      previousLat = lat;
    }
  }

  for (let lat = -90 + spacing; lat < 90; lat += spacing) {
    let previousLon = null;

    for (let lon = -180; lon <= 180; lon += 2) {
      if (previousLon !== null) {
        addSegment(previousLon, lat, lon, lat);
      }
      previousLon = lon;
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

  const material = new THREE.LineBasicMaterial({
    color: settings.color,
    transparent: true,
    opacity: settings.opacity,
    depthWrite: false,
    depthTest: true,
    toneMapped: false
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMorph = gradientUniforms.uMorph;
    shader.uniforms.uSplit = gradientUniforms.uSplit;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uMorph;
        uniform float uSplit;
        attribute vec3 aFlatPosition;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec3 flatPosition = aFlatPosition;
        flatPosition.x +=
          sign(flatPosition.x) * uSplit *
          sin(3.141592653589793 * uMorph);
        transformed = mix(position, flatPosition, uMorph);`
      );
  };
  material.customProgramCacheKey = () => 'graticule-morph-v2';

  const lines = new THREE.LineSegments(geometry, material);
  lines.renderOrder = 2;
  lines.frustumCulled = false;
  return lines;
}
function formatGraticuleLongitude(lon) {
  const value = Math.round((((lon + 180) % 360 + 360) % 360) - 180);
  if (value === 0) return '0°';
  if (Math.abs(value) === 180) return '180°';
  return `${Math.abs(value)}°${value > 0 ? 'E' : 'W'}`;
}

function formatGraticuleLatitude(lat) {
  const value = Math.round(lat);
  if (value === 0) return '0°';
  return `${Math.abs(value)}°${value > 0 ? 'N' : 'S'}`;
}

function createGraticuleLabelTexture(text) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  const fontSize = 48;
  const font = `600 ${fontSize}px "Segoe UI", Arial, sans-serif`;
  context.font = font;
  const textWidth = Math.ceil(context.measureText(text).width);
  const width = Math.max(64, textWidth + 28);
  const height = 64;

  canvas.width = width;
  canvas.height = height;

  const draw = canvas.getContext('2d');
  draw.clearRect(0, 0, width, height);
  draw.font = font;
  draw.textAlign = 'center';
  draw.textBaseline = 'middle';
  draw.lineWidth = 9;
  draw.strokeStyle = 'rgba(2, 8, 18, 0.92)';
  draw.strokeText(text, width / 2, height / 2);
  draw.fillStyle = '#ffffff';
  draw.fillText(text, width / 2, height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return { texture, aspect: width / height };
}

function createGraticuleLabelSprite(text, lon, lat) {
  const { texture, aspect } = createGraticuleLabelTexture(text);
  const material = new THREE.SpriteMaterial({
    map: texture,
    color: graticuleSettings.color,
    transparent: true,
    opacity: Math.max(0.55, graticuleSettings.opacity),
    depthWrite: false,
    depthTest: true,
    toneMapped: false
  });
  const sprite = new THREE.Sprite(material);
  const spherePosition = lonLatToVec3(lon, lat, GRATICULE_LABEL_RADIUS);
  sprite.position.copy(spherePosition);
  sprite.userData.spherePosition = spherePosition;
  sprite.userData.flatPosition = new THREE.Vector3(
    lonToFlatX(lon),
    latToFlatY(lat),
    0.0024
  );
  sprite.userData.aspect = aspect;
  sprite.renderOrder = 3.5;
  return sprite;
}

function rebuildGraticuleLabels() {
  if (graticuleLabelGroup) {
    scene.remove(graticuleLabelGroup);
    for (const sprite of graticuleLabels) {
      sprite.material?.map?.dispose();
      sprite.material?.dispose();
    }
  }

  graticuleLabelGroup = new THREE.Group();
  graticuleLabelGroup.name = 'graticule-labels';
  graticuleLabels = [];

  const spacing = clampLightValue(graticuleSettings.spacing, 1, 60);
  const labelStep = Math.max(spacing, Math.ceil(spacing / 15) * 15);

  for (let lon = -180; lon < 180; lon += labelStep) {
    if (Math.abs(lon) < 0.001) continue;
    graticuleLabels.push(
      createGraticuleLabelSprite(formatGraticuleLongitude(lon), lon, -4)
    );
  }

  for (let lat = -90 + labelStep; lat < 90; lat += labelStep) {
    if (Math.abs(lat) < 0.001) continue;
    graticuleLabels.push(
      createGraticuleLabelSprite(formatGraticuleLatitude(lat), 4, lat)
    );
  }

  graticuleLabels.push(createGraticuleLabelSprite('0°', 4, 0));

  for (const sprite of graticuleLabels) graticuleLabelGroup.add(sprite);
  graticuleLabelGroup.visible =
    graticuleSettings.visible && graticuleSettings.labelsVisible;
  scene.add(graticuleLabelGroup);
  updateGraticuleLabels();
}

function updateGraticuleLabels() {
  if (!graticuleLabelGroup) return;

  const visible =
    graticuleSettings.visible && graticuleSettings.labelsVisible;
  graticuleLabelGroup.visible = visible;
  if (!visible) return;

  const morph = gradientUniforms.uMorph.value;
  const split = gradientUniforms.uSplit.value * Math.sin(Math.PI * morph);
  const flatMode = morph > 0.5;
  const cameraDistance = camera.position.length();
  const viewportHeight =
    renderer.domElement.clientHeight || window.innerHeight || 1;
  const projectionScale =
    2 * Math.tan(camera.fov * DEG2RAD * 0.5) / viewportHeight;
  const labelWorldHeight =
    (11 / 0.64) *
    2 *
    Math.max(0.1, cameraDistance - GRATICULE_LABEL_RADIUS) *
    projectionScale;

  graticuleViewDirection.copy(camera.position).normalize();

  for (const sprite of graticuleLabels) {
    const spherePosition = sprite.userData.spherePosition;
    const flatPosition = sprite.userData.flatPosition;

    sprite.position.lerpVectors(spherePosition, flatPosition, morph);
    sprite.position.x += Math.sign(flatPosition.x) * split * morph;

    if (!flatMode) {
      graticuleCameraDirection
        .copy(spherePosition)
        .normalize();
      if (graticuleCameraDirection.dot(graticuleViewDirection) <= 0.02) {
        sprite.visible = false;
        continue;
      }
    }

    sprite.visible = true;
    sprite.material.color.set(graticuleSettings.color);
    sprite.material.opacity = Math.max(0.55, graticuleSettings.opacity);
    sprite.scale.set(
      labelWorldHeight * sprite.userData.aspect,
      labelWorldHeight,
      1
    );
  }
}

function applyGraticuleSettings() {
  if (!graticule) return;

  graticule.visible = graticuleSettings.visible;
  graticule.material.color.set(graticuleSettings.color);
  graticule.material.opacity = graticuleSettings.opacity;

  if (graticuleLabelGroup) {
    graticuleLabelGroup.visible =
      graticuleSettings.visible && graticuleSettings.labelsVisible;
    for (const sprite of graticuleLabels) {
      sprite.material.color.set(graticuleSettings.color);
      sprite.material.opacity = Math.max(0.55, graticuleSettings.opacity);
    }
  }

  updateGraticuleLabels();
  syncGraticulePanel();
}

function rebuildGraticule() {
  if (graticule) {
    scene.remove(graticule);
    graticule.geometry.dispose();
    graticule.material.dispose();
  }

  graticule = createGraticule(graticuleSettings);
  graticule.visible = graticuleSettings.visible;
  scene.add(graticule);
  syncGraticulePanel();
}

function syncGraticulePanel() {
  if (!graticulePanel) return;

  graticuleVisibleInput.checked = graticuleSettings.visible;
  graticuleSpacingInput.value = String(graticuleSettings.spacing);
  graticuleColorInput.value = graticuleSettings.color;
  graticuleOpacityInput.value = String(graticuleSettings.opacity);
  graticuleSpacingValue.textContent = `${Math.round(graticuleSettings.spacing)}°`;
  graticuleOpacityValue.textContent = `${Math.round(graticuleSettings.opacity * 100)}%`;
}
function sanitizeGradientStops(value, fallback, minimum = 2) {
  if (
    !Array.isArray(value) ||
    value.length < minimum ||
    value.length > MAX_GRADIENT_STOPS
  ) {
    return cloneGradientStops(fallback);
  }

  const stops = value.map((stop) => ({
    position: clamp01(stop && stop.position),
    color: stop && typeof stop.color === 'string' && /^#[0-9a-f]{6}$/i.test(stop.color)
      ? stop.color.toLowerCase()
      : '#888888'
  }));

  stops.sort((a, b) => a.position - b.position);
  return stops;
}

function sanitizeMaterialLayer(value, fallback) {
  const settings = { ...fallback };

  if (!value || typeof value !== 'object') return settings;

  const roughness = Number(value.roughness);
  const specular = Number(value.specularIntensity);
  const reflection = Number(value.reflectionIntensity);

  if (Number.isFinite(roughness)) {
    settings.roughness = clampLightValue(roughness, 0, 1);
  }

  if (Number.isFinite(specular)) {
    settings.specularIntensity = clampLightValue(specular, 0, 1);
  }

  if (Number.isFinite(reflection)) {
    settings.reflectionIntensity = clampLightValue(reflection, 0, 2);
  }

  return settings;
}
function sanitizeAttackReflectionSettings(value, legacyStrength = null) {
  const settings = { ...DEFAULT_ATTACK_REFLECTION_SETTINGS };
  const source = value && typeof value === 'object' ? value : {};
  const limits = {
    strength: [0, 1],
    lineWeight: [0, 2],
    shieldWeight: [0, 2],
    sourceWeight: [0, 2],
    cylinderWeight: [0, 2],
    distortion: [0, 0.12],
    blurAmount: [0, 1],
    fresnelPower: [0.5, 8],
    baseAmount: [0, 1],
    roughnessFloor: [0, 1],
    mirrorStrength: [0, 2],
    mirrorPlaneHeight: [-0.05, 0.05],
    mirrorDepthFade: [0.01, 0.5],
    mirrorOffsetX: [-0.1, 0.1],
    mirrorOffsetY: [-0.1, 0.1]
  };

  Object.entries(limits).forEach(([key, [min, max]]) => {
    const numeric = Number(source[key]);
    if (Number.isFinite(numeric)) {
      settings[key] = clampLightValue(numeric, min, max);
    }
  });

  settings.mirrorOffsetX = 0;
  const legacy = Number(legacyStrength);
  if (
    !Number.isFinite(Number(source.strength)) &&
    Number.isFinite(legacy)
  ) {
    settings.strength = clampLightValue(legacy, 0, 1);
  }

  return settings;
}

function sanitizeFlatGridSettings(value, fallback = DEFAULT_FLAT_GRID_SETTINGS) {
  const settings = { ...fallback };
  if (!value || typeof value !== 'object') return settings;

  const size = Number(value.size);
  if (Number.isFinite(size)) {
    settings.size = clampLightValue(size, 0.1, 8);
  }

  if (
    typeof value.color === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.color)
  ) {
    settings.color = value.color.toLowerCase();
  }

  const opacity = Number(value.opacity);
  if (Number.isFinite(opacity)) {
    settings.opacity = clampLightValue(opacity, 0, 1);
  }

  return settings;
}
function sanitizeFlatOceanSettings(value, fallback = DEFAULT_FLAT_OCEAN_SETTINGS) {
  const settings = { ...fallback };
  if (!value || typeof value !== 'object') return settings;
  if (typeof value.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color)) {
    settings.color = value.color.toLowerCase();
  }
  const opacity = Number(value.opacity);
  if (Number.isFinite(opacity)) {
    settings.opacity = clampLightValue(opacity, 0, 1);
  }
  const fadeWidth = Number(value.fadeWidth);
  if (Number.isFinite(fadeWidth)) {
    settings.fadeWidth = clampLightValue(fadeWidth, 0.5, 12);
  }
  const edgeFade = Number(value.edgeFade);
  if (Number.isFinite(edgeFade)) {
    settings.edgeFade = clampLightValue(edgeFade, 0.01, 0.3);
  }
  return settings;
}

function readSavedSurfaceSettings() {
  const settings = {
    landStops: cloneGradientStops(DEFAULT_LAND_STOPS),
    oceanStops: cloneGradientStops(DEFAULT_OCEAN_STOPS),
    gradientStrength: 1,
    waterThreshold: 0.02,
    gradientEnabled: true,
    maxLevel: DEFAULT_MAX_LEVEL,
    labelsEnabled: false,
    terrainBump: DEFAULT_TERRAIN_BUMP,
    terrainBumpThreshold: DEFAULT_TERRAIN_BUMP_THRESHOLD,
    flatGrid: { ...DEFAULT_FLAT_GRID_SETTINGS },
    flatOcean: { ...DEFAULT_FLAT_OCEAN_SETTINGS },
    attackReflection: { ...DEFAULT_ATTACK_REFLECTION_SETTINGS },
    attackReflectionStrength: DEFAULT_ATTACK_REFLECTION_STRENGTH,
    material: {
      land: { ...DEFAULT_MATERIAL_SETTINGS.land },
      ocean: { ...DEFAULT_MATERIAL_SETTINGS.ocean }
    }
  };

  try {
    const saved = JSON.parse(localStorage.getItem(SURFACE_STORAGE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return settings;

    settings.landStops = sanitizeGradientStops(saved.landStops, DEFAULT_LAND_STOPS, 1);
    settings.oceanStops = sanitizeGradientStops(saved.oceanStops, DEFAULT_OCEAN_STOPS);

    const strength = Number(saved.gradientStrength);
    if (Number.isFinite(strength)) {
      settings.gradientStrength = Math.min(1, Math.max(0, strength));
    }

    const threshold = Number(saved.waterThreshold);
    if (Number.isFinite(threshold)) {
      settings.waterThreshold = Math.min(0.12, Math.max(0, threshold));
    }

    if (typeof saved.gradientEnabled === 'boolean') {
      settings.gradientEnabled = saved.gradientEnabled;
    }



    const maxLevel = Number(saved.maxLevel);
    if ([8, 11, 14].includes(maxLevel)) {
      settings.maxLevel = maxLevel;
    }

    if (typeof saved.labelsEnabled === 'boolean') {
      settings.labelsEnabled = saved.labelsEnabled;
    }

    const terrainBump = Number(saved.terrainBump);
    if (Number.isFinite(terrainBump)) {
      settings.terrainBump = clampLightValue(terrainBump, 0, 3);
    }

    const terrainBumpThreshold = Number(saved.terrainBumpThreshold);
    if (Number.isFinite(terrainBumpThreshold)) {
      settings.terrainBumpThreshold = clampLightValue(terrainBumpThreshold, 0, 0.6);
    }

    settings.flatGrid = sanitizeFlatGridSettings(saved.flatGrid);
    settings.flatOcean = sanitizeFlatOceanSettings(saved.flatOcean);

    settings.attackReflection = sanitizeAttackReflectionSettings(
      saved.attackReflection,
      saved.attackReflectionStrength
    );
    settings.attackReflectionStrength = settings.attackReflection.strength;

    if (saved.material && typeof saved.material === 'object') {
      if (saved.material.land || saved.material.ocean) {
        settings.material.land = sanitizeMaterialLayer(
          saved.material.land,
          DEFAULT_MATERIAL_SETTINGS.land
        );
        settings.material.ocean = sanitizeMaterialLayer(
          saved.material.ocean,
          DEFAULT_MATERIAL_SETTINGS.ocean
        );
      } else if (
        saved.material.roughness !== undefined ||
        saved.material.specularIntensity !== undefined ||
        saved.material.reflectionIntensity !== undefined
      ) {
        const legacy = sanitizeMaterialLayer(
          saved.material,
          DEFAULT_MATERIAL_SETTINGS.land
        );
        settings.material.land = { ...legacy };
        settings.material.ocean = { ...legacy };
      }
    }
  } catch {
    // Ignore unavailable or malformed local storage.
  }

  return settings;
}

function saveSurfaceSettings() {
  window.clearTimeout(surfaceSaveTimer);

  try {
    localStorage.setItem(
      SURFACE_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        landStops: landStops.map((stop) => ({
          position: stop.position,
          color: stop.color
        })),
        oceanStops: oceanStops.map((stop) => ({
          position: stop.position,
          color: stop.color
        })),
        gradientStrength: Number(gradientStrengthInput.value),
        waterThreshold: Number(waterThresholdInput.value),
        gradientEnabled,
        maxLevel: selectedMaxLevel,
        labelsEnabled,
        terrainBump: terrainBumpStrength,
        terrainBumpThreshold,
        flatGrid: { ...flatGridSettings },
        flatOcean: { ...flatOceanSettings },
        material: {
          land: { ...materialSettings.land },
          ocean: { ...materialSettings.ocean }
        }
      })
    );
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

function scheduleSaveSurfaceSettings() {
  window.clearTimeout(surfaceSaveTimer);
  surfaceSaveTimer = window.setTimeout(saveSurfaceSettings, 150);
}
function sanitizeLightSettings(saved) {
  const settings = { ...DEFAULT_LIGHT_SETTINGS };
  if (!saved || typeof saved !== 'object') return settings;

  Object.entries(LIGHT_LIMITS).forEach(([key, limits]) => {
    const value = Number(saved[key]);
    if (Number.isFinite(value)) {
      settings[key] = clampLightValue(value, limits[0], limits[1]);
    }
  });

  if (typeof saved.color === 'string' && /^#[0-9a-f]{6}$/i.test(saved.color)) {
    settings.color = saved.color.toLowerCase();
  }

  if (
    typeof saved.backgroundColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(saved.backgroundColor)
  ) {
    settings.backgroundColor = saved.backgroundColor.toLowerCase();
  }

  const savedVersion = Number(saved.version) || 1;

  if (savedVersion < 2 && settings.azimuth === -51) {
    settings.azimuth = DEFAULT_LIGHT_SETTINGS.azimuth;
    settings.elevation = DEFAULT_LIGHT_SETTINGS.elevation;
  }

  if (
    savedVersion < 6 &&
    settings.azimuth === 45 &&
    settings.elevation === 80
  ) {
    settings.azimuth = DEFAULT_LIGHT_SETTINGS.azimuth;
    settings.elevation = DEFAULT_LIGHT_SETTINGS.elevation;
  }

  settings.azimuth = Math.round(settings.azimuth);
  settings.elevation = Math.round(settings.elevation);
  return settings;
}

function readSavedLightSettings(sceneMode = 'globe', fallbackSettings = null) {
  const storageKey =
    LIGHT_STORAGE_KEYS[sceneMode] || LIGHT_STORAGE_KEYS.globe;

  try {
    const stored = localStorage.getItem(storageKey);
    if (stored) return sanitizeLightSettings(JSON.parse(stored));
  } catch {
    // Ignore unavailable or malformed scene-specific storage.
  }

  if (fallbackSettings) return { ...fallbackSettings };

  try {
    const legacy = localStorage.getItem(LEGACY_LIGHT_STORAGE_KEY);
    if (legacy) return sanitizeLightSettings(JSON.parse(legacy));
  } catch {
    // Ignore unavailable or malformed legacy storage.
  }

  return { ...DEFAULT_LIGHT_SETTINGS };
}

function saveLightSettings() {
  lightSettingsByMode[activeLightScene] = lightSettings;
  const storageKey =
    LIGHT_STORAGE_KEYS[activeLightScene] || LIGHT_STORAGE_KEYS.globe;

  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify({ ...lightSettings, version: LIGHT_SETTINGS_VERSION })
    );
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

function setActiveLightSceneForMode(mode) {
  const nextScene = mode === 'flat' ? 'flat' : 'globe';
  if (activeLightScene === nextScene) return;

  saveLightSettings();
  activeLightScene = nextScene;
  lightSettings = lightSettingsByMode[nextScene];
  lastLightTransitionMorph = -1;
}

function createHaloLayer(index = 0, base = DEFAULT_HALO_LAYER) {
  haloLayerSeed += 1;

  return {
    id: `halo-${Date.now().toString(36)}-${haloLayerSeed}`,
    visible: true,
    outward: Boolean(base.outward),
    color: base.color || DEFAULT_HALO_LAYER.color,
    opacity: index === 0
      ? (base.opacity ?? DEFAULT_HALO_LAYER.opacity)
      : Math.max(0.06, (base.opacity ?? DEFAULT_HALO_LAYER.opacity) * 0.55),
    radius: Math.min(1.2, (base.radius ?? DEFAULT_HALO_LAYER.radius) + index * 0.012),
    softness: base.softness ?? DEFAULT_HALO_LAYER.softness,
    lightResponse: base.lightResponse ?? DEFAULT_HALO_LAYER.lightResponse
  };
}

function createDefaultHaloLayers() {
  return [
    createHaloLayer(0, DEFAULT_HALO_LAYER),
    createHaloLayer(0, DEFAULT_OUTER_HALO_LAYER)
  ];
}

function readSavedHaloSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(HALO_STORAGE_KEY) || 'null');
    if (saved && Array.isArray(saved.layers) && saved.layers.length > 0) {
      const layers = saved.layers
        .slice(0, MAX_HALO_LAYERS)
        .map((layer, index) => sanitizeHaloLayer(layer, index));

      if (
        (Number(saved.version) || 1) < HALO_STORAGE_VERSION &&
        !layers.some((layer) => layer.outward)
      ) {
        layers.push(createHaloLayer(0, DEFAULT_OUTER_HALO_LAYER));
      }

      return layers.slice(0, MAX_HALO_LAYERS);
    }
  } catch {
    // Ignore unavailable or malformed local storage.
  }

  return createDefaultHaloLayers();
}
function sanitizeHaloLayer(layer, index) {
  const fallback = createHaloLayer(index);
  if (!layer || typeof layer !== 'object') return fallback;

  return {
    id: typeof layer.id === 'string' && layer.id ? layer.id : fallback.id,
    visible: typeof layer.visible === 'boolean' ? layer.visible : true,
    outward: typeof layer.outward === 'boolean' ? layer.outward : false,
    color: typeof layer.color === 'string' && /^#[0-9a-f]{6}$/i.test(layer.color)
      ? layer.color.toLowerCase()
      : fallback.color,
    opacity: Number.isFinite(Number(layer.opacity)) ? clampLightValue(Number(layer.opacity), 0, 1) : fallback.opacity,
    radius: Number.isFinite(Number(layer.radius)) ? clampLightValue(Number(layer.radius), 1.001, 1.2) : fallback.radius,
    softness: Number.isFinite(Number(layer.softness)) ? clampLightValue(Number(layer.softness), 0, 1) : fallback.softness,
    lightResponse: Number.isFinite(Number(layer.lightResponse)) ? clampLightValue(Number(layer.lightResponse), 0, 1) : fallback.lightResponse
  };
}

function saveHaloSettings() {
  try {
    localStorage.setItem(
      HALO_STORAGE_KEY,
      JSON.stringify({ version: HALO_STORAGE_VERSION, layers: haloSettings })
    );
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

function readSavedImageHaloSettings() {
  const settings = {
    ...DEFAULT_IMAGE_HALO_SETTINGS,
    stops: cloneGradientStops(DEFAULT_IMAGE_HALO_STOPS)
  };

  try {
    const saved = JSON.parse(
      localStorage.getItem(IMAGE_HALO_STORAGE_KEY) || 'null'
    );
    if (!saved || typeof saved !== 'object') return settings;

    if (typeof saved.visible === 'boolean') {
      settings.visible = saved.visible;
    }

    const opacity = Number(saved.opacity);
    if (Number.isFinite(opacity)) {
      settings.opacity = clampLightValue(opacity, 0, 1);
    }

    const scale = Number(saved.scale);
    if (Number.isFinite(scale)) {
      settings.scale = clampLightValue(scale, 0.5, 2.5);
    }

    settings.stops = sanitizeGradientStops(
      saved.stops,
      DEFAULT_IMAGE_HALO_STOPS
    );
  } catch {
    // Ignore unavailable or malformed storage.
  }

  return settings;
}

function saveImageHaloSettings() {
  try {
    localStorage.setItem(
      IMAGE_HALO_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        visible: imageHaloSettings.visible,
        opacity: imageHaloSettings.opacity,
        scale: imageHaloSettings.scale,
        stops: imageHaloStops
      })
    );
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

function applyImageHaloSettings() {
  if (!imageHaloMesh) return;

  imageHaloMesh.visible =
    imageHaloSettings.visible && imageHaloTextureLoaded;
  imageHaloMesh.scale.setScalar(imageHaloSettings.scale);
  imageHaloMaterial.uniforms.uOpacity.value = imageHaloSettings.opacity;
}

function syncImageHaloPanel() {
  if (!imageHaloVisibleInput) return;

  imageHaloVisibleInput.checked = imageHaloSettings.visible;
  imageHaloOpacityInput.value = String(imageHaloSettings.opacity);
  imageHaloOpacityValue.textContent =
    `${Math.round(imageHaloSettings.opacity * 100)}%`;
  imageHaloScaleInput.value = String(imageHaloSettings.scale);
  imageHaloScaleValue.textContent =
    `${Math.round(imageHaloSettings.scale * 100)}%`;
  applyImageHaloSettings();
}

function readSavedScanSettings() {
  const settings = { ...DEFAULT_SCAN_SETTINGS };

  try {
    const saved = JSON.parse(localStorage.getItem(SCAN_STORAGE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return settings;

    if (typeof saved.visible === 'boolean') {
      settings.visible = saved.visible;
    }

    if (typeof saved.color === 'string' && /^#[0-9a-f]{6}$/i.test(saved.color)) {
      settings.color = saved.color.toLowerCase();
    }

    const opacity = Number(saved.opacity);
    if (Number.isFinite(opacity)) {
      settings.opacity = clampLightValue(opacity, 0, 1);
    }

    const speed = Number(saved.speed);
    if (Number.isFinite(speed)) {
      settings.speed = clampLightValue(speed, 0.01, 0.5);
    }

    const rings = Number(saved.rings);
    if (Number.isFinite(rings)) {
      settings.rings = clampLightValue(rings, 4, 300);
    }

    const lineWidthPx = Number(saved.lineWidthPx);
    if (Number.isFinite(lineWidthPx)) {
      settings.lineWidthPx = clampLightValue(lineWidthPx, 0, 8);
    } else {
      const legacyLineWidth = Number(saved.lineWidth);
      if (Number.isFinite(legacyLineWidth)) {
        settings.lineWidthPx = clampLightValue(
          legacyLineWidth * 12.5,
          0.5,
          8
        );
      }
    }

    const scanWidth = Number(saved.scanWidth);
    if (Number.isFinite(scanWidth)) {
      settings.scanWidth = clampLightValue(scanWidth, 0.005, 0.15);
    }

    const trailLength = Number(saved.trailLength);
    if (Number.isFinite(trailLength)) {
      settings.trailLength = clampLightValue(trailLength, 0, 1);
    }
  } catch {
    // Ignore unavailable or malformed storage.
  }

  return settings;
}

function saveScanSettings() {
  try {
    localStorage.setItem(SCAN_STORAGE_KEY, JSON.stringify(scanSettings));
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

function applyScanSettings() {
  if (!scanMesh) return;

  scanMesh.visible = scanSettings.visible && Boolean(tileGlobe);
  scanMaterial.uniforms.uLineColor.value.set(scanSettings.color);
  scanMaterial.uniforms.uOpacity.value = scanSettings.opacity;
  scanMaterial.uniforms.uRingCount.value = scanSettings.rings;
  scanMaterial.uniforms.uLineWidthPx.value = scanSettings.lineWidthPx;
  scanMaterial.uniforms.uScanWidth.value = scanSettings.scanWidth;
  scanMaterial.uniforms.uTrailLength.value = scanSettings.trailLength;
}

function syncScanPanel() {
  if (!scanVisibleInput) return;

  scanVisibleInput.checked = scanSettings.visible;
  scanColorInput.value = scanSettings.color;
  scanOpacityInput.value = String(scanSettings.opacity);
  scanOpacityValue.textContent =
    `${Math.round(scanSettings.opacity * 100)}%`;
  scanSpeedInput.value = String(scanSettings.speed);
  scanSpeedValue.textContent = scanSettings.speed.toFixed(2);
  scanRingsInput.value = String(scanSettings.rings);
  scanRingsValue.textContent = String(Math.round(scanSettings.rings));
  scanLineWidthInput.value = String(scanSettings.lineWidthPx);
  scanLineWidthValue.textContent =
    `${scanSettings.lineWidthPx.toFixed(1)}px`;
  scanBandWidthInput.value = String(scanSettings.scanWidth);
  scanBandWidthValue.textContent = scanSettings.scanWidth.toFixed(3);
  scanTrailInput.value = String(scanSettings.trailLength);
  scanTrailValue.textContent =
    `${Math.round(scanSettings.trailLength * 100)}%`;
  applyScanSettings();
}

function updateScanAnimation(delta) {
  if (!scanMesh) return;

  const morph = clamp01(gradientUniforms.uMorph.value);
  // Match the orbit halo: recede smoothly through the globe-to-plane morph
  // instead of remaining as a spherical scan shell over the flat map.
  const fade = 1 - THREE.MathUtils.smoothstep(morph, 0.08, 0.78);
  const active =
    scanSettings.visible &&
    Boolean(tileGlobe) &&
    fade > 0.001;

  scanMesh.visible = active;
  scanMaterial.uniforms.uOpacity.value = scanSettings.opacity * fade;
  if (!active) return;

  scanOffsetUniform.value =
    (scanOffsetUniform.value + delta * scanSettings.speed) % 1;
}

function surfacePointRandom(seed) {
  const value = Math.sin(seed * 91.733 + 17.117) * 43758.5453;
  return value - Math.floor(value);
}

function sanitizeSurfacePointsSettings(value) {
  const settings = { ...DEFAULT_SURFACE_POINTS_SETTINGS };
  if (!value || typeof value !== 'object') return settings;

  if (typeof value.visible === 'boolean') {
    settings.visible = value.visible;
  }
  if (
    typeof value.color === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.color)
  ) {
    settings.color = value.color.toLowerCase();
  }

  const opacity = Number(value.opacity);
  if (Number.isFinite(opacity)) {
    settings.opacity = clampLightValue(opacity, 0, 1);
  }

  const sizePx = Number(value.sizePx);
  if (Number.isFinite(sizePx)) {
    settings.sizePx = clampLightValue(sizePx, 0.5, 6);
  }

  const count = Number(value.count);
  if (Number.isFinite(count)) {
    settings.count = Math.round(clampLightValue(count, 1000, 120000));
  }

  const twinkle = Number(value.twinkle);
  if (Number.isFinite(twinkle)) {
    settings.twinkle = clampLightValue(twinkle, 0, 1);
  }

  const twinkleSpeed = Number(value.twinkleSpeed);
  if (Number.isFinite(twinkleSpeed)) {
    settings.twinkleSpeed = clampLightValue(twinkleSpeed, 0, 3);
  }

  return settings;
}

function readSavedSurfacePointsSettings() {
  try {
    return sanitizeSurfacePointsSettings(
      JSON.parse(localStorage.getItem(SURFACE_POINTS_STORAGE_KEY) || 'null')
    );
  } catch {
    return { ...DEFAULT_SURFACE_POINTS_SETTINGS };
  }
}

function saveSurfacePointsSettings() {
  try {
    localStorage.setItem(
      SURFACE_POINTS_STORAGE_KEY,
      JSON.stringify(surfacePointsSettings)
    );
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

function createSurfacePointsGeometry(count) {
  const safeCount = Math.round(clampLightValue(count, 1000, 120000));
  const centers = new Float32Array(safeCount * 3);
  const phases = new Float32Array(safeCount);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let index = 0; index < safeCount; index += 1) {
    const y = 1 - 2 * (index + 0.5) / safeCount;
    const ringRadius = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = index * goldenAngle;
    centers[index * 3] = Math.cos(angle) * ringRadius;
    centers[index * 3 + 1] = y;
    centers[index * 3 + 2] = Math.sin(angle) * ringRadius;
    phases[index] = surfacePointRandom(index * 1.618 + 3.7) * Math.PI * 2;
  }

  // One tangent quad per point. The shader derives the local tangent frame
  // from aCenter, so each quad normal is exactly the sphere normal there.
  const quad = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  geometry.setAttribute('position', quad.getAttribute('position'));
  geometry.setAttribute('uv', quad.getAttribute('uv'));
  geometry.setAttribute(
    'aCenter',
    new THREE.InstancedBufferAttribute(centers, 3)
  );
  geometry.setAttribute(
    'aPhase',
    new THREE.InstancedBufferAttribute(phases, 1)
  );
  geometry.instanceCount = safeCount;
  geometry.userData.count = safeCount;
  geometry.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(),
    SURFACE_POINTS_RADIUS + 0.01
  );
  return geometry;
}

function rebuildSurfacePointsGeometry(count) {
  const safeCount = Math.round(clampLightValue(count, 1000, 120000));
  if (surfacePointsGeometry.userData.count === safeCount) return;

  const nextGeometry = createSurfacePointsGeometry(safeCount);
  surfacePointsMesh.geometry = nextGeometry;
  surfacePointsGeometry.dispose();
  surfacePointsGeometry = nextGeometry;
}

function applySurfacePointsSettings() {
  if (!surfacePointsMesh) return;

  rebuildSurfacePointsGeometry(surfacePointsSettings.count);
  surfacePointsMaterial.uniforms.uColor.value.set(surfacePointsSettings.color);
  surfacePointsMaterial.uniforms.uOpacity.value = surfacePointsSettings.opacity;
  surfacePointsMaterial.uniforms.uSizePx.value = surfacePointsSettings.sizePx;
  surfacePointsMaterial.uniforms.uTwinkle.value = surfacePointsSettings.twinkle;
  updateSurfacePointsAnimation(0);
}

function syncSurfacePointsPanel() {
  if (!surfacePointsVisibleInput) return;

  surfacePointsVisibleInput.checked = surfacePointsSettings.visible;
  surfacePointsColorInput.value = surfacePointsSettings.color;
  surfacePointsOpacityInput.value = String(surfacePointsSettings.opacity);
  surfacePointsOpacityValue.textContent =
    `${Math.round(surfacePointsSettings.opacity * 100)}%`;
  surfacePointsSizeInput.value = String(surfacePointsSettings.sizePx);
  surfacePointsSizeValue.textContent =
    `${surfacePointsSettings.sizePx.toFixed(1)}px`;
  surfacePointsCountInput.value = String(surfacePointsSettings.count);
  surfacePointsCountValue.textContent = String(surfacePointsSettings.count);
  surfacePointsTwinkleInput.value = String(surfacePointsSettings.twinkle);
  surfacePointsTwinkleValue.textContent =
    `${Math.round(surfacePointsSettings.twinkle * 100)}%`;
  surfacePointsTwinkleSpeedInput.value = String(
    surfacePointsSettings.twinkleSpeed
  );
  surfacePointsTwinkleSpeedValue.textContent =
    `${surfacePointsSettings.twinkleSpeed.toFixed(2)}×`;
  applySurfacePointsSettings();
}

function updateSurfacePointsAnimation(delta) {
  surfacePointsAnimationTime +=
    delta * surfacePointsSettings.twinkleSpeed;

  if (!surfacePointsMesh) return;

  const morph = clamp01(gradientUniforms.uMorph.value);
  const fade = 1 - THREE.MathUtils.smoothstep(morph, 0.02, 0.32);
  const active =
    surfacePointsSettings.visible &&
    Boolean(tileGlobe) &&
    fade > 0.001;

  surfacePointsMesh.visible = active;
  if (!active) return;

  surfacePointsMaterial.uniforms.uTime.value = surfacePointsAnimationTime;
  surfacePointsMaterial.uniforms.uFade.value = fade;
  surfacePointsMaterial.uniforms.uViewportHeight.value = window.innerHeight;
  const cameraOrbitRadius = camera.position.distanceTo(controls.target);
  const referenceSurfaceDistance =
    Math.max(0.001, VIEW_DISTANCE - SURFACE_POINTS_RADIUS);
  const currentSurfaceDistance =
    Math.max(0.001, cameraOrbitRadius - SURFACE_POINTS_RADIUS);
  surfacePointsMaterial.uniforms.uZoomScale.value = THREE.MathUtils.clamp(
    referenceSurfaceDistance / currentSurfaceDistance,
    1,
    12
  );
}

/* ---------------------------------------------------------------- 动效 · 国家着色 */

function sanitizeCountryFillSettings(value) {
  const settings = { ...DEFAULT_COUNTRY_FILL_SETTINGS };
  if (!value || typeof value !== 'object') return settings;

  if (typeof value.visible === 'boolean') settings.visible = value.visible;
  if (typeof value.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color)) {
    settings.color = value.color.toLowerCase();
  }

  const minOpacity = Number(value.minOpacity);
  const maxOpacity = Number(value.maxOpacity);
  if (Number.isFinite(minOpacity)) {
    settings.minOpacity = clampLightValue(minOpacity, 0, 1);
  }
  if (Number.isFinite(maxOpacity)) {
    settings.maxOpacity = clampLightValue(maxOpacity, 0, 1);
  }
  if (settings.minOpacity > settings.maxOpacity) {
    const swap = settings.minOpacity;
    settings.minOpacity = settings.maxOpacity;
    settings.maxOpacity = swap;
  }

  const speed = Number(value.speed);
  if (Number.isFinite(speed)) settings.speed = clampLightValue(speed, 0, 2);

  const randomness = Number(value.randomness);
  if (Number.isFinite(randomness)) {
    settings.randomness = clampLightValue(randomness, 0, 1);
  }

  return settings;
}

function readSavedCountryFillSettings() {
  try {
    return sanitizeCountryFillSettings(
      JSON.parse(localStorage.getItem(COUNTRY_FILL_STORAGE_KEY) || 'null')
    );
  } catch {
    return { ...DEFAULT_COUNTRY_FILL_SETTINGS };
  }
}

function saveCountryFillSettings() {
  try {
    localStorage.setItem(
      COUNTRY_FILL_STORAGE_KEY,
      JSON.stringify(countryFillSettings)
    );
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

// 每个国家一个稳定的伪随机种子：同一个国家每次刷新相位/频率都一样，不会「换一批」。
function countryFillHash(text) {
  let hash = 2166136261;
  const source = String(text);
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967296;
}

function updateCountryFillStatus(text) {
  if (countryFillStatus) countryFillStatus.textContent = text;
}

// 把一个环的经度按「相邻点走短边」展开，跨 ±180 的环就不会被拉成横贯全图的长条。
function unwrapCountryRing(ring) {
  const points = [];
  let previousLon = null;

  for (const coordinate of ring || []) {
    const lon = Number(coordinate?.[0]);
    const lat = Number(coordinate?.[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;

    if (previousLon === null) {
      points.push([lon, lat]);
    } else {
      let delta = lon - previousLon;
      while (delta > 180) delta -= 360;
      while (delta < -180) delta += 360;
      points.push([previousLon + delta, lat]);
    }
    previousLon = points[points.length - 1][0];
  }

  while (points.length > 1) {
    const first = points[0];
    const last = points[points.length - 1];
    if (
      Math.abs(first[0] - last[0]) < 1e-6 &&
      Math.abs(first[1] - last[1]) < 1e-6
    ) {
      points.pop();
    } else {
      break;
    }
  }

  return points;
}

function countryFillMeanLon(points) {
  if (!points.length) return 0;
  let total = 0;
  for (const point of points) total += point[0];
  return total / points.length;
}

// 平面图的有效经度范围是 seam → seam + 360（对应 x ∈ [-1, 1]）。
// 跨过接缝的三角形在这里按 u ∈ [0, 360] 裁剪，避免展开时出现横穿整张图的长条。
function clipCountryFillRange(points, lower, upper) {
  const clipHalfPlane = (polygon, limit, keepGreater) => {
    if (polygon.length === 0) return polygon;
    const inside = (point) => (keepGreater ? point[0] >= limit : point[0] <= limit);
    const output = [];

    for (let index = 0; index < polygon.length; index += 1) {
      const current = polygon[index];
      const previous = polygon[(index - 1 + polygon.length) % polygon.length];
      const currentInside = inside(current);
      const previousInside = inside(previous);

      if (currentInside !== previousInside) {
        const span = current[0] - previous[0];
        const t = Math.abs(span) < 1e-9 ? 0 : (limit - previous[0]) / span;
        output.push([
          limit,
          previous[1] + (current[1] - previous[1]) * t
        ]);
      }
      if (currentInside) output.push(current);
    }

    return output;
  };

  let polygon = clipHalfPlane(points, lower, true);
  polygon = clipHalfPlane(polygon, upper, false);
  return polygon;
}

// 球面上的三角形是「平面三角形」：三个顶点都在半径 1.0016 的球面上，中间部分会陷进球面里，
// 边越长陷得越深（半角 θ 的弦面中心比球面低 1-cosθ）。1.0016 只够容下约 3° 的边，
// 所以先用「最长边对分」把大三角形拆到 3° 以内，否则大陆内部会整片被地球挡住。
// 注意：对分一次只砍最短的那条最长边，而俄罗斯这类多边形 earcut 出来的三角形可能同时有
// 两条 130° 以上的边，深度上限太小就会「拆不动」而留下 5°~7° 的边（下陷 0.007，是抬升的 4 倍），
// 那部分三角形只有边缘一小条露在地表之上，看起来就是「断续的横线」。上限给到 12 足够收敛。
const COUNTRY_FILL_SUBDIVIDE_ANGLE = (3.2 * Math.PI) / 180;
const COUNTRY_FILL_SUBDIVIDE_DEPTH = 12;
const COUNTRY_FILL_TRIANGLE_BUDGET = 420000;

function countryFillEdgeAngle(pointA, pointB) {
  if (
    Math.abs(pointA[0] - pointB[0]) < 1e-6 &&
    Math.abs(pointA[1] - pointB[1]) < 1e-6
  ) {
    return 0;
  }
  const toRadians = Math.PI / 180;
  const latA = pointA[1] * toRadians;
  const latB = pointB[1] * toRadians;
  const deltaLon = (pointB[0] - pointA[0]) * toRadians;
  const cosDelta =
    Math.sin(latA) * Math.sin(latB) +
    Math.cos(latA) * Math.cos(latB) * Math.cos(deltaLon);
  return Math.acos(Math.min(1, Math.max(-1, cosDelta)));
}

function countryFillMidpoint(pointA, pointB) {
  return [(pointA[0] + pointB[0]) / 2, (pointA[1] + pointB[1]) / 2];
}

function countryFillTriangulate(contour, holes) {
  try {
    const shapeUtils = THREE.ShapeUtils;
    if (shapeUtils && typeof shapeUtils.triangulateShape === 'function') {
      return shapeUtils.triangulateShape(contour, holes);
    }
  } catch (error) {
    console.warn('国家着色：三角化失败，回退扇形', error);
  }

  const fallback = [];
  for (let index = 1; index + 1 < contour.length; index += 1) {
    fallback.push([0, index, index + 1]);
  }
  return fallback;
}

function buildCountryFillGeometry(geoJson) {
  const spherePositions = [];
  const flatPositions = [];
  const phases = [];
  const freqs = [];
  const indices = [];
  const countries = [];
  const vertexIndex = new Map();
  const stats = {
    features: 0,
    skippedFeatures: 0,
    usedFeatures: 0,
    triangles: 0,
    vertices: 0,
    clippedTriangles: 0,
    emptyTriangles: 0,
    wideTriangles: 0,
    subdivided: 0,
    maxFlatSpan: 0,
    maxSpanU: 0,
    widestTriangle: null,
    currentCountry: null
  };

  const features = Array.isArray(geoJson?.features) ? geoJson.features : [];

  features.forEach((feature, featureIndex) => {
    const geometry = feature?.geometry;
    if (!geometry) return;

    const properties = feature.properties || {};
    const name = String(
      properties.NAME || properties.ADMIN || properties.name || `#${featureIndex}`
    );
    const iso = String(properties.ISO_A3 || properties.iso_a3 || '');
    stats.features += 1;
    stats.currentCountry = name;

    // 南极洲的环绕着整条经线闭合成一圈，平面图里会被拉成横条，先不着色。
    if (iso === 'ATA' || /^antarctica$/i.test(name)) {
      stats.skippedFeatures += 1;
      return;
    }

    const phase = countryFillHash(`${iso}|${name}|${featureIndex}`) * Math.PI * 2;
    const freq = 0.55 + countryFillHash(`${name}|freq|${iso}`) * 1.15;

    const pushVertex = (u, lat) => {
      const key = `${featureIndex}:${u.toFixed(4)},${lat.toFixed(4)}`;
      const cached = vertexIndex.get(key);
      if (cached !== undefined) return cached;

      const index = spherePositions.length / 3;
      const point = lonLatToVec3(
        u + COUNTRY_FILL_SEAM_LON,
        lat,
        COUNTRY_FILL_RADIUS
      );
      spherePositions.push(point.x, point.y, point.z);
      flatPositions.push(u / 180 - 1, latToFlatY(lat), COUNTRY_FILL_FLAT_Z);
      phases.push(phase);
      freqs.push(freq);
      vertexIndex.set(key, index);
      return index;
    };

    const emitFan = (polygon) => {
      if (polygon.length < 3) {
        stats.emptyTriangles += 1;
        return;
      }

      const triangleVertices = polygon.map((point) => pushVertex(point[0], point[1]));

      // 诊断用：记录展开后最宽的三角形（正常应远小于 360°，接缝裁剪有问题时会冒出超大值）。
      let minU = Infinity;
      let maxU = -Infinity;
      for (const point of polygon) {
        if (point[0] < minU) minU = point[0];
        if (point[0] > maxU) maxU = point[0];
      }
      const span = maxU - minU;
      if (span > stats.maxSpanU) {
        stats.maxSpanU = Number(span.toFixed(4));
        stats.widestTriangle = {
          country: stats.currentCountry,
          uMin: Number(minU.toFixed(2)),
          uMax: Number(maxU.toFixed(2))
        };
      }
      if (span > 30) stats.wideTriangles += 1;

      for (let index = 1; index + 1 < triangleVertices.length; index += 1) {
        const a = triangleVertices[0];
        const b = triangleVertices[index];
        const c = triangleVertices[index + 1];
        if (a === b || b === c || a === c) {
          stats.emptyTriangles += 1;
          continue;
        }
        indices.push(a, b, c);
        stats.triangles += 1;
      }
    };

    // 接缝在 u = 0 / 360（一条线）。三角形越过这条线时不能直接丢：把越界的那一段
    // 平移到另一侧再画，所以冰岛这类正好骑在接缝上的国家在平面图两端各出现一半。
    const emitTriangle = (points) => {
      const minU = Math.min(points[0][0], points[1][0], points[2][0]);
      const maxU = Math.max(points[0][0], points[1][0], points[2][0]);

      if (minU >= 0 && maxU <= 360) {
        emitFan(points);
        return;
      }

      stats.clippedTriangles += 1;
      emitFan(clipCountryFillRange(points, 0, 360));

      if (minU < 0) {
        const wrapped = clipCountryFillRange(points, -Infinity, 0).map(
          ([u, lat]) => [u + 360, lat]
        );
        emitFan(clipCountryFillRange(wrapped, 0, 360));
      }
      if (maxU > 360) {
        const wrapped = clipCountryFillRange(points, 360, Infinity).map(
          ([u, lat]) => [u - 360, lat]
        );
        emitFan(clipCountryFillRange(wrapped, 0, 360));
      }
    };

    let countryTriangles = 0;
    const countTriangles = () => countryTriangles;
    const addTriangle = (points) => {
      const before = stats.triangles;
      // 先把过大的三角形拆小（弦面下陷问题），再逐块走接缝裁剪。
      const stack = [{ points, depth: 0 }];
      while (stack.length > 0) {
        const node = stack.pop();
        const [a, b, c] = node.points;
        const ab = countryFillEdgeAngle(a, b);
        const bc = countryFillEdgeAngle(b, c);
        const ca = countryFillEdgeAngle(c, a);
        const longest = Math.max(ab, bc, ca);

        if (
          longest <= COUNTRY_FILL_SUBDIVIDE_ANGLE ||
          node.depth >= COUNTRY_FILL_SUBDIVIDE_DEPTH ||
          indices.length / 3 >= COUNTRY_FILL_TRIANGLE_BUDGET
        ) {
          emitTriangle(node.points);
          continue;
        }

        stats.subdivided += 1;
        if (longest === ab) {
          const mid = countryFillMidpoint(a, b);
          stack.push({ points: [a, mid, c], depth: node.depth + 1 });
          stack.push({ points: [mid, b, c], depth: node.depth + 1 });
        } else if (longest === bc) {
          const mid = countryFillMidpoint(b, c);
          stack.push({ points: [a, b, mid], depth: node.depth + 1 });
          stack.push({ points: [a, mid, c], depth: node.depth + 1 });
        } else {
          const mid = countryFillMidpoint(c, a);
          stack.push({ points: [a, b, mid], depth: node.depth + 1 });
          stack.push({ points: [mid, b, c], depth: node.depth + 1 });
        }
      }
      countryTriangles += stats.triangles - before;
    };

    const addPolygon = (rings) => {
      if (!Array.isArray(rings) || rings.length === 0) return;

      // 环先按「相邻点走短边」展开，再换算成平面图用的 u = 经度 - 接缝经度。
      const toU = (point) => [point[0] - COUNTRY_FILL_SEAM_LON, point[1]];
      const contour = unwrapCountryRing(rings[0]).map(toU);
      if (contour.length < 3) return;

      // 整环挑一个 360° 的整数倍偏移，让它在 x ∈ [-1, 1] 里落得最正；
      // 偏移前后球面坐标不变（经度加 360 等价），只影响平面图的贴放位置。
      const uMean = countryFillMeanLon(contour);
      const uShift = -Math.round((uMean - 180) / 360) * 360;
      if (uShift !== 0) {
        for (const point of contour) point[0] += uShift;
      }
      const contourCenter = countryFillMeanLon(contour);
      const contourVectors = contour.map(([u, lat]) => new THREE.Vector2(u, lat));
      const holes = [];

      for (let index = 1; index < rings.length; index += 1) {
        const hole = unwrapCountryRing(rings[index]).map(toU);
        if (hole.length < 3) continue;
        const shift = Math.round(
          (contourCenter - countryFillMeanLon(hole)) / 360
        ) * 360;
        if (shift !== 0) {
          for (const point of hole) point[0] += shift;
        }
        holes.push(hole.map(([u, lat]) => new THREE.Vector2(u, lat)));
      }

      const triangles = countryFillTriangulate(contourVectors, holes);
      const allPoints = contourVectors.concat(...holes);

      for (const triangle of triangles) {
        if (!triangle || triangle.length < 3) continue;
        addTriangle(
          triangle.slice(0, 3).map((vertexIndexValue) => {
            const vertex = allPoints[vertexIndexValue];
            return [vertex.x, vertex.y];
          })
        );
      }
    };

    if (geometry.type === 'Polygon') {
      addPolygon(geometry.coordinates);
    } else if (geometry.type === 'MultiPolygon') {
      for (const polygon of geometry.coordinates || []) addPolygon(polygon);
    }

    if (countTriangles() > 0) {
      stats.usedFeatures += 1;
      countries.push({
        name,
        iso,
        phase: Number(phase.toFixed(4)),
        freq: Number(freq.toFixed(4)),
        triangles: countTriangles()
      });
    }
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(spherePositions, 3)
  );
  geometry.setAttribute(
    'aFlatPosition',
    new THREE.Float32BufferAttribute(flatPositions, 3)
  );
  geometry.setAttribute('aPhase', new THREE.Float32BufferAttribute(phases, 1));
  geometry.setAttribute('aFreq', new THREE.Float32BufferAttribute(freqs, 1));
  geometry.setIndex(indices);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.4);
  stats.vertices = spherePositions.length / 3;

  // 展开后每个三角形在 x 上的跨度：接缝裁剪正确的话应该远小于 1（x 跨度 = u 跨度 / 180）。
  let maxFlatSpan = 0;
  for (let index = 0; index + 2 < indices.length; index += 3) {
    const xa = flatPositions[indices[index] * 3];
    const xb = flatPositions[indices[index + 1] * 3];
    const xc = flatPositions[indices[index + 2] * 3];
    maxFlatSpan = Math.max(
      maxFlatSpan,
      Math.abs(xa - xb),
      Math.abs(xb - xc),
      Math.abs(xa - xc)
    );
  }
  stats.maxFlatSpan = Number(maxFlatSpan.toFixed(4));
  stats.maxFlatSpanU = Number((maxFlatSpan * 180).toFixed(2));
  delete stats.currentCountry;

  return { geometry, stats, countries };
}

function ensureCountryFillGeometry(force = false) {
  if (force) {
    if (countryFillBuildPromise) return countryFillBuildPromise;
    countryFillMesh.geometry?.dispose();
    countryFillMesh.geometry = new THREE.BufferGeometry();
    countryFillStats = null;
    countryFillCountries = [];
    countryFillBuildState = 'idle';
  }

  const positionAttribute = countryFillMesh.geometry?.getAttribute('position');
  if (!force && positionAttribute && positionAttribute.count > 0) {
    return Promise.resolve(true);
  }
  if (countryFillBuildPromise) return countryFillBuildPromise;

  countryFillBuildState = 'building';
  updateCountryFillStatus('国家着色：正在读取国界数据…');

  countryFillBuildPromise = (async () => {
    try {
      const { data, label } = await ensureCountryGeoJson();
      countryFillSourceLabel = label || 'Natural Earth';
      updateCountryFillStatus('国家着色：正在生成国家面片…');
      await new Promise((resolve) => window.setTimeout(resolve, 0));

      const started = performance.now();
      const result = buildCountryFillGeometry(data);
      countryFillMesh.geometry?.dispose();
      countryFillMesh.geometry = result.geometry;
      countryFillStats = {
        ...result.stats,
        source: countryFillSourceLabel,
        buildMs: Math.round(performance.now() - started)
      };
      countryFillCountries = result.countries;
      countryFillBuildState = 'ready';
      updateCountryFillStatus(
        `国家着色：${countryFillSourceLabel} · ${result.stats.usedFeatures} 个国家 · ` +
          `${result.stats.triangles.toLocaleString('zh-CN')} 个三角面`
      );
      updateCountryFillAnimation(0);
      return true;
    } catch (error) {
      console.warn('国家着色：生成失败', error);
      countryFillBuildState = 'failed';
      updateCountryFillStatus(
        `国家着色：生成失败（${error?.message || error}）`
      );
      return false;
    } finally {
      countryFillBuildPromise = null;
    }
  })();

  return countryFillBuildPromise;
}

function applyCountryFillSettings() {
  if (!countryFillMaterial || !countryFillMesh) return;

  const minOpacity = clamp01(countryFillSettings.minOpacity);
  const maxOpacity = clamp01(countryFillSettings.maxOpacity);

  countryFillMaterial.uniforms.uColor.value.set(countryFillSettings.color);
  countryFillMaterial.uniforms.uMinOpacity.value = Math.min(minOpacity, maxOpacity);
  countryFillMaterial.uniforms.uMaxOpacity.value = Math.max(minOpacity, maxOpacity);
  countryFillMaterial.uniforms.uRandomness.value = clamp01(
    countryFillSettings.randomness
  );

  if (countryFillSettings.visible) void ensureCountryFillGeometry();
  updateCountryFillAnimation(0);
}

function syncCountryFillPanel() {
  if (!countryFillVisibleInput) return;

  countryFillVisibleInput.checked = countryFillSettings.visible;
  countryFillColorInput.value = countryFillSettings.color;
  countryFillMinInput.value = String(countryFillSettings.minOpacity);
  countryFillMinValue.textContent =
    `${Math.round(countryFillSettings.minOpacity * 100)}%`;
  countryFillMaxInput.value = String(countryFillSettings.maxOpacity);
  countryFillMaxValue.textContent =
    `${Math.round(countryFillSettings.maxOpacity * 100)}%`;
  countryFillSpeedInput.value = String(countryFillSettings.speed);
  countryFillSpeedValue.textContent =
    `${countryFillSettings.speed.toFixed(2)}×`;
  countryFillRandomnessInput.value = String(countryFillSettings.randomness);
  countryFillRandomnessValue.textContent =
    `${Math.round(countryFillSettings.randomness * 100)}%`;

  if (countryFillStats) {
    updateCountryFillStatus(
      `国家着色：${countryFillStats.source} · ${countryFillStats.usedFeatures} 个国家 · ` +
        `${countryFillStats.triangles.toLocaleString('zh-CN')} 个三角面`
    );
  } else if (countryFillBuildState === 'idle') {
    updateCountryFillStatus('国家着色：等待生成国家面片');
  }

  applyCountryFillSettings();
}

function updateCountryFillAnimation(delta) {
  // 三重的正弦都吃这一个时间轴，速度滑块为 0 时整个效果静止。
  countryFillAnimationTime =
    (countryFillAnimationTime + delta * countryFillSettings.speed) % 6283.1853;

  if (!countryFillMesh || !countryFillMaterial) return;

  const positionAttribute = countryFillMesh.geometry?.getAttribute('position');
  const ready = Boolean(positionAttribute && positionAttribute.count > 0);
  // 只依赖「开关 + 面片已生成」。早先这里还要求 Boolean(tileGlobe)：
  // 但 tileGlobe 要等底图启动完才赋值，而本函数只在改设置 / 面片建好时被调用，
  // 于是「面片先建好、底图后启动」的顺序下 visible 会永久停在 false（复选框开着却一层都不画）；
  // 底图重建时 tileGlobe 还会被临时置 null，同样会把这层掐掉。面片是挂在场景上的独立球壳，
  // 根本不需要底图对象，去掉这个前置条件。
  const active = countryFillSettings.visible && ready;

  countryFillMesh.visible = active;
  if (!active) return;

  countryFillMaterial.uniforms.uTime.value = countryFillAnimationTime;
}

/* ---------------------------------------------------------------- 图层 · 风场 / 洋流 */

function formatLayerCount(value) {
  return String(Math.round(Number(value) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function sanitizeFlowSettings(value) {
  const settings = { ...FLOW_DEFAULTS };
  if (!value || typeof value !== 'object') return settings;

  if (typeof value.visible === 'boolean') settings.visible = value.visible;
  if (typeof value.wind === 'boolean') settings.wind = value.wind;
  if (typeof value.current === 'boolean') settings.current = value.current;

  const opacity = Number(value.opacity);
  if (Number.isFinite(opacity)) settings.opacity = clampLightValue(opacity, 0, 1);
  const speed = Number(value.speed);
  if (Number.isFinite(speed)) settings.speed = clampLightValue(speed, 0, 4);
  const lineWidth = Number(value.lineWidth);
  if (Number.isFinite(lineWidth)) {
    settings.lineWidth = clampLightValue(lineWidth, 0.2, 3);
  }
  const dashes = Number(value.dashes);
  if (Number.isFinite(dashes)) settings.dashes = clampLightValue(dashes, 0.4, 6);
  if (
    typeof value.density === 'string' &&
    FLOW_DENSITY_PRESETS.some((item) => item.key === value.density)
  ) {
    settings.density = value.density;
  }
  const seed = Number(value.seed);
  if (Number.isFinite(seed)) settings.seed = Math.floor(seed);
  for (const key of [
    'windColor',
    'windColorBright',
    'currentColor',
    'currentColorBright'
  ]) {
    if (typeof value[key] === 'string' && /^#[0-9a-f]{6}$/i.test(value[key])) {
      settings[key] = value[key].toLowerCase();
    }
  }
  return settings;
}

function readSavedFlowSettings() {
  try {
    return sanitizeFlowSettings(
      JSON.parse(localStorage.getItem(FLOW_STORAGE_KEY) || 'null')
    );
  } catch {
    return { ...FLOW_DEFAULTS };
  }
}

function saveFlowSettings() {
  try {
    localStorage.setItem(FLOW_STORAGE_KEY, JSON.stringify(flowSettings));
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

function updateFlowStatus() {
  if (!windFlowStatus) return;
  if (flowLoadFailed) {
    windFlowStatus.textContent = '风场 / 洋流：数据读取失败（data/flow-field.json）';
    return;
  }
  if (!flowLayer) {
    windFlowStatus.textContent = '风场 / 洋流：准备加载…';
    return;
  }
  const info = flowLayer.getInfo();
  const windStats = info.stats.wind;
  const currentStats = info.stats.current;
  if (!windStats.particles && !currentStats.particles) {
    windFlowStatus.textContent = '风场 / 洋流：数据读取中…';
    return;
  }
  const grid = info.grid ? `${info.grid.nx}×${info.grid.ny}（${info.grid.dlon}°）` : '—';
  const timeLabel = info.fieldMeta?.time ? ` · 数据 ${info.fieldMeta.time}` : '';
  windFlowStatus.textContent =
    `风场 ${formatLayerCount(windStats.particles)} 条流线（均值 ${windStats.speedMean} m/s）` +
    ` · 洋流 ${formatLayerCount(currentStats.particles)} 条（均值 ${currentStats.speedMean} m/s）` +
    ` · 网格 ${grid}${timeLabel}`;
}

function syncFlowPanel() {
  if (windFlowVisibleInput) windFlowVisibleInput.checked = flowSettings.visible;
  if (flowShowWindInput) flowShowWindInput.checked = flowSettings.wind;
  if (flowShowCurrentInput) flowShowCurrentInput.checked = flowSettings.current;
  if (windFlowOpacityInput) windFlowOpacityInput.value = String(flowSettings.opacity);
  if (windFlowOpacityValue) {
    windFlowOpacityValue.textContent = `${Math.round(flowSettings.opacity * 100)}%`;
  }
  if (flowSpeedInput) flowSpeedInput.value = String(flowSettings.speed);
  if (flowSpeedValue) flowSpeedValue.textContent = `${flowSettings.speed.toFixed(2)}×`;
  if (flowWidthInput) flowWidthInput.value = String(flowSettings.lineWidth);
  if (flowWidthValue) flowWidthValue.textContent = `${flowSettings.lineWidth.toFixed(2)}×`;
  if (flowDashesInput) flowDashesInput.value = String(flowSettings.dashes);
  if (flowDashesValue) flowDashesValue.textContent = flowSettings.dashes.toFixed(1);
  if (flowWindColorInput) flowWindColorInput.value = flowSettings.windColor;
  if (flowCurrentColorInput) flowCurrentColorInput.value = flowSettings.currentColor;
  for (const button of flowDensityButtons) {
    button.classList.toggle('active', button.dataset.flowDensity === flowSettings.density);
  }
}

function applyFlowSettings() {
  flowSettings = sanitizeFlowSettings(flowSettings);
  if (flowLayer) {
    flowLayer.apply({
      ...flowSettings,
      visible: layerMasterStates.flow !== false && flowSettings.visible
    });
  }
  syncFlowPanel();
  updateFlowStatus();
  return flowSettings;
}

function loadFlowData() {
  if (flowLoadPromise) return flowLoadPromise;
  flowLoadPromise = (async () => {
    try {
      const response = await fetch(FLOW_DATA_URL, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      flowMeta = payload?.meta || null;
      flowLoadFailed = false;
      const info = flowLayer ? flowLayer.setData(payload) : null;
      // 数据到位后必须走 applyFlowSettings()：它会和「图层总开关」做与运算。
      // 早先这里是 flowLayer.apply(flowSettings)，不走总开关，于是总开关 OFF 时
      // 异步加载完成反而把风场重新画出来（刷新后「面板显示 OFF、场景里却亮着」）。
      applyFlowSettings();
      return info;
    } catch (error) {
      flowLoadFailed = true;
      flowLoadPromise = null;
      console.warn('[风场] 数据读取失败', error);
      updateFlowStatus();
      return null;
    }
  })();
  return flowLoadPromise;
}

/* ---------------------------------------------------------------- 图层 · 全球电厂 */

function sanitizePowerPlantSettings(value) {
  const settings = {
    ...POWER_PLANT_DEFAULTS,
    fuelVisible: POWER_PLANT_DEFAULTS.fuelVisible.slice()
  };
  if (!value || typeof value !== 'object') return settings;

  if (typeof value.visible === 'boolean') settings.visible = value.visible;
  const opacity = Number(value.opacity);
  if (Number.isFinite(opacity)) settings.opacity = clampLightValue(opacity, 0, 1);
  const pointSize = Number(value.pointSize);
  if (Number.isFinite(pointSize)) {
    settings.pointSize = clampLightValue(pointSize, 0.5, 8);
  }
  const glow = Number(value.glow);
  if (Number.isFinite(glow)) settings.glow = clampLightValue(glow, 0, 3);
  const minCapacity = Number(value.minCapacity);
  if (Number.isFinite(minCapacity)) {
    settings.minCapacity = clampLightValue(minCapacity, 1, 1000);
  }
  if (Array.isArray(value.fuelVisible)) {
    settings.fuelVisible = settings.fuelVisible.map((fallback, index) =>
      typeof value.fuelVisible[index] === 'boolean'
        ? value.fuelVisible[index]
        : fallback
    );
  }
  return settings;
}

function readSavedPowerPlantSettings() {
  try {
    return sanitizePowerPlantSettings(
      JSON.parse(localStorage.getItem(POWER_PLANT_STORAGE_KEY) || 'null')
    );
  } catch {
    return { ...POWER_PLANT_DEFAULTS, fuelVisible: POWER_PLANT_DEFAULTS.fuelVisible.slice() };
  }
}

function savePowerPlantSettings() {
  try {
    localStorage.setItem(
      POWER_PLANT_STORAGE_KEY,
      JSON.stringify(powerPlantSettings)
    );
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

// 燃料图例：颜色点色值直接写进 --fuel-color，按钮按 settings.fuelVisible 高亮。
function renderPowerFuelGrid() {
  if (!powerFuelGrid) return;
  const info = powerPlantLayer ? powerPlantLayer.getInfo() : null;
  powerFuelGrid.textContent = '';
  POWER_FUEL_PALETTE.forEach((fuel, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.powerFuel = String(index);
    button.style.setProperty('--fuel-color', fuel.color);
    button.title = `${fuel.label}${info ? ` · ${formatLayerCount(info.fuels[index]?.count || 0)} 座` : ''}`;
    const label = document.createElement('span');
    label.textContent = fuel.label;
    const count = document.createElement('span');
    count.className = 'power-fuel-count';
    count.textContent = info ? formatLayerCount(info.fuels[index]?.count || 0) : '';
    button.append(label, count);
    button.classList.toggle('is-on', powerPlantSettings.fuelVisible[index] !== false);
    powerFuelGrid.append(button);
  });
}

function refreshPowerFuelButtons() {
  if (!powerFuelGrid) return;
  for (const button of powerFuelGrid.querySelectorAll('[data-power-fuel]')) {
    const index = Number(button.dataset.powerFuel);
    button.classList.toggle(
      'is-on',
      powerPlantSettings.fuelVisible[index] !== false
    );
  }
}

function updatePowerPlantStatus() {
  if (!powerStatus) return;
  if (powerPlantLoadFailed) {
    powerStatus.textContent = '全球电厂：数据读取失败（data/power-plants.json）';
    return;
  }
  if (!powerPlantLayer) {
    powerStatus.textContent = '全球电厂：准备加载…';
    return;
  }
  const info = powerPlantLayer.getInfo();
  if (!info.total) {
    powerStatus.textContent = '全球电厂：数据读取中…';
    return;
  }
  const minCapacityLabel =
    powerPlantSettings.minCapacity <= 1
      ? '不限'
      : `${Math.round(powerPlantSettings.minCapacity)} MW`;
  powerStatus.textContent =
    `全球电厂：共 ${formatLayerCount(info.total)} 座 / ${info.capacityGW} GW` +
    ` · 当前显示 ${formatLayerCount(info.shown)} 座（${info.shownCapacityGW} GW）` +
    ` · 最低 ${minCapacityLabel}`;
}

function syncPowerPlantPanel() {
  if (powerVisibleInput) powerVisibleInput.checked = powerPlantSettings.visible;
  if (powerOpacityInput) powerOpacityInput.value = String(powerPlantSettings.opacity);
  if (powerOpacityValue) {
    powerOpacityValue.textContent = `${Math.round(powerPlantSettings.opacity * 100)}%`;
  }
  if (powerSizeInput) powerSizeInput.value = String(powerPlantSettings.pointSize);
  if (powerSizeValue) powerSizeValue.textContent = powerPlantSettings.pointSize.toFixed(2);
  if (powerGlowInput) powerGlowInput.value = String(powerPlantSettings.glow);
  if (powerGlowValue) powerGlowValue.textContent = powerPlantSettings.glow.toFixed(2);
  if (powerMinCapacityInput) {
    powerMinCapacityInput.value = String(powerPlantSettings.minCapacity);
  }
  if (powerMinCapacityValue) {
    powerMinCapacityValue.textContent =
      powerPlantSettings.minCapacity <= 1
        ? '不限'
        : `${Math.round(powerPlantSettings.minCapacity)} MW`;
  }
  refreshPowerFuelButtons();
}

function applyPowerPlantSettings() {
  powerPlantSettings = sanitizePowerPlantSettings(powerPlantSettings);
  if (powerPlantLayer) {
    powerPlantLayer.apply({
      ...powerPlantSettings,
      visible: layerMasterStates.powerPlants !== false && powerPlantSettings.visible
    });
  }
  syncPowerPlantPanel();
  updatePowerPlantStatus();
  return powerPlantSettings;
}

function loadPowerPlantData() {
  if (powerPlantLoadPromise) return powerPlantLoadPromise;
  powerPlantLoadPromise = (async () => {
    try {
      const response = await fetch(POWER_PLANT_DATA_URL, { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      powerPlantMeta = payload?.meta || null;
      powerPlantLoadFailed = false;
      const info = powerPlantLayer ? powerPlantLayer.setData(payload) : null;
      // 同上：必须走 applyPowerPlantSettings()，让图层总开关参与可见性计算。
      applyPowerPlantSettings();
      renderPowerFuelGrid();
      return info;
    } catch (error) {
      powerPlantLoadFailed = true;
      powerPlantLoadPromise = null;
      console.warn('[电厂] 数据读取失败', error);
      updatePowerPlantStatus();
      return null;
    }
  })();
  return powerPlantLoadPromise;
}

/* ---------------------------------------------------------------- 动效 · 夜间灯光 */

function sanitizeNightLightsSettings(value) {
  const settings = { ...NIGHT_LIGHTS_DEFAULTS };
  if (!value || typeof value !== 'object') return settings;
  if (typeof value.visible === 'boolean') settings.visible = value.visible;
  const intensity = Number(value.intensity);
  if (Number.isFinite(intensity)) {
    settings.intensity = clampLightValue(intensity, 0.2, 3);
  }
  const shimmer = Number(value.shimmer);
  if (Number.isFinite(shimmer)) settings.shimmer = clampLightValue(shimmer, 0, 1);
  const speed = Number(value.speed);
  if (Number.isFinite(speed)) settings.speed = clampLightValue(speed, 0, 3);
  if (
    typeof value.color === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.color)
  ) {
    settings.color = value.color.toLowerCase();
  }
  return settings;
}

function readSavedNightLightsSettings() {
  try {
    return sanitizeNightLightsSettings(
      JSON.parse(localStorage.getItem(NIGHT_LIGHTS_STORAGE_KEY) || 'null')
    );
  } catch {
    return { ...NIGHT_LIGHTS_DEFAULTS };
  }
}

function saveNightLightsSettings() {
  try {
    localStorage.setItem(
      NIGHT_LIGHTS_STORAGE_KEY,
      JSON.stringify(nightLightsSettings)
    );
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

function updateNightLightsStatus() {
  if (!nightLightsStatus || !nightLightsEffect) return;
  const info = nightLightsEffect.getInfo();
  let text;
  if (info.ready) {
    const width = info.textureSize?.width || 0;
    const height = info.textureSize?.height || 0;
    text = `夜间灯光：贴图 ${width}×${height} · ${
      nightLightsSettings.visible ? '夜半球叠加' : '已关闭'
    }`;
  } else if (info.textureState === 'error') {
    text = '夜间灯光：贴图加载失败（tex/earth-night-lights-3600.jpg）';
  } else {
    text = '夜间灯光：贴图加载中…';
  }
  if (nightLightsVisibleInput && nightLightsVisibleInput.disabled === info.ready) {
    nightLightsVisibleInput.disabled = !info.ready;
  }
  if (text === nightLightsStatusText) return;
  nightLightsStatusText = text;
  nightLightsStatus.textContent = text;
}

function syncNightLightsPanel() {
  if (nightLightsVisibleInput) {
    nightLightsVisibleInput.checked = nightLightsSettings.visible;
  }
  if (nightLightsColorInput) nightLightsColorInput.value = nightLightsSettings.color;
  if (nightLightsIntensityInput) {
    nightLightsIntensityInput.value = String(nightLightsSettings.intensity);
  }
  if (nightLightsIntensityValue) {
    nightLightsIntensityValue.textContent = nightLightsSettings.intensity.toFixed(2);
  }
  if (nightLightsShimmerInput) {
    nightLightsShimmerInput.value = String(nightLightsSettings.shimmer);
  }
  if (nightLightsShimmerValue) {
    nightLightsShimmerValue.textContent = `${Math.round(nightLightsSettings.shimmer * 100)}%`;
  }
  if (nightLightsSpeedInput) nightLightsSpeedInput.value = String(nightLightsSettings.speed);
  if (nightLightsSpeedValue) {
    nightLightsSpeedValue.textContent = nightLightsSettings.speed.toFixed(2);
  }
}

function applyNightLightsSettings() {
  nightLightsSettings = sanitizeNightLightsSettings(nightLightsSettings);
  if (nightLightsEffect) nightLightsEffect.apply(nightLightsSettings);
  syncNightLightsPanel();
  updateNightLightsStatus();
  return nightLightsSettings;
}

function sanitizeAttackSettings(value) {
  const settings = { ...DEFAULT_ATTACK_SETTINGS };
  if (!value || typeof value !== 'object') {
    settings.reflection = { ...DEFAULT_ATTACK_REFLECTION_SETTINGS };
    return settings;
  }

  if (typeof value.visible === 'boolean') settings.visible = value.visible;
  if (typeof value.attackCylinderVisible === 'boolean') {
    settings.attackCylinderVisible = value.attackCylinderVisible;
  }
  if (typeof value.shieldVisible === 'boolean') {
    settings.shieldVisible = value.shieldVisible;
  }
  if (typeof value.shieldRippleVisible === 'boolean') {
    settings.shieldRippleVisible = value.shieldRippleVisible;
  }
  const legacyColor =
    typeof value.color === 'string' && /^#[0-9a-f]{6}$/i.test(value.color)
      ? value.color.toLowerCase()
      : null;
  if (legacyColor) {
    settings.startColor = legacyColor;
    settings.endColor = legacyColor;
  }
  if (
    typeof value.startColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.startColor)
  ) {
    settings.startColor = value.startColor.toLowerCase();
  }
  if (
    typeof value.endColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.endColor)
  ) {
    settings.endColor = value.endColor.toLowerCase();
  }  if (
    typeof value.headColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.headColor)
  ) {
    settings.headColor = value.headColor.toLowerCase();
  }
  settings.lineGradientStops = sanitizeGradientStops(
    value.lineGradientStops,
    [
      { position: 0, color: settings.startColor || '#ff5c6c' },
      { position: 1, color: settings.endColor || '#ffb36b' }
    ]
  );
  settings.flowGradientStops = sanitizeGradientStops(
    value.flowGradientStops,
    [
      { position: 0, color: settings.endColor || '#ffb36b' },
      { position: 0.45, color: settings.headColor || '#ffffff' },
      { position: 1, color: '#8ff6ff' }
    ]
  );
  if (
    typeof value.shieldColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.shieldColor)
  ) {
    settings.shieldColor = value.shieldColor.toLowerCase();
  }
  if (
    typeof value.shieldBrightColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.shieldBrightColor)
  ) {
    settings.shieldBrightColor = value.shieldBrightColor.toLowerCase();
  }
  if (
    typeof value.shieldRippleInnerColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.shieldRippleInnerColor)
  ) {
    settings.shieldRippleInnerColor =
      value.shieldRippleInnerColor.toLowerCase();
  }
  if (
    typeof value.shieldRippleOuterColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.shieldRippleOuterColor)
  ) {
    settings.shieldRippleOuterColor =
      value.shieldRippleOuterColor.toLowerCase();
  }
  settings.sourceRippleInnerColor =
    typeof value.sourceRippleInnerColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.sourceRippleInnerColor)
      ? value.sourceRippleInnerColor.toLowerCase()
      : (settings.lineGradientStops[0]?.color || '#ff5c6c');
  settings.sourceRippleOuterColor =
    typeof value.sourceRippleOuterColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.sourceRippleOuterColor)
      ? value.sourceRippleOuterColor.toLowerCase()
      : (settings.lineGradientStops[settings.lineGradientStops.length - 1]?.color || '#ffb36b');
  if (
    typeof value.attackCylinderBottomColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.attackCylinderBottomColor)
  ) {
    settings.attackCylinderBottomColor =
      value.attackCylinderBottomColor.toLowerCase();
  }
  if (
    typeof value.attackCylinderTopColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.attackCylinderTopColor)
  ) {
    settings.attackCylinderTopColor =
      value.attackCylinderTopColor.toLowerCase();
  }
  settings.shieldGradientStops = sanitizeGradientStops(
    value.shieldGradientStops,
    [
      { position: 0, color: settings.shieldColor || '#0b2b40' },
      { position: 0.52, color: settings.shieldColor || '#165b86' },
      { position: 1, color: settings.shieldBrightColor || '#8ff0ff' }
    ]
  );

  const opacity = Number(value.opacity);
  const lineOpacity = Number(value.lineOpacity);
  if (Number.isFinite(lineOpacity)) {
    settings.lineOpacity = clampLightValue(lineOpacity, 0, 1);
  } else if (Number.isFinite(opacity)) {
    settings.lineOpacity = clampLightValue(opacity, 0, 1);
  }
  const flowOpacity = Number(value.flowOpacity);
  if (Number.isFinite(flowOpacity)) {
    settings.flowOpacity = clampLightValue(flowOpacity, 0, 1);
  }
  if (Number.isFinite(opacity)) settings.opacity = clampLightValue(opacity, 0, 1);
  const sourceRippleOpacity = Number(value.sourceRippleOpacity);
  if (Number.isFinite(sourceRippleOpacity)) {
    settings.sourceRippleOpacity = clampLightValue(sourceRippleOpacity, 0, 1);
  }
  const sourceRippleScale = Number(value.sourceRippleScale);
  if (Number.isFinite(sourceRippleScale)) {
    settings.sourceRippleScale = clampLightValue(sourceRippleScale, 0.25, 3);
  }
  [
    ['attackCylinderOpacity', 0, 1],
    ['attackCylinderBottomOpacity', 0, 1],
    ['attackCylinderTopOpacity', 0, 1],
    ['attackCylinderHeight', 0.25, 3],
    ['attackCylinderContrast', 0.5, 2.5],
    ['attackCylinderRadius', 0.0008, 0.008],
    ['attackCylinderGlow', 0, 3]
  ].forEach(([key, min, max]) => {
    const numeric = Number(value[key]);
    if (Number.isFinite(numeric)) {
      settings[key] = clampLightValue(numeric, min, max);
    }
  });
  const legacyGlow = Number(value.glow);
  const lineGlow = Number(value.lineGlow);
  const shieldGlow = Number(value.shieldGlow);
  settings.lineGlow = clampLightValue(
    Number.isFinite(lineGlow)
      ? lineGlow
      : (Number.isFinite(legacyGlow) ? legacyGlow : settings.lineGlow),
    0,
    3
  );
  settings.shieldGlow = clampLightValue(
    Number.isFinite(shieldGlow)
      ? shieldGlow
      : (Number.isFinite(legacyGlow) ? legacyGlow : settings.shieldGlow),
    0,
    3
  );
  const flowStyle = Number(value.flowStyle);
  if (Number.isFinite(flowStyle)) {
    settings.flowStyle = Math.round(clampLightValue(flowStyle, 0, 3));
  }
  const speed = Number(value.speed);
  if (Number.isFinite(speed)) settings.speed = clampLightValue(speed, 0.05, 2);
  const lineWidth = Number(value.lineWidth);
  if (Number.isFinite(lineWidth)) {
    settings.lineWidth = clampLightValue(lineWidth, 0.0006, 0.008);
  }
  const nearArcHeight = Number(value.nearArcHeight);
  if (Number.isFinite(nearArcHeight)) {
    settings.nearArcHeight = clampLightValue(nearArcHeight, 0.02, 0.35);
  }
  const nearTakeoffAngle = Number(value.nearTakeoffAngle);
  if (Number.isFinite(nearTakeoffAngle)) {
    settings.nearTakeoffAngle = clampLightValue(nearTakeoffAngle, 0, 80);
  }
  const nearLandingAngle = Number(value.nearLandingAngle);
  if (Number.isFinite(nearLandingAngle)) {
    settings.nearLandingAngle = clampLightValue(nearLandingAngle, 0, 80);
  }
  const farArcHeight = Number(value.farArcHeight);
  if (Number.isFinite(farArcHeight)) {
    settings.farArcHeight = clampLightValue(farArcHeight, 0.02, 0.35);
  }
  const farTakeoffAngle = Number(value.farTakeoffAngle);
  if (Number.isFinite(farTakeoffAngle)) {
    settings.farTakeoffAngle = clampLightValue(farTakeoffAngle, 0, 80);
  }
  const farLandingAngle = Number(value.farLandingAngle);
  if (Number.isFinite(farLandingAngle)) {
    settings.farLandingAngle = clampLightValue(farLandingAngle, 0, 80);
  }
  const shieldOpacity = Number(value.shieldOpacity);
  if (Number.isFinite(shieldOpacity)) {
    settings.shieldOpacity = clampLightValue(shieldOpacity, 0, 1);
  }
  [
    ['shieldShellOpacity', 0, 1],
    ['shieldDomeOutlineOpacity', 0, 1],
    ['shieldFaceOpacity', 0, 1],
    ['shieldOutlineOpacity', 0, 1],
    ['shieldMarkerOpacity', 0, 1],
    ['shieldSweepStrength', 0, 4],
    ['shieldRippleOpacity', 0, 1],
    ['shieldRippleScale', 0.25, 3],
    ['shieldRippleSpeed', 0.05, 2],
    ['shieldRippleBandWidth', 0.004, 0.12]
  ].forEach(([key, min, max]) => {
    const numeric = Number(value[key]);
    if (Number.isFinite(numeric)) {
      settings[key] = clampLightValue(numeric, min, max);
    }
  });

  const rippleRingCount = Number(value.shieldRippleRingCount);
  if (Number.isFinite(rippleRingCount)) {
    settings.shieldRippleRingCount = Math.round(
      clampLightValue(rippleRingCount, 1, 8)
    );
  }

  settings.reflection = sanitizeAttackReflectionSettings(value.reflection);
  return settings;
}

function readSavedAttackSettings(
  legacyReflection = null,
  legacyReflectionStrength = null
) {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(ATTACK_STORAGE_KEY) || 'null');
  } catch {
    saved = null;
  }

  const settings = sanitizeAttackSettings(saved);
  if (!saved || !Object.prototype.hasOwnProperty.call(saved, 'reflection')) {
    settings.reflection = sanitizeAttackReflectionSettings(
      legacyReflection,
      legacyReflectionStrength
    );
  }
  return settings;
}

function saveAttackSettings() {
  try {
    localStorage.setItem(ATTACK_STORAGE_KEY, JSON.stringify(attackSettings));
  } catch {
    // Ignore unavailable or malformed local storage.
  }
}

function saveAttackReflectionSettings() {
  attackSettings.reflection = { ...attackReflectionSettings };
  saveAttackSettings();
}

function applyAttackSettings() {
  if (!attackEffectLayer) return;
  drawGradientLut(attackLineLut, attackLineStops);
  drawGradientLut(attackFlowLut, attackFlowStops);
  drawGradientLut(attackShieldLut, shieldStops);
  attackSettings.lineGradientStops = cloneGradientStops(attackLineStops);
  attackSettings.flowGradientStops = cloneGradientStops(attackFlowStops);
  attackSettings.shieldGradientStops = cloneGradientStops(shieldStops);
  const gradientTextures = {
    lineGradient: attackLineLut.texture,
    flowGradient: attackFlowLut.texture,
    shieldGradient: attackShieldLut.texture
  };
  attackEffectLayer.apply(attackSettings, gradientTextures);
  attackReflectionLayer?.apply(attackSettings, gradientTextures);
}
function syncAttackPanel() {
  if (!attackVisibleInput) return;

  attackVisibleInput.checked = attackSettings.visible;
  attackGlowInput.value = String(attackSettings.lineGlow);
  attackGlowValue.textContent = attackSettings.lineGlow.toFixed(2);
  attackShieldGlowInput.value = String(attackSettings.shieldGlow);
  attackShieldGlowValue.textContent = attackSettings.shieldGlow.toFixed(2);
  attackFlowStyleInput.value = String(attackSettings.flowStyle);
  attackOpacityInput.value = String(attackSettings.lineOpacity);
  attackOpacityValue.textContent =
    `${Math.round(attackSettings.lineOpacity * 100)}%`;
  attackFlowOpacityInput.value = String(attackSettings.flowOpacity);
  attackFlowOpacityValue.textContent =
    `${Math.round(attackSettings.flowOpacity * 100)}%`;
  attackSourceRippleInnerColorInput.value =
    attackSettings.sourceRippleInnerColor;
  attackSourceRippleOuterColorInput.value =
    attackSettings.sourceRippleOuterColor;
  attackSourceRippleOpacityInput.value =
    String(attackSettings.sourceRippleOpacity);
  attackSourceRippleOpacityValue.textContent =
    `${Math.round(attackSettings.sourceRippleOpacity * 100)}%`;
  attackSourceRippleScaleInput.value =
    String(attackSettings.sourceRippleScale);
  attackSourceRippleScaleValue.textContent =
    `${attackSettings.sourceRippleScale.toFixed(2)}×`;
  attackCylinderVisibleInput.checked = attackSettings.attackCylinderVisible;
  attackCylinderBottomColorInput.value =
    attackSettings.attackCylinderBottomColor;
  attackCylinderTopColorInput.value =
    attackSettings.attackCylinderTopColor;
  ATTACK_CYLINDER_CONTROLS.forEach(
    ([input, valueLabel, key, , , format]) => {
      input.value = String(attackSettings[key]);
      valueLabel.textContent = format === 'percent'
        ? `${Math.round(attackSettings[key] * 100)}%`
        : format === 'decimal4'
          ? attackSettings[key].toFixed(4)
          : format === 'decimal2'
            ? attackSettings[key].toFixed(2)
            : `${attackSettings[key].toFixed(2)}×`;
    }
  );
  attackSpeedInput.value = String(attackSettings.speed);
  attackSpeedValue.textContent = `${attackSettings.speed.toFixed(2)}×`;
  attackLineWidthInput.value = String(attackSettings.lineWidth);
  attackLineWidthValue.textContent = attackSettings.lineWidth.toFixed(4);
  attackNearArcHeightInput.value = String(attackSettings.nearArcHeight);
  attackNearArcHeightValue.textContent = attackSettings.nearArcHeight.toFixed(3);
  attackNearTakeoffInput.value = String(attackSettings.nearTakeoffAngle);
  attackNearTakeoffValue.textContent = `${Math.round(attackSettings.nearTakeoffAngle)}°`;
  attackNearLandingInput.value = String(attackSettings.nearLandingAngle);
  attackNearLandingValue.textContent = `${Math.round(attackSettings.nearLandingAngle)}°`;
  attackFarArcHeightInput.value = String(attackSettings.farArcHeight);
  attackFarArcHeightValue.textContent = attackSettings.farArcHeight.toFixed(3);
  attackFarTakeoffInput.value = String(attackSettings.farTakeoffAngle);
  attackFarTakeoffValue.textContent = `${Math.round(attackSettings.farTakeoffAngle)}°`;
  attackFarLandingInput.value = String(attackSettings.farLandingAngle);
  attackFarLandingValue.textContent = `${Math.round(attackSettings.farLandingAngle)}°`;
  const referenceInfo = getAttackReferenceInfo(GLOBE_LON_OFFSET);
  if (referenceInfo) {
    if (attackNearReferenceLabel) {
      attackNearReferenceLabel.textContent =
        `${referenceInfo.near.name} · ${referenceInfo.near.angleDegrees.toFixed(1)}°`;
    }
    if (attackFarReferenceLabel) {
      attackFarReferenceLabel.textContent =
        `${referenceInfo.far.name} · ${referenceInfo.far.angleDegrees.toFixed(1)}°`;
    }
  }
  attackShieldVisibleInput.checked = attackSettings.shieldVisible;
  attackShieldRippleVisibleInput.checked = attackSettings.shieldRippleVisible;
  attackShieldRippleInnerColorInput.value =
    attackSettings.shieldRippleInnerColor;
  attackShieldRippleOuterColorInput.value =
    attackSettings.shieldRippleOuterColor;
  ATTACK_SHIELD_RIPPLE_CONTROLS.forEach(
    ([input, valueLabel, key, , , format]) => {
      input.value = String(attackSettings[key]);
      valueLabel.textContent = format === 'percent'
        ? `${Math.round(attackSettings[key] * 100)}%`
        : format === 'integer'
          ? String(attackSettings[key])
          : format === 'decimal'
            ? attackSettings[key].toFixed(3)
            : `${attackSettings[key].toFixed(2)}×`;
    }
  );
  renderGradientBar('shield');
  syncStopEditor('shield');
  attackShieldOpacityInput.value = String(attackSettings.shieldOpacity);
  attackShieldOpacityValue.textContent =
    `${Math.round(attackSettings.shieldOpacity * 100)}%`;
  ATTACK_SHIELD_COMPONENT_CONTROLS.forEach(
    ([input, valueLabel, key, , , format]) => {
      input.value = String(attackSettings[key]);
      valueLabel.textContent = format === 'percent'
        ? `${Math.round(attackSettings[key] * 100)}%`
        : `${attackSettings[key].toFixed(2)}×`;
    }
  );
  applyAttackSettings();
}

function sanitizeFlightSettings(value) {
  const settings = { ...DEFAULT_FLIGHT_SETTINGS };
  if (!value || typeof value !== 'object') return settings;

  if (typeof value.visible === 'boolean') settings.visible = value.visible;
  if (typeof value.dateId === 'string' && value.dateId.trim()) {
    settings.dateId = value.dateId.trim();
  }
  if (typeof value.airportsVisible === 'boolean') {
    settings.airportsVisible = value.airportsVisible;
  }
  if (typeof value.airportPillarVisible === 'boolean') {
    settings.airportPillarVisible = value.airportPillarVisible;
  }
  if (typeof value.routesVisible === 'boolean') {
    settings.routesVisible = value.routesVisible;
  }
  if (typeof value.activeVisible === 'boolean') {
    settings.activeVisible = value.activeVisible;
  }
  if (typeof value.playing === 'boolean') settings.playing = value.playing;

  ['airportColor', 'routeColor', 'activeColor'].forEach((key) => {
    if (typeof value[key] === 'string' && /^#[0-9a-f]{6}$/i.test(value[key])) {
      settings[key] = value[key].toLowerCase();
    }
  });

  [
    ['airportSize', 0.8, 10],
    ['airportOpacity', 0, 1],
    ['airportPillarHeight', 0.002, 0.4],
    ['airportPillarWidth', 0.0005, 0.08],
    ['airportPillarOpacity', 0, 1],
    ['airportPillarSoftness', 0.15, 6],
    ['routeOpacity', 0, 0.5],
    ['routeWidth', 0.00015, 0.008],
    ['activeOpacity', 0, 1],
    ['trailMinutes', 1, 90],
    ['activeGlow', 0, 3],
    ['speed', 30, 3600]
  ].forEach(([key, min, max]) => {
    const numeric = Number(value[key]);
    if (Number.isFinite(numeric)) {
      settings[key] = clampLightValue(numeric, min, max);
    }
  });

  const timeSeconds = Number(value.timeSeconds);
  if (Number.isFinite(timeSeconds)) {
    settings.timeSeconds = ((timeSeconds % 86400) + 86400) % 86400;
  }
  return settings;
}

function readSavedFlightSettings() {
  try {
    return sanitizeFlightSettings(
      JSON.parse(localStorage.getItem(FLIGHT_STORAGE_KEY) || 'null')
    );
  } catch {
    return { ...DEFAULT_FLIGHT_SETTINGS };
  }
}

function saveFlightSettings() {
  try {
    localStorage.setItem(FLIGHT_STORAGE_KEY, JSON.stringify(flightSettings));
  } catch {
    // Ignore unavailable or malformed local storage.
  }
}

function formatFlightClock(seconds) {
  const safeSeconds = ((Number(seconds) || 0) % 86400 + 86400) % 86400;
  const totalMinutes = Math.floor(safeSeconds / 60) % 1440;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

// ---------- 全球地震图层 ----------
function sanitizeEarthquakeSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const readNumber = (key, min, max, fallback) => {
    const value = Number(source[key]);
    if (!Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, value));
  };
  const readColor = (key, fallback) =>
    typeof source[key] === 'string' && /^#[0-9a-f]{6}$/i.test(source[key])
      ? source[key]
      : fallback;
  return {
    visible:
      typeof source.visible === 'boolean'
        ? source.visible
        : EARTHQUAKE_DEFAULTS.visible,
    minMagnitude: readNumber('minMagnitude', 2.5, 7.5, EARTHQUAKE_DEFAULTS.minMagnitude),
    maxCount: Math.round(readNumber('maxCount', 100, 2000, EARTHQUAKE_DEFAULTS.maxCount)),
    pointSize: readNumber('pointSize', 0.4, 3, EARTHQUAKE_DEFAULTS.pointSize),
    pulseSpeed: readNumber('pulseSpeed', 0, 3, EARTHQUAKE_DEFAULTS.pulseSpeed),
    opacity: readNumber('opacity', 0, 1, EARTHQUAKE_DEFAULTS.opacity),
    glow: readNumber('glow', 0, 3, EARTHQUAKE_DEFAULTS.glow),
    colorShallow: readColor('colorShallow', EARTHQUAKE_DEFAULTS.colorShallow),
    colorMid: readColor('colorMid', EARTHQUAKE_DEFAULTS.colorMid),
    colorDeep: readColor('colorDeep', EARTHQUAKE_DEFAULTS.colorDeep),
    timeAxis:
      typeof source.timeAxis === 'boolean'
        ? source.timeAxis
        : EARTHQUAKE_DEFAULTS.timeAxis,
    timePlaying: source.timePlaying === true,
    timePosition: readNumber('timePosition', 0, 1, EARTHQUAKE_DEFAULTS.timePosition),
    timeSpeed: readNumber('timeSpeed', 0.5, 10, EARTHQUAKE_DEFAULTS.timeSpeed),
    timeFreshHours: readNumber(
      'timeFreshHours',
      1,
      240,
      EARTHQUAKE_DEFAULTS.timeFreshHours
    ),
    timeTailDays: readNumber(
      'timeTailDays',
      0,
      30,
      EARTHQUAKE_DEFAULTS.timeTailDays
    )
  };
}

function readSavedEarthquakeSettings() {
  try {
    const saved = JSON.parse(
      localStorage.getItem(EARTHQUAKE_STORAGE_KEY) || 'null'
    );
    return sanitizeEarthquakeSettings(saved);
  } catch {
    return sanitizeEarthquakeSettings(null);
  }
}

function saveEarthquakeSettings() {
  try {
    localStorage.setItem(EARTHQUAKE_STORAGE_KEY, JSON.stringify(earthquakeSettings));
  } catch {
    // Ignore unavailable or malformed local storage.
  }
}

function updateEarthquakeStatus() {
  if (!earthquakeStatus) return;
  if (!earthquakeMeta) {
    earthquakeStatus.textContent = earthquakeLoadFailed
      ? '地震数据：读取失败（确认 data/earthquakes.json 存在）'
      : '地震数据：准备加载…';
    return;
  }
  const info = earthquakeLayer?.getInfo();
  const total = earthquakeMeta.total || 0;
  const shown = info?.shown || 0;
  const time = info?.time;
  const generated = earthquakeMeta.generatedAt
    ? new Date(earthquakeMeta.generatedAt)
    : null;
  const stamp =
    generated && Number.isFinite(generated.getTime())
      ? `${generated.getMonth() + 1} 月 ${generated.getDate()} 日`
      : '';
  // 时间轴打开时这条状态行跟着播放头走（拖尾窗口内多少条 / 累计多少条），否则就是静态的「当前显示」
  const countText = time?.axis
    ? time.tailDays > 0
      ? `最近 ${formatEarthquakeDays(time.tailDays)}内 ${time.alive || 0} 条（累计 ${
          time.occurred || 0
        } 条）`
      : `当前时刻已发生 ${time.alive || 0} 条`
    : `当前显示 ${shown} 条`;
  earthquakeStatus.textContent =
    `地震数据：USGS ${total} 条（M2.5+，近 30 天` +
    `${stamp ? `，${stamp}抓取` : ''}） · ${countText}`;
}

async function loadEarthquakeData(force = false) {
  if (earthquakeLoadPromise && !force) return earthquakeLoadPromise;
  earthquakeLoadPromise = (async () => {
    try {
      const response = await fetch(`${EARTHQUAKE_DATA_URL}${force ? `&t=${Date.now()}` : ''}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      const info = earthquakeLayer?.setData(payload);
      earthquakeMeta = {
        total: payload.count || payload.quakes?.length || 0,
        feed: payload.feed || '',
        generatedAt: payload.generatedAt || '',
        source: payload.source || 'USGS'
      };
      earthquakeLoadFailed = false;
      applyEarthquakeSettings();
      if (info) updateEarthquakeStatus();
      return info;
    } catch (error) {
      earthquakeLoadFailed = true;
      earthquakeMeta = null;
      updateEarthquakeStatus();
      throw error;
    }
  })();
  return earthquakeLoadPromise;
}

function applyEarthquakeSettings() {
  if (!earthquakeLayer) return null;
  const info = earthquakeLayer.apply({
    ...earthquakeSettings,
    visible: layerMasterStates.earthquake !== false && earthquakeSettings.visible,
    morph: clamp01(gradientUniforms.uMorph.value),
    timeAxis: earthquakeSettings.timeAxis,
    now: earthquakeSettings.timePosition,
    freshHours: earthquakeSettings.timeFreshHours,
    tailDays: earthquakeSettings.timeTailDays
  });
  earthquakeTimeSpanDays = Math.max(1, info?.time?.spanDays || 1);
  syncEarthquakePanel();
  updateEarthquakeStatus();
  updateEarthquakeTimeUi();
  return info;
}

// 时间轴：只改 uniform，不重建实例缓冲（拖进度条时不会重写 2000 个实例属性）
function setEarthquakeTime(position, { persist = false } = {}) {
  const value = Math.min(1, Math.max(0, Number(position)));
  if (!Number.isFinite(value)) return;
  earthquakeSettings.timePosition = value;
  earthquakeLayer?.update({ now: value });
  if (persist) saveEarthquakeSettings();
  updateEarthquakeStatus();
  updateEarthquakeTimeUi();
}

// 30 天跨度，所以精确到「月-日 时:分」（UTC）
function formatEarthquakeClock(ms) {
  const date = new Date(ms);
  if (!Number.isFinite(date.getTime())) return '—';
  const pad = (value) => String(value).padStart(2, '0');
  return (
    `${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`
  );
}

// 拖尾窗口的天数：整数不带小数点，0.5 这种保留一位
function formatEarthquakeDays(days) {
  const value = Math.max(0, Number(days) || 0);
  return Number.isInteger(value) ? `${value} 天` : `${value.toFixed(1)} 天`;
}

function updateEarthquakeTimeUi() {
  if (!earthquakeTimeValue) return;
  const info = earthquakeLayer?.getInfo();
  const time = info?.time;
  if (!time) {
    earthquakeTimeValue.textContent = '—';
    if (earthquakeTimeCount) earthquakeTimeCount.textContent = '—';
    return;
  }
  const clock = formatEarthquakeClock(time.nowMs);
  const tail = time.tailDays > 0 ? `近 ${formatEarthquakeDays(time.tailDays)} ${time.alive} 条` : null;
  const summary = tail
    ? `${tail}（累计 ${time.occurred}）`
    : `已发生 ${time.alive} / ${time.total}`;
  const stamp = `${clock}|${summary}|${earthquakeSettings.timePlaying}|${time.axis}|${Math.round(
    earthquakeSettings.timePosition * 1000
  )}`;
  if (stamp === earthquakeTimeUiStamp) return;
  earthquakeTimeUiStamp = stamp;
  earthquakeTimeValue.textContent = clock;
  if (earthquakeTimeCount) {
    earthquakeTimeCount.textContent = time.axis ? summary : '静态展示';
  }
  if (document.activeElement !== earthquakeTimeInput && earthquakeTimeInput) {
    earthquakeTimeInput.value = String(Math.round(earthquakeSettings.timePosition * 1000));
  }
  if (earthquakeTimePlayButton) {
    earthquakeTimePlayButton.textContent = earthquakeSettings.timePlaying ? '暂停' : '播放';
    earthquakeTimePlayButton.disabled = !time.axis;
  }
  if (earthquakeTimeInput) earthquakeTimeInput.disabled = !time.axis;
  if (earthquakeTimeLatestButton) earthquakeTimeLatestButton.disabled = !time.axis;
  if (earthquakeTimeTailInput) earthquakeTimeTailInput.disabled = !time.axis;
  if (earthquakeTimeTailValue) {
    earthquakeTimeTailValue.textContent =
      earthquakeSettings.timeTailDays > 0
        ? `最近 ${formatEarthquakeDays(earthquakeSettings.timeTailDays)}`
        : '全部保留';
  }
}

function syncEarthquakePanel() {
  const settings = earthquakeSettings;
  if (earthquakeVisibleInput) earthquakeVisibleInput.checked = settings.visible;
  const pairs = [
    [earthquakeMinMagnitudeInput, earthquakeMinMagnitudeValue, settings.minMagnitude,
      `M${settings.minMagnitude.toFixed(1)}`],
    [earthquakeMaxCountInput, earthquakeMaxCountValue, settings.maxCount,
      `${Math.round(settings.maxCount)} 条`],
    [earthquakePointSizeInput, earthquakePointSizeValue, settings.pointSize,
      `${settings.pointSize.toFixed(2)}×`],
    [earthquakePulseSpeedInput, earthquakePulseSpeedValue, settings.pulseSpeed,
      settings.pulseSpeed.toFixed(2)],
    [earthquakeOpacityInput, earthquakeOpacityValue, settings.opacity,
      `${Math.round(settings.opacity * 100)}%`],
    [earthquakeGlowInput, earthquakeGlowValue, settings.glow, settings.glow.toFixed(2)],
    [earthquakeTimeSpeedInput, earthquakeTimeSpeedValue, settings.timeSpeed,
      `${settings.timeSpeed.toFixed(1)} 天/秒`],
    [earthquakeTimeFreshInput, earthquakeTimeFreshValue, settings.timeFreshHours,
      `${Math.round(settings.timeFreshHours)} 小时`],
    [earthquakeTimeTailInput, earthquakeTimeTailValue, settings.timeTailDays,
      settings.timeTailDays > 0
        ? `最近 ${formatEarthquakeDays(settings.timeTailDays)}`
        : '全部保留']
  ];
  for (const [input, label, value, text] of pairs) {
    if (input && document.activeElement !== input) input.value = String(value);
    if (label) label.textContent = text;
  }
  if (earthquakeTimeAxisInput) earthquakeTimeAxisInput.checked = settings.timeAxis;
  if (earthquakeColorShallowInput && document.activeElement !== earthquakeColorShallowInput) {
    earthquakeColorShallowInput.value = settings.colorShallow;
  }
  if (earthquakeColorMidInput && document.activeElement !== earthquakeColorMidInput) {
    earthquakeColorMidInput.value = settings.colorMid;
  }
  if (earthquakeColorDeepInput && document.activeElement !== earthquakeColorDeepInput) {
    earthquakeColorDeepInput.value = settings.colorDeep;
  }
}

function updateEarthquakeAnimation(delta) {
  if (!earthquakeLayer) return;
  if (layerMasterStates.earthquake === false || !earthquakeSettings.visible) return;
  if (!earthquakeLayer.group.visible) return;
  earthquakeAnimationTime += delta;
  let advanced = false;
  if (earthquakeSettings.timeAxis && earthquakeSettings.timePlaying) {
    const spanDays = Math.max(0.1, earthquakeTimeSpanDays);
    // 切后台回来时 rAF 的 delta 是「停了多久」，直接推进会让播放头整段跳掉，
    // 所以按 10 fps 封顶（正常帧率下 delta < 0.017，速度完全不变）
    const step =
      (Math.min(delta, 0.1) * Math.max(0.1, earthquakeSettings.timeSpeed)) / spanDays;
    let position = earthquakeSettings.timePosition + step;
    // 走到最新就跑回最早，方便反复看这 30 天的演进
    if (position >= 1) position -= Math.floor(position);
    earthquakeSettings.timePosition = position;
    advanced = true;
  }
  earthquakeLayer.update({
    time: earthquakeAnimationTime,
    morph: clamp01(gradientUniforms.uMorph.value),
    now: earthquakeSettings.timePosition,
    timeAxis: earthquakeSettings.timeAxis
  });
  if (advanced) {
    updateEarthquakeStatus();
    updateEarthquakeTimeUi();
  }
}

// 地震面板接线：滑块/取色器都是「input 实时预览 + change 落盘」，
// 滑块的读数由 syncEarthquakePanel() 统一回写，避免两处各写一遍格式。
earthquakeVisibleInput?.addEventListener('change', () => {
  earthquakeSettings.visible = earthquakeVisibleInput.checked;
  saveEarthquakeSettings();
  applyEarthquakeSettings();
  if (earthquakeSettings.visible) void loadEarthquakeData();
});

for (const [input, key] of [
  [earthquakeMinMagnitudeInput, 'minMagnitude'],
  [earthquakeMaxCountInput, 'maxCount'],
  [earthquakePointSizeInput, 'pointSize'],
  [earthquakePulseSpeedInput, 'pulseSpeed'],
  [earthquakeOpacityInput, 'opacity'],
  [earthquakeGlowInput, 'glow']
]) {
  if (!input) continue;
  input.addEventListener('input', () => {
    earthquakeSettings[key] = Number(input.value);
    applyEarthquakeSettings();
  });
  input.addEventListener('change', () => {
    earthquakeSettings[key] = Number(input.value);
    earthquakeSettings = sanitizeEarthquakeSettings(earthquakeSettings);
    saveEarthquakeSettings();
    applyEarthquakeSettings();
  });
}

for (const [input, key] of [
  [earthquakeColorShallowInput, 'colorShallow'],
  [earthquakeColorMidInput, 'colorMid'],
  [earthquakeColorDeepInput, 'colorDeep']
]) {
  if (!input) continue;
  input.addEventListener('input', () => {
    earthquakeSettings[key] = input.value;
    applyEarthquakeSettings();
  });
  input.addEventListener('change', () => {
    earthquakeSettings[key] = input.value;
    saveEarthquakeSettings();
    applyEarthquakeSettings();
  });
}

earthquakeResetButton?.addEventListener('click', () => {
  earthquakeSettings = sanitizeEarthquakeSettings(null);
  saveEarthquakeSettings();
  applyEarthquakeSettings();
});

earthquakeReloadButton?.addEventListener('click', () => {
  earthquakeLoadPromise = null;
  earthquakeReloadButton.disabled = true;
  void loadEarthquakeData(true)
    .catch(() => {})
    .finally(() => {
      earthquakeReloadButton.disabled = false;
    });
});

// ---- 地震时间轴 ----
earthquakeTimeAxisInput?.addEventListener('change', () => {
  earthquakeSettings.timeAxis = earthquakeTimeAxisInput.checked;
  if (!earthquakeSettings.timeAxis) earthquakeSettings.timePlaying = false;
  saveEarthquakeSettings();
  // 开关决定「是否按 maxCount 截断实例」，需要重建一次缓冲
  applyEarthquakeSettings();
});

earthquakeTimeInput?.addEventListener('input', () => {
  setEarthquakeTime(Number(earthquakeTimeInput.value) / 1000);
});

earthquakeTimeInput?.addEventListener('change', () => {
  setEarthquakeTime(Number(earthquakeTimeInput.value) / 1000, { persist: true });
});

earthquakeTimePlayButton?.addEventListener('click', () => {
  earthquakeSettings.timePlaying = !earthquakeSettings.timePlaying;
  if (!earthquakeSettings.timeAxis) earthquakeSettings.timeAxis = true;
  // 已经停在最新时刻再点播放，就从头开始放
  if (earthquakeSettings.timePlaying && earthquakeSettings.timePosition >= 0.999) {
    earthquakeSettings.timePosition = 0;
    earthquakeLayer?.update({ now: 0 });
  }
  saveEarthquakeSettings();
  applyEarthquakeSettings();
});

earthquakeTimeLatestButton?.addEventListener('click', () => {
  earthquakeSettings.timePlaying = false;
  setEarthquakeTime(1, { persist: true });
  applyEarthquakeSettings();
});

for (const [input, key, valueOf, label, format] of [
  [earthquakeTimeSpeedInput, 'timeSpeed', (raw) => Number(raw),
    earthquakeTimeSpeedValue, (value) => `${value.toFixed(1)} 天/秒`],
  [earthquakeTimeFreshInput, 'timeFreshHours', (raw) => Number(raw),
    earthquakeTimeFreshValue, (value) => `${Math.round(value)} 小时`],
  [earthquakeTimeTailInput, 'timeTailDays', (raw) => Number(raw),
    earthquakeTimeTailValue,
    (value) => (value > 0 ? `最近 ${formatEarthquakeDays(value)}` : '全部保留')]
]) {
  if (!input) continue;
  const useUniformOnly = (key === 'timeFreshHours' || key === 'timeTailDays');
  input.addEventListener('input', () => {
    earthquakeSettings[key] = valueOf(input.value);
    if (label) label.textContent = format(earthquakeSettings[key]);
    if (!useUniformOnly) return;
    // 「新震高亮」/「拖尾窗口」都只是一个 uniform，不用重建缓冲
    if (key === 'timeFreshHours') earthquakeLayer?.update({ freshHours: earthquakeSettings.timeFreshHours });
    else earthquakeLayer?.update({ tailDays: earthquakeSettings.timeTailDays });
    updateEarthquakeStatus();
    updateEarthquakeTimeUi();
  });
  input.addEventListener('change', () => {
    earthquakeSettings[key] = valueOf(input.value);
    earthquakeSettings = sanitizeEarthquakeSettings(earthquakeSettings);
    saveEarthquakeSettings();
    syncEarthquakePanel();
    if (!useUniformOnly) return;
    if (key === 'timeFreshHours') earthquakeLayer?.update({ freshHours: earthquakeSettings.timeFreshHours });
    else earthquakeLayer?.update({ tailDays: earthquakeSettings.timeTailDays });
    updateEarthquakeStatus();
    updateEarthquakeTimeUi();
  });
}

// ---------- 台风 / 气旋图层 ----------
function sanitizeTyphoonSettings(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const readNumber = (key, min, max, fallback) => {
    const value = Number(source[key]);
    if (!Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, value));
  };
  const readColor = (key, fallback) =>
    typeof source[key] === 'string' && /^#[0-9a-f]{6}$/i.test(source[key])
      ? source[key]
      : fallback;
  return {
    visible:
      typeof source.visible === 'boolean' ? source.visible : TYPHOON_DEFAULTS.visible,
    maxStorms: Math.round(readNumber('maxStorms', 4, 120, TYPHOON_DEFAULTS.maxStorms)),
    minWind: readNumber('minWind', 34, 140, TYPHOON_DEFAULTS.minWind),
    lineWidth: readNumber('lineWidth', 0.0008, 0.02, TYPHOON_DEFAULTS.lineWidth),
    opacity: readNumber('opacity', 0, 1, TYPHOON_DEFAULTS.opacity),
    flowSpeed: readNumber('flowSpeed', 0, 2, TYPHOON_DEFAULTS.flowSpeed),
    markerSize: readNumber('markerSize', 0.4, 3, TYPHOON_DEFAULTS.markerSize),
    spinSpeed: readNumber('spinSpeed', 0, 4, TYPHOON_DEFAULTS.spinSpeed),
    colorWeak: readColor('colorWeak', TYPHOON_DEFAULTS.colorWeak),
    colorMid: readColor('colorMid', TYPHOON_DEFAULTS.colorMid),
    colorStrong: readColor('colorStrong', TYPHOON_DEFAULTS.colorStrong),
    timeAxis:
      typeof source.timeAxis === 'boolean' ? source.timeAxis : TYPHOON_DEFAULTS.timeAxis,
    timePlaying:
      typeof source.timePlaying === 'boolean'
        ? source.timePlaying
        : TYPHOON_DEFAULTS.timePlaying,
    timeSpeed: readNumber('timeSpeed', 2, 180, TYPHOON_DEFAULTS.timeSpeed),
    timeTailDays: readNumber('timeTailDays', 3, 240, TYPHOON_DEFAULTS.timeTailDays),
    timePosition: readNumber('timePosition', 0, 1, TYPHOON_DEFAULTS.timePosition),
    focus: typeof source.focus === 'boolean' ? source.focus : TYPHOON_DEFAULTS.focus,
    focusSpeed: readNumber('focusSpeed', 0.2, 6, TYPHOON_DEFAULTS.focusSpeed),
    focusPosition: readNumber('focusPosition', 0, 1, TYPHOON_DEFAULTS.focusPosition),
    forecast:
      typeof source.forecast === 'boolean' ? source.forecast : TYPHOON_DEFAULTS.forecast,
    forecastOpacity: readNumber(
      'forecastOpacity',
      0,
      1,
      TYPHOON_DEFAULTS.forecastOpacity
    ),
    windRadii:
      typeof source.windRadii === 'boolean'
        ? source.windRadii
        : TYPHOON_DEFAULTS.windRadii,
    windRadiiOpacity: readNumber(
      'windRadiiOpacity',
      0,
      1,
      TYPHOON_DEFAULTS.windRadiiOpacity
    ),
    windRadiiScale: readNumber('windRadiiScale', 1, 6, TYPHOON_DEFAULTS.windRadiiScale)
  };
}

function readSavedTyphoonSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(TYPHOON_STORAGE_KEY) || 'null');
    return sanitizeTyphoonSettings(saved);
  } catch {
    return sanitizeTyphoonSettings(null);
  }
}

function saveTyphoonSettings() {
  try {
    localStorage.setItem(TYPHOON_STORAGE_KEY, JSON.stringify(typhoonSettings));
  } catch {
    // Ignore unavailable or malformed local storage.
  }
}

// ---- 聚焦系统 / 全域模式：两套播放头与播放速度分开存，来回切换不会互相踩 ----
function typhoonPlayhead() {
  return typhoonSettings.focus ? typhoonSettings.focusPosition : typhoonSettings.timePosition;
}

function setTyphoonPlayhead(value) {
  if (typhoonSettings.focus) typhoonSettings.focusPosition = value;
  else typhoonSettings.timePosition = value;
}

function typhoonPlaybackSpeed() {
  return typhoonSettings.focus ? typhoonSettings.focusSpeed : typhoonSettings.timeSpeed;
}

function updateTyphoonStatus() {
  if (!typhoonStatus) return;
  const info = typhoonLayer?.getInfo();
  const focus = info?.focus;
  if (focus?.active) {
    const peak = focus.peakMs ? formatTyphoonClock(focus.peakMs) : '—';
    const pressure = focus.minPressure > 0 ? `${Math.round(focus.minPressure)} hPa` : '—';
    typhoonStatus.textContent =
      `聚焦：${focus.name}（${focus.season}，${focus.basin}）· ${focus.points} 个路径点 / ` +
      `${focus.radiusPoints} 个带风圈 · 峰值 ${Math.round(focus.maxWind)} kt / ${pressure}（${peak}）· ` +
      `生命周期 ${focus.spanDays.toFixed(2)} 天`;
    if (typhoonFocusState) typhoonFocusState.textContent = '已启用';
    return;
  }
  if (!typhoonMeta) {
    typhoonStatus.textContent = typhoonLoadFailed
      ? '台风数据：读取失败（确认 data/typhoons.json 存在）'
      : '台风数据：准备加载…';
    if (typhoonFocusState) {
      typhoonFocusState.textContent = focus ? '已关闭' : '数据缺失';
    }
    return;
  }
  const total = typhoonMeta.stormCount || 0;
  const time = info?.time;
  const probe = time?.axis
    ? typhoonLayer?.getInfo().probeTime?.(time.position)
    : null;
  const shown = probe
    ? `当前可见 ${probe.active + probe.finishedVisible} 个（进行中 ${probe.active}）`
    : `当前显示 ${info?.shownStorms || 0} 个`;
  const basins = Array.isArray(typhoonMeta.basins) ? typhoonMeta.basins.join('/') : '';
  const newest = info?.newest ? new Date(info.newest) : null;
  const stamp =
    newest && Number.isFinite(newest.getTime())
      ? `${newest.getUTCFullYear()}-${String(newest.getUTCMonth() + 1).padStart(2, '0')}-${String(newest.getUTCDate()).padStart(2, '0')}`
      : '';
  typhoonStatus.textContent =
    `台风数据：IBTrACS 近 3 年 ${total} 个系统（${basins}）` +
    `${stamp ? ` · 最近一次 ${stamp}` : ''} · ${shown}`;
  if (typhoonFocusState) typhoonFocusState.textContent = focus ? '已关闭' : '数据缺失';
}

async function loadTyphoonData(force = false) {
  if (typhoonLoadPromise && !force) return typhoonLoadPromise;
  typhoonLoadPromise = (async () => {
    try {
      const response = await fetch(`${TYPHOON_DATA_URL}${force ? `&t=${Date.now()}` : ''}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      const info = typhoonLayer?.setData(payload);
      typhoonMeta = {
        stormCount: payload.stormCount || payload.storms?.length || 0,
        pointCount: payload.pointCount || 0,
        basins: payload.basins || [],
        seasons: payload.seasons || [],
        feed: payload.feed || '',
        generatedAt: payload.generatedAt || '',
        source: payload.source || 'IBTrACS'
      };
      typhoonLoadFailed = false;
      applyTyphoonSettings();
      if (info) updateTyphoonStatus();
      return info;
    } catch (error) {
      typhoonLoadFailed = true;
      typhoonMeta = null;
      updateTyphoonStatus();
      throw error;
    }
  })();
  return typhoonLoadPromise;
}

async function loadTyphoonFocusData(force = false) {
  if (typhoonFocusPromise && !force) return typhoonFocusPromise;
  typhoonFocusPromise = (async () => {
    try {
      const response = await fetch(
        `${TYPHOON_FOCUS_URL}${force ? `&t=${Date.now()}` : ''}`
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      typhoonFocusPayload = payload;
      typhoonLayer?.setFocus(payload);
      applyTyphoonSettings();
      return payload;
    } catch (error) {
      typhoonFocusPayload = null;
      typhoonLayer?.setFocus(null);
      applyTyphoonSettings();
      throw error;
    }
  })();
  return typhoonFocusPromise;
}

function applyTyphoonSettings() {
  if (!typhoonLayer) return null;
  const info = typhoonLayer.apply({
    ...typhoonSettings,
    timePosition: typhoonPlayhead(),
    visible: layerMasterStates.typhoon !== false && typhoonSettings.visible,
    morph: clamp01(gradientUniforms.uMorph.value)
  });
  typhoonTimeSpanDays = Math.max(1, info?.time?.days || 1);
  syncTyphoonPanel();
  updateTyphoonStatus();
  updateTyphoonTimeUi();
  return info;
}

// 时间轴：只改 uniform，不重建实例缓冲（拖动进度条时不会重写 1.5 万段路径）
function setTyphoonTime(position, { persist = false } = {}) {
  const value = Math.min(1, Math.max(0, Number(position)));
  if (!Number.isFinite(value)) return;
  setTyphoonPlayhead(value);
  typhoonLayer?.update({ now: value });
  if (persist) saveTyphoonSettings();
  updateTyphoonTimeUi();
}

function formatTyphoonClock(ms, withClock = false) {
  const date = new Date(ms);
  if (!Number.isFinite(date.getTime())) return '—';
  const pad = (value) => String(value).padStart(2, '0');
  const day = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  // 面板写的是「播放时刻 · UTC」，所以这里统一用 UTC（早先用本地时间，和标题自相矛盾）
  return withClock ? `${day} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}Z` : day;
}

function updateTyphoonTimeUi() {
  if (!typhoonTimeValue) return;
  const info = typhoonLayer?.getInfo();
  const time = info?.time;
  if (!time) {
    typhoonTimeValue.textContent = '—';
    if (typhoonTimeCount) typhoonTimeCount.textContent = '—';
    return;
  }
  const focus = info?.focus;
  const position = typhoonPlayhead();
  const clock = formatTyphoonClock(time.nowMs, Boolean(focus?.active));
  const summary = typhoonTimeSummary();
  const stamp = `${clock}|${summary}|${typhoonSettings.timePlaying}|${time.axis}|${Math.round(
    position * 1000
  )}`;
  if (stamp === typhoonTimeUiStamp) return;
  typhoonTimeUiStamp = stamp;
  typhoonTimeValue.textContent = clock;
  if (typhoonTimeCount) {
    if (focus?.active) {
      // 聚焦模式只关心这一个系统：当前强度 + 走了整条路径的多少
      typhoonTimeCount.textContent =
        `${focus.name} · ${Math.round(focus.wind)} kt · ${Math.round(focus.progress * 100)}%`;
    } else {
      typhoonTimeCount.textContent = time.axis ? typhoonTimeSummary() : '静态展示';
    }
  }
  if (document.activeElement !== typhoonTimeInput && typhoonTimeInput) {
    typhoonTimeInput.value = String(Math.round(position * 1000));
  }
  if (typhoonTimePlayButton) {
    typhoonTimePlayButton.textContent = typhoonSettings.timePlaying ? '暂停' : '播放';
    typhoonTimePlayButton.disabled = !time.axis;
  }
  if (typhoonTimeInput) typhoonTimeInput.disabled = !time.axis;
  if (typhoonTimeLatestButton) {
    typhoonTimeLatestButton.disabled = !time.axis;
    typhoonTimeLatestButton.textContent = focus?.active ? '回到结束' : '回到最新';
  }
}

function typhoonTimeSummary() {
  const probe = typhoonLayer?.getInfo().probeTime?.(typhoonPlayhead());
  if (!probe) return '—';
  return `进行中 ${probe.active} · 已结束 ${probe.finishedVisible}`;
}

function syncTyphoonPanel() {
  const settings = typhoonSettings;
  const info = typhoonLayer?.getInfo();
  const focusMode = settings.focus;
  if (typhoonVisibleInput) typhoonVisibleInput.checked = settings.visible;
  const pairs = [
    [typhoonMaxStormsInput, typhoonMaxStormsValue, settings.maxStorms, `${Math.round(settings.maxStorms)} 个`],
    [typhoonMinWindInput, typhoonMinWindValue, settings.minWind, `${Math.round(settings.minWind)} kt`],
    [typhoonLineWidthInput, typhoonLineWidthValue, settings.lineWidth, settings.lineWidth.toFixed(4)],
    [typhoonOpacityInput, typhoonOpacityValue, settings.opacity, `${Math.round(settings.opacity * 100)}%`],
    [typhoonFlowSpeedInput, typhoonFlowSpeedValue, settings.flowSpeed, settings.flowSpeed.toFixed(2)],
    [typhoonMarkerSizeInput, typhoonMarkerSizeValue, settings.markerSize, `${settings.markerSize.toFixed(2)}×`],
    [typhoonSpinSpeedInput, typhoonSpinSpeedValue, settings.spinSpeed, settings.spinSpeed.toFixed(2)],
    [typhoonTimeTailInput, typhoonTimeTailValue, settings.timeTailDays, `${Math.round(settings.timeTailDays)} 天`],
    [typhoonForecastOpacityInput, typhoonForecastOpacityValue, settings.forecastOpacity, settings.forecastOpacity.toFixed(2)],
    [typhoonWindRadiiOpacityInput, typhoonWindRadiiOpacityValue, settings.windRadiiOpacity, settings.windRadiiOpacity.toFixed(2)],
    [typhoonWindRadiiScaleInput, typhoonWindRadiiScaleValue, settings.windRadiiScale, `${settings.windRadiiScale.toFixed(1)}×`]
  ];
  for (const [input, label, value, text] of pairs) {
    if (input && document.activeElement !== input) input.value = String(value);
    if (label) label.textContent = text;
  }
  // 播放速度：聚焦模式是「几天的过程」，量级比全域小两个数量级，所以滑块量程跟着换
  const speed = focusMode ? settings.focusSpeed : settings.timeSpeed;
  if (typhoonTimeSpeedInput) {
    typhoonTimeSpeedInput.min = focusMode ? '0.2' : '2';
    typhoonTimeSpeedInput.max = focusMode ? '6' : '180';
    typhoonTimeSpeedInput.step = focusMode ? '0.1' : '1';
    if (document.activeElement !== typhoonTimeSpeedInput) {
      typhoonTimeSpeedInput.value = String(speed);
    }
  }
  if (typhoonTimeSpeedValue) {
    typhoonTimeSpeedValue.textContent = focusMode
      ? `${speed.toFixed(1)} 天/秒`
      : `${Math.round(speed)} 天/秒`;
  }
  if (typhoonTimeAxisInput) typhoonTimeAxisInput.checked = settings.timeAxis;
  for (const [input, checked] of [
    [typhoonFocusInput, settings.focus],
    [typhoonForecastInput, settings.forecast],
    [typhoonWindRadiiInput, settings.windRadii]
  ]) {
    if (input) input.checked = checked;
  }
  // 聚焦关掉时这几项没有意义，直接置灰（值仍然保留，下次打开还是原样）
  for (const input of [
    typhoonForecastInput,
    typhoonForecastOpacityInput,
    typhoonWindRadiiInput,
    typhoonWindRadiiOpacityInput,
    typhoonWindRadiiScaleInput,
    typhoonTimeTailInput,
    typhoonFocusAimButton
  ]) {
    if (input) input.disabled = !focusMode;
  }
  const focus = info?.focus;
  if (typhoonFocusInfo) {
    if (focus) {
      const peak = formatTyphoonClock(focus.peakMs);
      const pressure = focus.minPressure > 0 ? `${Math.round(focus.minPressure)} hPa` : '—';
      typhoonFocusInfo.textContent =
        `${focus.name}（${focus.season} · ${focus.basin}）· ` +
        `${formatTyphoonClock(focus.startMs)} → ${formatTyphoonClock(focus.endMs)} · ` +
        `峰值 ${Math.round(focus.maxWind)} kt / ${pressure}（${peak}）· ` +
        `${focus.radiusPoints}/${focus.points} 个时刻带风圈`;
    } else {
      typhoonFocusInfo.textContent = '聚焦数据未加载（data/typhoon-focus.json）';
    }
  }
  const colors = [
    [typhoonColorWeakInput, settings.colorWeak],
    [typhoonColorMidInput, settings.colorMid],
    [typhoonColorStrongInput, settings.colorStrong]
  ];
  for (const [input, value] of colors) {
    if (input && document.activeElement !== input) input.value = value;
  }
}

/* ---------------------------------------------------------------- 风场 / 电厂 / 夜间灯光：每帧与面板接线 */

function updateFlowAnimation(delta) {
  if (!flowLayer) return;
  if (layerMasterStates.flow === false || !flowSettings.visible) return;
  if (!flowLayer.group.visible) return;
  flowLayer.update({ delta });
}

function updateNightLightsAnimation(delta) {
  if (!nightLightsEffect) return;
  nightLightsEffect.update({ delta });
  const info = nightLightsEffect.getInfo();
  if (info.textureState === nightLightsLastTextureState) return;
  nightLightsLastTextureState = info.textureState;
  // 贴图是异步加载的，就绪后要重新 apply 一次，mesh.visible 才会打开
  if (info.textureState === 'ready') nightLightsEffect.apply(nightLightsSettings);
  updateNightLightsStatus();
}

windFlowVisibleInput?.addEventListener('change', () => {
  flowSettings.visible = windFlowVisibleInput.checked;
  applyFlowSettings();
  saveFlowSettings();
  if (flowSettings.visible && !flowMeta && !flowLoadPromise) void loadFlowData();
});
flowShowWindInput?.addEventListener('change', () => {
  flowSettings.wind = flowShowWindInput.checked;
  applyFlowSettings();
  saveFlowSettings();
});
flowShowCurrentInput?.addEventListener('change', () => {
  flowSettings.current = flowShowCurrentInput.checked;
  applyFlowSettings();
  saveFlowSettings();
});
for (const [input, key] of [
  [windFlowOpacityInput, 'opacity'],
  [flowSpeedInput, 'speed'],
  [flowWidthInput, 'lineWidth'],
  [flowDashesInput, 'dashes']
]) {
  if (!input) continue;
  input.addEventListener('input', () => {
    flowSettings[key] = Number(input.value);
    applyFlowSettings();
  });
  input.addEventListener('change', () => {
    flowSettings[key] = Number(input.value);
    flowSettings = sanitizeFlowSettings(flowSettings);
    saveFlowSettings();
    applyFlowSettings();
  });
}
for (const button of flowDensityButtons) {
  button.addEventListener('click', () => {
    flowSettings.density = button.dataset.flowDensity;
    saveFlowSettings();
    applyFlowSettings();
  });
}
flowWindColorInput?.addEventListener('input', () => {
  flowSettings.windColor = flowWindColorInput.value;
  applyFlowSettings();
});
flowWindColorInput?.addEventListener('change', () => {
  saveFlowSettings();
});
flowCurrentColorInput?.addEventListener('input', () => {
  flowSettings.currentColor = flowCurrentColorInput.value;
  applyFlowSettings();
});
flowCurrentColorInput?.addEventListener('change', () => {
  saveFlowSettings();
});

powerVisibleInput?.addEventListener('change', () => {
  powerPlantSettings.visible = powerVisibleInput.checked;
  applyPowerPlantSettings();
  savePowerPlantSettings();
  if (
    powerPlantSettings.visible &&
    !powerPlantMeta &&
    !powerPlantLoadPromise
  ) {
    void loadPowerPlantData();
  }
});
for (const [input, key] of [
  [powerOpacityInput, 'opacity'],
  [powerSizeInput, 'pointSize'],
  [powerGlowInput, 'glow'],
  [powerMinCapacityInput, 'minCapacity']
]) {
  if (!input) continue;
  input.addEventListener('input', () => {
    powerPlantSettings[key] = Number(input.value);
    applyPowerPlantSettings();
  });
  input.addEventListener('change', () => {
    powerPlantSettings[key] = Number(input.value);
    powerPlantSettings = sanitizePowerPlantSettings(powerPlantSettings);
    savePowerPlantSettings();
    applyPowerPlantSettings();
  });
}
powerFuelGrid?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-power-fuel]');
  if (!button) return;
  const index = Number(button.dataset.powerFuel);
  powerPlantSettings.fuelVisible[index] =
    powerPlantSettings.fuelVisible[index] === false;
  applyPowerPlantSettings();
  savePowerPlantSettings();
});
powerFuelsAllButton?.addEventListener('click', () => {
  powerPlantSettings.fuelVisible = POWER_FUEL_PALETTE.map(() => true);
  applyPowerPlantSettings();
  savePowerPlantSettings();
});

nightLightsVisibleInput?.addEventListener('change', () => {
  nightLightsSettings.visible = nightLightsVisibleInput.checked;
  applyNightLightsSettings();
  saveNightLightsSettings();
});
for (const [input, key] of [
  [nightLightsIntensityInput, 'intensity'],
  [nightLightsShimmerInput, 'shimmer'],
  [nightLightsSpeedInput, 'speed']
]) {
  if (!input) continue;
  input.addEventListener('input', () => {
    nightLightsSettings[key] = Number(input.value);
    applyNightLightsSettings();
  });
  input.addEventListener('change', () => {
    nightLightsSettings[key] = Number(input.value);
    nightLightsSettings = sanitizeNightLightsSettings(nightLightsSettings);
    saveNightLightsSettings();
    applyNightLightsSettings();
  });
}
nightLightsColorInput?.addEventListener('input', () => {
  nightLightsSettings.color = nightLightsColorInput.value;
  applyNightLightsSettings();
});
nightLightsColorInput?.addEventListener('change', () => {
  saveNightLightsSettings();
});

function updateTyphoonAnimation(delta) {
  if (!typhoonLayer) return;
  if (layerMasterStates.typhoon === false || !typhoonSettings.visible) return;
  if (!typhoonLayer.group.visible) return;
  typhoonAnimationTime += delta;
  let advanced = false;
  if (typhoonSettings.timeAxis && typhoonSettings.timePlaying) {
    const spanDays = Math.max(1, typhoonTimeSpanDays);
    // 切后台回来时 rAF 的 delta 是「停了多久」，直接推进会让播放头整段跳掉，
    // 所以按 10 fps 封顶（正常帧率下 delta < 0.017，速度完全不变）
    const step =
      (Math.min(delta, 0.1) * Math.max(0.02, typhoonPlaybackSpeed())) / spanDays;
    let position = typhoonPlayhead() + step;
    // 走到末尾就循环回起点，方便反复看一个系统的一生
    if (position >= 1) position -= Math.floor(position);
    setTyphoonPlayhead(position);
    advanced = true;
  }
  typhoonLayer.update({
    time: typhoonAnimationTime,
    morph: clamp01(gradientUniforms.uMorph.value),
    now: typhoonPlayhead(),
    timeAxis: typhoonSettings.timeAxis
  });
  if (advanced) updateTyphoonTimeUi();
}

typhoonVisibleInput?.addEventListener('change', () => {
  typhoonSettings.visible = typhoonVisibleInput.checked;
  saveTyphoonSettings();
  applyTyphoonSettings();
  if (typhoonSettings.visible) void loadTyphoonData();
});

for (const [input, key] of [
  [typhoonMaxStormsInput, 'maxStorms'],
  [typhoonMinWindInput, 'minWind'],
  [typhoonLineWidthInput, 'lineWidth'],
  [typhoonOpacityInput, 'opacity'],
  [typhoonFlowSpeedInput, 'flowSpeed'],
  [typhoonMarkerSizeInput, 'markerSize'],
  [typhoonSpinSpeedInput, 'spinSpeed']
]) {
  if (!input) continue;
  input.addEventListener('input', () => {
    typhoonSettings[key] = Number(input.value);
    applyTyphoonSettings();
  });
  input.addEventListener('change', () => {
    typhoonSettings[key] = Number(input.value);
    typhoonSettings = sanitizeTyphoonSettings(typhoonSettings);
    saveTyphoonSettings();
    applyTyphoonSettings();
  });
}

for (const [input, key] of [
  [typhoonColorWeakInput, 'colorWeak'],
  [typhoonColorMidInput, 'colorMid'],
  [typhoonColorStrongInput, 'colorStrong']
]) {
  if (!input) continue;
  input.addEventListener('input', () => {
    typhoonSettings[key] = input.value;
    applyTyphoonSettings();
  });
  input.addEventListener('change', () => {
    typhoonSettings[key] = input.value;
    saveTyphoonSettings();
    applyTyphoonSettings();
  });
}

typhoonResetButton?.addEventListener('click', () => {
  typhoonSettings = sanitizeTyphoonSettings(null);
  saveTyphoonSettings();
  applyTyphoonSettings();
  if (!typhoonFocusPayload) void loadTyphoonFocusData().catch(() => {});
});

// ---- 台风时间轴 ----
typhoonTimeAxisInput?.addEventListener('change', () => {
  typhoonSettings.timeAxis = typhoonTimeAxisInput.checked;
  if (!typhoonSettings.timeAxis) typhoonSettings.timePlaying = false;
  saveTyphoonSettings();
  // 开关会改变「按最新 N 个截断 / 全部系统」的筛选，需要重建实例缓冲
  applyTyphoonSettings();
});

typhoonTimeInput?.addEventListener('input', () => {
  setTyphoonTime(Number(typhoonTimeInput.value) / 1000);
});

typhoonTimeInput?.addEventListener('change', () => {
  setTyphoonTime(Number(typhoonTimeInput.value) / 1000, { persist: true });
});

typhoonTimePlayButton?.addEventListener('click', () => {
  typhoonSettings.timePlaying = !typhoonSettings.timePlaying;
  if (!typhoonSettings.timeAxis) typhoonSettings.timeAxis = true;
  // 已经停在末尾再点播放，就从头开始放
  if (typhoonSettings.timePlaying && typhoonPlayhead() >= 0.999) {
    setTyphoonPlayhead(0);
    typhoonLayer?.update({ now: 0 });
  }
  saveTyphoonSettings();
  applyTyphoonSettings();
});

typhoonTimeLatestButton?.addEventListener('click', () => {
  typhoonSettings.timePlaying = false;
  setTyphoonTime(1, { persist: true });
});

for (const [input, key, valueOf] of [
  [typhoonTimeSpeedInput, 'timeSpeed', (raw) => Number(raw)],
  [typhoonTimeTailInput, 'timeTailDays', (raw) => Number(raw)]
]) {
  if (!input) continue;
  input.addEventListener('input', () => {
    // 聚焦模式的播放速度是另一个键（量级差两个数量级），滑块本身复用
    const field = key === 'timeSpeed' && typhoonSettings.focus ? 'focusSpeed' : key;
    typhoonSettings[field] = valueOf(input.value);
    if (key === 'timeTailDays') {
      // 只调 uniform，不重建缓冲
      typhoonLayer?.update({ fadeDays: typhoonSettings.timeTailDays });
      if (typhoonTimeTailValue) {
        typhoonTimeTailValue.textContent = `${Math.round(typhoonSettings.timeTailDays)} 天`;
      }
      updateTyphoonTimeUi();
      return;
    }
    if (typhoonTimeSpeedValue) {
      typhoonTimeSpeedValue.textContent = typhoonSettings.focus
        ? `${typhoonSettings.focusSpeed.toFixed(1)} 天/秒`
        : `${Math.round(typhoonSettings.timeSpeed)} 天/秒`;
    }
  });
  input.addEventListener('change', () => {
    const field = key === 'timeSpeed' && typhoonSettings.focus ? 'focusSpeed' : key;
    typhoonSettings[field] = valueOf(input.value);
    typhoonSettings = sanitizeTyphoonSettings(typhoonSettings);
    saveTyphoonSettings();
    if (key === 'timeTailDays') {
      typhoonLayer?.update({ fadeDays: typhoonSettings.timeTailDays });
      updateTyphoonTimeUi();
      return;
    }
    syncTyphoonPanel();
  });
}

typhoonReloadButton?.addEventListener('click', () => {
  typhoonLoadPromise = null;
  typhoonFocusPromise = null;
  typhoonReloadButton.disabled = true;
  void Promise.allSettled([loadTyphoonData(true), loadTyphoonFocusData(true)])
    .catch(() => {})
    .finally(() => {
      typhoonReloadButton.disabled = false;
    });
});

// ---- 聚焦系统（只看一个台风 + 预报轨迹 + 影响范围） ----
function aimAtTyphoonFocus() {
  const focus = typhoonLayer?.getInfo().focus;
  if (!focus) return false;
  // 保持用户当前的缩放距离，只把镜头转到台风当前位置
  const distance = Math.max(1.35, camera.position.length());
  setCameraToLatLonSafe(focus.lon, focus.lat, distance);
  return true;
}

function setCameraToLatLonSafe(lon, lat, distance) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
  setCameraToLonLat(lon, lat, distance);
}

typhoonFocusInput?.addEventListener('change', () => {
  typhoonSettings.focus = typhoonFocusInput.checked;
  saveTyphoonSettings();
  applyTyphoonSettings();
  if (typhoonSettings.focus) {
    if (!typhoonFocusPayload) void loadTyphoonFocusData().catch(() => {});
    aimAtTyphoonFocus();
  }
});

typhoonFocusAimButton?.addEventListener('click', () => {
  if (!aimAtTyphoonFocus() && !typhoonFocusPayload) void loadTyphoonFocusData().catch(() => {});
});

for (const [input, key, isNumber] of [
  [typhoonForecastInput, 'forecast', false],
  [typhoonWindRadiiInput, 'windRadii', false],
  [typhoonForecastOpacityInput, 'forecastOpacity', true],
  [typhoonWindRadiiOpacityInput, 'windRadiiOpacity', true],
  [typhoonWindRadiiScaleInput, 'windRadiiScale', true]
]) {
  if (!input) continue;
  input.addEventListener('input', () => {
    typhoonSettings[key] = isNumber ? Number(input.value) : input.checked;
    if (isNumber) {
      // 只改 uniform，不重建缓冲
      typhoonLayer?.apply({
        ...typhoonSettings,
        timePosition: typhoonPlayhead(),
        visible: layerMasterStates.typhoon !== false && typhoonSettings.visible,
        morph: clamp01(gradientUniforms.uMorph.value)
      });
      syncTyphoonPanel();
      return;
    }
    applyTyphoonSettings();
  });
  input.addEventListener('change', () => {
    typhoonSettings[key] = isNumber ? Number(input.value) : input.checked;
    typhoonSettings = sanitizeTyphoonSettings(typhoonSettings);
    saveTyphoonSettings();
    applyTyphoonSettings();
  });
}

function updateFlightTimeUi() {
  flightTimeValue.textContent = formatFlightClock(flightSettings.timeSeconds);
  const sliderSeconds = Math.round(flightSettings.timeSeconds / 60) * 60;
  if (document.activeElement !== flightTimeInput) {
    flightTimeInput.value = String(Math.min(86400, sliderSeconds));
  }
}

function updateFlightStatus() {
  if (flightData) {
    const info = flightLayer?.getInfo();
    const notice = flightData.notice ? ` · ${flightData.notice}` : '';
    flightStatus.textContent =
      `航班数据：${flightData.label || flightSettings.dateId} · ` +
      `${info?.airports || 0} 个机场 / ${info?.flights || 0} 个班次${notice}`;
    return;
  }
  if (flightManifest) {
    flightStatus.textContent = flightSettings.visible
      ? '航班数据：正在读取本地样本…'
      : '航班数据：本地样本已就绪，勾选图层后加载';
    return;
  }
  flightStatus.textContent = '航班数据：正在读取本地清单…';
}

function populateFlightDateOptions() {
  if (!flightManifest) return;
  const days = Array.isArray(flightManifest.days) ? flightManifest.days : [];
  flightDateSelect.replaceChildren();
  for (const day of days) {
    if (!day?.id || !day?.file) continue;
    const option = document.createElement('option');
    option.value = day.id;
    option.textContent = day.label || day.id;
    flightDateSelect.append(option);
  }
  flightDateSelect.disabled = days.length === 0;
  flightDateCount.textContent = `${days.length} 个本地样本日`;
  if (days.length > 0 && !days.some((day) => day.id === flightSettings.dateId)) {
    flightSettings.dateId = days[0].id;
  }
  flightDateSelect.value = flightSettings.dateId;
}

async function loadFlightManifest() {
  if (flightManifest) return flightManifest;
  if (flightManifestPromise) return flightManifestPromise;

  flightManifestPromise = (async () => {
    let manifest = window.__PRELOADED_FLIGHT_MANIFEST__ || null;
    if (!manifest) {
      const response = await fetchWithTimeout(FLIGHT_MANIFEST_URL, 12000);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      manifest = await response.json();
    }
    if (!manifest || !Array.isArray(manifest.days) || manifest.days.length === 0) {
      throw new Error('本地航班清单为空');
    }
    flightManifest = manifest;
    populateFlightDateOptions();
    applyFlightSettings();
    saveFlightSettings();
    updateFlightStatus();
    return manifest;
  })()
    .catch((error) => {
      console.warn('全球航班本地清单加载失败', error);
      flightStatus.textContent =
        '航班数据：本地清单加载失败，请确认 data/flights/manifest.json 存在';
      flightDateSelect.disabled = true;
      throw error;
    })
    .finally(() => {
      flightManifestPromise = null;
    });

  return flightManifestPromise;
}

async function loadFlightDay(dateId = flightSettings.dateId) {
  try {
    const manifest = await loadFlightManifest();
    const entry = manifest.days.find((day) => day.id === dateId) ||
      manifest.days[0];
    if (!entry) throw new Error('没有可用的本地航班样本日');

    flightSettings.dateId = entry.id;
    flightDateSelect.value = entry.id;
    const requestId = ++flightDataRequestId;
    flightStatus.textContent = `航班数据：加载 ${entry.label || entry.id}…`;
    const cached = flightDayCache.get(entry.id) ||
      window.__PRELOADED_FLIGHT_DATA__?.[entry.id] ||
      null;
    const data = cached || await (async () => {
      const response = await fetchWithTimeout(
        `./data/flights/${entry.file}`,
        15000
      );
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })();

    if (requestId !== flightDataRequestId) return;
    flightDayCache.set(entry.id, data);
    flightData = data;
    flightLayer.setData(data);
    flightSettings.timeSeconds = Math.min(
      86399,
      Math.max(0, Number(flightSettings.timeSeconds) || 0)
    );
    applyFlightSettings();
    updateFlightStatus();
    saveFlightSettings();
  } catch (error) {
    console.warn('全球航班本地日数据加载失败', error);
    flightStatus.textContent =
      '航班数据：加载失败，请检查本地 JSON 文件与服务器日志';
  }
}

function applyFlightSettings() {
  flightVisibleInput.checked = flightSettings.visible;
  flightDateSelect.value = flightSettings.dateId;
  flightAirportsVisibleInput.checked = flightSettings.airportsVisible;
  flightAirportColorInput.value = flightSettings.airportColor;
  flightAirportSizeInput.value = String(flightSettings.airportSize);
  flightAirportSizeValue.textContent = `${flightSettings.airportSize.toFixed(2)} px`;
  flightAirportOpacityInput.value = String(flightSettings.airportOpacity);
  flightAirportOpacityValue.textContent =
    `${Math.round(flightSettings.airportOpacity * 100)}%`;
  flightRoutesVisibleInput.checked = flightSettings.routesVisible;
  flightRouteColorInput.value = flightSettings.routeColor;
  flightRouteOpacityInput.value = String(flightSettings.routeOpacity);
  flightRouteOpacityValue.textContent =
    `${Math.round(flightSettings.routeOpacity * 100)}%`;
  flightRouteWidthInput.value = String(flightSettings.routeWidth);
  flightRouteWidthValue.textContent = flightSettings.routeWidth.toFixed(5);
  flightActiveVisibleInput.checked = flightSettings.activeVisible;
  flightActiveColorInput.value = flightSettings.activeColor;
  flightActiveOpacityInput.value = String(flightSettings.activeOpacity);
  flightActiveOpacityValue.textContent =
    `${Math.round(flightSettings.activeOpacity * 100)}%`;
  flightTrailMinutesInput.value = String(flightSettings.trailMinutes);
  flightTrailMinutesValue.textContent =
    `${Math.round(flightSettings.trailMinutes)} 分钟`;
  flightActiveGlowInput.value = String(flightSettings.activeGlow);
  flightActiveGlowValue.textContent = flightSettings.activeGlow.toFixed(2);
  flightSpeedInput.value = String(flightSettings.speed);
  flightSpeedValue.textContent = `${Math.round(flightSettings.speed)}×`;
  flightPlayButton.textContent = flightSettings.playing ? '暂停' : '播放';
  flightPlayButton.setAttribute('aria-pressed', String(flightSettings.playing));
  updateFlightTimeUi();
  flightLayer?.apply({
    ...flightSettings,
    visible: layerMasterStates.flight && flightSettings.visible
  });
  if (!layerMasterStates.flight || !flightSettings.visible) {
    flightLayer?.setHoveredAirport(null);
  }

  const info = flightLayer?.getInfo();
  if (info) {
    flightCount.textContent = `机场 ${info.airports} · 当日航班 ${info.flights}`;
  }
}

let lastFlightCountSlot = -1;

function updateFlightAnimation(delta) {
  if (!flightLayer) return;
  if (
    layerMasterStates.flight &&
    flightSettings.visible &&
    flightData &&
    flightSettings.playing
  ) {
    flightSettings.timeSeconds = (
      flightSettings.timeSeconds + delta * flightSettings.speed
    ) % 86400;
    updateFlightTimeUi();
  }

  flightLayer.update({
    timeSeconds: flightSettings.timeSeconds,
    morph: clamp01(gradientUniforms.uMorph.value)
  });

  const countSlot = Math.floor(flightSettings.timeSeconds / 30);
  if (flightData && countSlot !== lastFlightCountSlot) {
    lastFlightCountSlot = countSlot;
    const activeCount = flightData.flights.reduce((count, flight) => {
      const departure = Number(flight.departure) || 0;
      const durationSeconds = Math.max(1, Number(flight.duration) || 1) * 60;
      return count +
        (flightSettings.timeSeconds >= departure &&
        flightSettings.timeSeconds <= departure + durationSeconds ? 1 : 0);
    }, 0);
    const info = flightLayer.getInfo();
    flightCount.textContent =
      `机场 ${info?.airports || 0} · 当日航班 ${info?.flights || 0} · ` +
      `当前约 ${activeCount} 架`;
  }
}

function updateAttackAnimation(delta) {
  if (!attackAnimationPaused) attackAnimationTime += delta;
  if (!attackEffectLayer) return;
  if (window.parent !== window) {
    attackEffectLayer.group.visible = false;
    if (attackReflectionLayer) attackReflectionLayer.group.visible = false;
    return;
  }
  if (!layerMasterStates.attack) {
    attackEffectLayer.group.visible = false;
    if (attackReflectionLayer) {
      attackReflectionLayer.group.visible = false;
    }
    return;
  }
  if (!tileGlobe) {
    attackEffectLayer.group.visible = false;
    if (attackReflectionLayer) {
      attackReflectionLayer.group.visible = false;
    }
    return;
  }

  const morph = clamp01(gradientUniforms.uMorph.value);
  // Compensate only the attack geometry's local size for the camera pull-in;
  // anchor positions and geographic locations remain unchanged.
  const globeOrbitRadius = savedGlobeView
    ? savedGlobeView.position.distanceTo(savedGlobeView.target)
    : VIEW_DISTANCE;
  const flatScreenScale = THREE.MathUtils.clamp(
    FLAT_VIEW_DISTANCE / Math.max(globeOrbitRadius, 1e-6),
    0.28,
    1
  );
  const attackSizeScale = THREE.MathUtils.lerp(1, flatScreenScale, morph);
  attackEffectLayer.update(
    attackAnimationTime,
    1,
    attackSettings,
    attackSizeScale
  );
  let planarMix = 1;
  let reflectionOpacity = 1;

  if (mapTransition) {
    const transitionProgress = THREE.MathUtils.clamp(
      (performance.now() - mapTransition.start) / mapTransition.duration,
      0,
      1
    );
    const fadeSpan = Math.min(
      0.5,
      REFLECTION_MORPH_FADE_MS / mapTransition.duration
    );
    const opening = mapTransition.toMorph > mapTransition.fromMorph;

    if (transitionProgress <= fadeSpan) {
      // Keep the outgoing reflection fixed in its current projection while it
      // fades out during the first 200 ms.
      planarMix = opening ? 0 : 1;
      reflectionOpacity = 1 - THREE.MathUtils.smoothstep(
        transitionProgress / Math.max(fadeSpan, 0.0001),
        0,
        1
      );
    } else if (transitionProgress >= 1 - fadeSpan) {
      // Bring in the incoming reflection only during the final 200 ms.
      planarMix = opening ? 1 : 0;
      reflectionOpacity = THREE.MathUtils.smoothstep(
        (transitionProgress - (1 - fadeSpan)) / Math.max(fadeSpan, 0.0001),
        0,
        1
      );
    } else {
      // Hide both projections while the geometry is actually morphing.
      planarMix = opening ? 1 : 0;
      reflectionOpacity = 0;
    }
  } else if (morph <= 1e-4) {
    planarMix = 0;
  } else if (morph >= 1 - 1e-4) {
    planarMix = 1;
  } else {
    // Manual slider scrubbing has no timed transition; keep reflections hidden
    // in the intermediate state instead of snapping between projections.
    planarMix = morph >= 0.5 ? 1 : 0;
    reflectionOpacity = 0;
  }

  attackReflectionUniforms.uAttackReflectionPlanarMix.value = planarMix;
  attackReflectionUniforms.uAttackReflectionSphericalMix.value = 1 - planarMix;
  attackReflectionUniforms.uAttackReflectionTransitionOpacity.value =
    reflectionOpacity;
  if (attackReflectionLayer) {
    attackReflectionLayer.update(
      attackAnimationTime,
      1,
      attackSettings,
      attackSizeScale
    );
  }
}
function sanitizeOrbitSettings(value) {
  const settings = { ...DEFAULT_ORBIT_SETTINGS };
  if (!value || typeof value !== 'object') return settings;

  if (typeof value.visible === 'boolean') {
    settings.visible = value.visible;
  }

  if (
    typeof value.ringColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.ringColor)
  ) {
    settings.ringColor = value.ringColor.toLowerCase();
  }

  const ringThickness = Number(value.ringThickness);
  if (Number.isFinite(ringThickness)) {
    settings.ringThickness = clampLightValue(ringThickness, 0.2, 3);
  }

  settings.angleMinA = sanitizeOrbitAngle(value.angleMinA, settings.angleMinA);
  settings.angleMaxA = sanitizeOrbitAngle(value.angleMaxA, settings.angleMaxA);
  settings.angleMinB = sanitizeOrbitAngle(value.angleMinB, settings.angleMinB);
  settings.angleMaxB = sanitizeOrbitAngle(value.angleMaxB, settings.angleMaxB);
  if (settings.angleMaxA < settings.angleMinA) {
    [settings.angleMinA, settings.angleMaxA] = [
      settings.angleMaxA,
      settings.angleMinA
    ];
  }
  if (settings.angleMaxB < settings.angleMinB) {
    [settings.angleMinB, settings.angleMaxB] = [
      settings.angleMaxB,
      settings.angleMinB
    ];
  }

  if (
    typeof value.dotColor === 'string' &&
    /^#[0-9a-f]{6}$/i.test(value.dotColor)
  ) {
    settings.dotColor = value.dotColor.toLowerCase();
  }

  const opacity = Number(value.opacity);
  if (Number.isFinite(opacity)) {
    settings.opacity = clampLightValue(opacity, 0, 1);
  }

  const speed = Number(value.speed);
  if (Number.isFinite(speed)) {
    settings.speed = clampLightValue(speed, 0, 3);
  }

  const dotCount = Number(value.dotCount);
  if (Number.isFinite(dotCount)) {
    settings.dotCount = Math.round(clampLightValue(dotCount, 3, 48));
  }

  const dotSizePx = Number(value.dotSizePx);
  if (Number.isFinite(dotSizePx)) {
    settings.dotSizePx = clampLightValue(dotSizePx, 1, 12);
  }

  return settings;
}

function readSavedOrbitSettings() {
  try {
    return sanitizeOrbitSettings(
      JSON.parse(localStorage.getItem(ORBIT_STORAGE_KEY) || 'null')
    );
  } catch {
    return { ...DEFAULT_ORBIT_SETTINGS };
  }
}

function saveOrbitSettings() {
  try {
    localStorage.setItem(ORBIT_STORAGE_KEY, JSON.stringify(orbitSettings));
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

function orbitPseudoRandom(seed) {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function sanitizeOrbitAngle(value, fallback) {
  const angle = Number(value);
  return Number.isFinite(angle)
    ? clampLightValue(angle, -180, 180)
    : fallback;
}

function syncOrbitAngleLabel(input, valueElement) {
  valueElement.textContent = `${Math.round(Number(input.value))}°`;
}

function bindOrbitAnglePair(
  minInput,
  minValue,
  maxInput,
  maxValue,
  minKey,
  maxKey
) {
  const apply = () => {
    orbitSettings[minKey] = clampLightValue(Number(minInput.value), -180, 180);
    orbitSettings[maxKey] = clampLightValue(Number(maxInput.value), -180, 180);
    if (orbitSettings[maxKey] < orbitSettings[minKey]) {
      [orbitSettings[minKey], orbitSettings[maxKey]] = [
        orbitSettings[maxKey],
        orbitSettings[minKey]
      ];
      minInput.value = String(orbitSettings[minKey]);
      maxInput.value = String(orbitSettings[maxKey]);
    }
    syncOrbitAngleLabel(minInput, minValue);
    syncOrbitAngleLabel(maxInput, maxValue);
    applyOrbitSettings();
    saveOrbitSettings();
  };

  minInput.addEventListener('input', apply);
  maxInput.addEventListener('input', apply);
}

function createOrbitTorusGeometry(radius, tubeRadius) {
  return new THREE.TorusGeometry(radius, tubeRadius, 8, 384);
}

function updateOrbitRingThickness(ring) {
  const thickness = clampLightValue(orbitSettings.ringThickness, 0.2, 3);
  const key = thickness.toFixed(2);
  if (ring.thicknessKey === key) return;

  ring.thicknessKey = key;
  const coreGeometry = createOrbitTorusGeometry(
    ring.config.radius,
    ORBIT_CORE_TUBE_RADIUS * thickness
  );
  const glowGeometry = createOrbitTorusGeometry(
    ring.config.radius,
    ORBIT_GLOW_TUBE_RADIUS * thickness
  );

  ring.core.geometry.dispose();
  ring.glow.geometry.dispose();
  ring.core.geometry = coreGeometry;
  ring.glow.geometry = glowGeometry;
}

function createOrbitRing(config) {
  const pivot = new THREE.Group();
  pivot.name = `orbit-ring-${config.radius.toFixed(3)}`;

  const coreMaterial = new THREE.MeshBasicMaterial({
    color: orbitSettings.ringColor,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });
  const glowMaterial = new THREE.MeshBasicMaterial({
    color: orbitSettings.ringColor,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });

  const core = new THREE.Mesh(
    createOrbitTorusGeometry(config.radius, ORBIT_CORE_TUBE_RADIUS),
    coreMaterial
  );
  const glow = new THREE.Mesh(
    createOrbitTorusGeometry(config.radius, ORBIT_GLOW_TUBE_RADIUS),
    glowMaterial
  );
  core.renderOrder = 32;
  glow.renderOrder = 31;
  core.frustumCulled = false;
  glow.frustumCulled = false;
  pivot.add(glow, core);

  const dotsMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(orbitSettings.dotColor) },
      uOpacity: { value: 0 },
      uSizePx: { value: orbitSettings.dotSizePx },
      uPixelRatio: { value: renderer.getPixelRatio() }
    },
    vertexShader: `
      uniform float uSizePx;
      uniform float uPixelRatio;

      void main() {
        vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewPosition;
        gl_PointSize = max(1.0, uSizePx * uPixelRatio);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;

      void main() {
        vec2 centered = gl_PointCoord * 2.0 - 1.0;
        float distanceToCenter = length(centered);
        if (distanceToCenter > 1.0) discard;

        float core = 1.0 - smoothstep(0.38, 0.92, distanceToCenter);
        float halo = exp(-distanceToCenter * distanceToCenter * 5.5) * 0.5;
        float alpha = min(1.0, (core * 0.92 + halo) * uOpacity);
        if (alpha <= 0.002) discard;

        gl_FragColor = vec4(uColor * 1.35, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });

  const dots = new THREE.Points(new THREE.BufferGeometry(), dotsMaterial);
  dots.renderOrder = 33;
  dots.frustumCulled = false;
  pivot.add(dots);

  const ring = {
    config,
    pivot,
    core,
    glow,
    coreMaterial,
    glowMaterial,
    dotsMaterial,
    dots,
    phases: null,
    speedFactors: null,
    dotCount: -1,
    thicknessKey: null,
    currentAngle: 0
  };

  rebuildOrbitDots(ring);
  orbitEffectGroup.add(pivot);
  return ring;
}

function rebuildOrbitDots(ring) {
  const count = Math.round(
    clampLightValue(orbitSettings.dotCount, 3, 48)
  );
  if (ring.dotCount === count && ring.phases) return;

  ring.dotCount = count;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const speedFactors = new Float32Array(count);
  const step = Math.PI * 2 / count;

  for (let index = 0; index < count; index += 1) {
    const randomA = orbitPseudoRandom(index + ring.config.phase * 31 + 1);
    const randomB = orbitPseudoRandom(index * 2.37 + ring.config.phase * 17 + 9);
    phases[index] = index * step + (randomA - 0.5) * step * 0.58;
    speedFactors[index] = 0.72 + randomB * 0.62;
  }

  const geometry = new THREE.BufferGeometry();
  const positionAttribute = new THREE.BufferAttribute(positions, 3);
  positionAttribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', positionAttribute);

  ring.dots.geometry.dispose();
  ring.dots.geometry = geometry;
  ring.phases = phases;
  ring.speedFactors = speedFactors;
  updateOrbitDotPositions(ring, orbitAnimationTime);
}

function updateOrbitDotPositions(ring, time) {
  const positions = ring.dots.geometry.getAttribute('position');
  if (!positions || !ring.phases || !ring.speedFactors) return;

  const direction = ring.config.dotDirection;
  const baseSpeed = ring.config.dotAngularSpeed;
  const radius = ring.config.radius;

  for (let index = 0; index < ring.dotCount; index += 1) {
    const angle =
      ring.phases[index] +
      time * baseSpeed * ring.speedFactors[index] * direction;
    positions.setXYZ(
      index,
      Math.cos(angle) * radius,
      Math.sin(angle) * radius,
      0
    );
  }
  positions.needsUpdate = true;
}

function updateOrbitAnimation(delta) {
  orbitAnimationTime += delta * orbitSettings.speed;

  const morph = clamp01(gradientUniforms.uMorph.value);
  // Let the orbit halo recede across the transition instead of disappearing
  // abruptly during the first third of the globe-to-plane morph.
  const fade = 1 - THREE.MathUtils.smoothstep(morph, 0.08, 0.78);
  const active =
    Boolean(orbitEffectGroup) &&
    orbitSettings.visible &&
    !orbitRingsHiddenBySatellites &&
    Boolean(tileGlobe) &&
    fade > 0.001;

  if (!orbitEffectGroup) return;
  orbitEffectGroup.visible = active;
  if (!active) return;

  const time = orbitAnimationTime;
  for (const ring of orbitRingStates) {
    const config = ring.config;
    const phase = config.phase;
    const motionTime = time * config.motionDirection;
    const motion =
      0.5 +
      Math.sin(motionTime * 0.21 + phase) * 0.27 +
      Math.sin(motionTime * 0.43 + phase * 1.7) * 0.16 +
      Math.sin(motionTime * 0.67 + phase * 0.6) * 0.07;
    const amount = clamp01(motion);
    const minAngle = orbitSettings[config.angleMinKey];
    const maxAngle = orbitSettings[config.angleMaxKey];
    const angle = THREE.MathUtils.degToRad(
      minAngle + (maxAngle - minAngle) * amount
    );

    ring.currentAngle = THREE.MathUtils.radToDeg(angle);
    ring.pivot.rotation.set(config.tiltX, angle, config.tiltZ);

    updateOrbitDotPositions(ring, time);
    ring.coreMaterial.opacity = orbitSettings.opacity * 0.72 * fade;
    ring.glowMaterial.opacity = orbitSettings.opacity * 0.075 * fade;
    ring.dotsMaterial.uniforms.uOpacity.value =
      orbitSettings.opacity * 0.92 * fade;
    ring.dotsMaterial.uniforms.uSizePx.value = orbitSettings.dotSizePx;
    ring.dotsMaterial.uniforms.uPixelRatio.value = renderer.getPixelRatio();
  }
}

function applyOrbitSettings() {
  if (!orbitEffectGroup) return;

  for (const ring of orbitRingStates) {
    ring.coreMaterial.color.set(orbitSettings.ringColor);
    ring.glowMaterial.color.set(orbitSettings.ringColor);
    ring.dotsMaterial.uniforms.uColor.value.set(orbitSettings.dotColor);
    updateOrbitRingThickness(ring);
    rebuildOrbitDots(ring);
  }
  updateOrbitAnimation(0);
}

function communicationSatellitesVisible() {
  return (
    layerMasterStates.satellites !== false &&
    communicationSatelliteSettings.visible === true
  );
}

// 显示千帆卫星时自动让轨道光环让位；关闭卫星后按用户原偏好恢复。
function syncOrbitSatelliteVisibility() {
  const satellitesOn = communicationSatellitesVisible();
  if (satellitesOn === orbitRingsHiddenBySatellites) return;

  orbitRingsHiddenBySatellites = satellitesOn;
  if (!orbitVisibleInput) return;

  orbitVisibleInput.checked = orbitSettings.visible && !satellitesOn;
  orbitVisibleInput.disabled = satellitesOn;
  orbitVisibleInput.title = satellitesOn
    ? '显示千帆卫星时自动关闭'
    : '双环光点';
}

function syncOrbitPanel() {
  if (!orbitVisibleInput) return;

  orbitVisibleInput.checked =
    orbitSettings.visible && !orbitRingsHiddenBySatellites;
  orbitVisibleInput.disabled = orbitRingsHiddenBySatellites;
  orbitVisibleInput.title = orbitRingsHiddenBySatellites
    ? '显示千帆卫星时自动关闭'
    : '双环光点';
  orbitRingColorInput.value = orbitSettings.ringColor;
  orbitRingThicknessInput.value = String(orbitSettings.ringThickness);
  orbitRingThicknessValue.textContent =
    `${orbitSettings.ringThickness.toFixed(1)}×`;
  orbitAngleAMinInput.value = String(orbitSettings.angleMinA);
  orbitAngleAMaxInput.value = String(orbitSettings.angleMaxA);
  orbitAngleBMinInput.value = String(orbitSettings.angleMinB);
  orbitAngleBMaxInput.value = String(orbitSettings.angleMaxB);
  syncOrbitAngleLabel(orbitAngleAMinInput, orbitAngleAMinValue);
  syncOrbitAngleLabel(orbitAngleAMaxInput, orbitAngleAMaxValue);
  syncOrbitAngleLabel(orbitAngleBMinInput, orbitAngleBMinValue);
  syncOrbitAngleLabel(orbitAngleBMaxInput, orbitAngleBMaxValue);
  orbitDotColorInput.value = orbitSettings.dotColor;
  orbitOpacityInput.value = String(orbitSettings.opacity);
  orbitOpacityValue.textContent =
    `${Math.round(orbitSettings.opacity * 100)}%`;
  orbitSpeedInput.value = String(orbitSettings.speed);
  orbitSpeedValue.textContent = `${orbitSettings.speed.toFixed(2)}×`;
  orbitDotCountInput.value = String(orbitSettings.dotCount);
  orbitDotCountValue.textContent = String(orbitSettings.dotCount);
  orbitDotSizeInput.value = String(orbitSettings.dotSizePx);
  orbitDotSizeValue.textContent = `${orbitSettings.dotSizePx.toFixed(1)}px`;
  applyOrbitSettings();
}

function renderHaloEditor() {
  if (!haloLayersContainer) return;

  haloLayersContainer.replaceChildren();

  haloSettings.forEach((layer, index) => {
    const card = document.createElement('div');
    card.className = 'halo-layer';

    const header = document.createElement('div');
    header.className = 'halo-layer-header';

    const toggleLabel = document.createElement('label');
    toggleLabel.className = 'layer-toggle';
    const visibleInput = document.createElement('input');
    visibleInput.type = 'checkbox';
    visibleInput.checked = layer.visible;
    const title = document.createElement('span');
    title.textContent = `光晕 ${index + 1}`;
    toggleLabel.append(visibleInput, title);

    const actions = document.createElement('div');
    actions.className = 'halo-layer-actions';
    const typeSelect = document.createElement('select');
    typeSelect.className = 'halo-type-select';
    typeSelect.title = '光晕方向';
    const innerOption = document.createElement('option');
    innerOption.value = 'inner';
    innerOption.textContent = '向内';
    const outerOption = document.createElement('option');
    outerOption.value = 'outer';
    outerOption.textContent = '向外';
    typeSelect.append(innerOption, outerOption);
    typeSelect.value = layer.outward ? 'outer' : 'inner';
    const colorInput = document.createElement('input');
    colorInput.type = 'color';
    colorInput.value = layer.color;
    colorInput.title = '光晕颜色';
    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'halo-remove';
    removeButton.textContent = '×';
    removeButton.title = '删除这一层光晕';
    removeButton.disabled = haloSettings.length <= 1;
    actions.append(typeSelect, colorInput, removeButton);
    header.append(toggleLabel, actions);
    card.append(header);

    addHaloSlider(
      card,
      layer,
      'opacity',
      '最大透明度',
      0,
      1,
      0.01,
      (value) => `${Math.round(value * 100)}%`
    );
    addHaloSlider(
      card,
      layer,
      'radius',
      '扩散半径',
      1.001,
      1.2,
      0.001,
      (value) => value.toFixed(3)
    );
    addHaloSlider(
      card,
      layer,
      'softness',
      '边缘柔化',
      0,
      1,
      0.01,
      (value) => `${Math.round(value * 100)}%`
    );
    addHaloSlider(
      card,
      layer,
      'lightResponse',
      '光照响应',
      0,
      1,
      0.01,
      (value) => `${Math.round(value * 100)}%`
    );

    visibleInput.addEventListener('change', () => {
      layer.visible = visibleInput.checked;
      applyHaloSettings();
      saveHaloSettings();
    });

    colorInput.addEventListener('input', () => {
      layer.color = colorInput.value;
      applyHaloSettings();
    });
    colorInput.addEventListener('change', saveHaloSettings);

    typeSelect.addEventListener('change', () => {
      layer.outward = typeSelect.value === 'outer';
      applyHaloSettings();
      saveHaloSettings();
    });

    removeButton.addEventListener('click', () => {
      if (haloSettings.length <= 1) return;
      haloSettings.splice(index, 1);
      applyHaloSettings();
      saveHaloSettings();
      renderHaloEditor();
    });

    haloLayersContainer.append(card);
  });

  addHaloLayerButton.disabled = haloSettings.length >= MAX_HALO_LAYERS;
}

function addHaloSlider(card, layer, key, labelText, min, max, step, formatValue) {
  const label = document.createElement('label');
  label.className = 'slider-label';
  label.htmlFor = `halo-${layer.id}-${key}`;

  const name = document.createElement('span');
  name.textContent = labelText;
  const valueText = document.createElement('span');
  valueText.textContent = formatValue(layer[key]);
  label.append(name, valueText);

  const input = document.createElement('input');
  input.id = label.htmlFor;
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(layer[key]);

  input.addEventListener('input', () => {
    layer[key] = Number(input.value);
    valueText.textContent = formatValue(layer[key]);
    applyHaloSettings();
  });
  input.addEventListener('change', saveHaloSettings);

  card.append(label, input);
}

function applyHaloSettings() {
  syncHaloMeshes();
}

function syncHaloMeshes() {
  while (haloMeshes.length > haloSettings.length) {
    const mesh = haloMeshes.pop();
    haloLayerGroup.remove(mesh);
    mesh.material.dispose();
  }

  haloSettings.forEach((layer, index) => {
    let mesh = haloMeshes[index];

    if (!mesh) {
      mesh = new THREE.Mesh(haloSharedGeometry, createHaloMaterial(layer));
      mesh.frustumCulled = false;
      haloLayerGroup.add(mesh);
      haloMeshes[index] = mesh;
    }

    mesh.visible = layer.visible && !layer.outward;
    mesh.renderOrder = 20 + index;
    mesh.scale.setScalar(layer.radius);
    mesh.material.uniforms.uColor.value.set(layer.color);
    mesh.material.uniforms.uLayerOpacity.value = layer.opacity;
    mesh.material.uniforms.uSoftness.value = layer.softness;
    mesh.material.uniforms.uLightResponse.value = layer.lightResponse;
    mesh.material.uniforms.uHaloRadius.value = layer.radius;
    mesh.material.uniforms.uOutward.value = layer.outward ? 1 : 0;
    mesh.material.depthTest = Boolean(layer.outward);
  });
}

function createHaloMaterial(layer) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(layer.color) },
      uLayerOpacity: { value: layer.opacity },
      uSoftness: { value: layer.softness },
      uLightResponse: { value: layer.lightResponse },
      uHaloRadius: { value: layer.radius },
      uOutward: { value: layer.outward ? 1 : 0 },
      uGlobalFade: haloGlobalFadeUniform,
      uSunDirection: { value: haloSunDirection }
    },
    vertexShader: `
      varying vec3 vNormalView;
      varying vec3 vViewDirection;
      varying vec3 vWorldNormal;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDirection = normalize(-mvPosition.xyz);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      varying vec3 vNormalView;
      varying vec3 vViewDirection;
      varying vec3 vWorldNormal;
      uniform vec3 uColor;
      uniform vec3 uSunDirection;
      uniform float uLayerOpacity;
      uniform float uGlobalFade;
      uniform float uSoftness;
      uniform float uLightResponse;
      uniform float uHaloRadius;
      uniform float uOutward;

      float haloDither(vec2 coordinates) {
        return fract(
          sin(dot(coordinates, vec2(12.9898, 78.233))) *
          43758.5453123
        );
      }

      void main() {
        float rimBase = 1.0 - abs(dot(normalize(vNormalView), normalize(vViewDirection)));
        float radial = sqrt(clamp(rimBase, 0.0, 1.0));
        float exponent = mix(6.0, 1.2, clamp(uSoftness, 0.0, 1.0));
        float inwardGlow = pow(radial, exponent);
        float innerRatio = 1.0 / max(1.0, uHaloRadius);
        float outwardGlow =
          smoothstep(innerRatio * 0.965, innerRatio, radial) *
          (1.0 - smoothstep(innerRatio, 1.0, radial));
        float haloShape = mix(inwardGlow, outwardGlow, clamp(uOutward, 0.0, 1.0));

        float sunFacing = dot(normalize(vWorldNormal), normalize(uSunDirection));
        float lit = smoothstep(-0.55, 0.65, sunFacing);
        float directional = mix(1.0, mix(0.06, 1.0, lit), clamp(uLightResponse, 0.0, 1.0));
        float alpha = haloShape * uLayerOpacity * uGlobalFade * directional;
        float dither =
          haloDither(gl_FragCoord.xy) +
          haloDither(gl_FragCoord.xy + vec2(17.0, 31.0)) - 1.0;
        alpha = max(0.0, alpha + dither / 255.0);

        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide
  });
}

function setHaloGlobalFade(value) {
  const fade = clamp01(value);
  haloGlobalFadeUniform.value = fade;
  haloLayerGroup.visible = fade > 0.001;
}
function updateHaloOuterLayer() {
  haloOverlayMesh.quaternion.copy(camera.quaternion);
  imageHaloMesh.quaternion.copy(camera.quaternion);
  haloOverlayMesh.scale.setScalar(HALO_OUTER_PLANE_SCALE);
  haloOverlayUniforms.uPlaneScale.value = HALO_OUTER_PLANE_SCALE;

  haloScreenRight.setFromMatrixColumn(camera.matrixWorld, 0);
  haloScreenUp.setFromMatrixColumn(camera.matrixWorld, 1);

  const sunX = haloSunDirection.dot(haloScreenRight);
  const sunY = haloSunDirection.dot(haloScreenUp);
  const lateral = Math.hypot(sunX, sunY);

  if (lateral > 1e-4) {
    haloOverlayUniforms.uSunScreenDirection.value.set(sunX / lateral, sunY / lateral);
  } else {
    haloOverlayUniforms.uSunScreenDirection.value.set(1, 0);
  }
  haloOverlayUniforms.uSunLateral.value = lateral;

  const colorOpacityLayers = haloOverlayUniforms.uLayerColorOpacity.value;
  const paramLayers = haloOverlayUniforms.uLayerParams.value;
  let layerIndex = 0;
  let hasVisibleOutwardLayer = false;

  for (const layer of haloSettings) {
    if (!layer.outward || layerIndex >= MAX_HALO_LAYERS) continue;

    haloOverlayColor.set(layer.color);
    colorOpacityLayers[layerIndex].set(
      haloOverlayColor.r,
      haloOverlayColor.g,
      haloOverlayColor.b,
      layer.visible ? layer.opacity : 0
    );
    paramLayers[layerIndex].set(
      layer.radius,
      layer.softness,
      layer.lightResponse,
      layer.visible ? 1 : 0
    );

    if (layer.visible && layer.opacity > 0.001) {
      hasVisibleOutwardLayer = true;
    }

    layerIndex += 1;
  }

  for (let i = layerIndex; i < MAX_HALO_LAYERS; i += 1) {
    colorOpacityLayers[i].set(0, 0, 0, 0);
    paramLayers[i].set(1, 0, 0, 0);
  }

  haloOverlayMesh.visible =
    hasVisibleOutwardLayer && haloGlobalFadeUniform.value > 0.001;
}
function clampLightValue(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function syncTerrainBumpSettings() {
  terrainBumpInput.value = String(terrainBumpStrength);
  terrainBumpValue.textContent = terrainBumpStrength.toFixed(2);
  terrainBumpThresholdInput.value = String(terrainBumpThreshold);
  terrainBumpThresholdValue.textContent = `${Math.round(terrainBumpThreshold * 100)}%`;
  terrainBumpUniforms.uTerrainBumpThreshold.value = terrainBumpThreshold;
  terrainBumpUniforms.uTerrainBumpScale.value =
    terrainBumpStrength * TERRAIN_BUMP_BASE;
  scheduleSaveSurfaceSettings();
}

function syncMaterialSettings() {
  const activeSettings = materialSettings[materialTarget] || materialSettings.land;

  materialRoughnessInput.value = String(activeSettings.roughness);
  materialSpecularInput.value = String(activeSettings.specularIntensity);
  materialReflectionInput.value = String(activeSettings.reflectionIntensity);

  materialRoughnessValue.textContent = activeSettings.roughness.toFixed(2);
  materialSpecularValue.textContent = activeSettings.specularIntensity.toFixed(2);
  materialReflectionValue.textContent = activeSettings.reflectionIntensity.toFixed(2);

  materialTargetLand.classList.toggle('active', materialTarget === 'land');
  materialTargetOcean.classList.toggle('active', materialTarget === 'ocean');

  if (tileGlobe) {
    tileGlobe.updateMaterials(materialSettings);
  }

  updateFlatOceanBaseMaterial();

  if (baseGlobe?.material) {
    baseGlobe.material.roughness = materialSettings.ocean.roughness;
    baseGlobe.material.specularIntensity =
      materialSettings.ocean.specularIntensity;
    baseGlobe.material.envMapIntensity =
      materialSettings.ocean.reflectionIntensity;
  }

  scheduleSaveSurfaceSettings();
}
function lerpLightAngle(from, to, amount) {
  const delta = ((to - from + 540) % 360) - 180;
  return from + delta * amount;
}

function updateEffectiveLightSettings() {
  const morph = clamp01(gradientUniforms.uMorph.value);
  const globe = lightSettingsByMode.globe;
  const flat = lightSettingsByMode.flat;

  if (morph <= 1e-4) {
    Object.assign(effectiveLightSettings, globe);
    effectiveLightSettings.specularAzimuth = effectiveLightSettings.azimuth;
    return effectiveLightSettings;
  }
  if (morph >= 1 - 1e-4) {
    Object.assign(effectiveLightSettings, flat);
    effectiveLightSettings.specularAzimuth = effectiveLightSettings.azimuth;
    return effectiveLightSettings;
  }

  effectiveLightSettings.azimuth = lerpLightAngle(
    globe.azimuth,
    flat.azimuth,
    morph
  );
  effectiveLightSettings.elevation = THREE.MathUtils.lerp(
    globe.elevation,
    flat.elevation,
    morph
  );
  effectiveLightSettings.intensity = THREE.MathUtils.lerp(
    globe.intensity,
    flat.intensity,
    morph
  );
  effectiveLightSettings.fillIntensity = THREE.MathUtils.lerp(
    globe.fillIntensity,
    flat.fillIntensity,
    morph
  );
  effectiveLightSettings.ambientIntensity = THREE.MathUtils.lerp(
    globe.ambientIntensity,
    flat.ambientIntensity,
    morph
  );
  effectiveLightSettings.specularElevation = THREE.MathUtils.lerp(
    globe.specularElevation,
    flat.specularElevation,
    morph
  );
  effectiveLightSettings.exposure = THREE.MathUtils.lerp(
    globe.exposure,
    flat.exposure,
    morph
  );
  effectiveLightSettings.terminatorSoftness = THREE.MathUtils.lerp(
    globe.terminatorSoftness,
    flat.terminatorSoftness,
    morph
  );
  effectiveLightSettings.color = mixHexColors(globe.color, flat.color, morph);
  effectiveLightSettings.fillColor = mixHexColors(
    globe.fillColor,
    flat.fillColor,
    morph
  );
  effectiveLightSettings.ambientColor = mixHexColors(
    globe.ambientColor,
    flat.ambientColor,
    morph
  );
  effectiveLightSettings.backgroundColor = mixHexColors(
    globe.backgroundColor,
    flat.backgroundColor,
    morph
  );
  effectiveLightSettings.specularAzimuth = effectiveLightSettings.azimuth;
  return effectiveLightSettings;
}

function syncAttackReflectionSettings() {
  const settings = attackReflectionSettings;
  attackSettings.reflection = { ...settings };
  attackReflectionUniforms.uAttackReflectionStrength.value = settings.strength;
  attackReflectionUniforms.uAttackReflectionLineWeight.value = settings.lineWeight;
  attackReflectionUniforms.uAttackReflectionShieldWeight.value = settings.shieldWeight;
  attackReflectionUniforms.uAttackReflectionSourceWeight.value = settings.sourceWeight;
  attackReflectionUniforms.uAttackReflectionCylinderWeight.value =
    settings.cylinderWeight;
  attackReflectionUniforms.uAttackReflectionDistortion.value = settings.distortion;
  attackReflectionUniforms.uAttackReflectionFresnelPower.value = settings.fresnelPower;
  attackReflectionUniforms.uAttackReflectionBaseAmount.value = settings.baseAmount;
  attackReflectionUniforms.uAttackReflectionRoughnessFloor.value =
    settings.roughnessFloor;
  attackReflectionUniforms.uAttackReflectionMirrorStrength.value =
    settings.mirrorStrength;
  attackReflectionUniforms.uAttackReflectionMirrorOffset.value.set(
    settings.mirrorOffsetX,
    settings.mirrorOffsetY
  );
  const reflectionBlurScale =
    clampLightValue(settings.blurAmount, 0, 1) * 4;
  reflectionLineBloom.setBlurScale(reflectionBlurScale);
  reflectionShieldBloom.setBlurScale(reflectionBlurScale);
  reflectionSourceBloom.setBlurScale(reflectionBlurScale);
  reflectionCylinderBloom.setBlurScale(reflectionBlurScale);
  attackReflectionUniforms.uAttackReflectionMirrorPlaneHeight.value =
    settings.mirrorPlaneHeight;
  attackReflectionUniforms.uAttackReflectionDepthFade.value =
    settings.mirrorDepthFade;

  attackReflectionStrengthInput.value = String(settings.strength);
  attackReflectionLineWeightInput.value = String(settings.lineWeight);
  attackReflectionShieldWeightInput.value = String(settings.shieldWeight);
  attackReflectionSourceWeightInput.value = String(settings.sourceWeight);
  attackReflectionCylinderWeightInput.value = String(settings.cylinderWeight);
  attackReflectionDistortionInput.value = String(settings.distortion);
  attackReflectionBlurInput.value = String(settings.blurAmount);
  attackReflectionFresnelPowerInput.value = String(settings.fresnelPower);
  attackReflectionBaseInput.value = String(settings.baseAmount);
  attackReflectionRoughnessFloorInput.value = String(settings.roughnessFloor);
  attackReflectionMirrorStrengthInput.value = String(settings.mirrorStrength);
  attackReflectionMirrorPlaneHeightInput.value =
    String(settings.mirrorPlaneHeight);
  attackReflectionDepthFadeInput.value = String(settings.mirrorDepthFade);
  attackReflectionMirrorOffsetYInput.value = String(settings.mirrorOffsetY);

  attackReflectionStrengthValue.textContent =
    `${Math.round(settings.strength * 100)}%`;
  attackReflectionLineWeightValue.textContent =
    `${settings.lineWeight.toFixed(2)}×`;
  attackReflectionShieldWeightValue.textContent =
    `${settings.shieldWeight.toFixed(2)}×`;
  attackReflectionSourceWeightValue.textContent =
    `${settings.sourceWeight.toFixed(2)}×`;
  attackReflectionCylinderWeightValue.textContent =
    `${settings.cylinderWeight.toFixed(2)}×`;
  attackReflectionDistortionValue.textContent =
    settings.distortion.toFixed(3);
  attackReflectionBlurValue.textContent =
    `${Math.round(settings.blurAmount * 100)}%`;
  attackReflectionFresnelPowerValue.textContent =
    settings.fresnelPower.toFixed(1);
  attackReflectionBaseValue.textContent =
    `${Math.round(settings.baseAmount * 100)}%`;
  attackReflectionRoughnessFloorValue.textContent =
    `${Math.round(settings.roughnessFloor * 100)}%`;
  attackReflectionMirrorStrengthValue.textContent =
    `${settings.mirrorStrength.toFixed(2)}×`;
  attackReflectionMirrorPlaneHeightValue.textContent =
    settings.mirrorPlaneHeight.toFixed(3);
  attackReflectionDepthFadeValue.textContent =
    settings.mirrorDepthFade.toFixed(3);
  attackReflectionMirrorOffsetYValue.textContent =
    settings.mirrorOffsetY.toFixed(3);
}

function applyLightSettings({ syncPanel = true, updateRig = true } = {}) {
  updateEffectiveLightSettings();
  const settings = effectiveLightSettings;

  sun.color.set(settings.color);
  sun.intensity = settings.intensity;
  fill.color.set(settings.fillColor);
  fill.intensity = settings.fillIntensity;
  ambient.color.set(settings.ambientColor);
  ambient.intensity = settings.ambientIntensity;
  renderer.toneMappingExposure = settings.exposure;
  terminatorUniforms.uTerminatorSoftness.value = settings.terminatorSoftness;
  if (scene.background?.isColor) {
    scene.background.set(settings.backgroundColor);
  } else {
    scene.background = new THREE.Color(settings.backgroundColor);
  }
  renderer.setClearColor(scene.background, 1);
  document.body.style.backgroundColor = settings.backgroundColor;

  if (updateRig) updateLightRig();
  if (syncPanel) syncLightPanel();
}

function updateLightTransition(now) {
  const morph = clamp01(gradientUniforms.uMorph.value);
  if (Math.abs(morph - lastLightTransitionMorph) < 1e-4) return;

  const atEndpoint = morph <= 1e-4 || morph >= 1 - 1e-4;
  const syncPanel = atEndpoint || now - lastLightPanelSyncAt >= 60;
  applyLightSettings({ syncPanel, updateRig: false });
  lastLightTransitionMorph = morph;
  if (syncPanel) lastLightPanelSyncAt = now;
}

function syncLightPanel() {
  if (!lightPanel || !lightAzimuthInput) return;
  const settings = effectiveLightSettings;

  const azimuth = Math.round(settings.azimuth);
  const elevation = Math.round(settings.elevation);
  const compass = getAzimuthCompass(azimuth);
  const azimuthText = `${azimuth}° · ${compass}`;

  lightAzimuthInput.value = String(azimuth);
  lightElevationInput.value = String(elevation);
  lightIntensityInput.value = String(settings.intensity);
  lightFillIntensityInput.value = String(settings.fillIntensity);
  lightAmbientIntensityInput.value = String(settings.ambientIntensity);
  lightExposureInput.value = String(settings.exposure);
  lightTerminatorSoftnessInput.value = String(settings.terminatorSoftness);
  lightColorInput.value = settings.color;
  lightFillColorInput.value = settings.fillColor;
  lightAmbientColorInput.value = settings.ambientColor;
  lightBackgroundColorInput.value = settings.backgroundColor;
  lightSpecularElevationInput.value = String(settings.specularElevation);
  lightSpecularAzimuthValue.textContent = `跟随主光 · ${azimuth}°`;
  lightSpecularElevationValue.textContent = `${Math.round(settings.specularElevation)}°`;

  lightAzimuthValue.textContent = azimuthText;
  lightElevationValue.textContent = `${elevation}°`;
  lightAzimuthReadout.textContent = azimuthText;
  lightElevationReadout.textContent = `${elevation}°`;
  lightIntensityValue.textContent = settings.intensity.toFixed(2);
  lightFillIntensityValue.textContent = settings.fillIntensity.toFixed(2);
  lightAmbientIntensityValue.textContent = settings.ambientIntensity.toFixed(2);
  lightExposureValue.textContent = settings.exposure.toFixed(2);
  lightTerminatorSoftnessValue.textContent = `${Math.round(settings.terminatorSoftness * 100)}%`;

  const radius = (elevation / 89) * 42;
  const angle = azimuth * DEG2RAD;
  const handleX = 50 + Math.sin(angle) * radius;
  const handleY = 50 - Math.cos(angle) * radius;

  lightPadHandle.style.left = `${handleX.toFixed(2)}%`;
  lightPadHandle.style.top = `${handleY.toFixed(2)}%`;
  lightPad.setAttribute('aria-label', '拖动设置主光方向和入射高度。当前' + compass + '，入射高度 ' + elevation + ' 度。');
}

function getAzimuthCompass(azimuth) {
  const labels = ['正上', '右上', '正右', '右下', '正下', '左下', '正左', '左上'];
  const normalized = ((azimuth % 360) + 360) % 360;
  return labels[Math.round(normalized / 45) % labels.length];
}

let activeLightPadPointer = null;

function startLightPadDrag(event) {
  if (event.button !== 0) return;

  activeLightPadPointer = event.pointerId;
  lightPad.setPointerCapture?.(event.pointerId);
  lightPad.classList.add('is-dragging');
  updateLightPadFromPointer(event);
  event.preventDefault();
}

function moveLightPadDrag(event) {
  if (event.pointerId !== activeLightPadPointer) return;

  updateLightPadFromPointer(event);
  event.preventDefault();
}

function endLightPadDrag(event) {
  if (event.pointerId !== activeLightPadPointer) return;

  activeLightPadPointer = null;
  lightPad.classList.remove('is-dragging');
  if (lightPad.hasPointerCapture?.(event.pointerId)) {
    lightPad.releasePointerCapture(event.pointerId);
  }
  saveLightSettings();
}

function updateLightPadFromPointer(event) {
  const rect = lightPad.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const dx = event.clientX - centerX;
  const dy = event.clientY - centerY;
  const distance = Math.hypot(dx, dy);
  const radius = Math.max(1, Math.min(rect.width, rect.height) * 0.42);
  const elevation = Math.round(Math.min(1, distance / radius) * 89);
  const azimuth = distance < 2
    ? lightSettings.azimuth
    : Math.round(Math.atan2(dx, -dy) / DEG2RAD);

  lightSettings.azimuth = clampLightValue(azimuth, -180, 180);
  lightSettings.elevation = elevation;
  applyLightSettings();
}

function handleLightPadKeydown(event) {
  const step = event.shiftKey ? 15 : 5;
  let changed = true;

  switch (event.key) {
    case 'ArrowLeft':
      lightSettings.azimuth = clampLightValue(lightSettings.azimuth - step, -180, 180);
      break;
    case 'ArrowRight':
      lightSettings.azimuth = clampLightValue(lightSettings.azimuth + step, -180, 180);
      break;
    case 'ArrowUp':
      lightSettings.elevation = clampLightValue(lightSettings.elevation + step, 0, 89);
      break;
    case 'ArrowDown':
      lightSettings.elevation = clampLightValue(lightSettings.elevation - step, 0, 89);
      break;
    default:
      changed = false;
  }

  if (!changed) return;

  applyLightSettings();
  saveLightSettings();
  event.preventDefault();
}

function toggleSidePanel(panel, button) {
  const willOpen = panel.classList.contains('hidden');

  [
    colorPanel,
    lightPanel,
    countryPanel,
    haloPanel,
    cloudPanel,
    templatePanel,
    layersPanel,
    effectsPanel
  ].forEach((item) => {
    item.classList.add('hidden');
  });
  [
    colorPanelButton,
    lightPanelButton,
    countryPanelButton,
    haloPanelButton,
    cloudPanelButton,
    templatePanelButton,
    effectsPanelButton
  ].forEach((item) => {
    item.classList.remove('is-active');
    item.setAttribute('aria-expanded', 'false');
  });

  if (!willOpen) return;

  panel.classList.remove('hidden');
  button.classList.add('is-active');
  button.setAttribute('aria-expanded', 'true');
}
function updateLightRig() {
  const distance = camera.position.length();
  if (distance < 1e-5) return;
  const settings = effectiveLightSettings;

  camera.getWorldDirection(lightForward);
  lightRight.crossVectors(lightForward, camera.up);

  if (lightRight.lengthSq() < 1e-6) {
    lightRight.set(1, 0, 0);
  }

  lightRight.normalize();
  lightUp.crossVectors(lightRight, lightForward).normalize();

  const azimuth = settings.azimuth * DEG2RAD;
  const elevation = settings.elevation * DEG2RAD;
  const specularAzimuth = azimuth;
  const specularElevation = settings.specularElevation * DEG2RAD;
  const cosAzimuth = Math.cos(azimuth);
  const sinAzimuth = Math.sin(azimuth);

  // Direction is screen-relative: 0° points up, 90° points right.
  // Elevation 0° places the light behind the camera (frontal light),
  // while 89° approaches a grazing side light.
  lightViewDirection.copy(camera.position).normalize();
  lightScreenDirection
    .copy(lightUp)
    .multiplyScalar(cosAzimuth)
    .addScaledVector(lightRight, sinAzimuth)
    .normalize();

  sun.position
    .copy(lightViewDirection)
    .multiplyScalar(Math.cos(elevation))
    .addScaledVector(lightScreenDirection, Math.sin(elevation))
    .normalize()
    .multiplyScalar(distance * 2);

  lightScreenDirection
    .copy(lightUp)
    .multiplyScalar(Math.cos(specularAzimuth))
    .addScaledVector(lightRight, Math.sin(specularAzimuth))
    .normalize();

  specularNormalWorld
    .copy(lightViewDirection)
    .multiplyScalar(Math.cos(specularElevation))
    .addScaledVector(lightScreenDirection, Math.sin(specularElevation))
    .normalize();

  const viewHalfDot = THREE.MathUtils.clamp(
    lightViewDirection.dot(specularNormalWorld),
    -1,
    1
  );

  specularLightDirectionWorld
    .copy(specularNormalWorld)
    .multiplyScalar(viewHalfDot * 2)
    .sub(lightViewDirection)
    .normalize();

  specularLightingUniforms.uSpecularLightDirection.value
    .copy(specularLightDirectionWorld)
    .transformDirection(camera.matrixWorldInverse)
    .normalize();

  countryLightingUniforms.uCountrySunDirection.value
    .copy(sun.position)
    .normalize();
  haloSunDirection.copy(sun.position).normalize();
  countryLightingUniforms.uCountryLightStrength.value = 1;

  const fillAzimuth = azimuth + Math.PI * 0.82;
  const fillElevation = Math.max(5, settings.elevation - 12) * DEG2RAD;

  lightScreenDirection
    .copy(lightUp)
    .multiplyScalar(Math.cos(fillAzimuth))
    .addScaledVector(lightRight, Math.sin(fillAzimuth))
    .normalize();

  fill.position
    .copy(lightViewDirection)
    .multiplyScalar(Math.cos(fillElevation))
    .addScaledVector(lightScreenDirection, Math.sin(fillElevation))
    .normalize()
    .multiplyScalar(distance * 2);
}
let terrainHeightTexturePromise = null;

function loadTerrainHeightTexture() {
  if (terrainHeightTexturePromise) return terrainHeightTexturePromise;

  terrainHeightTexturePromise = new Promise((resolve) => {
    new THREE.TextureLoader().load(
      TERRAIN_HEIGHT_URL,
      (texture) => {
        texture.colorSpace = THREE.NoColorSpace;
        texture.flipY = true;
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.generateMipmaps = true;
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        texture.needsUpdate = true;

        terrainBumpUniforms.uTerrainHeightMap.value = texture;
        terrainBumpUniforms.uTerrainBumpReady.value = 1;
        if (tileGlobe) tileGlobe.dirty = true;
        resolve(texture);
      },
      undefined,
      (error) => {
        console.warn('地形高度贴图加载失败，已关闭凹凸效果。', error);
        resolve(null);
      }
    );
  });

  return terrainHeightTexturePromise;
}


function getTerrainBumpTile(node) {
  if (!node || node.z < TERRAIN_TILE_MIN_LEVEL) return null;

  const now = performance.now();
  let state = terrainBumpTileCache.get(node.key);

  if (state) {
    state.lastUsed = now;
    return state;
  }

  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = TERRAIN_TILE_SIZE;
  tileCanvas.height = TERRAIN_TILE_SIZE;

  const context = tileCanvas.getContext('2d');
  context.clearRect(0, 0, TERRAIN_TILE_SIZE, TERRAIN_TILE_SIZE);

  const texture = new THREE.CanvasTexture(tileCanvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.flipY = true;
  texture.premultiplyAlpha = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  state = {
    node,
    canvas: tileCanvas,
    context,
    texture,
    readyUniform: { value: 0 },
    ready: false,
    loading: true,
    disposed: false,
    failedAt: 0,
    lastUsed: now
  };

  terrainBumpTileCache.set(node.key, state);
  buildTerrainBumpTile(state).catch((error) => {
    state.loading = false;
    state.failedAt = performance.now();

    if (!terrainTileWarningLogged) {
      terrainTileWarningLogged = true;
      console.warn('高分辨率地形瓦片加载失败，保留全局高度贴图。', error);
    }
  });
  evictTerrainBumpTileCache();
  return state;
}

async function buildTerrainBumpTile(state) {
  const { node } = state;
  const sourceLevel = Math.min(TERRAIN_SOURCE_MAX_LEVEL, node.z);
  const scale = 2 ** sourceLevel;
  const north = Math.min(85.05112878, node.bounds.north);
  const south = Math.max(-85.05112878, node.bounds.south);

  if (north <= south) {
    state.loading = false;
    return;
  }

  const xStart = clampTileIndex(
    Math.floor(lonToMercatorXNormalized(node.bounds.west) * scale),
    scale - 1
  );
  const xEnd = clampTileIndex(
    Math.ceil(lonToMercatorXNormalized(node.bounds.east) * scale) - 1,
    scale - 1
  );
  const yStart = clampTileIndex(
    Math.floor(latToMercatorYNormalized(north) * scale),
    scale - 1
  );
  const yEnd = clampTileIndex(
    Math.ceil(latToMercatorYNormalized(south) * scale) - 1,
    scale - 1
  );

  if (xStart > xEnd || yStart > yEnd) {
    state.loading = false;
    return;
  }

  const requests = [];

  for (let tileY = yStart; tileY <= yEnd; tileY += 1) {
    for (let tileX = xStart; tileX <= xEnd; tileX += 1) {
      requests.push({
        tileX,
        tileY,
        canvas: requestTerrainSourceTile(sourceLevel, tileX, tileY).catch(() => null)
      });
    }
  }

  const sourceTiles = await Promise.all(
    requests.map(async (request) => ({
      tileX: request.tileX,
      tileY: request.tileY,
      canvas: await request.canvas
    }))
  );

  if (state.disposed) return;

  const available = sourceTiles.filter((tile) => tile.canvas);

  if (available.length === 0) {
    throw new Error(`地形瓦片为空 ${node.key}`);
  }

  const { context } = state;
  context.clearRect(0, 0, TERRAIN_TILE_SIZE, TERRAIN_TILE_SIZE);

  available.sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX);
  for (const tile of available) {
    drawTerrainSourceTile(
      context,
      node,
      tile.canvas,
      sourceLevel,
      tile.tileX,
      tile.tileY
    );
  }

  state.texture.needsUpdate = true;
  state.readyUniform.value = 1;
  state.ready = true;
  state.loading = false;
  state.failedAt = 0;
}

function drawTerrainSourceTile(context, node, source, sourceLevel, tileX, tileY) {
  const size = context.canvas.width;
  const { west, east, north, south } = node.bounds;
  const lonSpan = east - west;
  const latSpan = north - south;
  const scale = 2 ** sourceLevel;
  const sourceWest = (tileX / scale) * 360 - 180;
  const sourceEast = ((tileX + 1) / scale) * 360 - 180;
  const targetLeft = ((sourceWest - west) / lonSpan) * size;
  const targetRight = ((sourceEast - west) / lonSpan) * size;

  if (targetRight <= 0 || targetLeft >= size) return;

  const strips = 64;

  for (let index = 0; index < strips; index += 1) {
    const v0 = index / strips;
    const v1 = (index + 1) / strips;
    const latNorth = mercatorYNormalizedToLat((tileY + v0) / scale);
    const latSouth = mercatorYNormalizedToLat((tileY + v1) / scale);
    const targetTop = ((north - latNorth) / latSpan) * size;
    const targetBottom = ((north - latSouth) / latSpan) * size;
    const targetHeight = targetBottom - targetTop;

    if (targetBottom < 0 || targetTop > size || targetHeight <= 0) continue;

    context.drawImage(
      source,
      0,
      source.height * v0,
      source.width,
      source.height * (v1 - v0),
      targetLeft,
      targetTop,
      targetRight - targetLeft + 0.5,
      targetHeight + 0.5
    );
  }
}

function requestTerrainSourceTile(level, x, y) {
  const key = `${level}/${x}/${y}`;
  const now = performance.now();
  let entry = terrainSourceTileCache.get(key);

  if (entry) {
    entry.lastUsed = now;

    if (entry.canvas) return Promise.resolve(entry.canvas);
    if (entry.promise) return entry.promise;
    if (entry.failedAt && now - entry.failedAt < 12000) {
      return Promise.reject(entry.error || new Error('地形瓦片冷却中'));
    }
  }

  let resolveJob;
  let rejectJob;
  const promise = new Promise((resolve, reject) => {
    resolveJob = resolve;
    rejectJob = reject;
  });

  entry = {
    key,
    canvas: null,
    promise,
    error: null,
    failedAt: 0,
    lastUsed: now
  };
  terrainSourceTileCache.set(key, entry);

  terrainSourceQueue.push({
    key,
    level,
    x,
    y,
    resolve: resolveJob,
    reject: rejectJob
  });
  evictTerrainSourceTileCache();
  pumpTerrainSourceQueue();

  promise.then(
    (canvas) => {
      entry.canvas = canvas;
      entry.promise = null;
      entry.error = null;
      entry.failedAt = 0;
    },
    (error) => {
      entry.promise = null;
      entry.error = error;
      entry.failedAt = performance.now();
    }
  );

  return promise;
}

function pumpTerrainSourceQueue() {
  while (
    terrainSourceActive < TERRAIN_FETCH_CONCURRENCY &&
    terrainSourceQueue.length > 0
  ) {
    const job = terrainSourceQueue.pop();
    const entry = terrainSourceTileCache.get(job.key);

    if (!entry) {
      job.reject(new Error('地形瓦片缓存已释放'));
      continue;
    }

    if (entry.canvas) {
      job.resolve(entry.canvas);
      continue;
    }

    terrainSourceActive += 1;

    fetchTerrainSourceTile(job.level, job.x, job.y)
      .then((canvas) => {
        entry.canvas = canvas;
        entry.promise = null;
        job.resolve(canvas);
      })
      .catch((error) => {
        entry.promise = null;
        job.reject(error);
      })
      .finally(() => {
        terrainSourceActive -= 1;
        pumpTerrainSourceQueue();
      });
  }
}

async function fetchTerrainSourceTile(level, x, y) {
  let lastError = null;

  for (const template of TERRAIN_TILE_URL_TEMPLATES) {
    const url = template
      .replace('{z}', String(level))
      .replace('{x}', String(x))
      .replace('{y}', String(y));

    try {
      const response = await fetchCachedRasterResponse(url, TERRAIN_CACHE_NAME);
      const blob = await response.blob();
      let bitmap;

      try {
        bitmap = await createImageBitmap(blob, {
          colorSpaceConversion: 'none',
          premultiplyAlpha: 'none'
        });
      } catch {
        bitmap = await createImageBitmap(blob);
      }

      try {
        return decodeTerrariumTile(bitmap);
      } finally {
        bitmap.close?.();
      }
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error(`地形瓦片加载失败 ${level}/${x}/${y}`);
}

async function fetchCachedRasterResponse(url, cacheName) {
  const requestUrl = new URL(url, window.location.href).href;
  let cache = null;

  if ('caches' in window) {
    try {
      cache = await caches.open(cacheName);
      const cached = await cache.match(requestUrl);
      if (cached) return cached;
    } catch {
      cache = null;
    }
  }

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  let response;

  try {
    response = await fetch(requestUrl, {
      mode: 'cors',
      cache: 'force-cache',
      signal: controller.signal
    });
  } finally {
    window.clearTimeout(timeout);
  }

  if (!response.ok) {
    throw new Error(`地形瓦片 HTTP ${response.status}`);
  }

  if (cache) {
    cache.put(requestUrl, response.clone()).catch(() => {
      // Cache quota failures are non-fatal.
    });
  }

  return response;
}

function decodeTerrariumTile(bitmap) {
  const width = bitmap.width;
  const height = bitmap.height;
  const sourceCanvas = document.createElement('canvas');
  sourceCanvas.width = width;
  sourceCanvas.height = height;

  const context = sourceCanvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0);
  const imageData = context.getImageData(0, 0, width, height);
  const data = imageData.data;

  for (let index = 0; index < data.length; index += 4) {
    const elevation =
      data[index] * 256 +
      data[index + 1] +
      data[index + 2] / 256 -
      32768;
    const normalized = Math.min(1, Math.max(0, elevation / TERRAIN_MAX_ELEVATION));
    const value = Math.round(
      Math.pow(normalized, TERRAIN_HEIGHT_GAMMA) * 255
    );

    data[index] = value;
    data[index + 1] = value;
    data[index + 2] = value;
    data[index + 3] = 255;
  }

  context.putImageData(imageData, 0, 0);
  return sourceCanvas;
}

function lonToMercatorXNormalized(lon) {
  return (lon + 180) / 360;
}

function latToMercatorYNormalized(lat) {
  const clamped = Math.min(85.05112878, Math.max(-85.05112878, lat));
  const sin = Math.sin(clamped * DEG2RAD);
  return 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
}

function mercatorYNormalizedToLat(value) {
  return Math.atan(Math.sinh(Math.PI * (1 - 2 * value))) / DEG2RAD;
}

function clampTileIndex(value, maximum) {
  return Math.max(0, Math.min(maximum, value));
}

function evictTerrainBumpTileCache() {
  if (terrainBumpTileCache.size <= TERRAIN_TILE_CACHE_LIMIT) return;

  const entries = [...terrainBumpTileCache.entries()].sort(
    (a, b) => a[1].lastUsed - b[1].lastUsed
  );

  for (const [key, state] of entries) {
    if (terrainBumpTileCache.size <= TERRAIN_TILE_CACHE_LIMIT) break;
    if (state.loading) continue;

    state.disposed = true;
    state.texture.dispose();
    terrainBumpTileCache.delete(key);
  }
}

function evictTerrainSourceTileCache() {
  if (terrainSourceTileCache.size <= TERRAIN_SOURCE_CACHE_LIMIT) return;

  const entries = [...terrainSourceTileCache.entries()].sort(
    (a, b) => a[1].lastUsed - b[1].lastUsed
  );

  for (const [key, entry] of entries) {
    if (terrainSourceTileCache.size <= TERRAIN_SOURCE_CACHE_LIMIT) break;
    if (entry.promise) continue;
    terrainSourceTileCache.delete(key);
  }
}

function createTileLabelMaterial(texture) {
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    alphaTest: 0.01,
    opacity: 0.96
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMorph = gradientUniforms.uMorph;
    shader.uniforms.uSplit = gradientUniforms.uSplit;
    shader.uniforms.uFlatLayerOffset = { value: 0.012 };

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uMorph;
      uniform float uSplit;
      uniform float uFlatLayerOffset;
      attribute vec3 aFlatPosition;`
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec3 flatPosition = aFlatPosition + vec3(0.0, 0.0, uFlatLayerOffset);
      transformed = mix(position, flatPosition, uMorph);`
    );
  };
  material.customProgramCacheKey = () => 'tile-label-morph-v2';
  return material;
}
function injectVirtualSpecular(chunk) {
  const directSpecularPattern =
    /reflectedLight\.directSpecular\s*\+=\s*irradiance\s*\*\s*(BRDF_GGX(?:_Multiscatter)?)\s*\(\s*directLight\.direction\s*,\s*geometryViewDir\s*,\s*geometryNormal\s*,\s*material\s*\)\s*;/;

  return chunk.replace(
    directSpecularPattern,
    (full, brdfFunction) => `vec3 specularLightDirection = normalize(mix(
      directLight.direction,
      uSpecularLightDirection,
      clamp(uUseVirtualSpecular, 0.0, 1.0)
    ));
    float specularDotNL = saturate(dot(geometryNormal, specularLightDirection));
    vec3 specularIrradiance = specularDotNL * directLight.color;
    reflectedLight.directSpecular += specularIrradiance * ${brdfFunction}(
      specularLightDirection,
      geometryViewDir,
      geometryNormal,
      material
    );`
  );
}

function injectAttackReflection(shader) {
  Object.assign(shader.uniforms, attackReflectionUniforms);
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <common>',
    `#include <common>
    uniform sampler2D uAttackReflectionLineMirror;
    uniform sampler2D uAttackReflectionShieldMirror;
    uniform sampler2D uAttackReflectionSourceMirror;
    uniform sampler2D uAttackReflectionCylinderMirror;
    uniform sampler2D uAttackReflectionDepthLineMirror;
    uniform sampler2D uAttackReflectionDepthShieldMirror;
    uniform sampler2D uAttackReflectionDepthSourceMirror;
    uniform sampler2D uAttackReflectionDepthCylinderMirror;
    uniform samplerCube uAttackReflectionCubeLine;
    uniform samplerCube uAttackReflectionCubeShield;
    uniform samplerCube uAttackReflectionCubeSource;
    uniform samplerCube uAttackReflectionCubeCylinder;
    uniform float uAttackReflectionPlanarMix;
    uniform float uAttackReflectionSphericalMix;
    uniform float uAttackReflectionTransitionOpacity;
    uniform mat4 uAttackReflectionCameraMatrix;
    uniform mat4 uAttackReflectionProjectionInverse;
    uniform float uAttackReflectionMirrorPlaneHeight;
    uniform float uAttackReflectionDepthFade;
    uniform vec2 uAttackReflectionResolution;
    uniform float uAttackReflectionStrength;
    uniform float uAttackReflectionLineWeight;
    uniform float uAttackReflectionShieldWeight;
    uniform float uAttackReflectionSourceWeight;
    uniform float uAttackReflectionCylinderWeight;
    uniform float uAttackReflectionDistortion;
    uniform float uAttackReflectionFresnelPower;
    uniform float uAttackReflectionBaseAmount;
    uniform float uAttackReflectionRoughnessFloor;
    uniform float uAttackReflectionMirrorStrength;
    uniform vec2 uAttackReflectionMirrorOffset;

    vec4 attackReflectionOpacities = vec4(1.0);

    float attackReflectionDistanceOpacity(
      sampler2D depthMap,
      vec2 uv
    ) {
      float depthValue = texture2D(depthMap, uv).x;
      if (depthValue >= 0.99999) return 0.0;

      vec4 clipPosition = vec4(
        uv * 2.0 - 1.0,
        depthValue * 2.0 - 1.0,
        1.0
      );
      vec4 viewPosition =
        uAttackReflectionProjectionInverse * clipPosition;
      viewPosition.xyz /= max(abs(viewPosition.w), 0.00001);
      vec3 worldPosition = (
        uAttackReflectionCameraMatrix *
        vec4(viewPosition.xyz, 1.0)
      ).xyz;

      float sphericalDepth = max(
        0.0,
        1.0 - length(worldPosition.xyz)
      );
      float planarDepth = abs(
        worldPosition.z - uAttackReflectionMirrorPlaneHeight
      );
      float mirrorDepth = mix(
        sphericalDepth,
        planarDepth,
        clamp(uAttackReflectionPlanarMix, 0.0, 1.0)
      );
      return 1.0 - smoothstep(
        0.0,
        max(uAttackReflectionDepthFade, 0.0001),
        mirrorDepth
      );
    }

    vec4 attackReflectionOpacitiesAt(vec2 uv) {
      vec2 safeUv = clamp(uv, vec2(0.001), vec2(0.999));
      return vec4(
        attackReflectionDistanceOpacity(
          uAttackReflectionDepthLineMirror,
          safeUv
        ),
        attackReflectionDistanceOpacity(
          uAttackReflectionDepthSourceMirror,
          safeUv
        ),
        attackReflectionDistanceOpacity(
          uAttackReflectionDepthCylinderMirror,
          safeUv
        ),
        attackReflectionDistanceOpacity(
          uAttackReflectionDepthShieldMirror,
          safeUv
        )
      );
    }

    vec3 sampleAttackReflectionAt(vec2 uv) {
      vec2 safeUv = clamp(uv, vec2(0.001), vec2(0.999));
      return
        texture2D(uAttackReflectionLineMirror, safeUv).rgb *
          uAttackReflectionLineWeight * attackReflectionOpacities.x +
        texture2D(uAttackReflectionSourceMirror, safeUv).rgb *
          uAttackReflectionSourceWeight * attackReflectionOpacities.y +
        texture2D(uAttackReflectionCylinderMirror, safeUv).rgb *
          uAttackReflectionCylinderWeight * attackReflectionOpacities.z +
        texture2D(uAttackReflectionShieldMirror, safeUv).rgb *
          uAttackReflectionShieldWeight * attackReflectionOpacities.w;
    }
    `
  );
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    `#include <opaque_fragment>
    vec3 attackReflectionNormal = normalize(normal);
    vec3 attackReflectionView = normalize(vViewPosition);
    float attackReflectionRoughness = clamp(material.roughness, 0.0, 1.0);
    vec2 attackReflectionBaseUv = clamp(
      gl_FragCoord.xy / max(uAttackReflectionResolution, vec2(1.0)),
      vec2(0.001),
      vec2(0.999)
    );

    // Flat mode keeps the exact mirrored attack layer.
    vec2 attackReflectionMirrorUv = clamp(
      attackReflectionBaseUv + uAttackReflectionMirrorOffset,
      vec2(0.001),
      vec2(0.999)
    );
    attackReflectionOpacities = attackReflectionOpacitiesAt(
      attackReflectionMirrorUv
    );
    vec3 attackReflectionMirror = sampleAttackReflectionAt(
      attackReflectionMirrorUv
    );
    attackReflectionMirror *= uAttackReflectionMirrorStrength;
    vec3 attackReflectionColor = attackReflectionMirror;

    float attackReflectionNdv = clamp(
      dot(attackReflectionNormal, attackReflectionView),
      0.0,
      1.0
    );
    float attackReflectionFresnel = pow(
      1.0 - attackReflectionNdv,
      max(uAttackReflectionFresnelPower, 0.001)
    );
    float attackReflectionRoughnessWeight = mix(
      uAttackReflectionRoughnessFloor,
      1.0,
      1.0 - attackReflectionRoughness
    );
    float attackReflectionMask =
      mix(uAttackReflectionBaseAmount, 1.0, attackReflectionFresnel) *
      attackReflectionRoughnessWeight;
    // In globe mode, reflections enter and leave at the silhouette. Fade them
    // over a soft horizon band instead of letting them pop on/off abruptly.
    float sphericalHorizonFade = smoothstep(
      0.01,
      0.24,
      attackReflectionNdv
    );
    attackReflectionMask *= mix(
      1.0,
      sphericalHorizonFade,
      clamp(uAttackReflectionSphericalMix, 0.0, 1.0)
    );
    gl_FragColor.rgb += attackReflectionColor *
      uAttackReflectionStrength *
      attackReflectionMask *
      clamp(uAttackReflectionTransitionOpacity, 0.0, 1.0);`
  );
}
function createTileMaterial(texture, layer = 'land', heightTile = null, options = {}) {
  const isOceanLayer = layer === 'ocean';
  const fadeAntarctica = layer === 'land' && Boolean(options.fadeAntarctica);
  const discardAntarctica = layer === 'land' && Boolean(options.discardAntarctica);
  const fadeWholeAntarctica = layer === 'land' && Boolean(options.fadeWholeAntarctica);
  const layerSettings = materialSettings[layer] || materialSettings.land;

  const material = new THREE.MeshPhysicalMaterial({
    map: texture,
    roughness: layerSettings.roughness,
    metalness: 0,
    specularIntensity: layerSettings.specularIntensity,
    specularColor: 0xd8ecff,
    envMapIntensity: layerSettings.reflectionIntensity,
    transparent: isOceanLayer,
    // Keep Antarctica in the opaque pass while fading it with an alpha hash.
    // Using transparency for whole southern tiles causes costly blend sorting.
    alphaHash: fadeAntarctica,
    depthWrite: !isOceanLayer
  });

  material.userData.layer = layer;

  // Land and ocean use separate shader variants. Keeping the unused sampler
  // declarations out of each variant prevents MeshPhysicalMaterial from
  // exceeding the common 16-fragment-texture limit on integrated GPUs.
  const oceanSurfaceSamplerFragment = isOceanLayer
    ? `uniform sampler2D uOceanSurfaceMap;
      uniform float uOceanSurfaceReady;
      uniform float uOceanSurfaceStrength;`
    : '';
  const terrainSamplerFragment = isOceanLayer
    ? ''
    : `uniform sampler2D uTerrainHeightMap;
      uniform sampler2D uTerrainTileHeightMap;`;
  const oceanSurfaceColorFragment = isOceanLayer
    ? `if (uOceanSurfaceReady > 0.5) {
          vec3 oceanSurface = texture2D(uOceanSurfaceMap, vMaskUv).rgb;
          float oceanSurfaceLum = clamp(
            dot(oceanSurface, vec3(0.299, 0.587, 0.114)),
            0.0,
            1.0
          );
          vec3 oceanGradientMapped = texture2D(
            uOceanGradient,
            vec2(oceanSurfaceLum, 0.5)
          ).rgb;
          float oceanTextureDetail = mix(
            0.78,
            1.22,
            smoothstep(0.04, 0.96, oceanSurfaceLum)
          );
          oceanGradientMapped *= oceanTextureDetail;
          vec3 oceanColored = mix(
            oceanSurface,
            oceanGradientMapped,
            clamp(uGradientStrength, 0.0, 1.0)
          );
          diffuseColor.rgb = mix(
            diffuseColor.rgb,
            oceanColored,
            clamp(uOceanSurfaceStrength, 0.0, 1.0)
          );
        }`
    : '';

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, gradientUniforms, terrainBumpUniforms, terminatorUniforms, specularLightingUniforms, attackReflectionUniforms);
    injectAttackReflection(shader);
    shader.uniforms.uOceanTileDetail = oceanTileDetailUniform;
    shader.uniforms.uDiscardAntarctica = { value: discardAntarctica ? 1 : 0 };
    shader.uniforms.uFadeWholeAntarctica = { value: fadeWholeAntarctica ? 1 : 0 };
    shader.uniforms.uLayerIsOcean = {
      value: layer === 'ocean' ? 1 : 0
    };
    shader.uniforms.uTerrainLayerEnabled = {
      value: layer === 'land' ? 1 : 0
    };
    shader.uniforms.uTerrainTileHeightMap = {
      value: heightTile ? heightTile.texture : terrainBumpUniforms.uTerrainHeightMap.value
    };
    shader.uniforms.uTerrainTileReady = heightTile
      ? heightTile.readyUniform
      : { value: 0 };

    const directLightDotPattern =
      /float\s+dotNL\s*=\s*saturate\s*\(\s*dot\s*\(\s*geometryNormal\s*,\s*directLight\.direction\s*\)\s*\)\s*;/;
    let softenedLightsChunk = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
      directLightDotPattern,
      `float rawNL = dot( geometryNormal, directLight.direction );
      float softness = clamp( uTerminatorSoftness, 0.0, 1.0 );
      float lowNL = -0.001 - 0.40 * softness;
      float highNL = 0.001 + 0.50 * softness;
      float dotNL = smoothstep( lowNL, highNL, rawNL );
      dotNL = mix(dotNL, 1.0, smoothstep(0.35, 0.65, uMorph));`
    );

    softenedLightsChunk = injectVirtualSpecular(softenedLightsChunk);

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_pars_fragment>',
      softenedLightsChunk
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      attribute vec2 aMaskUv;
      attribute vec3 aFlatPosition;
      varying vec2 vMaskUv;
      varying vec3 vFlatOceanPosition;
      uniform float uMorph;
      uniform float uSplit;`
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>
      objectNormal = normalize(mix(objectNormal, vec3(0.0, 0.0, 1.0), uMorph));`
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vMaskUv = aMaskUv;
      vFlatOceanPosition = aFlatPosition;
      vec3 flatPosition = aFlatPosition;
      transformed = mix(position, flatPosition, uMorph);`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform sampler2D uLandGradient;
      uniform sampler2D uOceanGradient;
      uniform sampler2D uLandMask;
      ${oceanSurfaceSamplerFragment}
      uniform float uOceanMapEdgeFade;
      uniform float uUseLandMask;
      uniform float uGradientStrength;
      uniform float uWaterThreshold;
      uniform float uLayerIsOcean;
      uniform float uOceanTileDetail;
      uniform float uDiscardAntarctica;
      uniform float uFadeWholeAntarctica;
      uniform float uTerminatorSoftness;
      uniform vec3 uSpecularLightDirection;
      uniform float uUseVirtualSpecular;
      ${terrainSamplerFragment}
      uniform float uTerrainBumpScale;
      uniform float uTerrainBumpThreshold;
      uniform float uTerrainBumpReady;
      uniform float uTerrainTileReady;
      uniform float uTerrainLayerEnabled;
      uniform float uMorph;
      varying vec2 vMaskUv;
      varying vec3 vFlatOceanPosition;

      vec3 perturbTerrainNormal(vec3 surfPosition, vec3 surfNormal, vec2 dHdxy, float faceDirection) {
        vec3 vSigmaX = dFdx(surfPosition);
        vec3 vSigmaY = dFdy(surfPosition);
        vec3 R1 = cross(vSigmaY, surfNormal);
        vec3 R2 = cross(surfNormal, vSigmaX);
        float fDet = dot(vSigmaX, R1) * faceDirection;
        vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
        return normalize(abs(fDet) * surfNormal - vGrad);
      }

      float applyTerrainThreshold(float heightValue) {
        float threshold = clamp(uTerrainBumpThreshold, 0.0, 0.95);
        if (threshold <= 0.0001) return heightValue;
        float rampEnd = min(1.0, threshold + 0.04);
        return max(heightValue - threshold, 0.0) *
          smoothstep(threshold, rampEnd, heightValue);
      }`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#ifdef USE_MAP
        vec4 gradientSample = texture2D( map, vMapUv );
        vec3 gradientSource = gradientSample.rgb;
        float gradientLum = clamp(dot(gradientSource, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
        float gradientBlue = gradientSource.b - max(gradientSource.r, gradientSource.g);
        float gradientWater;

        if (uUseLandMask > 0.5) {
          gradientWater = 1.0 - texture2D(uLandMask, vMaskUv).r;
        } else {
          gradientWater = smoothstep(
            uWaterThreshold,
            uWaterThreshold + 0.075,
            gradientBlue
          );
        }

        if (uLayerIsOcean > 0.5) {
          if (gradientWater < 0.5) discard;
          // Keep the ocean attached to the morphing tile geometry. Its alpha
          // is faded later through uOceanTileDetail instead of being cut off
          // at the middle of the globe-to-plane transition.
        } else {
          if (gradientWater >= 0.5) discard;
        }

        vec3 gradientLand = texture2D(uLandGradient, vec2(gradientLum, 0.5)).rgb;
        vec3 gradientOcean = texture2D(uOceanGradient, vec2(gradientLum, 0.5)).rgb;
        vec3 gradientMapped = mix(gradientLand, gradientOcean, gradientWater);
        diffuseColor.rgb = mix(gradientSource, gradientMapped, uGradientStrength);
        if (uLayerIsOcean > 0.5) {
          ${oceanSurfaceColorFragment}
        }
        diffuseColor.a *= gradientSample.a;

        if (uLayerIsOcean < 0.5) {
          // Antarctica is useful on the globe, but its polar stretch looks
          // wrong on the flat projection. Fade it out as the map opens.
          float antarcticaLatitude = vMaskUv.y * 180.0 - 90.0;
          if (uDiscardAntarctica > 0.5 && antarcticaLatitude < -60.0) {
            discard;
          }
          float antarcticaMask = uFadeWholeAntarctica > 0.5
            ? 1.0
            : (1.0 - smoothstep(-66.0, -60.0, antarcticaLatitude));
          float antarcticaFade = smoothstep(0.02, 0.70, uMorph);
          diffuseColor.a *= 1.0 - antarcticaMask * antarcticaFade;
        }
      #endif`
    );

    if (!isOceanLayer) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
      if (
        uTerrainLayerEnabled > 0.5 &&
        uTerrainBumpReady > 0.5 &&
        uTerrainBumpScale > 0.00001
      ) {
        vec2 globalStepX = dFdx(vMaskUv);
        vec2 globalStepY = dFdy(vMaskUv);
        float terrainHeightCenter = texture2D(uTerrainHeightMap, vMaskUv).r;
        float terrainHeightX = texture2D(uTerrainHeightMap, vMaskUv + globalStepX).r;
        float terrainHeightY = texture2D(uTerrainHeightMap, vMaskUv + globalStepY).r;

        if (uTerrainTileReady > 0.5) {
          vec2 tileStepX = dFdx(vMapUv);
          vec2 tileStepY = dFdy(vMapUv);
          vec4 tileCenter = texture2D(uTerrainTileHeightMap, vMapUv);
          vec4 tileX = texture2D(uTerrainTileHeightMap, vMapUv + tileStepX);
          vec4 tileY = texture2D(uTerrainTileHeightMap, vMapUv + tileStepY);
          float tileEdgeMask =
            smoothstep(0.0, 0.012, vMapUv.x) *
            smoothstep(0.0, 0.012, 1.0 - vMapUv.x) *
            smoothstep(0.0, 0.012, vMapUv.y) *
            smoothstep(0.0, 0.012, 1.0 - vMapUv.y);
          float tileMask = smoothstep(0.05, 0.55, tileCenter.a) * tileEdgeMask;

          terrainHeightCenter = mix(terrainHeightCenter, tileCenter.r, tileMask);
          terrainHeightX = mix(terrainHeightX, tileX.r, tileMask);
          terrainHeightY = mix(terrainHeightY, tileY.r, tileMask);
        }

        terrainHeightCenter = applyTerrainThreshold(terrainHeightCenter);
        terrainHeightX = applyTerrainThreshold(terrainHeightX);
        terrainHeightY = applyTerrainThreshold(terrainHeightY);

        float terrainCoastMask = uUseLandMask > 0.5
          ? smoothstep(0.46, 0.58, texture2D(uLandMask, vMaskUv).r)
          : 1.0;
        vec2 terrainHeightSlope = terrainCoastMask * uTerrainBumpScale * vec2(
          terrainHeightX - terrainHeightCenter,
          terrainHeightY - terrainHeightCenter
        );
        normal = perturbTerrainNormal(-vViewPosition, normal, terrainHeightSlope, faceDirection);
      }`
      );
    }

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `#include <dithering_fragment>
      float oceanFlatMorph = smoothstep(
        0.35,
        0.65,
        clamp(uMorph, 0.0, 1.0)
      );
      // Use the final flat-map position rather than equirectangular UVs, so
      // all four visible rectangle edges receive the same normalized fade.
      vec2 oceanFlatHalfExtent = vec2(1.0, ${FLAT_MAP_HALF_HEIGHT.toFixed(6)});
      vec2 oceanFlatEdgeDistance = min(
        (vFlatOceanPosition.xy + oceanFlatHalfExtent) /
          (2.0 * oceanFlatHalfExtent),
        (oceanFlatHalfExtent - vFlatOceanPosition.xy) /
          (2.0 * oceanFlatHalfExtent)
      );
      float oceanEdgeDistance = min(
        oceanFlatEdgeDistance.x,
        oceanFlatEdgeDistance.y
      );
      float oceanEdgeFade = smoothstep(
        0.0,
        max(uOceanMapEdgeFade, 0.001),
        oceanEdgeDistance
      );
      oceanEdgeFade = mix(1.0, oceanEdgeFade, oceanFlatMorph);
      gl_FragColor.a *= mix(
        1.0,
        uOceanTileDetail * oceanEdgeFade,
        uLayerIsOcean
      );

      // In flat mode, remove the bright Antarctic ocean ring and everything
      // south of it. The solid-color ocean behind remains visible.
      float southPolarLatitude = vMaskUv.y * 180.0 - 90.0;
      float southPolarFade = smoothstep(
        -58.0,
        -30.0,
        southPolarLatitude
      );
      float southPolarMorph = smoothstep(
        0.10,
        0.55,
        clamp(uMorph, 0.0, 1.0)
      );
      gl_FragColor.a *= mix(
        1.0,
        southPolarFade,
        uLayerIsOcean * southPolarMorph
      );`
    );
  };

  material.customProgramCacheKey = () =>
    `tianditu-earth-gradient-bump-v33-${layer}`;
  return material;
}
function createFlatHeightTexture() {
  const texture = new THREE.DataTexture(
    new Uint8Array([0, 0, 0, 255]),
    1,
    1,
    THREE.RGBAFormat
  );
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function readSavedLayerMasterStates() {
  const states = { ...DEFAULT_LAYER_MASTER_STATES };
  try {
    const saved = JSON.parse(
      localStorage.getItem(LAYER_MASTER_STORAGE_KEY) || 'null'
    );
    if (!saved || typeof saved !== 'object') return states;
    for (const category of LAYER_MASTER_CATEGORIES) {
      if (typeof saved[category] === 'boolean') {
        states[category] = saved[category];
      }
    }
  } catch {
    // Ignore unavailable or malformed local storage.
  }
  return states;
}

function saveLayerMasterStates() {
  try {
    localStorage.setItem(
      LAYER_MASTER_STORAGE_KEY,
      JSON.stringify(layerMasterStates)
    );
  } catch {
    // Ignore unavailable or malformed local storage.
  }
}

function syncLayerMasterPanel() {
  const categoryLabels = {
    population: '人口',
    transport: '交通',
    cables: '光缆',
    attack: '攻击',
    flight: '航班',
    worldCities: '世界城市',
    satellites: '千帆卫星',
    earthquake: '地震',
    typhoon: '台风',
    flow: '风场 / 洋流',
    powerPlants: '全球电厂'
  };
  for (const category of LAYER_MASTER_CATEGORIES) {
    const masterVisible = layerMasterStates[category] !== false;
    const masterSwitch = layerMasterSwitches[category];
    if (masterSwitch) {
      masterSwitch.classList.toggle('is-on', masterVisible);
      masterSwitch.classList.toggle('is-off', !masterVisible);
      masterSwitch.setAttribute('aria-pressed', masterVisible ? 'true' : 'false');
      masterSwitch.textContent = masterVisible ? 'ON' : 'OFF';
      masterSwitch.title = masterVisible
        ? `${categoryLabels[category]}图层已打开，点击关闭`
        : `${categoryLabels[category]}图层已关闭，点击打开`;
    }
    const submenu = layersSubmenus.find(
      (item) => item.dataset.layerContent === category
    );
    submenu?.classList.toggle('is-master-off', !masterVisible);
    const tab = layersCategoryButtons.find(
      (button) => button.dataset.layerCategory === category
    );
    if (tab) {
      tab.classList.toggle('is-master-off', !masterVisible);
      tab.title = masterVisible
        ? ''
        : `${categoryLabels[category]}图层总开关已关闭`;
    }
  }
}

function applyLayerMasterVisibility(category) {
  switch (category) {
    case 'population':
      applyPopulationVisibility();
      updatePopulationStatus();
      if (
        layerMasterStates.population &&
        populationSettings.visible &&
        !chinaPopulationGeoJson &&
        !chinaPopulationGenerating
      ) {
        generateChinaPopulationGeoJson();
      }
      break;
    case 'transport':
      applyRailSettings();
      break;
    case 'cables':
      applySubmarineCableSettings();
      break;
    case 'attack':
      if (!attackEffectLayer) break;
      if (!layerMasterStates.attack) {
        attackEffectLayer.group.visible = false;
        if (attackReflectionLayer) {
          attackReflectionLayer.group.visible = false;
        }
      } else {
        updateAttackAnimation(0);
      }
      break;
    case 'flight':
      applyFlightSettings();
      if (!layerMasterStates.flight && flightLayer) {
        flightLayer.group.visible = false;
      }
      break;
    case 'worldCities':
      applyWorldCityPopulationSettings();
      break;
    case 'satellites':
      applyCommunicationSatelliteSettings();
      break;
    case 'earthquake':
      applyEarthquakeSettings();
      break;
    case 'typhoon':
      applyTyphoonSettings();
      break;
    case 'flow':
      applyFlowSettings();
      if (!layerMasterStates.flow && flowLayer) {
        flowLayer.group.visible = false;
      }
      break;
    case 'powerPlants':
      applyPowerPlantSettings();
      if (!layerMasterStates.powerPlants && powerPlantLayer) {
        powerPlantLayer.group.visible = false;
      }
      break;
    default:
      break;
  }
}

function readSavedPopulationSettings() {
  const settings = {
    ...DEFAULT_POPULATION_SETTINGS,
    gradientStops: cloneGradientStops(DEFAULT_POPULATION_STOPS)
  };

  try {
    const saved = JSON.parse(localStorage.getItem(POPULATION_STORAGE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return settings;

    if (typeof saved.visible === 'boolean') {
      settings.visible = saved.visible;
    }

    const opacity = Number(saved.opacity);
    if (Number.isFinite(opacity)) {
      settings.opacity = Math.min(1, Math.max(0, opacity));
    }

    const pointSize = Number(saved.pointSize);
    if (Number.isFinite(pointSize)) {
      settings.pointSize = Math.min(3.5, Math.max(0, pointSize));
    }

    if (saved.displayStyle === 'bars' || saved.displayStyle === 'points') {
      settings.displayStyle = saved.displayStyle;
    }

    const barHeight = Number(saved.barHeight);
    if (Number.isFinite(barHeight)) {
      settings.barHeight = Math.min(3, Math.max(0.1, barHeight));
    }

    const filterMin = Number(saved.filterMin);
    if (Number.isFinite(filterMin)) {
      settings.filterMin = Math.max(0, filterMin);
    }

    if (saved.filterMax === null) {
      settings.filterMax = null;
    } else {
      const filterMax = Number(saved.filterMax);
      if (Number.isFinite(filterMax)) {
        settings.filterMax = Math.max(0, filterMax);
      }
    }

    if (
      settings.filterMax !== null &&
      settings.filterMax < settings.filterMin
    ) {
      settings.filterMax = null;
    }

    if (Number(saved.styleVersion) >= POPULATION_STYLE_VERSION) {
      const glowIntensity = Number(saved.glowIntensity);
      if (Number.isFinite(glowIntensity)) {
        settings.glowIntensity = Math.min(2.5, Math.max(0, glowIntensity));
      }
    }

    if (Array.isArray(saved.gradientStops)) {
      settings.gradientStops = sanitizeGradientStops(
        saved.gradientStops,
        DEFAULT_POPULATION_STOPS
      );
    }
  } catch {
    // Ignore unavailable or malformed local storage.
  }

  return settings;
}

function savePopulationSettings() {
  try {
    localStorage.setItem(POPULATION_STORAGE_KEY, JSON.stringify(populationSettings));
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

function updatePopulationStatus() {
  if (!populationStatus) return;

  const barMode = populationSettings.displayStyle === 'bars';
  const modeLabel = barMode ? '柱形图' : '点阵';

  if (!layerMasterStates.population) {
    populationStatus.textContent = `中国人口${modeLabel}：总开关关闭`;
    return;
  }

  if (!populationSettings.visible) {
    populationStatus.textContent = `中国人口${modeLabel}：关闭`;
    return;
  }

  if (chinaPopulationGenerating) {
    populationStatus.textContent = `中国人口${modeLabel}：正在生成…`;
    return;
  }

  if (chinaPopulationGeoJson) {
    if (barMode) {
      const cellCount = chinaPopulationBarCellCount.toLocaleString();
      populationStatus.textContent =
        `中国人口柱形图：${cellCount} 根 · 柱高 = 聚合区人/km²`;
    } else {
      populationStatus.textContent =
        `中国人口点阵：${chinaPopulationGeoJson.features.length.toLocaleString()} 个点`;
    }
    return;
  }

  populationStatus.textContent = '中国人口热力：请先生成 GeoJSON';
}

function getPopulationFilterBounds() {
  const populations = chinaPopulationBars?.userData?.populations;
  if (!Array.isArray(populations) || populations.length === 0) {
    return { min: 0.1, max: 150000 };
  }

  let min = Infinity;
  let max = 0;

  for (const population of populations) {
    if (!Number.isFinite(population) || population <= 0) continue;
    if (population < min) min = population;
    if (population > max) max = population;
  }

  if (!Number.isFinite(min) || max <= 0) {
    return { min: 0.1, max: 150000 };
  }

  return {
    min: Math.max(0.1, min),
    max: Math.max(min * 1.001, max)
  };
}

function populationFilterValueToSlider(value, bounds) {
  if (!Number.isFinite(value) || value <= 0) return 0;

  const minLog = Math.log(bounds.min);
  const maxLog = Math.log(bounds.max);
  if (maxLog <= minLog) return 0;

  const amount = (Math.log(Math.max(bounds.min, value)) - minLog) /
    (maxLog - minLog);
  return Math.round(clamp01(amount) * POPULATION_FILTER_SLIDER_MAX);
}

function populationFilterSliderToValue(position, bounds) {
  const amount = clamp01(Number(position) / POPULATION_FILTER_SLIDER_MAX);
  if (amount <= 0) return 0;
  const minLog = Math.log(bounds.min);
  const maxLog = Math.log(bounds.max);
  return Math.exp(minLog + (maxLog - minLog) * amount);
}

function roundPopulationFilterValue(value) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value < 10) return Math.round(value * 10) / 10;
  if (value < 1000) return Math.round(value);
  if (value < 10000) return Math.round(value / 10) * 10;
  return Math.round(value / 100) * 100;
}

function formatPopulationFilterValue(value) {
  if (!Number.isFinite(value) || value <= 0) return '不限';
  if (value >= 10000) {
    return `${(value / 10000).toFixed(1)} 万`;
  }
  return `${Math.round(value).toLocaleString('zh-CN')}`;
}

function applyPopulationFilterUniforms() {
  const range = chinaPopulationBars?.userData?.populationRange;
  if (!range) return;

  const min = Math.max(0, Number(populationSettings.filterMin) || 0);
  const max = populationSettings.filterMax === null
    ? 1e9
    : Math.max(min, Number(populationSettings.filterMax) || 0);

  range.min.value = min;
  range.max.value = max;
}

function countFilteredPopulationBars() {
  const populations = chinaPopulationBars?.userData?.populations;
  if (!Array.isArray(populations)) return 0;

  const min = Math.max(0, Number(populationSettings.filterMin) || 0);
  const max = populationSettings.filterMax === null
    ? Infinity
    : Number(populationSettings.filterMax);
  let count = 0;

  for (const population of populations) {
    if (population >= min && population <= max) count += 1;
  }

  return count;
}

function updatePopulationFilterDisplay(updateInputs = false) {
  if (!populationFilterPanel) return;

  const barMode = populationSettings.displayStyle === 'bars';
  const hasBars = Boolean(chinaPopulationBars);
  const enabled = barMode && hasBars;
  const populations = chinaPopulationBars?.userData?.populations;
  populationFilterPanel.classList.toggle('is-disabled', !enabled);
  populationFilterMinInput.disabled = !enabled;
  populationFilterMaxInput.disabled = !enabled;
  populationFilterResetButton.disabled = !enabled;

  if (!barMode) {
    populationFilterCount.textContent = '切换到柱形图后生效';
  } else if (!hasBars) {
    populationFilterCount.textContent = '正在构建柱形图…';
  } else {
    const total = Array.isArray(populations) ? populations.length : 0;
    populationFilterCount.textContent =
      `显示 ${countFilteredPopulationBars().toLocaleString('zh-CN')} / ${total.toLocaleString('zh-CN')} 根`;
  }

  const bounds = getPopulationFilterBounds();
  if (updateInputs) {
    populationFilterMinInput.value = String(
      populationFilterValueToSlider(populationSettings.filterMin, bounds)
    );
    populationFilterMaxInput.value = String(
      populationSettings.filterMax === null
        ? POPULATION_FILTER_SLIDER_MAX
        : populationFilterValueToSlider(populationSettings.filterMax, bounds)
    );
  }

  populationFilterMinValue.textContent = formatPopulationFilterValue(
    populationSettings.filterMin
  );
  populationFilterMaxValue.textContent = populationSettings.filterMax === null
    ? '不限'
    : formatPopulationFilterValue(populationSettings.filterMax);
}

function setPopulationFilterFromSliders(changed) {
  const bounds = getPopulationFilterBounds();
  let min = populationFilterSliderToValue(populationFilterMinInput.value, bounds);
  let max = Number(populationFilterMaxInput.value) >= POPULATION_FILTER_SLIDER_MAX
    ? null
    : populationFilterSliderToValue(populationFilterMaxInput.value, bounds);

  if (max !== null && min > max) {
    if (changed === 'min') {
      min = max;
    } else {
      max = min;
    }
  }

  populationSettings.filterMin = roundPopulationFilterValue(min);
  populationSettings.filterMax = max === null
    ? null
    : roundPopulationFilterValue(max);

  updateChinaPopulationStyle();
  updatePopulationFilterDisplay(false);
  savePopulationSettings();
}

function resetPopulationFilter() {
  populationSettings.filterMin = 0;
  populationSettings.filterMax = null;
  updateChinaPopulationStyle();
  updatePopulationFilterDisplay(true);
  savePopulationSettings();
}

function syncPopulationPanel() {
  if (!populationPanel || !populationVisibleInput) return;

  populationVisibleInput.checked = populationSettings.visible;
  populationOpacityInput.value = String(populationSettings.opacity);
  populationOpacityValue.textContent = `${Math.round(populationSettings.opacity * 100)}%`;
  populationPointSizeInput.value = String(populationSettings.pointSize);
  populationPointSizeValue.textContent = `${populationSettings.pointSize.toFixed(2)}×`;
  populationGlowInput.value = String(populationSettings.glowIntensity);
  populationGlowValue.textContent = `${populationSettings.glowIntensity.toFixed(3)}×`;
  populationBarHeightInput.value = String(populationSettings.barHeight);
  populationBarHeightValue.textContent = `${populationSettings.barHeight.toFixed(2)}×`;
  populationStylePointsButton.classList.toggle(
    'active',
    populationSettings.displayStyle === 'points'
  );
  populationStyleBarsButton.classList.toggle(
    'active',
    populationSettings.displayStyle === 'bars'
  );
  populationPointSizeInput.disabled = populationSettings.displayStyle === 'bars';
  populationGlowInput.disabled = populationSettings.displayStyle === 'bars';
  populationBarHeightInput.disabled = populationSettings.displayStyle !== 'bars';
  updatePopulationFilterDisplay(true);
  populationChinaDownloadButton.disabled = !chinaPopulationGeoJson;
  updatePopulationStatus();
  updateChinaPopulationStatus();
}

function applyPopulationVisibility() {
  const hasData = Boolean(chinaPopulationGeoJson);
  const barMode = populationSettings.displayStyle === 'bars';
  const masterVisible = layerMasterStates.population;

  if (chinaPopulationPoints) {
    chinaPopulationPoints.visible =
      masterVisible &&
      populationSettings.visible &&
      hasData &&
      !barMode &&
      populationSettings.pointSize > 0;
  }

  if (chinaPopulationBars) {
    chinaPopulationBars.visible =
      masterVisible &&
      populationSettings.visible &&
      hasData &&
      barMode &&
      populationSettings.barHeight > 0;
  }

  updateChinaPopulationStyle();
}

function setPopulationDisplayStyle(style) {
  if (style !== 'points' && style !== 'bars') return;

  populationSettings.displayStyle = style;
  if (style === 'bars' && !chinaPopulationBars) {
    rebuildChinaPopulationBars();
  }
  syncPopulationPanel();
  applyPopulationVisibility();
  savePopulationSettings();
}

function setPopulationVisibility(visible) {
  populationSettings.visible = visible;
  populationVisibleInput.checked = visible;
  applyPopulationVisibility();
  updatePopulationStatus();
  savePopulationSettings();

  if (visible && !chinaPopulationGeoJson && !chinaPopulationGenerating) {
    generateChinaPopulationGeoJson();
  }
}

function updateChinaPopulationStyle() {
  if (chinaPopulationPoints?.material) {
    chinaPopulationPoints.material.size =
      CHINA_POPULATION_BASE_POINT_SIZE * populationSettings.pointSize;
    chinaPopulationPoints.material.opacity = populationSettings.opacity;
    chinaPopulationPoints.material.color.setScalar(
      Math.max(0, populationSettings.glowIntensity)
    );
  }

  if (chinaPopulationBars?.material) {
    chinaPopulationBars.material.opacity = populationSettings.opacity;
    const heightUniform = chinaPopulationBars.userData.barHeightUniform;
    if (heightUniform) {
      heightUniform.value = populationSettings.barHeight;
    }
  }

  applyPopulationFilterUniforms();
}

function createPopulationGradientColors() {
  return [...populationSettings.gradientStops]
    .sort((a, b) => a.position - b.position)
    .map((stop) => ({
      position: stop.position,
      color: new THREE.Color(stop.color)
    }));
}

function samplePopulationColor(stops, density, target) {
  const value = Math.min(1, Math.max(0, density));
  if (stops.length === 0) return target.set('#ffffff');
  if (value <= stops[0].position) return target.copy(stops[0].color);

  for (let index = 0; index < stops.length - 1; index += 1) {
    const left = stops[index];
    const right = stops[index + 1];
    if (value <= right.position) {
      const span = right.position - left.position;
      const amount = span > 0 ? (value - left.position) / span : 0;
      return target.copy(left.color).lerp(right.color, amount);
    }
  }

  return target.copy(stops[stops.length - 1].color);
}

function updateChinaPopulationColors() {
  if (!chinaPopulationPoints || !chinaPopulationGeoJson) return;

  const colorAttribute = chinaPopulationPoints.geometry.getAttribute('color');
  if (!colorAttribute) return;

  const gradientStops = createPopulationGradientColors();
  const color = new THREE.Color();
  let colorIndex = 0;

  for (const feature of chinaPopulationGeoJson.features) {
    const coordinates = feature?.geometry?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length < 2) continue;

    const lon = Number(coordinates[0]);
    const lat = Number(coordinates[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (colorIndex >= colorAttribute.count) break;

    const density = Number(feature.properties?.density) || 0;
    const brightness =
      Number(feature.properties?.brightness) || (0.32 + density * 0.68);
    samplePopulationColor(gradientStops, density, color);
    color.multiplyScalar(brightness);

    colorAttribute.setXYZ(colorIndex, color.r, color.g, color.b);
    colorIndex += 1;
  }

  colorAttribute.needsUpdate = true;
  updateChinaPopulationBarColors();
}

function updateChinaPopulationStatus(message = '') {
  if (!populationChinaStatus) return;

  if (message) {
    populationChinaStatus.textContent = message;
    return;
  }

  if (chinaPopulationGenerating) {
    populationChinaStatus.textContent = '中国人口 GeoJSON：正在生成…';
    return;
  }

  if (chinaPopulationGeoJson) {
    const count = chinaPopulationGeoJson.features.length;
    populationChinaStatus.textContent =
      `中国人口 GeoJSON：${count.toLocaleString()} 个点 · ${chinaPopulationSourceLabel}`;
    return;
  }

  populationChinaStatus.textContent = '中国人口 GeoJSON：尚未生成';
}

function ensurePopulationService() {
  if (populationService) return Promise.resolve(populationService);
  if (populationServicePromise) return populationServicePromise;

  if (populationServiceError && performance.now() < populationServiceRetryAt) {
    return Promise.reject(populationServiceError);
  }

  populationServiceError = null;
  updateChinaPopulationStatus('中国人口 GeoJSON：正在探测数据源…');

  populationServicePromise = discoverPopulationService()
    .then((service) => {
      populationService = service;
      return service;
    })
    .catch((error) => {
      populationServiceError = error;
      populationServiceRetryAt = performance.now() + 60000;
      updatePopulationStatus();
      throw error;
    })
    .finally(() => {
      populationServicePromise = null;
    });

  return populationServicePromise;
}

async function discoverPopulationService() {
  for (const source of POPULATION_WMS_SOURCES) {
    try {
      const response = await fetch(
        `./api/population/capabilities?source=${encodeURIComponent(source.id)}`,
        { cache: 'force-cache' }
      );

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const xmlText = await response.text();
      const layer = choosePopulationLayer(xmlText, source);

      if (layer) {
        return {
          sourceId: source.id,
          label: source.label,
          layerName: layer.name,
          title: layer.title || layer.name
        };
      }
    } catch (error) {
      console.warn(`人口数据源 ${source.label} 不可用`, error);
    }
  }

  throw new Error('未找到可用的人口分布 WMS 图层');
}

function choosePopulationLayer(xmlText, source) {
  const documentNode = new DOMParser().parseFromString(xmlText, 'application/xml');

  if (documentNode.getElementsByTagName('parsererror').length > 0) {
    return null;
  }

  const layers = documentNode.getElementsByTagNameNS('*', 'Layer');
  let best = null;

  for (const layer of layers) {
    let name = '';
    let title = '';

    for (const child of layer.children) {
      if (child.localName === 'Name' && !name) {
        name = child.textContent.trim();
      } else if (child.localName === 'Title' && !title) {
        title = child.textContent.trim();
      }
    }

    if (!name) continue;

    const score = scorePopulationLayer(name, title, source.id);
    if (score <= 0) continue;

    if (!best || score > best.score) {
      best = { name, title, score };
    }
  }

  return best;
}

function scorePopulationLayer(name, title, sourceId) {
  const text = `${name} ${title}`.toLowerCase();
  let score = 0;

  if (sourceId === 'ghsl') {
    if (text.includes('ghs_pop')) score += 40;
    if (text.includes('4326')) score += 12;
    if (text.includes('30ss') || text.includes('30_sec')) score += 8;
    if (text.includes('3ss') || text.includes('100m')) score += 4;
  } else {
    if (text.includes('gpw')) score += 24;
    if (text.includes('density')) score += 18;
    if (text.includes('count')) score += 8;
    if (text.includes('30_sec') || text.includes('30sec')) score += 8;
    if (text.includes('4326')) score += 8;
  }

  if (text.includes('population')) score += 12;

  if (text.includes('2025')) score += 14;
  else if (text.includes('2020')) score += 12;
  else if (text.includes('2015')) score += 7;

  if (!/population|ghs_pop|gpw/.test(text)) score = 0;
  if (/built|settlement|urban/.test(text) && !text.includes('population')) {
    score -= 8;
  }

  return score;
}

async function fetchPopulationTileBitmap(service, node) {
  const query = new URLSearchParams({
    source: service.sourceId,
    layer: service.layerName,
    z: String(node.z),
    x: String(node.x),
    y: String(node.y)
  });
  const response = await fetchCachedRasterResponse(
    `./api/population?${query.toString()}`,
    POPULATION_CACHE_NAME
  );
  const blob = await response.blob();
  return createImageBitmap(blob);
}

function populationHeatColor(density) {
  const value = clamp01(density);

  if (value <= 0) return POPULATION_HEAT_STOPS[0].color;
  if (value >= 1) {
    return POPULATION_HEAT_STOPS[POPULATION_HEAT_STOPS.length - 1].color;
  }

  for (let index = 0; index < POPULATION_HEAT_STOPS.length - 1; index += 1) {
    const left = POPULATION_HEAT_STOPS[index];
    const right = POPULATION_HEAT_STOPS[index + 1];
    if (value <= right.position) {
      const span = right.position - left.position;
      const amount = span > 0 ? (value - left.position) / span : 0;
      return mixHexColors(left.color, right.color, amount);
    }
  }

  return POPULATION_HEAT_STOPS[POPULATION_HEAT_STOPS.length - 1].color;
}

function populationDotHash(x, y, seed) {
  const value = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return value - Math.floor(value);
}

function getPopulationTileRange(bounds, zoom) {
  const columns = 2 ** zoom;
  const span = 360 / columns;
  const x0 = Math.floor((bounds.west + 180) / span);
  const x1 = Math.floor((bounds.east + 180 - 1e-9) / span);
  const y0 = Math.floor((90 - bounds.north) / span);
  const y1 = Math.floor((90 - bounds.south - 1e-9) / span);

  return {
    zoom,
    x0,
    x1,
    y0,
    y1,
    west: -180 + x0 * span,
    east: -180 + (x1 + 1) * span,
    north: 90 - y0 * span,
    south: 90 - (y1 + 1) * span,
    span
  };
}

async function fetchChinaPopulationRaster(service, onProgress) {
  const range = getPopulationTileRange(CHINA_POPULATION_BOUNDS, CHINA_POPULATION_ZOOM);
  const tileSize = POPULATION_TILE_SIZE;
  const width = (range.x1 - range.x0 + 1) * tileSize;
  const height = (range.y1 - range.y0 + 1) * tileSize;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, width, height);

  const jobs = [];
  for (let y = range.y0; y <= range.y1; y += 1) {
    for (let x = range.x0; x <= range.x1; x += 1) {
      jobs.push({ x, y });
    }
  }

  const total = jobs.length;
  let completed = 0;
  let loaded = 0;

  const worker = async () => {
    while (jobs.length > 0) {
      const job = jobs.pop();
      try {
        const bitmap = await fetchPopulationTileBitmap(service, {
          z: range.zoom,
          x: job.x,
          y: job.y
        });
        try {
          context.drawImage(
            bitmap,
            (job.x - range.x0) * tileSize,
            (job.y - range.y0) * tileSize,
            tileSize,
            tileSize
          );
          loaded += 1;
        } finally {
          bitmap.close?.();
        }
      } catch (error) {
        console.warn('中国人口栅格瓦片加载失败', job, error);
      } finally {
        completed += 1;
        onProgress?.(completed, total);
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(4, total) }, () => worker())
  );

  if (loaded === 0) {
    throw new Error('中国人口栅格加载失败，请检查 GHSL / GPWv4 网络');
  }

  return {
    canvas,
    bounds: {
      west: range.west,
      east: range.east,
      north: range.north,
      south: range.south
    },
    loaded,
    total
  };
}

function drawGeoJsonGeometryToBbox(context, geometry, bounds, width, height) {
  if (!geometry) return;

  const polygons = geometry.type === 'Polygon'
    ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon'
      ? geometry.coordinates
      : [];

  context.fillStyle = '#ffffff';

  for (const polygon of polygons) {
    if (!Array.isArray(polygon) || polygon.length === 0) continue;

    context.beginPath();
    let hasPoint = false;

    for (const ring of polygon) {
      if (!Array.isArray(ring) || ring.length < 3) continue;

      let ringStarted = false;

      for (const coordinate of ring) {
        const lon = Number(coordinate?.[0]);
        const lat = Number(coordinate?.[1]);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;

        const x = ((lon - bounds.west) / (bounds.east - bounds.west)) * width;
        const y = ((bounds.north - lat) / (bounds.north - bounds.south)) * height;

        if (!ringStarted) {
          context.moveTo(x, y);
          ringStarted = true;
          hasPoint = true;
        } else {
          context.lineTo(x, y);
        }
      }

      if (ringStarted) context.closePath();
    }

    if (hasPoint) context.fill('evenodd');
  }
}

function createChinaPopulationMask(width, height, bounds, geoJson) {
  const chinaFeatures = (geoJson?.features || []).filter(
    (feature) => isChinaFeature(feature) || isTaiwanFeature(feature)
  );
  if (chinaFeatures.length === 0) {
    throw new Error('未找到中国边界数据');
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.clearRect(0, 0, width, height);

  for (const feature of chinaFeatures) {
    if (!feature.geometry) continue;
    drawGeoJsonGeometryToBbox(
      context,
      feature.geometry,
      bounds,
      width,
      height
    );
  }

  return canvas;
}

function buildChinaPopulationGeoJson(rasterCanvas, maskCanvas, bounds, service) {
  const width = rasterCanvas.width;
  const height = rasterCanvas.height;
  const sourceContext = rasterCanvas.getContext('2d', { willReadFrequently: true });
  const maskContext = maskCanvas.getContext('2d', { willReadFrequently: true });
  const source = sourceContext.getImageData(0, 0, width, height).data;
  const mask = maskContext.getImageData(0, 0, width, height).data;
  const step = CHINA_POPULATION_SAMPLE_STEP;
  const features = [];
  let candidateCount = 0;
  let truncated = false;

  const addFeature = (feature) => {
    candidateCount += 1;

    if (features.length < CHINA_POPULATION_MAX_POINTS) {
      features.push(feature);
      return;
    }

    truncated = true;
    const replacementIndex = Math.floor(
      populationDotHash(candidateCount, 0, 1301) * candidateCount
    );

    if (replacementIndex < CHINA_POPULATION_MAX_POINTS) {
      features[replacementIndex] = feature;
    }
  };

  for (let y = 1; y < height - step; y += step) {
    for (let x = 1; x < width - step; x += step) {
      const pixelIndex = (y * width + x) * 4;
      if (mask[pixelIndex + 3] < 128) continue;

      const sourceAlpha = source[pixelIndex + 3] / 255;
      const sourceLuma = Math.max(
        source[pixelIndex],
        source[pixelIndex + 1],
        source[pixelIndex + 2]
      ) / 255;
      const density = Math.min(
        1,
        Math.pow(sourceLuma, 0.78) * sourceAlpha * 1.18
      );
      if (density < 0.012) continue;

      const scaledDots = Math.pow(density, 0.78) * 5;
      let pointCount = Math.floor(scaledDots);
      if (populationDotHash(x, y, 501) < scaledDots - pointCount) {
        pointCount += 1;
      }
      if (pointCount === 0) continue;
      const color = populationHeatColor(density);

      for (let pointIndex = 0; pointIndex < pointCount; pointIndex += 1) {
        const offsetX = populationDotHash(
          x + pointIndex * 0.71,
          y + 11.3,
          701
        ) - 0.5;
        const offsetY = populationDotHash(
          x + 17.9,
          y + pointIndex * 0.53,
          907
        ) - 0.5;
        const px = Math.max(0, Math.min(width - 1, x + offsetX * step));
        const py = Math.max(0, Math.min(height - 1, y + offsetY * step));
        const jitterIndex = (Math.floor(py) * width + Math.floor(px)) * 4;
        if (mask[jitterIndex + 3] < 128) continue;

        const lon =
          bounds.west +
          (px / Math.max(1, width - 1)) * (bounds.east - bounds.west);
        const lat =
          bounds.north -
          (py / Math.max(1, height - 1)) * (bounds.north - bounds.south);

        addFeature({
          type: 'Feature',
          properties: {
            density: Number(density.toFixed(4)),
            brightness: Number((0.32 + density * 0.68).toFixed(3)),
            color,
            size: Number((1.2 + density * 2.8).toFixed(2)),
            overlap: pointCount > 1,
            country: 'China',
            source: service.label,
            sourceLayer: service.title
          },
          geometry: {
            type: 'Point',
            coordinates: [
              Number(lon.toFixed(5)),
              Number(lat.toFixed(5))
            ]
          }
        });
      }
    }
  }

  return {
    type: 'FeatureCollection',
    name: 'China population density points',
    bbox: [bounds.west, bounds.south, bounds.east, bounds.north],
    properties: {
      country: 'China',
      source: service.label,
      sourceLayer: service.title,
      sampleStepPixels: step,
      truncated,
      generatedAt: new Date().toISOString(),
      meaning: 'Point density, brightness, color and size represent population density; points may overlap.'
    },
    features
  };
}

let chinaPopulationGlowTexture = null;

function getChinaPopulationGlowTexture() {
  if (chinaPopulationGlowTexture) return chinaPopulationGlowTexture;

  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, size, size);
  context.fillStyle = '#ffffff';
  context.beginPath();
  context.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2);
  context.fill();

  chinaPopulationGlowTexture = new THREE.CanvasTexture(canvas);
  chinaPopulationGlowTexture.colorSpace = THREE.NoColorSpace;
  chinaPopulationGlowTexture.minFilter = THREE.NearestFilter;
  chinaPopulationGlowTexture.magFilter = THREE.NearestFilter;
  chinaPopulationGlowTexture.generateMipmaps = false;
  return chinaPopulationGlowTexture;
}

function createChinaPopulationMaterial() {
  const material = new THREE.PointsMaterial({
    size: CHINA_POPULATION_BASE_POINT_SIZE,
    map: getChinaPopulationGlowTexture(),
    vertexColors: true,
    transparent: true,
    opacity: populationSettings.opacity,
    alphaTest: 0.01,
    depthWrite: false,
    depthTest: true,
    sizeAttenuation: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMorph = gradientUniforms.uMorph;
    shader.uniforms.uSplit = gradientUniforms.uSplit;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uMorph;
      uniform float uSplit;
      attribute vec3 aFlatPosition;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec3 flatPosition = aFlatPosition;
      transformed = mix(position, flatPosition, uMorph);`
    );
  };
  material.customProgramCacheKey = () => 'china-population-points-v2';
  return material;
}

function collectChinaPopulationBarCells(geoJson) {
  const cells = new Map();

  for (const feature of geoJson?.features || []) {
    const coordinates = feature?.geometry?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length < 2) continue;

    const lon = Number(coordinates[0]);
    const lat = Number(coordinates[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;

    const properties = feature.properties || {};
    const cellLon = Number(properties.cellLon);
    const cellLat = Number(properties.cellLat);
    const key = properties.cellKey || `${lon.toFixed(5)}:${lat.toFixed(5)}`;
    if (cells.has(key)) continue;

    cells.set(key, {
      lon: Number.isFinite(cellLon) ? cellLon : lon,
      lat: Number.isFinite(cellLat) ? cellLat : lat,
      population: Number(
        properties.cellPopulation ?? properties.population ?? 0
      ),
      density: Number(properties.density) || 0
    });
  }

  return [...cells.values()];
}

function updateChinaPopulationBarColors() {
  if (!chinaPopulationBars) return;

  const colorAttribute = chinaPopulationBars.geometry.getAttribute('color');
  const densities = chinaPopulationBars.userData.densities;
  if (!colorAttribute || !Array.isArray(densities)) return;

  const gradientStops = createPopulationGradientColors();
  const color = new THREE.Color();

  for (let index = 0; index < densities.length; index += 1) {
    const density = densities[index];
    samplePopulationColor(gradientStops, density, color);
    const baseShade = 0.5 + density * 0.18;
    const topShade = 0.94 + density * 0.06;

    for (let vertex = 0; vertex < 4; vertex += 1) {
      const offset = index * 8 + vertex;
      colorAttribute.setXYZ(
        offset,
        color.r * baseShade,
        color.g * baseShade,
        color.b * baseShade
      );
    }
    for (let vertex = 4; vertex < 8; vertex += 1) {
      const offset = index * 8 + vertex;
      colorAttribute.setXYZ(
        offset,
        color.r * topShade,
        color.g * topShade,
        color.b * topShade
      );
    }
  }

  colorAttribute.needsUpdate = true;
}

function rebuildChinaPopulationBars() {
  if (chinaPopulationBars) {
    scene.remove(chinaPopulationBars);
    chinaPopulationBars.geometry.dispose();
    chinaPopulationBars.material.dispose();
    chinaPopulationBars = null;
  }

  chinaPopulationBarCellCount = 0;
  if (!chinaPopulationGeoJson) return;

  const cells = collectChinaPopulationBarCells(chinaPopulationGeoJson);
  if (cells.length === 0) return;

  const bars = createChinaPopulationBars({
    cells,
    gradientStops: createPopulationGradientColors(),
    barHeightScale: populationSettings.barHeight,
    maxBars: 20000,
    radius: CHINA_POPULATION_BAR_RADIUS,
    halfWidth: CHINA_POPULATION_BAR_HALF_WIDTH,
    seamLonAtLat,
    morphUniform: gradientUniforms.uMorph,
    splitUniform: gradientUniforms.uSplit,
    opacity: populationSettings.opacity
  });

  scene.add(bars);
  chinaPopulationBars = bars;
  chinaPopulationBarCellCount = bars.userData.barCount || cells.length;
  applyPopulationVisibility();
}
function renderChinaPopulationPoints(geoJson) {
  if (chinaPopulationPoints) {
    scene.remove(chinaPopulationPoints);
    chinaPopulationPoints.geometry.dispose();
    chinaPopulationPoints.material.dispose();
    chinaPopulationPoints = null;
  }

  if (chinaPopulationBars) {
    scene.remove(chinaPopulationBars);
    chinaPopulationBars.geometry.dispose();
    chinaPopulationBars.material.dispose();
    chinaPopulationBars = null;
  }
  chinaPopulationBarCellCount = 0;

  if (!geoJson || geoJson.features.length === 0) return;

  const positions = [];
  const flatPositions = [];
  const colors = [];
  const gradientStops = createPopulationGradientColors();
  const sampleColor = new THREE.Color();

  for (const feature of geoJson.features) {
    const coordinates = feature?.geometry?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length < 2) continue;

    const lon = Number(coordinates[0]);
    const lat = Number(coordinates[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;

    const position = lonLatToVec3(lon, lat, CHINA_POPULATION_POINT_RADIUS);
    positions.push(position.x, position.y, position.z);
    flatPositions.push(
      lonToFlatX(lon, lat),
      latToFlatY(lat),
      0.006
    );

    const density = Number(feature.properties?.density) || 0;
    const brightness =
      Number(feature.properties?.brightness) || (0.32 + density * 0.68);
    samplePopulationColor(gradientStops, density, sampleColor);
    sampleColor.multiplyScalar(brightness);
    colors.push(sampleColor.r, sampleColor.g, sampleColor.b);
  }

  if (positions.length === 0) return;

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
    'color',
    new THREE.Float32BufferAttribute(colors, 3)
  );

  const points = new THREE.Points(geometry, createChinaPopulationMaterial());
  points.renderOrder = 5;
  points.frustumCulled = false;
  points.visible = false;
  scene.add(points);
  chinaPopulationPoints = points;
  updateChinaPopulationStyle();
  if (populationSettings.displayStyle === 'bars') {
    rebuildChinaPopulationBars();
  }
  applyPopulationVisibility();
}

async function loadBuiltInChinaPopulation() {
  let data = window.__PRELOADED_CHINA_POPULATION__ || null;

  if (!data) {
    try {
      const populationDataUrl = window.location.protocol === 'file:'
        ? './china-population-data.js'
        : './china-population-data.js?v=20261021-002';
      const module = await import(populationDataUrl);
      data = module.default;
    } catch (error) {
      console.warn('内置中国人口点阵加载失败', error);
      updateChinaPopulationStatus('中国人口 GeoJSON：内置离线数据加载失败');
      return;
    }
  }

  if (
    !data ||
    data.type !== 'FeatureCollection' ||
    !Array.isArray(data.features) ||
    data.features.length === 0
  ) {
    updateChinaPopulationStatus('中国人口 GeoJSON：内置离线数据无效');
    return;
  }

  chinaPopulationGeoJson = data;
  chinaPopulationSourceLabel = data.properties?.source || '内置离线点阵';
  renderChinaPopulationPoints(data);
  populationChinaDownloadButton.disabled = false;
  populationChinaGenerateButton.textContent = '在线更新中国 GeoJSON';
  applyPopulationVisibility();
  syncPopulationPanel();
  updatePopulationStatus();
  updateChinaPopulationStatus();
  savePopulationSettings();
  setSceneStatus(
    `中国人口点阵已加载 · ${data.features.length.toLocaleString()} 个点`
  );
}

async function generateChinaPopulationGeoJson() {
  if (chinaPopulationGenerating) return;

  chinaPopulationGenerating = true;
  populationChinaGenerateButton.disabled = true;
  populationChinaDownloadButton.disabled = true;
  updateChinaPopulationStatus('中国人口 GeoJSON：正在准备数据源…');
  setSceneStatus('正在准备中国人口 GeoJSON…');

  try {
    const service = await ensurePopulationService();
    const { data: geoJson } = await ensureCountryGeoJson();
    const raster = await fetchChinaPopulationRaster(
      service,
      (done, total) => {
        updateChinaPopulationStatus(
          `中国人口 GeoJSON：正在加载栅格 ${done}/${total}…`
        );
      }
    );

    updateChinaPopulationStatus('中国人口 GeoJSON：正在裁剪中国边界并转换为点…');
    const maskCanvas = createChinaPopulationMask(
      raster.canvas.width,
      raster.canvas.height,
      raster.bounds,
      geoJson
    );
    const result = buildChinaPopulationGeoJson(
      raster.canvas,
      maskCanvas,
      raster.bounds,
      service
    );

    if (result.features.length === 0) {
      throw new Error('中国范围内没有采样到有效人口点');
    }

    chinaPopulationGeoJson = result;
    chinaPopulationSourceLabel = service.label;
    renderChinaPopulationPoints(result);
    populationChinaDownloadButton.disabled = false;
    populationChinaGenerateButton.textContent = '重新生成中国 GeoJSON';
    applyPopulationVisibility();
    syncPopulationPanel();
    updatePopulationStatus();
    updateChinaPopulationStatus();
    savePopulationSettings();
    setSceneStatus(
      `中国人口 GeoJSON 已生成 · ${result.features.length.toLocaleString()} 个点`
    );
  } catch (error) {
    console.error(error);
    updateChinaPopulationStatus(
      `中国人口 GeoJSON：生成失败 · ${error.message || String(error)}`
    );
    setSceneStatus('中国人口 GeoJSON 生成失败');
  } finally {
    chinaPopulationGenerating = false;
    populationChinaGenerateButton.disabled = false;
    populationChinaDownloadButton.disabled = !chinaPopulationGeoJson;
  }
}

function downloadChinaPopulationGeoJson() {
  if (!chinaPopulationGeoJson) return;

  const blob = new Blob(
    [JSON.stringify(chinaPopulationGeoJson)],
    { type: 'application/geo+json;charset=utf-8' }
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `china-population-points-${Date.now()}.geojson`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  updateChinaPopulationStatus(
    `中国人口 GeoJSON：已导出 ${chinaPopulationGeoJson.features.length.toLocaleString()} 个点`
  );
}

function readSavedCountrySettings() {
  const settings = { ...DEFAULT_COUNTRY_SETTINGS };

  try {
    const saved = JSON.parse(localStorage.getItem(COUNTRY_STORAGE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return settings;

    ['worldVisible', 'chinaVisible', 'southChinaSeaVisible', 'provincesVisible', 'labelsVisible'].forEach((key) => {
      if (typeof saved[key] === 'boolean') settings[key] = saved[key];
    });

    ['worldOpacity', 'chinaOpacity', 'southChinaSeaOpacity', 'provinceOpacity', 'labelOpacity'].forEach((key) => {
      const value = Number(saved[key]);
      if (Number.isFinite(value)) settings[key] = clampLightValue(value, 0, 1);
    });

    const labelSize = Number(saved.labelSize);
    if (Number.isFinite(labelSize)) {
      settings.labelSize = Math.round(clampLightValue(labelSize, 2, 22));
    }

    ['worldColor', 'chinaColor', 'southChinaSeaColor', 'provinceColor', 'labelColor'].forEach((key) => {
      if (typeof saved[key] === 'string' && /^#[0-9a-f]{6}$/i.test(saved[key])) {
        settings[key] = saved[key].toLowerCase();
      }
    });
  } catch {
    // Ignore unavailable or malformed local storage.
  }

  return settings;
}

function saveCountrySettings() {
  try {
    localStorage.setItem(COUNTRY_STORAGE_KEY, JSON.stringify(countrySettings));
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

function updateWorldPopulationDensityPointsStatus() {
  if (!worldPopulationPointsStatus) return;
  const count = worldPopulationDensityPoints?.userData?.pointCount ?? 0;
  if (!count) {
    worldPopulationPointsStatus.textContent = '人口密度撒点：尚未生成点位';
    return;
  }
  if (layerMasterStates.worldCities === false) {
    worldPopulationPointsStatus.textContent =
      `人口密度撒点：已生成 ${count.toLocaleString()} 点 · 世界城市总开关已关闭`;
    return;
  }
  if (!worldCityPopulationSettings.heatmapPointsVisible) {
    worldPopulationPointsStatus.textContent =
      `人口密度撒点：已生成 ${count.toLocaleString()} 点 · 当前已关闭`;
    return;
  }
  worldPopulationPointsStatus.textContent =
    `人口密度撒点：已显示 ${count.toLocaleString()} 点 · ` +
    `大小 ${worldCityPopulationSettings.heatmapPointSize.toFixed(2)}`;
}

function updateWorldPopulationHeatmapStatus(message = '') {
  if (!worldPopulationHeatmapStatus) return;
  if (message) {
    worldPopulationHeatmapStatus.textContent = message;
    return;
  }
  if (worldPopulationHeatmapLoading) {
    worldPopulationHeatmapStatus.textContent = '全球人口热力：正在加载本地人口纹理…';
    return;
  }
  if (worldPopulationHeatmapLoaded) {
    const source = worldPopulationHeatmapTexture?.userData?.source || '全球人口栅格';
    const pointCount =
      worldPopulationDensityPoints?.userData?.pointCount ?? 0;
    worldPopulationHeatmapStatus.textContent =
      `全球人口热力：${source} · ${GLOBAL_POPULATION_HEATMAP_SIZE}×${GLOBAL_POPULATION_HEATMAP_SIZE / 2}` +
      ` · 密度撒点 ${pointCount.toLocaleString()} 点`;
    return;
  }
  if (worldPopulationHeatmapLoadFailed) {
    worldPopulationHeatmapStatus.textContent =
      '全球人口热力：本地人口纹理加载失败，当前显示世界城市集聚区热力回退';
    return;
  }
  worldPopulationHeatmapStatus.textContent =
    '全球人口热力：已显示城市集聚区回退，打开世界城市面板后加载本地人口纹理';
}

async function fetchGlobalPopulationRaster(service, onProgress) {
  const range = getPopulationTileRange(
    { west: -180, east: 180, north: 90, south: -90 },
    GLOBAL_POPULATION_HEATMAP_ZOOM
  );
  const columns = range.x1 - range.x0 + 1;
  const rows = range.y1 - range.y0 + 1;
  const width = GLOBAL_POPULATION_HEATMAP_SIZE;
  const height = Math.max(1, Math.round(width * rows / columns));
  const tileWidth = width / columns;
  const tileHeight = height / rows;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  context.clearRect(0, 0, width, height);
  context.imageSmoothingEnabled = true;

  const jobs = [];
  for (let y = range.y0; y <= range.y1; y += 1) {
    for (let x = range.x0; x <= range.x1; x += 1) {
      jobs.push({ x, y });
    }
  }

  const total = jobs.length;
  let completed = 0;
  let loaded = 0;
  const worker = async () => {
    while (jobs.length > 0) {
      const job = jobs.pop();
      try {
        const bitmap = await fetchPopulationTileBitmap(service, {
          z: range.zoom,
          x: job.x,
          y: job.y
        });
        try {
          context.drawImage(
            bitmap,
            (job.x - range.x0) * tileWidth,
            (job.y - range.y0) * tileHeight,
            tileWidth,
            tileHeight
          );
          loaded += 1;
        } finally {
          bitmap.close?.();
        }
      } catch (error) {
        console.warn('全球人口热力瓦片加载失败', job, error);
      } finally {
        completed += 1;
        onProgress?.(completed, total, loaded);
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(4, total) }, () => worker())
  );

  if (loaded === 0) {
    throw new Error('全球人口热力瓦片全部加载失败');
  }
  return { canvas, loaded, total, service };
}

const LOCAL_GLOBAL_POPULATION_TEXTURE_URL =
  './data/world_population_heatmap_4096.png?v=20261022-landscan-4096-1';

function replaceWorldPopulationDensityPoints(texture) {
  const previous = worldPopulationDensityPoints;
  worldPopulationDensityPoints = createWorldPopulationDensityPoints({
    globeLonOffset: GLOBE_LON_OFFSET,
    seamLon: FLAT_SEAM_LON,
    morphUniform: gradientUniforms.uMorph,
    splitUniform: gradientUniforms.uSplit,
    texture,
    gradientTexture: worldHeatmapLut.texture,
    pointSize: worldCityPopulationSettings.heatmapPointSize,
    opacity: worldCityPopulationSettings.heatmapPointOpacity,
    glow: worldCityPopulationSettings.heatmapPointGlow,
    pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    bloomLayer: WORLD_POPULATION_POINTS_BLOOM_LAYER
  });
  countryOverlay.add(worldPopulationDensityPoints);
  if (previous) {
    countryOverlay.remove(previous);
    previous.geometry.dispose();
    previous.material.dispose();
  }
  applyWorldCityPopulationSettings();
}

async function loadGlobalPopulationHeatmap({ force = false } = {}) {
  if (!worldPopulationHeatmap) return null;
  if (worldPopulationHeatmapLoaded && !force) return worldPopulationHeatmapTexture;
  if (worldPopulationHeatmapLoading && worldPopulationHeatmapLoadPromise) {
    return worldPopulationHeatmapLoadPromise;
  }

  if (force) {
    worldPopulationHeatmapLoaded = false;
    worldPopulationHeatmapLoadFailed = false;
  }
  worldPopulationHeatmapLoading = true;
  updateWorldPopulationHeatmapStatus('全球人口热力：正在加载本地人口纹理…');

  worldPopulationHeatmapLoadPromise = new Promise((resolve) => {
    new THREE.TextureLoader().load(
      LOCAL_GLOBAL_POPULATION_TEXTURE_URL,
      (texture) => {
        texture.colorSpace = THREE.NoColorSpace;
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.generateMipmaps = true;
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
        texture.userData.source =
          'LandScan Global 2023 · 本地 4096×2048 人口纹理';
        texture.needsUpdate = true;

        worldPopulationHeatmapTexture = texture;
        worldPopulationHeatmap.setTexture(texture);
        replaceWorldPopulationDensityPoints(texture);
        worldPopulationHeatmapLoaded = true;
        worldPopulationHeatmapLoadFailed = false;
        applyWorldCityPopulationSettings();
        updateWorldPopulationHeatmapStatus();
        resolve(texture);
      },
      undefined,
      (error) => {
        console.warn('本地全球人口纹理加载失败', error);
        worldPopulationHeatmapLoadFailed = true;
        resolve(null);
      }
    );
  }).finally(() => {
    worldPopulationHeatmapLoading = false;
    worldPopulationHeatmapLoadPromise = null;
    updateWorldPopulationHeatmapStatus();
  });

  return worldPopulationHeatmapLoadPromise;
}

function readSavedCloudSettings() {
  const settings = { ...DEFAULT_CLOUD_SETTINGS };
  try {
    const saved = JSON.parse(localStorage.getItem(CLOUD_STORAGE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return settings;
    settings.visible = saved.visible !== false;
    [
      ['opacity', 0, 1],
      ['coverage', 0, 0.8],
      ['windSpeed', 0, 5],
      ['windDirection', 0, 360],
      ['evolutionSpeed', 0, 3],
      ['scale', 0, 1],
      ['softness', 0.02, 1],
      ['height', 0, 0.006],
      ['lightStrength', 0, 1],
      ['noiseScale', 2, 80],
      ['noiseInfluence', 0, 0.5],
      ['noiseSpeed', 0, 10],
      ['flatEdgeFadeWidth', 0.01, 0.3]
    ].forEach(([key, min, max]) => {
      const value = Number(saved[key]);
      if (Number.isFinite(value)) {
        settings[key] = clampLightValue(value, min, max);
      }
    });
    const noiseScaleVersion = Number(saved.noiseScaleVersion) || 0;
    if (noiseScaleVersion < 1) {
      settings.scale = DEFAULT_CLOUD_SETTINGS.scale;
    }
    const cloudMovementVersion = Number(saved.cloudMovementVersion) || 0;
    if (cloudMovementVersion < 1) {
      settings.windDirection = DEFAULT_CLOUD_SETTINGS.windDirection;
    }
    const cloudCoverageRangeVersion =
      Number(saved.cloudCoverageRangeVersion) || 0;
    if (cloudCoverageRangeVersion < 1) {
      settings.coverage = clampLightValue(settings.coverage, 0, 0.8);
      settings.scale = DEFAULT_CLOUD_SETTINGS.scale;
    }
    ['dayColor', 'nightColor', 'terminatorColor'].forEach((key) => {
      if (typeof saved[key] === 'string' && /^#[0-9a-f]{6}$/i.test(saved[key])) {
        settings[key] = saved[key].toLowerCase();
      }
    });
  } catch {
    // Ignore unavailable or malformed local storage.
  }
  return settings;
}

function sanitizeCommunicationSatelliteSettings(value) {
  const settings = { ...DEFAULT_COMMUNICATION_SATELLITE_SETTINGS };
  if (!value || typeof value !== 'object') return settings;
  settings.visible = value.visible !== false;
  settings.showGroundLinks = value.showGroundLinks !== false;
  settings.showStationTriangle = value.showStationTriangle !== false;
  settings.showStationPillar = value.showStationPillar !== false;
  settings.showInterSatelliteLinks =
    value.showInterSatelliteLinks !== false;
  settings.showOrbitPlanes = value.showOrbitPlanes !== false;
  settings.showStationSprite = value.showStationSprite !== false;
  settings.uniformOrbitHeight = value.uniformOrbitHeight !== false;
  [
    ['opacity', 0, 1],
    ['lineOpacity', 0, 1],
    ['pointSize', 0.5, 10],
    ['stationMarkerSize', 0.02, 0.6],
    ['stationGlowGain', 0.2, 4],
  ['stationAlphaBoost', 0.1, 2],
  ['stationTriangleOpacity', 0, 0.8],
  ['stationPillarHeight', 0.005, 0.3],
  ['stationPillarWidth', 0.002, 0.05],
  ['stationPillarOpacity', 0, 1],
  ['stationPillarSoftness', 0, 3.5],
  ['stationGradientPos', 0.05, 0.95],
  ['pillarGradientPos', 0.05, 0.95],
  ['stationAnimSpeed', 0.2, 3],
    ['minElevation', 0, 60],
    ['maxGroundLinks', 1, 6],
    ['interLinkRange', 300, 6000],
    ['interLinkCurve', 0, 3],
    ['timeScale', 0, 300],
    ['orbitPlaneOpacity', 0, 1]
  ].forEach(([key, min, max]) => {
    const number = Number(value[key]);
    if (Number.isFinite(number)) {
      settings[key] = clampLightValue(number, min, max);
    }
  });
  [
    ['satelliteColor', settings.satelliteColor],
    ['stationColor', settings.stationColor],
    ['lineColor', settings.lineColor]
  ].forEach(([key, fallback]) => {
    settings[key] =
      typeof value[key] === 'string' && /^#[0-9a-f]{6}$/i.test(value[key])
        ? value[key].toLowerCase()
        : fallback;
  });
  settings.groundLineColor =
    typeof value.groundLineColor === 'string' && /^#[0-9a-f]{6}$/i.test(value.groundLineColor)
      ? value.groundLineColor.toLowerCase()
      : settings.lineColor;
  // 轨道面颜色是后加的参数：旧配置里没有时跟随卫星颜色，避免视觉突变
  settings.orbitColor =
    typeof value.orbitColor === 'string' && /^#[0-9a-f]{6}$/i.test(value.orbitColor)
      ? value.orbitColor.toLowerCase()
      : settings.satelliteColor;
  // 渐变映射颜色：留空 = 关闭渐变（跟随 stationColor）
  ['stationGradientLow', 'stationGradientHigh', 'pillarGradientLow', 'pillarGradientHigh']
    .forEach((key) => {
      settings[key] =
        typeof value[key] === 'string' && /^#[0-9a-f]{6}$/i.test(value[key])
          ? value[key].toLowerCase()
          : '';
    });
  return settings;
}

function readSavedCommunicationSatelliteSettings() {
  try {
    return sanitizeCommunicationSatelliteSettings(
      JSON.parse(
        localStorage.getItem(COMMUNICATION_SATELLITE_STORAGE_KEY) || 'null'
      )
    );
  } catch {
    return { ...DEFAULT_COMMUNICATION_SATELLITE_SETTINGS };
  }
}

function saveCommunicationSatelliteSettings() {
  try {
    localStorage.setItem(
      COMMUNICATION_SATELLITE_STORAGE_KEY,
      JSON.stringify(communicationSatelliteSettings)
    );
  } catch {
    // Ignore unavailable local storage.
  }
}

function syncCommunicationSatellitePanel() {
  if (!satelliteVisibleInput) return;
  satelliteVisibleInput.checked = communicationSatelliteSettings.visible;
  satelliteOrbitPlanesInput.checked =
    communicationSatelliteSettings.showOrbitPlanes;
  satelliteOrbitOpacityInput.value =
    String(communicationSatelliteSettings.orbitPlaneOpacity);
  satelliteOrbitOpacityValue.textContent =
    `${Math.round(communicationSatelliteSettings.orbitPlaneOpacity * 100)}%`;
  satelliteGroundLinksInput.checked =
    communicationSatelliteSettings.showGroundLinks;
  satelliteInterLinksInput.checked =
    communicationSatelliteSettings.showInterSatelliteLinks;
  satelliteStationSpriteInput.checked =
    communicationSatelliteSettings.showStationSprite;
  satelliteUniformHeightInput.checked =
    communicationSatelliteSettings.uniformOrbitHeight;
  satelliteOpacityInput.value = String(communicationSatelliteSettings.opacity);
  satelliteOpacityValue.textContent =
    `${Math.round(communicationSatelliteSettings.opacity * 100)}%`;
  satelliteLineOpacityInput.value =
    String(communicationSatelliteSettings.lineOpacity);
  satelliteLineOpacityValue.textContent =
    `${Math.round(communicationSatelliteSettings.lineOpacity * 100)}%`;
  satellitePointSizeInput.value =
    String(communicationSatelliteSettings.pointSize);
  satellitePointSizeValue.textContent =
    communicationSatelliteSettings.pointSize.toFixed(2);
  satelliteStationSizeInput.value =
    String(communicationSatelliteSettings.stationMarkerSize);
  satelliteStationSizeValue.textContent =
    communicationSatelliteSettings.stationMarkerSize.toFixed(2);
  satelliteStationGlowInput.value =
    String(communicationSatelliteSettings.stationGlowGain);
  satelliteStationGlowValue.textContent =
    communicationSatelliteSettings.stationGlowGain.toFixed(2);
  satelliteStationAlphaBoostInput.value =
    String(communicationSatelliteSettings.stationAlphaBoost);
  satelliteStationAlphaBoostValue.textContent =
    communicationSatelliteSettings.stationAlphaBoost.toFixed(2);
  satelliteStationSpeedInput.value =
    String(communicationSatelliteSettings.stationAnimSpeed);
  satelliteStationSpeedValue.textContent =
    `${communicationSatelliteSettings.stationAnimSpeed.toFixed(2)}×`;
  satelliteMinElevationInput.value =
    String(communicationSatelliteSettings.minElevation);
  satelliteMinElevationValue.textContent =
    `${Math.round(communicationSatelliteSettings.minElevation)}°`;
  satelliteMaxGroundLinksInput.value =
    String(communicationSatelliteSettings.maxGroundLinks);
  satelliteMaxGroundLinksValue.textContent =
    `${Math.round(communicationSatelliteSettings.maxGroundLinks)}`;
  satelliteLinkRangeInput.value =
    String(communicationSatelliteSettings.interLinkRange);
  satelliteLinkRangeValue.textContent =
    `${Math.round(communicationSatelliteSettings.interLinkRange)} km`;
  satelliteLinkCurveInput.value =
    String(communicationSatelliteSettings.interLinkCurve);
  satelliteLinkCurveValue.textContent =
    `${Number(communicationSatelliteSettings.interLinkCurve).toFixed(2)}×`;
  satelliteTimeScaleInput.value =
    String(communicationSatelliteSettings.timeScale);
  satelliteTimeScaleValue.textContent =
    `${communicationSatelliteSettings.timeScale.toFixed(1)}×`;
  satelliteStationTriangleInput.checked =
    communicationSatelliteSettings.showStationTriangle;
  satelliteTriangleOpacityInput.value =
    String(communicationSatelliteSettings.stationTriangleOpacity);
  satelliteTriangleOpacityValue.textContent =
    `${Math.round(communicationSatelliteSettings.stationTriangleOpacity * 100)}%`;
  satelliteStationPillarInput.checked =
    communicationSatelliteSettings.showStationPillar;
  satellitePillarHeightInput.value =
    String(communicationSatelliteSettings.stationPillarHeight);
  satellitePillarHeightValue.textContent =
    Number(communicationSatelliteSettings.stationPillarHeight).toFixed(3);
  satellitePillarWidthInput.value =
    String(communicationSatelliteSettings.stationPillarWidth);
  satellitePillarWidthValue.textContent =
    Number(communicationSatelliteSettings.stationPillarWidth).toFixed(3);
  satellitePillarOpacityInput.value =
    String(communicationSatelliteSettings.stationPillarOpacity);
  satellitePillarOpacityValue.textContent =
    `${Math.round(communicationSatelliteSettings.stationPillarOpacity * 100)}%`;
  satellitePillarSoftnessInput.value =
    String(communicationSatelliteSettings.stationPillarSoftness);
  satellitePillarSoftnessValue.textContent =
    Number(communicationSatelliteSettings.stationPillarSoftness).toFixed(2);
  satelliteColorInput.value = communicationSatelliteSettings.satelliteColor;
  satelliteOrbitColorInput.value = communicationSatelliteSettings.orbitColor;
  satelliteStationColorInput.value =
    communicationSatelliteSettings.stationColor;
  satelliteLineColorInput.value = communicationSatelliteSettings.lineColor;
  satelliteGroundLineColorInput.value =
    communicationSatelliteSettings.groundLineColor;
  const gradientFallback = communicationSatelliteSettings.stationColor;
  satelliteStationGradLowInput.value =
    communicationSatelliteSettings.stationGradientLow || gradientFallback;
  satelliteStationGradHighInput.value =
    communicationSatelliteSettings.stationGradientHigh || gradientFallback;
  satellitePillarGradLowInput.value =
    communicationSatelliteSettings.pillarGradientLow || gradientFallback;
  satellitePillarGradHighInput.value =
    communicationSatelliteSettings.pillarGradientHigh || gradientFallback;
  satelliteStationGradPosInput.value =
    String(communicationSatelliteSettings.stationGradientPos);
  satelliteStationGradPosValue.textContent =
    Number(communicationSatelliteSettings.stationGradientPos).toFixed(2);
  satellitePillarGradPosInput.value =
    String(communicationSatelliteSettings.pillarGradientPos);
  satellitePillarGradPosValue.textContent =
    Number(communicationSatelliteSettings.pillarGradientPos).toFixed(2);
}

function updateCommunicationSatelliteStatus() {
  if (!satelliteStatus) return;
  if (!communicationSatelliteLayer) {
    satelliteStatus.textContent = '千帆卫星：准备中…';
    return;
  }
  const status = communicationSatelliteLayer.getStatus();
  satelliteStatus.textContent =
    `千帆星座（真实 TLE）· ${status.totalSatellites} 颗（主网 ${status.mainSatellites} 颗 / ${status.planes} 面` +
    `${status.trialSatellites > 0 ? `，试验星 ${status.trialSatellites} 颗` : ''}）· ` +
    `通信中 ${status.activeSatellites} 颗 · ` +
    `${status.groundLinks} 条地面链路 · ` +
    `${status.interSatelliteLinks} 条星间链路 · ` +
    `数据 ${String(status.epoch).slice(0, 10)}`;
}

function applyCommunicationSatelliteSettings() {
  if (!communicationSatelliteLayer) return;
  communicationSatelliteSettings =
    sanitizeCommunicationSatelliteSettings(communicationSatelliteSettings);
  communicationSatelliteLayer.applySettings(communicationSatelliteSettings);
  communicationSatelliteLayer.group.visible =
    layerMasterStates.satellites !== false &&
    communicationSatelliteSettings.visible;
  syncOrbitSatelliteVisibility();
  syncCommunicationSatellitePanel();
  updateCommunicationSatelliteStatus();
}

function saveCloudSettings() {
  try {
    localStorage.setItem(
      CLOUD_STORAGE_KEY,
      JSON.stringify({
        noiseScaleVersion: 1,
        cloudMovementVersion: 1,
        cloudCoverageRangeVersion: 2,
        ...cloudSettings
      })
    );
  } catch {
    // Ignore unavailable or malformed local storage.
  }
}

function applyCloudSettings() {
  if (!cloudLayer) return;
  cloudLayer.applySettings(cloudSettings);
}

function syncCloudPanel() {
  if (!cloudVisibleInput) return;
  cloudVisibleInput.checked = cloudSettings.visible;
  cloudShowClumpIdsInput.checked = cloudClumpIdsVisible;
  cloudOpacityInput.value = String(cloudSettings.opacity);
  cloudOpacityValue.textContent = `${Math.round(cloudSettings.opacity * 100)}%`;
  cloudCoverageInput.value = String(cloudSettings.coverage);
  cloudCoverageValue.textContent = `${Math.round(cloudSettings.coverage * 100)}%`;
  cloudSpeedInput.value = String(cloudSettings.windSpeed);
  cloudSpeedValue.textContent = `${cloudSettings.windSpeed.toFixed(2)}×`;
  cloudDirectionInput.value = String(cloudSettings.windDirection);
  cloudDirectionValue.textContent = `${Math.round(cloudSettings.windDirection)}°`;
  cloudEvolutionInput.value = String(cloudSettings.evolutionSpeed);
  cloudEvolutionValue.textContent = `${cloudSettings.evolutionSpeed.toFixed(2)}×`;
  const cloudScalePercent = Math.round(cloudSettings.scale * 100);
  cloudScaleInput.value = String(cloudScalePercent);
  cloudScaleValue.textContent = `${cloudScalePercent}%`;
  cloudSoftnessInput.value = String(cloudSettings.softness);
  cloudSoftnessValue.textContent = `${Math.round(cloudSettings.softness * 100)}%`;
  cloudHeightInput.value = String(cloudSettings.height);
  cloudHeightValue.textContent = cloudSettings.height.toFixed(4);
  cloudLightStrengthInput.value = String(cloudSettings.lightStrength);
  cloudLightStrengthValue.textContent =
    `${Math.round(cloudSettings.lightStrength * 100)}%`;
  cloudNoiseScaleInput.value = String(cloudSettings.noiseScale);
  cloudNoiseScaleValue.textContent = cloudSettings.noiseScale.toFixed(0);
  cloudNoiseInfluenceInput.value = String(cloudSettings.noiseInfluence);
  cloudNoiseInfluenceValue.textContent =
    `${Math.round(cloudSettings.noiseInfluence * 100)}%`;
  cloudNoiseSpeedInput.value = String(cloudSettings.noiseSpeed);
  cloudNoiseSpeedValue.textContent =
    `${cloudSettings.noiseSpeed.toFixed(2)}×`;
  cloudFlatEdgeInput.value = String(cloudSettings.flatEdgeFadeWidth);
  cloudFlatEdgeValue.textContent =
    `${Math.round(cloudSettings.flatEdgeFadeWidth * 100)}%`;
  cloudDayColorInput.value = cloudSettings.dayColor;
  cloudNightColorInput.value = cloudSettings.nightColor;
  cloudTerminatorColorInput.value = cloudSettings.terminatorColor;
}

function updateCloudStatus(message = '') {
  if (!cloudStatus) return;
  if (message) {
    cloudStatus.textContent = message;
    return;
  }
  cloudStatus.textContent = cloudLayer?.isLoaded()
    ? '动态云层：云图与图像流场已加载'
    : '动态云层：本地纹理准备加载…';
}

function readSavedWorldCityPopulationSettings() {
  const settings = { ...DEFAULT_WORLD_CITY_POPULATION_SETTINGS };
  try {
    const saved = JSON.parse(
      localStorage.getItem(WORLD_CITY_POPULATION_STORAGE_KEY) || 'null'
    );
    if (!saved || typeof saved !== 'object') return settings;
    const pointStyleVersion = Number(saved.pointStyleVersion) || 0;
    settings.visible =
      Number(saved.version) < WORLD_CITY_POPULATION_STORAGE_VERSION
        ? true
        : saved.visible !== false;
    settings.heatmapVisible = saved.heatmapVisible !== false;
    settings.heatmapPointsVisible =
      pointStyleVersion < WORLD_POPULATION_POINTS_STYLE_VERSION
        ? true
        : saved.heatmapPointsVisible !== false;
    settings.markersVisible = saved.markersVisible !== false;
    [
      ['opacity', 0, 1],
      ['heightScale', 0.2, 3],
      ['barRadius', 0.001, 0.008],
      ['heatmapOpacity', 0, 1],
      ['heatmapIntensity', 0.2, 3],
      ['heatmapGlow', 0, 3],
      ['heatmapPointSize', 0, 4],
      ['heatmapPointOpacity', 0, 1],
      ['heatmapPointGlow', 0, 3],
      ['markerSize', 0.5, 8],
      ['markerOpacity', 0, 1]
    ].forEach(([key, min, max]) => {
      const value = Number(saved[key]);
      if (Number.isFinite(value)) {
        settings[key] = clampLightValue(value, min, max);
      }
    });
    settings.heatmapGradientStops = sanitizeGradientStops(
      saved.heatmapGradientStops,
      DEFAULT_WORLD_HEATMAP_STOPS
    );
    if (pointStyleVersion < WORLD_POPULATION_POINTS_STYLE_VERSION) {
      worldCityPointStyleMigrated = true;
      settings.heatmapPointSize =
        DEFAULT_WORLD_CITY_POPULATION_SETTINGS.heatmapPointSize;
      settings.heatmapPointOpacity =
        DEFAULT_WORLD_CITY_POPULATION_SETTINGS.heatmapPointOpacity;
      settings.heatmapPointGlow =
        DEFAULT_WORLD_CITY_POPULATION_SETTINGS.heatmapPointGlow;
    }
    settings.heatmapOpacityStops = sanitizeWorldHeatmapAlphaStops(
      saved.heatmapOpacityStops,
      DEFAULT_WORLD_HEATMAP_ALPHA_STOPS
    );
    ['lowColor', 'highColor', 'markerColor'].forEach((key) => {
      if (typeof saved[key] === 'string' && /^#[0-9a-f]{6}$/i.test(saved[key])) {
        settings[key] = saved[key].toLowerCase();
      }
    });
  } catch {
    // Ignore unavailable or malformed local storage.
  }
  return settings;
}

function saveWorldCityPopulationSettings() {
  worldCityPopulationSettings.heatmapGradientStops =
    cloneGradientStops(worldHeatmapStops);
  worldCityPopulationSettings.heatmapOpacityStops =
    cloneWorldHeatmapAlphaStops(worldHeatmapAlphaStops);
  try {
    localStorage.setItem(
      WORLD_CITY_POPULATION_STORAGE_KEY,
      JSON.stringify({
        version: WORLD_CITY_POPULATION_STORAGE_VERSION,
        pointStyleVersion: WORLD_POPULATION_POINTS_STYLE_VERSION,
        ...worldCityPopulationSettings
      })
    );
  } catch {
    // Ignore unavailable or malformed local storage.
  }
}

function startWorldHeatmapReveal(now = performance.now()) {
  const uniforms = worldPopulationHeatmap?.userData?.uniforms;
  if (!uniforms?.uReveal) return;
  uniforms.uReveal.value = 0;
  worldHeatmapRevealAnimation = {
    start: now,
    duration: WORLD_HEATMAP_REVEAL_DURATION_MS
  };
}

function updateWorldHeatmapReveal(now) {
  if (!worldHeatmapRevealAnimation) return;
  const uniforms = worldPopulationHeatmap?.userData?.uniforms;
  if (!uniforms?.uReveal) {
    worldHeatmapRevealAnimation = null;
    return;
  }
  const t = Math.min(
    1,
    (now - worldHeatmapRevealAnimation.start) /
      worldHeatmapRevealAnimation.duration
  );
  uniforms.uReveal.value = t;
  if (t >= 1) {
    uniforms.uReveal.value = 1;
    worldHeatmapRevealAnimation = null;
  }
}

function applyWorldCityPopulationSettings() {
  if (!worldCityPopulationBars && !worldPopulationHeatmap) return;
  const masterVisible = layerMasterStates.worldCities !== false;
  const barsVisible =
    masterVisible && worldCityPopulationSettings.visible;
  if (worldCityPopulationBars) {
    worldCityPopulationBars.visible = barsVisible;
    if (barsVisible) {
      const uniforms = worldCityPopulationBars.userData.uniforms;
      uniforms.uOpacity.value = worldCityPopulationSettings.opacity;
      uniforms.uHeightScale.value = worldCityPopulationSettings.heightScale;
      uniforms.uBarRadius.value = worldCityPopulationSettings.barRadius;
      uniforms.uGlow.value = worldCityPopulationSettings.glow;
      uniforms.uLowColor.value.set(worldCityPopulationSettings.lowColor);
      uniforms.uHighColor.value.set(worldCityPopulationSettings.highColor);
    }
  }

  if (worldPopulationDensityPoints) {
    if (worldPopulationDensityPoints.parent !== countryOverlay) {
      countryOverlay.add(worldPopulationDensityPoints);
    }
    worldPopulationDensityPoints.visible =
      masterVisible && worldCityPopulationSettings.heatmapPointsVisible;
    if (worldPopulationDensityPoints.visible) {
      const uniforms = worldPopulationDensityPoints.userData.uniforms;
      uniforms.uPointSize.value =
        worldCityPopulationSettings.heatmapPointSize;
      uniforms.uOpacity.value =
        worldCityPopulationSettings.heatmapPointOpacity;
      uniforms.uGlow.value = worldCityPopulationSettings.heatmapPointGlow;
    }
  }

  if (worldCityHotspots) {
    if (worldCityHotspots.parent !== countryOverlay) {
      countryOverlay.add(worldCityHotspots);
    }
    worldCityHotspots.visible =
      masterVisible && worldCityPopulationSettings.markersVisible &&
      worldCityPopulationSettings.markerSize > 0 &&
      worldCityPopulationSettings.markerOpacity > 0;
    const uniforms = worldCityHotspots.userData.uniforms;
    uniforms.uColor.value.set(worldCityPopulationSettings.markerColor);
    uniforms.uSize.value = worldCityPopulationSettings.markerSize;
    uniforms.uOpacity.value = worldCityPopulationSettings.markerOpacity;
  }
  updateWorldPopulationDensityPointsStatus();

  const heatmapVisible =
    masterVisible && worldCityPopulationSettings.heatmapVisible;
  if (worldPopulationHeatmap) {
    const wasHeatmapVisible = worldPopulationHeatmap.visible;
    worldPopulationHeatmap.visible = heatmapVisible;
    const uniforms = worldPopulationHeatmap.userData.uniforms;
    if (heatmapVisible) {
      uniforms.uOpacity.value = worldCityPopulationSettings.heatmapOpacity;
      uniforms.uIntensity.value = worldCityPopulationSettings.heatmapIntensity;
      uniforms.uGlow.value = worldCityPopulationSettings.heatmapGlow;
      if (!wasHeatmapVisible) startWorldHeatmapReveal();
    } else {
      worldHeatmapRevealAnimation = null;
      uniforms.uReveal.value = 0;
    }
  }
}

function syncWorldCityPopulationPanel() {
  worldPopulationHeatmapVisibleInput.checked =
    worldCityPopulationSettings.heatmapVisible;
  worldPopulationHeatmapOpacityInput.value = String(
    worldCityPopulationSettings.heatmapOpacity
  );
  worldPopulationHeatmapOpacityValue.textContent =
    `${Math.round(worldCityPopulationSettings.heatmapOpacity * 100)}%`;
  worldPopulationHeatmapIntensityInput.value = String(
    worldCityPopulationSettings.heatmapIntensity
  );
  worldPopulationHeatmapIntensityValue.textContent =
    `${worldCityPopulationSettings.heatmapIntensity.toFixed(2)}×`;
  worldPopulationHeatmapGlowInput.value = String(
    worldCityPopulationSettings.heatmapGlow
  );
  worldPopulationHeatmapGlowValue.textContent =
    `${worldCityPopulationSettings.heatmapGlow.toFixed(2)}×`;
  worldPopulationPointsVisibleInput.checked =
    worldCityPopulationSettings.heatmapPointsVisible;
  worldPopulationPointsSizeInput.value = String(
    worldCityPopulationSettings.heatmapPointSize
  );
  worldPopulationPointsSizeValue.textContent =
    worldCityPopulationSettings.heatmapPointSize.toFixed(2);
  worldPopulationPointsOpacityInput.value = String(
    worldCityPopulationSettings.heatmapPointOpacity
  );
  worldPopulationPointsOpacityValue.textContent =
    `${Math.round(worldCityPopulationSettings.heatmapPointOpacity * 100)}%`;
  worldPopulationPointsGlowInput.value = String(
    worldCityPopulationSettings.heatmapPointGlow
  );
  worldPopulationPointsGlowValue.textContent =
    `${worldCityPopulationSettings.heatmapPointGlow.toFixed(2)}×`;
  worldCityHotspotsVisibleInput.checked =
    worldCityPopulationSettings.markersVisible;
  worldCityHotspotsColorInput.value = worldCityPopulationSettings.markerColor;
  worldCityHotspotsSizeInput.value = String(
    worldCityPopulationSettings.markerSize
  );
  worldCityHotspotsSizeValue.textContent =
    worldCityPopulationSettings.markerSize.toFixed(2);
  worldCityHotspotsOpacityInput.value = String(
    worldCityPopulationSettings.markerOpacity
  );
  worldCityHotspotsOpacityValue.textContent =
    `${Math.round(worldCityPopulationSettings.markerOpacity * 100)}%`;
  worldCityPopulationVisibleInput.checked =
    worldCityPopulationSettings.visible;
  worldCityPopulationOpacityInput.value = String(
    worldCityPopulationSettings.opacity
  );
  worldCityPopulationOpacityValue.textContent =
    `${Math.round(worldCityPopulationSettings.opacity * 100)}%`;
  worldCityPopulationHeightInput.value = String(
    worldCityPopulationSettings.heightScale
  );
  worldCityPopulationHeightValue.textContent =
    `${worldCityPopulationSettings.heightScale.toFixed(2)}×`;
  worldCityPopulationRadiusInput.value = String(
    worldCityPopulationSettings.barRadius
  );
  worldCityPopulationRadiusValue.textContent =
    worldCityPopulationSettings.barRadius.toFixed(4);
  worldCityPopulationGlowInput.value = String(
    worldCityPopulationSettings.glow
  );
  worldCityPopulationGlowValue.textContent =
    `${worldCityPopulationSettings.glow.toFixed(2)}×`;
  worldCityPopulationLowColorInput.value =
    worldCityPopulationSettings.lowColor;
  worldCityPopulationHighColorInput.value =
    worldCityPopulationSettings.highColor;

  const count = worldCityPopulationBars?.userData?.count ?? 0;
  const minPopulation =
    worldCityPopulationBars?.userData?.minPopulation ?? 0;
  const maxPopulation =
    worldCityPopulationBars?.userData?.maxPopulation ?? 0;
  worldCityPopulationStatus.textContent =
    `世界城市人口：${count} 个城市 · ` +
    `${Math.round(minPopulation / 10000).toLocaleString()}–` +
    `${Math.round(maxPopulation / 10000).toLocaleString()} 万人`;
  updateWorldPopulationHeatmapStatus();
  renderWorldHeatmapAlphaEditor();
  applyWorldCityPopulationSettings();
}

function readSavedSubmarineCableSettings() {
  try {
    const saved = JSON.parse(
      localStorage.getItem(SUBMARINE_CABLE_STORAGE_KEY) || 'null'
    );
    return sanitizeSubmarineCableSettings(saved);
  } catch {
    return sanitizeSubmarineCableSettings(null);
  }
}

function saveSubmarineCableSettings() {
  try {
    localStorage.setItem(
      SUBMARINE_CABLE_STORAGE_KEY,
      JSON.stringify(submarineCableSettings)
    );
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

function applySubmarineCableSettings() {
  if (!submarineCableLayer) return;
  submarineCableLayer.group.visible = layerMasterStates.cables !== false;
  submarineCableLayer.applySettings(submarineCableSettings);
  syncSubmarineCablePanel();
  updateSubmarineCableStatus();
  renderSubmarineCableLegend(submarineCableLayer.getStatus?.());
}

function syncSubmarineCablePanel() {
  if (!cableVisibleInput) return;
  cableVisibleInput.checked = submarineCableSettings.visible;
  cableColorInput.value = submarineCableSettings.cableColor;
  const singleColorMode = submarineCableSettings.colorMode === 'single';
  cableColorInput.disabled = !singleColorMode;
  cableColorInput.title = singleColorMode
    ? '光缆颜色'
    : '当前按分类着色，切到「单色」后可改颜色';
  if (cableColorModeSelect) {
    cableColorModeSelect.value = submarineCableSettings.colorMode;
  }
  cableOpacityInput.value = String(submarineCableSettings.cableOpacity);
  cableOpacityValue.textContent =
    `${Math.round(submarineCableSettings.cableOpacity * 100)}%`;
  cableWidthInput.value = String(submarineCableSettings.cableWidth);
  cableWidthValue.textContent = `${submarineCableSettings.cableWidth.toFixed(1)} px`;
  cableLandingVisibleInput.checked = submarineCableSettings.showLandingPoints;
  cableLandingColorInput.value = submarineCableSettings.landingColor;
  cableLandingSizeInput.value = String(submarineCableSettings.landingSize);
  cableLandingSizeValue.textContent =
    `${submarineCableSettings.landingSize.toFixed(1)} px`;
  cableLandingGlowInput.value = String(submarineCableSettings.landingGlow);
  cableLandingGlowValue.textContent =
    `${submarineCableSettings.landingGlow.toFixed(2)}×`;
  if (cableFlowVisibleInput) cableFlowVisibleInput.checked = submarineCableSettings.flowVisible;
  cableFlowSpeedInput.value = String(submarineCableSettings.flowSpeed);
  cableFlowSpeedValue.textContent = `${submarineCableSettings.flowSpeed.toFixed(2)}×`;
  cableFlowLengthInput.value = String(submarineCableSettings.flowLength);
  cableFlowLengthValue.textContent =
    `${Math.round(submarineCableSettings.flowLength * 100)}%`;
  cableFlowIntensityInput.value = String(submarineCableSettings.flowIntensity);
  cableFlowIntensityValue.textContent =
    `${submarineCableSettings.flowIntensity.toFixed(2)}×`;
  if (cableFlowColorInput) cableFlowColorInput.value = submarineCableSettings.flowColor;
  cableFlowTintInput.value = String(submarineCableSettings.flowTint);
  cableFlowTintValue.textContent =
    `${Math.round(submarineCableSettings.flowTint * 100)}%`;
  if (cableHoverFocusInput) cableHoverFocusInput.checked = submarineCableSettings.hoverFocus;
  if (cableStationPillarVisibleInput) {
    cableStationPillarVisibleInput.checked = submarineCableSettings.showStationPillars;
  }
  if (cableStationPillarColorInput) {
    cableStationPillarColorInput.value = submarineCableSettings.stationPillarColor;
  }
  if (cableStationPillarHeightInput) {
    cableStationPillarHeightInput.value = String(submarineCableSettings.stationPillarHeight);
    cableStationPillarHeightValue.textContent =
      Number(submarineCableSettings.stationPillarHeight).toFixed(3);
  }
  if (cableStationPillarWidthInput) {
    cableStationPillarWidthInput.value = String(submarineCableSettings.stationPillarWidth);
    cableStationPillarWidthValue.textContent =
      Number(submarineCableSettings.stationPillarWidth).toFixed(4);
  }
  if (cableStationPillarOpacityInput) {
    cableStationPillarOpacityInput.value = String(submarineCableSettings.stationPillarOpacity);
    cableStationPillarOpacityValue.textContent =
      `${Math.round(submarineCableSettings.stationPillarOpacity * 100)}%`;
  }
}

// 分类图例：由图层 getStatus().legend 提供（档位、颜色、条数），单色模式下为空所以整块隐藏。
function renderSubmarineCableLegend(status) {
  if (!cableLegend) return;
  const legend = Array.isArray(status?.legend) ? status.legend : [];
  cableLegend.textContent = '';
  cableLegend.classList.toggle('hidden', legend.length === 0);
  legend.forEach((entry) => {
    const chip = document.createElement('span');
    chip.className = 'cable-legend-chip';
    chip.title = `${entry.label}：${entry.count} 条`;
    const swatch = document.createElement('i');
    swatch.className = 'cable-legend-swatch';
    swatch.style.background = entry.color;
    const label = document.createElement('span');
    label.className = 'cable-legend-label';
    label.textContent = entry.label;
    const count = document.createElement('span');
    count.className = 'cable-legend-count';
    count.textContent = entry.count.toLocaleString();
    chip.append(swatch, label, count);
    cableLegend.appendChild(chip);
  });
}

function updateSubmarineCableStatus() {
  const status = submarineCableLayer?.getStatus();
  if (!status) return;
  if (status.failed) {
    if (cableStatus) {
      cableStatus.textContent =
        `海底光缆：加载失败（${status.error || '未知错误'}）`;
    }
    return;
  }
  if (!status.loaded) {
    if (cableStatus) cableStatus.textContent = '海底光缆：准备加载…';
    return;
  }
  if (cableStatus) {
    const colorMode = submarineCableSettings.colorMode;
    const modeLabel = SUBMARINE_CABLE_COLOR_MODE_LABELS[colorMode] || '单色';
    const modeSuffix = colorMode === 'single' ? '' : ` · 按${modeLabel}着色`;
    cableStatus.textContent =
      `海底光缆：${status.cableCount.toLocaleString()} 条 / ${status.segmentCount.toLocaleString()} 段${modeSuffix}`;
  }
  if (cableLandingStatus) {
    cableLandingStatus.textContent =
      `登陆站：${status.landingCount.toLocaleString()} 个`;
  }
  if (cableStationPillarStatus) {
    const pillars = status.stationPillars;
    if (!pillars) {
      cableStationPillarStatus.textContent = '容量柱：准备加载…';
    } else if (!pillars.instances) {
      cableStationPillarStatus.textContent = '容量柱：没有可用的光缆连接';
    } else {
      const top = pillars.top?.[0];
      cableStationPillarStatus.textContent =
        `容量柱：${pillars.instances.toLocaleString()} 站 · 中位 ` +
        `${pillars.medianCapacityTbps} Tbps · 最高 ${pillars.maxCapacityTbps} Tbps` +
        (top ? `（${top.name}，${top.cables} 条缆）` : '');
    }
  }
}

function readSavedRailSettings() {
  const settings = { ...DEFAULT_RAIL_SETTINGS };

  try {
    const saved = JSON.parse(localStorage.getItem(RAIL_STORAGE_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return settings;

    if (typeof saved.visible === 'boolean') {
      settings.visible = saved.visible;
    }

    const opacity = Number(saved.opacity);
    if (Number.isFinite(opacity)) {
      settings.opacity = clampLightValue(opacity, 0, 1);
    }

    if (typeof saved.color === 'string' && /^#[0-9a-f]{6}$/i.test(saved.color)) {
      settings.color = saved.color.toLowerCase();
    }

    if (typeof saved.stationsVisible === 'boolean') {
      settings.stationsVisible = saved.stationsVisible;
    }

    const stationOpacity = Number(saved.stationOpacity);
    if (Number.isFinite(stationOpacity)) {
      settings.stationOpacity = clampLightValue(stationOpacity, 0, 1);
    }

    const stationSize = Number(saved.stationSize);
    if (Number.isFinite(stationSize)) {
      settings.stationSize = clampLightValue(stationSize, 0.002, 0.02);
    }

    if (
      typeof saved.stationColor === 'string' &&
      /^#[0-9a-f]{6}$/i.test(saved.stationColor)
    ) {
      settings.stationColor = saved.stationColor.toLowerCase();
    }

    if (typeof saved.stationNearbyOnly === 'boolean') {
      settings.stationNearbyOnly = saved.stationNearbyOnly;
    }

    const stationNearbyDistance = Number(saved.stationNearbyDistance);
    if (Number.isFinite(stationNearbyDistance)) {
      settings.stationNearbyDistance = clampLightValue(
        stationNearbyDistance,
        1,
        50
      );
    }

    if (typeof saved.flowVisible === 'boolean') {
      settings.flowVisible = saved.flowVisible;
    }

    const flowOpacity = Number(saved.flowOpacity);
    if (Number.isFinite(flowOpacity)) {
      settings.flowOpacity = clampLightValue(flowOpacity, 0, 1);
    }

    const flowHeight = Number(saved.flowHeight);
    if (Number.isFinite(flowHeight)) {
      settings.flowHeight = clampLightValue(flowHeight, 0.2, 3);
    }

    if (typeof saved.stationTrafficVisible === 'boolean') {
      settings.stationTrafficVisible = saved.stationTrafficVisible;
    }

    const stationTrafficOpacity = Number(saved.stationTrafficOpacity);
    if (Number.isFinite(stationTrafficOpacity)) {
      settings.stationTrafficOpacity = clampLightValue(
        stationTrafficOpacity,
        0,
        1
      );
    }

    const stationTrafficHeight = Number(saved.stationTrafficHeight);
    if (Number.isFinite(stationTrafficHeight)) {
      settings.stationTrafficHeight = clampLightValue(
        stationTrafficHeight,
        0.2,
        3
      );
    }
  } catch {
    // Ignore unavailable or malformed local storage.
  }

  return settings;
}

function saveRailSettings() {
  try {
    localStorage.setItem(RAIL_STORAGE_KEY, JSON.stringify(railSettings));
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

function applyRailSettings() {
  const masterVisible = layerMasterStates.transport;

  if (highSpeedRailLine) {
    highSpeedRailLine.visible = masterVisible && railSettings.visible;
    highSpeedRailLine.material.color.set(railSettings.color);
    highSpeedRailLine.material.opacity = railSettings.opacity;
  }

  if (highSpeedRailStations) {
    highSpeedRailStations.visible =
      masterVisible && railSettings.stationsVisible;
    highSpeedRailStations.material.color.set(railSettings.stationColor);
    highSpeedRailStations.material.opacity = railSettings.stationOpacity;
    highSpeedRailStations.material.size = railSettings.stationSize;
    const stationFilter = highSpeedRailStations.userData.stationFilter;
    if (stationFilter) {
      stationFilter.enabled.value = railSettings.stationNearbyOnly ? 1 : 0;
      stationFilter.distance.value = railSettings.stationNearbyDistance;
    }
  }

  if (highSpeedRailFlow) {
    highSpeedRailFlow.visible = masterVisible && railSettings.flowVisible;
    highSpeedRailFlow.material.opacity = railSettings.flowOpacity;
    const heightUniform = highSpeedRailFlow.userData.heightUniform;
    if (heightUniform) heightUniform.value = railSettings.flowHeight;
  }

  if (stationTrafficBars) {
    stationTrafficBars.visible =
      masterVisible && railSettings.stationTrafficVisible;
    const uniforms = stationTrafficBars.material.uniforms;
    uniforms.uOpacity.value = railSettings.stationTrafficOpacity;
    const heightUniform = stationTrafficBars.userData.heightUniform;
    if (heightUniform) heightUniform.value = railSettings.stationTrafficHeight;
  }

  syncRailPanel();
}

function updateStationsStatus() {
  if (!stationsStatus || !highSpeedRailStations) return;

  const distances = highSpeedRailStations.userData.stationDistances;
  const total = Array.isArray(distances) ? distances.length : 0;

  if (railDataOnline) {
    stationsStatus.textContent =
      `站点数据：在线 ${total.toLocaleString()} 个（已按线路 5km 筛选）`;
    return;
  }

  if (!railSettings.stationNearbyOnly) {
    stationsStatus.textContent = `站点数据：${total.toLocaleString()} 个站点`;
    return;
  }

  let visibleCount = 0;
  for (const distance of distances) {
    if (distance <= railSettings.stationNearbyDistance) visibleCount += 1;
  }

  stationsStatus.textContent =
    `站点数据：显示 ${visibleCount.toLocaleString()} / ${total.toLocaleString()} 个（≤${Math.round(railSettings.stationNearbyDistance)} km）`;
}

function syncRailPanel() {
  if (!railVisibleInput) return;

  railVisibleInput.checked = railSettings.visible;
  railColorInput.value = railSettings.color;
  railOpacityInput.value = String(railSettings.opacity);
  railOpacityValue.textContent = `${Math.round(railSettings.opacity * 100)}%`;
  stationsVisibleInput.checked = railSettings.stationsVisible;
  stationsColorInput.value = railSettings.stationColor;
  stationsSizeInput.value = String(railSettings.stationSize);
  stationsSizeValue.textContent = railSettings.stationSize.toFixed(3);
  stationsOpacityInput.value = String(railSettings.stationOpacity);
  stationsOpacityValue.textContent =
    `${Math.round(railSettings.stationOpacity * 100)}%`;
  stationsNearbyInput.checked = railSettings.stationNearbyOnly;
  stationsNearbyInput.disabled = railDataOnline;
  stationsNearbyDistanceInput.disabled =
    railDataOnline || !railSettings.stationNearbyOnly;
  stationsNearbyDistanceInput.value = String(
    railSettings.stationNearbyDistance
  );
  stationsNearbyDistanceValue.textContent =
    `${Math.round(railSettings.stationNearbyDistance)} km`;
  flowVisibleInput.checked = railSettings.flowVisible;
  flowOpacityInput.value = String(railSettings.flowOpacity);
  flowOpacityValue.textContent =
    `${Math.round(railSettings.flowOpacity * 100)}%`;
  flowHeightInput.value = String(railSettings.flowHeight);
  flowHeightValue.textContent = `${railSettings.flowHeight.toFixed(2)}×`;
  stationTrafficVisibleInput.checked = railSettings.stationTrafficVisible;
  stationTrafficOpacityInput.value = String(railSettings.stationTrafficOpacity);
  stationTrafficOpacityValue.textContent =
    `${Math.round(railSettings.stationTrafficOpacity * 100)}%`;
  stationTrafficHeightInput.value = String(railSettings.stationTrafficHeight);
  stationTrafficHeightValue.textContent =
    `${railSettings.stationTrafficHeight.toFixed(2)}×`;
  updateStationsStatus();
}

function setLayersCategory(category) {
  if (
    category === 'worldCities' &&
    worldCityPopulationSettings.heatmapVisible &&
    !worldPopulationHeatmapLoaded &&
    !worldPopulationHeatmapLoading &&
    !worldPopulationHeatmapLoadFailed
  ) {
    void loadGlobalPopulationHeatmap();
  }
  if (layersPanelTitle) {
    layersPanelTitle.textContent = category === 'transport'
      ? '交通'
      : category === 'cables'
        ? '海底光缆'
        : category === 'attack'
        ? '飞线攻击'
        : category === 'flight'
          ? '全球航班'
          : category === 'worldCities'
            ? '世界城市人口'
            : category === 'satellites'
              ? '千帆卫星'
              : category === 'earthquake'
                ? '全球地震'
                : category === 'typhoon'
                  ? '台风路径'
                  : '人口';
  }
  for (const button of layersCategoryButtons) {
    const active = button.dataset.layerCategory === category;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  }
  for (const submenu of layersSubmenus) {
    submenu.classList.toggle(
      'hidden',
      submenu.dataset.layerContent !== category
    );
  }
}

function closeLayersMenu() {
  layersPanel.classList.add('hidden');
  for (const button of layersCategoryButtons) {
    button.classList.remove('active');
    button.setAttribute('aria-expanded', 'false');
  }
}

function setEffectsCategory(category) {
  for (const button of effectsCategoryButtons) {
    button.classList.toggle(
      'active',
      button.dataset.effectCategory === category
    );
  }
  for (const submenu of effectsSubmenus) {
    submenu.classList.toggle(
      'hidden',
      submenu.dataset.effectContent !== category
    );
  }
}

function closeEffectsMenu() {
  effectsPanel.classList.add('hidden');
  effectsPanelButton.classList.remove('is-active');
  effectsPanelButton.setAttribute('aria-expanded', 'false');
}

function openLayersMenu() {
  [
    colorPanel,
    lightPanel,
    countryPanel,
    haloPanel,
    templatePanel,
    effectsPanel
  ].forEach((panel) => panel.classList.add('hidden'));
  [
    colorPanelButton,
    lightPanelButton,
    countryPanelButton,
    haloPanelButton,
    cloudPanelButton,
    templatePanelButton,
    effectsPanelButton
  ].forEach((button) => {
    button.classList.remove('is-active');
    button.setAttribute('aria-expanded', 'false');
  });

  layersPanel.classList.remove('hidden');
  for (const button of layersCategoryButtons) {
    button.setAttribute('aria-expanded', 'true');
  }
}

function applyCountrySettings() {
  if (countryWorldLine) {
    countryWorldLine.visible = countrySettings.worldVisible;
    countryWorldLine.material.color.set(countrySettings.worldColor);
    countryWorldLine.material.opacity = countrySettings.worldOpacity;
  }

  if (countryChinaLine) {
    countryChinaLine.visible = countrySettings.chinaVisible;
    countryChinaLine.material.color.set(countrySettings.chinaColor);
    countryChinaLine.material.opacity = countrySettings.chinaOpacity;
  }

  if (countrySouthChinaSeaLine) {
    countrySouthChinaSeaLine.visible = countrySettings.southChinaSeaVisible;
    countrySouthChinaSeaLine.material.color.set(countrySettings.southChinaSeaColor);
    countrySouthChinaSeaLine.material.opacity = countrySettings.southChinaSeaOpacity;
  }

  if (countryProvinceLine) {
    countryProvinceLine.visible = countrySettings.provincesVisible;
    countryProvinceLine.material.color.set(countrySettings.provinceColor);
    countryProvinceLine.material.opacity = countrySettings.provinceOpacity;
  }

  for (const sprite of countryLabels) {
    sprite.material.color.set(countrySettings.labelColor);
    sprite.material.opacity = countrySettings.labelOpacity;
  }

  syncCountryPanel();
  updateCountryLabels();
}

function syncCountryPanel() {
  if (!countryPanel || !countryWorldVisibleInput) return;

  countryWorldVisibleInput.checked = countrySettings.worldVisible;
  countryChinaVisibleInput.checked = countrySettings.chinaVisible;
  countrySouthChinaSeaVisibleInput.checked = countrySettings.southChinaSeaVisible;
  countryProvincesVisibleInput.checked = countrySettings.provincesVisible;
  countryLabelsVisibleInput.checked = countrySettings.labelsVisible;
  countryWorldColorInput.value = countrySettings.worldColor;
  countryChinaColorInput.value = countrySettings.chinaColor;
  countrySouthChinaSeaColorInput.value = countrySettings.southChinaSeaColor;
  countryProvincesColorInput.value = countrySettings.provinceColor;
  countryLabelColorInput.value = countrySettings.labelColor;
  countryWorldOpacityInput.value = String(countrySettings.worldOpacity);
  countryChinaOpacityInput.value = String(countrySettings.chinaOpacity);
  countrySouthChinaSeaOpacityInput.value = String(countrySettings.southChinaSeaOpacity);
  countryProvincesOpacityInput.value = String(countrySettings.provinceOpacity);
  countryLabelOpacityInput.value = String(countrySettings.labelOpacity);
  countryLabelSizeInput.value = String(countrySettings.labelSize);
  countryWorldOpacityValue.textContent = `${Math.round(countrySettings.worldOpacity * 100)}%`;
  countryChinaOpacityValue.textContent = `${Math.round(countrySettings.chinaOpacity * 100)}%`;
  countrySouthChinaSeaOpacityValue.textContent = `${Math.round(countrySettings.southChinaSeaOpacity * 100)}%`;
  countryProvincesOpacityValue.textContent = `${Math.round(countrySettings.provinceOpacity * 100)}%`;
  countryLabelOpacityValue.textContent = `${Math.round(countrySettings.labelOpacity * 100)}%`;
  countryLabelSizeValue.textContent = `${Math.round(countrySettings.labelSize)}px`;
}

function getCountryLightFactor(normal) {
  const sunDirection = countryLightingUniforms.uCountrySunDirection.value;
  const strength = countryLightingUniforms.uCountryLightStrength.value;
  const ambient = countryLightingUniforms.uCountryLightAmbient.value;
  const rawDot = countryLabelLightNormal
    .copy(normal)
    .normalize()
    .dot(sunDirection);
  const ndotl = Math.max(0, rawDot);
  const shaded = ambient + (1 - ambient) * Math.pow(ndotl, 0.72);
  const factor = 0.94 + (shaded - 0.94) * strength;
  const nightFade = THREE.MathUtils.smoothstep(rawDot, -0.08, 0.22);
  const nightFactor = 0.035 + (1 - 0.035) * nightFade;
  return Math.min(1, Math.max(0.004, factor * nightFactor));
}

function updateCountryLabels() {
  if (countryLabels.length === 0) return;

  if (!countrySettings.labelsVisible) {
    for (const sprite of countryLabels) sprite.visible = false;
    return;
  }

  const morph = gradientUniforms.uMorph.value;
  const flatMode = morph > 0.5;
  const cameraDistance = camera.position.length();
  const maxLabelRank = cameraDistance > 3.2 * CAMERA_DISTANCE_SCALE
    ? 3
    : cameraDistance > 2.2 * CAMERA_DISTANCE_SCALE
      ? 5
      : cameraDistance > 1.45 * CAMERA_DISTANCE_SCALE
        ? 7
        : 10;
  const viewportHeight = renderer.domElement.clientHeight || window.innerHeight || 1;
  const projectionScale = 2 * Math.tan(camera.fov * DEG2RAD * 0.5) / viewportHeight;
  const spritePixelHeight = countrySettings.labelSize / 0.64;
  const flatLabelBlend = THREE.MathUtils.smoothstep(morph, 0.2, 0.8);
  const flatOverlayGain = THREE.MathUtils.lerp(
    1,
    0.50,
    THREE.MathUtils.smoothstep(morph, 0.15, 0.85)
  );
  const labelReferenceDistance = THREE.MathUtils.lerp(
    VIEW_DISTANCE - COUNTRY_LABEL_RADIUS,
    FLAT_VIEW_DISTANCE - COUNTRY_LABEL_RADIUS,
    flatLabelBlend
  );
  const flatLabelScale = THREE.MathUtils.lerp(
    1,
    COUNTRY_LABEL_FLAT_SCALE,
    flatLabelBlend
  );
  const labelWorldHeight =
    spritePixelHeight *
    2 *
    labelReferenceDistance *
    projectionScale *
    flatLabelScale;

  countryCameraDirection.copy(camera.position).normalize();

  for (const sprite of countryLabels) {
    const spherePosition = sprite.userData.spherePosition;
    const sphereQuaternion = sprite.userData.sphereQuaternion;
    const flatPosition = sprite.userData.flatPosition;
    const flatQuaternion = sprite.userData.flatQuaternion;

    if (spherePosition && flatPosition) {
      sprite.position.lerpVectors(spherePosition, flatPosition, morph);
      sprite.quaternion.slerpQuaternions(
        sphereQuaternion,
        flatQuaternion,
        morph
      );
    }

    if (sprite.userData.labelRank > maxLabelRank) {
      sprite.visible = false;
      continue;
    }

    let labelLimbFade = 1;

    if (!flatMode) {
      countryLabelDirection
        .copy(spherePosition || sprite.position)
        .normalize();

      const labelFacing = countryLabelDirection.dot(countryCameraDirection);
      if (labelFacing <= 0.02) {
        sprite.visible = false;
        continue;
      }
      labelLimbFade = THREE.MathUtils.smoothstep(labelFacing, 0.03, 0.2);
    }

    sprite.visible = true;
    sprite.material.color.set(countrySettings.labelColor);
    const labelLightFactor = getCountryLightFactor(
      spherePosition || sprite.position
    );
    sprite.material.color.multiplyScalar(
      THREE.MathUtils.lerp(labelLightFactor, 1, morph) * flatOverlayGain
    );
    const labelLatitude = Number(sprite.userData.latitude ?? 0);
    const antarcticaLabelMask =
      1 - THREE.MathUtils.smoothstep(labelLatitude, -60, -57);
    const antarcticaLabelFade = THREE.MathUtils.smoothstep(morph, 0.02, 0.70);
    sprite.material.opacity =
      countrySettings.labelOpacity *
      labelLimbFade *
      (1 - antarcticaLabelMask * antarcticaLabelFade);

    sprite.scale.set(
      labelWorldHeight * sprite.userData.aspect,
      labelWorldHeight,
      1
    );
  }
}
function ensureCountryGeoJson() {
  if (countryGeoJsonData) {
    return Promise.resolve({
      data: countryGeoJsonData,
      label: countryGeoSourceLabel
    });
  }

  if (countryGeoJsonPromise) return countryGeoJsonPromise;

  countryGeoJsonPromise = (async () => {
    for (const source of COUNTRY_BOUNDARY_URLS) {
      try {
        const response = await fetchWithTimeout(source.url, 12000);
        if (!response.ok) continue;

        const data = await response.json();
        if (data && Array.isArray(data.features)) {
          countryGeoJsonData = data;
          countryGeoSourceLabel = source.label;
          return { data, label: source.label };
        }
      } catch (error) {
        console.warn('国界数据加载失败', source.url, error);
      }
    }

    throw new Error('没有可用的国界 GeoJSON 数据');
  })().finally(() => {
    countryGeoJsonPromise = null;
  });

  return countryGeoJsonPromise;
}

async function loadCountryBoundaries() {
  countryStatus.textContent = '国界数据：加载中…';

  try {
    const { data, label } = await ensureCountryGeoJson();
    countryStatus.textContent = `国界数据：${label} · 正在生成…`;
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    buildCountryBoundaries(data, label);
  } catch (error) {
    console.warn(error);
    countryStatus.textContent = '国界数据：加载失败，可放入 data/ne_50m_admin_0_countries.geojson';
  } finally {
    await loadSouthChinaSeaDashLine();
  }
}

async function loadChinaProvinceBoundaries() {
  if (!countryProvincesStatus) return;

  let data = window.__PRELOADED_CHINA_PROVINCES__ ||
    countryProvinceGeoJsonData ||
    null;

  if (data) {
    countryProvinceGeoJsonData = data;
    buildChinaProvinceBoundaries(data, '本地省级边界');
    return;
  }

  countryProvincesStatus.textContent = '省界数据：加载中…';

  try {
    const response = await fetchWithTimeout(CHINA_PROVINCE_BOUNDARY_URL, 15000);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    data = await response.json();
    if (!data || !Array.isArray(data.features)) {
      throw new Error('省界 GeoJSON 格式无效');
    }

    countryProvinceGeoJsonData = data;
    buildChinaProvinceBoundaries(data, '本地省级边界');
  } catch (error) {
    console.warn('中国省界数据加载失败', error);
    countryProvincesStatus.textContent = '省界数据：加载失败';
  }
}

async function loadChinaHighSpeedRail() {
  if (!railStatus) return;

  let data = window.__PRELOADED_CHINA_RAIL__ ||
    highSpeedRailGeoJsonData ||
    null;

  if (data) {
    highSpeedRailGeoJsonData = data;
    buildChinaHighSpeedRail(data);
    return;
  }

  railStatus.textContent = '高铁数据：加载中…';

  try {
    const response = await fetchWithTimeout(CHINA_HIGH_SPEED_RAIL_URL, 15000);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    data = await response.json();
    if (!data || !Array.isArray(data.features)) {
      throw new Error('高铁 GeoJSON 格式无效');
    }

    highSpeedRailGeoJsonData = data;
    buildChinaHighSpeedRail(data);
  } catch (error) {
    console.warn('全国高铁数据加载失败', error);
    railStatus.textContent = '高铁数据：加载失败';
  }
}

function forEachRailLine(feature, callback) {
  const geometry = feature?.geometry;
  if (!geometry) return;

  if (geometry.type === 'LineString') {
    callback(geometry.coordinates || []);
  } else if (geometry.type === 'MultiLineString') {
    for (const line of geometry.coordinates || []) callback(line);
  } else if (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') {
    forEachCountryRing(feature, callback);
  }
}

function addRailLineSegments(line, positions, radius) {
  if (!Array.isArray(line) || line.length < 2) return;

  for (let i = 1; i < line.length; i += 1) {
    const start = line[i - 1];
    const end = line[i];
    if (!start || !end) continue;

    const startLon = Number(start[0]);
    const startLat = Number(start[1]);
    const endLon = Number(end[0]);
    const endLat = Number(end[1]);

    if (
      !Number.isFinite(startLon) ||
      !Number.isFinite(startLat) ||
      !Number.isFinite(endLon) ||
      !Number.isFinite(endLat) ||
      Math.abs(endLon - startLon) > 180
    ) {
      continue;
    }

    const startPoint = lonLatToVec3(startLon, startLat, radius);
    const endPoint = lonLatToVec3(endLon, endLat, radius);
    positions.push(
      startPoint.x, startPoint.y, startPoint.z,
      endPoint.x, endPoint.y, endPoint.z
    );
  }
}

function buildHighSpeedRailFlow(positions, segmentFlows, featureCount) {
  if (highSpeedRailFlow) {
    countryOverlay.remove(highSpeedRailFlow);
    highSpeedRailFlow.geometry?.dispose();
    highSpeedRailFlow.material?.dispose();
    highSpeedRailFlow = null;
  }

  highSpeedRailFlow = createChinaRailFlow({
    segments: positions,
    segmentFlows,
    featureCount,
    opacity: railSettings.flowOpacity,
    heightScale: railSettings.flowHeight,
    flatZ: CHINA_RAIL_FLOW_FLAT_Z,
    globeLonOffset: GLOBE_LON_OFFSET,
    seamLonAtLat,
    morphUniform: gradientUniforms.uMorph,
    splitUniform: gradientUniforms.uSplit,
    lightingUniforms: countryLightingUniforms
  });

  countryOverlay.add(highSpeedRailFlow);
  const { flowMin, flowMax } = highSpeedRailFlow.userData;
  flowStatus.textContent =
    `车流面：模拟 ${flowMin}–${flowMax} 列/小时 · ${featureCount} 条线路`;
  applyRailSettings();
}

function buildChinaHighSpeedRail(geoJson) {
  if (highSpeedRailLine) {
    countryOverlay.remove(highSpeedRailLine);
    highSpeedRailLine.geometry?.dispose();
    highSpeedRailLine.material?.dispose();
    highSpeedRailLine = null;
  }

  const positions = [];
  const segmentFlows = [];
  const seen = new Set();
  const fused = geoJson.properties?.fused === true;
  let featureCount = 0;

  for (const feature of geoJson.features || []) {
    featureCount += 1;
    const flow = getFakeRailFlow(feature, featureCount - 1);
    const segmentStart = positions.length / 6;
    forEachRailLine(feature, (line) => {
      if (fused) {
        addRailLineSegments(line, positions, CHINA_HIGH_SPEED_RAIL_RADIUS);
      } else {
        addCountryRingSegments(
          line,
          positions,
          seen,
          CHINA_HIGH_SPEED_RAIL_RADIUS
        );
      }
    });
    const segmentEnd = positions.length / 6;
    for (let index = segmentStart; index < segmentEnd; index += 1) {
      segmentFlows.push(flow);
    }
  }

  if (positions.length === 0) {
    railStatus.textContent = '高铁数据：没有可用线路';
    return;
  }

  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (let index = 0; index + 2 < positions.length; index += 3) {
    const x = positions[index];
    const y = positions[index + 1];
    const z = positions[index + 2];
    const radius = Math.hypot(x, y, z) || 1;
    let lon = Math.atan2(-z, x) * 180 / Math.PI - GLOBE_LON_OFFSET;
    lon = ((lon + 180) % 360 + 360) % 360 - 180;
    const lat = Math.asin(y / radius) * 180 / Math.PI;
    minLon = Math.min(minLon, lon);
    maxLon = Math.max(maxLon, lon);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }

  if (minLon < 60 || maxLon > 150 || minLat < 0 || maxLat > 70) {
    railStatus.textContent = '高铁数据：坐标范围异常，已跳过';
    return;
  }

  highSpeedRailLine = createCountryBoundaryLine(
    positions,
    railSettings.color,
    railSettings.opacity,
    5.5
  );
  countryOverlay.add(highSpeedRailLine);
  buildHighSpeedRailFlow(positions, segmentFlows, featureCount);
  applyRailSettings();
  railStatus.textContent =
    `高铁数据：${featureCount} 条线路 · ${(positions.length / 6).toLocaleString()} 段`;
}

async function loadChinaHighSpeedRailStations() {
  if (!stationsStatus) return;

  let data = window.__PRELOADED_CHINA_RAIL_STATIONS__ ||
    highSpeedRailStationGeoJsonData ||
    null;

  if (data) {
    highSpeedRailStationGeoJsonData = data;
    buildChinaHighSpeedRailStations(data);
    return;
  }

  stationsStatus.textContent = '站点数据：加载中…';

  try {
    const response = await fetchWithTimeout(
      CHINA_HIGH_SPEED_RAIL_STATION_URL,
      15000
    );
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    data = await response.json();
    if (!data || !Array.isArray(data.features)) {
      throw new Error('高铁站点 GeoJSON 格式无效');
    }

    highSpeedRailStationGeoJsonData = data;
    buildChinaHighSpeedRailStations(data);
  } catch (error) {
    console.warn('全国高铁站点数据加载失败', error);
    stationsStatus.textContent = '站点数据：加载失败';
  }
}

function buildStationTrafficBars(stations, stationFilter) {
  if (stationTrafficBars) {
    countryOverlay.remove(stationTrafficBars);
    stationTrafficBars.geometry?.dispose();
    stationTrafficBars.material?.dispose();
    stationTrafficBars = null;
  }

  if (!stations || stations.length === 0) return;

  stationTrafficBars = createStationTrafficBars({
    stations,
    opacity: railSettings.stationTrafficOpacity,
    heightScale: railSettings.stationTrafficHeight,
    radius: CHINA_HIGH_SPEED_RAIL_STATION_RADIUS,
    flatZ: 0.0055,
    globeLonOffset: GLOBE_LON_OFFSET,
    seamLonAtLat,
    stationFilter,
    morphUniform: gradientUniforms.uMorph,
    splitUniform: gradientUniforms.uSplit,
    lightingUniforms: countryLightingUniforms
  });

  countryOverlay.add(stationTrafficBars);
  const { flowMin, flowMax, count } = stationTrafficBars.userData;
  stationTrafficStatus.textContent =
    `站点车流：模拟 ${flowMin}–${flowMax} 列/日 · ${count} 个站点`;
  applyRailSettings();
}

function buildChinaHighSpeedRailStations(geoJson) {
  if (highSpeedRailStations) {
    countryOverlay.remove(highSpeedRailStations);
    highSpeedRailStations.geometry?.dispose();
    highSpeedRailStations.material?.dispose();
    highSpeedRailStations = null;
  }

  const positions = [];
  const flatPositions = [];
  const distances = [];
  const stations = [];

  const addStation = (lon, lat, distanceKm) => {
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
    const position = lonLatToVec3(
      lon,
      lat,
      CHINA_HIGH_SPEED_RAIL_STATION_RADIUS
    );
    positions.push(position.x, position.y, position.z);
    flatPositions.push(lonToFlatX(lon, lat), latToFlatY(lat), 0.005);
    const railDistanceKm = Number.isFinite(distanceKm) ? distanceKm : 0;
    distances.push(railDistanceKm);
    stations.push({ lon, lat, railDistanceKm });
  };

  for (const feature of geoJson.features || []) {
    const geometry = feature?.geometry;
    if (!geometry) continue;

    if (geometry.type === 'Point') {
      addStation(
        Number(geometry.coordinates?.[0]),
        Number(geometry.coordinates?.[1]),
        Number(feature.properties?.railDistanceKm)
      );
    } else if (geometry.type === 'MultiPoint') {
      for (const coordinate of geometry.coordinates || []) {
        addStation(Number(coordinate?.[0]), Number(coordinate?.[1]), 0);
      }
    }
  }

  if (positions.length === 0) {
    stationsStatus.textContent = '站点数据：没有可用站点';
    return;
  }

  const stationGeometry = new THREE.BufferGeometry();
  stationGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  stationGeometry.setAttribute(
    'aFlatPosition',
    new THREE.Float32BufferAttribute(flatPositions, 3)
  );
  stationGeometry.setAttribute(
    'aRailDistance',
    new THREE.Float32BufferAttribute(distances, 1)
  );

  const stationFilter = {
    enabled: { value: railSettings.stationNearbyOnly ? 1 : 0 },
    distance: { value: railSettings.stationNearbyDistance }
  };
  const material = new THREE.PointsMaterial({
    size: railSettings.stationSize,
    map: getChinaPopulationGlowTexture(),
    color: railSettings.stationColor,
    transparent: true,
    opacity: railSettings.stationOpacity,
    alphaTest: 0.2,
    depthWrite: false,
    depthTest: true,
    sizeAttenuation: true,
    toneMapped: false
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMorph = gradientUniforms.uMorph;
    shader.uniforms.uSplit = gradientUniforms.uSplit;
    shader.uniforms.uRailFilterEnabled = stationFilter.enabled;
    shader.uniforms.uRailFilterDistance = stationFilter.distance;
    Object.assign(shader.uniforms, countryLightingUniforms);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uMorph;
      uniform float uSplit;
      uniform float uRailFilterEnabled;
      uniform float uRailFilterDistance;
      uniform vec3 uCountrySunDirection;
      attribute vec3 aFlatPosition;
      attribute float aRailDistance;
      varying float vStationDotNL;`
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec3 flatPosition = aFlatPosition;
      flatPosition.x += sign(flatPosition.x) * uSplit * sin(3.141592653589793 * uMorph);
      transformed = mix(position, flatPosition, uMorph);
      vStationDotNL = dot(
        normalize(mat3(modelMatrix) * position),
        normalize(uCountrySunDirection)
      );`
    );
    shader.vertexShader = shader.vertexShader.replace(
      'gl_PointSize = size;',
      `gl_PointSize = size;
      if (uRailFilterEnabled > 0.5 && aRailDistance > uRailFilterDistance) {
        gl_PointSize = 0.0;
      }`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uCountryLightStrength;
      uniform float uCountryLightAmbient;
      uniform float uMorph;
      varying float vStationDotNL;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float stationNdotL = max(vStationDotNL, 0.0);
      float stationShaded = mix(uCountryLightAmbient, 1.0, pow(stationNdotL, 0.72));
      float stationLightFactor = mix(0.94, stationShaded, uCountryLightStrength);
      float stationNightFade = smoothstep(-0.08, 0.22, vStationDotNL);
      stationLightFactor *= mix(0.035, 1.0, stationNightFade);
      stationLightFactor = mix(
        stationLightFactor,
        1.0,
        smoothstep(0.35, 0.65, uMorph)
      );
      diffuseColor.rgb *= clamp(stationLightFactor, 0.004, 1.0);`
    );
  };
  material.customProgramCacheKey = () => 'china-high-speed-rail-stations-v2';

  highSpeedRailStations = new THREE.Points(stationGeometry, material);
  highSpeedRailStations.renderOrder = 5.8;
  highSpeedRailStations.frustumCulled = false;
  highSpeedRailStations.visible = railSettings.stationsVisible;
  highSpeedRailStations.userData.stationFilter = stationFilter;
  highSpeedRailStations.userData.stationDistances = distances;
  countryOverlay.add(highSpeedRailStations);
  buildStationTrafficBars(stations, stationFilter);
  applyRailSettings();
}

function overpassToRailGeoJson(data) {
  const lineFeatures = [];
  const stationFeatures = [];
  const seenStations = new Set();

  for (const element of data?.elements || []) {
    if (element.type === 'way' && Array.isArray(element.geometry)) {
      const coordinates = [];
      for (const point of element.geometry) {
        const lon = Number(point?.lon);
        const lat = Number(point?.lat);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        const previous = coordinates[coordinates.length - 1];
        if (previous && previous[0] === lon && previous[1] === lat) continue;
        coordinates.push([lon, lat]);
      }

      if (coordinates.length >= 2) {
        lineFeatures.push({
          type: 'Feature',
          properties: {
            osmId: element.id,
            name: element.tags?.name || '',
            highspeed: element.tags?.highspeed || '',
            maxspeed: element.tags?.maxspeed || ''
          },
          geometry: {
            type: 'LineString',
            coordinates
          }
        });
      }
    } else if (element.type === 'node') {
      const lon = Number(element.lon);
      const lat = Number(element.lat);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      const key = `${lon.toFixed(5)}:${lat.toFixed(5)}`;
      if (seenStations.has(key)) continue;
      seenStations.add(key);
      stationFeatures.push({
        type: 'Feature',
        properties: {
          osmId: element.id,
          name: element.tags?.name || '',
          railDistanceKm: 0,
          source: 'OpenStreetMap'
        },
        geometry: {
          type: 'Point',
          coordinates: [lon, lat]
        }
      });
    }
  }

  return {
    lines: {
      type: 'FeatureCollection',
      name: 'OpenStreetMap high-speed rail lines',
      features: lineFeatures
    },
    stations: {
      type: 'FeatureCollection',
      name: 'OpenStreetMap high-speed rail stations',
      features: stationFeatures
    }
  };
}

async function refreshOnlineRailData() {
  if (railOnlineLoading || !railOnlineRefreshButton) return;

  railOnlineLoading = true;
  railOnlineRefreshButton.disabled = true;
  railOnlineStatus.textContent = '在线数据：正在请求 OpenStreetMap Overpass…';

  try {
    let data = null;
    let lastError = null;

    for (const endpoint of OVERPASS_RAIL_ENDPOINTS) {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 180000);
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
          },
          body: new URLSearchParams({ data: OVERPASS_RAIL_QUERY }),
          signal: controller.signal
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        data = await response.json();
        break;
      } catch (error) {
        lastError = error;
      } finally {
        window.clearTimeout(timer);
      }
    }

    if (!data) {
      throw lastError || new Error('没有可用的 Overpass 服务');
    }

    railOnlineStatus.textContent = '在线数据：正在转换为 GeoJSON…';
    const converted = overpassToRailGeoJson(data);
    const lineCount = converted.lines.features.length;
    const stationCount = converted.stations.features.length;

    if (lineCount === 0) {
      throw new Error('在线查询没有返回高铁线路');
    }

    highSpeedRailGeoJsonData = converted.lines;
    highSpeedRailStationGeoJsonData = converted.stations;
    railDataOnline = true;
    railSettings.stationNearbyOnly = false;
    buildChinaHighSpeedRail(converted.lines);
    if (stationCount > 0) {
      buildChinaHighSpeedRailStations(converted.stations);
    } else {
      stationsStatus.textContent = '站点数据：在线数据没有站点';
    }
    saveRailSettings();

    railOnlineStatus.textContent =
      `在线数据已更新：${lineCount.toLocaleString()} 条线路，${stationCount.toLocaleString()} 个站点`;
  } catch (error) {
    console.error(error);
    railOnlineStatus.textContent =
      `在线更新失败：${error?.message || String(error)}`;
  } finally {
    railOnlineLoading = false;
    railOnlineRefreshButton.disabled = false;
  }
}

function forEachProvinceLine(feature, callback) {
  const geometry = feature?.geometry;
  if (!geometry) return;

  if (geometry.type === 'LineString') {
    callback(geometry.coordinates || []);
  } else if (geometry.type === 'MultiLineString') {
    for (const line of geometry.coordinates || []) callback(line);
  } else if (geometry.type === 'Polygon' || geometry.type === 'MultiPolygon') {
    forEachCountryRing(feature, callback);
  }
}

function forEachProvinceSegment(line, callback) {
  if (!Array.isArray(line) || line.length < 2) return;

  for (let i = 1; i < line.length; i += 1) {
    const start = line[i - 1];
    const end = line[i];
    if (!start || !end) continue;

    const startLon = Number(start[0]);
    const startLat = Number(start[1]);
    const endLon = Number(end[0]);
    const endLat = Number(end[1]);

    if (
      !Number.isFinite(startLon) ||
      !Number.isFinite(startLat) ||
      !Number.isFinite(endLon) ||
      !Number.isFinite(endLat) ||
      Math.abs(endLon - startLon) > 180
    ) {
      continue;
    }

    const startKey = `${startLon.toFixed(4)},${startLat.toFixed(4)}`;
    const endKey = `${endLon.toFixed(4)},${endLat.toFixed(4)}`;
    if (startKey === endKey) continue;

    const edgeKey = startKey < endKey
      ? `${startKey}|${endKey}`
      : `${endKey}|${startKey}`;

    callback(startLon, startLat, endLon, endLat, edgeKey);
  }
}

function buildChinaProvinceBoundaries(geoJson, sourceLabel) {
  if (countryProvinceLine) {
    countryOverlay.remove(countryProvinceLine);
    countryProvinceLine.geometry?.dispose();
    countryProvinceLine.material?.dispose();
    countryProvinceLine = null;
  }

  const positions = [];
  const seen = new Set();
  let featureCount = 0;

  for (const feature of geoJson.features || []) {
    featureCount += 1;
    forEachProvinceLine(feature, (line) => {
      forEachProvinceSegment(line, (startLon, startLat, endLon, endLat, edgeKey) => {
        if (seen.has(edgeKey)) return;
        seen.add(edgeKey);
        const startPoint = lonLatToVec3(
          startLon,
          startLat,
          CHINA_PROVINCE_BOUNDARY_RADIUS
        );
        const endPoint = lonLatToVec3(
          endLon,
          endLat,
          CHINA_PROVINCE_BOUNDARY_RADIUS
        );
        positions.push(
          startPoint.x, startPoint.y, startPoint.z,
          endPoint.x, endPoint.y, endPoint.z
        );
      });
    });
  }

  if (positions.length === 0) {
    countryProvincesStatus.textContent = '省界数据：没有可用边界';
    return;
  }

  countryProvinceLine = createCountryBoundaryLine(
    positions,
    countrySettings.provinceColor,
    countrySettings.provinceOpacity,
    4
  );
  countryOverlay.add(countryProvinceLine);
  applyCountrySettings();
  countryProvincesStatus.textContent =
    `省界数据：${sourceLabel} · ${featureCount} 个省级边界`;
}

function buildCountryBoundaries(geoJson, sourceLabel) {
  clearCountryOverlay();

  const worldPositions = [];
  const chinaPositions = [];
  const worldSeen = new Set();
  const chinaSeen = new Set();
  let featureCount = 0;

  for (const feature of geoJson.features) {
    const geometry = feature && feature.geometry;
    if (!geometry) continue;

    featureCount += 1;
    const taiwan = isTaiwanFeature(feature);
    const china = isChinaFeature(feature) || taiwan;
    const positions = china ? chinaPositions : worldPositions;
    const seen = china ? chinaSeen : worldSeen;
    const radius = china ? CHINA_BOUNDARY_RADIUS : COUNTRY_BOUNDARY_RADIUS;

    forEachCountryRing(feature, (ring) => {
      addCountryRingSegments(ring, positions, seen, radius);
    });

    const name = getCountryName(feature.properties);
    const labelPoint = getFeatureLabelPoint(feature);
    const labelName = taiwan ? 'Taiwan, China' : name;

    if (labelName && labelPoint) {
      const rankValue = Number(
        feature.properties?.LABELRANK ?? feature.properties?.labelrank
      );
      const labelRank = Number.isFinite(rankValue) ? rankValue : 5;
      countryLabels.push(createCountryLabelMesh(labelName, labelPoint, labelRank));
    }
  }

  if (worldPositions.length > 0) {
    countryWorldLine = createCountryBoundaryLine(
      worldPositions,
      countrySettings.worldColor,
      countrySettings.worldOpacity,
      3
    );
    countryOverlay.add(countryWorldLine);
  }

  if (chinaPositions.length > 0) {
    countryChinaLine = createCountryBoundaryLine(
      chinaPositions,
      countrySettings.chinaColor,
      countrySettings.chinaOpacity,
      5
    );
    countryOverlay.add(countryChinaLine);
  }

  for (const sprite of countryLabels) countryOverlay.add(sprite);

  countryOverlayLoaded = true;
  applyCountrySettings();
  countryStatus.textContent = `国界数据：${sourceLabel} · ${featureCount} 个国家/地区`;
}

async function loadSouthChinaSeaDashLine() {
  if (!countrySouthChinaSeaStatus) return;

  countrySouthChinaSeaStatus.textContent = '十段线数据：加载中…';

  try {
    const response = await fetchWithTimeout(SOUTH_CHINA_SEA_DASH_URL, 10000);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    const positions = [];
    let segmentCount = 0;

    const addLine = (line) => {
      if (!Array.isArray(line) || line.length < 2) return;

      segmentCount += 1;

      for (let i = 1; i < line.length; i += 1) {
        const start = line[i - 1];
        const end = line[i];
        if (!start || !end) continue;

        const startLon = Number(start[0]);
        const startLat = Number(start[1]);
        const endLon = Number(end[0]);
        const endLat = Number(end[1]);

        if (
          !Number.isFinite(startLon) ||
          !Number.isFinite(startLat) ||
          !Number.isFinite(endLon) ||
          !Number.isFinite(endLat)
        ) {
          continue;
        }

        const startPoint = lonLatToVec3(startLon, startLat, SOUTH_CHINA_SEA_DASH_RADIUS);
        const endPoint = lonLatToVec3(endLon, endLat, SOUTH_CHINA_SEA_DASH_RADIUS);

        positions.push(
          startPoint.x, startPoint.y, startPoint.z,
          endPoint.x, endPoint.y, endPoint.z
        );
      }
    };

    for (const feature of data.features || []) {
      const geometry = feature && feature.geometry;
      if (!geometry) continue;

      if (geometry.type === 'LineString') {
        addLine(geometry.coordinates);
      } else if (geometry.type === 'MultiLineString') {
        for (const line of geometry.coordinates || []) addLine(line);
      }
    }

    if (positions.length === 0) {
      throw new Error('十段线没有有效坐标');
    }

    if (countrySouthChinaSeaLine) {
      countryOverlay.remove(countrySouthChinaSeaLine);
      countrySouthChinaSeaLine.geometry.dispose();
      countrySouthChinaSeaLine.material.dispose();
    }

    countrySouthChinaSeaLine = createCountryBoundaryLine(
      positions,
      countrySettings.southChinaSeaColor,
      countrySettings.southChinaSeaOpacity,
      5
    );
    countrySouthChinaSeaLine.visible = countrySettings.southChinaSeaVisible;
    countryOverlay.add(countrySouthChinaSeaLine);
    countrySouthChinaSeaStatus.textContent = `十段线数据：${segmentCount} 段`;
  } catch (error) {
    console.warn('十段线数据加载失败', error);
    countrySouthChinaSeaStatus.textContent = '十段线数据：加载失败';
  }
}
function clearCountryOverlay() {
  for (const child of [...countryOverlay.children]) {
    if (
      child === countryProvinceLine ||
      child === highSpeedRailLine ||
      child === highSpeedRailFlow ||
      child === highSpeedRailStations ||
      child === stationTrafficBars ||
      child === worldPopulationHeatmap ||
      child === worldPopulationDensityPoints ||
      child === worldCityHotspots ||
      child === worldCityPopulationBars ||
      child === cloudLayer?.group ||
      child === communicationSatelliteLayer?.group
    ) {
      continue;
    }
    countryOverlay.remove(child);

    child.material?.map?.dispose();
    child.geometry?.dispose();
    child.material?.dispose();
  }

  countryWorldLine = null;
  countryChinaLine = null;
  countrySouthChinaSeaLine = null;
  countryLabels = [];
  countryOverlayLoaded = false;
}

function isChinaFeature(feature) {
  const properties = feature.properties || {};
  return (
    properties.ADM0_A3 === 'CHN' ||
    properties.ISO_A3 === 'CHN' ||
    properties.SOV_A3 === 'CHN' ||
    properties.ADMIN === 'China' ||
    properties.NAME === 'China'
  );
}

function isTaiwanFeature(feature) {
  const properties = feature.properties || {};
  return (
    properties.ADM0_A3 === 'TWN' ||
    properties.ISO_A3 === 'TWN' ||
    properties.SOV_A3 === 'TWN' ||
    properties.ADMIN === 'Taiwan' ||
    properties.NAME === 'Taiwan'
  );
}

function getCountryName(properties) {
  if (!properties) return '';

  const candidates = [properties.NAME_EN, properties.NAME, properties.ADMIN, properties.NAME_LONG];
  const name = candidates.find(
    (value) => typeof value === 'string' && value.trim() && value !== '-99'
  );

  return name ? name.trim() : '';
}

function getFeatureLabelPoint(feature) {
  const properties = feature.properties || {};
  const labelX = Number(properties.LABEL_X ?? properties.label_x);
  const labelY = Number(properties.LABEL_Y ?? properties.label_y);

  if (
    Number.isFinite(labelX) &&
    Number.isFinite(labelY) &&
    labelX >= -180 && labelX <= 180 &&
    labelY >= -90 && labelY <= 90
  ) {
    return { lon: labelX, lat: labelY };
  }

  const geometry = feature.geometry;
  if (!geometry) return null;

  let bestRing = null;

  const considerRing = (ring) => {
    if (Array.isArray(ring) && ring.length > (bestRing?.length || 0)) {
      bestRing = ring;
    }
  };

  if (geometry.type === 'Polygon') {
    considerRing(geometry.coordinates?.[0]);
  } else if (geometry.type === 'MultiPolygon') {
    for (const polygon of geometry.coordinates || []) {
      considerRing(polygon?.[0]);
    }
  }

  if (!bestRing || bestRing.length === 0) return null;

  let lonSum = 0;
  let latSum = 0;
  let count = 0;
  let previousLon = null;

  for (const coordinate of bestRing) {
    let lon = Number(coordinate[0]);
    const lat = Number(coordinate[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;

    if (previousLon !== null) {
      while (lon - previousLon > 180) lon -= 360;
      while (lon - previousLon < -180) lon += 360;
    }

    previousLon = lon;
    lonSum += lon;
    latSum += lat;
    count += 1;
  }

  if (count === 0) return null;

  let lon = lonSum / count;
  while (lon > 180) lon -= 360;
  while (lon < -180) lon += 360;

  return { lon, lat: latSum / count };
}

function forEachCountryRing(feature, callback) {
  const geometry = feature.geometry;
  if (!geometry) return;

  if (geometry.type === 'Polygon') {
    for (const ring of geometry.coordinates || []) callback(ring);
  } else if (geometry.type === 'MultiPolygon') {
    for (const polygon of geometry.coordinates || []) {
      for (const ring of polygon || []) callback(ring);
    }
  }
}

function addCountryRingSegments(ring, positions, seen, radius) {
  if (!Array.isArray(ring) || ring.length < 2) return;

  for (let i = 1; i < ring.length; i += 1) {
    const start = ring[i - 1];
    const end = ring[i];
    if (!start || !end) continue;

    const startLon = Number(start[0]);
    const startLat = Number(start[1]);
    const endLon = Number(end[0]);
    const endLat = Number(end[1]);

    if (
      !Number.isFinite(startLon) ||
      !Number.isFinite(startLat) ||
      !Number.isFinite(endLon) ||
      !Number.isFinite(endLat) ||
      Math.abs(endLon - startLon) > 180
    ) {
      continue;
    }

    const startKey = `${startLon.toFixed(4)},${startLat.toFixed(4)}`;
    const endKey = `${endLon.toFixed(4)},${endLat.toFixed(4)}`;
    if (startKey === endKey) continue;

    const edgeKey = startKey < endKey
      ? `${startKey}|${endKey}`
      : `${endKey}|${startKey}`;

    if (seen.has(edgeKey)) continue;
    seen.add(edgeKey);

    const startPoint = lonLatToVec3(startLon, startLat, radius);
    const endPoint = lonLatToVec3(endLon, endLat, radius);
    positions.push(
      startPoint.x, startPoint.y, startPoint.z,
      endPoint.x, endPoint.y, endPoint.z
    );
  }
}

function createCountryBoundaryLine(positions, color, opacity, renderOrder) {
  const filteredPositions = [];
  const flatPositions = [];

  for (let i = 0; i + 5 < positions.length; i += 6) {
    const x1 = positions[i];
    const y1 = positions[i + 1];
    const z1 = positions[i + 2];
    const x2 = positions[i + 3];
    const y2 = positions[i + 4];
    const z2 = positions[i + 5];

    const r1 = Math.sqrt(x1 * x1 + y1 * y1 + z1 * z1) || 1;
    const r2 = Math.sqrt(x2 * x2 + y2 * y2 + z2 * z2) || 1;
    const lat1 = Math.asin(y1 / r1) / DEG2RAD;
    const lat2 = Math.asin(y2 / r2) / DEG2RAD;
    const lon1 = wrapLongitudeDelta(Math.atan2(-z1, x1) / DEG2RAD - GLOBE_LON_OFFSET);
    const lon2 = wrapLongitudeDelta(Math.atan2(-z2, x2) / DEG2RAD - GLOBE_LON_OFFSET);

    // Split at the curved seam so no boundary segment spans the whole map.
    appendMorphLineSegment(
      filteredPositions,
      flatPositions,
      lon1,
      lat1,
      lon2,
      lat2,
      (r1 + r2) * 0.5,
      0.0015
    );
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(filteredPositions, 3)
  );
  geometry.setAttribute(
    'aFlatPosition',
    new THREE.Float32BufferAttribute(flatPositions, 3)
  );

  const material = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    depthTest: true,
    toneMapped: false
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMorph = gradientUniforms.uMorph;
    shader.uniforms.uSplit = gradientUniforms.uSplit;
    Object.assign(shader.uniforms, countryLightingUniforms);

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uMorph;
      uniform float uSplit;
      attribute vec3 aFlatPosition;
      varying vec3 vCountryLightNormal;
      varying vec3 vCountryWorldPosition;
      varying float vCountrySphereY;`
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vec3 flatPosition = aFlatPosition;
      transformed = mix(position, flatPosition, uMorph);
      vCountryLightNormal = normalize(mat3(modelMatrix) * position);
      vCountryWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
      vCountrySphereY = normalize(position).y;`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform vec3 uCountrySunDirection;
      uniform float uCountryLightStrength;
      uniform float uCountryLightAmbient;
      uniform float uMorph;
      varying vec3 vCountryLightNormal;
      varying vec3 vCountryWorldPosition;
      varying float vCountrySphereY;`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float countryDotNL = dot(normalize(vCountryLightNormal), normalize(uCountrySunDirection));
      float countryNdotL = max(countryDotNL, 0.0);
      float countryShaded = mix(uCountryLightAmbient, 1.0, pow(countryNdotL, 0.72));
      float countryLightFactor = mix(0.94, countryShaded, uCountryLightStrength);
      float countryNightFade = smoothstep(-0.08, 0.22, countryDotNL);
      countryLightFactor *= mix(0.035, 1.0, countryNightFade);
      countryLightFactor = mix(
        countryLightFactor,
        1.0,
        smoothstep(0.35, 0.65, uMorph)
      );
      float flatOverlayGain = mix(
        1.0,
        0.50,
        smoothstep(0.15, 0.85, uMorph)
      );
      diffuseColor.rgb *=
        clamp(countryLightFactor, 0.004, 1.0) * flatOverlayGain;
      vec3 countryViewDirection = normalize(cameraPosition - vCountryWorldPosition);
      float countryFacing = dot(normalize(vCountryLightNormal), countryViewDirection);
      float countryLimbFade = smoothstep(0.03, 0.18, countryFacing);
      countryLimbFade = mix(
        1.0,
        countryLimbFade,
        1.0 - smoothstep(0.02, 0.35, uMorph)
      );
      diffuseColor.a *= countryLimbFade;
      float antarcticaMask = 1.0 - smoothstep(-0.8660, -0.8387, vCountrySphereY);
      diffuseColor.a *= 1.0 - smoothstep(0.02, 0.70, uMorph) * antarcticaMask;`
    );
  };
  material.customProgramCacheKey = () => 'country-line-morph-light-v9';

  const line = new THREE.LineSegments(geometry, material);
  line.renderOrder = renderOrder;
  line.frustumCulled = false;
  return line;
}
function createCountryLabelMesh(text, point, labelRank) {
  const { texture, aspect } = createCountryLabelTexture(text);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    color: countrySettings.labelColor,
    transparent: true,
    opacity: countrySettings.labelOpacity,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    alphaTest: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    toneMapped: false
  });
  const geometry = new THREE.PlaneGeometry(1, 1);
  const mesh = new THREE.Mesh(geometry, material);

  mesh.position.copy(lonLatToVec3(point.lon, point.lat, COUNTRY_LABEL_RADIUS));
  orientCountryLabelToSphere(mesh, point.lon, point.lat);
  mesh.renderOrder = 6;
  mesh.userData.labelRank = labelRank;
  mesh.userData.aspect = aspect;
  mesh.userData.countryName = text;
  mesh.userData.latitude = point.lat;
  mesh.userData.spherePosition = mesh.position.clone();
  mesh.userData.sphereQuaternion = mesh.quaternion.clone();
  mesh.userData.flatPosition = new THREE.Vector3(
    lonToFlatX(point.lon, point.lat),
    latToFlatY(point.lat),
    0.0035
  );
  mesh.userData.flatQuaternion = new THREE.Quaternion();
  mesh.frustumCulled = false;
  return mesh;
}

function orientCountryLabelToSphere(mesh, lon, lat) {
  const phi = (90 - lat) * DEG2RAD;
  const theta = (lon + GLOBE_LON_OFFSET) * DEG2RAD;
  const radial = mesh.position.clone().normalize();
  const north = new THREE.Vector3(
    -Math.cos(phi) * Math.cos(theta),
    Math.sin(phi),
    Math.cos(phi) * Math.sin(theta)
  );

  north.addScaledVector(radial, -north.dot(radial));

  if (north.lengthSq() < 1e-8) {
    north.set(0, 1, 0).addScaledVector(radial, -radial.y);
  }

  north.normalize();

  const east = new THREE.Vector3().crossVectors(north, radial).normalize();
  const basis = new THREE.Matrix4().makeBasis(east, north, radial);
  mesh.quaternion.setFromRotationMatrix(basis);
}

function createCountryLabelTexture(text) {
  const canvas = document.createElement('canvas');
  let context = canvas.getContext('2d');
  const fontFamily = '"Segoe UI", "Arial", sans-serif';
  let fontSize = COUNTRY_LABEL_FONT_SIZE;

  context.font = `600 ${fontSize}px ${fontFamily}`;
  const measuredWidth = context.measureText(text).width;

  if (measuredWidth > 480) {
    fontSize = Math.max(24, Math.floor(fontSize * 480 / measuredWidth));
  }

  context.font = `600 ${fontSize}px ${fontFamily}`;
  const textWidth = Math.ceil(context.measureText(text).width);
  const width = Math.max(64, Math.min(512, textWidth + 24));
  const height = COUNTRY_LABEL_CANVAS_HEIGHT;

  canvas.width = width;
  canvas.height = height;

  context = canvas.getContext('2d');
  context.clearRect(0, 0, width, height);
  context.font = `600 ${fontSize}px ${fontFamily}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#ffffff';
  context.fillText(text, width / 2, height / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  return { texture, aspect: width / height };
}
function createFlatOceanBase() {
  const fadeWidthUniform = { value: flatOceanSettings.fadeWidth };
  // This is the dedicated solid-color ocean behind the unwrapped map. It
  // intentionally has no texture: the textured ocean belongs to the morphing
  // globe geometry above it.
  const material = new THREE.MeshPhysicalMaterial({
    color: flatOceanSettings.color,
    transparent: true,
    dithering: true,
    alphaTest: 0.002,
    depthWrite: false,
    depthTest: true,
    roughness: materialSettings.ocean.roughness,
    metalness: 0,
    specularIntensity: materialSettings.ocean.specularIntensity,
    specularColor: 0xd8ecff,
    envMapIntensity: materialSettings.ocean.reflectionIntensity
  });
  material.userData.flatOceanFadeWidthUniform = fadeWidthUniform;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFlatOceanFadeWidth = fadeWidthUniform;
    shader.uniforms.uSpecularLightDirection =
      specularLightingUniforms.uSpecularLightDirection;
    shader.uniforms.uUseVirtualSpecular =
      specularLightingUniforms.uUseVirtualSpecular;
    shader.uniforms.uMorph = gradientUniforms.uMorph;
    injectAttackReflection(shader);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vFlatOceanCoord;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFlatOceanCoord = position.xy;`
      );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform vec3 uSpecularLightDirection;
      uniform float uUseVirtualSpecular;
      uniform float uMorph;
      uniform float uFlatOceanFadeWidth;
      varying vec2 vFlatOceanCoord;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      vec2 flatOceanDelta =
        abs(vFlatOceanCoord) - vec2(1.0, ${FLAT_MAP_HALF_HEIGHT.toFixed(6)});
      float flatOceanOutside =
        length(max(flatOceanDelta, vec2(0.0))) +
        min(max(flatOceanDelta.x, flatOceanDelta.y), 0.0);
      float flatOceanFade = 1.0 - smoothstep(
        0.0,
        max(uFlatOceanFadeWidth, 0.0001),
        flatOceanOutside
      );
      float flatOceanNoise =
        fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) *
          43758.5453) - 0.5;
      flatOceanFade += flatOceanNoise * 0.004 *
        smoothstep(0.0, 0.04, flatOceanFade);
      diffuseColor.a *= clamp(flatOceanFade, 0.0, 1.0);`
    );

    const directLightDotPattern =
      /float\s+dotNL\s*=\s*saturate\s*\(\s*dot\s*\(\s*geometryNormal\s*,\s*directLight\.direction\s*\)\s*\)\s*;/;
    const specularChunk = injectVirtualSpecular(
      THREE.ShaderChunk.lights_physical_pars_fragment
    ).replace(
      directLightDotPattern,
      `float dotNL = saturate(dot(geometryNormal, directLight.direction));
      dotNL = mix(dotNL, 1.0, smoothstep(0.35, 0.65, uMorph));`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_pars_fragment>',
      specularChunk
    );
  };
  material.customProgramCacheKey = () => 'flat-ocean-specular-v6';

  const plane = new THREE.Mesh(new THREE.PlaneGeometry(14.0, 14.0), material);
  plane.position.set(0, 0, -0.02);
  plane.renderOrder = -10;
  plane.frustumCulled = false;

  return plane;
}

function createFlatGridPlane() {
  const texture = new THREE.TextureLoader().load(
    `${encodeURI('./tex/网格.png')}?v=flat-grid-1`,
    () => {
      texture.userData.ready = true;
      texture.needsUpdate = true;
    },
    undefined,
    (error) => {
      console.warn('平面网格贴图加载失败', error);
    }
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.userData.ready = false;

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    dithering: true,
    alphaTest: 0.002,
    opacity: 0,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vFlatGridCoord;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFlatGridCoord = position.xy;`
      );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      varying vec2 vFlatGridCoord;`
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      vec2 flatGridDelta =
        abs(vFlatGridCoord) - vec2(1.0, ${FLAT_MAP_HALF_HEIGHT.toFixed(6)});
      float flatGridOutside =
        length(max(flatGridDelta, vec2(0.0))) +
        min(max(flatGridDelta.x, flatGridDelta.y), 0.0);
      float flatGridFade =
        1.0 - smoothstep(0.0, 6.0, flatGridOutside);
      float flatGridNoise =
        fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) *
          43758.5453) - 0.5;
      flatGridFade += flatGridNoise * 0.004 *
        smoothstep(0.0, 0.04, flatGridFade);
      diffuseColor.a *= clamp(flatGridFade, 0.0, 1.0);`
    );
  };
  material.customProgramCacheKey = () => 'flat-grid-tiled-v1';

  const plane = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), material);
  material.color.set(flatGridSettings.color);
  plane.position.set(0, 0, -0.012);
  // Draw after both ocean layers, but keep it behind the opaque land
  // surface so the grid never covers continents.
  plane.renderOrder = 4;
  plane.frustumCulled = false;
  plane.visible = false;
  return plane;
}
function applyFlatGridSettings() {
  if (!flatGridPlane) return;
  const size = clampLightValue(Number(flatGridSettings.size) || 3.2, 0.1, 8);
  const color = /^#[0-9a-f]{6}$/i.test(flatGridSettings.color)
    ? flatGridSettings.color
    : '#ffffff';
  const opacity = clampLightValue(Number(flatGridSettings.opacity), 0, 1);

  flatGridSettings.size = size;
  flatGridSettings.color = color;
  flatGridSettings.opacity = opacity;
  const repeat = 14 / size;
  flatGridPlane.material.map.repeat.set(repeat, repeat);
  flatGridPlane.material.color.set(color);
  flatGridSizeInput.value = String(size);
  flatGridSizeValue.textContent = size.toFixed(1);
  flatGridColorInput.value = color;
  flatGridOpacityInput.value = String(opacity);
  flatGridOpacityValue.textContent = `${Math.round(opacity * 100)}%`;
}
function syncFlatOceanPanel() {
  if (!flatOceanColorInput) return;
  flatOceanColorInput.value = flatOceanSettings.color;
  flatOceanOpacityInput.value = String(flatOceanSettings.opacity);
  flatOceanOpacityValue.textContent =
    `${Math.round(flatOceanSettings.opacity * 100)}%`;
  flatOceanFadeInput.value = String(flatOceanSettings.fadeWidth);
  flatOceanFadeValue.textContent = flatOceanSettings.fadeWidth.toFixed(1);
  flatOceanEdgeFadeInput.value = String(flatOceanSettings.edgeFade);
  flatOceanEdgeFadeValue.textContent =
    `${Math.round(flatOceanSettings.edgeFade * 100)}%`;
}

function applyFlatOceanSettings() {
  flatOceanSettings = sanitizeFlatOceanSettings(flatOceanSettings);
  if (flatOceanBase) {
    flatOceanBase.material.color.set(flatOceanSettings.color);
    const fadeUniform = flatOceanBase.material.userData.flatOceanFadeWidthUniform;
    if (fadeUniform) fadeUniform.value = flatOceanSettings.fadeWidth;
  }
  gradientUniforms.uOceanMapEdgeFade.value = flatOceanSettings.edgeFade;
  updateOceanDetailLayer();
  syncFlatOceanPanel();
}

function updateFlatOceanBaseAppearance(mesh = flatOceanBase) {
  if (!mesh) return;
  const stops = [...oceanStops].sort((a, b) => a.position - b.position);
  const globeOceanColor = stops[0]?.color || '#000000';
  baseGlobeMaterial.color.set(globeOceanColor);
  mesh.material.color.set(flatOceanSettings.color);
  const fadeUniform = mesh.material.userData.flatOceanFadeWidthUniform;
  if (fadeUniform) fadeUniform.value = flatOceanSettings.fadeWidth;
}
function updateFlatOceanBaseMaterial() {
  if (!flatOceanBase) return;

  flatOceanBase.material.roughness = materialSettings.ocean.roughness;
  flatOceanBase.material.specularIntensity = materialSettings.ocean.specularIntensity;
  flatOceanBase.material.envMapIntensity = materialSettings.ocean.reflectionIntensity;
}

function setOceanTileMeshesVisible(visible) {
  if (oceanTileMeshesVisible === visible) return;
  oceanTileMeshesVisible = visible;
  if (!tileGlobe) return;

  for (const object of tileGlobe.meshes.values()) {
    const oceanMesh = object.userData?.oceanMesh;
    if (oceanMesh) oceanMesh.visible = visible;
  }
}

function updateOceanDetailLayer() {
  const morph = clamp01(gradientUniforms.uMorph.value);
  const baseReveal = THREE.MathUtils.smoothstep(morph, 0.12, 0.55);

  // Keep the textured ocean on the same morphing geometry through the full
  // transition. The large base plane below only extends the ocean beyond the
  // world rectangle and fades into it.
  setOceanTileMeshesVisible(true);
  oceanTileDetailUniform.value = 1;

  updateFlatOceanBaseAppearance();
  flatOceanBase.visible = morph > 0.08;
  flatOceanBase.material.opacity =
    baseReveal * flatOceanSettings.opacity;
  flatOceanBase.position.z = -0.02 - (1 - morph) * 2.5;

  flatGridPlane.visible =
    morph > 0.12 &&
    Boolean(flatGridPlane.material.map?.userData?.ready);
  flatGridPlane.material.opacity = baseReveal * flatGridSettings.opacity;
  flatGridPlane.position.z = -0.012 - (1 - morph) * 2.5;


}
function createEmptyLandMaskTexture() {
  const texture = new THREE.DataTexture(
    new Uint8Array([0, 0, 0, 255]),
    1,
    1,
    THREE.RGBAFormat
  );
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

async function fetchWithTimeout(url, timeout = 15000) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);

  try {
    return await fetch(url, {
      credentials: 'omit',
      signal: controller.signal
    });
  } finally {
    window.clearTimeout(timer);
  }
}
async function loadLandBoundaryMask() {
  if (gradientUniforms.uUseLandMask.value > 0.5) return;

  maskStatus.textContent = '海陆边界：加载中…';

  const width = Math.min(4096, renderer.capabilities.maxTextureSize);
  const height = Math.max(
    256,
    Math.min(2048, Math.floor(width / 2))
  );

  let geoJson = null;
  let label = '';

  for (const source of LAND_BOUNDARY_URLS) {
    try {
      const response = await fetchWithTimeout(source.url);
      if (!response.ok) continue;

      const data = await response.json();
      if (data && Array.isArray(data.features)) {
        geoJson = data;
        label = source.label;
        break;
      }
    } catch (error) {
      console.warn('海陆边界数据加载失败', source.url, error);
    }
  }

  if (!geoJson) {
    maskStatus.textContent = '海陆边界：加载失败，使用颜色识别';
    waterThresholdInput.disabled = false;
    return;
  }

  maskStatus.textContent = `海陆边界：${label} · 正在生成掩膜…`;
  await new Promise((resolve) => window.setTimeout(resolve, 0));

  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = width;
  maskCanvas.height = height;

  const context = maskCanvas.getContext('2d');
  context.fillStyle = '#000000';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#ffffff';
  drawLandGeoJson(context, geoJson, width, height);

  const texture = new THREE.CanvasTexture(maskCanvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;

  gradientUniforms.uLandMask.value = texture;
  gradientUniforms.uUseLandMask.value = 1;
  waterThresholdInput.disabled = true;
  waterThresholdValue.textContent = '边界数据';
  maskStatus.textContent = `海陆边界：${label} · ${width}×${height}`;
}

function drawLandGeoJson(context, geoJson, width, height) {
  for (const feature of geoJson.features) {
    const geometry = feature && feature.geometry;
    if (!geometry) continue;

    if (geometry.type === 'Polygon') {
      drawLandPolygon(context, geometry.coordinates, width, height);
    } else if (geometry.type === 'MultiPolygon') {
      for (const polygon of geometry.coordinates) {
        drawLandPolygon(context, polygon, width, height);
      }
    }
  }
}

function drawLandPolygon(context, rings, width, height) {
  const unwrapped = rings.map((ring) => unwrapRing(ring, width, height));

  for (const shift of [-width, 0, width]) {
    context.save();
    context.translate(shift, 0);
    context.beginPath();

    for (const ring of unwrapped) {
      if (ring.length < 3) continue;

      context.moveTo(ring[0].x, ring[0].y);

      for (let i = 1; i < ring.length; i += 1) {
        context.lineTo(ring[i].x, ring[i].y);
      }

      context.closePath();
    }

    context.fill('evenodd');
    context.restore();
  }
}

function unwrapRing(ring, width, height) {
  const points = [];
  let previousLon = null;

  for (const coordinate of ring) {
    let lon = coordinate[0];
    const lat = coordinate[1];

    if (previousLon !== null) {
      while (lon - previousLon > 180) lon -= 360;
      while (lon - previousLon < -180) lon += 360;
    }

    previousLon = lon;

    points.push({
      x: ((lon + 180) / 360) * width,
      y: ((90 - lat) / 180) * height
    });
  }

  return points;
}
function createGradientLutTexture() {
  const lutCanvas = document.createElement('canvas');
  lutCanvas.width = GRADIENT_LUT_SIZE;
  lutCanvas.height = 1;

  const context = lutCanvas.getContext('2d');
  context.fillStyle = '#000000';
  context.fillRect(0, 0, lutCanvas.width, 1);

  const texture = new THREE.CanvasTexture(lutCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;

  return { canvas: lutCanvas, context, texture };
}

function cloneGradientStops(stops) {
  return stops.map((stop) => ({
    position: stop.position,
    color: stop.color
  }));
}

function createOpacityLutTexture() {
  const lutCanvas = document.createElement('canvas');
  lutCanvas.width = GRADIENT_LUT_SIZE;
  lutCanvas.height = 1;
  const context = lutCanvas.getContext('2d');
  context.fillStyle = '#000000';
  context.fillRect(0, 0, lutCanvas.width, 1);

  const texture = new THREE.CanvasTexture(lutCanvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return { canvas: lutCanvas, context, texture };
}

function cloneWorldHeatmapAlphaStops(stops) {
  const source = Array.isArray(stops) && stops.length >= 2
    ? stops
    : DEFAULT_WORLD_HEATMAP_ALPHA_STOPS;
  return source
    .map((stop) => ({
      position: clamp01(stop.position),
      opacity: clamp01(stop.opacity)
    }))
    .sort((a, b) => a.position - b.position);
}

function sanitizeWorldHeatmapAlphaStops(stops, fallback) {
  if (!Array.isArray(stops) || stops.length < 2) {
    return cloneWorldHeatmapAlphaStops(fallback);
  }
  const cleaned = stops
    .filter((stop) =>
      Number.isFinite(Number(stop?.position)) &&
      Number.isFinite(Number(stop?.opacity))
    )
    .slice(0, MAX_GRADIENT_STOPS)
    .map((stop) => ({
      position: clamp01(stop.position),
      opacity: clamp01(stop.opacity)
    }))
    .sort((a, b) => a.position - b.position);
  return cleaned.length >= 2
    ? cleaned
    : cloneWorldHeatmapAlphaStops(fallback);
}

function drawOpacityGradientLut(lut, stops) {
  const sorted = cloneWorldHeatmapAlphaStops(stops);
  const points = sorted.slice();
  if (points[0].position > 0) {
    points.unshift({ position: 0, opacity: points[0].opacity });
  }
  if (points[points.length - 1].position < 1) {
    points.push({
      position: 1,
      opacity: points[points.length - 1].opacity
    });
  }

  const gradient = lut.context.createLinearGradient(
    0,
    0,
    lut.canvas.width,
    0
  );
  let previous = -1;
  for (const point of points) {
    let position = clamp01(point.position);
    if (position <= previous) {
      position = Math.min(1, previous + 0.0001);
    }
    if (position <= previous) continue;
    const value = Math.round(clamp01(point.opacity) * 255);
    gradient.addColorStop(
      position,
      `rgb(${value}, ${value}, ${value})`
    );
    previous = position;
  }

  lut.context.clearRect(0, 0, lut.canvas.width, 1);
  lut.context.fillStyle = gradient;
  lut.context.fillRect(0, 0, lut.canvas.width, 1);
  lut.texture.needsUpdate = true;
}

function interpolateWorldHeatmapAlphaAt(position) {
  const sorted = [...worldHeatmapAlphaStops].sort(
    (a, b) => a.position - b.position
  );
  if (sorted.length === 0) return 0.5;
  if (position <= sorted[0].position) return sorted[0].opacity;
  if (position >= sorted[sorted.length - 1].position) {
    return sorted[sorted.length - 1].opacity;
  }
  for (let index = 0; index < sorted.length - 1; index += 1) {
    const left = sorted[index];
    const right = sorted[index + 1];
    if (position <= right.position) {
      const span = right.position - left.position;
      const amount = span > 0
        ? (position - left.position) / span
        : 0;
      return THREE.MathUtils.lerp(left.opacity, right.opacity, amount);
    }
  }
  return sorted[sorted.length - 1].opacity;
}

function renderWorldHeatmapAlphaEditor() {
  if (!worldHeatmapAlphaBar || !worldHeatmapAlphaHandles) return;
  worldHeatmapAlphaStops.sort((a, b) => a.position - b.position);
  if (!worldHeatmapAlphaStops.includes(selectedWorldHeatmapAlphaStop)) {
    selectedWorldHeatmapAlphaStop =
      worldHeatmapAlphaStops[1] || worldHeatmapAlphaStops[0];
  }

  const cssStops = worldHeatmapAlphaStops.map((stop) =>
    `rgba(255, 255, 255, ${clamp01(stop.opacity)}) ${stop.position * 100}%`
  ).join(', ');
  worldHeatmapAlphaBar.style.backgroundImage =
    `linear-gradient(90deg, ${cssStops}), ` +
    'repeating-conic-gradient(#173049 0 25%, #07111f 0 50%)';
  worldHeatmapAlphaBar.style.backgroundSize = 'auto, 12px 12px';

  worldHeatmapAlphaHandles.replaceChildren();
  for (const stop of worldHeatmapAlphaStops) {
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className =
      'gradient-handle' +
      (stop === selectedWorldHeatmapAlphaStop ? ' active' : '');
    handle.style.left = `${stop.position * 100}%`;
    const gray = Math.round(clamp01(stop.opacity) * 255);
    handle.style.background = `rgb(${gray}, ${gray}, ${gray})`;
    handle.title =
      `${Math.round(stop.position * 100)}% · ` +
      `${Math.round(stop.opacity * 100)}%`;
    handle.setAttribute(
      'aria-label',
      `人口热力透明度节点 ${Math.round(stop.position * 100)}%，` +
      `透明度 ${Math.round(stop.opacity * 100)}%`
    );
    handle.addEventListener('pointerdown', (event) => {
      beginWorldHeatmapAlphaDrag(event, stop);
    });
    worldHeatmapAlphaHandles.append(handle);
  }

  worldHeatmapAlphaAddStopButton.disabled =
    worldHeatmapAlphaStops.length >= MAX_GRADIENT_STOPS;
  syncWorldHeatmapAlphaEditor();
}

function syncWorldHeatmapAlphaEditor() {
  const stop = selectedWorldHeatmapAlphaStop;
  worldHeatmapAlphaDeleteStopButton.disabled =
    worldHeatmapAlphaStops.length <= 2;
  if (!stop) {
    worldHeatmapAlphaSelectedPosition.disabled = true;
    worldHeatmapAlphaSelectedOpacity.disabled = true;
    worldHeatmapAlphaSelectedPositionValue.textContent = '';
    worldHeatmapAlphaSelectedOpacityValue.textContent = '';
    return;
  }
  worldHeatmapAlphaSelectedPosition.disabled = false;
  worldHeatmapAlphaSelectedOpacity.disabled = false;
  worldHeatmapAlphaSelectedPosition.value = String(stop.position);
  worldHeatmapAlphaSelectedPositionValue.textContent =
    `${Math.round(stop.position * 100)}%`;
  worldHeatmapAlphaSelectedOpacity.value = String(stop.opacity);
  worldHeatmapAlphaSelectedOpacityValue.textContent =
    `${Math.round(stop.opacity * 100)}%`;
}

function commitWorldHeatmapAlphaGradient({ save = true } = {}) {
  drawOpacityGradientLut(worldHeatmapAlphaLut, worldHeatmapAlphaStops);
  applyWorldCityPopulationSettings();
  renderWorldHeatmapAlphaEditor();
  if (save) saveWorldCityPopulationSettings();
}

function beginWorldHeatmapAlphaDrag(event, stop) {
  event.preventDefault();
  selectedWorldHeatmapAlphaStop = stop;
  renderWorldHeatmapAlphaEditor();
  const rect = worldHeatmapAlphaBar.getBoundingClientRect();
  const onMove = (moveEvent) => {
    stop.position = clamp01((moveEvent.clientX - rect.left) / rect.width);
    commitWorldHeatmapAlphaGradient({ save: false });
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    commitWorldHeatmapAlphaGradient();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp, { once: true });
  window.addEventListener('pointercancel', onUp, { once: true });
}

function addWorldHeatmapAlphaStop(position = 0.5) {
  if (worldHeatmapAlphaStops.length >= MAX_GRADIENT_STOPS) return;
  const safePosition = clamp01(position);
  worldHeatmapAlphaStops.push({
    position: safePosition,
    opacity: interpolateWorldHeatmapAlphaAt(safePosition)
  });
  selectedWorldHeatmapAlphaStop =
    worldHeatmapAlphaStops[worldHeatmapAlphaStops.length - 1];
  commitWorldHeatmapAlphaGradient();
}

function addWorldHeatmapAlphaStopAtLargestGap() {
  const sorted = [...worldHeatmapAlphaStops].sort(
    (a, b) => a.position - b.position
  );
  let bestPosition = 0.5;
  let bestGap = -1;
  for (let index = 0; index < sorted.length - 1; index += 1) {
    const gap = sorted[index + 1].position - sorted[index].position;
    if (gap > bestGap) {
      bestGap = gap;
      bestPosition = (sorted[index].position + sorted[index + 1].position) / 2;
    }
  }
  addWorldHeatmapAlphaStop(bestPosition);
}

function removeSelectedWorldHeatmapAlphaStop() {
  if (worldHeatmapAlphaStops.length <= 2) return;
  const index = worldHeatmapAlphaStops.indexOf(
    selectedWorldHeatmapAlphaStop
  );
  if (index < 0) return;
  worldHeatmapAlphaStops.splice(index, 1);
  selectedWorldHeatmapAlphaStop =
    worldHeatmapAlphaStops[Math.min(index, worldHeatmapAlphaStops.length - 1)];
  commitWorldHeatmapAlphaGradient();
}

function clamp01(value) {
  return Math.max(0, Math.min(1, Number(value) || 0));
}

function drawGradientLut(lut, stops) {
  const sorted = [...stops]
    .map((stop) => ({
      position: clamp01(stop.position),
      color: stop.color
    }))
    .sort((a, b) => a.position - b.position);

  const points = sorted.slice();

  if (points.length > 0 && points[0].position > 0) {
    points.unshift({ position: 0, color: points[0].color });
  }

  if (points.length > 0 && points[points.length - 1].position < 1) {
    points.push({
      position: 1,
      color: points[points.length - 1].color
    });
  }

  const gradient = lut.context.createLinearGradient(
    0,
    0,
    lut.canvas.width,
    0
  );

  let previous = -1;

  for (const point of points) {
    let position = clamp01(point.position);

    if (position <= previous) {
      position = Math.min(1, previous + 0.0001);
    }

    if (position <= previous) continue;

    gradient.addColorStop(position, point.color);
    previous = position;
  }

  if (previous < 0) {
    gradient.addColorStop(0, '#000000');
    gradient.addColorStop(1, '#000000');
  }

  lut.context.clearRect(0, 0, lut.canvas.width, 1);
  lut.context.fillStyle = gradient;
  lut.context.fillRect(0, 0, lut.canvas.width, 1);
  lut.texture.needsUpdate = true;
}

function syncGradientUniforms() {
  drawGradientLut(landLut, landStops);
  drawGradientLut(oceanLut, oceanStops);
  drawGradientLut(haloImageLut, imageHaloStops);
  drawGradientLut(worldHeatmapLut, worldHeatmapStops);
  drawOpacityGradientLut(worldHeatmapAlphaLut, worldHeatmapAlphaStops);

  const strength = Number(gradientStrengthInput.value);
  gradientUniforms.uGradientStrength.value = gradientEnabled ? strength : 0;
  gradientUniforms.uWaterThreshold.value = Number(waterThresholdInput.value);

  gradientStrengthValue.textContent = `${Math.round(strength * 100)}%`;
  if (gradientUniforms.uUseLandMask.value < 0.5) {
    waterThresholdValue.textContent = Number(waterThresholdInput.value).toFixed(3);
  }

  addLandStopButton.disabled = landStops.length >= MAX_GRADIENT_STOPS;
  addOceanStopButton.disabled = oceanStops.length >= MAX_GRADIENT_STOPS;
  updateFlatOceanBaseAppearance(flatOceanBase);
  scheduleSaveSurfaceSettings();
}

function getStopsForKind(kind) {
  if (kind === 'land') return landStops;
  if (kind === 'ocean') return oceanStops;
  if (kind === 'haloImage') return imageHaloStops;
  if (kind === 'attackLine') return attackLineStops;
  if (kind === 'attackFlow') return attackFlowStops;
  if (kind === 'shield') return shieldStops;
  if (kind === 'worldHeatmap') return worldHeatmapStops;
  return populationSettings.gradientStops;
}

function getGradientBar(kind) {
  if (kind === 'land') return landGradientBar;
  if (kind === 'ocean') return oceanGradientBar;
  if (kind === 'haloImage') return imageHaloGradientBar;
  if (kind === 'attackLine') return attackLineGradientBar;
  if (kind === 'attackFlow') return attackFlowGradientBar;
  if (kind === 'shield') return attackShieldGradientBar;
  if (kind === 'worldHeatmap') return worldHeatmapGradientBar;
  return populationGradientBar;
}

function getGradientHandles(kind) {
  if (kind === 'land') return landGradientHandles;
  if (kind === 'ocean') return oceanGradientHandles;
  if (kind === 'haloImage') return imageHaloGradientHandles;
  if (kind === 'attackLine') return attackLineGradientHandles;
  if (kind === 'attackFlow') return attackFlowGradientHandles;
  if (kind === 'shield') return attackShieldGradientHandles;
  if (kind === 'worldHeatmap') return worldHeatmapGradientHandles;
  return populationGradientHandles;
}

function getSelectedStop(kind) {
  if (kind === 'land') return selectedLandStop;
  if (kind === 'ocean') return selectedOceanStop;
  if (kind === 'haloImage') return selectedImageHaloStop;
  if (kind === 'attackLine') return selectedAttackLineStop;
  if (kind === 'attackFlow') return selectedAttackFlowStop;
  if (kind === 'shield') return selectedShieldStop;
  if (kind === 'worldHeatmap') return selectedWorldHeatmapStop;
  return selectedPopulationStop;
}

function setSelectedStop(kind, stop) {
  if (kind === 'land') {
    selectedLandStop = stop;
  } else if (kind === 'ocean') {
    selectedOceanStop = stop;
  } else if (kind === 'haloImage') {
    selectedImageHaloStop = stop;
  } else if (kind === 'attackLine') {
    selectedAttackLineStop = stop;
  } else if (kind === 'attackFlow') {
    selectedAttackFlowStop = stop;
  } else if (kind === 'shield') {
    selectedShieldStop = stop;
  } else if (kind === 'worldHeatmap') {
    selectedWorldHeatmapStop = stop;
  } else {
    selectedPopulationStop = stop;
  }
}

function renderGradientEditor() {
  landStops.sort((a, b) => a.position - b.position);
  oceanStops.sort((a, b) => a.position - b.position);
  imageHaloStops.sort((a, b) => a.position - b.position);
  populationSettings.gradientStops.sort((a, b) => a.position - b.position);
  attackLineStops.sort((a, b) => a.position - b.position);
  attackFlowStops.sort((a, b) => a.position - b.position);
  shieldStops.sort((a, b) => a.position - b.position);
  worldHeatmapStops.sort((a, b) => a.position - b.position);

  if (!landStops.includes(selectedLandStop)) {
    selectedLandStop = landStops[Math.min(1, landStops.length - 1)] || landStops[0];
  }

  if (!oceanStops.includes(selectedOceanStop)) {
    selectedOceanStop = oceanStops[Math.min(1, oceanStops.length - 1)] || oceanStops[0];
  }

  if (!imageHaloStops.includes(selectedImageHaloStop)) {
    selectedImageHaloStop =
      imageHaloStops[Math.min(1, imageHaloStops.length - 1)] ||
      imageHaloStops[0];
  }

  if (!attackLineStops.includes(selectedAttackLineStop)) {
    selectedAttackLineStop =
      attackLineStops[Math.min(1, attackLineStops.length - 1)] ||
      attackLineStops[0];
  }
  if (!attackFlowStops.includes(selectedAttackFlowStop)) {
    selectedAttackFlowStop =
      attackFlowStops[Math.min(1, attackFlowStops.length - 1)] ||
      attackFlowStops[0];
  }
  if (!shieldStops.includes(selectedShieldStop)) {
    selectedShieldStop =
      shieldStops[Math.min(1, shieldStops.length - 1)] ||
      shieldStops[0];
  }
  if (!worldHeatmapStops.includes(selectedWorldHeatmapStop)) {
    selectedWorldHeatmapStop =
      worldHeatmapStops[Math.min(1, worldHeatmapStops.length - 1)] ||
      worldHeatmapStops[0];
  }
  if (!populationSettings.gradientStops.includes(selectedPopulationStop)) {
    selectedPopulationStop =
      populationSettings.gradientStops[
        Math.min(1, populationSettings.gradientStops.length - 1)
      ] || populationSettings.gradientStops[0];
  }

  renderGradientBar('land');
  renderGradientBar('ocean');
  renderGradientBar('haloImage');
  renderGradientBar('population');
  renderGradientBar('attackLine');
  renderGradientBar('attackFlow');
  renderGradientBar('shield');
  renderGradientBar('worldHeatmap');
  syncStopEditor('land');
  syncStopEditor('ocean');
  syncStopEditor('haloImage');
  syncStopEditor('population');
  syncStopEditor('attackLine');
  syncStopEditor('attackFlow');
  syncStopEditor('shield');
  syncStopEditor('worldHeatmap');
  renderZoomBar();
  syncZoomEditor();
}

function paintGradientBar(bar, handles, stops, selected, kind) {
  const sorted = [...stops].sort((a, b) => a.position - b.position);

  const cssStops = sorted
    .map((stop) => `${stop.color} ${(stop.position * 100).toFixed(2)}%`)
    .join(', ');

  bar.style.background = `linear-gradient(90deg, ${cssStops})`;
  handles.replaceChildren();

  for (const stop of sorted) {
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'gradient-handle' + (stop === selected ? ' active' : '');
    handle.style.left = `${stop.position * 100}%`;
    handle.style.background = stop.color;
    handle.title = `${Math.round(stop.position * 100)}%`;
    handle.setAttribute(
      'aria-label',
      `${kind === 'land' ? '陆地' : kind === 'ocean' ? '海洋' : kind === 'haloImage' ? '图片光晕' : kind === 'attackLine' ? '飞线' : kind === 'attackFlow' ? '流光' : kind === 'shield' ? '防护罩' : kind === 'worldHeatmap' ? '热力图' : '人口密度'}渐变色标 ${Math.round(stop.position * 100)}%`
    );

    handle.addEventListener('pointerdown', (event) => {
      beginStopDrag(event, kind, stop, bar);
    });

    handles.appendChild(handle);
  }
}

function renderGradientBar(kind) {
  paintGradientBar(
    getGradientBar(kind),
    getGradientHandles(kind),
    getStopsForKind(kind),
    getSelectedStop(kind),
    kind
  );
}

function renderZoomBar() {
  if (gradientZoomPanel.classList.contains('hidden')) return;

  paintGradientBar(
    gradientZoomBar,
    gradientZoomHandles,
    getStopsForKind(zoomKind),
    getSelectedStop(zoomKind),
    zoomKind
  );
}

function syncZoomEditor() {
  if (gradientZoomPanel.classList.contains('hidden')) return;

  const stops = getStopsForKind(zoomKind);
  const stop = getSelectedStop(zoomKind);

  gradientZoomTitle.textContent = zoomKind === 'land'
    ? '陆地渐变'
    : zoomKind === 'ocean'
      ? '海洋渐变'
      : zoomKind === 'haloImage'
        ? '图片光晕渐变'
        : zoomKind === 'attackLine'
          ? '飞线颜色渐变'
          : zoomKind === 'attackFlow'
            ? '流光颜色渐变'
            : zoomKind === 'shield'
              ? '防护罩颜色 / 透明度渐变'
              : zoomKind === 'worldHeatmap'
                ? '热力图颜色渐变'
                : '人口密度颜色渐变';
  gradientZoomDelete.disabled =
    stops.length <= getMinimumGradientStops(zoomKind);
  gradientZoomAdd.disabled = stops.length >= MAX_GRADIENT_STOPS;

  if (!stop) {
    gradientZoomColor.disabled = true;
    gradientZoomPosition.disabled = true;
    gradientZoomPositionValue.textContent = '';
    return;
  }

  gradientZoomColor.disabled = false;
  gradientZoomPosition.disabled = false;
  gradientZoomColor.value = stop.color;
  gradientZoomPosition.value = String(stop.position);
  gradientZoomPositionValue.textContent = `${Math.round(stop.position * 100)}%`;
}

function openGradientZoom(kind) {
  zoomKind = kind;
  gradientZoomPanel.classList.remove('hidden');
  renderGradientEditor();
}

function closeGradientZoom() {
  gradientZoomPanel.classList.add('hidden');
}
function selectGradientStop(kind, stop) {
  setSelectedStop(kind, stop);
  renderGradientEditor();
}

function syncGradientKind(kind) {
  if (kind === 'population') {
    updateChinaPopulationColors();
    savePopulationSettings();
    return;
  }

  if (kind === 'haloImage') {
    drawGradientLut(haloImageLut, imageHaloStops);
    saveImageHaloSettings();
    return;
  }

  if (kind === 'worldHeatmap') {
    drawGradientLut(worldHeatmapLut, worldHeatmapStops);
    saveWorldCityPopulationSettings();
    return;
  }

  if (
    kind === 'attackLine' ||
    kind === 'attackFlow' ||
    kind === 'shield'
  ) {
    applyAttackSettings();
    saveAttackSettings();
    return;
  }
  syncGradientUniforms();
}

function beginStopDrag(event, kind, stop, bar = getGradientBar(kind)) {
  event.preventDefault();


  const rect = bar.getBoundingClientRect();
  selectGradientStop(kind, stop);

  const onMove = (moveEvent) => {
    stop.position = clamp01((moveEvent.clientX - rect.left) / rect.width);
    renderGradientEditor();
    syncGradientKind(kind);
  };

  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    renderGradientEditor();
    syncGradientKind(kind);
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp, { once: true });
  window.addEventListener('pointercancel', onUp, { once: true });
}

function getMinimumGradientStops(kind) {
  return kind === 'land' ? 1 : 2;
}

function syncStopEditor(kind) {
  if (kind === 'worldHeatmap') {
    const heatmapStop = getSelectedStop(kind);
    const heatmapStops = getStopsForKind(kind);
    worldHeatmapDeleteStopButton.disabled = heatmapStops.length <= 2;
    if (!heatmapStop) {
      worldHeatmapSelectedColor.disabled = true;
      worldHeatmapSelectedPosition.disabled = true;
      worldHeatmapSelectedPositionValue.textContent = '';
      return;
    }
    worldHeatmapSelectedColor.disabled = false;
    worldHeatmapSelectedPosition.disabled = false;
    worldHeatmapSelectedColor.value = heatmapStop.color;
    worldHeatmapSelectedPosition.value = String(heatmapStop.position);
    worldHeatmapSelectedPositionValue.textContent =
      `${Math.round(heatmapStop.position * 100)}%`;
    return;
  }
  const stop = getSelectedStop(kind);
  const stops = getStopsForKind(kind);
  const colorInput = kind === 'land'
    ? landSelectedColor
    : kind === 'ocean'
      ? oceanSelectedColor
      : kind === 'haloImage'
        ? imageHaloSelectedColor
        : kind === 'attackLine'
          ? attackLineSelectedColor
          : kind === 'attackFlow'
            ? attackFlowSelectedColor
            : kind === 'shield'
              ? attackShieldSelectedColor
              : populationSelectedColor;
  const positionInput = kind === 'land'
    ? landSelectedPosition
    : kind === 'ocean'
      ? oceanSelectedPosition
      : kind === 'haloImage'
        ? imageHaloSelectedPosition
        : kind === 'attackLine'
          ? attackLineSelectedPosition
          : kind === 'attackFlow'
            ? attackFlowSelectedPosition
            : kind === 'shield'
              ? attackShieldSelectedPosition
              : populationSelectedPosition;
  const positionValue = kind === 'land'
    ? landSelectedPositionValue
    : kind === 'ocean'
      ? oceanSelectedPositionValue
      : kind === 'haloImage'
        ? imageHaloSelectedPositionValue
        : kind === 'attackLine'
          ? attackLineSelectedPositionValue
          : kind === 'attackFlow'
            ? attackFlowSelectedPositionValue
            : kind === 'shield'
              ? attackShieldSelectedPositionValue
              : populationSelectedPositionValue;
  const deleteButton = kind === 'land'
    ? landDeleteStopButton
    : kind === 'ocean'
      ? oceanDeleteStopButton
      : kind === 'haloImage'
        ? imageHaloDeleteStopButton
        : kind === 'attackLine'
          ? attackLineDeleteStopButton
          : kind === 'attackFlow'
            ? attackFlowDeleteStopButton
            : kind === 'shield'
              ? attackShieldDeleteStopButton
              : populationDeleteStopButton;

  deleteButton.disabled = stops.length <= getMinimumGradientStops(kind);

  if (!stop) {
    colorInput.disabled = true;
    positionInput.disabled = true;
    positionValue.textContent = '';
    return;
  }

  colorInput.disabled = false;
  positionInput.disabled = false;
  colorInput.value = stop.color;
  positionInput.value = String(stop.position);
  positionValue.textContent = `${Math.round(stop.position * 100)}%`;
}

function updateSelectedStopColor(kind, color) {
  const stop = getSelectedStop(kind);
  if (!stop) return;

  stop.color = color;
  renderGradientEditor();
  syncGradientKind(kind);
}

function updateSelectedStopPosition(kind, position) {
  const stop = getSelectedStop(kind);
  if (!stop) return;

  stop.position = clamp01(position);
  renderGradientEditor();
  syncGradientKind(kind);
}

function insertGradientStop(kind, position) {
  const stops = getStopsForKind(kind);
  if (stops.length >= MAX_GRADIENT_STOPS) return null;

  const sorted = [...stops].sort((a, b) => a.position - b.position);
  const stop = {
    position: clamp01(position),
    color: interpolateStopsAt(sorted, position)
  };

  stops.push(stop);
  setSelectedStop(kind, stop);
  renderGradientEditor();
  syncGradientKind(kind);
  return stop;
}

function addGradientStop(kind) {
  const stops = getStopsForKind(kind);
  if (stops.length >= MAX_GRADIENT_STOPS) return;

  const sorted = [...stops].sort((a, b) => a.position - b.position);

  if (sorted.length === 0) {
    insertGradientStop(kind, 0.5);
    return;
  }

  let bestGap = sorted[0].position;
  let insertPosition = sorted[0].position * 0.5;

  for (let i = 0; i < sorted.length - 1; i += 1) {
    const gap = sorted[i + 1].position - sorted[i].position;

    if (gap > bestGap) {
      bestGap = gap;
      insertPosition = (sorted[i].position + sorted[i + 1].position) * 0.5;
    }
  }

  const tailGap = 1 - sorted[sorted.length - 1].position;

  if (tailGap > bestGap) {
    insertPosition = (sorted[sorted.length - 1].position + 1) * 0.5;
  }

  insertGradientStop(kind, insertPosition);
}

function addStopAtPointer(event, kind, bar = getGradientBar(kind)) {
  if (event.target !== bar) return;

  const rect = bar.getBoundingClientRect();
  const position = clamp01((event.clientX - rect.left) / rect.width);
  insertGradientStop(kind, position);
}

function removeSelectedStop(kind) {
  const stops = getStopsForKind(kind);
  if (stops.length <= getMinimumGradientStops(kind)) return;

  const selected = getSelectedStop(kind);
  const index = stops.indexOf(selected);
  stops.splice(index, 1);

  const next = stops[Math.max(0, Math.min(index, stops.length - 1))];
  setSelectedStop(kind, next);
  renderGradientEditor();
  syncGradientKind(kind);
}
function interpolateStopsAt(stops, position) {
  if (stops.length === 0) return '#888888';
  if (position <= stops[0].position) return stops[0].color;
  if (position >= stops[stops.length - 1].position) {
    return stops[stops.length - 1].color;
  }

  for (let i = 0; i < stops.length - 1; i += 1) {
    const left = stops[i];
    const right = stops[i + 1];

    if (position >= left.position && position <= right.position) {
      const span = right.position - left.position;
      const t = span > 0 ? (position - left.position) / span : 0;
      return mixHexColors(left.color, right.color, t);
    }
  }

  return stops[stops.length - 1].color;
}

function mixHexColors(a, b, t) {
  const left = hexToRgb(a);
  const right = hexToRgb(b);

  const red = Math.round(left.r + (right.r - left.r) * t);
  const green = Math.round(left.g + (right.g - left.g) * t);
  const blue = Math.round(left.b + (right.b - left.b) * t);

  return `#${[red, green, blue]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`;
}

function hexToRgb(hex) {
  const value = hex.replace('#', '');
  const full = value.length === 3
    ? value.split('').map((character) => character + character).join('')
    : value;
  const number = Number.parseInt(full, 16);

  return {
    r: (number >> 16) & 255,
    g: (number >> 8) & 255,
    b: number & 255
  };
}

function resetGradientColors() {
  landStops = cloneGradientStops(DEFAULT_LAND_STOPS);
  oceanStops = cloneGradientStops(DEFAULT_OCEAN_STOPS);
  selectedLandStop = landStops[1] || landStops[0];
  selectedOceanStop = oceanStops[1] || oceanStops[0];
  gradientStrengthInput.value = '1';
  waterThresholdInput.value = '0.02';
  gradientEnabled = true;
  gradientToggleButton.textContent = '关闭渐变';
  renderGradientEditor();
  syncGradientUniforms();
}
function updateRotateSensitivity() {
  if (mapMode === 'flat') {
    controls.rotateSpeed = BASE_ROTATE_SPEED * 0.78;
    return;
  }

  const orbitRadius = camera.position.distanceTo(controls.target);
  const altitude = Math.max(orbitRadius - MIN_DISTANCE, 0);
  const normalized = Math.min(
    altitude / Math.max(1e-6, VIEW_DISTANCE - MIN_DISTANCE),
    1
  );
  const factor = Math.max(0.08, Math.sqrt(normalized));

  controls.rotateSpeed = BASE_ROTATE_SPEED * factor;
}
function configureControlsForMode(mode) {
  if (mode === 'flat') {
    controls.enableRotate = true;
    controls.enablePan = true;
    controls.touches = {
      ONE: THREE.TOUCH.PAN,
      TWO: THREE.TOUCH.DOLLY_PAN
    };
    controls.screenSpacePanning = true;
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN
    };
    controls.minDistance = FLAT_MIN_DISTANCE;
    controls.maxDistance = FLAT_MAX_DISTANCE;
    controls.minAzimuthAngle = -Infinity;
    controls.maxAzimuthAngle = Infinity;
    controls.minPolarAngle = Math.PI / 2 - FLAT_MAX_PITCH;
    controls.maxPolarAngle = Math.PI / 2 + FLAT_MAX_PITCH;
    controls.autoRotate = false;
    stars.visible = false;
    toggleRotateButton.disabled = true;
    toggleRotateButton.textContent = '开始旋转';
  } else {
    controls.enableRotate = true;
    controls.enablePan = true;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN
    };
    controls.screenSpacePanning = false;
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN
    };
    controls.minDistance = MIN_DISTANCE;
    controls.maxDistance = MAX_DISTANCE;
    controls.minAzimuthAngle = -Infinity;
    controls.maxAzimuthAngle = Infinity;
    controls.minPolarAngle = 0;
    controls.maxPolarAngle = Math.PI;
    stars.visible = true;
    toggleRotateButton.disabled = false;
  }

  updateRotateSensitivity();
}
function enforceFlatCamera() {
  if (mapMode !== 'flat' || mapTransition) return;

  // Screen-space panning can move the orbit target slightly off the map plane.
  // Remove that depth offset without changing the camera's pitch or distance.
  const targetDepth = controls.target.z;
  if (Math.abs(targetDepth) > 1e-6) {
    controls.target.z = 0;
    camera.position.z -= targetDepth;
  }

  camera.position.z = Math.max(camera.position.z, 0.08);
  camera.up.set(0, 1, 0);
  camera.lookAt(controls.target);
}
function updateMapMorphEnvironment(morph, transitionProgress = null) {
  const globeSide = morph < 0.5;
  let atmosphereOpacity = morph <= 1e-4 ? 1 : 0;

  if (mapTransition && transitionProgress !== null) {
    const fadeSpan = Math.min(1, ATMOSPHERE_FADE_MS / mapTransition.duration);
    const opening = mapTransition.toMorph > mapTransition.fromMorph;
    const fadeProgress = opening
      ? transitionProgress / fadeSpan
      : (transitionProgress - (1 - fadeSpan)) / fadeSpan;
    atmosphereOpacity = opening
      ? 1 - THREE.MathUtils.smoothstep(fadeProgress, 0, 1)
      : THREE.MathUtils.smoothstep(fadeProgress, 0, 1);
  }

  setHaloGlobalFade(atmosphereOpacity);
  baseGlobe.visible = morph <= 1e-4;
  baseGlobeMaterial.opacity = 1;
  stars.visible = globeSide;
  attackDepthOccluder.visible = globeSide;
}
function updateMapMorphProjection(morph) {
  if (!tileGlobe) return;

  const projectionMode = morph <= 1e-4 ? 'globe' : 'flat';
  if (tileGlobe.projectionMode !== projectionMode) {
    tileGlobe.setProjectionMode(projectionMode);
  }
}
const mapCameraFromDirection = new THREE.Vector3();
const mapCameraToDirection = new THREE.Vector3();
const mapCameraFromOffset = new THREE.Vector3();
const mapCameraToOffset = new THREE.Vector3();
const mapCameraRotation = new THREE.Quaternion();
const mapCameraRotationStep = new THREE.Quaternion();
const mapCameraIdentity = new THREE.Quaternion();
// Keep the full flat world centered on screen and use the fixed system pitch.
const mapFlatCameraTarget = new THREE.Vector3(0, 0, 0);
const mapFlatCameraPosition = new THREE.Vector3(
  mapFlatCameraTarget.x,
  mapFlatCameraTarget.y -
    Math.sin(FLAT_CAMERA_PITCH) * FLAT_VIEW_DISTANCE,
  mapFlatCameraTarget.z +
    Math.cos(FLAT_CAMERA_PITCH) * FLAT_VIEW_DISTANCE
);
function setCameraOnMapOrbit(
  fromPosition,
  toPosition,
  fromTarget,
  toTarget,
  amount,
  outPosition,
  outTarget,
  radiusAmount = amount
) {
  outTarget.lerpVectors(fromTarget, toTarget, amount);
  mapCameraFromOffset.copy(fromPosition).sub(fromTarget);
  mapCameraToOffset.copy(toPosition).sub(toTarget);

  const fromRadius = mapCameraFromOffset.length();
  const toRadius = mapCameraToOffset.length();

  if (fromRadius < 1e-6 || toRadius < 1e-6) {
    outPosition.lerpVectors(fromPosition, toPosition, amount);
    return outPosition;
  }

  mapCameraFromDirection
    .copy(mapCameraFromOffset)
    .multiplyScalar(1 / fromRadius);
  mapCameraToDirection
    .copy(mapCameraToOffset)
    .multiplyScalar(1 / toRadius);
  mapCameraRotation.setFromUnitVectors(
    mapCameraFromDirection,
    mapCameraToDirection
  );
  mapCameraRotationStep
    .copy(mapCameraIdentity)
    .slerp(mapCameraRotation, amount);

  outPosition
    .copy(mapCameraFromDirection)
    .applyQuaternion(mapCameraRotationStep)
    .multiplyScalar(fromRadius + (toRadius - fromRadius) * radiusAmount)
    .add(outTarget);

  return outPosition;
}
function mapMorphRadiusProgress(morph) {
  // Keep the camera radius change monotonic across the whole transition.
  // The old version held the globe radius until 88% and then zoomed in the
  // final 12%, which looked like an unnecessary pull-out/zoom-in.
  return clamp01(morph);
}
async function setMapMode(mode) {
  if (!tileGlobe || mapTransition || mapModePreparing || mode === mapMode) {
    return;
  }

  const fromMorph = gradientUniforms.uMorph.value;
  const atEndpoint = fromMorph <= 1e-4 || fromMorph >= 1 - 1e-4;
  if (mode === mapMode && atEndpoint) return;

  if (mode === 'flat') {
    mapModePreparing = true;
    controls.enabled = false;
    mapModeButton.disabled = true;
    mapModeButton.textContent = '准备中…';
    setSceneStatus('正在准备平面地图…');

    const preparingGlobe = tileGlobe;

    let prepareResult = null;

    try {
      prepareResult = await preparingGlobe.prepareFlatLevel(
        FLAT_MAP_LEVEL,
        (done, total) => {
          setSceneStatus(`正在准备平面地图 · ${done}/${total}`);
        }
      );
    } catch (error) {
      console.warn('平面地图准备超时或失败', error);
    } finally {
      mapModePreparing = false;
      mapModeButton.disabled = false;
    }

    if (prepareResult?.timedOut) {
      setSceneStatus('部分瓦片仍在加载，先展开平面…');
    }

    if (!tileGlobe || tileGlobe !== preparingGlobe) {
      mapModeButton.textContent = '展开平面';
      return;
    }
  }

  const fromPosition = camera.position.clone();
  const fromTarget = controls.target.clone();

  if (mode === 'flat' && (fromMorph <= 1e-4 || !savedGlobeView)) {
    savedGlobeView = {
      position: fromPosition.clone(),
      target: fromTarget.clone()
    };
  }

  const globePosition = savedGlobeView
    ? savedGlobeView.position.clone()
    : lonLatToVec3(VIEW_LON, VIEW_LAT, VIEW_DISTANCE);
  const globeTarget = savedGlobeView
    ? savedGlobeView.target.clone()
    : new THREE.Vector3(0, 0, 0);

  const toPosition = mode === 'flat'
    ? mapFlatCameraPosition.clone()
    : globePosition;
  const toTarget = mode === 'flat'
    ? mapFlatCameraTarget.clone()
    : globeTarget;

  mapMode = mode;
  setActiveLightSceneForMode(mode);
  mapTransition = {
    start: performance.now(),
    duration: MAP_MORPH_DURATION_MS,
    fromPosition,
    toPosition,
    fromTarget,
    toTarget,
    fromMorph,
    toMorph: mode === 'flat' ? 1 : 0
  };

  controls.enabled = false;
  controls.autoRotate = false;
  toggleRotateButton.disabled = true;
  toggleRotateButton.textContent = '开始旋转';

  tileGlobe.setProjectionMode('flat');
  updateMapMorphEnvironment(fromMorph);
  mapModeButton.textContent = mode === 'flat' ? '回到球体' : '展开平面';
}

function updateMapTransition(now) {
  if (!mapTransition) return;

  const t = Math.min(
    1,
    (now - mapTransition.start) / mapTransition.duration
  );
  const eased = t * t * t * (t * (t * 6 - 15) + 10);
  const radiusProgress = mapMorphRadiusProgress(eased);
  const morph =
    mapTransition.fromMorph +
    (mapTransition.toMorph - mapTransition.fromMorph) * eased;

  gradientUniforms.uMorph.value = morph;
  updateMapMorphEnvironment(morph, t);

  setCameraOnMapOrbit(
    mapTransition.fromPosition,
    mapTransition.toPosition,
    mapTransition.fromTarget,
    mapTransition.toTarget,
    eased,
    camera.position,
    controls.target,
    radiusProgress
  );
  camera.lookAt(controls.target);

  if (t >= 1) {
    const finishedMode = mapMode;
    const completedMorph = mapTransition.toMorph;
    camera.position.copy(mapTransition.toPosition);
    controls.target.copy(mapTransition.toTarget);
    gradientUniforms.uMorph.value = completedMorph;
    mapTransition = null;
    updateMapMorphEnvironment(completedMorph);
    updateMapMorphProjection(completedMorph);
    configureControlsForMode(finishedMode);
    controls.enabled = true;
    controls.update();
    enforceFlatCamera();
    mapModeButton.textContent = finishedMode === 'flat' ? '回到球体' : '展开平面';
    toggleRotateButton.disabled = finishedMode === 'flat';

    if (pendingTradeCountryFocus) {
      const pendingFocus = pendingTradeCountryFocus;
      pendingTradeCountryFocus = null;
      focusTradeCountry(pendingFocus);
    }
  }
}
function setCameraToLonLat(lon, lat, distance) {
  camera.position.copy(lonLatToVec3(lon, lat, distance));
  controls.target.set(0, 0, 0);
  controls.update();
}

function focusTradeCountry(country) {
  if (!country || !Number.isFinite(Number(country.lon)) || !Number.isFinite(Number(country.lat))) {
    return;
  }

  const focus = {
    code: typeof country.code === 'string' ? country.code : null,
    lon: Number(country.lon),
    lat: Number(country.lat)
  };

  if (mapTransition || mapModePreparing) {
    pendingTradeCountryFocus = focus;
    return;
  }

  if (mapMode !== 'globe' || gradientUniforms.uMorph.value > 1e-3) {
    pendingTradeCountryFocus = focus;
    void setMapMode('globe');
    return;
  }

  const fromPosition = camera.position.clone();
  const fromTarget = controls.target.clone();
  const currentDistance = fromPosition.distanceTo(fromTarget);
  const toDistance = THREE.MathUtils.clamp(
    Math.min(currentDistance, 2.7),
    1.55,
    4.2
  );
  const toPosition = lonLatToVec3(focus.lon, focus.lat, toDistance);
  const toTarget = new THREE.Vector3(0, 0, 0);

  tradeCameraTransition = {
    start: performance.now(),
    duration: 1100,
    fromPosition,
    toPosition,
    fromTarget,
    toTarget,
    controlsEnabled: controls.enabled,
    autoRotate: controls.autoRotate
  };
  controls.enabled = false;
  controls.autoRotate = false;
}

function updateTradeCameraTransition(now) {
  const transition = tradeCameraTransition;
  if (!transition) return;

  const t = Math.min(1, (now - transition.start) / transition.duration);
  const eased = t * t * t * (t * (t * 6 - 15) + 10);
  setCameraOnMapOrbit(
    transition.fromPosition,
    transition.toPosition,
    transition.fromTarget,
    transition.toTarget,
    eased,
    camera.position,
    controls.target
  );
  camera.lookAt(controls.target);

  if (t >= 1) {
    camera.position.copy(transition.toPosition);
    controls.target.copy(transition.toTarget);
    tradeCameraTransition = null;
    controls.enabled = transition.controlsEnabled;
    controls.autoRotate = transition.autoRotate;
    controls.update();
  }
}

/* ---------------------------------------------------------------- 视角 · 默认视角 */

// lonLatToVec3() 的逆运算：把相机当前位置换算成「经度 / 纬度 / 距球心距离」，
// 这样存下来的默认视角和其它地方（定位、模板）用的是同一套参数。
function describeCurrentView() {
  const { x, y, z } = camera.position;
  const distance = Math.max(1e-6, Math.hypot(x, y, z));
  const lat = Math.asin(Math.min(1, Math.max(-1, y / distance))) / DEG2RAD;
  const theta = Math.atan2(-z, x) / DEG2RAD;
  const lon = ((theta - GLOBE_LON_OFFSET + 540) % 360) - 180;
  return { lon, lat, distance };
}

function readSavedDefaultView() {
  try {
    const saved = JSON.parse(
      localStorage.getItem(DEFAULT_VIEW_STORAGE_KEY) || 'null'
    );
    if (!saved || typeof saved !== 'object') return null;
    const lon = Number(saved.lon);
    const lat = Number(saved.lat);
    const distance = Number(saved.distance);
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !Number.isFinite(distance)) {
      return null;
    }
    return {
      lon: ((lon + 540) % 360) - 180,
      lat: Math.min(85, Math.max(-85, lat)),
      distance: Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, distance)),
      // 存的时候是停着转的就保持停着，否则照旧自转（老数据没有这个字段 → 视为自转）
      autoRotate: saved.autoRotate !== false
    };
  } catch {
    return null;
  }
}

// 清掉保存的默认视角，回到内置的 105°E / 28°N 视角。
function clearSavedDefaultView() {
  try {
    localStorage.removeItem(DEFAULT_VIEW_STORAGE_KEY);
  } catch {
    // ignore
  }
  savedDefaultView = null;
  syncDefaultViewButton();
  setCameraToLonLat(VIEW_LON, VIEW_LAT, VIEW_DISTANCE);
  return null;
}

function saveCurrentViewAsDefault() {
  const view = describeCurrentView();
  const payload = {
    lon: Number(view.lon.toFixed(4)),
    lat: Number(view.lat.toFixed(4)),
    distance: Number(view.distance.toFixed(5)),
    autoRotate: Boolean(controls.autoRotate)
  };
  try {
    localStorage.setItem(DEFAULT_VIEW_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // 存不进去就只影响本次会话，不打断操作。
  }
  savedDefaultView = readSavedDefaultView();
  syncDefaultViewButton();
  return payload;
}

function defaultViewLabel(view) {
  const lonText = `${Math.abs(view.lon).toFixed(1)}°${view.lon >= 0 ? 'E' : 'W'}`;
  const latText = `${Math.abs(view.lat).toFixed(1)}°${view.lat >= 0 ? 'N' : 'S'}`;
  return `${lonText} ${latText} · 距离 ${view.distance.toFixed(2)}`;
}

// 回到默认视角；restoreRotation = false 时只挪相机，不动「是否自转」。
function applySavedDefaultView({ restoreRotation = false } = {}) {
  syncDefaultViewButton();
  if (!savedDefaultView) {
    setCameraToLonLat(VIEW_LON, VIEW_LAT, VIEW_DISTANCE);
    return null;
  }
  setCameraToLonLat(
    savedDefaultView.lon,
    savedDefaultView.lat,
    savedDefaultView.distance
  );
  if (restoreRotation) {
    controls.autoRotate = savedDefaultView.autoRotate;
    if (toggleRotateButton) {
      toggleRotateButton.textContent = controls.autoRotate ? '暂停旋转' : '开始旋转';
    }
  }
  return savedDefaultView;
}

function syncDefaultViewButton() {
  if (!saveDefaultViewButton) return;
  saveDefaultViewButton.title = savedDefaultView
    ? `当前默认视角：${defaultViewLabel(savedDefaultView)}（点一下改成你现在这个视角，双击恢复系统内置）`
    : '把当前这个视角设为默认视角：以后刷新、点「重置视角」都回到这里（双击恢复系统内置）';
}

function flashDefaultViewButton(text) {
  if (!saveDefaultViewButton) return;
  saveDefaultViewButton.textContent = text;
  if (defaultViewFlashTimer) clearTimeout(defaultViewFlashTimer);
  defaultViewFlashTimer = setTimeout(() => {
    defaultViewFlashTimer = 0;
    saveDefaultViewButton.textContent = '设为默认视角';
    syncDefaultViewButton();
  }, 1500);
}

function selectMaxLevel(level) {
  selectedMaxLevel = level;

  levelButtons.forEach((button) => {
    button.classList.toggle(
      'active',
      Number(button.dataset.level) === level
    );
  });

  if (tileGlobe) tileGlobe.setMaxLevel(level);
  scheduleSaveSurfaceSettings();
}

function createSpaceEnvironment(renderer) {
  const generator = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x01030a);

  const fill = new THREE.Mesh(
    new THREE.SphereGeometry(8, 32, 16),
    new THREE.MeshBasicMaterial({ color: 0x16365c })
  );
  // Place the environment key above/left of the initial Asia view so the ocean
  // reflection follows the moved highlight instead of blooming east of Japan.
  fill.position.set(-14, 14, 10);
  envScene.add(fill);

  const texture = generator.fromScene(envScene, 0.04).texture;
  generator.dispose();

  fill.geometry.dispose();
  fill.material.dispose();

  return texture;
}
function createStars() {
  const count = 2200;
  const positions = new Float32Array(count * 3);

  for (let i = 0; i < count; i += 1) {
    const radius = 32 + Math.random() * 55;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);

    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.cos(phi);
    positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const material = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 0.07,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.82,
    depthWrite: false
  });

  return new THREE.Points(geometry, material);
}

function createEarthTemplateId() {
  earthTemplateSeed += 1;
  return `earth-style-${Date.now().toString(36)}-${earthTemplateSeed}`;
}

function readSavedActiveEarthTemplateId() {
  try {
    const id = localStorage.getItem(EARTH_ACTIVE_TEMPLATE_STORAGE_KEY);
    if (id && earthTemplates.some((template) => template.id === id)) {
      return id;
    }
    localStorage.removeItem(EARTH_ACTIVE_TEMPLATE_STORAGE_KEY);
  } catch {
    // Ignore unavailable or malformed local storage.
  }

  return null;
}

function writeActiveEarthTemplateId(templateId) {
  try {
    if (templateId) {
      localStorage.setItem(EARTH_ACTIVE_TEMPLATE_STORAGE_KEY, templateId);
    } else {
      localStorage.removeItem(EARTH_ACTIVE_TEMPLATE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota/privacy errors.
  }
}

function setActiveEarthTemplate(templateId) {
  activeEarthTemplateId = templateId;
  writeActiveEarthTemplateId(templateId);
}

function updateTemplateActionState() {
  if (!templateUpdateButton) return;

  const activeTemplate = earthTemplates.find(
    (template) => template.id === activeEarthTemplateId
  );

  templateUpdateButton.disabled = !activeTemplate;
  templateUpdateButton.textContent = activeTemplate
    ? `更新「${activeTemplate.name}」`
    : '更新当前模板';
}

function readSavedEarthTemplates() {
  try {
    const saved = JSON.parse(
      localStorage.getItem(EARTH_TEMPLATE_STORAGE_KEY) || 'null'
    );
    const templates = Array.isArray(saved)
      ? saved
      : saved?.templates;

    if (!Array.isArray(templates)) return [];

    return templates
      .filter((template) => template && typeof template === 'object')
      .map((template) => ({
        id: typeof template.id === 'string' && template.id
          ? template.id
          : createEarthTemplateId(),
        name: typeof template.name === 'string' && template.name.trim()
          ? template.name.trim().slice(0, 40)
          : '未命名样式',
        createdAt: typeof template.createdAt === 'string'
          ? template.createdAt
          : new Date().toISOString(),
        updatedAt: typeof template.updatedAt === 'string'
          ? template.updatedAt
          : null,
        snapshot: template.snapshot && typeof template.snapshot === 'object'
          ? template.snapshot
          : null
      }))
      .filter((template) => template.snapshot)
      .slice(0, MAX_EARTH_TEMPLATES);
  } catch {
    return [];
  }
}

function writeEarthTemplates(templates) {
  try {
    localStorage.setItem(
      EARTH_TEMPLATE_STORAGE_KEY,
      JSON.stringify({
        version: EARTH_TEMPLATE_STORAGE_VERSION,
        templates
      })
    );
    return true;
  } catch {
    return false;
  }
}

function captureEarthStyleSnapshot() {
  return {
    version: EARTH_TEMPLATE_SNAPSHOT_VERSION,
    surface: {
      landStops: cloneGradientStops(landStops),
      oceanStops: cloneGradientStops(oceanStops),
      gradientStrength: Number(gradientStrengthInput.value),
      waterThreshold: Number(waterThresholdInput.value),
      gradientEnabled,
      labelsEnabled,
      terrainBump: terrainBumpStrength,
      terrainBumpThreshold,
      flatGrid: { ...flatGridSettings },
      flatOcean: { ...flatOceanSettings },
      material: {
        land: { ...materialSettings.land },
        ocean: { ...materialSettings.ocean }
      }
    },
    country: { ...countrySettings },
    halos: haloSettings.map((layer) => ({ ...layer })),
    scan: { ...scanSettings, visible: Boolean(scanSettings.visible) },
    orbit: { ...orbitSettings, visible: Boolean(orbitSettings.visible) },
    points: { ...surfacePointsSettings, visible: Boolean(surfacePointsSettings.visible) },
    countryFill: {
      ...countryFillSettings,
      visible: Boolean(countryFillSettings.visible)
    },
    cloud: { ...cloudSettings },
    flow: { ...flowSettings },
    powerPlants: {
      ...powerPlantSettings,
      fuelVisible: powerPlantSettings.fuelVisible.slice()
    },
    nightLights: { ...nightLightsSettings, visible: false }
  };
}

function sanitizeTemplateCloudSettings(value) {
  const settings = { ...DEFAULT_CLOUD_SETTINGS };
  if (!value || typeof value !== 'object') return settings;
  settings.visible = value.visible !== false;
  [
    ['opacity', 0, 1],
    ['coverage', 0, 1],
    ['windSpeed', 0, 3],
    ['windDirection', 0, 360],
    ['evolutionSpeed', 0, 3],
    ['scale', 0.14, 7.98],
    ['softness', 0.02, 1],
    ['height', 0, 0.006],
    ['lightStrength', 0, 1],
    ['noiseScale', 2, 80],
    ['noiseInfluence', 0, 0.5],
    ['noiseSpeed', 0, 10],
    ['flatEdgeFadeWidth', 0.01, 0.3]
  ].forEach(([key, min, max]) => {
    const number = Number(value[key]);
    if (Number.isFinite(number)) {
      settings[key] = clampLightValue(number, min, max);
    }
  });
  ['dayColor', 'nightColor', 'terminatorColor'].forEach((key) => {
    if (typeof value[key] === 'string' && /^#[0-9a-f]{6}$/i.test(value[key])) {
      settings[key] = value[key].toLowerCase();
    }
  });
  return settings;
}

function sanitizeTemplateCountrySettings(value) {
  const settings = { ...DEFAULT_COUNTRY_SETTINGS };
  if (!value || typeof value !== 'object') return settings;

  [
    'worldVisible',
    'chinaVisible',
    'southChinaSeaVisible',
    'provincesVisible',
    'labelsVisible'
  ].forEach((key) => {
    if (typeof value[key] === 'boolean') settings[key] = value[key];
  });

  [
    'worldOpacity',
    'chinaOpacity',
    'southChinaSeaOpacity',
    'provinceOpacity',
    'labelOpacity'
  ].forEach((key) => {
    const number = Number(value[key]);
    if (Number.isFinite(number)) {
      settings[key] = clampLightValue(number, 0, 1);
    }
  });

  [
    'worldColor',
    'chinaColor',
    'southChinaSeaColor',
    'provinceColor',
    'labelColor'
  ].forEach((key) => {
    if (typeof value[key] === 'string' && /^#[0-9a-f]{6}$/i.test(value[key])) {
      settings[key] = value[key].toLowerCase();
    }
  });

  const labelSize = Number(value.labelSize);
  if (Number.isFinite(labelSize)) {
    settings.labelSize = Math.round(clampLightValue(labelSize, 2, 22));
  }

  return settings;
}

function sanitizeEarthStyleSnapshot(snapshot) {
  const source = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const surface = source.surface && typeof source.surface === 'object'
    ? source.surface
    : {};
  const material = surface.material && typeof surface.material === 'object'
    ? surface.material
    : {};
  const strength = Number(surface.gradientStrength);
  const threshold = Number(surface.waterThreshold);
  const terrainBump = Number(surface.terrainBump);
  const terrainBumpThreshold = Number(surface.terrainBumpThreshold);
  const haloLayers = Array.isArray(source.halos) && source.halos.length > 0
    ? source.halos
        .slice(0, MAX_HALO_LAYERS)
        .map((layer, index) => sanitizeHaloLayer(layer, index))
    : createDefaultHaloLayers();
  const scan = source.scan && typeof source.scan === 'object'
    ? source.scan
    : {};
  const scanOpacity = Number(scan.opacity);
  const scanSpeed = Number(scan.speed);
  const scanRings = Number(scan.rings);
  const scanLineWidth = Number(scan.lineWidthPx);
  const scanWidth = Number(scan.scanWidth);
  const scanTrail = Number(scan.trailLength);

  return {
    surface: {
      landStops: sanitizeGradientStops(surface.landStops, DEFAULT_LAND_STOPS, 1),
      oceanStops: sanitizeGradientStops(surface.oceanStops, DEFAULT_OCEAN_STOPS),
      gradientStrength: Number.isFinite(strength)
        ? clampLightValue(strength, 0, 1)
        : 1,
      waterThreshold: Number.isFinite(threshold)
        ? clampLightValue(threshold, 0, 0.12)
        : 0.02,
      gradientEnabled: typeof surface.gradientEnabled === 'boolean'
        ? surface.gradientEnabled
        : true,
      labelsEnabled: typeof surface.labelsEnabled === 'boolean'
        ? surface.labelsEnabled
        : false,
      terrainBump: Number.isFinite(terrainBump)
        ? clampLightValue(terrainBump, 0, 3)
        : DEFAULT_TERRAIN_BUMP,
      terrainBumpThreshold: Number.isFinite(terrainBumpThreshold)
        ? clampLightValue(terrainBumpThreshold, 0, 0.6)
        : DEFAULT_TERRAIN_BUMP_THRESHOLD,
      flatGrid: sanitizeFlatGridSettings(surface.flatGrid),
      flatOcean: sanitizeFlatOceanSettings(surface.flatOcean),
      material: {
        land: sanitizeMaterialLayer(
          material.land,
          DEFAULT_MATERIAL_SETTINGS.land
        ),
        ocean: sanitizeMaterialLayer(
          material.ocean,
          DEFAULT_MATERIAL_SETTINGS.ocean
        )
      }
    },
    country: sanitizeTemplateCountrySettings(source.country),
    cloud: sanitizeTemplateCloudSettings(source.cloud),
    halos: haloLayers,
    orbit: sanitizeOrbitSettings(source.orbit),
    points: sanitizeSurfacePointsSettings(source.points),
    countryFill: sanitizeCountryFillSettings(source.countryFill),
    flow: sanitizeFlowSettings(source.flow),
    powerPlants: sanitizePowerPlantSettings(source.powerPlants),
    // 夜间灯光不进模板的「开关」：模板永远存 false，应用时也不会点亮（2026-10-27 用户要求）。
    nightLights: { ...sanitizeNightLightsSettings(source.nightLights), visible: false },
    scan: source.scan && typeof source.scan === 'object' ? {
      visible: typeof scan.visible === 'boolean'
        ? scan.visible
        : DEFAULT_SCAN_SETTINGS.visible,
      color: typeof scan.color === 'string' && /^#[0-9a-f]{6}$/i.test(scan.color)
        ? scan.color.toLowerCase()
        : DEFAULT_SCAN_SETTINGS.color,
      opacity: Number.isFinite(scanOpacity)
        ? clampLightValue(scanOpacity, 0, 1)
        : DEFAULT_SCAN_SETTINGS.opacity,
      speed: Number.isFinite(scanSpeed)
        ? clampLightValue(scanSpeed, 0.01, 0.5)
        : DEFAULT_SCAN_SETTINGS.speed,
      rings: Number.isFinite(scanRings)
        ? clampLightValue(scanRings, 4, 300)
        : DEFAULT_SCAN_SETTINGS.rings,
      lineWidthPx: Number.isFinite(scanLineWidth)
        ? clampLightValue(scanLineWidth, 0, 8)
        : DEFAULT_SCAN_SETTINGS.lineWidthPx,
      scanWidth: Number.isFinite(scanWidth)
        ? clampLightValue(scanWidth, 0.005, 0.15)
        : DEFAULT_SCAN_SETTINGS.scanWidth,
      trailLength: Number.isFinite(scanTrail)
        ? clampLightValue(scanTrail, 0, 1)
        : DEFAULT_SCAN_SETTINGS.trailLength
    } : null
  };
}

function applyEarthStyleTemplate(templateId) {
  const template = earthTemplates.find((item) => item.id === templateId);
  if (!template) {
    setTemplateStatus('模板不存在，可能已被删除。');
    return;
  }

  try {
    const snapshot = sanitizeEarthStyleSnapshot(template.snapshot);

    landStops = cloneGradientStops(snapshot.surface.landStops);
    oceanStops = cloneGradientStops(snapshot.surface.oceanStops);
    selectedLandStop = landStops[Math.min(1, landStops.length - 1)] || landStops[0];
    selectedOceanStop = oceanStops[Math.min(1, oceanStops.length - 1)] || oceanStops[0];
    gradientStrengthInput.value = String(snapshot.surface.gradientStrength);
    waterThresholdInput.value = String(snapshot.surface.waterThreshold);
    gradientEnabled = snapshot.surface.gradientEnabled;
    labelsEnabled = snapshot.surface.labelsEnabled;
    terrainBumpStrength = snapshot.surface.terrainBump;
    terrainBumpThreshold = snapshot.surface.terrainBumpThreshold;
    materialSettings = {
      land: { ...snapshot.surface.material.land },
      ocean: { ...snapshot.surface.material.ocean }
    };
    flatGridSettings = { ...snapshot.surface.flatGrid };
    flatOceanSettings = { ...snapshot.surface.flatOcean };
    syncFlatOceanPanel();
    applyFlatOceanSettings();
    flatGridSizeInput.value = String(flatGridSettings.size);
    flatGridSizeValue.textContent = flatGridSettings.size.toFixed(1);
    flatGridColorInput.value = flatGridSettings.color;
    flatGridOpacityInput.value = String(flatGridSettings.opacity);
    flatGridOpacityValue.textContent =
      `${Math.round(flatGridSettings.opacity * 100)}%`;
    applyFlatGridSettings();
    updateOceanDetailLayer();

    countrySettings = { ...snapshot.country };
    haloSettings = snapshot.halos.map((layer) => ({ ...layer }));
    if (snapshot.scan) {
      scanSettings = { ...snapshot.scan };
    } else {
      scanSettings = {
        ...DEFAULT_SCAN_SETTINGS,
        visible: scanSettings.visible
      };
    }
    orbitSettings = { ...snapshot.orbit };
    surfacePointsSettings = { ...snapshot.points };
    countryFillSettings = { ...snapshot.countryFill };
    cloudSettings = { ...snapshot.cloud };
    if (snapshot.flow) {
      flowSettings = sanitizeFlowSettings(snapshot.flow);
    }
    if (snapshot.powerPlants) {
      powerPlantSettings = sanitizePowerPlantSettings(snapshot.powerPlants);
    }
    // 不论模板里有没有 nightLights、写的是 true 还是 false，应用模板后夜间灯光一律关闭。
    nightLightsSettings = sanitizeNightLightsSettings(
      snapshot.nightLights ? { ...snapshot.nightLights, visible: false } : { visible: false }
    );

    gradientToggleButton.textContent = gradientEnabled ? '关闭渐变' : '开启渐变';
    if (labelButton) {
      labelButton.textContent = labelsEnabled ? '隐藏注记' : '显示注记';
    }

    if (tileGlobe) tileGlobe.setLabelsVisible(labelsEnabled);

    renderGradientEditor();
    syncGradientUniforms();
    syncMaterialSettings();
    syncTerrainBumpSettings();
    applyCountrySettings();
    saveCountrySettings();
    renderHaloEditor();
    applyHaloSettings();
    saveHaloSettings();
    syncScanPanel();
    saveScanSettings();
    syncOrbitPanel();
    saveOrbitSettings();
    syncSurfacePointsPanel();
    saveSurfacePointsSettings();
    syncCountryFillPanel();
    saveCountryFillSettings();
    syncCloudPanel();
    applyCloudSettings();
    saveCloudSettings();
    applyFlowSettings();
    saveFlowSettings();
    applyPowerPlantSettings();
    savePowerPlantSettings();
    applyNightLightsSettings();
    saveNightLightsSettings();
    saveSurfaceSettings();
    setActiveEarthTemplate(template.id);
    renderTemplateList();

    setTemplateStatus(`已应用「${template.name}」`);
  } catch (error) {
    console.error(error);
    setTemplateStatus('应用模板失败，模板数据可能不完整。');
  }
}

function saveCurrentEarthStyleTemplate() {
  const rawName = templateNameInput.value.trim();
  const baseName = rawName || `地球样式 ${earthTemplates.length + 1}`;
  let name = baseName.slice(0, 40);
  let suffix = 2;

  while (earthTemplates.some((template) => template.name === name)) {
    const suffixText = ` (${suffix})`;
    name = `${baseName.slice(0, 40 - suffixText.length)}${suffixText}`;
    suffix += 1;
  }

  const template = {
    id: createEarthTemplateId(),
    name,
    createdAt: new Date().toISOString(),
    snapshot: captureEarthStyleSnapshot()
  };
  const nextTemplates = [template, ...earthTemplates].slice(0, MAX_EARTH_TEMPLATES);

  if (!writeEarthTemplates(nextTemplates)) {
    setTemplateStatus('保存失败：浏览器本地存储空间不足。');
    return;
  }

  earthTemplates = nextTemplates;
  templateNameInput.value = '';
  setActiveEarthTemplate(template.id);
  renderTemplateList();
  setTemplateStatus(`已保存「${name}」；之后修改参数可点击“更新”覆盖当前模板。`);
}

function updateActiveEarthStyleTemplate() {
  const index = earthTemplates.findIndex(
    (template) => template.id === activeEarthTemplateId
  );

  if (index < 0) {
    setActiveEarthTemplate(null);
    renderTemplateList();
    setTemplateStatus('当前没有可更新的模板，请先应用或保存一个模板。');
    return;
  }

  const current = earthTemplates[index];
  const updated = {
    ...current,
    updatedAt: new Date().toISOString(),
    snapshot: captureEarthStyleSnapshot()
  };
  const nextTemplates = [...earthTemplates];
  nextTemplates[index] = updated;

  if (!writeEarthTemplates(nextTemplates)) {
    setTemplateStatus('更新失败：浏览器本地存储空间不足。');
    return;
  }

  earthTemplates = nextTemplates;
  renderTemplateList();
  setTemplateStatus(`已把当前参数更新到「${updated.name}」。`);
}

// 删除类操作不再用 window.confirm：DSH 内嵌浏览器会把原生弹窗直接吞掉（不显示也不返回 true），
// 表现就是「点删除按钮完全没反应」。改成按钮自己进入确认态：第一次点变成「确认删除」，
// 再点一次才真的执行，4 秒不点自动还原。清空全部模板同理。
const TEMPLATE_CONFIRM_TIMEOUT = 4000;
let templateConfirmTimer = null;
let templateConfirmTarget = null;

function disarmTemplateConfirm() {
  if (templateConfirmTimer) {
    window.clearTimeout(templateConfirmTimer);
    templateConfirmTimer = null;
  }
  const target = templateConfirmTarget;
  templateConfirmTarget = null;
  if (!target) return;
  const { element, restoreText, restoreTitle } = target;
  if (!element || !element.isConnected) return;
  element.classList.remove('is-armed');
  element.textContent = restoreText;
  element.title = restoreTitle;
}

function requestTemplateConfirm({
  element,
  actionId,
  confirmText,
  confirmTitle,
  restoreText,
  restoreTitle,
  onConfirm
}) {
  // 同一个按钮已经处于确认态 → 这次就是「确定」
  if (templateConfirmTarget && templateConfirmTarget.actionId === actionId) {
    disarmTemplateConfirm();
    onConfirm();
    return;
  }
  disarmTemplateConfirm();
  if (!element) return;
  element.classList.add('is-armed');
  element.textContent = confirmText;
  element.title = confirmTitle;
  templateConfirmTarget = { actionId, element, restoreText, restoreTitle };
  templateConfirmTimer = window.setTimeout(() => {
    templateConfirmTimer = null;
    disarmTemplateConfirm();
  }, TEMPLATE_CONFIRM_TIMEOUT);
}

function deleteEarthStyleTemplate(templateId) {
  const template = earthTemplates.find((item) => item.id === templateId);
  if (!template) return;

  const nextTemplates = earthTemplates.filter((item) => item.id !== templateId);
  if (!writeEarthTemplates(nextTemplates)) {
    setTemplateStatus('删除失败：无法写入浏览器本地存储。');
    return;
  }

  if (activeEarthTemplateId === templateId) {
    setActiveEarthTemplate(null);
  }
  earthTemplates = nextTemplates;
  renderTemplateList();
  setTemplateStatus(`已删除「${template.name}」。`);
}

function clearAllEarthStyleTemplates() {
  if (earthTemplates.length === 0) return;

  if (!writeEarthTemplates([])) {
    setTemplateStatus('清空失败：无法写入浏览器本地存储。');
    return;
  }

  earthTemplates = [];
  setActiveEarthTemplate(null);
  renderTemplateList();
  setTemplateStatus('所有效果模板已清空。');
}

function syncCurrentCloudSettingsToAllTemplates({ automatic = false } = {}) {
  if (earthTemplates.length === 0) {
    if (!automatic) setTemplateStatus('还没有可同步的效果模板。');
    return false;
  }

  const cloud = sanitizeTemplateCloudSettings(cloudSettings);
  const updatedAt = new Date().toISOString();
  const nextTemplates = earthTemplates.map((template) => ({
    ...template,
    updatedAt,
    snapshot: {
      ...(template.snapshot || {}),
      cloud: { ...cloud }
    }
  }));

  if (!writeEarthTemplates(nextTemplates)) {
    if (!automatic) {
      setTemplateStatus('云层参数同步失败：浏览器本地存储空间不足。');
    }
    return false;
  }

  earthTemplates = nextTemplates;
  if (automatic) {
    try {
      localStorage.setItem(
        CLOUD_TEMPLATE_SYNC_VERSION_KEY,
        CLOUD_TEMPLATE_SYNC_VERSION
      );
    } catch {
      // The templates were already updated; the version marker is optional.
    }
  }
  return true;
}

function syncCurrentCountryFillToAllTemplates() {
  if (earthTemplates.length === 0) {
    setTemplateStatus('还没有可同步的效果模板。');
    return 0;
  }

  const countryFill = sanitizeCountryFillSettings(countryFillSettings);
  const updatedAt = new Date().toISOString();
  const nextTemplates = earthTemplates.map((template) => {
    const snapshot = template.snapshot || {};
    return {
      ...template,
      updatedAt,
      snapshot: {
        ...snapshot,
        // 顺手把老模板的快照版本抬到当前版本，免得下游按 4 处理时漏掉国家着色。
        version: Math.max(
          EARTH_TEMPLATE_SNAPSHOT_VERSION,
          Number(snapshot.version) || 0
        ),
        countryFill: { ...countryFill }
      }
    };
  });

  if (!writeEarthTemplates(nextTemplates)) {
    setTemplateStatus('国家着色同步失败：浏览器本地存储空间不足。');
    return 0;
  }

  earthTemplates = nextTemplates;
  return nextTemplates.length;
}

function syncCurrentCloudSettingsToAllTemplatesOnce() {
  try {
    if (
      localStorage.getItem(CLOUD_TEMPLATE_SYNC_VERSION_KEY) ===
      CLOUD_TEMPLATE_SYNC_VERSION
    ) {
      return false;
    }
  } catch {
    return false;
  }

  if (!syncCurrentCloudSettingsToAllTemplates({ automatic: true })) {
    return false;
  }

  renderTemplateList();
  setTemplateStatus(
    `已将当前云层参数统一到 ${earthTemplates.length} 个效果模板。`
  );
  return true;
}

function setTemplateStatus(message) {
  if (templateStatus) templateStatus.textContent = message;
}

function formatTemplateDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

function renderTemplateList() {
  if (!templateList) return;

  templateList.replaceChildren();
  templateClearAllButton.disabled = earthTemplates.length === 0;
  if (templateCloudSyncButton) {
    templateCloudSyncButton.disabled = earthTemplates.length === 0;
  }
  if (templateCountryFillSyncButton) {
    templateCountryFillSyncButton.disabled = earthTemplates.length === 0;
  }
  updateTemplateActionState();

  if (earthTemplates.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'template-empty';
    empty.textContent = '还没有保存样式模板。调整好地球效果后，在上方保存。';
    templateList.append(empty);
    return;
  }

  for (const template of earthTemplates) {
    const snapshot = template.snapshot || {};
    const surface = snapshot.surface || {};
    const landCount = Array.isArray(surface.landStops) ? surface.landStops.length : 0;
    const oceanCount = Array.isArray(surface.oceanStops) ? surface.oceanStops.length : 0;
    const haloCount = Array.isArray(snapshot.halos) ? snapshot.halos.length : 0;
    const terrainBump = Number(surface.terrainBump);
  const terrainBumpThreshold = Number(surface.terrainBumpThreshold);
    const item = document.createElement('div');
    const applyButton = document.createElement('button');
    const name = document.createElement('span');
    const meta = document.createElement('span');
    const deleteButton = document.createElement('button');

    item.className = 'template-item';
    applyButton.type = 'button';
    applyButton.className =
      'template-apply' + (template.id === activeEarthTemplateId ? ' is-active' : '');
    applyButton.title = `应用模板：${template.name}`;
    name.className = 'template-name';
    name.textContent = template.name;
    meta.className = 'template-meta';
    meta.textContent = `${landCount} 陆色 · ${oceanCount} 海色 · ${haloCount} 光晕${snapshot.scan || snapshot.orbit || snapshot.points || snapshot.countryFill ? ' · 动效' : ''} · 地形${Number.isFinite(terrainBump) ? terrainBump.toFixed(1) : '—'}/阈值${Number.isFinite(terrainBumpThreshold) ? Math.round(terrainBumpThreshold * 100) : '—'}% · ${formatTemplateDate(template.updatedAt || template.createdAt)}`;
    deleteButton.type = 'button';
    deleteButton.className = 'template-delete';
    deleteButton.title = `删除模板：${template.name}`;
    deleteButton.textContent = '×';

    applyButton.append(name, meta);
    applyButton.addEventListener('click', () => {
      applyEarthStyleTemplate(template.id);
    });
    deleteButton.addEventListener('click', () => {
      // 两段式确认：第一次点变「确认删除」，再点一次才真删（不依赖浏览器原生弹窗）
      requestTemplateConfirm({
        element: deleteButton,
        actionId: `delete-template:${template.id}`,
        confirmText: '确认删除',
        confirmTitle: `再点一次即删除模板：${template.name}`,
        restoreText: '×',
        restoreTitle: `删除模板：${template.name}`,
        onConfirm: () => deleteEarthStyleTemplate(template.id)
      });
    });
    item.append(applyButton, deleteButton);
    templateList.append(item);
  }
}

function updateTemplateListStatus() {
  if (earthTemplates.length === 0) {
    setTemplateStatus('还没有保存模板。');
  } else {
    setTemplateStatus(`共 ${earthTemplates.length} 个模板，点击模板条目即可应用。`);
  }
}

async function restoreEarthTemplateBackupIfNeeded() {
  try {
    if (localStorage.getItem(EARTH_TEMPLATE_STORAGE_KEY) !== null) return;
  } catch {
    return;
  }

  try {
    const response = await fetch(
      './data/earth-style-templates-backup-20261020.json',
      { cache: 'no-store' }
    );
    if (!response.ok) return;

    const backup = await response.json();
    if (!Array.isArray(backup?.templates) || backup.templates.length === 0) {
      return;
    }

    if (!writeEarthTemplates(backup.templates)) return;
    // 标记：这批模板是「内置兜底」写进去的，不是用户自己的配置。
    // config-guard 看到这个标记 + 键数很少时，会把它当成「本机是空的」，直接用项目里的完整存档覆盖回来，
    // 否则页面会带着这 3 个 2026-10-20 的老模板当成"正常配置"，恢复卡片只能以"合并"形式出现。
    try {
      localStorage.setItem('tianditu-earth-templates-from-bundled-v1', '1');
    } catch {
      /* 写不进去不影响兜底 */
    }
    earthTemplates = readSavedEarthTemplates();
    renderTemplateList();
    updateTemplateListStatus();
    setTemplateStatus(
      `已从项目备份恢复 ${earthTemplates.length} 个效果模板。`
    );
  } catch (error) {
    console.warn('效果模板备份恢复失败', error);
  }
}

function readSavedKey() {
  // 不读也不留：以前存过的 Key 一并清掉，保证每次打开都要重新填
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* 存储不可用就直接返回空 */
  }
  return DEFAULT_TIANDITU_KEY;
}

function saveKey(tk) {
  // 按用户要求：Key 不写进浏览器存储（也不进配置备份），每次打开重新填。
  // 这里保留函数签名，只是不再持久化；当前会话里用内存里的 currentKey 就够。
  void tk;
}

function showError(message) {
  errorText.textContent = message;
}

function setLoading(visible) {
  loadingPanel.classList.toggle('hidden', !visible);
}

function setSceneStatus(message) {
  sceneStatus.textContent = message;
}

renderGradientEditor();
syncGradientUniforms();
syncMaterialSettings();
syncTerrainBumpSettings();
syncPopulationPanel();
syncRailPanel();
syncWorldCityPopulationPanel();
void loadGlobalPopulationHeatmap();
renderTemplateList();
updateTemplateListStatus();
void restoreEarthTemplateBackupIfNeeded().then(() => {
  syncCurrentCloudSettingsToAllTemplatesOnce();
});
loadBuiltInChinaPopulation();
loadTerrainHeightTexture();
loadLandBoundaryMask();
loadCountryBoundaries();
loadChinaProvinceBoundaries();
loadChinaHighSpeedRail();
loadChinaHighSpeedRailStations();

keyInput.value = currentKey;
keyPanel.classList.remove('hidden');

const bootParams = new URLSearchParams(window.location.search);

if (bootParams.has('debug')) {
  window.__earthDebug = {
    // 排查用：列出 position 里含 NaN / Infinity 的几何（Three 会因此报 boundingSphere 为 NaN）
    invalidGeometries() {
      const bad = [];
      scene.traverse((object) => {
        const array = object.geometry?.attributes?.position?.array;
        if (!array) return;
        let count = 0;
        for (let i = 0; i < array.length; i += 1) {
          if (!Number.isFinite(array[i])) count += 1;
        }
        if (count > 0) {
          bad.push({
            type: object.type,
            name: object.name || null,
            badValues: count,
            length: array.length,
            visible: object.visible
          });
        }
      });
      return bad;
    },
    population() {
      return {
        visible: populationSettings.visible,
        displayStyle: populationSettings.displayStyle,
        pointSize: populationSettings.pointSize,
        glowIntensity: populationSettings.glowIntensity,
        barHeight: populationSettings.barHeight,
        filterMin: populationSettings.filterMin,
        filterMax: populationSettings.filterMax,
        filteredBarCount: countFilteredPopulationBars(),
        populationRangeMin: chinaPopulationBars?.userData?.populationRange?.min?.value ?? null,
        populationRangeMax: chinaPopulationBars?.userData?.populationRange?.max?.value ?? null,
        pointCount: chinaPopulationPoints?.geometry?.getAttribute('position')?.count ?? 0,
        barCellCount: chinaPopulationBarCellCount,
        barVertexCount: chinaPopulationBars?.geometry?.getAttribute('position')?.count ?? 0,
        barHeightUniform: chinaPopulationBars?.userData?.barHeightUniform?.value ?? null,
        barsVisible: Boolean(chinaPopulationBars?.visible),
        pointsVisible: Boolean(chinaPopulationPoints?.visible),
        builtInLoaded: Boolean(chinaPopulationGeoJson)
      };
    },
    renderInfo() {
      return {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        points: renderer.info.render.points,
        lines: renderer.info.render.lines
      };
    },
    worldCityPopulation() {
      return {
        settings: { ...worldCityPopulationSettings },
        meshVisible: Boolean(worldCityPopulationBars?.visible),
        attached: Boolean(worldCityPopulationBars?.parent),
        heatmapAttached: Boolean(worldPopulationHeatmap?.parent),
        heatmapVisible: Boolean(worldPopulationHeatmap?.visible),
        heatmapReveal:
          worldPopulationHeatmap?.userData?.uniforms?.uReveal?.value ?? 1,
        heatmapWrapS: worldPopulationHeatmapTexture?.wrapS ?? 0,
        heatmapFlatMaxEdge: (() => {
          const geometry = worldPopulationHeatmap?.geometry;
          const flat = geometry?.getAttribute('aFlatPosition');
          const index = geometry?.index;
          if (!flat || !index) return 0;
          let maxDistanceSquared = 0;
          const read = (vertex) => [
            flat.getX(vertex),
            flat.getY(vertex),
            flat.getZ(vertex)
          ];
          for (let offset = 0; offset < index.count; offset += 3) {
            const a = read(index.getX(offset));
            const b = read(index.getX(offset + 1));
            const c = read(index.getX(offset + 2));
            for (const [start, end] of [[a, b], [b, c], [c, a]]) {
              const dx = start[0] - end[0];
              const dy = start[1] - end[1];
              const dz = start[2] - end[2];
              maxDistanceSquared = Math.max(
                maxDistanceSquared,
                dx * dx + dy * dy + dz * dz
              );
            }
          }
          return Math.sqrt(maxDistanceSquared);
        })(),
        densityPointsVisible: Boolean(worldPopulationDensityPoints?.visible),
        densityPointsAttached: Boolean(worldPopulationDensityPoints?.parent),
        densityPointCount:
          worldPopulationDensityPoints?.userData?.pointCount ?? 0,
        hotspotsVisible: Boolean(worldCityHotspots?.visible),
        hotspotsAttached: Boolean(worldCityHotspots?.parent),
        hotspotCount: worldCityHotspots?.userData?.count ?? 0,
        heatmapLoaded: worldPopulationHeatmapLoaded,
        count: worldCityPopulationBars?.userData?.count ?? 0,
        minPopulation:
          worldCityPopulationBars?.userData?.minPopulation ?? 0,
        maxPopulation:
          worldCityPopulationBars?.userData?.maxPopulation ?? 0,
        heightUniform:
          worldCityPopulationBars?.userData?.uniforms?.uHeightScale?.value ?? 0,
        radiusUniform:
          worldCityPopulationBars?.userData?.uniforms?.uBarRadius?.value ?? 0
      };
    },
    cloud() {
      const image = cloudLayer?.uniforms?.uCloudMap?.value?.image;
      const clumpImage = cloudLayer?.uniforms?.uClumpMap?.value?.image;
      const paramsImage = cloudLayer?.uniforms?.uClumpParams?.value?.image;
      const blurImage = cloudLayer?.uniforms?.uCloudBlurMap?.value?.image;
      const noiseImage = cloudLayer?.uniforms?.uDetailNoiseMap?.value?.image;
      return {
        settings: { ...cloudSettings },
        visible: Boolean(cloudLayer?.group?.visible),
        attached: Boolean(cloudLayer?.group?.parent),
        loaded: Boolean(cloudLayer?.isLoaded()),
        textureSize: image ? [image.width, image.height] : null,
        clumpTextureSize: clumpImage
          ? [clumpImage.width, clumpImage.height]
          : null,
        clumpParamsSize: paramsImage
          ? [paramsImage.width, paramsImage.height]
          : null,
        blurTextureSize: blurImage
          ? [blurImage.width, blurImage.height]
          : null,
        noiseTextureSize: noiseImage
          ? [noiseImage.width, noiseImage.height]
          : null,
        clumpLabelsVisible:
          cloudLayer?.uniforms?.uShowClumpIds?.value === 1,
        clumpLabelsLoaded: Boolean(cloudLayer?.hasClumpLabels?.()),
        clumpLabelTextureSize: (() => {
          const labelImage = cloudLayer?.getClumpLabelTexture?.()?.image;
          return labelImage ? [labelImage.width, labelImage.height] : null;
        })(),
        time: cloudLayer?.uniforms?.uTime?.value ?? 0
      };
    },
    flatOcean() {
      const image = oceanSurfaceTexture?.image;
      return {
        settings: { ...flatOceanSettings },
        surfaceReady: oceanSurfaceReadyUniform.value,
        surfaceTextureSize: image ? [image.width, image.height] : null,
        surfaceStrength: gradientUniforms.uOceanSurfaceStrength.value,
        mapEdgeFade: gradientUniforms.uOceanMapEdgeFade.value,
        bottomColor: flatOceanBase?.material?.color?.getHexString?.() ?? null,
        bottomOpacity: flatOceanBase?.material?.opacity ?? null,
        bottomVisible: Boolean(flatOceanBase?.visible),
        bottomHasTexture: Boolean(flatOceanBase?.material?.map),
        gridRenderOrder: flatGridPlane?.renderOrder ?? null,
        gridZ: flatGridPlane?.position?.z ?? null,
        tileOceanVisible: oceanTileMeshesVisible,
        tileOceanDetail: oceanTileDetailUniform.value,
        contextLost: webglContextLost
      };
    },
    communicationSatellites() {
      const status = communicationSatelliteLayer?.getStatus?.() ?? null;
      return {
        settings: { ...communicationSatelliteSettings },
        masterVisible: layerMasterStates.satellites !== false,
        visible: Boolean(communicationSatelliteLayer?.group?.visible),
        attached: Boolean(communicationSatelliteLayer?.group?.parent),
        status,
        stationPointsVisible: Boolean(communicationSatelliteLayer?.stationPoints?.visible),
        groundLinesVisible: Boolean(communicationSatelliteLayer?.groundLines?.visible),
        interLinesVisible: Boolean(communicationSatelliteLayer?.interLines?.visible),
        orbitPlanesVisible: Boolean(
          communicationSatelliteLayer?.orbitPlanes?.visible
        )
      };
    },
    country() {
      return {
        worldVisible: countrySettings.worldVisible,
        chinaVisible: countrySettings.chinaVisible,
        provincesVisible: countrySettings.provincesVisible,
        provinceColor: countrySettings.provinceColor,
        provinceOpacity: countrySettings.provinceOpacity,
        provinceLoaded: Boolean(countryProvinceLine),
        provinceVertexCount:
          countryProvinceLine?.geometry?.getAttribute('position')?.count ?? 0,
        provinceVisible: Boolean(countryProvinceLine?.visible),
        provinceStatus: countryProvincesStatus?.textContent ?? '',
        lightStrength: countryLightingUniforms.uCountryLightStrength.value,
        lightAmbient: countryLightingUniforms.uCountryLightAmbient.value,
        dayFactor: getCountryLightFactor(
          countryLightingUniforms.uCountrySunDirection.value.clone()
        ),
        nightFactor: getCountryLightFactor(
          countryLightingUniforms.uCountrySunDirection.value.clone().negate()
        )
      };
    },
    slitTile() {
      const analyze = (node) => {
        const geometry = createPatchGeometry(node, 1, 24);
        const flat = geometry.getAttribute('aFlatPosition');
        const index = geometry.index;
        let maxEdge = 0;
        let stretched = 0;
        let sample = null;
        const maskUv = geometry.getAttribute('aMaskUv');
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (let i = 0; i < flat.count; i += 1) {
          minX = Math.min(minX, flat.getX(i));
          maxX = Math.max(maxX, flat.getX(i));
          minY = Math.min(minY, flat.getY(i));
          maxY = Math.max(maxY, flat.getY(i));
        }
        for (let i = 0; i < index.count; i += 3) {
          const ids = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
          for (let e = 0; e < 3; e += 1) {
            const a = ids[e];
            const b = ids[(e + 1) % 3];
            const dx = flat.getX(a) - flat.getX(b);
            const dy = flat.getY(a) - flat.getY(b);
            const length = Math.hypot(dx, dy);
            maxEdge = Math.max(maxEdge, length);
            if (length > 0.5) {
              stretched += 1;
              if (!sample) {
                sample = ids.map((id) => ({
                  flat: [flat.getX(id), flat.getY(id)],
                  uv: [maskUv.getX(id), maskUv.getY(id)]
                }));
              }
            }
          }
        }
        const result = {
          vertices: flat.count,
          triangles: index.count / 3,
          maxEdge,
          stretched,
          sample,
          minX,
          maxX,
          minY,
          maxY
        };
        geometry.dispose();
        return result;
      };
      return {
        seamTile: analyze({
          z: 4,
          bounds: { west: -22.5, east: 0, north: 67.5, south: 45 }
        }),
        northAmericaTile: analyze({
          z: 4,
          bounds: { west: -135, east: -112.5, north: 67.5, south: 45 }
        })
      };
    },
    morphLineTest() {
      const test = (name, lon1, lat1, lon2, lat2) => {
        const positions = [];
        const flatPositions = [];
        appendMorphLineSegment(
          positions,
          flatPositions,
          lon1,
          lat1,
          lon2,
          lat2,
          1,
          0
        );
        let maxGap = 0;
        for (let i = 0; i + 5 < flatPositions.length; i += 6) {
          maxGap = Math.max(
            maxGap,
            Math.abs(flatPositions[i] - flatPositions[i + 3])
          );
        }
        return { name, points: flatPositions.length / 3, maxGap };
      };
      return [
        test('lat60strip', -22, 60, -18, 60),
        test('greenland', -30, 63, -5, 65),
        test('northamerica', -100, 59, -100, 61)
      ];
    },
    flatSeam() {
      return {
        southLon: FLAT_SEAM_SOUTH_LON,
        northLon: FLAT_SEAM_NORTH_LON,
        stepLat: FLAT_SEAM_STEP_LAT,
        samples: [
          { lon: -15, lat: 59, x: lonToFlatX(-15, 59) },
          { lon: -15, lat: 61, x: lonToFlatX(-15, 61) },
          { lon: 0, lat: 59, x: lonToFlatX(0, 59) },
          { lon: 0, lat: 61, x: lonToFlatX(0, 61) },
          { lon: -100, lat: 59, x: lonToFlatX(-100, 59) },
          { lon: -100, lat: 61, x: lonToFlatX(-100, 61) },
          { lon: -20, lat: 59, x: lonToFlatX(-20, 59) },
          { lon: -10, lat: 61, x: lonToFlatX(-10, 61) }
        ]
      };
    },
    baseGlobe() {
      return {
        type: baseGlobe.material.type,
        color: `#${baseGlobe.material.color.getHexString()}`,
        roughness: baseGlobe.material.roughness,
        specularIntensity: baseGlobe.material.specularIntensity,
        envMapIntensity: baseGlobe.material.envMapIntensity,
        radius: baseGlobe.geometry.parameters.radius
      };
    },
    // 默认视角探针：看保存了什么、当前相机换算出来是多少（验收用）。
    defaultView() {
      return {
        saved: savedDefaultView ? { ...savedDefaultView } : null,
        savedLabel: savedDefaultView ? defaultViewLabel(savedDefaultView) : '',
        current: describeCurrentView(),
        stored: (() => {
          try {
            return localStorage.getItem(DEFAULT_VIEW_STORAGE_KEY);
          } catch {
            return null;
          }
        })(),
        autoRotate: Boolean(controls.autoRotate),
        buttonText: saveDefaultViewButton?.textContent ?? '',
        buttonTitle: saveDefaultViewButton?.title ?? '',
        camera: camera.position.toArray().map((value) => Number(value.toFixed(3))),
        set(view) {
          const payload = {
            lon: Number(view.lon),
            lat: Number(view.lat),
            distance: Number(view.distance),
            autoRotate: view.autoRotate !== false
          };
          try {
            localStorage.setItem(DEFAULT_VIEW_STORAGE_KEY, JSON.stringify(payload));
          } catch {
            // ignore
          }
          savedDefaultView = readSavedDefaultView();
          syncDefaultViewButton();
          return savedDefaultView ? { ...savedDefaultView } : null;
        },
        aim(view) {
          setCameraToLonLat(Number(view.lon), Number(view.lat), Number(view.distance));
          return describeCurrentView();
        },
        clear() {
          clearSavedDefaultView();
          return { saved: null, current: describeCurrentView() };
        },
        reset() {
          applySavedDefaultView({ restoreRotation: true });
          return describeCurrentView();
        }
      };
    },
    layers() {
      return {
        menuVisible: !layersPanel?.classList.contains('hidden'),
        activeCategory:
          layersCategoryButtons.find((button) => button.classList.contains('active'))
            ?.dataset.layerCategory ?? '',
        railVisible: railSettings.visible,
        railColor: railSettings.color,
        railOpacity: railSettings.opacity,
        railLoaded: Boolean(highSpeedRailLine),
        railSegmentCount:
          highSpeedRailLine?.geometry?.getAttribute('position')?.count
            ? highSpeedRailLine.geometry.getAttribute('position').count / 2
            : 0,
        railLineVisible: Boolean(highSpeedRailLine?.visible),
        railStatus: railStatus?.textContent ?? '',
        flowVisible: railSettings.flowVisible,
        flowOpacity: railSettings.flowOpacity,
        flowHeight: railSettings.flowHeight,
        flowLoaded: Boolean(highSpeedRailFlow),
        flowVertexCount:
          highSpeedRailFlow?.geometry?.getAttribute('position')?.count ?? 0,
        flowFeatureCount: highSpeedRailFlow?.userData?.featureCount ?? 0,
        flowMin: highSpeedRailFlow?.userData?.flowMin ?? 0,
        flowMax: highSpeedRailFlow?.userData?.flowMax ?? 0,
        flowLayerVisible: Boolean(highSpeedRailFlow?.visible),
        flowFlatBounds: (() => {
          const attribute =
            highSpeedRailFlow?.geometry?.getAttribute('aFlatPosition');
          if (!attribute) return null;
          let minX = Infinity;
          let maxX = -Infinity;
          let minY = Infinity;
          let maxY = -Infinity;
          for (let index = 0; index < attribute.count; index += 1) {
            const x = attribute.getX(index);
            const y = attribute.getY(index);
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
          }
          return { minX, maxX, minY, maxY };
        })(),
        flowStatus: flowStatus?.textContent ?? '',
        stationsVisible: railSettings.stationsVisible,
        stationColor: railSettings.stationColor,
        stationOpacity: railSettings.stationOpacity,
        stationSize: railSettings.stationSize,
        stationsLoaded: Boolean(highSpeedRailStations),
        stationCount:
          highSpeedRailStations?.geometry?.getAttribute('position')?.count ?? 0,
        stationsLayerVisible: Boolean(highSpeedRailStations?.visible),
        stationNearbyOnly: railSettings.stationNearbyOnly,
        stationNearbyDistance: railSettings.stationNearbyDistance,
        stationVisibleCount: (() => {
          const distances = highSpeedRailStations?.userData?.stationDistances;
          if (!Array.isArray(distances)) return 0;
          if (!railSettings.stationNearbyOnly) return distances.length;
          return distances.filter(
            (distance) => distance <= railSettings.stationNearbyDistance
          ).length;
        })(),
        stationsStatus: stationsStatus?.textContent ?? '',
        stationTrafficVisible: railSettings.stationTrafficVisible,
        stationTrafficOpacity: railSettings.stationTrafficOpacity,
        stationTrafficHeight: railSettings.stationTrafficHeight,
        stationTrafficLoaded: Boolean(stationTrafficBars),
        stationTrafficCount: stationTrafficBars?.userData?.count ?? 0,
        stationTrafficMin: stationTrafficBars?.userData?.flowMin ?? 0,
        stationTrafficMax: stationTrafficBars?.userData?.flowMax ?? 0,
        stationTrafficLayerVisible: Boolean(stationTrafficBars?.visible),
        stationTrafficStatus: stationTrafficStatus?.textContent ?? '',
        onlineStatus: railOnlineStatus?.textContent ?? ''
      };
    },
    orbit() {
      return {
        settings: { ...orbitSettings },
        groupVisible: Boolean(orbitEffectGroup?.visible),
        hiddenBySatellites: orbitRingsHiddenBySatellites,
        animationTime: orbitAnimationTime,
        rings: orbitRingStates.map((ring) => ({
          radius: ring.config.radius,
          dotCount: ring.dotCount,
          coreTube: ring.core.geometry.parameters?.tube ?? null,
          glowTube: ring.glow.geometry.parameters?.tube ?? null,
          currentAngle: ring.currentAngle,
          rotation: [
            ring.pivot.rotation.x,
            ring.pivot.rotation.y,
            ring.pivot.rotation.z
          ],
          coreOpacity: ring.coreMaterial.opacity,
          glowOpacity: ring.glowMaterial.opacity,
          dotOpacity: ring.dotsMaterial.uniforms.uOpacity.value
        }))
      };
    },
    surfacePoints() {
      return {
        settings: { ...surfacePointsSettings },
        meshVisible: Boolean(surfacePointsMesh?.visible),
        count: surfacePointsMesh?.geometry?.userData?.count ?? 0,
        fade: surfacePointsMaterial?.uniforms?.uFade?.value ?? 0,
        opacity:
          surfacePointsMaterial?.uniforms?.uOpacity?.value ?? 0,
        sizePx:
          surfacePointsMaterial?.uniforms?.uSizePx?.value ?? 0
      };
    },
    layerMasters() {
      return {
        states: { ...layerMasterStates },
        population: {
          pointsVisible: Boolean(chinaPopulationPoints?.visible),
          barsVisible: Boolean(chinaPopulationBars?.visible)
        },
        transport: {
          railVisible: Boolean(highSpeedRailLine?.visible),
          stationsVisible: Boolean(highSpeedRailStations?.visible),
          flowVisible: Boolean(highSpeedRailFlow?.visible),
          stationTrafficVisible: Boolean(stationTrafficBars?.visible)
        },
        attack: {
          layerVisible: Boolean(attackEffectLayer?.group?.visible),
          reflectionVisible: Boolean(attackReflectionLayer?.group?.visible)
        },
        flight: {
          groupVisible: Boolean(flightLayer?.group?.visible)
        }
      };
    },
    flight() {
      return {
        info: flightLayer?.getInfo() ?? null,
        hoveredAirport: flightLayer?.getHoveredAirport() ?? null,
        pillar: flightLayer?.getPillarStatus?.() ?? null
      };
    },
    submarineCables() {
      const canvasRect = () => renderer.domElement.getBoundingClientRect();
      return {
        status: submarineCableLayer?.getStatus() ?? null,
        settings: { ...submarineCableSettings },
        groupVisible: Boolean(submarineCableLayer?.group?.visible),
        masterVisible: layerMasterStates.cables !== false,
        // 验收用：当前视角下登陆站的屏幕坐标 / 任意点的拾取结果（不用真的移动鼠标）。
        stationScreenPoints: () =>
          submarineCableLayer?.getStationScreenPoints(camera, canvasRect(), gradientUniforms.uMorph.value) ?? [],
        pickAt: (clientX, clientY) =>
          submarineCableLayer?.pick(clientX, clientY, camera, canvasRect(), gradientUniforms.uMorph.value) ?? null,
        hoverStats: { ...cableHoverStats },
        canvasCursor: renderer.domElement.style.cursor
      };
    },
    setFlightHovered(code) {
      return flightLayer?.setHoveredAirport(code || null) ?? null;
    },
    earthquakes() {
      return {
        status: earthquakeLayer?.getInfo() ?? null,
        settings: { ...earthquakeSettings },
        groupVisible: Boolean(earthquakeLayer?.group?.visible),
        masterVisible: layerMasterStates.earthquake !== false,
        meta: earthquakeMeta ? { ...earthquakeMeta } : null,
        loadFailed: earthquakeLoadFailed,
        animationTime: earthquakeAnimationTime,
        instanceCount: earthquakeLayer?.mesh?.geometry?.instanceCount ?? 0,
        // 时间轴探针：播放头、UTC 时刻、已发生条数
        time: earthquakeLayer?.getInfo().time ?? null,
        probeTime(position) {
          return earthquakeLayer?.getInfo().probeTime(position) ?? null;
        },
        // 验收用：直接设定播放头（只改 uniform，不重建缓冲）
        setTime(position) {
          setEarthquakeTime(position, { persist: false });
          return earthquakeLayer?.getInfo().time ?? null;
        },
        setPlaying(playing) {
          earthquakeSettings.timePlaying = playing === true;
          saveEarthquakeSettings();
          applyEarthquakeSettings();
          return earthquakeSettings.timePlaying;
        },
        // 验收用：拖尾窗口（天），0 = 全部保留；同样只改 uniform
        setTailDays(days) {
          earthquakeSettings.timeTailDays = Math.min(
            30,
            Math.max(0, Number(days) || 0)
          );
          earthquakeLayer?.update({ tailDays: earthquakeSettings.timeTailDays });
          saveEarthquakeSettings();
          syncEarthquakePanel();
          updateEarthquakeStatus();
          updateEarthquakeTimeUi();
          return { tailDays: earthquakeSettings.timeTailDays, ...(earthquakeLayer?.getInfo().time ?? {}) };
        },
        // UI 回读：确认面板读数/按钮文案和状态一致
        ui() {
          return {
            clock: earthquakeTimeValue?.textContent ?? null,
            count: earthquakeTimeCount?.textContent ?? null,
            playLabel: earthquakeTimePlayButton?.textContent ?? null,
            slider: earthquakeTimeInput ? Number(earthquakeTimeInput.value) : null,
            axisChecked: Boolean(earthquakeTimeAxisInput?.checked),
            speedLabel: earthquakeTimeSpeedValue?.textContent ?? null,
            freshLabel: earthquakeTimeFreshValue?.textContent ?? null,
            tailSlider: earthquakeTimeTailInput ? Number(earthquakeTimeTailInput.value) : null,
            tailLabel: earthquakeTimeTailValue?.textContent ?? null,
            tailDisabled: Boolean(earthquakeTimeTailInput?.disabled),
            statusText: earthquakeStatus?.textContent ?? null
          };
        },
        // 验收用：把当前实例的球面半径 / 顶面高度 dumps 出来，确认真的贴在球壳上
        probeInstances(limit = 5) {
          const geometry = earthquakeLayer?.mesh?.geometry;
          if (!geometry) return null;
          const origin = geometry.getAttribute('aOrigin');
          if (!origin) return null;
          const timeAttr = geometry.getAttribute('aTime');
          const count = Math.min(limit, origin.count);
          const samples = [];
          for (let index = 0; index < count; index += 1) {
            const x = origin.getX(index);
            const y = origin.getY(index);
            const z = origin.getZ(index);
            samples.push({
              radius: Math.hypot(x, y, z),
              scale: geometry.getAttribute('aScale').getX(index),
              depth: geometry.getAttribute('aDepth').getX(index),
              time: timeAttr ? timeAttr.getX(index) : null,
              phase: geometry.getAttribute('aPhase').getX(index)
            });
          }
          return samples;
        },
        // 验收用：把「正面朝向镜头」的地震点连同时刻一起投到屏幕坐标。
        // 时间轴的像素级断言靠它：某个点 aTime = 0.5，播放头 0.02 时它那块像素必须是空的，
        // 播放头 0.55 时必须亮起来。
        frontTimes(limit = 40) {
          const geometry = earthquakeLayer?.mesh?.geometry;
          if (!geometry || !camera) return null;
          const origin = geometry.getAttribute('aOrigin');
          const timeAttr = geometry.getAttribute('aTime');
          if (!origin || !timeAttr) return null;
          camera.updateMatrixWorld();
          const rect = renderer.domElement.getBoundingClientRect();
          const normal = new THREE.Vector3();
          const viewDirection = new THREE.Vector3();
          const base = new THREE.Vector3();
          const projected = new THREE.Vector3();
          const list = [];
          for (let index = 0; index < origin.count; index += 1) {
            base.set(origin.getX(index), origin.getY(index), origin.getZ(index));
            const radius = base.length();
            if (!radius) continue;
            normal.copy(base).multiplyScalar(1 / radius);
            if (normal.dot(camera.position) <= radius) continue;
            viewDirection.copy(camera.position).sub(base).normalize();
            projected.copy(base).project(camera);
            if (projected.z < -1 || projected.z > 1) continue;
            list.push({
              index,
              x: Math.round(rect.left + (projected.x * 0.5 + 0.5) * rect.width),
              y: Math.round(rect.top + (-projected.y * 0.5 + 0.5) * rect.height),
              limbness: Number(Math.abs(normal.dot(viewDirection)).toFixed(3)),
              time: Number(timeAttr.getX(index).toFixed(4)),
              scale: Number(geometry.getAttribute('aScale').getX(index).toFixed(4)),
              mag: Number(
                (
                  2 +
                  Math.pow(
                    Math.max(0, geometry.getAttribute('aScale').getX(index) - 0.0032) / 0.0021,
                    1 / 1.5
                  )
                ).toFixed(2)
              )
            });
          }
          // 按「越正对镜头越靠前」排序：limbness 小的在地球边缘，切平面四边形会被压成一条线
          list.sort((a, b) => b.limbness - a.limbness);
          return { total: list.length, front: list.slice(0, limit) };
        },
        // 验收用：回读若干个地震光点的屏幕坐标 + 「离球面边缘多近」（limbness = |法线·视线|，
        // 越小越靠边缘）。光点现在铺在地表切平面上，靠边缘的会被透视压扁成细条，
        // 用这里的坐标去截图里量长宽比，就能证明它不再是正对摄像机的 billboard。
        probeScreenPoints() {
          const geometry = earthquakeLayer?.mesh?.geometry;
          if (!geometry || !camera) return null;
          const origin = geometry.getAttribute('aOrigin');
          if (!origin) return null;
          camera.updateMatrixWorld();
          const rect = renderer.domElement.getBoundingClientRect();
          const normal = new THREE.Vector3();
          const viewDirection = new THREE.Vector3();
          const base = new THREE.Vector3();
          const projected = new THREE.Vector3();
          const candidates = [];
          for (let index = 0; index < origin.count; index += 1) {
            base.set(origin.getX(index), origin.getY(index), origin.getZ(index));
            const radius = base.length();
            if (!radius) continue;
            normal.copy(base).multiplyScalar(1 / radius);
            // 只取正面（在地球剪影以内）的点
            if (normal.dot(camera.position) <= radius) continue;
            viewDirection.copy(camera.position).sub(base).normalize();
            projected.copy(base).project(camera);
            if (projected.z < -1 || projected.z > 1) continue;
            candidates.push({
              index,
              x: Math.round(rect.left + (projected.x * 0.5 + 0.5) * rect.width),
              y: Math.round(rect.top + (-projected.y * 0.5 + 0.5) * rect.height),
              limbness: Number(Math.abs(normal.dot(viewDirection)).toFixed(3)),
              scale: Number(geometry.getAttribute('aScale').getX(index).toFixed(4))
            });
          }
          if (!candidates.length) return null;
          candidates.sort((a, b) => a.limbness - b.limbness);
          // 按「目标倾斜角」挑点：limbness 0.3~0.5 的点既在正面、又明显斜视，
          // 贴地圆片在这里应被压扁成 aspect ≈ limbness 的椭圆（billboard 则恒为正圆），
          // 且远离球面剪影、不会被地球挡住，排除「被遮挡剪成月牙」的假阳性。
          const picked = [];
          [0.25, 0.4, 0.55, 0.7, 0.85, 0.97].forEach((target) => {
            let best = null;
            let bestDelta = Infinity;
            candidates.forEach((candidate) => {
              const delta = Math.abs(candidate.limbness - target);
              if (delta >= bestDelta) return;
              if (picked.some((chosen) => Math.hypot(chosen.x - candidate.x, chosen.y - candidate.y) < 70)) return;
              best = candidate;
              bestDelta = delta;
            });
            if (best) picked.push({ ...best, target });
          });
          return {
            total: candidates.length,
            limb: candidates.slice(0, 6),
            center: candidates.slice(-6).reverse(),
            tilted: picked
          };
        }
      };
    },
    typhoons() {
      return {
        status: typhoonLayer?.getInfo() ?? null,
        settings: { ...typhoonSettings },
        groupVisible: Boolean(typhoonLayer?.group?.visible),
        masterVisible: layerMasterStates.typhoon !== false,
        meta: typhoonMeta ? { ...typhoonMeta } : null,
        loadFailed: typhoonLoadFailed,
        animationTime: typhoonAnimationTime,
        segmentCount: typhoonLayer?.trackMesh?.geometry?.instanceCount ?? 0,
        markerCount: typhoonLayer?.markerMesh?.geometry?.instanceCount ?? 0,
        // 验收用：读回前几段路径的球面半径 / 平面坐标 / 两端风速
        probeTrack(limit = 4) {
          return typhoonLayer?.getInfo().probeTrack(limit) ?? null;
        },
        probeMarkers(limit = 4) {
          return typhoonLayer?.getInfo().probeMarkers(limit) ?? null;
        },
        // 时间轴探针：当前播放头、日期、可见系统统计
        time: typhoonLayer?.getInfo().time ?? null,
        probeTime(position) {
          return typhoonLayer?.getInfo().probeTime(position) ?? null;
        },
        // 聚焦系统：生命周期 / 当前强度 / 预报与风圈状态（只画一个系统时全从这里读）
        focus: typhoonLayer?.getInfo().focus ?? null,
        focusPayload: typhoonFocusPayload
          ? {
              source: typhoonFocusPayload.source,
              feed: typhoonFocusPayload.feed,
              generatedAt: typhoonFocusPayload.generatedAt,
              query: typhoonFocusPayload.query,
              points: typhoonFocusPayload.storm?.points?.length ?? 0
            }
          : null,
        // 风圈探针：当前播放头附近生效的实例、四象限半径、权重
        probeRadii(position = typhoonPlayhead()) {
          return typhoonLayer?.getInfo().probeRadii(position) ?? null;
        },
        // 验收用：临时改聚焦相关设置（不落盘）
        setFocusOption(patch = {}) {
          for (const key of [
            'focus',
            'forecast',
            'forecastOpacity',
            'windRadii',
            'windRadiiOpacity',
            'windRadiiScale'
          ]) {
            if (patch[key] === undefined) continue;
            typhoonSettings[key] =
              key === 'focus' || key === 'forecast' || key === 'windRadii'
                ? Boolean(patch[key])
                : Number(patch[key]);
          }
          typhoonSettings = sanitizeTyphoonSettings(typhoonSettings);
          applyTyphoonSettings();
          return Boolean(typhoonSettings.focus);
        },
        aimFocus() {
          return aimAtTyphoonFocus();
        },
        // 验收用（临时、不落盘）：把本图层全部颜色改成同一个值，包含预报轨迹与三层风圈。
        // 这样截图里该颜色只可能来自台风图层，按颜色计数即可证明预报/风圈确实画出来了。
        debugPalette(hex = '#ff00ff', radiiHex = null) {
          const color = typeof hex === 'string' ? hex : '#ff00ff';
          const radiiColor = typeof radiiHex === 'string' ? radiiHex : color;
          typhoonSettings.colorWeak = color;
          typhoonSettings.colorMid = color;
          typhoonSettings.colorStrong = color;
          typhoonSettings.opacity = 1;
          typhoonSettings.forecastOpacity = 1;
          typhoonSettings.windRadiiOpacity = 1;
          typhoonLayer?.apply({
            ...typhoonSettings,
            timePosition: typhoonPlayhead(),
            visible: true,
            morph: clamp01(gradientUniforms.uMorph.value),
            forecastColor: color,
            windRadiiColors: [radiiColor, radiiColor, radiiColor]
          });
          syncTyphoonPanel();
          return { palette: color, radii: radiiColor };
        },
        // 验收用：直接设定播放头（不重建缓冲）。position 缺省时用毫秒时间戳
        setTime(position) {
          const value = Number.isFinite(Number(position))
            ? Number(position)
            : Number(position?.position);
          if (!Number.isFinite(value)) return null;
          typhoonSettings.timeAxis = true;
          setTyphoonTime(value);
          return typhoonLayer?.getInfo().time ?? null;
        },
        setPlaying(playing) {
          typhoonSettings.timePlaying = Boolean(playing);
          applyTyphoonSettings();
          return Boolean(typhoonSettings.timePlaying);
        },
        // 验收用：把「当前时刻的台风位置」和「它的终点位置」投到屏幕坐标上，
        // 用于像素核对「图标跟着时间走、未来那段还没画出来」
        probeHeadScreen(limit = 4, position = typhoonPlayhead()) {
          if (!typhoonLayer || !camera) return null;
          const heads = typhoonLayer.getInfo().probeHeads(limit, position);
          if (!heads?.length) return null;
          camera.updateMatrixWorld();
          const rect = renderer.domElement.getBoundingClientRect();
          const project = (point, flat) => {
            const sphere = new THREE.Vector3(point[0], point[1], point[2]);
            const plane = new THREE.Vector3(flat[0], flat[1], flat[2]);
            const mixed = sphere.clone().lerp(plane, clamp01(gradientUniforms.uMorph.value));
            const radius = sphere.length() || 1;
            const normal = sphere.clone().multiplyScalar(1 / radius);
            const projected = mixed.clone().project(camera);
            return {
              x: Math.round(rect.left + (projected.x * 0.5 + 0.5) * rect.width),
              y: Math.round(rect.top + (-projected.y * 0.5 + 0.5) * rect.height),
              // > 0 表示这一点朝着相机（在正面），< 0 在背面
              facing: Number(normal.dot(camera.position.clone().sub(sphere).normalize()).toFixed(3)),
              depth: Number(projected.z.toFixed(3))
            };
          };
          return heads.map((head) => ({
            name: head.name,
            basin: head.basin,
            progress: head.progress,
            wind: Math.round(head.wind),
            at: project(head.head, head.headFlat),
            end: project(head.tail, head.tailFlat)
          }));
        },
        ui: {
          clock: typhoonTimeValue?.textContent ?? null,
          count: typhoonTimeCount?.textContent ?? null,
          playLabel: typhoonTimePlayButton?.textContent ?? null,
          slider: typhoonTimeInput ? Number(typhoonTimeInput.value) : null,
          axisChecked: Boolean(typhoonTimeAxisInput?.checked),
          speedLabel: typhoonTimeSpeedValue?.textContent ?? null,
          speedRange: typhoonTimeSpeedInput
            ? [
                Number(typhoonTimeSpeedInput.min),
                Number(typhoonTimeSpeedInput.max),
                Number(typhoonTimeSpeedInput.value)
              ]
            : null,
          tailLabel: typhoonTimeTailValue?.textContent ?? null,
          focus: {
            enabled: Boolean(typhoonFocusInput?.checked),
            state: typhoonFocusState?.textContent ?? null,
            info: typhoonFocusInfo?.textContent ?? null,
            forecast: Boolean(typhoonForecastInput?.checked),
            windRadii: Boolean(typhoonWindRadiiInput?.checked),
            forecastLabel: typhoonForecastOpacityValue?.textContent ?? null,
            radiiLabel: typhoonWindRadiiOpacityValue?.textContent ?? null,
            scaleLabel: typhoonWindRadiiScaleValue?.textContent ?? null
          },
          overflow: (() => {
            const panel = document.querySelector('[data-layer-content="typhoon"]');
            if (!panel) return null;
            return {
              horizontal: panel.scrollWidth - panel.clientWidth,
              timerEntry: document.getElementById('typhoon-time')?.getBoundingClientRect()
                ?.width ?? null
            };
          })()
        }
      };
    },
    countryFill() {
      const geometry = countryFillMesh?.geometry;
      const positionAttribute = geometry?.getAttribute('position');
      const flatAttribute = geometry?.getAttribute('aFlatPosition');
      const sphereSampler = () => {
        if (!positionAttribute) return null;
        const count = positionAttribute.count;
        const step = Math.max(1, Math.floor(count / 4000));
        let minRadius = Infinity;
        let maxRadius = -Infinity;
        for (let index = 0; index < count; index += step) {
          const radius = Math.hypot(
            positionAttribute.getX(index),
            positionAttribute.getY(index),
            positionAttribute.getZ(index)
          );
          if (radius < minRadius) minRadius = radius;
          if (radius > maxRadius) maxRadius = radius;
        }
        return {
          min: Number(minRadius.toFixed(5)),
          max: Number(maxRadius.toFixed(5))
        };
      };
      const flatSampler = () => {
        if (!flatAttribute) return null;
        const count = flatAttribute.count;
        const step = Math.max(1, Math.floor(count / 20000));
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        let outOfRange = 0;
        for (let index = 0; index < count; index += step) {
          const x = flatAttribute.getX(index);
          const y = flatAttribute.getY(index);
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (x < -1.001 || x > 1.001) outOfRange += 1;
        }
        return {
          minX: Number(minX.toFixed(4)),
          maxX: Number(maxX.toFixed(4)),
          minY: Number(minY.toFixed(4)),
          maxY: Number(maxY.toFixed(4)),
          outOfRange
        };
      };
      const uniform = (name) => countryFillMaterial?.uniforms?.[name]?.value ?? null;
      const sampleAlpha = (country, time) => {
        const waveA = 0.5 + 0.5 * Math.sin(time * country.freq + country.phase);
        const waveB =
          0.5 + 0.5 * Math.sin(time * country.freq * 1.73 + country.phase * 2.11 + 1.7);
        const waveC =
          0.5 + 0.5 * Math.sin(time * country.freq * 0.43 + country.phase * 0.37 + 4.2);
        const layered = waveA * 0.55 + waveB * 0.3 + waveC * 0.15;
        const randomness = clamp01(countryFillSettings.randomness);
        const swing = waveA + (layered - waveA) * randomness;
        const min = Number(uniform('uMinOpacity') ?? countryFillSettings.minOpacity);
        const max = Number(uniform('uMaxOpacity') ?? countryFillSettings.maxOpacity);
        return min + (max - min) * swing;
      };

      return {
        settings: { ...countryFillSettings },
        buildState: countryFillBuildState,
        source: countryFillSourceLabel,
        stats: countryFillStats ? { ...countryFillStats } : null,
        meshes: countryFillGroup.children.length,
        meshVisible: Boolean(countryFillMesh?.visible),
        groupVisible: Boolean(countryFillGroup.visible),
        ready: Boolean(positionAttribute && positionAttribute.count > 0),
        vertices: positionAttribute ? positionAttribute.count : 0,
        triangleCount: geometry?.index ? geometry.index.count / 3 : 0,
        countryCount: countryFillCountries.length,
        animationTime: Number(countryFillAnimationTime.toFixed(3)),
        uniforms: {
          color: uniform('uColor')?.getHexString ? `#${uniform('uColor').getHexString()}` : null,
          minOpacity: uniform('uMinOpacity'),
          maxOpacity: uniform('uMaxOpacity'),
          randomness: uniform('uRandomness'),
          time: Number((uniform('uTime') ?? 0).toFixed(3)),
          morph: uniform('uMorph')
        },
        statusText: countryFillStatus?.textContent ?? null,
        sphereRadii: sphereSampler(),
        flatBounds: flatSampler(),
        // 用与片元着色器完全相同的公式在 JS 里复算，用来证明「各国透明度确实不同且都在区间内」
        sampleAlphas(limit = 10, time = countryFillAnimationTime) {
          const sample = countryFillCountries.slice(0, Math.max(0, limit));
          return sample.map((country) => ({
            name: country.name,
            iso: country.iso,
            phase: country.phase,
            freq: country.freq,
            triangles: country.triangles,
            alpha: Number(sampleAlpha(country, time).toFixed(4))
          }));
        },
        alphaSpread(time = countryFillAnimationTime) {
          if (!countryFillCountries.length) {
            return { min: null, max: null, spread: null };
          }
          let min = Infinity;
          let max = -Infinity;
          for (const country of countryFillCountries) {
            const alpha = sampleAlpha(country, time);
            if (alpha < min) min = alpha;
            if (alpha > max) max = alpha;
          }
          return {
            min: Number(min.toFixed(4)),
            max: Number(max.toFixed(4)),
            spread: Number((max - min).toFixed(4))
          };
        },
        set(patch = {}) {
          countryFillSettings = sanitizeCountryFillSettings({
            ...countryFillSettings,
            ...patch
          });
          syncCountryFillPanel();
          saveCountryFillSettings();
          return { ...countryFillSettings };
        },
        rebuild() {
          return ensureCountryFillGeometry(true);
        },
        // 调试用：直接把形变进度按到某个值（0 球体 / 1 平面），用于检查平面图里的面片位置。
        setMorph(value = 1) {
          const morph = THREE.MathUtils.clamp(Number(value) || 0, 0, 1);
          gradientUniforms.uMorph.value = morph;
          updateCountryFillAnimation(0);
          return morph;
        }
      };
    },
    flow() {
      const info = flowLayer ? flowLayer.getInfo() : null;
      const radiusRange = (mesh) => {
        const attribute = mesh?.geometry?.getAttribute('position');
        if (!attribute) return null;
        const step = Math.max(1, Math.floor(attribute.count / 4000));
        let min = Infinity;
        let max = -Infinity;
        for (let index = 0; index < attribute.count; index += step) {
          const radius = Math.hypot(
            attribute.getX(index),
            attribute.getY(index),
            attribute.getZ(index)
          );
          if (radius < min) min = radius;
          if (radius > max) max = radius;
        }
        return {
          min: Number(min.toFixed(5)),
          max: Number(max.toFixed(5))
        };
      };
      const flatRange = (mesh) => {
        const attribute = mesh?.geometry?.getAttribute('aFlatPosition');
        if (!attribute) return null;
        const step = Math.max(1, Math.floor(attribute.count / 8000));
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        let outOfRange = 0;
        for (let index = 0; index < attribute.count; index += step) {
          const x = attribute.getX(index);
          const y = attribute.getY(index);
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (x < -1.001 || x > 1.001) outOfRange += 1;
        }
        return {
          minX: Number(minX.toFixed(4)),
          maxX: Number(maxX.toFixed(4)),
          minY: Number(minY.toFixed(4)),
          maxY: Number(maxY.toFixed(4)),
          outOfRange
        };
      };
      return {
        settings: { ...flowSettings },
        masterVisible: layerMasterStates.flow !== false,
        loaded: Boolean(
          info && (info.stats.wind.particles || info.stats.current.particles)
        ),
        failed: flowLoadFailed,
        groupVisible: Boolean(flowLayer?.group?.visible),
        windVisible: Boolean(flowLayer?.meshes?.wind?.visible),
        currentVisible: Boolean(flowLayer?.meshes?.current?.visible),
        stats: info?.stats || null,
        grid: info?.grid || null,
        fieldMeta: info?.fieldMeta || null,
        style: info?.style || null,
        sphereRadius: {
          wind: radiusRange(flowLayer?.meshes?.wind),
          current: radiusRange(flowLayer?.meshes?.current)
        },
        flatBounds: {
          wind: flatRange(flowLayer?.meshes?.wind),
          current: flatRange(flowLayer?.meshes?.current)
        },
        uniform: flowLayer
          ? {
              time: Number(flowLayer.meshes.wind.material.uniforms.uTime.value.toFixed(3)),
              opacity: flowLayer.meshes.wind.material.uniforms.uOpacity.value,
              speed: flowLayer.meshes.wind.material.uniforms.uSpeed.value,
              width: Number(
                flowLayer.meshes.wind.material.uniforms.uWidth.value.toFixed(6)
              ),
              dashes: flowLayer.meshes.wind.material.uniforms.uDashes.value
            }
          : null,
        statusText: windFlowStatus?.textContent ?? '',
        morph: gradientUniforms.uMorph.value,
        set(patch = {}) {
          flowSettings = sanitizeFlowSettings({ ...flowSettings, ...patch });
          applyFlowSettings();
          saveFlowSettings();
          return { ...flowSettings };
        }
      };
    },
    // 效果模板快照（验收用）：直接看到 version 与各图层字段，不用点面板存一次模板。
    earthStyleSnapshot() {
      return captureEarthStyleSnapshot();
    },
    powerPlants() {
      const info = powerPlantLayer ? powerPlantLayer.getInfo() : null;
      const attribute = powerPlantLayer?.mesh?.geometry?.getAttribute('position');
      let minRadius = Infinity;
      let maxRadius = -Infinity;
      if (attribute && attribute.count) {
        const step = Math.max(1, Math.floor(attribute.count / 6000));
        for (let index = 0; index < attribute.count; index += step) {
          const radius = Math.hypot(
            attribute.getX(index),
            attribute.getY(index),
            attribute.getZ(index)
          );
          if (radius < minRadius) minRadius = radius;
          if (radius > maxRadius) maxRadius = radius;
        }
      }
      return {
        settings: {
          ...powerPlantSettings,
          fuelVisible: powerPlantSettings.fuelVisible.slice()
        },
        masterVisible: layerMasterStates.powerPlants !== false,
        loaded: Boolean(info && info.total),
        failed: powerPlantLoadFailed,
        groupVisible: Boolean(powerPlantLayer?.group?.visible),
        total: info?.total ?? 0,
        capacityGW: info?.capacityGW ?? 0,
        shown: info?.shown ?? 0,
        shownCapacityGW: info?.shownCapacityGW ?? 0,
        fuels: info?.fuels || [],
        meta: info?.meta || powerPlantMeta || null,
        style: info?.style || null,
        uniforms: info?.uniforms || null,
        attributes: info?.attributes || null,
        sample: info?.sample || [],
        viewCamera: (() => {
          const mesh = powerPlantLayer?.mesh;
          if (!mesh) return null;
          const point = new THREE.Vector3();
          mesh.updateWorldMatrix(true, false);
          point.setFromMatrixPosition(mesh.matrixWorld);
          const view = point.clone().applyMatrix4(camera.matrixWorldInverse);
          return {
            camera: camera.position.toArray().map((value) => Number(value.toFixed(3))),
            distance: Number(camera.position.distanceTo(point).toFixed(3)),
            viewZ: Number(view.z.toFixed(3)),
            matrixScale: Number(
              new THREE.Vector3()
                .setFromMatrixColumn(mesh.matrixWorld, 0)
                .length()
                .toFixed(3)
            )
          };
        })(),
        sphereRadius: Number.isFinite(minRadius)
          ? {
              min: Number(minRadius.toFixed(5)),
              max: Number(maxRadius.toFixed(5))
            }
          : null,
        statusText: powerStatus?.textContent ?? '',
        fuelGrid: powerFuelGrid
          ? Array.from(powerFuelGrid.querySelectorAll('[data-power-fuel]')).map(
              (button) => ({
                fuel: POWER_FUEL_PALETTE[Number(button.dataset.powerFuel)]?.key ?? '',
                on: button.classList.contains('is-on')
              })
            )
          : [],
        set(patch = {}) {
          powerPlantSettings = sanitizePowerPlantSettings({
            ...powerPlantSettings,
            ...patch
          });
          applyPowerPlantSettings();
          savePowerPlantSettings();
          return {
            ...powerPlantSettings,
            fuelVisible: powerPlantSettings.fuelVisible.slice()
          };
        }
      };
    },
    nightLights() {
      const info = nightLightsEffect ? nightLightsEffect.getInfo() : null;
      return {
        settings: { ...nightLightsSettings },
        ...info,
        meshVisible: Boolean(nightLightsEffect?.mesh?.visible),
        statusText: nightLightsStatus?.textContent ?? '',
        set(patch = {}) {
          nightLightsSettings = sanitizeNightLightsSettings({
            ...nightLightsSettings,
            ...patch
          });
          applyNightLightsSettings();
          saveNightLightsSettings();
          return { ...nightLightsSettings };
        }
      };
    },
    attack() {
      return {
        settings: { ...attackSettings },
        reflection: { ...attackReflectionSettings },
        layerVisible: Boolean(attackEffectLayer?.group?.visible),
        reflectionVisible: Boolean(attackReflectionLayer?.group?.visible),
        animationTime: attackAnimationTime,
        animationPaused: attackAnimationPaused,
        planarMix: attackReflectionUniforms.uAttackReflectionPlanarMix.value,
        sphericalMix: attackReflectionUniforms.uAttackReflectionSphericalMix.value,
        transitionOpacity:
          attackReflectionUniforms.uAttackReflectionTransitionOpacity.value,
        strength: attackReflectionUniforms.uAttackReflectionStrength.value,
        mirrorStrength:
          attackReflectionUniforms.uAttackReflectionMirrorStrength.value,
      };
    },
    setAttackPaused(paused) {
      attackAnimationPaused = Boolean(paused);
      return attackAnimationPaused;
    },
    setAttackReflection(patch = {}) {
      Object.entries(patch).forEach(([key, value]) => {
        if (key === 'strength') {
          attackReflectionUniforms.uAttackReflectionStrength.value = Number(value);
        } else if (key === 'mirrorStrength') {
          attackReflectionUniforms.uAttackReflectionMirrorStrength.value = Number(value);
        } else if (key in attackReflectionSettings) {
          attackReflectionSettings[key] = value;
        }
      });
      return window.__earthDebug.attack();
    }
  };
}









































































































































































