'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { geoCentroid } from 'd3-geo';

// ─── Data ───────────────────────────────────────────────────────────
interface CityData {
  name: string; label: string; iso3: string;
  lat: number; lng: number; size: number; color: string; featured?: boolean;
}

interface RouteData { from: string; to: string; color: string }

interface CountrySummary {
  iso3: string;
  exportValue: number; importValue: number;
  exportWeight: number; importWeight: number;
  topExportPartners: Array<{ key: string; value: number }>;
  topImportPartners: Array<{ key: string; value: number }>;
}

const EARTH_RADIUS = 1;
const CLOUD_RADIUS = 1.018;
const MARKER_RADIUS = 1.012;
const ARC_RADIUS = 1.014;
const COUNTRY_OVERLAY_RADIUS = 1.0045;
const EARTH_ANIMATION_FRAME_MS = 1000 / 30;

const CITIES: CityData[] = [
  { name: 'Beijing', label: 'BEIJING', iso3: 'CHN', lat: 39.9042, lng: 116.4074, size: 0.017, color: '#ffb74d', featured: true },
  { name: 'Shanghai', label: 'SHANGHAI', iso3: 'CHN', lat: 31.2304, lng: 121.4737, size: 0.015, color: '#5bd7ff', featured: true },
  { name: 'Singapore', label: 'SINGAPORE', iso3: 'SGP', lat: 1.3521, lng: 103.8198, size: 0.015, color: '#7cf2ff', featured: true },
  { name: 'Dubai', label: 'DUBAI', iso3: 'ARE', lat: 25.2048, lng: 55.2708, size: 0.014, color: '#8be9ff' },
  { name: 'London', label: 'LONDON', iso3: 'GBR', lat: 51.5074, lng: -0.1278, size: 0.014, color: '#9bb6ff', featured: true },
  { name: 'Paris', label: 'PARIS', iso3: 'FRA', lat: 48.8566, lng: 2.3522, size: 0.013, color: '#83e0ff' },
  { name: 'Lagos', label: 'LAGOS', iso3: 'NGA', lat: 6.5244, lng: 3.3792, size: 0.013, color: '#ffcf6f' },
  { name: 'Mumbai', label: 'MUMBAI', iso3: 'IND', lat: 19.076, lng: 72.8777, size: 0.014, color: '#89f0ff' },
  { name: 'Tokyo', label: 'TOKYO', iso3: 'JPN', lat: 35.6762, lng: 139.6503, size: 0.015, color: '#76d1ff', featured: true },
  { name: 'Sydney', label: 'SYDNEY', iso3: 'AUS', lat: -33.8688, lng: 151.2093, size: 0.013, color: '#70d9ff' },
  { name: 'Los Angeles', label: 'LOS ANGELES', iso3: 'USA', lat: 34.0522, lng: -118.2437, size: 0.013, color: '#8de8ff' },
  { name: 'New York', label: 'NEW YORK', iso3: 'USA', lat: 40.7128, lng: -74.006, size: 0.015, color: '#59c8ff', featured: true },
];

const ROUTES: RouteData[] = [
  { from: 'Beijing', to: 'London', color: '#7cd5ff' },
  { from: 'Beijing', to: 'Dubai', color: '#7cd5ff' },
  { from: 'Beijing', to: 'Singapore', color: '#7cf2ff' },
  { from: 'Shanghai', to: 'Los Angeles', color: '#5fe2ff' },
  { from: 'Shanghai', to: 'Sydney', color: '#5fe2ff' },
  { from: 'Singapore', to: 'Mumbai', color: '#93f7ff' },
  { from: 'Dubai', to: 'Lagos', color: '#ffd980' },
  { from: 'London', to: 'New York', color: '#78cfff' },
  { from: 'Paris', to: 'Tokyo', color: '#8ec5ff' },
  { from: 'Mumbai', to: 'Tokyo', color: '#7cf2ff' },
];

// ─── Helpers ─────────────────────────────────────────────────────────
function latLngToV3(lat: number, lng: number, radius: number) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lng + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

function getFeatureIso(f: any) {
  const p = f.properties || {};
  return String(p.ISO_A3 || p.ADM0_A3 || p.SOV_A3 || p.ADM0_ISO || '');
}

function getFeatureName(f: any) {
  const p = f.properties || {};
  return String(p.NAME_EN || p.NAME_LONG || p.NAME || p.ADMIN || 'Selected country');
}

function projectLngLatToPlane(lng: number, lat: number, centerLng: number, centerLat: number) {
  const clr = THREE.MathUtils.degToRad(centerLat);
  const nl = (((lng - centerLng + 540) % 360) - 180);
  return new THREE.Vector2(nl * Math.cos(clr), lat - centerLat);
}

function buildCountryMesh(feature: any, matFactory: () => THREE.MeshBasicMaterial) {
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
        const v = latLngToV3(cLat + pt.y, cLng + pt.x / Math.cos(THREE.MathUtils.degToRad(cLat)), COUNTRY_OVERLAY_RADIUS);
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

/** Format kgCO₂e → readable Chinese units (from al_result_v18.8.xlsx table6) */
function formatCarbonKg(v = 0) {
  const val = Math.abs(v);
  if (val >= 1e12) return `${(v / 1e12).toFixed(1)} GtCO₂e`;
  if (val >= 1e9) return `${(v / 1e9).toFixed(1)} MtCO₂e`;
  if (val >= 1e6) return `${(v / 1e6).toFixed(1)} ktCO₂e`;
  return `${v.toFixed(0)} kgCO₂e`;
}

function formatWeight(v = 0) {
  if (v >= 1e9) return `${(v / 1e9).toFixed(1)}Mt`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}kt`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}t`;
  return `${v.toFixed(0)}kg`;
}

function glowTexture(innerColor: string, outerColor = 'rgba(255,255,255,0)') {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.16, innerColor);
  g.addColorStop(0.48, 'rgba(90,190,255,0.22)');
  g.addColorStop(1, outerColor);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function starField() {
  const count = 4000;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const col = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const r = 42 + Math.random() * 135;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
    pos[i * 3 + 2] = r * Math.cos(phi);
    col.setHSL(0.56 + Math.random() * 0.09, 0.5, 0.72 + Math.random() * 0.26);
    colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
    sizes[i] = 0.32 + Math.random() * 1.05;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  const dpr = Math.min(window.devicePixelRatio, 2);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    defines: { DPR: dpr },
    vertexShader: `attribute float size;attribute vec3 color;varying vec3 vColor;
      void main(){vColor=color;vec4 mv=modelViewMatrix*vec4(position,1.0);
      gl_PointSize=size*float(DPR)*(72.0/-mv.z);gl_Position=projectionMatrix*mv;}`,
    fragmentShader: `varying vec3 vColor;void main(){
      float d=distance(gl_PointCoord,vec2(0.5));
      gl_FragColor=vec4(vColor,smoothstep(0.5,0.0,d)*0.92);}`,
  });
  return new THREE.Points(geo, mat);
}

function deepSpaceBg() {
  const w = 2048, h = 1024;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#020713'; ctx.fillRect(0, 0, w, h);
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#08152a'); bg.addColorStop(0.35, '#020713');
  bg.addColorStop(0.7, '#06102a'); bg.addColorStop(1, '#01040d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  [
    [0.25, 0.62, 0.68, 'rgba(62,136,255,0.22)'],
    [0.68, 0.35, 0.62, 'rgba(30,210,255,0.16)'],
    [0.52, 0.78, 0.55, 'rgba(116,107,255,0.12)'],
    [0.92, 0.52, 0.48, 'rgba(255,190,90,0.08)'],
  ].forEach(([x, y, r, clr]: any) => {
    const g = ctx.createRadialGradient(w * x, h * y, 0, w * x, h * y, Math.max(w, h) * r);
    g.addColorStop(0, clr); g.addColorStop(0.55, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
  for (let i = 0; i < 2500; i++) {
    const x = Math.random() * w, y = Math.random() * h, sz = Math.random() < 0.95 ? Math.random() * 1.4 : 1.6 + Math.random() * 2.8;
    const a = Math.random() < 0.95 ? 0.12 + Math.random() * 0.42 : 0.55 + Math.random() * 0.35;
    ctx.fillStyle = `hsla(${200 + Math.random() * 40},85%,${74 + Math.random() * 22}%,${a})`;
    ctx.beginPath(); ctx.arc(x, y, sz, 0, Math.PI * 2); ctx.fill();
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < 80; i++) {
    const x = Math.random() * w, y = Math.random() * h, len = 30 + Math.random() * 160, ang = (Math.random() * 14 - 7) * Math.PI / 180;
    const x2 = x + Math.cos(ang) * len, y2 = y + Math.sin(ang) * len;
    const g = ctx.createLinearGradient(x, y, x2, y2);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, `rgba(170,220,255,${0.06 + Math.random() * 0.12})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.strokeStyle = g; ctx.lineWidth = 0.6 + Math.random() * 1.1;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x2, y2); ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.needsUpdate = true;
  return t;
}

function satellite(color: string) {
  const g = new THREE.Group();
  const cv = new THREE.Color(color);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.018, 0.018), new THREE.MeshBasicMaterial({ color: 0xd6f5ff, transparent: true, opacity: 0.95 }));
  const lp = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.0035, 0.018), new THREE.MeshBasicMaterial({ color: cv, transparent: true, opacity: 0.82 }));
  lp.position.x = -0.032;
  const rp = lp.clone(); rp.position.x = 0.032;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture('rgba(120,220,255,0.88)'), color: cv, transparent: true,
    opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  glow.scale.setScalar(0.085);
  g.add(body, lp, rp, glow);
  return g;
}

// ─── Component ──────────────────────────────────────────────────────
interface Globe3DProps {
  selectedCountryIso?: string | null;
  showInfoPanel?: boolean;
  onCountrySelect?: (iso3: string, name: string) => void;
}

export default function Globe3D({ selectedCountryIso, showInfoPanel = true, onCountrySelect }: Globe3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [loading, setLoading] = useState(true);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [selectedCountry, setSelectedCountry] = useState<{ iso3: string; name: string } | null>(null);
  const [countrySummaries, setCountrySummaries] = useState<Record<string, CountrySummary>>({});
  const onSelectRef = useRef(onCountrySelect);
  const selectedCountryIsoRef = useRef(selectedCountryIso);
  const focusCountryRef = useRef<((iso3: string) => void) | null>(null);
  onSelectRef.current = onCountrySelect;
  selectedCountryIsoRef.current = selectedCountryIso;

  const selectedSummary = selectedCountry ? countrySummaries[selectedCountry.iso3] : null;

  useEffect(() => {
    if (!selectedCountryIso) return;
    focusCountryRef.current?.(selectedCountryIso);
  }, [selectedCountryIso]);

  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    const scene = new THREE.Scene();
    scene.background = deepSpaceBg();

    const camera = new THREE.PerspectiveCamera(38, container.clientWidth / container.clientHeight, 0.1, 1000);
    camera.position.set(0, 0.38, 3.25);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.28;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.dampingFactor = 0.04;
    controls.enableZoom = false;
    controls.minDistance = 1.8;
    controls.maxDistance = 4.8;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 1.8;
    controls.minPolarAngle = Math.PI * 0.24;
    controls.maxPolarAngle = Math.PI * 0.75;
    const clock = new THREE.Clock();

    const earthGroup = new THREE.Group();
    earthGroup.rotation.z = -0.18;
    earthGroup.rotation.x = 0.08;
    scene.add(earthGroup);

    const stars = starField();
    scene.add(stars);

    scene.add(new THREE.HemisphereLight(0x7db8ff, 0x04111f, 0.58));
    scene.add(new THREE.AmbientLight(0x6ca7ff, 0.4));
    const sunLight = new THREE.DirectionalLight(0xbfe0ff, 2.5);
    sunLight.position.set(4.2, 1.6, 3.2);
    scene.add(sunLight);
    const rimLight = new THREE.DirectionalLight(0x5eb8ff, 1.25);
    rimLight.position.set(-3.8, -0.7, -3.1);
    scene.add(rimLight);
    const pointLight = new THREE.PointLight(0x1d6dff, 11, 20, 2);
    pointLight.position.set(0.8, -1.8, 2.8);
    scene.add(pointLight);

    const loaderManager = new THREE.LoadingManager();
    const totalTextures = 6;
    loaderManager.onProgress = (_url, loaded) => setLoadingProgress(Math.round((loaded / totalTextures) * 100));
    loaderManager.onLoad = () => { setLoadingProgress(100); setLoading(false); };
    loaderManager.onError = () => setLoading(false);

    const texLoader = new THREE.TextureLoader(loaderManager);
    const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);

    const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 96, 96);
    const earthMat = new THREE.MeshStandardMaterial({
      color: 0x1d5f9f, roughness: 0.78, metalness: 0.04,
      emissive: new THREE.Color(0x031426), emissiveIntensity: 0.35,
    });
    const earth = new THREE.Mesh(earthGeo, earthMat);
    earthGroup.add(earth);

    const nightMat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, opacity: 0, depthWrite: false });
    const nightMesh = new THREE.Mesh(earthGeo.clone(), nightMat);
    nightMesh.scale.setScalar(1.0015);
    earthGroup.add(nightMesh);

    const cloudMat = new THREE.MeshPhongMaterial({ transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(0xf2f7ff), shininess: 8 });
    const cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(CLOUD_RADIUS, 64, 64), cloudMat);
    earthGroup.add(cloudMesh);

    const atmoMat = new THREE.ShaderMaterial({
      transparent: true, side: THREE.BackSide, blending: THREE.AdditiveBlending,
      uniforms: { glowColor: { value: new THREE.Color(0x57b8ff) } },
      vertexShader: `varying vec3 vNormal;varying vec3 vWorldPosition;
        void main(){vNormal=normalize(normalMatrix*normal);
        vec4 wp=modelMatrix*vec4(position,1.0);vWorldPosition=wp.xyz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
      fragmentShader: `uniform vec3 glowColor;varying vec3 vNormal;varying vec3 vWorldPosition;
        void main(){vec3 vd=normalize(cameraPosition-vWorldPosition);
        float f=pow(1.0-max(dot(vNormal,vd),0.0),2.8);
        gl_FragColor=vec4(glowColor,smoothstep(0.0,1.0,f)*0.58);}`,
    });
    earthGroup.add(new THREE.Mesh(new THREE.SphereGeometry(1.09, 64, 64), atmoMat));

    const galaxyMat = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.BackSide, opacity: 0.18, color: new THREE.Color(0xffffff) });
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(88, 48, 48), galaxyMat));

    const outerGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture('rgba(65,165,255,0.9)'), transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity: 0.5,
    }));
    outerGlow.scale.set(4.9, 4.9, 1);
    outerGlow.position.set(0.28, 0.05, -0.65);
    scene.add(outerGlow);

    const nebula = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture('rgba(124,199,255,0.45)', 'rgba(255,255,255,0)'), transparent: true,
      depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.18,
    }));
    nebula.scale.set(10.8, 7.1, 1);
    nebula.position.set(3.1, 0.55, -4.2);
    scene.add(nebula);

    // Load textures
    texLoader.load('https://unpkg.com/three-globe@2.31.0/example/img/earth-blue-marble.jpg', (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; earthMat.color.set(0xffffff); earthMat.map = t; earthMat.needsUpdate = true; });
    texLoader.load('https://unpkg.com/three-globe@2.31.0/example/img/earth-topology.png', (t) => { t.anisotropy = maxAniso; earthMat.bumpMap = t; earthMat.bumpScale = 0.045; earthMat.roughnessMap = t; earthMat.needsUpdate = true; });
    texLoader.load('https://unpkg.com/three-globe@2.31.0/example/img/earth-water.png', (t) => { t.anisotropy = maxAniso; earthMat.metalnessMap = t; earthMat.roughness = 0.72; earthMat.metalness = 0.08; earthMat.needsUpdate = true; });
    texLoader.load('https://unpkg.com/three-globe@2.31.0/example/img/earth-night.jpg', (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; nightMat.map = t; nightMat.opacity = 0.76; nightMat.needsUpdate = true; });
    texLoader.load('https://unpkg.com/three-globe@2.31.0/example/img/earth-clouds.png', (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; cloudMat.alphaMap = t; cloudMat.map = t; cloudMat.opacity = 0.28; cloudMat.needsUpdate = true; });
    texLoader.load('https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia15/pia15482/PIA15482.jpg', (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.mapping = THREE.EquirectangularReflectionMapping;
      scene.background = t;
      galaxyMat.map = t;
      galaxyMat.opacity = 0.12;
      galaxyMat.needsUpdate = true;
    });

    // Cities & routes
    const cityMap = new Map(CITIES.map((c) => [c.name, c]));
    const cityGroup = new THREE.Group();
    const routeGroup = new THREE.Group();
    const orbitGroup = new THREE.Group();
    const countryOverlayGroup = new THREE.Group();
    const selectedFlowGroup = new THREE.Group();
    earthGroup.add(cityGroup, routeGroup, countryOverlayGroup, selectedFlowGroup);
    scene.add(orbitGroup);

    const pulseTex = glowTexture('rgba(126,220,255,0.88)');
    const warmPulse = glowTexture('rgba(255,184,77,0.88)');
    const animatedRoutePoints: Array<{ sprite: THREE.Sprite; curve: THREE.CatmullRomCurve3; speed: number; offset: number }> = [];
    const selectedFlowPulses: Array<{ sprite: THREE.Sprite; curve: THREE.CatmullRomCurve3; speed: number; offset: number }> = [];
    const routeVisuals: Array<{ route: RouteData; arcMat: THREE.MeshBasicMaterial; glowMat: THREE.MeshBasicMaterial; pulseMat: THREE.SpriteMaterial; sprite: THREE.Sprite; baseScale: number }> = [];
    const markerPulses: Array<{ sprite: THREE.Sprite; baseScale: number; phase: number }> = [];
    const orbitObjects: Array<{ satellite: THREE.Group; curve: THREE.CatmullRomCurve3; speed: number; offset: number }> = [];
    const labelAnchors = new Map<string, THREE.Object3D>();
    const countryMeshes: THREE.Mesh[] = [];
    const countryCentroids = new Map<string, { name: string; lat: number; lng: number }>();
    const selectedCountryRef = { current: null as string | null };
    const selectedSummaryRef = { current: null as CountrySummary | null };
    let summaryLookup: Record<string, CountrySummary> = {};
    let focusTween: {
      from: THREE.Quaternion;
      to: THREE.Quaternion;
      start: number;
      duration: number;
    } | null = null;

    const rotateToCountry = (iso3: string) => {
      const centroid = countryCentroids.get(iso3);
      if (!centroid) return;
      const from = earthGroup.quaternion.clone();
      const localPoint = latLngToV3(centroid.lat, centroid.lng, 1).normalize();
      const targetPoint = new THREE.Vector3(-0.16, 0.08, 0.984).normalize();
      const to = new THREE.Quaternion().setFromUnitVectors(localPoint, targetPoint);
      focusTween = { from, to, start: clock.elapsedTime, duration: 1.05 };
    };

    CITIES.forEach((city, idx) => {
      const pt = latLngToV3(city.lat, city.lng, MARKER_RADIUS);
      const n = pt.clone().normalize();
      const core = new THREE.Mesh(new THREE.SphereGeometry(city.size, 24, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(city.color), transparent: true, opacity: 0.95 }));
      core.position.copy(pt); cityGroup.add(core);
      const ring = new THREE.Mesh(new THREE.RingGeometry(city.size * 1.5, city.size * 2.7, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(city.color), transparent: true, opacity: 0.65, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.position.copy(pt.clone().add(n.clone().multiplyScalar(0.002)));
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      cityGroup.add(ring);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(city.size * 0.18, city.size * 0.52, 0.085, 10, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(city.color), transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false }));
      beam.position.copy(pt.clone().add(n.clone().multiplyScalar(0.04)));
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      cityGroup.add(beam);
      const ps = new THREE.Sprite(new THREE.SpriteMaterial({ map: city.color === '#ffb74d' ? warmPulse : pulseTex, color: new THREE.Color(city.color), transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }));
      ps.position.copy(pt.clone().add(n.clone().multiplyScalar(0.012)));
      const psScale = 0.14 + idx * 0.002;
      ps.scale.setScalar(psScale);
      cityGroup.add(ps);
      markerPulses.push({ sprite: ps, baseScale: psScale, phase: idx * 0.65 });
      if (city.featured) {
        const a = new THREE.Object3D();
        a.position.copy(pt.clone().add(n.clone().multiplyScalar(0.1)));
        cityGroup.add(a);
        labelAnchors.set(city.name, a);
      }
    });

    ROUTES.forEach((route, idx) => {
      const sc = cityMap.get(route.from);
      const ec = cityMap.get(route.to);
      if (!sc || !ec) return;
      const s = latLngToV3(sc.lat, sc.lng, ARC_RADIUS);
      const e = latLngToV3(ec.lat, ec.lng, ARC_RADIUS);
      const dist = s.distanceTo(e);
      const alt = 0.16 + dist * 0.16;
      const mid = s.clone().add(e).multiplyScalar(0.5).normalize().multiplyScalar(EARTH_RADIUS + alt);
      const curve = new THREE.CatmullRomCurve3([s, mid, e]);
      const arcMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(route.color), transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false });
      routeGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 96, 0.0024, 8, false), arcMat));
      const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(route.color), transparent: true, opacity: 0.98, blending: THREE.AdditiveBlending, depthWrite: false });
      routeGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 72, 0.0011, 6, false), glowMat));
      const mp = new THREE.Sprite(new THREE.SpriteMaterial({ map: pulseTex, color: new THREE.Color(route.color), transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending }));
      mp.scale.setScalar(route.from === 'Beijing' ? 0.09 : 0.07);
      routeGroup.add(mp);
      animatedRoutePoints.push({ sprite: mp, curve, speed: 0.08 + idx * 0.008, offset: idx * 0.11 });
      routeVisuals.push({ route, arcMat, glowMat, pulseMat: mp.material as THREE.SpriteMaterial, sprite: mp, baseScale: route.from === 'Beijing' ? 0.09 : 0.07 });
    });

    // Orbits
    const orbitCfgs = [
      { rX: 1.9, rY: 1.45, tX: 1.1, tY: 0.25, tZ: -0.2, color: '#7dd8ff', speed: 0.055, off: 0.08 },
      { rX: 2.25, rY: 1.72, tX: 0.72, tY: 0.65, tZ: 0.16, color: '#8be7ff', speed: 0.042, off: 0.33 },
      { rX: 2.7, rY: 2.18, tX: 0.36, tY: -0.32, tZ: 0.52, color: '#5fbfff', speed: 0.034, off: 0.6 },
    ];
    orbitCfgs.forEach((cfg) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 120; i++) {
        const a = (i / 240) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * cfg.rX, Math.sin(a) * cfg.rY, 0));
      }
      const curve = new THREE.CatmullRomCurve3(pts, true);
      const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: new THREE.Color(cfg.color), transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending }));
      line.rotation.set(cfg.tX, cfg.tY, cfg.tZ);
      orbitGroup.add(line);
      const sat = satellite(cfg.color);
      sat.rotation.z = Math.PI / 5;
      line.add(sat);
      orbitObjects.push({ satellite: sat, curve, speed: cfg.speed, offset: cfg.off });
    });

    // Raycaster
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let hoveredIso: string | null = null;

    const setCountryState = (iso3: string | null, state: 'default' | 'hover' | 'selected') => {
      countryMeshes.forEach((m) => {
        if (m.userData.iso3 !== iso3) return;
        const mat = m.material as THREE.MeshBasicMaterial;
        if (state === 'selected') { mat.color.set('#6fe1ff'); mat.opacity = 0.58; }
        else if (state === 'hover') { mat.color.set('#9ae8ff'); mat.opacity = 0.38; }
        else { mat.color.set('#8fd5ff'); mat.opacity = 0.08; }
      });
    };

    const syncCountryVisuals = () => {
      countryMeshes.forEach((m) => { const mat = m.material as THREE.MeshBasicMaterial; mat.color.set('#8fd5ff'); mat.opacity = 0.08; });
      if (hoveredIso) setCountryState(hoveredIso, 'hover');
      if (selectedCountryRef.current) setCountryState(selectedCountryRef.current, 'selected');
    };

    const clearSelectedFlows = () => {
      selectedFlowPulses.length = 0;
      while (selectedFlowGroup.children.length) {
        const c = selectedFlowGroup.children[0];
        if (!c) continue;
        selectedFlowGroup.remove(c);
        c.traverse((obj) => {
          if (obj instanceof THREE.Mesh) { obj.geometry.dispose(); (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m: any) => m.dispose()); }
          if (obj instanceof THREE.Sprite) (obj.material as THREE.SpriteMaterial).dispose();
        });
      }
    };

    const createCountryFlow = (fromIso: string, toIso: string, color: string, value: number, dir: 'export' | 'import') => {
      const fc = countryCentroids.get(fromIso);
      const tc = countryCentroids.get(toIso);
      if (!fc || !tc) return;
      const s = latLngToV3(fc.lat, fc.lng, ARC_RADIUS + 0.01);
      const e = latLngToV3(tc.lat, tc.lng, ARC_RADIUS + 0.01);
      const d = s.distanceTo(e);
      const alt = 0.19 + d * 0.13;
      const mid = s.clone().add(e).multiplyScalar(0.5).normalize().multiplyScalar(EARTH_RADIUS + alt);
      const curve = new THREE.CatmullRomCurve3([s, mid, e]);
      const thick = THREE.MathUtils.clamp(0.0014 + Math.log10(Math.max(value, 1)) * 0.00018, 0.0016, 0.0044);
      const arcMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false });
      selectedFlowGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 80, thick, 10, false), arcMat));
      const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
      selectedFlowGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 68, thick * 0.42, 8, false), glowMat));
      const pulse = new THREE.Sprite(new THREE.SpriteMaterial({ map: dir === 'export' ? pulseTex : warmPulse, color: new THREE.Color(color), transparent: true, opacity: 0.96, depthWrite: false, blending: THREE.AdditiveBlending }));
      pulse.scale.setScalar(dir === 'export' ? 0.08 : 0.09);
      selectedFlowGroup.add(pulse);
      selectedFlowPulses.push({ sprite: pulse, curve, speed: dir === 'export' ? 0.18 : 0.14, offset: Math.random() });
    };

    const syncFlows = () => {
      clearSelectedFlows();
      const iso = selectedCountryRef.current;
      const s = selectedSummaryRef.current;
      if (!iso || !s) return;
      s.topExportPartners.slice(0, 4).forEach((p) => createCountryFlow(iso, p.key, '#6fe1ff', p.value, 'export'));
      s.topImportPartners.slice(0, 4).forEach((p) => createCountryFlow(p.key, iso, '#ffb870', p.value, 'import'));
    };

    const selectCountry = (iso3: string, notify = true) => {
      const mesh = countryMeshes.find((m) => m.userData.iso3 === iso3);
      const centroid = countryCentroids.get(iso3);
      if (!mesh && !centroid) return;
      const name = mesh?.userData.countryName || centroid?.name || iso3;
      selectedCountryRef.current = iso3;
      selectedSummaryRef.current = summaryLookup[iso3] || null;
      setSelectedCountry({ iso3, name });
      syncCountryVisuals();
      updateRouteVisuals();
      syncFlows();
      rotateToCountry(iso3);
      if (notify) onSelectRef.current?.(iso3, name);
    };

    focusCountryRef.current = (iso3: string) => selectCountry(iso3, false);

    const updateRouteVisuals = () => {
      const selIso = selectedCountryRef.current;
      const selSum = selectedSummaryRef.current;
      const partners = new Set([
        ...(selSum?.topExportPartners.slice(0, 4).map((p) => p.key) || []),
        ...(selSum?.topImportPartners.slice(0, 4).map((p) => p.key) || []),
      ]);
      routeVisuals.forEach(({ route, arcMat, glowMat, pulseMat, sprite, baseScale }) => {
        const fIso = cityMap.get(route.from)?.iso3;
        const tIso = cityMap.get(route.to)?.iso3;
        const touches = selIso && (fIso === selIso || tIso === selIso);
        const touchesP = selIso && (partners.has(fIso || '') || partners.has(tIso || ''));
        if (!selIso) { arcMat.opacity = 0.38; glowMat.opacity = 0.98; pulseMat.opacity = 0.95; sprite.scale.setScalar(baseScale); return; }
        if (touches) { arcMat.opacity = 0.64; glowMat.opacity = 1; pulseMat.opacity = 1; sprite.scale.setScalar(baseScale * 1.18); }
        else if (touchesP) { arcMat.opacity = 0.46; glowMat.opacity = 0.96; pulseMat.opacity = 0.9; sprite.scale.setScalar(baseScale * 1.06); }
        else { arcMat.opacity = 0.12; glowMat.opacity = 0.22; pulseMat.opacity = 0.24; sprite.scale.setScalar(baseScale * 0.88); }
      });
    };

    // Load country overlays
    const loadOverlays = async () => {
      try {
        const [countryRes, summaryRes] = await Promise.all([
          fetch('/data/world-countries-10m.geojson'),
          fetch('/data/country-trade-summary.json'),
        ]);
        const geojson = await countryRes.json();
        const summaryPayload = summaryRes.ok ? await summaryRes.json() : { countries: {} };
        summaryLookup = summaryPayload.countries || {};
        setCountrySummaries(summaryLookup);
        const features = geojson.features.filter((f: any) => { const iso = getFeatureIso(f); return f.geometry && iso && iso !== '-99'; });
        features.forEach((feature: any) => {
          const [cl, ca] = geoCentroid(feature);
          countryCentroids.set(getFeatureIso(feature), { name: getFeatureName(feature), lng: cl, lat: ca });
          const g = buildCountryMesh(feature, () => new THREE.MeshBasicMaterial({ color: '#8fd5ff', transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
          if (!g) return;
          g.traverse((obj) => { if (obj instanceof THREE.Mesh) countryMeshes.push(obj); });
          countryOverlayGroup.add(g);
        });
        syncCountryVisuals();
        if (selectedCountryIsoRef.current) {
          selectCountry(selectedCountryIsoRef.current, false);
        }
      } catch { setCountrySummaries({}); }
    };
    loadOverlays();

    // Pointer events
    renderer.domElement.addEventListener('pointermove', (event) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(countryMeshes, false);
      const next = hits[0]?.object.userData.iso3 || null;
      if (next !== hoveredIso) { hoveredIso = next; syncCountryVisuals(); renderer.domElement.style.cursor = next ? 'pointer' : 'grab'; }
    });

    renderer.domElement.addEventListener('click', () => {
      if (!hoveredIso) return;
      selectCountry(hoveredIso, true);
    });

    let elapsed = 0;
    const projected = new THREE.Vector3();
    const worldPos = new THREE.Vector3();

    const updateLabels = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      CITIES.filter((c) => c.featured).forEach((city) => {
        const anchor = labelAnchors.get(city.name);
        const el = labelRefs.current[city.name];
        if (!anchor || !el) return;
        anchor.getWorldPosition(worldPos);
        projected.copy(worldPos).project(camera);
        const c2p = camera.position.clone().sub(worldPos).normalize();
        const n = worldPos.clone().normalize();
        const facing = n.dot(c2p);
        const visible = facing > 0.16 && projected.z < 1 && projected.z > -1 && Math.abs(projected.x) <= 1.2 && Math.abs(projected.y) <= 1.2;
        if (!visible) { el.style.opacity = '0'; el.style.transform = 'translate3d(-9999px,-9999px,0) scale(0.92)'; return; }
        const x = (projected.x * 0.5 + 0.5) * w;
        const y = (-projected.y * 0.5 + 0.5) * h;
        const s = 0.88 + facing * 0.18;
        el.style.opacity = `${0.38 + facing * 0.85}`;
        el.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%) scale(${s})`;
      });
    };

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
      updateLabels();
    };

    renderer.domElement.addEventListener('wheel', handleWheel, { passive: false });

    const frameId = { current: 0 };
    let lastAnimationFrame = 0;
    const animate = (timestamp = 0) => {
      frameId.current = requestAnimationFrame(animate);
      if (document.hidden || timestamp - lastAnimationFrame < EARTH_ANIMATION_FRAME_MS) return;
      lastAnimationFrame = timestamp;

      const dt = Math.min(clock.getDelta(), 0.05);
      elapsed += dt * 4.8;
      cloudMesh.rotation.y += dt * 0.456;
      cloudMesh.rotation.z += dt * 0.036;
      stars.rotation.y += dt * 0.048;
      stars.rotation.x += dt * 0.012;
      galaxyMat.map && (galaxyMat.map = galaxyMat.map); // keep ref
      earth.rotation.y += dt * 0.08;
      nightMesh.rotation.y += dt * 0.08;
      const pw = Math.sin(elapsed * 1.2) * 0.07 + 0.93;
      (outerGlow.material as THREE.SpriteMaterial).opacity = 0.42 + pw * 0.12;
      if (nightMat.map) nightMat.opacity = 0.68 + Math.sin(elapsed * 0.6) * 0.08;
      markerPulses.forEach(({ sprite, baseScale, phase }) => { const s = baseScale * (0.92 + Math.sin(elapsed * 1.8 + phase) * 0.18); sprite.scale.setScalar(s); sprite.material.opacity = 0.48 + (Math.sin(elapsed * 2.4 + phase) + 1) * 0.16; });
      animatedRoutePoints.forEach(({ sprite, curve, speed, offset }) => { const t = (elapsed * speed + offset) % 1; const p = curve.getPointAt(t); sprite.position.copy(p); sprite.scale.setScalar(0.08 + Math.sin((elapsed + offset) * 5) * 0.012); });
      selectedFlowPulses.forEach(({ sprite, curve, speed, offset }) => { const t = (elapsed * speed + offset) % 1; const p = curve.getPointAt(t); sprite.position.copy(p); sprite.scale.setScalar(0.082 + Math.sin((elapsed + offset) * 4.4) * 0.015); });
      orbitObjects.forEach(({ satellite, curve, speed, offset }) => { const t = (elapsed * speed + offset) % 1; satellite.position.copy(curve.getPointAt(t)); satellite.lookAt(curve.getPointAt((t + 0.01) % 1)); });
      if (focusTween) {
        const p = THREE.MathUtils.clamp((clock.elapsedTime - focusTween.start) / focusTween.duration, 0, 1);
        const eased = 1 - Math.pow(1 - p, 4);
        earthGroup.quaternion.copy(focusTween.from).slerp(focusTween.to, eased);
        if (p >= 1) focusTween = null;
      }
      sunLight.position.set(Math.cos(elapsed * 0.12) * 4.2, 1.7, Math.sin(elapsed * 0.12) * 3.6);
      controls.update(dt);
      updateLabels();
      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!containerRef.current) return;
      const w = containerRef.current.clientWidth;
      const h = containerRef.current.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      updateLabels();
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('wheel', handleWheel);
      cancelAnimationFrame(frameId.current);
      controls.dispose();
      focusCountryRef.current = null;
      if (renderer.domElement.parentElement === container) container.removeChild(renderer.domElement);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) { obj.geometry.dispose(); (Array.isArray(obj.material) ? obj.material : [obj.material]).forEach((m: any) => m.dispose()); }
        if (obj instanceof THREE.Points) { obj.geometry.dispose(); if (obj.material instanceof THREE.Material) obj.material.dispose(); }
        if (obj instanceof THREE.Line) { obj.geometry.dispose(); if (obj.material instanceof THREE.Material) obj.material.dispose(); }
        if (obj instanceof THREE.Sprite) { if (obj.material.map) obj.material.map.dispose(); obj.material.dispose(); }
      });
      renderer.dispose();
    };
  }, []);

  const featuredCities = CITIES.filter((c) => c.featured);

  return (
    <div className="relative h-full w-full overflow-hidden" style={{ minHeight: '460px' }}>
      {loading && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#030914]/90 backdrop-blur-md">
          <div className="mb-6 h-16 w-16 animate-spin rounded-full border-4 border-cyan-400/20 border-t-cyan-300" />
          <p className="mb-2 text-lg font-medium text-white">加载 3D 地球</p>
          <p className="mb-4 text-sm text-cyan-100/60">正在加载纹理与空间数据</p>
          <div className="h-2 w-64 overflow-hidden rounded-full bg-white/10">
            <div className="h-full bg-gradient-to-r from-cyan-400 via-sky-400 to-blue-500 transition-all duration-300" style={{ width: `${loadingProgress}%` }} />
          </div>
          <p className="mt-2 text-xs tracking-[0.24em] text-cyan-100/45">{loadingProgress}% 就绪</p>
        </div>
      )}

      <div ref={containerRef} className="h-full w-full" />

      {/* City labels */}
      <div className="pointer-events-none absolute inset-0 z-10">
        {featuredCities.map((city) => (
          <div key={city.name} ref={(node) => { labelRefs.current[city.name] = node; }}
            className="absolute rounded-full border border-cyan-300/20 bg-slate-950/72 px-3 py-1.5 text-[11px] font-semibold tracking-[0.28em] text-cyan-50 shadow-[0_0_22px_rgba(56,189,248,0.18)] backdrop-blur-md transition-opacity duration-300"
            style={{ opacity: 0, transform: 'translate3d(-9999px,-9999px,0)', willChange: 'transform, opacity' }}
          >{city.label}</div>
        ))}
      </div>

      {/* Country info panel */}
      {showInfoPanel && <div className="absolute bottom-6 right-6 z-20 w-[360px] rounded-[22px] border border-cyan-300/16 bg-slate-950/78 p-4 text-white shadow-[0_18px_42px_rgba(2,8,20,0.45)] backdrop-blur-md">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-cyan-200/70">国家概况</p>
            <h4 className="mt-1 text-lg font-semibold text-white">{selectedCountry ? selectedCountry.name : '选择一个国家'}</h4>
          </div>
          <span className="rounded-full border border-cyan-300/18 bg-cyan-400/10 px-2.5 py-1 font-mono text-xs font-semibold text-cyan-100">{selectedCountry?.iso3 || '---'}</span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-3">
            <p className="text-[10px] uppercase tracking-[0.18em] text-cyan-200/65">出口</p>
            <p className="mt-2 text-xl font-semibold text-white">{formatCarbonKg(selectedSummary?.exportValue)}</p>
            <p className="mt-1 text-xs text-cyan-100/60">{formatWeight(selectedSummary?.exportWeight)}</p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-3">
            <p className="text-[10px] uppercase tracking-[0.18em] text-cyan-200/65">进口</p>
            <p className="mt-2 text-xl font-semibold text-white">{formatCarbonKg(selectedSummary?.importValue)}</p>
            <p className="mt-1 text-xs text-cyan-100/60">{formatWeight(selectedSummary?.importWeight)}</p>
          </div>
        </div>

        <div className="mt-4 border-t border-white/10 pt-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="mb-2 text-[10px] uppercase tracking-[0.18em] text-cyan-200/65">主要出口伙伴</p>
              {selectedSummary?.topExportPartners.slice(0, 4).map((p) => (
                <div key={p.key} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                  <span className="truncate text-cyan-50/78">{p.key}</span>
                  <span className="font-medium text-white">{formatCarbonKg(p.value)}</span>
                </div>
              ))}
              {!selectedSummary && !selectedCountry && <p className="py-2 text-sm text-cyan-100/58">点击国家查看贸易数据。</p>}
              {selectedCountry && selectedSummary?.topExportPartners.length === 0 && <p className="py-2 text-sm text-cyan-100/42">暂无出口数据。</p>}
            </div>
            <div>
              <p className="mb-2 text-[10px] uppercase tracking-[0.18em] text-cyan-200/65">主要进口来源</p>
              {selectedSummary?.topImportPartners.slice(0, 4).map((p) => (
                <div key={p.key} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                  <span className="truncate text-cyan-50/78">{p.key}</span>
                  <span className="font-medium text-white">{formatCarbonKg(p.value)}</span>
                </div>
              ))}
              {selectedCountry && selectedSummary?.topImportPartners.length === 0 && <p className="py-2 text-sm text-cyan-100/42">暂无进口数据。</p>}
            </div>
          </div>
        </div>
      </div>}
    </div>
  );
}
