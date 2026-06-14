import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const sourcePath = path.join(process.cwd(), "public/data/al-carbon-emissions.json");
const outputPath = path.join(process.cwd(), "public/data/trade-map-agent-index.json");

function pairKey(exporter, importer, year) {
  return `${exporter}|${importer}|${year}`;
}

function productKey(exporter, importer, year, product) {
  return `${exporter}|${importer}|${year}|${product}`;
}

function countryProductKey(location, year, product) {
  return `${location}|${year}|${product}`;
}

async function main() {
  const raw = await readFile(sourcePath, "utf8");
  const data = JSON.parse(raw);

  const pairYearTotals = new Map();
  const pairYearProductTotals = new Map();
  const countryYearProductTotals = new Map();
  const countryProdConsYearStats = [];
  const countryProductionProductStats = new Map();
  const countryConsumptionProductStats = new Map();

  for (const row of data.table6_bilateral_export_year || []) {
    const exporter = row.exporter_location_code;
    const importer = row.importer_location_code;
    const year = Number(row.year);
    const product = row["product_id / sector"];
    const emissionsKg = Number(row.embodied_exports_kgco2e || 0);
    const quantityTons = Number(row.export_qty_eq_t || 0);

    const totalKey = pairKey(exporter, importer, year);
    const currentTotal = pairYearTotals.get(totalKey) || {
      year,
      exporter,
      importer,
      emissionsKg: 0,
      quantityTons: 0,
    };
    currentTotal.emissionsKg += emissionsKg;
    currentTotal.quantityTons += quantityTons;
    pairYearTotals.set(totalKey, currentTotal);

    const sectorKey = productKey(exporter, importer, year, product);
    const currentProduct = pairYearProductTotals.get(sectorKey) || {
      year,
      exporter,
      importer,
      product,
      emissionsKg: 0,
      quantityTons: 0,
    };
    currentProduct.emissionsKg += emissionsKg;
    currentProduct.quantityTons += quantityTons;
    pairYearProductTotals.set(sectorKey, currentProduct);
  }

  for (const row of data.table5_export_structure_year || []) {
    const location = row.location_code;
    const year = Number(row.year);
    const product = row["product_id / sector"];
    const emissionsKg = Number(row.embodied_exports_kgco2e || 0);
    const quantityTons = Number(row.export_qty_eq_t || 0);
    const key = countryProductKey(location, year, product);
    const current = countryYearProductTotals.get(key) || {
      year,
      location,
      product,
      exportsKg: 0,
      exportQuantityTons: 0,
    };
    current.exportsKg += emissionsKg;
    current.exportQuantityTons += quantityTons;
    countryYearProductTotals.set(key, current);
  }

  for (const row of data.table1_prod_cons_year || []) {
    countryProdConsYearStats.push({
      year: Number(row.year),
      location: row.location_code,
      productionKg: Number(row.production_based_emissions_kgco2e || 0),
      consumptionKg: Number(row.consumption_based_emissions_kgco2e || 0),
      consMinusProdKg: Number(row.cons_minus_prod_kgco2e || 0),
    });
  }

  for (const row of data.table3_prod_structure_year || []) {
    const key = countryProductKey(row.location_code, Number(row.year), row.product_id);
    const current = countryProductionProductStats.get(key) || {
      year: Number(row.year),
      location: row.location_code,
      product: row.product_id,
      productionKg: 0,
    };
    current.productionKg += Number(row.production_based_emissions_kgco2e || 0);
    countryProductionProductStats.set(key, current);
  }

  for (const row of data.table4_cons_structure_year || []) {
    const key = countryProductKey(row.location_code, Number(row.year), row.source_product_id);
    const current = countryConsumptionProductStats.get(key) || {
      year: Number(row.year),
      location: row.location_code,
      product: row.source_product_id,
      consumptionKg: 0,
    };
    current.consumptionKg += Number(row.consumption_based_emissions_kgco2e || 0);
    countryConsumptionProductStats.set(key, current);
  }

  const countryTradeYearStats = (data.table2_trade_year || []).map((row) => ({
    year: Number(row.year),
    location: row.location_code,
    exportsKg: Number(row.embodied_exports_kgco2e || 0),
    importsKg: Number(row.embodied_imports_kgco2e || 0),
    netExportsKg: Number(row.net_embodied_exports_kgco2e || 0),
  }));

  const years = countryTradeYearStats.map((row) => row.year);
  const index = {
    metadata: {
      source: "public/data/al-carbon-emissions.json",
      generatedAt: new Date().toISOString(),
      description: "Pre-aggregated agent index for bilateral/year/product trade-map QA.",
    },
    yearRange: [Math.min(...years), Math.max(...years)],
    countryProdConsYearStats,
    countryProductionProductStats: [...countryProductionProductStats.values()].sort((a, b) =>
      a.location.localeCompare(b.location) ||
      a.year - b.year ||
      a.product.localeCompare(b.product),
    ),
    countryConsumptionProductStats: [...countryConsumptionProductStats.values()].sort((a, b) =>
      a.location.localeCompare(b.location) ||
      a.year - b.year ||
      a.product.localeCompare(b.product),
    ),
    pairYearTotals: [...pairYearTotals.values()].sort((a, b) =>
      a.exporter.localeCompare(b.exporter) ||
      a.importer.localeCompare(b.importer) ||
      a.year - b.year,
    ),
    pairYearProductTotals: [...pairYearProductTotals.values()].sort((a, b) =>
      a.exporter.localeCompare(b.exporter) ||
      a.importer.localeCompare(b.importer) ||
      a.year - b.year ||
      a.product.localeCompare(b.product),
    ),
    countryYearProductTotals: [...countryYearProductTotals.values()].sort((a, b) =>
      a.location.localeCompare(b.location) ||
      a.year - b.year ||
      a.product.localeCompare(b.product),
    ),
    countryTradeYearStats,
  };

  await writeFile(outputPath, `${JSON.stringify(index)}\n`);
  console.log(`Wrote ${outputPath}`);
  console.log(`pairYearTotals: ${index.pairYearTotals.length}`);
  console.log(`pairYearProductTotals: ${index.pairYearProductTotals.length}`);
  console.log(`countryYearProductTotals: ${index.countryYearProductTotals.length}`);
  console.log(`countryProdConsYearStats: ${index.countryProdConsYearStats.length}`);
  console.log(`countryProductionProductStats: ${index.countryProductionProductStats.length}`);
  console.log(`countryConsumptionProductStats: ${index.countryConsumptionProductStats.length}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
