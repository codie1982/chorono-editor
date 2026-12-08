'use client'

import type { GameDataField } from '@/lib/game/data/gameData'
import type { ChronoScene } from '@/lib/types'
import { motionGamePortAddress } from '@/lib/animation/gameInterface'
import { useState } from 'react'
import type { GameBehaviorDataPort, GameBehaviorGraph, GameBehaviorNode } from '@/lib/game/behavior/types'
import { GameIKTargetFields } from './GameIKTargetFields'
import { GameBehaviorIKChainFields } from './GameBehaviorIKChainFields'
import { GameBehaviorParameterOperand } from './GameBehaviorParameterOperand'
import { NumberField } from './GameInspectorInputs'
import { gameBehaviorOutputs, gameBehaviorPortLabels, gameBehaviorTarget, isGameBehaviorDataNode,
  type GameBehaviorPort, type GameBehaviorVisualNode } from './gameBehaviorGraphView'
import { GameBehaviorDataFields, GameBehaviorInspectorDataPins } from './GameBehaviorDataFields'
import type { GameBehaviorSocketSources } from './gameBehaviorSocketSources'
import styles from './gameBehaviorEditor.module.css'

/** Give each node operand its runtime type and unit. Every saved
 * edit is sent to the workbench's checked project command. */
export function GameBehaviorNodeInspector({ graph, node, titles, sockets, dataFields = [], compositions, disabled, onChange, onConnect, onConnectData, onRemove }: {
  graph: GameBehaviorGraph
  node?: GameBehaviorVisualNode
  sockets: GameBehaviorSocketSources
  dataFields?: readonly GameDataField[]
  compositions?: ReadonlyMap<string, ChronoScene>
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
          : <GameBehaviorOperands key={node.id} node={node} sockets={sockets} dataFields={dataFields} compositions={compositions}
            disabled={disabled} onChange={onChange} />}
        <dl className={styles.nodeMeta}><dt>Node ID</dt><dd>{node.id}</dd></dl>
        <button type="button" className="desktop-project-button" disabled={disabled} onClick={() => onRemove(node.id)}>Remove Node</button>
      </div> : <div className={styles.nodeFields}>
        {!isGameBehaviorDataNode(node) && gameBehaviorOutputs(node).map(port => {
          const target = gameBehaviorTarget(graph, port)
          const required = port.field === 'ifTrue' && (node.type === 'branchSwitch' || node.type === 'branchDoorOpen')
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
function GameBehaviorOperands({ node, sockets, dataFields, compositions, disabled, onChange }: {
  node: GameBehaviorNode; sockets: GameBehaviorSocketSources; dataFields: readonly GameDataField[]
  compositions?: ReadonlyMap<string, ChronoScene>; disabled: boolean; onChange(node: GameBehaviorNode): boolean
}) {
  switch (node.type) {
    case 'emitHudEvent':
    case 'branchHudCommand': {
      const event = node.type === 'emitHudEvent'
      const choices = Array.from(compositions?.entries() ?? []).flatMap(([id, scene]) =>
        ((event ? scene.gameInterface?.events : scene.gameInterface?.commands) ?? []).map(port =>
          ({ id: motionGamePortAddress(id, port.id), label: `${scene.composition.id} · ${port.name}` })))
      return <label className={styles.field}>
        {event ? 'Published HUD event input' : 'Published HUD command output'}
        <select value={node.portId} disabled={disabled} onChange={change => onChange({ ...node, portId: change.currentTarget.value })}>
          <option value="">Choose a Motion port</option>
          {node.portId && !choices.some(port => port.id === node.portId) && <option value={node.portId}>Missing · {node.portId}</option>}
          {choices.map(port => <option key={port.id} value={port.id}>{port.label}</option>)}
        </select>
      </label>
    }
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
    case 'setGameData': {
      const field = dataFields.find(candidate => candidate.id === node.fieldId)
      return <>
        <label className={styles.field}>Game Data field
          <select value={node.fieldId} disabled={disabled} onChange={event => {
            const next = dataFields.find(candidate => candidate.id === event.currentTarget.value)
            if (next) onChange({ ...node, fieldId: next.id, operation: 'set', value: next.defaultValue })
          }}>
            {!field && <option value={node.fieldId}>{node.fieldId ? `Unavailable · ${node.fieldId}` : 'Choose a field'}</option>}
            {dataFields.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
          </select>
        </label>
        {!dataFields.length && <p className={styles.muted}>Define values in Game Settings → Game Data.</p>}
        {field?.type === 'number' && <>
          <label className={styles.field}>Operation
            <select value={node.operation} disabled={disabled} onChange={event =>
              onChange({ ...node, operation: event.currentTarget.value === 'add' ? 'add' : 'set' })}>
              <option value="set">Set value</option>
              <option value="add">Add amount</option>
            </select>
          </label>
          <NumberField label={node.operation === 'add' ? 'Amount to add' : 'New value'} disabled={disabled}
            resetValue={field.defaultValue} sourceRevision={node} value={typeof node.value === 'number' ? node.value : field.defaultValue}
            onChange={value => onChange({ ...node, value })} />
        </>}
        {field?.type === 'string' && <BehaviorText label="New value" maxLength={2048} disabled={disabled}
          value={typeof node.value === 'string' ? node.value : field.defaultValue} onChange={value => onChange({ ...node, value })} />}
        {field?.type === 'boolean' && <label className={styles.field}><input type="checkbox" checked={node.value === true}
          disabled={disabled} onChange={event => onChange({ ...node, operation: 'set', value: event.currentTarget.checked })} /> New value</label>}
      </>
    }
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
    case 'clearIKTarget': return <>
      <GameBehaviorIKChainFields selection={node} sockets={sockets} disabled={disabled}
        onChange={selection => onChange({ ...node, ...selection })} />
      {node.type === 'setIKTarget' && <GameIKTargetFields level={sockets.ikLevel} target={node.target} disabled={disabled} useSaved
        onChange={target => onChange({ ...node, target })} />}
      <p className={styles.muted}>{node.type === 'clearIKTarget'
        ? 'Releases the selected chain on the next simulation tick.'
        : 'Applies the goal to the selected chain on the next simulation tick.'}</p>
    </>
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
