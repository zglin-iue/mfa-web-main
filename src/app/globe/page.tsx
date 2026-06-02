'use client';

import Globe3D from '@/components/globe/Earth3D';

export default function GlobePage() {
  return (
    <div className="relative h-screen w-full overflow-hidden">
      <Globe3D />
    </div>
  );
}
