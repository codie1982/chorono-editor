import { emptyScene, newRectLayer, newTextLayer, newTimeline } from '../../../defaults'
import { motionGamePortAddress } from '../../../animation/gameInterface'
import type { ChronoScene } from '../../../types'
import { createValleyBehaviorGraphs } from '../../behavior'
import { GAME_BEHAVIOR_WASM_URL } from '../../behavior/wasm/artifact'
import type { EntityDefinition, GameComponent, GameProjectSourceV1, SceneEntity } from '../../types'
import { acquireGameWebPackage } from '../GameWebPackage'
import { createGameEntryFlow, setGameEntryFlowSpawn } from '../../setup/gameEntryFlow'
import { DEFAULT_GAME_SETTINGS } from '../../setup/gameSettings'
import { createGameUiScreen, createGameUiScreenElement, createGameUiScreenVisualButton, type GameHudCompositionLink, type GameUiScreenAction } from '../../ui-screen'

/** Keep the real package validation, portable scene conversion and pinned player
 * for both browser fixtures. The returned bytes outlive the package lease. */
async function packFixture(project: GameProjectSourceV1, sources: ReadonlyMap<string, ChronoScene>,
  runtime: Uint8Array<ArrayBuffer>, wasm: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const result = await acquireGameWebPackage(project, { gameId: project.games[0].id }, sources, {
    fetch: async input => new Response(input === GAME_BEHAVIOR_WASM_URL ? wasm : runtime),
  })
  try { return new Uint8Array(await result.lease.value.arrayBuffer()) }
  finally { result.lease.release() }
}

/** Two packaging entry paths for one published HUD. The pulse guard can pass
 * only when the renderer applies the accompanying committed Boolean first. */
export async function makeMotionHudFixture(runtime: Uint8Array<ArrayBuffer>, wasm: Uint8Array<ArrayBuffer>,
  asScreen: boolean): Promise<Uint8Array<ArrayBuffer>> {
  const size = { width: 640, height: 360 }
  const display = { ...size, scaling: 'fit' as const }
  const art = emptyScene()
  art.composition = { ...art.composition, ...size, id: 'status-art', durationMs: 2000 }
  const flash = newRectLayer()
  flash.id = 'flash'
  flash.size = { width: 40, height: 40 }
  flash.transform = { ...flash.transform, x: 80, y: 40, anchorX: 20, anchorY: 20 }
  flash.style = { ...flash.style, fill: { type: 'solid', color: '#ff5e59' } }
  const text = newTextLayer()
  text.text = { ...text.text!, value: '{label}' }
  text.transform = { ...text.transform, x: 210, y: 52 }
  art.layers = [flash, text]
  art.parameters = [
    { id: 'ready', name: 'Ready', type: 'boolean', defaultValue: false },
    { id: 'label', name: 'Label', type: 'string', defaultValue: 'Ready' },
  ]
  art.timelines = [0, 1].map(opacity => ({ ...newTimeline(), id: `motion-${opacity}`, tracks: [{
    target: 'layers.flash.opacity', keyframes: [{ id: `opacity-${opacity}`, timeMs: 0, value: opacity, easing: { type: 'linear' } }],
  }] }))
  art.stateMachines = [{ id: 'feedback', name: 'Feedback', initialStateId: 'idle',
    states: [{ id: 'idle', name: 'Idle', timelineId: 'motion-0' }, { id: 'lit', name: 'Lit', timelineId: 'motion-1' }],
    transitions: [{ id: 'light', from: 'idle', to: 'lit', trigger: 'pulse', guard: { param: 'ready', op: '==', value: true } }],
  }]
  art.gameInterface = { version: 1, values: [{ id: 'ready', type: 'boolean' }, { id: 'label', type: 'string' }],
    events: [{ id: 'pulse', name: 'Pulse', kind: 'stateMachine', machineId: 'feedback', event: 'pulse' }],
    commands: [
      { id: 'confirm', name: 'Confirm HUD', x: 80, y: 40, width: 40, height: 40 },
      { id: 'inspect', name: 'Inspect HUD', x: 160, y: 40, width: 40, height: 40 },
    ],
  }
  const link: GameHudCompositionLink = { compositionId: 'status-art',
    dataBindings: [{ parameterId: 'ready', fieldId: 'ready', publishedType: 'boolean' },
      { parameterId: 'label', fieldId: 'label', publishedType: 'string' }],
    eventBindings: [{ portId: 'pulse', source: 'visualCode' }],
    commandBindings: [{ portId: 'confirm', action: 'hudCommand' }, { portId: 'inspect', action: 'hudCommand' }],
  }
  const screen = { ...createGameUiScreen('status-screen', 'Status', 'hud', display), elements: [
    { ...createGameUiScreenElement('status-layer', 'composition', 'status-art'), ...link, ...size, x: 0, y: 0, safeArea: false },
  ] }
  const gameId = asScreen ? 'motion-screen-smoke' : 'motion-direct-smoke'
  const project: GameProjectSourceV1 = { version: 1, definitions: [],
    games: [{ id: gameId, name: 'Motion HUD', levelIds: ['world'], entryLevelId: 'world',
      entryFlow: createGameEntryFlow(gameId, 'world'), settings: { ...DEFAULT_GAME_SETTINGS, display,
        ...(asScreen ? { hudScreenId: screen.id } : { hudComposition: link }),
        data: [{ id: 'ready', name: 'Ready', type: 'boolean', defaultValue: false },
          { id: 'label', name: 'Label', type: 'string', defaultValue: 'Ready' }],
      } }],
    ...(asScreen && { uiScreens: [screen] }),
    levels: [{ id: 'world', name: 'HUD World', ...size, exits: [], spawns: [{ id: 'start', name: 'Start', x: 300, y: 180 }],
      entities: [{ id: 'player', name: 'Player', transform: { x: 300, y: 180, scaleX: 1, scaleY: 1, rotation: 0 },
        components: [{ type: 'player2d', id: 'movement', speed: 100 },
          { type: 'boxCollider2d', id: 'body', width: 16, height: 16 }] }],
      behaviors: [{ entityId: 'player', graphId: 'hud-behavior' }],
    }],
    behaviorGraphs: [{ id: 'hud-behavior', name: 'HUD Behavior', version: 2, entries: { hudCommand: 'which' },
      nodes: [
        { id: 'which', type: 'branchHudCommand', portId: motionGamePortAddress('status-art', 'confirm'), ifTrue: 'ready', ifFalse: 'inspect' },
        { id: 'ready', type: 'setGameData', fieldId: 'ready', value: true, operation: 'set', next: 'label' },
        { id: 'label', type: 'setGameData', fieldId: 'label', value: 'Confirmed', operation: 'set', next: 'pulse' },
        { id: 'pulse', type: 'emitHudEvent', portId: motionGamePortAddress('status-art', 'pulse'), next: 'confirm' },
        { id: 'confirm', type: 'hint', text: 'HUD confirmed' },
        { id: 'inspect', type: 'hint', text: 'HUD inspected' },
      ], dataNodes: [], dataLinks: [],
    }],
  }
  return packFixture(project, new Map([['status-art', art]]), runtime, wasm)
}

/** A small authored scene opening one of two shared-definition gates. */
export async function makeWebGameFixture(runtime: Uint8Array<ArrayBuffer>, wasm: Uint8Array<ArrayBuffer>,
  variant: boolean | 'flow' | 'level-hud' = false): Promise<Uint8Array<ArrayBuffer>> {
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
  const sources = new Map([['playerArt', art]])
  if (!variant) return packFixture(project, sources, runtime, wasm)
  if (variant === 'level-hud') {
    const label = (id: string, name: string) => ({
      ...createGameUiScreen(id, name, 'hud', { width: 640, height: 360, scaling: 'fit' }),
      elements: [{ ...createGameUiScreenElement(`${id}-label`, 'text'), text: name }],
    })
    const levelHud = label('courtyard-hud', 'Courtyard HUD')
    const defaultHud = label('game-hud', 'Default HUD')
    return packFixture({
      ...project, uiScreens: [levelHud, defaultHud],
      games: project.games.map(game => ({ ...game, settings: { ...game.settings!, hudScreenId: defaultHud.id } })),
      levels: project.levels.map(level => level.id === 'courtyard' ? { ...level, hudScreenId: levelHud.id } : level),
    }, sources, runtime, wasm)
  }
  const buttonArt = emptyScene()
  buttonArt.composition = { ...buttonArt.composition, width: 200, height: 96 }
  const buttonFace = newRectLayer()
  buttonArt.layers = [{ ...buttonFace, id: 'button-face', size: { width: 170, height: 64 },
    transform: { ...buttonFace.transform, x: 15, y: 16, anchorX: 85, anchorY: 32 },
    style: { ...buttonFace.style, fill: { type: 'solid', color: '#502d93' } } }]
  sources.set('button-art', buttonArt)
  const button: EntityDefinition = { id: 'menu-button-art', name: 'Motion Button', revision: 1,
    components: [{ id: 'visual', type: 'visual2d', compositionId: 'button-art', sourceLayerId: 'button-face' }] }
  const menu = { ...createGameUiScreen('main-menu', 'Main Menu', 'main-menu', { width: 400, height: 225, scaling: 'fit' }), elements: [
    { ...createGameUiScreenVisualButton('start-button', button), accessibleName: 'Start Game', text: 'Start Game', action: 'startGame' as const,
      anchorX: 'center' as const, y: 30, width: 184, height: 56, fontSize: 21 },
    { ...createGameUiScreenVisualButton('continue-button', button), accessibleName: 'Continue', text: 'Continue', action: 'continueGame' as const,
      anchorX: 'center' as const, y: 114, width: 184, height: 56, fontSize: 21, tabOrder: 1 },
  ] }
  const menuGameId = variant === 'flow' ? 'flow-smoke' : 'main-menu-smoke'
  const authored = { ...project, definitions: [...project.definitions, button], uiScreens: [menu], games: [{ ...project.games[0],
    id: menuGameId, entryLevelId: 'bridge', entryFlow: createGameEntryFlow(menuGameId, 'courtyard'),
    settings: { ...project.games[0].settings!, mainMenuScreenId: menu.id },
  }] }
  if (variant !== 'flow') return packFixture(authored, sources, runtime, wasm)
  const action = (id: string, label: string, value: GameUiScreenAction, y: number, tabOrder = 0) => ({
    ...createGameUiScreenVisualButton(id, button), accessibleName: label, text: label, action: value,
    anchorX: 'center' as const, y, width: 184, height: 56, fontSize: 21, tabOrder,
  })
  const loading = { ...createGameUiScreen('loading', 'Loading', 'loading', menu.display),
    elements: [action('cancel', 'Cancel loading', 'cancelLoad', 114)] }
  const result = { ...createGameUiScreen('result', 'Result', 'result', menu.display), elements: [
    action('retry', 'Retry', 'retryGame', 30), action('return', 'Main Menu', 'mainMenu', 114, 1),
  ] }
  const [courtyard, bridge] = authored.levels
  const flow: GameProjectSourceV1 = { ...authored, uiScreens: [menu, loading, result], games: [{ ...authored.games[0],
    entryFlow: setGameEntryFlowSpawn(authored.games[0].entryFlow, 'selected'),
    settings: { ...authored.games[0].settings, loadingScreenId: loading.id, resultScreenId: result.id },
  }], levels: [{ ...courtyard, spawns: [...courtyard.spawns, { id: 'selected', name: 'Selected spawn', x: 40, y: 48 }] },
    { ...bridge, entities: [...bridge.entities, body('finish-marker', 34, 48, dial)],
      behaviors: [{ entityId: 'finish-marker', graphId: 'finish' }] }],
  behaviorGraphs: [...(authored.behaviorGraphs ?? []), { version: 2, id: 'finish', name: 'Finish', entries: { interact: 'complete' },
    nodes: [{ id: 'complete', type: 'finishGame', outcome: 'won' }], dataNodes: [], dataLinks: [] }],
  }
  return packFixture(flow, sources, runtime, wasm)
}

/** A 10 × 10 grid of animated linked visuals. Each 64 px composition owns
 * a real timeline and fits the same visual staging budget as a shipped game. */
export async function makeWebGameBaselineFixture(runtime: Uint8Array<ArrayBuffer>, wasm: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const gameId = 'g1-sprite-baseline', levelId = 'sprite-grid', compositionId = 'moving-sprite'
  const size = { width: 960, height: 540 }
  const art = emptyScene()
  art.composition = { ...art.composition, id: compositionId, width: 64, height: 64, durationMs: 1000 }
  const shape = newRectLayer()
  shape.id = 'sprite'
  shape.size = { width: 16, height: 16 }
  shape.transform = { ...shape.transform, x: 8, y: 24, anchorX: 8, anchorY: 8 }
  shape.style = { ...shape.style, fill: { type: 'solid', color: '#5ce4f6' } }
  art.layers = [shape]
  art.timelines = [{ ...newTimeline(), id: 'horizontal-motion', loop: true, layerIds: [shape.id], tracks: [{
    target: 'layers.sprite.transform.x',
    keyframes: [8, 40, 8].map((value, index) => ({
      id: `motion-${index}`, timeMs: index * 500, value, easing: { type: 'linear' },
    })),
  }] }]
  const project: GameProjectSourceV1 = {
    version: 1,
    games: [{ id: gameId, name: 'G1 Sprite Baseline', levelIds: [levelId], entryLevelId: levelId,
      entryFlow: createGameEntryFlow(gameId, levelId), settings: { ...DEFAULT_GAME_SETTINGS, display: { ...size, scaling: 'fit' } } }],
    definitions: [],
    levels: [{
      id: levelId, name: 'Sprite Grid', ...size,
      camera2d: { id: 'grid-camera', name: 'Grid Camera', x: 480, y: 270, viewHeight: 540 },
      entities: Array.from({ length: 100 }, (_, index) => ({
        id: `sprite-${index}`, name: `Sprite ${index + 1}`,
        transform: { x: 66 + index % 10 * 92, y: 45 + Math.floor(index / 10) * 50, rotation: 0, scaleX: 1, scaleY: 1 },
        components: [{ id: 'visual', type: 'visual2d', compositionId }],
      })),
      spawns: [], exits: [],
    }],
  }
  return packFixture(project, new Map([[compositionId, art]]), runtime, wasm)
}
