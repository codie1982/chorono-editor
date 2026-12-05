'use client'

import { matchesGameSetupInput, type GameSetupFlow, type GameSetupFlowLink } from '@/lib/game/parameters/setupFlow'
import type { GameParameter } from '@/lib/game/parameters/types'
import styles from './gameWorkspace.module.css'

/** Assign a reusable recipe and map its named ports to local parameter IDs.
 * The containing Workshop owns Preview, Apply and the undo transaction. */
export function GameSetupFlowLinkFields({ flows, link, fields, disabled, onChange }: {
  flows: readonly GameSetupFlow[]; link: GameSetupFlowLink | null; fields: readonly GameParameter[]
  disabled: boolean; onChange(link: GameSetupFlowLink | null): void
}) {
  const flow = flows.find(item => item.id === link?.flowId)
  return <fieldset className={styles.fields}>
    <legend>Reusable Setup Flow</legend>
    <label className={styles.field}><span>Setup Flow asset</span>
      <select className={styles.input} disabled={disabled} value={link?.flowId ?? ''} onChange={event => {
        const flowId = event.currentTarget.value
        onChange(flowId ? { flowId, inputs: [] } : null)
      }}>
        <option value="">None</option>
        {link && !flow && <option value={link.flowId}>Missing Setup Flow</option>}
        {flows.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    {!flows.length && <p>Create a reusable recipe in Content Library → Add → Setup Flow.</p>}
    {flow && link && <>
      <p>{flow.members.length} generated members</p>
      {flow.parameters.fields.filter(input => flow.parameters.setup?.some(rule => rule.parameterId === input.id)).map(input => {
        const choices = fields.filter(field => matchesGameSetupInput(input, field))
        const value = link.inputs.find(item => item.id === input.id)?.parameterId ?? ''
        return <label className={styles.field} key={input.id}><span>{input.name}</span>
          <select className={styles.input} aria-label={`Setup input ${input.name}`} disabled={disabled} value={value} onChange={event => {
            const parameterId = event.currentTarget.value
            const inputs = link.inputs.filter(item => item.id !== input.id)
            onChange({ ...link, inputs: parameterId ? [...inputs, { id: input.id, parameterId }] : inputs })
          }}>
            <option value="">Asset default · {input.defaultValue}</option>
            {value && !choices.some(item => item.id === value) && <option value={value}>Missing or incompatible parameter</option>}
            {choices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
      })}
    </>}
  </fieldset>
}
