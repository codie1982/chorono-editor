import type { ChronoScene, Layer } from '../../types'
import type { GameVisual2D, Level } from '../types'

/** One source choice for a new link. Identity is scoped to its composition. */
export interface GameParticleEmitterOption { readonly id: string; readonly name: string }

/** Return a whole-composition emitter capability issue before offering any
 * layer choices. The Game visual draws the whole composition, so a different
 * layer's unsupported execution mode would still affect packaged playback. */
function compositionEmitterIssue(scene: ChronoScene): string | undefined {
  for (const layer of scene.layers) {
    const data = layer.particleEmitter
    if (layer.type === 'particleEmitter' && data && data.mode !== 'simple') {
      return `Particle layer ${layer.name} (${layer.id}) uses ${data.mode ?? 'unknown'} mode. Game Particle Emitter requires an analytical composition.`
    }
  }
  if (scene.composition.depth25d?.enabled && scene.composition.depth25d.schemaVersion === 2) {
    return 'Game Particle Emitter requires a planar 2D composition for its placement guide.'
  }
}

/** Explicit path/source-layer emission must resolve within the same retained
 * composition. Preserve broken links and report them instead of substituting
 * another geometry layer. */
function emissionSourceIssue(scene: ChronoScene, layer: Layer): string | undefined {
  const emitter = layer.particleEmitter?.emitter
  if (emitter?.shape !== 'path' && emitter?.shape !== 'sourceLayer') return
  const id = emitter.shape === 'path' ? emitter.area?.pathLayerId : emitter.area?.sourceLayerId
  if (!id || id === layer.id || !scene.layers.some(source => source.id === id)) {
    return `Particle layer ${layer.name} (${layer.id}) has a missing ${emitter.shape === 'path' ? 'path' : 'emission geometry'} source${id ? ` (${id})` : ''}.`
  }
}

/** List compatible analytical emitter layers in authored order. Drafts with
 * missing local geometry and compositions containing unsupported particle
 * modes stay out of dedicated emitter picks. Ordinary Visual2D is unaffected. */
export function gameParticleEmitterOptions(scene: ChronoScene): readonly GameParticleEmitterOption[] {
  if (compositionEmitterIssue(scene)) return []
  return scene.layers.flatMap(layer => layer.type === 'particleEmitter' && layer.particleEmitter?.mode === 'simple'
    && !emissionSourceIssue(scene, layer) ? [{ id: layer.id, name: layer.name }] : [])
}

/** Diagnose a saved explicit link from the already resolved composition map.
 * Plain Visual2D keeps its existing admission and does not declare an emitter. */
export function describeGameEmitterIssue(visual: GameVisual2D, source: ChronoScene | undefined): string | undefined {
  if (visual.emitterLayerId === undefined) return
  const layerId = visual.emitterLayerId
  const location = `Particle Emitter ${visual.compositionId}/${layerId}`
  if (!source) return `${location}: missing 2D composition.`
  const target = source.layers.find(layer => layer.id === layerId)
  if (!target || target.type !== 'particleEmitter' || !target.particleEmitter) return `${location}: missing Particle Emitter layer.`
  const issue = compositionEmitterIssue(source) ?? emissionSourceIssue(source, target)
  if (issue) return `${location}: ${issue}`
}

/** Validate dedicated links on already resolved level Actors, including
 * inherited definitions and effective field overrides. Issues identify the
 * placed Actor, component, composition and source layer for repair. */
export function describeLevelEmitterIssues(level: Level, sources?: ReadonlyMap<string, ChronoScene>): string[] {
  const issues: string[] = []
  for (const actor of level.entities) {
    for (const component of actor.components) {
      if (component.type !== 'visual2d' || component.emitterLayerId === undefined) continue
      const issue = describeGameEmitterIssue(component, sources?.get(component.compositionId))
      if (issue) issues.push(`${actor.name} (${actor.id}) at ${component.id}.emitterLayerId: ${issue}`)
    }
  }
  return issues
}
