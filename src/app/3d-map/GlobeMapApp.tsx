'use client';

import { useState } from 'react';

const IFRAME_SRC = '/3d-map-assets/index.html';

export default function GlobeMapApp() {
  const [loading, setLoading] = useState(true);

  return (
    <section className="relative w-full h-[calc(100vh-4rem)] bg-black overflow-hidden">
      {loading && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black text-white">
          <div className="text-lg font-medium tracking-widest animate-pulse">
            LOADING
          </div>
          <p className="mt-2 text-sm text-gray-400">
            正在加载 3D Map 可视化模块…
          </p>
        </div>
      )}
      <iframe
        src={IFRAME_SRC}
        title="3D Map"
        className="w-full h-full border-0"
        allow="autoplay"
        onLoad={() => setLoading(false)}
      />
    </section>
  );
}
