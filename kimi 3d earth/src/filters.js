let onChangeCallback = null;
let onCountryFocusCallback = null;

let query = '';
let country = '';
let tag = '';
let continent = '';
let stationsCache = [];

const CONTINENT_KEYS = ['cont-na', 'cont-sa', 'cont-eu', 'cont-af', 'cont-as', 'cont-oc'];

export function initFilters(stations, onChange, onCountryFocus) {
  stationsCache = stations;
  onChangeCallback = onChange;
  onCountryFocusCallback = onCountryFocus || null;

  const searchInput = document.getElementById('filter-search');
  const countrySelect = document.getElementById('filter-country');
  const continentRow = document.getElementById('chip-row-continents');
  const tagRow = document.getElementById('chip-row-tags');

  if (searchInput) {
    searchInput.addEventListener('input', (event) => {
      query = event.target.value || '';
      emitChange();
    });
  }

  if (countrySelect) {
    countrySelect.addEventListener('change', (event) => {
      country = event.target.value || '';
      if (onCountryFocusCallback) {
        onCountryFocusCallback(country || null);
      }
      emitChange();
    });
  }

  if (continentRow) {
    continentRow.addEventListener('click', (event) => {
      const chip = event.target.closest('.chip--continent');
      if (!chip || chip.classList.contains('is-zero')) return;
      const value = chip.dataset.continent || '';
      continent = continent === value ? '' : value;
      emitChange();
    });
  }

  if (tagRow) {
    tagRow.addEventListener('click', (event) => {
      const chip = event.target.closest('.chip--tag');
      if (!chip) return;
      const value = chip.dataset.tag || '';
      tag = tag === value ? '' : value;
      emitChange();
    });
  }

  renderDynamicOptions();
}

export function getActiveFilters() {
  return {
    query,
    countries: country ? [country] : [],
    tags: tag ? [tag] : [],
    bitrates: [],
    continent
  };
}

export function updateFilterOptions(stations) {
  stationsCache = stations;
  renderDynamicOptions();
}

export function resetFilters() {
  query = '';
  country = '';
  tag = '';
  continent = '';

  const searchInput = document.getElementById('filter-search');
  const countrySelect = document.getElementById('filter-country');

  if (searchInput) searchInput.value = '';
  if (countrySelect) countrySelect.value = '';

  renderDynamicOptions();
  emitChange();
}

function emitChange() {
  renderDynamicOptions();
  if (onChangeCallback) {
    onChangeCallback(getActiveFilters());
  }
}

function renderDynamicOptions() {
  renderCountryOptions();
  renderTagOptions();
  renderContinentOptions();
}

function renderCountryOptions() {
  const select = document.getElementById('filter-country');
  if (!select) return;

  const matches = filterForDimension('country');
  const counts = new Map();

  for (const station of matches) {
    const key = (station.country || '').trim();
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  const options = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  select.innerHTML = '<option value="">All countries</option>' + options
    .map(([name, count]) => `<option value="${escapeHtml(name)}">${escapeHtml(name)} (${count})</option>`)
    .join('');

  if (country && counts.has(country)) {
    select.value = country;
  } else {
    country = '';
    select.value = '';
  }
}

function renderTagOptions() {
  const row = document.getElementById('chip-row-tags');
  if (!row) return;

  const matches = filterForDimension('tag');
  const counts = new Map();

  for (const station of matches) {
    const tags = station.tags
      ? station.tags.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean)
      : [];
    const seen = new Set();

    for (const item of tags) {
      if (seen.has(item)) continue;
      seen.add(item);
      counts.set(item, (counts.get(item) || 0) + 1);
    }
  }

  const tags = Array.from(counts.entries())
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 18);

  row.innerHTML = `<button class="chip chip--tag chip--all ${tag ? '' : 'is-active'}" data-tag="">All</button>` +
    tags.map(([name, count]) => (
      `<button class="chip chip--tag ${tag === name ? 'is-active' : ''}" data-tag="${escapeHtml(name)}">` +
      `${escapeHtml(name)}<span class="chip__count">${count}</span></button>`
    )).join('');

  if (tag && !counts.has(tag)) {
    tag = '';
  }
}

function renderContinentOptions() {
  const row = document.getElementById('chip-row-continents');
  if (!row) return;

  const matches = filterForDimension('continent');
  const counts = Object.fromEntries(CONTINENT_KEYS.map((key) => [key, 0]));

  for (const station of matches) {
    const lat = parseFloat(station.geo_lat);
    const lng = parseFloat(station.geo_long);
    if (Number.isNaN(lat) || Number.isNaN(lng)) continue;
    counts[getContinentKey(lat, lng)] += 1;
  }

  row.querySelectorAll('.chip--continent').forEach((chip) => {
    const value = chip.dataset.continent || '';
    if (!value) {
      chip.classList.toggle('is-active', !continent);
      chip.classList.remove('is-zero');
      return;
    }

    chip.classList.toggle('is-active', continent === value);
    chip.classList.toggle('is-zero', counts[value] === 0);
  });

  if (continent && !counts[continent]) {
    continent = '';
  }
}

function filterForDimension(ignoredDimension) {
  const term = query.toLowerCase().trim();

  return stationsCache.filter((station) => {
    if (ignoredDimension !== 'continent' && continent) {
      const lat = parseFloat(station.geo_lat);
      const lng = parseFloat(station.geo_long);
      if (Number.isNaN(lat) || Number.isNaN(lng) || getContinentKey(lat, lng) !== continent) {
        return false;
      }
    }

    if (ignoredDimension !== 'country' && country) {
      if ((station.country || '').trim() !== country) {
        return false;
      }
    }

    if (ignoredDimension !== 'tag' && tag) {
      const tags = station.tags
        ? station.tags.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean)
        : [];
      if (!tags.includes(tag)) {
        return false;
      }
    }

    if (term) {
      const nameMatch = station.name && station.name.toLowerCase().includes(term);
      const countryMatch = station.country && station.country.toLowerCase().includes(term);
      const tagMatch = station.tags && station.tags.toLowerCase().includes(term);
      if (!nameMatch && !countryMatch && !tagMatch) {
        return false;
      }
    }

    return true;
  });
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
  return String(value || '').replace(/[<>&"]/g, (char) => ({
    '<': '&lt;',
    '>': '&gt;',
    '&': '&amp;',
    '"': '&quot;'
  }[char]));
}
