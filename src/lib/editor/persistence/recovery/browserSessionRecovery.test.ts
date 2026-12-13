import { afterEach, expect, it, vi } from 'vitest'
import { emptyScene, newRectLayer, newTimeline } from '../../../defaults'
import { openBrowserRecovery } from './browserSessionRecovery'
import { IndexedDbSessionStore } from './IndexedDbSessionStore'
import { JOURNAL_PREFIX, LATEST_KEY, TAB_KEY } from './SessionCheckpoint'

/** Keep a journal and an independent database pointer. A cold window has no tab key. */
function profile(latest: string | null, own: string | null = null) {
  const local = new Map<string, string>()
  const tab = new Map<string, string>()
  if (own) tab.set(TAB_KEY, own)
  const source = { ...emptyScene(), layers: [newRectLayer()], timelines: [{ ...newTimeline(), autoplay: true }] }
  const checkpoint = { id: 'other', version: 2, sequence: 7, savedAt: 20, json: JSON.stringify(source), assetUrls: [] }
  const storage = (values: Map<string, string>) => ({
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value) }),
  })
  const localStorage = storage(local)
  vi.stubGlobal('window', { localStorage, sessionStorage: storage(tab) })
  vi.stubGlobal('navigator', {})
  vi.spyOn(IndexedDbSessionStore.prototype, 'latest').mockResolvedValue(latest)
  const read = vi.spyOn(IndexedDbSessionStore.prototype, 'read').mockImplementation(async key =>
    key === own || key === latest ? { ...checkpoint, id: key } : undefined)
  const write = vi.spyOn(IndexedDbSessionStore.prototype, 'write').mockResolvedValue()
  return { local, tab, localStorage, read, write, checkpoint }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('starts a new desktop profile without a spurious recovery action or an initial write', async () => {
  const { read, write, tab } = profile(null)
  const session = await openBrowserRecovery(undefined, 'offer-latest')
  try {
    expect(session.canResume).toBe(false)
    expect(session.restored).toBe(false)
    expect(read).not.toHaveBeenCalled()
    expect(write).not.toHaveBeenCalled()
    expect(tab.has(TAB_KEY)).toBe(false)
  } finally { session.dispose() }
})

it.each(['database', 'journal'])('offers a %s draft without reading, adopting or overwriting it', async kind => {
  const { local, tab, localStorage, read, write, checkpoint } = profile(kind === 'database' ? 'other' : null)
  if (kind === 'journal') {
    local.set(LATEST_KEY, checkpoint.id)
    local.set(JOURNAL_PREFIX + checkpoint.id, JSON.stringify(checkpoint))
  }
  const session = await openBrowserRecovery(undefined, 'offer-latest')
  try {
    expect(session.canResume).toBe(true)
    expect(session.restored).toBe(false)
    expect(session.scene).toBeUndefined()
    expect(session.history).toBeUndefined()
    expect(localStorage.getItem).not.toHaveBeenCalledWith(JOURNAL_PREFIX + checkpoint.id)
    expect(localStorage.setItem).not.toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
    expect(write).not.toHaveBeenCalled()
    expect(tab.has(TAB_KEY)).toBe(false)
  } finally { session.dispose() }
  const resumed = await openBrowserRecovery()
  try {
    expect(resumed.restored).toBe(true)
    expect(resumed.id).toBe(checkpoint.id)
    expect(resumed.history?.present).toEqual(JSON.parse(checkpoint.json))
    expect(resumed.scene?.timelines[0].autoplay).toBe(true)
  } finally { resumed.dispose() }
})

it('reloads the same tab instead of replacing its draft with a newer window', async () => {
  const { read } = profile('other', 'thisTab')
  const session = await openBrowserRecovery(undefined, 'offer-latest')
  try {
    expect(session.restored).toBe(true)
    expect(session.id).toBe('thisTab')
    expect(read).toHaveBeenCalledExactlyOnceWith('thisTab')
  } finally { session.dispose() }
})

it('reports corrupt data only on explicit recovery and leaves the journal intact', async () => {
  const { local, write } = profile(null)
  local.set(LATEST_KEY, 'damaged')
  local.set(JOURNAL_PREFIX + 'damaged', '{')
  const idle = await openBrowserRecovery(undefined, 'offer-latest')
  try {
    expect(idle.canResume).toBe(true)
    expect(idle.warning).toBeUndefined()
  } finally { idle.dispose() }
  const session = await openBrowserRecovery()
  try {
    expect(session.restored).toBe(false)
    expect(session.warning).toBeTruthy()
    expect(write).not.toHaveBeenCalled()
    expect(local.get(JOURNAL_PREFIX + 'damaged')).toBe('{')
  } finally { session.dispose() }
})
