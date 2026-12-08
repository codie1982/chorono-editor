'use client'

import { useId } from 'react'
import {
  autoLayoutPos, canvasBounds, edgeMidpoint, edgePath, NODE_H, NODE_W, selfLoopLabel, selfLoopPath, type NodePos,
} from '@/components/panels/statemachine/graphLayout'
import type { ChronoScene } from '@/lib/types'
import type { BaseSMTransition } from '@/lib/types/statemachine-base'
import type { StateMachineDefinition } from '@/lib/types/statemachine-chorono'
import type { AnimationAddForm } from './GameAnimationSourceInspector'
import styles from './gameAnimationDocument.module.css'

export type GameAnimationSelection = { type: 'state' | 'transition'; id: string }

/** Display a 2D source guard using the named parameter and inequality glyphs. */
export function animationGuardLabel(transition: BaseSMTransition, scene: ChronoScene): string {
  const { trigger, guard } = transition
  if (!guard) return trigger ?? 'No guard'
  const name = scene.parameters?.find(parameter => parameter.id === guard.param)?.name ?? guard.param
  const operator = guard.op === '>=' ? '≥' : guard.op === '<=' ? '≤' : guard.op === '==' ? '=' : guard.op
  const label = `${name} ${operator} ${guard.value}`
  return trigger ? `${trigger} · ${label}` : label
}

/** Route same-row transitions outside their State cards. Skipping a column
 * uses a wider lane so the long label clears the adjacent links. */
function pathBetween(from: NodePos, to: NodePos, reciprocal: boolean): { path: string; label: NodePos } {
  const sameRow = from.y === to.y
  if (!sameRow && !reciprocal) return { path: edgePath(from, to), label: edgeMidpoint(from, to) }
  const direction = Math.sign(to.x - from.x) || 1
  const left = from.x + direction * NODE_W / 2
  const right = to.x - direction * NODE_W / 2
  const columnSpacing = autoLayoutPos(1).x - autoLayoutPos(0).x
  const spansColumn = sameRow && Math.abs(to.x - from.x) > columnSpacing
  const offset = -direction * (spansColumn ? 85 : 40)
  const y = (from.y + to.y) / 2 + offset
  const middle = (left + right) / 2
  return {
    path: `M ${left} ${from.y + offset / 4} Q ${left} ${y} ${middle} ${y} T ${right} ${to.y + offset / 4}`,
    label: { x: middle, y },
  }
}

/** Show live/isolated state with accessible HTML controls, using the same
 * graph geometry as 2D State Machine. Source commands run in the workbench. */
export function GameAnimationGraph({ machine, scene, selected, stateId, onSelect, onAdd, addDisabled, addForm }: {
  machine: StateMachineDefinition
  scene: ChronoScene
  selected?: GameAnimationSelection
  stateId?: string
  onSelect(next: GameAnimationSelection): void
  onAdd?(kind: AnimationAddForm, opener: HTMLButtonElement): void
  addDisabled?: boolean
  addForm?: AnimationAddForm
}) {
  const arrow = useId()
  // The Game board normalizes the state order so starting with its Start node
  // stays legible in a compact Game viewport, even for a dispersed 2D graph.
  const positions = new Map(machine.states.map((state, index) => {
    const position = autoLayoutPos(index)
    return [state.id, { x: position.x + 78, y: position.y + 25 }] as const
  }))
  const edges = machine.transitions.flatMap(transition => {
    const from = positions.get(transition.from), to = positions.get(transition.to)
    if (!to) return []
    if (transition.from === '*') return [{ transition, path: '', label: { x: to.x, y: to.y + NODE_H / 2 + 24 } }]
    if (!from) return []
    const edge = from === to ? { path: selfLoopPath(from), label: selfLoopLabel(from) }
      : pathBetween(from, to, machine.transitions.some(item => item.from === transition.to && item.to === transition.from))
    return [{ transition, ...edge }]
  })
  const dimensions = canvasBounds(Array.from(positions.values()))
  const start = positions.get(machine.initialStateId)
  return <section className={styles.graph} aria-label="Animation state graph">
    <div className={styles.panelHeader}>
      <h3>State Machine</h3>
      {onAdd && <div className={styles.buttons} role="group" aria-label="Create animation graph items">
        <button type="button" className="desktop-project-button" disabled={addDisabled || !scene.timelines.length}
          aria-pressed={addForm === 'state'} onClick={event => onAdd('state', event.currentTarget)}>Add State</button>
        <button type="button" className="desktop-project-button" disabled={addDisabled || machine.states.length < 2}
          aria-pressed={addForm === 'transition'} onClick={event => onAdd('transition', event.currentTarget)}>Add Transition</button>
      </div>}
      <small>Fixed Tick · 60 Hz</small>
    </div>
    <div className={styles.graphScroll} tabIndex={0} aria-label="State graph board">
      <div className={styles.board} style={dimensions}>
        <svg aria-hidden="true" width={dimensions.width} height={dimensions.height} className={styles.wires}>
          <defs>
            <marker id={arrow} markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto-start-reverse">
              <path d="M0,0 L6,3 L0,6 Z" fill="currentColor" />
            </marker>
          </defs>
          {start && <path d={`M 65 72 Q 80 72 ${start.x - NODE_W / 2 - 1} ${start.y}`} markerEnd={`url(#${arrow})`} />}
          {edges.filter(edge => edge.path).map(({ transition, path }) =>
            <path key={transition.id} d={path} markerEnd={`url(#${arrow})`}
              data-selected={selected?.type === 'transition' && selected.id === transition.id} />)}
        </svg>
        <span className={styles.start}>Start</span>
        {machine.states.map(state => {
          const position = positions.get(state.id)!
          return <button type="button" key={state.id} className={styles.node}
            style={{ left: position.x, top: position.y, width: NODE_W, height: NODE_H }}
            aria-label={`Select ${state.name} state on graph`}
            aria-pressed={selected?.type === 'state' && selected.id === state.id} data-active={state.id === stateId}
            onClick={() => onSelect({ type: 'state', id: state.id })}>
            <strong>{state.name}</strong>
            <small>{state.id === stateId ? 'Active' : state.id === machine.initialStateId ? 'Initial' : state.timelineId}</small>
          </button>
        })}
        {edges.map(({ transition, label }) => <button type="button" key={transition.id} className={styles.edge}
          style={{ left: label.x, top: label.y }} aria-label={`Select ${animationGuardLabel(transition, scene)} transition`}
          aria-pressed={selected?.type === 'transition' && selected.id === transition.id}
          onClick={() => onSelect({ type: 'transition', id: transition.id })}>{animationGuardLabel(transition, scene)}</button>)}
      </div>
    </div>
  </section>
}
