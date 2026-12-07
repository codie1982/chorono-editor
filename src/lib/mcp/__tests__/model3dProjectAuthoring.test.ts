import { beforeAll, describe, expect, it } from 'vitest'
import { actionRegistry } from '../../ai/ActionRegistry'
import { emptyScene } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { withModelContent } from '../../model3d/content/modelContent'
import { objectMeshSnapshot } from '../../model3d/modeling/poly/editableMesh'
import { modelDefaults } from '../../model3d/source/modelDefaults'
import type { ChronoScene } from '../../types'
import { bootstrapMCPActions } from '../actions'
import { getCapabilities, validateToolCall } from '../catalog'

beforeAll(() => bootstrapMCPActions())

const projectId = 'projectModel'
const x = 'model3d.modeling.objectsById.Cube.position.x'
const y = 'model3d.modeling.objectsById.Cube.position.y'

function fixture(): ChronoScene {
  return { ...emptyScene(), assets: [{ id: 'asset', type: 'model3d', name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }],
    projectModelScenes: [{ id: projectId, name: 'Model Workspace', model3d: withModelContent(modelDefaults('asset'), {
      revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [],
    }) }] }
}

function command(scene: ChronoScene, tool: string, args: Record<string, unknown>) {
  return actionRegistry.get(tool)!.toCommand!(args, scene)!
}
function edit(scene: ChronoScene, tool: string, fields: object) {
  return command(scene, tool, { ownerId: projectId, edit: fields }).execute(scene)
}
function inspect(scene: ChronoScene, tool: string, args: object = {}) {
  return JSON.parse(actionRegistry.get(tool)!.read!({ ownerId: projectId, ...args }, scene))
}
function addCube(scene: ChronoScene) {
  return edit(scene, 'edit_model3d_object', { operation: 'add_primitive', kind: 'box', objectId: 'Cube' })
}

describe('3D project MCP authoring', () => {
  it('publishes exact advertised tools and closes remote writes with the normal source-read contract', async () => {
    const capabilities = await getCapabilities('standard', { summary: true })
    expect(capabilities).toMatchObject({ model3dAuthoring: { sceneCreation: 'create_model3d_scene',
      animation: ['get_model3d_animation', 'edit_model3d_animation'] } })
    const args = { ownerId: projectId, edit: { operation: 'create_clip', clipId: 'walk' } }
    await expect(validateToolCall('edit_model3d_animation', args)).rejects.toThrow()
    await expect(validateToolCall('edit_model3d_animation', { ...args, expectedRevision: 0, readToken: 'a'.repeat(64) })).resolves.toBeDefined()
    await expect(validateToolCall('edit_model3d_animation', { ...args, edit: { ...args.edit, unsupported: true } }, { withinBatch: true })).rejects.toThrow()
    await expect(getCapabilities('standard', { toolName: 'get_model3d_native_rig' })).resolves.toMatchObject({ advertised: true, tool: { annotations: { readOnlyHint: true } } })
  })

  it('uses one project owner for mesh pages, native modifier commands, Undo and portable reopen', () => {
    const scene = addCube(fixture())
    const cut = edit(scene, 'edit_model3d_object', { operation: 'set_segments', objectId: 'Cube', axis: 'x', count: 2 })
    const mesh = inspect(cut, 'get_model3d_mesh', { objectId: 'Cube', offset: 2, limit: 2 })
    expect(mesh).toMatchObject({ count: 10, offset: 2 })
    expect(mesh.items).toHaveLength(2)
    const editable = edit(cut, 'edit_model3d_object', { operation: 'convert_mesh', objectId: 'Cube', fingerprint: mesh.fingerprint })
    const modifier = command(editable, 'edit_model3d_modifier_stack', {
      layerId: projectId, objectId: 'Cube', edit: { kind: 'add', type: 'xform', id: 'move' },
    })
    const modified = modifier.execute(editable)
    expect(modified.layers).toBe(scene.layers)
    expect(modified.timelines).toBe(scene.timelines)
    expect(modifier.undo(modified)).toEqual(editable)
    expect(() => modifier.execute(modified)).toThrow(/changed/)
    const copy = command(modified, 'duplicate_model3d_objects', {
      layerId: projectId, objectIds: ['Cube'], offset: { x: 2, y: 0, z: 0 },
    }).execute(modified)
    const model = parseSceneJson(JSON.stringify(copy), true).projectModelScenes![0].model3d
    expect(model.modeling!.objects[1].position.x).toBe(2)
    expect(objectMeshSnapshot(model.modeling!.objects[0]).faces).toHaveLength(10)
  })

  it('keys native objects and cameras, samples local milliseconds, and applies exact retiming and curve generation', () => {
    const scene = edit(addCube(fixture()), 'edit_model3d_object', { operation: 'add_camera', objectId: 'Camera', name: 'Camera' })
    const base = edit(scene, 'edit_model3d_animation', { operation: 'create_clip', clipId: 'walk', durationMs: 1000 })
    const animation = (source: ChronoScene, input: object) => edit(source, 'edit_model3d_animation', { clipId: 'walk', ...input })
    const keyed = animation(base, { operation: 'upsert_keys', property: x, keys: [{ timeMs: 0, value: 0 }, { timeMs: 1000, value: 2 }] })
    const cameraX = 'model3d.sceneObjects.objectsById.Camera.position.x'
    const camera = animation(keyed, { operation: 'upsert_keys', property: cameraX, keys: [{ timeMs: 0, value: 2 }, { timeMs: 1000, value: 4 }] })
    const preview = inspect(camera, 'get_model3d_animation', { clipId: 'walk', timeMs: 500 })
    expect(preview.values).toMatchObject({ [x]: 1, [cameraX]: 3 })
    const track = preview.clip.tracks[0], key = track.keyframes[1]
    const moved = animation(camera, { operation: 'edit_keys', edit: { operation: 'move',
      keys: [{ target: track.target, keyId: key.id, fromMs: 1000, timeMs: 800 }] } })
    expect(inspect(moved, 'get_model3d_animation', { timeMs: 400 }).values[x]).toBe(1)
    const generated = animation(moved, { operation: 'generate_curve_keys', property: x, shape: 'sine',
      startMs: 0, endMs: 800, fps: 10, amplitude: 2, frequency: 1, phaseDegrees: 0, seed: 0, replaceInterior: false })
    const reopened = parseSceneJson(JSON.stringify(generated), true)
    const authored = inspect(reopened, 'get_model3d_animation', { clipId: 'walk', timeMs: 200 })
    expect(authored.values[x]).toBeCloseTo(.5 + 2 * Math.sin(.4 * Math.PI), 10)
    expect(authored.clip.tracks[0].keyframes.at(-1).id).toBe(key.id)
    expect(reopened.timelines).toEqual(scene.timelines)
    expect(() => animation(camera, { operation: 'upsert_keys', property: y, keys: [{ timeMs: 1001, value: 2 }] })).toThrow()
  })

  it('uses the native rig chain and weight ownership, and rejects a Wire writing onto an authored clip', () => {
    const scene = addCube(fixture())
    const rig = edit(scene, 'edit_model3d_native_rig', { operation: 'draw_bones', rigId: 'rig', points: [
      { x: 0, y: -.5, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: .5, z: 0 },
    ] })
    const linked = edit(rig, 'edit_model3d_native_rig', { operation: 'bind_skin', rigId: 'rig', objectId: 'Cube', weights: 'bone', boneId: 'bone_1' })
    const read = inspect(linked, 'get_model3d_native_rig', { objectId: 'Cube' })
    expect(read.skeletons).toEqual([])
    expect(read.bones.map((bone: { id: string }) => bone.id)).toEqual(['bone_1', 'bone_2'])
    const weighted = edit(linked, 'edit_model3d_native_rig', { operation: 'set_weight', objectId: 'Cube', vertexId: read.vertices[0].id, boneId: 'bone_2', weight: .25 })
    expect(inspect(weighted, 'get_model3d_native_rig', { objectId: 'Cube' }).vertices[0].weights)
      .toEqual([{ boneId: 'bone_2', weight: .25 }, { boneId: 'bone_1', weight: .75 }])
    const wire = { id: 'wire', source: x, target: y, enabled: true, multiplier: 2, offset: 0 }
    const wired = edit(weighted, 'edit_model3d_wire', { operation: 'upsert', connection: wire })
    const clip = edit(wired, 'edit_model3d_animation', { operation: 'create_clip', clipId: 'walk' })
    expect(() => edit(clip, 'edit_model3d_animation', { operation: 'upsert_keys', clipId: 'walk', property: y,
      keys: [{ timeMs: 0, value: 1 }] })).toThrow(/channel/i)
    expect(inspect(clip, 'get_model3d_wires').connections).toEqual([wire])
  })
})
