import Globe from 'globe.gl';
import { feature } from 'topojson-client';

let globe = null;
let stationPositions = new Map();
let markerElements = new Map();
let onStationClickCallback = null;
let activeStationUuid = null;
let autoRotateResumeTimer = null;
let resizeObserver = null;

export async function initMap(containerId, stations, onStationClick) {
  const container = document.getElementById(containerId);
  if (!container) {
    console.warn('Map: container not found');
    return null;
  }

  onStationClickCallback = onStationClick;
  stationPositions = buildStationPositions(stations);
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
    .htmlLat('geo_lat')
    .htmlLng('geo_long')
    .htmlElementsData(Array.from(stationPositions.values()))
    .htmlElement((station) => createMarker(station))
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

export function updateMapMarkers(stations) {
  if (!globe) return;
  stationPositions = buildStationPositions(stations);
  markerElements.clear();
  globe.htmlElementsData(Array.from(stationPositions.values()));
  globe.htmlElement((station) => createMarker(station));

  if (activeStationUuid) {
    const marker = markerElements.get(activeStationUuid);
    if (marker) marker.classList.add('is-playing');
  }
}

export function highlightMapMarker(stationUuid) {
  if (!globe) return;

  if (activeStationUuid && activeStationUuid !== stationUuid) {
    const previous = markerElements.get(activeStationUuid);
    if (previous) previous.classList.remove('is-playing');
  }

  activeStationUuid = stationUuid;
  const marker = markerElements.get(stationUuid);
  if (marker) marker.classList.add('is-playing');

  const station = stationPositions.get(stationUuid);
  if (!station) return;

  const lat = parseFloat(station.geo_lat);
  const lng = parseFloat(station.geo_long);
  if (Number.isNaN(lat) || Number.isNaN(lng)) return;

  globe.ringsData([{ lat, lng }]);
  pauseAutoRotateTemporarily();
  globe.pointOfView({ lat, lng, altitude: 1.5 }, 800);
}

export function focusCountry(countryName) {
  if (!globe || !countryName) return;

  const matches = Array.from(stationPositions.values()).filter((station) => (station.country || '').trim() === countryName);
  if (matches.length === 0) return;

  let latTotal = 0;
  let lngTotal = 0;
  let count = 0;

  for (const station of matches) {
    const lat = parseFloat(station.geo_lat);
    const lng = parseFloat(station.geo_long);
    if (Number.isNaN(lat) || Number.isNaN(lng)) continue;
    latTotal += lat;
    lngTotal += lng;
    count += 1;
  }

  if (count === 0) return;

  pauseAutoRotateTemporarily();
  globe.pointOfView({
    lat: latTotal / count,
    lng: lngTotal / count,
    altitude: 1.55
  }, 1000);
}

function buildStationPositions(stations) {
  const countryCenters = new Map();
  const jitterCounts = new Map();

  for (const station of stations) {
    const lat = parseFloat(station.geo_lat);
    const lng = parseFloat(station.geo_long);
    const countryCode = (station.countrycode || '').toUpperCase();
    if (Number.isNaN(lat) || Number.isNaN(lng) || !countryCode) continue;

    if (!countryCenters.has(countryCode)) {
      countryCenters.set(countryCode, { latTotal: 0, lngTotal: 0, count: 0 });
    }

    const entry = countryCenters.get(countryCode);
    entry.latTotal += lat;
    entry.lngTotal += lng;
    entry.count += 1;
  }

  const positions = new Map();

  for (const station of stations) {
    const lat = parseFloat(station.geo_lat);
    const lng = parseFloat(station.geo_long);

    if (!Number.isNaN(lat) && !Number.isNaN(lng) && !(lat === 0 && lng === 0)) {
      positions.set(station.stationuuid, station);
      continue;
    }

    const countryCode = (station.countrycode || '').toUpperCase();
    const center = countryCenters.get(countryCode);
    if (!center || center.count === 0) continue;

    const index = jitterCounts.get(countryCode) || 0;
    jitterCounts.set(countryCode, index + 1);

    const angle = index * 2.39996323;
    const radius = 0.6 * Math.sqrt(index);

    positions.set(station.stationuuid, {
      ...station,
      geo_lat: center.latTotal / center.count + radius * Math.sin(angle),
      geo_long: center.lngTotal / center.count + radius * Math.cos(angle)
    });
  }

  return positions;
}

function createMarker(station) {
  const lat = parseFloat(station.geo_lat);
  const lng = parseFloat(station.geo_long);

  const marker = document.createElement('div');
  marker.className = `globe-marker ${getContinentKey(lat, lng)}`;
  marker.dataset.uuid = station.stationuuid;

  const dot = document.createElement('div');
  dot.className = 'globe-marker__dot';
  marker.appendChild(dot);

  const tip = document.createElement('div');
  tip.className = 'globe-tip';
  const bitrate = station.bitrate ? ` · ${station.bitrate} kbps` : '';
  tip.innerHTML = `
    <div class="globe-tip__name">${escapeHtml(station.name)}</div>
    <div class="globe-tip__meta">${escapeHtml(station.country)}${bitrate}</div>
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
    if (onStationClickCallback) {
      onStationClickCallback(station);
    }
  });

  if (station.stationuuid === activeStationUuid) {
    marker.classList.add('is-playing');
  }

  markerElements.set(station.stationuuid, marker);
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
