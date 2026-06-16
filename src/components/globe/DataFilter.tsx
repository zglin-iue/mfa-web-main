'use client';

import { useState } from 'react';
import { motion } from 'framer-motion';
import { Calendar, MapPin, Filter, X } from 'lucide-react';

interface DataFilterProps {
  years: number[];
  selectedYear: number;
  onYearChange: (year: number) => void;
  countries?: string[];
  selectedCountry?: string;
  onCountryChange?: (country: string | undefined) => void;
}

export default function DataFilter({
  years,
  selectedYear,
  onYearChange,
  countries = [],
  selectedCountry,
  onCountryChange
}: DataFilterProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  return (
    <div className="relative">
      {/* Filter button */}
      <motion.button
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 shadow-sm hover:border-blue-300 hover:shadow-md transition-all"
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.98 }}
      >
        <Filter className="w-4 h-4 text-blue-500" />
        <span className="font-medium text-sm">筛选</span>
        {(selectedYear || selectedCountry) && (
          <span className="ml-1 w-2 h-2 rounded-full bg-blue-500" />
        )}
      </motion.button>

      {/* Filter panel */}
      {isExpanded && (
        <>
          <div 
            className="fixed inset-0 z-40" 
            onClick={() => setIsExpanded(false)}
          />
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.95 }}
            transition={{ duration: 0.2 }}
            className="absolute top-full left-0 mt-2 w-80 rounded-xl bg-white border border-slate-200 shadow-xl z-50 overflow-hidden"
          >
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <span className="text-sm font-medium text-slate-700">数据筛选</span>
              <button 
                onClick={() => setIsExpanded(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4">
              {/* Year selector */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <Calendar className="w-4 h-4 text-blue-500" />
                  <span className="text-sm font-medium text-slate-700">年份</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {years.map((year) => (
                    <button
                      key={year}
                      onClick={() => onYearChange(year)}
                      className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${
                        selectedYear === year
                          ? 'bg-blue-500 text-white shadow-sm'
                          : 'bg-slate-100 text-slate-500 border border-transparent hover:bg-slate-200 hover:text-slate-700'
                      }`}
                    >
                      {year}
                    </button>
                  ))}
                </div>
              </div>

              {/* Country selector (if provided) */}
              {countries.length > 0 && onCountryChange && (
                <div>
                  <div className="flex items-center gap-2 mb-3">
                    <MapPin className="w-4 h-4 text-blue-500" />
                    <span className="text-sm font-medium text-slate-700">地区</span>
                  </div>
                  <select
                    value={selectedCountry || ''}
                    onChange={(e) => onCountryChange(e.target.value || undefined)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 text-sm focus:outline-none focus:border-blue-400"
                  >
                    <option value="">全部地区</option>
                    {countries.map((country) => (
                      <option key={country} value={country}>
                        {country}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Reset button */}
            <div className="p-4 border-t border-slate-100">
              <button
                onClick={() => {
                  onYearChange(years[years.length - 1]);
                  onCountryChange?.(undefined);
                }}
                className="w-full py-2 rounded-lg bg-slate-100 text-slate-600 text-sm font-medium hover:bg-slate-200 transition-colors"
              >
                重置筛选
              </button>
            </div>
          </motion.div>
        </>
      )}
    </div>
  );
}
