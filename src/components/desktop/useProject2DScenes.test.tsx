import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { useEditorState } from '@/app/hooks/useEditorState'
import { emptyScene } from '@/lib/defaults'
import { SourceDocumentTracker } from '@/lib/mcp/source/SourceDocument'
import { fakeEditor } from '@/lib/mcp/__tests__/support/fakeEditor'
import { validateToolCall } from '@/lib/mcp/catalog'
import { project2DPlayhead, type Project2DEdit } from '@/lib/editor/session/Project2DWorkspace'
import { useProject2DScenes } from './useProject2DScenes'

vi.mock('@/lib/toast/toast', () => ({ toast: { success: () => 'notice', dismiss: vi.fn(), error: vi.fn() } }))
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

/** Pair the broker with the actual history and organizer hooks. No real desktop
 * window is required. Only the toast service and its timer host are stubbed. */
it('publishes, switches, renames, duplicates and restores scenes without merging their histories', async () => {
  vi.stubGlobal('window', { setTimeout, clearTimeout })
  const bridge = fakeEditor(), source = emptyScene(), tracker = new SourceDocumentTracker()
  const host = bridge.host
  let root!: ReactTestRenderer
  function Host() {
    const editor = useEditorState(source)
    const scenes = useProject2DScenes(editor, true, () => ({ timeMs: 320 }), editor.resetHistory)
    tracker.update(editor.getCommittedHistory().workspace2D?.activeId ?? 'main', null)
    host.editor = editor
    host.getSourceDocument = () => tracker.read()
    host.project = { edit2D: scenes.edit, select({ id }) { expect(scenes.open(id)).toBe(true) } }
    return null
  }
  act(() => { root = create(<Host />) })
  const call = async (name: string, args = {}) => {
    let value!: Awaited<ReturnType<typeof bridge.call>>
    await act(async () => { value = await bridge.call(name, args) })
    return value
  }
  const edit = (change: Project2DEdit) => call('edit_project_2d_scene', { edit: change })
  const list = () => bridge.rawCall('list_project_documents')
  try {
    const settings = { width: 320, height: 240, frameRate: 24, durationMs: 8000, backgroundColor: '#123456' }
    const created = await edit({ operation: 'create', name: 'Test', settings })
    expect(host.editor.getScene().composition).toMatchObject(settings)
    expect((await list()).active2DId).toBe(created.id)
    const copy = await edit({ operation: 'duplicate', id: created.id })
    expect(copy.id).not.toBe(created.id)
    await edit({ operation: 'rename', id: copy.id, name: 'Second' })
    expect(host.editor.getCommittedHistory().past).toHaveLength(0)
    const prior = await bridge.rawCall('get_scene')
    await call('select_project_document', { kind: '2d', id: copy.id })
    await expect(bridge.rawCall('create_layer', { kind: 'rect', expectedRevision: prior.revision, readToken: prior.readToken })).rejects.toThrow()
    expect(host.editor.getScene().composition.id).toBe('Second')
    await call('undo')
    expect(host.editor.getScene().composition.id).not.toBe('Second')
    await call('redo')
    await edit({ operation: 'rename', id: copy.id, name: 'Final' })
    expect(host.editor.getScene().composition.id).toBe('Final')
    await expect(edit({ operation: 'rename', id: copy.id, name: 'Test' })).rejects.toThrow('already')
    const removed = await edit({ operation: 'remove', id: copy.id })
    expect(removed.restoreUntilMs).toBeGreaterThan(Date.now())
    expect(project2DPlayhead(host.editor.getCommittedHistory()).timeMs).toBe(320)
    await call('create_layer', { kind: 'rect' })
    await edit({ operation: 'restore', id: copy.id })
    expect(host.editor.getScene().layers).toHaveLength(1)
    expect((await list()).documents).toContainEqual(expect.objectContaining({ id: copy.id, name: 'Final' }))
    await expect(edit({ operation: 'restore', id: copy.id })).rejects.toThrow('expired')
    const again = await edit({ operation: 'remove', id: copy.id })
    vi.spyOn(Date, 'now').mockReturnValue(again.restoreUntilMs! + 1)
    await expect(edit({ operation: 'restore', id: copy.id })).rejects.toThrow('expired')
  } finally { act(() => root.unmount()); await bridge.close() }
})

it('rejects incomplete settings, extra operations and invalid ids before dispatch', async () => {
  const grant = { expectedRevision: 0, readToken: '1'.repeat(64) }
  for (const edit of [{ operation: 'create', name: ' ', settings: {} }, { operation: 'remove' },
    { operation: 'rename', id: 'main', name: 'Test', settings: {} }, { operation: 'reset', id: 'main' }]) {
    await expect(validateToolCall('edit_project_2d_scene', { edit, ...grant })).rejects.toThrow('Invalid arguments')
  }
})
