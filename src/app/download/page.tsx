'use client';

import { useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Globe,
  Calendar,
  HardDrive,
  Play,
  ExternalLink,
  Server,
  Database,
  ArrowRight,
  CheckCircle2,
  Settings,
  FileJson,
} from 'lucide-react';

const FLASK_APP_URL = 'http://localhost:8080';

const steps = [
  {
    icon: FileSpreadsheet,
    title: '准备 HS 编码',
    description: '上传包含需要下载的 HS 商品编码的 CSV 文件。系统支持铝和塑料两类贸易数据。',
    color: '#0080ff',
  },
  {
    icon: Globe,
    title: '选择国家',
    description: '可选择上传国家列表 CSV 以按特定报告国和伙伴国筛选数据。留空则下载所有可用国家数据。',
    color: '#8b00ff',
  },
  {
    icon: Calendar,
    title: '设置年份范围',
    description: '配置数据收集的时间范围。支持单年（2020、2021）和范围（2015-2024）。数据自 2005 年起可用。',
    color: '#22C55E',
  },
  {
    icon: HardDrive,
    title: '配置输出',
    description: '指定下载的 CSV 文件输出目录。系统会按年份和商品编码自动创建文件夹。',
    color: '#F59E0B',
  },
  {
    icon: Server,
    title: '并行下载',
    description: '下载器使用并行处理同时下载多年数据，具备自动重试和错误处理机制，确保数据采集的稳健性。',
    color: '#EC4899',
  },
  {
    icon: Database,
    title: '数据处理',
    description: '原始数据经过 Polars 引擎过滤、标准化和转换。仅保留具有有效国家代码的对齐贸易流（CIF/FOB）数据。',
    color: '#14B8A6',
  },
];

const features = [
  {
    label: '数据来源',
    value: 'UN Comtrade Bulk API',
    icon: Database,
    color: '#0080ff',
  },
  {
    label: '覆盖期间',
    value: '2005 — 2025',
    icon: Calendar,
    color: '#8b00ff',
  },
  {
    label: '商品类型',
    value: '铝 & 塑料',
    icon: FileJson,
    color: '#22C55E',
  },
  {
    label: '并行能力',
    value: '25 年 × 16 文件',
    icon: Settings,
    color: '#F59E0B',
  },
];

export default function DownloadPage() {
  const [launching, setLaunching] = useState(false);

  const handleLaunch = async () => {
    setLaunching(true);
    window.open(FLASK_APP_URL, '_blank');
    setTimeout(() => setLaunching(false), 2000);
  };

  return (
    <div className="min-h-screen">
      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-b from-blue-50/80 via-white to-white dark:from-[#0a1628] dark:via-[#0F172A] dark:to-[#0F172A]">
        <div className="absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_-20%,rgba(0,128,255,0.08),transparent),radial-gradient(40%_30%_at_80%_40%,rgba(139,0,255,0.06),transparent)] pointer-events-none" />
        <div className="relative max-w-5xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-blue-500/20 bg-blue-500/5 text-sm font-medium text-[#0080ff] mb-6">
            <Download className="w-3.5 h-3.5" />
            数据下载工具
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold text-gray-900 dark:text-white mb-4">
            UN Comtrade 数据<span className="gradient-text">下载器</span>
          </h1>
          <p className="text-base sm:text-lg text-gray-500 dark:text-gray-400 max-w-2xl mb-8 leading-relaxed">
            一个高性能并行化的联合国 Comtrade 数据库数据下载工具。可按商品编码、国家和年份筛选下载双边贸易数据，并自动处理和标准化。
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              onClick={handleLaunch}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-[#0080ff] to-[#8b00ff] text-white text-base font-semibold hover:opacity-90 transition-all cursor-pointer"
            >
              {launching ? (
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <Play className="w-4 h-4" />
              )}
              启动下载工具
            </button>
            <a
              href={FLASK_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl border border-[#0080ff]/30 text-[#0080ff] text-base font-semibold hover:bg-blue-500/5 transition-all"
            >
              <ExternalLink className="w-4 h-4" />
              打开 Web 界面
            </a>
          </div>
        </div>
      </section>

      {/* Stats */}
      <section className="px-4 sm:px-6 -mt-4 relative z-10 mb-8">
        <div className="max-w-5xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-4">
          {features.map((f) => (
            <div key={f.label} className="glow-card p-4 text-center">
              <div className="flex justify-center mb-2">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: `${f.color}15` }}>
                  <f.icon className="w-5 h-5" style={{ color: f.color }} />
                </div>
              </div>
              <div className="text-xs text-gray-500 dark:text-gray-400 font-medium mb-0.5">{f.label}</div>
              <div className="text-sm font-bold text-gray-900 dark:text-white">{f.value}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Pipeline Steps */}
      <section className="px-4 sm:px-6 pb-8">
        <div className="max-w-5xl mx-auto">
          <div className="flex items-center gap-3 mb-8">
            <div className="h-px flex-1 bg-gradient-to-r from-transparent via-blue-200 dark:via-blue-800 to-transparent" />
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">下载流程</h2>
            <div className="h-px flex-1 bg-gradient-to-r from-transparent via-blue-200 dark:via-blue-800 to-transparent" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {steps.map((step, idx) => (
              <div key={step.title} className="glow-card p-5 hover:border-[#0080ff]/30 transition-all">
                <div className="flex items-start gap-4">
                  <div className="flex flex-col items-center">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                      style={{ background: `${step.color}15` }}
                    >
                      <step.icon className="w-5 h-5" style={{ color: step.color }} />
                    </div>
                    {idx < steps.length - 1 && (
                      <div className="w-px h-full min-h-[2rem] bg-gradient-to-b from-blue-200/50 to-transparent dark:from-blue-800/30 hidden md:block" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span
                        className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded"
                        style={{ background: `${step.color}15`, color: step.color }}
                      >
                        第 {idx + 1} 步
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-1">{step.title}</h3>
                    <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">{step.description}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How to Use */}
      <section className="px-4 sm:px-6 pb-16">
        <div className="max-w-5xl mx-auto">
          <div className="glow-card p-6">
            <div className="flex items-center gap-3 mb-6">
              <CheckCircle2 className="w-5 h-5 text-[#22C55E]" />
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">快速开始</h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">前置要求</h3>
                <ul className="space-y-2">
                  {[
                    'Python 3.8+ 及所需依赖包已安装',
                    'UN Comtrade API 订阅密钥',
                    'HS 商品编码 CSV 文件',
                    '可选：国家筛选 CSV',
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2 text-sm text-gray-500 dark:text-gray-400">
                      <ArrowRight className="w-3.5 h-3.5 text-[#0080ff] mt-0.5 shrink-0" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-4">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white">运行 Web 应用</h3>
                <div className="bg-gray-50 dark:bg-white/5 rounded-xl p-4 font-mono text-xs text-gray-600 dark:text-gray-300">
                  <div className="text-gray-400 mb-2"># 进入下载器目录</div>
                  <div>cd 1-uncomtrade-downloader/web</div>
                  <div className="mt-1">python download_web.py</div>
                  <div className="text-gray-400 mt-2"># 然后点击上方"启动下载工具"</div>
                </div>
                <p className="text-xs text-gray-400 dark:text-gray-500">
                  Web 服务器启动于 <span className="font-mono">http://localhost:8080</span>。
                  上传 HS 编码文件，配置参数，开始下载。
                </p>
              </div>
            </div>
            <div className="mt-6 pt-6 border-t border-gray-100 dark:border-white/10">
              <div className="flex items-center gap-2 text-xs text-gray-400 dark:text-gray-500">
                <HardDrive className="w-3.5 h-3.5" />
                下载的数据按年份保存为组织有序的 CSV 文件，具备自动并行处理和全面的错误处理机制。
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
