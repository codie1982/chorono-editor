import { beforeAll, describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer, newTimeline, cloneLayerForDuplicate } from '../../../defaults'
import { cloneNamedRecord } from '../../../clone/cloneNamedRecord'
import { cloneSingleLayer } from '../../../clone/CloneSingleLayer'
import { copyModelObjects } from './copyModelObjects'
import { copyModelTracks } from './copyModelTracks'
import { defaultCopySteps } from './repeatCopies'
import { makeRepeatCopiesCommand, makeModelObjectCopyCommand, prepareModelObjectCopy } from '../../../editor/geometryAuthoring/Model3DObjectCopyActions'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { addPrimitive, updatePrimitive } from '../poly/primitiveSource'
import { editPolyModifierStack } from '../stack/polyStackActions'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { appendFaceExtrude } from '../poly/editPolyActions'
import { editPrimitiveUv } from '../../uv/primitiveUvChannels'
import { editPrimitiveMaterial } from '../poly/primitiveMaterialSlots'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { ModelClipDraft } from '../../../editor/detail/ModelClipDraft'
import { removeModelSceneObjects } from '../../source/modelSceneDeletion'
import { resolvePrimitiveReference } from '../poly/primitiveReference'
import { PrimitiveScene } from '../poly/PrimitiveScene'
import { bootstrapMCPActions } from '../../../mcp/actions'
import { actionRegistry } from '../../../ai/ActionRegistry'
import { getCapabilities, getToolCatalog, validateToolCall } from '../../../mcp/catalog'
import '../../../registry/bootstrap'

const inventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const source = (id = 'box') => addPrimitive(newModelLayer('model', 'asset').model3d!, inventory, 'plane', id)
const object = (data: ReturnType<typeof source>, id = 'box') => data.modeling!.objects.find(object => object.id === id)!
const scene = (data = source()) => ({ ...emptyScene(), layers: [{ ...newModelLayer('model', 'asset'), model3d: data }], assets: [{ id: 'asset', type: 'model3d' as const, name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }] })
const offset = { x: 2, y: .25, z: -1 }

describe('OBJ-COPY-3D-001 independent object Copy', () => {
  it('shares the exact 2D JSON Copy semantics and keeps legacy layer IDs/names/independence', () => {
    const layer = newRectLayer(), copy = cloneLayerForDuplicate(layer)
    expect(copy.name).toBe(`${layer.name} Copy`); expect(copy.id).not.toBe(layer.id)
    expect(copy.transform).not.toBe(layer.transform)
    expect(cloneSingleLayer(layer).clonedLayer.name).toBe(copy.name)
    expect(cloneNamedRecord({ id: 'a', name: 'A', absent: undefined, nested: { x: 1 } }, 'b')).toEqual({ id: 'b', name: 'A Copy', nested: { x: 1 } })
  })

  it('copies multiple native objects preserving arrangement, local IDs, recipe, two UV channels and shared material assets', () => {
    let data = appendFaceExtrude(source(), 'box', 'f0', 1, 'extrude')
    data = editPolyModifierStack(data, 'box', { kind: 'add', type: 'subdivision', id: 'subdivision' })
    data = updatePrimitive(data, 'box', value => editPrimitiveUv(value, evaluatePolyObject(value).uv, { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' }).object)
    data = editPrimitiveMaterial(data, 'box', { faceIds: [evaluatePolyObject(object(data)).mesh.faces[0].id] }, { kind: 'new', id: 'pbr_test', name: 'Shared' }).data
    data = addPrimitive(data, inventory, 'box', 'second')
    data = updatePrimitive(data, 'second', value => ({ ...value, position: { x: 4, y: 2, z: 3 } }))
    const before = JSON.stringify(data), copied = copyModelObjects(data, [{ sourceId: 'box', id: 'left' }, { sourceId: 'second', id: 'right' }], offset)
    expect(copied.modeling!.objects).toHaveLength(4)
    expect(copied.modeling!.materials).toBe(data.modeling!.materials)
    expect(object(copied)).toBe(object(data))
    expect(object(copied, 'left').position).toEqual(offset)
    expect(object(copied, 'right').position).toEqual({ x: 6, y: 2.25, z: 2 })
    expect(evaluatePolyObject(object(copied, 'left'))).toEqual(evaluatePolyObject(object(data)))
    expect(object(copied, 'left').modifierStack).not.toBe(object(data).modifierStack)
    const changed = updatePrimitive(copied, 'left', value => ({ ...value, color: '#ff0000' }))
    expect(object(changed).color).toBe(object(data).color)
    expect(JSON.stringify(data)).toBe(before)
    validateModel(copied)
  })

  it('detaches texture set records while sharing project image/material IDs and preserving bake staleness metadata', () => {
    const data = { ...source(), textureSets: { version: 1 as const, sets: [{ id: 'texture_source', assignment: { kind: 'primitive' as const, objectId: 'box', slotId: 'base' },
      uvChannelId: 'uv_default', resolution: [256, 256] as const, images: { map: 'shared_image' }, baseColorDocument: 'shared_document' }] } }
    const result = copyModelObjects(data, [{ sourceId: 'box', id: 'copy' }], offset)
    expect(result.textureSets!.sets).toHaveLength(2)
    const copy = result.textureSets!.sets[1]
    expect(copy.id).not.toBe(data.textureSets.sets[0].id)
    expect(copy.assignment).toEqual({ kind: 'primitive', objectId: 'copy', slotId: 'base' })
    expect(copy.images).toEqual(data.textureSets.sets[0].images)
    expect(copy.images).not.toBe(data.textureSets.sets[0].images)
    expect(copy.baseColorDocument).toBe('shared_document')
  })

  it('duplicates typed private keys once with new IDs, original easing/time and translated absolute positions', () => {
    const clip = { ...newTimeline(), id: 'clip', tracks: [{ target: 'layers.model.model3d.modeling.objectsById.box.position.x', keyframes: [
      { id: 'key', timeMs: 10, value: 3, easing: { type: 'linear' as const } }, { id: 'key2', timeMs: 800, value: 5, easing: { type: 'easeIn' as const } }], enabled: true }] }
    const copied = copyModelTracks([clip], 'model', { box: 'copy' }, offset)[0]
    expect(copied.tracks).toHaveLength(2)
    expect(copied.tracks[0]).toBe(clip.tracks[0])
    expect(copied.tracks[1].target).toBe('layers.model.model3d.modeling.objectsById.copy.position.x')
    expect(copied.tracks[1].keyframes.map(key => key.value)).toEqual([5, 7])
    expect(copied.tracks[1].keyframes[1].easing).toEqual(clip.tracks[0].keyframes[1].easing)
    expect(new Set(copied.tracks.flatMap(track => track.keyframes.map(key => key.id))).size).toBe(4)
    expect(copyModelTracks([clip], 'other', { box: 'copy' }, offset)[0].tracks).toEqual(clip.tracks)
  })

  it('handles native prototype-like IDs, rejects invalid/hidden/frozen sources, collisions, offsets and budgets atomically', () => {
    expect(copyModelObjects(source('constructor'), [{ sourceId: 'constructor', id: 'copy' }], offset).modeling!.objects).toHaveLength(2)
    const data = source(), before = JSON.stringify(data)
    for (const pairs of [[], [{ sourceId: 'missing', id: 'copy' }], [{ sourceId: 'box', id: 'box' }], [{ sourceId: 'box', id: 'copy' }, { sourceId: 'box', id: 'copy2' }]])
      expect(() => copyModelObjects(data, pairs, offset)).toThrow()
    for (const x of [NaN, Infinity, 100001]) expect(() => copyModelObjects(data, [{ sourceId: 'box', id: 'copy' }], { ...offset, x })).toThrow()
    for (const patch of [{ frozen: true }, { visible: false }])
      expect(() => copyModelObjects(updatePrimitive(data, 'box', value => ({ ...value, ...patch })), [{ sourceId: 'box', id: 'copy' }], offset)).toThrow('visible')
    let full = data
    for (let i = 0; i < 15; i++) full = addPrimitive(full, inventory, 'plane', `p${i}`)
    expect(() => makeModelObjectCopyCommand(scene(full), 'model', ['box'])).toThrow('budget')
    expect(JSON.stringify(data)).toBe(before)
  })

  it('preserves exact Undo/Redo, private/main draft roundtrip, detached outer clone, render bounds and stable portable IDs', () => {
    const basis = scene(), command = makeModelObjectCopyCommand(basis, 'model', ['box'], offset), next = command.execute(basis)
    expect(command.undo(next)).toEqual(basis); expect(command.execute(basis)).toEqual(next)
    const id = command.result.createdObjectIds[0]
    const reopened = parseSceneJson(JSON.stringify(next), true)
    expect(object(reopened.layers[0].model3d!, id).id).toBe(id)
    const draft = new ModelClipDraft(reopened, reopened.layers[0])
    expect(draft.model(draft.initial).modeling).toEqual(reopened.layers[0].model3d!.modeling)
    const clone = cloneSingleLayer(reopened.layers[0]).clonedLayer
    expect(clone.model3d!.modeling).toEqual(next.layers[0].model3d!.modeling)
    const renderer = new PrimitiveScene(); renderer.configure(next.layers[0].model3d!.modeling, false)
    expect(renderer.getNode(id)).toBeDefined()
    expect(renderer.getNode(id)!.position.x).toBe(2)
    renderer.dispose()
    expect(() => command.execute({ ...basis, layers: [{ ...basis.layers[0] }] })).toThrow('changed')
    expect(() => command.execute({ ...basis, timelines: [...basis.timelines] })).toThrow('changed')
  })

  it('copies embedded clips and draft timelines without changing outer transforms or asset/source identity', () => {
    const base = source(), clip = { ...newTimeline(), id: 'clip', name: 'Move', tracks: [{ target: 'layers.content.model3d.modeling.objectsById.box.position.x', keyframes: [{ id: 'key', timeMs: 0, value: 1, easing: { type: 'linear' as const } }] }] }
    const data = { ...base, animation: { version: 2 as const, activeClipId: 'clip', clips: [clip] } }
    const basis = scene(data), command = makeModelObjectCopyCommand(basis, 'model', ['box']), next = command.execute(basis)
    expect(next.layers[0].model3d!.animation!.clips[0].tracks).toHaveLength(2)
    const draft = new ModelClipDraft(basis, basis.layers[0]), local = makeModelObjectCopyCommand(draft.initial, 'model', ['box'])
    const localNext = local.execute(draft.initial)
    expect(localNext.timelines[0].tracks).toHaveLength(2)
    expect(draft.model(localNext).animation!.clips[0].tracks).toHaveLength(2)
    expect(next.layers[0].transform).toBe(basis.layers[0].transform)
  })
})

beforeAll(() => bootstrapMCPActions())
it('exposes the same source-read-gated native Copy through MCP', async () => {
  expect((await getToolCatalog()).some(tool => tool.name === 'duplicate_model3d_objects')).toBe(true)
  const capabilities = await getCapabilities()
  expect('boxed3D' in capabilities && capabilities.boxed3D.modeling.objectCopy).toMatchObject({ maxObjects: 16, offsetUnits: 'scene-local metres' })
  await expect(validateToolCall('duplicate_model3d_objects', { layerId: 'model', objectIds: ['box'] })).rejects.toThrow()
  const basis = scene(), command = actionRegistry.get('duplicate_model3d_objects')!.toCommand!({ layerId: 'model', objectIds: ['box'], offset }, basis)!
  const next = command.execute(basis)
  expect(next.layers[0].model3d!.modeling!.objects).toHaveLength(2)
  expect(command.undo(next)).toEqual(basis)
  const linked = actionRegistry.get('duplicate_model3d_objects')!.toCommand!({ layerId: 'model', objectIds: ['box'], offset, cloneMode: 'reference' }, basis)!
  expect(linked.execute(basis).layers[0].model3d!.modeling!.objects[1]).toMatchObject({ referenceOf: 'box', position: offset })
})


it('remaps Look At driver weight curves and preserves unrelated targets',()=>{
  const target='layers.model.model3d.lookAt.bySource.primitive.box.weight'
  const input=[{...newTimeline(),tracks:[{target,keyframes:[{id:'weight',timeMs:20,value:.25,easing:{type:'linear' as const}}]}]}]
  const result=copyModelTracks(input,'model',{box:'twin'},offset)
  expect(result[0].tracks.map(t=>t.target)).toEqual([target,target.replace('.box.','.twin.')])
  expect(result[0].tracks[1].keyframes[0].value).toBe(.25)
})

it('repeats only the last selection group, transforms keys once and commits one reversible batch',()=>{
  const initial=scene(addPrimitive(source(),inventory,'box','second'))
  initial.timelines.push(newTimeline())
  initial.timelines[0].tracks=[{target:'layers.model.model3d.modeling.objectsById.box.rotation.y',
    keyframes:[{id:'turn',timeMs:100,value:7,easing:{type:'linear'}}]}]
  const steps={...defaultCopySteps,offset,count:3,rotation:{x:0,y:15,z:0},scaleFactor:1.1}
  const cmd=makeRepeatCopiesCommand(initial,'model','native',['box','second'],steps)
  const next=cmd.execute(initial)
  expect(cmd.result.createdObjectIds).toHaveLength(6)
  expect(cmd.result.last).toEqual(cmd.result.createdObjectIds.slice(-2))
  expect(object(next.layers[0].model3d!,cmd.result.last[0]).position.x).toBe(6)
  expect(next.timelines[0].tracks.map(t=>t.keyframes[0].value)).toEqual([7,22,37,52])
  const again=makeRepeatCopiesCommand(next,'model','native',cmd.result.last,steps)
  const end=again.execute(next)
  expect(end.layers[0].model3d!.modeling!.objects).toHaveLength(14)
  const names=end.layers[0].model3d!.modeling!.objects.map(o=>o.name)
  expect(names.some(name=>/Copy( [0-9]+)? Copy/.test(name))).toBe(false)
  expect(object(end.layers[0].model3d!,again.result.last[0]).scale).toBeCloseTo(1.1**6)
  expect(()=>makeRepeatCopiesCommand(end,'model','native',again.result.last,steps)).toThrow()
  expect(cmd.undo(again.undo(end))).toEqual(initial)
  expect(cmd.execute(initial)).toEqual(next)
  expect(()=>cmd.execute({...initial,timelines:[]})).toThrow()
})

describe('native Reference Clone', () => {
  it('persists one reference and independent placement through Undo, Redo and a portable reopen', () => {
    const basis = scene(appendFaceExtrude(source(), 'box', 'f0', 1, 'extrude'))
    const command = makeModelObjectCopyCommand(basis, 'model', ['box'], offset, 'reference')
    const applied = command.execute(basis), [id] = command.result.createdObjectIds
    const next = parseSceneJson(JSON.stringify(applied), true).layers[0].model3d!
    expect(object(next, id)).toMatchObject({ referenceOf: 'box', position: offset })
    expect(object(next, id).editPoly).toBeUndefined()
    expect(command.undo(applied)).toEqual(basis)
    expect(command.execute(command.undo(applied))).toEqual(applied)
    expect(evaluatePolyObject(resolvePrimitiveReference(object(next, id), next.modeling!.objects))).toEqual(evaluatePolyObject(object(next)))
  })

  it('uses one prepared occurrence for repeated axis offsets and the final undoable command', () => {
    const basis = scene()
    for (const mode of ['copy', 'reference'] as const) {
      const prepared = prepareModelObjectCopy(basis, 'model', ['box'], mode)
      const [id] = prepared.result.createdObjectIds
      const positive = prepared.command({ x: 2, y: 0, z: 0 }).execute(basis)
      const reverse = prepared.command({ x: -3, y: 0, z: 0 })
      const committed = reverse.execute(basis)
      expect(object(positive.layers[0].model3d!, id).position).toEqual({ x: 2, y: 0, z: 0 })
      expect(object(committed.layers[0].model3d!, id).position).toEqual({ x: -3, y: 0, z: 0 })
      expect(object(committed.layers[0].model3d!, id).referenceOf).toBe(mode === 'reference' ? 'box' : undefined)
      expect(object(committed.layers[0].model3d!).position).toEqual({ x: 0, y: 0, z: 0 })
      expect(reverse.undo(committed)).toEqual(basis)
    }
  })

  it('updates rendered clone geometry when the source changes and keeps detached copies independent', () => {
    const input = copyModelObjects(source(), [{ sourceId: 'box', id: 'ref' }], offset, 'reference')
    const composed = new PrimitiveScene()
    try {
      composed.configure(input.modeling, false)
      const count = () => composed.getTopology('ref')?.faces.length
      expect(count()).toBe(1)
      const next = appendFaceExtrude(input, 'box', 'f0', 1, 'change')
      composed.configure(next.modeling, false)
      expect(count()).toBe(5)
      expect(composed.getNode('ref')?.position.toArray()).toEqual([offset.x, offset.y, offset.z])
      const detached = copyModelObjects(next, [{ sourceId: 'ref', id: 'independent' }], offset)
      expect(object(detached, 'independent').referenceOf).toBeUndefined()
      expect(evaluatePolyObject(object(detached, 'independent')).mesh.faces).toHaveLength(5)
      expect(() => removeModelSceneObjects(next, { primitiveIds: ['box'], instanceIds: [] })).toThrow(/reference clones/)
      expect(removeModelSceneObjects(detached, { primitiveIds: ['box', 'ref'], instanceIds: [] }).modeling?.objects.map(item => item.id)).toEqual(['independent'])
    } finally { composed.dispose() }
  })

  it('flattens reference clones to the original owner and rejects invalid links', () => {
    const initial = copyModelObjects(source(), [{ sourceId: 'box', id: 'ref' }], offset, 'reference')
    const linked = copyModelObjects(initial, [{ sourceId: 'ref', id: 'next' }], offset, 'reference')
    expect(object(linked, 'next').referenceOf).toBe('box')
    expect(() => validateModel(updatePrimitive(linked, 'next', value => ({ ...value, referenceOf: value.id })))).toThrow(/authored mesh/)
    expect(() => validateModel(updatePrimitive(linked, 'next', value => ({ ...value, referenceOf: 'missing' })))).toThrow(/authored mesh/)
  })
})
