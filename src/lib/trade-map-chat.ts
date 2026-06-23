import { readFile } from "node:fs/promises";
import path from "node:path";
import { ISO3_TO_LABEL } from "@/lib/iso3-labels";

type BilateralExportData = {
  year: number;
  exporter_location_code: string;
  importer_location_code: string;
  "product_id / sector": string;
  export_qty_eq_t: number;
  embodied_exports_kgco2e: number;
};

type ExportStructureData = {
  year: number;
  location_code: string;
  "product_id / sector": string;
  export_qty_eq_t: number;
  embodied_exports_kgco2e: number;
};

type ProductionConsumptionYearData = {
  year: number;
  location_code: string;
  production_based_emissions_kgco2e: number;
  consumption_based_emissions_kgco2e: number;
  cons_minus_prod_kgco2e: number;
};

type ProductionStructureData = {
  year: number;
  location_code: string;
  product_id: string;
  production_qty_eq_t: number;
  production_based_emissions_kgco2e: number;
};

type ConsumptionStructureData = {
  year: number;
  location_code: string;
  source_product_id: string;
  supporting_product_qty_eq_t: number;
  consumption_based_emissions_kgco2e: number;
};

type TradeEmissionsData = {
  year: number;
  location_code: string;
  embodied_exports_kgco2e: number;
  embodied_imports_kgco2e: number;
  net_embodied_exports_kgco2e: number;
};

type AluminumCarbonEmissionsData = {
  table1_prod_cons_year: ProductionConsumptionYearData[];
  table2_trade_year: TradeEmissionsData[];
  table3_prod_structure_year: ProductionStructureData[];
  table4_cons_structure_year: ConsumptionStructureData[];
  table5_export_structure_year: ExportStructureData[];
  table6_bilateral_export_year: BilateralExportData[];
};

type AgentPairYearProductStat = PairYearStat & {
  product: string;
};

type CountryYearProductStat = {
  year: number;
  location: string;
  product: string;
  exportsKg: number;
  exportQuantityTons: number;
};

type CountryExportYearStat = {
  year: number;
  location: string;
  exportsKg: number;
  exportQuantityTons: number;
};

type CountryTradeQuantityYearStat = {
  year: number;
  location: string;
  exportQuantityTons: number;
  importQuantityTons: number;
};

type CountryProdConsYearStat = {
  year: number;
  location: string;
  productionKg: number;
  consumptionKg: number;
  consMinusProdKg: number;
};

type CountryProductionProductStat = {
  year: number;
  location: string;
  product: string;
  productionKg: number;
};

type CountryConsumptionProductStat = {
  year: number;
  location: string;
  product: string;
  consumptionKg: number;
};

type AgentTradeMapIndex = {
  countryProdConsYearStats?: CountryProdConsYearStat[];
  countryProductionProductStats?: CountryProductionProductStat[];
  countryConsumptionProductStats?: CountryConsumptionProductStat[];
  pairYearTotals: PairYearStat[];
  pairYearProductTotals: AgentPairYearProductStat[];
  countryYearProductTotals?: CountryYearProductStat[];
  countryTradeYearStats: CountryTradeYearStat[];
  yearRange: [number, number];
};

type Metric = "emissions" | "quantity";
type DataField =
  | "production"
  | "consumption"
  | "consMinusProd"
  | "exports"
  | "imports"
  | "netExports"
  | "bilateral";

type PairYearStat = {
  year: number;
  exporter: string;
  importer: string;
  emissionsKg: number;
  quantityTons: number;
};

type ProductStat = {
  product: string;
  emissionsKg: number;
  quantityTons: number;
};

type CountryTradeYearStat = {
  year: number;
  location: string;
  exportsKg: number;
  importsKg: number;
  netExportsKg: number;
};

type ComputedTradeDataset = {
  pairYearStats: PairYearStat[];
  countryTradeYearStats: CountryTradeYearStat[];
  countryExportYearStats: CountryExportYearStat[];
  countryTradeQuantityYearStats: CountryTradeQuantityYearStat[];
  countryProdConsYearStats: CountryProdConsYearStat[];
  countryProductionProductStats: CountryProductionProductStat[];
  countryConsumptionProductStats: CountryConsumptionProductStat[];
  countryYearProductStats: CountryYearProductStat[];
  pairYearProducts: Map<string, Map<string, ProductStat>>;
  yearRange: [number, number];
};

export type EvidenceBlock = {
  title: string;
  summary: string;
  sourceTable?: string | string[];
  data: Record<string, unknown>;
};

const FIELD_GLOSSARY = {
  production_based_emissions_kgco2e: "生产端碳排放",
  consumption_based_emissions_kgco2e: "消费端碳排放",
  cons_minus_prod_kgco2e: "消费端减生产端差值",
  embodied_exports_kgco2e: "出口端隐含碳排放",
  embodied_imports_kgco2e: "进口端隐含碳排放",
  net_embodied_exports_kgco2e: "净出口隐含碳排放",
  export_qty_eq_t: "出口量",
  production_qty_eq_t: "生产量",
  supporting_product_qty_eq_t: "消费支撑量",
  location_code: "国家或地区代码",
  exporter_location_code: "出口方国家或地区代码",
  importer_location_code: "进口方国家或地区代码",
  "product_id / sector": "产品或部门",
  product_id: "产品",
  source_product_id: "来源产品",
  year: "年份",
} as const;

const TABLE_MEANING = {
  table1_prod_cons_year: "国家年度生产端/消费端碳排放汇总表",
  table2_trade_year: "国家年度进出口隐含碳排放汇总表",
  table3_prod_structure_year: "国家年度生产结构表",
  table4_cons_structure_year: "国家年度消费结构表",
  table5_export_structure_year: "国家年度出口结构表",
  table6_bilateral_export_year: "双边出口流向与出口量/隐含碳排放明细表",
} as const;

const ALL_SOURCE_TABLES = Object.keys(TABLE_MEANING);

const METRIC_GLOSSARY = {
  emissions: "碳排放口径，单位通常为 kgCO2e，经格式化后会显示为吨/万吨/亿吨。",
  quantity: "数量口径，表示实物量，核心字段是 export_qty_eq_t，单位为吨。",
} as const;

export type TradeMapChatAnalysis = {
  intent: string;
  parsed: {
    countries: string[];
    years: number[];
    metric: Metric;
    field: DataField;
    mode: "directional" | "between" | "country" | "global";
    products: string[];
  };
  evidence: EvidenceBlock[];
  fallbackAnswer: string;
};

export type TradeMapChartPayload = {
  type: "bar" | "line";
  title: string;
  subtitle?: string;
  unit: string;
  categories: string[];
  series: ChartSeries[];
  option: Record<string, unknown>;
};

type RawYearValue = {
  year: number;
  value: number;
};

type RawNamedValue = {
  key: string;
  label: string;
  value: number;
};

let datasetCache: Promise<ComputedTradeDataset> | null = null;

const DOMAIN_KEYWORDS = [
  "贸易",
  "碳",
  "排放",
  "生产",
  "消费",
  "差值",
  "隐含",
  "出口",
  "进口",
  "净出口",
  "双边",
  "流向",
  "国家",
  "年份",
  "峰值",
  "总量",
  "数据",
  "地图",
  "产品",
  "部门",
  "co2",
  "emission",
  "export",
  "import",
  "trade",
  "carbon",
];

const COUNTRY_ALIAS_EXTRAS: Record<string, string[]> = {
  CHN: ["china", "prc", "中国大陆", "中国"],
  USA: ["united states", "us", "u.s.", "u.s.a.", "america", "美国", "中美里的美"],
  GBR: ["uk", "u.k.", "britain", "england", "英国"],
  DEU: ["germany", "德国"],
  JPN: ["japan", "日本"],
  KOR: ["south korea", "korea", "韩国"],
  RUS: ["russia", "俄罗斯"],
  CAN: ["canada", "加拿大"],
  AUS: ["australia", "澳大利亚"],
  IND: ["india", "印度"],
  FRA: ["france", "法国"],
  ITA: ["italy", "意大利"],
};

const PAIR_ALIASES: Array<{ alias: string; countries: [string, string] }> = [
  { alias: "中美", countries: ["CHN", "USA"] },
  { alias: "美中", countries: ["USA", "CHN"] },
  { alias: "中日", countries: ["CHN", "JPN"] },
  { alias: "中俄", countries: ["CHN", "RUS"] },
  { alias: "中欧", countries: ["CHN", "EUA"] },
];

const PRODUCT_LABELS: Record<string, string> = {
  AL_ALUMINA: "氧化铝",
  AL_BAUXITE: "铝土矿",
  AL_PRIMARY: "原铝",
  AL_SEMI_CONDUCTOR: "半成品导体",
  AL_SEMI_EXTRUDED: "挤压铝材",
  AL_SEMI_FOIL: "铝箔",
  AL_SEMI_FORGING: "锻造铝材",
  AL_SEMI_POWDER: "铝粉",
  AL_SEMI_SHEET: "铝板带",
  AL_SEMI_WIRE: "铝线",
  "Machinery Equipment": "机械设备",
  "Electrical Engineering": "电气设备",
  Transportation: "交通运输",
  "Building Construction": "建筑业",
  "Consumer Durables": "耐用消费品",
  "Containers Packaging": "容器包装",
  Others: "其他",
};

const PRODUCT_ALIAS_EXTRAS: Record<string, string[]> = {
  AL_ALUMINA: ["alumina", "氧化铝"],
  AL_BAUXITE: ["bauxite", "铝土矿", "铝矿"],
  AL_PRIMARY: ["primary aluminium", "primary aluminum", "原铝", "电解铝"],
  AL_SEMI_CONDUCTOR: ["conductor", "导体", "导线"],
  AL_SEMI_EXTRUDED: ["extruded", "挤压", "型材", "挤压铝材"],
  AL_SEMI_FOIL: ["foil", "铝箔"],
  AL_SEMI_FORGING: ["forging", "锻造", "锻件", "锻造铝材"],
  AL_SEMI_POWDER: ["powder", "铝粉"],
  AL_SEMI_SHEET: ["sheet", "板带", "铝板", "铝板带"],
  AL_SEMI_WIRE: ["wire", "铝线", "线材"],
  "Building Construction": ["building construction", "建筑", "建筑业", "建筑部门", "建造"],
  "Consumer Durables": ["consumer durables", "耐用消费品", "消费品", "耐用品"],
  "Containers Packaging": ["containers packaging", "包装", "容器包装", "包装部门"],
  "Electrical Engineering": ["electrical engineering", "电气", "电气设备", "电气工程", "电子电气"],
  "Machinery Equipment": ["machinery equipment", "机械", "机械设备", "设备", "机器设备"],
  Others: ["others", "其他"],
  Transportation: ["transportation", "transport", "traffic", "交通", "交通部门", "交通运输", "运输", "运输业", "运输部门"],
};

const AGGREGATE_LOCATION_CODES = new Set(["ROW", "MEA", "EUA", "ROA"]);

const MAX_RANKING_ITEMS = 10;
const MAX_COUNTRY_LIST_ITEMS = 250;

function formatChineseMassFromKg(num: number) {
  const tons = num / 1000;
  if (tons >= 1e8) return `${(tons / 1e8).toFixed(1)}亿吨`;
  if (tons >= 1e4) return `${(tons / 1e4).toFixed(1)}万吨`;
  if (tons >= 1e3) return `${(tons / 1e3).toFixed(1)}千吨`;
  return `${tons.toFixed(1)}吨`;
}

function formatQuantity(num: number) {
  if (num >= 1e8) return `${(num / 1e8).toFixed(1)}亿吨`;
  if (num >= 1e4) return `${(num / 1e4).toFixed(1)}万吨`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)}千吨`;
  return `${num.toFixed(1)}吨`;
}

function getCountryDisplayName(iso3: string) {
  return ISO3_TO_LABEL[iso3] || iso3;
}

function normalizeQuestion(input: string) {
  return input.toLowerCase().replace(/\s+/g, "");
}

function normalizeAlias(input: string) {
  return input.toLowerCase().replace(/[\s_\-/（）()]+/g, "");
}

function getCountryAliases() {
  const aliasToIso = new Map<string, string>();
  for (const [iso3, label] of Object.entries(ISO3_TO_LABEL)) {
    aliasToIso.set(label.toLowerCase(), iso3);
  }
  for (const [iso3, aliases] of Object.entries(COUNTRY_ALIAS_EXTRAS)) {
    for (const alias of aliases) {
      aliasToIso.set(alias.toLowerCase().replace(/\s+/g, ""), iso3);
    }
  }
  return [...aliasToIso.entries()].sort((a, b) => b[0].length - a[0].length);
}

const COUNTRY_ALIASES = getCountryAliases();

function getProductAliases() {
  const aliases = new Map<string, string>();
  for (const [product, label] of Object.entries(PRODUCT_LABELS)) {
    aliases.set(normalizeAlias(product), product);
    aliases.set(normalizeAlias(label), product);
  }
  for (const [product, productAliases] of Object.entries(PRODUCT_ALIAS_EXTRAS)) {
    aliases.set(normalizeAlias(product), product);
    for (const alias of productAliases) {
      aliases.set(normalizeAlias(alias), product);
    }
  }
  return [...aliases.entries()].sort((a, b) => b[0].length - a[0].length);
}

const PRODUCT_ALIASES = getProductAliases();

export function isTradeMapDataQuestion(question: string) {
  const normalized = normalizeQuestion(question);
  return DOMAIN_KEYWORDS.some((keyword) => normalized.includes(keyword.toLowerCase().replace(/\s+/g, "")));
}

function asksForCountryCoverage(question: string) {
  return /(哪些国家|哪些地区|有哪些国家|有哪些地区|哪些国家\/地区|国家有哪些|地区有哪些|具有.*国家|有.*出口量.*国家|有.*进口量.*国家)/i.test(question) &&
    !/(排名|排行|前\s*\d+|top\s*\d+|最高|最大|最多|峰值)/i.test(question);
}

function asksForCountriesOnly(question: string) {
  return /国家/i.test(question) && !/(地区|国家\/地区|国家和地区|国家或地区)/i.test(question);
}

function detectCountries(question: string) {
  const normalized = normalizeQuestion(question);

  const countries: string[] = [];

  for (const [alias, iso3] of COUNTRY_ALIASES) {
    if (normalized.includes(alias) && !countries.includes(iso3)) {
      countries.push(iso3);
    }
    if (countries.length >= 6) break;
  }

  if (countries.length < 2) {
    for (const pairAlias of PAIR_ALIASES) {
      if (normalized.includes(pairAlias.alias)) {
        return [...pairAlias.countries];
      }
    }
  }

  return countries;
}

function asksForCountryComparison(question: string) {
  return /(相比|比较|对比|差异|区别|不同|相较| versus | vs\.? |compare)/i.test(question);
}

function detectYears(question: string) {
  const years = [...question.matchAll(/\b(20\d{2}|19\d{2})\b/g)].map((match) => Number(match[1]));
  if (!years.length && /(历年|每年|逐年|时间序列|趋势|变化)/.test(question)) {
    return [];
  }
  if (!years.length && /(最高|最大|峰值|最多|top|peak)/i.test(question) && /(哪一年|哪个年份|哪年|year)/i.test(question)) {
    return [];
  }
  return Array.from(new Set(years));
}

function detectMetric(question: string): Metric {
  if (/(吨|数量|quantity|qty|出口量|贸易量)/i.test(question)) return "quantity";
  if (/(碳|排放|co2|emission)/i.test(question)) return "emissions";
  return "emissions";
}

function detectDataField(question: string): DataField {
  if (/(进出口|进口和出口|出口和进口|无论进口端还是出口端|无论出口端还是进口端|双向|同时.*进口.*出口|同时.*出口.*进口)/i.test(question)) return "bilateral";
  if (/(消费端生产差值|生产消费差值|消费生产差值|差值|差额)/i.test(question)) return "consMinusProd";
  if (/(净出口|净流出|netexport)/i.test(normalizeAlias(question))) return "netExports";
  if (/(生产端|生产侧|production)/i.test(question)) return "production";
  if (/(消费端|消费侧|consumption)/i.test(question)) return "consumption";
  if (/(进口|imports?|import)/i.test(question)) return "imports";
  if (/(出口|exports?|export)/i.test(question)) return "exports";
  return "bilateral";
}

function detectTopN(question: string) {
  const match = question.match(/前\s*(\d{1,2})|top\s*(\d{1,2})/i);
  const parsed = Number(match?.[1] || match?.[2] || 0);
  if (!parsed && asksForCountryCoverage(question)) return MAX_COUNTRY_LIST_ITEMS;
  return parsed ? Math.min(parsed, MAX_RANKING_ITEMS) : 5;
}

function asksForRanking(question: string) {
  return /(排名|排行|前\s*\d+|top\s*\d+|哪个国家.*最高|哪.*国家.*最高|哪个地区.*最高|哪些国家|哪些地区|有哪些国家|有哪些地区|哪些产品|哪些部门|哪些行业|最高的国家|最高的地区|最高的产品|最高的部门|最高的行业|行业.*最高|部门.*最高|产品.*最高)/i.test(question);
}

function asksForProductOrSectorRanking(question: string) {
  return /(行业|部门|产品|类别|分类|sector|industry|product|category)/i.test(question) &&
    !/(国家|地区|country|region)/i.test(question);
}

function userUsedUnsupportedIndustryTerm(question: string) {
  return /(行业|产业|industry)/i.test(question);
}

function detectProducts(question: string) {
  const normalized = normalizeAlias(question);
  const products: string[] = [];

  for (const [alias, product] of PRODUCT_ALIASES) {
    if (alias && normalized.includes(alias) && !products.includes(product)) {
      products.push(product);
    }
  }

  return products;
}

function detectDirectionalMode(question: string) {
  if (/(出口|进口|export|import)/i.test(question)) return "directional";
  if (/(之间|双边|互相)/.test(question)) return "between";
  if (/(对|向|出口到|进口自|from|to)/i.test(question)) return "directional";
  return null;
}

function detectDirectionalCountries(question: string, countries: string[]) {
  if (countries.length < 2) return countries;

  const normalized = normalizeQuestion(question);
  const [first, second] = countries;
  const firstName = normalizeQuestion(getCountryDisplayName(first));
  const secondName = normalizeQuestion(getCountryDisplayName(second));

  const firstExportsSecond = [
    `${firstName}出口${secondName}`,
    `${firstName}出口到${secondName}`,
    `${firstName}对${secondName}出口`,
    `${firstName}向${secondName}出口`,
    `${secondName}从${firstName}进口`,
    `${secondName}进口自${firstName}`,
  ];
  if (firstExportsSecond.some((pattern) => normalized.includes(pattern))) {
    return [first, second];
  }

  const secondExportsFirst = [
    `${secondName}出口${firstName}`,
    `${secondName}出口到${firstName}`,
    `${secondName}对${firstName}出口`,
    `${secondName}向${firstName}出口`,
    `${firstName}从${secondName}进口`,
    `${firstName}进口自${secondName}`,
  ];
  if (secondExportsFirst.some((pattern) => normalized.includes(pattern))) {
    return [second, first];
  }

  return countries;
}

function getPairKey(exporter: string, importer: string, year: number) {
  return `${exporter}|${importer}|${year}`;
}

function buildCountryExportYearStats(pairYearStats: PairYearStat[]) {
  const countryYearMap = new Map<string, CountryExportYearStat>();

  for (const row of pairYearStats) {
    const key = `${row.exporter}|${row.year}`;
    const current = countryYearMap.get(key) || {
      year: row.year,
      location: row.exporter,
      exportsKg: 0,
      exportQuantityTons: 0,
    };
    current.exportsKg += row.emissionsKg;
    current.exportQuantityTons += row.quantityTons;
    countryYearMap.set(key, current);
  }

  return [...countryYearMap.values()].sort((a, b) =>
    a.location.localeCompare(b.location) || a.year - b.year,
  );
}

function buildCountryTradeQuantityYearStats(pairYearStats: PairYearStat[]) {
  const countryYearMap = new Map<string, CountryTradeQuantityYearStat>();

  for (const row of pairYearStats) {
    const exportKey = `${row.exporter}|${row.year}`;
    const exportCurrent = countryYearMap.get(exportKey) || {
      year: row.year,
      location: row.exporter,
      exportQuantityTons: 0,
      importQuantityTons: 0,
    };
    exportCurrent.exportQuantityTons += row.quantityTons;
    countryYearMap.set(exportKey, exportCurrent);

    const importKey = `${row.importer}|${row.year}`;
    const importCurrent = countryYearMap.get(importKey) || {
      year: row.year,
      location: row.importer,
      exportQuantityTons: 0,
      importQuantityTons: 0,
    };
    importCurrent.importQuantityTons += row.quantityTons;
    countryYearMap.set(importKey, importCurrent);
  }

  return [...countryYearMap.values()].sort((a, b) =>
    a.location.localeCompare(b.location) || a.year - b.year,
  );
}

function buildComputedDatasetFromAgentIndex(index: AgentTradeMapIndex): ComputedTradeDataset {
  const productMap = new Map<string, Map<string, ProductStat>>();

  for (const row of index.pairYearProductTotals) {
    const pairKey = getPairKey(row.exporter, row.importer, row.year);
    const productStats = productMap.get(pairKey) || new Map<string, ProductStat>();
    productStats.set(row.product, {
      product: row.product,
      emissionsKg: row.emissionsKg,
      quantityTons: row.quantityTons,
    });
    productMap.set(pairKey, productStats);
  }

  const countryYearProductStats = index.countryYearProductTotals || [];

  return {
    pairYearStats: index.pairYearTotals,
    countryTradeYearStats: index.countryTradeYearStats,
    countryExportYearStats: buildCountryExportYearStats(index.pairYearTotals),
    countryTradeQuantityYearStats: buildCountryTradeQuantityYearStats(index.pairYearTotals),
    countryProdConsYearStats: index.countryProdConsYearStats || [],
    countryProductionProductStats: index.countryProductionProductStats || [],
    countryConsumptionProductStats: index.countryConsumptionProductStats || [],
    countryYearProductStats,
    pairYearProducts: productMap,
    yearRange: index.yearRange,
  };
}

async function tryLoadAgentIndex() {
  try {
    const raw = await readFile(
      path.join(process.cwd(), "public/data/trade-map-agent-index.json"),
      "utf8",
    );
    return buildComputedDatasetFromAgentIndex(JSON.parse(raw) as AgentTradeMapIndex);
  } catch {
    return null;
  }
}

async function loadComputedDataset(): Promise<ComputedTradeDataset> {
  if (!datasetCache) {
    datasetCache = (async () => {
      const indexed = await tryLoadAgentIndex();
      if (indexed) return indexed;

      const raw = await readFile(
        path.join(process.cwd(), "public/data/al-carbon-emissions.json"),
        "utf8",
      );
      const data = JSON.parse(raw) as AluminumCarbonEmissionsData;

      const pairYearMap = new Map<string, PairYearStat>();
      const productMap = new Map<string, Map<string, ProductStat>>();
      const countryYearProductMap = new Map<string, CountryYearProductStat>();
      const countryProdConsYearMap = new Map<string, CountryProdConsYearStat>();
      const countryProductionProductMap = new Map<string, CountryProductionProductStat>();
      const countryConsumptionProductMap = new Map<string, CountryConsumptionProductStat>();

      for (const row of data.table6_bilateral_export_year) {
        const pairKey = getPairKey(row.exporter_location_code, row.importer_location_code, row.year);
        const currentPair = pairYearMap.get(pairKey) || {
          year: row.year,
          exporter: row.exporter_location_code,
          importer: row.importer_location_code,
          emissionsKg: 0,
          quantityTons: 0,
        };
        currentPair.emissionsKg += row.embodied_exports_kgco2e;
        currentPair.quantityTons += row.export_qty_eq_t;
        pairYearMap.set(pairKey, currentPair);

        const productStats = productMap.get(pairKey) || new Map<string, ProductStat>();
        const productName = row["product_id / sector"];
        const currentProduct = productStats.get(productName) || {
          product: productName,
          emissionsKg: 0,
          quantityTons: 0,
        };
        currentProduct.emissionsKg += row.embodied_exports_kgco2e;
        currentProduct.quantityTons += row.export_qty_eq_t;
        productStats.set(productName, currentProduct);
        productMap.set(pairKey, productStats);
      }

      for (const row of data.table5_export_structure_year || []) {
        const key = `${row.location_code}|${row.year}|${row["product_id / sector"]}`;
        const current = countryYearProductMap.get(key) || {
          year: row.year,
          location: row.location_code,
          product: row["product_id / sector"],
          exportsKg: 0,
          exportQuantityTons: 0,
        };
        current.exportsKg += row.embodied_exports_kgco2e;
        current.exportQuantityTons += row.export_qty_eq_t;
        countryYearProductMap.set(key, current);
      }

      for (const row of data.table1_prod_cons_year || []) {
        const key = `${row.location_code}|${row.year}`;
        countryProdConsYearMap.set(key, {
          year: row.year,
          location: row.location_code,
          productionKg: row.production_based_emissions_kgco2e,
          consumptionKg: row.consumption_based_emissions_kgco2e,
          consMinusProdKg: row.cons_minus_prod_kgco2e,
        });
      }

      for (const row of data.table3_prod_structure_year || []) {
        const key = `${row.location_code}|${row.year}|${row.product_id}`;
        const current = countryProductionProductMap.get(key) || {
          year: row.year,
          location: row.location_code,
          product: row.product_id,
          productionKg: 0,
        };
        current.productionKg += row.production_based_emissions_kgco2e;
        countryProductionProductMap.set(key, current);
      }

      for (const row of data.table4_cons_structure_year || []) {
        const key = `${row.location_code}|${row.year}|${row.source_product_id}`;
        const current = countryConsumptionProductMap.get(key) || {
          year: row.year,
          location: row.location_code,
          product: row.source_product_id,
          consumptionKg: 0,
        };
        current.consumptionKg += row.consumption_based_emissions_kgco2e;
        countryConsumptionProductMap.set(key, current);
      }

      const years = data.table2_trade_year.map((item) => item.year);
      return {
        pairYearStats: [...pairYearMap.values()],
        countryTradeYearStats: data.table2_trade_year.map((row) => ({
          year: row.year,
          location: row.location_code,
          exportsKg: row.embodied_exports_kgco2e,
          importsKg: row.embodied_imports_kgco2e,
          netExportsKg: row.net_embodied_exports_kgco2e,
        })),
        countryExportYearStats: buildCountryExportYearStats([...pairYearMap.values()]),
        countryTradeQuantityYearStats: buildCountryTradeQuantityYearStats([...pairYearMap.values()]),
        countryProdConsYearStats: [...countryProdConsYearMap.values()],
        countryProductionProductStats: [...countryProductionProductMap.values()],
        countryConsumptionProductStats: [...countryConsumptionProductMap.values()],
        countryYearProductStats: [...countryYearProductMap.values()],
        pairYearProducts: productMap,
        yearRange: [Math.min(...years), Math.max(...years)],
      };
    })();
  }

  return datasetCache;
}

function makeSeriesPreview(
  series: Array<{ year: number; value: number }>,
  metric: "emissions" | "quantity",
) {
  return series
    .sort((a, b) => a.year - b.year)
    .map((item) => ({
      year: item.year,
      value: metric === "emissions" ? formatChineseMassFromKg(item.value) : formatQuantity(item.value),
    }));
}

function makeRawYearSeries(series: Array<{ year: number; value: number }>) {
  return series
    .sort((a, b) => a.year - b.year)
    .map((item) => ({
      year: item.year,
      value: item.value,
    }));
}

function formatSeriesInline(series: Array<{ year: number; value: number }>, metric: Metric) {
  return series
    .sort((a, b) => a.year - b.year)
    .map((item) => `${item.year}年：${formatMetricValue(item.value, metric)}`)
    .join("；");
}

function getTopProducts(
  productMap: Map<string, Map<string, ProductStat>>,
  keys: string[],
  metric: Metric,
) {
  const merged = new Map<string, ProductStat>();
  for (const key of keys) {
    const stats = productMap.get(key);
    if (!stats) continue;
    for (const item of stats.values()) {
      const current = merged.get(item.product) || {
        product: item.product,
        emissionsKg: 0,
        quantityTons: 0,
      };
      current.emissionsKg += item.emissionsKg;
      current.quantityTons += item.quantityTons;
      merged.set(item.product, current);
    }
  }

  return [...merged.values()]
    .sort((a, b) => {
      const av = metric === "emissions" ? a.emissionsKg : a.quantityTons;
      const bv = metric === "emissions" ? b.emissionsKg : b.quantityTons;
      return bv - av;
    })
    .slice(0, 5)
    .map((item) => ({
      product: PRODUCT_LABELS[item.product] || item.product,
      value: metric === "emissions"
        ? formatChineseMassFromKg(item.emissionsKg)
        : formatQuantity(item.quantityTons),
    }));
}

function getProductDisplayName(product: string) {
  return PRODUCT_LABELS[product] || product;
}

function getProductMetricValue(item: ProductStat, metric: Metric) {
  return metric === "emissions" ? item.emissionsKg : item.quantityTons;
}

function getPairProductSeries(
  pairRows: PairYearStat[],
  productMap: Map<string, Map<string, ProductStat>>,
  products: string[],
  metric: Metric,
) {
  const yearlyTotals = new Map<number, {
    year: number;
    value: number;
    keys: string[];
    productBreakdown: Map<string, number>;
  }>();

  for (const row of pairRows) {
    const key = getPairKey(row.exporter, row.importer, row.year);
    const stats = productMap.get(key);
    if (!stats) continue;

    let yearValue = 0;
    const productValues = new Map<string, number>();
    for (const product of products) {
      const stat = stats.get(product);
      if (!stat) continue;
      const value = getProductMetricValue(stat, metric);
      yearValue += value;
      productValues.set(product, (productValues.get(product) || 0) + value);
    }

    if (!productValues.size) continue;

    const current = yearlyTotals.get(row.year) || {
      year: row.year,
      value: 0,
      keys: [],
      productBreakdown: new Map<string, number>(),
    };
    current.value += yearValue;
    current.keys.push(key);
    for (const [product, value] of productValues) {
      current.productBreakdown.set(product, (current.productBreakdown.get(product) || 0) + value);
    }
    yearlyTotals.set(row.year, current);
  }

  return [...yearlyTotals.values()].sort((a, b) => a.year - b.year);
}

function formatMetricValue(value: number, metric: Metric) {
  return metric === "emissions" ? formatChineseMassFromKg(value) : formatQuantity(value);
}

function getCountryTotalFieldValue(
  item: CountryProdConsYearStat | CountryTradeYearStat | CountryExportYearStat | CountryTradeQuantityYearStat,
  field: DataField,
  metric: Metric = "emissions",
) {
  switch (field) {
    case "production":
      return "productionKg" in item ? item.productionKg : 0;
    case "consumption":
      return "consumptionKg" in item ? item.consumptionKg : 0;
    case "consMinusProd":
      return "consMinusProdKg" in item ? item.consMinusProdKg : 0;
    case "imports":
      if (metric === "quantity" && "importQuantityTons" in item) return item.importQuantityTons;
      return "importsKg" in item ? item.importsKg : 0;
    case "netExports":
      return "netExportsKg" in item ? item.netExportsKg : 0;
    case "exports":
      if (metric === "quantity" && "exportQuantityTons" in item) return item.exportQuantityTons;
      return "exportsKg" in item ? item.exportsKg : 0;
    case "bilateral":
      if (metric === "quantity" && "exportQuantityTons" in item && "importQuantityTons" in item) {
        return item.exportQuantityTons + item.importQuantityTons;
      }
      if (metric === "quantity" && "exportQuantityTons" in item) return item.exportQuantityTons;
      return "exportsKg" in item ? item.exportsKg : 0;
    default:
      return "exportsKg" in item ? item.exportsKg : 0;
  }
}

function getCountryTotalRows(
  dataset: ComputedTradeDataset,
  field: DataField,
  metric: Metric,
) {
  if (field === "production" || field === "consumption" || field === "consMinusProd") {
    return {
      rows: dataset.countryProdConsYearStats,
      sourceTable: "table1_prod_cons_year" as const,
      tableLabel: "表 1",
    };
  }

  if (metric === "quantity" && (field === "exports" || field === "bilateral")) {
    return {
      rows: field === "exports" ? dataset.countryExportYearStats : dataset.countryTradeQuantityYearStats,
      sourceTable: "table6_bilateral_export_year" as const,
      tableLabel: "表 6",
    };
  }

  if (metric === "quantity" && field === "imports") {
    return {
      rows: dataset.countryTradeQuantityYearStats,
      sourceTable: "table6_bilateral_export_year" as const,
      tableLabel: "表 6",
    };
  }

  return {
    rows: dataset.countryTradeYearStats,
    sourceTable: "table2_trade_year" as const,
    tableLabel: "表 2",
  };
}

function getCountryFieldLabel(field: DataField, metric: Metric) {
  switch (field) {
    case "production":
      return "生产端碳排放";
    case "consumption":
      return "消费端碳排放";
    case "consMinusProd":
      return "消费端生产差值";
    case "imports":
      return metric === "quantity" ? "进口量" : "进口隐含碳排放";
    case "netExports":
      return "净出口隐含碳排放";
    case "exports":
      return metric === "quantity" ? "出口量" : "出口隐含碳排放";
    case "bilateral":
    default:
      return metric === "quantity" ? "进出口贸易量" : "碳排放";
  }
}

function getCountryProductFieldLabel(field: DataField, metric: Metric) {
  if (field === "production") return "生产端碳排放";
  if (field === "consumption") return "消费端碳排放";
  return metric === "quantity" ? "出口量" : "出口隐含碳排放";
}

function getCountryStructureValue(
  item: CountryProductionProductStat | CountryConsumptionProductStat | CountryYearProductStat,
  field: DataField,
  metric: Metric,
) {
  if (field === "production" && "productionKg" in item) return item.productionKg;
  if (field === "consumption" && "consumptionKg" in item) return item.consumptionKg;
  if ("exportsKg" in item) return metric === "quantity" ? item.exportQuantityTons : item.exportsKg;
  return 0;
}

function getStructureSeries<
  T extends CountryProductionProductStat | CountryConsumptionProductStat | CountryYearProductStat,
>(
  rows: T[],
  products: string[],
  field: DataField,
  metric: Metric,
) {
  const yearlyTotals = new Map<number, {
    year: number;
    value: number;
    productBreakdown: Map<string, number>;
  }>();

  for (const row of rows) {
    if (!products.includes(row.product)) continue;
    const value = getCountryStructureValue(row, field, metric);
    const current = yearlyTotals.get(row.year) || {
      year: row.year,
      value: 0,
      productBreakdown: new Map<string, number>(),
    };
    current.value += value;
    current.productBreakdown.set(row.product, (current.productBreakdown.get(row.product) || 0) + value);
    yearlyTotals.set(row.year, current);
  }

  return [...yearlyTotals.values()].sort((a, b) => a.year - b.year);
}

function makeTopCountryPreview(
  items: Array<{ location: string; value: number }>,
  metric: Metric,
) {
  return items.map((item) => ({
    country: getCountryDisplayName(item.location),
    iso3: item.location,
    value: formatMetricValue(item.value, metric),
  }));
}

function makeRawTopCountryPreview(items: Array<{ location: string; value: number }>) {
  return items.map((item) => ({
    key: item.location,
    label: getCountryDisplayName(item.location),
    value: item.value,
  }));
}

function makeTopProductPreview(
  items: Array<{ product: string; value: number }>,
  metric: Metric,
) {
  return items.map((item) => ({
    product: getProductDisplayName(item.product),
    productId: item.product,
    value: formatMetricValue(item.value, metric),
  }));
}

function makeRawTopProductPreview(items: Array<{ product: string; value: number }>) {
  return items.map((item) => ({
    key: item.product,
    label: getProductDisplayName(item.product),
    value: item.value,
  }));
}

function describeSourceTable(sourceTable?: string | string[]) {
  if (!sourceTable) return null;

  if (Array.isArray(sourceTable)) {
    return sourceTable.map((table) => ({
      table,
      meaning: TABLE_MEANING[table as keyof typeof TABLE_MEANING] || table,
    }));
  }

  return {
    table: sourceTable,
    meaning: TABLE_MEANING[sourceTable as keyof typeof TABLE_MEANING] || sourceTable,
  };
}

export function attachTradeMapEvidenceSemantics(evidence: EvidenceBlock[]): EvidenceBlock[] {
  return evidence.map((block) => ({
    ...block,
    data: {
      ...block.data,
      fieldGlossary: FIELD_GLOSSARY,
      metricGlossary: METRIC_GLOSSARY,
      tableMeaning: describeSourceTable(block.sourceTable),
    },
  }));
}

function getYearRangeFromRows(rows: Array<{ year: number }>) {
  if (!rows.length) return null;
  const years = rows.map((row) => row.year);
  return [Math.min(...years), Math.max(...years)] as const;
}

function countDistinct<T>(items: T[]) {
  return new Set(items).size;
}

function getLatestYear(dataset: ComputedTradeDataset, years: number[]) {
  return years.length ? Math.max(...years) : dataset.yearRange[1];
}

function makeCountryAnnualTradeWorkspace(dataset: ComputedTradeDataset, country: string, metric: Metric) {
  const table2Rows = dataset.countryTradeYearStats
    .filter((row) => row.location === country)
    .sort((a, b) => a.year - b.year);
  const table6ExportRows = dataset.countryExportYearStats
    .filter((row) => row.location === country)
    .sort((a, b) => a.year - b.year);
  const table1Rows = dataset.countryProdConsYearStats
    .filter((row) => row.location === country)
    .sort((a, b) => a.year - b.year);

  return {
    country: getCountryDisplayName(country),
    iso3: country,
    table2TradeYear: table2Rows.length
      ? {
          sourceTable: "table2_trade_year",
          exports: makeSeriesPreview(table2Rows.map((row) => ({ year: row.year, value: row.exportsKg })), "emissions"),
          imports: makeSeriesPreview(table2Rows.map((row) => ({ year: row.year, value: row.importsKg })), "emissions"),
          netExports: makeSeriesPreview(table2Rows.map((row) => ({ year: row.year, value: row.netExportsKg })), "emissions"),
          rawExports: makeRawYearSeries(table2Rows.map((row) => ({ year: row.year, value: row.exportsKg }))),
          rawImports: makeRawYearSeries(table2Rows.map((row) => ({ year: row.year, value: row.importsKg }))),
          rawNetExports: makeRawYearSeries(table2Rows.map((row) => ({ year: row.year, value: row.netExportsKg }))),
        }
      : null,
    table6ExporterAggregate: table6ExportRows.length
      ? {
          sourceTable: "table6_bilateral_export_year",
          note: "由双边明细按出口方和年份聚合，可在 table2 缺国家年度汇总时补足出口端趋势。",
          exports: makeSeriesPreview(table6ExportRows.map((row) => ({
            year: row.year,
            value: metric === "emissions" ? row.exportsKg : row.exportQuantityTons,
          })), metric),
          rawExports: makeRawYearSeries(table6ExportRows.map((row) => ({
            year: row.year,
            value: metric === "emissions" ? row.exportsKg : row.exportQuantityTons,
          }))),
        }
      : null,
    table1ProdConsYear: table1Rows.length
      ? {
          sourceTable: "table1_prod_cons_year",
          production: makeSeriesPreview(table1Rows.map((row) => ({ year: row.year, value: row.productionKg })), "emissions"),
          consumption: makeSeriesPreview(table1Rows.map((row) => ({ year: row.year, value: row.consumptionKg })), "emissions"),
          consMinusProd: makeSeriesPreview(table1Rows.map((row) => ({ year: row.year, value: row.consMinusProdKg })), "emissions"),
        }
      : null,
  };
}

function makeCountryLatestStructureWorkspace(dataset: ComputedTradeDataset, country: string, year: number, metric: Metric) {
  const exportProducts = dataset.countryYearProductStats
    .filter((row) => row.location === country && row.year === year)
    .map((row) => ({
      product: row.product,
      value: metric === "emissions" ? row.exportsKg : row.exportQuantityTons,
    }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);
  const productionProducts = dataset.countryProductionProductStats
    .filter((row) => row.location === country && row.year === year)
    .map((row) => ({ product: row.product, value: row.productionKg }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);
  const consumptionProducts = dataset.countryConsumptionProductStats
    .filter((row) => row.location === country && row.year === year)
    .map((row) => ({ product: row.product, value: row.consumptionKg }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);

  return {
    country: getCountryDisplayName(country),
    iso3: country,
    year,
    table5TopExportProducts: makeTopProductPreview(exportProducts, metric),
    table5RawTopExportProducts: makeRawTopProductPreview(exportProducts),
    table3TopProductionProducts: makeTopProductPreview(productionProducts, "emissions"),
    table4TopConsumptionProducts: makeTopProductPreview(consumptionProducts, "emissions"),
  };
}

function makeCountryLatestRoutesWorkspace(dataset: ComputedTradeDataset, country: string, year: number, metric: Metric) {
  const exportRoutes = dataset.pairYearStats
    .filter((row) => row.exporter === country && row.year === year)
    .map((row) => ({
      importer: row.importer,
      value: metric === "emissions" ? row.emissionsKg : row.quantityTons,
    }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);
  const importRoutes = dataset.pairYearStats
    .filter((row) => row.importer === country && row.year === year)
    .map((row) => ({
      exporter: row.exporter,
      value: metric === "emissions" ? row.emissionsKg : row.quantityTons,
    }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);

  return {
    country: getCountryDisplayName(country),
    iso3: country,
    year,
    sourceTable: "table6_bilateral_export_year",
    topExportDestinations: exportRoutes.map((row) => ({
      country: getCountryDisplayName(row.importer),
      iso3: row.importer,
      value: formatMetricValue(row.value, metric),
      rawValue: row.value,
    })),
    topImportSources: importRoutes.map((row) => ({
      country: getCountryDisplayName(row.exporter),
      iso3: row.exporter,
      value: formatMetricValue(row.value, metric),
      rawValue: row.value,
    })),
  };
}

function makeGlobalWorkspace(dataset: ComputedTradeDataset, year: number, metric: Metric) {
  const countryExports = dataset.countryTradeYearStats
    .filter((row) => row.year === year)
    .map((row) => ({ location: row.location, value: row.exportsKg }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);
  const countryImports = dataset.countryTradeYearStats
    .filter((row) => row.year === year)
    .map((row) => ({ location: row.location, value: row.importsKg }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);
  const exportProducts = aggregateStructureProductRanking(
    dataset.countryYearProductStats,
    year,
    "exports",
    metric,
    10,
  );
  const globalExportsByYear = new Map<number, number>();
  for (const row of dataset.countryTradeYearStats) {
    globalExportsByYear.set(row.year, (globalExportsByYear.get(row.year) || 0) + row.exportsKg);
  }

  return {
    year,
    table2TopExportCountries: makeTopCountryPreview(countryExports, "emissions"),
    table2RawTopExportCountries: makeRawTopCountryPreview(countryExports),
    table2TopImportCountries: makeTopCountryPreview(countryImports, "emissions"),
    table5TopExportProductsDepartments: makeTopProductPreview(exportProducts, metric),
    table5RawTopExportProductsDepartments: makeRawTopProductPreview(exportProducts),
    table2GlobalExportSeries: makeSeriesPreview(
      [...globalExportsByYear.entries()].map(([seriesYear, value]) => ({ year: seriesYear, value })),
      "emissions",
    ),
    table2RawGlobalExportSeries: makeRawYearSeries(
      [...globalExportsByYear.entries()].map(([seriesYear, value]) => ({ year: seriesYear, value })),
    ),
  };
}

function collectWorkspaceSourceTables(workspace: Record<string, unknown>) {
  const text = JSON.stringify(workspace);
  return ALL_SOURCE_TABLES.filter((table) => text.includes(table));
}

function buildRelevantDataWorkspace(
  dataset: ComputedTradeDataset,
  question: string,
  parsed: TradeMapChatAnalysis["parsed"],
) {
  const targetYear = getLatestYear(dataset, parsed.years);
  const countries = parsed.countries.slice(0, 6);
  const countryAnnual = countries.map((country) => makeCountryAnnualTradeWorkspace(dataset, country, parsed.metric));
  const countryStructures = countries.map((country) => makeCountryLatestStructureWorkspace(dataset, country, targetYear, parsed.metric));
  const countryRoutes = countries.map((country) => makeCountryLatestRoutesWorkspace(dataset, country, targetYear, parsed.metric));
  const global = makeGlobalWorkspace(dataset, targetYear, parsed.metric);
  const workspace = {
    sourceWorkbook: "al_result_v18.8.xlsx",
    derivedFiles: ["public/data/al-carbon-emissions.json", "public/data/trade-map-agent-index.json"],
    question,
    parsedQuestion: parsed,
    targetYear,
    instruction: [
      "这是服务端从完整数据派生出的相关数据工作区，不是最终答案。",
      "如果前面的计算结果没有覆盖问题，请优先在本工作区的 raw* 数组、年度序列、排名、产品/部门和双边流向切片中自行比较和计算。",
      "只有当工作区和表目录都没有对应维度时，才说明数据不足。",
    ],
    countryAnnual,
    countryStructures,
    countryRoutes,
    global,
  };

  return {
    workspace,
    sourceTables: collectWorkspaceSourceTables(workspace),
  };
}

export async function buildTradeMapEvidenceContext(
  question: string,
  analysis: TradeMapChatAnalysis,
): Promise<EvidenceBlock[]> {
  const dataset = await loadComputedDataset();
  const relevantDataWorkspace = buildRelevantDataWorkspace(dataset, question, analysis.parsed);
  const tableAudit = [
    {
      table: "table1_prod_cons_year",
      meaning: TABLE_MEANING.table1_prod_cons_year,
      rows: dataset.countryProdConsYearStats.length,
      yearRange: getYearRangeFromRows(dataset.countryProdConsYearStats),
      locations: countDistinct(dataset.countryProdConsYearStats.map((row) => row.location)),
      fields: ["production_based_emissions_kgco2e", "consumption_based_emissions_kgco2e", "cons_minus_prod_kgco2e"],
    },
    {
      table: "table2_trade_year",
      meaning: TABLE_MEANING.table2_trade_year,
      rows: dataset.countryTradeYearStats.length,
      yearRange: getYearRangeFromRows(dataset.countryTradeYearStats),
      locations: countDistinct(dataset.countryTradeYearStats.map((row) => row.location)),
      fields: ["embodied_exports_kgco2e", "embodied_imports_kgco2e", "net_embodied_exports_kgco2e"],
    },
    {
      table: "table3_prod_structure_year",
      meaning: TABLE_MEANING.table3_prod_structure_year,
      rows: dataset.countryProductionProductStats.length,
      yearRange: getYearRangeFromRows(dataset.countryProductionProductStats),
      locations: countDistinct(dataset.countryProductionProductStats.map((row) => row.location)),
      products: countDistinct(dataset.countryProductionProductStats.map((row) => row.product)),
      fields: ["product_id", "production_based_emissions_kgco2e"],
    },
    {
      table: "table4_cons_structure_year",
      meaning: TABLE_MEANING.table4_cons_structure_year,
      rows: dataset.countryConsumptionProductStats.length,
      yearRange: getYearRangeFromRows(dataset.countryConsumptionProductStats),
      locations: countDistinct(dataset.countryConsumptionProductStats.map((row) => row.location)),
      products: countDistinct(dataset.countryConsumptionProductStats.map((row) => row.product)),
      fields: ["source_product_id", "consumption_based_emissions_kgco2e", "supporting_product_qty_eq_t"],
    },
    {
      table: "table5_export_structure_year",
      meaning: TABLE_MEANING.table5_export_structure_year,
      rows: dataset.countryYearProductStats.length,
      yearRange: getYearRangeFromRows(dataset.countryYearProductStats),
      locations: countDistinct(dataset.countryYearProductStats.map((row) => row.location)),
      products: countDistinct(dataset.countryYearProductStats.map((row) => row.product)),
      fields: ["product_id / sector", "export_qty_eq_t", "embodied_exports_kgco2e"],
    },
    {
      table: "table6_bilateral_export_year",
      meaning: TABLE_MEANING.table6_bilateral_export_year,
      rows: [...dataset.pairYearProducts.values()].reduce((sum, products) => sum + products.size, 0),
      aggregatedPairRows: dataset.pairYearStats.length,
      yearRange: getYearRangeFromRows(dataset.pairYearStats),
      exporters: countDistinct(dataset.pairYearStats.map((row) => row.exporter)),
      importers: countDistinct(dataset.pairYearStats.map((row) => row.importer)),
      products: countDistinct(
        [...dataset.pairYearProducts.values()].flatMap((products) => [...products.keys()]),
      ),
      fields: ["exporter_location_code", "importer_location_code", "product_id / sector", "export_qty_eq_t", "embodied_exports_kgco2e"],
    },
  ];

  return [
    {
      title: "全表数据覆盖检查",
      summary: "已在本轮回答前检查 al_result_v18.8.xlsx 派生的 6 张数据表；后续结论应结合问题口径选择最匹配的数据表，并在可行时用其他表交叉校验。",
      sourceTable: ALL_SOURCE_TABLES,
      data: {
        availableYearRange: dataset.yearRange,
        checkedTables: tableAudit,
        guidance: [
          "国家年度生产/消费问题优先用表 1，并用表 3/4 拆结构。",
          "国家年度进出口隐含碳问题优先用表 2，并用表 5/6 校验出口端。",
          "产品或部门出口结构问题优先用表 5。",
          "双边流向、出口方-进口方、产品流向问题优先用表 6。",
          "如果某一张表只包含汇总或局部明细，不能据此判定其他表没有数据。",
        ],
      },
    },
    {
      title: "相关数据工作区",
      summary: "服务端从完整工作簿派生索引中抽取的相关数据切片；模型应在这里自行比较、排序和计算，而不是只依赖某个分支的单一结论。",
      sourceTable: relevantDataWorkspace.sourceTables,
      data: relevantDataWorkspace.workspace,
    },
    ...analysis.evidence,
  ];
}

function getMetricUnit(metric: Metric) {
  return metric === "emissions" ? "kgCO2e" : "吨";
}

type ChartSeries = {
  name: string;
  data: number[];
  type?: "bar" | "line";
  yAxisIndex?: number;
  label?: {
    show?: boolean;
    formatter?: string;
  };
};

type DisplayUnit = "吨" | "千吨" | "万吨" | "亿吨" | "kgCO2e";
type ChartVisual = "line" | "bar";
type ChartMeasure = "absolute" | "relative" | "mixed";
type ChartIntent = {
  visual: ChartVisual;
  measure: ChartMeasure;
  showPercentLabels: boolean;
};

function parseRequestedDecimalPlaces(text: string) {
  if (!text) return null;
  const numericMatch = text.match(/(?:保留|显示|展示|只保留|仅保留)?\s*(\d{1,2})\s*(?:位)?小数/);
  if (numericMatch) return Math.min(Number(numericMatch[1]), 6);
  if (/(一位小数|1位小数|1 位小数)/.test(text)) return 1;
  if (/(两位小数|二位小数|2位小数|2 位小数)/.test(text)) return 2;
  if (/(不要小数|不保留小数|整数显示)/.test(text)) return 0;
  return null;
}

function parseRequestedDisplayUnit(text: string): DisplayUnit | null {
  if (!text) return null;
  if (/(亿吨)/i.test(text)) return "亿吨";
  if (/(万吨)/i.test(text)) return "万吨";
  if (/(千吨)/i.test(text)) return "千吨";
  if (/(公斤二氧化碳当量|kgco2e|kg co2e)/i.test(text)) return "kgCO2e";
  if (/(吨)/i.test(text)) return "吨";
  return null;
}

function getDisplayUnitConfig(
  rawUnit: string,
  maxValue: number,
  preferredUnit?: DisplayUnit | null,
) {
  if (rawUnit !== "kgCO2e" && rawUnit !== "吨") {
    return {
      displayUnit: rawUnit,
      conversionFactor: 1,
    };
  }

  const allowedUnits: DisplayUnit[] = rawUnit === "kgCO2e"
    ? ["吨", "千吨", "万吨", "亿吨"]
    : ["吨", "千吨", "万吨", "亿吨"];

  if (preferredUnit && allowedUnits.includes(preferredUnit)) {
    const conversionFactor = rawUnit === "kgCO2e"
      ? preferredUnit === "亿吨"
        ? 1e11
        : preferredUnit === "万吨"
          ? 1e7
          : preferredUnit === "千吨"
            ? 1e6
            : 1e3
      : preferredUnit === "亿吨"
        ? 1e8
        : preferredUnit === "万吨"
          ? 1e4
          : preferredUnit === "千吨"
            ? 1e3
            : 1;

    return {
      displayUnit: preferredUnit,
      conversionFactor,
    };
  }

  if (rawUnit === "kgCO2e") {
    const tons = maxValue / 1000;
    if (tons >= 2e8) return { displayUnit: "亿吨" as const, conversionFactor: 1e11 };
    if (tons >= 1e4) return { displayUnit: "万吨" as const, conversionFactor: 1e7 };
    if (tons >= 1e3) return { displayUnit: "千吨" as const, conversionFactor: 1e6 };
    return { displayUnit: "吨" as const, conversionFactor: 1e3 };
  }

  if (maxValue >= 2e8) return { displayUnit: "亿吨" as const, conversionFactor: 1e8 };
  if (maxValue >= 1e4) return { displayUnit: "万吨" as const, conversionFactor: 1e4 };
  if (maxValue >= 1e3) return { displayUnit: "千吨" as const, conversionFactor: 1e3 };
  return { displayUnit: "吨" as const, conversionFactor: 1 };
}

function formatChartDisplayValue(value: number, displayUnit: string) {
  if (!Number.isFinite(value)) return `0 ${displayUnit}`;
  const absValue = Math.abs(value);
  const digits = displayUnit === "亿吨"
    ? 1
    : absValue >= 100
      ? 0
      : absValue >= 10
        ? 1
        : 2;
  return `${value.toLocaleString("zh-CN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  })} ${displayUnit}`;
}

function formatChartAxisValue(value: number, displayUnit: string) {
  if (!Number.isFinite(value)) return "0";
  const maxDigits = displayUnit === "亿吨"
    ? 1
    : displayUnit === "%"
      ? 1
      : Math.abs(value) >= 100
        ? 0
        : 1;

  return value.toLocaleString("zh-CN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDigits,
  });
}

function roundChartValue(value: number, decimalPlaces: number | null) {
  if (!Number.isFinite(value) || decimalPlaces === null) return value;
  const factor = 10 ** decimalPlaces;
  return Math.round(value * factor) / factor;
}

function hasAnyTerm(text: string, terms: string[]) {
  return terms.some((term) => text.includes(term));
}

function inferChartIntent(question: string, history: Array<{ role: string; content: string }> = []): ChartIntent {
  const normalizedQuestion = normalizeAlias(question);
  const normalizedHistory = normalizeAlias(history.map((message) => message.content).join("\n"));
  const contextText = `${normalizedQuestion}\n${normalizedHistory}`;

  const lineTerms = ["折线图", "线图", "曲线图", "line", "趋势图"];
  const barTerms = ["柱状图", "条形图", "bar"];
  const relativeTerms = [
    "同比",
    "环比",
    "百分比",
    "%",
    "增长率",
    "变化率",
    "比率",
    "增速",
    "增幅",
    "降幅",
    "涨幅",
    "下降比率",
    "增长比率",
    "变化趋势",
    "增长趋势",
    "下降趋势",
  ];
  const absoluteTerms = ["原值", "绝对值", "总量", "数值", "规模"];
  const labelTerms = ["标注", "标签", "数据点", "点上", "显示百分比", "标出", "标明", "显示具体百分比"];
  const bothTerms = ["同时", "一起", "同一张", "叠加", "并且"];

  const lineRequested = hasAnyTerm(normalizedQuestion, lineTerms) || (!hasAnyTerm(normalizedQuestion, [...lineTerms, ...barTerms]) && hasAnyTerm(contextText, lineTerms));
  const barRequested = hasAnyTerm(normalizedQuestion, barTerms) || (!hasAnyTerm(normalizedQuestion, [...lineTerms, ...barTerms]) && hasAnyTerm(contextText, barTerms));
  const relativeRequested = hasAnyTerm(normalizedQuestion, relativeTerms) || (!hasAnyTerm(normalizedQuestion, relativeTerms) && hasAnyTerm(contextText, relativeTerms));
  const absoluteRequested = hasAnyTerm(normalizedQuestion, absoluteTerms);
  const explicitMixed = (lineRequested && barRequested) || (relativeRequested && absoluteRequested && hasAnyTerm(normalizedQuestion, bothTerms));
  const showPercentLabels = relativeRequested && (hasAnyTerm(normalizedQuestion, labelTerms) || lineRequested);

  if (explicitMixed) {
    return {
      visual: barRequested ? "bar" : "line",
      measure: "mixed",
      showPercentLabels,
    };
  }

  if (relativeRequested) {
    return {
      visual: lineRequested ? "line" : (barRequested ? "bar" : "line"),
      measure: "relative",
      showPercentLabels,
    };
  }

  return {
    visual: lineRequested ? "line" : "bar",
    measure: "absolute",
    showPercentLabels: false,
  };
}

function buildChartOption(
  title: string,
  categories: string[],
  series: ChartSeries[],
  unit: string,
  preferredDisplayUnit?: DisplayUnit | null,
  preferredDecimalPlaces: number | null = null,
  isLineChart = false,
) {
  // 计算数值范围用于日志
  const allValues = series.flatMap((s) => s.data);
  const maxValue = Math.max(...allValues);
  const minValue = Math.min(...allValues);
  const avgValue = allValues.reduce((a, b) => a + b, 0) / allValues.length;

  console.log("[Chart Build] ========== 图表构建日志 ==========");
  console.log(`[Chart Build] 标题: ${title}`);
  console.log(`[Chart Build] 图表类型: ${isLineChart ? "折线图" : "柱状图"}`);
  console.log(`[Chart Build] 原始单位: ${unit}`);
  console.log(`[Chart Build] 数据点数量: ${categories.length}`);
  console.log(`[Chart Build] 系列数量: ${series.length}`);
  series.forEach((s, i) => {
    console.log(`[Chart Build] 系列[${i}]名称: ${s.name}, 类型: ${s.type || (isLineChart ? "line" : "bar")}, 数据点数: ${s.data.length}`);
  });
  console.log(`[Chart Build] 数值范围: 最小=${minValue.toLocaleString()}, 最大=${maxValue.toLocaleString()}, 平均=${avgValue.toLocaleString()}`);

  // 确定显示单位
  const { displayUnit, conversionFactor } = getDisplayUnitConfig(unit, maxValue, preferredDisplayUnit);
  console.log(`[Chart Build] 单位转换: ${unit} -> ${displayUnit}, 转换系数: ${conversionFactor}`);
  console.log(`[Chart Build] 最终Y轴单位: ${displayUnit}`);
  console.log(`[Chart Build] Y轴最大值约: ${(maxValue / conversionFactor).toFixed(2)} ${displayUnit}`);
  console.log("[Chart Build] ====================================");

  // 判断是否包含混合图表（柱状图+折线图）
  const hasMixedChart = series.some((s) => s.type === "line" || s.type === "bar");
  const allSameType = !hasMixedChart || series.every((s) => s.type === series[0].type);

  const convertedSeries = series.map((item) => ({
    ...item,
    data: item.yAxisIndex === 1
      ? item.data.map((value) => roundChartValue(value, preferredDecimalPlaces))
      : item.data.map((value) => roundChartValue(value / conversionFactor, preferredDecimalPlaces)),
  }));

  return {
    assistantValuePrecision: preferredDecimalPlaces,
    animationDuration: 500,
    color: ["#2563eb", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6"],
    grid: {
      left: 52,
      right: 20,
      top: 52,
      bottom: 40,
      containLabel: true,
    },
    tooltip: {
      trigger: "axis",
      axisPointer: {
        type: isLineChart ? "cross" : "shadow",
      },
      formatter: (params: Array<{ axisValueLabel?: string; seriesName?: string; value?: number; color?: string; seriesType?: string; data?: number }>) => {
        const items = Array.isArray(params) ? params : [params];
        if (!items.length) return "";

        const lines = items
          .filter((item) => typeof item.value === "number")
          .map((item) => {
            const isPercent = item.seriesName === "同比" || item.seriesType === "line";
            const formattedValue = isPercent
              ? `${Number(item.value).toFixed(1)}%`
              : formatChartDisplayValue(Number(item.value), displayUnit);
            return `<div style="display:flex;align-items:center;gap:8px;margin-top:4px">
              <span style="display:inline-block;width:10px;height:10px;border-radius:999px;background:${item.color || "#2563eb"}"></span>
              <span style="color:#334155">${item.seriesName || "数值"}</span>
              <strong style="margin-left:8px">${formattedValue}</strong>
            </div>`;
          });

        return `<div style="font-weight:700;margin-bottom:4px">${items[0]?.axisValueLabel || ""}</div>${lines.join("")}`;
      },
    },
    legend: {
      top: 14,
      textStyle: {
        color: "#475569",
        fontSize: 12,
      },
    },
    xAxis: {
      type: "category",
      data: categories,
      axisLabel: {
        color: "#64748b",
      },
      axisLine: {
        lineStyle: {
          color: "#cbd5e1",
        },
      },
    },
    yAxis: [
      {
        type: "value",
        name: displayUnit,
        nameTextStyle: {
          color: "#64748b",
        },
        axisLabel: {
          color: "#64748b",
          formatter: (value: number) => {
            return formatChartAxisValue(value, displayUnit);
          },
        },
        splitLine: {
          lineStyle: {
            color: "rgba(148, 163, 184, 0.22)",
          },
        },
      },
      // 混合图表时添加第二个Y轴用于百分比
      ...(hasMixedChart && !allSameType ? [{
        type: "value" as const,
        name: "同比",
        nameTextStyle: {
          color: "#64748b",
        },
        axisLabel: {
          color: "#64748b",
          formatter: (value: number) => `${formatChartAxisValue(value, "%")}%`,
        },
        splitLine: {
          show: false,
        },
      }] : []),
    ],
    series: convertedSeries.map((item) => {
      const seriesType = item.type || (isLineChart ? "line" : "bar");
      const isLine = seriesType === "line";
      return {
        name: item.name,
        type: seriesType,
        barMaxWidth: isLine ? undefined : 28,
        data: item.data,
        emphasis: {
          focus: "series",
        },
        itemStyle: {
          borderRadius: isLine ? undefined : [6, 6, 0, 0],
        },
        lineStyle: isLine ? { width: 3 } : undefined,
        symbol: isLine ? "circle" : undefined,
        symbolSize: isLine ? 6 : undefined,
        yAxisIndex: item.yAxisIndex || 0,
        label: item.label,
      };
    }),
  };
}

function shouldRenderChart(question: string) {
  return /(柱状图|条形图|折线图|图表|chart|graph|plot|可视化|生成图|生成一张图|绘图|画图|作图|出图|python)/i.test(question);
}

export function buildTradeMapChart(
  question: string,
  analysis: TradeMapChatAnalysis,
  history: Array<{ role: string; content: string }> = [],
): TradeMapChartPayload | null {
  console.log("[Chart Build] ========== 图表生成入口 ==========");
  console.log(`[Chart Build] 用户问题: ${question}`);

  if (!shouldRenderChart(question)) {
    console.log("[Chart Build] 问题不包含图表关键词，跳过图表生成");
    return null;
  }

  console.log("[Chart Build] 检测到图表请求，开始构建...");

  const chartIntent = inferChartIntent(question, history);
  const preferredDisplayUnit = parseRequestedDisplayUnit(
    [question, ...history.map((message) => message.content)].join("\n"),
  );
  const preferredDecimalPlaces = parseRequestedDecimalPlaces(
    [question, ...history.map((message) => message.content)].join("\n"),
  );
  console.log(`[Chart Build] 图表视觉类型: ${chartIntent.visual}`);
  console.log(`[Chart Build] 图表指标类型: ${chartIntent.measure}`);
  console.log(`[Chart Build] 是否显示百分比标签: ${chartIntent.showPercentLabels}`);
  console.log(`[Chart Build] 用户指定显示单位: ${preferredDisplayUnit || "无，自动判断"}`);
  console.log(`[Chart Build] 用户指定小数位: ${preferredDecimalPlaces ?? "无，自动判断"}`);

  for (const block of analysis.evidence) {
    console.log(`[Chart Build] 处理证据块: ${block.title}`);

    const rawYearlySeries = block.data.rawYearlySeries as RawYearValue[] | undefined;
    if (Array.isArray(rawYearlySeries) && rawYearlySeries.length) {
      console.log(`[Chart Build] 发现时间序列数据，共 ${rawYearlySeries.length} 条记录`);
      const categories = rawYearlySeries.map((item) => String(item.year));
      const seriesName =
        typeof block.data.scope === "string"
          ? block.data.scope
          : typeof block.data.country === "string"
            ? String(block.data.country)
            : "数值";

      const metric = (block.data.metric as Metric | undefined) || "emissions";
      const unit = getMetricUnit(metric);
      console.log(`[Chart Build] 指标类型: ${metric}, 单位: ${unit}`);
      console.log(`[Chart Build] 系列名称: ${seriesName}`);
      console.log(`[Chart Build] 数据样例:`, rawYearlySeries.slice(0, 3));

      // 构建系列数据
      const series: ChartSeries[] = [];
      const values = rawYearlySeries.map((item) => item.value);

      if (chartIntent.measure === "mixed") {
        // 混合图表：柱状图（原始数据）+ 折线图（同比数据）
        console.log("[Chart Build] 构建混合图表：柱状图 + 同比折线图");
        const yoyValues = values.map((value, index) => {
          if (index === 0) return 0; // 第一年没有同比
          const prevValue = values[index - 1];
          if (prevValue === 0) return 0;
          return parseFloat(((value - prevValue) / prevValue * 100).toFixed(1));
        });
        console.log(`[Chart Build] 同比数据样例:`, yoyValues.slice(0, 3));
        console.log(`[Chart Build] 同比范围: 最小=${Math.min(...yoyValues)}%, 最大=${Math.max(...yoyValues)}%`);

        series.push({
          name: seriesName,
          data: values,
          type: "bar",
        });
        series.push({
          name: "同比",
          data: yoyValues,
          type: "line",
          yAxisIndex: 1,
          label: chartIntent.showPercentLabels ? {
            show: true,
            formatter: "{c}%",
          } : undefined,
        });
      } else if (chartIntent.measure === "relative") {
        console.log("[Chart Build] 构建保留原值样式的同比标签折线图");
        const yoyValues = values.map((value, index) => {
          if (index === 0) return null;
          const prevValue = values[index - 1];
          if (prevValue === 0) return null;
          return parseFloat((((value - prevValue) / prevValue) * 100).toFixed(1));
        });
        const option = buildChartOption(
          block.title,
          categories,
          [{
            name: seriesName,
            data: values,
            type: "line",
          }],
          unit,
          preferredDisplayUnit,
          preferredDecimalPlaces,
          true,
        );
        const optionSeries = option.series as Array<{
          data: Array<number | { value: number; label?: Record<string, unknown> }>;
        }>;
        const labelSeries = optionSeries[0];
        if (labelSeries) {
          labelSeries.data = labelSeries.data.map((point, index) => {
            const value = typeof point === "number" ? point : Number(point.value);
            const yoyValue = yoyValues[index];
            if (!chartIntent.showPercentLabels || yoyValue === null || !Number.isFinite(yoyValue)) {
              return value;
            }
            return {
              value,
              label: {
                show: true,
                position: "top",
                distance: 8,
                color: "#475569",
                fontSize: 11,
                formatter: `${yoyValue}%`,
              },
            };
          });
        }
        const displaySeries = option.series as Array<{ name: string; data: number[]; type?: "bar" | "line"; yAxisIndex?: number }>;

        return {
          type: "line",
          title: typeof block.data.scope === "string"
            ? `${block.data.scope} 历年数据`
            : typeof block.data.country === "string"
              ? `${block.data.country} 历年数据`
              : block.title,
          subtitle: `${block.summary} · 折线上方显示同比变化率`,
          unit: ((option.yAxis as Array<{ name?: string }>)[0]?.name || unit) as string,
          categories,
          series: displaySeries,
          option,
        };
      } else {
        series.push({
          name: seriesName,
          data: values,
        });
      }

      const option = buildChartOption(
        block.title,
        categories,
        series,
        unit,
        unit === "%" ? null : preferredDisplayUnit,
        preferredDecimalPlaces,
        chartIntent.visual === "line",
      );
      console.log("[Chart Build] 图表配置构建完成");

      const displaySeries = option.series as Array<{ name: string; data: number[]; type?: "bar" | "line"; yAxisIndex?: number }>;
      const displayUnit = ((option.yAxis as Array<{ name?: string }>)[0]?.name || unit) as string;

      return {
        type: chartIntent.measure === "mixed" ? "bar" : chartIntent.visual,
        title: typeof block.data.scope === "string"
          ? `${block.data.scope} 历年数据`
          : typeof block.data.country === "string"
            ? `${block.data.country} 历年数据`
            : block.title,
        subtitle: block.summary,
        unit: displayUnit,
        categories,
        series: displaySeries,
        option,
      };
    }

    const rawTopCountries = block.data.rawTopCountries as RawNamedValue[] | undefined;
    if (Array.isArray(rawTopCountries) && rawTopCountries.length) {
      console.log(`[Chart Build] 发现国家排名数据，共 ${rawTopCountries.length} 条记录`);
      const categories = rawTopCountries.map((item) => item.label);
      const series = [{
        name: "国家排名",
        data: rawTopCountries.map((item) => item.value),
      }];
      const metric = (block.data.metric as Metric | undefined) || "emissions";
      const unit = getMetricUnit(metric);
      console.log(`[Chart Build] 指标类型: ${metric}, 单位: ${unit}`);
      const option = buildChartOption(block.title, categories, series, unit, preferredDisplayUnit, preferredDecimalPlaces);
      const displaySeries = option.series as Array<{ name: string; data: number[]; type?: "bar" | "line"; yAxisIndex?: number }>;
      return {
        type: "bar", // 排名数据只支持柱状图
        title: `${String(block.data.year || "")} 年国家排名`,
        subtitle: block.summary,
        unit: ((option.yAxis as Array<{ name?: string }>)[0]?.name || unit) as string,
        categories,
        series: displaySeries,
        option,
      };
    }

    const rawTopProducts = block.data.rawTopProducts as RawNamedValue[] | undefined;
    if (Array.isArray(rawTopProducts) && rawTopProducts.length) {
      console.log(`[Chart Build] 发现产品/部门排名数据，共 ${rawTopProducts.length} 条记录`);
      const categories = rawTopProducts.map((item) => item.label);
      const series = [{
        name: "产品/部门排名",
        data: rawTopProducts.map((item) => item.value),
      }];
      const metric = (block.data.metric as Metric | undefined) || "emissions";
      const unit = getMetricUnit(metric);
      console.log(`[Chart Build] 指标类型: ${metric}, 单位: ${unit}`);
      const option = buildChartOption(block.title, categories, series, unit, preferredDisplayUnit, preferredDecimalPlaces);
      const displaySeries = option.series as Array<{ name: string; data: number[]; type?: "bar" | "line"; yAxisIndex?: number }>;
      return {
        type: "bar", // 排名数据只支持柱状图
        title: `${String(block.data.year || "")} 年产品/部门排名`,
        subtitle: block.summary,
        unit: ((option.yAxis as Array<{ name?: string }>)[0]?.name || unit) as string,
        categories,
        series: displaySeries,
        option,
      };
    }
    console.log("[Chart Build] 当前证据块无图表数据");
  }

  console.log("[Chart Build] 未找到可用的图表数据");
  return null;
}

function makeProductBreakdownPreview(productBreakdown: Map<string, number>, metric: Metric) {
  return [...productBreakdown.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([product, value]) => ({
      product: getProductDisplayName(product),
      productId: product,
      value: formatMetricValue(value, metric),
    }));
}

function buildPairScopeLabel(mode: "directional" | "between", exporter: string, importer: string) {
  if (mode === "directional") {
    return `${getCountryDisplayName(exporter)} -> ${getCountryDisplayName(importer)}`;
  }
  return `${getCountryDisplayName(exporter)} 与 ${getCountryDisplayName(importer)} 双向合计`;
}

function aggregateExportStructureRanking(
  rows: CountryYearProductStat[],
  year: number,
  metric: Metric,
  limit: number,
) {
  const byCountry = new Map<string, { location: string; value: number }>();
  for (const row of rows) {
    if (row.year !== year) continue;
    const current = byCountry.get(row.location) || { location: row.location, value: 0 };
    current.value += metric === "emissions" ? row.exportsKg : row.exportQuantityTons;
    byCountry.set(row.location, current);
  }

  return [...byCountry.values()]
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

function aggregateBilateralExportRanking(
  rows: PairYearStat[],
  year: number,
  metric: Metric,
  limit: number,
) {
  const byExporter = new Map<string, { location: string; value: number }>();
  for (const row of rows) {
    if (row.year !== year) continue;
    const current = byExporter.get(row.exporter) || { location: row.exporter, value: 0 };
    current.value += metric === "emissions" ? row.emissionsKg : row.quantityTons;
    byExporter.set(row.exporter, current);
  }

  return [...byExporter.values()]
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

function aggregateStructureProductRanking(
  rows: Array<CountryProductionProductStat | CountryConsumptionProductStat | CountryYearProductStat>,
  year: number,
  field: DataField,
  metric: Metric,
  limit: number,
) {
  const byProduct = new Map<string, { product: string; value: number }>();
  for (const row of rows) {
    if (row.year !== year) continue;
    const current = byProduct.get(row.product) || { product: row.product, value: 0 };
    current.value += getCountryStructureValue(row, field, metric);
    byProduct.set(row.product, current);
  }

  return [...byProduct.values()]
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

function getCountryExportTrendSeries(dataset: ComputedTradeDataset, country: string, metric: Metric) {
  const table2Rows = dataset.countryTradeYearStats
    .filter((row) => row.location === country)
    .map((row) => ({
      year: row.year,
      value: metric === "emissions" ? row.exportsKg : 0,
      sourceTable: "table2_trade_year" as const,
    }))
    .filter((row) => row.value > 0)
    .sort((a, b) => a.year - b.year);

  if (metric === "emissions" && table2Rows.length) {
    return table2Rows;
  }

  const fallbackRows = dataset.countryExportYearStats
    .filter((row) => row.location === country)
    .map((row) => ({
      year: row.year,
      value: metric === "emissions" ? row.exportsKg : row.exportQuantityTons,
      sourceTable: "table6_bilateral_export_year" as const,
    }))
    .filter((row) => row.value > 0)
    .sort((a, b) => a.year - b.year);

  return fallbackRows;
}

function summarizeTrend(series: Array<{ year: number; value: number }>, metric: Metric) {
  if (!series.length) return null;
  const first = series[0];
  const last = series[series.length - 1];
  const peak = [...series].sort((a, b) => b.value - a.value)[0];
  const changePct = first.value ? ((last.value - first.value) / first.value) * 100 : null;

  return {
    startYear: first.year,
    startValue: formatMetricValue(first.value, metric),
    endYear: last.year,
    endValue: formatMetricValue(last.value, metric),
    peakYear: peak.year,
    peakValue: formatMetricValue(peak.value, metric),
    changePct: changePct === null ? null : `${changePct >= 0 ? "+" : ""}${changePct.toFixed(1)}%`,
  };
}

export async function analyzeTradeMapQuestion(question: string): Promise<TradeMapChatAnalysis> {
  const dataset = await loadComputedDataset();
  const detectedCountries = detectCountries(question);
  const years = detectYears(question);
  const metric = detectMetric(question);
  const field = detectDataField(question);
  const directionalMode = detectDirectionalMode(question);
  const countries = directionalMode === "directional"
    ? detectDirectionalCountries(question, detectedCountries)
    : detectedCountries;
  const products = detectProducts(question);
  const asksForPeakYear = /(最高|最大|峰值|最多|top|peak)/i.test(question) && /(哪一年|哪个年份|哪年|year)/i.test(question);
  const asksForTotal = /(总量|多少|总共|合计|总和|规模)/.test(question);
  const asksForTrend = /(趋势|变化|每年|历年|时间序列)/.test(question);
  const wantsRanking = asksForRanking(question);
  const wantsStructureRanking = asksForProductOrSectorRanking(question);
  const usedUnsupportedIndustryTerm = userUsedUnsupportedIndustryTerm(question);
  const wantsCountryComparison = asksForCountryComparison(question);
  const topN = detectTopN(question);

  const parsed = {
    countries,
    years,
    metric,
    field,
    products,
    mode: (directionalMode ||
      (countries.length >= 2 ? "between" : countries.length === 1 ? "country" : "global")) as
      | "directional"
      | "between"
      | "country"
      | "global",
  };

  const evidence: EvidenceBlock[] = [];

  if (countries.length >= 2 && wantsCountryComparison) {
    const comparisonSeries = countries.map((country) => {
      const series = getCountryExportTrendSeries(dataset, country, metric);
      return {
        country,
        countryName: getCountryDisplayName(country),
        sourceTable: series[0]?.sourceTable ?? null,
        series,
        summary: summarizeTrend(series, metric),
      };
    });
    const available = comparisonSeries.filter((item) => item.series.length);
    const missing = comparisonSeries.filter((item) => !item.series.length);
    const sourceTables = Array.from(new Set(available.map((item) => item.sourceTable).filter(Boolean))) as string[];

    evidence.push({
      title: "国家出口端年度趋势对比",
      summary: `${countries.map(getCountryDisplayName).join("、")} 的出口端${metric === "emissions" ? "隐含碳排放" : "贸易量"}年度趋势对比；表 2 优先，缺少国家年度汇总时使用表 6 按出口方聚合补足。`,
      sourceTable: sourceTables.length ? sourceTables : ["table2_trade_year", "table6_bilateral_export_year"],
      data: {
        countries: countries.map(getCountryDisplayName),
        metric,
        field: "exports",
        availableCountries: available.map((item) => ({
          country: item.countryName,
          iso3: item.country,
          sourceTable: item.sourceTable,
          trendSummary: item.summary,
          yearlySeries: makeSeriesPreview(item.series, metric),
          rawYearlySeries: makeRawYearSeries(item.series),
        })),
        missingCountries: missing.map((item) => ({
          country: item.countryName,
          iso3: item.country,
        })),
      },
    });

    return {
      intent: "country-export-trend-comparison",
      parsed: {
        ...parsed,
        field: "exports",
        mode: "country",
      },
      evidence,
      fallbackAnswer: available.length
        ? `${available.map((item) => {
            const summary = item.summary;
            if (!summary) return `${item.countryName}暂无可比年度序列`;
            return `${item.countryName}从 ${summary.startYear} 年的 ${summary.startValue} 变化到 ${summary.endYear} 年的 ${summary.endValue}，峰值在 ${summary.peakYear} 年（${summary.peakValue}），累计变化 ${summary.changePct ?? "无法计算"}`;
          }).join("；")}。${missing.length ? `暂未找到 ${missing.map((item) => item.countryName).join("、")} 的可比年度序列。` : ""}`
        : `我暂时没有找到 ${countries.map(getCountryDisplayName).join("、")} 的可比出口端年度序列。`,
    };
  }

  if (countries.length >= 2) {
    const [first, second] = countries;
    const mode = directionalMode === "directional" ? "directional" : "between";
    const relevantRows = dataset.pairYearStats.filter((item) => {
      if (mode === "directional") {
        return item.exporter === first && item.importer === second;
      }
      return (
        (item.exporter === first && item.importer === second) ||
        (item.exporter === second && item.importer === first)
      );
    });

    if (products.length) {
      const productSeries = getPairProductSeries(relevantRows, dataset.pairYearProducts, products, metric);
      if (!productSeries.length) {
        return {
          intent: "no-product-data",
          parsed,
          evidence: [{
            title: "未命中双边部门数据",
            summary: "当前问题识别到了双边方向和产品/部门，但表 6 中没有找到该范围内的部门明细。",
            sourceTable: "table6_bilateral_export_year",
            data: {
              scope: buildPairScopeLabel(mode, first, second),
              products: products.map(getProductDisplayName),
              productIds: products,
              availableYearRange: dataset.yearRange,
            },
          }],
          fallbackAnswer: `我在表 6 中没有找到 ${buildPairScopeLabel(mode, first, second)} 的 ${products.map(getProductDisplayName).join("、")} 明细数据。可用年份范围是 ${dataset.yearRange[0]}-${dataset.yearRange[1]}。`,
        };
      }

      const peak = [...productSeries].sort((a, b) => b.value - a.value)[0];
      const targetYear = years[0];
      const exact = years.length ? productSeries.find((item) => item.year === targetYear) : null;
      const focused = exact || peak;
      evidence.push({
        title: "双边部门年度聚合",
        summary: `${buildPairScopeLabel(mode, first, second)} / ${products.map(getProductDisplayName).join("、")} 的年度聚合结果`,
        data: {
          scope: buildPairScopeLabel(mode, first, second),
          metric,
          products: products.map(getProductDisplayName),
          productIds: products,
          peakYear: peak.year,
          peakValue: formatMetricValue(peak.value, metric),
          requestedYear: exact
            ? {
                year: exact.year,
                value: formatMetricValue(exact.value, metric),
                productBreakdown: makeProductBreakdownPreview(exact.productBreakdown, metric),
              }
            : null,
          yearlySeries: makeSeriesPreview(productSeries.map((item) => ({ year: item.year, value: item.value })), metric),
          rawYearlySeries: makeRawYearSeries(productSeries.map((item) => ({ year: item.year, value: item.value }))),
          peakProductBreakdown: makeProductBreakdownPreview(peak.productBreakdown, metric),
          topProducts: getTopProducts(dataset.pairYearProducts, focused.keys, metric),
        },
      });

      return {
        intent: asksForPeakYear ? "pair-product-peak-year" : asksForTrend ? "pair-product-trend" : "pair-product-summary",
        parsed,
        evidence,
        fallbackAnswer: exact
          ? `${buildPairScopeLabel(mode, first, second)}在 ${exact.year} 年的${products.map(getProductDisplayName).join("、")}${metric === "emissions" ? "碳排放" : "贸易量"}为 ${formatMetricValue(exact.value, metric)}。`
          : `按表 6 的双边部门年度聚合结果，${buildPairScopeLabel(mode, first, second)}的${products.map(getProductDisplayName).join("、")}${metric === "emissions" ? "碳排放" : "贸易量"}峰值出现在 ${peak.year} 年，总量为 ${formatMetricValue(peak.value, metric)}。`,
      };
    }

    const yearlyTotals = new Map<number, { year: number; value: number; keys: string[] }>();
    for (const row of relevantRows) {
      const current = yearlyTotals.get(row.year) || { year: row.year, value: 0, keys: [] };
      current.value += metric === "emissions" ? row.emissionsKg : row.quantityTons;
      current.keys.push(getPairKey(row.exporter, row.importer, row.year));
      yearlyTotals.set(row.year, current);
    }

    const series = [...yearlyTotals.values()].sort((a, b) => a.year - b.year);
    if (!series.length) {
      return {
        intent: "no-data",
        parsed,
        evidence: [{
          title: "未命中双边数据",
          summary: "当前问题识别到了两个国家，但在表 6 中没有找到对应双边数据。",
          sourceTable: "table6_bilateral_export_year",
          data: { countries: countries.map(getCountryDisplayName), availableYearRange: dataset.yearRange },
        }],
        fallbackAnswer: `我暂时没有在表 6 里找到 ${getCountryDisplayName(first)} 和 ${getCountryDisplayName(second)} 的双边数据。可用年份范围是 ${dataset.yearRange[0]}-${dataset.yearRange[1]}。`,
      };
    }

    const peak = [...series].sort((a, b) => b.value - a.value)[0];
    const targetYear = years[0];
    const exact = years.length ? series.find((item) => item.year === targetYear) : null;
    const focusedKeys = exact ? exact.keys : peak.keys;
    evidence.push({
      title: "双边年度聚合",
      summary: `${buildPairScopeLabel(mode, first, second)} 的年度聚合结果`,
      sourceTable: "table6_bilateral_export_year",
      data: {
        scope: buildPairScopeLabel(mode, first, second),
        metric,
        peakYear: peak.year,
        peakValue: metric === "emissions" ? formatChineseMassFromKg(peak.value) : formatQuantity(peak.value),
        requestedYear: exact
          ? {
              year: exact.year,
              value: metric === "emissions" ? formatChineseMassFromKg(exact.value) : formatQuantity(exact.value),
            }
          : null,
        yearlySeries: makeSeriesPreview(series.map((item) => ({ year: item.year, value: item.value })), metric),
        rawYearlySeries: makeRawYearSeries(series.map((item) => ({ year: item.year, value: item.value }))),
        topProducts: getTopProducts(dataset.pairYearProducts, focusedKeys, metric),
      },
    });

    return {
      intent: asksForPeakYear ? "pair-peak-year" : asksForTrend ? "pair-trend" : "pair-summary",
      parsed,
      evidence,
      fallbackAnswer: exact
        ? `${buildPairScopeLabel(mode, first, second)}在 ${exact.year} 年的${metric === "emissions" ? "双边碳排放" : "贸易量"}为 ${metric === "emissions" ? formatChineseMassFromKg(exact.value) : formatQuantity(exact.value)}。`
        : `按表 6 的双边年度聚合结果，${buildPairScopeLabel(mode, first, second)}的${metric === "emissions" ? "碳排放" : "贸易量"}峰值出现在 ${peak.year} 年，总量为 ${metric === "emissions" ? formatChineseMassFromKg(peak.value) : formatQuantity(peak.value)}。`,
    };
  }

  if (countries.length === 1) {
    const [country] = countries;
    if (products.length) {
      const structureRows: Array<CountryProductionProductStat | CountryConsumptionProductStat | CountryYearProductStat> = field === "production"
        ? dataset.countryProductionProductStats.filter((item) => item.location === country)
        : field === "consumption"
          ? dataset.countryConsumptionProductStats.filter((item) => item.location === country)
          : field !== "imports" && field !== "netExports" && field !== "consMinusProd"
            ? dataset.countryYearProductStats.filter((item) => item.location === country)
            : [];

      const productSeries = getStructureSeries(structureRows, products, field, metric);
      if (productSeries.length) {
        const filteredSeries = years.length
          ? productSeries.filter((item) => years.includes(item.year))
          : productSeries;
        const peak = [...productSeries].sort((a, b) => b.value - a.value)[0];
        const label = getCountryProductFieldLabel(field, metric);
        const title = field === "production"
          ? "国家生产端年度结构"
          : field === "consumption"
            ? "国家消费端年度结构"
            : "国家部门年度出口结构";
        const summary = field === "production"
          ? `${getCountryDisplayName(country)} / ${products.map(getProductDisplayName).join("、")} 在表 3 中的年度生产结构`
          : field === "consumption"
            ? `${getCountryDisplayName(country)} / ${products.map(getProductDisplayName).join("、")} 在表 4 中的年度消费结构`
            : `${getCountryDisplayName(country)} / ${products.map(getProductDisplayName).join("、")} 在表 5 中的年度出口结构`;

        evidence.push({
          title,
          summary,
          sourceTable: field === "production"
            ? "table3_prod_structure_year"
            : field === "consumption"
              ? "table4_cons_structure_year"
              : "table5_export_structure_year",
          data: {
            country: getCountryDisplayName(country),
            field,
            metric,
            products: products.map(getProductDisplayName),
            productIds: products,
            peakYear: peak.year,
            peakValue: formatMetricValue(peak.value, metric),
            requestedYears: years.length
              ? makeSeriesPreview(filteredSeries.map((item) => ({ year: item.year, value: item.value })), metric)
              : null,
            yearlySeries: makeSeriesPreview(productSeries.map((item) => ({ year: item.year, value: item.value })), metric),
            rawYearlySeries: makeRawYearSeries(productSeries.map((item) => ({ year: item.year, value: item.value }))),
            peakProductBreakdown: makeProductBreakdownPreview(peak.productBreakdown, metric),
          },
        });

        return {
          intent: asksForPeakYear ? "country-product-peak-year" : asksForTrend ? "country-product-trend" : "country-product-summary",
          parsed,
          evidence,
          fallbackAnswer: years.length && filteredSeries.length
            ? `${getCountryDisplayName(country)}在 ${filteredSeries.map((item) => `${item.year} 年${products.map(getProductDisplayName).join("、")}${label}为 ${formatMetricValue(item.value, metric)}`).join("；")}。`
            : asksForTrend
              ? `${getCountryDisplayName(country)}${products.map(getProductDisplayName).join("、")}的历年${label}为：${formatSeriesInline(productSeries.map((item) => ({ year: item.year, value: item.value })), metric)}。`
              : `${getCountryDisplayName(country)}${products.map(getProductDisplayName).join("、")}的${label}峰值出现在 ${peak.year} 年，数值为 ${formatMetricValue(peak.value, metric)}。`,
        };
      }

      evidence.push({
        title: "未命中国家结构数据",
        summary: "当前问题识别到了国家和产品/部门，但对应结构表中没有找到该口径的数据。",
        sourceTable: field === "production"
          ? "table3_prod_structure_year"
          : field === "consumption"
            ? "table4_cons_structure_year"
            : "table5_export_structure_year",
        data: {
          country: getCountryDisplayName(country),
          field,
          products: products.map(getProductDisplayName),
          productIds: products,
          availableYearRange: dataset.yearRange,
        },
      });
    }

    if (
      !products.length &&
      wantsRanking &&
      field !== "imports" &&
      field !== "netExports" &&
      field !== "consMinusProd"
    ) {
      const targetYear = years[0] ?? dataset.yearRange[1];
      const structureRows = field === "production"
        ? dataset.countryProductionProductStats.filter((item) => item.location === country && item.year === targetYear)
        : field === "consumption"
          ? dataset.countryConsumptionProductStats.filter((item) => item.location === country && item.year === targetYear)
          : dataset.countryYearProductStats.filter((item) => item.location === country && item.year === targetYear);

      const topProducts = structureRows
        .map((item) => ({
          product: item.product,
          value: getCountryStructureValue(item, field, metric),
        }))
        .sort((a, b) => b.value - a.value)
        .slice(0, topN);

      if (topProducts.length) {
        const label = getCountryProductFieldLabel(field, metric);
        evidence.push({
          title: "国家年度结构排名",
          summary: `${getCountryDisplayName(country)} 在 ${targetYear} 年的 ${label} 产品/部门排名`,
          sourceTable: field === "production"
            ? "table3_prod_structure_year"
            : field === "consumption"
              ? "table4_cons_structure_year"
              : "table5_export_structure_year",
          data: {
            country: getCountryDisplayName(country),
            year: targetYear,
            field,
            metric,
            topProducts: makeTopProductPreview(topProducts, metric),
            rawTopProducts: makeRawTopProductPreview(topProducts),
          },
        });

        return {
          intent: "country-structure-ranking",
          parsed,
          evidence,
          fallbackAnswer: `${getCountryDisplayName(country)}在 ${targetYear} 年${label}排名前 ${topProducts.length} 的产品/部门为：${topProducts.map((item, index) => `${index + 1}. ${getProductDisplayName(item.product)} ${formatMetricValue(item.value, metric)}`).join("；")}。`,
        };
      }
    }

    const isProdConsField = field === "production" || field === "consumption" || field === "consMinusProd";
    
    if (!isProdConsField && field === "bilateral" && metric === "emissions" && !products.length) {
      const tradeRows = dataset.countryTradeYearStats.filter((item) => item.location === country);
      
      const exportSeries = tradeRows.map((row) => ({
        year: row.year,
        value: row.exportsKg,
      })).sort((a, b) => a.year - b.year);
      
      const importSeries = tradeRows.map((row) => ({
        year: row.year,
        value: row.importsKg,
      })).sort((a, b) => a.year - b.year);
      
      const totalSeries = tradeRows.map((row) => ({
        year: row.year,
        value: row.exportsKg + row.importsKg,
      })).sort((a, b) => a.year - b.year);
      
      const exportPeak = [...exportSeries].sort((a, b) => b.value - a.value)[0];
      const importPeak = [...importSeries].sort((a, b) => b.value - a.value)[0];
      const totalPeak = [...totalSeries].sort((a, b) => b.value - a.value)[0];
      
      const filteredExportSeries = years.length ? exportSeries.filter((item) => years.includes(item.year)) : exportSeries;
      const filteredImportSeries = years.length ? importSeries.filter((item) => years.includes(item.year)) : importSeries;
      const filteredTotalSeries = years.length ? totalSeries.filter((item) => years.includes(item.year)) : totalSeries;
      
      evidence.push({
        title: "国家年度总量",
        summary: `${getCountryDisplayName(country)} 在表 2 中的进出口隐含碳排放`,
        sourceTable: "table2_trade_year",
        data: {
          country: getCountryDisplayName(country),
          field: "both-exports-imports",
          metric,
          exportPeakYear: exportPeak?.year ?? null,
          exportPeakValue: exportPeak ? formatMetricValue(exportPeak.value, metric) : null,
          importPeakYear: importPeak?.year ?? null,
          importPeakValue: importPeak ? formatMetricValue(importPeak.value, metric) : null,
          totalPeakYear: totalPeak?.year ?? null,
          totalPeakValue: totalPeak ? formatMetricValue(totalPeak.value, metric) : null,
          exportRequestedYears: years.length ? makeSeriesPreview(filteredExportSeries, metric) : null,
          importRequestedYears: years.length ? makeSeriesPreview(filteredImportSeries, metric) : null,
          totalRequestedYears: years.length ? makeSeriesPreview(filteredTotalSeries, metric) : null,
          exportYearlySeries: makeSeriesPreview(exportSeries, metric),
          importYearlySeries: makeSeriesPreview(importSeries, metric),
          totalYearlySeries: makeSeriesPreview(totalSeries, metric),
          rawExportSeries: makeRawYearSeries(exportSeries),
          rawImportSeries: makeRawYearSeries(importSeries),
          rawTotalSeries: makeRawYearSeries(totalSeries),
        },
      });

      const exportLabel = getCountryFieldLabel("exports", metric);
      const importLabel = getCountryFieldLabel("imports", metric);
      const totalLabel = "贸易隐含碳排放总量";
      
      return {
        intent: asksForPeakYear ? "country-peak-year" : asksForTrend ? "country-trend" : "country-summary",
        parsed,
        evidence,
        fallbackAnswer: asksForPeakYear
          ? `${getCountryDisplayName(country)}的${exportLabel}峰值出现在 ${exportPeak.year} 年，数值为 ${formatMetricValue(exportPeak.value, metric)}；${importLabel}峰值出现在 ${importPeak.year} 年，数值为 ${formatMetricValue(importPeak.value, metric)}；${totalLabel}峰值出现在 ${totalPeak.year} 年，数值为 ${formatMetricValue(totalPeak.value, metric)}。`
          : asksForTrend
            ? `${getCountryDisplayName(country)}的历年${exportLabel}为：${formatSeriesInline(exportSeries, metric)}；历年${importLabel}为：${formatSeriesInline(importSeries, metric)}；历年${totalLabel}为：${formatSeriesInline(totalSeries, metric)}。`
            : `${getCountryDisplayName(country)}的${exportLabel}峰值出现在 ${exportPeak.year} 年，数值为 ${formatMetricValue(exportPeak.value, metric)}；${importLabel}峰值出现在 ${importPeak.year} 年，数值为 ${formatMetricValue(importPeak.value, metric)}；${totalLabel}峰值出现在 ${totalPeak.year} 年，数值为 ${formatMetricValue(totalPeak.value, metric)}。`,
      };
    }
    
    const countryTotalSource = getCountryTotalRows(dataset, field, metric);
    const totalRows = countryTotalSource.rows.filter((item) => item.location === country);

    const series = totalRows
      .map((row) => ({
        year: row.year,
        value: getCountryTotalFieldValue(row, field, metric),
      }))
      .sort((a, b) => a.year - b.year);
    const filteredSeries = years.length ? series.filter((item) => years.includes(item.year)) : series;
    const peak = [...series].sort((a, b) => b.value - a.value)[0];
    const fieldLabel = getCountryFieldLabel(field, metric);

    evidence.push({
      title: "国家年度总量",
      summary: `${getCountryDisplayName(country)} 在${countryTotalSource.tableLabel}中的年度${fieldLabel}`,
      sourceTable: countryTotalSource.sourceTable,
      data: {
        country: getCountryDisplayName(country),
        field,
        metric,
        peakYear: peak?.year ?? null,
        peakValue: peak ? formatMetricValue(peak.value, metric) : null,
        requestedYears: years.length ? makeSeriesPreview(filteredSeries, metric) : null,
        yearlySeries: makeSeriesPreview(series, metric),
        rawYearlySeries: makeRawYearSeries(series),
      },
    });

    return {
      intent: asksForPeakYear ? "country-peak-year" : asksForTrend ? "country-trend" : "country-summary",
      parsed,
      evidence,
      fallbackAnswer: filteredSeries.length && years.length
        ? `${getCountryDisplayName(country)}在 ${filteredSeries.map((item) => `${item.year} 年${fieldLabel}为 ${formatMetricValue(item.value, metric)}`).join("；")}。`
        : asksForTrend
          ? `${getCountryDisplayName(country)}的历年${fieldLabel}为：${formatSeriesInline(series, metric)}。`
          : peak
            ? `${getCountryDisplayName(country)}的${fieldLabel}峰值出现在 ${peak.year} 年，数值为 ${formatMetricValue(peak.value, metric)}。`
            : `我暂时没有找到 ${getCountryDisplayName(country)} 的对应年度数据。`,
    };
  }

  const globalSource = getCountryTotalRows(dataset, field, metric);
  const globalSourceRows = globalSource.rows;

  if (wantsStructureRanking) {
    const targetYear = years[0] ?? dataset.yearRange[1];
    const structureRows: Array<CountryProductionProductStat | CountryConsumptionProductStat | CountryYearProductStat> = field === "production"
      ? dataset.countryProductionProductStats
      : field === "consumption"
        ? dataset.countryConsumptionProductStats
        : field !== "imports" && field !== "netExports" && field !== "consMinusProd"
          ? dataset.countryYearProductStats
          : [];
    const sourceTable = field === "production"
      ? "table3_prod_structure_year"
      : field === "consumption"
        ? "table4_cons_structure_year"
        : "table5_export_structure_year";
    const label = getCountryProductFieldLabel(field === "bilateral" ? "exports" : field, metric);
    const topProducts = aggregateStructureProductRanking(
      structureRows,
      targetYear,
      field === "bilateral" ? "exports" : field,
      metric,
      topN,
    );

    evidence.push({
      title: "全球年度产品/部门排名",
      summary: `${targetYear} 年全球${label}按产品/部门聚合后的排名${usedUnsupportedIndustryTerm ? "；用户提到的“行业”在本数据中对应可分析口径为产品/部门。" : ""}`,
      sourceTable,
      data: {
        year: targetYear,
        field,
        metric,
        requestedTermAdjustedTo: usedUnsupportedIndustryTerm ? "产品/部门" : null,
        topProducts: makeTopProductPreview(topProducts, metric),
        rawTopProducts: makeRawTopProductPreview(topProducts),
      },
    });

    return {
      intent: "global-structure-ranking",
      parsed,
      evidence,
      fallbackAnswer: topProducts.length
        ? `${usedUnsupportedIndustryTerm ? "数据中没有单独的“行业”维度；以下按产品/部门口径统计。" : ""}${targetYear} 年全球${label}最高的产品/部门为：${topProducts.map((item, index) => `${index + 1}. ${getProductDisplayName(item.product)} ${formatMetricValue(item.value, metric)}`).join("；")}。`
        : `我暂时没有找到 ${targetYear} 年可用于产品/部门排名的${label}数据。`,
    };
  }

  if (wantsRanking) {
    const targetYear = years[0] ?? dataset.yearRange[1];
    const includeZeroValues = !asksForCountryCoverage(question);
    const countriesOnly = asksForCountriesOnly(question);
    const ranking = globalSourceRows
      .filter((row) => row.year === targetYear)
      .filter((row) => !countriesOnly || !AGGREGATE_LOCATION_CODES.has(row.location))
      .map((row) => ({
        location: row.location,
        value: getCountryTotalFieldValue(row, field, metric),
      }))
      .filter((row) => includeZeroValues || row.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, topN);

      evidence.push({
        title: asksForCountryCoverage(question) ? "年度有数据国家列表" : "年度国家排名",
        summary: asksForCountryCoverage(question)
          ? `${targetYear} 年具有${getCountryFieldLabel(field, metric)}记录的国家/地区列表`
          : `${targetYear} 年各国家/地区的 ${getCountryFieldLabel(field, metric)} 排名`,
        sourceTable: globalSource.sourceTable,
        data: {
        year: targetYear,
        field,
        metric,
        countryCount: ranking.length,
        topCountries: makeTopCountryPreview(ranking, metric),
        rawTopCountries: makeRawTopCountryPreview(ranking),
      },
    });

    if (field === "exports") {
      const exportStructureRanking = aggregateExportStructureRanking(
        countriesOnly
          ? dataset.countryYearProductStats.filter((row) => !AGGREGATE_LOCATION_CODES.has(row.location))
          : dataset.countryYearProductStats,
        targetYear,
        metric,
        topN,
      );
      const bilateralExportRanking = aggregateBilateralExportRanking(
        countriesOnly
          ? dataset.pairYearStats.filter((row) => !AGGREGATE_LOCATION_CODES.has(row.exporter))
          : dataset.pairYearStats,
        targetYear,
        metric,
        topN,
      );

      if (exportStructureRanking.length || bilateralExportRanking.length) {
        evidence.push({
          title: "出口端排名多表交叉校验",
          summary: `${targetYear} 年出口端${metric === "emissions" ? "隐含碳排放" : "贸易量"}排名同时检查表 2、表 5 和表 6；表 5 是国家-产品出口结构，表 6 是出口方-进口方双边明细。`,
          sourceTable: ["table2_trade_year", "table5_export_structure_year", "table6_bilateral_export_year"],
          data: {
            year: targetYear,
            field,
            metric,
            table2Ranking: makeTopCountryPreview(ranking, metric),
            table2RawRanking: makeRawTopCountryPreview(ranking),
            table5Ranking: makeTopCountryPreview(exportStructureRanking, metric),
            table5RawRanking: makeRawTopCountryPreview(exportStructureRanking),
            table6Ranking: makeTopCountryPreview(bilateralExportRanking, metric),
            table6RawRanking: makeRawTopCountryPreview(bilateralExportRanking),
            consistencyNote: "表 2 与表 5通常应接近或一致；表 6由双边明细按出口方汇总，可用于校验出口流向明细，但覆盖口径可能与表 2/5 不完全一致。",
          },
        });
      }
    }

    return {
      intent: "global-ranking",
      parsed,
      evidence,
      fallbackAnswer: ranking.length
        ? asksForCountryCoverage(question)
          ? `${targetYear} 年具有${getCountryFieldLabel(field, metric)}记录的国家/地区共有 ${ranking.length} 个：${ranking.map((item) => `${getCountryDisplayName(item.location)}（${formatMetricValue(item.value, metric)}）`).join("；")}。`
          : `${targetYear} 年${getCountryFieldLabel(field, metric)}排名前 ${ranking.length} 的国家/地区为：${ranking.map((item, index) => `${index + 1}. ${getCountryDisplayName(item.location)} ${formatMetricValue(item.value, metric)}`).join("；")}。`
        : `我暂时没有找到 ${targetYear} 年的国家排名数据。`,
    };
  }

  const globalByYear = new Map<number, number>();
  for (const row of globalSourceRows) {
    const current = globalByYear.get(row.year) || 0;
    globalByYear.set(row.year, current + getCountryTotalFieldValue(row, field, metric));
  }
  const globalSeries = [...globalByYear.entries()].map(([year, value]) => ({ year, value })).sort((a, b) => a.year - b.year);
  const peak = [...globalSeries].sort((a, b) => b.value - a.value)[0];

  evidence.push({
    title: "全球年度汇总",
    summary: `基于${globalSource.tableLabel}对所有国家/地区 ${getCountryFieldLabel(field, metric)} 做的年度汇总`,
    sourceTable: globalSource.sourceTable,
    data: {
      field,
      metric,
      peakYear: peak.year,
      peakValue: formatMetricValue(peak.value, metric),
      yearlySeries: makeSeriesPreview(globalSeries, metric),
      rawYearlySeries: makeRawYearSeries(globalSeries),
    },
  });

  return {
    intent: asksForPeakYear ? "global-peak-year" : asksForTotal ? "global-summary" : "global-summary",
    parsed,
    evidence,
    fallbackAnswer: `按年度汇总，全球${getCountryFieldLabel(field, metric)}峰值出现在 ${peak.year} 年，总量为 ${formatMetricValue(peak.value, metric)}。`,
  };
}
