# Game checkpoints

`GameCheckpointStore` captures persisted game progress at a committed simulation tick. A snapshot identifies the game, level and spawn, then carries typed progress values and the IDs of one-time actions already consumed. A host can restore the player at the spawn and apply progress before advancing the new world. Render handles, input state and pending effects stay with the running session.

Construct the store with the stable project and game IDs. Use the `player` namespace for distributed games and `preview` for editor testing. `GAME_CHECKPOINT_SLOTS` exposes three independent slots. The first retains the `main` key from single-slot projects. `createGameCheckpointStorage` selects the desktop checkpoint broker or strict IndexedDB transactions for the browser. Close the adapter on teardown. Web Crypto requires a secure context such as HTTPS or localhost.

```ts
import { GameCheckpointStore, createGameCheckpointStorage } from '@/lib/game/save'

const storage = createGameCheckpointStorage()
const saves = new GameCheckpointStore(storage, { namespace: 'player', projectId, gameId }, gameProject)
const opened = await saves.load('main')
if (opened.status === 'empty' || opened.status === 'ready') {
  const checkpoint = { version: 1 as const, gameId, levelId, spawnId, tick, progress, consumed }
  const result = await saves.save('main', checkpoint, opened.generation)
  // Update the slot's expected generation from a successful result.
}
if (opened.status === 'recovered') {
  // Invoke on the user's Recover Previous action, then refresh the slot.
  await saves.recoverPrevious('main', opened.generation)
}
```

The service verifies the previous generation, reserves a monotonic generation, then publishes by compare-and-swap. Each checksum covers the slot key, generation and payload. If the current record is damaged, `recovered` describes the verified backup. `generation` still identifies the current committed revision. **Recover Previous** promotes those verified bytes to a fresh generation. Unsupported and incompatible saves retain their records for another runtime. Runtime hosts can hold the active world until a compatible snapshot has been prepared.

On macOS the Electron main process owns the private `Game Checkpoints` folder under the app profile. The sandboxed preload exposes only scoped slot reads and compare-and-swap. Files use hashed slot names and owner-only permissions. The native broker flushes and checks temporary bytes before publishing by same-directory rename. A separate mirror retains the previous verified payload when a head file is truncated. The broker imports a verified legacy IndexedDB slot once if no native slot exists at that key and the old origin can read it.

`node --test packages/desktop/game/checkpointFile.test.cjs` exercises interrupted rename, stale transactions, truncated head recovery and isolated slots. `node packages/desktop/game/checkpoint-file-smoke.mjs <signed-player.app>` checks the packaged scope, published bytes, permissions, app restart and truncated head recovery in a temporary profile.
