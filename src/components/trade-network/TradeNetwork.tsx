'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ComponentType } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { forceCenter, forceCollide } from "d3-force";
import {
  ArrowRightLeft,
  CalendarDays,
  Layers3,
  Maximize2,
  Network,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import {
  buildTradeNetworkData,
  formatCarbon,
  getLegendGroups,
  getNodeColor,
  getSectorLabel,
  getSectorRank,
  type BilateralTradeRow,
  type TradeColorMode,
  type TradeNetworkData,
  type TradeNetworkLink,
  type TradeNetworkNode,
} from "./buildTradeNetworkData";

const DEFAULT_YEAR = 2024;
const TOP_LINK_OPTIONS = [200, 500, 700, 1000] as const;

type GraphNode = TradeNetworkNode & {
  x?: number;
  y?: number;
  z?: number;
  fx?: number;
  fy?: number;
  fz?: number;
};

type GraphLink = Omit<TradeNetworkLink, "source" | "target"> & {
  source: string | GraphNode;
  target: string | GraphNode;
};

type GraphApi = {
  cameraPosition: (
    position: { x: number; y: number; z: number },
    lookAt?: { x: number; y: number; z: number },
    transitionMs?: number,
  ) => void;
  renderer: () => THREE.WebGLRenderer;
  scene: () => THREE.Scene;
  camera: () => THREE.Camera;
  controls: () => {
    enableDamping?: boolean;
    dampingFactor?: number;
    autoRotate?: boolean;
    autoRotateSpeed?: number;
  };
  postProcessingComposer?: (composer: EffectComposer) => void;
  d3Force: (name: string, force?: unknown) => unknown;
  d3ReheatSimulation?: () => void;
  refresh?: () => void;
};

function endpointId(endpoint: string | GraphNode | TradeNetworkLink["source"]) {
  return typeof endpoint === "object" ? endpoint.id : endpoint;
}

function makeStarTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.13, "rgba(255,255,255,0.9)");
  gradient.addColorStop(0.38, "rgba(255,246,216,0.28)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

function addStarfield(scene: THREE.Scene) {
  if (scene.userData.tradeNetworkStars) return;
  const geometry = new THREE.BufferGeometry();
  const count = 1800;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = [new THREE.Color("#fffaf0"), new THREE.Color("#b8d4ff"), new THREE.Color("#d4a853")];

  for (let i = 0; i < count; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const radius = 1200 + Math.random() * 3000;
    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = radius * Math.cos(phi);
    const color = palette[Math.floor(Math.random() * palette.length)];
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({
    size: 0.9,
    vertexColors: true,
    transparent: true,
    opacity: 0.48,
    sizeAttenuation: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const stars = new THREE.Points(geometry, material);
  scene.add(stars);
  scene.userData.tradeNetworkStars = stars;
}

function StatItem({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div title={title} className="min-w-0">
      <div className="truncate font-mono text-[18px] font-bold leading-tight text-[#D4A853]">{value}</div>
      <div className="mt-1 truncate font-mono text-[9px] uppercase tracking-[0.12em] text-white/38">{label}</div>
    </div>
  );
}

function modeLabel(mode: TradeColorMode) {
  if (mode === "region") return "按地区";
  if (mode === "role") return "按角色";
  return "按行业";
}

function roleLabel(role: TradeNetworkNode["role"]) {
  if (role === "exporter") return "净出口主导";
  if (role === "importer") return "净进口主导";
  if (role === "hub") return "双向枢纽";
  return "均衡节点";
}

export default function TradeNetwork() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<{ unmount: () => void } | null>(null);
  const fgRef = useRef<GraphApi | null>(null);
  const starTextureRef = useRef<THREE.Texture | null>(null);
  const [year, setYear] = useState(DEFAULT_YEAR);
  const [availableYears, setAvailableYears] = useState<number[]>([]);
  const [sector, setSector] = useState("ALL");
  const [topLinkCount, setTopLinkCount] = useState<(typeof TOP_LINK_OPTIONS)[number]>(500);
  const [colorMode, setColorMode] = useState<TradeColorMode>("region");
  const [networkData, setNetworkData] = useState<TradeNetworkData | null>(null);
  const [loading, setLoading] = useState(true);
  const [graphReady, setGraphReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<TradeNetworkNode | null>(null);
  const [selectedLink, setSelectedLink] = useState<TradeNetworkLink | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadYears() {
      try {
        const response = await fetch("/data/table6_bilateral_export_year/manifest.json");
        if (!response.ok) throw new Error(`Manifest ${response.status}`);
        const manifest = await response.json();
        const years = Array.isArray(manifest.years) ? manifest.years : [];
        if (!cancelled) {
          setAvailableYears(years);
          if (years.length > 0 && !years.includes(year)) setYear(years[years.length - 1]);
        }
      } catch (err) {
        console.error("Failed to load trade network manifest:", err);
      }
    }
    loadYears();
    return () => {
      cancelled = true;
    };
  }, [year]);

  useEffect(() => {
    let cancelled = false;
    async function loadNetwork() {
      try {
        setLoading(true);
        setGraphReady(false);
        setError(null);
        const response = await fetch(`/data/table6_bilateral_export_year/${year}.json`);
        if (!response.ok) throw new Error(`Year ${year} data ${response.status}`);
        const rows = (await response.json()) as BilateralTradeRow[];
        const filteredRows = sector === "ALL"
          ? rows
          : rows.filter((row) => (row["product_id / sector"] || row.product_id_sector) === sector);
        const built = buildTradeNetworkData(filteredRows, topLinkCount);
        if (!cancelled) {
          setNetworkData(built);
          setSelectedNode(null);
          setSelectedLink(null);
        }
      } catch (err) {
        console.error("Failed to build trade network:", err);
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load network");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadNetwork();
    return () => {
      cancelled = true;
    };
  }, [year, sector, topLinkCount]);

  const sectorRank = useMemo(() => networkData ? getSectorRank(networkData.stats) : new Map<string, number>(), [networkData]);
  const legendGroups = useMemo(
    () => networkData ? getLegendGroups(networkData.nodes, colorMode, sectorRank) : [],
    [colorMode, networkData, sectorRank],
  );
  const sectorOptions = useMemo(() => networkData?.stats.sectors.slice(0, 18) ?? [], [networkData]);
  const strongestLinkValue = useMemo(
    () => Math.max(...(networkData?.links.map((link) => link.value) ?? [1])),
    [networkData],
  );
  const selectedNodeLinks = useMemo(() => {
    if (!selectedNode || !networkData) return [];
    return networkData.links
      .filter((link) => endpointId(link.source) === selectedNode.id || endpointId(link.target) === selectedNode.id)
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  }, [networkData, selectedNode]);

  const resetCamera = useCallback(() => {
    fgRef.current?.cameraPosition({ x: 0, y: 0, z: 470 }, { x: 0, y: 0, z: 0 }, 1200);
  }, []);

  useEffect(() => {
    if (!networkData || !containerRef.current) return;
    let cancelled = false;

    async function mountGraph() {
      try {
        const [{ default: ForceGraph3D }, React, ReactDOM] = await Promise.all([
          import("react-force-graph-3d"),
          import("react"),
          import("react-dom/client"),
        ]);
        if (cancelled || !containerRef.current || !networkData) return;

        const graphNodes: GraphNode[] = networkData.nodes.map((node) => ({ ...node }));
        const graphLinks: GraphLink[] = networkData.links.map((link) => ({
          ...link,
          source: endpointId(link.source),
          target: endpointId(link.target),
        }));

        const focusNodeId = selectedNode?.id ?? null;

        const nodeThreeObject = (node: object) => {
          const tradeNode = node as GraphNode;
          if (!starTextureRef.current) starTextureRef.current = makeStarTexture();
          const dimmed = Boolean(focusNodeId && focusNodeId !== tradeNode.id);
          const color = dimmed ? "#6f7080" : getNodeColor(tradeNode, colorMode, sectorRank);
          const material = new THREE.SpriteMaterial({
            map: starTextureRef.current,
            color: new THREE.Color(color),
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            transparent: true,
            opacity: dimmed ? 0.16 : 0.92,
          });
          const sprite = new THREE.Sprite(material);
          const diameter = Math.max(4, Math.min(28, 4 + tradeNode.val * 1.75 + Math.sqrt(tradeNode.degree) * 0.28));
          sprite.scale.set(diameter, diameter, 1);
          return sprite;
        };

        const fgProps = {
          ref: (api: GraphApi | null) => {
            fgRef.current = api;
          },
          graphData: { nodes: graphNodes, links: graphLinks },
          backgroundColor: "rgba(0,0,0,0)",
          showNavInfo: false,
          forceEngine: "d3",
          numDimensions: 3,
          enableNodeDrag: true,
          enableNavigationControls: true,
          controlType: "orbit",
          warmupTicks: 120,
          cooldownTicks: 220,
          nodeRelSize: 1,
          nodeThreeObject,
          nodeLabel: (node: object) => {
            const tradeNode = node as GraphNode;
            return `<div style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: white; background: rgba(0,0,0,.62); border: 1px solid rgba(255,255,255,.12); border-radius: 8px; padding: 7px 9px; box-shadow: 0 10px 30px rgba(0,0,0,.35);"><strong>${tradeNode.label} (${tradeNode.id})</strong><br/><span style="color: rgba(255,255,255,.62)">出口 ${formatCarbon(tradeNode.exportValue)} · 进口 ${formatCarbon(tradeNode.importValue)}</span></div>`;
          },
          linkLabel: (link: object) => {
            const tradeLink = link as GraphLink;
            return `<div style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: white; background: rgba(0,0,0,.62); border: 1px solid rgba(255,255,255,.12); border-radius: 8px; padding: 7px 9px;"><strong>${endpointId(tradeLink.source)} → ${endpointId(tradeLink.target)}</strong><br/><span style="color: rgba(255,255,255,.62)">${formatCarbon(tradeLink.value)} · ${getSectorLabel(tradeLink.dominantSector)}</span></div>`;
          },
          linkColor: (link: object) => {
            const tradeLink = link as GraphLink;
            if (!focusNodeId) return "rgba(212,168,83,0.72)";
            const source = endpointId(tradeLink.source);
            const target = endpointId(tradeLink.target);
            return source === focusNodeId || target === focusNodeId ? "rgba(255,246,216,0.92)" : "rgba(212,168,83,0.035)";
          },
          linkWidth: (link: object) => {
            const tradeLink = link as GraphLink;
            const base = 0.12 + Math.sqrt(tradeLink.value / (strongestLinkValue || 1)) * 1.35;
            if (!focusNodeId) return base;
            const source = endpointId(tradeLink.source);
            const target = endpointId(tradeLink.target);
            return source === focusNodeId || target === focusNodeId ? base * 1.7 : 0.04;
          },
          linkOpacity: 0.42,
          linkCurvature: 0.06,
          linkDirectionalParticles: 0,
          onNodeClick: (node: object) => {
            const tradeNode = node as GraphNode;
            setSelectedNode(tradeNode);
            setSelectedLink(null);
          },
          onLinkClick: (link: object) => {
            setSelectedLink(link as TradeNetworkLink);
            setSelectedNode(null);
          },
          onBackgroundClick: () => {
            setSelectedNode(null);
            setSelectedLink(null);
          },
          onNodeDragEnd: (node: object) => {
            const tradeNode = node as GraphNode;
            tradeNode.fx = tradeNode.x;
            tradeNode.fy = tradeNode.y;
            tradeNode.fz = tradeNode.z;
          },
          onEngineStop: () => {
            setGraphReady(true);
          },
        };

        rootRef.current?.unmount();
        containerRef.current.innerHTML = "";
        const root = ReactDOM.createRoot(containerRef.current);
        rootRef.current = root;
        root.render(React.createElement(
          ForceGraph3D as unknown as ComponentType<Record<string, unknown>>,
          fgProps as Record<string, unknown>,
        ));

        window.setTimeout(() => {
          const api = fgRef.current;
          if (!api) return;
          try {
            const charge = api.d3Force("charge") as { strength?: (value: number) => unknown; distanceMax?: (value: number) => unknown } | undefined;
            charge?.strength?.(-230);
            charge?.distanceMax?.(900);
            const linkForce = api.d3Force("link") as { distance?: (fn: (link: GraphLink) => number) => unknown; strength?: (value: number) => unknown } | undefined;
            linkForce?.distance?.((link: GraphLink) => {
              const norm = Math.sqrt(link.value / (strongestLinkValue || 1));
              return 360 - norm * 250;
            });
            linkForce?.strength?.(0.08);
            api.d3Force("collide", forceCollide<GraphNode>().radius((node) => 18 + node.val * 1.2).strength(0.72).iterations(1));
            api.d3Force("center", forceCenter(0, 0).strength(0.035));
            api.d3ReheatSimulation?.();

            const renderer = api.renderer();
            const scene = api.scene();
            const camera = api.camera();
            if (!scene.userData.tradeNetworkComposer && api.postProcessingComposer) {
              const composer = new EffectComposer(renderer);
              composer.addPass(new RenderPass(scene, camera));
              composer.addPass(new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.8, 0.42, 0.08));
              api.postProcessingComposer(composer);
              scene.userData.tradeNetworkComposer = composer;
            }
            addStarfield(scene);
            const controls = api.controls();
            controls.enableDamping = true;
            controls.dampingFactor = 0.05;
            controls.autoRotate = true;
            controls.autoRotateSpeed = 0.25;
            api.cameraPosition({ x: 0, y: 0, z: 470 }, { x: 0, y: 0, z: 0 }, 1600);
            window.setTimeout(() => setGraphReady(true), 1200);
          } catch (err) {
            console.error("Trade network post-processing failed:", err);
            setGraphReady(true);
          }
        }, 500);
      } catch (err) {
        console.error("3D trade network failed:", err);
        setError(err instanceof Error ? err.message : "Failed to render network");
      }
    }

    mountGraph();
    return () => {
      cancelled = true;
    };
  }, [colorMode, networkData, sectorRank, selectedNode, strongestLinkValue]);

  useEffect(() => {
    return () => {
      rootRef.current?.unmount();
      rootRef.current = null;
    };
  }, []);

  const stats = networkData?.stats;

  return (
    <section className="relative h-[calc(100dvh-4rem)] min-h-[640px] w-full overflow-hidden bg-black text-white">
      <div className="absolute inset-0 z-0 bg-[radial-gradient(circle_at_48%_44%,rgba(212,168,83,0.13),transparent_42%),radial-gradient(circle_at_78%_22%,rgba(77,214,232,0.08),transparent_30%),#020306]" />
      <div ref={containerRef} className="absolute inset-0 z-[2]" />
      <div className="pointer-events-none absolute inset-0 z-[3] bg-[radial-gradient(ellipse_at_center,transparent_32%,rgba(0,0,0,0.54)_100%)]" />

      {(loading || !graphReady) && !error && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black">
          <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/[0.035] px-4 py-3 font-mono text-xs tracking-[0.08em] text-white/50 backdrop-blur-xl">
            <Sparkles className="h-4 w-4 text-[#D4A853]" />
            Loading aluminum trade constellation...
          </div>
        </div>
      )}

      {error && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black">
          <div className="rounded-lg border border-red-400/20 bg-red-950/30 px-5 py-4 text-center">
            <div className="font-mono text-sm text-red-200">贸易网络加载失败</div>
            <div className="mt-2 font-mono text-xs text-white/45">{error}</div>
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute left-6 top-5 z-20 font-mono text-[11px] uppercase tracking-[0.18em] text-[#D4A853] sm:left-8">
        GLOBAL ALUMINUM CARBON FLOW
      </div>

      <div className="pointer-events-none absolute left-1/2 top-7 z-20 flex w-[min(760px,calc(100%-32px))] -translate-x-1/2 flex-col items-center text-center">
        <h1 className="font-serif text-[28px] font-semibold italic leading-tight text-white/92 drop-shadow-[0_0_18px_rgba(0,0,0,.7)] sm:text-[36px]">
          全球铝碳贸易网络
        </h1>
        <p className="mt-2 font-mono text-[11px] tracking-[0.04em] text-white/45 sm:text-xs">
          {stats ? `${stats.countryCount} countries · ${stats.routeCount.toLocaleString()} trade routes · ${year} · embodied carbon flows` : "loading trade routes"}
        </p>
      </div>

      <div className="absolute left-1/2 top-[118px] z-20 flex w-[min(900px,calc(100%-28px))] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-2xl border border-white/8 bg-[#090b14]/45 p-2 shadow-[0_18px_60px_rgba(0,0,0,.35)] backdrop-blur-xl">
        <div className="flex items-center gap-1 rounded-full border border-white/8 bg-black/25 p-1">
          {(["region", "role", "sector"] as TradeColorMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setColorMode(mode)}
              className={`rounded-full px-3 py-1.5 font-mono text-[11px] font-semibold transition ${
                colorMode === mode ? "border border-[#D4A853] bg-[#D4A853]/18 text-[#D4A853]" : "border border-transparent text-white/48 hover:text-white/80"
              }`}
            >
              {modeLabel(mode)}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 rounded-full border border-white/8 bg-black/25 px-3 py-2 font-mono text-[11px] text-white/55">
          <CalendarDays className="h-3.5 w-3.5 text-[#D4A853]" />
          <select value={year} onChange={(event) => setYear(Number(event.target.value))} className="bg-transparent text-white outline-none">
            {(availableYears.length ? availableYears : [DEFAULT_YEAR]).map((item) => (
              <option key={item} value={item} className="bg-[#090b14] text-white">{item}</option>
            ))}
          </select>
        </label>

        <label className="flex min-w-[190px] items-center gap-2 rounded-full border border-white/8 bg-black/25 px-3 py-2 font-mono text-[11px] text-white/55">
          <Layers3 className="h-3.5 w-3.5 text-[#D4A853]" />
          <select value={sector} onChange={(event) => setSector(event.target.value)} className="w-full bg-transparent text-white outline-none">
            <option value="ALL" className="bg-[#090b14] text-white">全部行业</option>
            {sectorOptions.map((item) => (
              <option key={item.sector} value={item.sector} className="bg-[#090b14] text-white">{getSectorLabel(item.sector)}</option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-2 rounded-full border border-white/8 bg-black/25 px-3 py-2 font-mono text-[11px] text-white/55">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#D4A853]" />
          <select
            value={topLinkCount}
            onChange={(event) => setTopLinkCount(Number(event.target.value) as (typeof TOP_LINK_OPTIONS)[number])}
            className="bg-transparent text-white outline-none"
          >
            {TOP_LINK_OPTIONS.map((item) => (
              <option key={item} value={item} className="bg-[#090b14] text-white">Top {item}</option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={resetCamera}
          className="inline-flex items-center gap-2 rounded-full border border-white/8 bg-black/25 px-3 py-2 font-mono text-[11px] text-white/55 transition hover:border-[#D4A853]/40 hover:text-white"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          复位
        </button>
      </div>

      {stats && (
        <div className="absolute bottom-5 left-4 z-20 w-[min(540px,calc(100%-32px))] rounded-xl border border-white/8 bg-[#090b14]/46 px-5 py-4 shadow-[0_18px_60px_rgba(0,0,0,.35)] backdrop-blur-xl sm:left-8 sm:bottom-8">
          <div className="mb-3 flex items-center gap-2 font-mono text-[9px] uppercase tracking-[0.14em] text-white/34">
            <Network className="h-3.5 w-3.5 text-[#D4A853]" />
            Network metrics
          </div>
          <div className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">
            <StatItem label="国家/地区" value={stats.countryCount.toLocaleString()} />
            <StatItem label="贸易路线" value={stats.routeCount.toLocaleString()} title={`当前渲染 ${stats.renderedRouteCount.toLocaleString()} 条`} />
            <StatItem label="总隐含碳流" value={formatCarbon(stats.totalValue)} />
            <StatItem label="网络密度" value={stats.density.toFixed(3)} />
            <StatItem label="最大出口国" value={stats.topExporter} />
            <StatItem label="最大进口国" value={stats.topImporter} />
            <StatItem label="最强通道" value={stats.topRoute} title={formatCarbon(stats.topRouteValue)} />
            <StatItem label="当前年份" value={String(year)} />
          </div>
        </div>
      )}

      <div className="absolute bottom-5 right-4 z-20 w-[min(330px,calc(100%-32px))] rounded-xl border border-white/8 bg-[#090b14]/46 px-4 py-4 shadow-[0_18px_60px_rgba(0,0,0,.35)] backdrop-blur-xl sm:right-8 sm:bottom-8">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="font-mono text-[9px] uppercase tracking-[0.14em] text-white/34">图例 · 拖拽旋转 · 滚轮缩放</div>
          <Maximize2 className="h-3.5 w-3.5 text-white/30" />
        </div>
        <div className="space-y-2">
          {legendGroups.map((group) => (
            <div key={group.key} className="flex items-center gap-2 rounded-md px-1 py-0.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: group.color, boxShadow: `0 0 14px ${group.color}` }} />
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-white/68">{group.label}</span>
              <span className="font-mono text-[10px] text-white/35">{group.count}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="pointer-events-none absolute bottom-[54px] left-1/2 z-20 hidden -translate-x-1/2 rounded-full border border-white/8 bg-[#090b14]/50 px-3 py-1.5 font-mono text-[10px] text-white/45 backdrop-blur-xl lg:block">
        <ArrowRightLeft className="mr-1.5 inline h-3 w-3 text-[#D4A853]" />
        distance = trade-flow relatedness · line brightness = embodied carbon
      </div>

      {(selectedNode || selectedLink) && (
        <aside className="absolute right-0 top-0 z-40 h-full w-[min(430px,92vw)] overflow-y-auto border-l border-white/10 bg-black/78 p-6 shadow-[-24px_0_80px_rgba(0,0,0,.45)] backdrop-blur-2xl">
          <button
            type="button"
            onClick={() => {
              setSelectedNode(null);
              setSelectedLink(null);
            }}
            className="absolute right-4 top-4 rounded-full border border-white/10 p-2 text-white/50 transition hover:text-white"
            aria-label="关闭详情"
          >
            <X className="h-4 w-4" />
          </button>

          {selectedNode && (
            <div className="pt-7">
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#D4A853]">Country node</div>
              <h2 className="mt-3 text-2xl font-bold text-white">{selectedNode.label}</h2>
              <p className="mt-1 font-mono text-xs text-white/45">{selectedNode.id} · {roleLabel(selectedNode.role)} · {getSectorLabel(selectedNode.dominantSector)}</p>
              <div className="mt-6 grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-white/8 bg-white/[0.035] p-3">
                  <div className="font-mono text-[10px] text-white/38">出口隐含碳</div>
                  <div className="mt-1 text-sm font-bold text-[#D4A853]">{formatCarbon(selectedNode.exportValue)}</div>
                </div>
                <div className="rounded-lg border border-white/8 bg-white/[0.035] p-3">
                  <div className="font-mono text-[10px] text-white/38">进口隐含碳</div>
                  <div className="mt-1 text-sm font-bold text-[#63B7FF]">{formatCarbon(selectedNode.importValue)}</div>
                </div>
                <div className="rounded-lg border border-white/8 bg-white/[0.035] p-3">
                  <div className="font-mono text-[10px] text-white/38">净流出</div>
                  <div className="mt-1 text-sm font-bold text-white/82">{formatCarbon(selectedNode.netValue)}</div>
                </div>
                <div className="rounded-lg border border-white/8 bg-white/[0.035] p-3">
                  <div className="font-mono text-[10px] text-white/38">网络连接</div>
                  <div className="mt-1 text-sm font-bold text-white/82">{selectedNode.degree.toLocaleString()}</div>
                </div>
              </div>

              <div className="mt-7">
                <div className="mb-3 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-white/38">
                  <Search className="h-3.5 w-3.5" />
                  Top connected routes
                </div>
                <div className="space-y-2">
                  {selectedNodeLinks.map((link) => (
                    <button
                      key={`${endpointId(link.source)}-${endpointId(link.target)}`}
                      type="button"
                      onClick={() => {
                        setSelectedLink(link);
                        setSelectedNode(null);
                      }}
                      className="w-full rounded-lg border border-white/8 bg-white/[0.035] px-3 py-2 text-left transition hover:border-[#D4A853]/40"
                    >
                      <div className="font-mono text-xs text-white/78">{endpointId(link.source)} → {endpointId(link.target)}</div>
                      <div className="mt-1 font-mono text-[10px] text-white/38">{formatCarbon(link.value)} · {getSectorLabel(link.dominantSector)}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {selectedLink && (
            <div className="pt-7">
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#D4A853]">Trade route</div>
              <h2 className="mt-3 text-2xl font-bold text-white">
                {endpointId(selectedLink.source)}
                <span className="px-2 text-[#D4A853]">→</span>
                {endpointId(selectedLink.target)}
              </h2>
              <p className="mt-2 font-mono text-xs text-white/45">{year} · {getSectorLabel(selectedLink.dominantSector)}</p>
              <div className="mt-6 rounded-lg border border-white/8 bg-white/[0.035] p-4">
                <div className="font-mono text-[10px] text-white/38">双边出口隐含碳</div>
                <div className="mt-2 text-xl font-bold text-[#D4A853]">{formatCarbon(selectedLink.value)}</div>
              </div>
              <div className="mt-6">
                <div className="mb-3 font-mono text-[10px] uppercase tracking-[0.14em] text-white/38">Sector breakdown</div>
                <div className="space-y-3">
                  {selectedLink.sectorBreakdown.slice(0, 8).map((item) => {
                    const pct = selectedLink.value > 0 ? (item.value / selectedLink.value) * 100 : 0;
                    return (
                      <div key={item.sector}>
                        <div className="mb-1 flex items-center justify-between gap-3 font-mono text-[11px]">
                          <span className="truncate text-white/65">{getSectorLabel(item.sector)}</span>
                          <span className="text-white/35">{pct.toFixed(1)}%</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-white/8">
                          <div className="h-full rounded-full bg-[#D4A853]" style={{ width: `${Math.max(2, pct)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </aside>
      )}
    </section>
  );
}
