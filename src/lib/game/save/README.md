# Game checkpoints

`GameCheckpointStore` captures persisted game progress at a committed simulation tick. A snapshot identifies the game, level and spawn, then carries typed progress values and the IDs of one-time actions already consumed. A host can restore the player at the spawn and apply progress before advancing the new world. Render handles, input state and pending effects stay with the running session.

Construct the store with the stable project and game IDs. Use the `player` namespace for distributed games and `preview` for editor testing. Keep one `IndexedDbGameCheckpointStorage` for the host's lifetime and close it on teardown. Its per-slot IndexedDB transactions work in a browser or an isolated Chromium player profile. Web Crypto requires a secure context such as HTTPS or localhost. A different host can supply the same transactional `GameCheckpointStorage` interface.

```ts
import { GameCheckpointStore, IndexedDbGameCheckpointStorage } from '@/lib/game/save'

const storage = new IndexedDbGameCheckpointStorage(indexedDB)
const saves = new GameCheckpointStore(storage, { namespace: 'player', projectId, gameId }, gameProject)
const opened = await saves.load('main')
if (opened.status === 'empty' || opened.status === 'ready' || opened.status === 'recovered') {
  const checkpoint = { version: 1 as const, gameId, levelId, spawnId, tick, progress, consumed }
  const result = await saves.save('main', checkpoint, opened.generation)
  // Update the slot's expected generation from a successful result.
}
```

The service reserves a monotonic generation before hashing, verifies the slot by compare-and-swap when publishing, and retains its previous verified record. Both record envelopes and generation metadata change in one IndexedDB transaction. Each checksum covers the slot key, generation and payload. If the current record is damaged, `recovered` supplies the backup's snapshot and `snapshotGeneration` while `generation` still identifies the current committed revision. `unsupported` and `incompatible` preserve the record for another runtime, and cancelled or superseded writes do not replace the last commit. Runtime hosts should keep the existing world active until a new world has been prepared from a compatible snapshot.
