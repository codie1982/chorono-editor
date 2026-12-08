'use client'

import { useMemo, useState } from 'react'
import type { GameBehaviorGraph, GameTimelineEventRoute } from '@/lib/game/behavior/types'
import { resolveGameComponents } from '@/lib/game/project'
import type { GameProjectSourceV1 } from '@/lib/game/types'
import type { ChronoScene } from '@/lib/types/core'
import { chronoStateTimelineIds } from '@/lib/types/statemachine-chorono'
import { gameBehaviorTitles, upgradeGameBehaviorGraph } from './gameBehaviorGraphView'
import styles from './gameBehaviorEditor.module.css'

type TimelineEdit = (label: string, update: (graph: GameBehaviorGraph) => GameBehaviorGraph) => boolean

/** Discover playable clips through each bound Actor's effective Visual and
 * Controller, including ordinary composition playback without a Controller. */
function linkedTimelineSources(project: GameProjectSourceV1, graphId: string, compositions?: ReadonlyMap<string, ChronoScene>) {
  const clips = new Map<string, { id: string; scene: ChronoScene; clipIds: Set<string> }>()
  const definitions = new Map(project.definitions.map(definition => [definition.id, definition]))
  for (const level of project.levels) for (const link of level.behaviors ?? []) {
    if (link.graphId !== graphId) continue
    const actor = level.entities.find(entity => entity.id === link.entityId)
    if (!actor) continue
    const components = resolveGameComponents(actor, actor.definitionId ? definitions.get(actor.definitionId) : undefined)
    const visual = components.find(item => item.type === 'visual2d')
    const controller = components.find(item => item.type === 'animationController2d')
    if (!visual || visual.sprite || visual.model || visual.emitterLayerId) continue
    const source = compositions?.get(visual.compositionId)
    if (!source) continue
    const machine = source.stateMachines?.find(item => item.id === controller?.stateMachineId)
    if (controller && !machine) continue
    const controlled = new Set(source.stateMachines?.flatMap(item => item.states.flatMap(chronoStateTimelineIds)))
    const available = clips.get(visual.compositionId)?.clipIds ?? new Set<string>()
    for (const item of source.timelines) if (!controlled.has(item.id)) available.add(item.id)
    for (const state of machine?.states ?? []) for (const id of chronoStateTimelineIds(state)) available.add(id)
    clips.set(visual.compositionId, { id: visual.compositionId, scene: source, clipIds: available })
  }
  return Array.from(clips.values())
}

/** Bind native 2D Timeline Events to a graph action. Selectors are local drafts;
 * adding, changing or removing one route uses the open graph's Undo command. */
export function GameBehaviorTimelineEvents({ graph, project, compositions, disabled, onEdit, onFocusNode }: {
  graph: GameBehaviorGraph
  project: GameProjectSourceV1
  compositions?: ReadonlyMap<string, ChronoScene>
  disabled: boolean
  onEdit: TimelineEdit
  onFocusNode?(id: string): void
}) {
  const sources = useMemo(() => linkedTimelineSources(project, graph.id, compositions), [project, graph.id, compositions])
  const [draftSource, setSource] = useState('')
  const [draftTimeline, setTimeline] = useState('')
  const [draftEvent, setEvent] = useState('')
  const [draftNode, setNode] = useState('')
  const source = sources.find(item => item.id === draftSource) ?? sources[0]
  const timelines = source?.scene.timelines.filter(item => source.clipIds.has(item.id) && item.events?.length) ?? []
  const timeline = timelines.find(item => item.id === draftTimeline) ?? timelines[0]
  const event = timeline?.events?.find(item => item.id === draftEvent) ?? timeline?.events?.[0]
  const routes = graph.animationEvents ?? []
  const existing = routes.find(item => item.compositionId === source?.id && item.timelineId === timeline?.id && item.eventId === event?.id)
  const titles = gameBehaviorTitles(graph.nodes)
  const node = graph.code ? graph.entries.timelineEvent : draftNode || existing?.nodeId || ''

  /** Replace the route for the same exact source event without duplicating it. */
  const bind = () => {
    if (disabled || !source || !timeline || !event || !node || !titles.has(node)) return
    const route: GameTimelineEventRoute = { compositionId: source.id, timelineId: timeline.id, eventId: event.id, nodeId: node }
    onEdit('Bind 2D Timeline event', current => {
      const next = upgradeGameBehaviorGraph(current)
      const events = next.animationEvents ?? []
      const others = events.filter(item => item.compositionId !== route.compositionId || item.timelineId !== route.timelineId || item.eventId !== route.eventId)
      return { ...next, animationEvents: [...others, route] }
    })
  }

  return <details className={`${styles.output} ${styles.animationEvents}`}>
    <summary>Animation Events {routes.length > 0 && <span>· {routes.length}</span>}</summary>
    {sources.length === 0 ? <p>Attach this behavior to an Actor with a linked 2D visual.</p> : timelines.length === 0
      ? <p>Add an event to a clip in the 2D Timeline Events track.</p> : null}
    {sources.length > 0 && <div className={styles.animationEventFields}>
      <label className={styles.field}><span>2D source</span><select value={source?.id ?? ''} disabled={disabled} onChange={change => {
        setSource(change.currentTarget.value); setTimeline(''); setEvent(''); setNode('')
      }}>{sources.map(item => <option key={item.id} value={item.id}>{item.scene.composition.id}</option>)}</select></label>
      <label className={styles.field}><span>Timeline</span><select value={timeline?.id ?? ''} disabled={disabled || !timelines.length} onChange={change => {
        setTimeline(change.currentTarget.value); setEvent(''); setNode('')
      }}>{!timelines.length && <option value="">No timeline events</option>}
        {timelines.map(item => <option key={item.id} value={item.id}>{item.id}</option>)}</select></label>
      <label className={styles.field}><span>Timeline event</span><select value={event?.id ?? ''} disabled={disabled || !timeline?.events?.length} onChange={change => {
        setEvent(change.currentTarget.value); setNode('')
      }}>{!event && <option value="">No events</option>}
        {timeline?.events?.map(item => <option key={item.id} value={item.id}>{item.name} · {item.timeMs} ms</option>)}</select></label>
      {graph.code ? <p>{node ? 'onTimelineEvent()' : 'Apply a Code Component with onTimelineEvent().'}</p>
        : <label className={styles.field}><span>Game action</span><select value={node} disabled={disabled} onChange={change => setNode(change.currentTarget.value)}>
          <option value="">Choose a node</option>
          {graph.nodes.map(item => <option key={item.id} value={item.id}>{titles.get(item.id)}</option>)}
        </select></label>}
      <button type="button" className="desktop-project-button" onClick={bind}
        disabled={disabled || !event || !node || !titles.has(node) || existing?.nodeId === node}>Bind event</button>
    </div>}
    {!!routes.length && <ul className={styles.animationEventRoutes} aria-label="Timeline event bindings">
      {routes.map(route => {
        const clip = compositions?.get(route.compositionId)?.timelines.find(item => item.id === route.timelineId)
        const marker = clip?.events?.find(item => item.id === route.eventId)
        const title = titles.get(route.nodeId) ?? 'Missing node'
        return <li key={JSON.stringify([route.compositionId, route.timelineId, route.eventId])}>
          <span>{route.timelineId} · {marker?.name ?? `Missing event ${route.eventId}`}</span>
          {onFocusNode && titles.has(route.nodeId) ? <button type="button" className="desktop-project-button" onClick={() => onFocusNode(route.nodeId)}>{title}</button> : <span>{graph.code ? 'onTimelineEvent()' : title}</span>}
          <button type="button" className="desktop-project-button" disabled={disabled} aria-label={`Remove binding for ${marker?.name ?? route.eventId}`}
            onClick={() => onEdit('Remove 2D Timeline event binding', current => ({ ...current, animationEvents: current.animationEvents?.filter(item =>
              item.compositionId !== route.compositionId || item.timelineId !== route.timelineId || item.eventId !== route.eventId) }))}>Remove</button>
        </li>
      })}
    </ul>}
  </details>
}
