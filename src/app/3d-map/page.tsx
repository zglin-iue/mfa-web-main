import type { Metadata } from 'next';
import GlobeMapApp from './GlobeMapApp';

export const metadata: Metadata = {
  title: '3D地球 | 全球原材料碳溯源',
  description: '地球与地图数据可视化演示。'
};

export default function ThreeDMapPage() {
  return <GlobeMapApp />;
}
