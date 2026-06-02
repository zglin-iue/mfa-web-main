'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ArrowDown } from 'lucide-react';
import {
  countries,
  yearData,
  currentYear,
  productTypeShare,
  flowSankey,
  productionRanking,
  consumptionRanking,
  topExporters,
  tradeRoutes,
} from '@/data/mock-data';

function AnimatedNumber({ value, suffix = '' }: { value: number; suffix?: string }) {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    let start = 0;
    const end = value;
    const duration = 800;
    const step = Math.ceil(end / (duration / 16));
    const timer = setInterval(() => {
      start += step;
      if (start >= end) {
        setDisplay(end);
        clearInterval(timer);
      } else {
        setDisplay(start);
      }
    }, 16);
    return () => clearInterval(timer);
  }, [value]);

  return (
    <span>
      {display.toLocaleString()}{suffix}
    </span>
  );
}

function Sparkline({ data, color = '#0080ff' }: { data: number[]; color?: string }) {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!svgRef.current) return;
    const svg = svgRef.current;
    const width = svg.clientWidth || 80;
    const height = svg.clientHeight || 24;
    const max = Math.max(...data);
    const min = Math.min(...data);
    const range = max - min || 1;
    const points = data
      .map((v, i) => {
        const x = (i / (data.length - 1)) * width;
        const y = height - ((v - min) / range) * (height - 2) - 1;
        return `${x},${y}`;
      })
      .join(' ');

    svg.innerHTML = '';
    const polyline = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    polyline.setAttribute('points', points);
    polyline.setAttribute('fill', 'none');
    polyline.setAttribute('stroke', color);
    polyline.setAttribute('stroke-width', '1.5');
    polyline.setAttribute('opacity', '0.7');
    svg.appendChild(polyline);
  }, [data, color]);

  return (
    <svg ref={svgRef} className="w-full h-6" viewBox="0 0 80 24" preserveAspectRatio="none" />
  );
}

export function KPICards() {
  const totalProd = yearData.find((y) => y.year === currentYear)?.globalProduction || 0;
  const totalCons = yearData.find((y) => y.year === currentYear)?.globalConsumption || 0;
  const topExporter = topExporters[0];
  const totalTrade = tradeRoutes.reduce((s, r) => s + r.volume, 0);

  const kpis = [
    {
      label: '总产量',
      value: totalProd,
      unit: ' kt',
      growth: 2.1,
      sparkline: yearData.map((y) => y.globalProduction),
      color: '#0080ff',
    },
    {
      label: '总消费量',
      value: totalCons,
      unit: ' kt',
      growth: 1.9,
      sparkline: yearData.map((y) => y.globalConsumption),
      color: '#8b00ff',
    },
    {
      label: '最大出口国',
      value: topExporter.value,
      unit: ' kt',
      subtitle: topExporter.countryName,
      growth: topExporter.growth,
      sparkline: [],
      color: '#F59E0B',
    },
    {
      label: '贸易总量',
      value: totalTrade,
      unit: ' kt',
      growth: 3.4,
      sparkline: [],
      color: '#10B981',
    },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {kpis.map((kpi) => (
        <div key={kpi.label} className="glow-card p-4 animate-fade-in">
          <div className="text-[10px] text-muted font-semibold uppercase tracking-wider mb-1">{kpi.label}</div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-3xl font-bold tracking-tight">
              <AnimatedNumber value={kpi.value} suffix={kpi.unit} />
            </span>
          </div>
          {kpi.subtitle && (
            <div className="text-sm text-blue-400 font-medium mt-0.5">{kpi.subtitle}</div>
          )}
          <div className="flex items-center gap-1 mt-2">
            {kpi.growth >= 0 ? (
              <ArrowUp className="w-3 h-3 text-emerald-400" />
            ) : (
              <ArrowDown className="w-3 h-3 text-red-400" />
            )}
            <span className={`text-xs font-medium ${kpi.growth >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {Math.abs(kpi.growth)}%
            </span>
            <span className="text-xs text-muted">较去年</span>
          </div>
          {kpi.sparkline.length > 0 && (
            <div className="mt-2">
              <Sparkline data={kpi.sparkline} color={kpi.color} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function RankBar({ rank, name, value, growth, maxValue, color }: {
  rank: number; name: string; value: number; growth: number; maxValue: number; color?: string;
}) {
  const pct = (value / maxValue) * 100;
  const barColor = color || ['#0080ff', '#8b00ff', '#F59E0B', '#10B981', '#8B5CF6', '#EC4899', '#F97316', '#14B8A6', '#A855F7', '#818CF8'][rank % 10];

  return (
    <div className="flex items-center gap-3 py-2">
      <span className="w-5 text-center text-xs font-bold text-muted">{rank + 1}</span>
      <span className="w-24 text-sm truncate">{name}</span>
      <div className="flex-1 h-5 rounded-full bg-gray-100 dark:bg-white/5 overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, background: barColor, opacity: 0.7 }}
        />
      </div>
      <span className="w-20 text-right text-sm font-medium">{value.toLocaleString()} kt</span>
      <span className={`w-12 text-right text-xs font-medium ${growth >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
        {growth >= 0 ? '+' : ''}{growth}%
      </span>
    </div>
  );
}

export function Rankings() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* Production */}
      <div className="glow-card p-4 animate-fade-in">
        <h3 className="text-sm font-bold mb-3">产量 TOP 10</h3>
        <div className="divide-y divide-gray-100 dark:divide-white/5">
          {productionRanking.map((r, i) => (
            <RankBar key={r.countryId} rank={i} name={r.countryName} value={r.value} growth={r.growth} maxValue={productionRanking[0].value} />
          ))}
        </div>
      </div>

      {/* Consumption */}
      <div className="glow-card p-4 animate-fade-in">
        <h3 className="text-sm font-bold mb-3">消费量 TOP 10</h3>
        <div className="divide-y divide-gray-100 dark:divide-white/5">
          {consumptionRanking.map((r, i) => (
            <RankBar key={r.countryId} rank={i} name={r.countryName} value={r.value} growth={r.growth} maxValue={consumptionRanking[0].value} />
          ))}
        </div>
      </div>

      {/* Exporters */}
      <div className="glow-card p-4 animate-fade-in">
        <h3 className="text-sm font-bold mb-3">出口 TOP 10</h3>
        <div className="divide-y divide-gray-100 dark:divide-white/5">
          {topExporters.map((r, i) => (
            <RankBar key={r.countryId} rank={i} name={r.countryName} value={r.value} growth={r.growth} maxValue={topExporters[0].value} />
          ))}
        </div>
      </div>
    </div>
  );
}

export function TrendChart() {
  const chartRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!chartRef.current) return;
    const initECharts = async () => {
      const echartsCore = await import('echarts/core');
      const { LineChart, BarChart } = await import('echarts/charts');
      const { GridComponent, TooltipComponent, LegendComponent } = await import('echarts/components');
      const { CanvasRenderer } = await import('echarts/renderers');
      echartsCore.use([LineChart, BarChart, GridComponent, TooltipComponent, LegendComponent, CanvasRenderer]);

      const chart = echartsCore.init(chartRef.current!);
      chart.setOption({
        tooltip: {
          trigger: 'axis',
          backgroundColor: 'rgba(255,255,255,0.95)',
          borderColor: 'rgba(0,128,255,0.2)',
          borderWidth: 1,
          textStyle: { color: '#0f172a', fontSize: 12 },
        },
        legend: {
          data: ['产量', '消费量'],
          textStyle: { color: '#64748B', fontSize: 11 },
          top: 0,
        },
        grid: { top: 30, bottom: 20, left: 50, right: 20 },
        xAxis: {
          type: 'category',
          data: yearData.map((y) => y.year),
          axisLine: { lineStyle: { color: 'rgba(0,128,255,0.2)' } },
          axisLabel: { color: '#64748B', fontSize: 10 },
        },
        yAxis: {
          type: 'value',
          name: 'kt',
          nameTextStyle: { color: '#64748B', fontSize: 10 },
          splitLine: { lineStyle: { color: 'rgba(0,128,255,0.08)' } },
          axisLabel: { color: '#64748B', fontSize: 10 },
        },
        series: [
          {
            name: '产量',
            type: 'line',
            smooth: true,
            data: yearData.map((y) => y.globalProduction),
            lineStyle: { color: '#0080ff', width: 2 },
            areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(0,128,255,0.3)' }, { offset: 1, color: 'rgba(0,128,255,0)' }] } },
            symbol: 'circle',
            symbolSize: 4,
          },
          {
            name: '消费量',
            type: 'line',
            smooth: true,
            data: yearData.map((y) => y.globalConsumption),
            lineStyle: { color: '#F59E0B', width: 2 },
            areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(245,158,11,0.2)' }, { offset: 1, color: 'rgba(245,158,11,0)' }] } },
            symbol: 'circle',
            symbolSize: 4,
          },
        ],
      });

      const resize = () => chart.resize();
      window.addEventListener('resize', resize);
      return () => {
        window.removeEventListener('resize', resize);
        chart.dispose();
      };
    };
    const cleanup = initECharts();
    return () => { cleanup.then((fn) => fn?.()); };
  }, []);

  return (
    <div className="glow-card p-4 animate-fade-in">
      <h3 className="text-sm font-bold mb-3">全球产量与消费量趋势</h3>
      <div ref={chartRef} className="w-full h-64" />
    </div>
  );
}

export function ProductPieChart() {
  const chartRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!chartRef.current) return;
    const initECharts = async () => {
      const echartsCore = await import('echarts/core');
      const { PieChart } = await import('echarts/charts');
      const { TooltipComponent, LegendComponent } = await import('echarts/components');
      const { CanvasRenderer } = await import('echarts/renderers');
      echartsCore.use([PieChart, TooltipComponent, LegendComponent, CanvasRenderer]);

      const chart = echartsCore.init(chartRef.current!);
      chart.setOption({
        tooltip: {
          trigger: 'item',
          backgroundColor: 'rgba(255,255,255,0.95)',
          borderColor: 'rgba(0,128,255,0.2)',
          borderWidth: 1,
          textStyle: { color: '#0f172a' },
          formatter: '{b}: {c}%',
        },
        legend: {
          bottom: 0,
          textStyle: { color: '#64748B', fontSize: 11 },
        },
        series: [
          {
            type: 'pie',
            radius: ['45%', '70%'],
            center: ['50%', '45%'],
            avoidLabelOverlap: false,
            itemStyle: {
              borderRadius: 4,
              borderColor: 'rgba(11,15,26,0.8)',
              borderWidth: 2,
            },
            label: {
              show: true,
              formatter: '{d}%',
              color: '#64748B',
              fontSize: 11,
            },
            labelLine: { lineStyle: { color: 'rgba(0,128,255,0.2)' } },
            data: productTypeShare.map((p) => ({ name: p.name, value: p.value, itemStyle: { color: p.color } })),
          },
        ],
      });

      const resize = () => chart.resize();
      window.addEventListener('resize', resize);
      return () => {
        window.removeEventListener('resize', resize);
        chart.dispose();
      };
    };
    const cleanup = initECharts();
    return () => { cleanup.then((fn) => fn?.()); };
  }, []);

  return (
    <div className="glow-card p-4 animate-fade-in">
      <h3 className="text-sm font-bold mb-3">产品类型占比</h3>
      <div ref={chartRef} className="w-full h-64" />
    </div>
  );
}

export function SankeyChart() {
  const chartRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!chartRef.current) return;
    const initECharts = async () => {
      const echartsCore = await import('echarts/core');
      const { SankeyChart } = await import('echarts/charts');
      const { TooltipComponent } = await import('echarts/components');
      const { CanvasRenderer } = await import('echarts/renderers');
      echartsCore.use([SankeyChart, TooltipComponent, CanvasRenderer]);

      const chart = echartsCore.init(chartRef.current!);
      chart.setOption({
        tooltip: {
          trigger: 'item',
          triggerOn: 'mousemove',
          backgroundColor: 'rgba(255,255,255,0.95)',
          borderColor: 'rgba(0,128,255,0.2)',
          borderWidth: 1,
          textStyle: { color: '#0f172a' },
        },
        series: [
          {
            type: 'sankey',
            layout: 'none',
            emphasis: { focus: 'adjacency' },
            nodeAlign: 'left',
            nodeWidth: 16,
            nodeGap: 12,
            draggable: true,
            data: flowSankey.nodes.map((n, i) => ({
              name: n.name,
              itemStyle: {
                color: [
                  '#F59E0B', '#6366F1', '#06B6D4',
                  '#10B981', '#8B5CF6', '#EC4899', '#64748B',
                ][i],
              },
            })),
            links: flowSankey.links,
            label: {
              color: '#64748B',
              fontSize: 11,
            },
            lineStyle: {
              color: 'gradient',
              opacity: 0.3,
            },
          },
        ],
      });

      const resize = () => chart.resize();
      window.addEventListener('resize', resize);
      return () => {
        window.removeEventListener('resize', resize);
        chart.dispose();
      };
    };
    const cleanup = initECharts();
    return () => { cleanup.then((fn) => fn?.()); };
  }, []);

  return (
    <div className="glow-card p-4 animate-fade-in">
      <h3 className="text-sm font-bold mb-3">物质流（采矿 → 回收）</h3>
      <div ref={chartRef} className="w-full h-64" />
    </div>
  );
}

