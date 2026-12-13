'use client';

import { useState, useMemo } from 'react';
import { useAluminumData } from '@/components/providers/DataProvider';
import { ChevronDown, Search, Filter, Download, ArrowUpDown } from 'lucide-react';

type SortField = 'year' | 'location_code' | 'production_based_emissions_kgco2e' | 'consumption_based_emissions_kgco2e' | 'cons_minus_prod_kgco2e';
type SortOrder = 'asc' | 'desc';

export function Table1DataTable() {
  const { data, loading, error, availableYears, productionDataAll } = useAluminumData();
  const [selectedYear, setSelectedYear] = useState<number | 'all'>('all');
  const [selectedLocation, setSelectedLocation] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortField, setSortField] = useState<SortField>('year');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  const uniqueLocations = useMemo(() => {
    if (!data) return [];
    const locations = new Set<string>();
    data.table1_prod_cons_year.forEach(item => locations.add(item.location_code));
    return Array.from(locations).sort();
  }, [data]);

  const filteredAndSortedData = useMemo(() => {
    if (!productionDataAll) return [];

    let filtered = [...productionDataAll];

    if (selectedYear !== 'all') {
      filtered = filtered.filter(item => item.year === selectedYear);
    }

    if (selectedLocation !== 'all') {
      filtered = filtered.filter(item => 
        item.location_code.toLowerCase().includes(selectedLocation.toLowerCase())
      );
    }

    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      filtered = filtered.filter(item =>
        item.location_code.toLowerCase().includes(term) ||
        item.year.toString().includes(term)
      );
    }

    filtered.sort((a, b) => {
      let aVal: number | string = a[sortField];
      let bVal: number | string = b[sortField];

      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return sortOrder === 'asc' 
          ? aVal.localeCompare(bVal)
          : bVal.localeCompare(aVal);
      }

      return sortOrder === 'asc' 
        ? (aVal as number) - (bVal as number)
        : (bVal as number) - (aVal as number);
    });

    return filtered;
  }, [productionDataAll, selectedYear, selectedLocation, searchTerm, sortField, sortOrder]);

  const totalPages = Math.ceil(filteredAndSortedData.length / itemsPerPage);
  const paginatedData = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredAndSortedData.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredAndSortedData, currentPage]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('desc');
    }
  };

  const handleExportCSV = () => {
    if (filteredAndSortedData.length === 0) return;

    const headers = ['年份', '地区代码', '生产端碳排放', '消费端碳排放'];
    const csvContent = [
      headers.join(','),
      ...filteredAndSortedData.map(row => [
        row.year,
        row.location_code,
        row.production_based_emissions_kgco2e,
        row.consumption_based_emissions_kgco2e
      ].join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `table1_production_consumption_${selectedYear}_${Date.now()}.csv`;
    link.click();
  };

  const formatNumber = (num: number) => {
    if (Math.abs(num) >= 1e9) return `${(num / 1e9).toFixed(2)}B`;
    if (Math.abs(num) >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
    if (Math.abs(num) >= 1e3) return `${(num / 1e3).toFixed(2)}K`;
    return num.toFixed(2);
  };

  if (loading) {
    return (
      <div className="w-full bg-white rounded-2xl border border-sky-100 p-8">
        <div className="flex items-center justify-center h-64">
          <div className="text-center">
            <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
            <p className="text-gray-600 font-medium">加载数据中...</p>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="w-full bg-white rounded-2xl border border-red-200 p-8">
        <div className="text-center text-red-600">
          <p className="font-semibold text-lg mb-2">数据加载失败</p>
          <p className="text-sm">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full space-y-4">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-sky-100 shadow-sm overflow-hidden">
        <div className="bg-gradient-to-r from-blue-50 to-cyan-50 px-6 py-4 border-b border-sky-100">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                <Filter className="w-5 h-5 text-blue-600" />
                表1：生产消费端碳排放数据查询
              </h2>
              <p className="text-sm text-gray-600 mt-1">
                共 {filteredAndSortedData.length} 条记录 · 原始数据 {productionDataAll?.length || 0} 条
              </p>
            </div>
            <button
              onClick={handleExportCSV}
              disabled={filteredAndSortedData.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 bg-green-500 text-white rounded-lg hover:bg-green-600 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors text-sm font-medium"
            >
              <Download className="w-4 h-4" />
              导出CSV
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="px-6 py-4 bg-gray-50 border-b border-gray-200">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Year Filter */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2">
                年份筛选
              </label>
              <div className="relative">
                <select
                  value={selectedYear}
                  onChange={(e) => {
                    setSelectedYear(e.target.value === 'all' ? 'all' : parseInt(e.target.value));
                    setCurrentPage(1);
                  }}
                  className="w-full appearance-none rounded-lg border border-gray-300 bg-white px-4 py-2.5 pr-10 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none transition-all"
                >
                  <option value="all">全部年份 ({availableYears.length} 年)</option>
                  {availableYears.map(year => (
                    <option key={year} value={year}>{year}年</option>
                  ))}
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              </div>
            </div>

            {/* Location Filter */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2">
                地区筛选
              </label>
              <div className="relative">
                <select
                  value={selectedLocation}
                  onChange={(e) => {
                    setSelectedLocation(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full appearance-none rounded-lg border border-gray-300 bg-white px-4 py-2.5 pr-10 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none transition-all"
                >
                  <option value="all">全部地区 ({uniqueLocations.length} 个)</option>
                  {uniqueLocations.slice(0, 100).map(location => (
                    <option key={location} value={location}>{location}</option>
                  ))}
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              </div>
            </div>

            {/* Search */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2">
                搜索
              </label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="搜索地区代码或年份..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-gray-300 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none transition-all"
                />
              </div>
            </div>
          </div>

          {/* Active Filters */}
          {(selectedYear !== 'all' || selectedLocation !== 'all' || searchTerm) && (
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="text-xs text-gray-600 font-medium">已选条件：</span>
              {selectedYear !== 'all' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-100 text-blue-800 rounded-full text-xs font-medium">
                  {selectedYear}年
                  <button onClick={() => { setSelectedYear('all'); setCurrentPage(1); }} className="hover:text-blue-900">×</button>
                </span>
              )}
              {selectedLocation !== 'all' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-green-100 text-green-800 rounded-full text-xs font-medium">
                  {selectedLocation}
                  <button onClick={() => { setSelectedLocation('all'); setCurrentPage(1); }} className="hover:text-green-900">×</button>
                </span>
              )}
              {searchTerm && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-purple-100 text-purple-800 rounded-full text-xs font-medium">
                  "{searchTerm}"
                  <button onClick={() => { setSearchTerm(''); setCurrentPage(1); }} className="hover:text-purple-900">×</button>
                </span>
              )}
              <button
                onClick={() => {
                  setSelectedYear('all');
                  setSelectedLocation('all');
                  setSearchTerm('');
                  setCurrentPage(1);
                }}
                className="text-xs text-red-600 hover:text-red-800 font-medium underline"
              >
                清除所有
              </button>
            </div>
          )}
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gradient-to-r from-gray-50 to-blue-50 border-b border-gray-200">
              <tr>
                {[
                  { field: 'year' as SortField, label: '年份', width: 'w-24' },
                  { field: 'location_code' as SortField, label: '地区代码', width: 'w-32' },
                  { field: 'production_based_emissions_kgco2e' as SortField, label: '生产端碳排放', width: 'w-48' },
                  { field: 'consumption_based_emissions_kgco2e' as SortField, label: '消费端碳排放', width: 'w-48' },
                ].map(({ field, label, width }) => (
                  <th
                    key={field}
                    className={`${width} px-4 py-3 text-left text-xs font-bold text-gray-700 uppercase tracking-wider cursor-pointer hover:bg-blue-100 transition-colors group`}
                    onClick={() => handleSort(field)}
                  >
                    <div className="flex items-center gap-2">
                      {label}
                      <ArrowUpDown className={`w-3.5 h-3.5 ${sortField === field ? 'text-blue-600' : 'text-gray-400 group-hover:text-gray-600'} ${sortField === field && sortOrder === 'asc' ? 'rotate-180' : ''} transition-transform`} />
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {paginatedData.length > 0 ? paginatedData.map((row, index) => (
                <tr key={`${row.year}-${row.location_code}-${index}`} className="hover:bg-blue-50 transition-colors">
                  <td className="px-4 py-3 font-medium text-gray-900">{row.year}</td>
                  <td className="px-4 py-3">
                    <span className="font-mono font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded">{row.location_code}</span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-gray-800">
                    {formatNumber(row.production_based_emissions_kgco2e)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-gray-800">
                    {formatNumber(row.consumption_based_emissions_kgco2e)}
                  </td>
                </tr>
              )) : (
                <tr>
                  <td colSpan={4} className="px-4 py-12 text-center text-gray-500">
                    <div className="flex flex-col items-center">
                      <Search className="w-12 h-12 text-gray-300 mb-3" />
                      <p className="font-medium text-lg">未找到匹配的数据</p>
                      <p className="text-sm mt-1">请尝试调整筛选条件</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="px-6 py-4 border-t border-gray-200 bg-gray-50 flex items-center justify-between">
            <div className="text-sm text-gray-600">
              显示第 {(currentPage - 1) * itemsPerPage + 1}-{Math.min(currentPage * itemsPerPage, filteredAndSortedData.length)} 条，共 {filteredAndSortedData.length} 条
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="px-3 py-1.5 rounded-lg border border-gray-300 text-sm hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                上一页
              </button>
              {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                let pageNum: number;
                if (totalPages <= 5) {
                  pageNum = i + 1;
                } else if (currentPage <= 3) {
                  pageNum = i + 1;
                } else if (currentPage >= totalPages - 2) {
                  pageNum = totalPages - 4 + i;
                } else {
                  pageNum = currentPage - 2 + i;
                }
                return (
                  <button
                    key={pageNum}
                    onClick={() => setCurrentPage(pageNum)}
                    className={`px-3 py-1.5 rounded-lg text-sm transition-colors ${
                      currentPage === pageNum
                        ? 'bg-blue-600 text-white'
                        : 'border border-gray-300 hover:bg-gray-100'
                    }`}
                  >
                    {pageNum}
                  </button>
                );
              })}
              <button
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="px-3 py-1.5 rounded-lg border border-gray-300 text-sm hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                下一页
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
