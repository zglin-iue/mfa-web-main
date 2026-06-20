'use client';

import { useMemo, useState } from 'react';
import type { ComponentType, SVGProps } from 'react';
import dynamic from 'next/dynamic';
import { useAluminumData } from '@/components/providers/DataProvider';
import { useTradeStore } from '@/store/useTradeStore';
import { getSectorColor } from './sectorColors';
import { TrendingUp, BarChart3, Activity, Factory, ShoppingCart, ArrowUpRight, ArrowDownLeft, Orbit } from 'lucide-react';

const ReactECharts = dynamic(() => import('echarts-for-react'), { ssr: false });

const ISO3_TO_FLAG: Record<string, string> = {
  ABW: "🇦🇼", AFG: "🇦🇫", AGO: "🇦🇴", AIA: "🇦🇮", ALB: "🇦🇱",
  AND: "🇦🇩", ARE: "🇦🇪", ARG: "🇦🇷", ARM: "🇦🇲", ASM: "🇦🇸",
  ATA: "🇦🇶", ATF: "🇹🇫", ATG: "🇦🇬", AUS: "🇦🇺", AUT: "🇦🇹",
  AZE: "🇦🇿", BDI: "🇧🇮", BEL: "🇧🇪", BEN: "🇧🇯", BFA: "🇧🇫",
  BGD: "🇧🇩", BGR: "🇧🇬", BHR: "🇧🇭", BHS: "🇧🇸", BIH: "🇧🇦",
  BLM: "🇧🇱", BLR: "🇧🇾", BLZ: "🇧🇿", BMU: "🇧🇲", BOL: "🇧🇴",
  BRA: "🇧🇷", BRB: "🇧🇧", BRN: "🇧🇳", BTN: "🇧🇹", BWA: "🇧🇼",
  CAF: "🇨🇫", CAN: "🇨🇦", CHE: "🇨🇭", CHL: "🇨🇱", CHN: "🇨🇳",
  CIV: "🇨🇮", CMR: "🇨🇲", COD: "🇨🇩", COG: "🇨🇬", COK: "🇨🇰",
  COL: "🇨🇴", COM: "🇰🇲", CPV: "🇨🇻", CRI: "🇨🇷", CUB: "🇨🇺",
  CUW: "🇨🇼", CYM: "🇰🇾", CYP: "🇨🇾", CZE: "🇨🇿", DEU: "🇩🇪",
  DJI: "🇩🇯", DMA: "🇩🇲", DNK: "🇩🇰", DOM: "🇩🇴", DZA: "🇩🇿",
  ECU: "🇪🇨", EGY: "🇪🇬", ERI: "🇪🇷", ESP: "🇪🇸", EST: "🇪🇪",
  ETH: "🇪🇹", FIN: "🇫🇮", FJI: "🇫🇯", FLK: "🇫🇰", FRO: "🇫🇴",
  FSM: "🇫🇲", GAB: "🇬🇦", GBR: "🇬🇧", GEO: "🇬🇪", GHA: "🇬🇭",
  GIB: "🇬🇮", GIN: "🇬🇳", GMB: "🇬🇲", GNB: "🇬🇼", GNQ: "🇬🇶",
  GRC: "🇬🇷", GRD: "🇬🇩", GRL: "🇬🇱", GTM: "🇬🇹", GUM: "🇬🇺",
  GUY: "🇬🇾", HKG: "🇭🇰", HMD: "🇭🇲", HND: "🇭🇳", HRV: "🇭🇷",
  HTI: "🇭🇹", HUN: "🇭🇺", IDN: "🇮🇩", IND: "🇮🇳", IOT: "🇮🇴",
  IRL: "🇮🇪", IRN: "🇮🇷", IRQ: "🇮🇶", ISL: "🇮🇸", ISR: "🇮🇱",
  ITA: "🇮🇹", JAM: "🇯🇲", JOR: "🇯🇴", JPN: "🇯🇵", KAZ: "🇰🇿",
  KEN: "🇰🇪", KGZ: "🇰🇬", KHM: "🇰🇭", KIR: "🇰🇮", KNA: "🇰🇳",
  KOR: "🇰🇷", KWT: "🇰🇼", LAO: "🇱🇦", LBN: "🇱🇧", LBR: "🇱🇷",
  LBY: "🇱🇾", LCA: "🇱🇨", LKA: "🇱🇰", LSO: "🇱🇸", LTU: "🇱🇹",
  LUX: "🇱🇺", LVA: "🇱🇻", MAC: "🇲🇴", MAR: "🇲🇦", MDA: "🇲🇩",
  MDG: "🇲🇬", MDV: "🇲🇻", MEX: "🇲🇽", MHL: "🇲🇭", MKD: "🇲🇰",
  MLI: "🇲🇱", MLT: "🇲🇹", MMR: "🇲🇲", MNE: "🇲🇪", MNG: "🇲🇳",
  MNP: "🇲🇵", MOZ: "🇲🇿", MRT: "🇲🇷", MSR: "🇲🇸", MUS: "🇲🇺",
  MWI: "🇲🇼", MYS: "🇲🇾", NAM: "🇳🇦", NCL: "🇳🇨", NER: "🇳🇪",
  NFK: "🇳🇫", NGA: "🇳🇬", NIC: "🇳🇮", NLD: "🇳🇱", NOR: "🇳🇴",
  NPL: "🇳🇵", NRU: "🇳🇷", NZL: "🇳🇿", OMN: "🇴🇲", PAK: "🇵🇰",
  PAN: "🇵🇦", PER: "🇵🇪", PHL: "🇵🇭", PLW: "🇵🇼", PNG: "🇵🇬",
  POL: "🇵🇱", PRK: "🇰🇵", PRT: "🇵🇹", PRY: "🇵🇾", PSE: "🇵🇸",
  PYF: "🇵🇫", QAT: "🇶🇦", ROU: "🇷🇴", RUS: "🇷🇺", RWA: "🇷🇼",
  SAU: "🇸🇦", SDN: "🇸🇩", SEN: "🇸🇳", SGP: "🇸🇬", SHN: "🇸🇭",
  SLB: "🇸🇧", SLE: "🇸🇱", SLV: "🇸🇻", SMR: "🇸🇲", SOM: "🇸🇴",
  SPM: "🇵🇲", SRB: "🇷🇸", SSD: "🇸🇸", STP: "🇸🇹", SUR: "🇸🇷",
  SVK: "🇸🇰", SVN: "🇸🇮", SWE: "🇸🇪", SWZ: "🇸🇿", SXM: "🇸🇽",
  SYC: "🇸🇨", SYR: "🇸🇾", TCA: "🇹🇨", TCD: "🇹🇩", TGO: "🇹🇬",
  THA: "🇹🇭", TJK: "🇹🇯", TKM: "🇹🇲", TLS: "🇹🇱", TON: "🇹🇴",
  TTO: "🇹🇹", TUN: "🇹🇳", TUR: "🇹🇷", TUV: "🇹🇻", TZA: "🇹🇿",
  UGA: "🇺🇬", UKR: "🇺🇦", UMI: "🇺🇲", URY: "🇺🇾", USA: "🇺🇸",
  UZB: "🇺🇿", VAT: "🇻🇦", VCT: "🇻🇨", VEN: "🇻🇪", VGB: "🇻🇬",
  VNM: "🇻🇳", VUT: "🇻🇺", WLF: "🇼🇫", WSM: "🇼🇸", YEM: "🇾🇪",
  ZAF: "🇿🇦", ZMB: "🇿🇲", ZWE: "🇿🇼",
};

function compactValue(value: number) {
  if (value >= 1e12) return `${(value / 1e12).toFixed(1)}万亿`;
  if (value >= 1e8) return `${(value / 1e8).toFixed(1)}亿`;
  if (value >= 1e4) return `${(value / 1e4).toFixed(1)}万`;
  return `${Math.round(value)}`;
}

function compactTonValue(valueKg: number) {
  return compactValue(valueKg / 1000);
}

function formatEmissionsTon(value: number) {
  if (value >= 1e8) return `${(value / 1e8).toFixed(2)}亿吨`;
  if (value >= 1e4) return `${(value / 1e4).toFixed(2)}万吨`;
  return `${Math.round(value)}吨`;
}

type TrendMetricKey = 'production' | 'consumption' | 'exports' | 'imports';
type TrendViewKey = TrendMetricKey;



// ── Chart 1: Structure Year-over-Year Comparison Donut Chart ───────
export function StructureYoYChart({
  rows,
  selectedYear,
  selectedCountryIso,
  selectedCountryName,
  countryLabelMap,
  commodityLabelMap,
  title,
  heading,
}: {
  rows: Array<{
    year: number;
    location_code: string;
    sectorId: string;
    emissions: number;
  }>;
  selectedYear: number;
  selectedCountryIso: string | null;
  selectedCountryName?: string | null;
  countryLabelMap?: Record<string, string>;
  commodityLabelMap: Record<string, string>;
  title: string;
  heading?: string;
}) {
  const option = useMemo(() => {
    const prevYear = selectedYear - 1;

    const currentFiltered = rows.filter(
      (r) => r.year === selectedYear && (!selectedCountryIso || r.location_code === selectedCountryIso),
    );
    const prevFiltered = rows.filter(
      (r) => r.year === prevYear && (!selectedCountryIso || r.location_code === selectedCountryIso),
    );

    if (!currentFiltered.length || !prevFiltered.length) return null;

    // Aggregate by sector for both years
    const currentBySector = new Map<string, number>();
    const prevBySector = new Map<string, number>();

    currentFiltered.forEach((r) => {
      currentBySector.set(r.sectorId, (currentBySector.get(r.sectorId) || 0) + r.emissions);
    });
    prevFiltered.forEach((r) => {
      prevBySector.set(r.sectorId, (prevBySector.get(r.sectorId) || 0) + r.emissions);
    });

    const currentTotal = Array.from(currentBySector.values()).reduce((sum, v) => sum + v, 0);
    const prevTotal = Array.from(prevBySector.values()).reduce((sum, v) => sum + v, 0);
    const overallChange = prevTotal > 0 ? ((currentTotal - prevTotal) / prevTotal) * 100 : 0;

    // Build pie data with YoY change info
    const allSectors = new Set([...currentBySector.keys(), ...prevBySector.keys()]);
    const data = Array.from(allSectors)
      .map((sector) => {
        const currentVal = currentBySector.get(sector) || 0;
        const prevVal = prevBySector.get(sector) || 0;
        const yoyChange = prevVal > 0 ? ((currentVal - prevVal) / prevVal) * 100 : 0;
        return {
          name: commodityLabelMap[sector] || sector,
          value: currentVal,
          yoyChange,
          prevValue: prevVal,
          currentValue: currentVal,
          sectorId: sector,
        };
      })
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value);

    const getYoyColor = (sectorId: string) => {
      return {
        color: getSectorColor(sectorId),
        borderColor: '#ffffff',
        borderWidth: 2,
      };
    };

    return {
      animationDuration: 800,
      title: [
        {
          text: `${overallChange >= 0 ? '+' : ''}${overallChange.toFixed(1)}%`,
          left: '35%',
          top: '44%',
          textAlign: 'center',
          textVerticalAlign: 'middle',
          z: 100,
          textStyle: {
            color: overallChange >= 0 ? '#10b981' : '#ef4444',
            fontSize: 20,
            fontWeight: 700,
          },
        },
        {
          text: `同比 (${prevYear}-${selectedYear})`,
          left: '35%',
          top: '57%',
          textAlign: 'center',
          textVerticalAlign: 'middle',
          z: 100,
          textStyle: {
            color: '#94a3b8',
            fontSize: 10,
            fontWeight: 500,
          },
        },
      ],
      tooltip: {
        trigger: 'item',
        triggerOn: 'mousemove',
        backgroundColor: 'rgba(255, 255, 255, 0.96)',
        borderColor: 'rgba(226, 232, 240, 0.8)',
        borderWidth: 1,
        padding: [12, 16],
        shadowColor: 'rgba(15, 23, 42, 0.08)',
        shadowBlur: 12,
        textStyle: { color: '#1e293b', fontSize: 13 },
        axisPointer: {
          type: 'cross',
        },
        formatter: (params: { name: string; value: number; percent: number; data: { yoyChange: number; currentValue: number; prevValue: number } }) => {
          const { yoyChange, currentValue, prevValue } = params.data;
          const changeColor = yoyChange > 0 ? '#10b981' : yoyChange < 0 ? '#ef4444' : '#94a3b8';
          const changeSign = yoyChange > 0 ? '+' : '';
          return `<div style="font-weight:700;margin-bottom:4px">${params.name}</div>
                  <div style="display:flex;align-items:center;gap:8px">
                    <span style="color:#64748b">${selectedYear}年碳排放:</span>
                    <strong>${compactTonValue(currentValue)} 吨</strong>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;margin-top:2px">
                    <span style="color:#64748b">${prevYear}年碳排放:</span>
                    <strong>${compactTonValue(prevValue)} 吨</strong>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;margin-top:2px">
                    <span style="color:#64748b">同比变化:</span>
                    <strong style="color:${changeColor}">${changeSign}${yoyChange.toFixed(1)}%</strong>
                  </div>`;
        },
      },
      legend: {
        type: 'scroll',
        orient: 'vertical',
        right: 10,
        top: 20,
        bottom: 20,
        icon: 'circle',
        itemWidth: 10,
        itemHeight: 10,
        itemGap: 12,
        textStyle: { color: '#475569', fontSize: 11 },
        pageIconColor: '#64748b',
        pageTextStyle: { color: '#64748b' },
        legendHoverLink: true,
        tooltip: {
          show: true,
          backgroundColor: 'rgba(255, 255, 255, 0.96)',
          borderColor: 'rgba(226, 232, 240, 0.8)',
          borderWidth: 1,
          padding: [12, 16],
          shadowColor: 'rgba(15, 23, 42, 0.08)',
          shadowBlur: 12,
          textStyle: { color: '#1e293b', fontSize: 13 },
          formatter: (params: { name: string }) => {
            const item = data.find((d) => d.name === params.name);
            if (!item) return params.name;
            const { yoyChange, currentValue, prevValue } = item;
            const changeColor = yoyChange > 0 ? '#10b981' : yoyChange < 0 ? '#ef4444' : '#94a3b8';
            const changeSign = yoyChange > 0 ? '+' : '';
            return `<div style="font-weight:700;margin-bottom:4px">${params.name}</div>
                    <div style="display:flex;align-items:center;gap:8px">
                      <span style="color:#64748b">${selectedYear}年碳排放:</span>
                      <strong>${compactTonValue(currentValue)} 吨</strong>
                    </div>
                    <div style="display:flex;align-items:center;gap:8px;margin-top:2px">
                      <span style="color:#64748b">${prevYear}年碳排放:</span>
                      <strong>${compactTonValue(prevValue)} 吨</strong>
                    </div>
                    <div style="display:flex;align-items:center;gap:8px;margin-top:2px">
                      <span style="color:#64748b">同比变化:</span>
                      <strong style="color:${changeColor}">${changeSign}${yoyChange.toFixed(1)}%</strong>
                    </div>`;
          },
        },
        formatter: (name: string) => {
          const item = data.find((d) => d.name === name);
          if (item && item.yoyChange !== 0) {
            const sign = item.yoyChange > 0 ? '↑' : '↓';
            return `${name} ${sign}`;
          }
          return name;
        },
      },
      series: [
        {
          name: '碳排放同比',
          type: 'pie',
          radius: ['45%', '72%'],
          center: ['35%', '50%'],
          avoidLabelOverlap: true,
          itemStyle: {
            borderRadius: 6,
            borderColor: '#fff',
            borderWidth: 2,
          },
          label: {
            show: false,
          },
          emphasis: {
            label: {
              show: false,
            },
            labelLine: {
              show: false,
            },
            itemStyle: {
              shadowBlur: 16,
              shadowOffsetX: 0,
              shadowColor: 'rgba(0, 0, 0, 0.12)',
            },
          },
          labelLine: { show: false },
          data: data.map((item) => ({
            ...item,
            itemStyle: getYoyColor(item.sectorId),
          })),
        },
      ],
    };
  }, [rows, selectedYear, selectedCountryIso, commodityLabelMap]);

  if (!option) {
    return (
      <div className="flex h-[320px] items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/80">
        <p className="text-sm font-medium text-slate-400">暂无同比数据（需要连续两年数据）</p>
      </div>
    );
  }

  const countryFlag = selectedCountryIso ? ISO3_TO_FLAG[selectedCountryIso] || '' : '';
  const displayCountryName = selectedCountryIso
    ? countryLabelMap?.[selectedCountryIso] || selectedCountryName || selectedCountryIso
    : selectedCountryName || '';

  return (
    <div className="rounded-2xl border border-slate-200/50 bg-white/60 p-4 backdrop-blur-md shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <TrendingUp className="h-4 w-4 text-violet-500" />
        <h4 className="text-sm font-bold text-slate-900">
          {heading || `${title}同比变化`}
        </h4>
        <div className="ml-auto flex items-center gap-2">
          {selectedCountryIso && selectedCountryName ? (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/90 px-2.5 py-1 text-[10px] font-semibold text-slate-600 shadow-sm">
              {countryFlag ? <span>{countryFlag}</span> : null}
              <span>{displayCountryName}</span>
            </div>
          ) : null}
          <span className="text-[10px] font-medium text-slate-400">
            {selectedYear}年 vs {selectedYear - 1}年
          </span>
        </div>
      </div>
      <ReactECharts option={option} style={{ height: 320, width: '100%' }} notMerge lazyUpdate />
    </div>
  );
}

// ── Chart 2: Country Emissions Ranking ──────────────────────────────
type RankingMetric = 'production' | 'consumption' | 'exports' | 'imports';

const RANKING_METRICS: Record<RankingMetric, {
  label: string;
  tooltipLabel: string;
  accent: string;
  accentSoft: string;
  colorStops: Array<{ c1: string; c2: string }>;
  shadowColor: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}> = {
  production: {
    label: '生产端',
    tooltipLabel: '生产端排放',
    accent: '#2563eb',
    accentSoft: 'rgba(37, 99, 235, 0.16)',
    colorStops: [
      { c1: '#3b82f6', c2: '#60a5fa' },
      { c1: '#60a5fa', c2: '#93c5fd' },
      { c1: '#93c5fd', c2: '#bfdbfe' },
    ],
    shadowColor: 'rgba(59, 130, 246, 0.25)',
    icon: Factory,
  },
  consumption: {
    label: '消费端',
    tooltipLabel: '消费端排放',
    accent: '#059669',
    accentSoft: 'rgba(5, 150, 105, 0.16)',
    colorStops: [
      { c1: '#10b981', c2: '#34d399' },
      { c1: '#34d399', c2: '#6ee7b7' },
      { c1: '#6ee7b7', c2: '#a7f3d0' },
    ],
    shadowColor: 'rgba(16, 185, 129, 0.24)',
    icon: ShoppingCart,
  },
  exports: {
    label: '出口',
    tooltipLabel: '隐含出口排放',
    accent: '#d97706',
    accentSoft: 'rgba(217, 119, 6, 0.16)',
    colorStops: [
      { c1: '#f59e0b', c2: '#fbbf24' },
      { c1: '#fbbf24', c2: '#fcd34d' },
      { c1: '#fcd34d', c2: '#fde68a' },
    ],
    shadowColor: 'rgba(245, 158, 11, 0.24)',
    icon: ArrowUpRight,
  },
  imports: {
    label: '进口',
    tooltipLabel: '隐含进口排放',
    accent: '#e11d48',
    accentSoft: 'rgba(225, 29, 72, 0.16)',
    colorStops: [
      { c1: '#ef4444', c2: '#fb7185' },
      { c1: '#fb7185', c2: '#fda4af' },
      { c1: '#fda4af', c2: '#fecdd3' },
    ],
    shadowColor: 'rgba(239, 68, 68, 0.24)',
    icon: ArrowDownLeft,
  },
};

function CountryRankingChart({
  productionDataAll,
  tradeDataAll,
  selectedYear,
  isoLabelMap,
}: {
  productionDataAll: Array<{
    year: number;
    location_code: string;
    production_based_emissions_kgco2e: number;
    consumption_based_emissions_kgco2e: number;
  }>;
  tradeDataAll: Array<{
    year: number;
    location_code: string;
    embodied_exports_kgco2e: number;
    embodied_imports_kgco2e: number;
  }>;
  selectedYear: number;
  isoLabelMap: Record<string, string>;
}) {
  const [selectedMetric, setSelectedMetric] = useState<RankingMetric>('production');
  const metricConfig = RANKING_METRICS[selectedMetric];

  const option = useMemo(() => {
    const yearData = selectedMetric === 'production' || selectedMetric === 'consumption'
      ? productionDataAll
          .filter((r) => r.year === selectedYear)
          .map((r) => ({
            location_code: r.location_code,
            value: selectedMetric === 'production'
              ? r.production_based_emissions_kgco2e
              : r.consumption_based_emissions_kgco2e,
          }))
      : tradeDataAll
          .filter((r) => r.year === selectedYear)
          .map((r) => ({
            location_code: r.location_code,
            value: selectedMetric === 'exports'
              ? r.embodied_exports_kgco2e
              : r.embodied_imports_kgco2e,
          }));
    if (!yearData.length) return null;

    const globalTotal = yearData.reduce((sum, r) => sum + r.value, 0) / 1000;
    const sorted = yearData
      .filter((r) => r.value > 0)
      .map((r) => ({
        name: isoLabelMap[r.location_code] || r.location_code,
        code: r.location_code,
        value: r.value / 1000,
        percent: globalTotal > 0 ? ((r.value / 1000) / globalTotal) * 100 : 0,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);

    if (!sorted.length) return null;

    const nameToCode = new Map(sorted.map((d) => [d.name, d.code]));

    const getBarColor = (index: number) => {
      const c = metricConfig.colorStops[index] || { c1: '#cbd5e1', c2: '#e2e8f0' };
      return { type: 'linear', x: 0, y: 0, x2: 1, y2: 0, colorStops: [{ offset: 0, color: c.c1 }, { offset: 1, color: c.c2 }] };
    };

    const maxValue = sorted[0]?.value || 0;
    const xMax = Math.max(Math.ceil(maxValue * 1.12 / 1e8) * 1e8, maxValue * 1.12);

    return {
      animationDuration: 800,
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: 'rgba(255, 255, 255, 0.96)',
        borderColor: 'rgba(226, 232, 240, 0.8)',
        borderWidth: 1,
        padding: [12, 16],
        shadowColor: 'rgba(15, 23, 42, 0.08)',
        shadowBlur: 12,
        textStyle: { color: '#1e293b', fontSize: 13 },
        formatter: (params: Array<{ name: string; value: number; color: string }>) => {
          const item = params[0];
          const dataItem = sorted.find((d) => d.name === item.name);
          return `<div style="font-weight:700;margin-bottom:4px">${item.name}</div>
                  <div style="display:flex;align-items:center;gap:8px">
                    <span style="color:#64748b">${metricConfig.tooltipLabel}:</span>
                    <strong>${compactValue(item.value)}吨</strong>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;margin-top:2px">
                    <span style="color:#64748b">全球占比:</span>
                    <strong>${dataItem?.percent.toFixed(2)}%</strong>
                  </div>`;
        },
      },
      grid: { left: 16, right: 16, top: 12, bottom: 12, containLabel: true },
      xAxis: {
        type: 'value',
        max: xMax,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: '#f1f5f9', type: 'dashed' } },
        axisLabel: {
            color: '#94a3b8',
            fontSize: 10,
            formatter: (value: number) => formatEmissionsTon(value / 1000),
          },
      },
      yAxis: {
        type: 'category',
        data: sorted.map((d) => d.name).reverse(),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: '#475569',
          fontSize: 11,
          fontWeight: 500,
          formatter: (name: string) => {
            const code = nameToCode.get(name) || '';
            const flag = ISO3_TO_FLAG[code] || '';
            return flag ? `${flag} ${name}` : name;
          },
        },
      },
      series: [
        {
          name: `${metricConfig.label}碳排放`,
          type: 'bar',
          data: sorted.map((d, i) => ({
            value: d.value,
            itemStyle: {
              color: getBarColor(i),
              borderRadius: [0, 6, 6, 0],
            },
          })).reverse(),
          barWidth: 18,
          label: {
            show: true,
            position: 'right',
            formatter: (params: { value: number }) => formatEmissionsTon(params.value / 1000),
            color: '#64748b',
            fontSize: 11,
            fontWeight: 500,
          },
          emphasis: {
            itemStyle: {
              shadowBlur: 8,
              shadowColor: metricConfig.shadowColor,
            },
          },
        },
      ],
    };
  }, [productionDataAll, tradeDataAll, selectedYear, isoLabelMap, selectedMetric, metricConfig]);

  const renderMetricButton = (metric: RankingMetric) => {
    const config = RANKING_METRICS[metric];
    const Icon = config.icon;
    const isActive = selectedMetric === metric;

    return (
      <button
        key={metric}
        type="button"
        onClick={() => setSelectedMetric(metric)}
        className={`group relative inline-flex h-8 min-w-[64px] items-center justify-center rounded-[10px] px-3 text-[11px] font-semibold tracking-[0.01em] transition-all duration-200 ${
          isActive
            ? 'text-slate-950 shadow-[0_8px_20px_rgba(15,23,42,0.08)]'
            : 'text-slate-500 hover:bg-white/80 hover:text-slate-800'
        }`}
        style={isActive ? {
          background: `linear-gradient(180deg, rgba(255,255,255,0.98), rgba(248,250,252,0.94))`,
          boxShadow: `0 1px 0 rgba(255,255,255,0.9) inset, 0 0 0 1px rgba(226,232,240,0.9), 0 10px 20px -14px ${config.accentSoft}`,
        } : undefined}
      >
        <Icon
          className={`mr-1.5 h-3.5 w-3.5 transition-all duration-200 ${isActive ? 'scale-100 opacity-100' : 'scale-85 opacity-60 group-hover:opacity-90'}`}
          style={{ color: config.accent }}
        />
        {config.label}
      </button>
    );
  };

  if (!option) {
    return (
      <div className="flex h-[408px] flex-col rounded-2xl border border-slate-200/50 bg-white/60 p-4 backdrop-blur-md shadow-sm">
      <div className="mb-3 flex items-center gap-2">
          <div
            className="relative flex h-4 w-4 items-center justify-center rounded-full"
            style={{ backgroundColor: metricConfig.accentSoft }}
          >
            <div
              className="absolute h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: metricConfig.accent, boxShadow: `0 0 0 3px ${metricConfig.accentSoft}` }}
            />
            <div className="absolute h-1 w-1 rounded-full bg-white/90" />
          </div>
          <h4 className="text-sm font-bold text-slate-900">国家碳排放 TOP 10</h4>
          <span className="ml-auto text-[10px] font-medium text-slate-400">
            {selectedYear}年 · {metricConfig.label}
          </span>
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[14px] border border-slate-200/90 bg-[linear-gradient(180deg,rgba(248,250,252,0.9),rgba(241,245,249,0.88))] p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
            {(['production', 'consumption'] as RankingMetric[]).map(renderMetricButton)}
          </div>
          <div className="inline-flex rounded-[14px] border border-slate-200/90 bg-[linear-gradient(180deg,rgba(248,250,252,0.9),rgba(241,245,249,0.88))] p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
            {(['exports', 'imports'] as RankingMetric[]).map(renderMetricButton)}
          </div>
        </div>
        <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/80">
          <p className="text-sm font-medium text-slate-400">暂无{metricConfig.label}排放数据</p>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200/50 bg-white/60 p-4 backdrop-blur-md shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <BarChart3 
          className="h-4 w-4"
          style={{ 
            color: metricConfig.accent, 
            filter: `drop-shadow(0 0 4px ${metricConfig.accentSoft})`
          }} 
        />
        <h4 className="text-sm font-bold text-slate-900">国家碳排放 TOP 10</h4>
        <span className="ml-auto text-[10px] font-medium text-slate-400">
          {selectedYear}年 · {metricConfig.label}
        </span>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-[14px] border border-slate-200/90 bg-[linear-gradient(180deg,rgba(248,250,252,0.9),rgba(241,245,249,0.88))] p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
          {(['production', 'consumption'] as RankingMetric[]).map(renderMetricButton)}
        </div>
        <div className="inline-flex rounded-[14px] border border-slate-200/90 bg-[linear-gradient(180deg,rgba(248,250,252,0.9),rgba(241,245,249,0.88))] p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
          {(['exports', 'imports'] as RankingMetric[]).map(renderMetricButton)}
        </div>
      </div>
      <ReactECharts option={option} style={{ height: 320, width: '100%' }} notMerge lazyUpdate />
    </div>
  );
}

// ── Chart 3: Sector Emissions Pie Chart ─────────────────────────────

function SectorEmissionsChart({
  rows,
  bilateralFlowsAll,
  countryTable,
  selectedYear,
  selectedCountryIso,
  selectedCountryName,
  countryLabelMap,
  commodityLabelMap,
}: {
  rows: Array<{
    year: number;
    location_code: string;
    sectorId: string;
    emissions: number;
  }>;
  bilateralFlowsAll: Array<{
    year: number;
    exporter_location_code: string;
    importer_location_code: string;
    "product_id / sector": string;
    embodied_exports_kgco2e: number;
  }>;
  countryTable: 'table3' | 'table4' | 'table5' | 'table6';
  selectedYear: number;
  selectedCountryIso: string | null;
  selectedCountryName?: string | null;
  countryLabelMap?: Record<string, string>;
  commodityLabelMap: Record<string, string>;
}) {
  const option = useMemo(() => {
    const directRows = rows.filter(
      (r) => r.year === selectedYear && (!selectedCountryIso || r.location_code === selectedCountryIso),
    );

    let effectiveRows = directRows;

    if (!effectiveRows.length && selectedCountryIso && (countryTable === 'table4' || countryTable === 'table5')) {
      const exportFallback = bilateralFlowsAll.filter(
        (row) => row.year === selectedYear && row.exporter_location_code === selectedCountryIso,
      );
      const importFallback = bilateralFlowsAll.filter(
        (row) => row.year === selectedYear && row.importer_location_code === selectedCountryIso,
      );

      const fallbackSource = countryTable === 'table4'
        ? importFallback
        : exportFallback.length
          ? exportFallback
          : importFallback;

      effectiveRows = fallbackSource.map((row) => ({
        year: row.year,
        location_code: selectedCountryIso,
        sectorId: row['product_id / sector'],
        emissions: row.embodied_exports_kgco2e,
      }));
    }

    if (!effectiveRows.length) return null;

    const bySector = new Map<string, number>();
    effectiveRows.forEach((row) => {
      bySector.set(row.sectorId, (bySector.get(row.sectorId) || 0) + row.emissions);
    });

    const total = Array.from(bySector.values()).reduce((sum, value) => sum + value, 0);
    if (total <= 0) return null;

    const rawData = Array.from(bySector.entries())
      .map(([sectorId, value]) => ({
        sectorId,
        name: commodityLabelMap[sectorId] || sectorId,
        value,
        percent: (value / total) * 100,
      }))
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value);

    const chartData = rawData;

    return {
      animationDuration: 700,
      title: [
        {
          text: compactTonValue(total),
          left: '35%',
          top: '44%',
          textAlign: 'center',
          textVerticalAlign: 'middle',
          z: 100,
          textStyle: {
            color: '#0f172a',
            fontSize: 18,
            fontWeight: 700,
          },
        },
        {
          text: `${selectedYear}年总碳排放`,
          left: '35%',
          top: '57%',
          textAlign: 'center',
          textVerticalAlign: 'middle',
          z: 100,
          textStyle: {
            color: '#94a3b8',
            fontSize: 10,
            fontWeight: 500,
          },
        },
      ],
      tooltip: {
        trigger: 'item',
        triggerOn: 'mousemove',
        backgroundColor: 'rgba(255, 255, 255, 0.96)',
        borderColor: 'rgba(226, 232, 240, 0.8)',
        borderWidth: 1,
        padding: [12, 16],
        shadowColor: 'rgba(15, 23, 42, 0.08)',
        shadowBlur: 12,
        textStyle: { color: '#1e293b', fontSize: 13 },
        formatter: (params: { name: string; data: { value: number; percent: number } }) => {
          const item = params.data;
          return `<div style="font-weight:700;margin-bottom:4px">${params.name}</div>
                  <div style="display:flex;align-items:center;gap:8px">
                    <span style="color:#64748b">${selectedYear}年碳排放:</span>
                    <strong>${compactTonValue(item.value)} 吨</strong>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;margin-top:2px">
                    <span style="color:#64748b">占比:</span>
                    <strong style="color:#2563eb">${item.percent.toFixed(1)}%</strong>
                  </div>`;
        },
      },
      legend: {
        type: 'scroll',
        orient: 'vertical',
        right: 10,
        top: 20,
        bottom: 20,
        icon: 'circle',
        itemWidth: 10,
        itemHeight: 10,
        itemGap: 12,
        textStyle: { color: '#475569', fontSize: 11 },
        pageIconColor: '#64748b',
        pageTextStyle: { color: '#64748b' },
        legendHoverLink: true,
        tooltip: {
          show: true,
          backgroundColor: 'rgba(255, 255, 255, 0.96)',
          borderColor: 'rgba(226, 232, 240, 0.8)',
          borderWidth: 1,
          padding: [12, 16],
          shadowColor: 'rgba(15, 23, 42, 0.08)',
          shadowBlur: 12,
          textStyle: { color: '#1e293b', fontSize: 13 },
          formatter: (params: { name: string }) => {
            const item = chartData.find((entry) => entry.name === params.name);
            if (!item) return params.name;
            return `<div style="font-weight:700;margin-bottom:4px">${params.name}</div>
                    <div style="display:flex;align-items:center;gap:8px">
                      <span style="color:#64748b">${selectedYear}年碳排放:</span>
                      <strong>${compactTonValue(item.value)} 吨</strong>
                    </div>
                    <div style="display:flex;align-items:center;gap:8px;margin-top:2px">
                      <span style="color:#64748b">占比:</span>
                      <strong style="color:#2563eb">${item.percent.toFixed(1)}%</strong>
                    </div>`;
          },
        },
        formatter: (name: string) => {
          const item = chartData.find((entry) => entry.name === name);
          return item ? `${name}  ${item.percent.toFixed(1)}%` : name;
        },
      },
      series: [
        {
          name: '产品碳排放占比',
          type: 'pie',
          radius: ['45%', '72%'],
          center: ['35%', '50%'],
          avoidLabelOverlap: true,
          itemStyle: {
            borderRadius: 6,
            borderColor: '#fff',
            borderWidth: 2,
          },
          label: {
            show: false,
          },
          emphasis: {
            focus: 'self',
            scale: true,
            scaleSize: 6,
            itemStyle: {
              shadowBlur: 16,
              shadowOffsetX: 0,
              shadowColor: 'rgba(0, 0, 0, 0.12)',
            },
          },
          labelLine: { show: false },
          data: chartData.map((item) => ({
            ...item,
            itemStyle: {
              color: getSectorColor(item.sectorId),
              borderColor: '#ffffff',
              borderWidth: 2,
            },
          })),
        },
      ],
    };
  }, [rows, bilateralFlowsAll, countryTable, selectedYear, selectedCountryIso, commodityLabelMap]);

  if (!option) {
    return (
      <div className="flex h-[320px] items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/80">
        <p className="text-sm font-medium text-slate-400">暂无产品碳排放数据</p>
      </div>
    );
  }

  const countryFlag = selectedCountryIso ? ISO3_TO_FLAG[selectedCountryIso] || '' : '';
  const displayCountryName = selectedCountryIso
    ? countryLabelMap?.[selectedCountryIso] || selectedCountryName || selectedCountryIso
    : selectedCountryName || '';

  return (
    <div className="rounded-2xl border border-slate-200/50 bg-white/60 p-4 backdrop-blur-md shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <Activity className="h-4 w-4 text-emerald-500" />
        <h4 className="text-sm font-bold text-slate-900">产品碳排放</h4>
        <div className="ml-auto flex items-center gap-2">
          {selectedCountryIso && selectedCountryName ? (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/90 px-2.5 py-1 text-[10px] font-semibold text-slate-600 shadow-sm">
              {countryFlag ? <span>{countryFlag}</span> : null}
              <span>{displayCountryName}</span>
            </div>
          ) : null}
          <span className="text-[10px] font-medium text-slate-400">{selectedYear}年</span>
        </div>
      </div>
      <ReactECharts option={option} style={{ height: 320, width: '100%' }} notMerge lazyUpdate />
    </div>
  );
}

// ── Chart 4: Annual Trend Line Chart ────────────────────────────────
function AnnualTrendChart({
  productionDataAll,
  tradeDataAll,
}: {
  productionDataAll: Array<{
    year: number;
    location_code: string;
    production_based_emissions_kgco2e: number;
    consumption_based_emissions_kgco2e: number;
  }>;
  tradeDataAll: Array<{
    year: number;
    location_code: string;
    embodied_exports_kgco2e: number;
    embodied_imports_kgco2e: number;
  }>;
}) {
  const [activeView, setActiveView] = useState<TrendViewKey>('production');

  const trendData = useMemo(() => {
    if (!productionDataAll.length || !tradeDataAll.length) return null;

    const byYear = new Map<number, { production: number; consumption: number; exports: number; imports: number }>();

    productionDataAll.forEach((r) => {
      const current = byYear.get(r.year) || { production: 0, consumption: 0, exports: 0, imports: 0 };
      current.production += r.production_based_emissions_kgco2e / 1000;
      current.consumption += r.consumption_based_emissions_kgco2e / 1000;
      byYear.set(r.year, current);
    });

    tradeDataAll.forEach((r) => {
      const current = byYear.get(r.year) || { production: 0, consumption: 0, exports: 0, imports: 0 };
      current.exports += r.embodied_exports_kgco2e / 1000;
      current.imports += r.embodied_imports_kgco2e / 1000;
      byYear.set(r.year, current);
    });

    const years = Array.from(byYear.keys()).sort();
    if (!years.length) return null;

    const latestYear = years[years.length - 1];
    const previousYear = years[years.length - 2];

    const seriesMeta = [
      {
        key: 'production' as const,
        name: '生产端',
        color: '#20b8ac',
        softColor: 'rgba(32, 184, 172, 0.18)',
        lineColor: '#169f96',
        Icon: Factory,
      },
      {
        key: 'consumption' as const,
        name: '消费端',
        color: '#e8798e',
        softColor: 'rgba(232, 121, 142, 0.18)',
        lineColor: '#c36f7e',
        Icon: ShoppingCart,
      },
      {
        key: 'exports' as const,
        name: '出口',
        color: '#f6a21a',
        softColor: 'rgba(246, 162, 26, 0.18)',
        lineColor: '#d18912',
        Icon: ArrowUpRight,
      },
      {
        key: 'imports' as const,
        name: '进口',
        color: '#ef5b6f',
        softColor: 'rgba(239, 91, 111, 0.18)',
        lineColor: '#c85f6f',
        Icon: ArrowDownLeft,
      },
    ];

    const series = seriesMeta.map((meta) => {
      const values = years.map((year) => byYear.get(year)?.[meta.key] || 0);
      const latestValue = values[values.length - 1] || 0;
      const previousValue = previousYear ? values[values.length - 2] || 0 : 0;
      const delta = previousValue > 0 ? ((latestValue - previousValue) / previousValue) * 100 : 0;
      const yoyValues = values.map((value, index) => {
        const previous = values[index - 1];
        return index > 0 && previous > 0 ? ((value - previous) / previous) * 100 : null;
      });

      return {
        ...meta,
        values,
        yoyValues,
        latestValue,
        delta,
      };
    });

    return {
      years,
      latestYear,
      series,
    };
  }, [productionDataAll, tradeDataAll]);

  const activeMetricKeys = useMemo<TrendMetricKey[]>(() => {
    return [activeView];
  }, [activeView]);

  const option = useMemo(() => {
    if (!trendData) return null;

    const { years, series } = trendData;
    const activeSeries = series.filter((item) => activeMetricKeys.includes(item.key));
    const yoyDomain = activeSeries
      .flatMap((item) => item.yoyValues)
      .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
    const yoyAbsMax = yoyDomain.length ? Math.max(...yoyDomain.map((value) => Math.abs(value))) : 0;
    const yoyAxisLimit = Math.max(20, Math.ceil((yoyAbsMax + 6) / 10) * 10);
    const yoyAxisInterval = yoyAxisLimit <= 20 ? 5 : 10;

    return {
      animationDuration: 900,
      animationEasing: 'cubicOut',
      color: activeSeries.map((item) => item.color),
      tooltip: {
        trigger: 'axis',
        axisPointer: {
          type: 'shadow',
          snap: true,
          shadowStyle: { color: 'rgba(15, 23, 42, 0.045)' },
        },
        backgroundColor: 'rgba(255, 255, 255, 0.98)',
        borderColor: 'rgba(226, 232, 240, 1)',
        borderWidth: 1,
        padding: [12, 14],
        shadowColor: 'rgba(15, 23, 42, 0.15)',
        shadowBlur: 18,
        shadowOffsetY: 4,
        textStyle: { color: '#1e293b', fontSize: 13 },
        formatter: (rawParams: Array<{ seriesName: string; value: number | null; color: string; axisValue: number; seriesType: string }>) => {
          const bars = rawParams.filter((item) => item.seriesType === 'bar');
          const lines = rawParams.filter((item) => item.seriesType === 'line');
          const year = rawParams[0]?.axisValue || '';
          const barRows = bars
            .map(
              (item) =>
                `<div style="display:flex;align-items:center;justify-content:space-between;gap:28px;margin-top:8px">
                  <span style="display:inline-flex;align-items:center;gap:8px;color:#475569;font-weight:700">
                    <span style="width:10px;height:10px;border-radius:3px;background:${item.color};display:inline-block"></span>
                    ${item.seriesName}
                  </span>
                  <strong style="color:#0f172a;font-family:system-ui;font-size:14px">${formatEmissionsTon(Number(item.value || 0) / 1000)}</strong>
                </div>`,
            )
            .join('');
          const lineRows = lines
            .map((item) => {
              const value = typeof item.value === 'number' ? `${item.value >= 0 ? '+' : ''}${item.value.toFixed(1)}%` : '暂无';
              return `<div style="display:flex;align-items:center;justify-content:space-between;gap:28px;margin-top:6px">
                <span style="display:inline-flex;align-items:center;gap:8px;color:#64748b;font-weight:600">
                  <span style="width:18px;height:2px;border-radius:999px;background:${item.color};display:inline-block"></span>
                  ${item.seriesName}
                </span>
                <strong style="color:${item.color};font-family:system-ui;font-size:13px">${value}</strong>
              </div>`;
            })
            .join('');

          return `<div style="min-width:240px">
            <div style="font-size:13px;font-weight:800;color:#0f172a;border-bottom:1px solid #e2e8f0;padding-bottom:8px;margin-bottom:4px">${year} 年</div>
            ${barRows}
            <div style="height:1px;background:#f1f5f9;margin:8px 0 2px"></div>
            ${lineRows}
          </div>`;
        },
      },
      legend: { show: false },
      grid: {
        left: '4%',
        right: '5%',
        top: '12%',
        bottom: '12%',
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        boundaryGap: true,
        data: years,
        axisLine: {
          lineStyle: {
            color: 'rgba(15, 23, 42, 0.14)',
            width: 1,
          },
        },
        axisTick: { show: false },
        axisLabel: {
          color: '#8a929e',
          fontSize: 12,
          fontWeight: 600,
          margin: 14,
        },
        splitLine: {
          show: true,
          lineStyle: {
            color: 'rgba(15, 23, 42, 0.055)',
          },
        },
      },
      yAxis: [
        {
          type: 'value',
          name: '排放量（吨）',
          nameTextStyle: {
            color: '#94a3b8',
            fontSize: 11,
            fontWeight: 600,
            padding: [0, 0, 8, 0],
          },
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: {
            lineStyle: {
              color: 'rgba(15, 23, 42, 0.055)',
            },
          },
          axisLabel: {
            color: '#9aa3ae',
            fontSize: 11,
            fontWeight: 600,
            formatter: (value: number) => formatEmissionsTon(value / 1000),
          },
        },
        {
          type: 'value',
          nameTextStyle: {
            color: '#b48b94',
            fontSize: 11,
            fontWeight: 700,
            padding: [0, 0, 8, 0],
          },
          min: -yoyAxisLimit,
          max: yoyAxisLimit,
          interval: yoyAxisInterval,
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
          axisLabel: {
            color: '#b48b94',
            fontSize: 11,
            fontWeight: 600,
            formatter: (value: number) => `${value}%`,
          },
        },
      ],
      series: activeSeries.flatMap((item) => [
        {
          name: item.name,
          type: 'bar',
          yAxisIndex: 0,
          z: 2,
          barMaxWidth: activeSeries.length === 1 ? 42 : 32,
          barGap: '18%',
          barCategoryGap: activeSeries.length === 1 ? '56%' : '42%',
          itemStyle: {
            borderRadius: [6, 6, 0, 0],
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: item.color },
                { offset: 0.58, color: item.softColor.replace('0.18', '0.52') },
                { offset: 1, color: item.softColor },
              ],
            },
          },
          data: item.values,
          label: {
            show: false,
          },
        },
        {
          name: `${item.name}同比`,
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.2,
          smoothMonotone: 'x',
          z: 5,
          data: item.yoyValues,
          connectNulls: false,
          symbol: 'circle',
          symbolSize: 7,
          showSymbol: true,
          lineStyle: {
            color: item.lineColor,
            width: 2.25,
            shadowColor: item.softColor.replace('0.18', '0.5'),
            shadowBlur: 6,
          },
          itemStyle: {
            color: item.lineColor,
            borderColor: '#ffffff',
            borderWidth: 2.5,
          },
        },
      ]),
    };
  }, [trendData, activeMetricKeys]);

  if (!option || !trendData) {
    return (
      <div className="flex h-[320px] items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/80">
        <p className="text-sm font-medium text-slate-400">暂无趋势数据</p>
      </div>
    );
  }

  const { series } = trendData;
  const activeSeries = series.filter((item) => activeMetricKeys.includes(item.key));
  const viewOptions: Array<{ key: TrendViewKey; label: string; Icon: typeof Factory; accent: string; accentSoft: string }> = [
    { key: 'production', label: '生产端', Icon: Factory, accent: '#2563eb', accentSoft: 'rgba(37, 99, 235, 0.16)' },
    { key: 'consumption', label: '消费端', Icon: ShoppingCart, accent: '#059669', accentSoft: 'rgba(5, 150, 105, 0.16)' },
    { key: 'exports', label: '出口', Icon: ArrowUpRight, accent: '#d97706', accentSoft: 'rgba(217, 119, 6, 0.16)' },
    { key: 'imports', label: '进口', Icon: ArrowDownLeft, accent: '#e11d48', accentSoft: 'rgba(225, 29, 72, 0.16)' },
  ];

  return (
    <div className="overflow-hidden rounded-[24px] border border-slate-200/70 bg-[linear-gradient(180deg,rgba(255,255,255,0.96),rgba(248,250,252,0.98))] p-6 shadow-[0_16px_42px_rgba(15,23,42,0.06)]">
      <div className="mb-5 flex flex-wrap items-start gap-4">
        <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
          <Activity className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h4 className="text-lg font-bold text-slate-900">年度碳排放趋势</h4>
        </div>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-[14px] border border-slate-200/90 bg-[linear-gradient(180deg,rgba(248,250,252,0.9),rgba(241,245,249,0.88))] p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
          {viewOptions.slice(0, 2).map(({ key, label, Icon, accent, accentSoft }) => {
            const selected = activeView === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveView(key)}
                className={`group relative inline-flex h-8 min-w-[64px] items-center justify-center rounded-[10px] px-3 text-[11px] font-semibold tracking-[0.01em] transition-all duration-200 ${
                  selected
                    ? 'text-slate-950'
                    : 'text-slate-500 hover:bg-white/80 hover:text-slate-800'
                }`}
                style={selected ? {
                  background: 'linear-gradient(180deg, rgba(255,255,255,0.98), rgba(248,250,252,0.94))',
                  boxShadow: `0 1px 0 rgba(255,255,255,0.9) inset, 0 0 0 1px rgba(226,232,240,0.9), 0 10px 20px -14px ${accentSoft}`,
                } : undefined}
              >
                <Icon
                  className={`mr-1.5 h-3.5 w-3.5 transition-all duration-200 ${selected ? 'scale-100 opacity-100' : 'scale-85 opacity-60 group-hover:opacity-90'}`}
                  style={{ color: accent }}
                />
                {label}
              </button>
            );
          })}
        </div>
        <div className="inline-flex rounded-[14px] border border-slate-200/90 bg-[linear-gradient(180deg,rgba(248,250,252,0.9),rgba(241,245,249,0.88))] p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
          {viewOptions.slice(2, 4).map(({ key, label, Icon, accent, accentSoft }) => {
            const selected = activeView === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveView(key)}
                className={`group relative inline-flex h-8 min-w-[64px] items-center justify-center rounded-[10px] px-3 text-[11px] font-semibold tracking-[0.01em] transition-all duration-200 ${
                  selected
                    ? 'text-slate-950'
                    : 'text-slate-500 hover:bg-white/80 hover:text-slate-800'
                }`}
                style={selected ? {
                  background: 'linear-gradient(180deg, rgba(255,255,255,0.98), rgba(248,250,252,0.94))',
                  boxShadow: `0 1px 0 rgba(255,255,255,0.9) inset, 0 0 0 1px rgba(226,232,240,0.9), 0 10px 20px -14px ${accentSoft}`,
                } : undefined}
              >
                <Icon
                  className={`mr-1.5 h-3.5 w-3.5 transition-all duration-200 ${selected ? 'scale-100 opacity-100' : 'scale-85 opacity-60 group-hover:opacity-90'}`}
                  style={{ color: accent }}
                />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-[20px] border border-slate-100 bg-white p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
        <ReactECharts option={option} style={{ height: 430, width: '100%' }} notMerge lazyUpdate />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-5 text-sm font-semibold text-slate-500">
        {activeSeries.map((item) => (
          <div key={item.key} className="flex items-center gap-2">
            <span
              className="h-3.5 w-3.5 rounded-[4px]"
              style={{ background: `linear-gradient(to top, ${item.softColor}, ${item.color})` }}
            />
            <span>{item.name}</span>
          </div>
        ))}
        <div className="flex items-center gap-2">
          <span className="h-0.5 w-6 rounded-full bg-[#c36f7e]" />
          <span>同比变化率</span>
        </div>
      </div>
    </div>
  );
}

// ── Chart 5: Bilateral Trade Flow Sankey ────────────────────────────
function BilateralFlowChart({
  bilateralFlowsAll,
  selectedYear,
  isoLabelMap,
  selectedCountry,
}: {
  bilateralFlowsAll: Array<{
    year: number;
    exporter_location_code: string;
    importer_location_code: string;
    'product_id / sector': string;
    export_qty_eq_t: number;
    embodied_exports_kgco2e: number;
  }>;
  selectedYear: number;
  isoLabelMap: Record<string, string>;
  selectedCountry?: { iso3: string; name: string } | null;
}) {
  const [topN, setTopN] = useState(10);
  const [inputValue, setInputValue] = useState('10');

  const handleApply = () => {
    const num = parseInt(inputValue, 10);
    if (!isNaN(num) && num > 0 && num <= 50) {
      setTopN(num);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleApply();
    }
  };

  const option = useMemo(() => {
    const yearData = bilateralFlowsAll.filter((r) => r.year === selectedYear);
    if (!yearData.length) return null;

    const focalIso = selectedCountry?.iso3 || null;
    if (!focalIso) return null;
    const focalLabel = isoLabelMap[focalIso] || selectedCountry?.name || focalIso;
    const importNodeColor = '#bfd6ff';
    const exportNodeColor = '#f8c5b8';
    const focusNodeColor = '#ef4444';
    const importFlowColor = 'rgba(96, 165, 250, 0.28)';
    const exportFlowColor = 'rgba(248, 113, 113, 0.26)';
    const clampLabel = (label: string, max = 8) => (label.length > max ? `${label.slice(0, max)}…` : label);

    const partnerMap = new Map<string, { exports: number; imports: number }>();
    yearData.forEach((r) => {
      if (r.exporter_location_code === focalIso && r.importer_location_code !== focalIso) {
        const partner = r.importer_location_code;
        const current = partnerMap.get(partner) || { exports: 0, imports: 0 };
        current.exports += r.embodied_exports_kgco2e;
        partnerMap.set(partner, current);
      }
      if (r.importer_location_code === focalIso && r.exporter_location_code !== focalIso) {
        const partner = r.exporter_location_code;
        const current = partnerMap.get(partner) || { exports: 0, imports: 0 };
        current.imports += r.embodied_exports_kgco2e;
        partnerMap.set(partner, current);
      }
    });

    const rankedPartners = Array.from(partnerMap.entries())
      .map(([partnerIso, flows]) => ({
        partnerIso,
        partnerLabel: isoLabelMap[partnerIso] || partnerIso,
        exports: flows.exports,
        imports: flows.imports,
        total: flows.exports + flows.imports,
        net: flows.exports - flows.imports,
      }))
      .filter((item) => item.total > 0)
      .sort((a, b) => b.total - a.total)
      .slice(0, topN);

    if (!rankedPartners.length) return null;

    const focalNodeName = `focus:${focalIso}`;
    const importPartners = rankedPartners
      .filter((item) => item.imports > 0)
      .sort((a, b) => b.imports - a.imports)
      .slice(0, Math.ceil(topN / 2));
    const exportPartners = rankedPartners
      .filter((item) => item.exports > 0)
      .sort((a, b) => b.exports - a.exports)
      .slice(0, Math.floor(topN / 2));

    const nodes = [
      ...importPartners.map((item) => ({
        name: `import:${item.partnerIso}`,
        displayName: item.partnerLabel,
        rawLabel: item.partnerLabel,
        direction: 'import' as const,
        itemStyle: {
          color: importNodeColor,
        },
      })),
      {
        name: focalNodeName,
        displayName: focalLabel,
        rawLabel: focalLabel,
        direction: 'focus' as const,
        itemStyle: {
          color: focusNodeColor,
        },
      },
      ...exportPartners.map((item) => ({
        name: `export:${item.partnerIso}`,
        displayName: item.partnerLabel,
        rawLabel: item.partnerLabel,
        direction: 'export' as const,
        itemStyle: {
          color: exportNodeColor,
        },
      })),
    ];

    const links = [
      ...importPartners.map((item) => ({
        source: `import:${item.partnerIso}`,
        target: focalNodeName,
        value: item.imports,
        partnerIso: item.partnerIso,
        partnerLabel: item.partnerLabel,
        direction: 'import' as const,
        imports: item.imports,
        exports: item.exports,
      })),
      ...exportPartners.map((item) => ({
        source: focalNodeName,
        target: `export:${item.partnerIso}`,
        value: item.exports,
        partnerIso: item.partnerIso,
        partnerLabel: item.partnerLabel,
        direction: 'export' as const,
        imports: item.imports,
        exports: item.exports,
      })),
    ];

    const totalImports = importPartners.reduce((sum, item) => sum + item.imports, 0);
    const totalExports = exportPartners.reduce((sum, item) => sum + item.exports, 0);

    return {
      animationDuration: 900,
      tooltip: {
        trigger: 'item',
        triggerOn: 'mousemove',
        backgroundColor: 'rgba(255, 255, 255, 0.97)',
        borderColor: 'rgba(226, 232, 240, 0.8)',
        borderWidth: 1,
        padding: [12, 16],
        shadowColor: 'rgba(15, 23, 42, 0.08)',
        shadowBlur: 14,
        textStyle: { color: '#1e293b', fontSize: 13 },
        formatter: (params: {
          dataType?: 'node' | 'edge';
          data?: {
            displayName?: string;
            rawLabel?: string;
            direction?: 'import' | 'export' | 'focus';
            partnerLabel?: string;
            imports?: number;
            exports?: number;
          };
          value?: number;
        }) => {
          const item = params.data;
          if (!item) return '';

          if (params.dataType === 'edge') {
            const isImport = item.direction === 'import';
            const heading = isImport
              ? `${item.partnerLabel} → ${focalLabel}`
              : `${focalLabel} → ${item.partnerLabel}`;
            const amountLabel = isImport ? '进口隐含碳' : '出口隐含碳';
            const net = (item.exports || 0) - (item.imports || 0);
            return `<div style="font-weight:700;margin-bottom:6px">${heading}</div>
                    <div style="display:flex;justify-content:space-between;gap:16px">
                      <span style="color:#64748b">${amountLabel}</span>
                      <strong>${compactTonValue(params.value || 0)} 吨</strong>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:16px;margin-top:4px">
                      <span style="color:#64748b">双向总量</span>
                      <strong>${compactTonValue((item.imports || 0) + (item.exports || 0))} 吨</strong>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:16px;margin-top:4px">
                      <span style="color:#64748b">${net >= 0 ? '净流出' : '净流入'} ${focalLabel}</span>
                      <strong style="color:${net >= 0 ? '#dc2626' : '#2563eb'}">${compactTonValue(Math.abs(net))} 吨</strong>
                    </div>`;
          }

          if (item.direction === 'focus') {
            return `<div style="font-weight:700;margin-bottom:6px">${focalLabel}</div>
                    <div style="display:flex;justify-content:space-between;gap:16px">
                      <span style="color:#64748b">重点进口通道</span>
                      <strong style="color:#2563eb">${compactTonValue(totalImports)} 吨</strong>
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:16px;margin-top:4px">
                      <span style="color:#64748b">重点出口通道</span>
                      <strong style="color:#f97360">${compactTonValue(totalExports)} 吨</strong>
                    </div>`;
          }

          return `<div style="font-weight:700;margin-bottom:6px">${item.displayName}</div>
                  <div style="display:flex;justify-content:space-between;gap:16px">
                    <span style="color:#64748b">${item.direction === 'import' ? '对华流入' : '自华流出'}</span>
                    <strong>${compactTonValue(params.value || 0)} 吨</strong>
                  </div>`;
        },
      },
      series: [
        {
          type: 'sankey',
          left: 112,
          right: 128,
          top: 30,
          bottom: 28,
          nodeWidth: 18,
          nodeGap: 16,
          nodeAlign: 'justify',
          draggable: false,
          layoutIterations: 48,
          emphasis: {
            focus: 'adjacency',
          },
          data: nodes,
          links: links.map((link) => ({
            ...link,
            lineStyle: {
              color: link.direction === 'import' ? importFlowColor : exportFlowColor,
              opacity: 0.92,
              curveness: 0.5,
            },
          })),
          lineStyle: {
            curveness: 0.5,
          },
          itemStyle: {
            borderWidth: 1.5,
            borderColor: '#ffffff',
          },
          label: {
            color: '#475569',
            fontSize: 11,
            fontWeight: 600,
            width: 84,
            overflow: 'truncate',
            ellipsis: '…',
            formatter: (node: { data: { displayName?: string } }) => clampLabel(node.data.displayName || ''),
          },
          levels: [
            {
              depth: 0,
              itemStyle: { borderColor: '#ffffff' },
              lineStyle: { color: importFlowColor, opacity: 0.92 },
              label: {
                position: 'left',
                align: 'right',
              },
            },
            {
              depth: 1,
              itemStyle: { borderColor: '#ffffff' },
              label: {
                color: '#0f172a',
                fontWeight: 700,
              },
            },
            {
              depth: 2,
              itemStyle: { borderColor: '#ffffff' },
              lineStyle: { color: exportFlowColor, opacity: 0.92 },
              label: {
                position: 'right',
                align: 'left',
              },
            },
          ],
        },
      ],
    };
  }, [bilateralFlowsAll, isoLabelMap, selectedCountry, selectedYear, topN]);

  if (!option) {
    return (
      <div className="flex h-[480px] items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/80">
        <p className="text-sm font-medium text-slate-400">
          {selectedCountry ? '暂无双边贸易数据' : '全球模式下请选择国家查看双边贸易流向'}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200/50 bg-white/60 p-4 backdrop-blur-md shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-50 ring-1 ring-slate-200/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.95)]">
          <Orbit className="h-3.5 w-3.5 text-slate-600" strokeWidth={1.8} />
        </div>
        <h4 className="text-sm font-bold text-slate-900">双边贸易碳排放流向</h4>
        <span className="ml-auto text-[10px] font-medium text-slate-400">
          {selectedYear}年 · TOP {topN} 伙伴
        </span>
        <div className="flex items-center gap-1 ml-2">
          <input
            type="number"
            min="1"
            max="50"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyPress={handleKeyPress}
            className="w-14 px-2 py-1 text-xs border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-400"
            placeholder="数量"
          />
          <button
            onClick={handleApply}
            className="px-2 py-1 text-xs font-medium text-white bg-blue-500 rounded-md hover:bg-blue-600 transition-colors"
          >
            应用
          </button>
        </div>
      </div>
      <ReactECharts option={option} style={{ height: 480, width: '100%' }} notMerge lazyUpdate />
    </div>
  );
}

// ── Main Component ──────────────────────────────────────────────────
interface TradeStatisticsProps {
  selectedCountry?: { iso3: string; name: string } | null;
  countryTable?: 'table3' | 'table4' | 'table5' | 'table6';
}

export default function TradeStatistics({ selectedCountry = null, countryTable = 'table5' }: TradeStatisticsProps) {
  const selectedYear = useTradeStore((state) => state.selectedYear);
  const {
    productionDataAll,
    tradeDataAll,
    exportStructureDataAll,
    prodStructureDataAll,
    consStructureDataAll,
    bilateralFlowsAll,
  } = useAluminumData();

  // Build ISO label map
  const isoLabelMap = useMemo(() => {
    const map: Record<string, string> = {};
    productionDataAll.forEach((r) => {
      if (!map[r.location_code]) {
        map[r.location_code] = r.location_code;
      }
    });
    // Common country names
    const commonNames: Record<string, string> = {
      CHN: '中国',
      USA: '美国',
      IND: '印度',
      RUS: '俄罗斯',
      JPN: '日本',
      DEU: '德国',
      KOR: '韩国',
      CAN: '加拿大',
      BRA: '巴西',
      GBR: '英国',
      FRA: '法国',
      ITA: '意大利',
      AUS: '澳大利亚',
      TUR: '土耳其',
      ARE: '阿联酋',
      MEX: '墨西哥',
      IDN: '印度尼西亚',
      SAU: '沙特阿拉伯',
      THA: '泰国',
      VNM: '越南',
      MYS: '马来西亚',
      PHL: '菲律宾',
      EGY: '埃及',
      PAK: '巴基斯坦',
      BGD: '孟加拉国',
      NGA: '尼日利亚',
      ETH: '埃塞俄比亚',
      ZAF: '南非',
      KEN: '肯尼亚',
      ARG: '阿根廷',
      CHL: '智利',
      PER: '秘鲁',
      COL: '哥伦比亚',
      VEN: '委内瑞拉',
      ECU: '厄瓜多尔',
      NOR: '挪威',
      SWE: '瑞典',
      FIN: '芬兰',
      DNK: '丹麦',
      NLD: '荷兰',
      BEL: '比利时',
      CHE: '瑞士',
      AUT: '奥地利',
      POL: '波兰',
      CZE: '捷克',
      HUN: '匈牙利',
      ROU: '罗马尼亚',
      GRC: '希腊',
      PRT: '葡萄牙',
      ESP: '西班牙',
      IRL: '爱尔兰',
      NZL: '新西兰',
      SGP: '新加坡',
      ISR: '以色列',
      UKR: '乌克兰',
      KAZ: '哈萨克斯坦',
      UZB: '乌兹别克斯坦',
      AZE: '阿塞拜疆',
      QAT: '卡塔尔',
      KWT: '科威特',
      IRQ: '伊拉克',
      IRN: '伊朗',
      SYR: '叙利亚',
      JOR: '约旦',
      LBN: '黎巴嫩',
      YEM: '也门',
      OMN: '阿曼',
      BHR: '巴林',
      LKA: '斯里兰卡',
      NPL: '尼泊尔',
      BTN: '不丹',
      MDV: '马尔代夫',
      AFG: '阿富汗',
      TJK: '塔吉克斯坦',
      KGZ: '吉尔吉斯斯坦',
      TKM: '土库曼斯坦',
      MNG: '蒙古',
      PRK: '朝鲜',
      TWN: '中国台湾',
      HKG: '中国香港',
      MAC: '中国澳门',
      KHM: '柬埔寨',
      LAO: '老挝',
      MMR: '缅甸',
      BRN: '文莱',
      TLS: '东帝汶',
      FJI: '斐济',
      PNG: '巴布亚新几内亚',
      SLB: '所罗门群岛',
      VUT: '瓦努阿图',
      NCL: '新喀里多尼亚',
      PYF: '法属波利尼西亚',
      GUM: '关岛',
      ASM: '美属萨摩亚',
      COK: '库克群岛',
      KIR: '基里巴斯',
      NRU: '瑙鲁',
      TON: '汤加',
      TUV: '图瓦卢',
      WSM: '萨摩亚',
      PLW: '帕劳',
      MHL: '马绍尔群岛',
      FSM: '密克罗尼西亚',
      CPV: '佛得角',
      GNB: '几内亚比绍',
      GIN: '几内亚',
      SLE: '塞拉利昂',
      LBR: '利比里亚',
      CIV: '科特迪瓦',
      GHA: '加纳',
      TGO: '多哥',
      BEN: '贝宁',
      NER: '尼日尔',
      MLI: '马里',
      BFA: '布基纳法索',
      SEN: '塞内加尔',
      GMB: '冈比亚',
      MRT: '毛里塔尼亚',
      GAB: '加蓬',
      COG: '刚果',
      COD: '刚果民主共和国',
      CAF: '中非共和国',
      TCD: '乍得',
      CMR: '喀麦隆',
      GNQ: '赤道几内亚',
      STP: '圣多美和普林西比',
      ERI: '厄立特里亚',
      DJI: '吉布提',
      SOM: '索马里',
      SDN: '苏丹',
      SSD: '南苏丹',
      UGA: '乌干达',
      RWA: '卢旺达',
      BDI: '布隆迪',
      TZA: '坦桑尼亚',
      MWI: '马拉维',
      MOZ: '莫桑比克',
      ZMB: '赞比亚',
      ZWE: '津巴布韦',
      BWA: '博茨瓦纳',
      NAM: '纳米比亚',
      SWZ: '斯威士兰',
      LSO: '莱索托',
      MDG: '马达加斯加',
      MUS: '毛里求斯',
      COM: '科摩罗',
      SYC: '塞舌尔',
      REU: '留尼汪',
      MAY: '马约特',
      MAR: '摩洛哥',
      DZA: '阿尔及利亚',
      TUN: '突尼斯',
      LBY: '利比亚',
      // Regional aggregates
      ROW: '世界其他地区',
      MEA: '中东及非洲',
      EUA: '欧盟地区',
      ROA: '亚洲其他地区',

    };
    Object.assign(map, commonNames);
    return map;
  }, [productionDataAll]);

  const commodityLabelMap: Record<string, string> = {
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

  const structureYoYRows = useMemo(() => {
    if (countryTable === 'table3') {
      return prodStructureDataAll.map((row) => ({
        year: row.year,
        location_code: row.location_code,
        sectorId: row.product_id,
        emissions: row.production_based_emissions_kgco2e,
      }));
    }

    if (countryTable === 'table4') {
      return consStructureDataAll.map((row) => ({
        year: row.year,
        location_code: row.location_code,
        sectorId: row.source_product_id,
        emissions: row.consumption_based_emissions_kgco2e,
      }));
    }

    return exportStructureDataAll.map((row) => ({
      year: row.year,
      location_code: row.location_code,
      sectorId: row['product_id / sector'],
      emissions: row.embodied_exports_kgco2e,
    }));
  }, [countryTable, prodStructureDataAll, consStructureDataAll, exportStructureDataAll]);

  const structureTitle = countryTable === 'table3'
    ? '生产结构'
    : countryTable === 'table4'
      ? '消费结构'
      : '出口结构';

  return (
    <div className="mt-8 w-full space-y-6">
      {/* Section Title */}
      <div className="flex items-center gap-3">
        <div className="h-px flex-1 bg-gradient-to-r from-transparent via-slate-300 to-transparent" />
        <span className="text-xs font-bold uppercase tracking-widest text-slate-400">
          Data Insights · {selectedYear}
        </span>
        <div className="h-px flex-1 bg-gradient-to-r from-transparent via-slate-300 to-transparent" />
      </div>

      {/* Row 1: Summary Charts */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <StructureYoYChart
          rows={structureYoYRows}
          selectedYear={selectedYear}
          selectedCountryIso={selectedCountry?.iso3 || null}
          selectedCountryName={selectedCountry?.name || null}
          countryLabelMap={isoLabelMap}
          commodityLabelMap={commodityLabelMap}
          title={structureTitle}
        />
        <CountryRankingChart
          productionDataAll={productionDataAll}
          tradeDataAll={tradeDataAll}
          selectedYear={selectedYear}
          isoLabelMap={isoLabelMap}
        />
        <SectorEmissionsChart
          rows={structureYoYRows}
          bilateralFlowsAll={bilateralFlowsAll}
          countryTable={countryTable}
          selectedYear={selectedYear}
          selectedCountryIso={selectedCountry?.iso3 || null}
          selectedCountryName={selectedCountry?.name || null}
          countryLabelMap={isoLabelMap}
          commodityLabelMap={commodityLabelMap}
        />
      </div>

      {/* Row 2: Trend Chart (Full Width) */}
      <div className="grid grid-cols-1 gap-5">
        <AnnualTrendChart productionDataAll={productionDataAll} tradeDataAll={tradeDataAll} />
      </div>

      {/* Row 3: Sankey Flow (Full Width) */}
      <div className="grid grid-cols-1 gap-5">
        <BilateralFlowChart
          bilateralFlowsAll={bilateralFlowsAll}
          selectedYear={selectedYear}
          isoLabelMap={isoLabelMap}
          selectedCountry={selectedCountry}
        />
      </div>
    </div>
  );
}
