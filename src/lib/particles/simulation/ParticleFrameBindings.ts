import type { ChronoScene, Layer } from '@/lib/types'
import type { ParticleMeasurementFrame } from '../inspection'
import type { ParticleSessionStatus } from './ParticleSimulationSession'

/** Borrowed synchronous draw/overlay contract; the document/output owner retains all runtime resources. */
export interface ParticleFrameBindings {
  request(scene: ChronoScene, layer: Layer, timeMs: number): ParticleMeasurementFrame | undefined
  frame(layerId: string): ParticleMeasurementFrame | undefined
  getStatus(layerId: string): ParticleSessionStatus
  select(layerId: string, particleId: string): void
}
