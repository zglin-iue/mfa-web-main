'use client';

import { useMemo, useState } from 'react';

type TabType = 'trade-flows' | 'commodities' | 'exporters' | 'importers' | 'footprints';

const TABS: { id: TabType; label: string }[] = [
  { id: 'trade-flows', label: 'Trade flows' },
  { id: 'commodities', label: 'Commodities' },
  { id: 'exporters', label: 'Exporters' },
  { id: 'importers', label: 'Importers' },
  { id: 'footprints', label: 'Footprints' },
];

interface TradeFlowItem {
  rank: number;
  route: string;
  value: string;
  valueNum: number;
}

interface TrendItem {
  rank: number;
  route: string;
  change: string;
  changeNum: number;
  trendData: number[];
}

const MOCK_TRADE_FLOWS: TradeFlowItem[] = [
  { rank: 1, route: 'Brazil to China', value: '$48.8bn', valueNum: 48.8 },
  { rank: 2, route: 'Mexico to United States', value: '$27.2bn', valueNum: 27.2 },
  { rank: 3, route: 'Canada to United States', value: '$26.4bn', valueNum: 26.4 },
  { rank: 4, route: 'United States to China', value: '$24.2bn', valueNum: 24.2 },
  { rank: 5, route: 'United States to Mexico', value: '$22bn', valueNum: 22 },
];

const MOCK_FASTEST_GROWING: TrendItem[] = [
  { rank: 1, route: 'United States to China', change: '+12%', changeNum: 12, trendData: [30, 35, 38, 42, 45, 50] },
  { rank: 2, route: 'Brazil to China', change: '+11%', changeNum: 11, trendData: [28, 32, 36, 40, 43, 47] },
  { rank: 3, route: 'Thailand to China', change: '+8.7%', changeNum: 8.7, trendData: [15, 17, 19, 21, 23, 25] },
  { rank: 4, route: 'Canada to United States', change: '+8.6%', changeNum: 8.6, trendData: [22, 24, 26, 28, 30, 32] },
  { rank: 5, route: 'Netherlands to Belgium', change: '+7.4%', changeNum: 7.4, trendData: [12, 13, 14.5, 16, 17.5, 19] },
];

const MOCK_FASTEST_DECLINING: TrendItem[] = [
  { rank: 1, route: 'Argentina to China', change: '-3.8%', changeNum: -3.8, trendData: [18, 17.5, 17, 16.5, 16, 15.5] },
];

const TIME_SERIES_DATA = [
  { year: 2000, value: 450 },
  { year: 2002, value: 520 },
  { year: 2004, value: 610 },
  { year: 2006, value: 780 },
  { year: 2008, value: 920 },
  { year: 2010, value: 1100 },
  { year: 2012, value: 1250 },
  { year: 2014, value: 1320 },
  { year: 2016, value: 1280 },
  { year: 2018, value: 1400 },
  { year: 2020, value: 1350 },
  { year: 2022, value: 1480 },
  { year: 2024, value: 1600 },
];

const COMMODITIES_SERIES = [
  { year: 2000, value: 410 },
  { year: 2002, value: 420 },
  { year: 2004, value: 440 },
  { year: 2006, value: 510 },
  { year: 2008, value: 590 },
  { year: 2010, value: 710 },
  { year: 2012, value: 860 },
  { year: 2014, value: 1020 },
  { year: 2016, value: 1110 },
  { year: 2018, value: 1180 },
  { year: 2020, value: 1160 },
  { year: 2022, value: 1270 },
  { year: 2024, value: 1360 },
];

const SERVICE_FLOW_SERIES = [
  { year: 2000, value: 360 },
  { year: 2002, value: 365 },
  { year: 2004, value: 370 },
  { year: 2006, value: 390 },
  { year: 2008, value: 430 },
  { year: 2010, value: 500 },
  { year: 2012, value: 610 },
  { year: 2014, value: 690 },
  { year: 2016, value: 650 },
  { year: 2018, value: 710 },
  { year: 2020, value: 690 },
  { year: 2022, value: 840 },
  { year: 2024, value: 1010 },
];

const X_AXIS_YEARS = [2000, 2004, 2008, 2012, 2016, 2020, 2024];
const Y_AXIS_TICKS = [
  { value: 0, label: '0' },
  { value: 450, label: '$450bn' },
  { value: 900, label: '$900bn' },
  { value: 1400, label: '1.4tn' },
  { value: 1800, label: '1.8tn' },
];

function Sparkline({ data, width = 60, height = 24, isPositive = true }: { data: number[]; width?: number; height?: number; isPositive?: boolean }) {
  const max = Math.max(...data);
  const min = Math.min(...data);
  const range = max - min || 1;

  const points = data.map((value, index) => {
    const x = (index / (data.length - 1)) * width;
    const y = height - ((value - min) / range) * height;
    return `${x},${y}`;
  }).join(' ');

  const color = isPositive ? '#10b981' : '#ef4444';

  return (
    <svg width={width} height={height} className="overflow-visible">
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HorizontalBar({ value, maxValue }: { value: number; maxValue: number }) {
  const percentage = (value / maxValue) * 100;

  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
      <div
        className="h-full rounded-full transition-all duration-500"
        style={{
          width: `${percentage}%`,
          background: 'linear-gradient(to right, #ec4899, #8b5cf6, #3b82f6, #06b6d4)',
        }}
      />
    </div>
  );
}

function TimeSeriesChart({ totalValue, growth }: { totalValue?: string; growth?: string }) {
  const chartWidth = 372;
  const chartHeight = 250;
  const padding = { top: 34, right: 32, bottom: 34, left: 52 };
  const innerWidth = chartWidth - padding.left - padding.right;
  const innerHeight = chartHeight - padding.top - padding.bottom;
  const minYear = TIME_SERIES_DATA[0].year;
  const maxYear = TIME_SERIES_DATA[TIME_SERIES_DATA.length - 1].year;
  const maxValue = 1800;
  const minValue = 0;

  const xScale = (year: number) => padding.left + ((year - minYear) / (maxYear - minYear)) * innerWidth;
  const yScale = (value: number) => padding.top + innerHeight - ((value - minValue) / (maxValue - minValue)) * innerHeight;

  const buildSmoothPath = (data: { year: number; value: number }[]) => {
    if (data.length === 0) return '';

    const points = data.map((point) => ({
      x: xScale(point.year),
      y: yScale(point.value),
    }));

    return points.map((point, index) => {
      if (index === 0) return `M ${point.x} ${point.y}`;
      const prev = points[index - 1];
      const cx = (prev.x + point.x) / 2;
      return `C ${cx} ${prev.y}, ${cx} ${point.y}, ${point.x} ${point.y}`;
    }).join(' ');
  };

  const totalPath = buildSmoothPath(TIME_SERIES_DATA);
  const commoditiesPath = buildSmoothPath(COMMODITIES_SERIES);
  const servicePath = buildSmoothPath(SERVICE_FLOW_SERIES);
  const areaPath = `${totalPath} L ${xScale(maxYear)} ${padding.top + innerHeight} L ${xScale(minYear)} ${padding.top + innerHeight} Z`;
  const latestTotal = TIME_SERIES_DATA[TIME_SERIES_DATA.length - 1];

  return (
    <div className="relative overflow-hidden rounded-[28px] border border-slate-700/70 bg-[radial-gradient(circle_at_18%_10%,rgba(82,166,255,0.18),transparent_28%),radial-gradient(circle_at_84%_16%,rgba(168,85,247,0.16),transparent_30%),linear-gradient(180deg,#111a33_0%,#0a1124_52%,#070d1a_100%)] px-4 py-4 shadow-[0_22px_60px_rgba(7,13,26,0.45),inset_0_1px_0_rgba(255,255,255,0.06)]">
      {totalValue && (
        <div className="absolute left-5 top-4 z-20 text-left">
          <p
            className="bg-gradient-to-br from-gray-100 via-blue-100 to-purple-100 bg-clip-text text-2xl font-black tracking-tight text-transparent leading-none"
            style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', letterSpacing: '-0.02em' }}
          >
            {totalValue}
          </p>
          {growth && (
            <div className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5">
              <svg className="h-3 w-3 text-emerald-300" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
              </svg>
              <span className="text-[10px] font-bold text-emerald-200">{growth}</span>
            </div>
          )}
        </div>
      )}

      <div className="pointer-events-none absolute inset-0 opacity-70">
        <div className="absolute left-[13%] top-[20%] h-1.5 w-1.5 rounded-full bg-sky-200 shadow-[0_0_10px_rgba(186,230,253,0.95)]" />
        <div className="absolute left-[33%] top-[46%] h-1 w-1 rounded-full bg-white shadow-[0_0_12px_rgba(255,255,255,0.9)]" />
        <div className="absolute left-[62%] top-[24%] h-1.5 w-1.5 rounded-full bg-violet-200 shadow-[0_0_10px_rgba(221,214,254,0.95)]" />
        <div className="absolute left-[76%] top-[58%] h-1 w-1 rounded-full bg-cyan-100 shadow-[0_0_12px_rgba(165,243,252,0.95)]" />
        <div className="absolute right-[9%] top-[21%] h-2 w-2 rounded-full bg-white/90 shadow-[0_0_15px_rgba(255,255,255,0.95)]" />
      </div>

      <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} className="relative z-10 w-full overflow-visible">
        <defs>
          <linearGradient id="tradeTotalLine" x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#79e0ff" />
            <stop offset="52%" stopColor="#6fa7ff" />
            <stop offset="100%" stopColor="#d98cff" />
          </linearGradient>
          <linearGradient id="tradeCommodityLine" x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#74f7e7" />
            <stop offset="100%" stopColor="#6bc7ff" />
          </linearGradient>
          <linearGradient id="tradeServiceLine" x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#fde68a" />
            <stop offset="100%" stopColor="#fbbf24" />
          </linearGradient>
          <linearGradient id="tradeAreaFill" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.28" />
            <stop offset="55%" stopColor="#60a5fa" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#0f172a" stopOpacity="0" />
          </linearGradient>
          <filter id="tradeLineGlow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="tradeSoftGlow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="7" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="tradePointGlow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="8" result="glow" />
            <feMerge>
              <feMergeNode in="glow" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <rect
          x={padding.left}
          y={padding.top - 8}
          width={innerWidth}
          height={innerHeight + 8}
          rx="16"
          fill="rgba(10,16,34,0.38)"
          stroke="rgba(255,255,255,0.04)"
        />

        {Y_AXIS_TICKS.map(({ value, label }) => (
          <g key={value}>
            <line
              x1={padding.left}
              y1={yScale(value)}
              x2={chartWidth - padding.right}
              y2={yScale(value)}
              stroke={value === 0 ? 'rgba(19,28,54,0.95)' : 'rgba(57,75,118,0.52)'}
              strokeWidth={value === 0 ? 2.2 : 1}
            />
            <text
              x={padding.left - 12}
              y={yScale(value) + 4}
              textAnchor="end"
              className="fill-slate-400 text-[10px] font-semibold"
            >
              {label}
            </text>
          </g>
        ))}

        {X_AXIS_YEARS.map((year) => (
          <g key={year}>
            <line
              x1={xScale(year)}
              y1={padding.top}
              x2={xScale(year)}
              y2={padding.top + innerHeight}
              stroke="rgba(50,66,106,0.34)"
              strokeWidth="1"
            />
            <text
              x={xScale(year)}
              y={chartHeight - 6}
              textAnchor="middle"
              className="fill-slate-400 text-[10px] font-semibold"
            >
              {year}
            </text>
          </g>
        ))}

        <path d={areaPath} fill="url(#tradeAreaFill)" />

        <path
          d={servicePath}
          fill="none"
          stroke="url(#tradeServiceLine)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#tradeSoftGlow)"
        />
        <path
          d={commoditiesPath}
          fill="none"
          stroke="url(#tradeCommodityLine)"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#tradeSoftGlow)"
        />
        <path
          d={totalPath}
          fill="none"
          stroke="url(#tradeTotalLine)"
          strokeWidth="4.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#tradeLineGlow)"
        />

        <text
          x={xScale(2013.8)}
          y={yScale(1080)}
          className="fill-cyan-100 text-[12px] font-semibold"
          style={{ opacity: 0.92 }}
        >
          Commodities Volume
        </text>
        <text
          x={xScale(2016.2)}
          y={yScale(650)}
          className="fill-amber-100 text-[12px] font-semibold"
          style={{ opacity: 0.92 }}
        >
          Service Flows
        </text>

        <g filter="url(#tradePointGlow)">
          <circle
            cx={xScale(latestTotal.year)}
            cy={yScale(latestTotal.value)}
            r="15"
            fill="rgba(217,140,255,0.24)"
          />
          <circle
            cx={xScale(latestTotal.year)}
            cy={yScale(latestTotal.value)}
            r="9"
            fill="rgba(255,255,255,0.18)"
            stroke="#d8b4fe"
            strokeWidth="2"
          />
          <circle
            cx={xScale(latestTotal.year)}
            cy={yScale(latestTotal.value)}
            r="4.5"
            fill="#ffffff"
          />
        </g>

        <g filter="url(#tradeSoftGlow)">
          <line
            x1={xScale(2021.7)}
            y1={yScale(1490)}
            x2={xScale(latestTotal.year) - 12}
            y2={yScale(latestTotal.value) - 8}
            stroke="rgba(233,213,255,0.85)"
            strokeWidth="1.5"
          />
          <rect
            x={xScale(2021.9)}
            y={yScale(1660)}
            width="54"
            height="26"
            rx="8"
            fill="rgba(255,255,255,0.12)"
            stroke="rgba(255,255,255,0.24)"
          />
          <text
            x={xScale(2021.9) + 27}
            y={yScale(1660) + 17}
            textAnchor="middle"
            className="fill-white text-[12px] font-bold"
          >
            $1.6tn
          </text>
        </g>
      </svg>
    </div>
  );
}

export default function TradeStatistics() {
  const [activeTab, setActiveTab] = useState<TabType>('trade-flows');

  const maxValue = useMemo(() => Math.max(...MOCK_TRADE_FLOWS.map((flow) => flow.valueNum)), []);

  return (
    <div className="mt-8 w-full rounded-2xl border border-gray-200/60 bg-white p-6 shadow-sm">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <div className="relative lg:col-span-4">
          <div className="mb-1 flex items-center gap-2">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-600">Total value</h3>
            <div className="h-px flex-1 bg-gradient-to-r from-gray-200 to-transparent" />
          </div>
          <TimeSeriesChart totalValue="$1.6tn" growth="+12.5% YoY" />
        </div>

        <div className="lg:col-span-8">
          <div className="mb-6 flex flex-wrap gap-1 border-b border-gray-200">
            {TABS.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`relative px-4 py-2.5 text-sm font-medium transition-colors ${
                  activeTab === tab.id ? 'text-gray-900' : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {tab.label}
                {activeTab === tab.id && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-full bg-pink-500" />
                )}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <div>
              <h4 className="mb-3 text-base font-bold text-gray-900">Top 5</h4>
              <div className="space-y-2.5">
                {MOCK_TRADE_FLOWS.map((item) => (
                  <div key={item.rank} className="group">
                    <div className="mb-1 flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-gray-100 text-xs font-semibold text-gray-600">
                          {item.rank}
                        </span>
                        <span className="text-[13px] leading-tight font-medium text-gray-800">{item.route}</span>
                      </div>
                      <span className="shrink-0 text-[13px] font-semibold text-gray-900">{item.value}</span>
                    </div>
                    <HorizontalBar value={item.valueNum} maxValue={maxValue} />
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-3 flex items-center justify-between">
                <h4 className="text-base font-bold text-gray-900">Fastest growing</h4>
                <span className="text-xs text-gray-400">2018-2024</span>
              </div>
              <div className="space-y-2.5">
                {MOCK_FASTEST_GROWING.map((item) => (
                  <div key={item.rank} className="flex items-center justify-between py-0.5">
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-gray-100 text-xs font-semibold text-gray-600">
                        {item.rank}
                      </span>
                      <span className="truncate text-[13px] leading-tight font-medium text-gray-800">{item.route}</span>
                    </div>
                    <div className="ml-2 flex shrink-0 items-center gap-1.5">
                      <Sparkline data={item.trendData} isPositive={item.changeNum > 0} />
                      <span className="w-11 text-right text-[13px] font-semibold text-emerald-600">{item.change}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-3 flex items-center justify-between">
                <h4 className="text-base font-bold text-gray-900">Fastest declining</h4>
                <span className="text-xs text-gray-400">2019-2024</span>
              </div>
              <div className="space-y-2.5">
                {MOCK_FASTEST_DECLINING.length > 0 ? (
                  MOCK_FASTEST_DECLINING.map((item) => (
                    <div key={item.rank} className="flex items-center justify-between py-0.5">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-gray-100 text-xs font-semibold text-gray-600">
                          {item.rank}
                        </span>
                        <span className="truncate text-[13px] leading-tight font-medium text-gray-800">{item.route}</span>
                      </div>
                      <div className="ml-2 flex shrink-0 items-center gap-1.5">
                        <Sparkline data={item.trendData} isPositive={item.changeNum > 0} />
                        <span className="w-11 text-right text-[13px] font-semibold text-red-500">{item.change}</span>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="py-4 text-sm text-gray-400">None</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
