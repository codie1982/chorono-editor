import { emptyScene, newParticleEmitterLayer, newTimeline } from '@/lib/defaults'
import { exportRasterImage } from '@/lib/export/raster/RasterExportEngine'
import type { ChronoScene, Keyframe, Layer, Track } from '@/lib/types'
import { ResourceBudget } from '@/lib/resources/budget'
import { ParticleSimulationSession } from '../simulation/ParticleSimulationSession'
import { createParticleSimulation } from '../simulation/createParticleSimulation'
import { withParticleSimulation } from '../simulation/ParticleGraphEditing'

export const particleTimelineId = 'particle-timing'
export const ratePath = 'layers.particle-rate.particleEmitter.simulation.asset.parameters.emit.rate'
export const accelerationPath = 'layers.particle-force.particleEmitter.simulation.asset.parameters.gravity.acceleration.0'
export const emissionRateLabel = 'Emission rate (particles/s)'

/** Two independent 10 Hz systems at composition origin 100 ms. The second
 * Timeline drives rate/acceleration with Hold keys and visual opacity with a
 * linear key. A single-particle burst isolates integration from birth timing. */
export function particleTimelineFixture(): ChronoScene {
  const scene = emptyScene(), hold = { type: 'hold' } as const
  const key = (id: string, timeMs: number, value: number, easing: Keyframe['easing'] = hold): Keyframe => ({ id, timeMs, value, easing })
  const emitter = (id: string, name: string, burst: boolean): Layer => {
    const base = createParticleSimulation(id), raw = newParticleEmitterLayer()
    const animation = { ...raw.particleEmitter!.animation,
      opacityOverLife: { stops: [{ t: 0, value: 1 }, { t: 1, value: 1 }] },
      scaleOverLife: { stops: [{ t: 0, value: 1 }, { t: 1, value: 1 }] } }
    return withParticleSimulation({ ...raw, id, name, startMs: 100,
      transform: { ...raw.transform, x: 0, y: 0, anchorX: 0, anchorY: 0 },
      particleEmitter: { ...raw.particleEmitter!, animation,
        particle: { ...raw.particleEmitter!.particle, shape: 'circle', size: { min: 12, max: 12 } },
      },
    }, {
      ...base, settings: { ...base.settings, durationSeconds: 1.2, stepHz: 10, maxParticles: 32 },
      asset: {
        ...base.asset,
        topology: { ...base.asset.topology, nodes: base.asset.topology.nodes.map(node =>
          burst && node.id === 'emit' ? { ...node, kind: 'source.emitBurst' } : node) },
        parameters: { ...base.asset.parameters,
          emit: burst ? { count: 1, timeSeconds: 0, position: [.5, 1] } : { rate: 10, position: [.25, .25] },
          initialize: { lifetimeSeconds: 2, velocity: [0, 0] },
          gravity: { acceleration: [burst ? 2 : 0, 0] },
        },
      },
    })
  }
  const layers = [emitter('particle-rate', 'Rate fixture', false), emitter('particle-force', 'Force fixture', true)]
  const tracks: Track[] = [
    { target: ratePath, keyframes: [key('rate-a', 100, 10), key('rate-b', 600, 20)] },
    { target: accelerationPath, keyframes: [key('force-a', 100, 2), key('force-b', 600, 4)] },
    { target: 'layers.particle-force.opacity', keyframes: [key('opacity-a', 600, .4, { type: 'linear' }), key('opacity-b', 1000, .8)] },
  ]
  return { ...scene, composition: { ...scene.composition, width: 320, height: 180, frameRate: 10, durationMs: 1400 }, layers,
    timelines: [{ ...newTimeline(), id: 'timeline-reference', durationMs: 1400, autoplay: false, tracks: [], layerIds: [] },
      { ...newTimeline(), id: particleTimelineId, durationMs: 1400, autoplay: false, tracks, layerIds: layers.map(layer => layer.id) }],
  }
}

function expect(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

/** Independent samples at the solver clock. Counts are from the interval
 * integral, and positions are the sum of semi-implicit Euler steps. */
export async function particleTimelineMeasurements(scene: ChronoScene) {
  const session = new ParticleSimulationSession(new ResourceBudget({ maxBytes: 128 * 1024 ** 2 }))
  try {
    const rate = scene.layers.find(layer => layer.id === 'particle-rate')!, force = scene.layers.find(layer => layer.id === 'particle-force')!
    const rateHalf = await session.prepareFrame(scene, rate, 600), rateEnd = await session.prepareFrame(scene, rate, 1100)
    const forceHalf = await session.prepareFrame(scene, force, 600), forceEnd = await session.prepareFrame(scene, force, 1100)
    const half = forceHalf.particles[0], end = forceEnd.particles[0]
    expect(rateHalf.particles.length === 5 && rateEnd.particles.length === 15,
      `Hold rate expected 5/15 births, observed ${rateHalf.particles.length}/${rateEnd.particles.length}`)
    const near = (actual: number, expected: number) => Math.abs(actual - expected) < 1e-9
    expect(half && end && near(half.position[0], .8) && near(half.velocity[0], 1)
      && near(end.position[0], 1.9) && near(end.velocity[0], 3), `Interval acceleration result ${JSON.stringify([half, end])}`)
    expect(rateEnd.tick === 10 && rateEnd.identity.originTimeMs === 100 && rateEnd.timeSeconds === 1,
      'The published frame lost its exact tick, emitter origin or local time')
    return { rateHalf: rateHalf.particles.length, rateEnd: rateEnd.particles.length,
      forceHalf: half.position[0], forceEnd: end.position[0], velocityEnd: end.velocity[0], frame: rateEnd,
      playback: session.getStatus(rate.id).playback === true }
  } finally { session.dispose() }
}

/** At 775 ms the solver holds tick 6, while the render opacity is .575. The
 * physical x is .94 m (94 px). The sample at pixel 98 lies inside its
 * circle and outside the expected position from an unkeyed force. */
export async function particleTimelineRasterAlpha(scene: ChronoScene) {
  const isolated = { ...scene, layers: scene.layers.filter(layer => layer.id === 'particle-force') }
  const { blob } = await exportRasterImage(isolated, new Map(), { format: 'png', background: 'transparent', timeMs: 775 })
  const bitmap = await createImageBitmap(blob)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width; canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    const alpha = ctx.getImageData(98, 100, 1, 1).data[3]
    expect(Math.abs(alpha - Math.round(.575 * 255)) <= 1, `Sub-tick PNG opacity expected 147, observed ${alpha}`)
    return alpha
  } finally { bitmap.close() }
}


/** Changes to the visual Timeline keep the accepted physics clip current.
 * Changing a graph rate key marks the clip stale while keeping its old samples readable. */
export async function checkParticleTimelineBakeDependencies(scene: ChronoScene) {
  const session = new ParticleSimulationSession(new ResourceBudget({ maxBytes: 128 * 1024 ** 2 }))
  const rate = scene.layers.find(layer => layer.id === 'particle-rate')!
  try {
    const stable = await session.prepareFrame(scene, rate, 1100)
    expect(session.getStatus(rate.id).stale === false, 'The freshly accepted clip was marked stale')
    const visual: ChronoScene = { ...scene, timelines: scene.timelines.map(timeline => timeline.id === particleTimelineId ? {
      ...timeline, tracks: [...timeline.tracks, { target: 'layers.particle-rate.opacity',
        keyframes: [{ id: 'art-only', timeMs: 600, value: .2, easing: { type: 'linear' } }],
      }],
    } : timeline) }
    const painted = await session.prepareFrame(visual, rate, 1100)
    expect(painted.snapshotId === stable.snapshotId && session.getStatus(rate.id).stale === false,
      'Changing a render-only opacity track invalidated physics')
    const changed: ChronoScene = { ...scene, timelines: scene.timelines.map(timeline => timeline.id === particleTimelineId ? {
      ...timeline, tracks: timeline.tracks.map(track => track.target === ratePath ? {
        ...track, keyframes: track.keyframes.map(key => key.id === 'rate-b' ? { ...key, value: 24 } : key),
      } : track),
    } : timeline) }
    const stored = await session.prepareFrame(changed, rate, 1100)
    expect(stored.snapshotId === stable.snapshotId && session.getStatus(rate.id).stale === true,
      'Changing a rate key did not mark the accepted physics clip stale, or it replaced the recorded frame')
  } finally { session.dispose() }
}
