import type { ChronoScene } from '../../types'
import { assetSourcePool } from '../../asset/sources'
import { BoundedBinaryReader } from '../../resources/io'
import { downloadOutput, editorOutputResources, outputJson } from '../../export/resources'
import { embedAssetSourcesInScope, portableSceneInScope } from '../../export/portable/PortableSceneOutput'
import { ZipWriter } from '../../export/sequence/ZipWriter'
import { assertPlaybackCompatibility } from '../../player/PlaybackCompatibility'
import { assertGameProject } from '../validation'
import { describeLevelIssues, resolveLevelEntities } from '../project'
import { createGameLevelSession } from '../runtime/createGameLevelSession'
import { resolveGameLaunch } from '../setup/gameLaunch'
import type { GameProjectSourceV1, Level } from '../types'
import { GAME_PACKAGE_BYTES, GAME_PLAYER_VERSION, type GamePackageContent, type GamePackageManifest } from './packageFormat'
import { gamePlayerHtml } from './gamePlayerHtml'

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
  compositions: ReadonlyMap<string, ChronoScene>, options: { signal?: AbortSignal; runtimeUrl?: string; fetch?: typeof fetch } = {}) {
  const { signal, runtimeUrl = '/game/chorono-game.generated.js' } = options
  const fetcher = options.fetch ?? globalThis.fetch
  assertGameProject(project)
  const { game, level: entry } = resolveGameLaunch(project, target)
  const entryLevelId = entry.id
  const levels = gameLevelClosure(project, entryLevelId)
  const ids = new Set(compositions.keys()), visualIds = new Set<string>()
  const availableAssets = new Map(Array.from(compositions.values()).flatMap(scene => scene.assets.map(asset => [asset.id, asset] as const)))
  const graphs = new Set(levels.flatMap(level => (level.behaviors ?? []).map(binding => binding.graphId)))
  const behaviorGraphs = (project.behaviorGraphs ?? []).filter(graph => graphs.has(graph.id))
  const soundIds = new Set(behaviorGraphs.flatMap(graph => graph.nodes.flatMap(node => node.type === 'playSound' ? [node.assetId] : [])))
  const audio = Array.from(soundIds).sort().map(id => {
    const asset = availableAssets.get(id)
    if (asset?.type !== 'audio') throw new Error(`Missing Game sound ${id}.`)
    const { runtime, ...source } = asset
    void runtime
    return source
  })
  for (const level of levels) {
    const issues = describeLevelIssues(project, level, ids)
    if (issues.length) throw new Error(`${level.name}: ${issues[0]}`)
    createGameLevelSession(project, level.id).stop()
    for (const exit of level.exits) createGameLevelSession(project, exit.levelId, { spawnId: exit.spawnId }).stop()
    for (const entity of resolveLevelEntities(project, level).entities) for (const component of entity.components) {
      if (component.type === 'visual2d') visualIds.add(component.compositionId)
    }
  }
  const sources = Array.from(visualIds).sort().map(id => ({ id, scene: compositions.get(id)! }))
  const definitionIds = new Set(levels.flatMap(level => level.entities.flatMap(entity => entity.definitionId ? [entity.definitionId] : [])))
  const packageSource = { ...project, levels, behaviorGraphs, definitions: project.definitions.filter(definition => definitionIds.has(definition.id)),
    games: [{ ...game, entryLevelId, levelIds: levels.map(level => level.id) }] }
  const lease = await assetSourcePool.withAssets([...sources.flatMap(value => value.scene.assets), ...audio], () =>
    editorOutputResources.run(async (scope, active) => {
      const reader = new BoundedBinaryReader({ maxBytes: 24 * 1024 ** 2, budget: scope.budget })
      const response = await fetcher(runtimeUrl, { signal: active })
      const runtime = await reader.readResponse(response, { signal: active })
      const zip = new ZipWriter({ scope, maxBytes: 96 * 1024 ** 2, maxEntries: 4 })
      try {
        const visuals: GamePackageContent['visuals'][number][] = []
        for (const source of sources) {
          assertPlaybackCompatibility(source.scene)
          const scene = await portableSceneInScope(source.scene, scope, active, fetcher)
          await embedAssetSourcesInScope(scene.assets, scope, active, fetcher, true)
          visuals.push({ id: source.id, scene })
        }
        await embedAssetSourcesInScope(audio, scope, active, fetcher, true)
        const content: GamePackageContent = { version: 1, id: game.id, entryLevelId, project: packageSource, visuals, audio }
        const json = outputJson(scope, content, { maxChars: GAME_PACKAGE_BYTES, maxBytes: GAME_PACKAGE_BYTES })
        const bytes = scope.own(Math.max(1, json.value.length * 3), () => new TextEncoder().encode(json.value))
        const manifest: GamePackageManifest = {
          version: 1, runtimeVersion: GAME_PLAYER_VERSION, contentIntegrity: await integrity(bytes.value.buffer),
          runtimeIntegrity: await integrity(runtime.buffer),
        }
        scope.check(active)
        await zip.addBlob('index.html', new Blob([gamePlayerHtml(manifest)], { type: 'text/html' }), active)
        await zip.addBlob('manifest.json', new Blob([JSON.stringify(manifest)], { type: 'application/json' }), active)
        await zip.addBlob('game.json', new Blob([bytes.value.buffer], { type: 'application/json' }), active)
        await zip.addBlob('game.js', new Blob([runtime.buffer], { type: 'text/javascript' }), active)
        const output = zip.finishOwned()
        scope.adopt(output)
        return output.value
      } finally { runtime.release(); zip.dispose() }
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
