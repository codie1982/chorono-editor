'use client'

import { gameBehaviorIKChainOptions, type GameBehaviorSocketSources } from './gameBehaviorSocketSources'
import styles from './gameBehaviorEditor.module.css'

interface ChainSelection {
  readonly actorId?: string
  readonly chainId?: string
}

/** Edit the stable Actor and chain operands used for both reading and driving IK. */
export function GameBehaviorIKChainFields({ selection, sockets, disabled, onChange }: {
  selection: ChainSelection
  sockets: GameBehaviorSocketSources
  disabled: boolean
  onChange(selection: ChainSelection): void
}) {
  const { actorId, chainId } = selection
  const chains = gameBehaviorIKChainOptions(sockets, actorId)
  return <>
    <label className={styles.field}><span>Rig Actor</span>
      <select value={actorId ?? ''} disabled={disabled}
        onChange={event => {
          const actorId = event.currentTarget.value || undefined
          const chain = gameBehaviorIKChainOptions(sockets, actorId).find(item => item.id === chainId)
          onChange({ actorId, chainId: chain?.id })
        }}>
        <option value="">Graph Actor</option>
        {actorId && !sockets.ikActors?.some(actor => actor.id === actorId) && <option value={actorId}>Missing · {actorId}</option>}
        {sockets.ikActors?.map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}
      </select>
    </label>
    <label className={styles.field}><span>IK Chain</span>
      <select value={chainId ?? ''} disabled={disabled}
        onChange={event => onChange({ actorId, chainId: event.currentTarget.value || undefined })}>
        <option value="">{chains.length === 1 ? `Only configured chain · ${chains[0].name}` : 'Choose a chain'}</option>
        {chainId && !chains.some(chain => chain.id === chainId) && <option value={chainId}>Unavailable · {chainId}</option>}
        {chains.map(chain => <option key={chain.id} value={chain.id}>{chain.name}</option>)}
      </select>
    </label>
  </>
}
