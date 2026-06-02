'use client';

import { useMemo } from 'react';

export type RouteItem = {
  exporter: string;
  importer: string;
  value: number;
};

type BilateralRouteFocusProps = {
  routes: RouteItem[];
  isoLabelMap: Record<string, string>;
  formatValue: (v: number) => string;
  dataField: 'emissions' | 'quantity';
};

export default function BilateralRouteFocus({
  routes,
  isoLabelMap,
  formatValue,
}: BilateralRouteFocusProps) {
  const stats = useMemo(() => {
    if (!routes.length) return null;
    const total = routes.reduce((sum, route) => sum + route.value, 0);
    const countries = new Set(routes.flatMap((route) => [route.exporter, route.importer]));
    const topValue = routes[0]?.value || 0;
    return {
      total,
      countryCount: countries.size,
      concentration: total > 0 ? (topValue / total) * 100 : 0,
      average: routes.length > 0 ? total / routes.length : 0,
    };
  }, [routes]);

  const maxValue = routes[0]?.value || 1;

  if (!routes.length) {
    return (
      <div className="flex min-h-[260px] items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/80">
        <p className="text-xs font-semibold text-slate-400">当前筛选范围内没有符合条件的双边路线</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.45fr_0.75fr]">
      <div className="rounded-2xl border border-slate-200/50 bg-white/40 p-5 backdrop-blur-md shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-bold tracking-tight text-slate-900">重点路线清单</h4>
            <p className="mt-1 text-xs text-slate-500">按照当前筛选条件下的双边流量从高到低排序</p>
          </div>
          <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] font-bold text-slate-400">
            RANKED
          </span>
        </div>

        <div className="mt-5 space-y-2.5">
          {routes.map((route, index) => {
            const width = (route.value / maxValue) * 100;
            const from = isoLabelMap[route.exporter] || route.exporter;
            const to = isoLabelMap[route.importer] || route.importer;

            return (
              <div
                key={`${route.exporter}-${route.importer}`}
                className="rounded-xl border border-slate-100 bg-white/60 p-4 transition-all duration-300 hover:bg-white hover:shadow-sm"
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-3">
                      <span
                        className={`inline-flex h-6 min-w-6 items-center justify-center rounded-lg text-[10px] font-bold ${
                          index === 0
                            ? 'bg-blue-600 text-white shadow-sm'
                            : index === 1
                              ? 'bg-teal-600 text-white shadow-sm'
                              : index === 2
                                ? 'bg-slate-700 text-white shadow-sm'
                                : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {index + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-800">
                          {from}
                          <span className="mx-2 text-slate-400 font-normal">➔</span>
                          {to}
                        </p>
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          路线占首位路线的 {width.toFixed(1)}%
                        </p>
                      </div>
                    </div>
                  </div>
                  <p className="shrink-0 text-sm font-bold tabular-nums text-slate-900">
                    {formatValue(route.value)}
                  </p>
                </div>

                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400 transition-all duration-500 ease-out"
                    style={{ width: `${Math.max(8, width)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {stats && (
        <div className="relative overflow-hidden rounded-2xl border border-slate-900 bg-slate-950 p-6 text-white shadow-md">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(59,130,246,0.15),transparent_40%)] pointer-events-none" />
          <div className="relative space-y-6">
            <div className="space-y-1">
              <p className="text-[10px] font-bold tracking-wider text-blue-300 uppercase">ROUTE SUMMARY</p>
              <h4 className="text-lg font-bold tracking-tight text-white">路线概要</h4>
              <p className="text-xs leading-relaxed text-slate-400">
                结合总量、参与地区和头部集中度，判断当前贸易路径是否过于依赖单一双边关系。
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="rounded-xl border border-white/5 bg-white/5 p-4 transition-all duration-300 hover:bg-white/8">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">总贸易量</p>
                <p className="mt-2 text-xl font-bold tracking-tight tabular-nums text-white leading-none">
                  {formatValue(stats.total)}
                </p>
              </div>
              <div className="rounded-xl border border-white/5 bg-white/5 p-4 transition-all duration-300 hover:bg-white/8">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">参与地区</p>
                <p className="mt-2 text-xl font-bold tracking-tight text-white leading-none">
                  {stats.countryCount}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-white/5 bg-white/5 p-4 transition-all duration-300 hover:bg-white/8">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">头部集中度</p>
              <div className="mt-2 flex items-end justify-between gap-3">
                <p className="text-2xl font-bold tracking-tight tabular-nums text-white leading-none">
                  {stats.concentration.toFixed(1)}%
                </p>
                <p className="text-[10px] text-slate-400 leading-tight">
                  首条路线占比
                </p>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-blue-400 to-teal-400 transition-all duration-500"
                  style={{ width: `${Math.min(100, stats.concentration)}%` }}
                />
              </div>
            </div>

            <div className="rounded-xl border border-white/5 bg-white/5 p-4 transition-all duration-300 hover:bg-white/8">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">平均路线规模</p>
              <p className="mt-2 text-lg font-bold tracking-tight tabular-nums text-white leading-none">
                {formatValue(stats.average)}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

