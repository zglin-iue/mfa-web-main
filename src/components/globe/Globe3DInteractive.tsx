/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { geoCentroid } from 'd3-geo';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

interface GlobeProps {
  selectedCountryIso: string;
  centroids: Record<string, { lat: number; lng: number }>;
  onCountrySelect?: (iso3: string) => void;
}

/* ------------------------------------------------------------------ */
/*  Constants & Config                                                 */
/* ------------------------------------------------------------------ */

const R = 1; // earth radius
const MARKER_R = 1.006;
const ARC_R = 1.012;

// Major trade hub cities with coordinates
const HUBS: Record<string, { lat: number; lng: number; label: string }> = {
  CHN: { lat: 39.9, lng: 116.4, label: 'Beijing' },
  USA: { lat: 38.9, lng: -77.0, label: 'Washington' },
  JPN: { lat: 35.7, lng: 139.7, label: 'Tokyo' },
  ARE: { lat: 25.2, lng: 55.3, label: 'Dubai' },
  AUS: { lat: -33.9, lng: 151.2, label: 'Sydney' },
  CAN: { lat: 45.4, lng: -75.7, label: 'Ottawa' },
  BRA: { lat: -15.8, lng: -47.9, label: 'Brasilia' },
  GBR: { lat: 51.5, lng: -0.1, label: 'London' },
  FRA: { lat: 48.9, lng: 2.3, label: 'Paris' },
  DEU: { lat: 52.5, lng: 13.4, label: 'Berlin' },
  IND: { lat: 28.6, lng: 77.2, label: 'New Delhi' },
  KOR: { lat: 37.6, lng: 127.0, label: 'Seoul' },
  RUS: { lat: 55.8, lng: 37.6, label: 'Moscow' },
  ITA: { lat: 41.9, lng: 12.5, label: 'Rome' },
  ESP: { lat: 40.4, lng: -3.7, label: 'Madrid' },
  MEX: { lat: 19.4, lng: -99.1, label: 'Mexico City' },
  IDN: { lat: -6.2, lng: 106.8, label: 'Jakarta' },
  SAU: { lat: 24.7, lng: 46.7, label: 'Riyadh' },
  TUR: { lat: 39.9, lng: 32.9, label: 'Ankara' },
  ZAF: { lat: -25.7, lng: 28.2, label: 'Pretoria' },
  SGP: { lat: 1.4, lng: 103.8, label: 'Singapore' },
  MYS: { lat: 3.1, lng: 101.7, label: 'Kuala Lumpur' },
  THA: { lat: 13.8, lng: 100.5, label: 'Bangkok' },
  VNM: { lat: 21.0, lng: 105.8, label: 'Hanoi' },
  PHL: { lat: 14.6, lng: 121.0, label: 'Manila' },
  NGA: { lat: 9.1, lng: 7.5, label: 'Abuja' },
  EGY: { lat: 30.0, lng: 31.2, label: 'Cairo' },
  NOR: { lat: 59.9, lng: 10.7, label: 'Oslo' },
  AUT: { lat: 48.2, lng: 16.4, label: 'Vienna' },
  NZL: { lat: -41.3, lng: 174.8, label: 'Wellington' },
  POL: { lat: 52.2, lng: 21.0, label: 'Warsaw' },
  NLD: { lat: 52.4, lng: 4.9, label: 'Amsterdam' },
  BEL: { lat: 50.8, lng: 4.4, label: 'Brussels' },
  CHE: { lat: 46.9, lng: 7.4, label: 'Bern' },
  SWE: { lat: 59.3, lng: 18.1, label: 'Stockholm' },
  COL: { lat: 4.7, lng: -74.1, label: 'Bogota' },
  ARG: { lat: -34.6, lng: -58.4, label: 'Buenos Aires' },
  CHL: { lat: -33.4, lng: -70.7, label: 'Santiago' },
  PER: { lat: -12.0, lng: -77.0, label: 'Lima' },
  UKR: { lat: 50.4, lng: 30.5, label: 'Kyiv' },
  ROU: { lat: 44.4, lng: 26.1, label: 'Bucharest' },
  HUN: { lat: 47.5, lng: 19.0, label: 'Budapest' },
  CZE: { lat: 50.1, lng: 14.4, label: 'Prague' },
  PRT: { lat: 38.7, lng: -9.1, label: 'Lisbon' },
  GRC: { lat: 37.9, lng: 23.7, label: 'Athens' },
  ISR: { lat: 31.8, lng: 35.2, label: 'Jerusalem' },
  IRL: { lat: 53.3, lng: -6.3, label: 'Dublin' },
  FIN: { lat: 60.2, lng: 24.9, label: 'Helsinki' },
  DNK: { lat: 55.7, lng: 12.6, label: 'Copenhagen' },
  GHA: { lat: 5.6, lng: -0.2, label: 'Accra' },
  KEN: { lat: -1.3, lng: 36.8, label: 'Nairobi' },
  ETH: { lat: 9.0, lng: 38.7, label: 'Addis Ababa' },
  SAU_ARE: { lat: 25.2, lng: 55.3, label: 'Gulf' },
  IRN: { lat: 35.7, lng: 51.4, label: 'Tehran' },
  MNG: { lat: 47.9, lng: 106.9, label: 'Ulaanbaatar' },
  FJI: { lat: -18.1, lng: 178.4, label: 'Suva' },
  LKA: { lat: 6.9, lng: 79.8, label: 'Colombo' },
};

const HUB_CHINESE_LABELS: Record<string, string> = {
  CHN: '北京',
  USA: '华盛顿',
  JPN: '东京',
  ARE: '迪拜',
  AUS: '悉尼',
  CAN: '渥太华',
  BRA: '巴西利亚',
  GBR: '伦敦',
  FRA: '巴黎',
  DEU: '柏林',
  IND: '新德里',
  KOR: '首尔',
  RUS: '莫斯科',
  ITA: '罗马',
  ESP: '马德里',
  MEX: '墨西哥城',
  IDN: '雅加达',
  SAU: '利雅得',
  TUR: '安卡拉',
  ZAF: '比勒陀利亚',
  SGP: '新加坡',
  MYS: '吉隆坡',
  THA: '曼谷',
  VNM: '河内',
  PHL: '马尼拉',
  NGA: '阿布贾',
  EGY: '开罗',
  NOR: '奥斯陆',
  AUT: '维也纳',
  NZL: '惠灵顿',
  POL: '华沙',
  NLD: '阿姆斯特丹',
  BEL: '布鲁塞尔',
  CHE: '伯尔尼',
  SWE: '斯德哥尔摩',
  COL: '波哥大',
  ARG: '布宜诺斯艾利斯',
  CHL: '圣地亚哥',
  PER: '利马',
  UKR: '基辅',
  ROU: '布加勒斯特',
  HUN: '布达佩斯',
  CZE: '布拉格',
  PRT: '里斯本',
  GRC: '雅典',
  ISR: '耶路撒冷',
  IRL: '都跨林',
  FIN: '赫尔辛基',
  DNK: '哥本哈根',
  GHA: '阿克拉',
  KEN: '内罗毕',
  ETH: '亚的斯亚贝巴',
  SAU_ARE: '海湾地区',
  IRN: '德黑兰',
  MNG: '乌兰巴托',
  FJI: '苏瓦',
  LKA: '斯里兰卡',
};

// Default fly-line routes (major aluminum trade corridors)
const DEFAULT_ROUTES: [string, string][] = [
  ['CHN', 'USA'], ['CHN', 'JPN'], ['CHN', 'KOR'], ['CHN', 'GBR'],
  ['CHN', 'ARE'], ['CHN', 'AUS'], ['CHN', 'SGP'], ['CHN', 'DEU'],
  ['USA', 'CAN'], ['USA', 'MEX'], ['USA', 'GBR'], ['USA', 'KOR'],
  ['JPN', 'AUS'], ['JPN', 'IND'], ['JPN', 'ARE'],
  ['ARE', 'IND'], ['ARE', 'TUR'], ['ARE', 'EGY'],
  ['GBR', 'DEU'], ['GBR', 'FRA'], ['GBR', 'NLD'],
  ['RUS', 'DEU'], ['RUS', 'TUR'], ['RUS', 'KOR'],
  ['AUS', 'IDN'], ['AUS', 'MYS'], ['AUS', 'NZL'],
  ['IND', 'MYS'], ['IND', 'THA'], ['IND', 'VNM'],
  ['BRA', 'ARG'], ['BRA', 'COL'], ['BRA', 'USA'],
  ['SGP', 'MYS'], ['SGP', 'THA'], ['SGP', 'IDN'],
  ['ZAF', 'NGA'], ['ZAF', 'KEN'], ['ZAF', 'EGY'],
];

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function latLngToVec3(lat: number, lng: number, r: number): THREE.Vector3 {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lng + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta),
  );
}

function makeArcCurve(from: THREE.Vector3, to: THREE.Vector3, heightFactor = 1): THREE.CubicBezierCurve3 {
  const mid = new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5);
  const dist = from.distanceTo(to);
  const arcHeight = Math.max(dist * 0.75, 0.35) * heightFactor;
  mid.normalize().multiplyScalar(R + arcHeight);
  const ctrl1 = new THREE.Vector3().lerpVectors(from, mid, 0.55);
  const ctrl2 = new THREE.Vector3().lerpVectors(mid, to, 0.55);
  return new THREE.CubicBezierCurve3(from, ctrl1, ctrl2, to);
}

function makeTubeFromCurve(curve: THREE.CubicBezierCurve3, radius: number, segments = 80): THREE.TubeGeometry {
  return new THREE.TubeGeometry(curve, segments, radius, 8, false);
}

function makeFlyLineMaterial(startColor: number, endColor: number, opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      startColor: { value: new THREE.Color(startColor) },
      endColor: { value: new THREE.Color(endColor) },
      opacity: { value: opacity },
      time: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 startColor;
      uniform vec3 endColor;
      uniform float opacity;
      uniform float time;
      varying vec2 vUv;

      void main() {
        float edgeFade = smoothstep(0.0, 0.10, vUv.x) * smoothstep(1.0, 0.78, vUv.x);
        float movingSheen = 0.72 + 0.28 * sin(vUv.x * 24.0 - time * 2.8);
        float headGlow = smoothstep(0.70, 1.0, vUv.x) * 0.45;
        vec3 color = mix(startColor, endColor, smoothstep(0.08, 0.94, vUv.x));
        gl_FragColor = vec4(color, opacity * edgeFade * (movingSheen + headGlow));
      }
    `,
  });
}

function lerpMaterialOpacity(material: THREE.Material, target: number, factor: number) {
  if (material instanceof THREE.ShaderMaterial && material.uniforms.opacity) {
    const current = material.uniforms.opacity.value as number;
    material.uniforms.opacity.value = current + (target - current) * factor;
    return;
  }
  if ('opacity' in material) {
    const transparentMat = material as THREE.Material & { opacity: number };
    transparentMat.opacity += (target - transparentMat.opacity) * factor;
  }
}

function makeStarburstTexture(color = 'rgba(125,226,255,0.92)'): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.translate(s / 2, s / 2);

  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, s * 0.44);
  glow.addColorStop(0, 'rgba(255,255,255,0.95)');
  glow.addColorStop(0.16, color);
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-s / 2, -s / 2, s, s);

  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((Math.PI / 4) * i);
    const g = ctx.createLinearGradient(-s * 0.42, 0, s * 0.42, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, color);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = i % 2 === 0 ? 3.2 : 1.4;
    ctx.beginPath();
    ctx.moveTo(-s * 0.42, 0);
    ctx.lineTo(s * 0.42, 0);
    ctx.stroke();
    ctx.restore();
  }

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeGlowTexture(inner: string, outer = 'rgba(255,255,255,0)'): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.12, inner);
  g.addColorStop(0.45, 'rgba(80,190,255,0.18)');
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeStarField(): THREE.Points {
  const count = 1200;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const col = new THREE.Color();
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = 40 + Math.random() * 90;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    pos[i * 3 + 2] = r * Math.cos(phi);
    col.setHSL(0.61 + Math.random() * 0.05, 0.35, 0.72 + Math.random() * 0.22);
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
    sizes[i] = 0.18 + Math.random() * 0.55;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const dpr = Math.min(window.devicePixelRatio, 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float size; varying vec3 vColor;
      void main(){ vColor=color; vec4 mv=modelViewMatrix*vec4(position,1.0);
      gl_PointSize=size*${dpr.toFixed(1)}*(58.0/-mv.z); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `varying vec3 vColor; void main(){
      float d=distance(gl_PointCoord,vec2(0.5));
      gl_FragColor=vec4(vColor,smoothstep(0.5,0.0,d)*0.75);}`,
    vertexColors: true,
  });
  return new THREE.Points(geo, mat);
}

function makeDeepSpaceBg(): THREE.Texture {
  const w = 2048, h = 1024;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, 0, w * 0.5, h * 0.42, w);
  bg.addColorStop(0, '#050a16');
  bg.addColorStop(0.45, '#02040a');
  bg.addColorStop(1, '#010104');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * w, y = Math.random() * h;
    const sz = Math.random() < 0.95 ? Math.random() * 0.72 : 1.0 + Math.random() * 1.2;
    const a = Math.random() < 0.95 ? 0.08 + Math.random() * 0.22 : 0.35 + Math.random() * 0.35;
    ctx.fillStyle = `hsla(${210 + Math.random() * 30},70%,${78 + Math.random() * 18}%,${a})`;
    ctx.beginPath(); ctx.arc(x, y, sz, 0, Math.PI * 2); ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.mapping = THREE.EquirectangularReflectionMapping;
  return t;
}

function getFeatureIso(f: any): string {
  const p = f.properties || {};
  return String(p.ISO_A3 || p.ADM0_A3 || p.SOV_A3 || p.ADM0_ISO || '');
}

function getFeatureName(f: any): string {
  const p = f.properties || {};
  return String(p.NAME_EN || p.NAME_LONG || p.NAME || p.ADMIN || 'Selected country');
}

function projectLngLatToPlane(lng: number, lat: number, centerLng: number, centerLat: number): THREE.Vector2 {
  const clr = THREE.MathUtils.degToRad(centerLat);
  const nl = (((lng - centerLng + 540) % 360) - 180);
  return new THREE.Vector2(nl * Math.cos(clr), lat - centerLat);
}

function buildCountryMesh(feature: any, matFactory: () => THREE.MeshBasicMaterial): THREE.Group | null {
  if (!feature.geometry) return null;
  const polys = feature.geometry.type === 'Polygon'
    ? [feature.geometry.coordinates]
    : feature.geometry.type === 'MultiPolygon'
      ? feature.geometry.coordinates : [];
  if (!polys.length) return null;
  const [cLng, cLat] = geoCentroid(feature);
  const group = new THREE.Group();
  let hasMesh = false;

  polys.forEach((polygon: any) => {
    if (!Array.isArray(polygon) || !polygon.length) return;
    const [outerRing, ...holeRings] = polygon;
    if (!outerRing || outerRing.length < 3) return;
    const outerPts = outerRing.slice(0, -1).map(([l, a]: [number, number]) => projectLngLatToPlane(l, a, cLng, cLat));
    const holes = holeRings.filter((r: any) => r.length >= 3).map((r: any) =>
      r.slice(0, -1).map(([l, a]: [number, number]) => projectLngLatToPlane(l, a, cLng, cLat)),
    );
    if (outerPts.length < 3) return;
    const triangles = THREE.ShapeUtils.triangulateShape(outerPts, holes);
    if (!triangles.length) return;
    const contour = [...outerPts, ...holes.flat()];
    const pos: number[] = [];
    triangles.forEach(([a, b, c]: number[]) => {
      [a, b, c].forEach((i) => {
        const pt = contour[i];
        const v = latLngToVec3(cLat + pt.y, cLng + pt.x / Math.cos(THREE.MathUtils.degToRad(cLat)), 1.004);
        pos.push(v.x, v.y, v.z);
      });
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, matFactory());
    mesh.userData = { iso3: getFeatureIso(feature), countryName: getFeatureName(feature) };
    group.add(mesh);
    hasMesh = true;
  });
  return hasMesh ? group : null;
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function Globe3DInteractive({ selectedCountryIso, centroids, onCountrySelect }: GlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const labelsContainerRef = useRef<HTMLDivElement>(null);

  const selectedRef = useRef(selectedCountryIso);
  const centroidsRef = useRef(centroids);
  const onSelectRef = useRef(onCountrySelect);

  const animateToRef = useRef<((lat: number, lng: number) => void) | null>(null);
  const updateHighlightRef = useRef<((iso3: string) => void) | null>(null);
  const geojsonRef = useRef<any>(null);

  // Sync props to refs inside useEffect (committed phase) to satisfy React rules
  useEffect(() => {
    selectedRef.current = selectedCountryIso;
    centroidsRef.current = centroids;
    onSelectRef.current = onCountrySelect;
  });

  // Trigger camera animation and selection highlight when selectedCountryIso changes
  useEffect(() => {
    const fn = animateToRef.current;
    if (fn && selectedCountryIso) {
      const hub = HUBS[selectedCountryIso];
      const centroid = centroids[selectedCountryIso];
      if (hub) fn(hub.lat, hub.lng);
      else if (centroid) fn(centroid.lat, centroid.lng);
    }

    if (updateHighlightRef.current && selectedCountryIso) {
      updateHighlightRef.current(selectedCountryIso);
    }
  }, [selectedCountryIso, centroids]);

  useEffect(() => {
    if (!containerRef.current || !svgRef.current || !labelsContainerRef.current) return;
    const container = containerRef.current;
    const svgOverlay = svgRef.current;
    const labelsContainer = labelsContainerRef.current;

    /* ---- Scene setup ---- */
    const scene = new THREE.Scene();
    scene.background = makeDeepSpaceBg();

    const camera = new THREE.PerspectiveCamera(39, container.clientWidth / container.clientHeight, 0.1, 1000);
    camera.position.set(0, 0.28, 3.35);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);

    const composer = new EffectComposer(renderer);
    composer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    composer.setSize(container.clientWidth, container.clientHeight);
    composer.addPass(new RenderPass(scene, camera));
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(container.clientWidth, container.clientHeight),
      0.62,
      0.34,
      0.42,
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.dampingFactor = 0.05;
    controls.enableZoom = false; // We handle zoom manually with wheel + Shift key to prevent scroll blocking
    controls.minDistance = 1.8;
    controls.maxDistance = 4.2;
    controls.autoRotate = false;
    controls.minPolarAngle = Math.PI * 0.22;
    controls.maxPolarAngle = Math.PI * 0.78;

    /* ---- Earth group (tilted) ---- */
    const earthGroup = new THREE.Group();
    earthGroup.rotation.z = -0.18;
    earthGroup.rotation.x = 0.08;
    scene.add(earthGroup);

    /* ---- Stars ---- */
    scene.add(makeStarField());

    /* ---- Lights ---- */
    scene.add(new THREE.HemisphereLight(0x83c9ff, 0x020712, 0.34));
    scene.add(new THREE.AmbientLight(0x3d78ba, 0.13));
    const sunLight = new THREE.DirectionalLight(0xd4ecff, 3.05);
    sunLight.position.set(4.2, 1.6, 3.2);
    scene.add(sunLight);
    const rimLight = new THREE.DirectionalLight(0x38cfff, 1.65);
    rimLight.position.set(-3.8, -0.7, -3.1);
    scene.add(rimLight);

    /* ---- Earth sphere ---- */
    const earthGeo = new THREE.SphereGeometry(R, 96, 96);
    const earthMat = new THREE.MeshStandardMaterial({
      color: 0x174775, roughness: 0.68, metalness: 0.08,
      emissive: new THREE.Color(0x010712), emissiveIntensity: 0.08,
    });
    const earth = new THREE.Mesh(earthGeo, earthMat);
    earthGroup.add(earth);

    // Night lights layer
    const nightMat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, opacity: 0, depthWrite: false });
    const nightMesh = new THREE.Mesh(earthGeo.clone(), nightMat);
    nightMesh.scale.setScalar(1.0015);
    earthGroup.add(nightMesh);

    // Cloud layer
    const cloudMat = new THREE.MeshPhongMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.NormalBlending,
      color: new THREE.Color(0xc8d8e6),
      shininess: 4,
    });
    const cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(1.018, 64, 64), cloudMat);
    earthGroup.add(cloudMesh);

    // Atmosphere glow
    const atmoMat = new THREE.ShaderMaterial({
      transparent: true, side: THREE.BackSide, blending: THREE.AdditiveBlending,
      uniforms: { glowColor: { value: new THREE.Color(0x3a9cff) } },
      vertexShader: `varying vec3 vNormal; varying vec3 vWorldPos;
        void main(){ vNormal=normalize(normalMatrix*normal);
        vec4 wp=modelMatrix*vec4(position,1.0); vWorldPos=wp.xyz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 glowColor; varying vec3 vNormal; varying vec3 vWorldPos;
        void main(){ vec3 vd=normalize(cameraPosition-vWorldPos);
        float f=pow(1.0-max(dot(vNormal,vd),0.0),2.9);
        gl_FragColor=vec4(glowColor,smoothstep(0.12,0.68,f)*0.18); }`,
    });
    earthGroup.add(new THREE.Mesh(new THREE.SphereGeometry(1.042, 96, 96), atmoMat));

    const softAirMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { glowColor: { value: new THREE.Color(0x5ecbff) } },
      vertexShader: `varying vec3 vNormal; varying vec3 vWorldPos;
        void main(){ vNormal=normalize(normalMatrix*normal);
        vec4 wp=modelMatrix*vec4(position,1.0); vWorldPos=wp.xyz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform vec3 glowColor; varying vec3 vNormal; varying vec3 vWorldPos;
        void main(){ vec3 vd=normalize(cameraPosition-vWorldPos);
        float rim=pow(1.0-max(dot(vNormal,vd),0.0),5.2);
        gl_FragColor=vec4(glowColor,rim*0.08); }`,
    });
    earthGroup.add(new THREE.Mesh(new THREE.SphereGeometry(1.021, 96, 96), softAirMat));

    /* ---- North Pole Grid Dome (Space Cap) ---- */
    const domeGeo = new THREE.SphereGeometry(R * 1.018, 20, 8, 0, Math.PI * 2, 0, Math.PI * 0.22);
    const domeMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.075,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const gridDome = new THREE.Mesh(domeGeo, domeMat);
    earthGroup.add(gridDome);

    /* ---- Equatorial Orbit Rings ---- */
    const ptsInner: THREE.Vector3[] = [];
    const ptsOuter: THREE.Vector3[] = [];
    const ringSegments = 120;
    for (let i = 0; i <= ringSegments; i++) {
      const theta = (i / ringSegments) * Math.PI * 2;
      ptsInner.push(new THREE.Vector3(Math.cos(theta) * 1.58, 0, Math.sin(theta) * 1.58));
      ptsOuter.push(new THREE.Vector3(Math.cos(theta) * 1.66, 0, Math.sin(theta) * 1.66));
    }
    const ringGeoInner = new THREE.BufferGeometry().setFromPoints(ptsInner);
    const ringGeoOuter = new THREE.BufferGeometry().setFromPoints(ptsOuter);
    const ringMat = new THREE.LineBasicMaterial({
      color: 0x2e82bf,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const ringInner = new THREE.LineLoop(ringGeoInner, ringMat);
    const ringOuter = new THREE.LineLoop(ringGeoOuter, ringMat);

    const orbitGroup = new THREE.Group();
    orbitGroup.add(ringInner);
    orbitGroup.add(ringOuter);
    // Tilt the equatorial orbits
    orbitGroup.rotation.x = Math.PI * 0.12;
    orbitGroup.rotation.z = Math.PI * 0.05;
    scene.add(orbitGroup);

    // Dotted satellite indicators
    const sat1 = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture('rgba(56,189,248,0.95)'),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.88
    }));
    sat1.scale.setScalar(0.045);
    orbitGroup.add(sat1);

    const sat2 = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture('rgba(255,184,77,0.95)'),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.88
    }));
    sat2.scale.setScalar(0.045);
    orbitGroup.add(sat2);

    /* ---- Load Earth textures ---- */
    const texLoader = new THREE.TextureLoader();
    const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);
    texLoader.load('/textures/earth/earth-blue-marble.jpg', (t) => {
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso;
      earthMat.color.set(0xffffff); earthMat.map = t; earthMat.needsUpdate = true;
    }, undefined, () => {
      // Fallback if textures folder structure is not fully configured
      texLoader.load('https://unpkg.com/three-globe@2.31.0/example/img/earth-blue-marble.jpg', (fallback) => {
        fallback.colorSpace = THREE.SRGBColorSpace; earthMat.color.set(0xffffff); earthMat.map = fallback; earthMat.needsUpdate = true;
      });
    });
    texLoader.load('/textures/earth/earth-topology.png', (t) => {
      t.anisotropy = maxAniso; earthMat.bumpMap = t; earthMat.bumpScale = 0.028; earthMat.roughnessMap = t; earthMat.needsUpdate = true;
    }, undefined, () => {
      texLoader.load('https://unpkg.com/three-globe@2.31.0/example/img/earth-topology.png', (fallback) => {
        earthMat.bumpMap = fallback; earthMat.bumpScale = 0.028; earthMat.roughnessMap = fallback; earthMat.needsUpdate = true;
      });
    });
    texLoader.load('/textures/earth/earth-water.png', (t) => {
      t.anisotropy = maxAniso; earthMat.metalnessMap = t; earthMat.roughness = 0.68; earthMat.metalness = 0.08; earthMat.needsUpdate = true;
    }, undefined, () => {
      texLoader.load('https://unpkg.com/three-globe@2.31.0/example/img/earth-water.png', (fallback) => {
        earthMat.metalnessMap = fallback; earthMat.roughness = 0.68; earthMat.metalness = 0.08; earthMat.needsUpdate = true;
      });
    });
    texLoader.load('/textures/earth/earth-night.jpg', (t) => {
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; nightMat.map = t; nightMat.opacity = 0.52; nightMat.needsUpdate = true;
    }, undefined, () => {
      texLoader.load('https://unpkg.com/three-globe@2.31.0/example/img/earth-night.jpg', (fallback) => {
        fallback.colorSpace = THREE.SRGBColorSpace; nightMat.map = fallback; nightMat.opacity = 0.52; nightMat.needsUpdate = true;
      });
    });
    texLoader.load('https://unpkg.com/three-globe@2.31.0/example/img/earth-clouds.png', (t) => {
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; cloudMat.alphaMap = t; cloudMat.map = t; cloudMat.opacity = 0.11; cloudMat.needsUpdate = true;
    });

    /* ---- Markers & Label Elements ---- */
    const markerGroup = new THREE.Group();
    earthGroup.add(markerGroup);
    const pulseTex = makeGlowTexture('rgba(126,220,255,0.88)');
    const warmPulse = makeGlowTexture('rgba(255,184,77,0.88)');
    const starTex = makeStarburstTexture('rgba(130,231,255,0.92)');
    const warmStarTex = makeStarburstTexture('rgba(255,205,107,0.94)');

    interface MarkerEntry {
      sprite: THREE.Sprite;
      star: THREE.Sprite;
      ring: THREE.Mesh;
      iso3: string;
      baseScale: number;
      pos: THREE.Vector3;
      labelEl: HTMLDivElement;
    }

    const markers: MarkerEntry[] = [];
    const markerGeo = new THREE.RingGeometry(0.008, 0.012, 48);

    Object.entries(HUBS).forEach(([iso3, hub]) => {
      const pos = latLngToVec3(hub.lat, hub.lng, MARKER_R);
      const isFeatured = ['CHN', 'USA', 'JPN', 'GBR', 'ARE', 'AUS', 'SGP', 'RUS', 'FRA', 'EGY', 'KEN', 'IND', 'THA', 'PHL'].includes(iso3);
      const isWarm = ['CHN', 'ARE', 'AUS', 'JPN', 'SGP'].includes(iso3);
      const baseScale = isFeatured ? 0.031 : 0.021;

      // Glow sprite
      const mat = new THREE.SpriteMaterial({
        map: isWarm ? warmPulse : pulseTex, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, opacity: isFeatured ? 0.46 : 0.22,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.copy(pos);
      sprite.scale.setScalar(baseScale);
      sprite.userData = { iso3 };
      markerGroup.add(sprite);

      const star = new THREE.Sprite(new THREE.SpriteMaterial({
        map: isWarm ? warmStarTex : starTex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        opacity: isFeatured ? 0.28 : 0.10,
      }));
      star.position.copy(pos.clone().multiplyScalar(1.004));
      star.scale.setScalar(isFeatured ? 0.052 : 0.034);
      markerGroup.add(star);

      // Ring
      const ringMat = new THREE.MeshBasicMaterial({
        color: isWarm ? 0xffbf4d : 0x5bd7ff,
        transparent: true,
        opacity: isFeatured ? 0.34 : 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const ring = new THREE.Mesh(markerGeo, ringMat);
      ring.position.copy(pos);
      ring.lookAt(pos.clone().multiplyScalar(2));
      markerGroup.add(ring);

      // Create Floating HTML label element in DOM overlay
      const labelEl = document.createElement('div');
      labelEl.className = 'absolute pointer-events-auto select-none rounded-[3px] border border-cyan-200/25 bg-[#07111f]/78 px-2 py-[3px] text-[11px] font-semibold text-cyan-50 shadow-[0_0_16px_rgba(77,210,255,0.22)] backdrop-blur-md transition-opacity duration-300';
      labelEl.style.opacity = '0';
      labelEl.style.display = 'flex';
      labelEl.style.alignItems = 'center';
      labelEl.style.gap = '5px';
      labelEl.style.transform = 'translate3d(-9999px, -9999px, 0)';
      labelEl.style.whiteSpace = 'nowrap';
      labelEl.style.willChange = 'transform, opacity';
      labelEl.innerText = HUB_CHINESE_LABELS[iso3] || hub.label;

      const badge = document.createElement('span');
      badge.className = isWarm
        ? 'block h-[7px] w-[7px] rounded-[2px] bg-amber-300 shadow-[0_0_10px_rgba(251,191,36,0.8)]'
        : 'block h-[7px] w-[7px] rounded-[2px] bg-cyan-300 shadow-[0_0_10px_rgba(103,232,249,0.75)]';
      labelEl.prepend(badge);

      labelsContainer.appendChild(labelEl);

      markers.push({ sprite, star, ring, iso3, baseScale, pos, labelEl });
    });

    /* ---- Fly lines ---- */
    const flyLineGroup = new THREE.Group();
    earthGroup.add(flyLineGroup);

    interface FlyLineEntry {
      mesh: THREE.Mesh;
      glowMesh: THREE.Mesh;
      coreMat: THREE.ShaderMaterial;
      glowMat: THREE.ShaderMaterial;
      curve: THREE.CubicBezierCurve3;
      flowDots: THREE.Sprite[];
      fromIso: string;
      toIso: string;
    }

    const flyLines: FlyLineEntry[] = [];
    const flowDotTex = makeGlowTexture('rgba(120,220,255,0.95)');

    DEFAULT_ROUTES.forEach(([fromIso, toIso], idx) => {
      const fromHub = HUBS[fromIso];
      const toHub = HUBS[toIso];
      if (!fromHub || !toHub) return;

      const heightFactor = 0.65 + (idx % 5) * 0.18;
      const from = latLngToVec3(fromHub.lat, fromHub.lng, ARC_R);
      const to = latLngToVec3(toHub.lat, toHub.lng, ARC_R);
      const curve = makeArcCurve(from, to, heightFactor);
      const tubeGeo = makeTubeFromCurve(curve, 0.0022, 110);
      const isWarmRoute = fromIso === 'CHN' || toIso === 'CHN' || idx % 5 === 0;
      const coreStart = isWarmRoute ? 0xffc46b : 0x99f6ff;
      const coreEnd = isWarmRoute ? 0xff7a3d : 0x38d5ff;

      // Inner core
      const coreMat = makeFlyLineMaterial(coreStart, coreEnd, 0.42);
      const tubeMesh = new THREE.Mesh(tubeGeo, coreMat);
      flyLineGroup.add(tubeMesh);

      // Outer neon glow shell
      const glowGeo = makeTubeFromCurve(curve, 0.0085, 110);
      const glowMat = makeFlyLineMaterial(isWarmRoute ? 0xffd58a : 0x7de9ff, isWarmRoute ? 0xff8a45 : 0x13c7ff, 0.11);
      const glowMesh = new THREE.Mesh(glowGeo, glowMat);
      flyLineGroup.add(glowMesh);

      // Flow particles
      const dots: THREE.Sprite[] = [];
      for (let d = 0; d < 2; d++) {
        const dotMat = new THREE.SpriteMaterial({
          map: flowDotTex, transparent: true, depthWrite: false,
          blending: THREE.AdditiveBlending, opacity: 0.78,
          color: isWarmRoute ? 0xffc56b : 0x9af6ff,
        });
        const dot = new THREE.Sprite(dotMat);
        dot.scale.setScalar(0.022);
        dot.userData = { t: d * 0.5, speed: 0.0009 + Math.random() * 0.00065 };
        flyLineGroup.add(dot);
        dots.push(dot);
      }

      flyLines.push({ mesh: tubeMesh, glowMesh, coreMat, glowMat, curve, flowDots: dots, fromIso, toIso });
    });

    /* ---- Selected country highlight ---- */
    const highlightGroup = new THREE.Group();
    earthGroup.add(highlightGroup);

    const highlightRingGeo = new THREE.RingGeometry(0.025, 0.035, 48);
    const highlightRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd34d,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const highlightRing = new THREE.Mesh(highlightRingGeo, highlightRingMat);
    highlightGroup.add(highlightRing);

    const highlightGlowMat = new THREE.SpriteMaterial({
      map: makeGlowTexture('rgba(255,211,77,0.9)'), transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity: 0,
    });
    const highlightGlow = new THREE.Sprite(highlightGlowMat);
    highlightGlow.scale.setScalar(0.12);
    highlightGroup.add(highlightGlow);

    /* ---- World Borders (GeoJSON boundaries) ---- */
    const bordersGroup = new THREE.Group();
    earthGroup.add(bordersGroup);

    const countryBordersMap = new Map<string, THREE.LineLoop[]>();
    let activeHighlightMesh: THREE.Group | null = null;

    // Helper to build/draw a glow polygon mesh for selected country
    function updateSelectedCountryHighlight(iso3: string) {
      if (activeHighlightMesh) {
        earthGroup.remove(activeHighlightMesh);
        activeHighlightMesh.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            if (obj.material instanceof THREE.Material) obj.material.dispose();
          }
        });
        activeHighlightMesh = null;
      }

      if (!geojsonRef.current) return;

      const feature = geojsonRef.current.features.find((f: any) => getFeatureIso(f) === iso3);
      if (feature) {
        const fillGroup = buildCountryMesh(feature, () => new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
          side: THREE.DoubleSide
        }));
        if (fillGroup) {
          earthGroup.add(fillGroup);
          activeHighlightMesh = fillGroup;
        }
      }
    }

    updateHighlightRef.current = updateSelectedCountryHighlight;

    // Load borders from geojson asynchronously
    fetch('/data/world-countries-10m.geojson')
      .then((res) => res.json())
      .then((geojson) => {
        geojsonRef.current = geojson;

        geojson.features.forEach((feature: any) => {
          const iso3 = getFeatureIso(feature);
          if (!iso3 || iso3 === '-99') return;

          const borderLines: THREE.LineLoop[] = [];
          const polys = feature.geometry.type === 'Polygon'
            ? [feature.geometry.coordinates]
            : feature.geometry.type === 'MultiPolygon'
              ? feature.geometry.coordinates : [];

          polys.forEach((polygon: any) => {
            const outerRing = polygon[0];
            if (!outerRing || outerRing.length < 3) return;

            const points: THREE.Vector3[] = [];
            outerRing.forEach(([lng, lat]: [number, number]) => {
              points.push(latLngToVec3(lat, lng, R + 0.002));
            });

            const borderGeo = new THREE.BufferGeometry().setFromPoints(points);
            const borderMat = new THREE.LineBasicMaterial({
              color: iso3 === 'CHN' ? 0x38bdf8 : 0x2b5075,
              transparent: true,
              opacity: iso3 === 'CHN' ? 0.6 : 0.25,
              depthWrite: false
            });
            const lineLoop = new THREE.LineLoop(borderGeo, borderMat);
            bordersGroup.add(lineLoop);
            borderLines.push(lineLoop);
          });

          countryBordersMap.set(iso3, borderLines);
        });

        // Trigger highlight mesh building for initial selection
        if (selectedRef.current) {
          updateSelectedCountryHighlight(selectedRef.current);
        }
      })
      .catch((err) => console.warn('Failed to load country boundaries GeoJSON:', err));

    /* ---- Camera animation state ---- */
    let animating = false;
    let animStartTime = 0;
    const ANIM_DURATION = 1500; // ms
    let animFromRotY = 0;
    let animToRotY = 0;
    let autoRotateEnabled = true;
    const AUTO_ROTATE_SPEED = 0.0008; // radians per frame
    let autoRotateTimer: ReturnType<typeof setTimeout> | null = null;

    function animateCameraTo(lat: number, lng: number) {
      autoRotateEnabled = false;
      if (autoRotateTimer) clearTimeout(autoRotateTimer);

      const targetRotY = THREE.MathUtils.degToRad(-lng - 90);
      let diff = targetRotY - earthGroup.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      animFromRotY = earthGroup.rotation.y;
      animToRotY = earthGroup.rotation.y + diff;
      animStartTime = performance.now();
      animating = true;
    }

    animateToRef.current = animateCameraTo;

    /* ---- Raycaster for click interaction ---- */
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };

    function getCountryList(): { iso3: string; lat: number; lng: number }[] {
      const list: { iso3: string; lat: number; lng: number }[] = [];
      const added = new Set<string>();
      Object.entries(HUBS).forEach(([iso3, hub]) => {
        list.push({ iso3, lat: hub.lat, lng: hub.lng });
        added.add(iso3);
      });
      Object.entries(centroidsRef.current).forEach(([iso3, c]) => {
        if (!added.has(iso3)) {
          list.push({ iso3, lat: c.lat, lng: c.lng });
          added.add(iso3);
        }
      });
      return list;
    }

    function vec3ToLatLng(v: THREE.Vector3): { lat: number; lng: number } {
      const normalized = v.clone().normalize();
      const lat = Math.asin(normalized.y) * (180 / Math.PI);
      const lng = -Math.atan2(normalized.x, normalized.z) * (180 / Math.PI);
      return { lat, lng };
    }

    function findNearestCountry(lat: number, lng: number): string | null {
      const countries = getCountryList();
      let bestIso: string | null = null;
      let bestScore = Infinity;
      countries.forEach(({ iso3, lat: cLat, lng: cLng }) => {
        const dLat = lat - cLat;
        let dLng = lng - cLng;
        while (dLng > 180) dLng -= 360;
        while (dLng < -180) dLng += 360;
        const score = dLat * dLat + dLng * dLng;
        if (score < bestScore) {
          bestScore = score;
          bestIso = iso3;
        }
      });
      return bestScore < 18 * 18 ? bestIso : null;
    }

    renderer.domElement.addEventListener('pointerdown', (e) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    renderer.domElement.addEventListener('pointerup', (e) => {
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      if (Math.sqrt(dx * dx + dy * dy) > 5) return; // drag, not click

      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(mouse, camera);

      // Try hitting city markers first
      const markerIntersects = raycaster.intersectObjects(markers.map(m => m.sprite));
      if (markerIntersects.length > 0) {
        const iso3 = markerIntersects[0].object.userData.iso3;
        if (iso3 && onSelectRef.current) {
          onSelectRef.current(iso3);
          return;
        }
      }

      // Hit earth surface -> find closest country
      const earthIntersects = raycaster.intersectObject(earth);
      if (earthIntersects.length > 0) {
        const point = earthIntersects[0].point;
        const localPoint = earthGroup.worldToLocal(point.clone());
        const { lat, lng } = vec3ToLatLng(localPoint);
        const iso3 = findNearestCountry(lat, lng);
        if (iso3 && onSelectRef.current) {
          onSelectRef.current(iso3);
        }
      }
    });

    /* ---- Animation loop ---- */
    const timer = new THREE.Timer();
    timer.connect(document);
    let rafId: number;

    const tempV = new THREE.Vector3();

    function animate(timestamp?: number) {
      rafId = requestAnimationFrame(animate);
      timer.update(timestamp);
      const elapsed = timer.getElapsed();
      const dt = timer.getDelta();

      controls.update();

      // Earth self rotation
      if (autoRotateEnabled && !animating) {
        earthGroup.rotation.y += AUTO_ROTATE_SPEED;
      }
      cloudMesh.rotation.y += dt * 0.012;

      // North Pole Cap independent rotation
      gridDome.rotation.y += dt * 0.05;

      // Concentric satellite orbits movement
      const satT1 = (elapsed * 0.038) % 1;
      sat1.position.set(Math.cos(satT1 * Math.PI * 2) * 1.58, 0, Math.sin(satT1 * Math.PI * 2) * 1.58);

      const satT2 = (elapsed * 0.03 + 0.5) % 1;
      sat2.position.set(Math.cos(satT2 * Math.PI * 2) * 1.66, 0, Math.sin(satT2 * Math.PI * 2) * 1.66);

      // Camera tween selection rotation
      if (animating) {
        const now = performance.now();
        const t = Math.min((now - animStartTime) / ANIM_DURATION, 1);
        const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        earthGroup.rotation.y = animFromRotY + (animToRotY - animFromRotY) * ease;

        if (t >= 1) {
          animating = false;
          autoRotateTimer = setTimeout(() => { autoRotateEnabled = true; }, 6000);
        }
      }

      // Marker pulse animation
      markers.forEach((m, i) => {
        const pulse = 1 + 0.13 * Math.sin(elapsed * 2.5 + i * 0.75);
        m.sprite.scale.setScalar(m.baseScale * pulse);
        m.ring.scale.setScalar(0.95 + pulse * 1.15);
        m.star.scale.setScalar((m.baseScale * 1.45) * (1 + 0.08 * Math.sin(elapsed * 3.1 + i)));
        (m.star.material as THREE.SpriteMaterial).opacity = Math.max(0.06, Math.min(0.36, 0.18 + 0.09 * Math.sin(elapsed * 2.2 + i)));
      });

      // Arc flow dots animation
      flyLines.forEach((fl) => {
        fl.coreMat.uniforms.time.value = elapsed;
        fl.glowMat.uniforms.time.value = elapsed;
        fl.flowDots.forEach((dot) => {
          dot.userData.t += dot.userData.speed;
          if (dot.userData.t > 1) dot.userData.t -= 1;
          const pt = fl.curve.getPoint(dot.userData.t);
          dot.position.copy(pt);
        });
      });

      // Highlight selected country on core
      const selIso = selectedRef.current;
      const selHub = selIso ? HUBS[selIso] : null;
      const selCentroid = selIso ? centroidsRef.current[selIso] : null;

      if (selIso && (selHub || selCentroid)) {
        const lat = selHub?.lat ?? selCentroid!.lat;
        const lng = selHub?.lng ?? selCentroid!.lng;
        const pos = latLngToVec3(lat, lng, MARKER_R + 0.002);
        highlightRing.position.copy(pos);
        highlightRing.lookAt(pos.clone().multiplyScalar(2));
        highlightGlow.position.copy(pos);

        const targetOpacity = 0.9;
        highlightRingMat.opacity += (targetOpacity - highlightRingMat.opacity) * 0.08;
        highlightGlowMat.opacity += (targetOpacity - highlightGlowMat.opacity) * 0.08;

        const hPulse = 1 + 0.2 * Math.sin(elapsed * 3);
        highlightGlow.scale.setScalar(0.12 * hPulse);
        highlightRing.scale.setScalar(hPulse);
      } else {
        highlightRingMat.opacity *= 0.92;
        highlightGlowMat.opacity *= 0.92;
      }

      // Highlight active flylines and fade out others
      const activePartners = new Set<string>();
      if (selIso) {
        flyLines.forEach((fl) => {
          if (fl.fromIso === selIso) activePartners.add(fl.toIso);
          if (fl.toIso === selIso) activePartners.add(fl.fromIso);
        });
      }

      flyLines.forEach((fl) => {
        const connected = fl.fromIso === selIso || fl.toIso === selIso;
        const coreTargetOp = connected ? 0.72 : 0.16;
        const glowTargetOp = connected ? 0.22 : 0.055;
        lerpMaterialOpacity(fl.mesh.material as THREE.Material, coreTargetOp, 0.06);
        lerpMaterialOpacity(fl.glowMesh.material as THREE.Material, glowTargetOp, 0.06);
        fl.flowDots.forEach((dot) => {
          (dot.material as THREE.SpriteMaterial).opacity += ((connected ? 0.9 : 0.32) - (dot.material as THREE.SpriteMaterial).opacity) * 0.06;
          dot.scale.setScalar(connected ? 0.028 : 0.018);
        });
      });

      // Highlight boundary lines for the selected country
      countryBordersMap.forEach((lines, iso) => {
        const isSelected = iso === selIso;
        lines.forEach((line) => {
          const mat = line.material as THREE.LineBasicMaterial;
          if (isSelected) {
            mat.color.setHex(0x5bf7ff);
            mat.opacity = 0.9;
          } else if (iso === 'CHN') {
            mat.color.setHex(0x38bdf8);
            mat.opacity = 0.55;
          } else {
            mat.color.setHex(0x23486c);
            mat.opacity = 0.22;
          }
        });
      });

      // Update 2D labels and SVG leader lines
      const w = container.clientWidth;
      const h = container.clientHeight;
      const camPos = camera.position;

      // Clear SVG overlay paths
      svgOverlay.innerHTML = '';

      markers.forEach(({ iso3, pos, labelEl }) => {
        // Project local city point to world coordinate space (based on rotating earthGroup)
        tempV.copy(pos);
        tempV.applyMatrix4(earthGroup.matrixWorld);

        // Check if facing the camera
        const dotVal = tempV.clone().normalize().dot(camPos.clone().normalize());
        tempV.project(camera);

        const visible = dotVal > 0.18 && tempV.z < 1 && tempV.z > -1 && Math.abs(tempV.x) < 1.1 && Math.abs(tempV.y) < 1.1;

        const isSelected = iso3 === selIso;
        const isPartner = activePartners.has(iso3);
        const isKeyHub = ['CHN', 'USA', 'JPN', 'GBR', 'FRA', 'RUS', 'SGP', 'ARE', 'THA'].includes(iso3);

        const shouldShow = visible && (isSelected || isPartner || isKeyHub);

        if (shouldShow) {
          const x = (tempV.x * 0.5 + 0.5) * w;
          const y = (-tempV.y * 0.5 + 0.5) * h;

          // Determine label box offset based on screen horizontal placement
          const dx = x > w * 0.5 ? -110 : 35;
          const dy = -45;
          const labelX = x + dx;
          const labelY = y + dy;

          labelEl.style.opacity = '1';
          labelEl.style.transform = `translate3d(${labelX}px, ${labelY}px, 0)`;

          // Draw Leader Line (2-segment polyline)
          // (x, y) [City] -> (x, y - 12) -> (anchorX, y - 34) [Box Anchor]
          const anchorX = dx > 0 ? x + 35 : x - 35;
          const anchorY = y - 34;

          const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          const pathString = `M ${x} ${y} L ${x} ${y - 12} L ${anchorX} ${anchorY}`;

          path.setAttribute('d', pathString);
          path.setAttribute('stroke', isSelected ? '#ffd34d' : '#7dd3fc');
          path.setAttribute('stroke-width', isSelected ? '1.3' : '0.9');
          path.setAttribute('fill', 'none');
          path.setAttribute('opacity', isSelected ? '0.86' : '0.48');
          svgOverlay.appendChild(path);
        } else {
          labelEl.style.opacity = '0';
          labelEl.style.transform = 'translate3d(-9999px, -9999px, 0)';
        }
      });

      composer.render();
    }

    animate();

    // Trigger initial camera focus on the selected country on load
    const initialFocusTimer = setTimeout(() => {
      const iso = selectedRef.current;
      if (iso) {
        const hub = HUBS[iso];
        const centroid = centroidsRef.current[iso];
        if (hub) animateCameraTo(hub.lat, hub.lng);
        else if (centroid) animateCameraTo(centroid.lat, centroid.lng);
      }
    }, 1200);

    /* ---- Zoom support using Shift + Wheel ---- */
    const handleWheel = (event: WheelEvent) => {
      if (!event.shiftKey) return;
      event.preventDefault();
      const off = camera.position.clone().sub(controls.target);
      const curDist = off.length();
      const factor = event.deltaY > 0 ? 1.08 : 0.92;
      off.setLength(THREE.MathUtils.clamp(curDist * factor, controls.minDistance, controls.maxDistance));
      camera.position.copy(controls.target.clone().add(off));
      camera.updateProjectionMatrix();
      controls.update();
    };

    renderer.domElement.addEventListener('wheel', handleWheel, { passive: false });

    /* ---- Resize ---- */
    function onResize() {
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer.setSize(w, h);
    }
    window.addEventListener('resize', onResize);

    /* ---- Cleanup ---- */
    return () => {
      animateToRef.current = null;
      updateHighlightRef.current = null;
      clearTimeout(initialFocusTimer);
      if (autoRotateTimer) clearTimeout(autoRotateTimer);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('wheel', handleWheel);
      cancelAnimationFrame(rafId);
      timer.dispose();
      composer.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
      // Remove floating labels
      while (labelsContainer.firstChild) {
        labelsContainer.removeChild(labelsContainer.firstChild);
      }
    };
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#040D21]">
      {/* 3D Canvas container */}
      <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" style={{ minHeight: '460px' }} />

      {/* SVG overlay for drawing HUD leader lines */}
      <svg
        ref={svgRef}
        className="pointer-events-none absolute inset-0 z-10 h-full w-full"
        style={{ mixBlendMode: 'screen' }}
      />

      {/* DOM overlay for Floating HUD labels */}
      <div
        ref={labelsContainerRef}
        className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-hidden"
      />

      {/* Mini tip overlay */}
      <div className="absolute right-4 top-4 pointer-events-none z-10 rounded border border-cyan-500/20 bg-slate-950/70 px-2 py-1 text-[10px] text-cyan-200/50 backdrop-blur-md">
        按住 Shift + 滚轮缩放地球
      </div>
    </div>
  );
}
