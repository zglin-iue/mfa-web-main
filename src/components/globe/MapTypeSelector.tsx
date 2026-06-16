'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Table2, ArrowUpRight, ArrowDownRight, ArrowLeftRight, Globe2, ArrowDownRight as ArrowDown } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type MapType = 
  | 'table1'          // 表1: 生产端/消费端碳排放
  | 'table2_export'   // 表2: 出口隐含碳
  | 'table2_import'   // 表2: 进口隐含碳
  | 'table2_net'      // 表2: 净出口隐含碳
  | 'table6';         // 表6: 出口流向

export type Table1DataField = 'production' | 'consumption' | 'both';

interface MapTypeConfig {
  id: MapType;
  label: string;
  icon: LucideIcon;
  table: string;
  description: string;
}

export const MAP_TYPES: MapTypeConfig[] = [
  {
    id: 'table1',
    label: '表1: 生产/消费端碳排放',
    icon: Table2,
    table: 'table1_prod_cons_year',
    description: '基于生产和消费的碳排放数据'
  },
  {
    id: 'table2_export',
    label: '表2: 出口隐含碳',
    icon: ArrowUpRight,
    table: 'table2_trade_year',
    description: '出口商品中隐含的碳排放总量'
  },
  {
    id: 'table2_import',
    label: '表2: 进口隐含碳',
    icon: ArrowDownRight,
    table: 'table2_trade_year',
    description: '进口商品中隐含的碳排放总量'
  },
  {
    id: 'table2_net',
    label: '表2: 净出口隐含碳',
    icon: ArrowLeftRight,
    table: 'table2_trade_year',
    description: '出口减进口的净碳排放'
  },
  {
    id: 'table6',
    label: '表6: 出口隐含碳流向',
    icon: Globe2,
    table: 'table6_bilateral_export_year',
    description: '双边贸易出口碳排放流向'
  }
];

// 表1的数据列选项
export const TABLE1_DATA_FIELDS = [
  { id: 'production' as const, label: '生产端碳排放', field: 'production_based_emissions_kgco2e' },
  { id: 'consumption' as const, label: '消费端碳排放', field: 'consumption_based_emissions_kgco2e' },
  { id: 'both' as const, label: '全部显示', field: 'both' }
];

interface MapTypeSelectorProps {
  value: MapType;
  onChange: (type: MapType) => void;
  table1Field?: Table1DataField;
  onTable1FieldChange?: (field: Table1DataField) => void;
}

export default function MapTypeSelector({ 
  value, 
  onChange, 
  table1Field = 'production',
  onTable1FieldChange 
}: MapTypeSelectorProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showTable1Options, setShowTable1Options] = useState(false);
  const selectedType = MAP_TYPES.find(t => t.id === value);
  const SelectedIcon = selectedType?.icon;

  const handleTypeChange = (type: MapType) => {
    onChange(type);
    if (type === 'table1') {
      setShowTable1Options(true);
    } else {
      setIsExpanded(false);
      setShowTable1Options(false);
    }
  };

  const handleTable1FieldSelect = (field: Table1DataField) => {
    onTable1FieldChange?.(field);
    setIsExpanded(false);
    setShowTable1Options(false);
  };

  return (
    <div className="relative">
      {/* Main selector button */}
      <motion.button
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 shadow-sm hover:border-blue-300 hover:shadow-md transition-all"
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.98 }}
      >
        {SelectedIcon && <SelectedIcon className="w-4 h-4 text-blue-500" />}
        <span className="font-medium text-sm">{selectedType?.label}</span>
        <motion.div
          animate={{ rotate: isExpanded ? 180 : 0 }}
          transition={{ duration: 0.2 }}
        >
          <ArrowDown className="w-3 h-3 rotate-45 text-slate-400" />
        </motion.div>
      </motion.button>

      {/* Dropdown menu */}
      {isExpanded && (
        <>
          <div 
            className="fixed inset-0 z-40" 
            onClick={() => {
              setIsExpanded(false);
              setShowTable1Options(false);
            }}
          />
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            className="absolute top-full left-0 mt-2 w-80 rounded-xl bg-white border border-slate-200 shadow-xl z-50 overflow-hidden"
          >
            {!showTable1Options ? (
              <>
                <div className="p-3 border-b border-slate-100">
                  <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">选择数据表</span>
                </div>
                <div className="p-2 space-y-1">
                  {MAP_TYPES.map((type) => (
                    <button
                      key={type.id}
                      onClick={() => handleTypeChange(type.id)}
                      className={`w-full flex items-start gap-3 p-3 rounded-lg transition-all text-left ${
                        value === type.id
                          ? 'bg-blue-50 border border-blue-200'
                          : 'hover:bg-slate-50 border border-transparent'
                      }`}
                    >
                      <div className={`p-2 rounded-lg ${
                        value === type.id ? 'bg-blue-100' : 'bg-slate-100'
                      }`}>
                        <type.icon className={`w-4 h-4 ${
                          value === type.id ? 'text-blue-600' : 'text-slate-400'
                        }`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className={`font-medium text-sm ${
                          value === type.id ? 'text-blue-700' : 'text-slate-700'
                        }`}>
                          {type.label}
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5 truncate">
                          {type.description}
                        </div>
                      </div>
                      {value === type.id && (
                        <motion.div
                          layoutId="selected-indicator"
                          className="w-1.5 h-1.5 rounded-full bg-blue-500 mt-2"
                        />
                      )}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div className="p-3 border-b border-slate-100 flex items-center gap-2">
                  <button 
                    onClick={() => setShowTable1Options(false)}
                    className="text-slate-400 hover:text-slate-600"
                  >
                    ← 返回
                  </button>
                  <span className="text-xs font-medium text-slate-400 uppercase tracking-wider">选择数据列</span>
                </div>
                <div className="p-2 space-y-1">
                  {TABLE1_DATA_FIELDS.map((field) => (
                    <button
                      key={field.id}
                      onClick={() => handleTable1FieldSelect(field.id)}
                      className={`w-full flex items-center gap-3 p-3 rounded-lg transition-all text-left ${
                        table1Field === field.id
                          ? 'bg-blue-50 border border-blue-200'
                          : 'hover:bg-slate-50 border border-transparent'
                      }`}
                    >
                      <div className={`w-4 h-4 rounded-full border-2 ${
                        table1Field === field.id 
                          ? 'border-blue-500 bg-blue-500' 
                          : 'border-slate-300'
                      }`}>
                        {table1Field === field.id && (
                          <div className="w-full h-full flex items-center justify-center">
                            <div className="w-1.5 h-1.5 rounded-full bg-white" />
                          </div>
                        )}
                      </div>
                      <span className={`font-medium text-sm ${
                        table1Field === field.id ? 'text-blue-700' : 'text-slate-700'
                      }`}>
                        {field.label}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </motion.div>
        </>
      )}
    </div>
  );
}
