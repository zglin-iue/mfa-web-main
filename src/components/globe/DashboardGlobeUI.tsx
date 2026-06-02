'use client';

import { motion } from "framer-motion";
import {
  Grid2X2, SlidersHorizontal, PieChart, CreditCard, Settings,
  Bell, Activity, Crown, Zap, ShoppingCart, Radio, RefreshCcw, TrendingUp,
} from "lucide-react";

const sidebarIcons = [Grid2X2, SlidersHorizontal, PieChart, CreditCard, Settings];

function StatCard({ title, value, children }: { title: string; value: string; children?: React.ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
      className="rounded-2xl bg-white/88 p-6 shadow-[0_18px_45px_rgba(44,50,85,0.10)] backdrop-blur-sm"
    >
      <div className="text-sm font-medium tracking-wide text-slate-500">{title}</div>
      <div className="mt-2 flex items-end gap-2">
        <div className="text-3xl font-semibold tracking-tight text-slate-950">{value}</div>
        <div className="pb-1 text-xs font-semibold text-emerald-500">▲ 10%</div>
      </div>
      <div className="mt-1 text-xs text-slate-400">较上年 $27,450</div>
      {children}
    </motion.div>
  );
}

function Marker({
  className = "", color = "bg-sky-400", icon: Icon = Zap, large = false,
}: {
  className?: string; color?: string; icon?: React.ComponentType<any>; large?: boolean;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.75 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.45, delay: 0.15 }}
      className={`absolute ${className}`}
    >
      <div className={`${large ? "h-28 w-28" : "h-20 w-20"} rounded-full bg-indigo-500/16 blur-sm`} />
      <div className="absolute left-1/2 top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white bg-indigo-500 shadow-[0_4px_16px_rgba(99,102,241,0.4)]" />
      <div className={`absolute left-1/2 -top-5 flex h-12 w-12 -translate-x-1/2 items-center justify-center rounded-xl ${color} text-white shadow-[0_15px_30px_rgba(60,70,120,0.22)]`}>
        <Icon size={20} strokeWidth={2.2} />
      </div>
    </motion.div>
  );
}

function MiniBars() {
  const rows = Array.from({ length: 9 });
  const cols = Array.from({ length: 8 });
  return (
    <div className="mt-5 space-y-1.5">
      {rows.map((_, r) => (
        <div key={r} className="grid grid-cols-8 gap-1.5">
          {cols.map((_, c) => {
            const hot = (r === 3 && c > 3) || (r === 6 && c > 4) || (r === 7 && c === 5);
            const strong = (c + r) % 5 === 0;
            return <div key={c} className={`h-2.5 rounded-sm ${hot ? "bg-pink-400/70" : strong ? "bg-indigo-500/60" : "bg-indigo-200/75"}`} />;
          })}
        </div>
      ))}
    </div>
  );
}

function ProgressRing({ value, label, sublabel }: { value: number; label: string; sublabel: string }) {
  const deg = value * 3.6;
  return (
    <div className="flex items-center gap-5">
      <div
        className="grid h-20 w-20 place-items-center rounded-full"
        style={{ background: `conic-gradient(rgb(99 102 241) ${deg}deg, rgb(229 231 235) ${deg}deg)` }}
      >
        <div className="grid h-16 w-16 place-items-center rounded-full bg-white text-lg font-semibold text-slate-900">{value}%</div>
      </div>
      <div>
        <div className="text-xl font-semibold text-slate-900">{label}</div>
        <div className="text-sm text-slate-500">{sublabel}</div>
      </div>
    </div>
  );
}

function RightPanel() {
  const rows: string[][] = [
    ["旅行", "740", "2,540", "▲"],
    ["演示", "600", "2,200", "▼"],
    ["商务", "532", "1,240", "▲"],
    ["金融", "510", "1,876", "▲"],
    ["旅行", "390", "986", "▼"],
    ["创业", "600", "1,320", "▼"],
    ["开发", "490", "1,045", "▲"],
    ["产品", "412", "1,043", "▲"],
  ];
  return (
    <aside className="relative m-6 w-[320px] shrink-0 rounded-[2rem] border border-white/35 bg-white/10 px-8 py-10 shadow-[0_20px_70px_rgba(64,70,120,0.07)] backdrop-blur-xl">
      <h2 className="text-xl font-bold tracking-wide text-slate-950">数据量</h2>
      <div className="mt-8 text-base font-medium text-slate-700">销售趋势</div>
      <div className="mt-7 text-5xl font-semibold tracking-tight text-slate-950">
        64,3<span className="ml-1 text-2xl">%</span>
      </div>
      <div className="mt-2 text-xs text-slate-400">较上年 32.1%</div>
      <div className="relative mt-8 h-20 overflow-hidden rounded-2xl border border-white/30 bg-white/8 p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] backdrop-blur-md">
        <svg viewBox="0 0 260 90" className="h-full w-full">
          <path d="M0,68 C24,64 25,18 58,25 C80,30 84,13 110,10 C137,7 142,38 170,39 C197,40 205,55 260,58" fill="none" stroke="rgb(124 58 237)" strokeWidth="3" strokeLinecap="round" />
          <path d="M0,69 C31,72 29,36 57,30 C76,26 88,35 110,36 C138,38 145,45 173,43 C202,41 215,54 260,57" fill="none" stroke="rgb(251 146 60)" strokeWidth="3" strokeLinecap="round" />
        </svg>
      </div>
      <div className="mt-8 space-y-4">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[1fr_52px_64px_18px] items-center text-sm">
            <div className="font-medium text-slate-700">{r[0]}</div>
            <div className="text-slate-400">{r[1]}</div>
            <div className="font-semibold text-slate-700">{r[2]}</div>
            <div className={r[3] === "▲" ? "text-emerald-500" : "text-red-500"}>{r[3]}</div>
          </div>
        ))}
      </div>
      <div className="mt-28 space-y-10">
        <ProgressRing value={27} label="92,980" sublabel="活跃用户" />
        <div style={{ '--ring-color': 'rgb(34 197 94)' } as React.CSSProperties}>
          <ProgressRing value={67} label="22,652" sublabel="新用户" />
        </div>
      </div>
    </aside>
  );
}

export default function DashboardGlobeUI() {
  return (
    <div className="min-h-screen overflow-hidden bg-[#f8f8fd] text-slate-950">
      <div className="mx-auto flex min-h-screen max-w-[1600px] rounded-[2rem] bg-gradient-to-br from-white via-[#fbfbff] to-[#f1f1fa] shadow-2xl">
        {/* Left Sidebar */}
        <aside className="relative flex w-24 shrink-0 flex-col items-center border-r border-slate-100 bg-white/70 py-8">
          <div className="h-12 w-12 rounded-full bg-gradient-to-br from-fuchsia-400 via-purple-500 to-indigo-500 shadow-lg" />
          <div className="mt-48 flex flex-1 flex-col gap-8 text-slate-400">
            {sidebarIcons.map((Icon, i) => (
              <div key={i} className="relative grid h-9 w-9 place-items-center">
                {i === 2 && <span className="absolute -left-8 h-9 w-1.5 rounded-r-full bg-indigo-500" />}
                <Icon size={22} className={i === 2 ? "text-indigo-500" : ""} />
              </div>
            ))}
          </div>
          <div className="mb-6 grid h-11 w-11 place-items-center rounded-full bg-indigo-100 text-xl">👨🏽‍💻</div>
          <Bell size={22} className="text-slate-400" />
        </aside>

        {/* Main Content */}
        <main className="relative flex-1 overflow-visible px-14 py-12">
          {/* Left stats */}
          <section className="relative z-20 w-[420px]">
            <h1 className="text-3xl font-semibold tracking-tight text-slate-950">综合统计</h1>
            <div className="mt-8 flex items-center gap-5">
              <div className="text-lg font-semibold">所有用户</div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">详情</div>
              <div className="text-slate-400">›</div>
            </div>
            <div className="mt-2 text-7xl font-light tracking-[0.03em] text-slate-950">7,541,390</div>

            <div className="mt-28 space-y-7">
              <div className="flex items-center gap-7">
                <div className="grid h-16 w-16 place-items-center rounded-2xl bg-indigo-500 text-white shadow-lg">
                  <Activity />
                </div>
                <div>
                  <div className="text-lg font-medium text-slate-700">动态</div>
                  <div className="mt-1 text-lg font-bold">540,549</div>
                </div>
              </div>
              <div className="flex items-center gap-7">
                <div className="grid h-16 w-16 place-items-center rounded-2xl bg-sky-400 text-white shadow-lg">
                  <Crown />
                </div>
                <div>
                  <div className="text-lg font-medium text-slate-700">销售</div>
                  <div className="mt-1 text-lg font-bold">1,205,677</div>
                </div>
              </div>
            </div>
          </section>

          {/* Globe circle */}
          <div className="absolute left-[340px] top-0 z-0 h-[1040px] w-[1040px] rounded-full bg-[radial-gradient(circle_at_55%_42%,rgba(255,255,255,0.35),rgba(224,225,239,0.92)_47%,rgba(255,255,255,0.0)_68%)]" />
          <div
            className="absolute left-[390px] top-[38px] z-10 h-[850px] w-[850px] overflow-hidden rounded-full opacity-[0.88] shadow-[inset_-80px_-70px_120px_rgba(32,36,70,0.20),inset_60px_50px_90px_rgba(255,255,255,0.7)]"
          >
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_42%_28%,rgba(255,255,255,0.8),rgba(238,239,247,0.45)_34%,rgba(159,164,186,0.22)_65%,rgba(118,124,153,0.25))]" />
            <div
              className="absolute inset-0 opacity-[0.55]"
              style={{
                backgroundImage: "url('https://upload.wikimedia.org/wikipedia/commons/8/80/World_map_-_low_resolution.svg')",
                backgroundPosition: "center",
                backgroundSize: "130%",
                filter: "grayscale(1) contrast(0.7) blur(0.2px)",
              }}
            />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_44%,rgba(255,255,255,0.48)_67%,rgba(255,255,255,0.82)_100%)]" />

            {/* Map markers */}
            <Marker className="left-[160px] top-[360px]" color="bg-violet-500" icon={Radio} />
            <Marker className="left-[360px] top-[210px]" color="bg-green-500" icon={RefreshCcw} />
            <Marker className="left-[500px] top-[320px]" color="bg-sky-400" icon={Zap} large />
            <Marker className="left-[705px] top-[290px]" color="bg-rose-400" icon={RefreshCcw} />
            <Marker className="left-[475px] top-[610px]" color="bg-orange-400" icon={ShoppingCart} />
            <Marker className="left-[690px] top-[555px]" color="bg-sky-400" icon={RefreshCcw} />
          </div>

          {/* Bottom cards */}
          <div className="absolute bottom-12 left-14 z-30 grid grid-cols-[300px_300px] gap-7">
            <div className="space-y-6">
              <StatCard title="月销售额" value="$34,000" />
              <StatCard title="总收入" value="$12,875">
                <div className="mt-5 space-y-3 text-xs text-slate-500">
                  {["一月", "二月", "三月"].map((m, i) => (
                    <div key={m}>
                      <div className="mb-1 flex justify-between"><span>{m}</span><span>{i === 0 ? 412 : 413}</span></div>
                      <div className="h-1.5 rounded-full bg-slate-200">
                        <div className={`h-1.5 rounded-full ${i === 0 ? "w-[70%] bg-indigo-500" : i === 1 ? "w-[70%] bg-pink-400" : "w-[70%] bg-orange-400"}`} />
                      </div>
                    </div>
                  ))}
                </div>
              </StatCard>
            </div>
            <StatCard title="总活跃度" value="3,412,75">
              <MiniBars />
            </StatCard>
          </div>
        </main>

        <RightPanel />
      </div>
    </div>
  );
}
