'use client'

import { GameDataState } from '@/lib/game/data/gameData'
import { prepareGameParameters } from '@/lib/game/parameters/authoring'

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { assertGameBehaviorGraph, compileGameBehaviorProgram, compileGameBehaviors, GameBehaviorCompileError } from '@/lib/game/behavior'
import type { ChronoScene } from '@/lib/types/core'
import type { GameBehaviorDataPort, GameBehaviorGraph } from '@/lib/game/behavior/types'
import type { GameProjectSourceV1, Level } from '@/lib/game/types'
import { GameBehaviorCanvas } from './GameBehaviorCanvas'
import { GameBehaviorDebugPanel, GameBehaviorDebugToolbar, type GameBehaviorDebugPane } from './GameBehaviorDebugPanel'
import { GameBehaviorNodeInspector } from './GameBehaviorNodeInspector'
import { GameBehaviorNodePalette } from './GameBehaviorNodePalette'
import { GameBehaviorTimelineEvents } from './GameBehaviorTimelineEvents'
import { NameField } from './GameInspectorInputs'
import type { GameBehaviorDebugBridge } from './gameBehaviorDebugBridge'
import { connectGameBehavior, connectGameBehaviorData, gameBehaviorNodeLabels, gameBehaviorTitles, isGameBehaviorDataNode,
  newGameBehaviorNode, removeGameBehaviorNode, upgradeGameBehaviorGraph,
  type GameBehaviorKind, type GameBehaviorPort, type GameBehaviorVisualNode } from './gameBehaviorGraphView'
import { gameBehaviorSocketSources } from './gameBehaviorSocketSources'
import { validGameName, type GameSourceEdit } from './gameAuthoring'
import dialogStyles from './gameSetup.module.css'
import styles from './gameBehaviorEditor.module.css'

type Diagnostic = { message: string; nodeId?: string; pinId?: string }
type ValidationResult = { source: GameProjectSourceV1; result: string; error?: Diagnostic }

/** Preserve semantic source location for the diagnostic's graph focus action. */
function describeCompileError(cause: unknown, graphId: string, fallbackNode?: string): Diagnostic {
  return {
    message: cause instanceof Error ? cause.message : String(cause),
    nodeId: cause instanceof GameBehaviorCompileError && cause.graphId === graphId ? cause.nodeId : fallbackNode,
    pinId: cause instanceof GameBehaviorCompileError && cause.graphId === graphId ? cause.pinId : undefined,
  }
}

/** Author versioned execution and data links through the native workbench.
 * Project commands admit structurally valid drafts. Validate compiles the
 * complete runnable path against its Actor bindings. */
export function GameBehaviorEditor({ graph, source, compositions, level, actorId, gameId, disabled, debug, focusNodeId, focusRequest, admissionDiagnostic, onEdit, onClose }: {
  graph: GameBehaviorGraph
  source: GameProjectSourceV1
  compositions?: ReadonlyMap<string, ChronoScene>
  level?: Level
  actorId?: string
  gameId?: string
  disabled: boolean
  debug?: GameBehaviorDebugBridge
  focusNodeId?: string
  focusRequest?: number
  admissionDiagnostic?: Diagnostic
  onEdit: GameSourceEdit
  onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [pane, setPane] = useState<GameBehaviorDebugPane>('Diagnostics')
  const [selection, setSelection] = useState<string>()
  const [validation, setValidation] = useState<ValidationResult>()
  const [editError, setEditError] = useState<Diagnostic>()
  const nodes = [...graph.nodes, ...(graph.dataNodes ?? [])]
  const selected = nodes.find(node => node.id === selection)
  const titles = gameBehaviorTitles(nodes)
  const sockets = useMemo(() => gameBehaviorSocketSources(source, graph, compositions, level, actorId),
    [source, graph, compositions, level, actorId])
  const dataFields = source.games.find(game => game.id === gameId)?.settings?.data ?? []
  const referencedLevels = source.levels.filter(item => item.behaviors?.some(binding => binding.graphId === graph.id))
  const bindingCount = referencedLevels.reduce((count, item) =>
    count + (item.behaviors?.filter(binding => binding.graphId === graph.id).length ?? 0), 0)
  useNativeModal(dialog, '[data-game-behavior-search]')

  /** Update the live saved graph rather than publishing stale node objects
   * over newer project edits. A rejected candidate leaves history untouched. */
  const commit = (label: string, update: (before: GameBehaviorGraph) => GameBehaviorGraph, fallbackNode?: string): boolean => {
    if (disabled) return false
    try {
      const next = update(graph)
      if (next === graph) return true
      assertGameBehaviorGraph(next)
      const result = onEdit(label, current => {
        if (!current) throw new Error('The Game project is missing.')
        const before = current.behaviorGraphs?.find(item => item.id === graph.id)
        if (!before) throw new Error('The behavior graph is missing.')
        const candidate = before === graph ? next : update(before)
        if (candidate !== next) assertGameBehaviorGraph(candidate)
        return { ...current, behaviorGraphs: current.behaviorGraphs!.map(item => item === before ? candidate : item) }
      })
      if (result === false) {
        setPane('Diagnostics')
        setEditError({ message: 'The project rejected this change.', nodeId: fallbackNode })
        return false
      }
      setEditError(undefined)
      setValidation(undefined)
      return true
    } catch (cause) {
      setPane('Diagnostics')
      setEditError(describeCompileError(cause, graph.id, fallbackNode))
      return false
    }
  }

  /** Compile the source and check each of its actual level bindings. Node and
   * Actor errors lead to the same diagnostic pane. No Play state is touched. */
  const validate = () => {
    setPane('Diagnostics')
    setEditError(undefined)
    let result = ''
    try {
      const program = compileGameBehaviorProgram(graph)
      const instructions = program.instructions.length
      const events = Object.keys(program.entries).filter(entry => entry !== 'timelineEvent').length + (graph.animationEvents?.length ?? 0)
      result = `IR v${program.version} · ${instructions} ${instructions === 1 ? 'instruction' : 'instructions'}`
        + ` · ${events} connected ${events === 1 ? 'event' : 'events'}`
      for (const item of referencedLevels) {
        const owners = source.games.filter(game => game.levelIds.includes(item.id))
        for (const owner of owners.length ? owners : [undefined]) compileGameBehaviors(
          { ...item, parameters: prepareGameParameters(source, item) }, {
            graphs: [graph], bindings: item.behaviors?.filter(binding => binding.graphId === graph.id) ?? [],
            gameData: new GameDataState(owner?.settings?.data),
          })
      }
      setValidation({ source, result })
    } catch (cause) { setValidation({ source, result, error: describeCompileError(cause, graph.id) }) }
  }

  /** Add one authored operation and select it for property editing. */
  const add = (kind: GameBehaviorKind, operand: string): boolean => {
    const node = newGameBehaviorNode(crypto.randomUUID(), kind, operand)
    const added = commit(`Add ${gameBehaviorNodeLabels[kind]}`, before => {
      if (isGameBehaviorDataNode(node)) {
        const graph = upgradeGameBehaviorGraph(before)
        return { ...graph, dataNodes: [...graph.dataNodes, node] }
      }
      const needsTypedGraph = node.type === 'branchCondition' || node.type === 'moveHinge' || node.type === 'pauseGame' || node.type === 'finishGame'
        || node.type === 'setIKTarget' || node.type === 'clearIKTarget' || node.type === 'setParameter' || node.type === 'setGameData'
        || node.type === 'emitHudEvent' || node.type === 'branchHudCommand'
      const graph = needsTypedGraph ? upgradeGameBehaviorGraph(before) : before
      return { ...graph, nodes: [...graph.nodes, node] }
    })
    if (added) setSelection(node.id)
    return added
  }

  /** Keep link rewires and operand changes independent of node selection. */
  const connect = (port: GameBehaviorPort, target?: string) => commit(
    target ? 'Connect execution pin' : 'Disconnect execution pin', before => connectGameBehavior(before, port, target),
    'nodeId' in port ? port.nodeId : target,
  )
  const connectData = (to: GameBehaviorDataPort, from?: GameBehaviorDataPort) => commit(
    from ? 'Connect data pin' : 'Disconnect data pin', before => connectGameBehaviorData(before, to, from), to.nodeId,
  )
  const change = (node: GameBehaviorVisualNode) => commit('Edit behavior property', before => {
    if (isGameBehaviorDataNode(node)) {
      if (before.version !== 2 || !before.dataNodes.some(item => item.id === node.id)) throw new Error('The data node is missing.')
      return { ...before, dataNodes: before.dataNodes.map(item => item.id === node.id ? node : item) }
    }
    if (!before.nodes.some(item => item.id === node.id)) throw new Error('The behavior node is missing.')
    return { ...before, nodes: before.nodes.map(item => item.id === node.id ? node : item) }
  }, node.id)

  /** Diagnostic buttons take keyboard focus to the actionable source node. */
  const focusNode = useCallback((nodeId: string) => {
    setSelection(nodeId)
    const heading = Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>('[data-behavior-node-heading]') ?? [])
      .find(button => button.dataset.behaviorNodeHeading === nodeId)
    heading?.focus()
  }, [])

  // The owner can reveal a paused instruction in an already-open document or
  // in a new native modal. Wait until the modal and Canvas layout can take focus.
  useEffect(() => {
    if (admissionDiagnostic) setPane('Diagnostics')
    const window = dialog.current?.ownerDocument.defaultView
    if (!focusNodeId || !window) return
    const frame = window.requestAnimationFrame(() => focusNode(focusNodeId))
    return () => window.cancelAnimationFrame(frame)
  }, [focusNodeId, focusRequest, focusNode, admissionDiagnostic])

  const current = validation?.source === source ? validation : undefined
  const error = editError ?? admissionDiagnostic ?? current?.error
  const debugGraph = debug && { bridge: debug, graph, source, titles, onFocusNode: focusNode }
  const diagnostics = <div className={styles.validationBody}>
    <NameField label="Graph name" value={graph.name} disabled={disabled} onChange={name =>
      commit('Rename behavior graph', before => ({ ...before, name: validGameName(name) }))} />
    <div className={styles.diagnostics}>
      <p role="status">{current?.result || 'Validate the graph and its Actor bindings.'}</p>
      {error ? <>
        <p className={styles.error} role="alert">{error.message}</p>
        {error.pinId && <p className={styles.muted}>Pin {error.pinId}</p>}
        {error.nodeId && titles.has(error.nodeId) && <button type="button" className="desktop-project-button"
          onClick={() => focusNode(error.nodeId!)}>Focus {titles.get(error.nodeId)}</button>}
      </> : current && <p>Graph and {bindingCount} {bindingCount === 1 ? 'binding' : 'bindings'} validated.</p>}
    </div>
  </div>
  return <dialog ref={dialog} className={`${dialogStyles.dialog} ${styles.dialog}`} aria-labelledby={title} data-game-visual-code
    onKeyDown={event => event.stopPropagation()} onCancel={event => { event.preventDefault(); onClose() }}>
    <div className={dialogStyles.form}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h2 id={title}>Visual Code</h2>
          <p>{level ? `${level.name} · ` : ''}{graph.name} · {bindingCount} {bindingCount === 1 ? 'Actor binding' : 'Actor bindings'}</p>
        </div>
        <button type="button" className="desktop-primary desktop-project-submit" onClick={validate}>Validate</button>
        <button type="button" className="desktop-project-button" onClick={onClose}>Close Visual Code</button>
      </header>
      {debugGraph && <GameBehaviorDebugToolbar {...debugGraph} />}
      <div className={styles.scroll}>
        <GameBehaviorTimelineEvents graph={graph} project={source} compositions={compositions} disabled={disabled} onEdit={commit} onFocusNode={focusNode} />
        <div className={styles.workspace}>
          <GameBehaviorNodePalette graph={graph} titles={titles} disabled={disabled} onAdd={add} />
          <GameBehaviorCanvas graph={graph} titles={titles} sockets={sockets} selected={selected?.id} disabled={disabled} debug={debug} onSelect={setSelection} onConnect={connect} onConnectData={connectData} />
          <GameBehaviorNodeInspector graph={graph} node={selected} titles={titles} sockets={sockets} dataFields={dataFields}
            compositions={compositions} disabled={disabled} onChange={change}
            onConnect={connect} onConnectData={connectData} onRemove={id => {
              if (commit('Remove behavior node', before => removeGameBehaviorNode(before, id), id)) setSelection(undefined)
            }} />
        </div>
        {debugGraph ? <GameBehaviorDebugPanel {...debugGraph} level={level} actorId={actorId}
          pane={pane} onPane={setPane} nodeId={selected?.id}>{diagnostics}</GameBehaviorDebugPanel> : <section className={styles.output} aria-label="Behavior diagnostics">
          <div className={styles.outputBar}>
            <h3>Diagnostics</h3>
            <span>TypeScript → IR</span>
          </div>
          {diagnostics}
        </section>}
      </div>
    </div>
  </dialog>
}
