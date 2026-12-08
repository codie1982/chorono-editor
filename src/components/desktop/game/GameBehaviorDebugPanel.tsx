'use client'

import { useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { compileGameBehaviorProgram, type GameBehaviorGraph } from '@/lib/game/behavior'
import type { GameBehaviorDataValue } from '@/lib/game/behavior/evaluateData'
import { GAME_FLOW_TRANSPORT_LABELS } from '@/lib/game/setup/gameFlowTransport'
import { gameBehaviorProgramRevision, type GameBehaviorBreakpoint, type GameBehaviorDebugVisit } from '@/lib/game/behavior/debugger'
import type { GameActorFrame } from '@/lib/game/runtime/prepareLevel'
import type { GameProjectSourceV1, Level } from '@/lib/game/types'
import { gameBehaviorEventLabels } from './gameBehaviorGraphView'
import { useGameBehaviorDebug, type GameBehaviorDebugBridge, type GameBehaviorDebugView } from './gameBehaviorDebugBridge'
import styles from './gameBehaviorDebugPanel.module.css'

const Panes = ['Diagnostics', 'Watch', 'Trace', 'Breakpoints'] as const
export type GameBehaviorDebugPane = typeof Panes[number]

interface DebugGraphProps {
  readonly bridge: GameBehaviorDebugBridge
  readonly graph: GameBehaviorGraph
  readonly source: GameProjectSourceV1
  readonly titles: ReadonlyMap<string, string>
  onFocusNode(id: string): void
}

/** Hold the runtime transport in the modal so an armed breakpoint can be
 * inspected and resumed without releasing the graph's keyboard focus. */
export function GameBehaviorDebugToolbar({ bridge, graph, source, titles, onFocusNode }: DebugGraphProps) {
  const view = useGameBehaviorDebug(bridge)
  const active = view.mode !== 'stopped'
  const paused = view.mode === 'paused'
  const canStep = paused && !view.menuOpen
  const level = source.levels.find(item => item.id === view.levelId)
  const canReload = paused && level?.behaviors?.some(binding => binding.graphId === graph.id)
  const authoredRevision = useMemo(() => {
    try { return gameBehaviorProgramRevision(compileGameBehaviorProgram(graph)) }
    catch { return undefined }
  }, [graph])
  const appliedRevision = active ? bridge.revision(graph.id) : undefined
  const hit = view.hit
  const hitNode = hit && (hit.graphId === graph.id ? titles.get(hit.nodeId) : undefined)
  const hitActor = hit && view.actors.find(actor => actor.id === hit.entityId)?.name
  const reload = view.reload?.graphId === graph.id ? view.reload : undefined
  return <section className={styles.transportBar} aria-label="Behavior debug transport">
    <div className={styles.transport}>
      <span className={styles.sessionState} role="status">
        {hit ? `Breakpoint · ${hitNode ?? hit.nodeId} · ${hitActor ?? hit.entityId} · Tick ${hit.tick}`
          : view.menuOpen ? 'Game paused · Pause screen open' : paused ? 'Paused' : active ? 'Running' : 'Preview stopped'}
      </span>
      {active && <span className={styles.position} aria-label={`Simulation tick ${view.tick}`}>Tick {view.tick}</span>}
      {appliedRevision && <span className={styles.dim} title={`Running revision ${appliedRevision}`}>
        {appliedRevision !== authoredRevision ? 'Source changes pending' : `Revision ${appliedRevision}`}
      </span>}
      {hitNode && hit && <button type="button" className="desktop-project-button" onClick={() => onFocusNode(hit.nodeId)}>Focus breakpoint</button>}
      {active && <div className={styles.transport} role="group" aria-label="Runtime controls">
        <button type="button" className="desktop-project-button" disabled={paused} onClick={() => bridge.transport('pause')}>Pause</button>
        <button type="button" className="desktop-project-button" disabled={!paused} onClick={() => bridge.transport('resume')}>Resume</button>
        <button type="button" className="desktop-project-button" disabled={!canStep} onClick={() => bridge.transport('step')}
          title={view.menuOpen ? 'Resume the game to continue' : 'Advance one simulation tick'}>Step</button>
        <button type="button" className="desktop-project-button" onClick={() => bridge.transport('stop')}>Stop</button>
        <button type="button" className="desktop-project-button" disabled={!canReload} onClick={() => bridge.reload(graph)}
          title={canReload ? 'Apply this graph at the paused tick' : 'Pause a Level using this graph to reload it'}>Reload</button>
      </div>}
    </div>
    {reload?.kind === 'applied' && <p className={styles.reload} role="status">Reloaded at tick {reload.tick} · Revision {reload.revision}</p>}
    {reload?.kind === 'rejected' && <div className={styles.reload}>
      <p role="alert">{reload.message}</p>
      {reload.nodeId && titles.has(reload.nodeId) && <button type="button" className="desktop-project-button"
        onClick={() => onFocusNode(reload.nodeId!)}>Focus reload error</button>}
    </div>}
  </section>
}

/** Read the runtime snapshot only inside the output dock. The graph canvas
 * stays on its authored source and does not redraw on each simulation tick. */
export function GameBehaviorDebugPanel({ bridge, graph, source, level, actorId, nodeId, titles, pane, onPane, onFocusNode, children }: DebugGraphProps & {
  readonly level?: Level
  readonly actorId?: string
  readonly nodeId?: string
  readonly pane: GameBehaviorDebugPane
  readonly children: ReactNode
  onPane(pane: GameBehaviorDebugPane): void
}) {
  const view = useGameBehaviorDebug(bridge)
  const id = useId()
  const playbackLevel = view.levelId ? source.levels.find(item => item.id === view.levelId) : level
  const targets = boundTargets(playbackLevel, graph.id, view)
  const [watch, setWatch] = useState<{ generation: number; actorId: string }>()
  const [scope, setScope] = useState<{ levelId: string; actorId?: string }>()
  const originatingActorId = level && level.id === playbackLevel?.id ? actorId : undefined
  const hitActorId = view.hit?.graphId === graph.id ? view.hit.entityId : undefined
  const scopedId = scope && scope.levelId === playbackLevel?.id ? scope.actorId : originatingActorId
  const selectedScope = targets.some(actor => actor.id === scopedId) ? scopedId : undefined
  const watchId = watch?.generation === view.worldGeneration ? watch.actorId
    : targets.find(actor => actor.id === (hitActorId ?? originatingActorId))?.id ?? targets[0]?.id
  const selectedActor = targets.some(target => target.id === watchId) ? view.actors.find(actor => actor.id === watchId) : undefined
  const eligiblePoint: GameBehaviorBreakpoint | undefined = nodeId ? { nodeId, graphId: graph.id,
    ...(selectedScope && { entityId: selectedScope, levelId: playbackLevel?.id }) } : undefined
  const points = view.breakpoints.filter(point => point.graphId === graph.id)
  const hasPoint = eligiblePoint && points.some(point => point.nodeId === eligiblePoint.nodeId
    && point.entityId === eligiblePoint.entityId && point.levelId === eligiblePoint.levelId)
  const paneId = (name: GameBehaviorDebugPane) => `${id}-${name.toLowerCase()}`

  /** Match the standard tab keyboard model, including rapid end-to-end navigation at compact scale. */
  const navigateTab = (event: KeyboardEvent<HTMLButtonElement>, name: GameBehaviorDebugPane) => {
    let index = Panes.indexOf(name)
    if (event.key === 'ArrowLeft') index = (index + Panes.length - 1) % Panes.length
    else if (event.key === 'ArrowRight') index = (index + 1) % Panes.length
    else if (event.key === 'Home') index = 0
    else if (event.key === 'End') index = Panes.length - 1
    else return
    event.preventDefault()
    onPane(Panes[index])
    event.currentTarget.ownerDocument.getElementById(`${paneId(Panes[index])}-tab`)?.focus()
  }

  return <section className={styles.dock} aria-label="Behavior diagnostics">
    <div className={styles.dockBar}>
      <div className={styles.tabs} role="tablist" aria-label="Behavior debug views">
        {Panes.map(name => <button key={name} type="button" id={`${paneId(name)}-tab`} role="tab" aria-selected={name === pane}
          aria-controls={paneId(name)} tabIndex={name === pane ? 0 : -1} onClick={() => onPane(name)} onKeyDown={event => navigateTab(event, name)}>{name}</button>)}
      </div>
      <span className={styles.pipeline}>TypeScript → IR · C++ / WASM</span>
    </div>
    {Panes.filter(name => name !== pane).map(name => <div key={name} role="tabpanel" id={paneId(name)} aria-labelledby={`${paneId(name)}-tab`} hidden />)}
    <div role="tabpanel" id={paneId(pane)} aria-labelledby={`${paneId(pane)}-tab`} tabIndex={0}>
      {pane === 'Diagnostics' && children}
      {pane === 'Watch' && <div className={styles.body}>
        {view.mode === 'stopped' ? <p>Start Play to inspect committed Actor values.</p>
          : targets.length === 0 ? <p>This graph has no bound Actors in the active Level.</p>
          : <>
            <div className={styles.controls}>
              <label>Watch Actor <select aria-label="Watch Actor" value={watchId ?? ''}
                onChange={event => setWatch({ generation: view.worldGeneration, actorId: event.currentTarget.value })}>
                {watchId && !targets.some(actor => actor.id === watchId) && <option value={watchId}>Stale Actor</option>}
                {targets.map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
              </select></label>
              <span className={styles.dim}>{playbackLevel?.name ?? view.levelId} · World {view.worldGeneration} · Tick {view.tick}</span>
            </div>
            {selectedActor ? <WatchValues actor={selectedActor} health={view.health} /> : <p>The selected Actor is unavailable in this world.</p>}
          </>}
      </div>}
      {pane === 'Trace' && <div className={styles.body}>
        <div className={styles.controls}>
          <button type="button" className="desktop-project-button" aria-pressed={view.traceEnabled}
            onClick={() => bridge.setTrace(!view.traceEnabled)}>Capture Trace</button>
          {view.dropped > 0 && <p className={styles.dim}>Dropped in this world · {view.dropped}</p>}
        </div>
        <FlowTraceRows view={view} graphId={graph.id} targets={targets} titles={titles} onFocusNode={onFocusNode} />
        <TraceRows view={view} graphId={graph.id} targets={targets} titles={titles} onFocusNode={onFocusNode} />
      </div>}
      {pane === 'Breakpoints' && <div className={styles.body}>
        <div className={styles.controls}>
          <label>Breakpoint target <select aria-label="Breakpoint target" value={selectedScope ?? ''}
            onChange={event => setScope({ levelId: playbackLevel?.id ?? '', actorId: event.currentTarget.value || undefined })}>
            <option value="">All bound Actors</option>
            {targets.map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
          </select></label>
          <button type="button" className="desktop-project-button" disabled={!eligiblePoint || Boolean(hasPoint)}
            onClick={() => { if (eligiblePoint) bridge.toggleBreakpoint(eligiblePoint) }}>Add Breakpoint</button>
          {!eligiblePoint && <span className={styles.dim}>Select a node to add a breakpoint.</span>}
        </div>
        <BreakpointRows points={points} titles={titles} levels={source.levels} onFocusNode={onFocusNode} onRemove={point => bridge.toggleBreakpoint(point)} />
      </div>}
    </div>
  </section>
}

/** Restrict the debug graph to its Actor instances in the shown Level. Source
 * supplies the labels before Play, while committed frame data identifies live targets. */
function boundTargets(level: Level | undefined, graphId: string, view: GameBehaviorDebugView) {
  const ids = new Set(level?.behaviors?.filter(binding => binding.graphId === graphId).map(binding => binding.entityId))
  const actors = view.mode === 'stopped' ? level?.entities ?? [] : view.actors
  return actors.filter(actor => ids.has(actor.id)).map(({ id, name }) => ({ id, name }))
}

/** Show the current frame's values without executing expressions or touching Actor state. */
function WatchValues({ actor, health }: { actor: GameActorFrame; health?: number }) {
  const values: Array<[string, number | boolean, string]> = [
    ['World X', actor.x, 'design units'], ['World Y', actor.y, 'design units'], ['Rotation', actor.rotation, '°'],
    ['Visible', !actor.hidden, ''], ['Solid collider active', Boolean(actor.collider), ''],
  ]
  if (actor.doorAngleDegrees !== undefined) values.push(['Door angle', actor.doorAngleDegrees, '°'])
  if (actor.hingeAngleDegrees !== undefined) values.push(['Hinge angle', actor.hingeAngleDegrees, '°'])
  if (actor.isPlayer && health !== undefined) values.push(['Health', health, 'points'])
  return <>
    <p className={styles.dim}>Actor ID <code>{actor.id}</code></p>
    <table className={styles.watchTable} aria-label="Committed Actor values">
      <thead><tr><th scope="col">Field</th><th scope="col">Value</th><th scope="col">Type</th><th scope="col">Unit</th></tr></thead>
      <tbody>{values.map(([name, value, unit]) => <tr key={name}><th scope="row">{name}</th><td>{typeof value === 'number' ? displayTraceNumber(value) : String(value)}</td>
        <td>{typeof value === 'boolean' ? 'Boolean' : 'Number'}</td><td>{unit || '—'}</td></tr>)}</tbody>
    </table>
  </>
}

interface NamedActor { readonly id: string; readonly name: string }

interface TraceRowsProps {
  view: GameBehaviorDebugView; graphId: string; targets: readonly NamedActor[]; titles: ReadonlyMap<string, string>; onFocusNode(id: string): void
}

/** Show requests accepted by the simulation separately from instruction visits.
 * More than one invocation can run Pause Game on the tick that accepts it. */
function FlowTraceRows({ view, graphId, targets, titles, onFocusNode }: TraceRowsProps) {
  const requests = view.flowRequests?.filter(request => request.graphId === graphId)
  if (!requests?.length) return null
  return <ol className={styles.rows} aria-label="Committed Game Flow requests">{requests.map(request => {
    const title = titles.get(request.nodeId)
    const actorName = targets.find(actor => actor.id === request.entityId)?.name ?? request.entityId
    return <li className={styles.traceRow} key={request.tick} data-game-flow-request={request.action}>
      <span className={styles.traceTick}>Tick {request.tick}</span>
      <span className={styles.traceNode}>
        {title ? <button type="button" className="desktop-project-button" aria-label={`Focus ${title} request at tick ${request.tick}`}
          onClick={() => onFocusNode(request.nodeId)}>{title}</button> : <code>{request.nodeId}</code>}
        <span className={styles.dim}>{actorName} · Game Flow</span>
      </span>
      <span className={styles.outcome} data-outcome="committed">{request.action === 'finish' ? `Finish Game · ${request.outcome}` : GAME_FLOW_TRANSPORT_LABELS[request.action]} requested</span>
    </li>
  })}</ol>
}

/** Read the captured instruction sequence in execution order and focus the
 * authored node when its stable ID still exists in the opened source. */
function TraceRows({ view, graphId, targets, titles, onFocusNode }: TraceRowsProps) {
  const rows = view.rows.filter(row => row.graphId === graphId)
  if (!rows.length) return <p>{view.traceEnabled ? 'Waiting for instructions from this graph.' : 'Turn on capture to record instructions from Play.'}</p>
  return <ol className={styles.rows} aria-label="Captured instructions">{rows.map(row => {
    const title = titles.get(row.nodeId)
    const actorName = targets.find(actor => actor.id === row.entityId)?.name ?? row.entityId
    return <li key={JSON.stringify([row.tick, row.invocation, row.pc])} className={styles.traceRow}
      data-sampled={row.value !== undefined}>
      <span className={styles.traceTick}>Tick {row.tick}</span>
      <span className={styles.traceNode}>
        {title ? <button type="button" className="desktop-project-button" aria-label={`Focus ${title} at tick ${row.tick}`}
          onClick={() => onFocusNode(row.nodeId)}>{title}</button> : <code>{row.nodeId}</code>}
        <span className={styles.dim}>{actorName} · {gameBehaviorEventLabels[row.entry]} · {row.phase} · PC {row.pc}</span>
        {row.timelineEvent && <span className={styles.dim}>{row.timelineEvent.eventName} · {row.timelineEvent.eventTimeMs} ms · activation {row.timelineEvent.activation}</span>}
      </span>
      {row.value !== undefined && <TraceValue value={row.value} port={row.valuePort} />}
      <span className={styles.outcome} data-outcome={row.outcome}>{row.outcome === 'committed' ? 'Committed' : 'Discarded'}</span>
      {row.message && <p className={styles.traceMessage}>{row.message}</p>}
    </li>
  })}</ol>
}

/** Round display values to three decimals and omit trailing zeroes. */
function displayTraceNumber(value: number): string {
  return String(Number(value.toFixed(3)))
}

/** Render a captured value from the Game tick, with explicit types and units. */
function TraceValue({ value, port }: { value: GameBehaviorDataValue; port?: GameBehaviorDebugVisit['valuePort'] }) {
  if (typeof value === 'boolean') return <span className={styles.sample} data-game-behavior-sample="boolean">
    <span className={styles.visuallyHidden}>Sampled Boolean </span><strong>{value ? 'True' : 'False'}</strong>
  </span>
  if (typeof value === 'number') {
    const unit = port?.type === 'number' ? port.unit : 'design units'
    return <span className={styles.sample} data-game-behavior-sample={unit === 'design units' ? 'distance' : 'number'}
      title={`${value} ${unit}`.trim()}>
      <span className={styles.visuallyHidden}>{unit === 'design units' ? 'Sampled distance ' : 'Sampled number '}</span>
      {displayTraceNumber(value)} {unit === 'design units' ? <abbr title="design units">du</abbr> : unit}
    </span>
  }
  if (value === null || typeof value === 'string') return <span className={styles.sample}
    data-game-behavior-sample={port?.type === 'option' ? 'option' : 'actor'}>{value ?? 'None'}</span>
  return <span className={styles.sample} data-game-behavior-sample="point2d" title={`(${value.x}, ${value.y}) design units`}>
    <span className={styles.visuallyHidden}>Sampled point </span>({displayTraceNumber(value.x)}, {displayTraceNumber(value.y)}) <abbr title="design units">du</abbr>
  </span>
}

/** Keep removal available even if an authored node or Actor reference went stale. */
function BreakpointRows({ points, levels, titles, onFocusNode, onRemove }: {
  points: readonly GameBehaviorBreakpoint[]; levels: readonly Level[]; titles: ReadonlyMap<string, string>
  onFocusNode(id: string): void; onRemove(point: GameBehaviorBreakpoint): void
}) {
  if (!points.length) return <p>No breakpoints on this graph.</p>
  return <ul className={styles.rows} aria-label="Configured breakpoints">{points.map(point => {
    const title = titles.get(point.nodeId)
    const level = levels.find(item => item.id === point.levelId)
    const actor = point.entityId ? level?.entities.find(item => item.id === point.entityId)?.name ?? point.entityId : 'All bound Actors'
    return <li className={styles.breakpointRow} key={JSON.stringify([point.nodeId, point.levelId, point.entityId])}>
      <div className={styles.traceNode}>
        {title ? <button type="button" className="desktop-project-button" onClick={() => onFocusNode(point.nodeId)}>{title}</button> : <code>{point.nodeId}</code>}
        <span className={styles.dim}>{actor}{level && ` · ${level.name}`}</span>
      </div>
      <button type="button" className="desktop-project-button" aria-label={`Remove breakpoint for ${title ?? point.nodeId} · ${actor}`}
        onClick={() => onRemove(point)}>Remove</button>
    </li>
  })}</ul>
}
