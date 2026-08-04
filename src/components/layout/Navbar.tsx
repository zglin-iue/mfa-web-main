'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Globe,
  Map,
  Download,
  Box,
  Bot,
} from 'lucide-react';

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  prefetch?: boolean;
  external?: boolean;
};

// 与首页导航栏保持一致：中间只放 4 个页面入口，AI 助手放到右侧 CTA
const navItems: NavItem[] = [
  { href: '/', label: '总览', icon: Globe },
  { href: '/trade-map', label: '贸易地图', icon: Map, prefetch: false },
  { href: '/download', label: '数据清洗', icon: Download, prefetch: false },
  { href: '/3d-map', label: '3D地图', icon: Box, prefetch: false },
];

const assistantItem: NavItem = {
  href: '/trade-map/assistant',
  label: '大模型智能体',
  icon: Bot,
  prefetch: false,
};

export default function Navbar() {
  const pathname = usePathname();
  return (
    <>
      {/* Sticky Nav */}
      <nav className="sticky top-0 z-50 bg-white/90 dark:bg-[#0F172A]/90 backdrop-blur-md border-b border-blue-500/10 dark:border-blue-500/15">
        <div className="max-w-7xl mx-auto h-[4.5rem] px-4 sm:px-6 flex items-center justify-between">
          {/* Logo */}
          <Link href="/" className="flex items-center shrink-0 z-10">
            <Image
              src="/iue-logo-lg.png"
              alt="中国科学院城市环境研究所"
              width={240}
              height={40}
              className="h-9 w-auto md:h-10"
              priority
            />
          </Link>

          {/* Nav Links - left aligned with larger gaps */}
          <div className="hidden md:flex items-center gap-8 lg:gap-12 ml-16 lg:ml-24">
            {navItems.map((item) => {
              const isActive = pathname === item.href;
              const linkClass = `flex items-center gap-2 px-5 py-2.5 rounded-lg text-base font-medium tracking-wide transition-all duration-200 ${
                isActive
                  ? 'text-[#0080ff]'
                  : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5'
              }`;
              const linkStyle = { fontFamily: '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif' };
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={item.prefetch}
                  className={linkClass}
                  style={linkStyle}
                >
                  <item.icon className="w-[18px] h-[18px]" />
                  {item.label}
                </Link>
              );
            })}
          </div>

          {/* Right actions */}
          <div className="flex items-center gap-2 md:gap-3">
            {/* 大模型智能体 文本按钮 */}
            <Link
              href="/trade-map/assistant"
              prefetch={false}
              className="hidden md:inline-flex items-center rounded-full bg-[#0080ff] text-white text-sm font-medium px-5 py-2.5 shadow-sm hover:bg-[#0066cc] transition-colors"
            >
              大模型智能体
            </Link>

            {/* Mobile menu - simplified */}
            <div className="md:hidden flex items-center gap-1">
              {navItems.map((item) => {
                const isActive = pathname === item.href;
                const mobileLinkClass = `p-2 rounded-lg transition-all duration-200 ${
                  isActive ? 'text-[#0080ff]' : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                }`;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={item.prefetch}
                    className={mobileLinkClass}
                  >
                    <item.icon className="w-5 h-5" />
                  </Link>
                );
              })}
              <Link
                href={assistantItem.href}
                prefetch={assistantItem.prefetch}
                className={`p-2 rounded-lg transition-all duration-200 ${
                  pathname === assistantItem.href
                    ? 'text-[#0080ff]'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                <assistantItem.icon className="w-5 h-5" />
              </Link>
            </div>
          </div>
        </div>
      </nav>
    </>
  );
}
