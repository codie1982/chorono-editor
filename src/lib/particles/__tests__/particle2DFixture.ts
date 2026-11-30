import { emptyScene, newParticleEmitterLayer, newRectLayer } from '@/lib/defaults'
import { createParticleSimulation } from '../simulation/createParticleSimulation'
import { defaultParticleParameters } from '../simulation/ParticleParameterSchema'
import { withParticleSimulation } from '../simulation/ParticleGraphEditing'
import type { ParticleSimulationSource } from '../simulation/ParticleSimulationSource'

/** Real 2D scene. Wall x=1m, v=2m/s, radius=.1m: TOI=.45s and e=.5 gives v'=-1m/s; skin=.001m, x(.5)=.849m. ID 501 is outside the first UI page. */
export function particle2DFixture(count = 501) {
  const base = createParticleSimulation('two-fixture'), topology = base.asset.topology
  const source: ParticleSimulationSource = { ...base, settings: { ...base.settings, stepHz: 10, durationSeconds: 1, maxParticles: 1024, maxEventsPerTick: 8192 },
    asset: { ...base.asset, topology: { ...topology, nodes: [...topology.nodes.map(node => node.id === 'emit' ? { ...node, kind: 'source.emitBurst' } : node), { id: 'query', kind: 'solve.queryCollision' }, { id: 'resolve', kind: 'solve.resolveCollision' }],
      links: [...topology.links.filter(link => link.to.node !== 'lifetime'),
        { from: { node: 'integrate', port: 'particles' }, to: { node: 'query', port: 'particles' } },
        { from: { node: 'integrate', port: 'particles' }, to: { node: 'resolve', port: 'particles' } },
        { from: { node: 'query', port: 'events' }, to: { node: 'resolve', port: 'events' } },
        { from: { node: 'resolve', port: 'particles' }, to: { node: 'lifetime', port: 'particles' } }] },
      parameters: { ...base.asset.parameters, emit: { ...defaultParticleParameters('source.emitBurst', 2), count, position: [0, 1] },
        initialize: { velocity: [2, 0], lifetimeSeconds: 1, radiusMeters: .1 }, gravity: { acceleration: [0, 0] }, query: {}, resolve: { restitution: .5 } } },
    colliders: [{ id: 'wall', objectId: 'wall', profile: 'solid2d', enabled: true, thicknessMeters: 0 }] }
  const raw = newParticleEmitterLayer()
  const emitter = withParticleSimulation({ ...raw, id: 'emitter', name: '2D exact ID 501', transform: { ...raw.transform, x: 0, y: 0, anchorX: 0, anchorY: 0 } }, source)
  emitter.particleEmitter = { ...emitter.particleEmitter!, particle: { ...emitter.particleEmitter!.particle, shape: 'circle', size: { min: 8, max: 8 }, colorMode: 'single', color: { r: 56, g: 189, b: 248, a: 255 } }, animation: { ...emitter.particleEmitter!.animation, scaleOverLife: { stops: [{ t: 0, value: 1 }, { t: 1, value: 1 }] }, opacityOverLife: { stops: [{ t: 0, value: 1 }, { t: 1, value: 1 }] } }, rendering: { ...emitter.particleEmitter!.rendering, blendMode: 'normal' } }
  const wall = { ...newRectLayer(), id: 'wall', name: 'Actual solid wall', size: { width: 10, height: 220 }, style: { fill: { type: 'solid' as const, color: '#334155' }, cornerRadius: 0 },
    transform: { ...raw.transform, x: 100, y: 0, anchorX: 0, anchorY: 0 } }
  const scene = emptyScene()
  return { ...scene, composition: { ...scene.composition, width: 480, height: 280, durationMs: 1000 }, layers: [wall, emitter] }
}
