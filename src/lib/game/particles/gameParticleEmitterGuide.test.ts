import { expect, it } from 'vitest'
import { emptyScene, newParticleEmitterLayer } from '../../defaults'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import type { ChronoScene, Layer } from '../../types'
import { pathFromPoints } from '../../types/path'
import { gameParticleEmitterGuide } from './gameParticleEmitterGuide'

const base = { x: 0, y: 0, rotationDeg: 0, scaleX: 1, scaleY: 1, anchorX: 0, anchorY: 0 }

/** Build a composition with a predictable center and a retained source layer. */
function sceneWith(...layers: Layer[]): ChronoScene {
  const scene = emptyScene()
  return { ...scene, composition: { ...scene.composition, width: 200, height: 100, durationMs: 1000 }, layers }
}

/** Assert independently derived actor-local coordinates through an affine map. */
function expectPoint(point: Vec2, x: number, y: number) {
  expect(point.x).toBeCloseTo(x, 9)
  expect(point.y).toBeCloseTo(y, 9)
}

it('renders the exact transformed rectangle and direction from an anchored emitter and its rotated parent', () => {
  const parent: Layer = { id: 'parent', name: 'Parent', type: 'group', opacity: 1,
    transform: { ...base, x: 40, y: 10, rotationDeg: 90, scaleX: 2 } }
  const emitter = { ...newParticleEmitterLayer(), id: 'emitter', parentId: parent.id,
    transform: { ...base, x: 20, y: 5, scaleX: .5, anchorX: 4 } }
  const data = emitter.particleEmitter!
  data.emitter = { ...data.emitter, shape: 'rectangle', area: { width: 20, height: 10 } }
  data.animation.positionOffset = { x: { min: 0, max: 20 }, y: { min: -8, max: -4 } }
  const scene = sceneWith(parent, emitter)
  const original = JSON.stringify(scene)
  const guide = gameParticleEmitterGuide(scene, emitter.id)!
  expect(guide.closed).toBe(true)
  // Child anchor changes its local origin from x=20 to x=22 before the parent.
  // Parent maps (22,5) to (35,54), then the (100,50) canvas center is subtracted.
  expectPoint(guide.origin, -65, 4)
  const corners = [[-60, -6], [-60, 14], [-70, 14], [-70, -6]] as const
  expect(guide.vertices).toHaveLength(corners.length)
  guide.vertices.forEach((point, index) => {
    const [x, y] = corners[index]
    expectPoint(point, x, y)
  })
  expectPoint(guide.direction![0], -65, 4)
  expectPoint(guide.direction![1], -59, 14)
  expect(JSON.stringify(scene)).toBe(original)
})

it('samples line, circle and point geometry using the authored local emitter basis', () => {
  const emitter = { ...newParticleEmitterLayer(), id: 'emitter', transform: { ...base, x: 100, y: 50 } }
  const data = emitter.particleEmitter!
  const scene = sceneWith(emitter)
  data.emitter = { ...data.emitter, shape: 'line', area: { lineStart: { x: -5, y: 10 }, lineEnd: { x: 12, y: 13 } } }
  expect(gameParticleEmitterGuide(scene, emitter.id)).toMatchObject({ closed: false, vertices: [{ x: -5, y: 10 }, { x: 12, y: 13 }] })
  data.emitter = { ...data.emitter, shape: 'circle', area: { radius: 40 } }
  const circle = gameParticleEmitterGuide(scene, emitter.id)!
  expect(circle.closed).toBe(true)
  expect(circle.vertices).toHaveLength(32)
  expect(circle.vertices.every(point => Math.abs(Math.hypot(point.x, point.y) - 40) < 1e-8)).toBe(true)
  data.emitter = { ...data.emitter, shape: 'point' }
  data.animation.positionOffset = { x: { min: -1, max: 1 }, y: { min: -2, max: 2 } }
  expect(gameParticleEmitterGuide(scene, emitter.id)).toEqual({ origin: { x: 0, y: 0 }, vertices: [], closed: false })
})

it('projects source-layer corners and a path using the existing cross-layer emitter geometry', () => {
  const emitter = { ...newParticleEmitterLayer(), id: 'emitter', transform: { ...base, x: 45, y: 30, scaleX: 2 } }
  const source: Layer = { id: 'guide', name: 'Guide', opacity: 1, type: 'shape', shapeKind: 'rect',
    size: { width: 30, height: 16 }, transform: { ...base, x: 140, y: 20 } }
  const scene = sceneWith(emitter, source)
  const data = emitter.particleEmitter!
  data.emitter = { ...data.emitter, shape: 'sourceLayer', area: { sourceLayerId: source.id, emitFromEdge: true } }
  const rectangle = gameParticleEmitterGuide(scene, emitter.id)!
  expect(rectangle.closed).toBe(true)
  expect(rectangle.vertices).toEqual([{ x: 40, y: -30 }, { x: 70, y: -30 }, { x: 70, y: -14 }, { x: 40, y: -14 }])
  data.emitter = { ...data.emitter, shape: 'path', area: { pathLayerId: source.id } }
  source.type = 'path'
  source.path = pathFromPoints([[0, 0], [0, 25]], false)
  const path = gameParticleEmitterGuide(scene, emitter.id)!
  expect(path.closed).toBe(false)
  expect(path.vertices).toHaveLength(33)
  expectPoint(path.vertices[0], 40, -30)
  expectPoint(path.vertices[32], 40, -5)
  data.emitter.area = { pathLayerId: 'missing' }
  expect(gameParticleEmitterGuide(scene, emitter.id)?.vertices).toEqual([])
})

it('samples the authored transform on the composition loop and refuses a non-analytical layer', () => {
  const emitter = { ...newParticleEmitterLayer(), id: 'emitter', transform: { ...base, x: 100, y: 50 } }
  const scene = sceneWith(emitter)
  scene.timelines = [{ id: 'timeline', autoplay: true, loop: false, durationMs: 1000, tracks: [{
    target: 'layers.emitter.transform.x', keyframes: [
      { id: 'start', timeMs: 0, value: 100, easing: { type: 'linear' } },
      { id: 'end', timeMs: 1000, value: 140, easing: { type: 'linear' } },
    ],
  }] }]
  expectPoint(gameParticleEmitterGuide(scene, emitter.id, 250)!.origin, 10, 0)
  expectPoint(gameParticleEmitterGuide(scene, emitter.id, 1250)!.origin, 10, 0)
  expect(gameParticleEmitterGuide(scene, 'unknown')).toBeUndefined()
  emitter.particleEmitter!.mode = 'simulation'
  expect(gameParticleEmitterGuide(scene, emitter.id)).toBeUndefined()
})
