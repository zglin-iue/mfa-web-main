import React, { useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { motion } from 'framer-motion';
import { Activity, BarChart3, Building2, Crown, Database, Gauge, Landmark, LineChart, Search, Settings2, SlidersHorizontal, UserRound, Zap } from 'lucide-react';
import { geoMercator, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import worldData from 'world-atlas/countries-110m.json';
import './styles.css';

type GeoFeature = GeoJSON.Feature<GeoJSON.Geometry, { name?: string }>;
type Point = { name: string; value: string; coord: [number, number]; color: string; icon: React.ReactNode; labelShift?: [number, number] };
type Route = { from: [number, number]; to: [number, number]; colorA: string; colorB: string; width?: number; arc?: number };

type WorldAtlas = {
  objects: {
    countries: unknown;
  };
};

const WIDTH = 1180;
const HEIGHT = 520;

const markers: Point[] = [
  { name: 'Canada', value: '6,097,321', coord: [-106, 57], color: '#5b79e6', icon: <Building2 size={17} />, labelShift: [-45, -55] },
  { name: 'Chicago', value: '98,320,300', coord: [-87.62, 41.88], color: '#42b9d7', icon: <Landmark size={17} />, labelShift: [-45, -50] },
  { name: 'Manaus', value: '12,320,300', coord: [-60.02, -3.12], color: '#f5a537', icon: <Database size={17} />, labelShift: [-45, -46] },
  { name: 'Moroccan', value: '4,591,031', coord: [-6.85, 31.79], color: '#e777de', icon: <Building2 size={17} />, labelShift: [-50, -58] },
  { name: 'Berlin', value: '76,541,106', coord: [13.4, 52.52], color: '#57d69b', icon: <Landmark size={17} />, labelShift: [-46, -58] },
  { name: 'Russia', value: '66,097,321', coord: [95, 61], color: '#f05263', icon: <Building2 size={17} />, labelShift: [-50, -50] }
];

const accentNodes: Point[] = [
  { name: 'EU', value: '', coord: [30, 48], color: '#6f35c8', icon: <Activity size={17} /> },
  { name: 'Africa', value: '', coord: [30, -10], color: '#ec5c5d', icon: <Zap size={16} /> },
  { name: 'Asia', value: '', coord: [80, 35], color: '#6f35c8', icon: <Gauge size={16} /> }
];

const routes: Route[] = [
  { from: [-106, 57], to: [13.4, 52.52], colorA: '#4f64d7', colorB: '#d746b1', width: 2.2, arc: 0.2 },
  { from: [-87.62, 41.88], to: [13.4, 52.52], colorA: '#355fd1', colorB: '#ba2daa', width: 2.4, arc: 0.15 },
  { from: [-87.62, 41.88], to: [-6.85, 31.79], colorA: '#345fcf', colorB: '#cf3cb2', width: 2, arc: 0.24 },
  { from: [-87.62, 41.88], to: [-60.02, -3.12], colorA: '#355fd1', colorB: '#7351e8', width: 2.1, arc: -0.35 },
  { from: [13.4, 52.52], to: [95, 61], colorA: '#bd2fb1', colorB: '#485fd2', width: 2.4, arc: 0.18 }
];

const userRows = [
  { country: 'United States', value: '4,504,210', pct: '55%', color: '#38cf76' },
  { country: 'France', value: '2,100,950', pct: '25%', color: '#845ef7' },
  { country: 'China', value: '1,980,240', pct: '15%', color: '#ec6674' },
  { country: 'Brazil', value: '1,504,210', pct: '15%', color: '#e7aa55' }
];

const cards = [
  { label: 'transactions', value: '343,054', icon: <Crown size={24} />, className: 'purple-card' },
  { label: 'Purchase', value: '343,054', icon: <Gauge size={25} />, className: 'blue-card' },
  { label: 'Dynamic', value: '343,054', icon: <LineChart size={24} />, className: 'orange-card' }
];

function curvedPath(project: (p: [number, number]) => [number, number] | null, route: Route) {
  const a = project(route.from);
  const b = project(route.to);
  if (!a || !b) return '';
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
  const arc = route.arc ?? 0.2;
  const cx = mx - (dy / len) * 260 * arc;
  const cy = my + (dx / len) * 260 * arc - 20;
  return `M ${a[0].toFixed(2)} ${a[1].toFixed(2)} Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${b[0].toFixed(2)} ${b[1].toFixed(2)}`;
}

function HexTexture() {
  const cells = [];
  const r = 4.8;
  const dx = r * 1.72;
  const dy = r * 1.5;
  for (let y = 8; y < HEIGHT; y += dy) {
    for (let x = 10; x < WIDTH; x += dx) {
      const offset = Math.floor(y / dy) % 2 ? dx / 2 : 0;
      cells.push(<use key={`${x}-${y}`} href="#hex" x={x + offset} y={y} />);
    }
  }
  return <g className="hex-texture">{cells}</g>;
}

function WorldMap() {
  const { countries, path, project } = useMemo(() => {
    const topo = worldData as any;
    const geo = feature(topo, topo.objects.countries) as unknown as GeoJSON.FeatureCollection;
    const projection = geoMercator().scale(170).translate([WIDTH / 2 + 55, HEIGHT / 2 + 28]);
    const pathGen = geoPath(projection);
    return {
      countries: geo.features as GeoFeature[],
      path: pathGen,
      project: (p: [number, number]) => projection(p) as [number, number] | null
    };
  }, []);

  return (
    <section className="map-wrap" aria-label="world statistics map">
      <svg className="world-svg" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img">
        <defs>
          <filter id="softShadow" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="10" stdDeviation="10" floodColor="#2a2860" floodOpacity="0.14" />
          </filter>
          <filter id="nodeGlow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <linearGradient id="routeGradient" x1="0%" x2="100%" y1="0%" y2="0%">
            <stop offset="0%" stopColor="#4267d5" />
            <stop offset="52%" stopColor="#7b54cf" />
            <stop offset="100%" stopColor="#d13aa9" />
          </linearGradient>
          <linearGradient id="routeGradient2" x1="0%" x2="100%" y1="0%" y2="0%">
            <stop offset="0%" stopColor="#d13aa9" />
            <stop offset="100%" stopColor="#4267d5" />
          </linearGradient>
          <path id="hex" d="M4.2 0 L8.4 2.4 L8.4 7.2 L4.2 9.6 L0 7.2 L0 2.4 Z" />
          <clipPath id="worldClip">
            {countries.map((country, idx) => (
              <path key={`clip-${idx}`} d={path(country) ?? ''} />
            ))}
          </clipPath>
        </defs>

        <g className="map-base" filter="url(#softShadow)">
          {countries.map((country, idx) => (
            <path key={idx} d={path(country) ?? ''} />
          ))}
        </g>
        <g clipPath="url(#worldClip)">
          <HexTexture />
        </g>
        <g className="continent-rim">
          {countries.map((country, idx) => (
            <path key={`rim-${idx}`} d={path(country) ?? ''} />
          ))}
        </g>

        <g className="static-dots">
          {[[-146, 51], [-122, 39], [-74, 8], [-52, -24], [21, -8], [30, 17], [48, 30], [67, 45], [86, 15], [116, 34], [136, 43], [151, -25], [171, 57], [15, 61]].map((coord, i) => {
            const p = project(coord as [number, number]);
            return p ? <circle key={i} cx={p[0]} cy={p[1]} r={i % 3 === 0 ? 6 : 5} /> : null;
          })}
        </g>

        <g className="routes">
          {routes.map((route, i) => (
            <motion.path
              key={i}
              d={curvedPath(project, route)}
              stroke={i === 4 ? 'url(#routeGradient2)' : 'url(#routeGradient)'}
              strokeWidth={route.width ?? 2}
              initial={{ pathLength: 0, opacity: 0 }}
              animate={{ pathLength: 1, opacity: 1 }}
              transition={{ duration: 1.15, delay: 0.2 + i * 0.08 }}
            />
          ))}
        </g>

        <g className="marker-layer">
          {[...markers, ...accentNodes].map((m, i) => {
            const p = project(m.coord);
            if (!p) return null;
            const [sx, sy] = m.labelShift ?? [0, 0];
            const onlyIcon = !m.value;
            return (
              <g key={m.name}>
                <circle cx={p[0]} cy={p[1]} r="5.8" fill={m.color} filter="url(#nodeGlow)" />
                {onlyIcon ? (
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
    <aside className="sidebar">
      <h1>General statistics</h1>
      <div className="all-users-top">
        <span>All users</span>
        <small>DETAIL ›</small>
      </div>
      <div className="big-number">7,541,390</div>

      <div className="activity-title">Current activity</div>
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

function Header() {
  return (
    <header className="topbar">
      <div className="brand"><span className="brand-dot" />ORION</div>
      <div className="search-box"><Search size={16} /><span /></div>
      <nav>
        <a>Statistics</a>
        <a className="active">Overview</a>
        <a>Dashboard</a>
        <a>Analytic</a>
      </nav>
      <div className="top-actions"><UserRound size={19} /><SlidersHorizontal size={19} /><Settings2 size={18} /></div>
    </header>
  );
}

function BottomStats() {
  const items = [
    ['All users', '1,430,205'],
    ['Unique', '54,920'],
    ['New users', '3,509'],
    ['Trend', '94%']
  ];
  return <div className="bottom-stats">{items.map(([label, value]) => <div key={label}><small>{label}</small><b>{value}</b></div>)}</div>;
}

function App() {
  return (
    <main className="dashboard-shell">
      <Header />
      <div className="content-grid">
        <Sidebar />
        <div className="map-panel"><WorldMap /><BottomStats /></div>
      </div>
      <footer><span>ORION DATA VISUALISATION</span><span>2019</span></footer>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
