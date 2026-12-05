import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { newModelLayer } from '../../model3d/source/modelDefaults'
import { projectModelGroupAssets, withoutProjectModelScenes } from '../../model3d/source/projectModelScenes'
import { makeDeleteAssetCmd } from '../commands-import'
import { makeDuplicateProjectModelCmd, makeImportProjectModelCmd, makeProjectModelAssetCmd, makeRemoveProjectModelCmd, makeRenameProjectModelCmd } from '../commands-project-model'
import { ItemDetailSession } from './ItemDetailSession'

describe('standalone project 3D scenes', () => {
  it('writes a validated creation frame in the same undoable import as the model', () => {
    const scene = emptyScene()
    const source = { id: 'model', name: 'Empty.gltf', url: 'data:model/gltf+json,{}', type: 'model3d' as const }
    const owner = newModelLayer('owner', source.id)
    const frame = { width: 640, height: 480 }
    const add = makeImportProjectModelCmd(owner, [source], 'Studio', frame)
    const created = add.execute(scene)
    expect(add.undo(created).projectModelScenes).toEqual([])
    expect(add.undo(created).assets).toEqual(scene.assets)
    expect(parseSceneJson(JSON.stringify(created), true).projectModelScenes?.[0].model3d.render).toMatchObject(frame)
    expect(created.composition).toBe(scene.composition)
    expect(() => makeImportProjectModelCmd(owner, [source], 'Invalid', { ...frame, height: 16 })).toThrow(/render settings/)
  })

  it('saves multiple owners, applies one model draft without touching the composition, and restores it with Undo', () => {
    const composition = { ...emptyScene(), layers: [newRectLayer()] }
    const create = (id: string, name: string) => makeImportProjectModelCmd(newModelLayer(id, id + '-asset', name + '.gltf'),
      [{ id: id + '-asset', name: name + '.gltf', url: 'data:model/gltf+json,{}', type: 'model3d' }])
    const base = create('a', 'First').execute(composition)
    const createSecond = create('b', 'Second')
    const project = createSecond.execute(base)
    expect(project.layers).toBe(composition.layers)
    expect(createSecond.undo(project)).toEqual(base)

    const portable = parseSceneJson(JSON.stringify(project), true)
    expect(portable.projectModelScenes?.map(record => record.name)).toEqual(['First', 'Second'])
    const { signal } = new AbortController()
    const session = new ItemDetailSession(portable, 0, signal, 'b')
    const { initial, layer } = session.animation!
    const model3d = { ...layer.model3d!, camera: { ...layer.model3d!.camera, yaw: 45 } }
    const change = session.prepareClipApply({ ...initial, layers: [{ ...layer, model3d }] }, portable, 0, signal)!
    const edited = change.execute(portable)
    expect(edited.layers).toBe(portable.layers)
    expect(edited.projectModelScenes?.[0]).toBe(portable.projectModelScenes?.[0])
    expect(edited.projectModelScenes?.[1].model3d.camera.yaw).toBe(45)
    expect(change.undo(edited)).toEqual(portable)
    expect(withoutProjectModelScenes(edited)).not.toHaveProperty('projectModelScenes')
    expect(() => makeDeleteAssetCmd('b-asset', [], edited).execute(edited)).toThrow(/project 3D scene/)
    expect(() => parseSceneJson(JSON.stringify({ ...edited, assets: [] }), true)).toThrow(/missing its model source/)
  })

  it('keeps names, dependency IDs and asset folders independent of the composition', () => {
    const model = { id: 'model', name: 'Empty.gltf', url: 'data:model/gltf+json,{}', type: 'model3d' as const }
    const image = { id: 'paint', name: 'paint.png', url: 'data:image/png;base64,cGFpbnQ=', type: 'image' as const }
    const source = makeImportProjectModelCmd(newModelLayer('a', model.id), [model], '  Sahne 1  ').execute(emptyScene())
    expect(source.projectModelScenes?.[0].name).toBe('Sahne 1')
    expect(() => makeImportProjectModelCmd(newModelLayer('b', model.id), [], 'sahne 1').execute(source)).toThrow(/already uses/)
    const rename = makeRenameProjectModelCmd('a', '  Giriş  ')
    const renamed = rename.execute(source)
    expect(renamed.projectModelScenes?.[0]).toMatchObject({ id: 'a', name: 'Giriş' })
    expect(renamed.projectModelScenes?.[0].model3d).toBe(source.projectModelScenes?.[0].model3d)
    expect(rename.undo(renamed)).toEqual(source)
    const attach = makeProjectModelAssetCmd('a', 'textures', image.id, true, image)
    const organized = attach.execute(renamed)
    expect(organized.layers).toBe(source.layers)
    expect(attach.undo(organized)).toEqual(renamed)
    const saved = parseSceneJson(JSON.stringify(organized), true)
    expect(projectModelGroupAssets(saved.projectModelScenes![0], 'textures')).toEqual([image.id])
    expect(projectModelGroupAssets(saved.projectModelScenes![0], 'models')).toEqual([model.id])
    expect(() => makeProjectModelAssetCmd('a', 'models', image.id, true).execute(saved)).toThrow(/matches/)
    expect(() => makeDeleteAssetCmd(image.id, [], saved).execute(saved)).toThrow(/project 3D scene/)
    const remove = makeProjectModelAssetCmd('a', 'textures', image.id, false)
    const detached = remove.execute(saved)
    expect(projectModelGroupAssets(detached.projectModelScenes![0], 'textures')).toEqual([])
    expect(detached.assets).toBe(saved.assets)
    expect(remove.undo(detached)).toEqual(saved)
  })

  it('duplicates a standalone scene with independent editable source and retains shared assets through removal and Undo', () => {
    const modelAsset = { id: 'model', name: 'Empty.gltf', url: 'data:model/gltf+json,{}', type: 'model3d' as const }
    const owner = newModelLayer('original', modelAsset.id)
    const track = { target: 'layers.content.model3d.rotation.y', keyframes: [{ id: 'key', timeMs: 0, value: 20, easing: { type: 'linear' as const } }] }
    owner.model3d = { ...owner.model3d!, version: 2, animation: { version: 1, activeClipId: 'turn', clips: [
      { id: 'turn', name: 'Turn', durationMs: 1000, autoplay: false, loop: false, tracks: [track] },
    ] } }
    const composition = { ...emptyScene(), layers: [newRectLayer()] }
    const initial = makeImportProjectModelCmd(owner, [modelAsset], 'Studio').execute(composition)
    const linked = makeProjectModelAssetCmd('original', 'models', modelAsset.id, true).execute(initial)
    const source = makeImportProjectModelCmd(newModelLayer('older-copy', modelAsset.id), [], 'studio copy').execute(linked)

    const duplicate = makeDuplicateProjectModelCmd('original', 'copy')
    const duplicated = duplicate.execute(source)
    const [original, copy] = duplicated.projectModelScenes!
    expect(duplicated.projectModelScenes?.map(record => [record.id, record.name])).toEqual([
      ['original', 'Studio'], ['copy', 'Studio Copy 2'], ['older-copy', 'studio copy'],
    ])
    expect(copy.model3d).toEqual(original.model3d)
    expect(copy.model3d.camera).not.toBe(original.model3d.camera)
    expect(copy.model3d.animation?.clips[0].tracks[0]).not.toBe(track)
    expect(copy.assetGroups?.models).toEqual([modelAsset.id])
    expect(copy.assetGroups?.models).not.toBe(original.assetGroups?.models)
    expect(duplicated.assets).toBe(source.assets)
    expect(duplicated.layers).toBe(source.layers)
    expect(duplicate.undo(duplicated)).toEqual(source)
    expect(duplicate.execute(duplicate.undo(duplicated))).toEqual(duplicated)
    expect(parseSceneJson(JSON.stringify(duplicated), true).projectModelScenes).toEqual(duplicated.projectModelScenes)

    const remove = makeRemoveProjectModelCmd('copy')
    const reduced = remove.execute(duplicated)
    expect(reduced).toEqual(source)
    expect(reduced.assets).toBe(duplicated.assets)
    expect(remove.undo(reduced)).toEqual(duplicated)
    expect(remove.execute(remove.undo(reduced))).toEqual(reduced)
  })
})
