'use client'

import { useState } from 'react'
import type { GameBehaviorDataPort, GameBehaviorGraph, GameBehaviorNode } from '@/lib/game/behavior/types'
import { GameIKTargetFields } from './GameIKTargetFields'
import { GameBehaviorParameterOperand } from './GameBehaviorParameterOperand'
import { NumberField } from './GameInspectorInputs'
import { gameBehaviorOutputs, gameBehaviorPortLabels, gameBehaviorTarget, isGameBehaviorDataNode,
  type GameBehaviorPort, type GameBehaviorVisualNode } from './gameBehaviorGraphView'
import { GameBehaviorDataFields, GameBehaviorInspectorDataPins } from './GameBehaviorDataFields'
import type { GameBehaviorSocketSources } from './gameBehaviorSocketSources'
import styles from './gameBehaviorEditor.module.css'

/** Give each node operand its runtime type and unit. Every saved
 * edit is sent to the workbench's checked project command. */
export function GameBehaviorNodeInspector({ graph, node, titles, sockets, disabled, onChange, onConnect, onConnectData, onRemove }: {
  graph: GameBehaviorGraph
  node?: GameBehaviorVisualNode
  sockets: GameBehaviorSocketSources
  titles: ReadonlyMap<string, string>
  disabled: boolean
  onChange(node: GameBehaviorVisualNode): boolean
  onConnectData(to: GameBehaviorDataPort, from?: GameBehaviorDataPort): boolean
  onConnect(port: GameBehaviorPort, target?: string): boolean
  onRemove(nodeId: string): void
}) {
  const [tab, setTab] = useState<'properties' | 'pins'>('properties')
  return <aside className={styles.inspector} aria-label="Node Inspector">
    <h3>Node Inspector</h3>
    {!node ? <p className={styles.muted}>Select a node to edit its properties.</p> : <>
      <strong className={styles.inspectorNode}>{titles.get(node.id)}</strong>
      <div className={styles.inspectorTabs} role="group" aria-label="Node Inspector views">
        <button type="button" aria-pressed={tab === 'properties'} onClick={() => setTab('properties')}>Properties</button>
        <button type="button" aria-pressed={tab === 'pins'} onClick={() => setTab('pins')}>Pins</button>
      </div>
      {tab === 'properties' ? <div className={styles.nodeFields}>
        {isGameBehaviorDataNode(node)
          ? <GameBehaviorDataFields key={node.id} node={node} sockets={sockets} disabled={disabled} onChange={onChange} />
          : <GameBehaviorOperands key={node.id} node={node} sockets={sockets} disabled={disabled} onChange={onChange} />}
        <dl className={styles.nodeMeta}><dt>Node ID</dt><dd>{node.id}</dd></dl>
        <button type="button" className="desktop-project-button" disabled={disabled} onClick={() => onRemove(node.id)}>Remove Node</button>
      </div> : <div className={styles.nodeFields}>
        {!isGameBehaviorDataNode(node) && gameBehaviorOutputs(node).map(port => {
          const target = gameBehaviorTarget(graph, port)
          const required = port.field === 'ifTrue' && node.type !== 'branchCondition'
          return <label className={styles.field} key={port.field}><span>{gameBehaviorPortLabels[port.field]} target</span>
            <select aria-label={`${gameBehaviorPortLabels[port.field]} target`} value={target ?? ''} disabled={disabled}
              onChange={event => onConnect(port, event.currentTarget.value || undefined)}>
              {!required && <option value="">End</option>}
              {!target && required && <option value="">Missing target</option>}
              {target && !titles.has(target) && <option value={target}>Missing · {target}</option>}
              {graph.nodes.filter(candidate => candidate.id !== node.id).map(candidate =>
                <option key={candidate.id} value={candidate.id}>{titles.get(candidate.id)}</option>)}
            </select>
          </label>
        })}
        <GameBehaviorInspectorDataPins node={node} graph={graph} titles={titles} disabled={disabled} onConnect={onConnectData} />
      </div>}
    </>}
  </aside>
}

/** Render typed values for the existing compiler operations, with reference
 * fields carrying portable IDs and numbers using the shared ScrubInput path. */
function GameBehaviorOperands({ node, sockets, disabled, onChange }: {
  node: GameBehaviorNode; sockets: GameBehaviorSocketSources; disabled: boolean; onChange(node: GameBehaviorNode): boolean
}) {
  switch (node.type) {
    case 'hint': return <BehaviorText label="Text" value={node.text} maxLength={1024} disabled={disabled}
      onChange={text => onChange({ ...node, text })} />
    case 'branchCondition': return <label className={styles.field}><span>Condition mode</span>
      <select aria-label="Condition mode" disabled={disabled} value={node.mode}
        onChange={event => onChange({ ...node, mode: event.currentTarget.value === 'true' ? 'true' : 'rising' })}>
        <option value="rising">When it becomes true</option>
        <option value="true">Every time true</option>
      </select>
    </label>
    case 'moveHinge':
    case 'moveDoor': return <>
      <label className={styles.field}><span>Repeat interaction</span>
        <select aria-label="Repeat interaction" value={node.mode} disabled={disabled}
          onChange={event => onChange({ ...node, mode: event.currentTarget.value === 'toggle' ? 'toggle' : 'openOnce' })}>
          <option value="openOnce">Open once</option>
          <option value="toggle">Reverse direction</option>
        </select>
      </label>
      <NumberField label="Duration" unit="ticks" value={node.durationTicks} min={0} max={36000} step={1}
        resetValue={48} sourceRevision={node} disabled={disabled} onChange={value => onChange({ ...node, durationTicks: Math.round(value) })} />
      {node.type === 'moveDoor' ? <NumberField label="Opening angle" unit="°" value={node.openAngleDegrees} step={1}
        resetValue={90} sourceRevision={node} disabled={disabled} onChange={openAngleDegrees => onChange({ ...node, openAngleDegrees })} />
        : <p className={styles.muted}>Uses the hinge, pivot and opening angle set in Construction.</p>}
    </>
    case 'heal': return <NumberField label="Health restored" value={node.amount} min={0} resetValue={25} sourceRevision={node}
      disabled={disabled} onChange={amount => onChange({ ...node, amount })} />
    case 'setParameter': return <GameBehaviorParameterOperand node={node} sockets={sockets} disabled={disabled} onChange={onChange} />
    case 'setCollider': return <label className={styles.checkField}>
      <input type="checkbox" checked={node.enabled} disabled={disabled}
        onChange={event => onChange({ ...node, enabled: event.currentTarget.checked })} />Collider enabled
    </label>
    case 'playSound': return <BehaviorText label="Sound asset ID" value={node.assetId} disabled={disabled}
      onChange={assetId => onChange({ ...node, assetId: assetId.trim() })} />
    case 'branchSwitch': return <BehaviorText label="Switch Actor ID" value={node.switchId ?? ''} disabled={disabled} placeholder="Use Actor binding"
      onChange={switchId => onChange({ ...node, switchId: switchId.trim() || undefined })} />
    case 'requestLevel': return <BehaviorText label="Exit ID" value={node.exitId ?? ''} disabled={disabled} placeholder="Use Actor binding"
      onChange={exitId => onChange({ ...node, exitId: exitId.trim() || undefined })} />
    case 'setIKTarget':
    case 'clearIKTarget': {
      const chainOptions = (actorId?: string) => actorId
        ? sockets.ikActors?.find(actor => actor.id === actorId)?.chains ?? []
        : sockets.ikGraphChains ?? []
      const chains = chainOptions(node.actorId)
      return <>
        <label className={styles.field}><span>Rig Actor</span>
          <select value={node.actorId ?? ''} disabled={disabled}
            onChange={event => {
              const actorId = event.currentTarget.value || undefined
              const chainId = chainOptions(actorId).some(chain => chain.id === node.chainId) ? node.chainId : undefined
              onChange({ ...node, actorId, chainId })
            }}>
            <option value="">Graph Actor</option>
            {node.actorId && !sockets.ikActors?.some(actor => actor.id === node.actorId) &&
              <option value={node.actorId}>Missing · {node.actorId}</option>}
            {sockets.ikActors?.map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
          </select>
        </label>
        <label className={styles.field}><span>IK Chain</span>
          <select value={node.chainId ?? ''} disabled={disabled}
            onChange={event => onChange({ ...node, chainId: event.currentTarget.value || undefined })}>
            <option value="">{chains.length === 1 ? `Only configured chain · ${chains[0].name}` : 'Choose a chain'}</option>
            {node.chainId && !chains.some(chain => chain.id === node.chainId) &&
              <option value={node.chainId}>Unavailable · {node.chainId}</option>}
            {chains.map(chain => <option key={chain.id} value={chain.id}>{chain.name}</option>)}
          </select>
        </label>
        {node.type === 'setIKTarget' && <GameIKTargetFields level={sockets.ikLevel} target={node.target} disabled={disabled} useSaved
          onChange={target => onChange({ ...node, target })} />}
        <p className={styles.muted}>{node.type === 'clearIKTarget'
          ? 'Releases the selected chain on the next simulation tick.'
          : 'Applies the goal to the selected chain on the next simulation tick.'}</p>
      </>
    }
    case 'pauseGame': return <p className={styles.muted}>
      Pauses after the current tick completes. The Pause screen assigned in Game Settings opens if available.
    </p>
    case 'finishGame': return <label className={styles.field}>Outcome
      <select aria-label="Game outcome" value={node.outcome} disabled={disabled}
        onChange={event => onChange({ ...node, outcome: event.currentTarget.value === 'lost' ? 'lost' : 'won' })}>
        <option value="won">Won</option><option value="lost">Lost</option>
      </select>
    </label>
    default: return null
  }
}

/** Keep the edit local until blur or Enter, then restore the committed value
 * after command rejection. Escape cancels just the text field draft. */
function BehaviorText({ label, value, disabled, onChange, placeholder, maxLength }: {
  label: string; value: string; disabled: boolean; onChange(value: string): void; placeholder?: string; maxLength?: number
}) {
  const [draft, setDraft] = useState<string>()
  return <label className={styles.field}><span>{label}</span>
    <input aria-label={label} value={draft ?? value} maxLength={maxLength} placeholder={placeholder} disabled={disabled}
      onChange={event => setDraft(event.currentTarget.value)}
      onBlur={() => { if (draft !== undefined && draft !== value) onChange(draft); setDraft(undefined) }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() }
        if (event.key === 'Escape' && draft !== undefined) { event.preventDefault(); event.stopPropagation(); setDraft(undefined) }
      }} />
  </label>
}
