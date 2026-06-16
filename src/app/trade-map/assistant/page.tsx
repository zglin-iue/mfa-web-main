import TradeMapAssistantPage from "@/components/trade-map/TradeMapAssistantPage";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function readString(value: string | string[] | undefined, fallback: string | null = null) {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.length) return value[0];
  return fallback;
}

function readNumber(value: string | string[] | undefined, fallback: number) {
  const raw = readString(value);
  const parsed = raw ? Number(raw) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

export default async function AssistantPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const query = await searchParams;

  return (
    <TradeMapAssistantPage
      selectedCountryIso3={readString(query.countryIso3)}
      selectedCountryName={readString(query.countryName)}
      selectedYear={readNumber(query.year, 2024)}
      selectedCommodity={readString(query.commodity, "全部铝相关产品") || "全部铝相关产品"}
      selectedDataField={readString(query.dataField, "emissions") === "quantity" ? "quantity" : "emissions"}
      tradeDirection={readString(query.tradeDirection, "both") === "import"
        ? "import"
        : readString(query.tradeDirection, "both") === "export"
          ? "export"
          : "both"}
      selectedExporter={readString(query.exporter)}
      selectedImporter={readString(query.importer)}
    />
  );
}
