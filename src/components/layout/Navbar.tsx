'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Globe,
  Map,
  Download,
  Radio,
  Network,
} from 'lucide-react';

const navItems = [
  { href: '/', label: '总览', icon: Globe },
  { href: '/trade-map', label: '贸易地图', icon: Map, prefetch: false },
  { href: '/trade-network', label: '贸易网络', icon: Network, prefetch: false },
  { href: '/download', label: '数据清洗', icon: Download },
  { href: '/globe', label: '3D 地球', icon: Radio, prefetch: false },
];

export default function Navbar() {
  const pathname = usePathname();
  const showBanner = pathname !== '/globe' && pathname !== '/trade-network';

  return (
    <>
      {/* Banner */}
      {showBanner && <div className="relative w-full overflow-hidden bg-[#4a90d9]">
        <Image
          src="/iue-banner-bg.jpg"
          alt="中国科学院城市环境研究所"
          width={2560}
          height={269}
          className="h-auto w-full object-cover"
        />
        <div className="absolute inset-0 flex items-center justify-between px-8 md:px-16 lg:px-24">
          <div className="flex flex-col justify-center">
            <Image
              src="/iue-logo-lg.png"
              alt="中国科学院城市环境研究所"
              width={695}
              height={116}
              className="h-16 w-auto md:h-20 lg:h-24"
            />
          </div>
          <Image
            src="/gb2023-by01.png"
            alt="忠诚·尽责 Loyalty & Endeavor"
            width={296}
            height={101}
            className="h-14 w-auto md:h-16 lg:h-20"
          />
        </div>
      </div>}

      {/* Sticky Nav */}
      <nav className="sticky top-0 z-50 bg-white/90 dark:bg-[#0F172A]/90 backdrop-blur-md border-b border-blue-500/10 dark:border-blue-500/15">
        <div className="max-w-7xl mx-auto h-16 px-4 sm:px-6 flex items-center justify-between">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#0080ff] to-[#8b00ff] flex items-center justify-center">
              <span className="text-white font-bold text-sm">Al</span>
            </div>
            <span className="hidden sm:block font-bold text-base tracking-tight text-gray-900 dark:text-white">
              全球<span className="gradient-text">铝</span>物质流
            </span>
          </Link>

          {/* Nav Links */}
          <div className="hidden md:flex items-center gap-1">
            {navItems.map((item) => {
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={item.prefetch}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium transition-all duration-200 ${
                    isActive
                      ? 'bg-blue-500/15 text-[#0080ff]'
                      : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <item.icon className="w-4 h-4" />
                  {item.label}
                </Link>
              );
            })}
          </div>

          {/* Right actions */}
          <div className="flex items-center gap-2">
            {/* Mobile menu - simplified */}
            <div className="md:hidden flex items-center gap-1">
              {navItems.map((item) => {
                const isActive = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={item.prefetch}
                    className={`p-2 rounded-lg transition-all duration-200 ${
                      isActive ? 'bg-blue-500/15 text-[#0080ff]' : 'text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                    }`}
                  >
                    <item.icon className="w-4 h-4" />
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </nav>
    </>
  );
}
