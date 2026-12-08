'use client'

import type { GameBehaviorDataNode, GameBehaviorNode } from '@/lib/game/behavior/types'
import { isGameParameterValue } from '@/lib/game/parameters/validation'
import { gameParameterPort } from '@/lib/game/behavior/dataPins'
import { GameParameterValueField } from './GameParameterFields'
import type { GameBehaviorSocketSources } from './gameBehaviorSocketSources'
import styles from './gameBehaviorEditor.module.css'

type Operand = Extract<GameBehaviorDataNode | GameBehaviorNode, { type: 'setParameter' | 'readParameter' | 'parameterValue' }>

/** Select a stored field and edit its typed literal in the node's Properties. */
export function GameBehaviorParameterOperand<T extends Operand>({ node, sockets, disabled, onChange }: {
  node: T; sockets: GameBehaviorSocketSources; disabled: boolean; onChange(next: NoInfer<T>): void
}) {
  const fields = (sockets.parameters ?? []).filter(field => node.type !== 'setParameter' || field.writable)
  const field = fields.find(item => item.id === node.parameterId)
  return <>
    <label className={styles.field}><span>Actor parameter</span>
      <select aria-label="Actor parameter" value={node.parameterId} disabled={disabled} onChange={event => {
        const next = fields.find(item => item.id === event.currentTarget.value)
        if (node.type === 'parameterValue') onChange({ ...node, parameterId: next?.id ?? '',
          port: next ? gameParameterPort(next) : node.port })
        else onChange({ ...node, parameterId: next?.id ?? '', value: next?.defaultValue ?? null,
          ...(node.type === 'readParameter' ? { compare: 'equal' } : { port: next && gameParameterPort(next) }) })
      }}>
        <option value="">Choose parameter</option>
        {!field && node.parameterId && <option value={node.parameterId}>Unavailable · {node.parameterId}</option>}
        {fields.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    {field && node.type !== 'parameterValue' && <>
      {node.type === 'readParameter' && field.type === 'number' && <label className={styles.field}><span>Comparison</span>
        <select value={node.compare} disabled={disabled}
          onChange={event => onChange({ ...node, compare: event.currentTarget.value as typeof node.compare })}>
          <option value="equal">Equals</option><option value="atMost">At most</option><option value="atLeast">At least</option>
        </select>
      </label>}
      <GameParameterValueField field={field} label={node.type === 'setParameter' ? 'New value' : 'Compare to'}
        value={isGameParameterValue(field, node.value) ? node.value : field.defaultValue} actors={sockets.ikLevel?.entities}
        disabled={disabled} onChange={value => onChange({ ...node, value })} />
    </>}
  </>
}
