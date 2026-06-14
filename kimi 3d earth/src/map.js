import Globe from 'globe.gl';
import { feature } from 'topojson-client';

let globe = null;
let countryPositions = new Map();
let markerElements = new Map();
let onCountryClickCallback = null;
let activeCountryCode = null;
let autoRotateResumeTimer = null;
let resizeObserver = null;

export async function initMap(containerId, countries, onCountryClick) {
  const container = document.getElementById(containerId);
  if (!container) {
    console.warn('Map: container not found');
    return null;
  }

  onCountryClickCallback = onCountryClick;
  countryPositions = buildCountryPositions(countries);
  markerElements.clear();

  globe = Globe()(container)
    .width(container.clientWidth)
    .height(container.clientHeight)
    .globeImageUrl(null)
    .backgroundColor('#E8E6DC')
    .showAtmosphere(false)
    .showGraticules(true)
    .pointsData([])
    .htmlAltitude(0.01)
    .htmlLat('lat')
    .htmlLng('lng')
    .htmlElementsData(Array.from(countryPositions.values()))
    .htmlElement((country) => createMarker(country))
    .ringColor(() => (t) => `rgba(255,77,109,${Math.sqrt(1 - t)})`)
    .ringMaxRadius(5)
    .ringPropagationSpeed(1.6)
    .ringRepeatPeriod(900)
    .ringsData([]);

  globe.pointOfView({ altitude: 1.6 });

  styleGlobe();
  loadCountryPolygons();

  if (globe.controls) {
    const controls = globe.controls();
    if (controls) {
      controls.autoRotate = true;
      controls.autoRotateSpeed = 0.3;
      controls.enablePan = false;
      controls.minDistance = 140;
      controls.maxDistance = 320;
    }
  }

  if (resizeObserver) resizeObserver.disconnect();
  resizeObserver = new ResizeObserver(() => {
    if (!globe) return;
    globe.width(container.clientWidth).height(container.clientHeight);
  });
  resizeObserver.observe(container);

  return globe;
}

export function updateMapMarkers(countries) {
  if (!globe) return;
  countryPositions = buildCountryPositions(countries);
  markerElements.clear();
  globe.htmlElementsData(Array.from(countryPositions.values()));
  globe.htmlElement((country) => createMarker(country));

  if (activeCountryCode) {
    const marker = markerElements.get(activeCountryCode);
    if (marker) marker.classList.add('is-active');
  }
}

export function highlightMapMarker(countryCode) {
  if (!globe) return;

  if (activeCountryCode && activeCountryCode !== countryCode) {
    const previous = markerElements.get(activeCountryCode);
    if (previous) previous.classList.remove('is-active');
  }

  activeCountryCode = countryCode;
  const marker = markerElements.get(countryCode);
  if (marker) marker.classList.add('is-active');

  const country = countryPositions.get(countryCode);
  if (!country) return;

  const lat = parseFloat(country.lat);
  const lng = parseFloat(country.lng);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return;

  globe.ringsData([{ lat, lng }]);
  pauseAutoRotateTemporarily();
  globe.pointOfView({ lat, lng, altitude: 1.5 }, 800);
}

export function focusCountry(countryCode) {
  if (!globe || !countryCode) return;
  highlightMapMarker(countryCode);
}

function buildCountryPositions(countries) {
  const positions = new Map();
  for (const country of countries) {
    if (country.lat === 0 && country.lng === 0) continue;
    positions.set(country.code, country);
  }
  return positions;
}

function createMarker(country) {
  const lat = parseFloat(country.lat);
  const lng = parseFloat(country.lng);

  const marker = document.createElement('div');
  marker.className = `globe-marker ${getContinentKey(lat, lng)}`;
  marker.dataset.code = country.code;

  const dot = document.createElement('div');
  dot.className = 'globe-marker__dot';
  marker.appendChild(dot);

  const tip = document.createElement('div');
  tip.className = 'globe-tip';
  tip.innerHTML = `
    <div class="globe-tip__name">${escapeHtml(country.nameZh || country.name)}</div>
    <div class="globe-tip__meta">${escapeHtml(country.code)}</div>
  `;
  marker.appendChild(tip);

  marker.addEventListener('mouseenter', () => {
    marker.classList.add('is-hover');
    if (globe?.controls) {
      const controls = globe.controls();
      if (controls) controls.autoRotate = false;
    }
    if (autoRotateResumeTimer) {
      clearTimeout(autoRotateResumeTimer);
      autoRotateResumeTimer = null;
    }
  });

  marker.addEventListener('mouseleave', () => {
    marker.classList.remove('is-hover');
    if (globe?.controls) {
      const controls = globe.controls();
      if (controls) {
        autoRotateResumeTimer = setTimeout(() => {
          controls.autoRotate = true;
          autoRotateResumeTimer = null;
        }, 3000);
      }
    }
  });

  marker.addEventListener('click', (event) => {
    event.stopPropagation();
    if (onCountryClickCallback) {
      onCountryClickCallback(country);
    }
  });

  if (country.code === activeCountryCode) {
    marker.classList.add('is-active');
  }

  markerElements.set(country.code, marker);
  return marker;
}

async function loadCountryPolygons() {
  if (!globe) return;

  try {
    const response = await fetch('https://unpkg.com/world-atlas/countries-110m.json');
    const world = await response.json();
    const polygons = feature(world, world.objects.countries).features;

    globe
      .polygonsData(polygons)
      .polygonCapColor(() => 'rgba(0, 0, 0, 0)')
      .polygonSideColor(() => 'rgba(0, 0, 0, 0)')
      .polygonStrokeColor(() => 'rgba(20, 20, 19, 0.45)')
      .polygonAltitude(0.003);
  } catch (error) {
    console.warn('Failed to load country polygons:', error);
  }
}

function styleGlobe() {
  if (!globe) return;

  try {
    const material = globe.globeMaterial();
    if (material) {
      material.color.set('#000000');
      if (material.emissive) {
        material.emissive.set('#E8E6DC');
        material.emissiveIntensity = 1;
      }
      if ('shininess' in material) {
        material.shininess = 0;
      }
      material.needsUpdate = true;
    }
  } catch (error) {
    console.warn('Failed to style globe material:', error);
  }

  try {
    const scene = globe.scene();
    if (!scene) return;

    scene.traverse((node) => {
      if (node.isDirectionalLight || node.isPointLight) {
        scene.remove(node);
      }
      if (
        node.isLineSegments &&
        node.material?.isLineBasicMaterial &&
        !node.userData._gratStyled &&
        (node.geometry?.attributes?.position?.count || 0) > 200
      ) {
        node.material.color.set('#141413');
        node.material.opacity = 0.22;
        node.material.transparent = true;
        node.material.depthWrite = false;
        node.material.needsUpdate = true;
        node.userData._gratStyled = true;
      }
    });
  } catch (error) {
    console.warn('Failed to style globe scene:', error);
  }
}

function pauseAutoRotateTemporarily() {
  if (!globe?.controls) return;

  const controls = globe.controls();
  if (!controls) return;

  const shouldResume = controls.autoRotate;
  controls.autoRotate = false;

  if (autoRotateResumeTimer) {
    clearTimeout(autoRotateResumeTimer);
  }

  autoRotateResumeTimer = setTimeout(() => {
    controls.autoRotate = shouldResume;
    autoRotateResumeTimer = null;
  }, 5000);
}

function getContinentKey(lat, lng) {
  if (lat > 15 && lng > -170 && lng < -50) return 'cont-na';
  if (lat <= 15 && lng > -90 && lng < -30) return 'cont-sa';
  if (lat > 35 && lng > -25 && lng < 60) return 'cont-eu';
  if (lat <= 35 && lat > -40 && lng > -25 && lng < 55) return 'cont-af';
  if (lng >= 55 && lng < 180) return 'cont-as';
  if (lat < 0 && lng >= 100) return 'cont-oc';
  return 'cont-eu';
}

function escapeHtml(value) {
  return String(value || '').replace(/[<>&]/g, (char) => ({
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;'
  }[char]));
}
