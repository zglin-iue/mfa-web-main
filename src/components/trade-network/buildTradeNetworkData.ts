import { ISO3_TO_LABEL } from "@/lib/iso3-labels";

export interface BilateralTradeRow {
  year: number;
  exporter_location_code: string;
  importer_location_code: string;
  "product_id / sector": string;
  product_id_sector?: string;
  export_qty_eq_t: number;
  embodied_exports_kgco2e: number;
}

export type TradeColorMode = "region" | "role" | "sector";

export interface TradeNetworkNode {
  id: string;
  label: string;
  region: TradeRegion;
  role: TradeRole;
  dominantSector: string;
  exportValue: number;
  importValue: number;
  totalValue: number;
  netValue: number;
  degree: number;
  val: number;
  x?: number;
  y?: number;
  z?: number;
}

export interface TradeNetworkLink {
  source: string | TradeNetworkNode;
  target: string | TradeNetworkNode;
  value: number;
  quantity: number;
  dominantSector: string;
  sectorBreakdown: Array<{ sector: string; value: number }>;
}

export interface TradeNetworkStats {
  countryCount: number;
  routeCount: number;
  renderedRouteCount: number;
  totalValue: number;
  topExporter: string;
  topImporter: string;
  topRoute: string;
  topRouteValue: number;
  density: number;
  sectors: Array<{ sector: string; value: number }>;
  groups: Array<{ key: string; label: string; color: string; count: number }>;
}

export interface TradeNetworkData {
  nodes: TradeNetworkNode[];
  links: TradeNetworkLink[];
  stats: TradeNetworkStats;
}

export const SECTOR_LABELS: Record<string, string> = {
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

export const REGION_COLORS = {
  apac: "#58C7B2",
  europe: "#6E8FE8",
  northAmerica: "#E0B75E",
  middleEast: "#D58A4A",
  latinAmerica: "#D46AA2",
  africa: "#8DBA6D",
  other: "#9A89C9",
} as const;

export const ROLE_COLORS = {
  exporter: "#F2C96D",
  importer: "#63B7FF",
  hub: "#FFF6D8",
  balanced: "#67C7A5",
} as const;

export const SECTOR_COLORS = [
  "#D4A853",
  "#58C7B2",
  "#6E8FE8",
  "#D58A4A",
  "#D46AA2",
  "#8DBA6D",
  "#67B7DC",
  "#9A89C9",
  "#DAD2B8",
];

export type TradeRegion = keyof typeof REGION_COLORS;
export type TradeRole = keyof typeof ROLE_COLORS;

const REGION_LABELS: Record<TradeRegion, string> = {
  apac: "亚太",
  europe: "欧洲",
  northAmerica: "北美",
  middleEast: "中东",
  latinAmerica: "拉美",
  africa: "非洲",
  other: "其他",
};

const APAC = new Set([
  "AUS", "BGD", "BRN", "BTN", "CHN", "FJI", "HKG", "IDN", "IND", "JPN", "KHM",
  "KOR", "LAO", "LKA", "MAC", "MMR", "MNG", "MYS", "NPL", "NZL", "PAK", "PHL",
  "PNG", "SGP", "THA", "TLS", "VNM",
]);
const EUROPE = new Set([
  "ALB", "AND", "AUT", "BEL", "BGR", "BIH", "BLR", "CHE", "CYP", "CZE", "DEU",
  "DNK", "ESP", "EST", "FIN", "FRA", "GBR", "GRC", "HRV", "HUN", "IRL", "ISL",
  "ITA", "LTU", "LUX", "LVA", "MDA", "MKD", "MLT", "MNE", "NLD", "NOR", "POL",
  "PRT", "ROU", "RUS", "SRB", "SVK", "SVN", "SWE", "UKR", "EUA",
]);
const NORTH_AMERICA = new Set(["CAN", "MEX", "USA", "BMU", "GRL"]);
const MIDDLE_EAST = new Set([
  "ARE", "BHR", "IRN", "IRQ", "ISR", "JOR", "KWT", "LBN", "OMN", "PSE", "QAT",
  "SAU", "SYR", "TUR", "YEM", "MEA",
]);
const LATIN_AMERICA = new Set([
  "ARG", "BOL", "BRA", "CHL", "COL", "CRI", "CUB", "DOM", "ECU", "GTM", "HND",
  "JAM", "NIC", "PAN", "PER", "PRY", "SLV", "SUR", "TTO", "URY", "VEN",
]);
const AFRICA = new Set([
  "AGO", "BEN", "BFA", "BWA", "CAF", "CIV", "CMR", "COD", "COG", "DZA", "EGY",
  "ETH", "GAB", "GHA", "GIN", "KEN", "MAR", "MOZ", "NAM", "NGA", "SEN", "TUN",
  "TZA", "ZAF", "ZMB", "ZWE",
]);

function getRegion(iso3: string): TradeRegion {
  if (APAC.has(iso3)) return "apac";
  if (EUROPE.has(iso3)) return "europe";
  if (NORTH_AMERICA.has(iso3)) return "northAmerica";
  if (MIDDLE_EAST.has(iso3)) return "middleEast";
  if (LATIN_AMERICA.has(iso3)) return "latinAmerica";
  if (AFRICA.has(iso3)) return "africa";
  return "other";
}

function getRole(exportValue: number, importValue: number): TradeRole {
  const total = exportValue + importValue;
  if (total <= 0) return "balanced";
  const netRatio = (exportValue - importValue) / total;
  if (exportValue > 0 && importValue > 0 && Math.abs(netRatio) < 0.25) return "hub";
  if (netRatio >= 0.25) return "exporter";
  if (netRatio <= -0.25) return "importer";
  return "balanced";
}

function sectorLabel(sector: string): string {
  return SECTOR_LABELS[sector] ?? sector;
}

export function getNodeColor(node: TradeNetworkNode, mode: TradeColorMode, sectorRank: Map<string, number>) {
  if (mode === "region") return REGION_COLORS[node.region];
  if (mode === "role") return ROLE_COLORS[node.role];
  return SECTOR_COLORS[(sectorRank.get(node.dominantSector) ?? 8) % SECTOR_COLORS.length];
}

export function getLegendGroups(
  nodes: TradeNetworkNode[],
  mode: TradeColorMode,
  sectorRank: Map<string, number>,
) {
  const counts = new Map<string, number>();
  for (const node of nodes) {
    const key = mode === "region" ? node.region : mode === "role" ? node.role : node.dominantSector;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  if (mode === "region") {
    return (Object.keys(REGION_COLORS) as TradeRegion[]).map((key) => ({
      key,
      label: REGION_LABELS[key],
      color: REGION_COLORS[key],
      count: counts.get(key) ?? 0,
    })).filter((group) => group.count > 0);
  }

  if (mode === "role") {
    const labels: Record<TradeRole, string> = {
      exporter: "净出口主导",
      importer: "净进口主导",
      hub: "双向枢纽",
      balanced: "均衡节点",
    };
    return (Object.keys(ROLE_COLORS) as TradeRole[]).map((key) => ({
      key,
      label: labels[key],
      color: ROLE_COLORS[key],
      count: counts.get(key) ?? 0,
    })).filter((group) => group.count > 0);
  }

  return Array.from(counts.entries())
    .sort((a, b) => {
      const rankA = sectorRank.get(a[0]) ?? 99;
      const rankB = sectorRank.get(b[0]) ?? 99;
      return rankA - rankB;
    })
    .slice(0, 8)
    .map(([key, count]) => ({
      key,
      label: sectorLabel(key),
      color: SECTOR_COLORS[(sectorRank.get(key) ?? 8) % SECTOR_COLORS.length],
      count,
    }));
}

export function formatCarbon(value: number) {
  const abs = Math.abs(value);
  if (abs >= 1e12) return `${(value / 1e12).toFixed(2)}万亿 kgCO2e`;
  if (abs >= 1e8) return `${(value / 1e8).toFixed(2)}亿 kgCO2e`;
  if (abs >= 1e4) return `${(value / 1e4).toFixed(2)}万 kgCO2e`;
  return `${value.toFixed(0)} kgCO2e`;
}

export function buildTradeNetworkData(
  rows: BilateralTradeRow[],
  topLinkCount: number,
): TradeNetworkData {
  const linkMap = new Map<string, TradeNetworkLink>();
  const nodeMap = new Map<string, Omit<TradeNetworkNode, "role" | "val">>();
  const sectorTotals = new Map<string, number>();
  const nodeSectorTotals = new Map<string, Map<string, number>>();

  for (const row of rows) {
    const source = row.exporter_location_code;
    const target = row.importer_location_code;
    const value = Number(row.embodied_exports_kgco2e) || 0;
    const quantity = Number(row.export_qty_eq_t) || 0;
    const sector = row["product_id / sector"] || row.product_id_sector || "Others";
    if (!source || !target || source === target || value <= 0) continue;

    const key = `${source}>${target}`;
    const existing = linkMap.get(key);
    if (existing) {
      existing.value += value;
      existing.quantity += quantity;
      const found = existing.sectorBreakdown.find((item) => item.sector === sector);
      if (found) found.value += value;
      else existing.sectorBreakdown.push({ sector, value });
    } else {
      linkMap.set(key, {
        source,
        target,
        value,
        quantity,
        dominantSector: sector,
        sectorBreakdown: [{ sector, value }],
      });
    }

    sectorTotals.set(sector, (sectorTotals.get(sector) ?? 0) + value);

    if (!nodeMap.has(source)) {
      nodeMap.set(source, {
        id: source,
        label: ISO3_TO_LABEL[source] ?? source,
        region: getRegion(source),
        dominantSector: sector,
        exportValue: 0,
        importValue: 0,
        totalValue: 0,
        netValue: 0,
        degree: 0,
      });
    }
    if (!nodeMap.has(target)) {
      nodeMap.set(target, {
        id: target,
        label: ISO3_TO_LABEL[target] ?? target,
        region: getRegion(target),
        dominantSector: sector,
        exportValue: 0,
        importValue: 0,
        totalValue: 0,
        netValue: 0,
        degree: 0,
      });
    }

    const sourceNode = nodeMap.get(source)!;
    const targetNode = nodeMap.get(target)!;
    sourceNode.exportValue += value;
    targetNode.importValue += value;

    for (const iso3 of [source, target]) {
      const bySector = nodeSectorTotals.get(iso3) ?? new Map<string, number>();
      bySector.set(sector, (bySector.get(sector) ?? 0) + value);
      nodeSectorTotals.set(iso3, bySector);
    }
  }

  const links = Array.from(linkMap.values()).map((link) => {
    link.sectorBreakdown.sort((a, b) => b.value - a.value);
    return { ...link, dominantSector: link.sectorBreakdown[0]?.sector ?? link.dominantSector };
  }).sort((a, b) => b.value - a.value);

  const renderedLinks = links.slice(0, topLinkCount);
  const degreeMap = new Map<string, number>();
  for (const link of renderedLinks) {
    const source = link.source as string;
    const target = link.target as string;
    degreeMap.set(source, (degreeMap.get(source) ?? 0) + 1);
    degreeMap.set(target, (degreeMap.get(target) ?? 0) + 1);
  }

  const nodes = Array.from(nodeMap.values()).map((node) => {
    const bySector = nodeSectorTotals.get(node.id);
    const dominantSector = bySector
      ? Array.from(bySector.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? node.dominantSector
      : node.dominantSector;
    const totalValue = node.exportValue + node.importValue;
    return {
      ...node,
      dominantSector,
      totalValue,
      netValue: node.exportValue - node.importValue,
      degree: degreeMap.get(node.id) ?? 0,
      role: getRole(node.exportValue, node.importValue),
      val: Math.max(1, Math.log10(totalValue + 10)),
    };
  }).filter((node) => node.degree > 0 || node.totalValue > 0);

  const sectorRank = new Map(
    Array.from(sectorTotals.entries()).sort((a, b) => b[1] - a[1]).map(([sector], index) => [sector, index]),
  );
  const totalValue = links.reduce((sum, link) => sum + link.value, 0);
  const topExporter = [...nodes].sort((a, b) => b.exportValue - a.exportValue)[0]?.id ?? "—";
  const topImporter = [...nodes].sort((a, b) => b.importValue - a.importValue)[0]?.id ?? "—";
  const topRoute = links[0] ? `${links[0].source as string} → ${links[0].target as string}` : "—";
  const density = nodes.length > 1 ? links.length / (nodes.length * (nodes.length - 1)) : 0;

  return {
    nodes,
    links: renderedLinks,
    stats: {
      countryCount: nodes.length,
      routeCount: links.length,
      renderedRouteCount: renderedLinks.length,
      totalValue,
      topExporter,
      topImporter,
      topRoute,
      topRouteValue: links[0]?.value ?? 0,
      density,
      sectors: Array.from(sectorTotals.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([sector, value]) => ({ sector, value })),
      groups: getLegendGroups(nodes, "region", sectorRank),
    },
  };
}

export function getSectorRank(stats: TradeNetworkStats) {
  return new Map(stats.sectors.map((item, index) => [item.sector, index]));
}

export function getSectorLabel(sector: string) {
  return sectorLabel(sector);
}
