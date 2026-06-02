'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Table2, ArrowLeftRight, Factory, ShoppingCart, 
  ArrowUpRight, Globe2, ChevronDown, Check,
  BarChart3, TrendingUp, Package, ArrowRightLeft, Network
} from 'lucide-react';

// 数据表配置 - 带精美图标
export const DATA_TABLES = [
  {
    id: 'table1',
    label: '表1: 生产消费端碳排放',
    icon: BarChart3,
    color: 'from-blue-500 to-cyan-500',
    bgColor: 'bg-blue-50',
    textColor: 'text-blue-600',
    description: '基于生产和消费的碳排放数据',
    fields: [
      { id: 'production', label: '生产端碳排放', field: 'production_based_emissions_kgco2e' },
      { id: 'consumption', label: '消费端碳排放', field: 'consumption_based_emissions_kgco2e' },
      { id: 'difference', label: '消费-生产差值', field: 'cons_minus_prod_kgco2e' },
    ]
  },
  {
    id: 'table2',
    label: '表2: 贸易隐含碳',
    icon: ArrowLeftRight,
    color: 'from-emerald-500 to-teal-500',
    bgColor: 'bg-emerald-50',
    textColor: 'text-emerald-600',
    description: '进出口贸易中隐含的碳排放',
    fields: [
      { id: 'exports', label: '出口隐含碳', field: 'embodied_exports_kgco2e' },
      { id: 'imports', label: '进口隐含碳', field: 'embodied_imports_kgco2e' },
      { id: 'net', label: '净出口隐含碳', field: 'net_embodied_exports_kgco2e' },
    ]
  },
  {
    id: 'table3',
    label: '表3: 生产结构',
    icon: Factory,
    color: 'from-purple-500 to-pink-500',
    bgColor: 'bg-purple-50',
    textColor: 'text-purple-600',
    description: '按产品类型的生产量和碳排放',
    fields: [
      { id: 'production_qty', label: '生产量', field: 'production_qty_eq_t' },
      { id: 'production_emission', label: '生产端碳排放', field: 'production_based_emissions_kgco2e' },
    ]
  },
  {
    id: 'table4',
    label: '表4: 消费结构',
    icon: ShoppingCart,
    color: 'from-orange-500 to-amber-500',
    bgColor: 'bg-orange-50',
    textColor: 'text-orange-600',
    description: '按产品类型的消费量和碳排放',
    fields: [
      { id: 'consumption_qty', label: '消费量', field: 'supporting_product_qty_eq_t' },
      { id: 'consumption_emission', label: '消费端碳排放', field: 'consumption_based_emissions_kgco2e' },
    ]
  },
  {
    id: 'table5',
    label: '表5: 出口结构',
    icon: ArrowUpRight,
    color: 'from-rose-500 to-red-500',
    bgColor: 'bg-rose-50',
    textColor: 'text-rose-600',
    description: '按产品类型的出口量和碳排放',
    fields: [
      { id: 'export_qty', label: '出口量', field: 'export_qty_eq_t' },
      { id: 'export_emission', label: '出口隐含碳', field: 'embodied_exports_kgco2e' },
    ]
  },
  {
    id: 'table6',
    label: '表6: 双边出口流向',
    icon: Globe2,
    color: 'from-indigo-500 to-violet-500',
    bgColor: 'bg-indigo-50',
    textColor: 'text-indigo-600',
    description: '出口国到进口国的双边贸易',
    fields: [
      { id: 'export_qty', label: '出口量', field: 'export_qty_eq_t' },
      { id: 'export_emission', label: '出口隐含碳', field: 'embodied_exports_kgco2e' },
    ]
  },
] as const;

export type DataTableId = typeof DATA_TABLES[number]['id'];
export type DataFieldId = string;

export interface DataSelection {
  tableId: DataTableId;
  fieldId: DataFieldId;
}

interface DataTableSelectorProps {
  selection: DataSelection;
  onChange: (selection: DataSelection) => void;
}

export default function DataTableSelector({ selection, onChange }: DataTableSelectorProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showFieldSelector, setShowFieldSelector] = useState(false);
  
  const currentTable = DATA_TABLES.find(t => t.id === selection.tableId)!;
  const currentField = currentTable.fields.find(f => f.id === selection.fieldId);

  const handleTableSelect = (tableId: DataTableId) => {
    const table = DATA_TABLES.find(t => t.id === tableId)!;
    onChange({ tableId, fieldId: table.fields[0].id });
    setShowFieldSelector(true);
  };

  const handleFieldSelect = (fieldId: DataFieldId) => {
    onChange({ ...selection, fieldId });
    setIsExpanded(false);
    setShowFieldSelector(false);
  };

  return (
    <div className="relative">
      {/* Main selector button - Modern pill style */}
      <motion.button
        onClick={() => setIsExpanded(!isExpanded)}
        className={`
          relative overflow-hidden flex items-center gap-3 px-4 py-3 rounded-2xl
          bg-white border-2 transition-all duration-300
          ${isExpanded 
            ? `border-${currentTable.color.split(' ')[0].replace('from-', '')} shadow-lg scale-[1.02]` 
            : 'border-slate-200 hover:border-slate-300 hover:shadow-md'
          }
        `}
        whileTap={{ scale: 0.98 }}
      >
        {/* Background gradient effect */}
        <div className={`
          absolute inset-0 opacity-0 transition-opacity duration-300
          bg-gradient-to-r ${currentTable.color}
          ${isExpanded ? 'opacity-10' : ''}
        `} />
        
        {/* Icon */}
        <div className={`
          relative p-2 rounded-xl bg-gradient-to-br ${currentTable.color} 
          shadow-lg flex items-center justify-center
        `}>
          <currentTable.icon className="w-5 h-5 text-white" />
        </div>

        {/* Text content */}
        <div className="relative flex flex-col items-start">
          <span className="text-sm font-bold text-slate-800 leading-tight">
            {currentTable.label}
          </span>
          <span className={`text-xs font-medium ${currentTable.textColor} leading-tight mt-0.5`}>
            {currentField?.label}
          </span>
        </div>

        {/* Animated chevron */}
        <motion.div
          animate={{ rotate: isExpanded ? 180 : 0 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
          className="relative ml-auto p-1"
        >
          <ChevronDown className={`w-5 h-5 ${currentTable.textColor}`} />
        </motion.div>
      </motion.button>

      {/* Dropdown menu */}
      <AnimatePresence>
        {isExpanded && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-40"
              onClick={() => {
                setIsExpanded(false);
                setShowFieldSelector(false);
              }}
            />
            <motion.div
              initial={{ opacity: 0, y: -20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -20, scale: 0.95 }}
              transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
              className="absolute top-full left-0 mt-3 w-[420px] rounded-2xl bg-white border border-slate-200 shadow-2xl z-50 overflow-hidden"
            >
              {!showFieldSelector ? (
                <>
                  {/* Header */}
                  <div className="px-5 py-4 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white">
                    <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">选择数据表</h3>
                  </div>
                  
                  {/* Table list */}
                  <div className="p-3 grid grid-cols-2 gap-2 max-h-[400px] overflow-auto">
                    {DATA_TABLES.map((table, index) => (
                      <motion.button
                        key={table.id}
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: index * 0.05 }}
                        onClick={() => handleTableSelect(table.id)}
                        className={`
                          group relative p-4 rounded-xl border-2 transition-all duration-300 text-left
                          ${selection.tableId === table.id
                            ? `border-${table.color.split(' ')[0].replace('from-', '')} bg-gradient-to-br ${table.bgColor}`
                            : 'border-transparent bg-slate-50 hover:bg-slate-100 hover:border-slate-200'
                          }
                        `}
                        whileHover={{ scale: 1.02, y: -2 }}
                        whileTap={{ scale: 0.98 }}
                      >
                        {/* Icon */}
                        <div className={`
                          p-2 rounded-lg mb-2 inline-flex
                          bg-gradient-to-br ${table.color} shadow-lg
                          group-hover:shadow-xl transition-shadow duration-300
                        `}>
                          <table.icon className="w-5 h-5 text-white" />
                        </div>

                        {/* Text */}
                        <div className="font-bold text-sm text-slate-800 mb-1 leading-tight">
                          {table.label.replace('表1: ', '').replace('表2: ', '').replace('表3: ', '').replace('表4: ', '').replace('表5: ', '').replace('表6: ', '')}
                        </div>
                        <div className="text-xs text-slate-500 leading-tight">
                          {table.description}
                        </div>

                        {/* Selected indicator */}
                        {selection.tableId === table.id && (
                          <motion.div
                            initial={{ scale: 0 }}
                            animate={{ scale: 1 }}
                            className={`absolute top-3 right-3 w-6 h-6 rounded-full bg-gradient-to-br ${table.color} flex items-center justify-center`}
                          >
                            <Check className="w-4 h-4 text-white" />
                          </motion.div>
                        )}
                      </motion.button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  {/* Field selector header */}
                  <div className="px-5 py-4 border-b border-slate-100 bg-gradient-to-r from-slate-50 to-white flex items-center gap-3">
                    <button 
                      onClick={() => setShowFieldSelector(false)}
                      className="p-2 rounded-lg hover:bg-slate-100 transition-colors"
                    >
                      <ChevronDown className="w-5 h-5 text-slate-400 rotate-90" />
                    </button>
                    <div className="flex items-center gap-3">
                      <div className={`p-1.5 rounded-lg bg-gradient-to-br ${currentTable.color}`}>
                        <currentTable.icon className="w-4 h-4 text-white" />
                      </div>
                      <div>
                        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">选择数据列</h3>
                        <p className="text-sm font-bold text-slate-800">{currentTable.label}</p>
                      </div>
                    </div>
                  </div>
                  
                  {/* Field list */}
                  <div className="p-3 space-y-2">
                    {currentTable.fields.map((field, index) => (
                      <motion.button
                        key={field.id}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: index * 0.08 }}
                        onClick={() => handleFieldSelect(field.id)}
                        className={`
                          w-full flex items-center gap-4 p-4 rounded-xl transition-all duration-300
                          ${selection.fieldId === field.id
                            ? `bg-gradient-to-r ${currentTable.bgColor} border-2 border-${currentTable.color.split(' ')[0].replace('from-', '')}`
                            : 'bg-slate-50 border-2 border-transparent hover:bg-slate-100 hover:border-slate-200'
                          }
                        `}
                        whileHover={{ scale: 1.01, x: 4 }}
                        whileTap={{ scale: 0.99 }}
                      >
                        {/* Radio indicator */}
                        <div className={`
                          w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all
                          ${selection.fieldId === field.id
                            ? `border-${currentTable.color.split(' ')[0].replace('from-', '')} bg-gradient-to-br ${currentTable.color}`
                            : 'border-slate-300'
                          }
                        `}>
                          {selection.fieldId === field.id && (
                            <motion.div
                              initial={{ scale: 0 }}
                              animate={{ scale: 1 }}
                              className="w-2 h-2 rounded-full bg-white"
                            />
                          )}
                        </div>

                        {/* Field label */}
                        <span className={`
                          font-semibold text-sm
                          ${selection.fieldId === field.id ? currentTable.textColor : 'text-slate-700'}
                        `}>
                          {field.label}
                        </span>

                        {/* Selected checkmark */}
                        {selection.fieldId === field.id && (
                          <motion.div
                            initial={{ opacity: 0, scale: 0 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className="ml-auto"
                          >
                            <Check className={`w-5 h-5 ${currentTable.textColor}`} />
                          </motion.div>
                        )}
                      </motion.button>
                    ))}
                  </div>
                </>
              )}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
