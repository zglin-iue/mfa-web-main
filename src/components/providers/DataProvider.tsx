'use client';

import { createContext, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import {
  loadAluminumCarbonData,
  getAvailableYears,
  getProductionDataByYear,
  getTradeDataByYear,
  getBilateralFlowsByYear,
  getAllTable1Data,
  getAllTable2Data,
  getAllTable3Data,
  getAllTable4Data,
  getAllTable5Data,
  getAllTable6Data,
  type AluminumCarbonEmissionsData,
  type ProductionConsumptionData,
  type TradeEmissionsData,
  type ProductionStructureData,
  type ConsumptionStructureData,
  type ExportStructureData,
  type BilateralExportData,
} from '@/data/aluminum-data';

interface DataContextType {
  data: AluminumCarbonEmissionsData | null;
  loading: boolean;
  error: string | null;
  availableYears: number[];
  selectedYear: number;
  setSelectedYear: (year: number) => void;
  productionData: ProductionConsumptionData[];
  productionDataAll: ProductionConsumptionData[];
  tradeData: TradeEmissionsData[];
  bilateralFlows: BilateralExportData[];
  tradeDataAll: TradeEmissionsData[];
  prodStructureDataAll: ProductionStructureData[];
  consStructureDataAll: ConsumptionStructureData[];
  exportStructureDataAll: ExportStructureData[];
  bilateralFlowsAll: BilateralExportData[];
}

const DataContext = createContext<DataContextType | undefined>(undefined);

export function DataProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [data, setData] = useState<AluminumCarbonEmissionsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedYear, setSelectedYear] = useState(2024);
  const shouldLoadData = pathname
    ? pathname.startsWith('/trade-map') ||
      pathname.startsWith('/dashboard') ||
      pathname.startsWith('/3d-map')
    : false;

  useEffect(() => {
    if (!shouldLoadData) {
      return;
    }

    async function loadData() {
      try {
        setLoading(true);
        setError(null);
        const aluminumData = await loadAluminumCarbonData();
        setData(aluminumData);
        const years = getAvailableYears(aluminumData);
        if (years.length > 0 && !years.includes(selectedYear)) {
          setSelectedYear(years[years.length - 1]);
        }
      } catch (err) {
        console.error('Failed to load aluminum data:', err);
        setError(err instanceof Error ? err.message : 'Failed to load data');
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [selectedYear, shouldLoadData]);

  const visibleData = shouldLoadData ? data : null;
  const availableYears = useMemo(() => visibleData ? getAvailableYears(visibleData) : [], [visibleData]);
  const productionData = useMemo(() => visibleData ? getProductionDataByYear(visibleData, selectedYear) : [], [visibleData, selectedYear]);
  const productionDataAll = useMemo(() => visibleData ? getAllTable1Data(visibleData) : [], [visibleData]);
  const tradeData = useMemo(() => visibleData ? getTradeDataByYear(visibleData, selectedYear) : [], [visibleData, selectedYear]);
  const bilateralFlows = useMemo(() => visibleData ? getBilateralFlowsByYear(visibleData, selectedYear) : [], [visibleData, selectedYear]);
  const tradeDataAll = useMemo(() => visibleData ? getAllTable2Data(visibleData) : [], [visibleData]);
  const prodStructureDataAll = useMemo(() => visibleData ? getAllTable3Data(visibleData) : [], [visibleData]);
  const consStructureDataAll = useMemo(() => visibleData ? getAllTable4Data(visibleData) : [], [visibleData]);
  const exportStructureDataAll = useMemo(() => visibleData ? getAllTable5Data(visibleData) : [], [visibleData]);
  const bilateralFlowsAll = useMemo(() => visibleData ? getAllTable6Data(visibleData) : [], [visibleData]);

  return (
    <DataContext.Provider
      value={{
        data: visibleData,
        loading: shouldLoadData ? loading : false,
        error,
        availableYears,
        selectedYear,
        setSelectedYear,
        productionData,
        productionDataAll,
        tradeData,
        bilateralFlows,
        tradeDataAll,
        prodStructureDataAll,
        consStructureDataAll,
        exportStructureDataAll,
        bilateralFlowsAll,
      }}
    >
      {children}
    </DataContext.Provider>
  );
}

export function useAluminumData() {
  const context = useContext(DataContext);
  if (context === undefined) {
    throw new Error('useAluminumData must be used within a DataProvider');
  }
  return context;
}
