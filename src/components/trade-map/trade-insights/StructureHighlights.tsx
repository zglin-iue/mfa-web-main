'use client';

export type RankingItem = { label: string; value: number };

type StructureHighlightsProps = {
  productionRanking: RankingItem[];
  consumptionRanking: RankingItem[];
  exportRanking: RankingItem[];
  formatValue: (v: number) => string;
};

function RankingColumn({
  title,
  subtitle,
  items,
  formatValue,
  color,
  fadeColor,
}: {
  title: string;
  subtitle: string;
  items: RankingItem[];
  formatValue: (v: number) => string;
  color: string;
  fadeColor: string;
}) {
  const max = items[0]?.value || 1;

  return (
    <div className="rounded-2xl border border-slate-200/50 bg-white/40 p-5 backdrop-blur-md shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
            <h4 className="text-sm font-bold tracking-tight text-slate-900">{title}</h4>
          </div>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>
        <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] font-bold text-slate-400">
          TOP {items.length}
        </span>
      </div>

      {!items.length ? (
        <div className="flex min-h-[220px] items-center justify-center">
          <p className="text-xs font-semibold text-slate-400">暂无结构数据</p>
        </div>
      ) : (
        <div className="mt-5 space-y-2.5">
          {items.map((item, index) => {
            const width = Math.max(8, (item.value / max) * 100);
            return (
              <div
                key={`${title}-${item.label}-${index}`}
                className="space-y-2 rounded-xl border border-slate-100 bg-white/60 p-3 transition-all duration-300 hover:bg-white hover:shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex h-5 min-w-5 items-center justify-center rounded-lg text-[10px] font-bold ${
                          index === 0
                            ? 'bg-blue-600 text-white'
                            : index === 1
                              ? 'bg-teal-600 text-white'
                              : index === 2
                                ? 'bg-slate-700 text-white'
                                : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {index + 1}
                      </span>
                      <p className="truncate text-xs font-semibold text-slate-700">{item.label}</p>
                    </div>
                  </div>
                  <p className="shrink-0 text-xs font-bold tabular-nums text-slate-900">
                    {formatValue(item.value)}
                  </p>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full transition-all duration-500 ease-out"
                    style={{
                      width: `${width}%`,
                      background: `linear-gradient(90deg, ${color}, ${fadeColor})`,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function StructureHighlights({
  productionRanking,
  consumptionRanking,
  exportRanking,
  formatValue,
}: StructureHighlightsProps) {
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
      <RankingColumn
        title="生产结构"
        subtitle="按生产端贡献排序"
        items={productionRanking}
        formatValue={formatValue}
        color="#3b82f6"
        fadeColor="rgba(59, 130, 246, 0.2)"
      />
      <RankingColumn
        title="消费结构"
        subtitle="按消费端吸纳排序"
        items={consumptionRanking}
        formatValue={formatValue}
        color="#10b981"
        fadeColor="rgba(16, 185, 129, 0.2)"
      />
      <RankingColumn
        title="出口结构"
        subtitle="按出口流量排序"
        items={exportRanking}
        formatValue={formatValue}
        color="#f59e0b"
        fadeColor="rgba(245, 158, 11, 0.2)"
      />
    </div>
  );
}

