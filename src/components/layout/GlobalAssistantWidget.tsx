"use client";

import { useMemo } from "react";
import { usePathname } from "next/navigation";
import TradeMapChatWidget from "@/components/trade-map/TradeMapChatWidget";
import { useAluminumData } from "@/components/providers/DataProvider";

const HIDDEN_PATHS = new Set(["/"]);
const HIDDEN_PATH_PREFIXES = ["/trade-map"];

export default function GlobalAssistantWidget() {
  const pathname = usePathname();
  const { selectedYear } = useAluminumData();

  const shouldRender = useMemo(() => {
    if (!pathname) return false;
    // 首页不显示（顶部已有“大模型智能体”入口）
    if (HIDDEN_PATHS.has(pathname)) return false;
    // 在 AI 助手 / 贸易地图页面不显示（这些页面已有专属对话组件）
    if (HIDDEN_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return false;
    return true;
  }, [pathname]);

  if (!shouldRender) return null;

  return (
    <TradeMapChatWidget
      selectedCountryIso3={null}
      selectedCountryName={null}
      selectedYear={selectedYear}
      selectedCommodity="全部铝相关产品"
      selectedDataField="emissions"
      tradeDirection="both"
      selectedExporter={null}
      selectedImporter={null}
    />
  );
}
