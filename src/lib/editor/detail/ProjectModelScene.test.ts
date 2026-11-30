import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { newModelLayer } from '../../model3d/source/modelDefaults'
import { projectModelGroupAssets, withoutProjectModelScenes } from '../../model3d/source/projectModelScenes'
import { makeDeleteAssetCmd } from '../commands-import'
import { makeImportProjectModelCmd, makeProjectModelAssetCmd, makeRenameProjectModelCmd } from '../commands-project-model'
import { ItemDetailSession } from './ItemDetailSession'

describe('standalone project 3D scenes', () => {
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
})
