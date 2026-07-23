'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import HomeBackground from '../../首页.png';
import {
  Globe,
  BarChart3,
  TrendingUp,
  Package,
} from 'lucide-react';

interface StatsData {
  countryCount: number;
  yearCount: number;
  routeCount: number;
  productCount: number;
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
    { label: '产品类别', value: `${stats.productCount}`, icon: Package, color: '#F59E0B' },
  ] : [
    { label: '追踪国家', value: '--', icon: Globe, color: '#0080ff' },
    { label: '贸易路线', value: '--', icon: TrendingUp, color: '#8b00ff' },
    { label: '年数据跨度', value: '--', icon: BarChart3, color: '#22C55E' },
    { label: '产品类别', value: '--', icon: Package, color: '#F59E0B' },
  ];

  return (
    <div className="min-h-screen">
      {/* Hero Section */}
      <section className="relative min-h-[680px] lg:min-h-[760px] overflow-hidden">
        {/* Background Image */}
        <div className="absolute inset-0 z-0">
          <Image
            src={HomeBackground}
            alt="全球原材料碳溯源"
            fill
            priority
            className="object-cover object-center"
            sizes="100vw"
          />
        </div>

        {/* Keep the artwork soft behind the foreground content. */}
        <div className="absolute inset-0 z-[1] bg-gradient-to-r from-white/90 via-white/70 to-transparent" />
        <div className="absolute inset-0 z-[1] bg-gradient-to-b from-white/40 via-transparent to-white" />

        {/* Content */}
        <div className="relative z-10 h-full min-h-[680px] lg:min-h-[760px] flex items-center px-6 sm:px-12 lg:px-20">
          <div className="max-w-2xl animate-fade-in">
            <h1 className="text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight text-slate-900 mb-6 leading-[1.15]">
              全球原材料碳溯源平台
            </h1>
            <ul className="max-w-xl mb-10 text-base sm:text-lg text-slate-700 leading-relaxed space-y-1.5">
                <li className="flex items-start gap-2.5">
                  <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-current shrink-0" />
                  <span>覆盖全产业链：从开采、加工到回收利用</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-current shrink-0" />
                  <span>涉及 <span className="font-bold text-lg sm:text-xl" style={{ fontFamily: 'Times New Roman, serif' }}>200+</span> 国家</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-current shrink-0" />
                  <span>可视化交互贸易路线</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-2.5 w-1.5 h-1.5 rounded-full bg-current shrink-0" />
                  <span>智能体助手分析</span>
                </li>
              </ul>
          </div>
        </div>
      </section>

      {/* Quick Stats */}
      <section className="px-4 sm:px-6 -mt-20 relative z-20 mb-16">
        <div className="max-w-5xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-4">
          {loading ? (
            <div className="col-span-full text-center py-8">
              <div className="inline-block w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            quickStats.map((stat) => (
              <div key={stat.label} className="glow-card p-5 text-center">
                <div className="flex justify-center mb-2">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: `${stat.color}20` }}>
                    <stat.icon className="w-5 h-5" style={{ color: stat.color }} />
                  </div>
                </div>
                <div className="text-3xl font-bold text-slate-900">{stat.value}</div>
                <div className="text-sm text-muted mt-0.5">{stat.label}</div>
              </div>
            ))
          )}
        </div>
      </section>

    </div>
  );
}
