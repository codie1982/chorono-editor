import { emptyScene, newRectLayer } from '../../../defaults'
import { createValleyBehaviorGraphs } from '../../behavior'
import type { GameComponent, GameProjectSourceV1, SceneEntity } from '../../types'
import { acquireGameWebPackage } from '../GameWebPackage'
import { DEFAULT_GAME_SETTINGS } from '../../setup/gameSettings'

/** A small authored scene opening one of two shared-definition gates. */
export async function makeWebGameFixture(runtime: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const body = (id: string, x: number, y: number, components: readonly GameComponent[]): SceneEntity =>
    ({ id, name: id, transform: { x, y, rotation: 0, scaleX: 1, scaleY: 1 }, components })
  const player: GameComponent[] = [
    { id: 'body', type: 'boxCollider2d', width: 16, height: 16 },
    { id: 'controller', type: 'player2d', speed: 100 },
    { id: 'visual', type: 'visual2d', compositionId: 'playerArt' },
  ]
  const dial: GameComponent[] = [{ id: 'trigger', type: 'trigger2d', width: 20, height: 22, priority: 0 }]
  const project: GameProjectSourceV1 = {
    version: 1,
    games: [{ id: 'valley-smoke', name: 'Valley Gate', levelIds: ['courtyard', 'bridge'], entryLevelId: 'courtyard',
      settings: { ...DEFAULT_GAME_SETTINGS, editorStartupLevelId: 'bridge',
        display: { width: 120, height: 240, scaling: 'integer' } } }],
    definitions: [{ id: 'gate', name: 'Gate', revision: 1, components: [
      { id: 'wall', type: 'boxCollider2d', width: 10, height: 30 },
      { id: 'trigger', type: 'trigger2d', width: 48, height: 37, priority: 1 },
    ] }],
    behaviorGraphs: createValleyBehaviorGraphs(),
    levels: [{
      id: 'courtyard', name: 'Courtyard', width: 190, height: 130, spawns: [{ id: 'start', name: 'Start', x: 30, y: 48 }],
      entities: [body('player', 30, 48, player), body('dial-a', 30, 48, dial), body('dial-b', 31, 108, dial),
        { ...body('gate-a', 75, 48, []), definitionId: 'gate' }, { ...body('gate-b', 100, 100, []), definitionId: 'gate' }],
      exits: [{ id: 'exit-a', entityId: 'gate-a', levelId: 'bridge', spawnId: 'west' },
        { id: 'exit-b', entityId: 'gate-b', levelId: 'bridge', spawnId: 'east' }],
      behaviors: [{ entityId: 'gate-a', graphId: 'valley-door', switchId: 'dial-a', exitId: 'exit-a' },
        { entityId: 'gate-b', graphId: 'valley-door', switchId: 'dial-b', exitId: 'exit-b' },
        { entityId: 'dial-a', graphId: 'valley-dial' }, { entityId: 'dial-b', graphId: 'valley-dial' }],
    }, {
      id: 'bridge', name: 'Bridge', width: 190, height: 130, entities: [body('bridge-player', 34, 48, player)], exits: [],
      spawns: [{ id: 'west', name: 'West', x: 34, y: 48 }, { id: 'east', name: 'East', x: 156, y: 48 }],
    }],
  }
  const art = emptyScene()
  art.composition = { ...art.composition, width: 24, height: 24, durationMs: 1000 }
  const rectangle = newRectLayer()
  art.layers = [{ ...rectangle, size: { width: 16, height: 16 },
    transform: { ...rectangle.transform, x: 12, y: 12, anchorX: 8, anchorY: 8 },
    style: { ...rectangle.style, fill: { type: 'solid', color: '#77dfff' } } }]
  const result = await acquireGameWebPackage(project, { gameId: 'valley-smoke' }, new Map([['playerArt', art]]), {
    fetch: async () => new Response(runtime),
  })
  try { return new Uint8Array(await result.lease.value.arrayBuffer()) }
  finally { result.lease.release() }
}
