'use client';

import { useRef, useMemo } from 'react';
import { Canvas, useFrame, ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Sphere, Line } from '@react-three/drei';
import * as THREE from 'three';
import { countries, tradeRoutes, type TradeRoute } from '@/data/mock-data';

function Globe() {
  const meshRef = useRef<THREE.Mesh>(null);

  useFrame(() => {
    if (meshRef.current) {
      meshRef.current.rotation.y += 0.0005;
    }
  });

  return (
    <Sphere ref={meshRef} args={[2, 64, 64]}>
      <meshPhongMaterial
        color="#0080ff"
        emissive="#004d99"
        emissiveIntensity={0.3}
        wireframe={false}
        transparent
        opacity={0.92}
      />
    </Sphere>
  );
}

function CountryMarkers() {
  return (
    <group>
      {countries.map((c) => {
        const [x, y, z] = latLonToPosition(c.latitude, c.longitude, 2.05);
        return (
          <group key={c.id} position={[x, y, z]}>
            <mesh>
              <sphereGeometry args={[0.04, 8, 8]} />
              <meshBasicMaterial color="#0080ff" />
            </mesh>
            <pointLight color="#0080ff" intensity={0.8} distance={0.3} />
          </group>
        );
      })}
    </group>
  );
}

function TradeArcs() {
  const routes = useMemo(() => {
    return tradeRoutes.slice(0, 20).map((route) => {
      const from = countries.find((c) => c.id === route.from);
      const to = countries.find((c) => c.id === route.to);
      if (!from || !to) return null;

      const start = latLonToPosition(from.latitude, from.longitude, 2.05);
      const end = latLonToPosition(to.latitude, to.longitude, 2.05);
      const mid = new THREE.Vector3().addVectors(
        new THREE.Vector3(start[0], start[1], start[2]),
        new THREE.Vector3(end[0], end[1], end[2])
      ).multiplyScalar(0.5);
      const dist = new THREE.Vector3(start[0], start[1], start[2]).distanceTo(
        new THREE.Vector3(end[0], end[1], end[2])
      );
      const height = dist * 0.4;
      mid.normalize().multiplyScalar(2.05 + height);

      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(start[0], start[1], start[2]),
        mid,
        new THREE.Vector3(end[0], end[1], end[2])
      );
      const points = curve.getPoints(50);

      return { points, route, color: route.productType === 'bauxite' ? '#F59E0B' : route.productType === 'alumina' ? '#6366F1' : route.productType === 'primary' ? '#06B6D4' : '#10B981' };
    }).filter(Boolean) as { points: THREE.Vector3[]; route: TradeRoute; color: string }[];
  }, []);

  return (
    <group>
      {routes.map((arc, i) => (
        <Line
          key={i}
          points={arc.points}
          color={arc.color}
          lineWidth={Math.max(0.5, Math.min(arc.route.volume / 2000, 3))}
          transparent
          opacity={0.6}
        />
      ))}
    </group>
  );
}

function Stars() {
  const positions = useMemo(() => {
    const pos = [];
    for (let i = 0; i < 2000; i++) {
      pos.push(
        (Math.random() - 0.5) * 200,
        (Math.random() - 0.5) * 200,
        (Math.random() - 0.5) * 200
      );
    }
    return new Float32Array(pos);
  }, []);

  return (
    <points>
      <bufferGeometry>
        <bufferAttribute args={[positions, 3]} attach="attributes-position" count={positions.length / 3} array={positions} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial size={0.3} color="#0080ff" transparent opacity={0.4} />
    </points>
  );
}

function latLonToPosition(lat: number, lon: number, radius: number): [number, number, number] {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return [
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  ];
}

export default function EarthScene() {
  return (
    <div className="w-full h-full">
      <Canvas
        camera={{ position: [0, 0, 6], fov: 45 }}
        gl={{ antialias: true, alpha: true }}
      >
        <ambientLight intensity={0.3} />
        <directionalLight position={[5, 3, 5]} intensity={1} />
        <pointLight position={[-5, -3, -5]} intensity={0.5} color="#0080ff" />
        <Globe />
        <CountryMarkers />
        <TradeArcs />
        <Stars />
        <OrbitControls
          enablePan={false}
          minDistance={3.5}
          maxDistance={12}
          autoRotate={false}
          rotateSpeed={0.8}
        />
      </Canvas>
    </div>
  );
}
