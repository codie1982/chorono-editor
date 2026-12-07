import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../../defaults'
import type { ChronoScene, Layer } from '../../types'
import { StructuredGridMesh2DGenerator } from '../../geometry/mesh2d/StructuredGridMesh2DGenerator'
import { bindMeshSkin } from './SkinBinding'
import { autoWeightSkin, paintSkinWeights, replaceSkinVertices, withMeshSkin } from './SkinAuthoring'
import { inspectMeshSkin, projectMeshSkins } from './SkinFrame'
import { assertMeshSkin2D } from './SkinWeights'
import { materializeRenderScene } from '../../render/materializeOverrides'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { resolveLayerWorldBounds } from '../../geometry/resolveLayerWorldBounds'
import { makeCloneForestCmd } from '../../editor/commands-clone-forest'
import { makeDeleteLayersCmd } from '../../editor/commands-layer'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { exportToRuntime } from '../../export/runtimeExport'
import { makePivotCommand } from '../../rig2d/commands'
import { setMesh2DPins } from '../Mesh2DAuthoring'

/** Small source fixture: bind matrices start as identity, making weighted
 * translations/rotations independently predictable without the skin evaluator. */
function fixture(): ChronoScene {
  const bone = (id: string): Layer => ({ ...newRectLayer(), id, name: id,
    transform: { x: 0, y: 0, anchorX: 0, anchorY: 0, scaleX: 1, scaleY: 1, rotationDeg: 0 } })
  const mesh: Layer = { ...bone('surface'), type: 'mesh2d', mesh2d: new StructuredGridMesh2DGenerator().generate({ width: 20, height: 20, columns: 1, rows: 1 }) }
  const layers = [bone('root'), bone('tip'), mesh]
  const bound = bindMeshSkin(mesh, layers, ['root', 'tip'])
  const weighted = replaceSkinVertices(bound, bound.mesh2d!.skin!.vertices.map(vertex => ({ ...vertex,
    influences: [{ boneId: 'root', weight: .5 }, { boneId: 'tip', weight: .5 }] })))
  return { ...emptyScene(), layers: [layers[0], layers[1], weighted] }
}

describe('weighted Mesh2D skin', () => {
  it('preserves bind positions, UVs, topology and source; never skins a transient frame twice', () => {
    const scene = fixture(), serialized = JSON.stringify(scene)
    const frame = materializeRenderScene(scene, new Map())
    expect(frame.layers[2].mesh2d!.geometry.positions).toEqual(scene.layers[2].mesh2d!.geometry.positions)
    expect(frame.layers[2].mesh2d!.geometry.uvs).toBe(scene.layers[2].mesh2d!.geometry.uvs)
    expect(frame.layers[2].mesh2d!.geometry.topology).toBe(scene.layers[2].mesh2d!.geometry.topology)
    expect(projectMeshSkins(frame)).toBe(frame)
    expect(materializeRenderScene(frame, new Map())).toBe(frame)
    expect(JSON.stringify(scene)).toBe(serialized)
  })

  it('mixes independent bone translation/rotation and envelope with analytic results', () => {
    const scene = fixture()
    const frame = materializeRenderScene(scene, new Map([['layers.tip.transform.x', 10], ['layers.tip.transform.rotationDeg', 90]]))
    const positions = frame.layers[2].mesh2d!.geometry.positions
    // Rest (20,0) -> .5*(20,0) + .5*(10,20) = (15,10).
    expect(positions[2]).toBeCloseTo(15); expect(positions[3]).toBeCloseTo(10)
    const half = materializeRenderScene(scene, new Map([['layers.tip.transform.x', 10], ['layers.surface.mesh2d.skin.envelope', .5]]))
    expect(half.layers[2].mesh2d!.geometry.positions[0]).toBeCloseTo(2.5)
  })

  it('keeps current pins at mesh-local rest while unpinned neighbors follow the rig', () => {
    const scene = fixture(), mesh = setMesh2DPins(scene.layers[2], ['grid:0:0'])
    const pinned = { ...scene, layers: [scene.layers[0], scene.layers[1], mesh] }
    const moved = materializeRenderScene(pinned, new Map([['layers.tip.transform.x', 10]]))
    expect(moved.layers[2].mesh2d!.geometry.positions.slice(0, 4)).toEqual([0, 0, 25, 0])
    const stale = { ...mesh, mesh2d: { ...mesh.mesh2d!, pins: { ...mesh.mesh2d!.pins!, topologyHash: 'stale' } } }
    const noCurrentPins = materializeRenderScene({ ...pinned, layers: [scene.layers[0], scene.layers[1], stale] },
      new Map([['layers.tip.transform.x', 10]]))
    expect(noCurrentPins.layers[2].mesh2d!.geometry.positions.slice(0, 2)).toEqual([5, 0])
  })

  it('uses the displayed IK solution as bone pose and preserves deterministic seeks', () => {
    let scene = fixture()
    const upper = scene.layers[0], lower = { ...scene.layers[1], transform: { ...scene.layers[1].transform, x: 20 } }
    const target: Layer = { ...newRectLayer(), id: 'goal', transform: { ...upper.transform, x: 30, y: 10 } }
    scene = { ...scene, layers: [upper, lower, target, { ...scene.layers[2], mesh2d: { ...scene.layers[2].mesh2d!, skin: undefined } }] }
    scene = makePivotCommand(scene, 'tip', { kind: 'link', driverId: 'root' }).execute(scene)
    scene = makePivotCommand(scene, 'root', { kind: 'ik', lowerId: 'tip', targetId: 'goal' }).execute(scene)
    const frame = evaluateSceneFrame(scene, 0)
    const bound = autoWeightSkin(bindMeshSkin(scene.layers[3], scene.layers, ['root', 'tip'], frame.overrides))
    scene = { ...scene, layers: scene.layers.map(l => l.id === bound.id ? bound : l) }
    const sample = () => materializeRenderScene(scene, evaluateSceneFrame(scene, 0).overrides).layers[3].mesh2d!.geometry.positions
    sample(); expect(sample()).toEqual(sample())
    // Binding at the solved pose leaves artwork unchanged at that pose.
    sample().forEach((value, i) => expect(value).toBeCloseTo(bound.mesh2d!.geometry.positions[i]))
  })

  it('applies a transformed parent once and shares skinned bounds', () => {
    const scene = fixture(), parent: Layer = { ...newRectLayer(), id: 'parent', type: 'group',
      transform: { x: 100, y: 40, anchorX: 0, anchorY: 0, scaleX: 2, scaleY: 3, rotationDeg: 0 } }
    const grouped = { ...scene, layers: [parent, ...scene.layers.map(l => ({ ...l, parentId: parent.id }))] }
    const overrides = new Map([['layers.tip.transform.x', 10]])
    expect(resolveLayerWorldBounds(grouped.layers[3], grouped, 0, overrides)).toMatchObject({ x: 110, y: 40, width: 40, height: 60 })
  })

  it('rejects invalid weights and preserves locks atomically during paint', () => {
    const mesh = fixture().layers[2], original = JSON.stringify(mesh)
    const locked = withMeshSkin(mesh, { ...mesh.mesh2d!.skin!, lockedBoneIds: ['root'] })
    expect(() => paintSkinWeights(locked, { boneId: 'root', mode: 'add', value: .2, vertexIds: ['grid:0:0'] })).toThrow(/Unlock/)
    expect(() => paintSkinWeights(locked, { boneId: 'tip', mode: 'replace', value: .8, vertexIds: ['grid:0:0'] })).toThrow(/Locked/)
    const changed = paintSkinWeights(mesh, { boneId: 'tip', mode: 'replace', value: .8, vertexIds: ['grid:0:0'] })
    expect(changed.mesh2d!.skin!.vertices[0].influences[0].weight).toBeCloseTo(.2)
    expect(changed.mesh2d!.skin!.vertices[0].influences[1]).toEqual({ boneId: 'tip', weight: .8 })
    expect(JSON.stringify(mesh)).toBe(original)
    expect(() => assertMeshSkin2D({ ...mesh.mesh2d!.skin!, envelope: NaN })).toThrow()
    expect(() => replaceSkinVertices(mesh, [{ ...mesh.mesh2d!.skin!.vertices[0], influences: [{ boneId: 'root', weight: .2 }] }])).toThrow(/total/)
  })

  it('keeps missing-bone and stale bindings explicit, saveable and rest-visible', () => {
    const scene = fixture(), mesh = scene.layers[2]
    const deleted = makeDeleteLayersCmd(['tip']).execute(scene)
    expect(inspectMeshSkin(deleted.layers[1], deleted.layers).status).toBe('missingBone')
    const reopened = parseSceneJson(JSON.stringify(deleted))
    expect(reopened.layers[1].mesh2d?.skin).toEqual(mesh.mesh2d?.skin)
    const changed = { ...mesh, mesh2d: { ...mesh.mesh2d!, geometry: { ...mesh.mesh2d!.geometry, positions: mesh.mesh2d!.geometry.positions.map(v => v + 1) } } }
    expect(inspectMeshSkin(changed, [scene.layers[0], scene.layers[1], changed]).status).toBe('stale')
  })

  it('remaps bone and weight IDs for a cloned rig and blocks unsupported basic export', () => {
    const scene = fixture(), parent: Layer = { ...newRectLayer(), id: 'rig', type: 'group' }
    const grouped = { ...scene, layers: [parent, ...scene.layers.map(l => ({ ...l, parentId: parent.id }))] }
    const command = makeCloneForestCmd(grouped, { sourceIds: ['rig'], mode: 'copy' })
    const cloned = command.execute(grouped)
    const copies = cloned.layers.filter(l => !grouped.layers.some(old => old.id === l.id))
    const mesh = copies.find(l => l.mesh2d?.skin)!
    expect(mesh.mesh2d!.skin!.bones.every(b => copies.some(l => l.id === b.layerId))).toBe(true)
    expect(mesh.mesh2d!.skin!.vertices.every(v => v.influences.every(w => copies.some(l => l.id === w.boneId)))).toBe(true)
    expect(() => exportToRuntime(scene)).toThrow(/skin/)
  })
})
