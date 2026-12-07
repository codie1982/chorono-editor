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
