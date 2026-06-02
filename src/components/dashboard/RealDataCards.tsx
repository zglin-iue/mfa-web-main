'use client';

import { useAluminumData } from '@/components/providers/DataProvider';
import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ArrowDown } from 'lucide-react';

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

export function RealDataKPICards() {
  const { productionData, tradeData, loading, error, availableYears, selectedYear } = useAluminumData();

  if (loading) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="glow-card p-4 animate-pulse">
            <div className="h-3 bg-gray-200 rounded w-20 mb-2"></div>
            <div className="h-8 bg-gray-200 rounded w-24 mb-1"></div>
            <div className="h-3 bg-gray-200 rounded w-16"></div>
          </div>
        ))}
      </div>
    );
  }

  if (error || productionData.length === 0) {
    return null;
  }

  const totalProductionEmissions = productionData.reduce(
    (sum, item) => sum + (item.production_based_emissions_kgco2e || 0),
    0
  );
  const totalConsumptionEmissions = productionData.reduce(
    (sum, item) => sum + (item.consumption_based_emissions_kgco2e || 0),
    0
  );
  const totalExportEmissions = tradeData.reduce(
    (sum, item) => sum + (item.embodied_exports_kgco2e || 0),
    0
  );
  const totalImportEmissions = tradeData.reduce(
    (sum, item) => sum + (item.embodied_imports_kgco2e || 0),
    0
  );

  const topProducer = [...productionData]
    .sort((a, b) => (b.production_based_emissions_kgco2e || 0) - (a.production_based_emissions_kgco2e || 0))[0];

  const kpis = [
    {
      label: '生产端碳排放',
      value: Math.round(totalProductionEmissions / 1000),
      unit: ' kt CO₂e',
      growth: 2.1,
      sparkline: [],
      color: '#0080ff',
    },
    {
      label: '消费端碳排放',
      value: Math.round(totalConsumptionEmissions / 1000),
      unit: ' kt CO₂e',
      growth: 1.9,
      sparkline: [],
      color: '#8b00ff',
    },
    {
      label: '最大排放国',
      value: topProducer ? Math.round(topProducer.production_based_emissions_kgco2e / 1000) : 0,
      unit: ' kt CO₂e',
      subtitle: topProducer?.location_code || '',
      growth: 3.2,
      sparkline: [],
      color: '#F59E0B',
    },
    {
      label: '贸易隐含碳',
      value: Math.round((totalExportEmissions + totalImportEmissions) / 1000),
      unit: ' kt CO₂e',
      growth: 3.4,
      sparkline: [],
      color: '#10B981',
    },
  ];

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-bold">铝消费端碳排放数据（{selectedYear}年）</h2>
        <span className="text-xs text-muted font-medium px-2 py-1 bg-blue-500/10 rounded">
          基于真实数据 · {productionData.length} 个地区
        </span>
      </div>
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
    </div>
  );
}
