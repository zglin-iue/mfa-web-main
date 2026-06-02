'use client';

import { useEffect, useRef, useState } from 'react';

// ─── Helper ─────────────────────────────────────────────────────────
function getIso(f: any) {
  const p = f.properties || {};
  return String(p.ISO_A3 || p.ADM0_A3 || p.SOV_A3 || p.ADM0_ISO || '');
}

function getName(f: any) {
  const p = f.properties || {};
  return String(p.NAME_EN || p.NAME_LONG || p.NAME || p.ADMIN || 'Unknown');
}

const PATH_STYLE = {
  fillColor: 'transparent' as const,
  fillOpacity: 0,
  weight: 1.8,
  color: 'rgba(255,255,255,0.65)',
};

function getStyle(): typeof PATH_STYLE {
  return PATH_STYLE;
}

// ─── Inner map (renders Leaflet on client only) ────────────────────
function MapView({
  data,
  onSelect,
}: {
  data: any;
  onSelect?: (iso3: string, name: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const layerRef = useRef<any>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    let destroyed = false;
    const container = containerRef.current;

    // Shift+Scroll zoom state & handlers (defined outside async IIFE for cleanup)
    let shiftDown = false;
    let mapInstance: any = null;

    function syncZoom() {
      if (!mapInstance) return;
      if (shiftDown) mapInstance.scrollWheelZoom.enable();
      else mapInstance.scrollWheelZoom.disable();
    }

    function onKey(e: KeyboardEvent) {
      if (e.key === 'Shift') {
        shiftDown = e.type === 'keydown';
        syncZoom();
      }
    }

    function onBlur() {
      shiftDown = false;
      syncZoom();
    }

    (async () => {
      const L = await import('leaflet');
      await import('leaflet/dist/leaflet.css');

      if (destroyed || !container) return;

      const map = L.map(container, {
        center: [20, 0],
        zoom: 2,
        zoomControl: true,
        scrollWheelZoom: false,
        attributionControl: true,
      });
      mapInstance = map;

      L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, &copy; <a href="https://carto.com/">CARTO</a>',
        subdomains: 'abcd',
        maxZoom: 19,
      }).addTo(map);

      map.setMaxBounds([[-90, -Infinity], [90, Infinity]]);
      map.options.minZoom = 2;
      map.options.maxZoom = 12;
      map.options.worldCopyJump = true;

      if (data) {
        const layer = L.geoJSON(data, {
          style: getStyle(),
          onEachFeature(feature: any, l: any) {
            const iso3 = getIso(feature);
            const name = getName(feature);
            if (!iso3 || iso3 === '-99') return;

            l.on({
              click() { onSelectRef.current?.(iso3, name); },
              mouseover(e: any) {
                e.target.setStyle({
                  fillColor: 'rgba(59, 130, 246, 0.25)',
                  fillOpacity: 0.7,
                  weight: 2.5,
                  color: 'rgba(96, 165, 250, 0.9)',
                });
                e.target.bringToFront();
              },
              mouseout(e: any) { e.target.setStyle(getStyle()); },
            });
          },
        });
        layer.addTo(map);
        layerRef.current = layer;
      }

      mapRef.current = map;

      document.addEventListener('keydown', onKey);
      document.addEventListener('keyup', onKey);
      window.addEventListener('blur', onBlur);

      setTimeout(() => map.invalidateSize(), 100);
    })();

    return () => {
      destroyed = true;
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', onBlur);
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        mapInstance = null;
      }
    };
  }, [data]);

  return (
    <div ref={containerRef} className="h-full w-full" />
  );
}

// ─── Exported component ────────────────────────────────────────────
interface WorldMap2DProps {
  onCountrySelect?: (iso3: string, name: string) => void;
}

export default function WorldMap2D({ onCountrySelect }: WorldMap2DProps) {
  const [geoJsonData, setGeoJsonData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/data/world-countries-10m.geojson')
      .then((r) => r.json())
      .then((d) => { setGeoJsonData(d); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#0a0e1a]">
        <div className="text-center">
          <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-blue-400/20 border-t-blue-400" />
          <p className="text-sm font-medium text-blue-200/60">加载世界地图...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      <MapView data={geoJsonData} onSelect={onCountrySelect} />
      <div className="pointer-events-none absolute top-4 left-4 z-[1000] rounded-full bg-black/60 px-4 py-2 text-xs text-white/80 backdrop-blur-md whitespace-nowrap shadow-lg border border-white/10">
        点击国家查看数据
      </div>
    </div>
  );
}
