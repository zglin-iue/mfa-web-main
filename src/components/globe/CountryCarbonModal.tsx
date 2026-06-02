'use client';

import { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ArrowUpDown, BarChart3 } from 'lucide-react';
import { useAluminumData } from '@/components/providers/DataProvider';

interface CountryCarbonModalProps {
  iso3: string;
  name: string;
  onClose: () => void;
}

type SortDir = 'asc' | 'desc';

function formatNumber(num: number) {
  if (Math.abs(num) >= 1e12) return `${(num / 1e12).toFixed(2)}T`;
  if (Math.abs(num) >= 1e9) return `${(num / 1e9).toFixed(2)}B`;
  if (Math.abs(num) >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
  if (Math.abs(num) >= 1e3) return `${(num / 1e3).toFixed(2)}K`;
  return num.toFixed(2);
}

export function CountryCarbonModal({ iso3, name, onClose }: CountryCarbonModalProps) {
  const { productionDataAll } = useAluminumData();
  const [selectedYear, setSelectedYear] = useState<number | 'all'>('all');
  const [prodSortDir, setProdSortDir] = useState<SortDir>('desc');
  const [consSortDir, setConsSortDir] = useState<SortDir>('desc');

  const countryData = useMemo(() => {
    if (!productionDataAll) return [];
    return productionDataAll.filter((item) => item.location_code === iso3);
  }, [productionDataAll, iso3]);

  const availableYears = useMemo(
    () => [...new Set(countryData.map((d) => d.year))].sort((a, b) => b - a),
    [countryData],
  );

  const activeYear = useMemo(() => {
    if (selectedYear !== 'all') return selectedYear;
    return availableYears[0] || 2024;
  }, [selectedYear, availableYears]);

  const yearData = useMemo(() => {
    if (!productionDataAll) return [];
    return productionDataAll.filter((d) => d.year === activeYear);
  }, [productionDataAll, activeYear]);

  const top10Production = useMemo(() => {
    return [...yearData]
      .sort((a, b) =>
        prodSortDir === 'desc'
          ? b.production_based_emissions_kgco2e - a.production_based_emissions_kgco2e
          : a.production_based_emissions_kgco2e - b.production_based_emissions_kgco2e,
      )
      .slice(0, 10);
  }, [yearData, prodSortDir]);

  const top10Consumption = useMemo(() => {
    return [...yearData]
      .sort((a, b) =>
        consSortDir === 'desc'
          ? b.consumption_based_emissions_kgco2e - a.consumption_based_emissions_kgco2e
          : a.consumption_based_emissions_kgco2e - b.consumption_based_emissions_kgco2e,
      )
      .slice(0, 10);
  }, [yearData, consSortDir]);

  const selectedProdEntry = yearData.find((d) => d.location_code === iso3);
  const selectedConsEntry = yearData.find((d) => d.location_code === iso3);

  if (!productionDataAll || countryData.length === 0) return null;

  return (
    <AnimatePresence>
      <motion.div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      >
        <motion.div
          className="relative w-full max-w-5xl max-h-[85vh] overflow-y-auto rounded-3xl border border-sky-100/60 bg-white/95 shadow-2xl backdrop-blur-xl"
          initial={{ opacity: 0, scale: 0.92, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.92, y: 20 }}
          transition={{ type: 'spring', duration: 0.5, bounce: 0.2 }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="sticky top-0 z-10 flex items-center justify-between rounded-t-3xl bg-gradient-to-r from-blue-50 via-cyan-50 to-indigo-50/60 px-8 py-5 border-b border-sky-100">
            <div className="flex items-center gap-4">
              <div className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-[#0080ff] to-[#8b00ff] text-white shadow-md">
                <BarChart3 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-xl font-bold text-gray-900">{name}</h2>
                <p className="text-sm text-gray-500">
                  地区代码 <span className="font-mono font-semibold text-blue-600">{iso3}</span>
                  {' · '}
                  碳排放数据
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="grid h-9 w-9 place-items-center rounded-xl border border-gray-200 bg-white/70 text-gray-500 hover:bg-gray-100 hover:text-gray-800 transition-all cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-8 space-y-6">
            {/* Year filter + selected country summary */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <label className="text-sm font-semibold text-gray-700 whitespace-nowrap">
                  筛选年份
                </label>
                <select
                  value={selectedYear}
                  onChange={(e) =>
                    setSelectedYear(e.target.value === 'all' ? 'all' : parseInt(e.target.value))
                  }
                  className="appearance-none rounded-xl border border-gray-200 bg-white px-4 py-2.5 pr-10 text-sm font-medium text-gray-800 shadow-sm focus:border-blue-400 focus:ring-2 focus:ring-blue-200 outline-none transition-all cursor-pointer"
                >
                  <option value="all">全部年份</option>
                  {availableYears.map((y) => (
                    <option key={y} value={y}>
                      {y}年
                    </option>
                  ))}
                </select>
              </div>

              {selectedProdEntry && (
                <div className="flex items-center gap-6 text-sm">
                  <div className="text-right">
                    <p className="text-gray-500 text-xs">生产端碳排放</p>
                    <p className="font-semibold text-gray-900">
                      {formatNumber(selectedProdEntry.production_based_emissions_kgco2e)} kgCO₂e
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-gray-500 text-xs">消费端碳排放</p>
                    <p className="font-semibold text-gray-900">
                      {formatNumber(selectedProdEntry.consumption_based_emissions_kgco2e)} kgCO₂e
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Side-by-side tables */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Production-based emissions */}
              <div className="rounded-2xl border border-sky-100 bg-white shadow-sm overflow-hidden">
                <div className="bg-gradient-to-r from-blue-50 to-cyan-50/60 px-5 py-4 border-b border-sky-100">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-gray-800 text-sm">
                      生产端碳排放 (Top 10)
                    </h3>
                    <button
                      onClick={() => setProdSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                      className="flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-blue-600 transition-colors cursor-pointer"
                    >
                      <ArrowUpDown className={`w-3.5 h-3.5 transition-transform ${prodSortDir === 'asc' ? 'rotate-180' : ''}`} />
                      {prodSortDir === 'desc' ? '从高到低' : '从低到高'}
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-100">
                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 w-14">#</th>
                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">地区</th>
                        <th className="px-4 py-2.5 text-right text-xs font-semibold text-gray-500">排放量 (kgCO₂e)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {top10Production.map((row, i) => {
                        const isSelected = row.location_code === iso3;
                        return (
                          <tr
                            key={row.location_code}
                            className={`transition-colors ${
                              isSelected
                                ? 'bg-blue-50/80 ring-1 ring-inset ring-blue-200'
                                : 'hover:bg-gray-50'
                            }`}
                          >
                            <td className="px-4 py-2.5">
                              <span
                                className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold ${
                                  i < 3
                                    ? 'bg-gradient-to-br from-amber-400 to-orange-500 text-white'
                                    : 'bg-gray-100 text-gray-600'
                                }`}
                              >
                                {i + 1}
                              </span>
                            </td>
                            <td className="px-4 py-2.5">
                              <span className={`font-mono font-semibold ${isSelected ? 'text-blue-700' : 'text-gray-800'}`}>
                                {row.location_code}
                              </span>
                              {isSelected && (
                                <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-700">
                                  选中
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-gray-800">
                              {formatNumber(row.production_based_emissions_kgco2e)}
                            </td>
                          </tr>
                        );
                      })}
                      {top10Production.length === 0 && (
                        <tr>
                          <td colSpan={3} className="px-4 py-8 text-center text-gray-400 text-sm">
                            暂无数据
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Consumption-based emissions */}
              <div className="rounded-2xl border border-sky-100 bg-white shadow-sm overflow-hidden">
                <div className="bg-gradient-to-r from-indigo-50 to-purple-50/60 px-5 py-4 border-b border-sky-100">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-gray-800 text-sm">
                      消费端碳排放 (Top 10)
                    </h3>
                    <button
                      onClick={() => setConsSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                      className="flex items-center gap-1.5 text-xs font-medium text-gray-500 hover:text-indigo-600 transition-colors cursor-pointer"
                    >
                      <ArrowUpDown className={`w-3.5 h-3.5 transition-transform ${consSortDir === 'asc' ? 'rotate-180' : ''}`} />
                      {consSortDir === 'desc' ? '从高到低' : '从低到高'}
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-100">
                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500 w-14">#</th>
                        <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">地区</th>
                        <th className="px-4 py-2.5 text-right text-xs font-semibold text-gray-500">排放量 (kgCO₂e)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {top10Consumption.map((row, i) => {
                        const isSelected = row.location_code === iso3;
                        return (
                          <tr
                            key={row.location_code}
                            className={`transition-colors ${
                              isSelected
                                ? 'bg-indigo-50/80 ring-1 ring-inset ring-indigo-200'
                                : 'hover:bg-gray-50'
                            }`}
                          >
                            <td className="px-4 py-2.5">
                              <span
                                className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold ${
                                  i < 3
                                    ? 'bg-gradient-to-br from-amber-400 to-orange-500 text-white'
                                    : 'bg-gray-100 text-gray-600'
                                }`}
                              >
                                {i + 1}
                              </span>
                            </td>
                            <td className="px-4 py-2.5">
                              <span className={`font-mono font-semibold ${isSelected ? 'text-indigo-700' : 'text-gray-800'}`}>
                                {row.location_code}
                              </span>
                              {isSelected && (
                                <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-700">
                                  选中
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-gray-800">
                              {formatNumber(row.consumption_based_emissions_kgco2e)}
                            </td>
                          </tr>
                        );
                      })}
                      {top10Consumption.length === 0 && (
                        <tr>
                          <td colSpan={3} className="px-4 py-8 text-center text-gray-400 text-sm">
                            暂无数据
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Footnote */}
            <p className="text-xs text-gray-400 text-center">
              数据来源：表1 · 生产消费端碳排放 · {name} ({iso3})
              {selectedYear !== 'all' && ` · ${selectedYear}年`}
            </p>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
