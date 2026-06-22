'use client';

import { useEffect, useRef, useState } from 'react';

const IFRAME_SRC = '/3d-map-assets/index.html?v=vue-ui-panel-20260622-scene-center';
const LOAD_TIMEOUT_MS = 15000;

export default function GlobeMapApp() {
  const [loading, setLoading] = useState(true);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;

    // SSR/hydration 场景下 iframe 可能已完成加载，onLoad 事件已错过
    const isAlreadyLoaded = () => {
      try {
        return iframe.contentDocument?.readyState === 'complete';
      } catch {
        // 跨域或安全限制时降级为不可用
        return false;
      }
    };

    if (isAlreadyLoaded()) {
      setLoading(false);
      return;
    }

    const handleLoad = () => setLoading(false);
    iframe.addEventListener('load', handleLoad);

    // 超时兜底：即使 onLoad 未触发也结束 loading，避免无限卡住
    const timer = window.setTimeout(() => {
      setLoading(false);
    }, LOAD_TIMEOUT_MS);

    return () => {
      iframe.removeEventListener('load', handleLoad);
      window.clearTimeout(timer);
    };
  }, []);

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
        ref={iframeRef}
        src={IFRAME_SRC}
        title="3D Map"
        className="w-full h-full border-0"
        allow="autoplay"
      />
    </section>
  );
}
