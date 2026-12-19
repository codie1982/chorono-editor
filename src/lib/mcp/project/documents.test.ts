import { describe, expect, it, vi } from 'vitest'
import { initHistory } from '../../editor/history'
import { newImageDocument } from '../../asset/imageDocument'
import { modelDefaults } from '../../model3d/source/modelDefaults'
import { fakeEditor } from '../__tests__/support/fakeEditor'
import { SourceDocumentTracker } from '../source/SourceDocument'
import { getCapabilities } from '../catalog'

describe('Desktop project documents', () => {
  it('reports the current revision on a blocked model switch and refuses the pre-draft grant after closing', async () => {
    const editor = fakeEditor()
    const owner = new SourceDocumentTracker()
    owner.update('main', null)
    editor.host.getSourceDocument = () => owner.read()
    try {
      const { revision, readToken } = await editor.rawCall('get_scene')
      const args = { kind: '3d', id: 'next', expectedRevision: revision, readToken }
      owner.update('main', { kind: 'model3d', targetId: 'old' })
      await expect(editor.rawCall('select_project_document', args)).rejects.toMatchObject({ code: 'SOURCE_DRAFT_ACTIVE', currentRevision: revision })
      const snapshot = await editor.rawCall('get_scene')
      expect(snapshot.modelCapacity).toMatchObject({ storedInstances: 48, activeInstances: 8 })
      expect(snapshot.readToken).toBeUndefined()
      expect(snapshot.sourceDocument.draft.targetId).toBe('old')
      owner.update('main', null)
      await expect(editor.rawCall('select_project_document', args)).rejects.toMatchObject({ code: 'SOURCE_DOCUMENT_CHANGED' })
      expect(editor.historyLength()).toBe(0)
    } finally { await editor.close() }
  })

  it('distinguishes same-name documents, reads drafts without issuing a grant and validates navigation', async () => {
    const editor = fakeEditor()
    const owner = new SourceDocumentTracker()
    owner.update('main', null)
    editor.host.getSourceDocument = () => owner.read()
    const source = editor.host.editor.getScene()
    const name = source.composition.id
    const history = initHistory({ ...source, projectModelScenes: [{ id: 'room', name, model3d: modelDefaults('mesh') }],
      assets: [{ id: 'picture', name, type: 'image', url: 'private.png', editableImage: newImageDocument(10, 10) },
        { id: 'bitmap', name, type: 'image', url: 'other.png' }] })
    editor.host.editor.getCommittedHistory = () => history
    const select = vi.fn()
    editor.host.project = { select }
    try {
      const first = await editor.rawCall('get_scene')
      const list = await editor.rawCall('list_project_documents')
      expect(list.readToken).toBeUndefined()
      expect(JSON.stringify(list)).not.toContain('private.png')
      expect(list.documents.map((row: {kind: string;id: string}) => [row.kind, row.id]))
        .toEqual([['2d', 'main'], ['3d', 'room'], ['image', 'picture']])
      expect(await editor.rawCall('list_project_documents')).toEqual(list)
      expect(select).not.toHaveBeenCalled()
      await editor.rawCall('select_project_document', { kind: '3d', id: 'room', expectedRevision: first.revision, readToken: first.readToken })
      expect(select).toHaveBeenCalledWith({ kind: '3d', id: 'room' })
      await expect(editor.call('select_project_document', { kind: 'image', id: 'room' })).rejects.toThrow('Unknown project document')
      owner.update('main', { kind: 'image', targetId: 'picture' })
      const during = await editor.rawCall('list_project_documents')
      expect(during.documents.map((row: {draft: boolean}) => row.draft)).toEqual([false, false, true])
      expect((await editor.rawCall('get_scene')).writeBlocked).toBe('SOURCE_DRAFT_ACTIVE')
      expect(select).toHaveBeenCalledTimes(1)
      expect(editor.historyLength()).toBe(0)
    } finally { await editor.close() }
  })

  it('does not turn a compatibility canvas into a real document and refuses cross-history batches', async () => {
    const editor = fakeEditor()
    const history = initHistory({ ...editor.host.editor.getScene(), implicitCanvas: true })
    editor.host.editor.getCommittedHistory = () => history
    try {
      expect(await editor.rawCall('list_project_documents')).toMatchObject({ active2DId: null, documents: [] })
      await expect(editor.call('batch_actions', { actions: [
        { name: 'create_layer', arguments: { kind: 'rect' } },
        { name: 'edit_project_2d_scene', arguments: { edit: { operation: 'create', name: 'Another' } } },
      ] })).rejects.toThrow()
      expect(editor.historyLength()).toBe(0)
    } finally { await editor.close() }
  })

  it('advertises both project operations as standalone in both profiles', async () => {
    for (const profile of ['standard', 'legacy'] as const) {
      for (const toolName of ['list_project_documents', 'select_project_document']) {
        expect(await getCapabilities(profile, { toolName })).toMatchObject({ route: 'direct', target: 'project',
          access: toolName.startsWith('list') ? 'read' : 'source', callableInBatch: false })
      }
    }
  })
})
