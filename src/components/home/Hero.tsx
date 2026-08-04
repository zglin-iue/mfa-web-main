'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import Logo from './Logo';

type NavLink = {
  label: string;
  href: string;
  external?: boolean;
};

// 导航文字已改写为本项目的真实页面，样式与 SpeakUp Venture Hero 完全一致
const navLinks: NavLink[] = [
  { label: '总览', href: '/' },
  { label: '贸易地图', href: '/trade-map' },
  { label: '数据清洗', href: '/download' },
  { label: '3D地图', href: '/3d-map' },
];



function Wordmark() {
  return (
    <span className="flex text-lg md:text-xl tracking-tight text-[#2D2D2F]">
      <span className="font-bold">SPEAK</span>
      <span className="font-black">UP</span>
    </span>
  );
}

function NavAnchor({ link, className, onClick }: { link: NavLink; className: string; onClick?: () => void }) {
  if (link.external) {
    return (
      <a href={link.href} className={className} onClick={onClick}>
        {link.label}
      </a>
    );
  }
  return (
    <Link href={link.href} className={className} onClick={onClick}>
      {link.label}
    </Link>
  );
}

export default function Hero() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <section className="relative w-full h-screen min-h-[600px] overflow-hidden font-inter">
      {/* Background video — full cover, no overlay */}
      <video
        className="absolute inset-0 w-full h-full object-cover"
        autoPlay
        muted
        loop
        playsInline
        src="/video/hero.mp4"
      />

      {/* Navbar */}
      <nav className="relative z-20 flex items-center justify-between px-6 md:px-12 lg:px-16 pt-6 md:pt-8">
        {/* Left: logo + wordmark */}
        <div className="flex items-center gap-2">
          <Logo className="w-8 h-8 md:w-9 md:h-9" color="#2D2D2F" />
          <Wordmark />
        </div>

        {/* Center links — 绝对居中 */}
        <div className="hidden lg:flex items-center gap-8 xl:gap-10 absolute left-1/2 -translate-x-1/2">
          {navLinks.map((link) => (
            <NavAnchor
              key={link.href}
              link={link}
              className="text-sm font-medium text-[#2D2D2F] hover:text-[#0E7824] transition-colors"
            />
          ))}
        </div>

        {/* Right: 大模型智能体 CTA + mobile hamburger */}
        <div className="flex items-center gap-3">
          <Link
            href="/trade-map/assistant"
            className="hidden lg:inline-block rounded-full bg-[#2D2D2F] text-white text-sm font-medium px-7 py-3.5 shadow-sm hover:bg-black transition-colors"
          >
            大模型智能体
          </Link>
          <button
            type="button"
            className="lg:hidden"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
          >
            <Menu className="w-7 h-7 text-[#2D2D2F]" />
          </button>
        </div>
      </nav>

      {/* Hero content */}
      <div className="relative z-10 px-6 md:px-12 lg:px-16 mt-8 md:mt-16 lg:mt-24 max-w-7xl">
        <h1 className="font-recoleta text-[#0E7824] leading-[1.05] tracking-tight text-[56px] sm:text-7xl md:text-8xl lg:text-[128px]">
          Tracing the
          <br />
          transformation
        </h1>

        <p className="mt-6 md:mt-8 text-[#2D2D2F] font-inter text-base md:text-lg leading-[1.5] whitespace-nowrap">
          "Nothing is lost, nothing is created, everything is transformed."
        </p>
      </div>

      {/* Mobile full-screen overlay */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 bg-white flex flex-col">
          <div className="flex items-center justify-between px-6 md:px-12 pt-6 md:pt-8">
            <div className="flex items-center gap-2">
              <Logo className="w-8 h-8 md:w-9 md:h-9" color="#2D2D2F" />
              <Wordmark />
            </div>
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              aria-label="Close menu"
            >
              <X className="w-7 h-7 text-[#2D2D2F]" />
            </button>
          </div>

          <div className="flex flex-col gap-6 px-6 md:px-12 mt-16">
            {navLinks.map((link) => (
              <NavAnchor
                key={link.href}
                link={link}
                onClick={() => setMenuOpen(false)}
                className="text-2xl text-[#2D2D2F] font-medium hover:text-[#0E7824] transition-colors"
              />
            ))}
            <Link
              href="/trade-map/assistant"
              onClick={() => setMenuOpen(false)}
              className="text-2xl text-[#2D2D2F] font-medium hover:text-[#0E7824] transition-colors w-fit"
            >
              大模型智能体
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
