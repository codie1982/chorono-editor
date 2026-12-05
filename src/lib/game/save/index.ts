export { GameCheckpointStore } from './GameCheckpointStore'
export type { GameCheckpointChange, GameCheckpointLoadResult, GameCheckpointSaveResult, GameCheckpointSlotRecord, GameCheckpointStorage } from './GameCheckpointStore'
export { IndexedDbGameCheckpointStorage } from './IndexedDbGameCheckpointStorage'
export { createGameCheckpointStorage } from './NativeGameCheckpointStorage'
export type { CheckpointHash, GameCheckpointScope, GameCheckpointSnapshot } from './checkpoint'

/** `main` retains the slot identity from earlier single-slot releases. */
export const GAME_CHECKPOINT_SLOTS = [
  { id: 'main', label: 'Slot 1' }, { id: 'slot-2', label: 'Slot 2' }, { id: 'slot-3', label: 'Slot 3' },
] as const
