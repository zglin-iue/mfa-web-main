'use client';

import dynamic from 'next/dynamic';

const TradeMap = dynamic(() => import('@/components/trade-map/TradeMap'), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[520px] flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
    </div>
  ),
});

export default function TradeMapPage() {
  return (
    <div className="min-h-screen flex items-start justify-center px-6 py-6">
      <div className="w-full max-w-[1600px]">
        <TradeMap />
      </div>
    </div>
  );
}
