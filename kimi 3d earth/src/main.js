import { fetchStations, filterStations } from './api.js';
import {
  getFavorites,
  toggleFavorite,
  isFavorite,
  getLastPlayed,
  setLastPlayed
} from './storage.js';
import {
  initPlayer,
  playStation,
  togglePlay,
  setVolume,
  getCurrentStation,
  isPlayingNow,
  playNext,
  playPrev,
  pause
} from './player.js';
import { showToast } from './toast.js';
import { initMap, updateMapMarkers, highlightMapMarker, focusCountry } from './map.js';
import { initSearch, openSearch, closeSearch, updateSearchStations } from './search.js';
import { initFilters, getActiveFilters, updateFilterOptions, resetFilters } from './filters.js';

let allStations = [];
let currentStations = [];
let favoritesOnly = false;
let activeStationUuid = null;
let sleepTimerId = null;

const gridEl = document.getElementById('station-grid');
const emptyStateEl = document.getElementById('empty-state');
const gridTitleEl = document.getElementById('grid-title');
const gridCountEl = document.getElementById('grid-count');
const playerStationEl = document.getElementById('player-station');
const playerMetaEl = document.getElementById('player-meta');
const playerFlagEl = document.getElementById('player-flag');
const btnPlay = document.getElementById('btn-play');
const btnPrev = document.getElementById('btn-prev');
const btnNext = document.getElementById('btn-next');
const btnFavorite = document.getElementById('btn-favorite');
const btnSleep = document.getElementById('btn-sleep');
const sleepMenu = document.getElementById('sleep-menu');
const volumeSlider = document.getElementById('volume');
const searchModal = document.getElementById('search-modal');
const favoritesToggle = document.getElementById('favorites-toggle');
const favoritesCountEl = document.getElementById('header-fav-count');
const clearFiltersBtn = document.getElementById('clear-filters');
const onAirBadgeEl = document.getElementById('on-air-badge');
const onAirNameEl = document.getElementById('on-air-name');

function countryCodeToFlag(code) {
  if (!code || code.length !== 2) return '';
  const cc = code.toUpperCase();
  return String.fromCodePoint(0x1F1E6 + cc.charCodeAt(0) - 65)
    + String.fromCodePoint(0x1F1E6 + cc.charCodeAt(1) - 65);
}

function renderGrid(stations) {
  if (!gridEl) return;

  gridEl.innerHTML = '';

  if (stations.length === 0) {
    gridEl.style.display = 'none';
    if (emptyStateEl) emptyStateEl.style.display = 'flex';
    if (gridCountEl) gridCountEl.textContent = '0 stations';
    return;
  }

  gridEl.style.display = 'grid';
  if (emptyStateEl) emptyStateEl.style.display = 'none';
  if (gridCountEl) {
    gridCountEl.textContent = `${stations.length} station${stations.length === 1 ? '' : 's'}`;
  }

  for (const station of stations) {
    const card = document.createElement('div');
    card.className = 'station-card';
    card.dataset.uuid = station.stationuuid;

    if (station.stationuuid === activeStationUuid) {
      card.classList.add('station-card--active');
    }

    const tags = station.tags
      ? station.tags.split(',').map((item) => item.trim()).filter(Boolean).slice(0, 3)
      : [];

    card.innerHTML = `
      <span class="station-card__flag">${countryCodeToFlag(station.countrycode)}</span>
      <span class="station-card__name">${escapeHtml(station.name)}</span>
      <div class="station-card__tags">
        ${tags.map((item) => `<span class="tag-pill">${escapeHtml(item)}</span>`).join('')}
      </div>
      <button class="station-card__play" title="Play">▶</button>
    `;

    card.addEventListener('click', () => {
      onStationClick(station);
    });

    gridEl.appendChild(card);
  }
}

function highlightCard(uuid) {
  activeStationUuid = uuid;
  if (!gridEl) return;

  gridEl.querySelectorAll('.station-card').forEach((card) => {
    card.classList.toggle('station-card--active', card.dataset.uuid === uuid);
  });
}

function updatePlayerBar(station) {
  if (!station) return;

  if (playerStationEl) {
    playerStationEl.textContent = station.name || 'Unknown Station';
  }

  if (playerMetaEl) {
    const meta = [];
    if (station.country) meta.push(station.country);
    if (station.bitrate) meta.push(`${station.bitrate} kbps`);
    if (station.codec && station.codec !== 'UNKNOWN') meta.push(station.codec);
    playerMetaEl.textContent = meta.join(' · ');
  }

  if (playerFlagEl) {
    playerFlagEl.textContent = countryCodeToFlag(station.countrycode);
  }

  updateFavoriteBtnState();
  updateOnAirBadge(station);
}

function updatePlayBtnState() {
  if (!btnPlay) return;
  const playing = isPlayingNow();
  btnPlay.innerHTML = playing ? '❚❚' : '▶';
  btnPlay.classList.toggle('is-playing', playing);
  updateOnAirBadge(getCurrentStation());
}

function updateFavoriteBtnState() {
  if (!btnFavorite) return;
  const station = getCurrentStation();
  btnFavorite.classList.toggle('player-btn--active', !!station && isFavorite(station.stationuuid));
}

function updateFavoritesCount() {
  if (favoritesCountEl) {
    favoritesCountEl.textContent = String(getFavorites().size);
  }
}

function updateOnAirBadge(station) {
  if (!onAirBadgeEl || !onAirNameEl) return;
  if (station && isPlayingNow()) {
    onAirNameEl.textContent = station.name || '';
    onAirBadgeEl.hidden = false;
  } else {
    onAirBadgeEl.hidden = true;
  }
}

function onStationClick(station) {
  if (!station) return;

  playStation(station);
  setLastPlayed(station);
  updatePlayerBar(station);
  updatePlayBtnState();
  highlightCard(station.stationuuid);
  highlightMapMarker(station.stationuuid);
}

function onFiltersChange() {
  const filters = getActiveFilters();
  filters.favoritesOnly = favoritesOnly;
  filters.favoriteUuids = getFavorites();

  currentStations = filterStations(allStations, filters);
  renderGrid(currentStations);
  updateMapMarkers(currentStations);
  updateSearchStations(currentStations);
  updateFilterOptions(currentStations);

  if (gridTitleEl) {
    if (favoritesOnly) {
      gridTitleEl.textContent = 'Favorites';
    } else if (filters.query || filters.countries.length || filters.tags.length || filters.continent) {
      gridTitleEl.textContent = 'Filtered Stations';
    } else {
      gridTitleEl.textContent = 'All Stations';
    }
  }
}

function showLoadingState() {
  if (!gridEl) return;
  gridEl.style.display = 'none';
  if (emptyStateEl) {
    emptyStateEl.style.display = 'flex';
    emptyStateEl.innerHTML = `
      <div class="loading-spinner"></div>
      <p>Loading stations…</p>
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
      <p>Failed to load stations.</p>
      <button class="retry-btn" id="retry-load">Retry</button>
    `;
  }
  const retryBtn = document.getElementById('retry-load');
  if (retryBtn) {
    retryBtn.addEventListener('click', () => {
      loadStations();
    }, { once: true });
  }
  if (gridCountEl) gridCountEl.textContent = '';
}

async function loadStations() {
  showLoadingState();

  try {
    const stations = await fetchStations();
    allStations = stations;
    currentStations = stations;

    renderGrid(stations);
    await initMap('map', stations, onStationClick);
    initSearch(stations, onStationClick);
    initFilters(stations, onFiltersChange, focusCountry);
    updateFilterOptions(stations);

    const lastPlayed = getLastPlayed();
    if (lastPlayed) {
      updatePlayerBar(lastPlayed);
      highlightCard(lastPlayed.stationuuid);
    }

    updateFavoritesCount();
    showToast(`${stations.length} stations loaded`);
  } catch (error) {
    console.error('Failed to load stations:', error);
    showToast('Failed to load stations', 'error');
    showErrorState();
  }
}

function setupPlayerEvents() {
  if (btnPlay) {
    btnPlay.addEventListener('click', () => {
      togglePlay();
      updatePlayBtnState();
    });
  }

  if (btnPrev) {
    btnPrev.addEventListener('click', () => {
      playPrev(currentStations);
      syncCurrentPlayerState();
    });
  }

  if (btnNext) {
    btnNext.addEventListener('click', () => {
      playNext(currentStations);
      syncCurrentPlayerState();
    });
  }

  if (volumeSlider) {
    volumeSlider.addEventListener('input', (event) => {
      setVolume(event.target.value);
    });
    setVolume(volumeSlider.value);
  }

  if (btnFavorite) {
    btnFavorite.addEventListener('click', () => {
      const station = getCurrentStation();
      if (!station) return;

      const favorited = toggleFavorite(station.stationuuid);
      updateFavoriteBtnState();
      updateFavoritesCount();
      showToast(favorited ? 'Added to favorites' : 'Removed from favorites');

      if (favoritesOnly) {
        onFiltersChange();
      }
    });
  }

  if (btnSleep && sleepMenu) {
    btnSleep.addEventListener('click', (event) => {
      event.stopPropagation();
      sleepMenu.classList.toggle('sleep-menu--open');
    });

    document.addEventListener('click', (event) => {
      if (!event.target.closest('.sleep-dropdown')) {
        sleepMenu.classList.remove('sleep-menu--open');
      }
    });

    sleepMenu.querySelectorAll('button[data-min]').forEach((button) => {
      button.addEventListener('click', () => {
        const minutes = parseInt(button.dataset.min, 10);

        if (sleepTimerId) {
          clearTimeout(sleepTimerId);
          sleepTimerId = null;
        }

        if (minutes > 0) {
          sleepTimerId = setTimeout(() => {
            pause();
            updatePlayBtnState();
            showToast('Sleep timer — paused');
            sleepTimerId = null;
          }, minutes * 60000);
          showToast(`Sleep timer set for ${minutes} min`);
        } else {
          showToast('Sleep timer off');
        }

        sleepMenu.classList.remove('sleep-menu--open');
      });
    });
  }
}

function setupHeaderEvents() {
  if (favoritesToggle) {
    favoritesToggle.addEventListener('click', () => {
      favoritesOnly = !favoritesOnly;
      favoritesToggle.classList.toggle('is-active', favoritesOnly);
      onFiltersChange();
    });
  }

  if (clearFiltersBtn) {
    clearFiltersBtn.addEventListener('click', () => {
      favoritesOnly = false;
      if (favoritesToggle) favoritesToggle.classList.remove('is-active');
      resetFilters();
      onFiltersChange();
    });
  }
}

function setupKeyboard() {
  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openSearch();
      return;
    }

    if (event.key === 'Escape') {
      closeSearch();
    }
  });
}

function setupAudioErrorHandling() {
  initPlayer(
    () => {
      showToast('Station unavailable', 'error');
      updatePlayBtnState();
      setTimeout(() => {
        playNext(currentStations);
        syncCurrentPlayerState();
      }, 1500);
    },
    () => {
      updatePlayBtnState();
    }
  );
}

function setupSearchModal() {
  if (!searchModal) return;
  const backdrop = searchModal.querySelector('.search-backdrop');
  if (backdrop) {
    backdrop.addEventListener('click', () => {
      closeSearch();
    });
  }
}

function syncCurrentPlayerState() {
  const station = getCurrentStation();
  if (!station) return;

  setLastPlayed(station);
  updatePlayerBar(station);
  updatePlayBtnState();
  highlightCard(station.stationuuid);
  highlightMapMarker(station.stationuuid);
}

function escapeHtml(value) {
  const div = document.createElement('div');
  div.textContent = value || '';
  return div.innerHTML;
}

function initApp() {
  updateFavoritesCount();
  setupPlayerEvents();
  setupHeaderEvents();
  setupKeyboard();
  setupAudioErrorHandling();
  setupSearchModal();
  loadStations();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
