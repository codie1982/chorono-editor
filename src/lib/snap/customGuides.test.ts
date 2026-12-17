import { describe, expect, it } from 'vitest'
import { SnapEngine, type SnapEngineSettings } from './SnapEngine'
import { emptyScene } from '@/lib/defaults'
import { prepareSceneSnapContext } from './prepareSceneSnapContext'

const settings: SnapEngineSettings = { enabled: true, radiusPx: 6, targets: { grid: false, objects: false, points: false, guides: true, pixel: false, vertex: false, segment: false },
  grid: { sizePx: 20 }, angle: { enabled: false, stepDeg: 15 }, scale: { enabled: false, stepPercent: 5 } }

describe('custom guide snap policy', () => {
  it('resolves exact ties by persistent ID, then excludes moving helper curves and anchors', () => {
    const engine = new SnapEngine(settings), scene = emptyScene()
    const helpers = ['b', 'a'].map(id => ({ id, kind: 'guideLine' as const, points: [{ x: 10, y: 10 }, { x: 80, y: 10 }] }))
    for (const order of [helpers, helpers.slice().reverse()]) {
      scene.editorGuides = { version: 1, helpers: order, guides: order.map(row => ({ id: 'ref-' + row.id, axis: 'v', position: 200 })) }
      const ctx = prepareSceneSnapContext(scene, 0)
      expect(engine.resolvePoint({ x: 10, y: 12 }, ctx).candidate).toMatchObject({
        sourceHelperId: 'a', partId: 'point-0', distancePx: 2,
      })
      expect(engine.resolvePoint({ x: 40, y: 12 }, ctx).candidate).toMatchObject({ sourceHelperId: 'a', partId: 'curve' })
      expect(engine.resolvePoint({ x: 40, y: 12 }, { ...ctx, excludedHelperIds: new Set(['a']) }).candidate?.sourceHelperId).toBe('b')
      expect(engine.resolvePoint({ x: 10, y: 12 }, { ...ctx, excludedHelperIds: new Set(['a', 'b']) }).snapped).toBe(false)
      expect(engine.resolvePoint({ x: 200, y: 170 }, ctx).guides[0].sourceId).toBe('ref-a')
    }
  })
  it('snaps guide-only moving bounds while object/canvas targets are disabled', () => {
    const engine = new SnapEngine(settings), context = { canvasWidth: 1000, canvasHeight: 1000, otherLayers: [],
      customGuides: [{ id: 'a', axis: 'v' as const, position: 300, locked: true }, { id: 'b', axis: 'h' as const, position: 220 }] }
    const snap = engine.snapRect({ x: 222, y: 223, width: 80, height: 50 }, context)
    expect(snap.point).toEqual({ x: 220, y: 220 }); expect(snap.guides.every(guide => guide.source === 'custom-guide')).toBe(true)
    expect(engine.snapRect({ x: 449, y: 100, width: 100, height: 100 }, { ...context, customGuides: [] }).point.x).toBe(449)
  })
  it('excludes hidden lines and honors the guide target toggle independently of object settings', () => {
    const context = { canvasWidth: 1000, canvasHeight: 1000, otherLayers: [], customGuides: [{ id: 'a', axis: 'v' as const, position: 300, hidden: true }] }
    expect(new SnapEngine(settings).snapRect({ x: 222, y: 100, width: 80, height: 50 }, context).point.x).toBe(222)
    const engine = new SnapEngine({ ...settings, targets: { ...settings.targets, guides: false } })
    expect(engine.snapRect({ x: 222, y: 100, width: 80, height: 50 }, { ...context, customGuides: [{ ...context.customGuides[0], hidden: false }] }).point.x).toBe(222)
  })
  it('uses finite guide and circle projections with a screen-pixel cutoff at any zoom', () => {
    const scene = emptyScene()
    scene.editorGuides = { version: 1, guides: [], helpers: [
      { id: 'diagonal', kind: 'guideLine', points: [{ x: 0, y: 0 }, { x: 40, y: 40 }], locked: true },
      { id: 'ring', kind: 'circle', points: [{ x: 200, y: 200 }, { x: 250, y: 200 }] },
      { id: 'hidden-line', kind: 'guideLine', points: [{ x: 40, y: 102 }, { x: 80, y: 102 }], hidden: true },
    ] }
    const ctx = prepareSceneSnapContext(scene, 0)
    const engine = new SnapEngine(settings)
    expect(engine.resolvePoint({ x: 23, y: 21 }, { ...ctx, zoom: 2 }).point).toEqual({ x: 22, y: 22 })
    expect(engine.resolvePoint({ x: 50, y: 50 }, ctx).point).toEqual({ x: 50, y: 50 })
    expect(engine.resolvePoint({ x: 200, y: 248 }, { ...ctx, zoom: 2 }).point).toEqual({ x: 200, y: 250 })
    expect(engine.resolvePoint({ x: 200, y: 246 }, { ...ctx, zoom: 2 }).point).toEqual({ x: 200, y: 246 })
    expect(engine.resolvePoint({ x: 60, y: 100 }, ctx).point).toEqual({ x: 60, y: 100 })
  })
})
