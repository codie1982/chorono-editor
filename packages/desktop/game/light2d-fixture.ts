import { emptyScene } from '../../../src/lib/defaults'
import { initHistory } from '../../../src/lib/editor/history'
import { makeSessionProject } from '../../../src/lib/editor/session/SessionProject'
import { DEFAULT_GAME_SETTINGS } from '../../../src/lib/game/setup/gameSettings'
import type { GameProjectSourceV1, SceneEntity } from '../../../src/lib/game/types'

/** Seed a neutral surface and labeled Scene roles for acceptance. The
 * signed app creates and edits the light using its ordinary Scene controls.
 * A 640 × 360 design at world (480, 270) starts at (160, 90), so the
 * authored light at (440, 270) appears at design (280, 180). */
export function makeLight2DFixture() {
  const ids = { composition: 'light-art', level: 'light-stage', game: 'light-acceptance',
    backdrop: 'matte-backdrop', wall: 'light-test-wall', sensor: 'light-test-sensor',
    spawn: 'light-test-spawn', camera: 'light-test-camera' }
  const source = emptyScene()
  const transform = { rotation: 0, scaleX: 1, scaleY: 1 }
  const entities: SceneEntity[] = [
    { id: ids.backdrop, name: 'Matte backdrop', transform: { ...transform, x: 480, y: 270 },
      components: [{ id: 'matte-shape', type: 'shape2d', kind: 'rectangle', width: 960, height: 540, color: '#282828' }] },
    { id: ids.wall, name: 'Test wall', transform: { ...transform, x: 700, y: 135 },
      components: [{ id: 'wall-box', type: 'boxCollider2d', width: 72, height: 24 }] },
    { id: ids.sensor, name: 'Test sensor', transform: { ...transform, x: 700, y: 390 },
      components: [{ id: 'sensor-trigger', type: 'trigger2d', width: 64, height: 48, priority: 0 }] },
  ]
  const project: GameProjectSourceV1 = {
    version: 1, definitions: [],
    games: [{ id: ids.game, name: 'Light 2D acceptance', entryLevelId: ids.level,
      levelIds: [ids.level], settings: { ...DEFAULT_GAME_SETTINGS, display: { width: 640, height: 360, scaling: 'fit' } } }],
    levels: [{ id: ids.level, name: 'Light 2D test stage', width: 960, height: 540, profile: '2d', entities, exits: [],
      spawns: [{ id: ids.spawn, name: 'Reopen marker', x: 220, y: 380 }],
      camera2d: { id: ids.camera, name: 'Test camera', x: 480, y: 270, viewHeight: 360 } }],
  }
  const history = {
    ...initHistory(source),
    workspace2D: { activeId: ids.composition, scenes: [{ id: ids.composition }] },
    gameWorkspace: { activeGameId: ids.game, activeLevelId: ids.level, present: project, past: [], future: [] },
  }
  return { portable: makeSessionProject(history, 'light-acceptance'), ids }
}
