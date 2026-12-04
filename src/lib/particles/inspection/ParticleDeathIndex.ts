import type { ParticleEvent, ParticleMeasurement, ParticleMeasurementFrame } from './ParticleMeasurement'

export interface ParticleDeathRecord {
  readonly tick: number
  readonly particle: ParticleMeasurement
  readonly event?: ParticleEvent
}

/** A dead particle has one terminal row in its generation. Retain the actual
 * row and optional reason from that tick, with no inferred position or cause. */
export function particleDeathInFrame(frame: ParticleMeasurementFrame, id: string): ParticleDeathRecord | undefined {
  const particle = frame.particles.find(sample => sample.particleId === id)
  if (!particle || particle.alive || particle.deathTimeSeconds == null) return
  return { tick: frame.tick, particle, event: frame.events.find(event => event.type === 'death' && event.particleId === id) }
}

/** Index the terminal tick inside already-owned encoded frames. The charge
 * includes a map slot, number and up to 20 UTF-16 digits per particle ID.
 * Consumers charge this index alongside encoded storage and own its lifetime. */
export class ParticleDeathIndex {
  private readonly terminal = new Map<string, number>()
  private cached?: ParticleDeathRecord

  /** Conservative byte allowance before adding the frame's new terminal IDs. */
  nextBytes(frame: ParticleMeasurementFrame): number {
    let bytes = 0
    for (const particle of frame.particles) if (!particle.alive && particle.deathTimeSeconds != null && !this.terminal.has(particle.particleId)) bytes += 128
    return bytes
  }

  /** Preserve the first observed death for each decimal ID, without copying frames. */
  append(frame: ParticleMeasurementFrame): void {
    for (const particle of frame.particles) if (!particle.alive && particle.deathTimeSeconds != null && !this.terminal.has(particle.particleId))
      this.terminal.set(particle.particleId, frame.tick)
  }

  /** Return terminal history only if the current tick has reached the actual recorded death. */
  read(id: string, tick: number, frameAt: (tick: number) => ParticleMeasurementFrame | undefined): ParticleDeathRecord | undefined {
    const terminalTick = this.terminal.get(id)
    if (terminalTick === undefined || terminalTick > tick) return
    if (this.cached?.particle.particleId === id && this.cached.tick === terminalTick) return this.cached
    const frame = frameAt(terminalTick)
    this.cached = frame && particleDeathInFrame(frame, id)
    return this.cached
  }

  clear(): void { this.terminal.clear(); this.cached = undefined }
}
