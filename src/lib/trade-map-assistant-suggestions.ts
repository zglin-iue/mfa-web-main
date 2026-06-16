export type TradeMapAssistantSuggestionContext = {
  selectedCountryIso3?: string | null;
  selectedCountryName?: string | null;
  selectedYear?: number | null;
  selectedCommodity?: string | null;
  selectedDataField?: "emissions" | "quantity" | null;
  tradeDirection?: "export" | "import" | "both" | null;
  selectedExporter?: string | null;
  selectedImporter?: string | null;
};

export function getFallbackTradeMapAssistantSuggestions(context: TradeMapAssistantSuggestionContext) {
  const selectedCountryLabel = context.selectedCountryName || "当前国家";
  const selectedYear = context.selectedYear || 2024;

  const suggestions = [
    "中美之间历年碳排放的量是多少？请你生成柱状图给我",
    `${selectedCountryLabel}在 ${selectedYear} 年的出口隐含碳排放是多少？`,
    `${selectedCountryLabel}的碳排放峰值出现在什么年份？`,
    "全球出口隐含碳排放最高的年份是哪一年？",
  ];

  if (context.selectedExporter && context.selectedImporter) {
    suggestions.unshift(`在当前筛选口径下，${context.selectedExporter} 到 ${context.selectedImporter} 的峰值年份是哪一年？`);
  }

  return Array.from(new Set(suggestions)).slice(0, 4);
}
