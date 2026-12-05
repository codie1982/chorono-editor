import { initHistory } from '../../../src/lib/editor/history'
import { dispatchGameCommand, makeGameCommand, selectGameLevel } from '../../../src/lib/editor/session/GameWorkspace'
import { makeSessionProject } from '../../../src/lib/editor/session/SessionProject'
import { gripCompositionId, makeGameGripFixture } from '../../../src/lib/game/runtime/__tests__/gameGripFixture'
import { DEFAULT_GAME_SETTINGS } from '../../../src/lib/game/setup/gameSettings'
import type { GameProjectSourceV1, Level } from '../../../src/lib/game/types'

/** Prepare a portable editor fixture for the native Visual Code acceptance.
 * Keep a real animated 2D rig and existing assembly placements. By default the
 * editor will author the Behavior Graph separately from the fixture. */
export function makeTypedGripEditorFixture({ withGraph = false } = {}) {
  const { project, scene } = makeGameGripFixture()
  const level: Level = { ...project.levels[0], name: 'Hinge acceptance',
    camera2d: { id: 'camera', name: 'Game Camera', x: 240, y: 125, viewHeight: 180 },
    ...(withGraph ? {} : { behaviors: undefined }),
  }
  const source: GameProjectSourceV1 = { ...project, levels: [level], behaviorGraphs: withGraph ? project.behaviorGraphs : [],
    games: [{ id: 'grip-fixture', name: 'Hinge acceptance', entryLevelId: level.id, levelIds: [level.id],
      settings: { ...DEFAULT_GAME_SETTINGS, display: { width: 960, height: 540, scaling: 'fit' } } }],
  }
  const initial = { ...initHistory(scene), workspace2D: { activeId: gripCompositionId, scenes: [{ id: gripCompositionId }] } }
  const seeded = dispatchGameCommand(initial, makeGameCommand('Prepare Hinge fixture', () => source))
  return makeSessionProject(selectGameLevel(seeded, level.id), 'typed-grip-editor-acceptance')
}
