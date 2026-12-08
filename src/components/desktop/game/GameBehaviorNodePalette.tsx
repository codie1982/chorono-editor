'use client'

import { useState } from 'react'
import { GAME_BEHAVIOR_NODE_LIMIT } from '@/lib/game/behavior'
import type { GameBehaviorGraph } from '@/lib/game/behavior/types'
import { gameBehaviorNodeLabels, type GameBehaviorKind } from './gameBehaviorGraphView'
import styles from './gameBehaviorEditor.module.css'

const operationGroups = [
  { title: 'Sources', operations: ['handPoint', 'gripPoint'] },
  { title: 'Data', operations: ['distance2d', 'distanceConstant', 'atMost', 'booleanConstant'] },
  { title: 'Control Flow', operations: ['branchCondition', 'branchSwitch', 'branchDoorOpen'] },
  { title: 'Actions', operations: ['moveHinge', 'toggleSwitch', 'moveDoor', 'setCollider', 'hint', 'heal', 'playSound'] },
  { title: 'Animation', operations: ['setIKTarget', 'clearIKTarget', 'ikTipPosition', 'ikTargetDistance', 'ikTargetActive'] },
  { title: 'Parameters', operations: ['parameterValue', 'compareValue', 'readParameter', 'setParameter'] },
  { title: 'Game Data', operations: ['setGameData'] },
  { title: 'HUD', operations: ['emitHudEvent', 'branchHudCommand'] },
  { title: 'Game Flow', operations: ['pauseGame', 'requestLevel', 'finishGame'] },
] as const satisfies readonly { title: string; operations: readonly GameBehaviorKind[] }[]

/** Search registered operations. Legacy nodes requiring a target or sound ID
 * receive that operand before insertion. Typed sockets can be authored in stages. */
export function GameBehaviorNodePalette({ graph, titles, disabled, onAdd }: {
  graph: GameBehaviorGraph
  titles: ReadonlyMap<string, string>
  disabled: boolean
  onAdd(kind: GameBehaviorKind, operand: string): boolean
}) {
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState<GameBehaviorKind>()
  const [operand, setOperand] = useState('')
  const locked = disabled || graph.nodes.length + (graph.dataNodes?.length ?? 0) >= GAME_BEHAVIOR_NODE_LIMIT
  const branch = kind === 'branchSwitch' || kind === 'branchDoorOpen'
  const searchTerm = search.trim().toLowerCase()
  const resultCount = operationGroups.reduce((count, group) => count + group.operations.filter(type =>
    gameBehaviorNodeLabels[type].toLowerCase().includes(searchTerm)).length, 0)

  /** Start operand selection only for nodes that require a non-empty value. */
  const choose = (next: GameBehaviorKind) => {
    if (next === 'branchSwitch' || next === 'branchDoorOpen' || next === 'playSound') {
      setKind(next)
      setOperand('')
    } else onAdd(next, '')
  }

  return <aside className={styles.palette} aria-label="Node Palette">
    <h3>Node Palette</h3>
    <input type="search" value={search} data-game-behavior-search aria-label="Search nodes" placeholder="Search nodes"
      onChange={event => setSearch(event.currentTarget.value)} />
    {kind && <fieldset className={styles.pendingNode}>
      <legend>{gameBehaviorNodeLabels[kind]}</legend>
      {branch ? <label className={styles.field}><span>True target</span>
        <select value={operand} onChange={event => setOperand(event.currentTarget.value)}>
          <option value="">Choose a node</option>
          {graph.nodes.map(node => <option key={node.id} value={node.id}>{titles.get(node.id)}</option>)}
        </select>
      </label> : <label className={styles.field}><span>Sound asset ID</span>
        <input value={operand} onChange={event => setOperand(event.currentTarget.value)} />
      </label>}
      <div className={styles.paletteActions}>
        <button type="button" className="desktop-project-button" onClick={() => setKind(undefined)}>Cancel</button>
        <button type="button" className="desktop-primary desktop-project-submit" disabled={locked || !operand.trim()} onClick={() => {
          if (onAdd(kind, operand)) setKind(undefined)
        }}>Add Node</button>
      </div>
    </fieldset>}
    {operationGroups.map(group => {
      const types = group.operations.filter(type => gameBehaviorNodeLabels[type].toLowerCase().includes(searchTerm))
      return types.length > 0 && <section key={group.title} className={styles.paletteGroup} aria-label={group.title}>
        <h4>{group.title}</h4>
        <div className={styles.paletteOptions}>{types.map(type => <button key={type} type="button"
          className="desktop-project-button" disabled={locked} onClick={() => choose(type)}
          aria-label={`Add ${gameBehaviorNodeLabels[type]}`}>{gameBehaviorNodeLabels[type]}</button>)}</div>
      </section>
    })}
    {branch && !graph.nodes.length && <p className={styles.muted}>Add an action before choosing a True target.</p>}
    {!resultCount && <p className={styles.muted}>No matching nodes.</p>}
    {locked && !disabled && <p className={styles.muted}>Node limit reached.</p>}
  </aside>
}
