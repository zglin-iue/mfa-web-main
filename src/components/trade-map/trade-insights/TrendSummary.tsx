'use client';

import { useMemo } from 'react';
import dynamic from 'next/dynamic';

const ReactECharts = dynamic(() => import('echarts-for-react'), { ssr: false });

export type TrendYear = {
  year: number;
  production: number;
  consumption: number;
  exports: number;
  imports: number;
};

type TrendSummaryProps = {
  trends: TrendYear[];
  dataField: 'emissions' | 'quantity';
  formatValue: (v: number) => string;
};

function compactValue(value: number) {
  if (value >= 1e12) return `${(value / 1e12).toFixed(1)}万亿`;
  if (value >= 1e8) return `${(value / 1e8).toFixed(1)}亿`;
  if (value >= 1e4) return `${(value / 1e4).toFixed(1)}万`;
  return `${Math.round(value)}`;
}

export default function TrendSummary({ trends }: TrendSummaryProps) {
  const option = useMemo(() => {
    if (!trends.length) return null;

    return {
      animationDuration: 600,
      tooltip: {
        trigger: 'axis',
        backgroundColor: 'rgba(255, 255, 255, 0.95)',
        borderColor: 'rgba(226, 232, 240, 0.8)',
        borderWidth: 1,
        padding: [10, 14],
        shadowColor: 'rgba(15, 23, 42, 0.04)',
        shadowBlur: 8,
        textStyle: { color: '#1e293b', fontSize: 12, fontFamily: 'sans-serif' },
        formatter: (params: Array<{ seriesName: string; value: number; color: string; axisValue: number }>) => {
          const year = params[0]?.axisValue || '';
          const lines = params
            .map(
              (item) =>
                `<div style="display:flex;align-items:center;justify-content:space-between;gap:20px;margin-top:6px">
                  <span style="display:inline-flex;align-items:center;gap:6px;color:#64748b;font-weight:500">
                    <span style="width:7px;height:7px;border-radius:999px;background:${item.color};display:inline-block"></span>
                    ${item.seriesName}
                  </span>
                  <strong style="color:#0f172a;font-family:monospace">${compactValue(item.value)}</strong>
                </div>`,
            )
            .join('');

          return `<div style="min-width:180px">
            <div style="font-size:12px;font-weight:700;color:#0f172a;border-bottom:1px solid #f1f5f9;padding-bottom:4px;margin-bottom:4px">${year} 年</div>
            ${lines}
          </div>`;
        },
      },
      legend: {
        bottom: 0,
        icon: 'circle',
        itemWidth: 8,
        itemHeight: 8,
        itemGap: 24,
        textStyle: { color: '#64748b', fontSize: 12, fontWeight: 500 },
        data: ['生产端', '消费端', '出口', '进口'],
      },
      grid: { left: 16, right: 16, top: 20, bottom: 48, containLabel: true },
      xAxis: {
        type: 'category' as const,
        boundaryGap: false,
        data: trends.map((trend) => trend.year),
        axisLine: { lineStyle: { color: '#cbd5e1', width: 1 } },
        axisTick: { show: false },
        axisLabel: { color: '#64748b', fontSize: 11, margin: 12 },
      },
      yAxis: {
        type: 'value' as const,
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: { lineStyle: { color: '#f1f5f9', type: 'dashed' as const } },
        axisLabel: {
          color: '#94a3b8',
          fontSize: 11,
          formatter: (value: number) => compactValue(value),
        },
      },
      series: [
        {
          name: '生产端',
          type: 'line',
          smooth: 0.35,
          data: trends.map((trend) => trend.production),
          lineStyle: { color: '#3b82f6', width: 3 },
          itemStyle: { color: '#3b82f6' },
          symbol: 'circle',
          symbolSize: 6,
          showSymbol: false,
          areaStyle: {
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(59, 130, 246, 0.12)' },
                { offset: 1, color: 'rgba(59, 130, 246, 0.00)' },
              ],
            },
          },
        },
        {
          name: '消费端',
          type: 'line',
          smooth: 0.35,
          data: trends.map((trend) => trend.consumption),
          lineStyle: { color: '#10b981', width: 3 },
          itemStyle: { color: '#10b981' },
          symbol: 'circle',
          symbolSize: 6,
          showSymbol: false,
          areaStyle: {
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(16, 185, 129, 0.08)' },
                { offset: 1, color: 'rgba(16, 185, 129, 0.00)' },
              ],
            },
          },
        },
        {
          name: '出口',
          type: 'line',
          smooth: 0.35,
          data: trends.map((trend) => trend.exports),
          lineStyle: { color: '#f59e0b', width: 2.5, type: 'solid' as const },
          itemStyle: { color: '#f59e0b' },
          symbol: 'circle',
          symbolSize: 5,
          showSymbol: false,
        },
        {
          name: '进口',
          type: 'line',
          smooth: 0.35,
          data: trends.map((trend) => trend.imports),
          lineStyle: { color: '#ef4444', width: 2.5, type: 'solid' as const },
          itemStyle: { color: '#ef4444' },
          symbol: 'circle',
          symbolSize: 5,
          showSymbol: false,
        },
      ],
    };
  }, [trends]);

  if (!trends.length) {
    return (
      <div className="flex h-[320px] items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/80">
        <p className="text-sm font-medium text-slate-400">暂无可展示的趋势数据</p>
      </div>
    );
  }

  const latest = trends[trends.length - 1];
  const first = trends[0];
  const delta = latest.production - first.production;

  return (
    <div className="rounded-2xl border border-slate-200/50 bg-white/40 p-5 backdrop-blur-md shadow-sm">
      <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200/50 bg-white/60 p-4 transition-all duration-300 hover:bg-white hover:shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">观测区间</p>
          <p className="mt-1.5 text-lg font-bold text-slate-900 leading-none">
            {first.year} - {latest.year}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">数据追踪跨度</p>
        </div>
        <div className="rounded-xl border border-slate-200/50 bg-white/60 p-4 transition-all duration-300 hover:bg-white hover:shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">最新生产端排放</p>
          <p className="mt-1.5 text-lg font-bold text-slate-900 leading-none tabular-nums">
            {compactValue(latest.production)} <span className="text-xs font-normal text-slate-400">CO₂e</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-400">最近观测年数值</p>
        </div>
        <div className="rounded-xl border border-slate-200/50 bg-white/60 p-4 transition-all duration-300 hover:bg-white hover:shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">区间变化量</p>
          <p className={`mt-1.5 text-lg font-bold leading-none tabular-nums ${delta >= 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
            {delta >= 0 ? '+' : ''}{compactValue(delta)} <span className="text-xs font-normal text-slate-400">CO₂e</span>
          </p>
          <p className="mt-1 text-[11px] text-slate-400">{delta >= 0 ? '排放相比基期上升' : '实现碳排放净减'}</p>
        </div>
      </div>

      {option && (
        <ReactECharts
          option={option}
          style={{ height: 320, width: '100%' }}
          notMerge
          lazyUpdate
        />
      )}
    </div>
  );
}

