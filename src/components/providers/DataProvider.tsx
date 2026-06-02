'use client';

import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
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
  const [data, setData] = useState<AluminumCarbonEmissionsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedYear, setSelectedYear] = useState(2024);

  useEffect(() => {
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
  }, []);

  const availableYears = data ? getAvailableYears(data) : [];
  const productionData = data ? getProductionDataByYear(data, selectedYear) : [];
  const productionDataAll = data ? getAllTable1Data(data) : [];
  const tradeData = data ? getTradeDataByYear(data, selectedYear) : [];
  const bilateralFlows = data ? getBilateralFlowsByYear(data, selectedYear) : [];
  const tradeDataAll = data ? getAllTable2Data(data) : [];
  const prodStructureDataAll = data ? getAllTable3Data(data) : [];
  const consStructureDataAll = data ? getAllTable4Data(data) : [];
  const exportStructureDataAll = data ? getAllTable5Data(data) : [];
  const bilateralFlowsAll = data ? getAllTable6Data(data) : [];

  return (
    <DataContext.Provider
      value={{
        data,
        loading,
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
