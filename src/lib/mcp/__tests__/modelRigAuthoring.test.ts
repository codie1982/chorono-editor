import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyScene } from '../../defaults'
import { animatedModelBytes } from '../../model3d/__tests__/animatedModel'
import { modelAssetService } from '../../model3d/resources/ModelAssetService'
import { newModelLayer } from '../../model3d/source/modelDefaults'
import { fakeEditor } from './support/fakeEditor'

beforeEach(() => vi.stubGlobal('ProgressEvent', class extends Event {
  constructor(type: string, init: object) { super(type); Object.assign(this, init) }
}))
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); modelAssetService.clearIdle() })

/** Each owner shares the same real self-contained glTF. Editing one must leave
 * the other owner's authoring source and the 2D layer transform intact. */
function rigEditor() {
  const editor = fakeEditor()
  const layer = newModelLayer('box', 'rigAsset')
  const bytes = Buffer.from(animatedModelBytes(true)).toString('base64')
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
      await edit({ kind: 'apply_pose', poseId: (await read()).poses[0].id })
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
    await expect(save([{...plant,propId:'gone'}])).rejects.toThrow()
    await save()
    expect((await editor.call('inspect_model3d_ik',primary)).contactCues).toEqual([{id:'left',timeMs:100}])
    await save([])
    expect((await editor.call('get_model3d_character',primary)).contactCues).toEqual([])
  } finally {await editor.close()}
})
