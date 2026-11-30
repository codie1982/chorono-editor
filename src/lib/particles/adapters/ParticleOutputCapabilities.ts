import type { ChronoScene } from '@/lib/types'

/** Explicit backend refusal: basic/native/vector/standalone outputs cannot silently evaluate a stateful SI graph as a legacy analytical preset. Use the prepared raster path or portable editor source. */
export function assertNoParticleSimulation(scene: Pick<ChronoScene, 'layers'>, backend: string): void {
  const layer = scene.layers.find(layer => layer.particleEmitter?.mode === 'simulation')
  if (layer) throw new Error(`${backend} does not support particle simulation/playback (${layer.id}); use prepared raster output or a portable Chorono project`)
}
