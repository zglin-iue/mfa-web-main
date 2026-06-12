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

type TradeEmissionsData = {
  year: number;
  location_code: string;
  embodied_exports_kgco2e: number;
  embodied_imports_kgco2e: number;
  net_embodied_exports_kgco2e: number;
};

type AluminumCarbonEmissionsData = {
  table2_trade_year: TradeEmissionsData[];
  table6_bilateral_export_year: BilateralExportData[];
};

export type TradeMapChatContext = {
  selectedCountryIso3?: string | null;
  selectedYear?: number | null;
  selectedCommodity?: string | null;
  selectedDataField?: "emissions" | "quantity" | null;
  tradeDirection?: "export" | "import" | "both" | null;
};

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
  pairYearProducts: Map<string, Map<string, ProductStat>>;
  yearRange: [number, number];
};

export type EvidenceBlock = {
  title: string;
  summary: string;
  data: Record<string, unknown>;
};

export type TradeMapChatAnalysis = {
  intent: string;
  parsed: {
    countries: string[];
    years: number[];
    metric: "emissions" | "quantity";
    mode: "directional" | "between" | "country" | "global";
  };
  evidence: EvidenceBlock[];
  fallbackAnswer: string;
};

let datasetCache: Promise<ComputedTradeDataset> | null = null;

const DOMAIN_KEYWORDS = [
  "贸易",
  "碳",
  "排放",
  "隐含",
  "出口",
  "进口",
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
  "Machinery Equipment": "机械设备",
  "Electrical Engineering": "电气设备",
  Transportation: "交通运输",
  "Building Construction": "建筑业",
  "Consumer Durables": "耐用消费品",
  "Containers Packaging": "容器包装",
  Others: "其他",
};

function formatChineseMassFromKg(num: number) {
  const tons = num / 1000;
  if (tons >= 1e8) return `${(tons / 1e8).toFixed(2)}亿吨`;
  if (tons >= 1e4) return `${(tons / 1e4).toFixed(2)}万吨`;
  if (tons >= 1e3) return `${(tons / 1e3).toFixed(2)}千吨`;
  return `${tons.toFixed(2)}吨`;
}

function formatQuantity(num: number) {
  if (num >= 1e8) return `${(num / 1e8).toFixed(2)}亿吨`;
  if (num >= 1e4) return `${(num / 1e4).toFixed(2)}万吨`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(2)}千吨`;
  return `${num.toFixed(2)}吨`;
}

function getCountryDisplayName(iso3: string) {
  return ISO3_TO_LABEL[iso3] || iso3;
}

function normalizeQuestion(input: string) {
  return input.toLowerCase().replace(/\s+/g, "");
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

export function isTradeMapDataQuestion(question: string) {
  const normalized = normalizeQuestion(question);
  return DOMAIN_KEYWORDS.some((keyword) => normalized.includes(keyword.toLowerCase().replace(/\s+/g, "")));
}

function detectCountries(question: string, uiContext?: TradeMapChatContext) {
  const normalized = normalizeQuestion(question);

  for (const pairAlias of PAIR_ALIASES) {
    if (normalized.includes(pairAlias.alias)) {
      return [...pairAlias.countries];
    }
  }

  const countries: string[] = [];

  for (const [alias, iso3] of COUNTRY_ALIASES) {
    if (normalized.includes(alias) && !countries.includes(iso3)) {
      countries.push(iso3);
    }
    if (countries.length >= 2) break;
  }

  if (!countries.length && uiContext?.selectedCountryIso3) {
    countries.push(uiContext.selectedCountryIso3);
  }

  return countries;
}

function detectYears(question: string, uiContext?: TradeMapChatContext) {
  const years = [...question.matchAll(/\b(20\d{2}|19\d{2})\b/g)].map((match) => Number(match[1]));
  if (!years.length && uiContext?.selectedYear) {
    return [uiContext.selectedYear];
  }
  return Array.from(new Set(years));
}

function detectMetric(question: string, uiContext?: TradeMapChatContext) {
  if (/(吨|数量|quantity|qty|出口量|贸易量)/i.test(question)) return "quantity";
  if (/(碳|排放|co2|emission)/i.test(question)) return "emissions";
  return uiContext?.selectedDataField === "quantity" ? "quantity" : "emissions";
}

function detectDirectionalMode(question: string) {
  if (/(之间|双边|互相)/.test(question)) return "between";
  if (/(对|向|出口到|进口自|from|to)/i.test(question)) return "directional";
  return null;
}

function getPairKey(exporter: string, importer: string, year: number) {
  return `${exporter}|${importer}|${year}`;
}

async function loadComputedDataset(): Promise<ComputedTradeDataset> {
  if (!datasetCache) {
    datasetCache = (async () => {
      const raw = await readFile(
        path.join(process.cwd(), "public/data/al-carbon-emissions.json"),
        "utf8",
      );
      const data = JSON.parse(raw) as AluminumCarbonEmissionsData;

      const pairYearMap = new Map<string, PairYearStat>();
      const productMap = new Map<string, Map<string, ProductStat>>();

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

function getTopProducts(
  productMap: Map<string, Map<string, ProductStat>>,
  keys: string[],
  metric: "emissions" | "quantity",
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

function buildPairScopeLabel(mode: "directional" | "between", exporter: string, importer: string) {
  if (mode === "directional") {
    return `${getCountryDisplayName(exporter)} -> ${getCountryDisplayName(importer)}`;
  }
  return `${getCountryDisplayName(exporter)} 与 ${getCountryDisplayName(importer)} 双向合计`;
}

export async function analyzeTradeMapQuestion(
  question: string,
  uiContext?: TradeMapChatContext,
): Promise<TradeMapChatAnalysis> {
  const dataset = await loadComputedDataset();
  const countries = detectCountries(question, uiContext);
  const years = detectYears(question, uiContext);
  const metric = detectMetric(question, uiContext);
  const directionalMode = detectDirectionalMode(question);
  const asksForPeakYear = /(最高|最大|峰值|最多|top|peak)/i.test(question) && /(哪一年|哪个年份|哪年|year)/i.test(question);
  const asksForTotal = /(总量|多少|总共|合计|总和|规模)/.test(question);
  const asksForTrend = /(趋势|变化|每年|历年|时间序列)/.test(question);

  const parsed = {
    countries,
    years,
    metric,
    mode: (directionalMode ||
      (countries.length >= 2 ? "between" : countries.length === 1 ? "country" : "global")) as
      | "directional"
      | "between"
      | "country"
      | "global",
  };

  const evidence: EvidenceBlock[] = [];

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
    const direction = /进口|imports?/i.test(question) ? "import" : /出口|exports?/i.test(question) ? "export" : null;
    const rows = dataset.countryTradeYearStats.filter((item) => item.location === country);
    const series = rows.map((row) => ({
      year: row.year,
      value: direction === "import" ? row.importsKg : direction === "export" ? row.exportsKg : metric === "emissions" ? Math.max(row.exportsKg, row.importsKg) : row.exportsKg,
    }));
    const filteredSeries = years.length ? series.filter((item) => years.includes(item.year)) : series;
    const peak = [...series].sort((a, b) => b.value - a.value)[0];

    evidence.push({
      title: "国家年度贸易数据",
      summary: `${getCountryDisplayName(country)} 在表 2 中的年度贸易碳排放`,
      data: {
        country: getCountryDisplayName(country),
        direction: direction || "auto",
        peakYear: peak?.year ?? null,
        peakValue: peak ? formatChineseMassFromKg(peak.value) : null,
        requestedYears: makeSeriesPreview(filteredSeries, "emissions"),
      },
    });

    return {
      intent: asksForPeakYear ? "country-peak-year" : "country-summary",
      parsed,
      evidence,
      fallbackAnswer: filteredSeries.length
        ? `${getCountryDisplayName(country)}在 ${filteredSeries.map((item) => item.year).join("、")} 年的相关数据已找到。`
        : peak
          ? `${getCountryDisplayName(country)}的相关峰值年份是 ${peak.year}，总量为 ${formatChineseMassFromKg(peak.value)}。`
          : `我暂时没有找到 ${getCountryDisplayName(country)} 的对应年度数据。`,
    };
  }

  const globalByYear = new Map<number, number>();
  for (const row of dataset.countryTradeYearStats) {
    const current = globalByYear.get(row.year) || 0;
    globalByYear.set(row.year, current + row.exportsKg);
  }
  const globalSeries = [...globalByYear.entries()].map(([year, value]) => ({ year, value }));
  const peak = [...globalSeries].sort((a, b) => b.value - a.value)[0];

  evidence.push({
    title: "全球年度出口隐含碳排放",
    summary: "基于表 2 对所有国家年度出口隐含碳排放做的汇总",
    data: {
      peakYear: peak.year,
      peakValue: formatChineseMassFromKg(peak.value),
      yearlySeries: makeSeriesPreview(globalSeries, "emissions"),
    },
  });

  return {
    intent: asksForPeakYear ? "global-peak-year" : asksForTotal ? "global-summary" : "global-summary",
    parsed,
    evidence,
    fallbackAnswer: `按表 2 汇总，全球出口隐含碳排放峰值出现在 ${peak.year} 年，总量为 ${formatChineseMassFromKg(peak.value)}。`,
  };
}
