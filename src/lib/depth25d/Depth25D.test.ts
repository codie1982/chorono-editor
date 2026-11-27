import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../defaults'
import type { ChronoScene, Layer } from '../types'
import { newDepth25DCamera } from './camera'
import { assertDepth25DScene, depth25dFrame } from '.'
import { makeConfigureDepth25DCmd, registerDepth25DActions } from '../editor/depth25d/Depth25DActions'
import { materializeRenderScene } from '../render/materializeOverrides'
import { resolveLayerWorldMatrix } from '../geometry/resolveLayerWorldMatrix'
import { resolveLayerWorldBounds } from '../geometry/resolveLayerWorldBounds'
import { prepareTransformTargets, translateTransformTargets, rotateTransformTargets } from '../canvas/math/preparedTransforms'
import { Matrix2D } from '../geometry/Matrix2D'
import { hitTestLayersAt } from '../renderer'
import { parseSceneJson } from '../format/scene/SceneJsonConverter'
import { cloneSingleLayer } from '../clone/CloneSingleLayer'
import { makeDeleteLayersCmd } from '../editor/commands-layer'
import { evaluateSceneFrame } from '../runtime/evaluateSceneFrame'
import { exportToRuntime } from '../export/runtimeExport'
import { exportSVG } from '../export/vector/SVGExporter'
import { webPlaybackRequirements } from '../player/PlaybackCompatibility'
import { ActionRegistry } from '../ai/ActionRegistry'
import { makeMoveLayerInTreeCmd } from '../editor/branches/HierarchyCommands'
import { makeUngroupCmd } from '../editor/commands-group'
import { newStructuredGridMesh2DLayer } from '../registry/definitions/mesh2d/Mesh2DDefinition'
import { autoWeightSkin, bindMeshSkin } from '../mesh2d/skin2d'
import { keyableChannels } from '../timeline/authoring/keyableChannels'
import { supportsPivotLink } from '../rig2d/frame'

/** Independent analytical geometry: 200x100 center, 20px square, no anchors. */
function square(id: string, z = 0, parentId?: string): Layer {
  return { ...newRectLayer(), id, parentId, size: { width: 20, height: 20 }, depth25d: { z },
    transform: { x: 20, y: 10, anchorX: 0, anchorY: 0, scaleX: 1, scaleY: 1, rotationDeg: 0 } }
}
function fixture(layers: Layer[] = [square('plane')]): ChronoScene {
  const camera = { ...newDepth25DCamera(), id: 'camera' }
  const source = emptyScene()
  return { ...source, composition: { ...source.composition, width: 200, height: 100,
    depth25d: { schemaVersion: 1, enabled: true, cameraId: camera.id } }, layers: [camera, ...layers] }
}

describe('optional planar 2.5D view', () => {
  it('keeps flat scenes unchanged and restores original order/TRS when disabled', () => {
    const source = emptyScene(), flat = { ...source, layers: [square('near', -500), square('far', 1000)] }
    expect(materializeRenderScene(flat, new Map())).toBe(flat)
    const active = fixture(flat.layers), command = makeConfigureDepth25DCmd(active, { enabled: false })
    const restored = command.execute(active)
    expect(materializeRenderScene(restored, new Map())).toBe(restored)
    expect(restored.layers.slice(1)).toEqual(flat.layers)
    expect(command.undo(restored)).toBe(active)
  })

  it('projects exact depth scale and a Z-only dolly around the fixed canvas center', () => {
    const scene = fixture([square('plane', 1000)]), serialized = JSON.stringify(scene)
    expect(resolveLayerWorldBounds(scene.layers[1], scene)).toMatchObject({ x: 60, y: 30, width: 10, height: 10 })
    const moved = new Map([['layers.camera.depth25d.z', 0]])
    expect(resolveLayerWorldBounds(scene.layers[1], scene, 0, moved)).toMatchObject({ x: 20, y: 10, width: 20, height: 20 })
    // Camera XY/rotation/scale have no optical meaning.
    moved.set('layers.camera.transform.x', 500); moved.set('layers.camera.transform.rotationDeg', 45)
    expect(resolveLayerWorldBounds(scene.layers[1], scene, 0, moved)?.x).toBeCloseTo(20)
    expect(JSON.stringify(scene)).toBe(serialized)
  })

  it('shares exact nested projection with nonuniform rotated parents, without double projection', () => {
    const group: Layer = { ...square('group', 250), type: 'group', transform: { x: 15, y: 30, anchorX: 3, anchorY: 5, rotationDeg: 31, scaleX: 2, scaleY: .7 } }
    const child = square('child', 750, 'group'), scene = fixture([group, child])
    const flat = { ...scene, composition: { ...scene.composition, depth25d: undefined } }
    const expected = Matrix2D.translation(100, 50).scale(.5, .5).translate(-100, -50).multiply(resolveLayerWorldMatrix(child, flat))
    const actual = resolveLayerWorldMatrix(child, scene)
    actual.toArray().forEach((value, i) => expect(value).toBeCloseTo(expected.toArray()[i], 9))
    const frame = materializeRenderScene(scene, new Map()), projectedChild = frame.layers.find(layer => layer.id === child.id)!
    expect(resolveLayerWorldMatrix(projectedChild, frame).toArray()).toEqual(actual.toArray())
  })

  it('sorts siblings by depth stably and preserves group compositing scopes for picking', () => {
    const group: Layer = { ...square('back-group', 1000), type: 'group' }, child = { ...square('back-child', -1400, group.id), transform: { ...square('x').transform, x: 60, y: 30 } }
    const front = square('front', -100), tie = square('tie', -100), scene = fixture([front, group, child, tie])
    const order = materializeRenderScene(scene, new Map()).layers.filter(layer => !layer.camera25d).map(layer => layer.id)
    expect(order).toEqual(['back-group', 'back-child', 'front', 'tie'])
    const overlap = fixture([square('near', -500), square('far', 1000)])
    expect(hitTestLayersAt(overlap, 0, 65, 35)).toContain('far')
    const a = { ...square('a', 0), transform: { ...square('x').transform, x: 90, y: 40 } }, b = { ...a, id: 'b', depth25d: { z: -100 } }
    expect(hitTestLayersAt(fixture([b, a]), 0, 100, 50).slice(0, 2)).toEqual(['b', 'a'])
  })

  it('clips planes at/behind near from render, bounds and hit tests without mirroring', () => {
    const scene = fixture([square('clipped', -999), square('behind', -1100)])
    const frame = materializeRenderScene(scene, new Map())
    expect(frame.layers.filter(layer => !layer.camera25d).every(layer => layer.hidden)).toBe(true)
    expect(resolveLayerWorldBounds(scene.layers[1], scene)).toBeNull()
    expect(hitTestLayersAt(scene, 0, 25, 15)).toEqual([])
    expect(hitTestLayersAt(scene, 0, 25, 15, new Map([['layers.clipped.hidden', false]]))).toEqual([])
    expect(prepareTransformTargets(scene, ['clipped'], 0).ok).toBe(false)
  })

  it('converts viewport gestures back to unprojected source transforms', () => {
    const scene = fixture([square('plane', -500)]), prep = prepareTransformTargets(scene, ['plane'], 0)
    expect(prep.ok).toBe(true)
    if (!prep.ok) return
    expect(prep.targets[0].transform.scaleX).toBe(1)
    const moved = translateTransformTargets(prep.targets, { x: 20, y: 10 })
    if (!moved.ok) throw new Error(moved.reason)
    expect(moved.changes[0].transform).toMatchObject({ x: 30, y: 15, scaleX: 1 })
    const rotated = rotateTransformTargets(prep.targets, prep.pivot, 30)
    if (!rotated.ok) throw new Error(rotated.reason)
    expect(rotated.changes[0].transform).toMatchObject({ x: 20, y: 10, scaleX: 1 })
    expect(rotated.changes[0].transform.rotationDeg).toBeCloseTo(30, 9)
  })

  it('keys camera/layer Z through normal timelines and preserves ownership and exact Undo', () => {
    const scene = fixture(), timeline = { id: 'dolly', durationMs: 1000, loop: false, autoplay: false, tracks: [] }
    const source = { ...scene, timelines: [timeline] }
    const first = makeConfigureDepth25DCmd(source, { cameraZ: -1000, timelineId: 'dolly', timeMs: 0 }).execute(source)
    const command = makeConfigureDepth25DCmd(first, { cameraZ: -500, timelineId: 'dolly', timeMs: 1000 })
    const second = command.execute(first)
    expect(evaluateSceneFrame(second, 500).overrides.get('layers.camera.depth25d.z')).toBe(-750)
    expect(second.layers[0].depth25d?.z).toBe(-1000)
    expect(() => makeConfigureDepth25DCmd(second, { cameraZ: -300 })).toThrow(/animated/)
    expect(command.undo(second)).toBe(first)
    const layer = makeConfigureDepth25DCmd(second, { layerId: 'plane', z: 200, timelineId: 'dolly', timeMs: 1000 }).execute(second)
    expect(layer.timelines[0].tracks.some(track => track.target === 'layers.plane.depth25d.z')).toBe(true)
  })

  it('round trips source/keys, clones independent depth and disables a deleted camera safely', () => {
    const scene = fixture(), copy = cloneSingleLayer(scene.layers[1], { mode: 'instance' }).clonedLayer
    expect(copy.depth25d).toEqual({ z: 0 })
    expect(() => cloneSingleLayer(scene.layers[0], { mode: 'instance' })).toThrow(/Copy/)
    const reopened = parseSceneJson(JSON.stringify(scene))
    expect(reopened.composition.depth25d).toEqual(scene.composition.depth25d)
    expect(reopened.layers[0].camera25d).toEqual(scene.layers[0].camera25d)
    const remove = makeDeleteLayersCmd(['camera']), deleted = remove.execute(scene)
    expect(deleted.composition.depth25d?.enabled).toBe(false)
    expect(() => assertDepth25DScene(deleted)).not.toThrow()
    expect(remove.undo(deleted)).toBe(scene)
  })

  it('validates portable numeric/source contracts and refuses unsupported exporters', () => {
    const scene = fixture()
    expect(() => makeConfigureDepth25DCmd(scene, { cameraZ: Infinity })).toThrow(/finite/)
    expect(() => makeConfigureDepth25DCmd(scene, { focalLength: 0 })).toThrow(/focal/)
    expect(() => parseSceneJson(JSON.stringify({ ...scene, layers: scene.layers.slice(1) }))).toThrow(/missing/)
    expect(() => exportToRuntime(scene)).toThrow(/2.5D/)
    expect(() => exportSVG(scene)).toThrow(/2.5D/)
    expect(webPlaybackRequirements(scene).features).toContain('depth-25d')
    expect(depth25dFrame(scene, new Map())?.cameraZ).toBe(-1000)
  })

  it('shares native configuration with viewport commands and creates no 3D content', () => {
    const source = emptyScene(), registry = new ActionRegistry(); registerDepth25DActions(registry)
    const command = registry.get('configure_depth25d')!.toCommand!({ enabled: true }, source)!
    const enabled = command.execute(source)
    expect(enabled.layers).toHaveLength(1)
    expect(enabled.layers[0].type).toBe('group')
    expect(enabled.layers[0].model3d).toBeUndefined()
    expect(command.undo(enabled)).toBe(source)
    expect(keyableChannels(enabled.layers[0], [], 'all', new Set()).map(channel => channel.path)).toEqual(['depth25d.z'])
    expect(supportsPivotLink(enabled.layers[0])).toBe(false)
  })

  it('preserves source affine placement and total Z during keep-world reparent/ungroup', () => {
    const group: Layer = { ...square('group', 400), type: 'group' }, child = square('child', -200, 'group')
    const scene = fixture([group, child]), before = resolveLayerWorldMatrix(child, scene).toArray()
    const command = makeMoveLayerInTreeCmd(scene, child.id, undefined, scene.layers.length)!
    const moved = command.execute(scene), copy = moved.layers.find(layer => layer.id === child.id)!
    expect(copy.depth25d?.z).toBe(200)
    resolveLayerWorldMatrix(copy, moved).toArray().forEach((value, i) => expect(value).toBeCloseTo(before[i], 9))
    const ungroup = makeUngroupCmd(scene, group.id)!, ungrouped = ungroup.execute(scene)
    const promoted = ungrouped.layers.find(layer => layer.id === child.id)!
    expect(promoted.depth25d?.z).toBe(200)
    resolveLayerWorldMatrix(promoted, ungrouped).toArray().forEach((value, i) => expect(value).toBeCloseTo(before[i], 9))
    expect(command.undo(moved)).toEqual(scene)
  })

  it('projects a weighted surface after planar skin without changing UV or bone deformation', () => {
    const bone = square('bone'), mesh = { ...newStructuredGridMesh2DLayer(), id: 'mesh', depth25d: { z: 1000 } }
    const weighted = autoWeightSkin(bindMeshSkin(mesh, [bone, mesh], ['bone']))
    const scene = fixture([bone, weighted]), overrides = new Map([['layers.bone.transform.x', 30]])
    const frame = materializeRenderScene(scene, overrides), deformed = frame.layers.find(layer => layer.id === mesh.id)!
    expect(deformed.mesh2d!.geometry.positions[0]).toBeCloseTo(weighted.mesh2d!.geometry.positions[0] + 10)
    expect(deformed.mesh2d!.geometry.uvs).toBe(weighted.mesh2d!.geometry.uvs)
    const flat = { ...scene, composition: { ...scene.composition, depth25d: undefined } }
    const p = resolveLayerWorldMatrix(weighted, flat).applyToPoint({ x: 10, y: 0 })
    const projected = resolveLayerWorldMatrix(weighted, scene).applyToPoint({ x: 10, y: 0 })
    expect(projected.x).toBeCloseTo(100 + (p.x - 100) / 2)
    expect(projected.y).toBeCloseTo(50 + (p.y - 50) / 2)
  })
})
