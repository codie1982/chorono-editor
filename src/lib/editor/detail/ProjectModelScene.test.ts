import { describe, expect, it } from 'vitest'
import { assetSourcePool } from '../../asset/sources'
import { emptyScene, newRectLayer } from '../../defaults'
import { acquirePortableScene } from '../../export/portable/PortableSceneOutput'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { applyModelParticleBake, clearModelParticleBake, createModelParticleBake } from '../../model3d/simulation/modelParticleBake'
import { addModelParticleDemo } from '../../model3d/simulation/modelParticleDemo'
import type { ModelInventory } from '../../model3d/content/types'
import { newModelLayer } from '../../model3d/source/modelDefaults'
import { projectModelGroupAssets, withoutProjectModelScenes } from '../../model3d/source/projectModelScenes'
import { retainDraftTextureAssets } from '../../model3d/texture/modelTextureDocument'
import { ParticleBakeAdapter } from '../../particles/bake/ParticleBakeAdapter'
import { ParticlePlaybackCodec } from '../../particles/playback/ParticlePlaybackCodec'
import { ResourceBudget } from '../../resources/budget'
import type { Asset } from '../../types'
import { makeDeleteAssetCmd } from '../commands-import'
import { makeDuplicateProjectModelCmd, makeImportProjectModelCmd, makeProjectModelAssetCmd, makeRemoveProjectModelCmd, makeRenameProjectModelCmd } from '../commands-project-model'
import { initHistory } from '../history'
import { activateProject2DScene } from '../session/Project2DWorkspace'
import { ItemDetailSession } from './ItemDetailSession'
import { modelClipCommand } from './ModelClipDraft'

describe('standalone project 3D scenes', () => {
  it.each([true, false])('saves an isolated copy of a draft, standalone = %s', standalone => {
    const original = { id: 'mesh', type: 'model3d' as const, name: 'Mesh', url: 'data:model/gltf+json,{}' }
    const owner = newModelLayer('owner', original.id, 'Ada')
    const source = standalone ? makeImportProjectModelCmd(owner, [original]).execute(emptyScene())
      : { ...emptyScene(), assets: [original], layers: [owner] }
    const session = new ItemDetailSession(source, 2, new AbortController().signal, owner.id)
    const { initial, layer } = session.animation!
    const model3d = { ...layer.model3d!, camera: { ...layer.model3d!.camera, yaw: 46 } }
    const draft = { ...initial, layers: [{ ...layer, model3d }] }
    const save = (name: string) => session.prepareModelCopy(draft, source, 2, session.document, name)
    expect(() => save(' ')).toThrow(/name/)
    if (standalone) expect(() => save('Ada')).toThrow(/already uses/)
    const command = save('Ada Copy')
    const next = command.execute(source)
    const copy = next.projectModelScenes!.at(-1)!
    expect(copy.name).toBe('Ada Copy')
    expect(copy.model3d.camera.yaw).toBe(46)
    expect(copy.id).not.toBe(owner.id)
    expect(copy.model3d.assetId).not.toBe(original.id)
    expect(next.assets.find(asset => asset.id === copy.model3d.assetId)?.url).toBe(original.url)
    expect(next.assets[0]).toBe(original)
    expect(next.layers).toBe(source.layers)
    if (standalone) expect(next.projectModelScenes![0]).toBe(source.projectModelScenes![0])
    expect(parseSceneJson(JSON.stringify(next), true).projectModelScenes!.at(-1)!.name).toBe(copy.name)
    expect(command.undo(next)).toEqual(source)
    expect(() => command.execute({ ...source })).toThrow(/stale/)
    expect(() => session.prepareModelCopy(draft, source, 3, session.document, 'New')).toThrow(/changed/)
    session.close()
    expect(() => command.execute(source)).toThrow()
  })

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

  it('publishes referenced XYZ particle playback with Apply & return and embeds its bytes on portable reopen', async () => {
    const modelAsset: Asset = { id: 'model', name: 'Empty.gltf', type: 'model3d', url: 'data:model/gltf+json,{}' }
    const owner = newModelLayer('studio', modelAsset.id)
    const inventory: ModelInventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
    owner.model3d = addModelParticleDemo(owner.model3d!, inventory, 'demo')
    const project = makeImportProjectModelCmd(owner, [modelAsset], 'Studio').execute(emptyScene())
    const { signal } = new AbortController()
    const session = new ItemDetailSession(project, 0, signal, owner.id)
    const draft = session.animation!
    draft.registerInventory(modelAsset.id, inventory)
    const input = createModelParticleBake(draft.initial, draft.layer.model3d!, owner.id, 'demo', 0, 10, 128 * 1024)
    const budget = new ResourceBudget({ maxBytes: 16 * 1024 ** 2 })
    const preview = await new ParticleBakeAdapter(input.scene, budget, input.emission).prepare(input.recipe, { signal, reportProgress() {} })
    const bytes = preview.withEncodedBytes(buffer => new Blob([buffer], { type: 'application/x-chorono-particle-playback' }))
    const source = assetSourcePool.create(bytes)
    try {
      const asset: Asset = { id: 'bake', name: 'Studio.chptcl', type: 'particlePlayback', url: source.url, runtime: { objectUrl: source.url } }
      const model3d = applyModelParticleBake(draft.layer.model3d!, 'demo', input.recipe, asset.id, 'accepted')
      const injected = { ...draft.initial, assets: [...draft.initial.assets, asset] }
      expect(() => draft.model(injected)).toThrow(/particle clips linked to a 3D system/)
      expect(() => draft.model({ ...draft.initial, layers: [{ ...draft.layer, model3d }] })).toThrow(/must reference a particle playback asset/)

      const localApply = modelClipCommand(draft, 'Apply particle bake', () => ({ ...injected, layers: [{ ...draft.layer, model3d }] }))
      const local = localApply.execute(draft.initial)
      expect(retainDraftTextureAssets(model3d, local.assets, draft.initial.assets)).toBe(local.assets)
      expect(retainDraftTextureAssets(clearModelParticleBake(model3d, 'demo'), local.assets, draft.initial.assets)).toEqual(draft.initial.assets)
      expect(localApply.undo(local)).toBe(draft.initial)

      const publish = session.prepareClipApply(local, project, 0, signal)!
      const committed = publish.execute(project)
      expect(committed.layers).toBe(project.layers)
      expect(publish.undo(committed)).toEqual(project)
      expect(() => makeDeleteAssetCmd(asset.id, [], committed).execute(committed)).toThrow(/used in a project 3D scene/)
      const switched = activateProject2DScene({ ...initHistory(committed), workspace2D: { activeId: 'main', scenes: [
        { id: 'main' }, { id: 'other', history: { ...initHistory(project), future: [committed] } },
      ] } }, 'other')
      expect(switched.present.projectModelScenes).toBe(committed.projectModelScenes)
      expect(switched.present.assets.find(candidate => candidate.id === asset.id)).toBe(asset)
      const portable = await acquirePortableScene(committed)
      try {
        const reopened = parseSceneJson(JSON.stringify(portable.value), true)
        const frame = preview.clip.frame(10)!
        expect(frame.particles[0].position).toHaveLength(3)
        const stored = reopened.assets.find(candidate => candidate.id === asset.id)!
        expect(stored).toMatchObject({ type: 'particlePlayback', storage: { mode: 'embedded' } })
        const restored = await new ParticlePlaybackCodec().decode(await (await fetch(stored.url)).arrayBuffer())
        expect(restored.frame(10)).toEqual(frame)
        const binding = reopened.projectModelScenes![0].model3d.simulation!.systems[0].playback
        expect(binding?.assetId).toBe(asset.id)
        const copy = makeDuplicateProjectModelCmd(owner.id, 'copy').execute(reopened)
        expect(copy.projectModelScenes![1].model3d.simulation!.systems[0]).toEqual(clearModelParticleBake(model3d, 'demo').simulation!.systems[0])
        expect(copy.projectModelScenes![0].model3d.simulation!.systems[0].playback).toBe(binding)
        const missing = parseSceneJson(JSON.stringify({ ...reopened, assets: reopened.assets.filter(candidate => candidate.id !== asset.id) }), true)
        expect(new ItemDetailSession(missing, 0, signal, owner.id).animation!.initial.layers[0].model3d!.simulation!.systems[0].playback).toEqual(binding)
      } finally { portable.release() }
    } finally { source.release(); preview.release() }
    expect(budget.getSnapshot().chargedBytes).toBe(0)
  })
})
