export function getFallbackTradeMapAssistantSuggestions() {
  const suggestions = [
    "2024 年全球出口端碳排放是多少？",
    "用柱状图展示中国出口到美国的历年碳排放是多少？",
    "分析中国出口端碳排放历年趋势，并用折线图绘制历年同比。",
  ];

  return Array.from(new Set(suggestions)).slice(0, 3);
}
