'use client';

import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { Activity, BarChart3, Building2, Crown, Database, Gauge, Landmark, LineChart, Search, Settings2, SlidersHorizontal, UserRound, Zap } from 'lucide-react';
import { geoMercator, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import worldData from 'world-atlas/countries-110m.json';

type GeoFeature = GeoJSON.Feature<GeoJSON.Geometry, { name?: string }>;
type Point = { name: string; value: string; coord: [number, number]; color: string; icon: React.ReactNode; labelShift?: [number, number] };
type Route = { from: [number, number]; to: [number, number]; colorA: string; colorB: string; width?: number; arc?: number };

const W = 1180, H = 520;

const markers: Point[] = [
  { name: 'Canada', value: '6,097,321', coord: [-106, 57], color: '#5b79e6', icon: <Building2 size={17} />, labelShift: [-45, -55] },
  { name: 'Chicago', value: '98,320,300', coord: [-87.62, 41.88], color: '#42b9d7', icon: <Landmark size={17} />, labelShift: [-45, -50] },
  { name: 'Manaus', value: '12,320,300', coord: [-60.02, -3.12], color: '#f5a537', icon: <Database size={17} />, labelShift: [-45, -46] },
  { name: 'Moroccan', value: '4,591,031', coord: [-6.85, 31.79], color: '#e777de', icon: <Building2 size={17} />, labelShift: [-50, -58] },
  { name: 'Berlin', value: '76,541,106', coord: [13.4, 52.52], color: '#57d69b', icon: <Landmark size={17} />, labelShift: [-46, -58] },
  { name: 'Russia', value: '66,097,321', coord: [95, 61], color: '#f05263', icon: <Building2 size={17} />, labelShift: [-50, -50] },
];

const accentNodes: Point[] = [
  { name: 'EU', value: '', coord: [30, 48], color: '#6f35c8', icon: <Activity size={17} /> },
  { name: 'Africa', value: '', coord: [30, -10], color: '#ec5c5d', icon: <Zap size={16} /> },
  { name: 'Asia', value: '', coord: [80, 35], color: '#6f35c8', icon: <Gauge size={16} /> },
];

const routes: Route[] = [
  { from: [-106, 57], to: [13.4, 52.52], colorA: '#4f64d7', colorB: '#d746b1', width: 2.2, arc: 0.2 },
  { from: [-87.62, 41.88], to: [13.4, 52.52], colorA: '#355fd1', colorB: '#ba2daa', width: 2.4, arc: 0.15 },
  { from: [-87.62, 41.88], to: [-6.85, 31.79], colorA: '#345fcf', colorB: '#cf3cb2', width: 2, arc: 0.24 },
  { from: [-87.62, 41.88], to: [-60.02, -3.12], colorA: '#355fd1', colorB: '#7351e8', width: 2.1, arc: -0.35 },
  { from: [13.4, 52.52], to: [95, 61], colorA: '#bd2fb1', colorB: '#485fd2', width: 2.4, arc: 0.18 },
];

const userRows = [
  { country: 'United States', value: '4,504,210', pct: '55%', color: '#38cf76' },
  { country: 'France', value: '2,100,950', pct: '25%', color: '#845ef7' },
  { country: 'China', value: '1,980,240', pct: '15%', color: '#ec6674' },
  { country: 'Brazil', value: '1,504,210', pct: '15%', color: '#e7aa55' },
];

const cards = [
  { label: '交易量', value: '343,054', icon: <Crown size={24} />, className: 'purple-card' },
  { label: '采购量', value: '343,054', icon: <Gauge size={25} />, className: 'blue-card' },
  { label: '动态', value: '343,054', icon: <LineChart size={24} />, className: 'orange-card' },
];

function curvedPath(project: (p: [number, number]) => [number, number] | null, route: Route) {
  const a = project(route.from);
  const b = project(route.to);
  if (!a || !b) return '';
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
  const arc = route.arc ?? 0.2;
  return `M ${a[0].toFixed(2)} ${a[1].toFixed(2)} Q ${(mx - (dy / len) * 260 * arc).toFixed(2)} ${(my + (dx / len) * 260 * arc - 20).toFixed(2)} ${b[0].toFixed(2)} ${b[1].toFixed(2)}`;
}

function HexTexture() {
  const cells: React.ReactNode[] = [];
  const r = 4.8, dx = r * 1.72, dy = r * 1.5;
  for (let y = 8; y < H; y += dy)
    for (let x = 10; x < W; x += dx) {
      const off = Math.floor(y / dy) % 2 ? dx / 2 : 0;
      cells.push(<use key={`${x}-${y}`} href="#hex" x={x + off} y={y} />);
    }
  return <g className="hex-texture">{cells}</g>;
}

function WorldMap() {
  const { countries, path, project } = useMemo(() => {
    const topo = worldData as any;
    const geo = feature(topo, topo.objects.countries) as unknown as GeoJSON.FeatureCollection;
    const projection = geoMercator().scale(170).translate([W / 2 + 55, H / 2 + 28]);
    const pathGen = geoPath(projection);
    return { countries: geo.features as GeoFeature[], path: pathGen, project: (p: [number, number]) => projection(p) as [number, number] | null };
  }, []);

  return (
    <section className="map-wrap" aria-label="world statistics map">
      <svg className="world-svg" viewBox={`0 0 ${W} ${H}`} role="img">
        <defs>
          <filter id="ss" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="10" stdDeviation="10" floodColor="#2a2860" floodOpacity="0.14" /></filter>
          <filter id="ng" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="3" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
          <linearGradient id="rg1" x1="0%" x2="100%" y1="0%" y2="0%"><stop offset="0%" stopColor="#4267d5" /><stop offset="52%" stopColor="#7b54cf" /><stop offset="100%" stopColor="#d13aa9" /></linearGradient>
          <linearGradient id="rg2" x1="0%" x2="100%" y1="0%" y2="0%"><stop offset="0%" stopColor="#d13aa9" /><stop offset="100%" stopColor="#4267d5" /></linearGradient>
          <path id="hex" d="M4.2 0 L8.4 2.4 L8.4 7.2 L4.2 9.6 L0 7.2 L0 2.4 Z" />
          <clipPath id="wc">{countries.map((c, i) => <path key={i} d={path(c) ?? ''} />)}</clipPath>
        </defs>
        <g filter="url(#ss)">{countries.map((c, i) => <path key={i} d={path(c) ?? ''} fill="#bfdbfe" stroke="#93c5fd" strokeWidth="0.6" />)}</g>
        <g clipPath="url(#wc)"><HexTexture /></g>
        <g className="continent-rim">{countries.map((c, i) => <path key={`r-${i}`} d={path(c) ?? ''} />)}</g>
        <g className="static-dots">
          {[[-146, 51], [-122, 39], [-74, 8], [-52, -24], [21, -8], [30, 17], [48, 30], [67, 45], [86, 15], [116, 34], [136, 43], [151, -25], [171, 57], [15, 61]].map((coord, i) => {
            const p = project(coord as [number, number]);
            return p ? <circle key={i} cx={p[0]} cy={p[1]} r={i % 3 === 0 ? 6 : 5} /> : null;
          })}
        </g>
        <g className="routes">
          {routes.map((route, i) => (
            <motion.path key={i} d={curvedPath(project, route)} stroke={i === 4 ? 'url(#rg2)' : 'url(#rg1)'} strokeWidth={route.width ?? 2}
              initial={{ pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ duration: 1.15, delay: 0.2 + i * 0.08 }} />
          ))}
        </g>
        <g className="marker-layer">
          {[...markers, ...accentNodes].map((m, i) => {
            const p = project(m.coord);
            if (!p) return null;
            const [sx, sy] = m.labelShift ?? [0, 0];
            return (
              <g key={m.name}>
                <circle cx={p[0]} cy={p[1]} r="5.8" fill={m.color} filter="url(#ng)" />
                {!m.value ? (
                  <foreignObject x={p[0] - 18} y={p[1] - 47} width="44" height="44">
                    <div className="map-mini-node" style={{ background: m.color }}>{m.icon}</div>
                  </foreignObject>
                ) : (
                  <foreignObject x={p[0] + sx} y={p[1] + sy} width="160" height="72">
                    <motion.div className="map-callout" initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.35 + i * 0.05 }}>
                      <span className="callout-icon" style={{ background: m.color }}>{m.icon}</span>
                      <span className="callout-text"><b>{m.name}</b><strong>{m.value}</strong></span>
                    </motion.div>
                  </foreignObject>
                )}
              </g>
            );
          })}
        </g>
      </svg>
    </section>
  );
}

function Sidebar() {
  return (
    <aside className="orion-sidebar">
      <h1>综合统计</h1>
      <div className="all-users-top"><span>所有用户</span><small>详情 ›</small></div>
      <div className="big-number">7,541,390</div>
      <div className="activity-title">当前活动</div>
      <div className="activity-bar"><span /><span /><span /></div>
      <div className="country-list">
        {userRows.map((r) => (
          <div className="country-row" key={r.country}>
            <span className="dot" style={{ background: r.color }} />
            <span className="country-name">{r.country}</span>
            <span className="country-value">{r.value}</span>
            <b>{r.pct}</b>
          </div>
        ))}
      </div>
      <div className="metric-cards">
        {cards.map((card) => (
          <motion.div whileHover={{ y: -5 }} className={`metric-card ${card.className}`} key={card.label}>
            <span className="card-icon">{card.icon}</span>
            <b>{card.value}</b>
            <small>{card.label}</small>
          </motion.div>
        ))}
      </div>
    </aside>
  );
}

function BottomStats() {
  const items = [['所有用户', '1,430,205'], ['独立用户', '54,920'], ['新用户', '3,509'], ['趋势', '94%']];
  return <div className="bottom-stats">{items.map(([l, v]) => <div key={l}><small>{l}</small><b>{v}</b></div>)}</div>;
}

export default function OrionDashboardPage() {
  return (
    <>
      <style>{`
        .orion-dash {
          font-family: Inter, ui-sans-serif, system-ui, sans-serif;
          color: #2d2f43;
          font-synthesis: none;
          text-rendering: geometricPrecision;
          -webkit-font-smoothing: antialiased;
        }
        .orion-dash * { box-sizing: border-box; }
        .orion-dash { min-height: 100vh; overflow-x: hidden; }
        .orion-shell {
          width: min(1365px, 100vw); min-height: 768px; margin: 0 auto; position: relative;
          overflow: hidden;
          background: radial-gradient(circle at 73% 14%, rgba(255,255,255,.9), rgba(255,255,255,0) 19%),
            linear-gradient(130deg, rgba(245,246,252,.98), rgba(232,235,247,.94));
          box-shadow: 0 30px 90px rgba(37, 43, 76, .11);
        }
        .orion-shell::before, .orion-shell::after {
          content: ""; position: absolute; border-radius: 50%;
          filter: blur(46px); pointer-events: none;
        }
        .orion-shell::before { width: 360px; height: 360px; right: 140px; top: 0; background: rgba(255,255,255,.55); }
        .orion-shell::after { width: 260px; height: 260px; left: 420px; top: 170px; background: rgba(103, 88, 208, .08); }

        .orion-topbar {
          height: 42px; padding: 0 40px; display: grid;
          grid-template-columns: 180px minmax(250px, 370px) 1fr 105px; align-items: center; gap: 26px; position: relative; z-index: 4;
        }
        .orion-brand { display: flex; align-items: center; gap: 10px; font-weight: 800; letter-spacing: .035em; color: #272b3c; font-size: 14px; }
        .orion-brand-dot {
          width: 20px; height: 20px; border-radius: 50%; display: inline-block;
          background: conic-gradient(from 210deg, #6e4eea, #de7bd8, #7ad4db, #6e4eea);
          box-shadow: inset 0 0 0 5px rgba(255,255,255,.64), 0 4px 14px rgba(116, 79, 224, .35);
        }
        .orion-search {
          height: 25px; border-radius: 6px; background: rgba(226,230,240,.76); color: #b8bdca;
          display: flex; align-items: center; justify-content: flex-end; padding: 0 10px;
          box-shadow: inset 0 2px 7px rgba(60, 66, 96, .05);
        }
        .orion-search span { width: 100%; height: 100%; display: block; }
        .orion-topbar nav { height: 100%; display: flex; align-items: center; justify-content: center; gap: 50px; color: #9ca1ad; font-size: 12px; }
        .orion-topbar nav a { text-decoration: none; color: inherit; height: 100%; display: flex; align-items: center; position: relative; cursor: default; }
        .orion-topbar nav a.active { color: #36384b; font-weight: 600; }
        .orion-topbar nav a.active::after { content: ""; position: absolute; left: -10px; right: -10px; bottom: 0; height: 2px; border-radius: 2px; background: #4c4e62; }
        .orion-actions { display: flex; justify-content: flex-end; gap: 17px; color: #a7acba; }

        .orion-grid { display: grid; grid-template-columns: 300px 1fr; min-height: 676px; position: relative; z-index: 2; }
        .orion-sidebar { padding: 58px 12px 0 44px; position: relative; z-index: 3; }
        .orion-sidebar h1 { margin: 0 0 25px; font-size: 25px; line-height: 1.1; font-weight: 500; letter-spacing: .01em; color: #2f3142; }
        .all-users-top { display: flex; gap: 26px; align-items: center; margin-bottom: 6px; color: #313447; font-weight: 700; font-size: 13px; }
        .all-users-top small { font-size: 7px; letter-spacing: .12em; color: #878d9d; }
        .big-number { font-size: 48px; line-height: .98; color: #303349; font-weight: 400; letter-spacing: .02em; margin-bottom: 29px; }
        .activity-title { font-size: 13px; color: #3e4051; font-weight: 700; margin-bottom: 12px; }
        .activity-bar { width: 215px; height: 7px; display: flex; border-radius: 9px; overflow: hidden; margin-bottom: 26px; background: rgba(205,209,222,.38); }
        .activity-bar span:nth-child(1){ width: 24%; background:#3bd36c; }
        .activity-bar span:nth-child(2){ width: 18%; background:#dc5669; }
        .activity-bar span:nth-child(3){ width: 58%; background:#e2a045; }
        .country-list { width: 225px; }
        .country-row {
          display: grid; grid-template-columns: 10px 1fr 72px 38px; align-items: center; height: 28px;
          color: #9398a8; font-size: 12px;
        }
        .country-row .dot { width: 5px; height: 5px; border-radius: 50%; }
        .country-row b { color: #4d5061; font-size: 14px; text-align: right; font-weight: 700; }
        .country-name { color: #7f8496; }
        .country-value { text-align: right; color: #8e94a3; }
        .metric-cards { display: grid; grid-template-columns: repeat(3, 119px); gap: 19px; margin-top: 86px; }
        .metric-card {
          width: 119px; height: 168px; border-radius: 10px; color: rgba(255,255,255,.92);
          padding: 28px 20px 22px; display: flex; flex-direction: column; align-items: center;
          justify-content: flex-end; gap: 4px; box-shadow: 0 22px 33px rgba(50,55,101,.12); position: relative; overflow: hidden;
        }
        .metric-card::before { content: ""; position: absolute; top: 23px; width: 38px; height: 38px; border-radius: 9px; background: rgba(57,42,112,.14); }
        .metric-card .card-icon { position: absolute; top: 32px; opacity: .82; }
        .metric-card b { font-size: 17px; font-weight: 600; margin-top: auto; }
        .metric-card small { font-size: 12px; color: rgba(255,255,255,.72); }
        .purple-card { background: linear-gradient(145deg, #7c66f3, #765df1); }
        .blue-card { background: linear-gradient(145deg, #5ec2ea, #4db5de); }
        .orange-card { background: linear-gradient(145deg, #ff8f64, #ff8255); }

        .map-panel { position: relative; min-width: 0; height: 676px; }
        .map-wrap { position: absolute; left: -34px; top: 35px; right: -5px; height: 540px; }
        .world-svg { width: 100%; height: 100%; overflow: visible; }
        .map-base path { fill: rgba(255,255,255,.72); stroke: rgba(229,232,241,.95); stroke-width: .55; }
        .continent-rim path { fill: none; stroke: rgba(255,255,255,.92); stroke-width: .35; }
        .hex-texture use { fill: none; stroke: rgba(219,224,235,.82); stroke-width: 1.05; opacity: .7; }
        .static-dots circle { fill: #4d39a9; opacity: .94; filter: drop-shadow(0 6px 7px rgba(62,52,143,.25)); }
        .routes path { fill: none; stroke-linecap: round; opacity: .86; filter: drop-shadow(0 5px 6px rgba(80,76,156,.13)); }
        .map-callout {
          height: 48px; min-width: 132px; display: inline-flex; align-items: center; gap: 10px;
          padding: 8px 13px 8px 8px; border-radius: 8px; background: rgba(255,255,255,.74);
          backdrop-filter: blur(18px) saturate(1.18); box-shadow: 0 12px 26px rgba(50,55,92,.16), inset 0 1px 0 rgba(255,255,255,.78);
          border: 1px solid rgba(255,255,255,.52);
        }
        .callout-icon { width: 30px; height: 30px; border-radius: 7px; color: #fff; display: inline-flex; align-items: center; justify-content: center; box-shadow: 0 7px 12px rgba(53,55,107,.12); }
        .callout-text { display: flex; flex-direction: column; line-height: 1.1; }
        .callout-text b { font-size: 12px; color: #6f7381; font-weight: 500; }
        .callout-text strong { font-size: 13px; color: #313346; margin-top: 2px; font-weight: 800; }
        .map-mini-node { width: 32px; height: 32px; border-radius: 8px; color: #fff; display: flex; align-items: center; justify-content: center; box-shadow: 0 10px 20px rgba(51,48,111,.22); }

        .bottom-stats {
          position: absolute; right: 22px; bottom: 33px; display: grid;
          grid-template-columns: repeat(4, 130px); gap: 38px; align-items: end;
        }
        .bottom-stats div { display: flex; flex-direction: column; gap: 2px; }
        .bottom-stats small { color: #8b90a0; font-size: 11px; }
        .bottom-stats b { color: #303348; font-size: 25px; font-weight: 400; letter-spacing: .02em; }

        .orion-footer {
          height: 50px; padding: 0 43px; display: flex; align-items: center;
          justify-content: space-between; color: #6d7280; font-size: 7px; font-weight: 800;
          letter-spacing: .28em; position: relative; border-top: 1px solid rgba(223,226,237,.58);
        }

        @media (max-width: 1050px) {
          .orion-shell { min-height: 930px; }
          .orion-topbar { grid-template-columns: 150px 1fr 90px; padding: 0 22px; }
          .orion-topbar nav { display: none; }
          .orion-grid { grid-template-columns: 1fr; }
          .orion-sidebar { padding: 34px 28px 0; }
          .metric-cards { margin-top: 30px; }
          .map-panel { height: 580px; }
          .map-wrap { left: 0; top: 0; right: 0; }
          .bottom-stats { left: 28px; right: auto; bottom: 25px; grid-template-columns: repeat(4, 1fr); width: calc(100% - 56px); gap: 15px; }
        }
        @media (max-width: 680px) {
          .orion-shell { min-height: 1020px; }
          .orion-search { display: none; }
          .orion-topbar { grid-template-columns: 1fr 90px; }
          .metric-cards { grid-template-columns: repeat(3, 1fr); gap: 10px; }
          .metric-card { width: 100%; height: 135px; }
          .map-panel { height: 560px; }
          .bottom-stats { grid-template-columns: repeat(2, 1fr); }
        }
      `}</style>

      <div className="orion-dash">
        <div className="orion-shell">
          <div className="orion-topbar">
            <div className="orion-brand"><span className="orion-brand-dot" />ORION</div>
            <div className="orion-search"><Search size={16} /><span /></div>
            <nav>
              <a>统计</a>
              <a className="active">概览</a>
              <a>面板</a>
              <a>分析</a>
            </nav>
            <div className="orion-actions"><UserRound size={19} /><SlidersHorizontal size={19} /><Settings2 size={18} /></div>
          </div>
          <div className="orion-grid">
            <Sidebar />
            <div className="map-panel"><WorldMap /><BottomStats /></div>
          </div>
          <footer className="orion-footer"><span>ORION 数据可视化</span><span>2019</span></footer>
        </div>
      </div>
    </>
  );
}
