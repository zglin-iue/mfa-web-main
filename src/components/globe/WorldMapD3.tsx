'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import * as d3 from 'd3';
import { geoNaturalEarth1, geoPath, geoGraticule, geoCentroid } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { Plus, Minus, Move, MapPin, Globe2, Flag, Sparkles } from 'lucide-react';
import { motion } from 'framer-motion';
import { MapType } from './MapTypeSelector';

function getIso(f: Feature<Geometry, Record<string, unknown>>) {
  const p = f.properties || {};
  return String(p.ISO_A3 || p.ADM0_A3 || p.SOV_A3 || p.ADM0_ISO || '');
}

function getName(f: Feature<Geometry, Record<string, unknown>>) {
  const p = f.properties || {};
  return String(p.NAME_EN || p.NAME_LONG || p.NAME || p.ADMIN || 'Unknown');
}

interface Props {
  onCountrySelect?: (iso3: string, name: string) => void;
  mapType?: MapType;
  year?: number;
  data?: Record<string, number>;
}

export default function WorldMapD3({ onCountrySelect, mapType = 'production', year = 2022, data = {} }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const zoomIdentityRef = useRef(d3.zoomIdentity);
  const onSelectRef = useRef(onCountrySelect);
  onSelectRef.current = onCountrySelect;
  const labelsRef = useRef<Array<{ code: string; x: number; y: number }>>([]);
  const [, forceUpdate] = useState(0);

  const draw = useCallback(async () => {
    if (!svgRef.current || !containerRef.current) return;
    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();

    const container = containerRef.current;
    const width = container.clientWidth;
    const height = container.clientHeight || 620;
    svg.attr('width', width).attr('height', height);

    const viewport = svg.append('g').attr('class', 'vp');

    // Deep space gradient background
    const defs = svg.append('defs');
    defs.append('radialGradient').attr('id', 'og2').attr('cx', '50%').attr('cy', '50%').attr('r', '85%')
      .selectAll('stop').data([
        ['0%', '#0f172a'],
        ['35%', '#0c1a2e'],
        ['65%', '#0a1628'],
        ['100%', '#050d1a']
      ])
      .enter().append('stop').attr('offset', d => d[0]).attr('stop-color', d => d[1]);
    
    // Country fill gradient - lighter blue for contrast
    defs.append('linearGradient').attr('id', 'lg2').attr('x1', '0%').attr('y1', '0%').attr('x2', '100%').attr('y2', '100%')
      .selectAll('stop').data([
        ['0%', '#1e3a5f'],
        ['50%', '#163454'],
        ['100%', '#0f2845']
      ])
      .enter().append('stop').attr('offset', d => d[0]).attr('stop-color', d => d[1]);
    
    // Highlight glow
    defs.append('radialGradient').attr('id', 'mg2').attr('cx', '30%').attr('cy', '30%').attr('r', '60%')
      .selectAll('stop').data([
        ['0%', 'rgba(56,189,248,0.25)'],
        ['50%', 'rgba(56,189,248,0.08)'],
        ['100%', 'rgba(0,0,0,0)']
      ])
      .enter().append('stop').attr('offset', d => d[0]).attr('stop-color', d => d[1]);
    
    // Glow filter for country borders
    defs.append('filter').attr('id', 'ls2').append('feDropShadow')
      .attr('dx', 0).attr('dy', 0).attr('stdDeviation', 3)
      .attr('flood-color', '#38bdf8').attr('flood-opacity', 0.15);
    
    // Glow effect for country hover
    defs.append('filter').attr('id', 'country-glow')
      .append('feDropShadow')
      .attr('dx', 0).attr('dy', 0).attr('stdDeviation', 6)
      .attr('flood-color', '#38bdf8').attr('flood-opacity', 0.4);

    // Background
    viewport.append('rect').attr('width', width).attr('height', height).attr('fill', 'url(#og2)');
    viewport.append('rect').attr('width', width).attr('height', height).attr('fill', 'url(#mg2)');

    // Graticule
    const graticule = geoGraticule().step([20, 20]);
    const pathGen = geoPath();

    // Load & render countries
    const res = await fetch('/data/world-countries-10m.geojson');
    const world = await res.json() as FeatureCollection<Geometry, Record<string, unknown>>;
    const countries: FeatureCollection<Geometry, Record<string, unknown>> = {
      ...world,
      features: world.features.filter(f => {
        const p = f.properties || {};
        const fc = String(p.featurecla || p.FCLASS_TLC || '');
        const t = String(p.TYPE || '');
        return fc.includes('Admin-0 country') || t.includes('Sovereign country') || t.includes('Country');
      }),
    };

    const projection = geoNaturalEarth1()
      .fitSize([width * 0.93, height * 0.88], countries)
      .translate([width / 2, height / 2 + height * 0.03]);
    const path = geoPath().projection(projection);

    viewport.append('path').datum(graticule()).attr('d', path as any)
      .attr('fill', 'none').attr('stroke', '#38bdf8').attr('stroke-opacity', 0.12).attr('stroke-width', 0.8).attr('stroke-dasharray', '4 6');

    // 计算数据范围用于颜色映射
    const dataValues = Object.values(data).filter(v => v > 0);
    const maxValue = dataValues.length > 0 ? Math.max(...dataValues) : 1;
    const minValue = dataValues.length > 0 ? Math.min(...dataValues) : 0;
    
    // 颜色比例尺 - 根据数值大小映射颜色深浅
    const colorScale = d3.scaleSequential()
      .domain([0, maxValue])
      .interpolator(d3.interpolateBlues);

    viewport.append('g').attr('filter', 'url(#ls2)')
      .selectAll('path.country').data(countries.features).enter().append('path')
      .attr('class', 'country').attr('d', (d: any) => path(d) || '')
      .attr('fill', (d: any) => {
        const iso = getIso(d);
        const value = data[iso];
        if (value && value > 0) {
          // 有数据的国家使用蓝色渐变
          const intensity = Math.max(0.3, Math.min(1, value / maxValue));
          return d3.interpolateBlues(intensity * 0.8 + 0.2);
        }
        return '#1e3a5f'; // 无数据的国家使用默认深蓝
      })
      .attr('stroke', '#38bdf8')
      .attr('stroke-opacity', 0.6)
      .attr('stroke-width', 0.8)
      .attr('stroke-linejoin', 'round')
      .style('cursor', 'pointer')
      .on('click', (_event: any, d) => {
        const iso = getIso(d);
        if (iso && iso !== '-99') onSelectRef.current?.(iso, getName(d));
      })
      .on('mouseenter', function (_event: any, d: any) {
        const iso = getIso(d);
        const value = data[iso];
        d3.select(this)
          .attr('fill', value && value > 0 ? '#2563eb' : '#1e40af')
          .attr('stroke', '#38bdf8')
          .attr('stroke-width', 1.5)
          .attr('filter', 'url(#country-glow)');
      })
      .on('mouseleave', function (_event: any, d: any) {
        const iso = getIso(d);
        const value = data[iso];
        let fillColor = '#1e3a5f';
        if (value && value > 0) {
          const intensity = Math.max(0.3, Math.min(1, value / maxValue));
          fillColor = d3.interpolateBlues(intensity * 0.8 + 0.2);
        }
        d3.select(this)
          .attr('fill', fillColor)
          .attr('stroke', '#38bdf8')
          .attr('stroke-opacity', 0.6)
          .attr('stroke-width', 0.8)
          .attr('filter', null);
      });

    // Country labels
    const COUNTRY_LABELS: Array<{ name: string; code: string; offset?: [number, number] }> = [
      { name: 'United States of America', code: 'USA', offset: [0, -12] },
      { name: 'China', code: 'CHN', offset: [-8, 8] },
      { name: 'Russia', code: 'RUS', offset: [18, -5] },
      { name: 'United Kingdom', code: 'GBR', offset: [0, -10] },
      { name: 'France', code: 'FRA', offset: [0, 8] },
      { name: 'Germany', code: 'DEU', offset: [0, -10] },
      { name: 'Japan', code: 'JPN', offset: [8, -4] },
      { name: 'Australia', code: 'AUS', offset: [0, 10] },
    ];

    function findCountry(features: any[], name: string) {
      return features.find((f: any) => {
        const p = f.properties || {};
        return p.NAME_EN === name || p.NAME_LONG === name || p.NAME === name || p.ADMIN === name
          || p.name === name || p.name_long === name;
      });
    }

    const labels: Array<{ code: string; x: number; y: number }> = [];
    COUNTRY_LABELS.forEach((c) => {
      const f = findCountry(countries.features, c.name);
      if (!f) return;
      const pt = projection(geoCentroid(f));
      if (!pt) return;
      const [x, y] = pt;
      const ox = c.offset?.[0] || 0;
      const oy = c.offset?.[1] || 0;
      labels.push({ code: c.code, x: x + ox, y: y + oy });
    });
    labelsRef.current = labels;
    forceUpdate(n => n + 1);

    // Zoom (Shift+Scroll only)
    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 7])
      .translateExtent([[-width * 0.4, -height * 0.45], [width * 1.4, height * 1.45]])
      .filter(event => { if (event.type === 'wheel') return event.shiftKey; return !event.button || event.button === 0; })
      .on('start', () => svg.style('cursor', 'grabbing'))
      .on('zoom', event => { zoomIdentityRef.current = event.transform; viewport.attr('transform', event.transform.toString()); })
      .on('end', () => svg.style('cursor', 'grab'));
    zoomRef.current = zoom;
    svg.call(zoom).call(zoom.transform, zoomIdentityRef.current);
  }, []);

  useEffect(() => { draw().catch(console.error); }, [draw]);

  useEffect(() => {
    if (!containerRef.current) return;
    const el = containerRef.current;
    const ro = new ResizeObserver(() => draw().catch(console.error));
    ro.observe(el);
    return () => ro.disconnect();
  }, [draw]);

  const zoomBy = (f: number) => {
    if (!svgRef.current || !zoomRef.current) return;
    d3.select(svgRef.current).transition().duration(220).call(zoomRef.current.scaleBy, f);
  };
  const resetZoom = () => {
    if (!svgRef.current || !zoomRef.current) return;
    zoomIdentityRef.current = d3.zoomIdentity;
    d3.select(svgRef.current).transition().duration(260).call(zoomRef.current.transform, d3.zoomIdentity);
  };

  return (
    <div className="relative h-full w-full overflow-hidden rounded-3xl">
      <div ref={containerRef} className="h-full w-full bg-slate-900">
        <svg ref={svgRef} className="h-full w-full" />
      </div>

      {/* Zoom controls */}
      <div className="absolute right-4 top-4 flex items-center gap-1 rounded-full border border-sky-500/30 bg-slate-900/80 backdrop-blur-md p-1 shadow-[0_4px_20px_rgba(0,0,0,0.4)] z-10">
        <button onClick={() => zoomBy(1.24)} className="flex h-8 w-8 items-center justify-center rounded-full text-sky-300 transition-all hover:bg-sky-500/20 hover:text-sky-400 cursor-pointer" aria-label="Zoom in"><Plus className="h-4 w-4" /></button>
        <button onClick={() => zoomBy(0.82)} className="flex h-8 w-8 items-center justify-center rounded-full text-sky-300 transition-all hover:bg-sky-500/20 hover:text-sky-400 cursor-pointer" aria-label="Zoom out"><Minus className="h-4 w-4" /></button>
        <button onClick={resetZoom} className="flex h-8 w-8 items-center justify-center rounded-full text-sky-300 transition-all hover:bg-sky-500/20 hover:text-sky-400 cursor-pointer" aria-label="Reset zoom"><Move className="h-4 w-4" /></button>
      </div>

      {/* Hint */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 rounded-full bg-slate-900/80 backdrop-blur-md px-4 py-2 text-xs text-sky-300 whitespace-nowrap shadow-[0_4px_12px_rgba(0,0,0,0.3)] border border-sky-500/20">
        点击国家查看数据
      </div>

      {/* Country Labels - Compact & Stylish */}
      {labelsRef.current.map((label, index) => (
        <motion.div
          key={label.code}
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{
            duration: 0.4,
            delay: index * 0.08,
            ease: [0.23, 1, 0.32, 1]
          }}
          className="absolute z-20 pointer-events-auto group cursor-pointer"
          style={{ left: label.x, top: label.y, transform: 'translate(-50%, -50%)' }}
          onClick={() => onSelectRef.current?.(label.code, label.code)}
        >
          {/* Glow effect */}
          <div className="absolute inset-0 -m-3 rounded-full bg-sky-400/20 blur-xl opacity-0 group-hover:opacity-100 transition-opacity duration-300" />

          {/* Compact pill container */}
          <div className="relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-gradient-to-r from-slate-800/95 to-slate-900/95 backdrop-blur-md shadow-[0_4px_16px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.05)] border border-sky-500/30 transition-all duration-200 group-hover:border-sky-400/60 group-hover:shadow-[0_6px_24px_rgba(56,189,248,0.2)]">
            
            {/* Location pin icon with gradient */}
            <div className="relative flex items-center justify-center w-6 h-6 rounded-full bg-gradient-to-br from-sky-400 to-blue-500 shadow-[0_2px_8px_rgba(56,189,248,0.4)] group-hover:scale-110 transition-transform duration-200">
              <MapPin className="w-3 h-3 text-white" strokeWidth={2.5} />
              {/* Glow */}
              <div className="absolute inset-0 rounded-full bg-sky-400/30 blur-sm" />
            </div>

            {/* Country code */}
            <span className="text-[10px] font-bold tracking-wider text-sky-100 group-hover:text-white transition-colors duration-200">
              {label.code}
            </span>

            {/* Sparkle icon on hover */}
            <Sparkles className="w-3 h-3 text-amber-400/0 group-hover:text-amber-400/90 transition-all duration-200 animate-pulse" />
          </div>

          {/* Connecting dot with glow */}
          <div className="absolute left-1/2 -bottom-2.5 w-1.5 h-1.5 rounded-full bg-gradient-to-r from-sky-400 to-blue-400 shadow-[0_0_6px_rgba(56,189,248,0.6)] -translate-x-1/2" />
        </motion.div>
      ))}
    </div>
  );
}
