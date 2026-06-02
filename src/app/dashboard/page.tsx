'use client';

import { useState } from 'react';
import FilterPanel, { defaultFilters, type FilterState } from '@/components/filters/FilterPanel';
import { KPICards, Rankings, TrendChart, ProductPieChart, SankeyChart } from '@/components/dashboard/DashboardCharts';
import { RealDataKPICards } from '@/components/dashboard/RealDataCards';

export default function DashboardPage() {
  const [filters, setFilters] = useState<FilterState>(defaultFilters);

  return (
    <div className="min-h-screen px-4 sm:px-6 py-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div>
          <h1 className="text-3xl font-bold">数据面板</h1>
          <p className="text-base text-muted mt-1">
            全球铝生产、消费、贸易和物质流综合分析
          </p>
        </div>

        {/* Real Data KPI Cards - Integrated from Excel */}
        <RealDataKPICards />

        {/* Original Mock Data KPI Cards */}
        <KPICards />

        {/* Charts Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TrendChart />
          <ProductPieChart />
        </div>

        {/* Rankings */}
        <Rankings />

        {/* Sankey */}
        <SankeyChart />
      </div>

      <FilterPanel filters={filters} onChange={setFilters} />
    </div>
  );
}
