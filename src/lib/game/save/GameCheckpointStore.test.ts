import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { GameProjectSourceV1 } from '../types'
import { GameCheckpointStore, type GameCheckpointChange, type GameCheckpointSlotRecord, type GameCheckpointStorage } from './GameCheckpointStore'
import { checkpointSha256, type GameCheckpointSnapshot } from './checkpoint'

const project: GameProjectSourceV1 = {
  version: 1,
  games: [{ id: 'valley', name: 'Valley', levelIds: ['bridge'], entryLevelId: 'bridge' }],
  levels: [{ id: 'bridge', name: 'Bridge', width: 100, height: 100, entities: [], exits: [], spawns: [{ id: 'west', name: 'West', x: 10, y: 20 }] }],
  definitions: [],
}
const scope = { namespace: 'player', projectId: 'project', gameId: 'valley' } as const
const key = 'player:project:valley:main'
const snapshot: GameCheckpointSnapshot = {
  version: 1, gameId: 'valley', levelId: 'bridge', spawnId: 'west', tick: 100,
  progress: { icon: '✨', unlocked: true, score: 10 }, consumed: ['key', 'welcome'],
}

/** In-memory implementation of the synchronous atomic port. Each update
 * gets a detached record so type tests can simulate disk corruption explicitly. */
class MemoryCheckpoints implements GameCheckpointStorage {
  readonly records = new Map<string, GameCheckpointSlotRecord>()

  async read(id: string, signal?: AbortSignal): Promise<unknown> {
    signal?.throwIfAborted()
    return structuredClone(this.records.get(id))
  }

  async transact<T>(id: string, change: (previous: unknown) => GameCheckpointChange<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted()
    const updated = change(structuredClone(this.records.get(id)))
    if (updated.next) this.records.set(id, structuredClone(updated.next))
    return updated.result
  }
}

/** Pause a single hash without sleeping so out-of-order commits are repeatable. */
function deferred() {
  let resume!: () => void
  const wait = new Promise<void>(resolve => { resume = resolve })
  return { wait, resume }
}

describe('GameCheckpointStore', () => {
  it('round-trips progress, committed tick, and consumed rewards with an independently computed digest', async () => {
    const db = new MemoryCheckpoints(), saves = new GameCheckpointStore(db, scope, project)
    expect(await saves.load('main')).toEqual({ status: 'empty', generation: 0 })
    expect(await saves.save('main', { ...snapshot, consumed: ['welcome', 'key'] }, 0)).toEqual({ status: 'saved', generation: 1 })
    expect(await saves.load('main')).toEqual({ status: 'ready', generation: 1, snapshotGeneration: 1, snapshot })

    const current = db.records.get(key)!.current!
    expect(current.bytes).toBe(Buffer.byteLength(current.payload))
    expect(current.checksum).toBe(createHash('sha256').update(JSON.stringify([key, 1, current.payload])).digest('hex'))
    expect(await new GameCheckpointStore(db, { ...scope, namespace: 'preview' }, project).load('main')).toEqual({ status: 'empty', generation: 0 })
    expect(await new GameCheckpointStore(db, { ...scope, projectId: 'other' }, project).load('main')).toEqual({ status: 'empty', generation: 0 })
  })

  it('never lets slow or stale writers replace a newer completed snapshot', async () => {
    const db = new MemoryCheckpoints(), newer = new GameCheckpointStore(db, scope, project)
    const hashing = deferred(), unblocked = deferred()
    const older = new GameCheckpointStore(db, scope, project, async bytes => {
      hashing.resume()
      await unblocked.wait
      return checkpointSha256(bytes)
    })
    const pending = older.save('main', snapshot, 0)
    await hashing.wait
    expect(db.records.get(key)?.issuedGeneration).toBe(1)
    expect(await newer.save('main', { ...snapshot, tick: 101 }, 0)).toEqual({ status: 'saved', generation: 2 })
    unblocked.resume()
    expect(await pending).toEqual({ status: 'superseded', generation: 2 })
    expect(await older.save('main', { ...snapshot, tick: 99 }, 0)).toEqual({ status: 'conflict', generation: 2 })
    expect(await newer.load('main')).toMatchObject({ generation: 2, snapshot: { tick: 101 } })
  })

  it('recovers a verified backup after checksum corruption and keeps it when replacing the damaged head', async () => {
    const db = new MemoryCheckpoints(), saves = new GameCheckpointStore(db, scope, project)
    await saves.save('main', snapshot, 0)
    await saves.save('main', { ...snapshot, tick: 101 }, 1)
    const slot = db.records.get(key)!
    db.records.set(key, { ...slot, current: { ...slot.current!, checksum: '0'.repeat(64) } })

    expect(await saves.load('main')).toEqual({ status: 'recovered', generation: 2, snapshotGeneration: 1, snapshot })
    expect(await saves.save('main', { ...snapshot, tick: 102 }, 2)).toEqual({ status: 'saved', generation: 3 })
    expect(db.records.get(key)?.backup?.generation).toBe(1)
    expect(await saves.load('main')).toMatchObject({ status: 'ready', generation: 3, snapshot: { tick: 102 } })
  })

  it('promotes a verified previous checkpoint only on explicit recovery of the observed generation', async () => {
    const db = new MemoryCheckpoints(), saves = new GameCheckpointStore(db, scope, project)
    await saves.save('main', snapshot, 0)
    await saves.save('main', { ...snapshot, tick: 101 }, 1)
    expect(await saves.recoverPrevious('main', 2)).toEqual({ status: 'no-backup', generation: 2 })
    const slot = db.records.get(key)!
    db.records.set(key, { ...slot, current: undefined })
    expect(await saves.recoverPrevious('main', 1)).toEqual({ status: 'conflict', generation: 2 })
    expect(await saves.load('main')).toEqual({ status: 'recovered', generation: 2, snapshotGeneration: 1, snapshot })
    expect(await saves.recoverPrevious('main', 2)).toEqual({ status: 'saved', generation: 3 })
    expect(await saves.load('main')).toEqual({ status: 'ready', generation: 3, snapshotGeneration: 3, snapshot })
    expect(db.records.get(key)?.backup?.generation).toBe(1)
  })

  it('preserves a newer format and detects missing references without rolling back progress', async () => {
    const db = new MemoryCheckpoints(), saves = new GameCheckpointStore(db, scope, project)
    await saves.save('main', snapshot, 0)
    await saves.save('main', { ...snapshot, tick: 101 }, 1)
    const original = db.records.get(key)!
    const noSpawn = { ...project, levels: [{ ...project.levels[0], spawns: [] }] }
    expect(await new GameCheckpointStore(db, scope, noSpawn).load('main')).toEqual({ status: 'incompatible', generation: 2 })
    const future = { ...original.current!, version: 2 as 1 }
    db.records.set(key, { ...original, current: future })
    expect(await saves.load('main')).toEqual({ status: 'unsupported', generation: 2 })
    expect(await saves.save('main', { ...snapshot, tick: 102 }, 2)).toEqual({ status: 'unsupported', generation: 2 })
    expect(db.records.get(key)).toEqual({ ...original, current: future })
  })

  it('rejects invalid data and leaves a cancelled generation unpublished and unreused', async () => {
    const db = new MemoryCheckpoints(), aborted = new AbortController()
    const hashing = deferred(), unblocked = deferred()
    const saves = new GameCheckpointStore(db, scope, project)
    const pendingSaves = new GameCheckpointStore(db, scope, project, async bytes => {
      hashing.resume()
      await unblocked.wait
      return checkpointSha256(bytes)
    })
    await expect(saves.save('main', { ...snapshot, tick: -1 }, 0)).rejects.toThrow('Invalid checkpoint snapshot')
    await expect(saves.save('main', { ...snapshot, progress: { score: Infinity } }, 0)).rejects.toThrow('Invalid checkpoint progress')
    await expect(saves.save('main', { ...snapshot, consumed: ['key', 'key'] }, 0)).rejects.toThrow('Invalid checkpoint consumed IDs')
    expect(await saves.save('main', { ...snapshot, spawnId: 'missing' }, 0)).toEqual({ status: 'incompatible', generation: 0 })
    const pending = pendingSaves.save('main', snapshot, 0, aborted.signal)
    await hashing.wait
    aborted.abort()
    unblocked.resume()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(await saves.load('main')).toEqual({ status: 'empty', generation: 0 })
    expect(await saves.save('main', snapshot, 0)).toEqual({ status: 'saved', generation: 2 })
  })
})
