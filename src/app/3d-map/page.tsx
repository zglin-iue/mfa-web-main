import type { Metadata } from 'next';
import GlobeMapApp from './GlobeMapApp';

export const metadata: Metadata = {
  title: '3D Map | 全球铝物质流',
  description: 'Three.js 地球与地图数据可视化大屏展示。',
};

export default function ThreeDMapPage() {
  return <GlobeMapApp />;
}
