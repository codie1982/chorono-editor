'use client'

import ScrubInput from '@/components/inputs/ScrubInput'
import { assertGameBehaviorGraph } from '@/lib/game/behavior/compiler'
import type { GameBehaviorEntry, GameBehaviorGraph, GameBehaviorNode } from '@/lib/game/behavior/types'
import type { GameSourceEdit } from './gameAuthoring'
import styles from './gameWorkspace.module.css'

const entries: readonly GameBehaviorEntry[] = ['interact', 'enter', 'exit', 'doorOpened', 'doorClosed']
const labels: Record<GameBehaviorNode['type'], string> = {
  hint: 'Show hint', toggleSwitch: 'Toggle dial', branchSwitch: 'Switch condition', branchDoorOpen: 'Door condition',
  moveDoor: 'Move door', setCollider: 'Set collider', heal: 'Restore health', playSound: 'Play sound', requestLevel: 'Request level',
}

/** Ordered instruction cards are an accessible projection of the same graph
 * the runtime compiles. Link and node changes commit once or leave source intact. */
export function GameBehaviorEditor({ graph, disabled, onEdit }: {
  graph: GameBehaviorGraph; disabled: boolean; onEdit: GameSourceEdit
}) {
  const commit = (label: string, update: (before: GameBehaviorGraph) => GameBehaviorGraph) => onEdit(label, current => {
    if (!current) throw new Error('The Game project is missing.')
    const before = current.behaviorGraphs?.find(item => item.id === graph.id)
    if (!before) throw new Error('The behavior graph is missing.')
    const next = update(before)
    assertGameBehaviorGraph(next)
    return { ...current, behaviorGraphs: current.behaviorGraphs!.map(item => item === before ? next : item) }
  })

  const change = (node: GameBehaviorNode) => commit('Edit behavior step', before => ({
    ...before, nodes: before.nodes.map(item => item.id === node.id ? node : item),
  }))
  const targets = (exclude?: string) => graph.nodes.filter(node => node.id !== exclude).map(node =>
    <option key={node.id} value={node.id}>{labels[node.type]} · {node.id.slice(0, 8)}</option>)

  return <details className={styles.fields}>
    <summary>Edit behavior flow</summary>
    <p>Changes apply to every instance of {graph.name}.</p>
    {entries.map(entry => <label key={entry} className={styles.field}>
      <span>{entry}</span>
      <select aria-label={`Event ${entry}`} className={styles.input} value={graph.entries[entry] ?? ''} disabled={disabled}
        onChange={event => {
          const value = event.currentTarget.value
          commit('Connect behavior event', before => {
            const map = { ...before.entries }
            if (value) map[entry] = value
            else delete map[entry]
            return { ...before, entries: map }
          })
        }}>
        <option value="">No step</option>{targets()}
      </select>
    </label>)}
    {graph.nodes.map(node => {
      const branch = node.type === 'branchSwitch' || node.type === 'branchDoorOpen'
      return <fieldset key={node.id} className={styles.fields}>
        <legend>{labels[node.type]}</legend>
        {node.type === 'hint' && <label className={styles.field}><span>Text</span>
          <input className={styles.input} defaultValue={node.text} maxLength={1024} disabled={disabled}
            onBlur={event => {
              const text = event.currentTarget.value
              if (text !== node.text) change({ ...node, text })
            }} /></label>}
        {node.type === 'moveDoor' && <>
          <label className={styles.field}><span>Repeat interaction</span>
            <select className={styles.input} value={node.mode} disabled={disabled}
              onChange={event => change({ ...node, mode: event.currentTarget.value === 'toggle' ? 'toggle' : 'openOnce' })}>
              <option value="openOnce">Open once</option><option value="toggle">Reverse direction</option>
            </select></label>
          <ScrubInput fieldLabel="Duration (ticks)" value={node.durationTicks} min={0} max={36000} step={1}
            resetValue={48} disabled={disabled} onChange={durationTicks => change({ ...node, durationTicks: Math.round(durationTicks) })} />
          <ScrubInput fieldLabel="Opening angle (°)" value={node.openAngleDegrees} step={1}
            resetValue={90} disabled={disabled} onChange={openAngleDegrees => change({ ...node, openAngleDegrees })} />
        </>}
        {node.type === 'heal' && <ScrubInput fieldLabel="Health restored" value={node.amount} min={0}
          disabled={disabled} resetValue={25} onChange={amount => change({ ...node, amount })} />}
        {branch ? <>
          <label className={styles.field}><span>True →</span>
            <select className={styles.input} value={node.ifTrue} disabled={disabled}
              onChange={event => change({ ...node, ifTrue: event.currentTarget.value })}>{targets(node.id)}</select></label>
          <label className={styles.field}><span>False →</span>
            <select className={styles.input} value={node.ifFalse ?? ''} disabled={disabled}
              onChange={event => change({ ...node, ifFalse: event.currentTarget.value || undefined })}>
              <option value="">End</option>{targets(node.id)}
            </select></label>
        </> : <label className={styles.field}><span>Next →</span>
          <select className={styles.input} value={node.next ?? ''} disabled={disabled}
            onChange={event => change({ ...node, next: event.currentTarget.value || undefined })}>
            <option value="">End</option>{targets(node.id)}
          </select></label>}
      </fieldset>
    })}
    <button type="button" className="desktop-project-button" disabled={disabled || graph.nodes.length >= 128}
      onClick={() => commit('Add hint step', before => ({ ...before,
        nodes: [...before.nodes, { id: crypto.randomUUID(), type: 'hint', text: 'Hint' }],
      }))}>Add hint step</button>
  </details>
}
