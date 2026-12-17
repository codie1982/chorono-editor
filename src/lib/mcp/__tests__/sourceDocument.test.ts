import { describe, expect, it } from 'vitest'
import { callEditorTool } from '../broker'
import { getToolCatalog } from '../catalog'
import { SourceDocumentTracker } from '../source/SourceDocument'
import { fakeEditor } from './support/fakeEditor'

/** Real broker, single-use grants and browser dispatch over isolated editor histories. */
function desktop() {
  const editor = fakeEditor()
  const tracker = new SourceDocumentTracker()
  tracker.update('canvas-1', null)
  editor.host.getSourceDocument = () => tracker.read()
  return { ...editor, tracker }
}

describe('MCP draft and scene history ownership', () => {
  it('keeps two clients and two sessions distinct at identical scene IDs and revisions', async () => {
    const first = desktop(), second = desktop()
    try {
      const read = await first.rawCall('get_scene')
      const grant = { readToken: read.readToken, expectedRevision: read.revision }
      const args = { ...grant, kind: 'rect' }
      await expect(callEditorTool('create_layer', { ...args, sessionId: second.paired.id }, first.identity))
        .rejects.toMatchObject({ code: 'SOURCE_READ_SCOPE' })
      await expect(callEditorTool('create_layer', { ...args, sessionId: first.paired.id }, second.identity))
        .rejects.toMatchObject({ code: 'SOURCE_READ_SCOPE' })
      const catalog = await getToolCatalog('standard')
      first.tracker.update('canvas-1', { kind: 'image', targetId: 'image-1' })
      const actions = [{ name: 'create_layer', arguments: { kind: 'rect' } },
        { name: 'create_layer', arguments: { kind: 'model3d' } }]
      await expect(first.rawCall('batch_actions', { ...grant, actions }))
        .rejects.toMatchObject({ code: 'SOURCE_DRAFT_ACTIVE' })
      expect(await getToolCatalog('standard')).toEqual(catalog)
      expect(first.historyLength()).toBe(0)
      expect(second.historyLength()).toBe(0)
      await second.call('create_layer', { kind: 'rect' })
      expect(second.historyLength()).toBe(1)
      expect(first.host.editor.getScene().layers).toHaveLength(0)
    } finally { await Promise.all([first.close(), second.close()]) }
  })

  it('reads the committed scene and never lends source authority to a separate draft', async () => {
    const editor = desktop()
    try {
      const before = await editor.rawCall('get_scene')
      const edit = { kind: 'rect', expectedRevision: before.revision, readToken: before.readToken }
      editor.tracker.update('canvas-1', { kind: 'image', targetId: 'texture' })
      const whileEditing = await editor.rawCall('get_scene')
      expect(whileEditing).toMatchObject({ sourceDocument: { history: 'scene', sceneId: 'canvas-1',
        draft: { kind: 'image', targetId: 'texture' } }, writeBlocked: 'SOURCE_DRAFT_ACTIVE' })
      expect(whileEditing.readToken).toBeUndefined()
      await expect(editor.rawCall('create_layer', edit)).rejects.toMatchObject({ code: 'SOURCE_DRAFT_ACTIVE' })
      editor.tracker.update('canvas-1', null)
      await expect(editor.rawCall('create_layer', edit)).rejects.toMatchObject({ code: 'SOURCE_DOCUMENT_CHANGED' })
      expect(editor.historyLength()).toBe(0)
      await editor.call('create_layer', { kind: 'rect' })
      expect(editor.historyLength()).toBe(1)
    } finally { await editor.close() }
  })

  it('rechecks ownership at the browser when a 3D draft opens after broker admission', async () => {
    const editor = desktop()
    try {
      editor.interceptJobs(job => {
        if (job.method === 'batch_actions') editor.tracker.update('canvas-1', { kind: 'model3d', targetId: 'Cube' })
      })
      await expect(editor.call('batch_actions', { actions: [{ name: 'create_layer', arguments: { kind: 'rect' } }] }))
        .rejects.toMatchObject({ code: 'SOURCE_DRAFT_ACTIVE' })
      expect(editor.historyLength()).toBe(0)
    } finally { await editor.close() }
  })

  it('rejects a cross-history plan even at equal revision, then applies once on a stable owner', async () => {
    const editor = desktop()
    try {
      const prepare = () => editor.call('run_script', { code: "scene.add('rect')", dryRun: true })
      const apply = (plan: {planId: string; revision: number; readToken: string}) => editor.rawCall('apply_script_plan',
        { planId: plan.planId, expectedRevision: plan.revision, readToken: plan.readToken })
      const stale = await prepare()
      editor.tracker.update('canvas-2', null)
      await expect(apply(stale)).rejects.toMatchObject({ code: 'SOURCE_DOCUMENT_CHANGED' })
      const fresh = await prepare()
      editor.tracker.update('canvas-2', null)
      await apply(fresh)
      await expect(apply(fresh)).rejects.toThrow()
      expect(editor.historyLength()).toBe(1)
    } finally { await editor.close() }
  })
})
