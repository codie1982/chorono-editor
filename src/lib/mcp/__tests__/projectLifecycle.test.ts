import { describe, expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { makeUpdateLayerCmd } from '../../editor/commands-layer'
import { fakeEditor } from './support/fakeEditor'

for (const kind of ['rect','circle','ellipse','line','star','polygon','arc','ring','text','group']) {
  describe('isolated editor: ' + kind, () => {
    /** Each case owns a broker session, revision stream, authorization and Undo stack. */
    async function withLayer(check: (editor: ReturnType<typeof fakeEditor>, id: string) => Promise<void>) {
      const editor = fakeEditor('Project QA')
      try {
        const created = await editor.call('create_layer', { kind, patch: { name: 'Initial' } })
        const id = created.addedLayerIds[0]
        expect(id).toBeTruthy()
        await check(editor, id)
      } finally { await editor.close() }
    }

    it('replays the same create only once after a transport retry', async () => {
      const editor = fakeEditor()
      try {
        const args = { kind, requestId: 'retry', patch: { name: 'One' } }
        const result = await editor.call('create_layer', args)
        expect(await editor.call('create_layer', args)).toEqual(result)
        expect((await editor.rawCall('get_scene')).scene.layers).toHaveLength(1)
        expect(editor.historyLength()).toBe(1)
      } finally { await editor.close() }
    })

    it('preserves a manual change between get_scene and a stale edit', () => withLayer(async (editor, layerId) => {
      const read = await editor.rawCall('get_scene')
      editor.host.editor.dispatchCommand(makeUpdateLayerCmd(layerId, { name: 'Hand edit' }, read.scene.layers[0]))
      await expect(editor.rawCall('patch_object', { layerId, patch: { name: 'Stale' },
        expectedRevision: read.revision, readToken: read.readToken })).rejects.toMatchObject({ code: 'SOURCE_REVISION_CONFLICT' })
      expect((await editor.rawCall('get_scene')).scene.layers[0].name).toBe('Hand edit')
      expect(editor.historyLength()).toBe(2)
    }))

    it('does not apply a captured change to a newly opened file', () => withLayer(async (editor, layerId) => {
      const read = await editor.rawCall('get_scene')
      editor.replaceDocument(emptyScene(), read.revision)
      await expect(editor.rawCall('delete_layer', { layerId, expectedRevision: read.revision,
        readToken: read.readToken })).rejects.toMatchObject({ code: 'SOURCE_DOCUMENT_CHANGED' })
      expect(editor.historyLength()).toBe(0)
    }))

    it('reads only committed state outside a pointer gesture', () => withLayer(async (editor, id) => {
      editor.setTransactionActive(true)
      await expect(editor.rawCall('get_scene')).rejects.toMatchObject({ code: 'SOURCE_EDITOR_BUSY' })
      editor.setTransactionActive(false)
      expect((await editor.rawCall('get_scene')).scene.layers[0].id).toBe(id)
    }))

    it('rejects another client’s read token', () => withLayer(async (editor, layerId) => {
      const other = editor.createClient('Secondary')
      const read = await editor.rawCall('get_scene')
      await expect(other.rawCall('delete_layer', { layerId, expectedRevision: read.revision,
        readToken: read.readToken })).rejects.toMatchObject({ code: 'SOURCE_READ_SCOPE' })
      expect(editor.historyLength()).toBe(1)
    }))

    it('undoes deletion with the original stable ID and metadata', () => withLayer(async (editor, layerId) => {
      const source = (await editor.rawCall('get_scene')).scene
      await editor.call('delete_layer', { layerId })
      expect(editor.host.editor.getScene().layers).toHaveLength(0)
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toEqual(source)
    }))

    it('restores an independent copy on Redo', () => withLayer(async (editor, layerId) => {
      await editor.call('run_script', { code: 'scene.clone(scene.get(' + JSON.stringify(layerId) + '), 1)' })
      const copied = editor.host.editor.getScene()
      expect(new Set(copied.layers.map(layer => layer.id)).size).toBe(2)
      await editor.call('undo')
      expect(editor.host.editor.getScene().layers.map(layer => layer.id)).toEqual([layerId])
      await editor.call('redo')
      expect(editor.host.editor.getScene()).toEqual(copied)
    }))

    it('keeps the layer transform across a native opacity change', () => withLayer(async (editor, layerId) => {
      const layer = editor.host.editor.getScene().layers[0]
      await editor.call('patch_object', { layerId, patch: { opacity: 0.25 } })
      expect((await editor.rawCall('get_scene')).scene.layers[0]).toMatchObject({ id: layerId, opacity: 0.25, transform: layer.transform })
      await editor.call('undo')
      expect(editor.host.editor.getScene().layers[0]).toEqual(layer)
    }))

    it('binds a QuickJS dry run to its single apply step', () => withLayer(async (editor, id) => {
      const code = 'const layer = scene.add(' + JSON.stringify(kind) + '); layer.set({name:"Script copy"})'
      const plan = await editor.call('run_script', { code, dryRun: true })
      expect(editor.historyLength()).toBe(1)
      await editor.rawCall('apply_script_plan', { planId: plan.planId, expectedRevision: plan.revision, readToken: plan.readToken })
      expect(editor.host.editor.getScene().layers.map(layer => layer.name)).toContain('Script copy')
      expect(editor.historyLength()).toBe(2)
      await editor.call('undo')
      expect(editor.host.editor.getScene().layers.map(layer => layer.id)).toEqual([id])
    }))
  })
}
