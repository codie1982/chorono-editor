import { emptyScene, newRectLayer } from '../../../src/lib/defaults'
import { initHistory } from '../../../src/lib/editor/history'
import { makeSessionProject } from '../../../src/lib/editor/session/SessionProject'
import { DEFAULT_GAME_SETTINGS } from '../../../src/lib/game/setup/gameSettings'
import type { GameProjectSourceV1, SceneEntity } from '../../../src/lib/game/types'
import type { ChronoScene } from '../../../src/lib/types'

/** Add a linked opacity parameter and an independently animated stripe to
 * the original editable composition. The matte makes blended pixels exact. */
function addBoundHudArtwork(scene: ChronoScene): ChronoScene {
  const [art] = scene.layers
  const matte = { ...art, id: 'art-matte', name: 'Matte', style: { fill: { type: 'solid' as const, color: '#14223b' } } }
  const accent = { ...art, id: 'art-accent', name: 'Animated stripe', size: { width: 22, height: 16 },
    transform: { ...art.transform, x: 66, y: 20 }, style: { fill: { type: 'solid' as const, color: '#2e76e9' } } }
  return { ...scene, composition: { ...scene.composition, durationMs: 2000 },
    parameters: [{ id: 'linked-opacity', name: 'Linked opacity', type: 'number', defaultValue: .4, min: 0, max: 1 }],
    layers: [matte, { ...art, id: 'berry-plate', paramBindings: { opacity: 'linked-opacity' } }, accent],
    timelines: [{ id: 'stripe-animation', durationMs: 2000, autoplay: true, loop: true, tracks: [
      { target: 'layers.art-accent.transform.x', keyframes: [
        { id: 'stripe-start', timeMs: 0, value: 66, easing: { type: 'linear' } },
        { id: 'stripe-peak', timeMs: 1000, value: 274, easing: { type: 'linear' } },
        { id: 'stripe-end', timeMs: 2000, value: 66, easing: { type: 'linear' } },
      ] },
    ] }],
  }
}

/** Provide a portable engineering fixture with independent editable 2D
 * artwork and a fixed health event. The HUD itself is authored in the app. */
export function makeHudEditorFixture(boundArtwork = false) {
  const ids = { composition: 'hud-art', player: 'hud-player', game: 'hud-game', level: 'hud-level' }
  const name = 'Health card artwork'
  const scene = emptyScene()
  const art = newRectLayer()
  const source = { ...scene, composition: { ...scene.composition, id: name, width: 360, height: 104 },
    layers: [{ ...art, name: 'Berry plate', transform: { ...art.transform, x: 0, y: 0, anchorX: 0, anchorY: 0 },
      size: { width: 360, height: 104 }, style: { fill: { type: 'solid' as const, color: '#d14d9e' } } }] }
  const pose = { rotation: 0, scaleX: 1, scaleY: 1 }
  const entities: SceneEntity[] = [
    { id: ids.player, name: 'Player', transform: { ...pose, x: 640, y: 270 }, components: [
      { id: 'movement', type: 'player2d', speed: 600 },
      { id: 'player-box', type: 'boxCollider2d', width: 32, height: 32 },
    ] },
    { id: 'restore', name: 'Health sensor', transform: { ...pose, x: 900, y: 270 }, components: [
      { id: 'trigger', type: 'trigger2d', width: 32, height: 70, priority: 0 },
    ] },
    { id: 'landmark', name: 'World landmark', transform: { ...pose, x: 1010, y: 200 }, components: [
      { id: 'marker', type: 'shape2d', kind: 'rectangle', width: 36, height: 64, color: '#f8b452' },
    ] },
  ]
  const project: GameProjectSourceV1 = {
    version: 1, definitions: [],
    games: [{ id: ids.game, name: 'HUD acceptance', entryLevelId: ids.level,
      levelIds: [ids.level], settings: { ...DEFAULT_GAME_SETTINGS, display: { width: 1920, height: 1080, scaling: 'fit' } } }],
    levels: [{ id: ids.level, name: 'HUD test corridor', width: 2400, height: 540, profile: '2d',
      entities, exits: [], spawns: [{ id: 'start', name: 'Start', x: 640, y: 270 }], initialHealth: 85,
      camera2d: { id: 'hud-camera', name: 'Game Camera', x: 640, y: 270, viewHeight: 360,
        follow: { targetId: ids.player, deadZone: { x: 80, y: 24 }, smoothingSeconds: 0, bounds: { kind: 'level' } } },
      behaviors: [{ entityId: 'restore', graphId: 'restore-health' }],
    }],
    behaviorGraphs: [{ id: 'restore-health', version: 1, name: 'Restore Health', entries: { enter: 'heal' },
      nodes: [{ id: 'heal', type: 'heal', amount: 25 }] }],
  }
  const history = {
    ...initHistory(boundArtwork ? addBoundHudArtwork(source) : source),
    workspace2D: { activeId: ids.composition, scenes: [{ id: ids.composition }] },
    gameWorkspace: { activeGameId: ids.game, activeLevelId: ids.level, present: project, past: [], future: [] },
  }
  return { portable: makeSessionProject(history, 'hud-acceptance'), ids }
}
