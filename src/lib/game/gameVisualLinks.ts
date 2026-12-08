import type { ChronoScene } from '../types'
import { resolveGameComponents } from './project'
import { gameLayerOptions } from './gameLayerSource'
import { gameModelKey } from './model/gameModelLink'
import { gameModelParts } from './model/gameModelSources'
import { gameParticleEmitterOptions } from './particles/gameParticleEmitter'
import { modelAssetIds } from '../model3d/content/modelContent'
import { modelTextureAssetIds } from '../model3d/texture/modelTextureSets'
import { canPlaceGameSprite } from './sprite/gameSpriteSource'
import type { GameComponent, GameModelLink, GameProjectSourceV1, GameVisual2D } from './types'

/** A Game-facing source address. Sprite footprint and derived composition IDs
 * belong to the component, since different placements can use different sizes. */
export type GameVisualLink =
  | { readonly kind: 'sprite'; readonly assetId: string }
  | { readonly kind: 'model'; readonly model: GameModelLink }
  | { readonly kind: 'composition'; readonly compositionId: string }
  | { readonly kind: 'layer' | 'emitter'; readonly compositionId: string; readonly layerId: string }

export interface GameVisualLinkOption {
  readonly link: GameVisualLink
  readonly name: string
}

export interface GameVisualLinkUse extends GameVisualLinkOption {
  readonly actors: number
}

/** Resolve the exact link, independent of the name or its current revision. */
export function gameVisualLink(visual: GameVisual2D): GameVisualLink {
  if (visual.sprite) return { kind: 'sprite', assetId: visual.sprite.assetId }
  if (visual.model) return { kind: 'model', model: visual.model }
  if (visual.sourceLayerId) return { kind: 'layer', compositionId: visual.compositionId, layerId: visual.sourceLayerId }
  if (visual.emitterLayerId) return { kind: 'emitter', compositionId: visual.compositionId, layerId: visual.emitterLayerId }
  return { kind: 'composition', compositionId: visual.compositionId }
}

/** Compare tuples of stable IDs without relying on human-readable labels. */
export function gameVisualLinkKey(link: GameVisualLink): string {
  if (link.kind === 'sprite') return 'sprite/' + link.assetId
  if (link.kind === 'model') return 'model/' + gameModelKey(link.model)
  return link.kind + '/' + JSON.stringify(['layerId' in link ? link.layerId : '', link.compositionId])
}

/** Resolve project candidates for the picker. Missing records never become a
 * destination. The caller still checks the chosen option against the live source. */
export function gameVisualLinkOptions(project: Pick<ChronoScene, 'assets' | 'projectModelScenes'>,
  compositions: ReadonlyMap<string, ChronoScene>): readonly GameVisualLinkOption[] {
  const options: GameVisualLinkOption[] = []
  const assetIds = new Set(project.assets.map(asset => asset.id))
  for (const asset of project.assets) if (canPlaceGameSprite(asset)) {
    options.push({ link: { kind: 'sprite', assetId: asset.id }, name: asset.name })
  }
  for (const scene of project.projectModelScenes ?? []) {
    if ([...modelAssetIds(scene.model3d), ...modelTextureAssetIds(scene.model3d, false)].some(id => !assetIds.has(id))) continue
    options.push({ link: { kind: 'model', model: { sceneId: scene.id } }, name: scene.name })
    for (const { link, name } of gameModelParts(scene, project.assets))
      options.push({ link: { kind: 'model', model: link }, name: `${scene.name} / ${name}` })
  }
  for (const [compositionId, source] of Array.from(compositions)) {
    const name = source.composition.id
    options.push({ link: { kind: 'composition', compositionId }, name })
    for (const layer of gameLayerOptions(source)) options.push({
      link: { kind: 'layer', compositionId, layerId: layer.id }, name: `${name} / ${layer.name}`,
    })
    for (const layer of gameParticleEmitterOptions(source)) options.push({
      link: { kind: 'emitter', compositionId, layerId: layer.id }, name: `${name} / ${layer.name}`,
    })
  }
  return options
}

/** Index shared, local, and inherited visual references for the library.
 * Definitions and recipes with no current instance also remain repairable. */
export function gameVisualLinkUses(project: GameProjectSourceV1 | undefined): readonly GameVisualLinkUse[] {
  if (!project) return []
  const result = new Map<string, GameVisualLinkUse>()
  const definitions = new Map(project.definitions.map(definition => [definition.id, definition]))
  const add = (name: string, components: readonly GameComponent[], actors: number) => {
    const visual = components.find(component => component.type === 'visual2d')
    if (!visual) return
    const link = gameVisualLink(visual)
    const key = gameVisualLinkKey(link)
    const existing = result.get(key)
    result.set(key, { link, name: existing?.name ?? name, actors: (existing?.actors ?? 0) + actors })
  }
  for (const definition of project.definitions) {
    add(definition.name, definition.components, 0)
    for (const member of definition.assembly?.members ?? []) add(member.name, member.components, 0)
  }
  for (const flow of project.setupFlows ?? []) for (const member of flow.members) {
    add(`${flow.name} / ${member.name}`, member.components, 0)
  }
  for (const level of project.levels) for (const actor of level.entities) {
    add(actor.name, resolveGameComponents(actor, actor.definitionId ? definitions.get(actor.definitionId) : undefined), 1)
  }
  return Array.from(result.values())
}

/** Replace only the addressed source fields across Game. Identity, pose,
 * parents, components, collision, and reusable instance overrides survive. */
export function relinkGameVisuals(project: GameProjectSourceV1, previous: GameVisualLink, replacement: GameVisualLink): GameProjectSourceV1 {
  if (previous.kind !== replacement.kind) throw new Error('Choose a compatible replacement source.')
  const oldKey = gameVisualLinkKey(previous)
  if (gameVisualLinkKey(replacement) === oldKey) return project
  const updateVisual = (component: GameComponent): GameComponent => {
    if (component.type !== 'visual2d' || gameVisualLinkKey(gameVisualLink(component)) !== oldKey) return component
    if (replacement.kind === 'sprite' && component.sprite) return { ...component, sprite: { ...component.sprite, assetId: replacement.assetId } }
    if (replacement.kind === 'model') return { ...component, model: replacement.model }
    if (replacement.kind === 'composition') return { ...component, compositionId: replacement.compositionId }
    if ('layerId' in replacement) return { ...component, compositionId: replacement.compositionId,
      ...(replacement.kind === 'layer' ? { sourceLayerId: replacement.layerId } : { emitterLayerId: replacement.layerId }) }
    return component
  }
  function update<T extends { readonly components: readonly GameComponent[] }>(owner: T): T {
    const components = owner.components.map(updateVisual)
    return components.some((component, index) => component !== owner.components[index]) ? { ...owner, components } : owner
  }
  const setupFlows = project.setupFlows?.map(flow => {
    const members = flow.members.map(update)
    return members.some((member, index) => member !== flow.members[index])
      ? { ...flow, revision: flow.revision + 1, members } : flow
  })
  const definitions = project.definitions.map(definition => {
    const next = update(definition)
    const members = definition.assembly?.members.map(update)
    const changed = members?.some((member, index) => member !== definition.assembly!.members[index])
    if (next === definition && !changed) return definition
    return { ...next, revision: definition.revision + 1,
      ...(definition.assembly && changed && { assembly: { ...definition.assembly, members: members! } }) }
  })
  const originalDefinitions = new Map(project.definitions.map(definition => [definition.id, definition]))
  const levels = project.levels.map(level => {
    const entities = level.entities.map(actor => {
      if (!('compositionId' in replacement)) return update(actor)
      const patch = actor.componentFieldOverrides?.find(override => override.field === 'visual2d.compositionId')
      if (!patch || !actor.definitionId || actor.components.some(component => component.type === 'visual2d')) return update(actor)
      const visual = resolveGameComponents(actor, originalDefinitions.get(actor.definitionId)).find(component => component.type === 'visual2d')
      if (!visual || gameVisualLinkKey(gameVisualLink(visual)) !== oldKey) return actor
      if (replacement.kind === 'composition') return { ...actor, componentFieldOverrides: actor.componentFieldOverrides!.map(override =>
        override === patch ? { field: 'visual2d.compositionId' as const, value: replacement.compositionId } : override) }
      const local = updateVisual({ ...visual, id: crypto.randomUUID() })
      return { ...actor, components: [...actor.components, local], componentFieldOverrides: actor.componentFieldOverrides!.filter(override => override !== patch) }
    })
    return entities.some((actor, index) => actor !== level.entities[index]) ? { ...level, entities } : level
  })
  if (levels.every((level, index) => level === project.levels[index])
    && definitions.every((definition, index) => definition === project.definitions[index])
    && !setupFlows?.some((flow, index) => flow !== project.setupFlows![index])) {
    throw new Error('The source reference changed. Reopen Relink in Content Library.')
  }
  return { ...project, levels, definitions, ...(setupFlows && { setupFlows }) }
}
