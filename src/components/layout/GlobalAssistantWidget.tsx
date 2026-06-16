"use client";

import { useMemo } from "react";
import { usePathname } from "next/navigation";
import TradeMapChatWidget from "@/components/trade-map/TradeMapChatWidget";
import { useAluminumData } from "@/components/providers/DataProvider";

const HIDDEN_PATH_PREFIXES = ["/trade-map"];
const ENABLED_PATHS = new Set(["/", "/download", "/globe"]);

export default function GlobalAssistantWidget() {
  const pathname = usePathname();
  const { selectedYear } = useAluminumData();

  const shouldRender = useMemo(() => {
    if (!pathname) return false;
    if (HIDDEN_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return false;
    return ENABLED_PATHS.has(pathname);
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
