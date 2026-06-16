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
    "展示中国出口到美国的历年碳排放，以柱状图形式呈现，并在同一张柱状图上显示同比折线图",
    `${selectedCountryLabel}在 ${selectedYear} 年的出口隐含碳排放是多少？`,
    `${selectedCountryLabel}的出口隐含碳排放峰值出现在什么年份？`,
  ];

  return Array.from(new Set(suggestions)).slice(0, 3);
}
