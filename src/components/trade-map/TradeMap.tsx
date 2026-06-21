'use client';

import { useMemo, useRef, useEffect, useCallback, useState } from "react";
import * as d3 from "d3";
import { geoNaturalEarth1, geoPath, geoCentroid, geoGraticule } from "d3-geo";
import type { Feature, FeatureCollection, Geometry } from "geojson";
import {
  BarChart3, CalendarIcon, ChevronDown, Globe2, Minus, Move, Plus,
  TrendingUp, TrendingDown, ArrowUpDown, Package, Factory, ShoppingCart, Truck, Share2
} from "lucide-react";
import { useTradeStore } from "@/store/useTradeStore";
import { useAluminumData } from "@/components/providers/DataProvider";
import TradeMapFilters from "./TradeMapFilters";
import TradeStatistics from "./TradeStatistics";
import TradeMapExportStructurePanel from "./TradeMapExportStructurePanel";
import TradeMapChatWidget from "./TradeMapChatWidget";
import { ISO3_TO_LABEL } from "@/lib/iso3-labels";
import countryCentroids from "../../../public/data/country-centroids.json";

// ── Circular Progress Component ──────────────────────────────────────

const CircularProgress = ({ 
  percent, 
  color = "#0080ff", 
  size = 80, 
  strokeWidth = 8,
  bgColor = "#e2e8f0"
}: {
  percent: number;
  color?: string;
  size?: number;
  strokeWidth?: number;
  bgColor?: string;
}) => {
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const strokeDashoffset = circumference - (percent / 100) * circumference;
  const percentLabel = percent > 0 && percent < 1 ? '<1%' : `${Math.round(percent)}%`;

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <div className="absolute inset-0 rounded-full bg-white/50 blur-sm"></div>
      <svg width={size} height={size} className="transform -rotate-90 drop-shadow-sm">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={bgColor}
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          className="transition-all duration-500 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="text-lg font-bold text-gray-800" style={{ textShadow: '0 1px 1px rgba(255,255,255,0.8)' }}>
          {percentLabel}
        </span>
      </div>
    </div>
  );
};

interface PodiumItemData {
  rank: number;
  countryCode: string;
  country: string;
  flag: string;
  value: string;
  unit: string;
  percent: number;
}

interface TradePartnerPodiumProps {
  exportData: PodiumItemData[];
  importData: PodiumItemData[];
  showExport: boolean;
  showImport: boolean;
}

function PodiumItem({
  item,
  position,
}: {
  item: PodiumItemData;
  position: "first" | "second" | "third";
}) {
  const barColor = "#2f6fd6";
  const clampedPercent = Math.max(0, Math.min(item.percent, 100));
  const percentLabel = `${Math.round(item.percent)}%`;
  const labelInsideBar = clampedPercent >= 16;

  return (
    <div className="grid min-w-0 grid-cols-[24px_38px_minmax(76px,1fr)_96px] items-center gap-3 overflow-hidden rounded-2xl border border-slate-200/70 bg-[linear-gradient(180deg,#ffffff,#fbfdff)] px-4 py-3 shadow-[0_2px_8px_rgba(15,23,42,0.04)] transition-all duration-200 hover:border-sky-200 hover:shadow-[0_10px_28px_rgba(15,23,42,0.07)] sm:grid-cols-[24px_38px_minmax(76px,1fr)_minmax(88px,130px)_112px] sm:gap-3 sm:px-4 sm:py-4">
      <div className="w-5 shrink-0 text-left text-base font-extrabold text-slate-500">{item.rank}</div>
      <div className="shrink-0 text-[1.65rem] leading-none" aria-hidden="true">{item.flag}</div>
      <div className="min-w-0 truncate text-base font-bold text-slate-900 sm:text-[1.05rem]">{item.country}</div>
      <div
        className="relative col-span-4 order-last mt-1 h-7 min-w-0 overflow-hidden rounded-md border border-[#d8e4f2] bg-[#f1f5f9] shadow-[inset_0_1px_2px_rgba(148,163,184,0.12)] sm:order-none sm:col-span-1 sm:mt-0"
        aria-label={`${item.country} 占比 ${item.percent}%`}
      >
        <div
          className="absolute inset-y-0 left-0 rounded-md transition-[width] duration-700 ease-out"
          style={{ width: `${clampedPercent}%`, backgroundColor: barColor }}
        />
        <span
          className={`absolute inset-y-0 flex items-center font-mono text-[11px] font-semibold text-black`}
          style={{ left: labelInsideBar ? "0.75rem" : "1rem" }}
        >
          {percentLabel}
        </span>
      </div>
      <div className="min-w-0 whitespace-nowrap text-right text-base font-extrabold text-slate-900 sm:text-[1.02rem]">
        {Math.round(parseFloat(item.value))}
        <span className="ml-0.5 text-sm font-semibold text-slate-900">{item.unit}</span>
      </div>
    </div>
  );
}

function TradePartnerPodium({ exportData, importData, showExport, showImport }: TradePartnerPodiumProps) {
  const [type, setType] = useState(showExport ? "export" : "import");
  const data = type === "export" ? exportData : importData;

  const sortedData = useMemo(() => {
    return [...data].sort((a, b) => a.rank - b.rank);
  }, [data]);

  const positionMap = ["first", "second", "third"] as const;

  return (
    <section
      className="relative w-full overflow-visible rounded-[20px] border border-[rgba(120,140,180,0.18)] bg-white p-5 shadow-[0_18px_48px_rgba(37,72,128,0.12)] sm:p-6"
      aria-label="贸易伙伴排名"
    >
      <div className="mb-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-[1.125rem] font-extrabold tracking-[0.02em] text-slate-900">贸易伙伴</div>
        </div>

        <div
          className="flex shrink-0 rounded-xl bg-slate-100 p-1 shadow-[inset_0_0_0_1px_rgba(148,163,184,0.18)]"
          role="tablist"
          aria-label="贸易方向切换"
        >
          {showExport && (
            <button
              type="button"
              className={`rounded-[9px] px-4 py-2 text-sm font-bold transition-all ${
                type === "export"
                  ? "bg-white text-blue-600 shadow-[0_4px_12px_rgba(15,23,42,0.06)]"
                  : "text-slate-500"
              }`}
              onClick={() => setType("export")}
            >
              出口
            </button>
          )}
          {showImport && (
            <button
              type="button"
              className={`rounded-[9px] px-4 py-2 text-sm font-bold transition-all ${
                type === "import"
                  ? "bg-white text-blue-600 shadow-[0_4px_12px_rgba(15,23,42,0.06)]"
                  : "text-slate-500"
              }`}
              onClick={() => setType("import")}
            >
              进口
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-3">
        {sortedData.map((item, index) => (
          <PodiumItem
            key={item.countryCode}
            item={item}
            position={positionMap[index]}
          />
        ))}
      </div>
    </section>
  );
}

function getQuadraticBezierPoint(
  t: number,
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
): [number, number] {
  const x = (1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0];
  const y = (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1];
  return [x, y];
}

const MAP_ANIMATION_FRAME_MS = 1000 / 60;

// ── Table options for country panel ──────────────────────────────────

const ENGLISH_TO_CHINESE: Record<string, string> = {
  AL_BAUXITE: '铝土矿',
  AL_ALUMINA: '氧化铝',
  AL_PRIMARY: '原铝',
  AL_SECONDARY: '再生铝',
  AL_SCRAP_NEW: '新废铝',
  AL_SCRAP_OLD: '旧废铝',
  AL_SEMI_CAST: '铝铸件',
  AL_SEMI_EXTRUDED: '铝挤压材',
  AL_SEMI_SHEET: '铝板片带材',
  AL_SEMI_FOIL: '铝箔',
  AL_SEMI_FORGING: '铝锻件',
  AL_SEMI_WIRE: '铝线材',
  AL_SEMI_CONDUCTOR: '铝导体',
  AL_SEMI_POWDER: '铝粉',
  'Machinery Equipment': '机械设备',
  'Electrical Engineering': '电气设备',
  Transportation: '交通运输',
  'Building Construction': '建筑业',
  'Consumer Durables': '耐用消费品',
  'Containers Packaging': '容器包装',
  Others: '其他',
};

const TABLE_OPTIONS = [
  { value: "table3", label: "生产结构", icon: Factory },
  { value: "table4", label: "消费结构", icon: ShoppingCart },
  { value: "table5", label: "出口结构", icon: TrendingUp },
  { value: "table6", label: "双边出口碳排放", icon: Truck },
] as const;

type TableKey = (typeof TABLE_OPTIONS)[number]["value"];

// ── GeoJSON constants ────────────────────────────────────────────────

const COUNTRY_LABELS: Array<{ name: string; code: string; offset?: [number, number] }> = [
  { name: "United States of America", code: "USA" },
  { name: "Canada", code: "CAN", offset: [0, -8] },
  { name: "Germany", code: "DEU", offset: [0, -6] },
  { name: "Italy", code: "ITA", offset: [0, 6] },
  { name: "United Arab Emirates", code: "ARE", offset: [0, -10] },
  { name: "China", code: "CHN", offset: [0, 0] },
  { name: "Japan", code: "JPN", offset: [6, -2] },
  { name: "South Korea", code: "KOR", offset: [0, -6] },
  { name: "India", code: "IND", offset: [0, 0] },
  { name: "Malaysia", code: "MYS", offset: [0, 0] },
  { name: "Thailand", code: "THA", offset: [0, 0] },
  { name: "Australia", code: "AUS", offset: [0, 0] },
  { name: "Russia", code: "RUS", offset: [15, -5] },
];

const flowColors = ["#0080ff", "#00a8ff", "#0066cc", "#3399ff", "#0052a3", "#4da6ff"];
const flowGlowColors = [
  ["rgba(0,128,255,0.9)", "rgba(0,168,255,0.7)"],
  ["rgba(51,153,255,0.9)", "rgba(0,184,255,0.7)"],
  ["rgba(0,102,204,0.9)", "rgba(77,166,255,0.7)"],
];

const GLOBAL_COVERAGE_REGIONS: Array<{ name: string; countries: string[]; limit: number }> = [
  {
    name: "Asia",
    countries: [
      "CHN", "JPN", "KOR", "IND", "IDN",
      "MYS", "THA", "VNM", "SGP", "SAU",
      "TUR", "ARE", "ISR", "PAK", "PHL"
    ],
    limit: 10
  },
  {
    name: "Europe",
    countries: [
      "DEU", "GBR", "FRA", "ITA", "ESP",
      "NLD", "CHE", "POL", "SWE", "NOR",
      "BEL", "AUT", "RUS", "UKR", "CZE"
    ],
    limit: 10
  },
  {
    name: "North America",
    countries: ["USA", "CAN", "MEX"],
    limit: 10
  },
  {
    name: "South America",
    countries: ["BRA", "ARG", "CHL", "PER", "COL", "VEN", "ECU"],
    limit: 10
  },
  {
    name: "Africa",
    countries: [
      "ZAF", "EGY", "NGA", "MAR", "KEN",
      "ETH", "DZA", "GHA", "TZN", "AGO",
      "CMR", "CIV", "SEN", "UGA", "TUN"
    ],
    limit: 10
  },
  {
    name: "Oceania",
    countries: ["AUS", "NZL"],
    limit: 10
  },
];

const GLOBAL_FLOW_LIMIT = 100;
const GLOBAL_MIN_REGION_COVERAGE = 6;
const GLOBAL_PANEL_LABEL = "全球";
const GLOBAL_PANEL_CODE = "GLOBAL";
const EXCLUDED_ROUTE_COUNTRIES = new Set(["HKG", "MAC"]);

// ── ISO3 → flag emoji mapping ──────────────────────────────────────

const ISO3_TO_FLAG: Record<string, string> = {
  ABW: "🇦🇼", AFG: "🇦🇫", AGO: "🇦🇴", AIA: "🇦🇮", ALB: "🇦🇱",
  AND: "🇦🇩", ARE: "🇦🇪", ARG: "🇦🇷", ARM: "🇦🇲", ASM: "🇦🇸",
  ATA: "🇦🇶", ATF: "🇹🇫", ATG: "🇦🇬", AUS: "🇦🇺", AUT: "🇦🇹",
  AZE: "🇦🇿", BDI: "🇧🇮", BEL: "🇧🇪", BEN: "🇧🇯", BFA: "🇧🇫",
  BGD: "🇧🇩", BGR: "🇧🇬", BHR: "🇧🇭", BHS: "🇧🇸", BIH: "🇧🇦",
  BLM: "🇧🇱", BLR: "🇧🇾", BLZ: "🇧🇿", BMU: "🇧🇲", BOL: "🇧🇴", BRA: "🇧🇷",
  BRB: "🇧🇧", BRN: "🇧🇳", BTN: "🇧🇹", BWA: "🇧🇼", CAF: "🇨🇫",
  CAN: "🇨🇦", CHE: "🇨🇭", CHL: "🇨🇱", CHN: "🇨🇳", CIV: "🇨🇮",
  CMR: "🇨🇲", COD: "🇨🇩", COG: "🇨🇬", COK: "🇨🇰", COL: "🇨🇴",
  COM: "🇰🇲", CPV: "🇨🇻", CRI: "🇨🇷", CUB: "🇨🇺", CUW: "🇨🇼",
  CYM: "🇰🇾", CYP: "🇨🇾", CZE: "🇨🇿", DEU: "🇩🇪", DJI: "🇩🇯",
  DMA: "🇩🇲", DNK: "🇩🇰", DOM: "🇩🇴", DZA: "🇩🇿", ECU: "🇪🇨",
  EGY: "🇪🇬", ERI: "🇪🇷", ESP: "🇪🇸", EST: "🇪🇪", ETH: "🇪🇹",
  FIN: "🇫🇮", FJI: "🇫🇯", FLK: "🇫🇰", FRO: "🇫🇴", FSM: "🇫🇲",
  GAB: "🇬🇦", GBR: "🇬🇧", GEO: "🇬🇪", GHA: "🇬🇭", GIB: "🇬🇮",
  GIN: "🇬🇳", GMB: "🇬🇲", GNB: "🇬🇼", GNQ: "🇬🇶", GRC: "🇬🇷",
  GRD: "🇬🇩", GRL: "🇬🇱", GTM: "🇬🇹", GUM: "🇬🇺", GUY: "🇬🇾",
  HKG: "🇭🇰", HMD: "🇭🇲", HND: "🇭🇳", HRV: "🇭🇷", HTI: "🇭🇹",
  HUN: "🇭🇺", IDN: "🇮🇩", IND: "🇮🇳", IOT: "🇮🇴", IRL: "🇮🇪",
  IRN: "🇮🇷", IRQ: "🇮🇶", ISL: "🇮🇸", ISR: "🇮🇱", ITA: "🇮🇹",
  JAM: "🇯🇲", JOR: "🇯🇴", JPN: "🇯🇵", KAZ: "🇰🇿", KEN: "🇰🇪",
  KGZ: "🇰🇬", KHM: "🇰🇭", KIR: "🇰🇮", KNA: "🇰🇳", KOR: "🇰🇷",
  KWT: "🇰🇼", LAO: "🇱🇦", LBN: "🇱🇧", LBR: "🇱🇷", LBY: "🇱🇾",
  LCA: "🇱🇨", LKA: "🇱🇰", LSO: "🇱🇸", LTU: "🇱🇹", LUX: "🇱🇺",
  LVA: "🇱🇻", MAC: "🇲🇴", MAR: "🇲🇦", MDA: "🇲🇩", MDG: "🇲🇬",
  MDV: "🇲🇻", MEX: "🇲🇽", MHL: "🇲🇭", MKD: "🇲🇰", MLI: "🇲🇱",
  MLT: "🇲🇹", MMR: "🇲🇲", MNE: "🇲🇪", MNG: "🇲🇳", MNP: "🇲🇵",
  MOZ: "🇲🇿", MRT: "🇲🇷", MSR: "🇲🇸", MUS: "🇲🇺", MWI: "🇲🇼",
  MYS: "🇲🇾", NAM: "🇳🇦", NCL: "🇳🇨", NER: "🇳🇪", NFK: "🇳🇫",
  NGA: "🇳🇬", NIC: "🇳🇮", NLD: "🇳🇱", NOR: "🇳🇴", NPL: "🇳🇵",
  NRU: "🇳🇷", NZL: "🇳🇿", OMN: "🇴🇲", PAK: "🇵🇰", PAN: "🇵🇦",
  PER: "🇵🇪", PHL: "🇵🇭", PLW: "🇵🇼", PNG: "🇵🇬", POL: "🇵🇱",
  PRK: "🇰🇵", PRT: "🇵🇹", PRY: "🇵🇾", PSE: "🇵🇸", PYF: "🇵🇫",
  QAT: "🇶🇦", ROU: "🇷🇴", RUS: "🇷🇺", RWA: "🇷🇼", SAU: "🇸🇦",
  SDN: "🇸🇩", SEN: "🇸🇳", SGP: "🇸🇬", SHN: "🇸🇭", SLB: "🇸🇧",
  SLE: "🇸🇱", SLV: "🇸🇻", SMR: "🇸🇲", SOM: "🇸🇴", SPM: "🇵🇲",
  SRB: "🇷🇸", SSD: "🇸🇸", STP: "🇸🇹", SUR: "🇸🇷", SVK: "🇸🇰",
  SVN: "🇸🇮", SWE: "🇸🇪", SWZ: "🇸🇿", SXM: "🇸🇽", SYC: "🇸🇨",
  SYR: "🇸🇾", TCA: "🇹🇨", TCD: "🇹🇩", TGO: "🇹🇬", THA: "🇹🇭",
  TJK: "🇹🇯", TKM: "🇹🇲", TLS: "🇹🇱", TON: "🇹🇴", TTO: "🇹🇹",
  TUN: "🇹🇳", TUR: "🇹🇷", TUV: "🇹🇻", TZA: "🇹🇿", UGA: "🇺🇬",
  UKR: "🇺🇦", UMI: "🇺🇲", URY: "🇺🇾", USA: "🇺🇸", UZB: "🇺🇿",
  VAT: "🇻🇦", VCT: "🇻🇨", VEN: "🇻🇪", VGB: "🇻🇬", VNM: "🇻🇳",
  VUT: "🇻🇺", WLF: "🇼🇫", WSM: "🇼🇸", YEM: "🇾🇪", ZAF: "🇿🇦",
  ZMB: "🇿🇲", ZWE: "🇿🇼",
};

function findCountryByName(features: Array<Feature<Geometry, Record<string, unknown>>>, name: string) {
  return features.find((f) =>
    f.properties?.name === name || f.properties?.name_long === name ||
    f.properties?.NAME === name || f.properties?.NAME_LONG === name ||
    (f.properties as Record<string, string>)?.name?.includes(name.split(" ")[0]) ||
    (f.properties as Record<string, string>)?.NAME?.includes(name.split(" ")[0])
  );
}

function getFeatureIso(f: Feature<Geometry, Record<string, unknown>>) {
  const p = f.properties || {};
  const code = String(p.ISO_A3 || p.ADM0_A3 || p.SOV_A3 || p.ADM0_ISO || "");
  return code === "-99" ? String(p.ADM0_A3 || p.SOV_A3 || "") : code;
}

function getFeatureName(f: Feature<Geometry, Record<string, unknown>>) {
  const p = f.properties || {};
  return String(p.NAME_EN || p.NAME_LONG || p.NAME || p.ADMIN || "Selected country");
}

type CountryCentroidMap = Record<string, { lat: number; lng: number }>;

function getProjectedCountryPoint(
  iso: string,
  feature: Feature<Geometry, Record<string, unknown>>,
  projection: d3.GeoProjection,
) {
  const fallback = projection(geoCentroid(feature));
  const centroid = (countryCentroids as CountryCentroidMap)[iso];

  if (!centroid) return fallback;

  return projection([centroid.lng, centroid.lat]) || fallback;
}

/** Render country labels with collision avoidance */
type CountryMetricBadge = {
  iso: string;
  title: string;
  value: string;
  accentColor: string;
};

function renderCountryLabels(
  labelGroup: d3.Selection<SVGGElement, unknown, any, any>,
  projection: d3.GeoProjection,
  isoMap: Map<string, Feature<Geometry, Record<string, unknown>>>,
  activeCountryCodes: Set<string>,
  selectedMetricBadge?: CountryMetricBadge | null,
) {
  labelGroup.selectAll("*").remove();

  interface LabelInfo {
    iso: string;
    x: number;
    y: number;
    ox: number;
    oy: number;
    flag: string;
  }

  const labels: LabelInfo[] = [];

  activeCountryCodes.forEach(iso => {
    if (selectedMetricBadge?.iso === iso) return;
    const f = isoMap.get(iso);
    if (!f) return;
    const centroid = getProjectedCountryPoint(iso, f, projection);
    if (!centroid) return;
    const [cx, cy] = centroid;
    const flag = ISO3_TO_FLAG[iso] || "";
    const labelInfo = COUNTRY_LABELS.find(c => c.code === iso);
    const ox = labelInfo?.offset?.[0] || 0;
    const oy = labelInfo?.offset?.[1] || 0;
    labels.push({ iso, x: cx + ox, y: cy + oy, ox, oy, flag });
  });

  // Sort left-to-right for deterministic collision resolution
  labels.sort((a, b) => a.x - b.x);

  const PILL_W = 52; // approximate pill width in px
  const PILL_H = 26; // approximate pill height in px
  const STEP = 28;   // vertical offset step

  // Resolve collisions with greedy vertical stacking
  for (let i = 0; i < labels.length; i++) {
    let dir = 1; // alternate direction: 1 = down, -1 = up
    let attempt = 0;
    while (attempt < 10) {
      let collides = false;
      for (let j = 0; j < i; j++) {
        const dx = Math.abs(labels[i].x - labels[j].x);
        const dy = Math.abs(labels[i].y - labels[j].y);
        if (dx < PILL_W && dy < PILL_H) {
          collides = true;
          break;
        }
      }
      if (!collides) break;
      labels[i].y += dir * STEP * (Math.floor(attempt / 2) + 1);
      dir *= -1;
      attempt++;
    }
  }

  labels.forEach(({ iso, x, y, flag }) => {
    const g = labelGroup.append("g")
      .attr("transform", `translate(${x}, ${y})`)
      .style("pointer-events", "none");

    const labelText = flag ? `${flag} ${iso}` : iso;
    const bgWidth = flag ? 50 : 36;

    g.append("rect")
      .attr("x", -bgWidth / 2)
      .attr("y", -10)
      .attr("width", bgWidth)
      .attr("height", 20)
      .attr("rx", 10)
      .attr("ry", 10)
      .attr("fill", "rgba(255,255,255,0.88)")
      .attr("stroke", "rgba(100,150,200,0.3)")
      .attr("stroke-width", 0.5);

    g.append("text")
      .attr("text-anchor", "middle")
      .attr("dominant-baseline", "middle")
      .attr("font-size", flag ? "10px" : "9px")
      .attr("font-weight", "700")
      .attr("fill", "#475569")
      .attr("letter-spacing", "0.03em")
      .text(labelText);
  });

  if (selectedMetricBadge) {
    const feature = isoMap.get(selectedMetricBadge.iso);
    const centroid = feature ? getProjectedCountryPoint(selectedMetricBadge.iso, feature, projection) : null;
    if (!centroid) return;

    const [cx, cy] = centroid;
    const labelInfo = COUNTRY_LABELS.find(c => c.code === selectedMetricBadge.iso);
    const defaultOffsetX = cx > 640 ? -115 : 115;
    const offsetX = labelInfo?.offset?.[0] ? labelInfo.offset[0] * 3.5 : defaultOffsetX;
    const offsetY = labelInfo?.offset?.[1] ? labelInfo.offset[1] * 2 : -18;
    const x = cx + offsetX;
    const y = cy + offsetY;
    const flag = ISO3_TO_FLAG[selectedMetricBadge.iso] || "";
    const cardWidth = 228;
    const cardHeight = 36;
    const innerPadding = 10;
    const contentWidth = cardWidth - innerPadding * 2;
    const columnWidth = contentWidth / 3;
    const leftColumnCenter = -cardWidth / 2 + innerPadding + columnWidth / 2;
    const middleColumnCenter = leftColumnCenter + columnWidth;
    const rightColumnCenter = middleColumnCenter + columnWidth;
    const textY = 1;

    const g = labelGroup.append("g")
      .attr("transform", `translate(${x}, ${y})`)
      .style("pointer-events", "none");

    // 连接线
    g.append("line")
      .attr("x1", defaultOffsetX > 0 ? -cardWidth / 2 + 8 : cardWidth / 2 - 8)
      .attr("y1", cardHeight / 2 - 9)
      .attr("x2", -offsetX * 0.5)
      .attr("y2", -offsetY * 0.5)
      .attr("stroke", selectedMetricBadge.accentColor)
      .attr("stroke-width", 1.3)
      .attr("stroke-opacity", 0.55);

    // 主卡片 - 简洁玻璃效果
    g.append("rect")
      .attr("x", -cardWidth / 2)
      .attr("y", -cardHeight / 2)
      .attr("width", cardWidth)
      .attr("height", cardHeight)
      .attr("rx", 12)
      .attr("ry", 12)
      .attr("fill", "rgba(255, 255, 255, 0.82)")
      .attr("stroke", selectedMetricBadge.accentColor)
      .attr("stroke-width", 1.3)
      .attr("filter", "url(#ls)");

    // 国家标识（左）
    g.append("text")
      .attr("x", leftColumnCenter)
      .attr("y", textY)
      .attr("text-anchor", "middle")
      .attr("dominant-baseline", "middle")
      .attr("font-size", "11px")
      .attr("font-weight", "700")
      .attr("fill", selectedMetricBadge.accentColor)
      .text(flag ? `${flag} ${selectedMetricBadge.iso}` : selectedMetricBadge.iso);

    // 产品名称（中间区域）
    g.append("text")
      .attr("x", middleColumnCenter)
      .attr("y", textY)
      .attr("text-anchor", "middle")
      .attr("dominant-baseline", "middle")
      .attr("font-size", "11px")
      .attr("font-weight", "600")
      .attr("fill", "#4b5563")
      .text(selectedMetricBadge.title.length > 8 ? `${selectedMetricBadge.title.slice(0, 8)}..` : selectedMetricBadge.title);

    // 数值（右）
    g.append("text")
      .attr("x", rightColumnCenter)
      .attr("y", textY)
      .attr("text-anchor", "middle")
      .attr("dominant-baseline", "middle")
      .attr("font-size", "11px")
      .attr("font-weight", "700")
      .attr("fill", "#0f172a")
      .text(selectedMetricBadge.value);
  }
}

function buildIsoMap(features: Array<Feature<Geometry, Record<string, unknown>>>) {
  const map = new Map<string, Feature<Geometry, Record<string, unknown>>>();
  features.forEach(f => {
    const iso = getFeatureIso(f);
    if (iso && iso !== "-99" && iso !== "") map.set(iso, f);
  });
  return map;
}

// ── D3 helpers ───────────────────────────────────────────────────────

function sampleQuadraticCurve(start: [number, number], control: [number, number], end: [number, number], steps = 42) {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([
      (1 - t) * (1 - t) * start[0] + 2 * (1 - t) * t * control[0] + t * t * end[0],
      (1 - t) * (1 - t) * start[1] + 2 * (1 - t) * t * control[1] + t * t * end[1],
    ]);
  }
  return pts;
}

function createRibbonPath(points: Array<[number, number]>, baseWidth: number) {
  if (points.length < 3) return "";
  const left: Array<[number, number]> = [];
  const right: Array<[number, number]> = [];
  const bodyEnd = points.length - 3;
  for (let i = 0; i <= bodyEnd; i++) {
    const cur = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const tx = next[0] - prev[0], ty = next[1] - prev[1];
    const len = Math.max(Math.hypot(tx, ty), 0.001);
    const nx = -ty / len, ny = tx / len;
    const taper = 1 - i / (bodyEnd + 1);
    const w = Math.max(baseWidth * (0.42 + taper * 0.72), 2.4);
    left.push([cur[0] + nx * w, cur[1] + ny * w]);
    right.push([cur[0] - nx * w, cur[1] - ny * w]);
  }
  const tip = points[points.length - 1];
  const preTip = points[points.length - 2];
  const tail = points[Math.max(0, bodyEnd)];
  const dx = tip[0] - tail[0], dy = tip[1] - tail[1];
  const dl = Math.max(Math.hypot(dx, dy), 0.001);
  const nx = -dy / dl, ny = dx / dl;
  const arrowW = Math.max(baseWidth * 1.7, 5);
  const al: [number, number] = [preTip[0] + nx * arrowW, preTip[1] + ny * arrowW];
  const ar: [number, number] = [preTip[0] - nx * arrowW, preTip[1] - ny * arrowW];
  return [
    `M ${left[0][0]} ${left[0][1]}`,
    ...left.slice(1).map(([x, y]) => `L ${x} ${y}`),
    `L ${al[0]} ${al[1]}`, `L ${tip[0]} ${tip[1]}`, `L ${ar[0]} ${ar[1]}`,
    ...right.reverse().map(([x, y]) => `L ${x} ${y}`), "Z",
  ].join(" ");
}

function fmtEmissions(v?: number) {
  const n = v ?? 0;
  if (n >= 1e12) return `${(n / 1e12).toFixed(2)}万亿`;
  if (n >= 1e8) return `${(n / 1e8).toFixed(2)}亿`;
  if (n >= 1e4) return `${(n / 1e4).toFixed(2)}万`;
  return n.toFixed(2);
}

function formatChineseMass(num: number) {
  if (num === 0 || num < 1) return "0";
  if (num >= 1e12) return `${Math.round(num / 1e12)}万亿`;
  if (num >= 1e8) return `${Math.round(num / 1e8)}亿`;
  if (num >= 1e4) return `${Math.round(num / 1e4)}万`;
  return `${Math.round(num)}`;
}

function formatChineseQuantity(num: number) {
  if (num === 0 || num < 1) return "0";
  if (num >= 1e12) return `${Math.round(num / 1e12)}万亿`;
  if (num >= 1e8) return `${Math.round(num / 1e8)}亿`;
  if (num >= 1e4) return `${Math.round(num / 1e4)}万`;
  return `${Math.round(num)}`;
}

function formatChineseMassCompact(num: number) {
  if (num === 0 || num < 1) return "0";
  if (num >= 1e12) return `${(num / 1e12).toFixed(1)}万亿`;
  if (num >= 1e8) return `${(num / 1e8).toFixed(1)}亿`;
  if (num >= 1e4) return `${(num / 1e4).toFixed(1)}万`;
  return `${num.toFixed(1)}`;
}

function formatChineseQuantityCompact(num: number) {
  if (num === 0 || num < 1) return "0";
  if (num >= 1e12) return `${(num / 1e12).toFixed(1)}万亿`;
  if (num >= 1e8) return `${(num / 1e8).toFixed(1)}亿`;
  if (num >= 1e4) return `${(num / 1e4).toFixed(1)}万`;
  return `${num.toFixed(1)}`;
}

function formatEmissionsByUnit(num: number, unit: 'ton' | 'kg') {
  const normalized = unit === 'ton' ? num / 1000 : num;
  const formatted = formatChineseMass(normalized);
  return `${formatted}${unit === 'ton' ? '吨' : '千克'}`;
}

function formatEmissionsByUnitCompact(num: number, unit: 'ton' | 'kg') {
  const normalized = unit === 'ton' ? num / 1000 : num;
  const formatted = formatChineseMassCompact(normalized);
  return `${formatted}${unit === 'ton' ? '吨' : '千克'}`;
}

type PanelRow = { label: string; value: string; type?: 'metric' | 'partners' };

type PartnerPanelItem = {
  countryCode: string;
  countryName: string;
  value: number;
  percentage: number;
};

type PartnerPanelData = {
  tradeDirection: 'export' | 'import' | 'both';
  selectedDataField: 'emissions' | 'quantity';
  viewMode: 'single' | 'all';
  selectedCommodity: string;
  selectedCommodityLabel: string;
  metricLabel: string;
  exportCount: number;
  importCount: number;
  exportPartners: PartnerPanelItem[];
  importPartners: PartnerPanelItem[];
};

// ── Aggregated flow for map rendering ────────────────────────────────

interface ProductDetail { qty: number; emissions: number; }

interface AggFlow {
  exporter: string;
  importer: string;
  totalQty: number;
  totalEmissions: number;
  products: string[];
  /** Per-product breakdown so hover card can show filtered values */
  productBreakdown: Record<string, ProductDetail>;
  /** Get active value based on selected field */
  getActiveValue: () => number;
  /** Get active product value based on selected field */
  getActiveProductValue: (productId: string) => number;
}

type AnimatedFlowIcon = {
  delay: number;
  duration: number;
  fx: number;
  fy: number;
  movingIcon: d3.Selection<SVGGElement, unknown, any, any>;
  mx: number;
  my: number;
  startTime: number | null;
  tx: number;
  ty: number;
  maxOpacity: number;
};

type FlowTier = 'large' | 'medium' | 'small' | 'tiny';

const TIER_COLORS: Record<FlowTier, { primary: string; secondary: string; glow: string }> = {
  large: { primary: '#dc2626', secondary: '#ef4444', glow: '#fca5a5' },
  medium: { primary: '#eab308', secondary: '#facc15', glow: '#fef08a' },
  small: { primary: '#2563eb', secondary: '#3b82f6', glow: '#93c5fd' },
  tiny: { primary: '#64748b', secondary: '#94a3b8', glow: '#cbd5e1' },
};

function isSelectedCountryIso(selectedIso: string | undefined, iso: string) {
  return (selectedIso === "CHN" && (iso === "CHN" || iso === "TWN")) || selectedIso === iso;
}

function calculateLineWidth(
  value: number,
  minValue: number,
  maxValue: number,
  minWidth: number = 0.8,
  maxWidth: number = 8.0,
  scale: 'linear' | 'sqrt' | 'log' = 'sqrt'
): number {
  if (value <= 0 || maxValue <= minValue) return minWidth;
  if (value >= maxValue) return maxWidth;

  let normalized: number;
  switch (scale) {
    case 'linear':
      normalized = (value - minValue) / (maxValue - minValue);
      break;
    case 'sqrt': {
      const minSqrt = Math.sqrt(minValue);
      const maxSqrt = Math.sqrt(maxValue);
      normalized = (Math.sqrt(value) - minSqrt) / (maxSqrt - minSqrt);
      break;
    }
    case 'log': {
      const minLog = Math.log10(minValue);
      const maxLog = Math.log10(maxValue);
      normalized = (Math.log10(value) - minLog) / (maxLog - minLog);
      break;
    }
    default:
      normalized = (value - minValue) / (maxValue - minValue);
  }

  const width = minWidth + normalized * (maxWidth - minWidth);
  return Math.max(minWidth, Math.min(maxWidth, width));
}

function getFlowTier(activeValue: number, selectedDataField: 'emissions' | 'quantity'): FlowTier {
  if (selectedDataField === 'emissions') {
    if (activeValue >= 1e10) return 'large';
    if (activeValue >= 1e9) return 'medium';
    if (activeValue >= 3e8) return 'small';
    return 'tiny';
  }

  if (activeValue >= 1e8) return 'large';
  if (activeValue >= 1e7) return 'medium';
  if (activeValue >= 3e6) return 'small';
  return 'tiny';
}

function getFlowVisualWeight(tier: FlowTier, activeValue: number, minValue: number, maxValue: number) {
  const effectiveMin = Math.max(minValue, maxValue * 0.01, 1);
  const widthValue = Math.max(activeValue, effectiveMin);

  return {
    // Width is a single continuous scale; color tiers do not change the sizing rule.
    lineWidth: calculateLineWidth(widthValue, effectiveMin, maxValue, 0.6, 5.0, 'log'),
    iconSize: 16,
    markerRadius: 4,
    colorOpacity: tier === 'large' ? 1.0 : tier === 'medium' ? 0.85 : tier === 'small' ? 0.7 : 0.6,
    duration: tier === 'large' ? 1800 : tier === 'medium' ? 2600 : tier === 'small' ? 3400 : 4000,
    dashArray: tier === 'large' || tier === 'medium' ? '' : tier === 'small' ? '8,6' : '5,5',
  };
}

function getFlowPathGeometry(
  fx: number,
  fy: number,
  tx: number,
  ty: number,
  tier: FlowTier
) {
  const dx = tx - fx, dy = ty - fy;
  const curv = tier === 'large' || tier === 'medium' ? 0 : 0.28;
  const mx = (fx + tx) / 2 - dy * curv;
  const my = (fy + ty) / 2 + dx * curv;
  const pathD = curv === 0 ? `M ${fx} ${fy} L ${tx} ${ty}` : `M ${fx} ${fy} Q ${mx} ${my} ${tx} ${ty}`;
  const ax = curv === 0 ? (fx + tx) / 2 : (fx + tx + mx) / 3;
  const ay = curv === 0 ? (fy + ty) / 2 : (fy + ty + my) / 3;

  return { ax, ay, dx, dy, mx, my, pathD };
}

function getArrowPath(tier: FlowTier, arrowSize: number) {
  if (tier === 'small' || tier === 'tiny') {
    return `M0,-${arrowSize/1.5} L${arrowSize * 0.9},0 L0,${arrowSize/1.5} L${arrowSize * 0.2},0 Z`;
  }

  return `M0,-${arrowSize/2} L${arrowSize * 1.2},0 L0,${arrowSize/2} L${arrowSize * 0.3},0 Z`;
}

// =====================================================================
//  Component
// =====================================================================

export default function TradeMap() {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const hoverCardRef = useRef<HTMLDivElement>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const zoomTransformRef = useRef(d3.zoomIdentity);
  const countryPathsRef = useRef<d3.Selection<SVGPathElement, Feature<Geometry, Record<string, unknown>>, SVGGElement, unknown> | null>(null);
  const animationFrameIdRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const mapInitializedRef = useRef(false);
  const flowGroupRef = useRef<d3.Selection<SVGGElement, unknown, any, any> | null>(null);
  const projectionRef = useRef<d3.GeoProjection | null>(null);
  const isoMapRef = useRef<Map<string, Feature<Geometry, Record<string, unknown>>> | null>(null);
  const viewportRef = useRef<d3.Selection<SVGGElement, unknown, null, undefined> | null>(null);
  const countriesRef = useRef<FeatureCollection<Geometry, Record<string, unknown>> | null>(null);
  const labelGroupRef = useRef<d3.Selection<SVGGElement, unknown, any, any> | null>(null);

  const [hoverCard, setHoverCard] = useState<{ flow: AggFlow; x: number; y: number } | null>(null);
  const [selectedCountry, setSelectedCountry] = useState<{ iso3: string; name: string } | null>({ iso3: 'CHN', name: 'China' });
  const [isGlobalView, setIsGlobalView] = useState(false);
  const [countryTable, setCountryTableRaw] = useState<TableKey>("table6");
  const [searchCountryCode, setSearchCountryCode] = useState<string>("");

  // Filter states for TradeMapFilters
  const [selectedExporter, setSelectedExporter] = useState<string | null>(null);
  const [selectedImporter, setSelectedImporter] = useState<string | null>(null);
  const [tradeDirection, setTradeDirection] = useState<'export' | 'import' | 'both'>('both');
  const [selectedCommodity, setSelectedCommodity] = useState<string>('Transportation');
  const [selectedDataField, setSelectedDataField] = useState<'emissions' | 'quantity'>('emissions');
  const [selectedEmissionsUnit, setSelectedEmissionsUnit] = useState<'ton' | 'kg'>('ton');
  const setCountryTable = useCallback((table: TableKey) => {
    setCountryTableRaw(table);
    setSelectedCommodity('all');
  }, []);
  const handleExporterChange = useCallback((value: string | null) => {
    if (value) {
      setIsGlobalView(false);
      setSelectedCountry({ iso3: value, name: ISO3_TO_LABEL[value] || value });
    }
    setSelectedExporter(value);
  }, []);
  const handleImporterChange = useCallback((value: string | null) => {
    if (value) {
      setIsGlobalView(false);
      setSelectedCountry({ iso3: value, name: ISO3_TO_LABEL[value] || value });
    }
    setSelectedImporter(value);
  }, []);

  // Listen for country selection events from filters
  useEffect(() => {
    const handleCountrySelect = (event: CustomEvent<string>) => {
      const countryCode = event.detail;
      // Use ISO3_TO_LABEL to find country name
      if (ISO3_TO_LABEL[countryCode]) {
        setIsGlobalView(false);
        setSelectedCountry({ iso3: countryCode, name: ISO3_TO_LABEL[countryCode] });
      }
    };

    window.addEventListener('country-select', handleCountrySelect as EventListener);
    return () => {
      window.removeEventListener('country-select', handleCountrySelect as EventListener);
    };
  }, []);

  // Sync selectedCountry from filter dropdowns (for side panel display)
  // When exporter/importer filters are used, update the side panel to show that country
  const selectedCountryRef = useRef(selectedCountry);
  const { selectedYear, setYear } = useTradeStore();

  const {
    productionDataAll,
    tradeDataAll,
    prodStructureDataAll,
    consStructureDataAll,
    exportStructureDataAll,
    bilateralFlowsAll,
  } = useAluminumData();

  useEffect(() => {
    setHoverCard(null);
  }, [
    countryTable,
    selectedCommodity,
    selectedDataField,
    selectedYear,
    selectedExporter,
    selectedImporter,
    tradeDirection,
  ]);

  const selectedCountryMetricBadge: CountryMetricBadge | null = (() => {
    if (!selectedCountry?.iso3) return null;

    if (countryTable === "table5") {
      const rows = exportStructureDataAll.filter(
        row => row.location_code === selectedCountry.iso3 && row.year === selectedYear,
      );
      if (!rows.length) return null;

      const targetRow = selectedCommodity !== "all"
        ? rows.find(row => row["product_id / sector"] === selectedCommodity) ?? null
        : null;

      const totalEmissions = rows.reduce((sum, row) => sum + row.embodied_exports_kgco2e, 0);
      const totalQty = rows.reduce((sum, row) => sum + row.export_qty_eq_t, 0);
      const badgeValue = selectedDataField === "emissions"
        ? formatEmissionsByUnitCompact(targetRow?.embodied_exports_kgco2e ?? totalEmissions, selectedEmissionsUnit)
        : `${formatChineseQuantityCompact(targetRow?.export_qty_eq_t ?? totalQty)}吨`;
      const title = targetRow
        ? ENGLISH_TO_CHINESE[targetRow["product_id / sector"]] || targetRow["product_id / sector"]
        : "全部产品";

      return {
        iso: selectedCountry.iso3,
        title,
        value: badgeValue,
        accentColor: selectedDataField === "emissions" ? "#0ea5e9" : "#14b8a6",
      };
    }

    if (countryTable === "table3") {
      const rows = prodStructureDataAll.filter(
        row => row.location_code === selectedCountry.iso3 && row.year === selectedYear,
      );
      if (!rows.length) return null;

      const targetRow = selectedCommodity !== "all"
        ? rows.find(row => row.product_id === selectedCommodity) ?? null
        : null;
      const totalEmissions = rows.reduce((sum, row) => sum + row.production_based_emissions_kgco2e, 0);
      const title = targetRow
        ? ENGLISH_TO_CHINESE[targetRow.product_id] || targetRow.product_id
        : "全部产品";

      return {
        iso: selectedCountry.iso3,
        title,
        value: formatEmissionsByUnitCompact(
          targetRow?.production_based_emissions_kgco2e ?? totalEmissions,
          selectedEmissionsUnit,
        ),
        accentColor: "#0ea5e9",
      };
    }

    if (countryTable === "table4") {
      const rows = consStructureDataAll.filter(
        row => row.location_code === selectedCountry.iso3 && row.year === selectedYear,
      );
      if (!rows.length) return null;

      const targetRow = selectedCommodity !== "all"
        ? rows.find(row => row.source_product_id === selectedCommodity) ?? null
        : null;
      const totalEmissions = rows.reduce((sum, row) => sum + row.consumption_based_emissions_kgco2e, 0);
      const title = targetRow
        ? ENGLISH_TO_CHINESE[targetRow.source_product_id] || targetRow.source_product_id
        : "全部产品";

      return {
        iso: selectedCountry.iso3,
        title,
        value: formatEmissionsByUnitCompact(
          targetRow?.consumption_based_emissions_kgco2e ?? totalEmissions,
          selectedEmissionsUnit,
        ),
        accentColor: "#0ea5e9",
      };
    }

    return null;
  })();

  const handleCountrySearch = useCallback((code: string) => {
    if (ISO3_TO_LABEL[code]) {
      setIsGlobalView(false);
      setSelectedCountry({ iso3: code, name: ISO3_TO_LABEL[code] });
      setCountryTable("table6");
    } else {
      setSelectedCountry(null);
    }
  }, []);

  const activateGlobalView = useCallback(() => {
    setIsGlobalView(true);
    setSelectedCountry(null);
    setSelectedExporter(null);
    setSelectedImporter(null);
    setCountryTable("table6");
  }, [setCountryTable]);

  // ── Build aggregated flows from table 6 ──
  const allBilateralFlows: AggFlow[] = useMemo(() => {
    const byPair = new Map<string, AggFlow>();
    bilateralFlowsAll
      .filter(r =>
        r.year === selectedYear &&
        !EXCLUDED_ROUTE_COUNTRIES.has(r.exporter_location_code) &&
        !EXCLUDED_ROUTE_COUNTRIES.has(r.importer_location_code)
      )
      .forEach(r => {
        const key = `${r.exporter_location_code}|${r.importer_location_code}`;
        const product = r["product_id / sector"];
        const existing = byPair.get(key);
        if (existing) {
          existing.totalQty += r.export_qty_eq_t;
          existing.totalEmissions += r.embodied_exports_kgco2e;
          if (!existing.products.includes(product))
            existing.products.push(product);
          // Accumulate per-product breakdown
          const bd = existing.productBreakdown[product] || { qty: 0, emissions: 0 };
          bd.qty += r.export_qty_eq_t;
          bd.emissions += r.embodied_exports_kgco2e;
          existing.productBreakdown[product] = bd;
        } else {
          byPair.set(key, {
            exporter: r.exporter_location_code,
            importer: r.importer_location_code,
            totalQty: r.export_qty_eq_t,
            totalEmissions: r.embodied_exports_kgco2e,
            products: [product],
            productBreakdown: { [product]: { qty: r.export_qty_eq_t, emissions: r.embodied_exports_kgco2e } },
            getActiveValue: function() { return selectedDataField === 'emissions' ? this.totalEmissions : this.totalQty; },
            getActiveProductValue: function(productId: string) {
              const detail = this.productBreakdown[productId];
              if (!detail) return 0;
              return selectedDataField === 'emissions' ? detail.emissions : detail.qty;
            }
          });
        }
      });
    // Add methods to all flows
    return Array.from(byPair.values()).map(flow => ({
      ...flow,
      getActiveValue: function() { return selectedDataField === 'emissions' ? this.totalEmissions : this.totalQty; },
      getActiveProductValue: function(productId: string) {
        const detail = this.productBreakdown[productId];
        if (!detail) return 0;
        return selectedDataField === 'emissions' ? detail.emissions : detail.qty;
      }
    }));
  }, [bilateralFlowsAll, selectedYear, selectedDataField]);

  // Calculate all-years aggregated flows (2005-2024)
  const allBilateralFlowsAllYears = useMemo(() => {
    const byPair = new Map<string, AggFlow>();
    bilateralFlowsAll
      .filter(r =>
        !EXCLUDED_ROUTE_COUNTRIES.has(r.exporter_location_code) &&
        !EXCLUDED_ROUTE_COUNTRIES.has(r.importer_location_code)
      )
      .forEach(r => {
      const key = `${r.exporter_location_code}|${r.importer_location_code}`;
      const product = r["product_id / sector"];
      const existing = byPair.get(key);
      if (existing) {
        existing.totalQty += r.export_qty_eq_t;
        existing.totalEmissions += r.embodied_exports_kgco2e;
        if (!existing.products.includes(product))
          existing.products.push(product);
        const bd = existing.productBreakdown[product] || { qty: 0, emissions: 0 };
        bd.qty += r.export_qty_eq_t;
        bd.emissions += r.embodied_exports_kgco2e;
        existing.productBreakdown[product] = bd;
      } else {
        byPair.set(key, {
          exporter: r.exporter_location_code,
          importer: r.importer_location_code,
          totalQty: r.export_qty_eq_t,
          totalEmissions: r.embodied_exports_kgco2e,
          products: [product],
          productBreakdown: { [product]: { qty: r.export_qty_eq_t, emissions: r.embodied_exports_kgco2e } },
          getActiveValue: function() { return selectedDataField === 'emissions' ? this.totalEmissions : this.totalQty; },
          getActiveProductValue: function(productId: string) {
            const detail = this.productBreakdown[productId];
            if (!detail) return 0;
            return selectedDataField === 'emissions' ? detail.emissions : detail.qty;
          }
        });
      }
      });
    // Add methods to all flows
    return Array.from(byPair.values()).map(flow => ({
      ...flow,
      getActiveValue: function() { return selectedDataField === 'emissions' ? this.totalEmissions : this.totalQty; },
      getActiveProductValue: function(productId: string) {
        const detail = this.productBreakdown[productId];
        if (!detail) return 0;
        return selectedDataField === 'emissions' ? detail.emissions : detail.qty;
      }
    }));
  }, [bilateralFlowsAll, selectedDataField]);

  // Year selection state
  const [viewMode, setViewMode] = useState<'single' | 'all'>('single');

  // Calculate country-level total exports and imports (must be after allBilateralFlowsAllYears)
  const countryTotals = useMemo(() => {
    const flows = viewMode === 'all' ? allBilateralFlowsAllYears : allBilateralFlows;
    
    const totals: { 
      [iso3: string]: { 
        totalExports: number; 
        totalImports: number; 
      } 
    } = {};

    flows.forEach(flow => {
      const value = selectedCommodity !== 'all'
        ? flow.getActiveProductValue(selectedCommodity)
        : flow.getActiveValue();

      if (value <= 0) return;
      
      if (!totals[flow.exporter]) {
        totals[flow.exporter] = { totalExports: 0, totalImports: 0 };
      }
      totals[flow.exporter].totalExports += value;

      if (!totals[flow.importer]) {
        totals[flow.importer] = { totalExports: 0, totalImports: 0 };
      }
      totals[flow.importer].totalImports += value;
    });

    return totals;
  }, [allBilateralFlows, allBilateralFlowsAllYears, selectedCommodity, viewMode]);

  // Get active data based on view mode
  const activeBilateralFlows = viewMode === 'all' ? allBilateralFlowsAllYears : allBilateralFlows;
  const activeYear = viewMode === 'all' ? '2005-2024' : selectedYear;

  // 动态生成产品/部门选项，根据当前表格显示对应字段内容
  const commodityOptions = useMemo(() => {
    const options: Array<{ value: string; label: string }> = [{ value: 'all', label: '全部产品' }];

    if (countryTable === "table6") {
      const uniqueValues = new Set<string>();
      bilateralFlowsAll.forEach(r => {
        if (r["product_id / sector"]) {
          uniqueValues.add(r["product_id / sector"]);
        }
      });
      Array.from(uniqueValues).sort().forEach(value => {
        const chineseName = ENGLISH_TO_CHINESE[value] || value;
        options.push({ value, label: chineseName });
      });
    } else if (countryTable === "table4") {
      const uniqueValues = new Set<string>();
      consStructureDataAll.forEach(r => {
        if (r.source_product_id) {
          uniqueValues.add(r.source_product_id);
        }
      });
      Array.from(uniqueValues).sort().forEach(value => {
        const chineseName = ENGLISH_TO_CHINESE[value] || value;
        options.push({ value, label: chineseName });
      });
    } else if (countryTable === "table3") {
      const uniqueValues = new Set<string>();
      prodStructureDataAll.forEach(r => {
        if (r.product_id) {
          uniqueValues.add(r.product_id);
        }
      });
      Array.from(uniqueValues).sort().forEach(value => {
        const chineseName = ENGLISH_TO_CHINESE[value] || value;
        options.push({ value, label: chineseName });
      });
    } else if (countryTable === "table5") {
      const uniqueValues = new Set<string>();
      exportStructureDataAll.forEach(r => {
        if (r["product_id / sector"]) {
          uniqueValues.add(r["product_id / sector"]);
        }
      });
      Array.from(uniqueValues).sort().forEach(value => {
        const chineseName = ENGLISH_TO_CHINESE[value] || value;
        options.push({ value, label: chineseName });
      });
    }

    return options;
  }, [countryTable, bilateralFlowsAll, consStructureDataAll, prodStructureDataAll, exportStructureDataAll]);

  // Format large numbers with Chinese units
  const formatChineseNumber = useCallback((num: number): string => {
    if (num === 0 || num < 1) return '0';
    if (num >= 1e12) return `${(num / 1e12).toFixed(2)}万亿`;
    if (num >= 1e8) return `${(num / 1e8).toFixed(2)}亿`;
    if (num >= 1e4) return `${(num / 1e4).toFixed(2)}万`;
    if (num >= 1) return num.toFixed(2);
    return num.toExponential(2);
  }, []);

  const scopedBilateralFlows = useMemo(() => {
    if (countryTable !== "table6") return [];

    let flows: typeof activeBilateralFlows;

    // Priority: explicit country filters > global mode > map-selected country > generic overview
    if (selectedExporter || selectedImporter) {
      // Filter dropdowns are active — search all flows so the chosen scope is complete.
      flows = activeBilateralFlows;
      if (selectedExporter) {
        flows = flows.filter(f => f.exporter === selectedExporter);
      }
      if (selectedImporter) {
        flows = flows.filter(f => f.importer === selectedImporter);
      }

      // Trade direction relative to filter selections
      if (tradeDirection === 'export') {
        const ref = selectedExporter || selectedImporter;
        if (ref) flows = flows.filter(f => f.exporter === ref);
      } else if (tradeDirection === 'import') {
        const ref = selectedImporter || selectedExporter;
        if (ref) flows = flows.filter(f => f.importer === ref);
      }
    } else if (isGlobalView) {
      flows = activeBilateralFlows;
    } else if (selectedCountry) {
      // Map-selected country
      if (tradeDirection === 'export') {
        flows = activeBilateralFlows.filter(f => f.exporter === selectedCountry.iso3);
      } else if (tradeDirection === 'import') {
        flows = activeBilateralFlows.filter(f => f.importer === selectedCountry.iso3);
      } else {
        flows = activeBilateralFlows.filter(f =>
          f.exporter === selectedCountry.iso3 || f.importer === selectedCountry.iso3
        );
      }
    } else {
      // Default overview: use global candidates so lower-volume regions are not hidden as "no trade".
      if (tradeDirection === 'export') {
        flows = activeBilateralFlows;
      } else if (tradeDirection === 'import') {
        flows = activeBilateralFlows;
      } else {
        flows = activeBilateralFlows;
      }
    }

    // Apply product filter
    if (selectedCommodity !== 'all') {
      flows = flows.filter(f => f.products.includes(selectedCommodity));
    }

    return flows
      .filter(f => {
        const value = selectedCommodity !== 'all'
          ? f.getActiveProductValue(selectedCommodity)
          : f.getActiveValue();
        return value > 0;
      });
  }, [activeBilateralFlows, countryTable, isGlobalView, selectedCountry, selectedExporter, selectedImporter, tradeDirection, selectedCommodity]);

  const getVisibleFlowValue = useCallback((flow: AggFlow) => {
    return selectedCommodity !== 'all' ? flow.getActiveProductValue(selectedCommodity) : flow.getActiveValue();
  }, [selectedCommodity]);

  const visibleFlows = useMemo(() => {
    const sortedFlows = scopedBilateralFlows
      .slice()
      .sort((a, b) => getVisibleFlowValue(b) - getVisibleFlowValue(a));

    if (isGlobalView && !selectedExporter && !selectedImporter && !selectedCountry) {
      const selectedKeys = new Set<string>();
      const selectedFlows: AggFlow[] = [];

      GLOBAL_COVERAGE_REGIONS.forEach(region => {
        const regionCountries = new Set(region.countries);
        let addedForRegion = 0;

        for (const flow of sortedFlows) {
          if (selectedFlows.length >= GLOBAL_FLOW_LIMIT || addedForRegion >= GLOBAL_MIN_REGION_COVERAGE) break;

          const key = `${flow.exporter}|${flow.importer}`;
          const touchesRegion = regionCountries.has(flow.exporter) || regionCountries.has(flow.importer);
          if (!touchesRegion || selectedKeys.has(key)) continue;

          selectedKeys.add(key);
          selectedFlows.push(flow);
          addedForRegion++;
        }
      });

      for (const flow of sortedFlows) {
        if (selectedFlows.length >= GLOBAL_FLOW_LIMIT) break;
        const key = `${flow.exporter}|${flow.importer}`;
        if (selectedKeys.has(key)) continue;
        selectedKeys.add(key);
        selectedFlows.push(flow);
      }

      return selectedFlows;
    }

    return sortedFlows.slice(0, 30);
  }, [scopedBilateralFlows, getVisibleFlowValue, isGlobalView, selectedExporter, selectedImporter, selectedCountry]);

  const globalPanelData = useMemo((): PanelRow[] => {
    if (!isGlobalView || countryTable !== "table6") return [];

    const totalValue = visibleFlows.reduce((sum, flow) => sum + getVisibleFlowValue(flow), 0);
    const exporterTotals = new Map<string, number>();
    const importerTotals = new Map<string, number>();

    visibleFlows.forEach((flow) => {
      const value = getVisibleFlowValue(flow);
      exporterTotals.set(flow.exporter, (exporterTotals.get(flow.exporter) || 0) + value);
      importerTotals.set(flow.importer, (importerTotals.get(flow.importer) || 0) + value);
    });

    const buildPartnerItems = (totals: Map<string, number>) => {
      return Array.from(totals.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([countryCode, value]) => ({
          countryCode,
          countryName: ISO3_TO_LABEL[countryCode] || countryCode,
          value,
          percentage: totalValue > 0 ? (value / totalValue) * 100 : 0,
        }));
    };

    return [
      {
        label: selectedDataField === 'emissions' ? "全球线路碳排放" : "全球线路出口量",
        value: selectedDataField === 'emissions' ? formatEmissionsByUnitCompact(totalValue, 'ton') : `${formatChineseQuantity(totalValue)}吨`,
        type: 'metric',
      },
      {
        label: "展示线路",
        value: `${visibleFlows.length} / ${GLOBAL_FLOW_LIMIT}`,
        type: 'metric',
      },
      {
        label: "贸易伙伴数",
        value: JSON.stringify({
          tradeDirection: 'both',
          selectedDataField,
          viewMode,
          selectedCommodity,
          selectedCommodityLabel: selectedCommodity === 'all'
            ? '全部产品'
            : ENGLISH_TO_CHINESE[selectedCommodity] || selectedCommodity,
          metricLabel: selectedDataField === 'emissions' ? '碳排放' : '出口量',
          exportCount: exporterTotals.size,
          importCount: importerTotals.size,
          exportPartners: buildPartnerItems(exporterTotals),
          importPartners: buildPartnerItems(importerTotals),
        } satisfies PartnerPanelData),
        type: 'partners',
      },
    ];
  }, [countryTable, getVisibleFlowValue, isGlobalView, selectedCommodity, selectedDataField, viewMode, visibleFlows]);

  // ── Build panel data for selected country & table ──
  const countryPanelData = useMemo((): PanelRow[] => {
    if (globalPanelData.length > 0) return globalPanelData;

    const iso = selectedCountry?.iso3;
    if (!iso) return [{ label: "无数据", value: "点击地图上的国家查看数据" }];

    const year = selectedYear;

    switch (countryTable) {
      case "table3": {
        let rows = prodStructureDataAll.filter(r => r.location_code === iso && r.year === year);
        if (selectedCommodity !== 'all') rows = rows.filter(r => r.product_id === selectedCommodity);
        rows = rows.slice(0, 6);
        if (!rows.length) return [{ label: "无数据", value: `无 ${year} 年表3数据` }];
        return rows.flatMap(r => [
          { label: "产品", value: ENGLISH_TO_CHINESE[r.product_id] || r.product_id },
          { label: "碳排放", value: formatChineseMass(r.production_based_emissions_kgco2e) },
        ]);
      }
      case "table4": {
        let rows = consStructureDataAll.filter(r => r.location_code === iso && r.year === year);
        if (selectedCommodity !== 'all') rows = rows.filter(r => r.source_product_id === selectedCommodity);
        rows = rows.slice(0, 6);
        if (!rows.length) return [{ label: "无数据", value: `无 ${year} 年表4数据` }];
        return rows.flatMap(r => [
          { label: "产品", value: ENGLISH_TO_CHINESE[r.source_product_id] || r.source_product_id },
          { label: "碳排放", value: formatChineseMass(r.consumption_based_emissions_kgco2e) },
        ]);
      }
      case "table5": {
        const rows = exportStructureDataAll.filter(r => r.location_code === iso && r.year === year);
        const selectedRow = selectedCommodity !== 'all'
          ? rows.find(r => r["product_id / sector"] === selectedCommodity)
          : null;

        if (selectedRow) {
          return [
            { label: "产品/部门", value: ENGLISH_TO_CHINESE[selectedRow["product_id / sector"]] || selectedRow["product_id / sector"] },
            { label: "碳排放", value: formatEmissionsByUnit(selectedRow.embodied_exports_kgco2e, selectedEmissionsUnit), type: 'metric' },
            { label: "出口量", value: formatChineseQuantity(selectedRow.export_qty_eq_t), type: 'metric' },
          ];
        }

        const totalEmissions = rows.reduce((sum, r) => sum + r.embodied_exports_kgco2e, 0);
        const totalQty = rows.reduce((sum, r) => sum + r.export_qty_eq_t, 0);
        if (!rows.length) return [{ label: "无数据", value: `无 ${year} 年表5数据` }];
        return [
          { label: "产品/部门", value: "全部产品" },
          { label: "碳排放", value: formatEmissionsByUnit(totalEmissions, selectedEmissionsUnit), type: 'metric' },
          { label: "出口量", value: formatChineseQuantity(totalQty), type: 'metric' },
        ];
      }
      case "table6": {
        const activeData = viewMode === 'all' ? allBilateralFlowsAllYears : allBilateralFlows;
        const getScopedFlowValue = (flow: AggFlow) => {
          if (selectedCommodity !== 'all') {
            return flow.getActiveProductValue(selectedCommodity);
          }
          return selectedDataField === 'emissions' ? flow.totalEmissions : flow.totalQty;
        };
        const asExp = activeData.filter(f => f.exporter === iso);
        const asImp = activeData.filter(f => f.importer === iso);

        if (!asExp.length && !asImp.length) {
          return [{ label: "无数据", value: `无 ${activeYear} 年表6数据` }];
        }

        const expTotal = asExp.reduce((sum, flow) => sum + getScopedFlowValue(flow), 0);
        const impTotal = asImp.reduce((sum, flow) => sum + getScopedFlowValue(flow), 0);

        const toPartnerItems = (
          flows: AggFlow[],
          partnerKey: 'exporter' | 'importer',
        ): PartnerPanelItem[] => {
          const ranked = flows
            .map((flow) => ({
              flow,
              value: getScopedFlowValue(flow),
            }))
            .filter((item) => item.value > 0)
            .sort((a, b) => b.value - a.value);
          const totalValue = ranked.reduce((sum, item) => sum + item.value, 0);

          return ranked.slice(0, 3).map(({ flow, value }) => {
            const countryCode = flow[partnerKey];
            return {
              countryCode,
              countryName: ISO3_TO_LABEL[countryCode] || countryCode,
              value,
              percentage: totalValue > 0 ? (value / totalValue) * 100 : 0,
            };
          });
        };

        const expPartners = toPartnerItems(asExp, 'importer');
        const impPartners = toPartnerItems(asImp, 'exporter');
        const selectedCommodityLabel = selectedCommodity === 'all'
          ? '全部产品'
          : ENGLISH_TO_CHINESE[selectedCommodity] || selectedCommodity;
        
        return [
          { label: selectedDataField === 'emissions' ? "出口碳排放" : "出口量", value: selectedDataField === 'emissions' ? formatEmissionsByUnitCompact(expTotal, 'ton') : formatChineseQuantity(expTotal), type: 'metric' },
          { label: selectedDataField === 'emissions' ? "进口碳排放" : "进口量", value: selectedDataField === 'emissions' ? formatEmissionsByUnitCompact(impTotal, 'ton') : formatChineseQuantity(impTotal), type: 'metric' },
          {
            label: "贸易伙伴数",
            value: JSON.stringify({
              tradeDirection,
              selectedDataField,
              viewMode,
              selectedCommodity,
              selectedCommodityLabel,
              metricLabel: selectedDataField === 'emissions' ? '碳排放' : '出口量',
              exportCount: expPartners.length,
              importCount: impPartners.length,
              exportPartners: expPartners,
              importPartners: impPartners,
            } satisfies PartnerPanelData),
            type: 'partners',
          },
        ];
      }
      default:
        return [{ label: "无数据", value: "当前表暂不支持展示" }];
    }
  }, [selectedCountry, selectedYear, countryTable, productionDataAll, tradeDataAll, prodStructureDataAll, consStructureDataAll, exportStructureDataAll, allBilateralFlows, allBilateralFlowsAllYears, viewMode, formatChineseNumber, selectedDataField, selectedCommodity, selectedEmissionsUnit, tradeDirection, globalPanelData]);

  // ── Update flows only (for performance - doesn't redraw map base) ──
  const updateFlowsOnly = useCallback(() => {
    if (!flowGroupRef.current || !projectionRef.current || !isoMapRef.current || !viewportRef.current) return;

    const flowGroup = flowGroupRef.current;
    const projection = projectionRef.current;
    const isoMap = isoMapRef.current;
    const viewport = viewportRef.current;
    const svg = d3.select(svgRef.current);
    const container = containerRef.current!;

    if (animationFrameIdRef.current !== null) {
      cancelAnimationFrame(animationFrameIdRef.current);
      animationFrameIdRef.current = null;
    }

    // Directly hide old flows (no transition - GPU opacity is cheaper)
    flowGroup.selectAll<SVGGElement, unknown>("g.flow-item").style("opacity", "0");
    flowGroup.selectAll("*").remove();

    const allValues = visibleFlows.map(getVisibleFlowValue);
    const maxValue = Math.max(...allValues, 1);
    const minValue = Math.min(...allValues.filter(v => v > 0), 1);
    const defs = svg.select("defs");
    defs.selectAll('[id^="flow-gradient-"]').remove();
    const disableFlowAnimation = isGlobalView && !selectedExporter && !selectedImporter && !selectedCountry;

    const animatedIcons: AnimatedFlowIcon[] = [];

    visibleFlows.forEach((flow, idx) => {
      const fromF = isoMap.get(flow.exporter);
      const toF = isoMap.get(flow.importer);
      if (!fromF || !toF) return;

      const [fx, fy] = getProjectedCountryPoint(flow.exporter, fromF, projection) || [0, 0];
      const [tx, ty] = getProjectedCountryPoint(flow.importer, toF, projection) || [0, 0];
      const activeValue = getVisibleFlowValue(flow);
      const tier = getFlowTier(activeValue, selectedDataField);
      const { ax, ay, dx, dy, mx, my, pathD } = getFlowPathGeometry(fx, fy, tx, ty, tier);
      const distance = Math.sqrt(dx * dx + dy * dy);
      const visualWeight = getFlowVisualWeight(tier, activeValue, minValue, maxValue);
      const tierColors = TIER_COLORS;

      const gradientId = `flow-gradient-${idx}`;
      const gradient = defs.append("linearGradient")
        .attr("id", gradientId).attr("gradientUnits", "userSpaceOnUse")
        .attr("x1", fx).attr("y1", fy).attr("x2", tx).attr("y2", ty);

      gradient.append("stop").attr("offset", "0%").attr("stop-color", tierColors[tier].primary)
        .attr("stop-opacity", visualWeight.colorOpacity * 0.8);
      gradient.append("stop").attr("offset", "100%").attr("stop-color", tierColors[tier].secondary)
        .attr("stop-opacity", visualWeight.colorOpacity);

      // Start with opacity 0 for fade-in animation
      const flowPathGroup = flowGroup.append("g").attr("class", "flow-item").style("opacity", "0");

      const flowLine = flowPathGroup.append("path")
        .attr("d", pathD)
        .attr("fill", "none").attr("stroke", `url(#${gradientId})`)
        .attr("stroke-width", visualWeight.lineWidth)
        .attr("stroke-opacity", visualWeight.colorOpacity)
        .attr("stroke-linecap", "round");
      if (visualWeight.dashArray) flowLine.attr("stroke-dasharray", visualWeight.dashArray);

      if (!disableFlowAnimation) {
        const currentIconSize = visualWeight.iconSize;
        const duration = visualWeight.duration;
        const delay = idx * 50;

        const movingIcon = flowPathGroup.append("g").attr("class", "moving-flow-icon").style("opacity", "0");
        const arrowSize = tier === 'small' || tier === 'tiny' ? 10 : 8;
        const arrowGroup = movingIcon.append("g").attr("transform", `translate(${currentIconSize * 0.5}, 0)`);

        const arrowMaxOpacity = tier === 'large' || tier === 'medium' ? 1 : tier === 'small' ? 0.7 : 0.6;
        arrowGroup.append("path")
          .attr("d", getArrowPath(tier, arrowSize))
          .attr("fill", tierColors[tier].primary)
          .attr("fill-opacity", arrowMaxOpacity)
          .style("will-change", "transform, opacity")
          .style("transform", "translateZ(0)");

        if (tier === 'large') {
          arrowGroup.append("path")
            .attr("d", getArrowPath(tier, arrowSize))
            .attr("fill", "none")
            .attr("stroke", tierColors[tier].primary)
            .attr("stroke-opacity", 1)
            .attr("stroke-width", 0.8)
            .attr("stroke-linejoin", "round")
            .style("will-change", "transform, opacity")
            .style("transform", "translateZ(0)");
        }

        animatedIcons.push({ delay, duration, fx, fy, movingIcon, mx, my, startTime: null, tx, ty, maxOpacity: arrowMaxOpacity });
      } else {
        // Global view: static arrow at ~75% along the path
        const arrowSize = tier === 'small' || tier === 'tiny' ? 10 : 8;
        const t = 0.75;
        const [px, py] = getQuadraticBezierPoint(t, [fx, fy], [mx, my], [tx, ty]);
        const dt = 0.01;
        const [nextPx, nextPy] = getQuadraticBezierPoint(Math.min(t + dt, 1), [fx, fy], [mx, my], [tx, ty]);
        const angle = Math.atan2(nextPy - py, nextPx - px) * (180 / Math.PI);
        const arrowMaxOpacity = tier === 'large' || tier === 'medium' ? 1 : tier === 'small' ? 0.7 : 0.6;

        const staticArrow = flowPathGroup.append("g")
          .attr("transform", `translate(${px}, ${py}) rotate(${angle})`);

        staticArrow.append("path")
          .attr("d", getArrowPath(tier, arrowSize))
          .attr("fill", tierColors[tier].primary)
          .attr("fill-opacity", arrowMaxOpacity);

        if (tier === 'large') {
          staticArrow.append("path")
            .attr("d", getArrowPath(tier, arrowSize))
            .attr("fill", "none")
            .attr("stroke", tierColors[tier].primary)
            .attr("stroke-opacity", 1)
            .attr("stroke-width", 0.8)
            .attr("stroke-linejoin", "round");
        }
      }

      flowPathGroup.append("path")
        .attr("d", pathD)
        .attr("fill", "none").attr("stroke", "transparent")
        .attr("stroke-width", Math.max(20, visualWeight.lineWidth * 10))
        .style("cursor", "pointer")
        .on("mouseenter", () => setHoverCard({ flow, x: ax, y: ay }))
        .on("mousemove", (event: MouseEvent) => {
          event.preventDefault();
          if (!hoverCardRef.current) return;
          const b = container.getBoundingClientRect();
          const cardW = 438;
          const cardH = 200;
          const mx = event.clientX - b.left;
          const my = event.clientY - b.top;
          const cW = container.clientWidth || 360;
          const cH = container.clientHeight || 420;
          let x = mx + 24;
          let y = my - cardH / 2;
          if (x + cardW > cW) x = mx - cardW - 12;
          if (y < 8) y = 8;
          if (y + cardH > cH) y = cH - cardH - 8;
          hoverCardRef.current.style.left = `${x}px`;
          hoverCardRef.current.style.top = `${y}px`;
        })
        .on("mouseleave", () => setHoverCard(h => h?.flow.exporter === flow.exporter && h?.flow.importer === flow.importer ? null : h));
    });

    // Fade in new flows with staggered timing (GPU-friendly opacity)
    flowGroup.selectAll<SVGGElement, unknown>("g.flow-item")
      .style("opacity", (_, i) => i < 3 ? "1" : "0");

    // Staggered fade-in using requestAnimationFrame for GPU compositing
    const fadeItems = flowGroup.selectAll<SVGGElement, unknown>("g.flow-item").filter(function() {
      return (this as SVGGElement).style.opacity === "0";
    });
    if (!fadeItems.empty()) {
      let fadeIdx = 0;
      const fadeStep = () => {
        fadeItems.each(function(_, i) {
          if (i === fadeIdx) {
            (this as SVGGElement).style.opacity = "0.85";
          }
        });
        fadeIdx++;
        if (fadeIdx < fadeItems.size()) {
          setTimeout(fadeStep, 25);
        }
      };
      setTimeout(fadeStep, 25);
    }

    if (animatedIcons.length > 0) {
      // Cache DOM nodes to avoid repeated .node() calls in the hot animation loop
      const iconNodes: SVGGElement[] = animatedIcons.map(icon => icon.movingIcon.node() as SVGGElement);
      let lastAnimationFrame = 0;

      const animateAllIcons = (timestamp: number) => {
        if (document.hidden || isDraggingRef.current || timestamp - lastAnimationFrame < MAP_ANIMATION_FRAME_MS) {
          animationFrameIdRef.current = requestAnimationFrame(animateAllIcons);
          return;
        }
        lastAnimationFrame = timestamp;

        for (let i = 0; i < animatedIcons.length; i++) {
          const icon = animatedIcons[i];
          if (icon.startTime === null) icon.startTime = timestamp;
          const elapsed = timestamp - icon.startTime - icon.delay;

          if (elapsed < 0) {
            iconNodes[i].style.opacity = "0";
            continue;
          }

          const progress = (elapsed % icon.duration) / icon.duration;
          const [px, py] = getQuadraticBezierPoint(progress, [icon.fx, icon.fy], [icon.mx, icon.my], [icon.tx, icon.ty]);
          const dt = 0.01;
          const [nextPx, nextPy] = getQuadraticBezierPoint(Math.min(progress + dt, 1), [icon.fx, icon.fy], [icon.mx, icon.my], [icon.tx, icon.ty]);
          const angle = Math.atan2(nextPy - py, nextPx - px) * (180 / Math.PI);

          const node = iconNodes[i];
          node.style.transform = `translate(${px}px, ${py}px) rotate(${angle}deg)`;
          node.style.opacity = progress < 0.15 ? `${(progress / 0.15) * icon.maxOpacity}` : progress > 0.85 ? `${((1 - progress) / 0.15) * icon.maxOpacity}` : String(icon.maxOpacity);
        }

        animationFrameIdRef.current = requestAnimationFrame(animateAllIcons);
      };
      animationFrameIdRef.current = requestAnimationFrame(animateAllIcons);
    }

    // ── Update country labels ──
    if (labelGroupRef.current && projection && isoMap) {
      const activeCountryCodes = new Set<string>();
      visibleFlows.forEach(flow => {
        activeCountryCodes.add(flow.exporter);
        activeCountryCodes.add(flow.importer);
      });
      if (selectedCountry?.iso3) {
        activeCountryCodes.add(selectedCountry.iso3);
      }
      renderCountryLabels(labelGroupRef.current, projection, isoMap, activeCountryCodes, selectedCountryMetricBadge);
    }
  }, [visibleFlows, selectedDataField, getVisibleFlowValue, isGlobalView, selectedCountry, selectedCountryMetricBadge, selectedExporter, selectedImporter]);

  // ── Draw map ──
  const drawMap = useCallback(async () => {
    if (!svgRef.current || !containerRef.current) return;
    const svg = d3.select(svgRef.current);

    // If map is already initialized, only update flows (performance optimization)
    if (mapInitializedRef.current && flowGroupRef.current && projectionRef.current && isoMapRef.current) {
      updateFlowsOnly();
      return;
    }

    // Full initialization on first load
    svg.selectAll("*").remove();

    const container = containerRef.current;
    const cw = container.clientWidth || Math.round(container.getBoundingClientRect().width) || 0;
    const width = cw > 10 ? cw : 1200;
    const ch = container.clientHeight || Math.round(container.getBoundingClientRect().height) || 460;
    const height = ch > 10 ? ch : 460;
    svg.attr("width", width).attr("height", height).style("cursor", "grab");

    const defs = svg.append("defs");

    defs.append("radialGradient").attr("id", "og").attr("cx", "50%").attr("cy", "38%").attr("r", "82%")
      .selectAll("stop").data([["0%", "#f8fcff"], ["42%", "#edf4fb"], ["72%", "#e3eef9"], ["100%", "#dbe8f5"]])
      .enter().append("stop").attr("offset", d => d[0]).attr("stop-color", d => d[1]);
    defs.append("linearGradient").attr("id", "lg").attr("x1", "0%").attr("y1", "0%").attr("x2", "100%").attr("y2", "100%")
      .selectAll("stop").data([["0%", "#fbfdff"], ["46%", "#f2f7fc"], ["100%", "#e9f0f8"]])
      .enter().append("stop").attr("offset", d => d[0]).attr("stop-color", d => d[1]);
    defs.append("radialGradient").attr("id", "mg").attr("cx", "22%").attr("cy", "28%").attr("r", "72%")
      .selectAll("stop").data([["0%", "rgba(56,189,248,0.18)"], ["52%", "rgba(96,165,250,0.08)"], ["100%", "rgba(255,255,255,0)"]])
      .enter().append("stop").attr("offset", d => d[0]).attr("stop-color", d => d[1]);
    defs.append("filter").attr("id", "ls").append("feDropShadow").attr("dx", 0).attr("dy", 1).attr("stdDeviation", 2).attr("flood-color", "#0f172a").attr("flood-opacity", 0.04);
    defs.append("filter").attr("id", "fg").append("feDropShadow").attr("dx", 0).attr("dy", 0).attr("stdDeviation", 2).attr("flood-color", "#7aa9ff").attr("flood-opacity", 0.18);

    svg.append("rect").attr("width", width).attr("height", height).attr("fill", "url(#og)");
    svg.append("rect").attr("width", width).attr("height", height).attr("fill", "url(#mg)");

    const viewport = svg.append("g").attr("class", "map-viewport");

    const response = await fetch("/data/world-countries-10m.geojson");
    const worldData = (await response.json()) as FeatureCollection<Geometry, Record<string, unknown>>;
    const countries: FeatureCollection<Geometry, Record<string, unknown>> = {
      ...worldData,
      features: worldData.features.filter(f => {
        const props = f.properties || {};
        const fc = String(props.featurecla || props.FCLASS_TLC || "");
        const t = String(props.TYPE || "");
        return fc.includes("Admin-0 country") || t.includes("Sovereign country") || t.includes("Country");
      }),
    };

    const projection = geoNaturalEarth1()
      .fitExtent([[width * 0.03, height * 0.08], [width * 0.97, height * 0.92]], countries);
    projection.scale(projection.scale() * 1.2);
    projection.translate([width / 2, height / 2 + height * 0.02]);
    const pathGen = geoPath().projection(projection);

    const graticule = geoGraticule().step([20, 20]);
    viewport.append("path").datum(graticule()).attr("d", pathGen as any)
      .attr("fill", "none").attr("stroke", "#8fb0d2").attr("stroke-opacity", 0.18).attr("stroke-width", 0.65).attr("stroke-dasharray", "3 5");

    const countryPaths = viewport.append("g").attr("class", "countries-group")
      .selectAll("path.country").data(countries.features).enter().append("path")
      .attr("class", "country").attr("d", (d: any) => pathGen(d) || "")
      .attr("fill", "url(#lg)").attr("stroke", "#c5d5e6").attr("stroke-width", 0.7).attr("stroke-linejoin", "round")
      .style("cursor", "pointer")
      .on("click", (_event, data) => {
        const iso = getFeatureIso(data);
        if (iso && iso !== "-99") {
          setIsGlobalView(false);
          setSelectedExporter(null);
          setSelectedImporter(null);
          setSelectedCountry({ iso3: iso, name: getFeatureName(data) });
        }
      })
      .on("mouseenter", function () { d3.select(this).attr("fill", "#d8f1ff").attr("stroke", "#38bdf8").attr("stroke-width", 1.2); })
      .on("mouseleave", function (_event, data) {
        const iso = getFeatureIso(data);
        const cur = selectedCountryRef.current;
        const isSelected = isSelectedCountryIso(cur?.iso3, iso);
        d3.select(this).attr("fill", isSelected ? "#bfe7ff" : "url(#lg)")
          .attr("stroke", isSelected ? "#0ea5e9" : "#c5d5e6").attr("stroke-width", isSelected ? 1.5 : 0.7);
      });
    countryPathsRef.current = countryPaths;

    // Apply highlight style for initially selected country
    if (selectedCountry?.iso3) {
      countryPaths
        .attr("fill", d => {
          const iso = getFeatureIso(d);
          if (isSelectedCountryIso(selectedCountry.iso3, iso)) return "#bfe7ff";
          return "url(#lg)";
        })
        .attr("stroke", d => isSelectedCountryIso(selectedCountry.iso3, getFeatureIso(d)) ? "#0ea5e9" : "#c5d5e6")
        .attr("stroke-width", d => isSelectedCountryIso(selectedCountry.iso3, getFeatureIso(d)) ? 1.5 : 0.7);
    }

    const isoMap = buildIsoMap(countries.features);

    // Draw bilateral flow with animated icons using JavaScript animation
    const allValues = visibleFlows.map(getVisibleFlowValue);
    const maxValue = Math.max(...allValues, 1);
    const minValue = Math.min(...allValues.filter(v => v > 0), 1);
    const flowGroup = viewport.append("g").attr("class", "tf");
    flowGroupRef.current = flowGroup;
    const disableFlowAnimation = isGlobalView && !selectedExporter && !selectedImporter && !selectedCountry;

    if (animationFrameIdRef.current !== null) {
      cancelAnimationFrame(animationFrameIdRef.current);
      animationFrameIdRef.current = null;
    }

    const animatedIcons: AnimatedFlowIcon[] = [];

    visibleFlows.forEach((flow, idx) => {
      const fromF = isoMap.get(flow.exporter);
      const toF = isoMap.get(flow.importer);
      if (!fromF || !toF) return;

      const [fx, fy] = getProjectedCountryPoint(flow.exporter, fromF, projection) || [0, 0];
      const [tx, ty] = getProjectedCountryPoint(flow.importer, toF, projection) || [0, 0];
      const activeValue = getVisibleFlowValue(flow);
      const tier = getFlowTier(activeValue, selectedDataField);
      const { ax, ay, dx, dy, mx, my, pathD } = getFlowPathGeometry(fx, fy, tx, ty, tier);
      const distance = Math.sqrt(dx * dx + dy * dy);
      const visualWeight = getFlowVisualWeight(tier, activeValue, minValue, maxValue);
      const tierColors = TIER_COLORS;

      // Draw gradient path line with dynamic width and opacity
      const gradientId = `flow-gradient-${idx}`;
      const gradient = defs.append("linearGradient")
        .attr("id", gradientId)
        .attr("gradientUnits", "userSpaceOnUse")
        .attr("x1", fx).attr("y1", fy)
        .attr("x2", tx).attr("y2", ty);

      gradient.append("stop")
        .attr("offset", "0%")
        .attr("stop-color", tierColors[tier].primary)
        .attr("stop-opacity", visualWeight.colorOpacity * 0.8);

      gradient.append("stop")
        .attr("offset", "100%")
        .attr("stop-color", tierColors[tier].secondary)
        .attr("stop-opacity", visualWeight.colorOpacity);

      const flowLine = flowGroup.append("path")
        .attr("d", pathD)
        .attr("fill", "none")
        .attr("stroke", `url(#${gradientId})`)
        .attr("stroke-width", visualWeight.lineWidth)
        .attr("stroke-opacity", visualWeight.colorOpacity)
        .attr("stroke-linecap", "round");
      if (visualWeight.dashArray) flowLine.attr("stroke-dasharray", visualWeight.dashArray);

      if (!disableFlowAnimation) {
        const currentIconSize = visualWeight.iconSize;
        const duration = visualWeight.duration;
        const delay = 0;

        const movingIcon = flowGroup.append("g")
          .attr("class", "moving-flow-icon")
          .style("opacity", "0");

        const arrowSize = tier === 'small' || tier === 'tiny' ? 10 : 8;
        const arrowGroup = movingIcon.append("g")
          .attr("transform", `translate(${currentIconSize * 0.5}, 0)`);

        const arrowMaxOpacity = tier === 'large' || tier === 'medium' ? 1 : tier === 'small' ? 0.7 : 0.6;
        arrowGroup.append("path")
          .attr("d", getArrowPath(tier, arrowSize))
          .attr("fill", tierColors[tier].primary)
          .attr("fill-opacity", arrowMaxOpacity)
          .style("will-change", "transform, opacity")
          .style("transform", "translateZ(0)");

        if (tier === 'large') {
          arrowGroup.append("path")
            .attr("d", getArrowPath(tier, arrowSize))
            .attr("fill", "none")
            .attr("stroke", tierColors[tier].primary)
            .attr("stroke-opacity", 1)
            .attr("stroke-width", 0.8)
            .attr("stroke-linejoin", "round")
            .style("will-change", "transform, opacity")
            .style("transform", "translateZ(0)");
        }

        animatedIcons.push({
          delay,
          duration,
          fx,
          fy,
          movingIcon,
          mx,
          my,
          startTime: null,
          tx,
          ty,
          maxOpacity: arrowMaxOpacity,
        });
      } else {
        // Global view: static arrow at ~75% along the path
        const arrowSize = tier === 'small' || tier === 'tiny' ? 10 : 8;
        const t = 0.75;
        const [px, py] = getQuadraticBezierPoint(t, [fx, fy], [mx, my], [tx, ty]);
        const dt = 0.01;
        const [nextPx, nextPy] = getQuadraticBezierPoint(Math.min(t + dt, 1), [fx, fy], [mx, my], [tx, ty]);
        const angle = Math.atan2(nextPy - py, nextPx - px) * (180 / Math.PI);
        const arrowMaxOpacity = tier === 'large' || tier === 'medium' ? 1 : tier === 'small' ? 0.7 : 0.6;

        const staticArrow = flowGroup.append("g")
          .attr("transform", `translate(${px}, ${py}) rotate(${angle})`);

        staticArrow.append("path")
          .attr("d", getArrowPath(tier, arrowSize))
          .attr("fill", tierColors[tier].primary)
          .attr("fill-opacity", arrowMaxOpacity);

        if (tier === 'large') {
          staticArrow.append("path")
            .attr("d", getArrowPath(tier, arrowSize))
            .attr("fill", "none")
            .attr("stroke", tierColors[tier].primary)
            .attr("stroke-opacity", 1)
            .attr("stroke-width", 0.8)
            .attr("stroke-linejoin", "round");
        }
      }

      // Invisible interaction area for hover
      flowGroup.append("path")
        .attr("d", pathD)
        .attr("fill", "none")
        .attr("stroke", "transparent")
        .attr("stroke-width", Math.max(20, visualWeight.lineWidth * 10))
        .style("cursor", "pointer")
        .on("mouseenter", () => setHoverCard({ flow, x: ax, y: ay }))
        .on("mousemove", (event: MouseEvent) => {
          event.preventDefault();
          if (!hoverCardRef.current) return;
          const b = container.getBoundingClientRect();
          const cardW = 438;
          const cardH = 200;
          const mx = event.clientX - b.left;
          const my = event.clientY - b.top;
          const cW = container.clientWidth || 360;
          const cH = container.clientHeight || 420;
          let x = mx + 24;
          let y = my - cardH / 2;
          if (x + cardW > cW) x = mx - cardW - 12;
          if (y < 8) y = 8;
          if (y + cardH > cH) y = cH - cardH - 8;
          hoverCardRef.current.style.left = `${x}px`;
          hoverCardRef.current.style.top = `${y}px`;
        })
        .on("mouseleave", () => setHoverCard(h => h?.flow.exporter === flow.exporter && h?.flow.importer === flow.importer ? null : h));

    });

    if (animatedIcons.length > 0) {
      // Cache DOM nodes to avoid repeated .node() calls in the hot animation loop
      const iconNodes: SVGGElement[] = animatedIcons.map(icon => icon.movingIcon.node() as SVGGElement);
      let lastAnimationFrame = 0;

      const animateAllIcons = (timestamp: number) => {
        if (document.hidden || isDraggingRef.current || timestamp - lastAnimationFrame < MAP_ANIMATION_FRAME_MS) {
          animationFrameIdRef.current = requestAnimationFrame(animateAllIcons);
          return;
        }
        lastAnimationFrame = timestamp;

        for (let i = 0; i < animatedIcons.length; i++) {
          const icon = animatedIcons[i];
          if (icon.startTime === null) icon.startTime = timestamp;
          const elapsed = timestamp - icon.startTime - icon.delay;

          if (elapsed < 0) {
            iconNodes[i].style.opacity = "0";
            continue;
          }

          const progress = (elapsed % icon.duration) / icon.duration;
          const [px, py] = getQuadraticBezierPoint(progress, [icon.fx, icon.fy], [icon.mx, icon.my], [icon.tx, icon.ty]);
          const dt = 0.01;
          const [nextPx, nextPy] = getQuadraticBezierPoint(Math.min(progress + dt, 1), [icon.fx, icon.fy], [icon.mx, icon.my], [icon.tx, icon.ty]);
          const angle = Math.atan2(nextPy - py, nextPx - px) * (180 / Math.PI);

          const node = iconNodes[i];
          node.style.transform = `translate(${px}px, ${py}px) rotate(${angle}deg)`;
          node.style.opacity = progress < 0.15 ? `${(progress / 0.15) * icon.maxOpacity}` : progress > 0.85 ? `${((1 - progress) / 0.15) * icon.maxOpacity}` : String(icon.maxOpacity);
        }

        animationFrameIdRef.current = requestAnimationFrame(animateAllIcons);
      };

      animationFrameIdRef.current = requestAnimationFrame(animateAllIcons);
    }

    // Country labels - only show countries that have visible trade flows or are selected
    const labelGroup = viewport.append("g").attr("class", "cl");
    labelGroupRef.current = labelGroup;

    // Collect all country codes that appear in visible flows or are selected
    const activeCountryCodes = new Set<string>();
    visibleFlows.forEach(flow => {
      activeCountryCodes.add(flow.exporter);
      activeCountryCodes.add(flow.importer);
    });
    if (selectedCountry?.iso3) {
      activeCountryCodes.add(selectedCountry.iso3);
    }

    renderCountryLabels(labelGroup, projection, isoMap, activeCountryCodes, selectedCountryMetricBadge);

    // Zoom
    const zoom = d3.zoom<SVGSVGElement, unknown>().scaleExtent([1, 7])
      .translateExtent([[-width * 0.4, -height * 0.45], [width * 1.4, height * 1.45]])
      .filter(event => { if (event.type === "wheel") return event.shiftKey; return !event.button || event.button === 0; })
      .on("start", () => {
        isDraggingRef.current = true;
        flowGroup.selectAll<SVGGElement, unknown>("g.moving-flow-icon").style("opacity", "0");
        svg.style("cursor", "grabbing");
      })
      .on("zoom", event => { zoomTransformRef.current = event.transform; viewport.attr("transform", event.transform.toString()); })
      .on("end", () => {
        isDraggingRef.current = false;
        svg.style("cursor", "grab");
      });
    zoomBehaviorRef.current = zoom;
    svg.call(zoom).call(zoom.transform, zoomTransformRef.current);

    // Save references for incremental updates
    projectionRef.current = projection;
    isoMapRef.current = isoMap;
    viewportRef.current = viewport;
    countriesRef.current = countries;
    mapInitializedRef.current = true;

  }, [visibleFlows, selectedDataField, updateFlowsOnly, getVisibleFlowValue, isGlobalView, selectedCountry, selectedCountryMetricBadge, selectedExporter, selectedImporter]);

  useEffect(() => {
    let mounted = true;
    const draw = () => {
      if (!mounted) return;
      drawMap().catch(e => console.error("Map load error:", e));
    };
    // defer to let layout settle
    setTimeout(draw, 100);
    const handleResize = () => {
      if (mounted) drawMap().catch(e => console.error("Map redraw error:", e));
    };
    window.addEventListener("resize", handleResize);
    return () => {
      mounted = false;
      window.removeEventListener("resize", handleResize);
      if (animationFrameIdRef.current !== null) {
        cancelAnimationFrame(animationFrameIdRef.current);
        animationFrameIdRef.current = null;
      }
    };
  }, [drawMap]);

  useEffect(() => {
    selectedCountryRef.current = selectedCountry;
  }, [selectedCountry]);

  useEffect(() => {
    if (!countryPathsRef.current) return;
    countryPathsRef.current
      .attr("fill", d => {
        const iso = getFeatureIso(d);
        if (isSelectedCountryIso(selectedCountry?.iso3, iso)) return "#bfe7ff";
        return "url(#lg)";
      })
      .attr("stroke", d => isSelectedCountryIso(selectedCountry?.iso3, getFeatureIso(d)) ? "#0ea5e9" : "#c5d5e6")
      .attr("stroke-width", d => isSelectedCountryIso(selectedCountry?.iso3, getFeatureIso(d)) ? 1.5 : 0.7);
  }, [selectedCountry]);

  const zoomBy = (f: number) => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    d3.select(svgRef.current).transition().duration(220).call(zoomBehaviorRef.current.scaleBy, f);
  };
  const resetZoom = () => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    zoomTransformRef.current = d3.zoomIdentity;
    d3.select(svgRef.current).transition().duration(260).call(zoomBehaviorRef.current.transform, d3.zoomIdentity);
  };

  const currentTableOpt = TABLE_OPTIONS.find(t => t.value === countryTable)!;
  const TableIcon = currentTableOpt.icon;
  const metricRows = countryPanelData.filter(row => row.type === "metric");
  const partnerRows = countryPanelData.filter(row => row.type === "partners");
  const detailRows = countryPanelData.filter(row => row.type !== "metric" && row.type !== "partners");
  const exportStructureRows = useMemo(() => {
    if (!selectedCountry?.iso3 || countryTable !== "table5") return [];

    return exportStructureDataAll
      .filter((row) => row.location_code === selectedCountry.iso3 && row.year === selectedYear)
      .map((row) => ({
        id: row["product_id / sector"],
        emissions: row.embodied_exports_kgco2e,
        quantity: row.export_qty_eq_t,
      }))
      .sort((a, b) => {
        const left = selectedDataField === "emissions" ? a.emissions : (a.quantity || 0);
        const right = selectedDataField === "emissions" ? b.emissions : (b.quantity || 0);
        return right - left;
      });
  }, [countryTable, exportStructureDataAll, selectedCountry, selectedYear, selectedDataField]);
  const productionStructureRows = useMemo(() => {
    if (!selectedCountry?.iso3 || countryTable !== "table3") return [];

    return prodStructureDataAll
      .filter((row) => row.location_code === selectedCountry.iso3 && row.year === selectedYear)
      .map((row) => ({
        id: row.product_id,
        emissions: row.production_based_emissions_kgco2e,
      }))
      .sort((a, b) => b.emissions - a.emissions);
  }, [countryTable, prodStructureDataAll, selectedCountry, selectedYear]);
  const consumptionStructureRows = useMemo(() => {
    if (!selectedCountry?.iso3 || countryTable !== "table4") return [];

    return consStructureDataAll
      .filter((row) => row.location_code === selectedCountry.iso3 && row.year === selectedYear)
      .map((row) => ({
        id: row.source_product_id,
        emissions: row.consumption_based_emissions_kgco2e,
      }))
      .sort((a, b) => b.emissions - a.emissions);
  }, [countryTable, consStructureDataAll, selectedCountry, selectedYear]);
  const isStructurePiePanel = countryTable === "table3" || countryTable === "table4" || countryTable === "table5";
  const getMetricLabel = (label: string) => {
    if (label.includes("出口隐含碳排放")) return "出口";
    if (label.includes("进口隐含碳排放")) return "进口";
    return label;
  };

  // ── Icon & color mapping for panel data rows ──
  const getFieldMeta = (label: string) => {
    if (label.includes('年份') || label.includes('时间')) return { Icon: CalendarIcon, color: 'bg-gray-100 text-gray-600' };
    if (label.includes('生产端')) return { Icon: Factory, color: 'bg-emerald-100 text-emerald-600' };
    if (label.includes('消费端')) return { Icon: ShoppingCart, color: 'bg-violet-100 text-violet-600' };
    if (label.includes('出口')) return { Icon: TrendingUp, color: 'bg-blue-100 text-blue-600' };
    if (label.includes('进口')) return { Icon: TrendingDown, color: 'bg-rose-100 text-rose-600' };
    if (label.includes('净')) return { Icon: ArrowUpDown, color: 'bg-amber-100 text-amber-600' };
    if (label.includes('产品')) return { Icon: Package, color: 'bg-cyan-100 text-cyan-600' };
    if (label.includes('碳排放') || label.includes('碳')) return { Icon: BarChart3, color: 'bg-sky-100 text-sky-600' };
    if (label.includes('地区')) return { Icon: Globe2, color: 'bg-teal-100 text-teal-600' };
    if (label.includes('贸易伙伴')) return { Icon: Share2, color: 'bg-indigo-100 text-indigo-600' };
    return { Icon: BarChart3, color: 'bg-sky-100 text-sky-600' };
  };

  const showGlobalPanel = isGlobalView && countryTable === "table6";
  const hasPanelSelection = showGlobalPanel || Boolean(selectedCountry);
  const panelTitle = showGlobalPanel
    ? GLOBAL_PANEL_LABEL
    : selectedCountry
      ? (ISO3_TO_LABEL[selectedCountry.iso3] || selectedCountry.name)
      : "";
  const panelCode = showGlobalPanel ? GLOBAL_PANEL_CODE : (selectedCountry?.iso3 || "");

  return (
    <section className="w-full">
      <div className="relative overflow-hidden rounded-[24px] border border-white/80 bg-[linear-gradient(180deg,rgba(255,255,255,0.98),rgba(244,249,255,0.96))] shadow-[0_22px_60px_rgba(15,23,42,0.07)] flex flex-col">
        {/* ── Filter Bar ── */}
        <TradeMapFilters
          isGlobalView={isGlobalView}
          onActivateGlobalView={activateGlobalView}
          selectedExporter={selectedExporter}
          setSelectedExporter={handleExporterChange}
          selectedImporter={selectedImporter}
          setSelectedImporter={handleImporterChange}
          tradeDirection={tradeDirection}
          setTradeDirection={setTradeDirection}
          selectedCommodity={selectedCommodity}
          setSelectedCommodity={setSelectedCommodity}
          selectedYear={selectedYear}
          setSelectedYear={setYear}
          commodityOptions={commodityOptions}
          selectedDataField={selectedDataField}
          setSelectedDataField={setSelectedDataField}
          selectedEmissionsUnit={selectedEmissionsUnit}
          setSelectedEmissionsUnit={setSelectedEmissionsUnit}
          countryTable={countryTable}
          setCountryTable={setCountryTable}
        />

        {/* ── Map & Panel ── */}
        <div className="flex">
          {/* ── Map area ── */}
          <div ref={containerRef} className="relative flex-1 trade-map-container overflow-hidden bg-[#ecf3f9]" style={{ aspectRatio: '1.85 / 1' }}>


            <svg ref={svgRef} className="h-full w-full gpu-accelerate" />

            <div className="absolute bottom-3 left-4 flex flex-wrap items-center gap-4 rounded-full border border-white/70 bg-white/75 px-4 py-2 text-[11px] font-medium uppercase tracking-wider text-gray-500 shadow-[0_10px_24px_rgba(15,23,42,0.05)] backdrop-blur-sm">

              {selectedDataField === 'emissions' ? (
                <>
                  <div className="flex items-center gap-1">
                    <div className="h-[3px] w-5 rounded-full" style={{background: '#dc2626'}}></div>
                    <span className="text-gray-600">≥100亿</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="h-[2.5px] w-4 rounded-full" style={{background: '#eab308'}}></div>
                    <span className="text-gray-600">≥10亿</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="h-[2px] w-3 rounded-full" style={{background: '#2563eb'}}></div>
                    <span className="text-gray-600">≥3亿</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="h-[1.5px] w-3 rounded-full" style={{background: '#94a3b8'}}></div>
                    <span className="text-gray-600">&lt;3亿</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-1">
                    <div className="h-[3px] w-5 rounded-full" style={{background: '#dc2626'}}></div>
                    <span className="text-gray-600">≥1亿</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="h-[2.5px] w-4 rounded-full" style={{background: '#eab308'}}></div>
                    <span className="text-gray-600">≥1000万</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="h-[2px] w-3 rounded-full" style={{background: '#2563eb'}}></div>
                    <span className="text-gray-600">≥300万</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="h-[1.5px] w-3 rounded-full" style={{background: '#94a3b8'}}></div>
                    <span className="text-gray-600">&lt;300万</span>
                  </div>
                </>
              )}
            </div>

            {/* ── Hover Card ── */}
            {countryTable === "table6" && hoverCard && (() => {
              // Get the current flow value (consider selected commodity)
              const flowValue = selectedCommodity !== 'all' && hoverCard.flow.productBreakdown[selectedCommodity]
                ? (selectedDataField === 'emissions' 
                    ? hoverCard.flow.productBreakdown[selectedCommodity].emissions 
                    : hoverCard.flow.productBreakdown[selectedCommodity].qty)
                : (selectedDataField === 'emissions' 
                    ? hoverCard.flow.totalEmissions 
                    : hoverCard.flow.totalQty);
              
              // Get country totals
              const exporterTotals = countryTotals[hoverCard.flow.exporter] || { totalExports: 0, totalImports: 0 };
              const importerTotals = countryTotals[hoverCard.flow.importer] || { totalExports: 0, totalImports: 0 };
              
              // Calculate percentages (avoid division by zero)
              const exportPercent = exporterTotals.totalExports > 0
                ? Math.min(100, (flowValue / exporterTotals.totalExports) * 100)
                : 0;
              const importPercent = importerTotals.totalImports > 0
                ? Math.min(100, (flowValue / importerTotals.totalImports) * 100)
                : 0;

              // Calculate product share in flow (if selected)
              const productShare = selectedCommodity !== 'all' && hoverCard.flow.productBreakdown[selectedCommodity]
                ? (selectedDataField === 'emissions' 
                    ? (hoverCard.flow.productBreakdown[selectedCommodity].emissions / hoverCard.flow.totalEmissions) 
                    : (hoverCard.flow.productBreakdown[selectedCommodity].qty / hoverCard.flow.totalQty))
                : null;
              
              return (
                <div ref={hoverCardRef} className="pointer-events-none absolute z-20 w-[420px] rounded-3xl border border-white/20 bg-white/70 p-5 shadow-[0_8px_32px_rgba(0,0,0,0.12)] backdrop-blur-xl"
                  style={{
                    left: Math.max(18, Math.min(hoverCard.x + 24, (containerRef.current?.clientWidth || 360) - 438)),
                    top: Math.max(8, Math.min(hoverCard.y - 100, (containerRef.current?.clientHeight || 420) - 200))
                  }}>
                  
                  {/* Header: 产品/部门 */}
                  <div className="mb-4">
                    <p className="text-sm font-semibold text-gray-900">
                      {selectedCommodity !== 'all'
                        ? ENGLISH_TO_CHINESE[selectedCommodity] || selectedCommodity
                        : '全部产品/部门'}
                    </p>
                  </div>
                  
                  {/* Main Content: 横向布局 */}
                  <div className="flex items-center justify-between gap-4">
                    
                    {/* 左侧：出口国 */}
                    <div className="flex flex-col items-center gap-2 flex-1">
                      <CircularProgress 
                        percent={exportPercent} 
                        color="#ec4899" 
                        size={70} 
                        strokeWidth={8}
                      />
                      <p className="text-sm font-semibold text-gray-900">
                        {ISO3_TO_LABEL[hoverCard.flow.exporter] || hoverCard.flow.exporter}
                      </p>
                    </div>
                    
                    {/* 中间：箭头 + 数值 */}
                    <div className="flex flex-col items-center gap-1 flex-shrink-0">
                      <div className="text-gray-400">
                        <svg className="w-20 h-6" viewBox="0 0 100 30" fill="none">
                          <line x1="5" y1="15" x2="85" y2="15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                          <polygon points="85,10 95,15 85,20" fill="currentColor" />
                        </svg>
                      </div>
                      <div className="text-center">
                        <p className="text-3xl font-bold text-gray-900 tracking-tight">
                          {selectedDataField === 'emissions' 
                            ? fmtEmissions(
                                selectedCommodity !== 'all' && hoverCard.flow.productBreakdown[selectedCommodity]
                                  ? hoverCard.flow.productBreakdown[selectedCommodity].emissions
                                  : hoverCard.flow.totalEmissions
                              )
                            : formatChineseQuantity(
                                selectedCommodity !== 'all' && hoverCard.flow.productBreakdown[selectedCommodity]
                                  ? hoverCard.flow.productBreakdown[selectedCommodity].qty
                                  : hoverCard.flow.totalQty
                              )
                          }
                        </p>
                        {productShare && (
                          <p className="text-xs text-gray-400">
                            {Math.round(productShare * 100)}%
                          </p>
                        )}
                      </div>
                    </div>
                    
                    {/* 右侧：进口国 */}
                    <div className="flex flex-col items-center gap-2 flex-1">
                      <CircularProgress 
                        percent={importPercent} 
                        color="#0ea5e9" 
                        size={70} 
                        strokeWidth={8}
                      />
                      <p className="text-sm font-semibold text-gray-900">
                        {ISO3_TO_LABEL[hoverCard.flow.importer] || hoverCard.flow.importer}
                      </p>
                    </div>
                    
                  </div>
                </div>
              );
            })()}

          </div>

          {/* ── Country Info Side Panel ── */}
          <div className="flex w-[500px] shrink-0 flex-col gap-4 overflow-y-auto border-l border-sky-100/80 bg-[linear-gradient(180deg,rgba(255,255,255,0.98),rgba(247,251,255,0.96))] p-5">
            {hasPanelSelection ? (
              <div className="flex flex-col gap-4">
                <div className="rounded-[28px] border border-white/80 bg-white/90 p-4 shadow-[0_14px_38px_rgba(15,23,42,0.06)]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h4 className="truncate text-[2rem] font-bold leading-none tracking-tight text-gray-950">
                        {panelTitle}
                      </h4>
                    </div>
                    <span className="shrink-0 rounded-full border border-sky-100 bg-sky-50 px-3 py-1.5 font-mono text-sm font-semibold text-[#0080ff]">
                      {panelCode}
                    </span>
                  </div>

                  <div className="mt-4 space-y-3">
                    <div className="relative">
                      <select
                        value={countryTable}
                        onChange={e => setCountryTable(e.target.value as TableKey)}
                        className="w-full appearance-none rounded-2xl border border-sky-100 bg-white px-4 py-3 pl-10 pr-10 text-lg font-medium text-gray-900 shadow-[0_4px_12px_rgba(15,23,42,0.04)] outline-none transition-colors focus:border-[#0080ff]"
                      >
                        {TABLE_OPTIONS.map(opt => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                      <div className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">
                        <TableIcon className="h-5 w-5 text-[#0080ff]" />
                      </div>
                      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {countryTable === "table6" && (
                        <div className="flex rounded-2xl bg-gray-100 p-1">
                          <button
                            onClick={() => setViewMode('single')}
                            className={`rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
                              viewMode === 'single'
                                ? 'bg-white text-[#0080ff] shadow-sm'
                                : 'text-gray-500 hover:text-gray-700'
                            }`}
                          >
                            单年
                          </button>
                          <button
                            onClick={() => setViewMode('all')}
                            className={`rounded-xl px-4 py-2 text-sm font-semibold transition-all ${
                              viewMode === 'all'
                                ? 'bg-white text-[#0080ff] shadow-sm'
                                : 'text-gray-500 hover:text-gray-700'
                            }`}
                          >
                            累计(05-24)
                          </button>
                        </div>
                      )}

                    </div>

                    {!isStructurePiePanel && metricRows.length > 0 && (
                      <div className="grid grid-cols-2 gap-3">
                        {metricRows.map((row, i) => {
                          const { Icon, color } = getFieldMeta(row.label);
                          return (
                            <div
                              key={i}
                              className="rounded-2xl border border-gray-100 bg-[linear-gradient(135deg,rgba(255,255,255,0.98),rgba(247,250,255,0.92))] p-4 shadow-[0_2px_8px_rgba(15,23,42,0.04)]"
                            >
                              <div className="flex items-center gap-3">
                                <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${color}`}>
                                  <Icon className="h-5 w-5" />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-gray-500">{getMetricLabel(row.label)}</p>
                                  <p className="mt-1 whitespace-nowrap text-[0.98rem] font-bold leading-tight text-gray-950">{row.value}</p>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {isStructurePiePanel ? (
                      <TradeMapExportStructurePanel
                        rows={
                          countryTable === "table3"
                            ? productionStructureRows
                            : countryTable === "table4"
                              ? consumptionStructureRows
                              : exportStructureRows
                        }
                        selectedCommodity={selectedCommodity}
                        selectedDataField={countryTable === "table5" ? selectedDataField : "emissions"}
                        selectedEmissionsUnit={selectedEmissionsUnit}
                        selectedYear={selectedYear}
                        commodityLabelMap={ENGLISH_TO_CHINESE}
                        title={
                          countryTable === "table3"
                            ? "生产结构"
                            : countryTable === "table4"
                              ? "消费结构"
                              : "出口结构"
                        }
                        quantityLabel="出口量"
                      />
                    ) : null}

                    {!isStructurePiePanel && detailRows.length > 0 && (
                      <div className="grid grid-cols-1 gap-2">
                        {detailRows.map((row, i) => {
                          const { Icon, color } = getFieldMeta(row.label);
                          return (
                            <div
                              key={i}
                              className="flex items-center gap-3 rounded-2xl border border-gray-100 bg-white px-4 py-3 shadow-[0_2px_8px_rgba(15,23,42,0.04)]"
                            >
                              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${color}`}>
                                <Icon className="h-5 w-5" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-gray-500">{row.label}</p>
                                <p className="mt-1 text-base font-semibold leading-tight text-gray-950 break-words">{row.value}</p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {partnerRows.map((row, i) => {
                  try {
                    const partnerData = JSON.parse(row.value) as PartnerPanelData;
                    const showExport = partnerData.tradeDirection === 'both' || partnerData.tradeDirection === 'export';
                    const showImport = partnerData.tradeDirection === 'both' || partnerData.tradeDirection === 'import';
                    
                    const formatPartnerMetric = (value: number) => {
                      if (partnerData.selectedDataField === 'emissions') {
                        // 将数值转换为万吨格式
                        const normalized = value / 1000; // 从公斤转换为吨
                        const inTenThousand = normalized / 10000;
                        return inTenThousand.toFixed(1);
                      }
                      return formatChineseQuantity(value);
                    };

                    const exportData = partnerData.exportPartners.map((item, idx) => ({
                      rank: idx + 1,
                      countryCode: item.countryCode,
                      country: item.countryName,
                      flag: ISO3_TO_FLAG[item.countryCode] || '🌐',
                      value: formatPartnerMetric(item.value),
                      unit: partnerData.selectedDataField === 'emissions' ? '万吨' : '',
                      percent: item.percentage,
                    }));

                    const importData = partnerData.importPartners.map((item, idx) => ({
                      rank: idx + 1,
                      countryCode: item.countryCode,
                      country: item.countryName,
                      flag: ISO3_TO_FLAG[item.countryCode] || '🌐',
                      value: formatPartnerMetric(item.value),
                      unit: partnerData.selectedDataField === 'emissions' ? '万吨' : '',
                      percent: item.percentage,
                    }));

                    return (
                      <TradePartnerPodium 
                        key={i}
                        exportData={exportData}
                        importData={importData}
                        showExport={showExport}
                        showImport={showImport}
                      />
                    );
                  } catch {
                    return null;
                  }
                })}
              </div>
            ) : (
              /* Placeholder when no country selected */
              <div className="flex h-full min-h-[400px] flex-col items-center justify-center text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-sky-50">
                  <Globe2 className="h-8 w-8 text-[#0080ff]/60" />
                </div>
                <p className="mt-5 text-sm font-semibold text-gray-700">选择国家</p>
                <p className="mt-1.5 text-xs text-gray-400 leading-relaxed">
                  点击地图上的国家<br/>查看详细数据
                </p>
              </div>
            )}
          </div>
        </div>

        <TradeStatistics selectedCountry={selectedCountry} countryTable={countryTable} />
      </div>
      <TradeMapChatWidget
        selectedCountryIso3={selectedCountry?.iso3 || null}
        selectedCountryName={selectedCountry ? (ISO3_TO_LABEL[selectedCountry.iso3] || selectedCountry.name) : null}
        selectedYear={selectedYear}
        selectedCommodity={selectedCommodity}
        selectedDataField={selectedDataField}
        tradeDirection={tradeDirection}
        selectedExporter={selectedExporter}
        selectedImporter={selectedImporter}
      />
    </section>
  );
}
