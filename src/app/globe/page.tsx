import type { Metadata } from 'next';
import GlobeDashboard from '@/components/globe/GlobeDashboard';

export const metadata: Metadata = {
  title: '3D 地球 | 全球铝贸易流',
  description: '科技感 3D 地球展示全球铝贸易流向、国家导航与贸易数据联动分析。',
};

export default function GlobePage() {
  return <GlobeDashboard />;
}
