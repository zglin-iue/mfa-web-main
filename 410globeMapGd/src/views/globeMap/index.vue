<template>
  <div ref="screenRoot" class="large-screen">
    <!-- 地球 -->
    <globeScene ref="globeScene"></globeScene>
    <!-- 地图 -->
    <mapScene ref="mapScene"></mapScene>
    <!-- 云层 -->
    <div class="clouds-wrap">
      <div class="clouds-item" v-for="item in 30" :key="item"></div>
    </div>
    <aside ref="dataPanel" class="data-panel">
      <div class="data-panel__header">
        <h1>{{ countryCount }} 个国家/地区</h1>
      </div>
      <label class="search-box">
        <span class="search-box__icon"></span>
        <input v-model="searchTerm" type="search" placeholder="搜索国家" />
      </label>
      <div class="region-tabs">
        <button
          v-for="item in regionFilters"
          :key="item.id"
          type="button"
          :class="{ active: region === item.id }"
          @click="region = item.id"
        >
          <span v-if="item.id !== 'all'" class="region-dot" :style="{ background: item.color }"></span>
          {{ item.label }}
        </button>
      </div>
      <div class="country-grid">
        <button
          v-for="country in visibleCountries"
          :key="country.iso3"
          type="button"
          class="country-card"
          :title="country.name"
          :class="{ active: selectedIso === country.iso3 }"
          v-memo="[selectedIso === country.iso3, country.iso3, country.name]"
          @click="selectCountry(country.iso3)"
        >
          <span>
            <span class="country-card__flag">{{ flagEmoji(country.iso2) }}</span>
            <span class="country-card__name">{{ country.name }}</span>
          </span>
          <span class="country-card__arrow">→</span>
        </button>
      </div>
      <div class="metric-bar">
        <div class="selected-country" :title="selectedCountry?.name">
          <span class="selected-country__flag">{{ selectedCountry ? flagEmoji(selectedCountry.iso2) : "🌐" }}</span>
          <span class="selected-country__name">{{ selectedCountry?.name || "中国" }}</span>
        </div>
        <div class="metric-switch">
          <button type="button" :class="{ active: activeMetric === 'carbon' }" @click="activeMetric = 'carbon'">碳排放</button>
          <button type="button" :class="{ active: activeMetric === 'export' }" @click="activeMetric = 'export'">出口量</button>
        </div>
      </div>
      <div class="data-table-wrap">
        <table>
          <thead>
            <tr>
              <th>
                <button type="button" class="sort-button" :class="{ active: sortField === 'year' }" @click="toggleSort('year')">
                  <span>年份</span>
                  <span class="sort-indicator">{{ sortIndicator("year") }}</span>
                </button>
              </th>
              <th v-if="activeMetric === 'carbon'">
                <button type="button" class="sort-button" :class="{ active: sortField === 'production' }" @click="toggleSort('production')">
                  <span>生产端</span>
                  <span class="sort-indicator">{{ sortIndicator("production") }}</span>
                </button>
              </th>
              <th v-if="activeMetric === 'carbon'">
                <button type="button" class="sort-button" :class="{ active: sortField === 'consumption' }" @click="toggleSort('consumption')">
                  <span>消费端</span>
                  <span class="sort-indicator">{{ sortIndicator("consumption") }}</span>
                </button>
              </th>
              <th>
                <button type="button" class="sort-button" :class="{ active: sortField === 'export' }" @click="toggleSort('export')">
                  <span>出口端</span>
                  <span class="sort-indicator">{{ sortIndicator("export") }}</span>
                </button>
              </th>
              <th>
                <button type="button" class="sort-button" :class="{ active: sortField === 'import' }" @click="toggleSort('import')">
                  <span>进口端</span>
                  <span class="sort-indicator">{{ sortIndicator("import") }}</span>
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in panelRows" :key="row.year">
              <td>{{ row.year }}</td>
              <td v-if="activeMetric === 'carbon'">{{ formatMass(row.production, true) }}</td>
              <td v-if="activeMetric === 'carbon'">{{ formatMass(row.consumption, true) }}</td>
              <td>{{ formatMass(activeMetric === 'carbon' ? row.exportCarbon : row.exportWeight, activeMetric === 'carbon') }}</td>
              <td>{{ formatMass(activeMetric === 'carbon' ? row.importCarbon : row.importWeight, activeMetric === 'carbon') }}</td>
            </tr>
            <tr v-if="panelRows.length === 0">
              <td :colspan="activeMetric === 'carbon' ? 5 : 3" class="empty-cell">数据加载中...</td>
            </tr>
          </tbody>
        </table>
      </div>
    </aside>
    <!-- 切换按钮 -->
    <div class="btn-group main-btn-group" :class="{ disabled: disabedClick }">
      <div class="btn" :class="{ active: sceneName === 'globe' && !disabedClick }" @click="backGlobe">
        <span class="main-btn-flag" aria-hidden="true">🇨🇳</span>
        <span>中国</span>
      </div>
      <div class="btn" :class="{ active: sceneName === 'map' && !disabedClick }" @click="toMap">
        <span class="main-btn-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M12 21s7-4.5 7-11a7 7 0 1 0-14 0c0 6.5 7 11 7 11Z"></path>
            <circle cx="12" cy="10" r="2.4"></circle>
          </svg>
        </span>
        <span>广东</span>
      </div>
    </div>
    <!-- loading动画 -->
    <div class="loading">
      <div class="loading-text">
        <span style="--index: 1">L</span>
        <span style="--index: 2">O</span>
        <span style="--index: 3">A</span>
        <span style="--index: 4">D</span>
        <span style="--index: 5">I</span>
        <span style="--index: 6">N</span>
        <span style="--index: 7">G</span>
      </div>
      <div class="loading-progress">
        <span class="value">{{ this.progress }}</span>
        <span class="unit">%</span>
      </div>
    </div>
  </div>
</template>
<script>
import globeScene from "./globe.vue"
import mapScene from "./map.vue"
import { Clouds } from "./clouds.js"
import { Assets } from "./assets.js"
import { sleep } from "@/utils"
import emitter from "@/utils/emitter"
import gsap from "gsap"
import { ISO3_TO_ISO2, ISO3_TO_LABEL, ISO3_TO_REGION } from "./country-meta.js"
export default {
  components: {
    globeScene,
    mapScene,
  },
  data() {
    this.clouds = null
    this.assets = null
    this.panelResizeObserver = null
    return {
      sceneName: "globe",
      disabedClick: false,
      progress: 0,
      summaryPayload: null,
      emissionsPayload: null,
      emissionsIndex: null,
      selectedIso: "CHN",
      searchTerm: "",
      region: "all",
      activeMetric: "carbon",
      sortField: "year",
      sortDirection: "desc",
      regionFilters: [
        { id: "all", label: "全部", color: "#21e6c7" },
        { id: "North America", label: "北美洲", color: "#ff8a12" },
        { id: "South America", label: "南美洲", color: "#ff3d4d" },
        { id: "Europe", label: "欧洲", color: "#20bdf2" },
        { id: "Africa", label: "非洲", color: "#17c98c" },
        { id: "Asia", label: "亚洲", color: "#ffc414" },
        { id: "Oceania", label: "大洋洲", color: "#8557ff" },
      ],
    }
  },
  computed: {
    countryCount() {
      return this.summaryPayload?.countryCount || this.countries.length || 222
    },
    countries() {
      let summaries = this.summaryPayload?.countries || {}
      let preferred = ["CHN", "USA", "JPN", "GBR", "RUS", "CAN", "BRA", "NZL", "DEU", "MEX", "ESP", "TUR", "AUS", "ARE"]
      return Object.keys(summaries)
        .map((iso3) => ({
          iso3,
          iso2: this.iso3ToIso2(iso3),
          name: this.countryName(iso3),
          region: this.countryRegion(iso3),
          summary: summaries[iso3],
        }))
        .sort((a, b) => {
          let ap = preferred.indexOf(a.iso3)
          let bp = preferred.indexOf(b.iso3)
          if (ap !== -1 || bp !== -1) return (ap === -1 ? 999 : ap) - (bp === -1 ? 999 : bp)
          return (b.summary.exportWeight + b.summary.importWeight) - (a.summary.exportWeight + a.summary.importWeight)
        })
    },
    visibleCountries() {
      let term = this.searchTerm.trim().toLowerCase()
      return this.countries.filter((country) => {
        let searchMatch = !term || country.iso3.toLowerCase().includes(term) || country.name.toLowerCase().includes(term)
        let regionMatch = this.region === "all" || country.region === this.region
        return searchMatch && regionMatch
      })
    },
    selectedCountry() {
      return this.countries.find((country) => country.iso3 === this.selectedIso) || this.countries[0]
    },
    panelRows() {
      if (!this.selectedCountry || !this.emissionsPayload || !this.emissionsIndex) return []
      let iso3 = this.selectedCountry.iso3
      let productionByYear = this.emissionsIndex.productionByCountry.get(iso3) || new Map()
      let tradeByYear = this.emissionsIndex.tradeByCountry.get(iso3) || new Map()
      let bilateralByYear = this.emissionsIndex.bilateralByCountry.get(iso3) || new Map()
      let years = new Set([
        ...Object.keys(this.selectedCountry.summary.yearly || {}).map(Number),
        ...Array.from(productionByYear.keys()).map(Number),
        ...Array.from(tradeByYear.keys()).map(Number),
        ...Array.from(bilateralByYear.keys()).map(Number),
      ])
      return Array.from(years)
        .filter(Boolean)
        .map((year) => {
          let prod = productionByYear.get(String(year))
          let trade = tradeByYear.get(String(year))
          let bilateral = bilateralByYear.get(String(year))
          let yearly = this.selectedCountry.summary.yearly?.[String(year)] || {}
          return {
            year,
            production: prod?.production_based_emissions_kgco2e || 0,
            consumption: prod?.consumption_based_emissions_kgco2e || 0,
            exportCarbon: trade?.embodied_exports_kgco2e || bilateral?.exportKg || 0,
            importCarbon: trade?.embodied_imports_kgco2e || bilateral?.importKg || 0,
            exportWeight: yearly.exportWeight || 0,
            importWeight: yearly.importWeight || 0,
          }
        })
        .sort((a, b) => this.compareRows(a, b))
    },
  },
  mounted() {
    this.clouds = new Clouds()
    this.loadPanelData()
    this.$nextTick(() => {
      this.syncSceneViewport()
      this.bindSceneViewportObserver()
    })
    this.initAssets(async () => {
      emitter.$emit("loadGlobe", this.assets)
      emitter.$emit("loadMap", this.assets)
      this.hideLoading()
    })
  },
  beforeUnmount() {
    this.unbindSceneViewportObserver()
    this.assets = null
    this.clouds = null
  },
  methods: {
    bindSceneViewportObserver() {
      if (!this.$refs.screenRoot || !this.$refs.dataPanel) return
      window.addEventListener("resize", this.syncSceneViewport)
      this.panelResizeObserver = new ResizeObserver(() => {
        this.syncSceneViewport()
      })
      this.panelResizeObserver.observe(this.$refs.dataPanel)
    },
    unbindSceneViewportObserver() {
      window.removeEventListener("resize", this.syncSceneViewport)
      this.panelResizeObserver?.disconnect()
      this.panelResizeObserver = null
    },
    syncSceneViewport() {
      let root = this.$refs.screenRoot
      let panel = this.$refs.dataPanel
      if (!root || !panel) return
      let rootRect = root.getBoundingClientRect()
      let panelRect = panel.getBoundingClientRect()
      let insetLeft = Math.max(0, Math.round(panelRect.right - rootRect.left + 12))
      let sceneWidth = Math.max(320, Math.round(rootRect.width - insetLeft))
      root.style.setProperty("--scene-inset-left", `${insetLeft}px`)
      root.style.setProperty("--scene-region-width", `${sceneWidth}px`)
    },
    async loadPanelData() {
      try {
        let [summary, emissions] = await Promise.all([
          fetch("/data/country-trade-summary.json").then((response) => response.json()),
          fetch("/data/al-carbon-emissions.json").then((response) => response.json()),
        ])
        this.summaryPayload = summary
        this.emissionsPayload = emissions
        this.emissionsIndex = this.buildEmissionIndex(emissions)
      } catch (error) {
        this.summaryPayload = { countryCount: 0, countries: {} }
        this.emissionsPayload = { table1_prod_cons_year: [], table2_trade_year: [], table6_bilateral_export_year: [] }
        this.emissionsIndex = this.buildEmissionIndex(this.emissionsPayload)
      }
    },
    selectCountry(iso3) {
      if (this.selectedIso === iso3) return
      this.selectedIso = iso3
    },
    toggleSort(field) {
      if (this.sortField === field) {
        this.sortDirection = this.sortDirection === "desc" ? "asc" : "desc"
        return
      }
      this.sortField = field
      this.sortDirection = "desc"
    },
    sortIndicator(field) {
      if (this.sortField !== field) return ""
      return this.sortDirection === "desc" ? "↓" : "↑"
    },
    compareRows(a, b) {
      let direction = this.sortDirection === "desc" ? -1 : 1
      let diff = this.getSortValue(a) - this.getSortValue(b)
      if (diff !== 0) return diff > 0 ? direction : -direction
      return b.year - a.year
    },
    getSortValue(row) {
      switch (this.sortField) {
        case "production":
          return row.production || 0
        case "consumption":
          return row.consumption || 0
        case "export":
          return this.activeMetric === "carbon" ? row.exportCarbon || 0 : row.exportWeight || 0
        case "import":
          return this.activeMetric === "carbon" ? row.importCarbon || 0 : row.importWeight || 0
        case "year":
        default:
          return row.year || 0
      }
    },
    buildEmissionIndex(emissions) {
      let productionByCountry = new Map()
      let tradeByCountry = new Map()
      let bilateralByCountry = new Map()

      for (let row of emissions.table1_prod_cons_year || []) {
        this.setCountryYearValue(productionByCountry, row.location_code, row.year, row)
      }

      for (let row of emissions.table2_trade_year || []) {
        this.setCountryYearValue(tradeByCountry, row.location_code, row.year, row)
      }

      for (let row of emissions.table6_bilateral_export_year || []) {
        let key = String(row.year)
        if (row.exporter_location_code) {
          let exportEntry = this.ensureCountryYearValue(bilateralByCountry, row.exporter_location_code, key)
          exportEntry.exportKg += row.embodied_exports_kgco2e || 0
        }
        if (row.importer_location_code) {
          let importEntry = this.ensureCountryYearValue(bilateralByCountry, row.importer_location_code, key)
          importEntry.importKg += row.embodied_exports_kgco2e || 0
        }
      }

      return { productionByCountry, tradeByCountry, bilateralByCountry }
    },
    setCountryYearValue(rootMap, countryCode, year, value) {
      if (!countryCode || !year) return
      if (!rootMap.has(countryCode)) rootMap.set(countryCode, new Map())
      rootMap.get(countryCode).set(String(year), value)
    },
    ensureCountryYearValue(rootMap, countryCode, yearKey) {
      if (!rootMap.has(countryCode)) rootMap.set(countryCode, new Map())
      let yearMap = rootMap.get(countryCode)
      if (!yearMap.has(yearKey)) {
        yearMap.set(yearKey, { exportKg: 0, importKg: 0 })
      }
      return yearMap.get(yearKey)
    },
    iso3ToIso2(iso3) {
      return ISO3_TO_ISO2[iso3] || iso3.slice(0, 2)
    },
    countryName(iso3) {
      return ISO3_TO_LABEL[iso3] || iso3
    },
    countryRegion(iso3) {
      return ISO3_TO_REGION[iso3] || "Asia"
    },
    flagEmoji(iso2) {
      if (!/^[A-Z]{2}$/.test(iso2)) return "🌐"
      return iso2
        .split("")
        .map((char) => String.fromCodePoint(127397 + char.charCodeAt(0)))
        .join("")
    },
    formatMass(value = 0, isKg = true) {
      let tonnes = Math.abs(value) / (isKg ? 1000 : 1)
      if (tonnes >= 1e8) return `${(tonnes / 1e8).toFixed(1)}亿吨`
      if (tonnes >= 1e4) return `${(tonnes / 1e4).toFixed(1)}万吨`
      return `${tonnes.toFixed(1)}吨`
    },
    initAssets(onLoadCallback) {
      this.assets = new Assets()
      // 资源加载进度
      let params = {
        progress: 0,
      }
      this.assets.instance.on("onProgress", (path, itemsLoaded, itemsTotal) => {
        let progress = Math.floor(itemsLoaded / itemsTotal) * 100

        gsap.to(params, {
          progress: progress,
          onUpdate: () => {
            this.progress = Math.floor(params.progress)
          },
        })
      })
      // 资源加载完成
      this.assets.instance.on("onLoad", () => {
        onLoadCallback && onLoadCallback()
      })
    },

    // 跳转到地图
    async toMap() {
      if (this.sceneName === "map" || this.disabedClick) return false
      this.disabedClick = true
      this.sceneName = "map"
      this.$refs["globeScene"].animateInOut()
      this.clouds.play()
      // 1.5s后，地图进场
      await sleep(1500)
      this.$refs["mapScene"].play()
      await sleep(4000)
      this.disabedClick = false
    },
    // 返回地球
    async backGlobe() {
      if (this.sceneName === "globe" || this.disabedClick) return false
      this.disabedClick = true
      this.sceneName = "globe"
      this.$refs["mapScene"].reverse()
      //云层倒退
      this.clouds.reverse()
      await sleep(2500)
      this.$refs["globeScene"].animateOutIn()
      await sleep(2000)
      this.disabedClick = false
    },
    // 隐藏loading
    hideLoading() {
      let tl = gsap.timeline()
      tl.to(".loading-text span", { y: "200%", opacity: 0, ease: "power4.inOut", duration: 2, stagger: 0.2 })
      tl.to(".loading-progress", { opacity: 0, ease: "power4.inOut", duration: 2 }, "<")
      tl.to(".loading", { opacity: 0, ease: "power4.inOut" }, "-=1")
    },
  },
}
</script>

<style lang="scss">
@import "~@/assets/style/home.scss";
.large-screen {
  --scene-inset-left: 0px;
  --scene-region-width: 100vw;
}
.main-btn-group {
  display: flex;
  left: calc(var(--scene-inset-left) + (var(--scene-region-width) / 2));
  transform: translateX(-50%);
  bottom: 18px;
  z-index: 999;
  gap: 10px;
  &.disabled {
    pointer-events: none;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-width: 104px;
    height: 42px;
    margin-right: 0;
    padding: 0 18px;
    box-sizing: border-box;
    border-radius: 9px;
    border: 1px solid rgba(91, 232, 224, 0.18);
    background: rgba(3, 20, 22, 0.58);
    color: rgba(226, 237, 244, 0.72);
    font-size: 14px;
    font-weight: 900;
    line-height: 1;
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.28);
    opacity: 1;
    transition: border-color 0.25s, background 0.25s, color 0.25s, box-shadow 0.25s;
    .main-btn-icon {
      display: grid;
      place-items: center;
      width: 16px;
      height: 16px;
      color: rgba(226, 237, 244, 0.48);
      svg {
        width: 16px;
        height: 16px;
        fill: none;
        stroke: currentColor;
        stroke-width: 2;
        stroke-linecap: round;
        stroke-linejoin: round;
      }
    }
    .main-btn-flag {
      display: block;
      font-size: 16px;
      line-height: 1;
    }
    &.active {
      border-color: #21e6c7;
      background:
        radial-gradient(circle at 30% 0, rgba(33, 230, 199, 0.18), transparent 58%),
        linear-gradient(180deg, rgba(11, 72, 69, 0.88), rgba(6, 46, 43, 0.84));
      color: #fff;
      box-shadow: 0 0 20px rgba(33, 230, 199, 0.22), inset 0 0 0 1px rgba(33, 230, 199, 0.16);
      .main-btn-icon {
        color: #21f0d0;
        filter: drop-shadow(0 0 8px rgba(33, 230, 199, 0.46));
      }
    }
  }
}
.data-panel {
  position: absolute;
  z-index: 100;
  left: 94px;
  top: 0;
  bottom: 0;
  width: min(448px, calc(100vw - 126px));
  padding: 24px 18px 18px;
  box-sizing: border-box;
  border-right: 1px solid rgba(91, 232, 224, 0.18);
  background:
    radial-gradient(circle at 82% 32%, rgba(22, 196, 165, 0.16), transparent 31%),
    linear-gradient(145deg, rgba(3, 18, 20, 0.9), rgba(4, 18, 20, 0.76));
  box-shadow: 24px 0 80px rgba(0, 0, 0, 0.36), inset 0 0 45px rgba(33, 230, 199, 0.05);
  backdrop-filter: blur(16px);
  color: #fff;
  display: flex;
  flex-direction: column;
  pointer-events: all;
  &__header {
    h1 {
      margin: 0;
      font-size: 26px;
      line-height: 1;
      font-weight: 900;
      letter-spacing: 0;
      color: #fff;
    }
  }
  &__footer {
    display: flex;
    justify-content: space-between;
    flex-shrink: 0;
    padding-top: 12px;
    font-size: 12px;
    font-weight: 700;
    color: rgba(185, 205, 219, 0.72);
  }
}
.search-box {
  position: relative;
  display: block;
  margin-top: 20px;
  input {
    width: 100%;
    height: 48px;
    padding: 0 18px 0 52px;
    box-sizing: border-box;
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 9px;
    outline: none;
    background: rgba(255, 255, 255, 0.08);
    color: #fff;
    font-size: 15px;
    font-weight: 800;
    transition: all 0.25s;
    &::placeholder {
      color: rgba(185, 205, 219, 0.72);
    }
    &:focus {
      border-color: rgba(33, 230, 199, 0.66);
      background: rgba(255, 255, 255, 0.12);
      box-shadow: 0 0 0 3px rgba(33, 230, 199, 0.08);
    }
  }
  &__icon {
    position: absolute;
    left: 19px;
    top: 50%;
    width: 15px;
    height: 15px;
    border: 2px solid rgba(185, 205, 219, 0.82);
    border-radius: 50%;
    transform: translateY(-50%);
    &:after {
      content: "";
      position: absolute;
      right: -7px;
      bottom: -5px;
      width: 8px;
      height: 2px;
      border-radius: 2px;
      background: rgba(185, 205, 219, 0.82);
      transform: rotate(45deg);
    }
  }
}
.region-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
  button {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 34px;
    padding: 0 12px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    color: rgba(218, 230, 238, 0.88);
    font-size: 13px;
    font-weight: 900;
    cursor: pointer;
    transition: all 0.25s;
    &.active,
    &:hover {
      border-color: #21e6c7;
      background: rgba(7, 61, 57, 0.82);
      color: #fff;
      box-shadow: 0 0 20px rgba(33, 230, 199, 0.2);
    }
  }
  .region-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
  }
}
.country-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
  margin-top: 20px;
  max-height: 320px;
  overflow-y: auto;
  padding-right: 4px;
  &::-webkit-scrollbar {
    width: 5px;
  }
  &::-webkit-scrollbar-track {
    background: rgba(255, 255, 255, 0.05);
    border-radius: 3px;
  }
  &::-webkit-scrollbar-thumb {
    background: rgba(33, 230, 199, 0.35);
    border-radius: 3px;
  }
}
.country-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 28px;
  align-items: center;
  min-height: 84px;
  padding: 11px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.07);
  color: #fff;
  text-align: left;
  cursor: pointer;
  transition: all 0.25s;
  &__flag {
    display: block;
    font-size: 18px;
    line-height: 1;
    margin-bottom: 10px;
  }
  &__name {
    display: -webkit-box;
    overflow: hidden;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    font-size: 14px;
    font-weight: 900;
    line-height: 1.22;
    word-break: break-word;
  }
  &__arrow {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    color: transparent;
    font-size: 20px;
    transition: all 0.25s;
  }
  &.active {
    border-color: #ff2f79;
    background: rgba(50, 16, 35, 0.82);
    box-shadow: 0 0 0 1px rgba(255, 47, 121, 0.9), 0 0 28px rgba(255, 47, 121, 0.22);
    .country-card__arrow {
      color: #fff;
      background: #ff2f79;
    }
  }
  &:hover {
    border-color: rgba(33, 230, 199, 0.38);
    background: rgba(255, 255, 255, 0.1);
  }
}
.metric-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-shrink: 0;
  margin-top: 18px;
}
.selected-country {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  gap: 10px;
  color: #fff;
  font-size: 15px;
  font-weight: 900;
  line-height: 1;
  &__flag {
    flex: 0 0 auto;
    font-size: 18px;
    line-height: 1;
  }
  &__name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
.metric-switch {
  display: flex;
  flex-shrink: 0;
  width: 230px;
  padding: 4px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.05);
  button {
    flex: 1;
    height: 40px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: rgba(218, 230, 238, 0.82);
    font-size: 15px;
    font-weight: 900;
    cursor: pointer;
    &.active {
      background: rgba(74, 20, 40, 0.88);
      color: #ff4f86;
      box-shadow: inset 0 0 0 1px rgba(255, 79, 134, 0.45);
    }
  }
}
.data-table-wrap {
  flex: 1;
  min-height: 176px;
  margin-top: 12px;
  overflow: auto;
  border: 1px solid rgba(91, 232, 224, 0.1);
  border-radius: 8px;
  background: rgba(7, 21, 22, 0.74);
  table {
    width: 100%;
    min-width: 100%;
    border-collapse: collapse;
    color: rgba(226, 237, 244, 0.94);
  }
  thead {
    position: sticky;
    top: 0;
    z-index: 1;
    background: #132527;
  }
  th,
  td {
    padding: 12px 8px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    text-align: left;
    font-size: 12px;
    font-weight: 800;
  }
  th {
    color: rgba(218, 230, 238, 0.78);
    font-size: 12px;
  }
  .sort-button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    font-weight: inherit;
    cursor: pointer;
    transition: color 0.2s ease;
    &.active,
    &:hover {
      color: #fff;
    }
  }
  .sort-indicator {
    min-width: 10px;
    color: rgba(185, 205, 219, 0.78);
    line-height: 1;
  }
  td:first-child {
    font-size: 16px;
    color: #fff;
  }
  .empty-cell {
    padding: 40px 16px;
    text-align: center;
    color: rgba(185, 205, 219, 0.72);
  }
}
.loading {
  position: absolute;
  left: 0;
  top: 0;
  right: 0;
  bottom: 0;
  background: #000;
  pointer-events: none;
  z-index: 9999;
  &-text {
    display: flex;
    justify-content: center;
    align-items: center;
    width: 100%;
    height: 100%;
    color: #fff;
    font-family: "D-DIN", Arial, sans-serif;
    letter-spacing: 10px;
    span {
      font-size: 2vw;
      animation: blurAni 1.5s calc(var(--index) / 5 * 1s) alternate infinite;
    }
  }
  &-progress {
    font-size: 2vw;
    color: #fff;
    font-family: "D-DIN", Arial, sans-serif;
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    transform-origin: center;
    margin-top: -3vw;
    .unit {
      padding-left: 10px;
      font-size: 1vw;
    }
  }
}
@keyframes blurAni {
  to {
    filter: blur(3px);
  }
}
</style>
