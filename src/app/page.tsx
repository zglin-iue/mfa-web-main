'use client';

import { useState, useMemo, useEffect } from 'react';
import Link from 'next/link';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Sphere, Line } from '@react-three/drei';
import * as THREE from 'three';
import {
  Globe,
  Map,
  LayoutDashboard,
  BarChart3,
  TrendingUp,
  ArrowRight,
  Network,
} from 'lucide-react';
import { countries, tradeRoutes } from '@/data/mock-data';
import { KPICards } from '@/components/dashboard/DashboardCharts';

interface StatsData {
  countryCount: number;
  yearCount: number;
  routeCount: number;
  productCount: number;
}

function MiniGlobe() {
  return (
    <Sphere args={[1.2, 48, 48]}>
      <meshPhongMaterial color="#0080ff" emissive="#004d99" emissiveIntensity={0.4} transparent opacity={0.9} />
    </Sphere>
  );
}

function MiniMarkers() {
  return (
    <group>
      {countries.slice(0, 15).map((c) => {
        const p = latLonToPos(c.latitude, c.longitude, 1.25);
        return (
          <mesh key={c.id} position={p}>
            <sphereGeometry args={[0.025, 6, 6]} />
            <meshBasicMaterial color="#0080ff" />
          </mesh>
        );
      })}
    </group>
  );
}

function MiniArcs() {
  const routes = tradeRoutes.slice(0, 10).map((r) => {
    const from = countries.find((c) => c.id === r.from);
    const to = countries.find((c) => c.id === r.to);
    if (!from || !to) return null;
    const start = new THREE.Vector3(...latLonToPos(from.latitude, from.longitude, 1.25));
    const end = new THREE.Vector3(...latLonToPos(to.latitude, to.longitude, 1.25));
    const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    const dist = start.distanceTo(end);
    mid.normalize().multiplyScalar(1.25 + dist * 0.3);
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    return { points: curve.getPoints(30), color: r.productType === 'bauxite' ? '#F59E0B' : r.productType === 'alumina' ? '#6366F1' : r.productType === 'primary' ? '#06B6D4' : '#10B981' };
  }).filter(Boolean);

  return (
    <group>
      {routes.map((arc, i) => (
        <Line key={i} points={arc!.points} color={arc!.color} lineWidth={0.5} transparent opacity={0.5} />
      ))}
    </group>
  );
}

function MiniStars() {
  const positions = useMemo(() => {
    const values = Array.from({ length: 600 }, (_, index) => {
      const wave = Math.sin(index * 12.9898) * 43758.5453;
      return (wave - Math.floor(wave) - 0.5) * 100;
    });
    return new Float32Array(values);
  }, []);

  return (
    <points>
      <bufferGeometry>
        <bufferAttribute args={[positions, 3]} attach="attributes-position" count={positions.length / 3} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial size={0.2} color="#0080ff" transparent opacity={0.3} />
    </points>
  );
}

function latLonToPos(lat: number, lon: number, r: number): [number, number, number] {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return [-r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta)];
}

export default function HomePage() {
  const [stats, setStats] = useState<StatsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function fetchStats() {
      try {
        const response = await fetch('/api/stats');
        const data = await response.json();
        setStats(data);
      } catch (error) {
        console.error('Failed to fetch stats:', error);
      } finally {
        setLoading(false);
      }
    }
    fetchStats();
  }, []);

  const quickStats = stats ? [
    { label: '追踪国家', value: `${stats.countryCount}`, icon: Globe, color: '#0080ff' },
    { label: '贸易路线', value: `${stats.routeCount}`, icon: TrendingUp, color: '#8b00ff' },
    { label: '年数据跨度', value: `${stats.yearCount}`, icon: BarChart3, color: '#22C55E' },
    { label: '产品类别', value: `${stats.productCount}`, icon: LayoutDashboard, color: '#F59E0B' },
  ] : [
    { label: '追踪国家', value: '--', icon: Globe, color: '#0080ff' },
    { label: '贸易路线', value: '--', icon: TrendingUp, color: '#8b00ff' },
    { label: '年数据跨度', value: '--', icon: BarChart3, color: '#22C55E' },
    { label: '产品类别', value: '--', icon: LayoutDashboard, color: '#F59E0B' },
  ];

  return (
    <div className="min-h-screen">
      {/* Hero Section */}
      <section className="relative h-[70vh] min-h-[500px] overflow-hidden">
        {/* 3D Globe Background */}
        <div className="absolute inset-0 z-0">
          <Canvas frameloop="demand" camera={{ position: [0, 0, 4], fov: 45 }} gl={{ antialias: true, alpha: true }}>
            <ambientLight intensity={0.4} />
            <directionalLight position={[5, 3, 5]} intensity={1.2} />
            <pointLight position={[-5, -3, -5]} intensity={0.5} color="#0080ff" />
            <MiniGlobe />
            <MiniMarkers />
            <MiniArcs />
            <MiniStars />
            <OrbitControls enablePan={false} minDistance={2.5} maxDistance={6} enableZoom={false} rotateSpeed={0.5} />
          </Canvas>
        </div>

        {/* Gradient Overlay */}
        <div className="absolute inset-0 z-1 bg-gradient-to-b from-transparent via-white/40 to-white" />

        {/* Content */}
        <div className="relative z-10 h-full flex flex-col items-center justify-center px-4 text-center">
          <div className="max-w-3xl animate-fade-in">

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight mb-4">
              全球铝碳转移溯源平台
            </h1>
            <p className="text-base sm:text-lg md:text-xl text-muted max-w-2xl mx-auto mb-8 leading-relaxed">
              交互式可视化平台，追踪全球铝碳转移溯源 — 从铝土矿开采到回收利用 — 覆盖20多个国家，支持实时贸易路线分析。
            </p>
            <div className="flex items-center justify-center gap-3 flex-wrap">
              <Link
                href="/globe"
                prefetch={false}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#0080ff] to-[#8b00ff] text-white text-base font-semibold hover:opacity-90 transition-all cursor-pointer"
              >
                探索 3D 地球 <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/trade-network"
                prefetch={false}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[#D4A853]/45 text-[#B8872F] text-base font-semibold hover:bg-[#D4A853]/10 transition-all cursor-pointer"
              >
                贸易网络
              </Link>
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-[#0080ff]/30 text-[#0080ff] text-base font-semibold hover:bg-blue-500/5 transition-all cursor-pointer"
              >
                查看数据面板
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Stats */}
      <section className="px-4 sm:px-6 -mt-16 relative z-20 mb-8">
        <div className="max-w-5xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-4">
          {loading ? (
            <div className="col-span-full text-center py-8">
              <div className="inline-block w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            quickStats.map((stat) => (
              <div key={stat.label} className="glow-card p-4 text-center">
                <div className="flex justify-center mb-2">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: `${stat.color}20` }}>
                    <stat.icon className="w-5 h-5" style={{ color: stat.color }} />
                  </div>
                </div>
                <div className="text-3xl font-bold">{stat.value}</div>
                <div className="text-sm text-muted mt-0.5">{stat.label}</div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* KPI Cards */}
      <section className="px-4 sm:px-6 mb-8">
        <div className="max-w-7xl mx-auto">
          <KPICards />
        </div>
      </section>

      {/* Feature Cards */}
      <section className="px-4 sm:px-6 pb-16">
        <div className="max-w-7xl mx-auto">
          <h2 className="text-lg font-bold mb-6">探索平台</h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Link href="/globe" prefetch={false} className="group glow-card p-6 hover:border-[#0080ff]/40 transition-all cursor-pointer">
              <div className="w-12 h-12 rounded-xl bg-blue-500/10 flex items-center justify-center mb-4">
                <Globe className="w-6 h-6 text-[#0080ff]" />
              </div>
              <h3 className="text-lg font-bold mb-2">3D 地球</h3>
              <p className="text-sm text-muted mb-3">交互式 3D 地球，展示贸易流弧线、国家标记和实时数据可视化。</p>
              <span className="text-sm text-[#0080ff] group-hover:translate-x-1 transition-transform inline-flex items-center gap-1">
                探索 <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </Link>

            <Link href="/trade-network" prefetch={false} className="group glow-card p-6 hover:border-[#D4A853]/50 transition-all cursor-pointer">
              <div className="w-12 h-12 rounded-xl bg-[#D4A853]/12 flex items-center justify-center mb-4">
                <Network className="w-6 h-6 text-[#B8872F]" />
              </div>
              <h3 className="text-lg font-bold mb-2">贸易网络</h3>
              <p className="text-sm text-muted mb-3">星图式 3D 网络，聚合国家间铝碳贸易流，识别枢纽国家和关键通道。</p>
              <span className="text-sm text-[#B8872F] group-hover:translate-x-1 transition-transform inline-flex items-center gap-1">
                探索 <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </Link>

            <Link href="/trade-map" prefetch={false} className="group glow-card p-6 hover:border-[#0080ff]/40 transition-all cursor-pointer">
              <div className="w-12 h-12 rounded-xl bg-[#8b00ff]/10 flex items-center justify-center mb-4">
                <Map className="w-6 h-6 text-[#8b00ff]" />
              </div>
              <h3 className="text-lg font-bold mb-2">贸易地图</h3>
              <p className="text-sm text-muted mb-3">2D 世界地图，展示详细的贸易路线、产品筛选和流量分析。</p>
              <span className="text-sm text-[#0080ff] group-hover:translate-x-1 transition-transform inline-flex items-center gap-1">
                探索 <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </Link>

            <Link href="/dashboard" className="group glow-card p-6 hover:border-[#0080ff]/40 transition-all cursor-pointer">
              <div className="w-12 h-12 rounded-xl bg-[#22c55e]/10 flex items-center justify-center mb-4">
                <LayoutDashboard className="w-6 h-6 text-[#22c55e]" />
              </div>
              <h3 className="text-lg font-bold mb-2">数据面板</h3>
              <p className="text-sm text-muted mb-3">综合分析看板，包含排名、趋势、产品占比和物质流图表。</p>
              <span className="text-sm text-[#0080ff] group-hover:translate-x-1 transition-transform inline-flex items-center gap-1">
                探索 <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
