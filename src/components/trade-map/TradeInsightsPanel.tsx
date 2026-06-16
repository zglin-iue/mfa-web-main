'use client';

import type { ComponentType, ReactNode } from 'react';
import { useMemo } from 'react';
import { motion } from 'framer-motion';
import type { Variants } from 'framer-motion';
import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Boxes,
  Factory,
  Globe2,
  Network,
  Orbit,
  ShoppingCart,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';

import TrendSummary, { type TrendYear } from './trade-insights/TrendSummary';
import StructureHighlights from './trade-insights/StructureHighlights';
import BilateralRouteFocus, { type RouteItem } from './trade-insights/BilateralRouteFocus';

import type {
  BilateralExportData,
  ConsumptionStructureData,
  ExportStructureData,
  ProductionConsumptionData,
  ProductionStructureData,
  TradeEmissionsData,
} from '@/data/aluminum-data';

type DataField = 'emissions' | 'quantity';
type ViewMode = 'single' | 'all';

type FlowAggregate = {
  exporter: string;
  importer: string;
  totalQty: number;
  totalEmissions: number;
  products: string[];
  productBreakdown: Record<string, { qty: number; emissions: number }>;
};

type TradeInsightsPanelProps = {
  productionDataAll: ProductionConsumptionData[];
  tradeDataAll: TradeEmissionsData[];
  prodStructureDataAll: ProductionStructureData[];
  consStructureDataAll: ConsumptionStructureData[];
  exportStructureDataAll: ExportStructureData[];
  bilateralRows: BilateralExportData[];
  isoLabelMap: Record<string, string>;
  commodityLabelMap: Record<string, string>;
  selectedCountry: { iso3: string; name: string } | null;
  selectedExporter: string | null;
  selectedImporter: string | null;
  selectedCommodity: string;
  selectedDataField: DataField;
  selectedYear: number;
  activeYear: number | string;
  tradeDirection: 'export' | 'import' | 'both';
  viewMode: ViewMode;
  coreCountries: Set<string>;
  formatChineseMass: (num: number) => string;
  formatChineseQuantity: (num: number) => string;
};

type MetricTone = 'blue' | 'teal' | 'amber' | 'slate' | 'rose';

function aggregateFlows(rows: BilateralExportData[]) {
  const byPair = new Map<string, FlowAggregate>();
  rows.forEach((row) => {
    const key = `${row.exporter_location_code}|${row.importer_location_code}`;
    const product = row['product_id / sector'];
    const existing = byPair.get(key);
    if (existing) {
      existing.totalQty += row.export_qty_eq_t;
      existing.totalEmissions += row.embodied_exports_kgco2e;
      if (!existing.products.includes(product)) existing.products.push(product);
      const current = existing.productBreakdown[product] || { qty: 0, emissions: 0 };
      current.qty += row.export_qty_eq_t;
      current.emissions += row.embodied_exports_kgco2e;
      existing.productBreakdown[product] = current;
    } else {
      byPair.set(key, {
        exporter: row.exporter_location_code,
        importer: row.importer_location_code,
        totalQty: row.export_qty_eq_t,
        totalEmissions: row.embodied_exports_kgco2e,
        products: [product],
        productBreakdown: {
          [product]: { qty: row.export_qty_eq_t, emissions: row.embodied_exports_kgco2e },
        },
      });
    }
  });
  return Array.from(byPair.values());
}

function getFlowValue(flow: FlowAggregate, field: DataField, commodity: string) {
  if (commodity !== 'all') {
    const detail = flow.productBreakdown[commodity];
    if (!detail) return 0;
    return field === 'emissions' ? detail.emissions : detail.qty;
  }
  return field === 'emissions' ? flow.totalEmissions : flow.totalQty;
}

function getScopeLabel(
  scopeIso: string | null,
  isoLabelMap: Record<string, string>,
  activeYear: number | string,
  selectedDataField: DataField,
) {
  const base = scopeIso ? isoLabelMap[scopeIso] || scopeIso : '全球';
  return `${base} · ${activeYear} · ${selectedDataField === 'emissions' ? '隐含碳排放' : '贸易量'}`;
}

function getDirectionLabel(direction: 'export' | 'import' | 'both') {
  if (direction === 'export') return '出口视角';
  if (direction === 'import') return '进口视角';
  return '双向流向';
}

function toneClasses(tone: MetricTone) {
  const map = {
    blue: {
      icon: 'bg-blue-600/12 text-blue-700',
      value: 'text-blue-950',
      accent: 'from-blue-500 via-cyan-400 to-sky-300',
      text: 'text-blue-700',
      soft: 'bg-blue-50/90',
    },
    teal: {
      icon: 'bg-teal-600/12 text-teal-700',
      value: 'text-slate-950',
      accent: 'from-teal-500 via-emerald-400 to-cyan-300',
      text: 'text-teal-700',
      soft: 'bg-teal-50/90',
    },
    amber: {
      icon: 'bg-amber-500/12 text-amber-700',
      value: 'text-slate-950',
      accent: 'from-amber-500 via-orange-400 to-yellow-300',
      text: 'text-amber-700',
      soft: 'bg-amber-50/90',
    },
    slate: {
      icon: 'bg-slate-900/7 text-slate-700',
      value: 'text-slate-950',
      accent: 'from-slate-500 via-slate-400 to-slate-200',
      text: 'text-slate-700',
      soft: 'bg-slate-100/80',
    },
    rose: {
      icon: 'bg-rose-500/12 text-rose-700',
      value: 'text-slate-950',
      accent: 'from-rose-500 via-pink-400 to-fuchsia-300',
      text: 'text-rose-700',
      soft: 'bg-rose-50/90',
    },
  } as const;

  return map[tone];
}

const revealUp: Variants = {
  hidden: { opacity: 0, y: 26 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.55, ease: 'easeOut' },
  },
};

function PanelFrame({
  children,
  className = '',
  dark = false,
}: {
  children: ReactNode;
  className?: string;
  dark?: boolean;
}) {
  return (
    <motion.section
      variants={revealUp}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, amount: 0.1 }}
      className={[
        'relative overflow-hidden rounded-2xl border p-6 shadow-[0_2px_8px_rgba(15,23,42,0.02),0_8px_24px_rgba(15,23,42,0.02)] backdrop-blur-md transition-all duration-300',
        dark
          ? 'border-slate-800/80 bg-slate-950/90 text-white shadow-black/10'
          : 'border-slate-200/50 bg-white/70 shadow-slate-100/20',
        className,
      ].join(' ')}
    >
      {children}
    </motion.section>
  );
}

function SectionLabel({
  icon: Icon,
  eyebrow,
  title,
  description,
  aside,
  dark = false,
}: {
  icon: ComponentType<{ className?: string }>;
  eyebrow: string;
  title: string;
  description: string;
  aside?: ReactNode;
  dark?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="space-y-3">
        <div
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
            dark ? 'bg-white/8 text-blue-200' : 'bg-slate-900/5 text-slate-500'
          }`}
        >
          <Icon className="h-3.5 w-3.5" />
          {eyebrow}
        </div>
        <div className="space-y-1">
          <h3 className={`text-[1.35rem] font-bold tracking-tight ${dark ? 'text-white' : 'text-slate-900'}`}>
            {title}
          </h3>
          <p className={`max-w-[72ch] text-xs leading-relaxed ${dark ? 'text-slate-400' : 'text-slate-500'}`}>
            {description}
          </p>
        </div>
      </div>
      {aside}
    </div>
  );
}

function OverviewCard({
  icon: Icon,
  tone,
  label,
  value,
  note,
  footnote,
  className = '',
}: {
  icon: ComponentType<{ className?: string }>;
  tone: MetricTone;
  label: string;
  value: string;
  note: string;
  footnote: string;
  className?: string;
}) {
  const style = toneClasses(tone);

  return (
    <motion.div
      variants={revealUp}
      className={[
        'group relative overflow-hidden rounded-2xl border border-slate-200/50 bg-white/80 p-5 shadow-sm backdrop-blur-md transition-all duration-300 hover:translate-y-[-2px] hover:shadow-md hover:bg-white',
        className,
      ].join(' ')}
    >
      <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${style.accent}`} />
      <div className="flex items-start justify-between gap-3">
        <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${style.icon} transition-transform duration-300 group-hover:scale-110`}>
          <Icon className="h-5 w-5" />
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold tracking-wide ${style.text} ${style.soft}`}>
          {note}
        </span>
      </div>
      <div className="mt-5 space-y-1">
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
        <p className={`text-2xl font-bold tracking-tight leading-tight tabular-nums ${style.value}`}>
          {value}
        </p>
        <p className="text-xs text-slate-400">{footnote}</p>
      </div>
      <div className="mt-4 h-1 w-full rounded-full bg-slate-100 overflow-hidden">
        <div className={`h-full bg-gradient-to-r ${style.accent} w-0 group-hover:w-full transition-all duration-500 ease-out`} />
      </div>
    </motion.div>
  );
}

function SignalCard({
  icon: Icon,
  title,
  value,
  detail,
  accent,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  value: string;
  detail: string;
  accent: string;
}) {
  return (
    <motion.div
      variants={revealUp}
      className="rounded-2xl border border-slate-200/50 bg-white/80 p-5 shadow-sm backdrop-blur-md transition-all duration-300 hover:translate-y-[-2px] hover:shadow-md hover:bg-white"
    >
      <div className="flex items-center justify-between gap-3">
        <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${accent}`}>
          <Icon className="h-4.5 w-4.5" />
        </div>
        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{title}</p>
      </div>
      <div className="mt-4 space-y-1">
        <p className="text-xl font-bold tracking-tight text-slate-900">{value}</p>
        <p className="text-xs leading-relaxed text-slate-500">{detail}</p>
      </div>
    </motion.div>
  );
}


export default function TradeInsightsPanel({
  productionDataAll,
  tradeDataAll,
  prodStructureDataAll,
  consStructureDataAll,
  exportStructureDataAll,
  bilateralRows,
  isoLabelMap,
  commodityLabelMap,
  selectedCountry,
  selectedExporter,
  selectedImporter,
  selectedCommodity,
  selectedDataField,
  selectedYear,
  activeYear,
  tradeDirection,
  viewMode,
  coreCountries,
  formatChineseMass,
  formatChineseQuantity,
}: TradeInsightsPanelProps) {
  const analytics = useMemo(() => {
    const scopeIso = selectedCountry?.iso3 || selectedExporter || selectedImporter || null;

    const t1 = productionDataAll.filter(
      (r) => r.year === selectedYear && (!scopeIso || r.location_code === scopeIso),
    );
    const t2 = tradeDataAll.filter(
      (r) => r.year === selectedYear && (!scopeIso || r.location_code === scopeIso),
    );
    const t3 = prodStructureDataAll.filter(
      (r) => r.year === selectedYear && (!scopeIso || r.location_code === scopeIso),
    );
    const t4 = consStructureDataAll.filter(
      (r) => r.year === selectedYear && (!scopeIso || r.location_code === scopeIso),
    );
    const t5 = exportStructureDataAll.filter(
      (r) => r.year === selectedYear && (!scopeIso || r.location_code === scopeIso),
    );

    const byYearMap = new Map<number, BilateralExportData[]>();
    bilateralRows.forEach((row) => {
      const list = byYearMap.get(row.year) || [];
      list.push(row);
      byYearMap.set(row.year, list);
    });

    const production = t1.reduce((sum, row) => sum + row.production_based_emissions_kgco2e, 0);
    const consumption = t1.reduce((sum, row) => sum + row.consumption_based_emissions_kgco2e, 0);
    const consMinusProd = t1.reduce((sum, row) => sum + row.cons_minus_prod_kgco2e, 0);
    const netEmbodied = t2.reduce((sum, row) => sum + row.net_embodied_exports_kgco2e, 0);
    const embodiedExports = t2.reduce((sum, row) => sum + row.embodied_exports_kgco2e, 0);
    const embodiedImports = t2.reduce((sum, row) => sum + row.embodied_imports_kgco2e, 0);

    const allYears = Array.from(new Set(productionDataAll.map((row) => row.year))).sort();
    const trends: TrendYear[] = allYears.map((year) => {
      const productionRows = productionDataAll.filter(
        (row) => row.year === year && (!scopeIso || row.location_code === scopeIso),
      );
      const tradeRows = tradeDataAll.filter(
        (row) => row.year === year && (!scopeIso || row.location_code === scopeIso),
      );

      return {
        year,
        production: productionRows.reduce((sum, row) => sum + row.production_based_emissions_kgco2e, 0),
        consumption: productionRows.reduce((sum, row) => sum + row.consumption_based_emissions_kgco2e, 0),
        exports: tradeRows.reduce((sum, row) => sum + row.embodied_exports_kgco2e, 0),
        imports: tradeRows.reduce((sum, row) => sum + row.embodied_imports_kgco2e, 0),
      };
    });

    const makeRanking = <T extends object>(
      rows: T[],
      sortKey: (item: T) => number,
      labelKey: (item: T) => string,
      valueKey: (item: T) => number,
      limit = 5,
    ) =>
      rows
        .slice()
        .sort((left, right) => sortKey(right) - sortKey(left))
        .slice(0, limit)
        .map((item) => ({ label: labelKey(item), value: valueKey(item) }));

    const topProd = makeRanking(
      t3,
      (row) => row.production_based_emissions_kgco2e,
      (row) => commodityLabelMap[row.product_id] || row.product_id,
      (row) =>
        selectedDataField === 'emissions' ? row.production_based_emissions_kgco2e : row.production_qty_eq_t,
    );
    const topCons = makeRanking(
      t4,
      (row) => row.consumption_based_emissions_kgco2e,
      (row) => commodityLabelMap[row.source_product_id] || row.source_product_id,
      (row) =>
        selectedDataField === 'emissions'
          ? row.consumption_based_emissions_kgco2e
          : row.supporting_product_qty_eq_t,
    );
    const topExportStruct = makeRanking(
      t5,
      (row) => (selectedDataField === 'emissions' ? row.embodied_exports_kgco2e : row.export_qty_eq_t),
      (row) => commodityLabelMap[row['product_id / sector']] || row['product_id / sector'],
      (row) => (selectedDataField === 'emissions' ? row.embodied_exports_kgco2e : row.export_qty_eq_t),
    );

    const scopeFlows =
      viewMode === 'all' ? aggregateFlows(bilateralRows) : aggregateFlows(byYearMap.get(selectedYear) || []);

    const filteredFlows = (() => {
      let rows = scopeFlows;

      if (selectedExporter || selectedImporter) {
        if (selectedExporter) rows = rows.filter((flow) => flow.exporter === selectedExporter);
        if (selectedImporter) rows = rows.filter((flow) => flow.importer === selectedImporter);
        if (tradeDirection === 'export') {
          const ref = selectedExporter || selectedImporter;
          if (ref) rows = rows.filter((flow) => flow.exporter === ref);
        } else if (tradeDirection === 'import') {
          const ref = selectedImporter || selectedExporter;
          if (ref) rows = rows.filter((flow) => flow.importer === ref);
        }
      } else if (scopeIso) {
        if (tradeDirection === 'export') rows = rows.filter((flow) => flow.exporter === scopeIso);
        else if (tradeDirection === 'import') rows = rows.filter((flow) => flow.importer === scopeIso);
        else rows = rows.filter((flow) => flow.exporter === scopeIso || flow.importer === scopeIso);
      } else if (tradeDirection === 'export') {
        rows = rows.filter((flow) => coreCountries.has(flow.exporter));
      } else if (tradeDirection === 'import') {
        rows = rows.filter((flow) => coreCountries.has(flow.importer));
      } else {
        rows = rows.filter(
          (flow) => coreCountries.has(flow.exporter) && coreCountries.has(flow.importer),
        );
      }

      if (selectedCommodity !== 'all') {
        rows = rows.filter((flow) => flow.products.includes(selectedCommodity));
      }

      return rows.filter((flow) => getFlowValue(flow, selectedDataField, selectedCommodity) > 0);
    })();

    const topRoutes: RouteItem[] = filteredFlows
      .sort(
        (left, right) =>
          getFlowValue(right, selectedDataField, selectedCommodity) -
          getFlowValue(left, selectedDataField, selectedCommodity),
      )
      .slice(0, 10)
      .map((flow) => ({
        exporter: flow.exporter,
        importer: flow.importer,
        value: getFlowValue(flow, selectedDataField, selectedCommodity),
      }));

    const currentRouteTotal = topRoutes.reduce((sum, route) => sum + route.value, 0);
    const trendIndex = trends.findIndex((trend) => trend.year === selectedYear);
    const previousRouteTotal =
      trendIndex > 0
        ? (() => {
            const previousFlows = aggregateFlows(byYearMap.get(trends[trendIndex - 1].year) || []);
            const scopedPrevious = previousFlows.filter((flow) => {
              let valid = true;
              if (scopeIso) valid = valid && (flow.exporter === scopeIso || flow.importer === scopeIso);
              if (selectedCommodity !== 'all') valid = valid && flow.products.includes(selectedCommodity);
              return valid;
            });
            return scopedPrevious.reduce(
              (sum, flow) => sum + getFlowValue(flow, selectedDataField, selectedCommodity),
              0,
            );
          })()
        : 0;
    const yoyChange =
      previousRouteTotal > 0 ? ((currentRouteTotal - previousRouteTotal) / previousRouteTotal) * 100 : null;

    const topRouteShare = currentRouteTotal > 0 && topRoutes[0] ? (topRoutes[0].value / currentRouteTotal) * 100 : 0;
    const trendStart = trends[0];
    const trendEnd = trends[trends.length - 1];
    const productionTrendPct =
      trendStart && trendStart.production > 0
        ? ((trendEnd.production - trendStart.production) / trendStart.production) * 100
        : 0;
    const tradeBalanceRatio =
      embodiedExports + embodiedImports > 0
        ? Math.abs(netEmbodied) / (embodiedExports + embodiedImports)
        : 0;

    return {
      scopeIso,
      scopeLabel: getScopeLabel(scopeIso, isoLabelMap, activeYear, selectedDataField),
      kpis: { production, consumption, consMinusProd, netEmbodied, embodiedExports, embodiedImports },
      trends,
      topProd,
      topCons,
      topExportStruct,
      topRoutes,
      yoyChange,
      topRouteShare,
      productionTrendPct,
      tradeBalanceRatio,
      leadingProduct:
        topProd[0]?.label || topCons[0]?.label || topExportStruct[0]?.label || '暂无主导商品',
    };
  }, [
    productionDataAll,
    tradeDataAll,
    prodStructureDataAll,
    consStructureDataAll,
    exportStructureDataAll,
    bilateralRows,
    isoLabelMap,
    commodityLabelMap,
    selectedCountry,
    selectedExporter,
    selectedImporter,
    selectedCommodity,
    selectedDataField,
    selectedYear,
    activeYear,
    tradeDirection,
    viewMode,
    coreCountries,
  ]);

  const formatValue = (value: number) =>
    selectedDataField === 'emissions' ? formatChineseMass(value) : formatChineseQuantity(value);

  const kpis = analytics.kpis;
  const overviewCards = [
    {
      label: '生产端排放',
      value: formatValue(kpis.production),
      note: 'Production-based',
      footnote: '按生产地归属核算',
      tone: 'blue' as const,
      icon: Factory,
      className: 'xl:col-span-5 xl:row-span-1',
    },
    {
      label: '消费端排放',
      value: formatValue(kpis.consumption),
      note: 'Consumption-based',
      footnote: '按消费吸纳结果归集',
      tone: 'teal' as const,
      icon: ShoppingCart,
      className: 'xl:col-span-3 xl:row-span-1',
    },
    {
      label: '消费减生产',
      value: formatValue(Math.abs(kpis.consMinusProd)),
      note: kpis.consMinusProd >= 0 ? '净消费端' : '净生产端',
      footnote: '反映责任是否向消费地外溢',
      tone: 'amber' as const,
      icon: ArrowRightLeft,
      className: 'xl:col-span-4 xl:row-span-1',
    },
    {
      label: '隐含贸易净值',
      value: formatValue(Math.abs(kpis.netEmbodied)),
      note: kpis.netEmbodied >= 0 ? '净出口' : '净进口',
      footnote: '判断当前范围是输出还是吸纳排放',
      tone: 'rose' as const,
      icon: kpis.netEmbodied >= 0 ? ArrowUpRight : ArrowDownLeft,
      className: 'xl:col-span-7 xl:row-span-1',
    },
    {
      label: '贸易总规模',
      value: formatValue(kpis.embodiedExports + kpis.embodiedImports),
      note: `出口 ${formatValue(kpis.embodiedExports)}`,
      footnote: `进口 ${formatValue(kpis.embodiedImports)}`,
      tone: 'slate' as const,
      icon: Globe2,
      className: 'xl:col-span-5 xl:row-span-1',
    },
  ];

  const signalCards = [
    {
      icon: analytics.productionTrendPct >= 0 ? TrendingUp : TrendingDown,
      title: '趋势动量',
      value: `${analytics.productionTrendPct >= 0 ? '+' : ''}${analytics.productionTrendPct.toFixed(1)}%`,
      detail: '以观测区间首年为基准，衡量生产端排放的整体斜率变化。',
      accent:
        analytics.productionTrendPct >= 0
          ? 'bg-emerald-50 text-emerald-700'
          : 'bg-rose-50 text-rose-700',
    },
    {
      icon: Network,
      title: '路线集中度',
      value: `${analytics.topRouteShare.toFixed(1)}%`,
      detail: '头部路线占当前双边路线总量的比例，越高说明路径越集中。',
      accent: 'bg-blue-50 text-blue-700',
    },
    {
      icon: Orbit,
      title: '结构重心',
      value: analytics.leadingProduct,
      detail: '当前范围内最靠前的结构项，可视为当期最强驱动商品或部门。',
      accent: 'bg-amber-50 text-amber-700',
    },
    {
      icon: Sparkles,
      title: '净值强度',
      value: `${(analytics.tradeBalanceRatio * 100).toFixed(1)}%`,
      detail: '净贸易排放占贸易总规模的比重，用于感知输出与吸纳的不平衡程度。',
      accent: 'bg-violet-50 text-violet-700',
    },
  ];

  return (
    <div className="relative overflow-hidden border-t border-slate-200/40 bg-gradient-to-b from-slate-50 via-slate-100/20 to-slate-50 px-4 py-8 md:px-8 md:py-12">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(circle_at_top_left,rgba(37,99,235,0.12),transparent_36%),radial-gradient(circle_at_top_right,rgba(20,184,166,0.1),transparent_30%)]" />
      <div className="relative space-y-6">
        <div className="grid gap-6 xl:grid-cols-[0.95fr_1.45fr]">
          <div className="relative overflow-hidden rounded-2xl border border-slate-900 bg-slate-950 p-6 text-white md:p-8 shadow-md">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(59,130,246,0.22),transparent_40%),radial-gradient(circle_at_80%_20%,rgba(34,211,238,0.12),transparent_30%)]" />
            <div className="relative flex h-full flex-col justify-between gap-8">
              <div className="space-y-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-200">
                    TRADE BRIEF
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[10px] font-medium text-slate-400">
                    {getDirectionLabel(tradeDirection)}
                  </span>
                </div>
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-slate-400 tracking-wide">{analytics.scopeLabel}</p>
                  <h2 className="max-w-[14ch] text-2xl md:text-3xl font-bold tracking-tight text-white leading-tight">
                    地图之下，应该是更有判断力的数据舞台
                  </h2>
                  <p className="max-w-[42ch] text-xs leading-relaxed text-slate-400">
                    这块区域不再只是统计信息堆叠，而是把规模、变化、结构和路线组织成一条连续的分析链路，帮助你在离开地图后迅速做出判断。
                  </p>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-white/5 bg-white/5 p-4 backdrop-blur-sm transition-all duration-300 hover:bg-white/8">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">核心判断</p>
                  <p className="mt-2 text-lg font-bold tracking-tight text-white">
                    {kpis.netEmbodied >= 0 ? '当前更偏净输出' : '当前更偏净吸纳'}
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    净值与双边路线会共同说明当前贸易结构的主导方向。
                  </p>
                </div>
                <div className="rounded-xl border border-white/5 bg-white/5 p-4 backdrop-blur-sm transition-all duration-300 hover:bg-white/8">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">结构提示</p>
                  <p className="mt-2 text-lg font-bold tracking-tight text-white">
                    {analytics.leadingProduct}
                  </p>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    当前最显著的结构项会在下方排行模块里继续展开。
                  </p>
                </div>
              </div>
            </div>
          </div>

          <motion.div
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, amount: 0.1 }}
            variants={{
              hidden: {},
              show: { transition: { staggerChildren: 0.05, delayChildren: 0.05 } },
            }}
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-12"
          >
            {overviewCards.map((card) => (
              <OverviewCard
                key={card.label}
                icon={card.icon}
                tone={card.tone}
                label={card.label}
                value={card.value}
                note={card.note}
                footnote={card.footnote}
                className={card.className}
              />
            ))}
          </motion.div>
        </div>


        {analytics.trends.length > 0 && (
          <PanelFrame>
            <SectionLabel
              icon={Sparkles}
              eyebrow="TREND CONSOLE"
              title="年度趋势与分析信号"
              description="左侧给完整趋势，右侧给压缩后的信号卡片。这样既保留完整曲线，又能快速读到变化斜率、头部集中度和结构主导项。"
              aside={
                <span className="rounded-full border border-slate-200 bg-white/80 px-3 py-1 text-xs font-medium text-slate-500">
                  {viewMode === 'all' ? '累计视角' : `${selectedYear} 年视角`}
                </span>
              }
            />
            <div className="mt-5 grid gap-4 xl:grid-cols-[1.3fr_0.7fr]">
              <TrendSummary
                trends={analytics.trends}
                dataField={selectedDataField}
                formatValue={formatValue}
              />
              <motion.div
                initial="hidden"
                whileInView="show"
                viewport={{ once: true, amount: 0.18 }}
                variants={{
                  hidden: {},
                  show: { transition: { staggerChildren: 0.08 } },
                }}
                className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1"
              >
                {signalCards.map((card) => (
                  <SignalCard
                    key={card.title}
                    icon={card.icon}
                    title={card.title}
                    value={card.value}
                    detail={card.detail}
                    accent={card.accent}
                  />
                ))}
              </motion.div>
            </div>
          </PanelFrame>
        )}

        {(analytics.topProd.length > 0 ||
          analytics.topCons.length > 0 ||
          analytics.topExportStruct.length > 0) && (
          <PanelFrame>
            <SectionLabel
              icon={Boxes}
              eyebrow="STRUCTURE LAYERS"
              title="结构排行"
              description="把生产、消费、出口三条结构面并置，让你不必来回切换，就能判断同一时间范围里到底是谁在驱动规模和排放。"
            />
            <div className="mt-5">
              <StructureHighlights
                productionRanking={analytics.topProd}
                consumptionRanking={analytics.topCons}
                exportRanking={analytics.topExportStruct}
                formatValue={formatValue}
              />
            </div>
          </PanelFrame>
        )}

        <PanelFrame dark>
          <SectionLabel
            icon={Network}
            eyebrow="ROUTE THEATER"
            title="双边贸易线路聚焦"
            description="最后一层聚焦到双边路线。这里故意切成更深的舞台，让头部线路、总体集中度和平均路线规模形成一组更强的阅读终点。"
            dark
            aside={
              analytics.topRoutes.length > 0 ? (
                <span className="rounded-full border border-white/10 bg-white/8 px-3 py-1 text-xs font-medium text-slate-300">
                  前 {analytics.topRoutes.length} 条
                </span>
              ) : undefined
            }
          />
          <div className="mt-5">
            <BilateralRouteFocus
              routes={analytics.topRoutes}
              isoLabelMap={isoLabelMap}
              formatValue={formatValue}
              dataField={selectedDataField}
            />
          </div>
        </PanelFrame>
      </div>
    </div>
  );
}
