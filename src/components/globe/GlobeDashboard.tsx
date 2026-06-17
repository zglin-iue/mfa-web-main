'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { feature } from 'topojson-client';
import type { Feature, Geometry } from 'geojson';
import { ArrowRight, Globe2, Search } from 'lucide-react';

import { useAluminumData } from '@/components/providers/DataProvider';
import { ISO3_TO_LABEL, ISO3_TO_ISO2 } from '@/lib/iso3-labels';

type Partner = { key: string; value: number };

type CountrySummary = {
  iso3: string;
  /** kgCO₂e — derived from al_result_v18.8.xlsx table6 */
  exportValue: number;
  importValue: number;
  exportWeight: number;
  importWeight: number;
  topExportPartners: Partner[];
  topImportPartners: Partner[];
  yearly: Record<string, {
    exportValue?: number;
    importValue?: number;
    exportWeight?: number;
    importWeight?: number;
  }>;
};

type SummaryPayload = {
  countryCount: number;
  countries: Record<string, CountrySummary>;
};

type CountryFeature = Feature<Geometry, Record<string, unknown>>;

type CountryMeta = {
  iso3: string;
  iso2: string;
  name: string;
  continent: string;
  centroid: [number, number];
  summary?: CountrySummary;
};

/* ------------------------------------------------------------------ */
/*  Globe scene / instance types (minimal – only what we actually use) */
/* ------------------------------------------------------------------ */

type GlobeSceneNode = {
  isDirectionalLight?: boolean;
  isPointLight?: boolean;
  isLineSegments?: boolean;
  material?: {
    isLineBasicMaterial?: boolean;
    color?: { set: (value: string) => void };
    opacity?: number;
    transparent?: boolean;
    depthWrite?: boolean;
    needsUpdate?: boolean;
  };
  geometry?: { attributes?: { position?: { count?: number } } };
  userData?: Record<string, unknown>;
};

type GlobeScene = {
  traverse: (fn: (node: GlobeSceneNode) => void) => void;
  remove: (node: unknown) => void;
};

type GlobeInstance = {
  width: (value: number) => GlobeInstance;
  height: (value: number) => GlobeInstance;
  backgroundColor: (value: string) => GlobeInstance;
  globeImageUrl: (value: string | null) => GlobeInstance;
  showAtmosphere: (value: boolean) => GlobeInstance;
  showGraticules: (value: boolean) => GlobeInstance;
  polygonsData: (value: CountryFeature[]) => GlobeInstance;
  polygonCapColor: (fn: (feature: CountryFeature) => string) => GlobeInstance;
  polygonSideColor: (fn: (feature: CountryFeature) => string) => GlobeInstance;
  polygonStrokeColor: (fn: (feature: CountryFeature) => string) => GlobeInstance;
  polygonAltitude: (value: number | ((feature: CountryFeature) => number)) => GlobeInstance;
  polygonLabel: (fn: (feature: CountryFeature) => string) => GlobeInstance;
  onPolygonClick: (fn: (feature: CountryFeature) => void) => GlobeInstance;
  ringsData: (value: GlobeRing[]) => GlobeInstance;
  ringLat: (key: keyof GlobeRing | ((ring: GlobeRing) => number)) => GlobeInstance;
  ringLng: (key: keyof GlobeRing | ((ring: GlobeRing) => number)) => GlobeInstance;
  ringColor: (fn: (ring: GlobeRing) => (t: number) => string) => GlobeInstance;
  ringMaxRadius: (value: number) => GlobeInstance;
  ringPropagationSpeed: (value: number) => GlobeInstance;
  ringRepeatPeriod: (value: number) => GlobeInstance;
  htmlElementsData: (value: GlobeMarker[]) => GlobeInstance;
  htmlLat: (key: keyof GlobeMarker | ((marker: GlobeMarker) => number)) => GlobeInstance;
  htmlLng: (key: keyof GlobeMarker | ((marker: GlobeMarker) => number)) => GlobeInstance;
  htmlAltitude: (value: number) => GlobeInstance;
  htmlElement: (fn: (marker: GlobeMarker) => HTMLElement) => GlobeInstance;
  pointOfView: (view: { lat?: number; lng?: number; altitude?: number }, durationMs?: number) => GlobeInstance;
  globeMaterial: () => {
    color?: { set: (value: string) => void };
    emissive?: { set: (value: string) => void };
    emissiveIntensity?: number;
    shininess?: number;
    needsUpdate?: boolean;
  } | null;
  scene: () => GlobeScene | null;
  controls: () => {
    autoRotate: boolean;
    autoRotateSpeed: number;
    enablePan: boolean;
    enableZoom: boolean;
    minDistance?: number;
    maxDistance?: number;
  } | null;
  pauseAnimation?: () => GlobeInstance;
  resumeAnimation?: () => GlobeInstance;
  _destructor?: () => void;
};

type GlobeFactory = () => (element: HTMLElement) => GlobeInstance;

/* ------------------------------------------------------------------ */
/*  Marker / ring types                                               */
/* ------------------------------------------------------------------ */

type GlobeRing = { lat: number; lng: number };

type GlobeMarker = {
  lat: number;
  lng: number;
  flag: string;
  iso3: string;
};

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const REGION_FILTERS = [
  { id: 'all', label: '全部', dot: 'bg-black' },
  { id: 'North America', label: '北美洲', dot: 'bg-orange-400' },
  { id: 'South America', label: '南美洲', dot: 'bg-red-500' },
  { id: 'Europe', label: '欧洲', dot: 'bg-sky-500' },
  { id: 'Africa', label: '非洲', dot: 'bg-green-600' },
  { id: 'Asia', label: '亚洲', dot: 'bg-rose-500' },
  { id: 'Oceania', label: '大洋洲', dot: 'bg-violet-500' },
];

const PREFERRED_COUNTRIES = [
  'CHN', 'USA', 'JPN', 'ARE',
  'AUS', 'CAN', 'BRA', 'NZL',
  'AUT', 'PYF', 'ROA', 'NOR',
];

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

/** Build a reverse map: lowercased natural-earth name → iso3 from our summary data */
function buildNameToIso(summaryMap: Record<string, CountrySummary>): Map<string, string> {
  const m = new Map<string, string>();
  for (const [iso3, s] of Object.entries(summaryMap)) {
    // summary may have a "name" field or we use ISO3_TO_LABEL
    const label = ISO3_TO_LABEL[iso3];
    if (label) m.set(label.toLowerCase(), iso3);
  }
  return m;
}

function getIso3(feature: CountryFeature) {
  const p = feature.properties || {};
  // Enriched features will have ISO_A3 from our mapping
  return String(p.ISO_A3 || p.ADM0_A3 || p.SOV_A3 || p.ADM0_ISO || '');
}

function getCountryName(iso3: string, feature?: CountryFeature) {
  const p = feature?.properties || {};
  return ISO3_TO_LABEL[iso3] || String(p.NAME_ZH || p.NAME_EN || p.name || p.NAME || iso3);
}

function formatChineseMass(value = 0) {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${(value / 1e9).toFixed(1)}亿吨`;
  if (abs >= 1e7) return `${(value / 1e7).toFixed(1)}千万吨`;
  if (abs >= 1e4) return `${(value / 1e4).toFixed(1)}万吨`;
  return `${value.toFixed(1)}吨`;
}

function flagEmoji(iso2: string) {
  if (!/^[A-Z]{2}$/.test(iso2)) return '\u{1F310}';
  return iso2
    .split('')
    .map((char) => String.fromCodePoint(127397 + char.charCodeAt(0)))
    .join('');
}

function selectedCountryYear(summary: CountrySummary | undefined, year: number, key: keyof CountrySummary['yearly'][string]) {
  return summary?.yearly?.[String(year)]?.[key] || 0;
}

function clampLatitude(value: number) {
  return Math.max(-70, Math.min(80, value));
}

/* ------------------------------------------------------------------ */
/*  Globe styling (match reference app's matte dark-wireframe look)     */
/* ------------------------------------------------------------------ */

function styleGlobeLikeReference(globe: GlobeInstance) {
  try {
    const material = globe.globeMaterial();
    if (material) {
      material.color?.set('#000000');
      if (material.emissive) {
        material.emissive.set('#E8E6DC');
        material.emissiveIntensity = 1;
      }
      if ('shininess' in material) material.shininess = 0;
      material.needsUpdate = true;
    }
  } catch { /* ignore */ }

  try {
    const scene = globe.scene();
    if (!scene) return;
    scene.traverse((node) => {
      if (node.isDirectionalLight || node.isPointLight) {
        scene.remove(node);
      }
      const pc = node.geometry?.attributes?.position?.count || 0;
      if (
        node.isLineSegments &&
        node.material?.isLineBasicMaterial &&
        !node.userData?._gratStyled &&
        pc > 200
      ) {
        node.material.color?.set('#141413');
        node.material.opacity = 0.22;
        node.material.transparent = true;
        node.material.depthWrite = false;
        node.material.needsUpdate = true;
        node.userData = { ...(node.userData || {}), _gratStyled: true };
      }
    });
  } catch { /* ignore */ }
}

/* ------------------------------------------------------------------ */
/*  GlobeView – thin wrapper around globe.gl                           */
/*  Key: init immediately, load polygons lazily                       */
/* ------------------------------------------------------------------ */

const GlobeView = memo(function GlobeView({
  selectedIso,
  selectedLat,
  selectedLng,
  selectedIso2,
  onSelect,
}: {
  selectedIso: string;
  selectedLat?: number;
  selectedLng?: number;
  selectedIso2?: string;
  onSelect: (iso3: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const globeRef = useRef<GlobeInstance | null>(null);
  const onSelectRef = useRef(onSelect);
  const resizeRef = useRef<ResizeObserver | null>(null);
  const autoRotateTimer = useRef<number | null>(null);
  const polygonsLoaded = useRef(false);

  useEffect(() => { onSelectRef.current = onSelect; }, [onSelect]);

  /** Pause auto-rotate for interaction, resume after 5s idle */
  const pauseAutoRotate = useCallback(() => {
    const g = globeRef.current;
    if (!g) return;
    const ctrl = g.controls();
    if (!ctrl) return;
    if (autoRotateTimer.current !== null) clearTimeout(autoRotateTimer.current);
    const willResume = ctrl.autoRotate;
    ctrl.autoRotate = false;
    autoRotateTimer.current = window.setTimeout(() => {
      const c = globeRef.current?.controls();
      if (c) c.autoRotate = willResume;
      autoRotateTimer.current = null;
    }, 5000);
  }, []);

  /* ---- 1. Initialise globe IMMEDIATELY (no data dependency) ---- */
  useEffect(() => {
    let alive = true;
    let handleVisibilityChange: (() => void) | null = null;
    const el = containerRef.current;
    if (!el || globeRef.current) return;

    (async () => {
      const [{ default: Globe }] = await Promise.all([import('globe.gl')]);
      if (!alive || !containerRef.current) return;

      const g = ((Globe as unknown) as GlobeFactory)()(containerRef.current);
      globeRef.current = g;

      g.width(el.clientWidth)
        .height(el.clientHeight)
        .globeImageUrl(null)
        .backgroundColor('#E8E6DC')
        .showAtmosphere(false)
        .showGraticules(true)
        // Polygon config (set before data arrives)
        .polygonCapColor(() => 'rgba(0,0,0,0)')
        .polygonSideColor(() => 'rgba(0,0,0,0)')
        .polygonStrokeColor(() => 'rgba(20,20,19,0.45)')
        .polygonAltitude(0.003)
        .polygonLabel((feat) => {
          const code = getIso3(feat);
          return `<div style="padding:4px 8px;border-radius:999px;background:rgba(17,17,17,0.86);color:#fff;font:600 12px system-ui">${getCountryName(code, feat)}</div>`;
        })
        .onPolygonClick((feat) => {
          const code = getIso3(feat);
          if (code) onSelectRef.current(code);
        })
        // Ring config
        .ringLat('lat')
        .ringLng('lng')
        .ringColor(() => (t: number) => `rgba(255,61,116,${Math.sqrt(1 - t) * 0.65})`)
        .ringMaxRadius(6)
        .ringPropagationSpeed(1.6)
        .ringRepeatPeriod(900)
        .ringsData([])
        // HTML marker config
        .htmlLat('lat')
        .htmlLng('lng')
        .htmlAltitude(0.02)
        .htmlElement((m: GlobeMarker) => {
          const div = document.createElement('div');
          div.style.cssText = 'position:relative;pointer-events:auto;cursor:pointer';
          div.innerHTML = `<div style="width:6px;height:6px;border-radius:50%;background:#ff2f67;box-shadow:0 0 10px 2px rgba(255,47,103,0.5);transition:transform .2s,.box-shadow .2s"></div>`;
          const dot = div.firstChild as HTMLElement;
          div.addEventListener('mouseenter', () => {
            if (dot) { dot.style.transform = 'scale(2)'; dot.style.boxShadow = '0 0 18px 4px rgba(255,47,103,0.8)'; }
            const c = globeRef.current?.controls(); if (c) c.autoRotate = false;
            if (autoRotateTimer.current) { clearTimeout(autoRotateTimer.current); autoRotateTimer.current = null; }
          });
          div.addEventListener('mouseleave', () => {
            if (dot) { dot.style.transform = 'scale(1)'; dot.style.boxShadow = '0 0 10px 2px rgba(255,47,103,0.5)'; }
            autoRotateTimer.current = window.setTimeout(() => {
              const c = globeRef.current?.controls(); if (c) c.autoRotate = true;
              autoRotateTimer.current = null;
            }, 3000);
          });
          div.addEventListener('click', (e) => { e.stopPropagation(); onSelectRef.current(m.iso3); });
          return div;
        });

      g.pointOfView({ altitude: 1.6 });
      styleGlobeLikeReference(g);
      requestAnimationFrame(() => styleGlobeLikeReference(g));

      const ctrl = g.controls();
      if (ctrl) {
        ctrl.autoRotate = true;
        ctrl.autoRotateSpeed = 0.3;
        ctrl.enablePan = false;
        ctrl.enableZoom = true;
        ctrl.minDistance = 180;
        ctrl.maxDistance = 320;
      }

      handleVisibilityChange = () => {
        const c = globeRef.current?.controls();
        if (c) c.autoRotate = !document.hidden;
        if (document.hidden) globeRef.current?.pauseAnimation?.();
        else globeRef.current?.resumeAnimation?.();
      };
      document.addEventListener('visibilitychange', handleVisibilityChange);

      resizeRef.current = new ResizeObserver(() => {
        if (!containerRef.current || !globeRef.current) return;
        globeRef.current!.width(containerRef.current.clientWidth).height(containerRef.current.clientHeight);
      });
      resizeRef.current.observe(containerRef.current);

      // ---- 2. Load lightweight 110m polygons ASYNCHRONOUSLY ----
      loadPolygonsAsync(g);
    })();

    return () => {
      alive = false;
      if (handleVisibilityChange) {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (autoRotateTimer.current) { clearTimeout(autoRotateTimer.current); autoRotateTimer.current = null; }
      resizeRef.current?.disconnect(); resizeRef.current = null;
      const g = globeRef.current;
      if (g) {
        const c = g.controls(); if (c) c.autoRotate = false;
        g.pauseAnimation?.();
        containerRef.current?.replaceChildren();
        g._destructor?.();
      }
      globeRef.current = null;
      polygonsLoaded.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---- Async polygon loader (non-blocking) ---- */
  async function loadPolygonsAsync(g: GlobeInstance) {
    try {
      const resp = await fetch('/data/world-110m.json');
      const topo = await resp.json();
      const fc = feature(topo, topo.objects.countries);
      const feats = (fc as unknown as { features: CountryFeature[] }).features;

      // Enrich with ISO_A3 from a name→iso lookup (fetched separately)
      let nameToIso: Map<string, string> | undefined;
      try {
        const sumResp = await fetch('/data/country-trade-summary.json');
        const payload: SummaryPayload = await sumResp.json();
        nameToIso = buildNameToIso(payload.countries || {});
      } catch { /* summary might not be loaded yet – that's ok */ }

      if (nameToIso && nameToIso.size > 0) {
        for (const f of feats) {
          const name = String(f.properties?.name || '').toLowerCase();
          if (nameToIso.has(name)) {
            f.properties = { ...f.properties, ISO_A3: nameToIso.get(name) };
          }
        }
      }

      if (polygonsLoaded.current) return; // already loaded by another path
      g.polygonsData(feats);
      polygonsLoaded.current = true;
    } catch (err) {
      console.warn('[GlobeView] Failed to load country polygons:', err);
    }
  }

  /* ---- Selection effect: fly-to + ring + marker ---- */
  useEffect(() => {
    const g = globeRef.current;
    if (!g || !selectedIso || selectedLat == null || selectedLng == null) return;

    pauseAutoRotate();
    g.ringsData([{ lat: selectedLat, lng: selectedLng }]);
    g.htmlElementsData([{
      lat: selectedLat,
      lng: selectedLng,
      flag: flagEmoji(selectedIso2 || ''),
      iso3: selectedIso,
    }]);
    g.pointOfView({ lat: selectedLat, lng: selectedLng, altitude: 1.55 }, 800);
  }, [selectedIso, selectedLat, selectedLng, selectedIso2, pauseAutoRotate]);

  return <div ref={containerRef} className="absolute inset-0" aria-label="3D 国家线框地球" />;
});

/* ------------------------------------------------------------------ */
/*  Main dashboard component                                           */
/* ------------------------------------------------------------------ */

export default function GlobeDashboard() {
  const [payload, setPayload] = useState<SummaryPayload | null>(null);
  const [centroids, setCentroids] = useState<Record<string, { lat: number; lng: number }>>({});
  const [selectedIso, setSelectedIso] = useState('CHN');
  const [searchTerm, setSearchTerm] = useState('');
  const [region, setRegion] = useState('all');
  const [activeMetric, setActiveMetric] = useState<'carbon' | 'export'>('carbon');
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' }>({ key: 'year', direction: 'desc' });

  const { productionDataAll, tradeDataAll, bilateralFlowsAll, loading: dataLoading } = useAluminumData();

  const handleSelectCountry = useCallback((iso3: string) => {
    setSelectedIso((cur) => cur === iso3 ? cur : iso3);
  }, []);

  /* Fetch trade summary + lightweight centroids (NO heavy GeoJSON!) */
  useEffect(() => {
    let alive = true;
    Promise.all([
      fetch('/data/country-trade-summary.json').then((r) => r.json()),
      fetch('/data/country-centroids.json').then((r) => r.json()),
    ])
      .then(([p, cents]: [SummaryPayload, Record<string, { lat: number; lng: number }>]) => {
        if (!alive) return;
        setPayload(p);
        setCentroids(cents);
      })
      .catch(() => { if (alive) { setPayload({ countryCount: 0, countries: {} }); } });
    return () => { alive = false; };
  }, []);

  /* Build country list from summary + centroids (no geometry needed for sidebar!) */
  const countries: CountryMeta[] = useMemo(() => {
    const summaryMap = payload?.countries || {};
    return Object.entries(summaryMap)
      .map(([iso3, summary]): CountryMeta => {
        const c = centroids[iso3];
        return {
          iso3,
          iso2: ISO3_TO_ISO2[iso3] || iso3.slice(0, 2),
          name: ISO3_TO_LABEL[iso3] || iso3,
          continent: 'Other',
          centroid: c ? [c.lng, c.lat] : [0, 0],
          summary,
        };
      })
      .sort((a, b) => {
        const ap = PREFERRED_COUNTRIES.indexOf(a.iso3);
        const bp = PREFERRED_COUNTRIES.indexOf(b.iso3);
        if (ap !== -1 || bp !== -1) return (ap === -1 ? 999 : ap) - (bp === -1 ? 999 : bp);
        return (b.summary?.exportValue || 0) + (b.summary?.importValue || 0)
             - (a.summary?.exportValue || 0) - (a.summary?.importValue || 0);
      });
  }, [payload, centroids]);

  const visibleCountries = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return countries.filter((c) => {
      const regionMatch = region === 'all' || c.continent === region;
      const searchMatch = !term || c.iso3.toLowerCase().includes(term) || c.name.toLowerCase().includes(term);
      return regionMatch && searchMatch;
    });
  }, [countries, region, searchTerm]);

  const selected = countries.find((c) => c.iso3 === selectedIso) || countries[0];
  const selectedName = selected?.name || '中国';

  /* Pre-aggregate bilateral flows by (year, importer, exporter) for fast lookup */
  const bilatByYear = useMemo(() => {
    const map = new Map<string, { exportKg: number; importKg: number }>();
    for (const f of bilateralFlowsAll) {
      const key = `${f.year}`;
      if (!map.has(key)) map.set(key, { exportKg: 0, importKg: 0 });
      const entry = map.get(key)!;
      if (f.exporter_location_code === selectedIso) entry.exportKg += f.embodied_exports_kgco2e || 0;
      if (f.importer_location_code === selectedIso) entry.importKg += f.embodied_exports_kgco2e || 0;
    }
    return map;
  }, [bilateralFlowsAll, selectedIso]);

  const rows = useMemo(() => {
    const yearsSet = new Set<number>(
      [
        ...Object.keys(selected?.summary?.yearly || {}).map(Number),
        ...productionDataAll.filter((row) => row.location_code === selectedIso).map((row) => row.year),
        ...tradeDataAll.filter((row) => row.location_code === selectedIso).map((row) => row.year),
        ...Array.from(bilatByYear.keys()).map(Number),
      ].filter(Boolean),
    );
    const years = Array.from(yearsSet).sort((a, b) => a - b);

    const rawRows = years.map((year) => {
      const prod = productionDataAll.find((row) => row.location_code === selectedIso && row.year === year);
      const trd = tradeDataAll.find((row) => row.location_code === selectedIso && row.year === year);
      const bilat = bilatByYear.get(String(year));

      return {
        year,
        production: prod?.production_based_emissions_kgco2e || 0,
        consumption: prod?.consumption_based_emissions_kgco2e || 0,
        exportCarbon: trd?.embodied_exports_kgco2e || bilat?.exportKg || 0,
        importCarbon: trd?.embodied_imports_kgco2e || bilat?.importKg || 0,
        exportWeight: selectedCountryYear(selected?.summary, year, 'exportWeight'),
        importWeight: selectedCountryYear(selected?.summary, year, 'importWeight'),
      };
    });

    return rawRows.sort((a, b) => {
      const aVal = a[sortConfig.key as keyof typeof a] as number;
      const bVal = b[sortConfig.key as keyof typeof b] as number;
      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
  }, [productionDataAll, tradeDataAll, selectedIso, selected?.summary, bilatByYear, sortConfig]);

  const handleSort = (key: string) => {
    setSortConfig((prev) => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  return (
    <div className="h-auto overflow-hidden bg-[#e8e1d3] text-[#1d1d1b] lg:h-[calc(100vh-4rem)]">
      <div className="grid h-full lg:grid-cols-[42vw_minmax(0,1fr)]">
        {/* Left panel: country selector + data table */}
        <section className="grid min-h-[760px] border-r border-[#d9d2c5] bg-[#e8e1d3] lg:min-h-0 lg:grid-rows_[54%_46%]">
          <div className="min-h-0 border-b border-[#d9d2c5] p-4">
            <div className="mb-4 text-sm font-semibold text-[#777269]">{payload?.countryCount || countries.length} 个国家/地区</div>
            <label className="relative block">
              <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9b958a]" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-12 w-full rounded-lg border border-[#d6cfc0] bg-[#f4efe4] pl-11 pr-4 text-sm font-medium text-[#2c2924] outline-none placeholder:text-[#8b857a] focus:border-[#ff4f7d]"
                placeholder="搜索国家"
              />
            </label>

            <div className="mt-4 flex flex-wrap gap-2">
              {REGION_FILTERS.map((item) => {
                const active = region === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => setRegion(item.id)}
                    className={`inline-flex h-9 items-center gap-2 rounded-full border px-3 text-sm font-semibold transition ${
                      active
                        ? 'border-black bg-black text-white'
                        : 'border-[#d6cfc0] bg-[#eee8dc] text-[#575148] hover:border-[#bfb7a9]'
                    }`}
                  >
                    {item.id !== 'all' && <span className={`h-2.5 w-2.5 rounded-full ${item.dot}`} />}
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-6 h-[calc(100%-9.5rem)] overflow-y-auto pr-2">
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                {visibleCountries.map((country) => {
                  const active = country.iso3 === selectedIso;
                  return (
                    <button
                      key={country.iso3}
                      onClick={() => handleSelectCountry(country.iso3)}
                      className={`group grid h-[86px] grid-cols-[1fr_auto] items-center rounded-lg border bg-[#f2ede2] px-4 text-left transition ${
                        active ? 'border-[#ff4f7d] shadow-[0_0_0_1px_#ff4f7d]' : 'border-[#d9d2c5] hover:border-[#c5bcad]'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="mb-2 block text-xl leading-none">{flagEmoji(country.iso2)}</span>
                        <span className="block truncate text-sm font-bold text-[#292621]">{country.name}</span>
                      </span>
                      <span className={`grid h-9 w-9 place-items-center rounded-full ${
                        active ? 'bg-[#ff2f67] text-white' : 'bg-transparent text-transparent group-hover:bg-[#e7dfd2] group-hover:text-[#5a554c]'
                      }`}>
                        <ArrowRight className="h-4 w-4" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Data table */}
          <div className="min-h-0 bg-[#e8e1d3]">
            <div className="flex h-16 items-center justify-between border-b border-[#d9d2c5] px-4">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <span className="text-lg">{flagEmoji(selected?.iso2 || '')}</span>
                  {selectedName}
                </div>
                <div className="flex rounded-full bg-[#eee8dc] p-1">
                  <button
                    onClick={() => setActiveMetric('carbon')}
                    className={`h-9 rounded-full px-4 text-sm font-bold transition ${activeMetric === 'carbon' ? 'bg-black text-white shadow-md' : 'text-[#5a554c] hover:text-black'}`}
                  >
                    碳排放
                  </button>
                  <button
                    onClick={() => setActiveMetric('export')}
                    className={`h-9 rounded-full px-4 text-sm font-bold transition ${activeMetric === 'export' ? 'bg-black text-white shadow-md' : 'text-[#5a554c] hover:text-black'}`}
                  >
                    出口量
                  </button>
                </div>
              </div>

              <div className="h-[calc(100%-4rem)] overflow-auto">
                <table className="w-full min-w-[560px] border-collapse text-sm">
                  <thead className="sticky top-0 bg-[#ece6da] text-[#6d675e]">
                    <tr>
                      <th
                        onClick={() => handleSort('year')}
                        className="border-b border-[#d9d2c5] px-4 py-3 text-left font-bold cursor-pointer hover:bg-[#dfd9cf] transition-colors"
                      >
                        年份
                        {sortConfig.key === 'year' && (
                          <span className="ml-1 inline-block text-xs">
                            {sortConfig.direction === 'asc' ? '↑' : '↓'}
                          </span>
                        )}
                      </th>
                      {activeMetric === 'carbon' && (
                        <>
                          <th
                            onClick={() => handleSort('production')}
                            className="border-b border-[#d9d2c5] px-4 py-3 text-right font-bold cursor-pointer hover:bg-[#dfd9cf] transition-colors"
                          >
                            生产端
                            {sortConfig.key === 'production' && (
                              <span className="ml-1 inline-block text-xs">
                                {sortConfig.direction === 'asc' ? '↑' : '↓'}
                              </span>
                            )}
                          </th>
                          <th
                            onClick={() => handleSort('consumption')}
                            className="border-b border-[#d9d2c5] px-4 py-3 text-right font-bold cursor-pointer hover:bg-[#dfd9cf] transition-colors"
                          >
                            消费端
                            {sortConfig.key === 'consumption' && (
                              <span className="ml-1 inline-block text-xs">
                                {sortConfig.direction === 'asc' ? '↑' : '↓'}
                              </span>
                            )}
                          </th>
                        </>
                      )}
                      <th
                        onClick={() => handleSort(activeMetric === 'carbon' ? 'exportCarbon' : 'exportWeight')}
                        className="border-b border-[#d9d2c5] px-4 py-3 text-right font-bold cursor-pointer hover:bg-[#dfd9cf] transition-colors"
                      >
                        出口端
                        {sortConfig.key === (activeMetric === 'carbon' ? 'exportCarbon' : 'exportWeight') && (
                          <span className="ml-1 inline-block text-xs">
                            {sortConfig.direction === 'asc' ? '↑' : '↓'}
                          </span>
                        )}
                      </th>
                      <th
                        onClick={() => handleSort(activeMetric === 'carbon' ? 'importCarbon' : 'importWeight')}
                        className="border-b border-[#d9d2c5] px-4 py-3 text-right font-bold cursor-pointer hover:bg-[#dfd9cf] transition-colors"
                      >
                        进口端
                        {sortConfig.key === (activeMetric === 'carbon' ? 'importCarbon' : 'importWeight') && (
                          <span className="ml-1 inline-block text-xs">
                            {sortConfig.direction === 'asc' ? '↑' : '↓'}
                          </span>
                        )}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.year} className="odd:bg-[#eee8dc] even:bg-[#e8e1d3] hover:bg-[#dad4c7] transition-colors">
                        <td className="border-b border-[#d9d2c5] px-4 py-3 font-mono text-[#4a453e]">{row.year}</td>
                        {activeMetric === 'carbon' && (
                          <>
                            <td className="border-b border-[#d9d2c5] px-4 py-3 text-right font-medium">{formatChineseMass(row.production)}</td>
                            <td className="border-b border-[#d9d2c5] px-4 py-3 text-right font-medium">{formatChineseMass(row.consumption)}</td>
                          </>
                        )}
                        <td className="border-b border-[#d9d2c5] px-4 py-3 text-right font-medium">
                          {activeMetric === 'carbon' ? formatChineseMass(row.exportCarbon) : formatChineseMass(row.exportWeight)}
                        </td>
                        <td className="border-b border-[#d9d2c5] px-4 py-3 text-right font-medium">
                          {activeMetric === 'carbon' ? formatChineseMass(row.importCarbon) : formatChineseMass(row.importWeight)}
                        </td>
                      </tr>
                    ))}
                    {!rows.length && (
                      <tr>
                        <td colSpan={activeMetric === 'carbon' ? 5 : 3} className="px-4 py-12 text-center text-[#777269]">
                          {dataLoading ? '数据加载中...' : '暂无该国家数据'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
          </div>
        </section>

        {/* Right panel: 3D globe */}
        <section className="relative min-h-[680px] bg-[#e8e1d3]">
          <div className="absolute left-8 top-8 z-10 flex items-center gap-2 text-sm font-semibold text-[#777269]">
            <Globe2 className="h-4 w-4" />
            {selectedName} 贸易数据定位
          </div>
          <GlobeView
            selectedIso={selectedIso}
            selectedLat={selected ? selected.centroid[1] : undefined}
            selectedLng={selected ? selected.centroid[0] : undefined}
            selectedIso2={selected?.iso2}
            onSelect={handleSelectCountry}
          />
        </section>
      </div>
    </div>
  );
}
