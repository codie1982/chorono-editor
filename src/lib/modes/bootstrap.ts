// ── Mode Bootstrap ────────────────────────────────────────────────────────────
// Import this once at app startup (e.g. layout.tsx or page.tsx) to register
// all built-in modes with ModeRegistry. Future modes add one import here.

import { modeRegistry } from './ModeRegistry'
import { Animation2DDescriptor } from './animation2d/descriptor'
import { GameModeDescriptor } from './game/descriptor'

modeRegistry.register(Animation2DDescriptor)
// Release builds keep Game data available without enabling the unfinished workbench.
if (process.env.NEXT_PUBLIC_CHORONO_GAME_WORKSPACE === '1') modeRegistry.register(GameModeDescriptor)
