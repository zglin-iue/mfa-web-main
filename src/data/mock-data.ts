export type ProductType = 'bauxite' | 'alumina' | 'primary' | 'scrap';
export type TradeFlow = 'import' | 'export' | 'all';

export interface CountryData {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  production: number; // thousand tons
  consumption: number;
  bauxiteReserve: number;
  smelterCount: number;
  color: string;
}

export interface TradeRoute {
  from: string;
  to: string;
  productType: ProductType;
  volume: number; // thousand tons
  value: number; // million USD
}

export interface YearData {
  year: number;
  globalProduction: number;
  globalConsumption: number;
  recyclingRate: number;
}

export interface CountryRanking {
  countryId: string;
  countryName: string;
  value: number;
  growth: number; // percentage
}

export interface FlowNode {
  name: string;
  value: number;
}

export interface FlowLink {
  source: number;
  target: number;
  value: number;
}

export const countries: CountryData[] = [
  { id: 'CN', name: 'China', latitude: 35, longitude: 105, production: 41000, consumption: 43000, bauxiteReserve: 1000000, smelterCount: 120, color: '#EF4444' },
  { id: 'AU', name: 'Australia', latitude: -25, longitude: 135, production: 16000, consumption: 3500, bauxiteReserve: 6200000, smelterCount: 6, color: '#F59E0B' },
  { id: 'BR', name: 'Brazil', latitude: -14, longitude: -55, production: 8500, consumption: 4000, bauxiteReserve: 2600000, smelterCount: 8, color: '#22C55E' },
  { id: 'IN', name: 'India', latitude: 20, longitude: 78, production: 13500, consumption: 12500, bauxiteReserve: 900000, smelterCount: 35, color: '#FF6B35' },
  { id: 'RU', name: 'Russia', latitude: 60, longitude: 40, production: 9300, consumption: 4800, bauxiteReserve: 500000, smelterCount: 12, color: '#8B5CF6' },
  { id: 'US', name: 'United States', latitude: 40, longitude: -100, production: 2800, consumption: 12000, bauxiteReserve: 20000, smelterCount: 7, color: '#3B82F6' },
  { id: 'AE', name: 'UAE', latitude: 24, longitude: 54, production: 6800, consumption: 1200, bauxiteReserve: 0, smelterCount: 4, color: '#06B6D4' },
  { id: 'NO', name: 'Norway', latitude: 62, longitude: 10, production: 5200, consumption: 800, bauxiteReserve: 0, smelterCount: 6, color: '#EC4899' },
  { id: 'CA', name: 'Canada', latitude: 55, longitude: -110, production: 5500, consumption: 3000, bauxiteReserve: 0, smelterCount: 10, color: '#F43F5E' },
  { id: 'GN', name: 'Guinea', latitude: 10, longitude: -10, production: 2000, consumption: 200, bauxiteReserve: 7400000, smelterCount: 1, color: '#10B981' },
  { id: 'ID', name: 'Indonesia', latitude: -5, longitude: 120, production: 3600, consumption: 2800, bauxiteReserve: 1200000, smelterCount: 5, color: '#14B8A6' },
  { id: 'VN', name: 'Vietnam', latitude: 16, longitude: 108, production: 2200, consumption: 1800, bauxiteReserve: 3700000, smelterCount: 2, color: '#F97316' },
  { id: 'DE', name: 'Germany', latitude: 51, longitude: 9, production: 1800, consumption: 7500, bauxiteReserve: 0, smelterCount: 5, color: '#6366F1' },
  { id: 'JP', name: 'Japan', latitude: 36, longitude: 138, production: 600, consumption: 6500, bauxiteReserve: 0, smelterCount: 3, color: '#D946EF' },
  { id: 'KR', name: 'South Korea', latitude: 36, longitude: 128, production: 800, consumption: 4800, bauxiteReserve: 0, smelterCount: 2, color: '#A855F7' },
  { id: 'SA', name: 'Saudi Arabia', latitude: 24, longitude: 45, production: 2200, consumption: 1800, bauxiteReserve: 200000, smelterCount: 2, color: '#0EA5E9' },
  { id: 'MY', name: 'Malaysia', latitude: 2, longitude: 102, production: 800, consumption: 2400, bauxiteReserve: 400000, smelterCount: 2, color: '#84CC16' },
  { id: 'BH', name: 'Bahrain', latitude: 26, longitude: 50.5, production: 4100, consumption: 300, bauxiteReserve: 0, smelterCount: 1, color: '#EAB308' },
  { id: 'ZA', name: 'South Africa', latitude: -30, longitude: 25, production: 1700, consumption: 1200, bauxiteReserve: 0, smelterCount: 2, color: '#FB923C' },
  { id: 'IS', name: 'Iceland', latitude: 65, longitude: -18, production: 2300, consumption: 200, bauxiteReserve: 0, smelterCount: 2, color: '#38BDF8' },
];

export const tradeRoutes: TradeRoute[] = [
  { from: 'AU', to: 'CN', productType: 'bauxite', volume: 8200, value: 410 },
  { from: 'GN', to: 'CN', productType: 'bauxite', volume: 5800, value: 290 },
  { from: 'ID', to: 'CN', productType: 'bauxite', volume: 3200, value: 160 },
  { from: 'BR', to: 'CN', productType: 'bauxite', volume: 2100, value: 105 },
  { from: 'AU', to: 'AE', productType: 'alumina', volume: 2800, value: 840 },
  { from: 'BR', to: 'NO', productType: 'alumina', volume: 1200, value: 360 },
  { from: 'AU', to: 'BH', productType: 'alumina', volume: 3500, value: 1050 },
  { from: 'CN', to: 'US', productType: 'primary', volume: 1800, value: 3240 },
  { from: 'RU', to: 'DE', productType: 'primary', volume: 1200, value: 2160 },
  { from: 'AE', to: 'JP', productType: 'primary', volume: 900, value: 1620 },
  { from: 'CA', to: 'US', productType: 'primary', volume: 2800, value: 5040 },
  { from: 'NO', to: 'DE', productType: 'primary', volume: 1500, value: 2700 },
  { from: 'IN', to: 'KR', productType: 'primary', volume: 800, value: 1440 },
  { from: 'US', to: 'CN', productType: 'scrap', volume: 600, value: 300 },
  { from: 'DE', to: 'CN', productType: 'scrap', volume: 400, value: 200 },
  { from: 'JP', to: 'KR', productType: 'scrap', volume: 350, value: 175 },
  { from: 'AU', to: 'JP', productType: 'bauxite', volume: 1500, value: 75 },
  { from: 'GN', to: 'EU', productType: 'bauxite', volume: 1800, value: 90 },
  { from: 'BR', to: 'CA', productType: 'alumina', volume: 900, value: 270 },
  { from: 'ID', to: 'MY', productType: 'bauxite', volume: 1100, value: 55 },
  { from: 'RU', to: 'JP', productType: 'primary', volume: 600, value: 1080 },
  { from: 'BH', to: 'SA', productType: 'primary', volume: 500, value: 900 },
  { from: 'IS', to: 'DE', productType: 'primary', volume: 700, value: 1260 },
  { from: 'NO', to: 'UK', productType: 'primary', volume: 800, value: 1440 },
  { from: 'SA', to: 'US', productType: 'primary', volume: 400, value: 720 },
  { from: 'CN', to: 'KR', productType: 'scrap', volume: 300, value: 150 },
  { from: 'DE', to: 'NO', productType: 'scrap', volume: 200, value: 100 },
  { from: 'CA', to: 'JP', productType: 'primary', volume: 500, value: 900 },
  { from: 'AE', to: 'KR', productType: 'primary', volume: 600, value: 1080 },
  { from: 'RU', to: 'CN', productType: 'primary', volume: 1200, value: 2160 },
  { from: 'MY', to: 'JP', productType: 'bauxite', volume: 400, value: 20 },
  { from: 'VN', to: 'CN', productType: 'bauxite', volume: 1500, value: 75 },
  { from: 'IN', to: 'AE', productType: 'alumina', volume: 800, value: 240 },
  { from: 'ZA', to: 'NO', productType: 'alumina', volume: 500, value: 150 },
  { from: 'AU', to: 'US', productType: 'alumina', volume: 600, value: 180 },
];

export const yearData: YearData[] = [
  { year: 2015, globalProduction: 57400, globalConsumption: 56200, recyclingRate: 32 },
  { year: 2016, globalProduction: 58800, globalConsumption: 57900, recyclingRate: 33 },
  { year: 2017, globalProduction: 60800, globalConsumption: 59800, recyclingRate: 34 },
  { year: 2018, globalProduction: 63400, globalConsumption: 62400, recyclingRate: 34.5 },
  { year: 2019, globalProduction: 63600, globalConsumption: 62800, recyclingRate: 35 },
  { year: 2020, globalProduction: 64800, globalConsumption: 63500, recyclingRate: 36 },
  { year: 2021, globalProduction: 67200, globalConsumption: 66100, recyclingRate: 37 },
  { year: 2022, globalProduction: 68300, globalConsumption: 67200, recyclingRate: 37.5 },
  { year: 2023, globalProduction: 69800, globalConsumption: 68800, recyclingRate: 38 },
  { year: 2024, globalProduction: 71200, globalConsumption: 70100, recyclingRate: 39 },
];

export const productionRanking: CountryRanking[] = countries
  .sort((a, b) => b.production - a.production)
  .slice(0, 10)
  .map((c, i) => ({
    countryId: c.id,
    countryName: c.name,
    value: c.production,
    growth: [4.2, 3.1, -1.2, 5.8, 2.3, -0.8, 6.7, 1.5, 3.9, -2.1][i],
  }));

export const consumptionRanking: CountryRanking[] = countries
  .sort((a, b) => b.consumption - a.consumption)
  .slice(0, 10)
  .map((c, i) => ({
    countryId: c.id,
    countryName: c.name,
    value: c.consumption,
    growth: [5.1, 2.8, -0.5, 4.9, 1.8, 0.3, -1.5, 3.2, 6.1, 2.0][i],
  }));

export const topExporters: CountryRanking[] = [
  { countryId: 'AU', countryName: 'Australia', value: 12500, growth: 3.5 },
  { countryId: 'CN', countryName: 'China', value: 10500, growth: 5.2 },
  { countryId: 'AE', countryName: 'UAE', value: 8800, growth: 6.1 },
  { countryId: 'NO', countryName: 'Norway', value: 7200, growth: 2.8 },
  { countryId: 'CA', countryName: 'Canada', value: 6800, growth: 4.0 },
  { countryId: 'RU', countryName: 'Russia', value: 6500, growth: -1.2 },
  { countryId: 'IN', countryName: 'India', value: 5400, growth: 7.3 },
  { countryId: 'GN', countryName: 'Guinea', value: 4800, growth: 9.8 },
  { countryId: 'BR', countryName: 'Brazil', value: 4200, growth: 2.1 },
  { countryId: 'BH', countryName: 'Bahrain', value: 3800, growth: 4.5 },
];

export const flowSankey: { nodes: FlowNode[]; links: FlowLink[] } = {
  nodes: [
    { name: '铝土矿开采', value: 0 },
    { name: '氧化铝精炼', value: 0 },
    { name: '原铝冶炼', value: 0 },
    { name: '加工制造', value: 0 },
    { name: '终端使用', value: 0 },
    { name: '回收利用', value: 0 },
    { name: '废弃', value: 0 },
  ],
  links: [
    { source: 0, target: 1, value: 180 },
    { source: 1, target: 2, value: 120 },
    { source: 2, target: 3, value: 110 },
    { source: 3, target: 4, value: 105 },
    { source: 4, target: 5, value: 35 },
    { source: 5, target: 3, value: 30 },
    { source: 4, target: 6, value: 10 },
    { source: 1, target: 6, value: 20 },
    { source: 2, target: 6, value: 8 },
    { source: 0, target: 2, value: 25 },
  ],
};

export const productTypeShare = [
  { name: '铝土矿', value: 42, color: '#F59E0B' },
  { name: '氧化铝', value: 28, color: '#6366F1' },
  { name: '原铝', value: 20, color: '#06B6D4' },
  { name: '废铝/回收', value: 10, color: '#10B981' },
];

export const productLabels: Record<ProductType, { label: string; color: string }> = {
  bauxite: { label: '铝土矿', color: '#F59E0B' },
  alumina: { label: '氧化铝', color: '#6366F1' },
  primary: { label: '原铝', color: '#06B6D4' },
  scrap: { label: '废铝', color: '#10B981' },
};

export const currentYear = 2024;
export const availableYears = [2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024];

// --- Map Flow Details for D3 TradeMap ---
export interface MapFlowDetail {
  id: string;
  reporter: string;
  partner: string;
  reporterMapName: string;
  partnerMapName: string;
  commodity: string;
  cmdCode: string;
  year: number;
  value: number;
  weight: number;
  quantity: number;
  quantityUnit: string;
  reporterShare: number;
  partnerShare: number;
}

export const mapFlowDetails: MapFlowDetail[] = [
  {
    id: "aus-chn-alumina-2024",
    reporter: "澳大利亚",
    partner: "中国",
    reporterMapName: "Australia",
    partnerMapName: "China",
    commodity: "氧化铝",
    cmdCode: "281820",
    year: 2024,
    value: 18.6,
    weight: 24.8,
    quantity: 24.8,
    quantityUnit: "Mt",
    reporterShare: 31.4,
    partnerShare: 18.2,
  },
  {
    id: "can-usa-unwrought-2024",
    reporter: "加拿大",
    partner: "美国",
    reporterMapName: "Canada",
    partnerMapName: "United States of America",
    commodity: "原铝",
    cmdCode: "760110",
    year: 2024,
    value: 13.4,
    weight: 3.6,
    quantity: 3.6,
    quantityUnit: "Mt",
    reporterShare: 22.6,
    partnerShare: 9.8,
  },
  {
    id: "uae-usa-unwrought-2024",
    reporter: "阿联酋",
    partner: "美国",
    reporterMapName: "United Arab Emirates",
    partnerMapName: "United States of America",
    commodity: "原铝",
    cmdCode: "760110",
    year: 2024,
    value: 14.2,
    weight: 4.1,
    quantity: 4.1,
    quantityUnit: "Mt",
    reporterShare: 27.9,
    partnerShare: 10.4,
  },
  {
    id: "ind-ita-scrap-2024",
    reporter: "印度",
    partner: "意大利",
    reporterMapName: "India",
    partnerMapName: "Italy",
    commodity: "废铝",
    cmdCode: "760200",
    year: 2024,
    value: 9.8,
    weight: 2.9,
    quantity: 2.9,
    quantityUnit: "Mt",
    reporterShare: 16.8,
    partnerShare: 13.7,
  },
  {
    id: "rus-deu-sheet-2024",
    reporter: "俄罗斯",
    partner: "德国",
    reporterMapName: "Russia",
    partnerMapName: "Germany",
    commodity: "板材、片材与带材",
    cmdCode: "760612",
    year: 2024,
    value: 8.6,
    weight: 1.7,
    quantity: 1.7,
    quantityUnit: "Mt",
    reporterShare: 14.2,
    partnerShare: 8.3,
  },
  {
    id: "mys-tha-foil-2023",
    reporter: "Malaysia",
    partner: "Thailand",
    reporterMapName: "Malaysia",
    partnerMapName: "Thailand",
    commodity: "Aluminium foil",
    cmdCode: "760711",
    year: 2023,
    value: 4.7,
    weight: 0.62,
    quantity: 0.62,
    quantityUnit: "Mt",
    reporterShare: 11.2,
    partnerShare: 7.5,
  },
];

// --- Real Data Integration from Excel ---
export { loadAluminumCarbonData, getAvailableYears, getUniqueLocations, getProductionDataByYear, getTradeDataByYear, getBilateralFlowsByYear, getAllTable1Data, getAllTable2Data, getAllTable3Data, getAllTable4Data, getAllTable5Data, getAllTable6Data, getLocationCodeToNameMap } from './aluminum-data';
export type { AluminumCarbonEmissionsData, ProductionConsumptionData, TradeEmissionsData, ProductionStructureData, ConsumptionStructureData, ExportStructureData, BilateralExportData } from './aluminum-data';
