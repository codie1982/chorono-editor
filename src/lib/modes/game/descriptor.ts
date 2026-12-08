import type { ModeDescriptor } from '../../core/ModeDescriptor'

/** Game uses the common mode registry for discovery. The desktop workbench
 * presents a GameSession and selects its own input and render adapters. */
export const GameModeDescriptor: ModeDescriptor = {
  mode: 'game-engine',
  label: 'Game',
  icon: 'gamepad',
  createDefaultScene: () => ({
    id: globalThis.crypto.randomUUID(), name: 'Level', mode: 'game-engine', formatVersion: '1',
    assets: [], objects: [], timelines: [],
  }),
  createExporters: () => [],
  getPropertyGroups: () => [],
  getPanelIds: () => ['gameLevels', 'gameHierarchy', 'gameViewport', 'gameInspector'],
  getToolGroups: () => [],
}
