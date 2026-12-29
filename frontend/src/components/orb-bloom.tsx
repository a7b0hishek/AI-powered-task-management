import { Bloom, EffectComposer } from '@react-three/postprocessing'

export default function OrbBloom() {
  return <EffectComposer multisampling={0}><Bloom intensity={0.7} luminanceThreshold={0.8} luminanceSmoothing={0.12} mipmapBlur /></EffectComposer>
}
