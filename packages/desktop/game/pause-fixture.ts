import { DEFAULT_GAME_INPUT_MAP } from '../../../src/lib/game/input/gameInputMap'
import type { Level } from '../../../src/lib/game/types'
import { makeHudEditorFixture } from './hud-fixture'

/** Keep the linked animation and place a stationary sensor over the walking
 * area. Position and health independently reveal movement and interaction
 * leaking out of Pause without requiring any resources from a sample game. */
export function makePauseEditorFixture() {
  const { portable, ids } = makeHudEditorFixture(true)
  const session = portable.editorSession
  if (session.version !== 3 || !session.gameWorkspace.present) throw new Error('The Pause fixture requires a Game project.')
  const project = session.gameWorkspace.present
  const source = project.levels[0]
  const player = source.entities.find(entity => entity.id === ids.player)
  const sensor = source.entities.find(entity => entity.id === 'restore')
  if (!player || !sensor || !source.camera2d) throw new Error('The Pause fixture requires a player, sensor and camera.')
  const game = project.games[0]
  if (!game.settings) throw new Error('The Pause fixture requires Game Settings.')
  const level: Level = {
    ...source,
    name: 'Pause test corridor',
    width: 960,
    height: 540,
    spawns: [{ ...source.spawns[0], x: 320, y: 270 }],
    entities: [{
      ...sensor,
      transform: { ...sensor.transform, x: 420 },
      components: [{ id: 'interact-area', type: 'trigger2d', width: 420, height: 120, priority: 0 }],
    }, {
      ...player,
      transform: { ...player.transform, x: 320 },
      components: [
        { id: 'movement', type: 'player2d', speed: 180 },
        { id: 'player-box', type: 'boxCollider2d', width: 32, height: 32 },
        { id: 'player-art', type: 'shape2d', kind: 'rectangle', width: 32, height: 32, color: '#2bea9f' },
      ],
    }],
    camera2d: { ...source.camera2d, x: 480, y: 270, viewHeight: 540, follow: undefined },
    behaviors: [{ entityId: sensor.id, graphId: 'interact-health' }],
  }
  return {
    ids,
    portable: {
      ...portable,
      editorSession: {
        ...session,
        gameWorkspace: {
          ...session.gameWorkspace,
          present: {
            ...project,
            levels: [level],
            games: [{ ...game, name: 'Pause acceptance', settings: { ...game.settings, input: DEFAULT_GAME_INPUT_MAP } }],
            behaviorGraphs: [{ id: 'interact-health', version: 1, name: 'Interact health', entries: { interact: 'heal' },
              nodes: [{ id: 'heal', type: 'heal', amount: 7 }] }],
          },
        },
      },
    },
  }
}
