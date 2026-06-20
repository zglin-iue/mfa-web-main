'use client';

import dynamic from "next/dynamic";

const TradeNetwork = dynamic(() => import("./TradeNetwork"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[calc(100dvh-4rem)] min-h-[640px] items-center justify-center bg-black">
      <div className="font-mono text-xs tracking-[0.08em] text-white/45">Loading trade network...</div>
    </div>
  ),
});

export default function TradeNetworkClient() {
  return <TradeNetwork />;
}
