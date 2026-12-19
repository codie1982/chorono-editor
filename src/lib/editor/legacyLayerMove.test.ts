import { expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../defaults'
import { newDepth25DCamera } from '../depth25d/camera'
import { newGroupLayer } from '../registry/definitions/scene/GroupDefinition'
import { makeMoveLayerToCmd, makeMoveLayerToCmdWithSnapshot } from './commands-layer'

it('restores the original parent and order on legacy move, undo and redo', () => {
  const parent = newGroupLayer(), child = { ...newRectLayer(), parentId: parent.id }
  const source = { ...emptyScene(), layers: [parent, child, newRectLayer()] }
  const before = structuredClone(source)
  const legacy = makeMoveLayerToCmd(child.id, undefined, 3)
  const current = makeMoveLayerToCmdWithSnapshot(source, child.id, undefined, 3)!
  expect(legacy.undo(source)).toBe(source)
  const moved = legacy.execute(source)
  expect(moved).toEqual(current.execute(source))
  expect(moved.layers[2].parentId).toBeUndefined()
  expect(legacy.undo(moved)).toEqual(before)
  expect(legacy.execute(source)).toEqual(moved)
  expect(source).toEqual(before)
  const missing = emptyScene()
  expect(legacy.execute(missing)).toBe(missing)
  expect(legacy.undo(missing)).toBe(missing)
})

it('rejects a 2.5D camera as a parent without retaining an earlier inverse', () => {
  const child = newRectLayer(), target = newGroupLayer()
  const move = makeMoveLayerToCmd(child.id, target.id, 0)
  move.execute({ ...emptyScene(), layers: [target, child] })
  const scene = { ...emptyScene(), layers: [{ ...newDepth25DCamera(), id: target.id }, child] }
  expect(() => move.execute(scene)).toThrow(/2.5D camera/)
  expect(move.undo(scene)).toBe(scene)
})
