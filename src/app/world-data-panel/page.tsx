'use client';

import { useState, useEffect, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { Table, Globe2 } from 'lucide-react';
import { motion } from 'framer-motion';
import DataTableSelector, { 
  DataSelection, 
  DATA_TABLES,
  DataTableId 
} from '@/components/globe/DataTableSelector';
import DataFilter from '@/components/globe/DataFilter';
import DataTable from '@/components/globe/DataTable';

const WorldMap = dynamic(() => import('@/components/globe/WorldMapD3'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-slate-900">
      <div className="text-center">
        <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-sky-400/20 border-t-sky-400" />
        <p className="text-sm font-medium text-sky-400/60">加载世界地图...</p>
      </div>
    </div>
  ),
});

// 表名到JSON文件名的映射
const TABLE_FILE_MAP: Record<DataTableId, string> = {
  table1: 'table1_prod_cons_year',
  table2: 'table2_trade_year',
  table3: 'table3_prod_structure_year',
  table4: 'table4_cons_structure_year',
  table5: 'table5_export_structure_year',
  table6: 'table6_bilateral_export_year',
};

// 获取表格列配置
const getTableColumns = (selection: DataSelection) => {
  const table = DATA_TABLES.find(t => t.id === selection.tableId)!;
  const field = table.fields.find(f => f.id === selection.fieldId)!;
  
  // 基础列
  const baseColumns: { key: string; label: string; format?: 'number' | 'text' }[] = [
    { key: 'year', label: '年份' },
  ];

  // 根据表添加地区列
  if (selection.tableId === 'table6') {
    baseColumns.push(
      { key: 'exporter_location_code', label: '出口国' },
      { key: 'importer_location_code', label: '进口国' }
    );
  } else if (selection.tableId === 'table3' || selection.tableId === 'table4' || selection.tableId === 'table5') {
    baseColumns.push(
      { key: 'location_code', label: '地区' },
      { key: 'product_id', label: '产品' }
    );
  } else {
    baseColumns.push({ key: 'location_code', label: '地区' });
  }

  // 添加选中的数据列
  baseColumns.push({
    key: field.field,
    label: field.label,
    format: 'number'
  });

  // 如果是表1且选择"全部显示"，添加所有列
  if (selection.tableId === 'table1' && selection.fieldId === 'all') {
    return [
      { key: 'year', label: '年份' },
      { key: 'location_code', label: '地区' },
      { key: 'production_based_emissions_kgco2e', label: '生产端碳排放', format: 'number' },
      { key: 'consumption_based_emissions_kgco2e', label: '消费端碳排放', format: 'number' },
      { key: 'cons_minus_prod_kgco2e', label: '消费-生产差值', format: 'number' },
    ];
  }

  return baseColumns;
};

export default function WorldDataPanelPage() {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'table'>('dashboard');
  const [selection, setSelection] = useState<DataSelection>({
    tableId: 'table1',
    fieldId: 'production'
  });
  const [selectedYear, setSelectedYear] = useState<number>(2022);
  const [tableData, setTableData] = useState<any[]>([]);
  const [years, setYears] = useState<number[]>([]);
  const [loading, setLoading] = useState(false);

  const currentTable = DATA_TABLES.find(t => t.id === selection.tableId)!;
  const currentField = currentTable.fields.find(f => f.id === selection.fieldId)!;

  // 加载数据
  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      try {
        const fileName = TABLE_FILE_MAP[selection.tableId];
        const response = await fetch(`/data/${fileName}.json`);
        const data = await response.json();
        setTableData(data);
        
        // 提取所有年份
        const uniqueYears = [...new Set(data.map((d: any) => d.year))].sort() as number[];
        setYears(uniqueYears);
        if (uniqueYears.length > 0 && !uniqueYears.includes(selectedYear)) {
          setSelectedYear(uniqueYears[uniqueYears.length - 1]);
        }
      } catch (error) {
        console.error('加载数据失败:', error);
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [selection.tableId]);

  // 过滤当前年份数据
  const filteredData = useMemo(() => {
    return tableData.filter(d => d.year === selectedYear);
  }, [tableData, selectedYear]);

  // 获取地图数据（按国家聚合）
  const mapData = useMemo(() => {
    const data: Record<string, number> = {};
    filteredData.forEach((row: any) => {
      const country = row.location_code || row.exporter_location_code;
      const value = row[currentField.field] || 0;
      if (country) {
        data[country] = (data[country] || 0) + value;
      }
    });
    return data;
  }, [filteredData, currentField.field]);

  // 获取表格列配置
  const tableColumns = useMemo(() => {
    return getTableColumns(selection);
  }, [selection]);

  return (
    <div className="min-h-screen bg-white">
      <div className="container mx-auto px-4 py-6">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-slate-800 mb-2">全球铝消费端碳排放追踪溯源平台</h1>
          <p className="text-slate-500 text-sm">Global Aluminum Consumption Carbon Emission Tracking Platform</p>
        </div>

        {/* Controls Bar */}
        <div className="mb-6 flex flex-wrap items-center gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-200">
          {/* Data Table Selector */}
          <DataTableSelector 
            selection={selection}
            onChange={setSelection}
          />
          
          {/* Data Filter */}
          <DataFilter 
            years={years} 
            selectedYear={selectedYear} 
            onYearChange={setSelectedYear} 
          />

          {/* View Toggle */}
          <div className="ml-auto flex items-center gap-1 rounded-xl bg-white p-1 border border-slate-200 shadow-sm">
            <button
              onClick={() => setActiveTab('dashboard')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === 'dashboard'
                  ? 'bg-blue-500 text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <Globe2 className="w-4 h-4" />
              地图
            </button>
            <button
              onClick={() => setActiveTab('table')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === 'table'
                  ? 'bg-blue-500 text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <Table className="w-4 h-4" />
              数据表
            </button>
          </div>
        </div>

        {/* Info Bar */}
        <div className="mb-4 flex items-center gap-4 text-sm">
          <span className="text-slate-500">
            当前数据: <span className="text-blue-600 font-medium">{currentTable.label} - {currentField.label}</span>
          </span>
          <span className="text-slate-300">|</span>
          <span className="text-slate-500">
            年份: <span className="text-blue-600 font-medium">{selectedYear}</span>
          </span>
          <span className="text-slate-300">|</span>
          <span className="text-slate-500">
            数据量: <span className="text-blue-600 font-medium">{filteredData.length}</span> 条
          </span>
        </div>

        {/* Content Area */}
        <motion.div 
          key={activeTab}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="rounded-3xl overflow-hidden border border-slate-200 shadow-lg"
          style={{ height: 'calc(100vh - 16rem)', minHeight: '600px' }}
        >
          {activeTab === 'dashboard' ? (
            <WorldMap
              mapType={selection.tableId}
              year={selectedYear}
              data={mapData}
              onCountrySelect={(iso3, name) => console.log('Selected:', iso3, name)}
            />
          ) : (
            <div className="h-full p-6 bg-white">
              {loading ? (
                <div className="flex items-center justify-center h-full">
                  <div className="text-center">
                    <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-blue-200 border-t-blue-500" />
                    <p className="text-slate-400">加载数据中...</p>
                  </div>
                </div>
              ) : (
                <DataTable
                  data={filteredData}
                  columns={tableColumns}
                  title={`${currentTable.label} - ${currentField.label} - ${selectedYear}年数据`}
                  pageSize={15}
                />
              )}
            </div>
          )}
        </motion.div>
      </div>
    </div>
  );
}
