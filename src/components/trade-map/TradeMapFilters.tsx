'use client';

import { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Search, X, ArrowRightLeft, TrendingUp, TrendingDown, Calendar, Package, BarChart3, Share2, Factory, ShoppingCart, Truck } from 'lucide-react';
import { ISO3_TO_LABEL } from './TradeMap';

const ENGLISH_TO_CHINESE: Record<string, string> = {
  AL_BAUXITE: '铝土矿',
  AL_ALUMINA: '氧化铝',
  AL_PRIMARY: '原铝',
  AL_SECONDARY: '再生铝',
  AL_SCRAP_NEW: '新废铝',
  AL_SCRAP_OLD: '旧废铝',
  AL_SEMI_CAST: '铝铸件',
  AL_SEMI_EXTRUDED: '铝挤压材',
  AL_SEMI_SHEET: '铝板片带材',
  AL_SEMI_FOIL: '铝箔',
  AL_SEMI_FORGING: '铝锻件',
  AL_SEMI_WIRE: '铝线材',
  AL_SEMI_CONDUCTOR: '铝导体',
  AL_SEMI_POWDER: '铝粉',
  'Machinery Equipment': '机械设备',
  'Electrical Engineering': '电气设备',
  Transportation: '交通运输',
  'Building Construction': '建筑业',
  'Consumer Durables': '耐用消费品',
  'Containers Packaging': '容器包装',
  Others: '其他',
};

const TRADE_DIRECTIONS = [
  { value: 'export', label: '出口', icon: TrendingUp },
  { value: 'import', label: '进口', icon: TrendingDown },
  { value: 'both', label: '同时显示', icon: ArrowRightLeft },
] as const;

type TradeDirection = typeof TRADE_DIRECTIONS[number]['value'];

type TableKey = 'table1' | 'table2' | 'table3' | 'table4' | 'table5' | 'table6';

const TABLE_OPTIONS = [
  { value: "table1", label: "生产消费端碳排放", icon: BarChart3 },
  { value: "table2", label: "贸易端碳排放", icon: Share2 },
  { value: "table3", label: "生产结构", icon: Factory },
  { value: "table4", label: "消费结构", icon: ShoppingCart },
  { value: "table5", label: "出口结构", icon: TrendingUp },
  { value: "table6", label: "双边出口碳排放", icon: Truck },
] as const;

interface CountryOption {
  code: string;
  name: string;
}

function getCountriesList(): CountryOption[] {
  return Object.entries(ISO3_TO_LABEL)
    .filter(([code]) => code.length === 3 && !code.includes(' '))
    .map(([code, name]) => ({ code, name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

interface TradeMapFiltersProps {
  selectedExporter: string | null;
  setSelectedExporter: (value: string | null) => void;
  selectedImporter: string | null;
  setSelectedImporter: (value: string | null) => void;
  tradeDirection: TradeDirection;
  setTradeDirection: (direction: TradeDirection) => void;
  selectedCommodity: string;
  setSelectedCommodity: (value: string) => void;
  selectedYear: number;
  setSelectedYear: (year: number) => void;
  commodityOptions: Array<{ value: string; label: string; category?: string }>;
  selectedDataField: 'emissions' | 'quantity';
  setSelectedDataField: (field: 'emissions' | 'quantity') => void;
  selectedEmissionsUnit: 'ton' | 'kg';
  setSelectedEmissionsUnit: (unit: 'ton' | 'kg') => void;
  countryTable: TableKey;
  setCountryTable: (table: TableKey) => void;
}

export default function TradeMapFilters({
  selectedExporter,
  setSelectedExporter,
  selectedImporter,
  setSelectedImporter,
  tradeDirection,
  setTradeDirection,
  selectedCommodity,
  setSelectedCommodity,
  selectedYear,
  setSelectedYear,
  commodityOptions,
  selectedDataField,
  setSelectedDataField,
  selectedEmissionsUnit,
  setSelectedEmissionsUnit,
  countryTable,
  setCountryTable,
}: TradeMapFiltersProps) {
  const [exporterOpen, setExporterOpen] = useState(false);
  const [importerOpen, setImporterOpen] = useState(false);
  const [commodityOpen, setCommodityOpen] = useState(false);
  const [exporterSearch, setExporterSearch] = useState('');
  const [importerSearch, setImporterSearch] = useState('');
  const [commoditySearch, setCommoditySearch] = useState('');

  const exporterRef = useRef<HTMLDivElement>(null);
  const importerRef = useRef<HTMLDivElement>(null);
  const commodityRef = useRef<HTMLDivElement>(null);

  const countriesList = useMemo(() => getCountriesList(), []);

  const filteredExporters = useMemo(() =>
    exporterSearch
      ? countriesList.filter(c =>
          c.name.includes(exporterSearch) ||
          c.code.toLowerCase().includes(exporterSearch.toLowerCase())
        )
      : countriesList.slice(0, 50),
    [countriesList, exporterSearch]
  );

  const filteredImporters = useMemo(() =>
    importerSearch
      ? countriesList.filter(c =>
          c.name.includes(importerSearch) ||
          c.code.toLowerCase().includes(importerSearch.toLowerCase())
        )
      : countriesList.slice(0, 50),
    [countriesList, importerSearch]
  );

  const filteredCommodities = useMemo(() =>
    commoditySearch
      ? commodityOptions.filter(c =>
          c.label.includes(commoditySearch) ||
          c.value.toLowerCase().includes(commoditySearch.toLowerCase())
        )
      : commodityOptions,
    [commodityOptions, commoditySearch]
  );

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (exporterRef.current && !exporterRef.current.contains(event.target as Node)) {
        setExporterOpen(false);
      }
      if (importerRef.current && !importerRef.current.contains(event.target as Node)) {
        setImporterOpen(false);
      }
      if (commodityRef.current && !commodityRef.current.contains(event.target as Node)) {
        setCommodityOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);



  return (
    <div className="flex items-center gap-3 px-4 py-2.5 border-b border-sky-100/90 bg-[linear-gradient(180deg,rgba(255,255,255,0.98),rgba(247,251,255,0.94))]">

      {/* 表选择器 */}
      <div className="relative">
        <select
          value={countryTable}
          onChange={e => setCountryTable(e.target.value as TableKey)}
          className="appearance-none rounded-xl border border-sky-200 bg-white pl-9 pr-8 py-2 text-sm font-semibold text-gray-800 shadow-sm hover:border-sky-300 hover:bg-sky-50/30 transition-all cursor-pointer focus:outline-none focus:border-[#0080ff] focus:ring-2 focus:ring-[#0080ff]/20"
        >
          {TABLE_OPTIONS.map(opt => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
        {(() => {
          const CurrentIcon = TABLE_OPTIONS.find(t => t.value === countryTable)?.icon || BarChart3;
          return <CurrentIcon className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0080ff]" />;
        })()}
        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
      </div>

      {countryTable === 'table6' && (
      <>
      {/* 出口国选择器 */}
      <div ref={exporterRef} className="relative">
        <button
          onClick={() => {
            setExporterOpen(!exporterOpen);
            setImporterOpen(false);
            setCommodityOpen(false);
          }}
          className="flex items-center gap-2 rounded-xl border border-pink-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 shadow-sm hover:border-pink-300 hover:bg-pink-50/30 transition-all min-w-[180px]"
        >
          <TrendingUp className="h-4 w-4 text-pink-500" />
          <span className="truncate">
            {selectedExporter ? `${ISO3_TO_LABEL[selectedExporter]} (${selectedExporter})` : '选择出口国'}
          </span>
          <ChevronDown className={`h-4 w-4 text-gray-400 transition-transform ${exporterOpen ? 'rotate-180' : ''}`} />
        </button>

        {exporterOpen && (
          <div className="absolute top-full left-0 mt-2 z-50 w-[320px] rounded-2xl border border-pink-200 bg-white shadow-2xl overflow-hidden">
            <div className="p-3 border-b border-pink-100">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  type="text"
                  placeholder="搜索国家名称或代码..."
                  value={exporterSearch}
                  onChange={(e) => setExporterSearch(e.target.value)}
                  className="w-full pl-10 pr-8 py-2 rounded-lg border border-pink-200 text-sm focus:outline-none focus:border-pink-400 focus:ring-2 focus:ring-pink-100"
                />
                {exporterSearch && (
                  <button
                    onClick={() => setExporterSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 hover:bg-gray-100 rounded"
                  >
                    <X className="h-3.5 w-3.5 text-gray-400" />
                  </button>
                )}
              </div>
            </div>
            <div className="max-h-[320px] overflow-y-auto p-2">
              <button
                onClick={() => {
                  setSelectedExporter(null);
                  setExporterOpen(false);
                  setExporterSearch('');
                }}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                  !selectedExporter ? 'bg-pink-50 text-pink-700 font-semibold' : 'hover:bg-gray-50'
                }`}
              >
                全部国家
              </button>
              {filteredExporters.map(country => (
                <button
                  key={country.code}
                  onClick={() => {
                    setSelectedExporter(country.code);
                    setExporterOpen(false);
                    setExporterSearch('');
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                    selectedExporter === country.code ? 'bg-pink-50 text-pink-700 font-semibold' : 'hover:bg-gray-50'
                  }`}
                >
                  <span className="font-medium">{country.name}</span>
                  <span className="ml-2 text-xs text-gray-400 font-mono">{country.code}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 进口国选择器 */}
      <div ref={importerRef} className="relative">
        <button
          onClick={() => {
            setImporterOpen(!importerOpen);
            setExporterOpen(false);
            setCommodityOpen(false);
          }}
          className="flex items-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 shadow-sm hover:border-blue-300 hover:bg-blue-50/30 transition-all min-w-[180px]"
        >
          <TrendingDown className="h-4 w-4 text-blue-500" />
          <span className="truncate">
            {selectedImporter ? `${ISO3_TO_LABEL[selectedImporter]} (${selectedImporter})` : '选择进口国'}
          </span>
          <ChevronDown className={`h-4 w-4 text-gray-400 transition-transform ${importerOpen ? 'rotate-180' : ''}`} />
        </button>

        {importerOpen && (
          <div className="absolute top-full left-0 mt-2 z-50 w-[320px] rounded-2xl border border-blue-200 bg-white shadow-2xl overflow-hidden">
            <div className="p-3 border-b border-blue-100">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  type="text"
                  placeholder="搜索国家名称或代码..."
                  value={importerSearch}
                  onChange={(e) => setImporterSearch(e.target.value)}
                  className="w-full pl-10 pr-8 py-2 rounded-lg border border-blue-200 text-sm focus:outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                />
                {importerSearch && (
                  <button
                    onClick={() => setImporterSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 hover:bg-gray-100 rounded"
                  >
                    <X className="h-3.5 w-3.5 text-gray-400" />
                  </button>
                )}
              </div>
            </div>
            <div className="max-h-[320px] overflow-y-auto p-2">
              <button
                onClick={() => {
                  setSelectedImporter(null);
                  setImporterOpen(false);
                  setImporterSearch('');
                }}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                  !selectedImporter ? 'bg-blue-50 text-blue-700 font-semibold' : 'hover:bg-gray-50'
                }`}
              >
                全部国家
              </button>
              {filteredImporters.map(country => (
                <button
                  key={country.code}
                  onClick={() => {
                  setSelectedImporter(country.code);
                  setImporterOpen(false);
                  setImporterSearch('');
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                    selectedImporter === country.code ? 'bg-blue-50 text-blue-700 font-semibold' : 'hover:bg-gray-50'
                  }`}
                >
                  <span className="font-medium">{country.name}</span>
                  <span className="ml-2 text-xs text-gray-400 font-mono">{country.code}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 贸易方向切换 */}
      <div className="flex items-center gap-1 rounded-xl bg-gray-100 p-1">
        {TRADE_DIRECTIONS.map(dir => {
          const Icon = dir.icon;
          return (
            <button
              key={dir.value}
              onClick={() => {
                setTradeDirection(dir.value);
              }}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-all ${
                tradeDirection === dir.value
                  ? 'bg-white text-[#0080ff] shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{dir.label}</span>
            </button>
          );
        })}
      </div>
      </>
      )}

      {/* 产品/部门选择器 */}
      <div ref={commodityRef} className="relative">
        <button
          onClick={() => {
            setCommodityOpen(!commodityOpen);
            setExporterOpen(false);
            setImporterOpen(false);
          }}
          className="flex items-center gap-2 rounded-xl border border-purple-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 shadow-sm hover:border-purple-300 hover:bg-purple-50/30 transition-all"
        >
          <Package className="h-4 w-4 text-purple-500" />
          <span className="truncate">
            {selectedCommodity === 'all' ? '全部产品/部门' : commodityOptions.find(c => c.value === selectedCommodity)?.label || selectedCommodity}
          </span>
          <ChevronDown className={`h-4 w-4 text-gray-400 transition-transform ${commodityOpen ? 'rotate-180' : ''}`} />
        </button>

        {commodityOpen && (
          <div className="absolute top-full right-0 mt-2 z-50 w-[360px] rounded-2xl border border-purple-200 bg-white shadow-2xl overflow-hidden">
            <div className="p-3 border-b border-purple-100">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  type="text"
                  placeholder="搜索产品或部门..."
                  value={commoditySearch}
                  onChange={(e) => setCommoditySearch(e.target.value)}
                  className="w-full pl-10 pr-8 py-2 rounded-lg border border-purple-200 text-sm focus:outline-none focus:border-purple-400 focus:ring-2 focus:ring-purple-100"
                />
                {commoditySearch && (
                  <button
                    onClick={() => setCommoditySearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 hover:bg-gray-100 rounded"
                  >
                    <X className="h-3.5 w-3.5 text-gray-400" />
                  </button>
                )}
              </div>
            </div>
            <div className="max-h-[360px] overflow-y-auto p-2">
              <button
                onClick={() => {
                  setSelectedCommodity('all');
                  setCommodityOpen(false);
                  setCommoditySearch('');
                }}
                className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors ${
                  selectedCommodity === 'all' ? 'bg-purple-50 text-purple-700' : 'hover:bg-gray-50 text-gray-700'
                }`}
              >
                全部产品/部门
              </button>

              {filteredCommodities.filter(c => c.value !== 'all').map(commodity => (
                <button
                  key={commodity.value}
                  onClick={() => {
                  setSelectedCommodity(commodity.value);
                  setCommodityOpen(false);
                  setCommoditySearch('');
                  }}
                  className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                    selectedCommodity === commodity.value ? 'bg-purple-50 text-purple-700 font-semibold' : 'hover:bg-gray-50 text-gray-700'
                  }`}
                >
                  {commodity.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 数据字段选择器 - 仅表5和表6有此数据 */}
      {(countryTable === 'table5' || countryTable === 'table6') && (
      <div className="flex items-center gap-1 rounded-xl bg-gray-100 p-1">
        <button
          onClick={() => setSelectedDataField('emissions')}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-all ${
            selectedDataField === 'emissions'
              ? 'bg-white text-[#0080ff] shadow-sm'
              : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          <BarChart3 className="h-4 w-4" />
          <span>碳排放</span>
        </button>
        <button
          onClick={() => setSelectedDataField('quantity')}
          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition-all ${
            selectedDataField === 'quantity'
              ? 'bg-white text-[#0080ff] shadow-sm'
              : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          <Package className="h-4 w-4" />
          <span>出口量</span>
        </button>
      </div>
      )}

      {countryTable === 'table5' && selectedDataField === 'emissions' && (
      <div className="flex items-center gap-1 rounded-xl bg-gray-100 p-1">
        <button
          onClick={() => setSelectedEmissionsUnit('ton')}
          className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-all ${
            selectedEmissionsUnit === 'ton'
              ? 'bg-white text-[#0080ff] shadow-sm'
              : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          吨
        </button>
        <button
          onClick={() => setSelectedEmissionsUnit('kg')}
          className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-all ${
            selectedEmissionsUnit === 'kg'
              ? 'bg-white text-[#0080ff] shadow-sm'
              : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          千克
        </button>
      </div>
      )}

      {/* 年份选择器 */}
      <div className="relative min-w-[120px]">
          <select
            value={selectedYear}
            onChange={(e) => {
              setSelectedYear(Number(e.target.value));
            }}
            className="appearance-none w-full rounded-xl border border-emerald-200 bg-white px-4 py-2 pr-8 text-sm font-medium text-gray-700 shadow-sm hover:border-emerald-300 hover:bg-emerald-50/30 transition-all cursor-pointer focus:outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100"
          >
            {Array.from({ length: 20 }, (_, i) => 2005 + i).map(year => (
              <option key={year} value={year}>{year}年</option>
            ))}
          </select>
          <Calendar className="absolute right-2 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-500 pointer-events-none" />
        </div>
    </div>
  );
}
