import type { ChronoScene } from '@/lib/types'
import type { ParticleSimulationSource } from '../simulation/ParticleSimulationSource'

/**
 * Certify the reference CCD trajectory: collider translation/vertex coordinates
 * are continuous piecewise linear with every break aligned to a physics tick.
 * Endpoint/midpoint sampling alone cannot certify a high-frequency controller.
 * Nonlinear drivers must first be baked to aligned linear keys. Rotation and
 * scale may be static; animated ones require a future conservative angular
 * trajectory adapter. This check does not change existing scene/Game clocks.
 */
export function assertParticleKinematicProfile(scene: ChronoScene, source: ParticleSimulationSource, colliderIds: ReadonlySet<string>): void {
  const stepMs = 1000 / source.settings.stepHz
  const aligned = (time: number) => Math.abs(time / stepMs - Math.round(time / stepMs)) <= 1e-8
  for (const timeline of scene.timelines) {
    const tracks = timeline.tracks.filter(track => colliderIds.has(track.target.match(/^layers\.([^.]+)\./)?.[1] ?? ''))
    if (!tracks.length) continue
    if (scene.stateMachines?.some(machine => machine.states.some(state => state.timelineId === timeline.id))) throw new Error('Particle collider motion requires an authored timeline clock; bake state-machine motion first')
    if (!aligned(timeline.durationMs)) throw new Error('Particle collider timeline duration must align to fixed physics ticks')
    for (const track of tracks) {
      if (!/\.(transform|size|shape|shapeKind|shapeParams|path|spline|mesh2d|model3d)\./.test(track.target)) continue
      if (track.controller && track.controller.type !== 'keyframe' || track.modifiers?.some(modifier => modifier.enabled)
        || track.timeWarp || track.easeCurve || track.multiplierCurve || track.keyframes.some(key => !aligned(key.timeMs)
          || key.easing && key.easing.type !== 'linear') || track.keyframes.some(key => key.segmentModifiers?.length)) throw new Error(`Particle collider ${track.target}: bake nonlinear motion to physics-aligned linear keys`)
      const values = track.keyframes.map(key => JSON.stringify(key.value)), varying = values.some(value => value !== values[0])
      if (varying && !/\.(transform\.(x|y)|model3d\.position\.[xyz]|size\.(width|height)|path\.anchors\.[0-9]+\.(x|y)|spline\.points\.[^.]+\.(x|y)|mesh2d\.geometry\.positions\.[0-9]+)$/.test(track.target)) throw new Error(`Particle collider ${track.target}: nonlinear geometry channel requires an explicit compatible mesh clip`)
      if (varying && /\.(rotationDeg|rotation\.[xyz]|scale[XY]?|scale\.[xyz])$/.test(track.target)) throw new Error(`Particle collider ${track.target}: animated rotation/scale is outside the translating reference profile`)
      if (varying && timeline.loop && values[0] !== values[values.length - 1]) throw new Error('Particle collider looping motion must join continuously; bake a non-looping interval')
      if (track.outOfRange && Object.values(track.outOfRange).some(value => typeof value === 'string' && value !== 'constant')) throw new Error('Particle collider out-of-range motion requires an explicit aligned key bake')
    }
  }
  for (const layer of scene.layers) if (colliderIds.has(layer.id) && layer.model3d) {
    if (layer.model3d.content?.turntable.enabled || layer.model3d.animation || Object.values(layer.model3d.content?.parameters ?? {}).some(parameter => /^model3d\.(position|rotation|scale)/.test(parameter.target))) throw new Error(`Particle model proxy ${layer.id}: use static orientation and explicit outer translation keys`)
  }
}
