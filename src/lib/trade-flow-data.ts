import type { BilateralExportData } from "@/data/aluminum-data";

export interface TradeProductBreakdown {
  qty: number;
  emissions: number;
}

export interface AggregatedTradeFlow {
  exporter: string;
  importer: string;
  totalQty: number;
  totalEmissions: number;
  products: string[];
  productBreakdown: Record<string, TradeProductBreakdown>;
}

export const TRADE_PRODUCT_LABELS: Record<string, string> = {
  AL_BAUXITE: "铝土矿",
  AL_ALUMINA: "氧化铝",
  AL_PRIMARY: "原铝",
  AL_SECONDARY: "再生铝",
  AL_SCRAP_NEW: "新废铝",
  AL_SCRAP_OLD: "旧废铝",
  AL_SEMI_CAST: "铝铸件",
  AL_SEMI_EXTRUDED: "铝挤压材",
  AL_SEMI_SHEET: "铝板片带材",
  AL_SEMI_FOIL: "铝箔",
  AL_SEMI_FORGING: "铝锻件",
  AL_SEMI_WIRE: "铝线材",
  AL_SEMI_CONDUCTOR: "铝导体",
  AL_SEMI_POWDER: "铝粉",
  "Machinery Equipment": "机械设备",
  "Electrical Engineering": "电气设备",
  Transportation: "交通运输",
  "Building Construction": "建筑业",
  "Consumer Durables": "耐用消费品",
  "Containers Packaging": "容器包装",
  Others: "其他",
};

export function aggregateBilateralTradeFlows(
  rows: BilateralExportData[],
  options: {
    year?: number | null;
    excludedCountries?: ReadonlySet<string>;
  } = {},
): AggregatedTradeFlow[] {
  const { year = null, excludedCountries = new Set<string>() } = options;
  const byPair = new Map<string, AggregatedTradeFlow>();

  rows.forEach((row) => {
    const exporter = row.exporter_location_code;
    const importer = row.importer_location_code;
    if (
      (year !== null && row.year !== year) ||
      excludedCountries.has(exporter) ||
      excludedCountries.has(importer)
    ) {
      return;
    }

    const product = row["product_id / sector"] || "Others";
    const key = `${exporter}|${importer}`;
    const qty = Number.isFinite(row.export_qty_eq_t) ? row.export_qty_eq_t : 0;
    const emissions = Number.isFinite(row.embodied_exports_kgco2e)
      ? row.embodied_exports_kgco2e
      : 0;
    const flow = byPair.get(key);

    if (flow) {
      flow.totalQty += qty;
      flow.totalEmissions += emissions;
      if (!flow.products.includes(product)) flow.products.push(product);
      const breakdown = flow.productBreakdown[product] || { qty: 0, emissions: 0 };
      breakdown.qty += qty;
      breakdown.emissions += emissions;
      flow.productBreakdown[product] = breakdown;
      return;
    }

    byPair.set(key, {
      exporter,
      importer,
      totalQty: qty,
      totalEmissions: emissions,
      products: [product],
      productBreakdown: { [product]: { qty, emissions } },
    });
  });

  return Array.from(byPair.values());
}
