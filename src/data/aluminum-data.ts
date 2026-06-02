export interface ProductionConsumptionData {
  year: number;
  location_code: string;
  production_based_emissions_kgco2e: number;
  consumption_based_emissions_kgco2e: number;
  cons_minus_prod_kgco2e: number;
}

export interface TradeEmissionsData {
  year: number;
  location_code: string;
  embodied_exports_kgco2e: number;
  embodied_imports_kgco2e: number;
  net_embodied_exports_kgco2e: number;
}

export interface ProductionStructureData {
  year: number;
  location_code: string;
  product_id: string;
  production_qty_eq_t: number;
  production_based_emissions_kgco2e: number;
}

export interface ConsumptionStructureData {
  year: number;
  location_code: string;
  source_product_id: string;
  supporting_product_qty_eq_t: number;
  consumption_based_emissions_kgco2e: number;
}

export interface ExportStructureData {
  year: number;
  location_code: string;
  "product_id / sector": string;
  product_id_sector?: string;
  export_qty_eq_t: number;
  embodied_exports_kgco2e: number;
}

export interface BilateralExportData {
  year: number;
  exporter_location_code: string;
  importer_location_code: string;
  "product_id / sector": string;
  product_id_sector?: string;
  export_qty_eq_t: number;
  embodied_exports_kgco2e: number;
}

export interface AluminumCarbonEmissionsData {
  table1_prod_cons_year: ProductionConsumptionData[];
  table2_trade_year: TradeEmissionsData[];
  table3_prod_structure_year: ProductionStructureData[];
  table4_cons_structure_year: ConsumptionStructureData[];
  table5_export_structure_year: ExportStructureData[];
  table6_bilateral_export_year: BilateralExportData[];
}

let cachedData: AluminumCarbonEmissionsData | null = null;

export async function loadAluminumCarbonData(): Promise<AluminumCarbonEmissionsData> {
  if (cachedData) {
    return cachedData;
  }

  try {
    const response = await fetch('/data/al-carbon-emissions.json');
    if (!response.ok) {
      throw new Error(`Failed to load data: ${response.status}`);
    }
    
    const rawData = await response.json();
    cachedData = {
      table1_prod_cons_year: rawData.table1_prod_cons_year || [],
      table2_trade_year: rawData.table2_trade_year || [],
      table3_prod_structure_year: rawData.table3_prod_structure_year || [],
      table4_cons_structure_year: rawData.table4_cons_structure_year || [],
      table5_export_structure_year: rawData.table5_export_structure_year || [],
      table6_bilateral_export_year: rawData.table6_bilateral_export_year || [],
    };
    
    return cachedData;
  } catch (error) {
    console.error('Error loading aluminum carbon emissions data:', error);
    throw error;
  }
}

export function getAvailableYears(data: AluminumCarbonEmissionsData): number[] {
  const years = new Set<number>();
  data.table1_prod_cons_year.forEach(item => years.add(item.year));
  return Array.from(years).sort();
}

export function getUniqueLocations(data: AluminumCarbonEmissionsData): string[] {
  const locations = new Set<string>();
  data.table1_prod_cons_year.forEach(item => locations.add(item.location_code));
  return Array.from(locations).sort();
}

export function getProductionDataByYear(data: AluminumCarbonEmissionsData, year: number): ProductionConsumptionData[] {
  return data.table1_prod_cons_year.filter(item => item.year === year);
}

export function getTradeDataByYear(data: AluminumCarbonEmissionsData, year: number): TradeEmissionsData[] {
  return data.table2_trade_year.filter(item => item.year === year);
}

export function getBilateralFlowsByYear(data: AluminumCarbonEmissionsData, year: number): BilateralExportData[] {
  return data.table6_bilateral_export_year.filter(item => item.year === year);
}

export function getAllTable1Data(data: AluminumCarbonEmissionsData): ProductionConsumptionData[] {
  return data.table1_prod_cons_year;
}

export function getAllTable2Data(data: AluminumCarbonEmissionsData): TradeEmissionsData[] {
  return data.table2_trade_year;
}

export function getAllTable3Data(data: AluminumCarbonEmissionsData): ProductionStructureData[] {
  return data.table3_prod_structure_year;
}

export function getAllTable4Data(data: AluminumCarbonEmissionsData): ConsumptionStructureData[] {
  return data.table4_cons_structure_year;
}

export function getAllTable5Data(data: AluminumCarbonEmissionsData): ExportStructureData[] {
  return data.table5_export_structure_year;
}

export function getAllTable6Data(data: AluminumCarbonEmissionsData): BilateralExportData[] {
  return data.table6_bilateral_export_year;
}
export function getLocationCodeToNameMap(): Record<string, string> {
  return {
    'CN': 'China',
    'US': 'United States',
    'AU': 'Australia',
    'RU': 'Russia',
    'CA': 'Canada',
    'AE': 'United Arab Emirates',
    'IN': 'India',
    'NO': 'Norway',
    'BR': 'Brazil',
    'DE': 'Germany',
    'JP': 'Japan',
    'KR': 'South Korea',
    'MY': 'Malaysia',
    'ID': 'Indonesia',
    'BH': 'Bahrain',
    'SA': 'Saudi Arabia',
    'ZA': 'South Africa',
    'IS': 'Iceland',
    'VN': 'Vietnam',
    'GN': 'Guinea',
  };
}
