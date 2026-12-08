import { expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { emptyScene, newParticleEmitterLayer, newRectLayer } from '../../defaults'
import { createGameActorAnimator } from '../animation/GameActorAnimator'
import { placeGameAssembly } from '../assembly'
import { gameBehaviorReferenceEngine } from '../behavior/engine'
import type { GameBehaviorGraph } from '../behavior/types'
import { GAME_BEHAVIOR_WASM_URL } from '../behavior/wasm/artifact'
import { DEFAULT_GAME_HUD } from '../hud/gameHud'
import { DEFAULT_GAME_INPUT_MAP } from '../input/gameInputMap'
import { createGameLevelSession } from '../runtime'
import { makeGameAnimationFixture } from '../runtime/__tests__/gameAnimationFixture'
import type { EntityDefinition, GameProjectSourceV1, Level } from '../types'
import type { SceneParameter } from '../../types'
import { acquireGameWebPackage, gameLevelClosure } from './GameWebPackage'
import { createGamePrefab } from '../prefab'
import { DEFAULT_GAME_SETTINGS } from '../setup/gameSettings'
import { createGameEntryFlow, setGameEntryFlowSpawn } from '../setup/gameEntryFlow'
import { createGameUiScreen, createGameUiScreenElement, createGameUiScreenVisualButton, putGameUiScreen } from '../ui-screen'

const bridge: Level = {
  id: 'bridge', name: 'Bridge', width: 128, height: 128, spawns: [{ id: 'arrival', name: 'Arrival', x: 40, y: 30 }], exits: [],
  entities: [{ id: 'walker', name: 'Walker', transform: { x: 20, y: 20, rotation: 0, scaleX: 1, scaleY: 1 },
    components: [{ id: 'controller', type: 'player2d', speed: 60 }, { id: 'shape', type: 'boxCollider2d', width: 8, height: 8 }] }],
}
const square: Level = { ...bridge, id: 'square', name: 'Square', exits: [{ id: 'route', entityId: 'walker', levelId: 'bridge', spawnId: 'arrival' }] }
const game: GameProjectSourceV1 = {
  version: 1, games: [{ id: 'valley', name: 'Valley Gate', levelIds: ['square', 'bridge'], entryLevelId: 'square' }],
  levels: [square, bridge], definitions: [],
}

/** Deliver the real pinned engine with a small test-only player script. */
const fixtureWasm = readFileSync('public/game/chorono-behavior.wasm')
function fixtureFetch(code = 'runtime'): typeof fetch {
  return async input => new Response(input === GAME_BEHAVIOR_WASM_URL ? fixtureWasm : code)
}

it('pins a closed, relative static package and verifies the exact manifest digests', async () => {
  const code = 'console.log("Export fixture runtime")'
  const fetcher = vi.fn(fixtureFetch(code))
  const source = putGameUiScreen(game, createGameUiScreen('authoring-only', 'Status HUD', 'hud'), 'game/ui')
  const output = await acquireGameWebPackage(source, 'square', new Map(), { fetch: fetcher })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    expect(Object.keys(files)).toEqual(['index.html', 'manifest.json', 'game.json', 'game.js', 'behavior.wasm'])
    expect(output.filename).toBe('Valley-Gate.chorono-game.zip')
    const decoder = new TextDecoder()
    const manifest = JSON.parse(decoder.decode(files['manifest.json']))
    const sri = async (input: Uint8Array) => 'sha256-' + btoa(String.fromCharCode(...Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(input))))))
    expect(manifest.contentIntegrity).toBe(await sri(files['game.json']))
    expect(manifest.runtimeIntegrity).toBe(await sri(files['game.js']))
    expect(manifest.runtimeVersion).toBe(28)
    expect(manifest.behavior).toEqual({ programVersion: 2, registryVersion: 11, abiVersion: 2, wasmIntegrity: await sri(files['behavior.wasm']) })
    expect(files['behavior.wasm']).toEqual(new Uint8Array(fixtureWasm))
    expect(decoder.decode(files['index.html'])).toContain(`src="./game.js" integrity="${manifest.runtimeIntegrity}"`)
    const parsed = JSON.parse(decoder.decode(files['game.json']))
    expect(parsed.project.levels.map((level: Level) => level.id)).toEqual(['square', 'bridge'])
    expect(parsed.project).not.toHaveProperty('uiScreens')
    expect(parsed.project.libraryFolders).not.toHaveProperty('ui-screen/authoring-only')
    expect(parsed.behaviorPrograms).toEqual([])
  } finally { output.lease.release() }
})

it('packages the sound and source marker used only by a 2D Timeline event route', async () => {
  const { project, scene, ids } = makeGameAnimationFixture()
  const event = { id: 'step', name: 'Step', timeMs: 40 }
  const route = { compositionId: ids.composition, timelineId: ids.idleClip, eventId: event.id, nodeId: 'sound' }
  const graph: GameBehaviorGraph = { id: 'footsteps', name: 'Footsteps', version: 2, entries: {}, dataNodes: [], dataLinks: [],
    nodes: [{ id: 'sound', type: 'playSound', assetId: 'step-sound' }], animationEvents: [route] }
  const source = { ...project, behaviorGraphs: [graph], levels: project.levels.map(level => ({ ...level,
    behaviors: [{ entityId: ids.spectator, graphId: graph.id }],
  })) }
  const marked = { ...scene, timelines: scene.timelines.map(timeline => timeline.id === ids.idleClip ? { ...timeline, events: [event] } : timeline) }
  const fetcher = vi.fn(fixtureFetch())
  await expect(acquireGameWebPackage(source, ids.level, new Map([[ids.composition, marked]]), { fetch: fetcher }))
    .rejects.toThrow('Missing Game sound step-sound.')
  expect(fetcher).not.toHaveBeenCalled()
  const sound = { id: 'step-sound', type: 'audio' as const, name: 'Step',
    url: 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA' }
  const output = await acquireGameWebPackage(source, ids.level, new Map([[ids.composition, { ...marked, assets: [sound] }]]), { fetch: fetcher })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    const parsed = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(parsed.project.behaviorGraphs[0].animationEvents).toEqual([route])
    expect(parsed.visuals[0].scene.timelines[0].events).toEqual([event])
    expect(parsed.audio).toMatchObject([sound])
  } finally { output.lease.release() }
})

it('packages materialized Prefab Actors without the editor template and links', async () => {
  const { source, prefabId } = createGamePrefab(game, 'square', 'walker', 'Walker template')
  const output = await acquireGameWebPackage({ ...source, libraryFolders: { [`prefab/${prefabId}`]: 'game/prefabs' } },
    'square', new Map(), { fetch: fixtureFetch() })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    const parsed = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(parsed.project).not.toHaveProperty('prefabs')
    expect(parsed.project.levels[0].entities).toEqual(square.entities)
    expect(parsed.project.levels[0].exits).toEqual(square.exits)
    expect(parsed.project.libraryFolders).toEqual({})
  } finally { output.lease.release() }
})

it('pins only the selected authored screen and its parameterized artwork before fetching the player', async () => {
  const linked = {
    ...createGameUiScreenElement('card', 'composition', 'ui-art'),
    parameterBinding: { source: 'player.health.ratio', parameterId: 'coverage' },
  } as const
  const screen = { ...createGameUiScreen('active-hud', 'Status', 'hud'), elements: [linked] }
  const other = createGameUiScreen('unattached', 'Unattached pause screen', 'pause')
  const settings = { ...DEFAULT_GAME_SETTINGS, hudScreenId: screen.id, hud: { ...DEFAULT_GAME_HUD, compositionId: 'old-art' } }
  const source = putGameUiScreen(putGameUiScreen({ ...game, games: [{ ...game.games[0], settings }] }, screen, 'game/ui'), other, 'game/ui')
  const parameter: SceneParameter = { id: 'coverage', name: 'Coverage', type: 'number', defaultValue: 0.25 }
  const art = { ...emptyScene(), parameters: [parameter] }
  const exportArgs = { fetch: vi.fn(fixtureFetch()) }
  for (const [sources, diagnostic] of [
    [new Map(), 'UI Screen active-hud · Layer card: 2D composition ui-art is missing.'],
    [new Map([['ui-art', emptyScene()]]), 'Target coverage is missing, ambiguous or incompatible.'],
  ] as const) {
    await expect(acquireGameWebPackage(source, 'square', sources, exportArgs)).rejects.toThrow(diagnostic)
    expect(exportArgs.fetch).not.toHaveBeenCalled()
  }
  const output = await acquireGameWebPackage(source, 'square', new Map([['ui-art', art], ['unused', emptyScene()]]), exportArgs)
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    const parsed = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(parsed.project.uiScreens).toEqual([screen])
    expect(parsed.project.games[0].settings.hudScreenId).toBe(screen.id)
    expect(parsed.visuals).toMatchObject([{ id: 'ui-art', scene: { parameters: [parameter] } }])
    expect(parsed.visuals).toHaveLength(1)
    expect(parsed.project.libraryFolders).toEqual({})
  } finally { output.lease.release() }
})

it('checks both the combined world and HUD canvas budget and the packaged composition limit before download', async () => {
  const screen = createGameUiScreen('budget', 'HUD budget', 'hud')
  const source = { ...game, games: [{ ...game.games[0], settings: { ...DEFAULT_GAME_SETTINGS, hudScreenId: screen.id } }] }
  const world = { ...square, entities: [{
    ...square.entities[0],
    components: [...square.entities[0].components, { id: 'visual', type: 'visual2d' as const, compositionId: 'visual' }],
  }] }
  const art = emptyScene()
  const tiny = { ...art, composition: { ...art.composition, width: 1, height: 1 } }
  const full = { ...art, composition: { ...art.composition, width: 4096, height: 4096 } }
  const oneScreen = { ...screen, elements: [createGameUiScreenElement('canvas', 'composition', 'canvas')] }
  const fetcher = vi.fn(fixtureFetch())
  await expect(acquireGameWebPackage(putGameUiScreen({ ...source, levels: [world, bridge] }, oneScreen), 'square',
    new Map([['canvas', full], ['visual', tiny]]), { fetch: fetcher })).rejects.toThrow('Walker: Game composition canvas budget exceeded.')

  const links = Array.from({ length: 129 }, (_, i) => createGameUiScreenElement(`art-${i}`, 'composition', `source-${i}`))
  const sources = new Map(links.map(link => [link.compositionId, tiny]))
  await expect(acquireGameWebPackage(putGameUiScreen(source, { ...screen, elements: links }), 'square', sources,
    { fetch: fetcher })).rejects.toThrow('Game package supports up to 128 referenced 2D compositions.')
  expect(fetcher).not.toHaveBeenCalled()
})

it('requires a usable Resume action and packages the assigned Pause screen and its artwork with the HUD', async () => {
  const hud = { ...createGameUiScreen('status', 'Status', 'hud'), elements: [
    { ...createGameUiScreenElement('open', 'button'), text: 'Pause', action: 'pause' as const },
  ] }
  const backdrop = createGameUiScreenElement('backdrop', 'composition', 'pause-art')
  const pause = { ...createGameUiScreen('menu', 'Pause Menu', 'pause'), elements: [backdrop] }
  const settings = { ...DEFAULT_GAME_SETTINGS, hudScreenId: hud.id, pauseScreenId: pause.id }
  const project = putGameUiScreen({ ...game, games: [{ ...game.games[0], settings }] }, hud)
  const scenes = new Map([['pause-art', emptyScene()], ['unused', emptyScene()]])
  const fetcher = vi.fn(fixtureFetch())
  await expect(acquireGameWebPackage(putGameUiScreen(project, pause), 'square', scenes, { fetch: fetcher }))
    .rejects.toThrow('UI Screen menu: Add a visible Resume button inside the Pause screen.')
  expect(fetcher).not.toHaveBeenCalled()
  const resume = { ...createGameUiScreenElement('resume', 'button'), text: 'Resume', action: 'resume' as const }
  const output = await acquireGameWebPackage(putGameUiScreen(project, { ...pause, elements: [backdrop, resume] }),
    'square', scenes, { fetch: fetcher })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    const parsed = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(parsed.project.uiScreens).toEqual([hud, { ...pause, elements: [backdrop, resume] }])
    expect(parsed.visuals.map(({ id }: { id: string }) => id)).toEqual(['pause-art'])
  } finally { output.lease.release() }
})

it('pins Loading and Result artwork and the selected entry spawn independently of Main Menu', async () => {
  const loading = { ...createGameUiScreen('loading', 'Loading', 'loading'),
    elements: [createGameUiScreenElement('art', 'composition', 'loading-art')] }
  const result = { ...createGameUiScreen('result', 'Result', 'result'), elements: [
    createGameUiScreenElement('art', 'composition', 'result-art'),
    { ...createGameUiScreenElement('retry', 'button'), text: 'Retry', action: 'retryGame' as const },
  ] }
  const entryFlow = setGameEntryFlowSpawn(createGameEntryFlow('valley', 'square'), 'arrival')
  const settings = { ...DEFAULT_GAME_SETTINGS, loadingScreenId: loading.id, resultScreenId: result.id }
  const project = { ...game, games: [{ ...game.games[0], entryFlow, settings }], uiScreens: [loading, result] }
  const fetcher = vi.fn(fixtureFetch())
  await expect(acquireGameWebPackage(project, { gameId: 'valley' }, new Map([['loading-art', emptyScene()]]), { fetch: fetcher }))
    .rejects.toThrow('2D composition result-art is missing')
  expect(fetcher).not.toHaveBeenCalled()
  const sources = new Map([['loading-art', emptyScene()], ['result-art', emptyScene()], ['unused', emptyScene()]])
  const output = await acquireGameWebPackage(project, { gameId: 'valley' }, sources, { fetch: fetcher })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    const parsed = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(parsed.project.uiScreens).toEqual([loading, result])
    expect(parsed.project.games[0].entryFlow.loadLevel.spawnId).toBe('arrival')
    expect(parsed.visuals.map(({ id }: { id: string }) => id)).toEqual(['loading-art', 'result-art'])
  } finally { output.lease.release() }
})

it('packages a linked 2D HUD composition with no authored Game UI Screen', async () => {
  const compositionId = 'motion-hud'
  const parameter: SceneParameter = { id: 'coverage', name: 'Coverage', type: 'number', defaultValue: 0.25 }
  const art = { ...emptyScene(), parameters: [parameter] }
  const hudComposition = { compositionId, parameterBinding: { source: 'player.health.ratio', parameterId: parameter.id } } as const
  const project = { ...game, games: [{ ...game.games[0], settings: { ...DEFAULT_GAME_SETTINGS, hudComposition } }] }
  const fetcher = vi.fn(fixtureFetch())
  await expect(acquireGameWebPackage(project, 'square', new Map(), { fetch: fetcher }))
    .rejects.toThrow(compositionId)
  expect(fetcher).not.toHaveBeenCalled()
  const output = await acquireGameWebPackage(project, 'square', new Map([[compositionId, art], ['unused', emptyScene()]]), { fetch: fetcher })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    const parsed = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(parsed.project).not.toHaveProperty('uiScreens')
    expect(parsed.project.games[0].settings.hudComposition).toEqual(hudComposition)
    expect(parsed.visuals).toMatchObject([{ id: compositionId, scene: { composition: art.composition, parameters: [parameter] } }])
  } finally { output.lease.release() }
})

it('pins Main Menu button artwork that is shared by the controls and unused by the level', async () => {
  const layer = { ...newRectLayer(), id: 'button-layer' }
  const art = { ...emptyScene(), layers: [layer] }
  const definition: EntityDefinition = { id: 'menu-button', name: 'Motion Button', revision: 1,
    components: [{ id: 'visual', type: 'visual2d', compositionId: 'motion', sourceLayerId: layer.id }] }
  const screen = { ...createGameUiScreen('main', 'Main Menu', 'main-menu'), elements: [
    { ...createGameUiScreenVisualButton('start', definition), accessibleName: 'Start Game', action: 'startGame' as const },
    { ...createGameUiScreenVisualButton('continue', definition), accessibleName: 'Continue', action: 'continueGame' as const, y: 100 },
  ] }
  const source: GameProjectSourceV1 = { ...game, definitions: [definition], uiScreens: [screen], games: [{ ...game.games[0],
    settings: { ...DEFAULT_GAME_SETTINGS, mainMenuScreenId: screen.id },
  }] }
  const fetcher = vi.fn(fixtureFetch())
  await expect(acquireGameWebPackage(source, 'square', new Map(), { fetch: fetcher })).rejects.toThrow('2D composition motion is missing')
  expect(fetcher).not.toHaveBeenCalled()
  const result = await acquireGameWebPackage(source, 'square', new Map([['motion', art]]), { fetch: fetcher })
  try {
    const files = unzipSync(new Uint8Array(await result.lease.value.arrayBuffer()))
    const { project, visuals } = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(project.uiScreens).toEqual([screen])
    expect(project.definitions).toEqual([definition])
    expect(project.games[0].settings.mainMenuScreenId).toBe(screen.id)
    expect(visuals.map((visual: { id: string }) => visual.id)).toEqual(['motion'])
  } finally { result.lease.release() }
})

it('packages a planar world light as Actor source without adding visual assets', async () => {
  const light = { id: 'porch-light', type: 'light2d', radius: 80, intensity: .8, color: '#ffffff' } as const
  const lamp = { id: 'lamp', name: 'Lamp', transform: { x: 65, y: 43, rotation: 0, scaleX: 1, scaleY: 1 }, components: [light] }
  const source = { ...game, levels: [{ ...square, entities: [...square.entities, lamp] }, bridge] }
  const output = await acquireGameWebPackage(source, 'square', new Map(), { fetch: fixtureFetch() })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    const parsed = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(parsed.project.levels[0].entities.at(-1)).toEqual(lamp)
    expect(parsed.visuals).toEqual([])
  } finally { output.lease.release() }
  const invalid = { ...source, levels: [
    { ...square, entities: [{ ...lamp, components: [{ ...light, intensity: 1.1 }] }] }, bridge,
  ] }
  const fetcher = vi.fn(fixtureFetch())
  await expect(acquireGameWebPackage(invalid, 'square', new Map(), { fetch: fetcher }))
    .rejects.toThrow('Invalid light2d component porch-light.')
  expect(fetcher).not.toHaveBeenCalled()
})

it('includes artwork referenced only by the screen HUD and rejects a missing source before fetching', async () => {
  const hud = { ...DEFAULT_GAME_HUD, compositionId: 'health-art' }
  const source = { ...game, games: [{ ...game.games[0], settings: { ...DEFAULT_GAME_SETTINGS, hud } }] }
  const art = { ...newRectLayer(), id: 'hud-panel' }
  const output = await acquireGameWebPackage(source, 'square', new Map([
    ['health-art', { ...emptyScene(), layers: [art] }], ['unused', emptyScene()],
  ]), { fetch: fixtureFetch() })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    const parsed = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(parsed.visuals).toHaveLength(1)
    expect(parsed.visuals[0]).toMatchObject({ id: 'health-art', scene: { layers: [{ id: 'hud-panel' }] } })
    expect(parsed.project.games[0].settings.hud).toEqual(hud)
  } finally { output.lease.release() }
  const fetcher = vi.fn(fixtureFetch())
  await expect(acquireGameWebPackage(source, 'square', new Map(), { fetch: fetcher }))
    .rejects.toThrow('HUD composition: Missing 2D composition health-art.')
  expect(fetcher).not.toHaveBeenCalled()
})

it('pins shared analytical emitter artwork and reports an unsupported source during Play and Build', async () => {
  const layer = { ...newParticleEmitterLayer(), id: 'embers' }
  const visual = { id: 'visual', type: 'visual2d', compositionId: 'effects', emitterLayerId: layer.id } as const
  const old = square.entities[0]
  const source: GameProjectSourceV1 = { ...game, levels: [
    { ...square, entities: [...square.entities, { ...old, id: 'flame-a', name: 'Embers A', components: [visual] },
      { ...old, id: 'flame-b', name: 'Embers B', components: [visual] }] }, bridge,
  ] }
  const composition = { ...emptyScene(), layers: [layer] }
  const sources = new Map([[visual.compositionId, composition]])
  const output = await acquireGameWebPackage(source, 'square', sources, { fetch: fixtureFetch() })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    const parsed = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(parsed.visuals).toHaveLength(1)
    expect(parsed.visuals[0]).toMatchObject({ id: visual.compositionId, scene: { layers: [{ id: layer.id }] } })
    expect(parsed.project.levels[0].entities.slice(1).map((entity: Level['entities'][number]) => entity.components[0])).toEqual([visual, visual])
  } finally { output.lease.release() }
  expect(() => createGameLevelSession(source, square.id)).toThrow('effects/embers: missing 2D composition')
  const unsupported = new Map([[visual.compositionId, { ...composition, layers: [
    layer, { ...layer, id: 'unsupported', particleEmitter: { ...layer.particleEmitter!, mode: 'simulation' as const } },
  ] }]])
  const message = /Embers A.*visual\.emitterLayerId.*unsupported.*simulation mode/
  expect(() => createGameLevelSession(source, square.id, {}, { engine: gameBehaviorReferenceEngine, compositionSources: unsupported })).toThrow(message)
  const fetcher = vi.fn(fixtureFetch())
  await expect(acquireGameWebPackage(source, 'square', unsupported, { fetch: fetcher })).rejects.toThrow(message)
  expect(fetcher).not.toHaveBeenCalled()
})

it('pins the used graph source and cooked instructions and rejects a replaced module', async () => {
  const graph = { id: 'hint', name: 'Hint', version: 1, entries: { enter: 'say' },
    nodes: [{ id: 'say', type: 'hint', text: 'Welcome' }] } as const
  const source = { ...game, behaviorGraphs: [graph], levels: [
    { ...square, behaviors: [{ entityId: 'walker', graphId: graph.id }] }, bridge,
  ] }
  const result = await acquireGameWebPackage(source, 'square', new Map(), { fetch: fixtureFetch() })
  try {
    const files = unzipSync(new Uint8Array(await result.lease.value.arrayBuffer()))
    const content = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(content.project.behaviorGraphs).toEqual([graph])
    expect(content.behaviorPrograms).toEqual([{ version: 1, id: 'hint', entries: { enter: 0 },
      instructions: [{ type: 'hint', opcode: 6, text: 'Welcome' }], nodeIds: ['say'] }])
  } finally { result.lease.release() }
  await expect(acquireGameWebPackage(source, 'square', new Map(), { fetch: async () => new Response('replaced') }))
    .rejects.toThrow('Game behavior WASM integrity check failed.')
})

it('pins the typed data plan and rejects a missing authored hand layer before reading resources', async () => {
  const hand = { ...newRectLayer(), id: 'hand-layer' }
  const scene = { ...emptyScene(), layers: [hand] }
  const graph: GameBehaviorGraph = {
    version: 2, id: 'reach', name: 'Reach', entries: { interact: 'branch' },
    nodes: [{ id: 'branch', type: 'branchCondition', mode: 'true', ifTrue: 'hint' }, { id: 'hint', type: 'hint', text: 'In reach' }],
    dataNodes: [
      { id: 'hand', type: 'handPoint', compositionId: 'player-art', layerId: hand.id, x: 0, y: 0 },
      { id: 'distance', type: 'distance2d' },
      { id: 'limit', type: 'distanceConstant', value: 1 },
      { id: 'compare', type: 'atMost' },
    ],
    dataLinks: [
      { from: { nodeId: 'hand', pinId: 'point' }, to: { nodeId: 'distance', pinId: 'from' } },
      { from: { nodeId: 'hand', pinId: 'point' }, to: { nodeId: 'distance', pinId: 'to' } },
      { from: { nodeId: 'distance', pinId: 'distance' }, to: { nodeId: 'compare', pinId: 'value' } },
      { from: { nodeId: 'limit', pinId: 'distance' }, to: { nodeId: 'compare', pinId: 'limit' } },
      { from: { nodeId: 'compare', pinId: 'result' }, to: { nodeId: 'branch', pinId: 'condition' } },
    ],
  }
  const player = square.entities[0]
  const start: Level = { ...square, entities: [{ ...player, components: [...player.components,
    { id: 'visual', type: 'visual2d', compositionId: 'player-art' }] }], behaviors: [{ entityId: player.id, graphId: graph.id }] }
  const source = { ...game, behaviorGraphs: [graph], levels: [start, bridge] }
  const result = await acquireGameWebPackage(source, 'square', new Map([['player-art', scene]]), { fetch: fixtureFetch() })
  try {
    const bytes = unzipSync(new Uint8Array(await result.lease.value.arrayBuffer()))
    const content = JSON.parse(new TextDecoder().decode(bytes['game.json']))
    expect(content.visuals[0].scene.layers[0].id).toBe(hand.id)
    expect(content.behaviorPrograms[0]).toMatchObject({ version: 2, reachableData: [0, 1, 2, 3],
      dataNodes: [{ type: 'atMost' }, { type: 'distance2d' }, { type: 'handPoint', layerId: hand.id }, { type: 'distanceConstant' }] })
  } finally { result.lease.release() }
  const fetcher = vi.fn<typeof fetch>()
  await expect(acquireGameWebPackage(source, 'square', new Map([['player-art', emptyScene()]]), { fetch: fetcher }))
    .rejects.toThrow(expect.objectContaining({ graphId: graph.id, nodeId: 'hand', pinId: 'layerId' }))
  expect(fetcher).not.toHaveBeenCalled()
})

it('pins one shared 2D machine source and reports the same stale clip during Play and Build admission', async () => {
  const { project, scene, ids } = makeGameAnimationFixture()
  const sources = new Map([[ids.composition, scene]])
  const result = await acquireGameWebPackage(project, { gameId: ids.game }, sources, { fetch: fixtureFetch() })
  try {
    const files = unzipSync(new Uint8Array(await result.lease.value.arrayBuffer()))
    const content = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(content.visuals).toHaveLength(1)
    expect(content.visuals[0].scene.stateMachines).toEqual(scene.stateMachines)
    const [player, second] = content.project.levels[0].entities
    for (const actor of [player, second]) expect(actor.components).toContainEqual(expect.objectContaining({
      type: 'animationController2d', stateMachineId: ids.machine, speedParameterId: ids.speed,
    }))
  } finally { result.lease.release() }
  const incomplete = new Map([[ids.composition, { ...scene, timelines: scene.timelines.filter(timeline => timeline.id !== ids.runClip) }]])
  const diagnostic = /Locomotion test\/Player\/Animation Controller.*Run \(run\).*run-clip/
  expect(() => createGameLevelSession(project, ids.level, {}, { engine: gameBehaviorReferenceEngine,
    compositionSources: incomplete, createAnimator: createGameActorAnimator })).toThrow(diagnostic)
  const fetcher = vi.fn<typeof fetch>()
  await expect(acquireGameWebPackage(project, { gameId: ids.game }, incomplete, { fetch: fetcher }))
    .rejects.toThrow(diagnostic)
  expect(fetcher).not.toHaveBeenCalled()
})

it('rejects a broken spawn ahead of bundle loading and traverses cycles once', async () => {
  const fetcher = vi.fn<typeof fetch>()
  const broken = { ...game, levels: [square, { ...bridge, spawns: [] }] }
  await expect(acquireGameWebPackage(broken, 'square', new Map(), { fetch: fetcher })).rejects.toThrow('missing destination spawn')
  expect(fetcher).not.toHaveBeenCalled()
  const playerlessExit = { ...game, levels: [square, { ...bridge, entities: [] }] }
  await expect(acquireGameWebPackage(playerlessExit, 'square', new Map(), { fetch: fetcher })).rejects.toThrow('No player for spawn Arrival in Bridge.')
  expect(fetcher).not.toHaveBeenCalled()
  const cycle = { ...game, levels: [square, { ...bridge, exits: [{ id: 'return', entityId: 'walker', levelId: 'square', spawnId: 'arrival' }] }] }
  expect(gameLevelClosure(cycle, 'square').map(level => level.id)).toEqual(['square', 'bridge'])
})

it('packages a saved playerless entry with its legacy spawn intact', async () => {
  const entry: Level = { ...bridge, entities: [] }
  const playerless = {
    ...game, games: [{ ...game.games[0], entryLevelId: entry.id, levelIds: [entry.id] }], levels: [entry],
  }
  const output = await acquireGameWebPackage(playerless, { gameId: 'valley' }, new Map(), { fetch: fixtureFetch() })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    const content = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(content.entryLevelId).toBe(entry.id)
    expect(content.project.levels).toEqual([entry])
  } finally { output.lease.release() }
})

it('pins each reachable level’s independent Camera2D in the portable content', async () => {
  const camera2d = { id: 'courtyard-camera', name: 'Courtyard Camera', x: 28, y: 40, viewHeight: 44 }
  const bridgeCamera = { ...camera2d, id: 'bridge-camera', x: 80 }
  const source = { ...game, levels: [{ ...square, camera2d }, { ...bridge, camera2d: bridgeCamera }] }
  const output = await acquireGameWebPackage(source, 'square', new Map(), { fetch: fixtureFetch() })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    const content = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(content.project.levels.map((level: Level) => level.camera2d)).toEqual([camera2d, bridgeCamera])
  } finally { output.lease.release() }
})

it('packages a linked composition used only by a constructed member and plays its authored pose', async () => {
  const transform = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }
  const definition: EntityDefinition = { id: 'door', name: 'Door', revision: 2, components: [], assembly: {
    version: 1, members: [{ id: 'leaf', name: 'Leaf', transform: { ...transform, x: 50 }, components: [] },
      { id: 'handle', name: 'Handle', parentId: 'leaf', transform: { ...transform, x: 10 },
        components: [{ id: 'art', type: 'visual2d', compositionId: 'handleArt' }] }],
    hinge: { memberId: 'leaf', pivot: { x: -20, y: 0 }, angleDegrees: 90, initialPose: 'ajar' },
  } }
  let id = 0
  const source = placeGameAssembly({ ...game, definitions: [definition] }, 'square', {
    id: 'door-a', name: 'Door', definitionId: definition.id, transform: { ...transform, x: 35, y: 40 }, components: [],
  }, () => `member-${++id}`)
  const scene = emptyScene()
  const result = await acquireGameWebPackage(source, 'square', new Map([['handleArt', scene]]), { fetch: fixtureFetch() })
  try {
    const files = unzipSync(new Uint8Array(await result.lease.value.arrayBuffer()))
    const content = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(content.visuals.map((visual: { id: string }) => visual.id)).toEqual(['handleArt'])
    expect(content.project.definitions).toEqual([definition])
    expect(content.project.levels[0]).toEqual(source.levels[0])
    const runtime = createGameLevelSession(content.project, 'square')
    try {
      const handle = runtime.frame.actors.find(actor => actor.name === 'Handle')!
      expect(handle.compositionId).toBe('handleArt')
      expect(handle.rotation).toBeCloseTo(45)
      expect(handle.x).toBeCloseTo(65 + 30 / Math.sqrt(2))
      expect(handle.y).toBeCloseTo(40 + 30 / Math.sqrt(2))
    } finally { runtime.stop() }
  } finally { result.lease.release() }
})

it('packages the named game from its saved entry with its authored display and input', async () => {
  const display = { width: 120, height: 240, scaling: 'integer' } as const
  const input = { ...DEFAULT_GAME_INPUT_MAP, keyboard: { ...DEFAULT_GAME_INPUT_MAP.keyboard, interact: ['KeyF'] } }
  const configured: GameProjectSourceV1 = {
    ...game,
    games: [...game.games, { ...game.games[0], id: 'second', entryLevelId: 'bridge',
      settings: { ...DEFAULT_GAME_SETTINGS, editorStartupLevelId: 'square', display, input } }],
  }
  const output = await acquireGameWebPackage(configured, { gameId: 'second' }, new Map(), { fetch: fixtureFetch() })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    const content = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(content.id).toBe('second')
    expect(content.entryLevelId).toBe('bridge')
    expect(content.project.levels.map((level: Level) => level.id)).toEqual(['bridge'])
    expect(content.project.games[0].settings.display).toEqual(display)
    expect(content.project.games[0].settings.input).toEqual(input)
    expect(content.project.games[0].settings.editorStartupLevelId).toBeUndefined()
    expect(configured.games[1].settings?.editorStartupLevelId).toBe('square')
  } finally { output.lease.release() }
})

it('cooks the authored EntryFlow destination and blocks a missing target before fetching the runtime', async () => {
  const entryFlow = createGameEntryFlow('valley', 'bridge')
  const configured = { ...game, games: [{ ...game.games[0], entryFlow }] }
  const fetcher = vi.fn(fixtureFetch())
  const output = await acquireGameWebPackage(configured, { gameId: 'valley' }, new Map(), { fetch: fetcher })
  try {
    const files = unzipSync(new Uint8Array(await output.lease.value.arrayBuffer()))
    const content = JSON.parse(new TextDecoder().decode(files['game.json']))
    expect(content.entryLevelId).toBe('bridge')
    expect(content.project.games[0].entryLevelId).toBe('bridge')
    expect(content.project.games[0].entryFlow).toEqual(entryFlow)
    expect(content.project.levels.map((level: Level) => level.id)).toEqual(['bridge'])
  } finally { output.lease.release() }
  fetcher.mockClear()
  const broken = { ...configured, levels: [square] }
  await expect(acquireGameWebPackage(broken, { gameId: 'valley' }, new Map(), { fetch: fetcher }))
    .rejects.toThrow('Load Level (load-level): Missing Game level bridge.')
  expect(fetcher).not.toHaveBeenCalled()
})
