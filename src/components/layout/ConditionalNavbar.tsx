'use client';

import { usePathname } from 'next/navigation';
import Navbar from './Navbar';

export default function ConditionalNavbar() {
  const pathname = usePathname();
  // 首页已使用 SpeakUp Venture Hero 自带导航栏，隐藏全局导航避免重复
  if (pathname === '/') return null;
  return <Navbar />;
}
