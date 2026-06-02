'use client';

import { useMemo } from 'react';
import dynamic from 'next/dynamic';
const ReactECharts = dynamic(() => import('echarts-for-react'), { ssr: false });

const SECTOR_COLORS = [
  '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6',
  '#06b6d4', '#ec4899', '#f97316', '#84cc16', '#6366f1',
  '#14b8a6', '#a855f7', '#e11d48', '#0ea5e9', '#d946ef',
];

interface ExportStructureRow {
  year: number;
  location_code: string;
  'product_id / sector': string;
  export_qty_eq_t: number;
  embodied_exports_kgco2e: number;
}

interface TradeMapExportStructurePanelProps {
  rows: ExportStructureRow[];
  selectedCommodity: string;
  selectedDataField: 'emissions' | 'quantity';
  selectedYear: number;
  commodityLabelMap: Record<string, string>;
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

export default function TradeMapExportStructurePanel({
  rows,
  selectedCommodity,
  selectedDataField,
  selectedYear,
  commodityLabelMap,
}: TradeMapExportStructurePanelProps) {
  const chartOption = useMemo(() => {
    if (!rows.length) return null;

    const seriesData = rows
      .map((row, index) => {
        const rawName = row['product_id / sector'];
        const value = selectedDataField === 'emissions'
          ? row.embodied_exports_kgco2e
          : row.export_qty_eq_t;

        return {
          rawName,
          name: commodityLabelMap[rawName] || rawName,
          value,
          quantity: row.export_qty_eq_t,
          emissions: row.embodied_exports_kgco2e,
          itemStyle: {
            color: SECTOR_COLORS[index % SECTOR_COLORS.length],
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
          return `<div style="font-weight:700;margin-bottom:4px">${params.name}</div>
            <div style="color:#64748b">隐含出口碳排放: <strong style="color:#0f172a">${formatMetricValue(params.data.emissions, 'emissions')}</strong></div>
            <div style="color:#64748b;margin-top:2px">出口量: <strong style="color:#0f172a">${formatMetricValue(params.data.quantity, 'quantity')}</strong></div>
            <div style="color:#64748b;margin-top:2px">占比: <strong style="color:#0f172a">${params.percent}%</strong></div>`;
        },
      },
      legend: {
        type: 'scroll',
        orient: 'vertical',
        right: 6,
        top: 18,
        bottom: 20,
        icon: 'circle',
        itemWidth: 9,
        itemHeight: 9,
        itemGap: 10,
        textStyle: { color: '#475569', fontSize: 10 },
        pageIconColor: '#64748b',
        pageTextStyle: { color: '#64748b' },
      },
      series: [
        {
          name: selectedDataField === 'emissions' ? '隐含出口碳排放' : '出口量',
          type: 'pie',
          radius: ['46%', '72%'],
          center: ['31%', '52%'],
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
          left: '24%',
          top: '44%',
          style: {
            text: compactValue(total),
            textAlign: 'center',
            fill: '#0f172a',
            fontSize: 16,
            fontWeight: 'bold',
          },
        },
        {
          type: 'text',
          left: '22%',
          top: '53%',
          style: {
            text: selectedDataField === 'emissions' ? '总排放 (kg CO2e)' : '总出口量 (t)',
            textAlign: 'center',
            fill: '#94a3b8',
            fontSize: 9,
          },
        },
      ],
    };
  }, [rows, selectedDataField, commodityLabelMap, selectedCommodity]);

  if (!rows.length) {
    return (
      <div className="rounded-[28px] border border-dashed border-slate-200 bg-slate-50/80 p-6 text-center">
        <p className="text-sm font-medium text-slate-400">{selectedYear} 年暂无出口结构数据</p>
      </div>
    );
  }

  return (
    <div className="rounded-[28px] border border-white/80 bg-white/92 p-4 shadow-[0_14px_38px_rgba(15,23,42,0.06)]">
      <div className="mb-4 flex items-center gap-2">
        <div className="h-2.5 w-2.5 rounded-full bg-amber-500" />
        <h5 className="text-lg font-bold text-slate-950">出口结构</h5>
        <span className="ml-auto text-xs font-medium text-slate-400">
          {selectedYear}年 · {selectedDataField === 'emissions' ? '隐含出口碳排放' : '出口量'}
        </span>
      </div>

      {chartOption && (
        <div className="rounded-[24px] border border-slate-100/80 bg-[linear-gradient(180deg,rgba(255,255,255,0.98),rgba(248,250,255,0.96))] p-2">
          <ReactECharts option={chartOption} style={{ height: 360, width: '100%' }} notMerge lazyUpdate />
        </div>
      )}
    </div>
  );
}
