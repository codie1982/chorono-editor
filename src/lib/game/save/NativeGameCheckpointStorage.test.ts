import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { NativeGameCheckpointStorage } from './NativeGameCheckpointStorage'
import type { GameCheckpointSlotRecord } from './GameCheckpointStore'

const key = 'player:valley:valley:main'

/** Compute slot bytes independently using the earlier IndexedDB representation. */
function envelope(generation: number) {
  const payload = JSON.stringify({ version: 1, gameId: 'valley', levelId: 'bridge', spawnId: 'west', tick: generation * 60, progress: {}, consumed: [] })
  return { version: 1 as const, generation, bytes: Buffer.byteLength(payload), checksum: createHash('sha256')
    .update(JSON.stringify([key, generation, payload])).digest('hex'), payload }
}

/** Emulate the IPC port's CAS while leaving the legacy record observed in place. */
function storageFor(previous: unknown) {
  let native: GameCheckpointSlotRecord | undefined
  const port = {
    read: vi.fn(async () => ({ revision: native ? 'native' : null, record: native })),
    compareAndSwap: vi.fn(async (_key: string, revision: string | null, record: GameCheckpointSlotRecord) => {
      if (revision !== (native ? 'native' : null)) return false
      native = record
      return true
    }),
  }
  const legacy = { read: vi.fn(async () => previous), close: vi.fn() }
  return { native: new NativeGameCheckpointStorage(port, legacy), port, legacy }
}

describe('NativeGameCheckpointStorage upgrade', () => {
  it('imports a valid legacy slot by CAS and reuses the native generation on later loads', async () => {
    const record = { issuedGeneration: 5, committedGeneration: 4, current: envelope(4), backup: envelope(3) }
    const { native, port, legacy } = storageFor(record)
    expect(await native.read(key)).toEqual(record)
    expect(await native.read(key)).toEqual(record)
    expect(port.compareAndSwap).toHaveBeenCalledExactlyOnceWith(key, null, record)
    expect(legacy.read).toHaveBeenCalledTimes(1)
  })

  it('imports only verified backup bytes for a damaged legacy record and preserves newer formats', async () => {
    const damaged = { issuedGeneration: 4, committedGeneration: 4, current: { ...envelope(4), bytes: 0 }, backup: envelope(3) }
    const recovery = storageFor(damaged)
    expect(await recovery.native.read(key)).toEqual({ issuedGeneration: 4, committedGeneration: 4, backup: damaged.backup })
    expect(damaged.current.bytes).toBe(0)

    const future = { ...damaged, current: { ...envelope(4), version: 2 } }
    const retained = storageFor(future)
    expect(await retained.native.read(key)).toEqual(future)
    expect(retained.port.compareAndSwap).not.toHaveBeenCalled()
  })
})
