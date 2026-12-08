'use client'

import { appendGameBehaviorGraph, createGameBehaviorGraph } from '@/lib/game/behavior/authoring'
import { createValleyBehaviorGraphs } from '@/lib/game/behavior/valleyBehaviors'
import type { GameBehaviorBinding, GameBehaviorGraph } from '@/lib/game/behavior/types'
import { isGameParameterValue } from '@/lib/game/parameters/validation'
import type { GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import { editGameLevel, GAME_ENTITY_SIZE, type GameSourceEdit } from './gameAuthoring'
import type { OpenGameBehaviorDocument } from './GameBehaviorDocument'
import styles from './gameWorkspace.module.css'

const templates = createValleyBehaviorGraphs()

/** Attach saved, reusable behavior graphs and edit their per-object source bindings. */
export function GameBehaviorFields({ source, level, entity, resolvedEntity, disabled, onEdit, onOpenBehavior }: {
  source: GameProjectSourceV1; level: Level; entity: SceneEntity; resolvedEntity: SceneEntity
  disabled: boolean; onEdit: GameSourceEdit; onOpenBehavior: OpenGameBehaviorDocument
}) {
  const binding = level.behaviors?.find(candidate => candidate.entityId === entity.id)
  const graphs = [...(source.behaviorGraphs ?? []), ...templates.filter(template => !source.behaviorGraphs?.some(graph => graph.id === template.id))]
  const graph = graphs.find(candidate => candidate.id === binding?.graphId)
  const needsSwitch = graph?.nodes.some(node => node.type === 'branchSwitch' && !node.switchId)
  const needsExit = graph?.nodes.some(node => node.type === 'requestLevel' && !node.exitId)
  const exit = level.exits.find(candidate => candidate.id === binding?.exitId)
  const destination = source.levels.find(candidate => candidate.id === exit?.levelId)
  const destinations = source.levels.filter(candidate => candidate.spawns.length > 0)
  const switches = level.entities.filter(candidate => candidate.id !== entity.id && graphs.some(candidateGraph =>
    candidateGraph.id === level.behaviors?.find(item => item.entityId === candidate.id)?.graphId
    && candidateGraph.nodes.some(node => node.type === 'toggleSwitch')))
  const playerSelected = resolvedEntity.components.some(component => component.type === 'player2d')
  const definition = source.definitions.find(item => item.id === entity.definitionId)
  const codeInputs = graph?.code ? [...graph.nodes.filter(node => node.type === 'setParameter'),
    ...(graph.dataNodes ?? []).filter(node => node.type === 'readParameter')] : []
  const aliases = Array.from(new Set(codeInputs.map(node => node.parameterId)))

  /** Store the graph once, keep any needed trigger/collider with the authored object, and bind it atomically. */
  const attachGraph = (existing: GameBehaviorGraph | undefined, label = 'Set behavior graph') => {
    const nextBinding: GameBehaviorBinding | undefined = existing && { entityId: entity.id, graphId: existing.id }
    const solid = resolvedEntity.components.find(component => component.type === 'boxCollider2d')
    const isDoor = !playerSelected && existing?.nodes.some(node => node.type === 'moveDoor')
    const size = solid ?? { width: isDoor ? GAME_ENTITY_SIZE.wallWidth : GAME_ENTITY_SIZE.sensorWidth,
      height: isDoor ? GAME_ENTITY_SIZE.wallHeight : GAME_ENTITY_SIZE.sensorHeight }
    const newSolid = isDoor && !solid ? { id: crypto.randomUUID(), type: 'boxCollider2d' as const, width: size.width, height: size.height } : undefined
    const needsTrigger = !playerSelected && existing && !resolvedEntity.components.some(component => component.type === 'trigger2d')
    const newTrigger = needsTrigger ? { id: crypto.randomUUID(), type: 'trigger2d' as const, priority: 0,
      width: size.width + (isDoor ? 48 : 0), height: size.height + (isDoor ? 48 : 0) } : undefined
    return onEdit(label, current => {
      if (!current) throw new Error('The Game project is missing.')
      const project = editGameLevel(current, level.id, authored => {
        if (!authored.entities.some(item => item.id === entity.id)) throw new Error('The Actor is missing.')
        return { ...authored,
          entities: authored.entities.map(item => item.id === entity.id ? { ...item, components: [
            ...item.components, ...(newSolid ? [newSolid] : []), ...(newTrigger ? [newTrigger] : []),
          ] } : item),
          behaviors: [...(authored.behaviors ?? []).filter(item => item.entityId !== entity.id), ...(nextBinding ? [nextBinding] : [])],
          exits: authored.exits.filter(item => item.id !== binding?.exitId),
        }
      })
      if (project === current || !existing || project.behaviorGraphs?.some(candidate => candidate.id === existing.id)) return project
      return appendGameBehaviorGraph(project, existing)
    })
  }

  /** Author an empty graph and the Actor binding in the same undoable command. */
  const createGraph = (opener: HTMLButtonElement) => {
    const next = createGameBehaviorGraph(crypto.randomUUID(), `${entity.name.slice(0, 71)} Behavior`)
    if (attachGraph(next, 'Create Actor behavior') !== false) onOpenBehavior({ graphId: next.id, actorId: entity.id, levelId: level.id, opener })
  }

  /** Update the switch reference without changing the shared graph. */
  const bindSwitch = (id: string) => onEdit('Bind door switch', current => editGameLevel(current, level.id, authored => ({ ...authored,
    behaviors: authored.behaviors?.map(item => item.entityId === entity.id ? { ...item, switchId: id || undefined } : item),
  })))

  /** Commit a destination level and its spawn together. Clearing the destination leaves the graph repairable. */
  const bindExit = (targetLevelId: string, spawnId: string) => {
    if (!binding) return
    const exitId = binding.exitId ?? crypto.randomUUID()
    const next = targetLevelId && spawnId ? { id: exitId, entityId: entity.id, levelId: targetLevelId, spawnId } : undefined
    onEdit('Bind door destination', current => editGameLevel(current, level.id, authored => ({ ...authored,
      exits: [...authored.exits.filter(item => item.id !== exitId), ...(next ? [next] : [])],
      behaviors: authored.behaviors?.map(item => item.entityId === entity.id ? { ...item, exitId: next?.id } : item),
    })))
  }

  return <fieldset className={styles.fields}>
    <legend>Behavior</legend>
    <label className={styles.field}>
      <span>Graph or Code Component</span>
      <select className={styles.input} data-game-actor-behavior-source value={binding?.graphId ?? ''} disabled={disabled}
        onChange={event => attachGraph(graphs.find(candidate => candidate.id === event.currentTarget.value))}>
        <option value="">None</option>
        {binding && !graph && <option value={binding.graphId}>Missing graph</option>}
        {graphs.map(item => <option key={item.id} value={item.id}>{item.name}{item.code ? ' · Code Component' : ''}</option>)}
      </select>
    </label>
    {aliases.map(alias => {
      const uses = codeInputs.filter(node => node.parameterId === alias)
      const matches = definition?.parameters?.fields.filter(field => uses.every(node => isGameParameterValue(field, node.value)
        && (node.type === 'setParameter' ? field.writable && !entity.parameterInputs?.some(input => input.id === field.id && input.kind === 'source')
          : node.compare === 'equal' || field.type === 'number'))) ?? []
      const selected = binding?.parameterBindings?.find(item => item.id === alias)?.parameterId
        ?? (matches.some(field => field.id === alias) ? alias : '')
      return <label key={alias} className={styles.field}><span>{alias}</span>
        <select className={styles.input} aria-label={`Code input ${alias}`} value={selected} disabled={disabled}
          onChange={event => {
            const parameterId = event.currentTarget.value
            onEdit('Bind Code Component input', current => editGameLevel(current, level.id, levelSource => ({
              ...levelSource, behaviors: levelSource.behaviors?.map(item => {
                if (item.entityId !== entity.id || item.graphId !== graph?.id) return item
                const parameterBindings = (item.parameterBindings ?? []).filter(input => input.id !== alias)
                if (parameterId) parameterBindings.push({ id: alias, parameterId })
                return { ...item, parameterBindings: parameterBindings.length ? parameterBindings : undefined }
              }),
            })))
          }}>
          <option value="">Choose Actor parameter</option>
          {selected && !matches.some(field => field.id === selected) && <option value={selected}>Unavailable · {selected}</option>}
          {matches.map(field => <option value={field.id} key={field.id}>{field.name}</option>)}
        </select>
      </label>
    })}
    {needsSwitch && <label className={styles.field}>
      <span>Switch</span>
      <select className={styles.input} value={binding?.switchId ?? ''} disabled={disabled}
        onChange={event => bindSwitch(event.currentTarget.value)}>
        <option value="">Select a dial</option>
        {binding?.switchId && !switches.some(item => item.id === binding.switchId) && <option value={binding.switchId}>Missing dial</option>}
        {switches.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>}
    {needsExit && <>
      <label className={styles.field}>
        <span>Exit level</span>
        <select className={styles.input} value={destination?.id ?? ''} disabled={disabled} onChange={event => {
          const next = destinations.find(item => item.id === event.currentTarget.value)
          bindExit(next?.id ?? '', next?.spawns[0]?.id ?? '')
        }}>
          <option value="">Select a level</option>
          {destinations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {destination && <label className={styles.field}>
        <span>Exit spawn</span>
        <select className={styles.input} value={exit?.spawnId ?? ''} disabled={disabled}
          onChange={event => bindExit(destination.id, event.currentTarget.value)}>
          {exit && !destination.spawns.some(item => item.id === exit.spawnId) && <option value={exit.spawnId}>Missing spawn</option>}
          {destination.spawns.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>}
    </>}
    {graph && source.behaviorGraphs?.some(item => item.id === graph.id)
      ? <button type="button" className="desktop-project-button" data-game-visual-code-actor={entity.id} data-game-visual-code-level={level.id}
        onClick={event => onOpenBehavior({ graphId: graph.id, actorId: entity.id, levelId: level.id, opener: event.currentTarget })}>
        {graph.code ? 'Open Code Component' : 'Open Visual Code'}</button>
      : <button type="button" className="desktop-project-button" disabled={disabled}
        onClick={event => createGraph(event.currentTarget)}>New Behavior</button>}
  </fieldset>
}
