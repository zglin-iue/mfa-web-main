'use client';

import { Globe, Map, LayoutDashboard, BarChart3, Database, ExternalLink } from 'lucide-react';

const features = [
  {
    icon: Globe,
    title: '3D 地球可视化',
    description: '基于 React Three Fiber 构建的交互式 3D 地球，包含国家标记、贸易流弧线和实时轨道控制。',
    color: '#0080ff',
  },
  {
    icon: Map,
    title: '2D 贸易地图',
    description: '基于 ECharts 的世界地图，展示详细的双边贸易路线，支持产品类型筛选和流量分析。',
    color: '#8b00ff',
  },
  {
    icon: LayoutDashboard,
    title: '数据面板',
    description: '综合数据分析套件，包含 KPI 卡片、排名、趋势图表、产品占比饼图和桑基物质流图。',
    color: '#22C55E',
  },
  {
    icon: BarChart3,
    title: '交互式筛选',
    description: '按年份、产品类型（铝土矿、氧化铝、原铝、废铝）、国家和贸易流向进行实时筛选。',
    color: '#F59E0B',
  },
  {
    icon: Database,
    title: '模拟数据引擎',
    description: '包含 20+ 国家、35 条贸易路线和 10 年历史数据的综合模拟数据集 — 可轻松替换为真实 API 数据。',
    color: '#8b00ff',
  },
];

const techStack = [
  { name: 'Next.js 16', role: '框架与路由' },
  { name: 'React Three Fiber', role: '3D 地球渲染' },
  { name: 'ECharts', role: '2D 地图与图表' },
  { name: 'Tailwind CSS v4', role: '样式与响应式' },
  { name: 'Lucide React', role: '图标库' },
  { name: 'Three.js', role: 'WebGL 3D 引擎' },
];

export default function AboutPage() {
  return (
    <div className="min-h-screen px-4 sm:px-6 py-6">
      <div className="max-w-4xl mx-auto space-y-8">
        {/* Header */}
        <div className="text-center py-8">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-blue-500/20 bg-blue-500/5 text-sm font-medium text-[#0080ff] mb-4">
            关于本平台
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold mb-3">
            全球<span className="gradient-text">铝</span>物质流
          </h1>
          <p className="text-muted max-w-2xl mx-auto">
            一个用于追踪和分析全球铝物质流的综合可视化平台。采用前沿 Web 技术构建，提供沉浸式数据探索体验。
          </p>
        </div>

        {/* Features */}
        <div>
          <h2 className="text-lg font-bold mb-4">核心功能</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {features.map((f) => (
              <div key={f.title} className="glow-card p-5">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center mb-3"
                  style={{ background: `${f.color}15` }}
                >
                  <f.icon className="w-5 h-5" style={{ color: f.color }} />
                </div>
                <h3 className="text-lg font-bold mb-1.5">{f.title}</h3>
                <p className="text-sm text-muted leading-relaxed">{f.description}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Tech Stack */}
        <div>
          <h2 className="text-lg font-bold mb-4">技术栈</h2>
          <div className="glow-card p-5">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              {techStack.map((t) => (
                <div key={t.name}>
                  <div className="text-sm font-semibold">{t.name}</div>
                  <div className="text-xs text-muted">{t.role}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Data Sources */}
        <div className="pb-12">
          <h2 className="text-lg font-bold mb-4">数据与来源</h2>
          <div className="glow-card p-5">
            <p className="text-sm text-muted leading-relaxed mb-4">
              本平台当前使用模拟数据用于演示。数据集包含 20+ 个主要铝生产与消费国的
              产量、消费量和贸易流信息。
            </p>
            <div className="flex items-center gap-2 text-xs text-muted">
              <ExternalLink className="w-3.5 h-3.5" />
              数据结构设计兼容 USGS、IAI 和 UN Comtrade 等真实数据源。
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
