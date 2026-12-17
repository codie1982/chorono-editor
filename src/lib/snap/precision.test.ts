import { expect, it } from 'vitest'
import { basicPrecision, DEFAULT_SNAP_PREFERENCES, readSnapPreferences, snapProfile, snapProfiles, writeSnapPreferences } from './SnapPreferences'
import { SnapEngine } from './SnapEngine'
import { emptyScene } from '../defaults'
import { prepareSceneSnapContext } from './prepareSceneSnapContext'
import type { CanvasSnapContext } from './CanvasSnapCollector'

const base = { ...DEFAULT_SNAP_PREFERENCES, grid: { sizePx: 10 } }
it.each(snapProfiles)('persists actual %s targets and validated priority', profile => {
  const settings = snapProfile(profile, DEFAULT_SNAP_PREFERENCES)
  let record = ''
  const storage = { setItem: (_key: string, value: string) => { record = value }, getItem: () => record }
  writeSnapPreferences(storage, 'canvas', settings)
  expect(readSnapPreferences(storage, 'canvas')).toEqual(settings)
  if (profile === 'Technical Drawing') expect(settings.precision?.geometry).toContain('perpendicular')
  if (profile === 'Pixel Art') expect(settings.targets.pixel).toBe(true)
  if (profile === 'Animation') expect(settings.angle.enabled).toBe(true)
})

it('respects locked, hidden, excluded and one-gesture constraints independently', () => {
  const scene = emptyScene()
  scene.editorGuides = { version: 1, guides: [], helpers: [
    { kind: 'circle', id: 'ring', points: [{ x: 100, y: 100 }, { x: 150, y: 100 }], locked: true },
    { kind: 'point', id: 'hidden', points: [{ x: 148, y: 99 }], hidden: true },
  ] }
  const ctx = prepareSceneSnapContext(scene, 0, undefined, [], undefined, false, false, ['quadrant'])
  const at = { x: 148, y: 99 }
  const engine = new SnapEngine({ ...base, single: 'quadrant', precision: { ...basicPrecision, locked: false } })
  expect(engine.resolvePoint(at, ctx).snapped).toBe(false)
  engine.setSettings({ ...base, single: 'quadrant' })
  expect(engine.resolvePoint(at, ctx).candidate?.label).toBe('Quadrant')
  expect(engine.resolvePoint(at, { ...ctx, excludedHelperIds: new Set(['ring']) }).snapped).toBe(false)
  expect(engine.resolvePoint({ x: 1, y: 5 }, ctx).snapped).toBe(false)
})

it('cycles nearby geometric candidates and can constrain them to a single layer', () => {
  const ctx: CanvasSnapContext = { canvasWidth: 500, canvasHeight: 500, otherLayers: [],
    geometry: { kinds: ['pivot'], sources: [{ id: 'a', pivot: { x: 101, y: 105 } }, { id: 'b', pivot: { x: 105, y: 105 } }] } }
  const pointer = { x: 100, y: 105 }
  const engine = new SnapEngine(base)
  expect(engine.resolvePoint(pointer, ctx).candidate?.sourceLayerId).toBe('a')
  engine.setSettings({ ...base, cycle: -1 })
  expect(engine.resolvePoint(pointer, ctx).candidate?.sourceLayerId).toBe('b')
  engine.setSettings({ ...base, scopeLayerId: 'b' })
  expect(engine.resolvePoint(pointer, ctx).candidate?.sourceLayerId).toBe('b')
  engine.setSettings({ ...base, single: 'tangent' })
  expect(engine.resolvePoint(pointer, ctx).snapped).toBe(false)
  engine.setSettings({ ...base, enabled: false })
  expect(engine.resolvePoint(pointer, ctx).snapped).toBe(false)
})

it('snaps translated centers, equal gaps and matching widths only when enabled', () => {
  const engine = new SnapEngine({ ...base, precision: { ...basicPrecision, spacing: true } })
  const box = (x: number) => ({ id: String(x), x, y: 55, width: 20, height: 20 })
  const ctx = { canvasWidth: 500, canvasHeight: 500, otherLayers: [box(50), box(130)] }
  expect(engine.snapRect(box(91), ctx).point.x).toBe(90)
  expect(engine.resolvePoint({ x: 221, y: 221 }, { ...ctx, origin: { x: 200, y: 200 } }).point).toEqual({ x: 220, y: 220 })
  expect(engine.snapRect(box(92), { ...ctx, geometry: { kinds: ['pivot'], sources: [{ id: 'pivot', pivot: { x: 98, y: 65 } }] } }).point.x).toBe(88)
})
