import { describe, expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import type { ViewportHelper } from '../../geometry/guides/ViewportMeasurement'
import { prepareSceneSnapContext } from '../../snap/prepareSceneSnapContext'
import { SnapEngine } from '../../snap/SnapEngine'
import { DEFAULT_SNAP_PREFERENCES } from '../../snap/SnapPreferences'
import { makeEditViewportHelperCmd, measureViewport } from './measurementCommands'

/** Fresh editable v1 scene with all 13 original helper types in composition pixels.
 * Includes separate locked, hidden and saved-contact targets, without layer assets. */
function mixedScene() {
  const scene = emptyScene()
  const helpers: ViewportHelper[] = [
    { id: 'anchor', kind: 'point', points: [{ x: 420, y: 460 }], locked: true },
    { id: 'square', kind: 'box', points: [{ x: 10, y: 10 }, { x: 110, y: 110 }] },
    { id: 'round', kind: 'circle', points: [{ x: 250, y: 100 }, { x: 300, y: 100 }] },
    { id: 'span', kind: 'distance', points: [{ x: 100, y: 200 }, { x: 700, y: 200 }] },
    { id: 'ray', kind: 'radius', points: [{ x: 100, y: 235 }, { x: 160, y: 235 }] },
    { id: 'across', kind: 'diameter', points: [{ x: 200, y: 230 }, { x: 225, y: 230 }] },
    { id: 'corner', kind: 'angle', points: [{ x: 25, y: 190 }, { x: 25, y: 150 }, { x: 90, y: 150 }] },
    { id: 'reference', kind: 'guideLine', points: [{ x: 500, y: 300 }, { x: 650, y: 300 }] },
    { id: 'contact', kind: 'tangent', points: [{ x: 350, y: 390 }, { x: 245, y: 390 }] },
    { id: 'floor', kind: 'ground', points: [{ x: 30, y: 600 }, { x: 800, y: 660 }], hidden: true },
    { id: 'wall', kind: 'collider', points: [{ x: 30, y: 300 }, { x: 50, y: 585 }] },
    { id: 'pull', kind: 'gravity', points: [{ x: 120, y: 300 }, { x: 120, y: 340 }], physics: { magnitude: 9.81 } },
    { id: 'gust', kind: 'wind', points: [{ x: 120, y: 520 }, { x: 260, y: 520 }], physics: { magnitude: 4, radiusPx: 200 } },
  ]
  scene.editorGuides = { version: 1, guides: [], helpers, calibration: { unit: 'cm', pixelsPerInch: 254 } }
  return parseSceneJson(JSON.stringify(scene), true)
}

describe('mixed viewport helpers from v1 projects', () => {
  it('updates name and display options in place, preserving legacy references across save and undo', () => {
    const scene = mixedScene()
    const cmd = makeEditViewportHelperCmd(scene, { kind: 'update', id: 'across',
      patch: { name: 'Shared name', circleLabels: { diameter: true, center: false, area: true } } })
    const edited = cmd.execute(scene)
    const loaded = parseSceneJson(JSON.stringify(edited), true)
    expect(loaded.editorGuides?.helpers).toHaveLength(13)
    expect(loaded.editorGuides?.helpers?.find(row => row.id === 'across')).toMatchObject({
      id: 'across', kind: 'diameter', name: 'Shared name', circleLabels: { diameter: true, center: false, area: true },
      points: [{ x: 200, y: 230 }, { x: 225, y: 230 }],
    })
    expect(loaded.timelines).toEqual(scene.timelines)
    expect(loaded.layers).toHaveLength(0)
    expect(cmd.undo(edited)).toEqual(scene)
    expect(() => makeEditViewportHelperCmd(scene, { kind: 'update', id: 'ray', patch: { name: ' ' } })).toThrow()
    expect(() => makeEditViewportHelperCmd(scene, { kind: 'update', id: 'square', patch: { linePurpose: 'guide' } })).toThrow()
    expect(() => makeEditViewportHelperCmd(scene, { kind: 'update', id: 'square', patch: { circleLabels: { area: true } } })).toThrow()
  })

  it('changes a finite guide to an infinite line or a measurement without duplicating geometry', () => {
    const scene = mixedScene()
    const engine = new SnapEngine({ ...DEFAULT_SNAP_PREFERENCES, grid: { sizePx: 20 } })
    for (const linePurpose of ['guide', 'construction', 'measurement'] as const) {
      const changed = makeEditViewportHelperCmd(scene, { kind: 'update', id: 'reference', patch: { linePurpose } }).execute(scene)
      expect(changed.editorGuides?.helpers).toHaveLength(13)
      const context = prepareSceneSnapContext(changed, 0)
      expect(engine.resolvePoint({ x: 560, y: 304 }, context).snapped).toBe(linePurpose !== 'measurement')
      expect(engine.resolvePoint({ x: 730, y: 304 }, context).snapped).toBe(linePurpose === 'construction')
    }
  })
  it('keeps all IDs, physical settings and composition points through calibration, save and Undo', () => {
    const scene = mixedScene()
    expect(scene.editorGuides?.helpers).toHaveLength(13)
    expect(scene.layers).toHaveLength(0)
    const points = [{ x: 10, y: 10 }, { x: 110, y: 110 }]
    expect(measureViewport(scene, { kind: 'box', points })).toMatchObject({
      width: { pixels: 100, value: 1, unit: 'cm' }, height: { pixels: 100, value: 1, unit: 'cm' },
    })
    const edit = makeEditViewportHelperCmd(scene, { kind: 'calibrate', calibration: { unit: 'in', pixelsPerInch: 100 } })
    const changed = edit.execute(scene)
    const loaded = parseSceneJson(JSON.stringify(changed), true)
    expect(loaded.editorGuides?.helpers).toEqual(scene.editorGuides?.helpers)
    expect(loaded.editorGuides?.calibration).toEqual({ unit: 'in', pixelsPerInch: 100 })
    expect(changed.layers).toBe(scene.layers)
    expect(changed.timelines).toBe(scene.timelines)
    expect(edit.undo(changed).editorGuides).toEqual(scene.editorGuides)
  })

  it.each([0.25, 1, 4])('acquires visible locked targets inside 12 CSS px at zoom %s', zoom => {
    const scene = mixedScene()
    const context = { ...prepareSceneSnapContext(scene, 0), zoom }
    const engine = new SnapEngine({ ...DEFAULT_SNAP_PREFERENCES, grid: { sizePx: 20 } })
    expect(engine.radiusWorld(zoom) * zoom).toBe(12)
    expect(engine.resolvePoint({ x: 420 + 11 / zoom, y: 460 }, context).point).toEqual({ x: 420, y: 460 })
    expect(engine.resolvePoint({ x: 420 + 13 / zoom, y: 460 }, context).snapped).toBe(false)
    expect(context.helperTargets?.some(target => target.kind === 'ground')).toBe(false)
    expect(() => makeEditViewportHelperCmd(scene, {
      kind: 'update', id: 'anchor', patch: { points: [{ x: 450, y: 460 }] },
    })).toThrow('Unlock')
  })

  it('uses stored tangent contact, finite line and circumference independently', () => {
    const context = prepareSceneSnapContext(mixedScene(), 0)
    const engine = new SnapEngine({ ...DEFAULT_SNAP_PREFERENCES, grid: { sizePx: 20 } })
    expect(engine.resolvePoint({ x: 245, y: 389 }, context)).toMatchObject({
      point: { x: 245, y: 390 }, candidate: { type: 'pathTangent' },
    })
    expect(engine.resolvePoint({ x: 560, y: 304 }, context).point).toEqual({ x: 560, y: 300 })
    expect(engine.resolvePoint({ x: 730, y: 304 }, context).snapped).toBe(false)
    expect(engine.resolvePoint({ x: 250, y: 155 }, context).point).toEqual({ x: 250, y: 150 })
  })
})
