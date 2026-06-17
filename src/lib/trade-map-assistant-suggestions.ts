export function getFallbackTradeMapAssistantSuggestions() {
  const suggestions = [
    "具有出口量的国家有哪些？",
    "2024 年出口量排名前 10 的国家有哪些？",
    "中国出口到美国的历年碳排放是多少？请用柱状图展示",
  ];

  return Array.from(new Set(suggestions)).slice(0, 3);
}
