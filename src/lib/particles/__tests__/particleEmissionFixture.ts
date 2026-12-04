import { DEFAULT_TRANSFORM, emptyScene, newParticleEmitterLayer, newRectLayer, newTimeline } from '@/lib/defaults'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d/StructuredGridMesh2DGenerator'
import type { ChronoScene, Layer } from '@/lib/types'
import { createParticleSimulation } from '../simulation/createParticleSimulation'
import { withParticleSimulation } from '../simulation/ParticleGraphEditing'
import { defaultParticleParameters } from '../simulation/ParticleParameterSchema'

/**
 * Browser fixture with one zero-velocity birth and an independently measured
 * 80 px/s translation. The visible source remains 80 × 60 px. Emitter-local
 * origin and graph units are explicit so a 500 ms attached sample moves 0.4 m.
 */
export function particleEmissionFixture(): ChronoScene {
  const scene = emptyScene()
  const transform = { ...DEFAULT_TRANSFORM, x: 0, y: 0, anchorX: 0, anchorY: 0 }
  const base = createParticleSimulation('emission-acceptance')
  const { topology } = base.asset
  const raw = newParticleEmitterLayer()
  const emitter = withParticleSimulation({
    ...raw, id: 'emitter', name: 'Source acceptance particles', transform,
    particleEmitter: { ...raw.particleEmitter!, particle: {
      ...raw.particleEmitter!.particle,
      shape: 'circle', colorMode: 'single', size: { min: 12, max: 12 }, color: { r: 32, g: 180, b: 255, a: 255 },
    } },
  }, {
    ...base,
    settings: { ...base.settings, durationSeconds: 1, stepHz: 10, maxParticles: 8 },
    asset: {
      ...base.asset,
      topology: { ...topology, nodes: topology.nodes.map(node => node.id === 'emit'
        ? { id: node.id, kind: 'source.emitBurst' } : node) },
      parameters: {
        ...base.asset.parameters,
        emit: { ...defaultParticleParameters('source.emitBurst', 2), count: 1, timeSeconds: 0 },
        initialize: { velocity: [0, 0], lifetimeSeconds: 1, radiusMeters: .05 },
        gravity: { acceleration: [0, 0] },
      },
    },
  })
  const mesh: Layer = {
    ...newRectLayer(), id: 'moving-mesh', name: 'Moving mesh', type: 'mesh2d',
    size: { width: 80, height: 60 }, transform: { ...transform, x: 120, y: 80 },
    mesh2d: new StructuredGridMesh2DGenerator().generate({ width: 80, height: 60, columns: 2, rows: 2 }),
    style: { fill: { type: 'solid', color: '#334155' }, cornerRadius: 0 },
  }
  return {
    ...scene,
    composition: { ...scene.composition, width: 360, height: 240, durationMs: 1000 },
    editorGuides: { version: 1, guides: [], helpers: [{ id: 'point-fixture', kind: 'point', points: [{ x: 70, y: 35 }] }] },
    layers: [mesh, emitter],
    timelines: [{
      ...newTimeline(), id: 'fixture-timeline', durationMs: 1000, layerIds: [mesh.id], tracks: [{
        target: 'layers.moving-mesh.transform.x', keyframes: [
          { id: 'mesh-at-start', timeMs: 0, value: 120, easing: { type: 'linear' } },
          { id: 'mesh-at-end', timeMs: 1000, value: 200, easing: { type: 'linear' } },
        ],
      }],
    }],
  }
}
