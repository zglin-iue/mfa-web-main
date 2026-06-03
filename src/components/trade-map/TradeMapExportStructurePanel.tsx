'use client';

import { useMemo } from 'react';
import dynamic from 'next/dynamic';
import { getSectorColor } from './sectorColors';
const ReactECharts = dynamic(() => import('echarts-for-react'), { ssr: false });

interface StructurePanelRow {
  id: string;
  emissions: number;
  quantity?: number;
}

interface TradeMapExportStructurePanelProps {
  rows: StructurePanelRow[];
  selectedCommodity: string;
  selectedDataField: 'emissions' | 'quantity';
  selectedEmissionsUnit: 'ton' | 'kg';
  selectedYear: number;
  commodityLabelMap: Record<string, string>;
  title?: string;
  quantityLabel?: string;
}

function compactValue(value: number) {
  if (value >= 1e12) return `${(value / 1e12).toFixed(1)}万亿`;
  if (value >= 1e8) return `${(value / 1e8).toFixed(1)}亿`;
  if (value >= 1e4) return `${(value / 1e4).toFixed(1)}万`;
  return `${Math.round(value)}`;
}

function formatMetricValue(value: number, field: 'emissions' | 'quantity') {
  const base = compactValue(value);
  return field === 'emissions' ? `${base} kg CO2e` : `${base} t`;
}

function formatEmissionsValue(value: number, unit: 'ton' | 'kg') {
  const normalized = unit === 'ton' ? value / 1000 : value;
  const base = compactValue(normalized);
  return `${base} ${unit === 'ton' ? '吨' : '千克'}`;
}

export default function TradeMapExportStructurePanel({
  rows,
  selectedCommodity,
  selectedDataField,
  selectedEmissionsUnit,
  selectedYear,
  commodityLabelMap,
  title = '出口结构',
  quantityLabel = '出口量',
}: TradeMapExportStructurePanelProps) {
  const chartOption = useMemo(() => {
    if (!rows.length) return null;

    const seriesData = rows
      .map((row, index) => {
        const rawName = row.id;
        const value = selectedDataField === 'emissions'
          ? row.emissions
          : (row.quantity || 0);

        return {
          rawName,
          name: commodityLabelMap[rawName] || rawName,
          value,
          quantity: row.quantity || 0,
          emissions: row.emissions,
          itemStyle: {
            color: getSectorColor(rawName, index),
            borderColor: selectedCommodity !== 'all' && rawName === selectedCommodity ? '#0f172a' : '#ffffff',
            borderWidth: selectedCommodity !== 'all' && rawName === selectedCommodity ? 4 : 2,
          },
        };
      })
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value);

    if (!seriesData.length) return null;

    const total = seriesData.reduce((sum, item) => sum + item.value, 0);

    return {
      animationDuration: 700,
      tooltip: {
        trigger: 'item',
        backgroundColor: 'rgba(255,255,255,0.96)',
        borderColor: 'rgba(226,232,240,0.85)',
        borderWidth: 1,
        textStyle: { color: '#1e293b', fontSize: 12 },
        formatter: (params: {
          name: string;
          value: number;
          percent: number;
          data: { emissions: number; quantity: number };
        }) => {
          if (selectedDataField === 'emissions') {
            return `<div style="font-weight:700;margin-bottom:4px">${params.name}</div>
              <div style="color:#64748b">碳排放: <strong style="color:#0f172a">${formatEmissionsValue(params.data.emissions, selectedEmissionsUnit)}</strong></div>
              <div style="color:#64748b;margin-top:2px">占比: <strong style="color:#0f172a">${params.percent}%</strong></div>`;
          } else {
            return `<div style="font-weight:700;margin-bottom:4px">${params.name}</div>
              <div style="color:#64748b">${quantityLabel}: <strong style="color:#0f172a">${formatMetricValue(params.data.quantity, 'quantity')}</strong></div>
              <div style="color:#64748b;margin-top:2px">占比: <strong style="color:#0f172a">${params.percent}%</strong></div>`;
          }
        },
      },
      legend: {
        type: 'scroll',
        orient: 'vertical',
        right: -2,
        top: 18,
        bottom: 18,
        icon: 'circle',
        itemWidth: 9,
        itemHeight: 9,
        itemGap: 9,
        textStyle: { color: '#475569', fontSize: 10 },
        pageIconColor: '#64748b',
        pageTextStyle: { color: '#64748b' },
      },
      series: [
        {
          name: selectedDataField === 'emissions' ? '碳排放' : quantityLabel,
          type: 'pie',
          radius: ['44%', '68%'],
          center: ['36%', '52%'],
          avoidLabelOverlap: true,
          itemStyle: {
            borderRadius: 8,
          },
          label: { show: false },
          labelLine: { show: false },
          emphasis: {
            scale: true,
            itemStyle: {
              shadowBlur: 16,
              shadowColor: 'rgba(15,23,42,0.14)',
            },
          },
          data: seriesData,
        },
      ],
      graphic: [
        {
          type: 'text',
          left: '29%',
          top: '44%',
          style: {
            text: selectedDataField === 'emissions'
              ? compactValue(selectedEmissionsUnit === 'ton' ? total / 1000 : total)
              : compactValue(total),
            textAlign: 'center',
            fill: '#0f172a',
            fontSize: 16,
            fontWeight: 'bold',
          },
        },
        {
          type: 'text',
          left: '27%',
          top: '53%',
          style: {
            text: selectedDataField === 'emissions'
              ? `总排放 (${selectedEmissionsUnit === 'ton' ? '吨' : '千克'})`
              : `总${quantityLabel} (t)`,
            textAlign: 'center',
            fill: '#94a3b8',
            fontSize: 9,
          },
        },
      ],
    };
  }, [rows, selectedDataField, commodityLabelMap, selectedCommodity, selectedEmissionsUnit, quantityLabel]);

  if (!rows.length) {
    return (
      <div className="rounded-[28px] border border-dashed border-slate-200 bg-slate-50/80 p-6 text-center">
        <p className="text-sm font-medium text-slate-400">{selectedYear} 年暂无{title}数据</p>
      </div>
    );
  }

  return (
    <div className="group relative overflow-hidden rounded-[28px] border border-white/70 bg-white/75 shadow-[0_18px_45px_rgba(15,23,42,0.08)] backdrop-blur-xl transition-all duration-500 hover:shadow-[0_25px_60px_-12px_rgba(15,23,42,0.12),0_8px_24px_rgba(15,23,42,0.06)] hover:border-white/90">
      {/* 装饰性渐变光晕 */}
      <div className="absolute -top-24 -right-24 h-48 w-48 rounded-full bg-gradient-to-br from-amber-100/30 to-orange-100/20 blur-3xl transition-all duration-700 group-hover:scale-110 group-hover:from-amber-200/35"></div>
      <div className="absolute -bottom-20 -left-20 h-40 w-40 rounded-full bg-gradient-to-tr from-cyan-100/25 to-blue-100/20 blur-2xl transition-all duration-700 group-hover:scale-125 group-hover:from-cyan-200/30"></div>

      <div className="relative z-10 p-4">
        <div className="mb-4 flex items-center gap-2">
          <div className="relative flex h-3 w-3 items-center justify-center rounded-full bg-gradient-to-br from-amber-400 to-orange-500 shadow-md shadow-amber-300/30">
            <div className="absolute h-1.5 w-1.5 rounded-full bg-white/60 animate-pulse"></div>
          </div>
          <h5 className="text-lg font-bold text-slate-950">{title}</h5>
          <span className="ml-auto text-xs font-medium text-slate-500 bg-white/50 px-3 py-1 rounded-full border border-white/60">
            {selectedYear}年 · {selectedDataField === "emissions"
              ? `碳排放（${selectedEmissionsUnit === "ton" ? "吨" : "千克"}）`
              : quantityLabel}
          </span>
        </div>

        {chartOption && (
          <div className="relative overflow-hidden rounded-[24px] border border-slate-100/60 bg-[linear-gradient(135deg,rgba(255,255,255,0.95),rgba(248,250,252,0.9))] p-3 shadow-[0_4px_20px_rgba(15,23,42,0.05)]">
            {/* 内部装饰光晕 */}
            <div className="absolute top-0 right-0 h-32 w-32 bg-gradient-to-bl from-sky-50/50 to-transparent rounded-bl-[60px]"></div>
            <ReactECharts option={chartOption} style={{ height: 360, width: "100%" }} notMerge lazyUpdate />
          </div>
        )}
      </div>
    </div>
  );
}
