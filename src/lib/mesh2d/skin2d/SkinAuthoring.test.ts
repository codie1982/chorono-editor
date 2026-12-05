import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../../defaults'
import { mesh2DDefinition, newStructuredGridMesh2DLayer } from '../../registry/definitions/mesh2d/Mesh2DDefinition'
import { modifierStackService, projectModifierLayer } from '../../modifiers'
import { ActionRegistry } from '../../ai/ActionRegistry'
import { makeBindMeshSkinCommand, registerMeshSkinActions } from '../../editor/geometryAuthoring/MeshSkinActions'
import { bindMeshSkin } from './SkinBinding'
import { autoWeightSkin, paintSkinWeights, withMeshSkin } from './SkinAuthoring'
import { materializeRenderScene } from '../../render/materializeOverrides'
import { webPlaybackRequirements } from '../../player/PlaybackCompatibility'
import { assertRasterLayerSupport } from '../../export/raster/assertRasterLayerSupport'
import { assertScene } from '../../mcp/protocol'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { assertSceneSkinData } from './SkinSceneValidation'

/** Source fixture with a deliberately off-centre mesh and two nonzero pivots. */
function source() {
  const a = { ...newRectLayer(), id: 'a' }, b = { ...newRectLayer(), id: 'b' }
  const grid = newStructuredGridMesh2DLayer()
  const segmented = mesh2DDefinition.applyPropertyChange!(grid, 'mesh2d.source.columns', 8)
  const mesh = { ...mesh2DDefinition.applyPropertyChange!(segmented, 'mesh2d.source.rows', 6), id: 'surface' }
  return { ...emptyScene(), layers: [a, b, mesh] }
}

describe('skin authoring boundaries', () => {
  it('captures an interactive displayed pose instead of resampling unrelated timelines', () => {
    const scene = source(), overrides = new Map([['layers.a.transform.rotationDeg', 40], ['layers.b.transform.x', 200]])
    const command = makeBindMeshSkinCommand(scene, { layerId: 'surface', boneIds: ['a', 'b'], autoWeight: true }, overrides)
    const bound = command.execute(scene)
    const rendered = materializeRenderScene(bound, overrides).layers[2].mesh2d!.geometry.positions
    rendered.forEach((value, i) => expect(value).toBeCloseTo(scene.layers[2].mesh2d!.geometry.positions[i], 7))
    expect(command.undo(bound)).toEqual(scene)
  })

  it('keeps skin outside static geometry recipes and cannot resurrect a removed binding', () => {
    const scene = source(), weighted = autoWeightSkin(bindMeshSkin(scene.layers[2], scene.layers, ['a', 'b']))
    const stack = modifierStackService.stackFor(weighted)
    expect(stack.source.kind === 'mesh2d' && stack.source.mesh.skin).toBeUndefined()
    const owner = { ...weighted, modifierStack: stack }
    expect(projectModifierLayer(owner, true).mesh2d?.skin).toEqual(weighted.mesh2d?.skin)
    expect(projectModifierLayer(withMeshSkin(owner, undefined), true).mesh2d?.skin).toBeUndefined()
    const oldRecipe = { ...stack, source: { kind: 'mesh2d' as const, mesh: weighted.mesh2d! } }
    expect(projectModifierLayer({ ...withMeshSkin(owner, undefined), modifierStack: oldRecipe }, true).mesh2d?.skin).toBeUndefined()
  })

  it('publishes native source edits/read diagnostics and rejects malformed portable weights', () => {
    const registry = new ActionRegistry(); registerMeshSkinActions(registry)
    const scene = source(), bind = registry.get('bind_mesh2d_skin')!.toCommand!({ layerId: 'surface', boneIds: ['a', 'b'], autoWeight: true }, scene)!
    const bound = bind.execute(scene)
    expect(JSON.parse(registry.get('get_mesh2d_skin')!.read!({ layerId: 'surface' }, bound)).diagnostic.status).toBe('ready')
    const original = bound.layers[2].mesh2d!
    const invalid = { ...bound, layers: bound.layers.map(layer => layer.id !== 'surface' ? layer : { ...layer, mesh2d: { ...original,
      skin: { ...original.skin!, vertices: original.skin!.vertices.map((vertex, i) => i ? vertex : { ...vertex,
        influences: vertex.influences.map((w, j) => j ? w : { ...w, weight: -1 }) }) } } }) }
    expect(() => assertScene(invalid)).toThrow(/0..1/)
    expect(() => parseSceneJson(JSON.stringify(invalid))).toThrow(/0..1/)
    expect(webPlaybackRequirements(bound).features).toContain('mesh-skin-2d')
  })

  it('keeps animation ownership when configuring or removing a binding', () => {
    const scene = source(), registry = new ActionRegistry(); registerMeshSkinActions(registry)
    const mesh = autoWeightSkin(bindMeshSkin(scene.layers[2], scene.layers, ['a', 'b']))
    const animated = { ...scene, layers: [scene.layers[0], scene.layers[1], mesh], timelines: [{ id: 'anim', durationMs: 1000, loop: false, autoplay: false,
      tracks: [{ target: 'layers.surface.mesh2d.skin.envelope', keyframes: [{ id: 'key', timeMs: 0, value: .5, easing: { type: 'linear' as const } }] }] }] }
    expect(() => registry.get('edit_mesh2d_skin')!.toCommand!({ layerId: 'surface', operation: 'clear' }, animated)).toThrow(/animated/)
    expect(() => registry.get('edit_mesh2d_skin')!.toCommand!({ layerId: 'surface', operation: 'configure', envelope: .2 }, animated)).toThrow(/animated/)
    expect(registry.get('edit_mesh2d_skin')!.toCommand!({ layerId: 'surface', operation: 'configure', lockedBoneIds: ['a'] }, animated)).toBeTruthy()
  })

  it('admits only bounded envelope keys and refuses animated rest or orphan skin channels', () => {
    const scene = source(), mesh = autoWeightSkin(bindMeshSkin(scene.layers[2], scene.layers, ['a', 'b']))
    const sample = (path: string, value: number, bound = true) => ({ ...scene,
      layers: [scene.layers[0], scene.layers[1], bound ? mesh : scene.layers[2]],
      timelines: [{ id: 'anim', durationMs: 1000, loop: false, autoplay: false, tracks: [{ target: `layers.surface.${path}`,
        keyframes: [{ id: 'key', timeMs: 0, value, easing: { type: 'linear' as const } }] }] }] })
    expect(() => assertSceneSkinData(sample('mesh2d.skin.envelope', .5))).not.toThrow()
    expect(() => assertSceneSkinData(sample('mesh2d.skin.envelope', 1.1))).toThrow(/0..1/)
    expect(() => assertSceneSkinData(sample('mesh2d.skin.envelope', .5, false))).toThrow(/binding/)
    expect(() => assertSceneSkinData(sample('mesh2d.skin.vertices.0.envelope', .5))).toThrow(/only/)
    expect(() => assertSceneSkinData(sample('mesh2d.geometry.positions.0', 1))).toThrow(/rest geometry/)
    expect(() => assertSceneSkinData(sample('mesh2d.source.width', 50))).toThrow(/rest geometry/)
  })

  it('rejects final raster when a saved bone disappears instead of silently rendering rest', () => {
    const scene = source(), weighted = autoWeightSkin(bindMeshSkin(scene.layers[2], scene.layers, ['a', 'b']))
    const missing = { ...scene, layers: [scene.layers[0], weighted] }
    expect(() => assertRasterLayerSupport(missing)).toThrow(/siblings/)
  })

  it('checks each output frame for singular animated bones, beyond the valid source pose', () => {
    const scene = source(), weighted = autoWeightSkin(bindMeshSkin(scene.layers[2], scene.layers, ['a', 'b']))
    const bound = { ...scene, layers: [scene.layers[0], scene.layers[1], weighted] }
    expect(() => assertRasterLayerSupport(bound)).not.toThrow()
    expect(() => assertRasterLayerSupport(bound, undefined, new Map([['layers.a.transform.scaleX', 0]]))).toThrow(/singular/)
    expect(() => assertRasterLayerSupport(bound, undefined, new Map([['layers.surface.transform.scaleY', 0]]))).toThrow(/singular/)
    expect(() => assertRasterLayerSupport(bound, undefined, new Map([['layers.a.transform.rotationDeg', 40]]))).not.toThrow()
  })

  it('smooths from a snapshot, preserves total weight and leaves geometry/UV immutable', () => {
    const scene = source(), mesh = autoWeightSkin(bindMeshSkin(scene.layers[2], scene.layers, ['a', 'b']))
    const ids = mesh.mesh2d!.geometry.topology.vertexIds
    const painted = paintSkinWeights(mesh, { boneId: 'a', vertexIds: ids.slice(0, 4), mode: 'replace', value: 1 })
    const smooth = paintSkinWeights(painted, { boneId: 'a', vertexIds: ids.slice(0, 10), mode: 'smooth', value: .7 })
    smooth.mesh2d!.skin!.vertices.forEach(vertex => expect(vertex.influences.reduce((sum, w) => sum + w.weight, 0)).toBeCloseTo(1, 9))
    expect(smooth.mesh2d!.geometry).toBe(mesh.mesh2d!.geometry)
    expect(smooth.mesh2d!.skin!.vertices[0].influences.find(w => w.boneId === 'b')!.weight).toBeGreaterThan(0)
    expect(paintSkinWeights(painted, { boneId: 'a', vertexIds: ids.slice(0, 10), mode: 'smooth', value: .7 })).toEqual(smooth)
  })
})
