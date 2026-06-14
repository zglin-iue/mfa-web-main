import {
  fetchData,
  filterCountries,
  getCountryByCode,
  formatEmission,
} from './data.js';
import { initMap, updateMapMarkers, highlightMapMarker } from './map.js';

let allCountries = [];
let currentCountries = [];
let activeCountryCode = null;
let favorites = new Set();
let showFavoritesOnly = false;
let activeContinent = '';

const gridEl = document.getElementById('station-grid');
const emptyStateEl = document.getElementById('empty-state');
const gridTitleEl = document.getElementById('grid-title');
const gridCountEl = document.getElementById('grid-count');
const searchInput = document.getElementById('filter-search');
const countrySelect = document.getElementById('filter-country');
const clearFiltersBtn = document.getElementById('clear-filters');
const dataPanelEl = document.getElementById('data-panel');
const dataPanelTitleEl = document.getElementById('data-panel-title');
const dataTableBodyEl = document.getElementById('data-table-body');
const chipRowContinents = document.getElementById('chip-row-continents');
const favoritesToggle = document.getElementById('favorites-toggle');
const headerFavCount = document.getElementById('header-fav-count');
const playerFlag = document.getElementById('player-flag');
const playerStation = document.getElementById('player-station');
const playerMeta = document.getElementById('player-meta');
const btnFavorite = document.getElementById('btn-favorite');

const ISO3_TO_FLAG = {
  ABW: '🇦🇼', AIA: '🇦🇮', ASM: '🇦🇸', ATF: '🇹🇫', BES: '🇧🇶', BMU: '🇧🇲',
  CHN: '🇨🇳', COK: '🇨🇰', CUW: '🇨🇼', CYM: '🇰🇾', EUA: '🌍', FRO: '🇫🇴',
  GIB: '🇬🇮', GRL: '🇬🇱', GUM: '🇬🇺', IND: '🇮🇳', JPN: '🇯🇵', MEA: '🌍',
  MSR: '🇲🇸', MYT: '🇾🇹', NCL: '🇳🇨', NFK: '🇳🇫', PYF: '🇵🇫', ROA: '🌍',
  ROW: '🌐', SHN: '🇸🇭', SPM: '🇵🇲', SXM: '🇸🇽', TCA: '🇹🇨', TKL: '🇹🇰',
  UMI: '🇺🇲', USA: '🇺🇸', VGB: '🇻🇬',
};

function getFlag(code) {
  return ISO3_TO_FLAG[code] || '🏳️';
}

function loadFavorites() {
  try {
    const raw = localStorage.getItem('mfa-fav-countries');
    if (raw) {
      const arr = JSON.parse(raw);
      favorites = new Set(arr);
    }
  } catch {
    favorites = new Set();
  }
  updateFavCount();
}

function saveFavorites() {
  localStorage.setItem('mfa-fav-countries', JSON.stringify(Array.from(favorites)));
  updateFavCount();
}

function updateFavCount() {
  if (headerFavCount) {
    headerFavCount.textContent = String(favorites.size);
  }
}

function toggleFavorite(code) {
  if (favorites.has(code)) {
    favorites.delete(code);
  } else {
    favorites.add(code);
  }
  saveFavorites();
  updatePlayerFavoriteBtn();
  if (showFavoritesOnly) {
    onFiltersChange();
  }
}

function isFavorite(code) {
  return favorites.has(code);
}

function renderGrid(countries) {
  if (!gridEl) return;

  gridEl.innerHTML = '';

  if (countries.length === 0) {
    gridEl.style.display = 'none';
    if (emptyStateEl) emptyStateEl.style.display = 'flex';
    if (gridCountEl) gridCountEl.textContent = '0 stations';
    return;
  }

  gridEl.style.display = 'grid';
  if (emptyStateEl) emptyStateEl.style.display = 'none';
  if (gridCountEl) {
    gridCountEl.textContent = `${countries.length} station${countries.length === 1 ? '' : 's'}`;
  }

  for (const country of countries) {
    const card = document.createElement('div');
    card.className = 'station-card';
    card.dataset.code = country.code;

    if (country.code === activeCountryCode) {
      card.classList.add('station-card--active');
    }

    card.innerHTML = `
      <span class="station-card__flag">${getFlag(country.code)}</span>
      <span class="station-card__name">${escapeHtml(country.nameZh || country.name)}</span>
      <button class="station-card__play" title="View">→</button>
    `;

    card.addEventListener('click', () => {
      onCountryClick(country);
    });

    gridEl.appendChild(card);
  }
}

function highlightCard(code) {
  activeCountryCode = code;
  if (!gridEl) return;

  gridEl.querySelectorAll('.station-card').forEach((card) => {
    card.classList.toggle('station-card--active', card.dataset.code === code);
  });
}

function onCountryClick(country) {
  if (!country) return;

  highlightCard(country.code);
  highlightMapMarker(country.code);
  updateDataPanel(country);
  updatePlayerBar(country);
}

function updateDataPanel(country) {
  if (!dataPanelEl || !dataPanelTitleEl || !dataTableBodyEl) return;

  dataPanelEl.style.display = 'flex';
  dataPanelTitleEl.textContent = `${getFlag(country.code)} ${country.nameZh || country.name} | 碳排放`;

  dataTableBodyEl.innerHTML = '';

  for (const yearData of country.years) {
    const row = document.createElement('tr');
    row.innerHTML = `
      <td>${yearData.year}</td>
      <td class="num-cell">${formatEmission(yearData.production)}</td>
      <td class="num-cell">${formatEmission(yearData.consumption)}</td>
      <td class="num-cell">${formatEmission(yearData.exports)}</td>
      <td class="num-cell">${formatEmission(yearData.imports)}</td>
    `;
    dataTableBodyEl.appendChild(row);
  }
}

function updatePlayerBar(country) {
  if (!playerFlag || !playerStation || !playerMeta) return;

  playerFlag.textContent = getFlag(country.code);
  playerStation.textContent = country.nameZh || country.name;

  const latest = country.years[country.years.length - 1];
  if (latest) {
    playerMeta.textContent = `${latest.year} 生产端 ${formatEmission(latest.production)} / 消费端 ${formatEmission(latest.consumption)} / 出口端 ${formatEmission(latest.exports)} / 进口端 ${formatEmission(latest.imports)}`;
  } else {
    playerMeta.textContent = '';
  }

  updatePlayerFavoriteBtn();
}

function updatePlayerFavoriteBtn() {
  if (!btnFavorite || !activeCountryCode) return;
  btnFavorite.classList.toggle('player-btn--active', isFavorite(activeCountryCode));
}

function onFiltersChange() {
  const query = searchInput ? searchInput.value.trim() : '';
  const codeFilter = countrySelect ? countrySelect.value : '';

  let base = filterCountries(query, codeFilter, activeContinent);

  if (showFavoritesOnly) {
    base = base.filter((c) => isFavorite(c.code));
  }

  currentCountries = base;
  renderGrid(currentCountries);
  updateMapMarkers(currentCountries);

  if (gridTitleEl) {
    if (showFavoritesOnly) {
      gridTitleEl.textContent = 'Favorites';
    } else if (query || codeFilter || activeContinent) {
      gridTitleEl.textContent = 'Results';
    } else {
      gridTitleEl.textContent = 'All Stations';
    }
  }
}

function populateCountrySelect() {
  if (!countrySelect) return;
  countrySelect.innerHTML = '<option value="">All countries</option>';

  for (const country of allCountries) {
    const option = document.createElement('option');
    option.value = country.code;
    option.textContent = `${country.nameZh || country.name} (${country.code})`;
    countrySelect.appendChild(option);
  }
}

function setupContinentChips() {
  if (!chipRowContinents) return;
  chipRowContinents.querySelectorAll('.chip--continent').forEach((btn) => {
    btn.addEventListener('click', () => {
      chipRowContinents.querySelectorAll('.chip--continent').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      activeContinent = btn.dataset.continent || '';
      onFiltersChange();
    });
  });
}

function setupFavorites() {
  if (favoritesToggle) {
    favoritesToggle.addEventListener('click', () => {
      showFavoritesOnly = !showFavoritesOnly;
      favoritesToggle.classList.toggle('is-active', showFavoritesOnly);
      onFiltersChange();
    });
  }

  if (btnFavorite) {
    btnFavorite.addEventListener('click', () => {
      if (activeCountryCode) {
        toggleFavorite(activeCountryCode);
      }
    });
  }
}

function showLoadingState() {
  if (!gridEl) return;
  gridEl.style.display = 'none';
  if (emptyStateEl) {
    emptyStateEl.style.display = 'flex';
    emptyStateEl.innerHTML = `
      <div class="loading-spinner"></div>
      <p>加载数据中…</p>
    `;
  }
  if (gridCountEl) gridCountEl.textContent = '';
}

function showErrorState() {
  if (!gridEl) return;
  gridEl.style.display = 'none';
  if (emptyStateEl) {
    emptyStateEl.style.display = 'flex';
    emptyStateEl.innerHTML = `
      <p>数据加载失败。</p>
      <button class="retry-btn" id="retry-load">重试</button>
    `;
  }
  const retryBtn = document.getElementById('retry-load');
  if (retryBtn) {
    retryBtn.addEventListener('click', () => {
      loadData();
    }, { once: true });
  }
  if (gridCountEl) gridCountEl.textContent = '';
}

async function loadData() {
  showLoadingState();

  try {
    const result = await fetchData();
    allCountries = result.countries;
    currentCountries = allCountries;

    populateCountrySelect();
    renderGrid(allCountries);
    await initMap('map', allCountries, onCountryClick);

    if (allCountries.length > 0) {
      const first = allCountries[0];
      onCountryClick(first);
    }
  } catch (error) {
    console.error('Failed to load data:', error);
    showErrorState();
  }
}

function setupEvents() {
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      onFiltersChange();
    });
  }

  if (countrySelect) {
    countrySelect.addEventListener('change', () => {
      onFiltersChange();
      const code = countrySelect.value;
      if (code) {
        const country = getCountryByCode(code);
        if (country) onCountryClick(country);
      }
    });
  }

  if (clearFiltersBtn) {
    clearFiltersBtn.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      if (countrySelect) countrySelect.value = '';
      activeContinent = '';
      if (chipRowContinents) {
        chipRowContinents.querySelectorAll('.chip--continent').forEach((b) => b.classList.remove('is-active'));
        const allBtn = chipRowContinents.querySelector('.chip--all');
        if (allBtn) allBtn.classList.add('is-active');
      }
      onFiltersChange();
    });
  }

  setupContinentChips();
  setupFavorites();
}

function escapeHtml(value) {
  const div = document.createElement('div');
  div.textContent = value || '';
  return div.innerHTML;
}

function initApp() {
  loadFavorites();
  setupEvents();
  loadData();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
