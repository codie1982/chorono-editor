import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyScene, newRectLayer } from '../../defaults'
import { animatedModelBytes, facialModelBytes } from '../../model3d/__tests__/animatedModel'
import { modelAssetService } from '../../model3d/resources/ModelAssetService'
import { newModelLayer } from '../../model3d/source/modelDefaults'
import { fakeEditor } from './support/fakeEditor'

beforeEach(() => vi.stubGlobal('ProgressEvent', class extends Event {
  constructor(type: string, init: object) { super(type); Object.assign(this, init) }
}))
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); modelAssetService.clearIdle() })

/** Expose the same self-contained glTF through two independent source owners.
 * Only the boxed owner uses the supplied scene start time in milliseconds. */
function rigEditor(source = animatedModelBytes(true), startMs = 0) {
  const editor = fakeEditor()
  const layer = { ...newModelLayer('box', 'rigAsset'), startMs }
  const bytes = Buffer.from(source).toString('base64')
  editor.replaceDocument({
    ...emptyScene(),
    assets: [{ id: 'rigAsset', name: 'Character', type: 'model3d', url: `data:model/gltf+json;base64,${bytes}` }],
    layers: [layer],
    projectModelScenes: [{ id: 'projectModel', name: 'Project rig', model3d: layer.model3d! }],
  })
  return editor
}

const ik = { tipId: 'n4', targetOffset: { x: -.35, y: 0, z: .3 },
  poleOffset: { x: 0, y: 0, z: 1 }, influence: .8 }
const primary = { ownerId: 'box', instanceId: 'primary' }
const project = { ...primary, ownerId: 'projectModel' }

it('exposes a movable Point helper via QuickJS and restores its coordinates with Undo', async () => {
  const editor = rigEditor()
  try {
    const position = {x:0,y:1,z:2}
    await editor.call('run_script',{code:`scene.model.editWire({ownerId:"box",edit:{operation:"add_point",id:"focus",name:"Focus",position:{x:0,y:1,z:2}}})`})
    const points = async () => JSON.parse((await editor.call('run_script',{code:'scene.model.wires({ownerId:"box"})'})).content).points
    expect(await points()).toMatchObject([{id:'focus',position}])
    await editor.call('edit_model3d_wire',{ownerId:'box',edit:{operation:'move_point',id:'focus',position:{...position,x:1}}})
    expect(await points()).toMatchObject([{position:{x:1}}])
    await editor.call('undo')
    expect(await points()).toMatchObject([{position}])
  } finally { await editor.close() }
})

it.each([primary, project])('checks Point parents before any Look At link on $ownerId', async address => {
  const editor = rigEditor()
  try {
    const { assetRevision } = await editor.call('inspect_model3d_ik', address)
    await editor.call('set_model3d_ik', { ...address, assetRevision, ik })
    const { ownerId, instanceId } = address
    const position = { x: 0, y: 1, z: 2 }
    await editor.call('edit_model3d_wire', { ownerId, edit: { operation: 'add_point', id: 'focus', name: 'Focus', position } })
    const attach = (nodeId: string) => ({ ownerId,
      edit: { operation: 'point_space', id: 'focus', position, parent: { instanceId, nodeId } } })
    const before = editor.host.editor.getScene()
    const history = editor.historyLength()
    await expect(editor.call('edit_model3d_wire', attach('n999999'))).rejects.toThrow(/linked node is missing/)
    await expect(editor.call('run_script', { code: 'scene.model.editWire(' + JSON.stringify(attach('n999999')) + ')' }))
      .rejects.toThrow(/linked node is missing/)
    expect(editor.host.editor.getScene()).toEqual(before)
    expect(editor.historyLength()).toBe(history)
    await editor.call('edit_model3d_wire', attach('n2'))
    expect(editor.historyLength()).toBe(history + 1)
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(before)
  } finally { await editor.close() }
})

it('binds a prepared imported bone, rejects its own descendant and restores the binding with Undo', async () => {
  const editor = rigEditor()
  try {
    const {assetRevision} = await editor.call('inspect_model3d_ik',primary)
    await editor.call('set_model3d_ik',{...primary,assetRevision,ik})
    const source = {instanceId:'primary',nodeId:'n2'}, target = {instanceId:'@scene',nodeId:'focus'}
    const edit = (edit:object) => editor.call('edit_model3d_wire',{ownerId:'box',edit})
    const read = async () => JSON.parse((await editor.call('run_script',{code:'scene.model.wires({ownerId:"box"})'})).content).lookAt
    await edit({operation:'add_point',id:'focus',name:'Focus',position:{x:0,y:1,z:2}})
    const settings = { weight:.25, limits:{yaw:25,pitch:15}, up:'+Y' }
    const request = {ownerId:'box',edit:{operation:'look_at',sources:[source],target,axis:'+Z',settings}}
    await editor.call('run_script',{code:'scene.model.editWire('+JSON.stringify(request)+')'})
    expect(await read()).toMatchObject([{source:{...source,revision:assetRevision},target,...settings}])
    await expect(edit({operation:'point_space',id:'focus',parent:{...source,nodeId:'n4'},position:{x:0,y:0,z:1}})).rejects.toThrow(/descendant/)
    await expect(edit({...request.edit,target:{...source,nodeId:'n4'}})).rejects.toThrow(/descendant/)
    await edit({operation:'unlink_look_at',source})
    expect(await read()).toEqual([])
    await editor.call('undo')
    expect(await read()).toHaveLength(1)
  } finally { await editor.close() }
})

describe('read-only face inspection', () => {
  it('pages the decoded inventory and samples the addressed layer at scene time in MCP and QuickJS', async () => {
    const editor = rigEditor(facialModelBytes(), 250)
    try {
      const first = await editor.rawCall('inspect_model3d_face', { ...project, limit: 1 })
      expect(first).toMatchObject({ ...project, revision: 0, nextOffset: 1, boneCount: 5, morphCount: 4 })
      const { assetRevision, nextOffset: offset } = first
      const page = await editor.rawCall('inspect_model3d_face', { ...project, offset, assetRevision })
      expect(page).toMatchObject({ roles: first.roles, offset, nextOffset: null, revision: 0 })
      await expect(editor.rawCall('inspect_model3d_face', { ...project, offset, assetRevision: '0'.repeat(64) }))
        .rejects.toThrow(/revision/i)
      await expect(editor.rawCall('inspect_model3d_face', { ...project, instanceId: 'absent' }))
        .rejects.toThrow(/instance/i)
      expect(editor.historyLength()).toBe(0)
      const morphs = Object.fromEntries(['eyeBlink.L', 'eyeBlink.R', 'mouthSmile.L', 'mouthSmile.R']
        .map((role, index) => [role, { nodeId: 'n0', index }]))
      await editor.call('edit_model3d_character', { ...primary, assetRevision, edit: {
        kind: 'bind_face', jaw: { nodeId: 'n1', axis: 'x', degrees: 25 }, morphs,
        eyes: { leftId: 'n2', rightId: 'n3', horizontal: { axis: 'y', degrees: 30 }, vertical: { axis: 'x', degrees: 20 } },
      } })
      await editor.call('edit_model3d_animation', { ownerId: 'box', edit: { operation: 'create_clip', clipId: 'smile', durationMs: 1000 } })
      await editor.call('edit_model3d_animation', { ownerId: 'box', edit: { operation: 'upsert_keys', clipId: 'smile',
        property: 'model3d.content.instances.primary.face.values.mouthSmile.L',
        keys: [{ timeMs: 0, value: 0 }, { timeMs: 1000, value: 1 }] } })
      const input = { ...primary, timeMs: 750 }
      const scene = structuredClone(editor.host.editor.getScene())
      const read = await editor.rawCall('inspect_model3d_face', input)
      expect(read.roles.filter((role: { status: string }) => role.status === 'ready')).toHaveLength(7)
      expect(read.roles).toContainEqual(expect.objectContaining({ role: 'mouthSmile.L', writer: 'clip', value: .5 }))
      expect(read.roles).toContainEqual(expect.objectContaining({ role: 'jawOpen', writer: 'base', value: 0 }))
      const scripted = await editor.call('run_script', { code: 'scene.model.face(' + JSON.stringify(input) + ')' })
      expect(scripted).toMatchObject({ ...read, commandCount: 0 })
      expect((await editor.rawCall('inspect_model3d_face', project)).roles).toEqual(first.roles)
      expect(editor.historyLength()).toBe(3)
      expect(editor.host.editor.getScene()).toEqual(scene)
    } finally { await editor.close() }
  })

  it('rejects a stale read when the scene changes while the inventory is loading', async () => {
    const editor = rigEditor()
    try {
      const acquire = modelAssetService.acquire.bind(modelAssetService)
      vi.spyOn(modelAssetService, 'acquire').mockImplementationOnce(async (...args) => {
        const lease = await acquire(...args)
        editor.host.editor.dispatchCommand({
          label: 'Other edit', execute: s => ({ ...s, layers: s.layers.map(l => ({ ...l, opacity: .5 })) }), undo: s => s,
        })
        return lease
      })
      await expect(editor.rawCall('inspect_model3d_face', primary)).rejects.toMatchObject({ code: 'SOURCE_REVISION_CONFLICT' })
      expect(editor.historyLength()).toBe(1)
      expect(editor.host.editor.getScene().layers[0].opacity).toBe(.5)
    } finally { await editor.close() }
  })
})

describe('authored 3D IK through the editor bridge', () => {
  it('discovers real bone ids and commits, restores and removes one targeted rig', async () => {
    const editor = rigEditor()
    try {
      const read = await editor.call('inspect_model3d_ik', project)
      expect(read).toMatchObject({ revision: 0, ik: null,
        chains: [{ name: 'Tip', rootId: 'n2', middleId: 'n3', tipId: 'n4' }] })
      expect(editor.historyLength()).toBe(0)
      const write = { ...project, assetRevision: read.assetRevision, ik }
      await expect(editor.rawCall('set_model3d_ik', write)).rejects.toMatchObject({ code: 'EXPECTED_REVISION_REQUIRED' })
      await expect(editor.call('set_model3d_ik', write)).resolves.toMatchObject({ revision: 1, changed: true })
      expect(editor.historyLength()).toBe(1)
      expect(await editor.call('inspect_model3d_ik', project)).toMatchObject({ ik: { ...ik, chainLength: 2, rootId: 'n2', middleId: 'n3' } })
      expect(editor.host.editor.getScene().layers[0].model3d?.version).toBe(1)

      await editor.call('undo')
      expect(await editor.call('inspect_model3d_ik', project)).toMatchObject({ ik: null })
      await editor.call('redo')
      expect(await editor.call('inspect_model3d_ik', project)).toMatchObject({ ik })
      await expect(editor.call('set_model3d_ik', { ...write, ik: null })).resolves.toMatchObject({ changed: true })
      expect(await editor.call('inspect_model3d_ik', project)).toMatchObject({ ik: null })
      const revision = editor.host.editor.getRevision()
      await expect(editor.call('set_model3d_ik', { ...write, ik: null })).resolves.toMatchObject({ revision, changed: false })
      expect(editor.host.editor.getRevision()).toBe(revision)
    } finally { await editor.close() }
  })

  it('rejects stale revision, non-bone tips and a scene change during decode', async () => {
    const editor = rigEditor()
    try {
      const read = await editor.call('inspect_model3d_ik', primary)
      const write = { ...primary, assetRevision: read.assetRevision, ik }
      await expect(editor.call('set_model3d_ik', { ...write, assetRevision: '0'.repeat(64) })).rejects.toThrow(/revision changed/)
      await expect(editor.call('set_model3d_ik', { ...write, ik: { ...ik, tipId: 'n0' } })).rejects.toThrow(/two-bone/)
      expect(editor.historyLength()).toBe(0)
      const acquire = modelAssetService.acquire.bind(modelAssetService)
      vi.spyOn(modelAssetService, 'acquire').mockImplementationOnce(async (...args) => {
        const lease = await acquire(...args)
        editor.host.editor.dispatchCommand({
          label: 'Other edit', execute: s => ({ ...s, layers: s.layers.map(l => ({ ...l, opacity: .5 })) }), undo: s => s,
        })
        return lease
      })
      await expect(editor.call('set_model3d_ik', write)).rejects.toMatchObject({ code: 'SOURCE_REVISION_CONFLICT' })
      expect(editor.host.editor.getScene().layers[0]).toMatchObject({ opacity: .5, model3d: { version: 1 } })
      await expect(editor.call('set_model3d_ik', write)).resolves.toMatchObject({ changed: true, revision: 2 })
      expect(editor.host.editor.getScene().layers[0]).toMatchObject({ opacity: .5, model3d: { version: 3 } })
      expect(await editor.call('inspect_model3d_ik', project)).toMatchObject({ ik: null })
    } finally { await editor.close() }
  })

  it('reads the authored pose driver without exposing a pose mutation through the IK tool', async () => {
    const editor = rigEditor()
    try {
      const input = await editor.call('inspect_model3d_ik', project)
      expect(input.poseDriver).toBeNull()
      await editor.call('set_model3d_ik', { ...project, assetRevision: input.assetRevision, ik })
      const scene = editor.host.editor.getScene()
      const owner = scene.projectModelScenes![0]
      const primary = owner.model3d.content!.instances.primary
      const poseDriver = {
        version: 1 as const, assetRevision: input.assetRevision, hold: 1, holdPosition: .5, samples: [],
        measurement: { rootId: 'n2', middleId: 'n3', referenceId: 'n2',
          referenceDirection: { x: 0, y: -1, z: 0 }, startDegrees: 90, endDegrees: 35 },
      }
      editor.replaceDocument({ ...scene, projectModelScenes: [{ ...owner, model3d: { ...owner.model3d,
        content: { ...owner.model3d.content!, instances: { primary: { ...primary, poseDriver } } },
      } }] })
      const inspection = await editor.call('inspect_model3d_ik', project)
      expect(inspection.poseDriver).toEqual(poseDriver)
      expect(inspection.poseDriver).not.toHaveProperty('angleDegrees')
      expect(editor.historyLength()).toBe(0)
      await expect(editor.call('set_model3d_ik', { ...project, assetRevision: input.assetRevision, ik, poseDriver }))
        .rejects.toThrow(/additional properties/i)
    } finally { await editor.close() }
  })
})

describe('character tools with a decoded skinned asset', () => {
  it('roundtrips skin weights through QuickJS and MCP without the deferred batch operation',async()=>{
    const editor=rigEditor(facialModelBytes())
    try{
      const {assetRevision,weightedMeshes}=await editor.call('get_model3d_character',primary)
      const {nodeId,meshId,joints}=weightedMeshes[0]
      const change={kind:'set_weights',nodeId,meshId,first:0,last:0,boneId:joints[2],weight:.25}
      await editor.call('edit_model3d_character',{...primary,assetRevision,edit:change})
      const models=()=>editor.host.editor.getScene().layers[0].model3d!.content!.instances
      const before=structuredClone(models())
      await expect(editor.call('run_script', {
        code: "scene.model.duplicate({layerId:'box',sourceKind:'instance',objectIds:['primary'],count:2})",
      })).rejects.toThrow(/not a function|undefined/i)
      expect(models()).toEqual(before)
      const reset = { kind: 'reset_weights', nodeId, meshId, first: 0, last: 0 }
      const request = { ...primary, assetRevision, edit: reset }
      await editor.call('run_script', { code: 'scene.model.editCharacter(' + JSON.stringify(request) + ')' })
      expect(models().primary.skinWeights).toBeUndefined()
      await editor.call('undo')
      expect(models()).toEqual(before)
      await editor.call('redo')
      expect(models().primary.skinWeights).toBeUndefined()
      expect(Object.keys(models())).toEqual(['primary'])
    }finally{await editor.close()}
  })
  it('validates bindings, captures only the face and samples keys without changing body motion', async () => {
    const editor = rigEditor()
    try {
      const read = (timeMs = 0) => editor.call('get_model3d_character', { ...primary, timeMs })
      const { assetRevision, morphs, roles } = await read()
      expect(roles).toEqual([])
      const script = (method: string, input: object) => editor.call('run_script', {
        code: 'scene.model.' + method + '(' + JSON.stringify({ ...primary, ...input }) + ')' })
      const inventory = await script('character', {})
      expect(inventory.assetRevision).toBe(assetRevision)
      const edit = (edit: object) => editor.call('edit_model3d_character', { ...primary, assetRevision, edit })
      const { nodeId, index } = morphs[0]
      await expect(edit({ kind: 'bind_face', morphs: { 'eyeBlink.L': { nodeId, index: 999 } } })).rejects.toThrow()
      await edit({ kind: 'bind_face', jaw: { nodeId: 'n4', axis: 'x', degrees: 22 }, morphs: { 'eyeBlink.L': { nodeId, index } } })
      const blink = 'eyeBlink.L'
      await edit({ kind: 'pose', values: { [blink]: 1, jawOpen: .7 } })
      await edit({ kind: 'save_pose', name: 'Blink', mask: [blink] })
      await script('editCharacter', { assetRevision, edit: { kind: 'neutral' } })
      expect((await read()).face.values).toMatchObject({ [blink]: 0, jawOpen: 0 })
      await editor.call('undo')
      expect((await read()).face.values.jawOpen).toBe(.7)
      await editor.call('redo')
      const poseId = (await read()).poses[0].id
      await edit({kind:'pose',values:{[blink]:.2,jawOpen:.6}})
      await expect(edit({kind:'apply_pose',poseId,mask:[blink,'eyeBlink.R'],weight:.5})).rejects.toThrow(/Bind/)
      expect((await read()).face.values).toMatchObject({[blink]:.2,jawOpen:.6})
      await script('editCharacter',{assetRevision,edit:{kind:'apply_pose',poseId,mask:[blink],weight:.5}})
      expect((await read()).face.values[blink]).toBeCloseTo(.6)
      expect((await read()).face.values.jawOpen).toBe(.6)
      await edit({kind:'neutral'})
      await edit({ kind: 'apply_pose', poseId })
      expect((await read()).face.values).toMatchObject({ [blink]: 1, jawOpen: 0 })
      const animate = (edit: object) => editor.call('edit_model3d_animation', { ownerId: 'box', edit: { clipId: 'act', ...edit } })
      await animate({ operation: 'create_clip', durationMs: 1000 })
      const key = (property: string, value: number) => animate({ operation: 'upsert_keys', property,
        keys: [{ timeMs: 0, value: 0 }, { timeMs: 1000, value }] })
      await key('model3d.position.x', 2)
      await key('model3d.content.instances.primary.face.values.' + blink, 1)
      await key('model3d.content.instances.primary.face.values.jawOpen', .6)
      expect((await read(500)).face.values).toMatchObject({ [blink]: .5, jawOpen: .3 })
      expect((await read(1000)).face.values).toMatchObject({ [blink]: 1, jawOpen: .6 })
      await animate({operation:'note',id:'bilabial',label:'B',timeMs:500})
      const speech = {operation:'speech_notes',instanceId:'primary',poseId,mask:[blink],letter:'M',weight:.5}
      await animate(speech)
      expect((await read(500)).face.values).toMatchObject({[blink]:.75,jawOpen:.3})
      await expect(animate(speech)).rejects.toThrow(/protected/)
      await editor.call('undo')
      expect((await read(500)).face.values[blink]).toBeCloseTo(.5)
      await editor.call('undo')
      const address = { ...primary, assetRevision, rate: 24 }
      await expect(editor.call('export_model3d_character', { ...address, assetRevision: 'old' })).rejects.toThrow()
      const preview = await script('package', address)
      expect(preview).toMatchObject({ excludedTracks: 1, poses: 1, rate: 24 })
      expect(preview.data).toBeUndefined()
      const folder = await mkdtemp(join(tmpdir(), 'character-package-'))
      vi.stubEnv('CHORONO_MCP_PROJECT_DIR', folder)
      const save = async () => {
        try {
          const result = await editor.call('export_model3d_character', { ...address, write: true, name: 'Actor' })
          expect(result.data).toBeUndefined()
          await expect(editor.call('export_model3d_character', { ...address, write: true, name: 'Actor' })).rejects.toThrow()
          return JSON.parse(await readFile(result.path, 'utf8'))
        } finally {
          vi.unstubAllEnvs()
          await rm(folder, { recursive: true, force: true })
        }
      }
      const file = await save()
      expect(file.baked.clips).toHaveLength(1)
      expect(file.editable.projectModelScenes[0].model3d.animation.clips[0].tracks).toHaveLength(2)
      expect(editor.host.editor.getScene().layers[0].model3d!.animation!.clips[0].tracks).toHaveLength(3)
    } finally { await editor.close() }
  })

  it('creates a separate input, links it in Wire Parameters and supports QuickJS, undo and ownership',async()=>{
    const editor = rigEditor()
    try {
      const read = ()=>editor.call('get_model3d_character',primary)
      const {assetRevision,morphs} = await read()
      const edit = (edit:object)=>editor.call('edit_model3d_character',{...primary,assetRevision,edit})
      const {nodeId,index} = morphs[0]
      await edit({kind:'bind_face',morphs:{'eyeBlink.L':{nodeId,index}}})
      const id = 'input_1234567890abcdef1234567890abcdef'
      await edit({kind:'face_input',id,control:'slider',name:'Test closure',value:.6})
      const y = 'input_abcdef0123456789abcdef0123456789'
      await edit({kind:'face_input',id:y,control:'slider',name:'Vertical',value:.2})
      const rows = [{input:id,y}]
      const layout = {...primary,assetRevision,edit:{kind:'face_board',rows}}
      await editor.call('run_script',{code:'scene.model.editCharacter('+JSON.stringify(layout)+')'})
      expect((await read()).face.board).toEqual(rows)
      await expect(edit({kind:'face_board',rows:[...rows,{input:id}]})).rejects.toThrow(/distinct/)
      await edit({kind:'bind_face',morphs:{'eyeBlink.L':{nodeId,index}}})
      expect((await read()).face.board).toEqual(rows)
      expect((await read()).face.values['eyeBlink.L']).toBe(0)
      const prefix = 'model3d.content.instances.primary.face.values.'
      const connection = {id:'testBlink',source:prefix+id,target:prefix+'eyeBlink.L',multiplier:1,offset:0,enabled:true}
      const request = {ownerId:'box',edit:{operation:'upsert',connection}}
      await editor.call('run_script',{code:'scene.model.editWire('+JSON.stringify(request)+')'})
      const list = await editor.call('run_script',{code:'scene.model.wires({ownerId:"box"})'})
      expect(JSON.parse(list.content).connections).toContainEqual(connection)
      expect((await read()).face.values['eyeBlink.L']).toBe(.6)
      await expect(edit({kind:'pose',values:{'eyeBlink.L':.2}})).rejects.toThrow(/Wire/)
      await editor.call('undo')
      expect((await read()).face.values['eyeBlink.L']).toBe(0)
      await editor.call('redo')
      expect((await read()).face.values['eyeBlink.L']).toBe(.6)
      await editor.call('edit_model3d_wire',{ownerId:'box',edit:{operation:'remove',id:connection.id}})
      await edit({kind:'remove_face_endpoint',id})
      expect((await read()).face.values[id]).toBeUndefined()
      expect((await read()).face.board).toEqual([{input:y}])
    } finally {await editor.close()}
  })

  it('keeps authored 2D motion through QuickJS, samples it in MCP and restores the original on Undo',async()=>{
    // The media lease requests a canvas even for geometry-only inspection.
    // No rasterization is allowed here. Exercise the real decoder and projection.
    vi.stubGlobal('document',{createElement:(name:string)=>{
      if (name!=='canvas') throw Error('Unexpected DOM access')
      return {getContext:(kind:string)=>kind==='2d'?{}:null}
    }})
    const editor=rigEditor(facialModelBytes())
    try {
      const scene=editor.host.editor.getScene()
      const follower=newRectLayer()
      follower.transform={...follower.transform,x:72,y:65}
      editor.replaceDocument({...scene,layers:[...scene.layers,follower]})
      const read=()=>editor.call('get_model3d_character',{...primary,timeMs:500})
      const {assetRevision}=await read()
      const request={...primary,assetRevision,edit:{kind:'attach',layerId:follower.id,jointId:'n1',
        socket:{x:0,y:0,z:0},keepMotion:true}}
      await editor.call('run_script',{code:'scene.model.editCharacter('+JSON.stringify(request)+')'})
      const result=(await read()).followers[0]
      expect(result.link.xyMode).toBe('motion')
      expect(result.position.x).toBeCloseTo(72)
      expect(result.position.y).toBeCloseTo(65)
      await editor.call('undo')
      expect((await read()).followers).toEqual([])
      await editor.call('edit_model3d_character',{...request,edit:{...request.edit,keepMotion:false,keepTimeMs:500}})
      expect((await read()).followers[0].position.x).toBeCloseTo(72)
    } finally {await editor.close()}
  })

  it('poses brow and cheek targets independently through MCP and reads them in QuickJS', async () => {
    const editor = rigEditor(facialModelBytes())
    try {
      const { assetRevision, morphs } = await editor.call('get_model3d_character', project)
      const { nodeId, index } = morphs[0]
      const edit = (edit: object) => editor.call('edit_model3d_character', { ...project, assetRevision, edit })
      await edit({ kind:'bind_face',morphs:{
        'browRaise.L':{nodeId,index},'cheekPuff.R':{nodeId:morphs[1].nodeId,index:morphs[1].index},
      } })
      await edit({kind:'pose',values:{'browRaise.L':.25,'cheekPuff.R':.75}})
      expect((await editor.call('get_model3d_character',project)).face.values)
        .toMatchObject({'browRaise.L':.25,'cheekPuff.R':.75})
      await expect(edit({kind:'pose',values:{'cheekPuff.R':1.01}})).rejects.toThrow()
      const report = await editor.call('run_script',{code:'scene.model.face('+JSON.stringify(project)+')'})
      expect(report.roles).toContainEqual(expect.objectContaining({role:'cheekPuff.R',value:.75}))
    } finally {await editor.close()}
  })

  it('keeps visemes and a sampled joint driver local to the project owner', async () => {
    const editor = rigEditor()
    try {
      const { assetRevision, morphs } = await editor.call('get_model3d_character', project)
      const { nodeId, index } = morphs[0]
      const edit = (edit: object) => editor.call('edit_model3d_character', { ...project, assetRevision, edit })
      await edit({ kind: 'bind_face', morphs: { 'viseme.AA': { nodeId, index } } })
      await edit({ kind: 'pose', values: { 'viseme.AA': .8 } })
      await edit({ kind: 'driver', measurement: { rootId: 'n2', middleId: 'n3', referenceId: 'n1',
        referenceDirection: { x: 0, y: -1, z: 0 }, startDegrees: 0, endDegrees: 90 }, hold: 0, holdPosition: 0,
        samples: [{ position: 0, joints: { n4: { kind: 'quaternion', x: 0, y: 0, z: 0, w: 1 } } },
          { position: 1, joints: { n4: { kind: 'quaternion', x: 0, y: 0, z: 1, w: 0 } } }] })
      const sample = await editor.call('get_model3d_character', { ...project, driverAngle: 45 })
      expect(sample.face.values['viseme.AA']).toBe(.8)
      expect(sample.response.joints.n4.z).toBeCloseTo(Math.SQRT1_2)
      expect((await editor.call('get_model3d_character', primary)).driver).toBeNull()
      await edit({ kind: 'clear_driver' })
      await edit({ kind: 'clear_face' })
      expect(await editor.call('get_model3d_character', project)).toMatchObject({ driver: null, face: null })
    } finally { await editor.close() }
  })
})

it('preflights a raw rig and round-trips contact edits without losing the pose', async () => {
  const editor=rigEditor()
  try {
    const {assetRevision}=await editor.call('inspect_model3d_ik',primary)
    const address={...primary,assetRevision}
    const result=await editor.call('export_model3d_character',{...address,rate:24})
    expect(result.nodes).toBeGreaterThan(0)
    expect(editor.historyLength()).toBe(0)
    const plant={mode:'plant',id:'left',anchor:{x:0,y:-1,z:0},sole:.05,startMs:100,endMs:300,releaseMs:50,weight:.9}
    const save=(contacts?:object[])=>editor.call('set_model3d_ik',{...address,ik:{...ik,...(contacts&&{contacts})}})
    await save([plant])
    const orient={...address,ik:{...ik,contacts:[{...plant,preserveOrientation:true}]}}
    await editor.call('run_script',{code:'scene.model.setIk('+JSON.stringify(orient)+')'})
    expect((await editor.call('inspect_model3d_ik',primary)).ik.contacts).toEqual(orient.ik.contacts)
    await expect(save([{...plant,preserveOrientation:1}])).rejects.toThrow()
    await editor.call('undo')
    expect((await editor.call('inspect_model3d_ik',primary)).ik.contacts).toEqual([plant])
    await expect(save([{...plant,propId:'gone'}])).rejects.toThrow()
    await save()
    expect((await editor.call('inspect_model3d_ik',primary)).contactCues).toEqual([{id:'left',timeMs:100}])
    await save([])
    expect((await editor.call('get_model3d_character',primary)).contactCues).toEqual([])
  } finally {await editor.close()}
})
