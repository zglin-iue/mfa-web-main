'use client';

import { useState } from 'react';
import { SlidersHorizontal, X, RotateCcw } from 'lucide-react';
import { availableYears, productLabels, countries, type ProductType, type TradeFlow } from '@/data/mock-data';

interface FilterState {
  year: number;
  productTypes: ProductType[];
  selectedCountries: string[];
  tradeFlow: TradeFlow;
}

interface FilterPanelProps {
  filters: FilterState;
  onChange: (filters: FilterState) => void;
}

export type { FilterState };

const productOptions: { value: ProductType; label: string; color: string }[] = [
  { value: 'bauxite', ...productLabels.bauxite },
  { value: 'alumina', ...productLabels.alumina },
  { value: 'primary', ...productLabels.primary },
  { value: 'scrap', ...productLabels.scrap },
];

export function defaultFilters(): FilterState {
  return {
    year: availableYears[availableYears.length - 1],
    productTypes: ['bauxite', 'alumina', 'primary', 'scrap'],
    selectedCountries: [],
    tradeFlow: 'all',
  };
}

export default function FilterPanel({ filters, onChange }: FilterPanelProps) {
  const [open, setOpen] = useState(false);

  const toggleProduct = (type: ProductType) => {
    const next = filters.productTypes.includes(type)
      ? filters.productTypes.filter((t) => t !== type)
      : [...filters.productTypes, type];
    onChange({ ...filters, productTypes: next });
  };

  const toggleCountry = (id: string) => {
    const next = filters.selectedCountries.includes(id)
      ? filters.selectedCountries.filter((c) => c !== id)
      : [...filters.selectedCountries, id];
    onChange({ ...filters, selectedCountries: next });
  };

  const resetFilters = () => {
    onChange(defaultFilters());
  };

  const activeCount = [
    filters.productTypes.length < 4 && 'Product',
    filters.selectedCountries.length > 0 && 'Country',
    filters.tradeFlow !== 'all' && 'Flow',
  ].filter(Boolean).length;

  return (
    <>
      {/* Toggle button */}
      <button
        onClick={() => setOpen(!open)}
        className="fixed top-20 left-4 z-40 flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-blue-500/20 bg-white/80 dark:bg-[#0F172A]/80 backdrop-blur-xl text-sm font-medium text-muted hover:text-foreground transition-all duration-200 cursor-pointer"
      >
        <SlidersHorizontal className="w-4 h-4" />
        筛选
        {activeCount > 0 && (
          <span className="w-5 h-5 rounded-full bg-blue-500 text-white text-xs flex items-center justify-center font-bold">
            {activeCount}
          </span>
        )}
      </button>

      {/* Panel */}
      <div
        className={`fixed top-20 left-4 z-30 w-72 rounded-2xl border border-blue-500/20 bg-white/90 dark:bg-[#0F172A]/90 backdrop-blur-xl shadow-2xl transition-all duration-300 ${
          open ? 'translate-x-0 opacity-100' : '-translate-x-[calc(100%+2rem)] opacity-0 pointer-events-none'
        }`}
      >
        <div className="p-5 space-y-5 max-h-[70vh] overflow-y-auto">
          {/* Header */}
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">筛选条件</h3>
            <div className="flex items-center gap-1">
              <button onClick={resetFilters} className="p-1.5 rounded-lg text-muted hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer" title="重置">
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => setOpen(false)} className="p-1.5 rounded-lg text-muted hover:text-foreground hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Year */}
          <div>
            <label className="block text-xs font-medium text-muted mb-2">年份</label>
            <div className="flex gap-1 flex-wrap">
              {availableYears.map((y) => (
                <button
                  key={y}
                  onClick={() => onChange({ ...filters, year: y })}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                    filters.year === y
                      ? 'bg-blue-500/20 text-[#0080ff] border border-blue-500/30'
                      : 'text-muted hover:text-foreground border border-transparent'
                  }`}
                >
                  {y}
                </button>
              ))}
            </div>
          </div>

          {/* Product Type */}
          <div>
            <label className="block text-xs font-medium text-muted mb-2">产品类型</label>
            <div className="space-y-1.5">
              {productOptions.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => toggleProduct(opt.value)}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg transition-all cursor-pointer"
                >
                  <div
                    className={`w-4 h-4 rounded border-2 flex items-center justify-center transition-all ${
                      filters.productTypes.includes(opt.value)
                        ? 'border-blue-500 bg-blue-500/20'
                        : 'border-gray-400 dark:border-gray-600'
                    }`}
                  >
                    {filters.productTypes.includes(opt.value) && (
                      <div className="w-2 h-2 rounded-sm bg-[#0080ff]" />
                    )}
                  </div>
                  <div className="w-2.5 h-2.5 rounded-full" style={{ background: opt.color }} />
                  <span className="text-sm">{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Trade Flow */}
          <div>
            <label className="block text-xs font-medium text-muted mb-2">贸易流向</label>
            <div className="flex gap-1.5">
              {([['all', '全部'], ['import', '进口'], ['export', '出口']] as [TradeFlow, string][]).map(([flow, label]) => (
                <button
                  key={flow}
                  onClick={() => onChange({ ...filters, tradeFlow: flow })}
                  className={`flex-1 px-3 py-2 rounded-lg text-xs font-medium capitalize transition-all cursor-pointer ${
                    filters.tradeFlow === flow
                      ? 'bg-blue-500/20 text-[#0080ff] border border-blue-500/30'
                      : 'text-muted hover:text-foreground border border-transparent'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Countries */}
          <div>
            <label className="block text-xs font-medium text-muted mb-2">国家</label>
            <div className="space-y-0.5 max-h-40 overflow-y-auto">
              {countries.map((c) => (
                <button
                  key={c.id}
                  onClick={() => toggleCountry(c.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-sm transition-all cursor-pointer ${
                    filters.selectedCountries.includes(c.id)
                      ? 'bg-blue-500/10 text-[#0080ff]'
                      : 'text-muted hover:text-foreground'
                  }`}
                >
                  <div className="w-2 h-2 rounded-full" style={{ background: c.color }} />
                  {c.name}
                </button>
              ))}
            </div>
            {filters.selectedCountries.length > 0 && (
              <button
                onClick={() => onChange({ ...filters, selectedCountries: [] })}
                className="mt-1.5 text-xs text-[#0080ff] hover:text-blue-600 cursor-pointer"
              >
                清除全部
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
