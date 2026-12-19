import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { initHistory } from '@/lib/editor/history'
import { useDesktopProjects } from './useDesktopProjects'
import { recoveryTarget, verifyRecoveredProject } from './recoveredProject'

const id = '24ce64c4-dafb-4fa2-9421-402fe08b3894'
const card = { key: 'a'.repeat(64), id, name: 'Studio', folder: 'Studio', available: true, createdAt: '', openedAt: '' }
const base = { version: 1 as const, projectId: id, folderKey: card.key, diskRevision: 'b'.repeat(64), dirty: false }
const other = { ...card, key: 'c'.repeat(64) }
let view: ReactTestRenderer
afterEach(() => { act(() => view?.unmount()); vi.unstubAllGlobals() })

it('will not treat a display name, moved project, replaced folder or duplicate ID as proof', () => {
  expect(recoveryTarget([other], id, base).target).toBeUndefined()
  expect(recoveryTarget([{ ...card, id: 'replacement' }], id, base).target).toBeUndefined()
  expect(recoveryTarget([{ ...card, available: false }], id, base).conflict).toContain('unavailable')
  expect(recoveryTarget([card, other], id).target).toBeUndefined()
  expect(recoveryTarget([other, card], id, base).target).toEqual(card)
  expect(recoveryTarget([], id)).toEqual({})
  expect(verifyRecoveredProject(card, { project: other, diskRevision: base.diskRevision, scene: '' }, base, 0, 0).token).toBeNull()
})

/** Mount the desktop hook with a deterministic broker, including a document edit
 * between source comparison and activation. No global editor profile is read. */
async function resume(mode: 'clean' | 'dirty' | 'edited' | 'changed' | 'race' | 'legacy' | 'missing') {
  const scene = emptyScene(), history = initHistory(scene)
  const signal = new AbortController().signal
  let revision = 3
  const getRevision = () => revision
  const recoveredBase = mode === 'legacy' ? undefined : { ...base, dirty: mode === 'dirty' }
  const compareSource = vi.fn(async () => {
    if (mode === 'missing') throw new Error('ENOENT')
    return { id, diskRevision: mode === 'changed' ? 'external' : base.diskRevision, title: 'Studio', assets: 3, layers: 2, timelines: 1 }
  })
  const api = { list: async () => ({ projects: [card], defaultFolder: '' }), compareSource,
    openRecent: vi.fn(async () => ({ project: card, scene: '{}', diskRevision: mode === 'race' ? 'later' : base.diskRevision })),
    activate: vi.fn(async () => { if (mode === 'edited') revision++ }),
    tree: async () => [], onFilesChanged: () => () => undefined,
    backupPreferences: async () => ({ enabled: false, intervalMinutes: 5, retainedCopies: 2 }),
    latestAutomaticBackup: async () => null, save: vi.fn(async () => ({ ok: true, diskRevision: 'd'.repeat(64) })) }
  const confirm = vi.fn(() => false), alert = vi.fn(), bindFolder = vi.fn(), adopt = vi.fn()
  vi.stubGlobal('window', { choronoProjects: api, confirm, alert })
  let result!: ReturnType<typeof useDesktopProjects>
  function Test() {
    result = useDesktopProjects({ scene, documentSignal: signal, sessionId: id, recoveredId: id, recoveredBase,
      getRevision, getHistory: () => history, getCommittedHistory: () => history, bindFolder, adopt,
      adoptIdentity: vi.fn(), canSwitch: () => true, canRelease: () => true, onReleaseActive: vi.fn(),
      onProjectReady: vi.fn(), load: vi.fn(), getPreviews: () => ({ '2d': {}, '3d': {} }) })
    return null
  }
  await act(async () => { view = create(<Test />) })
  return { api, confirm, alert, bindFolder, adopt, get result() { return result } }
}

it.each(['clean', 'dirty', 'edited'] as const)('verifies a %s draft and sends only the original disk token to Save', async mode => {
  const frame = await resume(mode)
  expect(frame.result.diskConflict).toBeNull()
  expect(frame.result.dirty).toBe(mode !== 'clean')
  expect(frame.adopt).not.toHaveBeenCalled()
  expect(frame.api.activate).toHaveBeenCalledWith(card.key)
  await act(async () => { expect(await frame.result.save()).toBe(true) })
  expect(frame.api.save).toHaveBeenCalledWith(card.key, expect.any(String), base.diskRevision, false, { '2d': {}, '3d': {} })
  expect(frame.bindFolder).toHaveBeenCalledWith(card, 'd'.repeat(64), expect.any(Number))
  expect(frame.result.dirty).toBe(false)
})

it.each(['changed', 'legacy', 'race', 'missing'] as const)('protects both sources for %s, including compare and cancel', async mode => {
  const frame = await resume(mode)
  expect(frame.result.diskConflict).toBeTruthy()
  expect(frame.result.project).toBeNull()
  expect(await frame.result.save()).toBe(false)
  if (mode !== 'missing') {
    await act(async () => { frame.result.compare() })
    expect(frame.alert).toHaveBeenCalledWith(expect.stringContaining('Disk · Studio'))
    act(() => frame.result.reload())
    expect(frame.confirm).toHaveBeenCalledOnce()
  } else expect(frame.result.canCompare).toBe(false)
  expect(frame.api.openRecent).toHaveBeenCalledTimes(mode === 'race' ? 1 : 0)
  for (const fn of [frame.api.save, frame.api.activate, frame.bindFolder, frame.adopt]) expect(fn).not.toHaveBeenCalled()
})
