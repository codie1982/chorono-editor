import { canonicalJson } from '@/lib/hash/CanonicalRecordHash'
import { resolveGameComponents, resolveLevelEntities } from '../project'
import type { GameProjectSourceV1, Level } from '../types'
import { gameParameterResolver } from './resolve'
import type { GameParameterInput } from './types'
import { assertGameParameterInputs } from './validation'

/** Pin authoring values and the write contract for an admitted Level. Links
 * resolve from the source snapshot, beyond the lifetime of the editor state. */
export function prepareGameParameters(source: GameProjectSourceV1, level: Level) {
  const definitions = new Map(source.definitions.map(definition => [definition.id, definition]))
  const resolver = gameParameterResolver(level, source.definitions, resolveGameComponents)
  return new Map(level.entities.map(actor => [actor.id, (definitions.get(actor.definitionId ?? '')?.parameters?.fields ?? []).map(field => {
    const result = resolver.read(actor, field)
    if ('issue' in result) throw new Error(`${actor.name} · ${field.name}: ${result.issue}`)
    return { field: structuredClone(field), value: result.value, linked: actor.parameterInputs?.some(input => input.id === field.id && input.kind === 'source') }
  })]))
}

/** Describe misplaced and unresolved inputs by stable ownership. A missing
 * authored source is repairable after reopening and blocks Play admission. */
export function describeGameParameterIssues(source: GameProjectSourceV1, level: Level): string[] {
  const definitions = new Map(source.definitions.map(definition => [definition.id, definition]))
  const resolver = gameParameterResolver(level, source.definitions, resolveGameComponents)
  return level.entities.flatMap(actor => {
    const fields = definitions.get(actor.definitionId ?? '')?.parameters?.fields ?? []
    return (actor.parameterInputs ?? []).flatMap(input => {
      const field = fields.find(item => item.id === input.id)
      if (!field?.exposed) return [`${actor.name}: parameter ${field?.name ?? input.id} is unavailable.`]
      const result = resolver.read(actor, field)
      return 'issue' in result ? [`${actor.name} · ${field.name}: ${result.issue}`] : []
    })
  })
}

/** Replace one instance input via the Project command owner. Reject a new
 * broken dependency including chains on other Actors. Reset removes the input. */
export function setGameParameterInput(source: GameProjectSourceV1, levelId: string, actorId: string,
  parameterId: string, input?: GameParameterInput): GameProjectSourceV1 {
  const level = source.levels.find(item => item.id === levelId)
  const actor = level?.entities.find(item => item.id === actorId)
  if (!level || !actor) throw new Error('The Actor is unavailable.')
  const field = source.definitions.find(item => item.id === actor.definitionId)?.parameters?.fields.find(item => item.id === parameterId)
  if (input && (!field?.exposed || input.id !== parameterId)) throw new Error('The Actor parameter changed. Select it again.')
  const existing = actor.parameterInputs?.find(item => item.id === parameterId)
  if (input === undefined ? existing === undefined : existing && canonicalJson(existing) === canonicalJson(input)) return source
  const parameterInputs = (actor.parameterInputs ?? []).filter(item => item.id !== parameterId)
  if (input) parameterInputs.push(input)
  assertGameParameterInputs(parameterInputs)
  const next = { ...level, entities: level.entities.map(item => item === actor
    ? { ...actor, parameterInputs: parameterInputs.length ? parameterInputs : undefined } : item) }
  const nextActor = next.entities.find(item => item.id === actorId)!
  if (input && field) {
    const result = gameParameterResolver(next, source.definitions, resolveGameComponents).read(nextActor, field)
    if ('issue' in result) throw new Error(`${actor.name} · ${field.name}: ${result.issue}`)
  }
  const baseline = new Set(describeGameParameterIssues(source, level))
  const issue = describeGameParameterIssues(source, next).find(item => !baseline.has(item))
  if (issue) throw new Error(issue)
  const candidate = { ...source, levels: source.levels.map(item => item === level ? next : item) }
  if (source.definitions.some(definition => definition.setupFlow || definition.parameters?.setup?.length)) {
    try { resolveLevelEntities(candidate, next) }
    catch (cause) {
      let previous: unknown
      try { resolveLevelEntities(source, level) } catch (error) { previous = error }
      if (!(previous instanceof Error) || (cause as Error).message !== previous.message) throw cause
    }
  }
  return candidate
}
