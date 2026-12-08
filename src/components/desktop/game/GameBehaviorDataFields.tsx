'use client'

import { gameBehaviorDataPins, gameParameterPort, sameGameBehaviorPinType } from '@/lib/game/behavior/dataPins'
import type { GameParameterPort } from '@/lib/game/behavior/types'
import { isGameBehaviorIKRead, type GameBehaviorDataNode, type GameBehaviorDataPort, type GameBehaviorGraph } from '@/lib/game/behavior/types'
import { NumberField } from './GameInspectorInputs'
import { GameBehaviorIKChainFields } from './GameBehaviorIKChainFields'
import { GameBehaviorParameterOperand } from './GameBehaviorParameterOperand'
import { gameBehaviorDataLabels, sameGameBehaviorDataPort, type GameBehaviorVisualNode } from './gameBehaviorGraphView'
import type { GameBehaviorSocketSources } from './gameBehaviorSocketSources'
import styles from './gameBehaviorEditor.module.css'

/** Pick portable socket sources and edit offsets in their owner's local
 * design units. The Game runtime samples those sources at each Game tick. */
export function GameBehaviorDataFields({ node, sockets, disabled, onChange }: {
  node: GameBehaviorDataNode
  sockets: GameBehaviorSocketSources
  disabled: boolean
  onChange(node: GameBehaviorDataNode): boolean
}) {
  if (isGameBehaviorIKRead(node)) return <>
    <GameBehaviorIKChainFields selection={node} sockets={sockets} disabled={disabled}
      onChange={selection => onChange({ ...node, ...selection })} />
    <p className={styles.muted}>{node.type === 'ikTipPosition' ? 'Reads the solved tip in Level design units.'
      : node.type === 'ikTargetDistance' ? 'Distance from the solved tip to the current Game target. Check IK Target Active first.'
      : 'True while the Game target is active, including blend-out.'}</p>
  </>
  if (node.type === 'readParameter' || node.type === 'parameterValue') {
    return <GameBehaviorParameterOperand node={node} sockets={sockets} disabled={disabled} onChange={onChange} />
  }
  if (node.type === 'compareValue') {
    const ports: GameParameterPort[] = [{ type: 'number', unit: '' }, { type: 'number', unit: 'design units' },
      { type: 'boolean' }, { type: 'option' }, { type: 'actor' },
      ...(sockets.parameters ?? []).map(gameParameterPort), node.port]
    /** Compare both type and unit when offering the authored pin contract. */
    const portKey = (port: GameParameterPort) => port.type === 'number' ? `number/${port.unit}` : port.type
    const options = new Map(ports.map(port => [portKey(port), port]))
    return <>
      <label className={styles.field}><span>Value type</span>
        <select value={portKey(node.port)} disabled={disabled} onChange={event => {
          const port = options.get(event.currentTarget.value)
          if (port) onChange({ ...node, port, compare: port.type === 'number' ? node.compare : 'equal' })
        }}>
          {Array.from(options, ([key, port]) => <option key={key} value={key}>
            {gameBehaviorDataLabels[port.type]}{port.type === 'number' && port.unit ? ` (${port.unit})` : ''}
          </option>)}
        </select>
      </label>
      {node.port.type === 'number' && <label className={styles.field}><span>Comparison</span>
        <select value={node.compare} disabled={disabled}
          onChange={event => onChange({ ...node, compare: event.currentTarget.value as typeof node.compare })}>
          <option value="equal">Equals</option><option value="atMost">At most</option><option value="atLeast">At least</option>
        </select>
      </label>}
    </>
  }
  if (node.type === 'handPoint' || node.type === 'gripPoint') {
    const source = node.type === 'handPoint' ? sockets.hand.find(item => item.id === node.compositionId) : undefined
    return <>
      {node.type === 'handPoint' ? <>
        <SocketSelect label="Player composition" items={sockets.hand} value={node.compositionId} disabled={disabled}
          onChange={compositionId => onChange({ ...node, compositionId, layerId: '' })} />
        <SocketSelect label="Hand layer" items={source?.layers ?? []} value={node.layerId} disabled={disabled || !source}
          onChange={layerId => onChange({ ...node, layerId })} />
        {!sockets.hand.length && <p className={styles.muted}>Link a 2D composition to the Player in this level.</p>}
      </> : <>
        <SocketSelect label="Grip member" items={sockets.grip} value={node.memberId} disabled={disabled}
          onChange={memberId => onChange({ ...node, memberId })} />
        {!sockets.grip.length && <p className={styles.muted}>Bind the graph to an Actor with assembly members.</p>}
      </>}
      <NumberField label="Offset X" unit="du" value={node.x} step={1} resetValue={0} sourceRevision={node}
        disabled={disabled} onChange={x => onChange({ ...node, x })} />
      <NumberField label="Offset Y" unit="du" value={node.y} step={1} resetValue={0} sourceRevision={node}
        disabled={disabled} onChange={y => onChange({ ...node, y })} />
    </>
  }
  if (node.type === 'distanceConstant') return <NumberField label="Threshold" unit="du" value={node.value}
    min={0} step={1} resetValue={24} sourceRevision={node} disabled={disabled}
    onChange={value => onChange({ ...node, value })} />
  if (node.type === 'booleanConstant') return <label className={styles.checkField}>
    <input type="checkbox" checked={node.value} disabled={disabled}
      onChange={event => onChange({ ...node, value: event.currentTarget.checked })} />True
  </label>
  return <p className={styles.muted}>{node.type === 'distance2d' ? 'Measures the world-space distance between two points.'
    : 'Outputs true when Value is less than or equal to Limit.'}</p>
}

/** Leave an unresolved saved ID visible so an obsolete link can be repaired. */
function SocketSelect({ label, items, value, disabled, onChange }: {
  label: string
  items: readonly { id: string; name: string }[]
  value: string
  disabled: boolean
  onChange(value: string): void
}) {
  return <label className={styles.field}><span>{label}</span>
    <select aria-label={label} value={value} disabled={disabled} onChange={event => onChange(event.currentTarget.value)}>
      <option value="">Choose…</option>
      {value && !items.some(item => item.id === value) && <option value={value}>Missing · {value}</option>}
      {items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select>
  </label>
}

/** Offer a second keyboard path to connect or disconnect compatible data
 * inputs. Outgoing connections are shown as separate recorded destinations. */
export function GameBehaviorInspectorDataPins({ node, graph, titles, disabled, onConnect }: {
  node: GameBehaviorVisualNode
  graph: GameBehaviorGraph
  titles: ReadonlyMap<string, string>
  disabled: boolean
  onConnect(to: GameBehaviorDataPort, from?: GameBehaviorDataPort): boolean
}) {
  return gameBehaviorDataPins(node).map(pin => {
    const port = { nodeId: node.id, pinId: pin.id }
    if (pin.direction === 'output') {
      const destinations = graph.dataLinks?.filter(link => sameGameBehaviorDataPort(link.from, port)) ?? []
      return <div className={styles.field} key={pin.id}>
        <span>{pin.label} · {gameBehaviorDataLabels[pin.type]}</span>
        <p className={styles.pinTargets}>{destinations.length ? destinations.map(({ to }) =>
          `${titles.get(to.nodeId) ?? to.nodeId} · ${to.pinId}`).join(', ') : 'No connections'}</p>
      </div>
    }
    const options = (graph.dataNodes ?? []).filter(candidate => candidate.id !== node.id).flatMap(candidate =>
      gameBehaviorDataPins(candidate).filter(output => output.direction === 'output' && sameGameBehaviorPinType(output, pin)).map(output => ({
        port: { nodeId: candidate.id, pinId: output.id },
        label: `${titles.get(candidate.id)} · ${output.label}`,
      })),
    )
    const connected = graph.dataLinks?.find(link => sameGameBehaviorDataPort(link.to, port))
    return <label className={styles.field} key={pin.id}><span>{pin.label} · {gameBehaviorDataLabels[pin.type]}</span>
      <select aria-label={`${pin.label} source`} disabled={disabled} value={connected ? dataOptionKey(connected.from) : ''}
        onChange={event => {
          const key = event.currentTarget.value
          onConnect(port, options.find(option => dataOptionKey(option.port) === key)?.port)
        }}>
        <option value="">Unconnected</option>
        {options.map(option => <option key={dataOptionKey(option.port)} value={dataOptionKey(option.port)}>{option.label}</option>)}
      </select>
    </label>
  })
}

/** Keep native select values collision-free for archived user-supplied IDs. */
function dataOptionKey(port: GameBehaviorDataPort): string {
  return JSON.stringify([port.nodeId, port.pinId])
}
