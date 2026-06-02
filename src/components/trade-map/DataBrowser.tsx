'use client';

import { useState, useMemo } from 'react';
import { useAluminumData } from '@/components/providers/DataProvider';
import { ChevronDown, Search, Download, ArrowUpDown, Table, BarChart3, Share2, Factory, ShoppingCart, Truck, Globe } from 'lucide-react';

// ── Table definitions ──────────────────────────────────────────────

type SortDirection = 'asc' | 'desc';

interface ColumnDef<T> {
  field: string;
  label: string;
  width: string;
  format?: (v: any) => string;
  align?: 'left' | 'right';
}

interface TableDef<T extends Record<string, any>> {
  id: string;
  label: string;
  icon: React.ReactNode;
  description: string;
  data: T[];
  columns: ColumnDef<T>[];
  getRowKey: (row: T, index: number) => string;
}

function fmt(v: number | undefined | null, decimals = 2): string {
  const n = v ?? 0;
  if (Math.abs(n) >= 1e12) return `${(n / 1e12).toFixed(decimals)}T`;
  if (Math.abs(n) >= 1e9) return `${(n / 1e9).toFixed(decimals)}B`;
  if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(decimals)}M`;
  if (Math.abs(n) >= 1e3) return `${(n / 1e3).toFixed(decimals)}K`;
  return n.toFixed(decimals);
}

// ── Main component ──────────────────────────────────────────────────

export function DataBrowser() {
  const {
    loading, error,
    productionDataAll,
    tradeDataAll,
    prodStructureDataAll,
    consStructureDataAll,
    exportStructureDataAll,
    bilateralFlowsAll,
  } = useAluminumData();

  const [activeTab, setActiveTab] = useState('table1');
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [sortField, setSortField] = useState<string>('year');
  const [sortOrder, setSortOrder] = useState<SortDirection>('desc');
  const itemsPerPage = 15;

  // ── Table configs ──────────────────────────────────────────────────

  const tables: TableDef<any>[] = useMemo(() => [
    {
      id: 'table1',
      label: '表1：生产消费端碳排放',
      icon: <BarChart3 className="w-4 h-4" />,
      description: '各国生产端与消费端碳排放数据',
      data: productionDataAll,
      columns: [
        { field: 'year', label: '年份', width: 'w-20' },
        { field: 'location_code', label: '地区代码', width: 'w-28' },
        { field: 'production_based_emissions_kgco2e', label: '生产端碳排放 (kgCO₂e)', width: 'w-52', format: fmt, align: 'right' },
        { field: 'consumption_based_emissions_kgco2e', label: '消费端碳排放 (kgCO₂e)', width: 'w-52', format: fmt, align: 'right' },
        { field: 'cons_minus_prod_kgco2e', label: '消费−生产 (kgCO₂e)', width: 'w-48', format: fmt, align: 'right' },
      ],
      getRowKey: (r, i) => `${r.year}-${r.location_code}-${i}`,
    },
    {
      id: 'table2',
      label: '表2：贸易端碳排放',
      icon: <Share2 className="w-4 h-4" />,
      description: '各国贸易内含碳排放数据',
      data: tradeDataAll,
      columns: [
        { field: 'year', label: '年份', width: 'w-20' },
        { field: 'location_code', label: '地区代码', width: 'w-28' },
        { field: 'embodied_exports_kgco2e', label: '隐含出口排放 (kgCO₂e)', width: 'w-52', format: fmt, align: 'right' },
        { field: 'embodied_imports_kgco2e', label: '隐含进口排放 (kgCO₂e)', width: 'w-52', format: fmt, align: 'right' },
        { field: 'net_embodied_exports_kgco2e', label: '净隐含出口 (kgCO₂e)', width: 'w-48', format: fmt, align: 'right' },
      ],
      getRowKey: (r, i) => `${r.year}-${r.location_code}-${i}`,
    },
    {
      id: 'table3',
      label: '表3：生产结构',
      icon: <Factory className="w-4 h-4" />,
      description: '分产品生产量与碳排放数据',
      data: prodStructureDataAll,
      columns: [
        { field: 'year', label: '年份', width: 'w-20' },
        { field: 'location_code', label: '地区代码', width: 'w-28' },
        { field: 'product_id', label: '产品ID', width: 'w-36' },
        { field: 'production_based_emissions_kgco2e', label: '碳排放 (kgCO₂e)', width: 'w-48', format: fmt, align: 'right' },
      ],
      getRowKey: (r, i) => `${r.year}-${r.location_code}-${r.product_id}-${i}`,
    },
    {
      id: 'table4',
      label: '表4：消费结构',
      icon: <ShoppingCart className="w-4 h-4" />,
      description: '分产品消费量与碳排放数据',
      data: consStructureDataAll,
      columns: [
        { field: 'year', label: '年份', width: 'w-20' },
        { field: 'location_code', label: '地区代码', width: 'w-28' },
        { field: 'source_product_id', label: '来源产品ID', width: 'w-36' },
        { field: 'consumption_based_emissions_kgco2e', label: '碳排放 (kgCO₂e)', width: 'w-48', format: fmt, align: 'right' },
      ],
      getRowKey: (r, i) => `${r.year}-${r.location_code}-${r.source_product_id}-${i}`,
    },
    {
      id: 'table5',
      label: '表5：出口结构',
      icon: <Truck className="w-4 h-4" />,
      description: '分产品/部门出口量与碳排放数据',
      data: exportStructureDataAll,
      columns: [
        { field: 'year', label: '年份', width: 'w-20' },
        { field: 'location_code', label: '地区代码', width: 'w-28' },
        { field: 'product_id / sector', label: '产品/部门', width: 'w-44' },
        { field: 'export_qty_eq_t', label: '出口量 (吨)', width: 'w-36', format: fmt, align: 'right' },
        { field: 'embodied_exports_kgco2e', label: '隐含出口排放 (kgCO₂e)', width: 'w-48', format: fmt, align: 'right' },
      ],
      getRowKey: (r, i) => `${r.year}-${r.location_code}-${r['product_id / sector']}-${i}`,
    },
    {
      id: 'table6',
      label: '表6：双边出口',
      icon: <Globe className="w-4 h-4" />,
      description: '双边出口贸易流数据',
      data: bilateralFlowsAll,
      columns: [
        { field: 'year', label: '年份', width: 'w-20' },
        { field: 'exporter_location_code', label: '出口方', width: 'w-28' },
        { field: 'importer_location_code', label: '进口方', width: 'w-28' },
        { field: 'product_id / sector', label: '产品/部门', width: 'w-44' },
        { field: 'export_qty_eq_t', label: '出口量 (吨)', width: 'w-36', format: fmt, align: 'right' },
        { field: 'embodied_exports_kgco2e', label: '隐含出口排放 (kgCO₂e)', width: 'w-48', format: fmt, align: 'right' },
      ],
      getRowKey: (r, i) => `${r.year}-${r.exporter_location_code}-${r.importer_location_code}-${i}`,
    },
  ], [productionDataAll, tradeDataAll, prodStructureDataAll, consStructureDataAll, exportStructureDataAll, bilateralFlowsAll]);

  const activeTable = tables.find(t => t.id === activeTab) || tables[0];

  // ── Search & Sort & Paginate ──────────────────────────────────────

  const filteredData = useMemo(() => {
    let list = [...activeTable.data];
    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      list = list.filter(row =>
        Object.values(row).some(v =>
          String(v).toLowerCase().includes(term)
        )
      );
    }
    list.sort((a, b) => {
      const aVal = a[sortField];
      const bVal = b[sortField];
      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return sortOrder === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      return sortOrder === 'asc'
        ? (aVal as number) - (bVal as number)
        : (bVal as number) - (aVal as number);
    });
    return list;
  }, [activeTable, searchTerm, sortField, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(filteredData.length / itemsPerPage));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedData = useMemo(() => {
    const start = (safePage - 1) * itemsPerPage;
    return filteredData.slice(start, start + itemsPerPage);
  }, [filteredData, safePage]);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortOrder(o => o === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('desc');
    }
  };

  const handleExportCSV = () => {
    if (filteredData.length === 0) return;
    const headers = activeTable.columns.map(c => c.label);
    const csvContent = [
      headers.join(','),
      ...filteredData.map(row =>
        activeTable.columns.map(c => row[c.field]).join(',')
      ),
    ].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${activeTable.id}_data_${Date.now()}.csv`;
    link.click();
  };

  // ── Loading / Error ────────────────────────────────────────────────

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
      <div className="bg-white rounded-2xl border border-sky-100 shadow-sm overflow-hidden">
        {/* ── Tab Buttons ── */}
        <div className="bg-gradient-to-r from-blue-50 to-cyan-50 border-b border-sky-100">
          <div className="flex items-center justify-between px-6 pt-4 pb-2">
            <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
              <Table className="w-5 h-5 text-blue-600" />
              数据查询
            </h2>
            <button
              onClick={handleExportCSV}
              disabled={filteredData.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 bg-green-500 text-white rounded-lg hover:bg-green-600 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors text-sm font-medium"
            >
              <Download className="w-4 h-4" />
              导出CSV
            </button>
          </div>
          <div className="flex flex-wrap gap-1 px-6 pb-3 overflow-x-auto">
            {tables.map(t => (
              <button
                key={t.id}
                onClick={() => { setActiveTab(t.id); setCurrentPage(1); setSearchTerm(''); }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap ${
                  activeTab === t.id
                    ? 'bg-white text-blue-700 shadow-sm border border-blue-200'
                    : 'text-gray-600 hover:text-gray-900 hover:bg-white/60 border border-transparent'
                }`}
              >
                {t.icon}
                <span className="hidden sm:inline">{t.label}</span>
                <span className="sm:hidden">{t.id.replace('table', '表')}</span>
                <span className="ml-1 text-xs text-gray-400 font-normal">{t.data.length}</span>
              </button>
            ))}
          </div>
        </div>

        {/* ── Filters ── */}
        <div className="px-6 py-4 bg-gray-50 border-b border-gray-200">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-700 uppercase tracking-wider mb-2">
                搜索所有字段
              </label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={e => { setSearchTerm(e.target.value); setCurrentPage(1); }}
                  placeholder="输入关键词过滤..."
                  className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-gray-300 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-200 outline-none transition-all"
                />
              </div>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-3 text-sm text-gray-600">
            <span>当前：<strong className="text-gray-900">{activeTable.label}</strong></span>
            <span className="text-gray-300">|</span>
            <span>{activeTable.description}</span>
            <span className="text-gray-300">|</span>
            <span>共 <strong className="text-gray-900">{filteredData.length}</strong> 条记录</span>
          </div>
        </div>

        {/* ── Table ── */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gradient-to-r from-gray-50 to-blue-50 border-b border-gray-200">
              <tr>
                {activeTable.columns.map(col => (
                  <th
                    key={col.field}
                    className={`${col.width} px-4 py-3 text-${col.align === 'right' ? 'right' : 'left'} text-xs font-bold text-gray-700 uppercase tracking-wider cursor-pointer hover:bg-blue-100 transition-colors group`}
                    onClick={() => handleSort(col.field)}
                  >
                    <div className={`flex items-center gap-2 ${col.align === 'right' ? 'justify-end' : ''}`}>
                      {col.label}
                      <ArrowUpDown className={`w-3.5 h-3.5 shrink-0 ${sortField === col.field ? 'text-blue-600' : 'text-gray-400 group-hover:text-gray-600'} ${sortField === col.field && sortOrder === 'asc' ? 'rotate-180' : ''} transition-transform`} />
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {paginatedData.length > 0 ? paginatedData.map((row, index) => (
                <tr key={activeTable.getRowKey(row, index)} className="hover:bg-blue-50 transition-colors">
                  {activeTable.columns.map(col => (
                    <td
                      key={col.field}
                      className={`px-4 py-3 ${col.align === 'right' ? 'text-right font-mono' : ''} text-gray-800`}
                    >
                      {col.format ? col.format(row[col.field]) : String(row[col.field] ?? '')}
                    </td>
                  ))}
                </tr>
              )) : (
                <tr>
                  <td colSpan={activeTable.columns.length} className="px-4 py-12 text-center text-gray-500">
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

        {/* ── Pagination ── */}
        {totalPages > 1 && (
          <div className="px-6 py-4 border-t border-gray-200 bg-gray-50 flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm text-gray-600">
              显示第 {(safePage - 1) * itemsPerPage + 1}-{Math.min(safePage * itemsPerPage, filteredData.length)} 条，共 {filteredData.length} 条
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={safePage === 1}
                className="px-3 py-1.5 rounded-lg border border-gray-300 text-sm hover:bg-gray-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                上一页
              </button>
              {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                let pageNum: number;
                if (totalPages <= 5) {
                  pageNum = i + 1;
                } else if (safePage <= 3) {
                  pageNum = i + 1;
                } else if (safePage >= totalPages - 2) {
                  pageNum = totalPages - 4 + i;
                } else {
                  pageNum = safePage - 2 + i;
                }
                return (
                  <button
                    key={pageNum}
                    onClick={() => setCurrentPage(pageNum)}
                    className={`px-3 py-1.5 rounded-lg text-sm transition-colors ${
                      safePage === pageNum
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
                disabled={safePage === totalPages}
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
