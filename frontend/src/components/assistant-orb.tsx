import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { MeshDistortMaterial } from '@react-three/drei'
import { useReducedMotion } from 'motion/react'
import type { Group, Mesh } from 'three'
import type { VisualEffects } from '@/components/app-shell'

export type AssistantState = 'idle' | 'processing' | 'responding' | 'error'

const BloomLayer = lazy(() => import('./orb-bloom'))

const palettes: Record<AssistantState, { color: string; emissive: string; glow: number }> = {
  idle: { color: '#4d7cff', emissive: '#3325a8', glow: 0.65 },
  processing: { color: '#42d9f5', emissive: '#144bc4', glow: 1.05 },
  responding: { color: '#ae7bff', emissive: '#6623ba', glow: 0.85 },
  error: { color: '#ff6e93', emissive: '#901a54', glow: 0.55 },
}

const particlePoints = Array.from({ length: 20 }, (_, index) => {
  const angle = index * 2.39996
  const radius = 0.92 + (index % 4) * 0.08
  return [Math.cos(angle) * radius, Math.sin(angle * 1.3) * 0.52, Math.sin(angle) * radius] as [number, number, number]
})

function OrbMesh({ state, reduced }: { state: AssistantState; reduced: boolean }) {
  const group = useRef<Group>(null)
  const ring = useRef<Mesh>(null)
  const palette = palettes[state]
  const speed = state === 'processing' ? 0.8 : state === 'responding' ? 0.3 : 0.16

  useFrame((frame, delta) => {
    if (reduced) return
    if (group.current) {
      group.current.rotation.y += delta * speed
      group.current.rotation.x = Math.sin(frame.clock.elapsedTime * 0.28) * 0.08
      group.current.position.y = Math.sin(frame.clock.elapsedTime * (state === 'processing' ? 1.6 : 0.7)) * 0.06
      const pulseSpeed = state === 'error' ? 3.2 : state === 'processing' ? 2.2 : state === 'responding' ? 1.1 : 0.7
      const pulseAmount = state === 'error' ? 0.045 : state === 'processing' ? 0.035 : state === 'responding' ? 0.018 : 0.008
      group.current.scale.setScalar(1 + Math.sin(frame.clock.elapsedTime * pulseSpeed) * pulseAmount)
    }
    if (ring.current) ring.current.rotation.z -= delta * speed * 0.68
  })

  return (
    <group ref={group}>
      <mesh>
        <icosahedronGeometry args={[0.67, 3]} />
        <MeshDistortMaterial color={palette.color} emissive={palette.emissive} emissiveIntensity={palette.glow} roughness={0.2} metalness={0.56} clearcoat={1} clearcoatRoughness={0.16} distort={state === 'processing' && !reduced ? 0.2 : 0.1} speed={state === 'processing' && !reduced ? 1.8 : 0.6} />
      </mesh>
      <mesh ref={ring} rotation={[Math.PI * 0.35, Math.PI * 0.12, 0]}>
        <torusGeometry args={[0.94, 0.012, 8, 96]} />
        <meshBasicMaterial color={palette.color} transparent opacity={0.8} toneMapped={false} />
      </mesh>
      <mesh rotation={[Math.PI * 0.72, 0.3, Math.PI * 0.16]}>
        <torusGeometry args={[1.08, 0.006, 6, 96]} />
        <meshBasicMaterial color="#8edcff" transparent opacity={0.32} toneMapped={false} />
      </mesh>
      {particlePoints.map((position, index) => <mesh key={index} position={position} scale={index % 4 === 0 ? 0.024 : 0.013}>
        <sphereGeometry args={[1, 8, 8]} />
        <meshBasicMaterial color={index % 2 ? '#4dd6fa' : '#b997ff'} toneMapped={false} />
      </mesh>)}
      <pointLight color={palette.color} intensity={state === 'processing' ? 2.2 : 1.25} distance={3.8} />
    </group>
  )
}

function FallbackOrb({ state, animate }: { state: AssistantState; animate: boolean }) {
  return <div className={`orb-fallback ${animate ? `orb-fallback-${state}` : ''}`} aria-hidden="true"><span /><i /><b /></div>
}

export function AssistantOrb({ state, effects }: { state: AssistantState; effects: VisualEffects }) {
  const [visible, setVisible] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion() ?? false

  useEffect(() => {
    const element = root.current
    if (!element) return
    if (!('IntersectionObserver' in window)) { setVisible(true); return }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: '100px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const dpr = useMemo(() => effects === 'high' ? [1, 1.25] as [number, number] : [1, 1] as [number, number], [effects])
  return (
    <div ref={root} className="orb-stage" aria-hidden="true">
      {effects === 'off' || !visible ? <FallbackOrb state={state} animate={effects !== 'off' && !reduced} /> : <Canvas className="assistant-canvas" dpr={dpr} frameloop={reduced ? 'demand' : 'always'} camera={{ position: [0, 0, 3.2], fov: 36 }} gl={{ antialias: false, alpha: true, powerPreference: 'low-power' }} fallback={<FallbackOrb state={state} animate={!reduced} />}>
        <ambientLight intensity={0.62} />
        <directionalLight position={[2, 3, 4]} intensity={1.55} color="#d6e8ff" />
        <OrbMesh state={state} reduced={reduced} />
        {effects === 'high' && <Suspense fallback={null}><BloomLayer /></Suspense>}
      </Canvas>}
      <div className="orb-floor-glow" />
    </div>
  )
}
