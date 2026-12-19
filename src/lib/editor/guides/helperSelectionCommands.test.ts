import { it, expect } from 'vitest'
import { emptyScene } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { helperFrame, helperMove, helperSupports, transformHelper } from '../../geometry/guides/helperTransform'
import { makeEditViewportHelperCmd } from './measurementCommands'
import { editHelperSelection, translateHelper } from './helperSelectionCommands'

/** Selection containing one locked, one bound and one ordinary helper. */
function fixture() {
  const scene = emptyScene()
  scene.editorGuides = { version: 1, guides: [], helpers: [
    { id: 'point', kind: 'point', points: [{ x: 420, y: 460 }] },
    { id: 'locked', kind: 'circle', locked: true, points: [{ x: 90, y: 0 }, { x: 90, y: 10 }] },
    { id: 'field', kind: 'wind', points: [{ x: 10, y: 20 }, { x: 10, y: 40 }], physics: { magnitude: 3 } },
  ] }
  scene.physics = { schemaVersion: 1, rigidBakes: [], world: { schemaVersion: 1, id: 'world', bodies: [], helperIds: ['field'] } }
  return scene
}

const all = new Set(['point', 'locked', 'field'])
it('deletes only unprotected helpers and restores exact order and ownership on undo', () => {
  const scene = fixture()
  const { command, selected, warning } = editHelperSelection(scene, all, { kind: 'remove' })
  const result = command!.execute(scene)
  expect(result.editorGuides?.helpers?.map(row => row.id)).toEqual(['locked', 'field'])
  expect(selected).toEqual(['locked', 'field'])
  expect(warning).toMatch(/2 locked/)
  expect(command!.undo(result)).toEqual(scene)
  for (const id of selected) expect(() => makeEditViewportHelperCmd(scene, { kind: 'remove', id })).toThrow()
  expect(() => makeEditViewportHelperCmd(scene, { kind: 'update', id: 'locked', patch: { name: 'Changed', locked: false } })).toThrow()
  const previous = { ...scene, physics: undefined }
  const stale = makeEditViewportHelperCmd(previous, { kind: 'remove', id: 'field' })
  expect(() => stale.execute(scene)).toThrow(/referenced/)
})

it('hides or locks a selection atomically while preserving its physics IDs and geometry', () => {
  const scene = fixture()
  for (const kind of ['hidden', 'locked'] as const) {
    const command = editHelperSelection(scene, all, { kind, value: true }).command!
    const next = command.execute(scene)
    const loaded = parseSceneJson(JSON.stringify(next), true)
    expect(loaded.editorGuides!.helpers!.every(helper => helper[kind])).toBe(true)
    expect(next.physics).toBe(scene.physics)
    expect(loaded.physics?.world?.helperIds).toEqual(['field'])
    expect(command.undo(next)).toEqual(scene)
  }
})

it('creates three stable copies in one history edit with no duplicate force membership', () => {
  const initial = fixture()
  const scene = editHelperSelection(initial, all, { kind: 'locked', value: false }).command!.execute(initial)
  let n = 0
  const { selected, command } = editHelperSelection(scene, all, { kind: 'copy', offset: { x: 3, y: 10 } }, () => 'clone-' + ++n)
  const changed = command!.execute(scene)
  expect(selected).toEqual(['clone-1', 'clone-2', 'clone-3'])
  expect(changed.editorGuides?.helpers?.slice(0, 3)).toEqual(scene.editorGuides?.helpers)
  expect(changed.editorGuides?.helpers?.slice(3).map(row => row.points[0])).toEqual([
    { x: 423, y: 470 }, { x: 93, y: 10 }, { x: 13, y: 30 },
  ])
  expect(changed.physics?.world?.helperIds).toEqual(['field'])
  expect(command!.undo(changed)).toEqual(scene)
  expect(command!.execute(command!.undo(changed))).toEqual(changed)
})

it('refuses a copy exceeding capacity without mutating the source', () => {
  const scene = fixture()
  const rows = scene.editorGuides!.helpers!
  for (let i = rows.length; i < 256; i++) rows.push({ ...rows[0], id: 'point' + i })
  expect(() => editHelperSelection(scene, all, { kind: 'copy', offset: { x: 1, y: 0 } })).toThrow('256')
  expect(rows).toHaveLength(256)
})

it.each([.25, 1, 4])('preserves the X axis after snapping at zoom %s', zoom => {
  const scene = fixture()
  const [point, locked] = scene.editorGuides!.helpers!
  const frame = helperFrame([point], 'local', 'individual')
  const shift = helperMove(frame, 'x', false, { x: 30 * zoom / zoom, y: 7 }, p => ({ x: p.x, y: p.y - 8 }))
  expect(translateHelper(point, shift).points[0]).toEqual({ x: 450, y: 460 })
  expect(helperSupports(point, 'scale')).toBe(false)
  expect(helperSupports(locked, 'move')).toBe(false)
  expect(helperSupports({ ...point, hidden: true }, 'move')).toBe(false)
})

it('rotates around a group center or an individual origin without deforming circle radii', () => {
  const rows = fixture().editorGuides!.helpers!.slice(1).map(row => ({ ...row, locked: false }))
  const frame = helperFrame(rows, 'scene', 'selectionCenter')
  expect(transformHelper(rows[0], frame, false, 'rotate', 180, null).points[0].x).toBeCloseTo(10)
  expect(transformHelper(rows[0], frame, true, 'rotate', 180, null).points[0].x).toBeCloseTo(90)
  expect(transformHelper(rows[0], frame, true, 'scale', 2, 'x').points[1]).toEqual({ x: 90, y: 20 })
})
