import type { ChronoScene } from '../../types'
import { assetSourcePool } from '../../asset/sources'
import { BoundedBinaryReader } from '../../resources/io'
import { downloadOutput, editorOutputResources, outputJson } from '../../export/resources'
import { embedAssetSourcesInScope, portableSceneInScope } from '../../export/portable/PortableSceneOutput'
import { ZipWriter } from '../../export/sequence/ZipWriter'
import { assertPlaybackCompatibility } from '../../player/PlaybackCompatibility'
import { compileGameBehaviorProgram } from '../behavior/compiler'
import { gameBehaviorReferenceEngine, type GameBehaviorExecutable } from '../behavior/engine'
import { GAME_BEHAVIOR_PROGRAM_VERSION, GAME_BEHAVIOR_REGISTRY_VERSION, gameBehaviorReachableInstructions } from '../behavior/program'
import { GAME_BEHAVIOR_WASM_FILE, GAME_BEHAVIOR_WASM_INTEGRITY, GAME_BEHAVIOR_WASM_MAX_BYTES, GAME_BEHAVIOR_WASM_URL } from '../behavior/wasm/artifact'
import { GAME_BEHAVIOR_WASM_ABI } from '../behavior/wasm/engine'
import { assertGameProject } from '../validation'
import { describeLevelIssues, resolveLevelEntities } from '../project'
import { createGameHandPoseSampler } from '../render/GameHandPoseSampler'
import { gameLevelHudCanvasPixels, gameUiScreenCanvasPixels } from '../render/GameUiScreenPainter'
import { assertGameWorldVisualBudget } from '../render/gameVisualBudget'
import { createGameActorAnimator } from '../animation/GameActorAnimator'
import { createGameLevelEntrySession, createGameLevelSession } from '../runtime'
import { resolveGameLaunch } from '../setup/gameLaunch'
import { gameSettingsFor, withoutLegacyGameEditorStartup } from '../setup/gameSettings'
import { resolveGameTileMapScenes } from '../tilemap/tileMapVisual'
import type { GameProjectSourceV1, Level } from '../types'
import { resolveGameLevelHud } from '../ui-screen/hudComposition'
import { resolveGameLoadingScreenForRun, resolveGameMainMenuScreenForRun, resolveGamePauseScreenForRun,
  resolveGameResultScreenForRun, resolveGameUiScreenVisualLink } from '../ui-screen'
import { GAME_PACKAGE_BYTES, GAME_PACKAGE_VISUAL_LIMIT, GAME_PLAYER_VERSION, type GamePackageContent, type GamePackageManifest } from './packageFormat'
import { gamePlayerHtml } from './gamePlayerHtml'
import { assertMotionHudCommandDestination } from '../ui-screen/motionHudControls'

/** Follow outgoing level references in stable discovery order. Gameplay cycles
 * are valid. Missing target levels retain their originating exit in the error. */
export function gameLevelClosure(project: GameProjectSourceV1, entry: string): Level[] {
  const byId = new Map(project.levels.map(level => [level.id, level]))
  const queue = [entry]
  const visited = new Set(queue)
  const result: Level[] = []
  for (const id of queue) {
    const level = byId.get(id)
    if (!level) throw new Error(`Missing Game level ${id}.`)
    result.push(level)
    for (const exit of level.exits) {
      if (!byId.has(exit.levelId)) throw new Error(`Exit ${exit.id}: missing level ${exit.levelId}.`)
      if (!visited.has(exit.levelId)) { visited.add(exit.levelId); queue.push(exit.levelId) }
    }
  }
  return result
}

/** Create a browser-readable SRI value for the exact bytes placed in the ZIP. */
async function integrity(input: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', input)
  return 'sha256-' + btoa(String.fromCharCode(...Array.from(new Uint8Array(digest))))
}

/** Pin the selected game and its composition sources through package creation.
 * Required invalid references or failed embedding abort before publication.
 * The caller owns the finished ZIP lease and must release it. */
export async function acquireGameWebPackage(project: GameProjectSourceV1, target: { gameId: string } | string,
  linkedCompositions: ReadonlyMap<string, ChronoScene>, options: { signal?: AbortSignal; runtimeUrl?: string; fetch?: typeof fetch } = {}) {
  const { signal, runtimeUrl = '/game/chorono-game.generated.js' } = options
  const fetcher = options.fetch ?? globalThis.fetch
  assertGameProject(project)
  const { game, level: entry, flow, spawnId } = resolveGameLaunch(project, target)
  const settings = gameSettingsFor(game)
  const { input, display, pauseScreenId, mainMenuScreenId, loadingScreenId, resultScreenId } = settings
  const entryLevelId = entry.id
  const levels = gameLevelClosure(project, entryLevelId)
  const tileSources = resolveGameTileMapScenes({ levels, tileAtlases: project.tileAtlases })
  const compositions = new Map([...Array.from(linkedCompositions), ...Array.from(tileSources)])
  const ids = new Set(compositions.keys()), visualIds = new Set(tileSources.keys())
  const levelHud = new Map(levels.map(level => [level.id,
    resolveGameLevelHud(level, settings, project.uiScreens, compositions, project.definitions)] as const))
  const pauseScreen = resolveGamePauseScreenForRun(pauseScreenId, project.uiScreens, compositions, project.definitions)
  const mainMenu = resolveGameMainMenuScreenForRun(mainMenuScreenId, project.uiScreens, compositions, project.definitions)
  const loading = resolveGameLoadingScreenForRun(loadingScreenId, project.uiScreens, compositions, project.definitions)
  const result = resolveGameResultScreenForRun(resultScreenId, project.uiScreens, compositions, project.definitions)
  const flowScreens = [pauseScreen, mainMenu, loading, result].filter(screen => screen !== undefined)
  const hudScreens = Array.from(levelHud.values()).flatMap(hud => hud.screen ? [hud.screen] : [])
  const screenPixels = flowScreens.reduce((pixels, screen) =>
    gameUiScreenCanvasPixels(screen, compositions, pixels, project.definitions), 0)
  levelHud.forEach(hud => { if (hud.legacy?.compositionId) visualIds.add(hud.legacy.compositionId) })
  const definitionIds = new Set(levels.flatMap(level => level.entities.flatMap(entity => entity.definitionId ? [entity.definitionId] : [])))
  for (const screen of [...hudScreens, ...flowScreens]) {
    for (const element of screen.elements) {
      const link = resolveGameUiScreenVisualLink(element, project.definitions)
      if (link) visualIds.add(link.compositionId)
      if (element.kind === 'button' && element.visualDefinitionId) definitionIds.add(element.visualDefinitionId)
    }
  }
  const availableAssets = new Map(Array.from(compositions.values()).flatMap(scene => scene.assets.map(asset => [asset.id, asset] as const)))
  const graphs = new Set(levels.flatMap(level => (level.behaviors ?? []).map(binding => binding.graphId)))
  const behaviorGraphs = (project.behaviorGraphs ?? []).filter(graph => graphs.has(graph.id))
  const behaviorPrograms = behaviorGraphs.map(compileGameBehaviorProgram)
  const soundIds = new Set(behaviorPrograms.flatMap(program => {
    const addresses = program.version === 2 ? gameBehaviorReachableInstructions(program) : program.nodeIds.map((_, pc) => pc)
    return addresses.flatMap(pc => {
      const node = program.instructions[pc]
      return node.type === 'playSound' ? [node.assetId] : []
    })
  }))
  const audio = Array.from(soundIds).sort().map(id => {
    const asset = availableAssets.get(id)
    if (asset?.type !== 'audio') throw new Error(`Missing Game sound ${id}.`)
    const { runtime, ...source } = asset
    void runtime
    return source
  })
  const executable: GameBehaviorExecutable = {
    engine: gameBehaviorReferenceEngine, compositionSources: compositions, createHandSampler: createGameHandPoseSampler,
    createAnimator: createGameActorAnimator,
    programs: new Map(behaviorPrograms.map(program => [program.id, program])), audioAssetIds: audio.map(asset => asset.id),
  }
  for (const level of levels) {
    const issues = describeLevelIssues(project, level, ids, compositions)
    if (issues.length) throw new Error(`${level.name}: ${issues[0]}`)
    const candidate = level.id === entryLevelId
      ? createGameLevelEntrySession(project, level.id, executable, input, display, spawnId, settings.data).session
      : createGameLevelSession(project, level.id, {}, executable, input, display, settings.data)
    try {
      const hud = levelHud.get(level.id)!
      assertMotionHudCommandDestination(hud.screen, candidate.acceptsHudCommands)
      assertGameWorldVisualBudget(candidate.frame, compositions,
        gameLevelHudCanvasPixels(hud, compositions, screenPixels, project.definitions))
    }
    finally { candidate.stop() }
    for (const exit of level.exits) {
      createGameLevelSession(project, exit.levelId, { spawnId: exit.spawnId }, executable, input, display, settings.data).stop()
    }
    for (const entity of resolveLevelEntities(project, level).entities) for (const component of entity.components) {
      if (component.type === 'visual2d') visualIds.add(component.compositionId)
    }
  }
  if (visualIds.size > GAME_PACKAGE_VISUAL_LIMIT) {
    throw new Error(`Game package supports up to ${GAME_PACKAGE_VISUAL_LIMIT} referenced 2D compositions.`)
  }
  // Tile artwork is regenerated from the pinned embedded Atlas in Player 25.
  // Serializing the derived compositions would repeat a raster for every map.
  const sources = Array.from(visualIds).sort().filter(id => !tileSources.has(id)).map(id => ({ id, scene: compositions.get(id)! }))
  const definitions = project.definitions.filter(definition => definitionIds.has(definition.id))
  const setupFlowIds = new Set(definitions.flatMap(definition => definition.setupFlow ? [definition.setupFlow.flowId] : []))
  const cookedLevels = project.prefabs?.length ? levels.map(level => ({ ...level, entities: level.entities.map(actor => {
    const { prefabMember: _authoringLink, ...record } = actor
    return record
  }) })) : levels
  const packageSource = { ...project, levels: cookedLevels, behaviorGraphs, definitions,
    games: [{ ...withoutLegacyGameEditorStartup(game), entryLevelId, ...(flow && { entryFlow: flow }), levelIds: levels.map(level => level.id) }] }
  delete packageSource.prefabs
  const tileAtlasIds = new Set(levels.flatMap(level => level.tileMaps?.map(map => map.atlasId) ?? []))
  if (tileAtlasIds.size) packageSource.tileAtlases = project.tileAtlases?.filter(atlas => tileAtlasIds.has(atlas.id))
  else delete packageSource.tileAtlases
  if (setupFlowIds.size) packageSource.setupFlows = project.setupFlows?.filter(flow => setupFlowIds.has(flow.id))
  else delete packageSource.setupFlows
  const authoredScreens = new Map((project.uiScreens ?? []).map(screen => [screen.id, screen]))
  const screenIds = new Set([...Array.from(levelHud.values()).flatMap(hud => hud.authoredScreenId ? [hud.authoredScreenId] : []),
    ...flowScreens.map(screen => screen.id)])
  const uiScreens = Array.from(screenIds, id => authoredScreens.get(id)!)
  if (uiScreens.length) packageSource.uiScreens = uiScreens
  else delete packageSource.uiScreens
  if (project.libraryFolders && (project.uiScreens?.length || project.setupFlows?.length || project.prefabs?.length || project.tileAtlases?.length)) {
    packageSource.libraryFolders = Object.fromEntries(Object.entries(project.libraryFolders)
      .filter(([key]) => !key.startsWith('ui-screen/') && !key.startsWith('prefab/') && !key.startsWith('tile-atlas/')
        && (!key.startsWith('setup-flow/') || setupFlowIds.has(key.slice('setup-flow/'.length)))))
  }
  const lease = await assetSourcePool.withAssets([...sources.flatMap(value => value.scene.assets), ...audio], () =>
    editorOutputResources.run(async (scope, active) => {
      const reader = new BoundedBinaryReader({ maxBytes: 24 * 1024 ** 2, budget: scope.budget })
      const response = await fetcher(runtimeUrl, { signal: active })
      const runtime = await reader.readResponse(response, { signal: active })
      let wasm: Awaited<ReturnType<BoundedBinaryReader['readResponse']>> | undefined
      const zip = new ZipWriter({ scope, maxBytes: 96 * 1024 ** 2, maxEntries: 5 })
      try {
        const wasmReader = new BoundedBinaryReader({ maxBytes: GAME_BEHAVIOR_WASM_MAX_BYTES, budget: scope.budget })
        wasm = await wasmReader.readResponse(await fetcher(GAME_BEHAVIOR_WASM_URL, {
          signal: active, integrity: GAME_BEHAVIOR_WASM_INTEGRITY,
        }), { signal: active })
        const wasmIntegrity = await integrity(wasm.buffer)
        if (wasmIntegrity !== GAME_BEHAVIOR_WASM_INTEGRITY) throw new Error('Game behavior WASM integrity check failed.')
        const visuals: GamePackageContent['visuals'][number][] = []
        for (const source of sources) {
          assertPlaybackCompatibility(source.scene)
          const scene = await portableSceneInScope(source.scene, scope, active, fetcher)
          await embedAssetSourcesInScope(scene.assets, scope, active, fetcher, true)
          visuals.push({ id: source.id, scene })
        }
        await embedAssetSourcesInScope(audio, scope, active, fetcher, true)
        const content: GamePackageContent = { version: 1, id: game.id, entryLevelId, project: packageSource, behaviorPrograms, visuals, audio }
        const json = outputJson(scope, content, { maxChars: GAME_PACKAGE_BYTES, maxBytes: GAME_PACKAGE_BYTES })
        const bytes = scope.own(Math.max(1, json.value.length * 3), () => new TextEncoder().encode(json.value))
        const manifest: GamePackageManifest = {
          version: 1, runtimeVersion: GAME_PLAYER_VERSION, contentIntegrity: await integrity(bytes.value.buffer),
          runtimeIntegrity: await integrity(runtime.buffer),
          behavior: { programVersion: GAME_BEHAVIOR_PROGRAM_VERSION, registryVersion: GAME_BEHAVIOR_REGISTRY_VERSION,
            abiVersion: GAME_BEHAVIOR_WASM_ABI, wasmIntegrity },
        }
        scope.check(active)
        await zip.addBlob('index.html', new Blob([gamePlayerHtml(manifest)], { type: 'text/html' }), active)
        await zip.addBlob('manifest.json', new Blob([JSON.stringify(manifest)], { type: 'application/json' }), active)
        await zip.addBlob('game.json', new Blob([bytes.value.buffer], { type: 'application/json' }), active)
        await zip.addBlob('game.js', new Blob([runtime.buffer], { type: 'text/javascript' }), active)
        await zip.addBlob(GAME_BEHAVIOR_WASM_FILE, new Blob([wasm.buffer], { type: 'application/wasm' }), active)
        const output = zip.finishOwned()
        scope.adopt(output)
        return output.value
      } finally { wasm?.release(); runtime.release(); zip.dispose() }
    }, { signal }))
  const name = game.name.trim().replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 80) || 'game'
  return { lease, filename: `${name}.chorono-game.zip` }
}

/** Deliver the same bounded web package from the editor's browser host. */
export async function downloadGameWebPackage(project: GameProjectSourceV1, target: { gameId: string } | string,
  compositions: ReadonlyMap<string, ChronoScene>, signal?: AbortSignal): Promise<void> {
  const { lease, filename } = await acquireGameWebPackage(project, target, compositions, { signal })
  try { downloadOutput(lease, value => value, filename) }
  finally { lease.release() }
}
