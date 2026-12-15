'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDownUp, ChevronDown, Globe2, MapPin, Search, X } from 'lucide-react';
import { useAluminumData } from '@/components/providers/DataProvider';
import { aggregateBilateralTradeFlows, TRADE_PRODUCT_LABELS } from '@/lib/trade-flow-data';
import { ISO3_TO_ISO2, ISO3_TO_LABEL } from '@/lib/iso3-labels';
import { useTradeStore } from '@/store/useTradeStore';
import countryCentroids from '../../../public/data/country-centroids.json';

const IFRAME_SRC = '/earth-demo/index.html';
const LOAD_TIMEOUT_MS = 15000;
const MAX_VISIBLE_ROUTES = 64;
const EXCLUDED_ROUTE_COUNTRIES = new Set(['HKG', 'MAC']);
const EXPORT_COLOR = '#ff5c6c';
const IMPORT_COLOR = '#8ff6ff';

type TradeMetric = 'emissions' | 'quantity';
type TradeDirection = 'both' | 'export' | 'import';
type TradeProductBreakdown = { qty: number; emissions: number };
type CountryCentroidMap = Record<string, { lat: number; lng: number }>;
type TradeRoute = {
  id: string;
  exporter: string;
  importer: string;
  totalQty: number;
  totalEmissions: number;
  productBreakdown: Record<string, TradeProductBreakdown>;
  productShare: number | null;
  value: number;
  exporterShare: number;
  importerShare: number;
  source: { country: string; lng: number; lat: number };
  target: { country: string; lng: number; lat: number };
};
type CountryOption = { code: string; label: string; flag: string };
type HoverPoint = { x: number; y: number };
type GlobeMessage = {
  channel?: string;
  type?: string;
  routeId?: string | null;
  x?: number;
  y?: number;
};

const centroids = countryCentroids as CountryCentroidMap;

function countryFlag(iso3: string) {
  const iso2 = ISO3_TO_ISO2[iso3];
  if (!iso2) return '🌐';
  return Array.from(iso2)
    .map((letter) => String.fromCodePoint(0x1f1e6 + letter.charCodeAt(0) - 65))
    .join('');
}

function formatCompact(value: number) {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1e12) return `${(value / 1e12).toFixed(2)}万亿`;
  if (value >= 1e8) return `${(value / 1e8).toFixed(2)}亿`;
  if (value >= 1e4) return `${(value / 1e4).toFixed(2)}万`;
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 }).format(value);
}

function getFlowValue(
  flow: { totalQty: number; totalEmissions: number; productBreakdown: Record<string, TradeProductBreakdown> },
  metric: TradeMetric,
  product: string,
) {
  const detail = product === 'all' ? null : flow.productBreakdown[product];
  if (product !== 'all' && !detail) return 0;
  if (metric === 'emissions') return detail?.emissions ?? flow.totalEmissions;
  return detail?.qty ?? flow.totalQty;
}

function ShareRing({ percent, color }: { percent: number; color: string }) {
  const size = 66;
  const stroke = 7;
  const radius = (size - stroke) / 2;
  const circumference = radius * Math.PI * 2;
  const clamped = Math.max(0, Math.min(percent, 100));
  const label = clamped > 0 && clamped < 1 ? '<1%' : `${Math.round(clamped)}%`;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-label={`${label} 占比`}>
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#dfe7ee" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - clamped / 100)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text x="50%" y="52%" dominantBaseline="middle" textAnchor="middle" fill="#192331" fontSize="15" fontWeight="700">
        {label}
      </text>
    </svg>
  );
}

export default function GlobeMapApp() {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const hostRef = useRef<HTMLElement>(null);
  const [loading, setLoading] = useState(true);
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [childReady, setChildReady] = useState(false);
  const [focusCountry, setFocusCountry] = useState<string | null>(null);
  const [focusCommand, setFocusCommand] = useState<{ code: string; lon: number; lat: number; nonce: number } | null>(null);
  const [countryQuery, setCountryQuery] = useState('');
  const [isCountryListOpen, setIsCountryListOpen] = useState(false);
  const [direction, setDirection] = useState<TradeDirection>('both');
  const [metric, setMetric] = useState<TradeMetric>('emissions');
  const [selectedProduct, setSelectedProduct] = useState('all');
  const [visible, setVisible] = useState(true);
  const [hoverRouteId, setHoverRouteId] = useState<string | null>(null);
  const [pinnedRouteId, setPinnedRouteId] = useState<string | null>(null);
  const [hoverPoint, setHoverPoint] = useState<HoverPoint | null>(null);
  const { selectedYear, setYear } = useTradeStore();
  const {
    bilateralFlowsAll,
    availableYears,
    loading: dataLoading,
    error: dataError,
  } = useAluminumData();

  const iframeReady = frameLoaded || childReady;

  const yearFlows = useMemo(
    () => aggregateBilateralTradeFlows(bilateralFlowsAll, {
      year: selectedYear,
      excludedCountries: EXCLUDED_ROUTE_COUNTRIES,
    }),
    [bilateralFlowsAll, selectedYear],
  );

  const productOptions = useMemo(() => {
    const products = new Set<string>();
    yearFlows.forEach((flow) => flow.products.forEach((product) => products.add(product)));
    return Array.from(products).sort((a, b) =>
      (TRADE_PRODUCT_LABELS[a] || a).localeCompare(TRADE_PRODUCT_LABELS[b] || b, 'zh-CN')
    );
  }, [yearFlows]);

  const countryOptions = useMemo<CountryOption[]>(() => {
    const codes = new Set<string>();
    bilateralFlowsAll.forEach((flow) => {
      codes.add(flow.exporter_location_code);
      codes.add(flow.importer_location_code);
    });
    return Array.from(codes)
      .filter((code) => centroids[code] && ISO3_TO_LABEL[code] && !EXCLUDED_ROUTE_COUNTRIES.has(code))
      .map((code) => ({ code, label: ISO3_TO_LABEL[code], flag: countryFlag(code) }))
      .sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'));
  }, [bilateralFlowsAll]);

  const countrySuggestions = useMemo(() => {
    const query = countryQuery.trim().toLocaleLowerCase();
    if (!query) return countryOptions.slice(0, 8);
    return countryOptions
      .filter((country) =>
        country.label.toLocaleLowerCase().includes(query) ||
        country.code.toLocaleLowerCase().includes(query)
      )
      .slice(0, 8);
  }, [countryOptions, countryQuery]);

  const countryTotals = useMemo(() => {
    const totals: Record<string, { exports: number; imports: number }> = {};
    yearFlows.forEach((flow) => {
      const value = getFlowValue(flow, metric, selectedProduct);
      if (value <= 0) return;
      totals[flow.exporter] ??= { exports: 0, imports: 0 };
      totals[flow.importer] ??= { exports: 0, imports: 0 };
      totals[flow.exporter].exports += value;
      totals[flow.importer].imports += value;
    });
    return totals;
  }, [yearFlows, metric, selectedProduct]);

  const visibleRoutes = useMemo<TradeRoute[]>(() => {
    const filtered = yearFlows
      .filter((flow) => {
        if (selectedProduct !== 'all' && !flow.productBreakdown[selectedProduct]) return false;
        if (!focusCountry) return true;
        if (direction === 'export') return flow.exporter === focusCountry;
        if (direction === 'import') return flow.importer === focusCountry;
        return flow.exporter === focusCountry || flow.importer === focusCountry;
      })
      .map((flow) => ({ flow, value: getFlowValue(flow, metric, selectedProduct) }))
      .filter(({ flow, value }) =>
        value > 0 && centroids[flow.exporter] && centroids[flow.importer]
      )
      .sort((a, b) => b.value - a.value)
      .slice(0, focusCountry ? 36 : MAX_VISIBLE_ROUTES);

    return filtered.map(({ flow, value }) => {
      const productDetail = selectedProduct === 'all'
        ? null
        : flow.productBreakdown[selectedProduct];
      const totalPairValue = metric === 'emissions' ? flow.totalEmissions : flow.totalQty;
      const source = centroids[flow.exporter];
      const target = centroids[flow.importer];
      const exporterTotal = countryTotals[flow.exporter]?.exports || 0;
      const importerTotal = countryTotals[flow.importer]?.imports || 0;

      return {
        id: `${flow.exporter}|${flow.importer}`,
        exporter: flow.exporter,
        importer: flow.importer,
        totalQty: flow.totalQty,
        totalEmissions: flow.totalEmissions,
        productBreakdown: flow.productBreakdown,
        productShare: productDetail && totalPairValue > 0 ? (value / totalPairValue) * 100 : null,
        value,
        exporterShare: exporterTotal > 0 ? Math.min(100, (value / exporterTotal) * 100) : 0,
        importerShare: importerTotal > 0 ? Math.min(100, (value / importerTotal) * 100) : 0,
        source: { country: flow.exporter, lng: source.lng, lat: source.lat },
        target: { country: flow.importer, lng: target.lng, lat: target.lat },
      };
    });
  }, [yearFlows, metric, selectedProduct, focusCountry, direction, countryTotals]);

  const routesById = useMemo(
    () => new Map(visibleRoutes.map((route) => [route.id, route])),
    [visibleRoutes],
  );
  const activeRouteId = pinnedRouteId || hoverRouteId;
  const activeRoute = activeRouteId ? routesById.get(activeRouteId) || null : null;
  const focusOption = focusCountry
    ? countryOptions.find((country) => country.code === focusCountry) || null
    : null;
  const displayPoint = hoverPoint || { x: 20, y: 140 };
  const hostWidth = hostRef.current?.clientWidth || 1200;
  const hostHeight = hostRef.current?.clientHeight || 800;
  const cardWidth = Math.min(430, Math.max(280, hostWidth - 24));
  const cardHeight = 232;
  const cardLeft = Math.max(12, Math.min(displayPoint.x + 18, hostWidth - cardWidth - 12));
  const cardTop = Math.max(12, Math.min(displayPoint.y - cardHeight / 2, hostHeight - cardHeight - 12));

  const sendToGlobe = useCallback((message: Record<string, unknown>) => {
    iframeRef.current?.contentWindow?.postMessage(
      { channel: 'trade-globe', ...message },
      window.location.origin,
    );
  }, []);

  useEffect(() => {
    const frame = iframeRef.current;
    if (!frame) return;

    const handleLoad = () => {
      setLoading(false);
      setFrameLoaded(true);
    };
    frame.addEventListener('load', handleLoad);
    const timer = window.setTimeout(() => setLoading(false), LOAD_TIMEOUT_MS);

    try {
      if (frame.contentDocument?.readyState === 'complete') handleLoad();
    } catch {
      // The demo is same-origin; keep the load timeout as a fallback.
    }

    return () => {
      frame.removeEventListener('load', handleLoad);
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const frame = iframeRef.current;
    function handleMessage(event: MessageEvent<GlobeMessage>) {
      if (
        event.origin !== window.location.origin ||
        event.source !== frame?.contentWindow ||
        event.data?.channel !== 'trade-globe'
      ) return;

      const message = event.data;
      if (message.type === 'ready') {
        setChildReady(true);
        return;
      }
      if (message.type === 'route-hover') {
        if (pinnedRouteId) return;
        const routeId = message.routeId && routesById.has(message.routeId)
          ? message.routeId
          : null;
        setHoverRouteId(routeId);
        if (Number.isFinite(message.x) && Number.isFinite(message.y)) {
          setHoverPoint({ x: Number(message.x), y: Number(message.y) });
        }
        return;
      }
      if (message.type === 'route-select') {
        const routeId = message.routeId && routesById.has(message.routeId)
          ? message.routeId
          : null;
        setPinnedRouteId((current) => routeId && current !== routeId ? routeId : null);
        if (Number.isFinite(message.x) && Number.isFinite(message.y)) {
          setHoverPoint({ x: Number(message.x), y: Number(message.y) });
        }
      }
    }

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [routesById, pinnedRouteId]);

  useEffect(() => {
    if (!iframeReady) return;
    sendToGlobe({
      type: 'routes',
      routes: visible ? visibleRoutes.map((route) => ({
        id: route.id,
        value: route.value,
        source: route.source,
        target: route.target,
      })) : [],
      focusedCountry: focusCountry,
      focusedCoordinate: focusCountry ? centroids[focusCountry] : null,
    });
  }, [iframeReady, sendToGlobe, visible, visibleRoutes, focusCountry]);

  useEffect(() => {
    if (!iframeReady) return;
    sendToGlobe({ type: 'set-hover', routeId: pinnedRouteId || hoverRouteId });
  }, [iframeReady, pinnedRouteId, hoverRouteId, sendToGlobe]);

  useEffect(() => {
    if (!iframeReady || !focusCommand) return;
    sendToGlobe({ type: 'focus-country', country: focusCommand });
  }, [iframeReady, focusCommand, sendToGlobe]);

  useEffect(() => {
    if (pinnedRouteId && !routesById.has(pinnedRouteId)) setPinnedRouteId(null);
    if (hoverRouteId && !routesById.has(hoverRouteId)) setHoverRouteId(null);
  }, [pinnedRouteId, hoverRouteId, routesById]);

  useEffect(() => {
    function dismissPinnedRoute(event: KeyboardEvent) {
      if (event.key === 'Escape') setPinnedRouteId(null);
    }
    window.addEventListener('keydown', dismissPinnedRoute);
    return () => window.removeEventListener('keydown', dismissPinnedRoute);
  }, []);

  const selectCountry = useCallback((country: CountryOption) => {
    const coordinate = centroids[country.code];
    setFocusCountry(country.code);
    setDirection('both');
    setCountryQuery(`${country.label} (${country.code})`);
    setIsCountryListOpen(false);
    setPinnedRouteId(null);
    setHoverRouteId(null);
    setFocusCommand({
      code: country.code,
      lon: coordinate.lng,
      lat: coordinate.lat,
      nonce: Date.now(),
    });
  }, []);

  const clearCountry = useCallback(() => {
    setFocusCountry(null);
    setCountryQuery('');
    setDirection('both');
    setIsCountryListOpen(false);
    setPinnedRouteId(null);
    setHoverRouteId(null);
  }, []);

  const handleSearchKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') setIsCountryListOpen(false);
    if (event.key === 'Enter' && countrySuggestions[0]) {
      event.preventDefault();
      selectCountry(countrySuggestions[0]);
    }
  }, [countrySuggestions, selectCountry]);

  const activeValue = activeRoute
    ? metric === 'emissions' ? activeRoute.totalEmissions : activeRoute.totalQty
    : 0;
  const selectedProductValue = activeRoute && selectedProduct !== 'all'
    ? activeRoute.productBreakdown[selectedProduct]
    : null;
  const displayValue = activeRoute
    ? metric === 'emissions'
      ? selectedProductValue?.emissions ?? activeRoute.totalEmissions
      : selectedProductValue?.qty ?? activeRoute.totalQty
    : 0;
  const secondaryValue = activeRoute
    ? metric === 'emissions' ? activeRoute.totalQty : activeRoute.totalEmissions
    : 0;
  const productLabel = selectedProduct === 'all'
    ? '全部产品 / 部门'
    : TRADE_PRODUCT_LABELS[selectedProduct] || selectedProduct;

  return (
    <section ref={hostRef} className="relative h-[calc(100vh-4rem)] min-h-[520px] w-full overflow-hidden bg-[#03060d]">
      {loading && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#03060d] text-white">
          <div className="text-sm font-semibold tracking-[0.24em] text-[#a9d5ff]">LOADING GLOBE</div>
          <p className="mt-3 text-sm text-slate-400">正在加载 3D 地球…</p>
        </div>
      )}

      <iframe
        ref={iframeRef}
        src={IFRAME_SRC}
        title="3D地球"
        className="absolute inset-0 h-full w-full border-0"
        allow="autoplay"
        onLoad={() => {
          setLoading(false);
          setFrameLoaded(true);
        }}
      />

      <div className="pointer-events-none absolute left-4 top-[76px] z-20 w-[min(356px,calc(100%-2rem))] sm:left-6 sm:top-[78px]">
        <div className="pointer-events-auto rounded-[18px] border border-white/10 bg-[rgba(5,14,28,0.88)] p-3.5 text-[#f4f8fc] shadow-[0_18px_48px_rgba(0,0,0,0.34)] backdrop-blur-xl sm:p-4">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold tracking-wide">
              <Globe2 size={16} className="text-[#8ec7ff]" />
              <span>贸易流路线</span>
            </div>
            <button
              type="button"
              onClick={() => setVisible((current) => !current)}
              aria-pressed={visible}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8ec7ff] ${visible ? 'border-[#4c9cd1]/60 bg-[#1d4a69]/55 text-[#bfe8ff]' : 'border-white/15 bg-white/5 text-slate-400'}`}
            >
              {visible ? '显示中' : '已隐藏'}
            </button>
          </div>

          <div className="relative">
            <label htmlFor="trade-globe-country" className="sr-only">搜索贸易国家</label>
            <div className="flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-black/20 px-3 focus-within:border-[#73cfff]/60 focus-within:ring-2 focus-within:ring-[#73cfff]/15">
              <Search size={15} className="shrink-0 text-[#8ec7ff]" />
              <input
                id="trade-globe-country"
                role="combobox"
                aria-expanded={isCountryListOpen}
                aria-controls="trade-globe-country-options"
                aria-autocomplete="list"
                value={countryQuery}
                onFocus={() => setIsCountryListOpen(true)}
                onChange={(event) => {
                  setCountryQuery(event.target.value);
                  setIsCountryListOpen(true);
                }}
                onKeyDown={handleSearchKeyDown}
                onBlur={() => window.setTimeout(() => setIsCountryListOpen(false), 120)}
                placeholder="搜索国家或 ISO3 代码"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-white outline-none placeholder:text-slate-500"
              />
              {focusCountry ? (
                <button type="button" onClick={clearCountry} aria-label="清除国家筛选" className="rounded p-1 text-slate-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8ec7ff]">
                  <X size={15} />
                </button>
              ) : (
                <ChevronDown size={15} className="shrink-0 text-slate-500" />
              )}
            </div>

            {isCountryListOpen && countrySuggestions.length > 0 && (
              <div
                id="trade-globe-country-options"
                role="listbox"
                className="absolute left-0 right-0 top-[calc(100%+7px)] z-40 max-h-64 overflow-y-auto rounded-xl border border-white/10 bg-[#091727] p-1.5 shadow-[0_18px_42px_rgba(0,0,0,0.5)]"
              >
                {countrySuggestions.map((country) => (
                  <button
                    key={country.code}
                    type="button"
                    role="option"
                    aria-selected={country.code === focusCountry}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectCountry(country)}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-slate-200 transition-colors hover:bg-[#163451] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8ec7ff]"
                  >
                    <span className="text-base leading-none">{country.flag}</span>
                    <span className="min-w-0 flex-1 truncate">{country.label}</span>
                    <span className="font-mono text-[11px] text-slate-500">{country.code}</span>
                  </button>
                ))}
              </div>
            )}
            {isCountryListOpen && countryQuery.trim() && countrySuggestions.length === 0 && (
              <div className="absolute left-0 right-0 top-[calc(100%+7px)] z-40 rounded-xl border border-white/10 bg-[#091727] px-3 py-3 text-xs text-slate-400 shadow-xl">
                没有匹配国家。试试中文名称或 ISO3 代码。
              </div>
            )}
          </div>

          <div className="mt-2.5 grid grid-cols-[1fr_112px] gap-2">
            <label className="flex h-9 items-center gap-2 rounded-lg border border-white/10 bg-black/15 px-2.5 text-[11px] text-slate-500">
              年份
              <select
                value={selectedYear}
                onChange={(event) => setYear(Number(event.target.value))}
                className="min-w-0 flex-1 appearance-none bg-transparent text-right text-xs font-semibold text-slate-200 outline-none"
                aria-label="选择年份"
              >
                {(availableYears.length ? availableYears : [selectedYear]).map((year) => (
                  <option key={year} value={year} className="bg-[#091727] text-white">{year}</option>
                ))}
              </select>
            </label>
            <label className="flex h-9 items-center gap-2 rounded-lg border border-white/10 bg-black/15 px-2.5 text-[11px] text-slate-500">
              <span className="sr-only">产品/部门</span>
              <select
                value={selectedProduct}
                onChange={(event) => setSelectedProduct(event.target.value)}
                className="min-w-0 flex-1 appearance-none bg-transparent text-right text-xs font-semibold text-slate-200 outline-none"
                aria-label="筛选产品或部门"
              >
                <option value="all" className="bg-[#091727] text-white">全部产品</option>
                {productOptions.map((product) => (
                  <option key={product} value={product} className="bg-[#091727] text-white">
                    {TRADE_PRODUCT_LABELS[product] || product}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex rounded-lg border border-white/10 bg-black/20 p-0.5" role="group" aria-label="贸易指标">
              {([
                ['emissions', '碳排放'],
                ['quantity', '出口量'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={metric === value}
                  onClick={() => setMetric(value)}
                  className={`rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8ec7ff] ${metric === value ? 'bg-[#163b59] text-[#c9edff]' : 'text-slate-500 hover:text-slate-200'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex rounded-lg border border-white/10 bg-black/20 p-0.5" role="group" aria-label="贸易方向">
              {([
                ['export', '出口'],
                ['both', '双向'],
                ['import', '进口'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={direction === value}
                  disabled={!focusCountry}
                  onClick={() => setDirection(value)}
                  title={focusCountry ? `${focusOption?.label || focusCountry}的${label}路线` : '先选择国家，再按方向筛选'}
                  className={`rounded-md px-2 py-1.5 text-[11px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8ec7ff] disabled:cursor-not-allowed disabled:opacity-35 ${direction === value ? 'bg-[#163b59] text-[#c9edff]' : 'text-slate-500 hover:text-slate-200'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-white/[0.07] pt-2.5 text-[11px] text-slate-500">
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              <MapPin size={12} className="shrink-0 text-[#8ec7ff]" />
              {focusOption ? `${focusOption.label} · ${focusCountry}` : '全球双边路线'}
            </span>
            <span className="shrink-0 tabular-nums text-slate-300">
              {visible ? `${visibleRoutes.length} 条路线` : '路线已隐藏'}
            </span>
          </div>
        </div>
      </div>

      {activeRoute && hoverPoint && (
        <div
          className="pointer-events-none absolute z-30 w-[min(430px,calc(100%-24px))] rounded-[22px] border border-[#dce5ed] bg-[#f4f8fc]/[0.97] p-4 text-[#172231] shadow-[0_22px_70px_rgba(0,0,0,0.34)] backdrop-blur-xl sm:p-5"
          style={{ left: cardLeft, top: cardTop, width: cardWidth }}
          aria-live="polite"
        >
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="min-w-0 truncate text-sm font-bold text-[#182331]">{productLabel}</div>
            <div className="shrink-0 rounded-full border border-[#dbe4ec] bg-white/75 px-2.5 py-1 text-[11px] font-semibold text-[#697586]">
              {selectedYear} · {metric === 'emissions' ? '隐含碳排放' : '出口量'}
            </div>
          </div>
          <div className="grid grid-cols-[66px_minmax(0,1fr)_66px] items-center gap-2.5 sm:gap-4">
            <div className="flex flex-col items-center gap-1.5">
              <ShareRing percent={activeRoute.exporterShare} color={EXPORT_COLOR} />
              <div className="max-w-full truncate text-xs font-bold text-[#1b2634]">
                {countryFlag(activeRoute.exporter)} {ISO3_TO_LABEL[activeRoute.exporter] || activeRoute.exporter}
              </div>
              <span className="text-[10px] text-[#8793a1]">出口占比</span>
            </div>
            <div className="min-w-0 text-center">
              <div className="mb-1 flex items-center justify-center text-[#8793a1]">
                <ArrowDownUp size={18} className="rotate-90" />
              </div>
              <div className="truncate text-[clamp(1.55rem,4vw,2.2rem)] font-extrabold leading-none tracking-tight text-[#172231] tabular-nums">
                {formatCompact(displayValue)}
              </div>
              <div className="mt-1 text-[11px] font-semibold text-[#7e8997]">
                {metric === 'emissions' ? 'kg CO₂e' : '吨'}
                {activeRoute.productShare !== null && (
                  <span className="ml-2 text-[#a1aab5]">产品占比 {Math.round(activeRoute.productShare)}%</span>
                )}
              </div>
              <div className="mt-2 border-t border-[#e1e7ed] pt-1.5 text-[10px] text-[#8a95a2]">
                {metric === 'emissions'
                  ? `出口量 ${formatCompact(secondaryValue)} 吨`
                  : `隐含碳排放 ${formatCompact(secondaryValue)} kg CO₂e`}
              </div>
            </div>
            <div className="flex flex-col items-center gap-1.5">
              <ShareRing percent={activeRoute.importerShare} color={IMPORT_COLOR} />
              <div className="max-w-full truncate text-xs font-bold text-[#1b2634]">
                {countryFlag(activeRoute.importer)} {ISO3_TO_LABEL[activeRoute.importer] || activeRoute.importer}
              </div>
              <span className="text-[10px] text-[#8793a1]">进口占比</span>
            </div>
          </div>
          {pinnedRouteId === activeRoute.id && (
            <div className="mt-3 text-center text-[10px] text-[#8793a1]">已固定 · 点击路线或按 Esc 关闭</div>
          )}
          <span className="sr-only">路线方向：{ISO3_TO_LABEL[activeRoute.exporter] || activeRoute.exporter}出口至{ISO3_TO_LABEL[activeRoute.importer] || activeRoute.importer}</span>
          <span className="sr-only">当前指标值 {formatCompact(activeValue)}</span>
        </div>
      )}

      {dataError && (
        <div role="alert" className="absolute bottom-5 left-5 z-30 max-w-[min(420px,calc(100%-40px))] rounded-xl border border-rose-300/20 bg-[#351d28]/90 px-4 py-3 text-xs text-rose-100 shadow-xl">
          贸易数据未能加载：{dataError}
        </div>
      )}
      {!dataLoading && !dataError && visible && visibleRoutes.length === 0 && (
        <div className="absolute bottom-5 left-5 z-20 rounded-xl border border-white/10 bg-[#071524]/85 px-3.5 py-2.5 text-xs text-slate-300 shadow-lg backdrop-blur-lg">
          当前筛选下没有可显示的双边路线。
        </div>
      )}
      {dataLoading && !loading && (
        <div className="absolute bottom-5 left-5 z-20 rounded-xl border border-white/10 bg-[#071524]/85 px-3.5 py-2.5 text-xs text-slate-300 shadow-lg backdrop-blur-lg">
          正在读取贸易数据…
        </div>
      )}
    </section>
  );
}
