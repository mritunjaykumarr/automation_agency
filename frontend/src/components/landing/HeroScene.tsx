'use client';

import { useEffect, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Float, MeshDistortMaterial, Sparkles } from '@react-three/drei';
import type { Group } from 'three';

/**
 * Client-only 3D hero backdrop. Import it with next/dynamic({ ssr: false }).
 * Decorative only — the wrapper is aria-hidden and never intercepts clicks.
 *
 * Perf guards: capped DPR, frameloop toggled off when off-screen or on a
 * hidden tab, and a reduced sparkle count on small screens.
 */

/** Subtle mouse-parallax applied to the whole orb group. */
function Rig({ children }: { children: React.ReactNode }) {
  const ref = useRef<Group>(null);
  const target = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      target.current.x = (e.clientX / window.innerWidth - 0.5) * 2;
      target.current.y = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    g.rotation.y += (target.current.x * 0.35 - g.rotation.y) * 0.05;
    g.rotation.x += (-target.current.y * 0.25 - g.rotation.x) * 0.05;
    g.position.x += (1.8 + target.current.x * 0.3 - g.position.x) * 0.05;
    g.position.y += (0.15 - target.current.y * 0.2 - g.position.y) * 0.05;
  });

  return (
    <group ref={ref} position={[1.8, 0.15, 0]}>
      {children}
    </group>
  );
}

function Orb({ sparkleCount }: { sparkleCount: number }) {
  return (
    <>
      <ambientLight intensity={0.55} />
      <directionalLight position={[3, 4, 5]} intensity={1.2} />
      <pointLight position={[-4, -2, -3]} intensity={22} color="#9fbe80" />
      <pointLight position={[4, 3, 2]} intensity={16} color="#e8f1b5" />

      <Rig>
        <Float speed={1.4} rotationIntensity={0.7} floatIntensity={1.2}>
          {/* distorted core */}
          <mesh scale={1.35}>
            <icosahedronGeometry args={[1, 5]} />
            <MeshDistortMaterial
              color="#2f4038"
              roughness={0.25}
              metalness={0.35}
              distort={0.38}
              speed={1.6}
              emissive="#1a2620"
              emissiveIntensity={0.4}
            />
          </mesh>
          {/* inner wireframe shell */}
          <mesh scale={1.58}>
            <icosahedronGeometry args={[1, 1]} />
            <meshBasicMaterial color="#e8f1b5" wireframe transparent opacity={0.12} />
          </mesh>
        </Float>
        <Sparkles count={sparkleCount} scale={7} size={2.2} speed={0.4} opacity={0.5} color="#e8f1b5" />
      </Rig>
    </>
  );
}

export default function HeroScene() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [frameloop, setFrameloop] = useState<'always' | 'never'>('always');
  const [sparkleCount, setSparkleCount] = useState(45);

  useEffect(() => {
    setSparkleCount(window.innerWidth < 640 ? 18 : 45);

    const el = wrapRef.current;
    let onScreen = true;
    let tabVisible = !document.hidden;
    const apply = () => setFrameloop(onScreen && tabVisible ? 'always' : 'never');

    const io = el
      ? new IntersectionObserver(
          ([entry]) => {
            onScreen = entry.isIntersecting;
            apply();
          },
          { threshold: 0.01 },
        )
      : null;
    if (io && el) io.observe(el);

    const onVisibility = () => {
      tabVisible = !document.hidden;
      apply();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      io?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // The parallax/masking wrapper (.hero-canvas) is owned by the landing page so
  // it exists before this dynamically-imported chunk loads; here we just fill it.
  return (
    <div ref={wrapRef} className="absolute inset-0">
      <Canvas
        frameloop={frameloop}
        dpr={[1, 1.6]}
        gl={{ alpha: true, powerPreference: 'high-performance' }}
        camera={{ position: [0, 0, 6], fov: 45 }}
      >
        <Orb sparkleCount={sparkleCount} />
      </Canvas>
    </div>
  );
}
