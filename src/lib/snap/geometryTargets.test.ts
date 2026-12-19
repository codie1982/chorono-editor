import { expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../defaults'
import { geometryHits, pathFraction, type GeometryKind, type GeometrySource } from './geometryTargets'
import { prepareSceneSnapContext } from './prepareSceneSnapContext'
import { SnapEngine } from './SnapEngine'
import { DEFAULT_SNAP_PREFERENCES, snapProfile } from './SnapPreferences'
import { constructionTargets, snapPolar } from './constructionTargets'

const p = (x: number, y: number) => ({ x, y })
const segment = (id: string, x: number, y: number, u: number, v: number) => ({ id, segments: [[p(x, y), p(u, v)]] })
const query = (sources: GeometrySource[], kinds: GeometryKind[], pointer: ReturnType<typeof p>, origin?: ReturnType<typeof p>) =>
  geometryHits({ sources, kinds, origin }, pointer, .01)

it('distinguishes rotated vertices, center, AABB and pivot while excluding moving members', () => {
  const scene = emptyScene()
  const layer = newRectLayer()
  layer.style = { ...layer.style, cornerRadius: 0 }
  layer.transform = { ...layer.transform, x: 100, y: 150, rotationDeg: 45, anchorX: 0, anchorY: 0 }
  scene.layers = [layer, { ...layer, id: 'moving' }, { ...layer, id: 'moving2' }]
  const context = prepareSceneSnapContext(scene, 0, undefined, ['moving', 'moving2'], undefined, false, false, ['pivot', 'center', 'corner', 'anchor'])
  expect(context.geometry!.sources).toHaveLength(1)
  const [source] = context.geometry!.sources
  const hits = geometryHits(context.geometry!, source.pivot!, 1e6)
  expect(hits.filter(h => h.kind === 'corner')).toHaveLength(4)
  expect(hits.find(h => h.kind === 'center')!.distance).toBeGreaterThan(0)
  expect(hits.find(h => h.kind === 'pivot')!.distance).toBe(0)
  expect(hits.find(h => h.kind === 'anchor')!.distance).toBeCloseTo(0)
})

it('finds four circle quadrants, two tangents, normals and concentric center', () => {
  const sources = [{ id: 'ring', circle: { center: p(0, 0), radius: 10 } }]
  const hits = geometryHits({ sources, kinds: ['quadrant', 'tangent', 'normal', 'concentric'], origin: p(20, 0) }, p(0, 0), 20)
  expect(hits.filter(hit => hit.kind === 'quadrant')).toHaveLength(4)
  expect(hits.filter(hit => hit.kind === 'normal')).toHaveLength(2)
  expect(hits.filter(hit => hit.kind === 'tangent').map(hit => hit.point.x)).toEqual([expect.closeTo(5), expect.closeTo(5)])
  expect(hits[0].kind).toBe('concentric')
})

it('rejects coincident, parallel and degenerate crossings and distinguishes apparent from finite', () => {
  const a = segment('a', 0, 0, 10, 0), b = segment('b', 5, -1, 5, 1), c = segment('c', 15, -1, 15, 1)
  expect(query([a, a, segment('d', 2, 0, 2, 0)], ['intersection', 'apparent'], p(2, 0))).toEqual([])
  expect(query([b, c], ['intersection', 'apparent'], p(10, 0))).toEqual([])
  expect(query([a, b], ['intersection', 'apparent'], p(5, 0))[0].kind).toBe('intersection')
  expect(query([c, a], ['intersection', 'apparent'], p(15, 0))[0].kind).toBe('apparent')
  expect(query([a, b], ['bisector'], p(6, 1))).toHaveLength(1)
  expect(query([a], ['extension'], p(15, 0))).toHaveLength(1)
  expect(query([a], ['parallel'], p(8, 3), p(0, 3))).toHaveLength(1)
  expect(query([a], ['perpendicular'], p(3, 0), p(3, 5))).toHaveLength(1)
  expect(query([a], ['nearest', 'midpoint'], p(5, 0))).toHaveLength(2)
})

it('keeps arc percentage distinct from parametric midpoint and finds Bézier contacts', () => {
  const uneven = [[p(0, 0), p(0, 0), p(0, 0), p(100, 0)]]
  expect(pathFraction(uneven, .5)?.x).toBeCloseTo(50, 2)
  expect(query([{ id: 'curve', segments: uneven }], ['midpoint'], p(12.5, 0))).toHaveLength(1)
  const curve = { id: 'arch', segments: [[p(-10, 10), p(0, -10), p(10, 10)]] }
  expect(query([curve], ['normal'], p(0, 0), p(0, -20))).toHaveLength(1)
  expect(query([curve], ['tangent'], p(0, 0), p(20, 0))).toHaveLength(1)
  expect(query([curve], ['handle'], p(0, -10))).toHaveLength(1)
  expect(query([curve], ['anchor', 'endpoint'], p(-10, 10))).toHaveLength(2)
  expect(query([curve, segment('line', 0, -10, 0, 10)], ['intersection'], p(0, 0))).toHaveLength(1)
})

it('finds order-independent equal gaps, mirrored position, equal size and independent transforms', () => {
  const box = (x: number) => ({ id: String(x), x, y: 0, width: 20, height: 20 })
  const refs = [box(0), box(80)]
  const matches = constructionTargets(box(41), refs, p(30, 10), 2)
  expect(matches).toEqual(constructionTargets(box(41), [...refs].reverse(), p(30, 10), 2))
  for (const kind of ['gap', 'size', 'symmetry']) expect(matches.some(item => item.kind === kind)).toBe(true)
  expect(snapPolar(p(1, 2), p(100, 3), 10, 15)).toEqual(p(101, 2))
  expect(snapPolar(p(0, 0), p(98, 17), 10, 15, 10).y).toBeCloseTo(100 * Math.sin(Math.PI / 18))
  const engine = new SnapEngine({ ...DEFAULT_SNAP_PREFERENCES, grid: { sizePx: 10 },
    angle: { enabled: true, stepDeg: 15 }, scale: { enabled: true, stepPercent: 5 } })
  expect(engine.snapAngle(17)).toBe(15)
  expect(engine.snapScale(1.034)).toBeCloseTo(1.05)
  expect(engine.resolvePoint(p(5, 1), { canvasWidth: 200, canvasHeight: 200, otherLayers: [],
    geometry: { sources: [segment('edge', 0, 0, 10, 0)], kinds: ['midpoint'] } }).candidate?.label).toBe('Midpoint')
})

it.each(['Animation', 'Technical Drawing'] as const)('respects the master switch for equal-size resizing in %s', profile => {
  const settings = { ...snapProfile(profile, DEFAULT_SNAP_PREFERENCES), grid: { sizePx: 10 } }
  const engine = new SnapEngine(settings)
  const context = { canvasWidth: 400, canvasHeight: 400, origin: p(100, 100),
    otherLayers: [{ id: 'reference', x: 250, y: 250, width: 20, height: 30 }] }
  const cursor = p(121, 69)
  expect(engine.resolvePoint(cursor, context)).toMatchObject({ point: p(120, 70), snapped: true })
  engine.setSettings({ ...settings, enabled: false })
  expect(engine.resolvePoint(cursor, context)).toMatchObject({
    point: p(121, 69), delta: p(0, 0), snapped: false, guides: [],
  })
})
