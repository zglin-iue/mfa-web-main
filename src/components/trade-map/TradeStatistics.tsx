'use client';

import { useMemo } from 'react';
import dynamic from 'next/dynamic';
import { useAluminumData } from '@/components/providers/DataProvider';
import { useTradeStore } from '@/store/useTradeStore';
import { getSectorColor } from './sectorColors';

const ReactECharts = dynamic(() => import('echarts-for-react'), { ssr: false });

const COUNTRY_COLORS = [
  '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6',
  '#06b6d4', '#ec4899', '#f97316', '#84cc16', '#6366f1',
];

const ISO3_TO_FLAG: Record<string, string> = {
  USA: '🇺🇸', CHN: '🇨🇳', JPN: '🇯🇵', DEU: '🇩🇪', GBR: '🇬🇧',
  FRA: '🇫🇷', ITA: '🇮🇹', CAN: '🇨🇦', KOR: '🇰🇷', RUS: '🇷🇺',
  IND: '🇮🇳', BRA: '🇧🇷', AUS: '🇦🇺', ESP: '🇪🇸', MEX: '🇲🇽',
  IDN: '🇮🇩', NLD: '🇳🇱', SAU: '🇸🇦', TUR: '🇹🇷', CHE: '🇨🇭',
  ARE: '🇦🇪', SGP: '🇸🇬', THA: '🇹🇭', ZAF: '🇿🇦', EGY: '🇪🇬',
  NGA: '🇳🇬', ARG: '🇦🇷', MYS: '🇲🇾', POL: '🇵🇱', SWE: '🇸🇪',
  BEL: '🇧🇪', AUT: '🇦🇹', NOR: '🇳🇴', VNM: '🇻🇳', PHL: '🇵🇭',
  PAK: '🇵🇰', ISR: '🇮🇱', CHL: '🇨🇱', PER: '🇵🇪', COL: '🇨🇴',
  MAR: '🇲🇦', KEN: '🇰🇪', ETH: '🇪🇹', DZA: '🇩🇿', GHA: '🇬🇭',
  IRL: '🇮🇪', DNK: '🇩🇰', FIN: '🇫🇮', CZE: '🇨🇿', ROU: '🇷🇴',
  PRT: '🇵🇹', GRC: '🇬🇷', HUN: '🇭🇺', UKR: '🇺🇦', NZL: '🇳🇿',
  VEN: '🇻🇪', ECU: '🇪🇨', TZA: '🇹🇿', AGO: '🇦🇴', CMR: '🇨🇲',
  CIV: '🇨🇮', SEN: '🇸🇳', UGA: '🇺🇬', TUN: '🇹🇳', BGD: '🇧🇩',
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



// ── Chart 1: Structure Year-over-Year Comparison Donut Chart ───────
export function StructureYoYChart({
  rows,
  selectedYear,
  selectedCountryIso,
  selectedCountryName,
  countryLabelMap,
  commodityLabelMap,
  title,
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
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(255, 255, 255, 0.96)',
        borderColor: 'rgba(226, 232, 240, 0.8)',
        borderWidth: 1,
        padding: [12, 16],
        shadowColor: 'rgba(15, 23, 42, 0.08)',
        shadowBlur: 12,
        textStyle: { color: '#1e293b', fontSize: 13 },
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
              show: true,
              fontSize: 13,
              fontWeight: 'bold',
              color: '#1e293b',
              formatter: '{b}\n{d}%',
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
      graphic: [
        {
          type: 'text',
          left: '22%',
          top: '43%',
          style: {
            text: `${overallChange >= 0 ? '+' : ''}${overallChange.toFixed(1)}%`,
            textAlign: 'center',
            fill: overallChange >= 0 ? '#10b981' : '#ef4444',
            fontSize: 20,
            fontWeight: 'bold',
          },
        },
        {
          type: 'text',
          left: '24%',
          top: '54%',
          style: {
            text: `同比 (${prevYear}-${selectedYear})`,
            textAlign: 'center',
            fill: '#94a3b8',
            fontSize: 10,
          },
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
        <div className="h-2 w-2 rounded-full bg-violet-500" />
        <h4 className="text-sm font-bold text-slate-900">
          {title}同比变化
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
function CountryRankingChart({
  productionDataAll,
  selectedYear,
  isoLabelMap,
}: {
  productionDataAll: Array<{
    year: number;
    location_code: string;
    production_based_emissions_kgco2e: number;
    consumption_based_emissions_kgco2e: number;
  }>;
  selectedYear: number;
  isoLabelMap: Record<string, string>;
}) {
  const option = useMemo(() => {
    const yearData = productionDataAll.filter((r) => r.year === selectedYear);
    if (!yearData.length) return null;

    const globalTotal = yearData.reduce((sum, r) => sum + r.production_based_emissions_kgco2e, 0) / 1000;
    const sorted = yearData
      .filter((r) => r.production_based_emissions_kgco2e > 0)
      .map((r) => ({
        name: isoLabelMap[r.location_code] || r.location_code,
        code: r.location_code,
        value: r.production_based_emissions_kgco2e / 1000,
        percent: ((r.production_based_emissions_kgco2e / 1000) / globalTotal) * 100,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);

    if (!sorted.length) return null;

    const nameToCode = new Map(sorted.map((d) => [d.name, d.code]));

    const getBarColor = (index: number) => {
      const colors = [
        { c1: '#3b82f6', c2: '#60a5fa' }, // 1st
        { c1: '#60a5fa', c2: '#93c5fd' }, // 2nd
        { c1: '#93c5fd', c2: '#bfdbfe' }, // 3rd
      ];
      const c = colors[index] || { c1: '#cbd5e1', c2: '#e2e8f0' };
      return { type: 'linear', x: 0, y: 0, x2: 1, y2: 0, colorStops: [{ offset: 0, color: c.c1 }, { offset: 1, color: c.c2 }] };
    };

    const maxValue = sorted[0]?.value || 0;
    const xMax = Math.ceil(maxValue * 1.12 / 1e8) * 1e8;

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
                    <span style="color:#64748b">生产端排放:</span>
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
          formatter: (value: number) => compactValue(value),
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
          name: '生产端碳排放',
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
            formatter: (params: { value: number }) => `${compactValue(params.value)}吨`,
            color: '#64748b',
            fontSize: 11,
            fontWeight: 500,
          },
          emphasis: {
            itemStyle: {
              shadowBlur: 8,
              shadowColor: 'rgba(59, 130, 246, 0.25)',
            },
          },
        },
      ],
    };
  }, [productionDataAll, selectedYear, isoLabelMap]);

  if (!option) {
    return (
      <div className="flex h-[320px] items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/80">
        <p className="text-sm font-medium text-slate-400">暂无国家排放数据</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200/50 bg-white/60 p-4 backdrop-blur-md shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <div className="h-2 w-2 rounded-full bg-blue-500" />
        <h4 className="text-sm font-bold text-slate-900">国家碳排放 TOP 10</h4>
        <span className="ml-auto text-[10px] font-medium text-slate-400">
          {selectedYear}年 · 生产端
        </span>
      </div>
      <ReactECharts option={option} style={{ height: 320, width: '100%' }} notMerge lazyUpdate />
    </div>
  );
}

// ── Chart 3: Sector Emissions Pie Chart ─────────────────────────────
function SectorEmissionsChart({
  prodStructureDataAll,
  selectedYear,
  commodityLabelMap,
}: {
  prodStructureDataAll: Array<{
    year: number;
    location_code: string;
    product_id: string;
    production_qty_eq_t: number;
    production_based_emissions_kgco2e: number;
  }>;
  selectedYear: number;
  commodityLabelMap: Record<string, string>;
}) {
  const option = useMemo(() => {
    const yearData = prodStructureDataAll.filter((r) => r.year === selectedYear);
    if (!yearData.length) return null;

    // Aggregate by product across all countries
    const byProduct = new Map<string, number>();
    yearData.forEach((r) => {
      const current = byProduct.get(r.product_id) || 0;
      byProduct.set(r.product_id, current + r.production_based_emissions_kgco2e);
    });

    const total = Array.from(byProduct.values()).reduce((sum, v) => sum + v, 0);
    const data = Array.from(byProduct.entries())
      .map(([productId, value]) => ({
        productId,
        name: commodityLabelMap[productId] || productId,
        value,
        percent: ((value / total) * 100).toFixed(1),
      }))
      .sort((a, b) => b.value - a.value);

    const topSector = data[0];

    return {
      animationDuration: 800,
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(255, 255, 255, 0.96)',
        borderColor: 'rgba(226, 232, 240, 0.8)',
        borderWidth: 1,
        padding: [12, 16],
        shadowColor: 'rgba(15, 23, 42, 0.08)',
        shadowBlur: 12,
        textStyle: { color: '#1e293b', fontSize: 13 },
        formatter: (params: { name: string; value: number; percent: number }) => {
          return `<div style="font-weight:700;margin-bottom:4px">${params.name}</div>
                  <div style="display:flex;align-items:center;gap:8px">
                    <span style="color:#64748b">生产端排放:</span>
                    <strong>${compactValue(params.value)} kg CO₂e</strong>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;margin-top:2px">
                    <span style="color:#64748b">全球占比:</span>
                    <strong>${params.percent}%</strong>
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
      },
      series: [
        {
          name: '部门碳排放',
          type: 'pie',
          radius: ['40%', '68%'],
          center: ['35%', '50%'],
          roseType: 'area',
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
              show: true,
              fontSize: 13,
              fontWeight: 'bold',
              color: '#1e293b',
              formatter: '{b}\n{d}%',
            },
            itemStyle: {
              shadowBlur: 16,
              shadowOffsetX: 0,
              shadowColor: 'rgba(0, 0, 0, 0.12)',
            },
          },
          data: data.map((item, index) => ({
            ...item,
            itemStyle: { color: getSectorColor(item.productId || item.name, index) },
          })),
        },
      ],
      graphic: topSector
        ? [
            {
              type: 'group',
              left: '22%',
              top: '42%',
              children: [
                {
                  type: 'text',
                  style: {
                    text: `${topSector.percent}%`,
                    textAlign: 'center',
                    fill: '#1e293b',
                    fontSize: 20,
                    fontWeight: 'bold',
                  },
                },
                {
                  type: 'text',
                  top: 24,
                  style: {
                    text: `${topSector.name}`,
                    textAlign: 'center',
                    fill: '#64748b',
                    fontSize: 11,
                  },
                },
                {
                  type: 'text',
                  top: 40,
                  style: {
                    text: '占比最高',
                    textAlign: 'center',
                    fill: '#94a3b8',
                    fontSize: 10,
                  },
                },
              ],
            },
          ]
        : [],
    };
  }, [prodStructureDataAll, selectedYear, commodityLabelMap]);

  if (!option) {
    return (
      <div className="flex h-[320px] items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/80">
        <p className="text-sm font-medium text-slate-400">暂无部门排放数据</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200/50 bg-white/60 p-4 backdrop-blur-md shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <div className="h-2 w-2 rounded-full bg-emerald-500" />
        <h4 className="text-sm font-bold text-slate-900">部门碳排放占比</h4>
        <span className="ml-auto text-[10px] font-medium text-slate-400">
          {selectedYear}年 · 全球
        </span>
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
        color: '#3b82f6',
        glow: 'rgba(59, 130, 246, 0.18)',
      },
      {
        key: 'consumption' as const,
        name: '消费端',
        color: '#10b981',
        glow: 'rgba(16, 185, 129, 0.16)',
      },
      {
        key: 'exports' as const,
        name: '出口',
        color: '#f59e0b',
        glow: 'rgba(245, 158, 11, 0.16)',
      },
      {
        key: 'imports' as const,
        name: '进口',
        color: '#ef4444',
        glow: 'rgba(239, 68, 68, 0.14)',
      },
    ];

    const series = seriesMeta.map((meta, index) => {
      const values = years.map((year) => byYear.get(year)?.[meta.key] || 0);
      const latestValue = values[values.length - 1] || 0;
      const previousValue = previousYear ? values[values.length - 2] || 0 : 0;
      const delta = previousValue > 0 ? ((latestValue - previousValue) / previousValue) * 100 : 0;
      const isPrimary = index < 2;

      return {
        ...meta,
        values,
        latestValue,
        delta,
        isPrimary,
      };
    });

    const highlightedYear = latestYear;
    const highlightedData = byYear.get(highlightedYear);
    const peakSeries = series.reduce((best, current) =>
      current.latestValue > best.latestValue ? current : best,
    );

    return {
      years,
      latestYear,
      highlightedYear,
      highlightedData,
      peakSeries,
      series,
    };
  }, [productionDataAll, tradeDataAll]);

  const option = useMemo(() => {
    if (!trendData) return null;

    const { years, highlightedYear, highlightedData, series } = trendData;
    const highlightedYearIndex = years.indexOf(highlightedYear);

    return {
      animationDuration: 900,
      animationEasing: 'cubicOut',
      tooltip: {
        trigger: 'axis',
        axisPointer: {
          type: 'line',
          snap: true,
          lineStyle: {
            color: 'rgba(148, 163, 184, 0.35)',
            width: 1,
            type: 'dashed',
          },
        },
        backgroundColor: 'rgba(255, 255, 255, 0.96)',
        borderColor: 'rgba(226, 232, 240, 0.8)',
        borderWidth: 1,
        padding: [14, 16],
        shadowColor: 'rgba(15, 23, 42, 0.08)',
        shadowBlur: 18,
        textStyle: { color: '#1e293b', fontSize: 13 },
        formatter: (params: Array<{ seriesName: string; value: number; color: string; axisValue: number }>) => {
          const year = params[0]?.axisValue || '';
          const lines = params
            .map(
              (item) =>
                `<div style="display:flex;align-items:center;justify-content:space-between;gap:22px;margin-top:8px">
                  <span style="display:inline-flex;align-items:center;gap:7px;color:#64748b;font-weight:600">
                    <span style="width:8px;height:8px;border-radius:999px;background:${item.color};display:inline-block;box-shadow:0 0 0 4px rgba(255,255,255,0.65)"></span>
                    ${item.seriesName}
                  </span>
                  <strong style="color:#0f172a;font-family:monospace">${compactValue(item.value)}吨</strong>
                </div>`,
            )
            .join('');

          return `<div style="min-width:190px">
            <div style="font-size:12px;font-weight:700;color:#0f172a;border-bottom:1px solid #f1f5f9;padding-bottom:6px;margin-bottom:2px">${year} 年</div>
            ${lines}
          </div>`;
        },
      },
      legend: { show: false },
      grid: { left: 16, right: 88, top: 22, bottom: 22, containLabel: true },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: years,
        axisLine: { lineStyle: { color: 'rgba(203, 213, 225, 0.65)', width: 1 } },
        axisTick: { show: false },
        axisLabel: { color: '#64748b', fontSize: 11, margin: 12 },
        splitLine: {
          show: true,
          lineStyle: { color: 'rgba(241, 245, 249, 0.5)' },
        },
      },
      yAxis: {
        type: 'value',
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: '#e2e8f0', type: 'dashed', opacity: 0.85 } },
        axisLabel: {
          color: '#94a3b8',
          fontSize: 11,
          formatter: (value: number) => compactValue(value),
        },
      },
      series: series.map((item) => ({
        name: item.name,
        type: 'line',
        smooth: 0.38,
        z: item.isPrimary ? 4 : 3,
        data: item.values,
        lineStyle: {
          color: item.color,
          width: item.isPrimary ? 3.6 : 3,
          opacity: item.isPrimary ? 0.96 : 0.88,
          shadowBlur: item.isPrimary ? 10 : 0,
          shadowColor: item.glow,
        },
        itemStyle: {
          color: item.color,
          borderColor: '#ffffff',
          borderWidth: 1.5,
        },
        symbol: 'circle',
        symbolSize: 7,
        showSymbol: false,
        emphasis: {
          focus: 'series',
          scale: true,
          itemStyle: {
            shadowBlur: 18,
            shadowColor: item.glow,
          },
        },
        endLabel: {
          show: true,
          formatter: `${item.name}  `,
          color: item.color,
          fontSize: 11,
          fontWeight: 700,
          align: 'left',
          distance: 10,
        },
        labelLayout: {
          moveOverlap: 'shiftY',
        },
        markPoint: highlightedData
          ? {
              symbol: 'circle',
              symbolSize: item.isPrimary ? 12 : 10,
              silent: true,
              itemStyle: {
                color: item.color,
                borderColor: '#ffffff',
                borderWidth: 2,
                shadowBlur: 14,
                shadowColor: item.glow,
              },
              data: [
                {
                  coord: [highlightedYearIndex, highlightedData[item.key]],
                },
              ],
            }
          : undefined,
        areaStyle: item.isPrimary
          ? {
              color: {
                type: 'linear',
                x: 0, y: 0, x2: 0, y2: 1,
                colorStops: [
                  { offset: 0, color: item.glow },
                  { offset: 1, color: 'rgba(255,255,255,0)' },
                ],
              },
            }
          : {
              color: {
                type: 'linear',
                x: 0, y: 0, x2: 0, y2: 1,
                colorStops: [
                  { offset: 0, color: item.glow.replace('0.16', '0.08').replace('0.14', '0.08').replace('0.18', '0.08') },
                  { offset: 1, color: 'rgba(255,255,255,0)' },
                ],
              },
            },
      })),
    };
  }, [trendData]);

  if (!option || !trendData) {
    return (
      <div className="flex h-[320px] items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/80">
        <p className="text-sm font-medium text-slate-400">暂无趋势数据</p>
      </div>
    );
  }

  const { latestYear, peakSeries, series } = trendData;

  return (
    <div className="overflow-hidden rounded-[28px] border border-slate-200/60 bg-[radial-gradient(circle_at_top_left,rgba(186,230,253,0.16),transparent_26%),linear-gradient(180deg,rgba(255,255,255,0.92),rgba(248,250,252,0.96))] p-4 shadow-[0_16px_50px_rgba(15,23,42,0.07)] backdrop-blur-md">
      <div className="mb-4 flex items-start gap-3">
        <div className="mt-0.5 h-3 w-3 rounded-full bg-gradient-to-br from-cyan-400 to-sky-500 shadow-[0_0_0_5px_rgba(34,211,238,0.12)]" />
        <div className="min-w-0">
          <h4 className="text-sm font-bold text-slate-900">年度碳排放趋势</h4>
          <p className="mt-1 text-[11px] font-medium text-slate-400">
            全球总览 · 生产端 / 消费端 / 出口 / 进口
          </p>
        </div>
        <div className="ml-auto hidden rounded-full border border-white/70 bg-white/70 px-3 py-1 text-[10px] font-semibold text-slate-500 shadow-sm md:block">
          最新年份 {latestYear}
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2 xl:grid-cols-4">
        {series.map((item) => (
          <div
            key={item.name}
            className="rounded-2xl border border-white/80 bg-white/75 px-3 py-2.5 shadow-[0_8px_24px_rgba(15,23,42,0.04)]"
          >
            <div className="flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: item.color, boxShadow: `0 0 0 4px ${item.glow}` }}
              />
              <span className="text-[11px] font-semibold text-slate-500">{item.name}</span>
            </div>
            <div className="mt-2 flex items-end justify-between gap-3">
              <span className="text-lg font-black tracking-tight text-slate-950">
                {compactValue(item.latestValue)}吨
              </span>
              <span className={`text-[11px] font-bold ${item.delta >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                {item.delta >= 0 ? '+' : ''}{item.delta.toFixed(1)}%
              </span>
            </div>
          </div>
        ))}
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
        <span className="rounded-full border border-slate-200 bg-white/80 px-3 py-1 font-medium">
          峰值序列：<span className="font-bold text-slate-800">{peakSeries.name}</span>
        </span>
        <span className="rounded-full border border-slate-200 bg-white/80 px-3 py-1 font-medium">
          最新值：<span className="font-bold text-slate-800">{compactValue(peakSeries.latestValue)}吨</span>
        </span>
      </div>

      <div className="rounded-[24px] border border-white/80 bg-white/65 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
        <ReactECharts option={option} style={{ height: 350, width: '100%' }} notMerge lazyUpdate />
      </div>
    </div>
  );
}

// ── Chart 5: Bilateral Trade Flow Sankey ────────────────────────────
function BilateralFlowChart({
  bilateralFlowsAll,
  selectedYear,
  isoLabelMap,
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
}) {
  const option = useMemo(() => {
    const yearData = bilateralFlowsAll.filter((r) => r.year === selectedYear);
    if (!yearData.length) return null;

    // Aggregate by exporter-importer pair
    const pairMap = new Map<string, number>();
    yearData.forEach((r) => {
      const key = `${r.exporter_location_code}|${r.importer_location_code}`;
      const current = pairMap.get(key) || 0;
      pairMap.set(key, current + r.embodied_exports_kgco2e);
    });

    // Get top 15 flows
    const sortedPairs = Array.from(pairMap.entries())
      .map(([key, value]) => {
        const [source, target] = key.split('|');
        return { source, target, value };
      })
      .sort((a, b) => b.value - a.value)
      .slice(0, 15);

    const nodes = new Set<string>();
    sortedPairs.forEach((p) => {
      nodes.add(p.source);
      nodes.add(p.target);
    });

    const nodeList = Array.from(nodes).map((name) => ({
      name: isoLabelMap[name] || name,
      itemStyle: { color: COUNTRY_COLORS[nodes.size % COUNTRY_COLORS.length] },
    }));

    const nodeNameMap = new Map(Array.from(nodes).map((n) => [n, isoLabelMap[n] || n]));

    return {
      animationDuration: 800,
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
        formatter: (params: { dataType: string; name: string; value: number; data: { source?: string; target?: string } }) => {
          if (params.dataType === 'edge') {
            return `<div style="font-weight:700;margin-bottom:4px">${params.data.source} → ${params.data.target}</div>
                    <div style="display:flex;align-items:center;gap:8px">
                      <span style="color:#64748b">隐含碳排放:</span>
                      <strong>${compactValue(params.value)} kg CO₂e</strong>
                    </div>`;
          }
          return `<div style="font-weight:700">${params.name}</div>`;
        },
      },
      series: [
        {
          type: 'sankey',
          layout: 'none',
          emphasis: {
            focus: 'adjacency',
          },
          nodeAlign: 'left',
          data: nodeList,
          links: sortedPairs.map((p) => ({
            source: nodeNameMap.get(p.source),
            target: nodeNameMap.get(p.target),
            value: p.value,
          })),
          lineStyle: {
            color: 'gradient',
            curveness: 0.5,
            opacity: 0.4,
          },
          itemStyle: {
            borderWidth: 1,
            borderColor: '#fff',
          },
          label: {
            color: '#475569',
            fontSize: 11,
            fontWeight: 500,
          },
          top: 20,
          bottom: 20,
          left: 20,
          right: 20,
        },
      ],
    };
  }, [bilateralFlowsAll, selectedYear, isoLabelMap]);

  if (!option) {
    return (
      <div className="flex h-[400px] items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/80">
        <p className="text-sm font-medium text-slate-400">暂无双边贸易数据</p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200/50 bg-white/60 p-4 backdrop-blur-md shadow-sm">
      <div className="mb-3 flex items-center gap-2">
        <div className="h-2 w-2 rounded-full bg-violet-500" />
        <h4 className="text-sm font-bold text-slate-900">双边贸易碳排放流向</h4>
        <span className="ml-auto text-[10px] font-medium text-slate-400">
          {selectedYear}年 · TOP 15
        </span>
      </div>
      <ReactECharts option={option} style={{ height: 400, width: '100%' }} notMerge lazyUpdate />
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
          selectedYear={selectedYear}
          isoLabelMap={isoLabelMap}
        />
        <SectorEmissionsChart
          prodStructureDataAll={prodStructureDataAll}
          selectedYear={selectedYear}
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
        />
      </div>
    </div>
  );
}
