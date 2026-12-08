'use client'

import { useRef, useState } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import type { GameCompositionOption } from './gameAuthoring'
import styles from './gameSetup.module.css'

/** Select the saved composition and one of its compatible emitters. The
 * caller owns the Scene command and any separately opened source editor. */
export function GameParticleEmitterDialog({ compositions, current, onApply, onCancel }: {
  compositions: readonly GameCompositionOption[]
  current?: { compositionId: string; emitterLayerId: string }
  onApply(composition: GameCompositionOption, layerId: string): string | undefined
  onCancel(): void
}) {
  const title = current ? 'Relink Particle Emitter' : 'Place Particle Emitter'
  const ref = useRef<HTMLDialogElement>(null)
  const available = compositions.filter(source => source.emitters?.length)
  const [compositionId, setCompositionId] = useState(current?.compositionId ?? available[0]?.id ?? '')
  const [layerId, setLayerId] = useState(current?.emitterLayerId)
  const [error, setError] = useState<string>()
  const composition = available.find(source => source.id === compositionId)
  const layer = layerId === undefined ? composition?.emitters?.[0] : composition?.emitters?.find(item => item.id === layerId)
  useNativeModal(ref, available.length ? '[data-emitter-source]' : '[data-cancel]')
  return <dialog ref={ref} className={styles.dialog} aria-label={title}
    onCancel={event => { event.preventDefault(); onCancel() }} onKeyDown={event => event.stopPropagation()}>
    <form className={styles.form} onSubmit={event => {
      event.preventDefault()
      if (composition && layer) setError(onApply(composition, layer.id))
    }}>
      <header className={styles.header}><h2>{title}</h2></header>
      <div className={styles.scroll}>
        {available.length ? <section className={styles.settingsCard} aria-label="Particle source">
          <label className={styles.control}><span>2D composition</span>
            <select value={compositionId} data-emitter-source onChange={event => {
              setCompositionId(event.currentTarget.value)
              setLayerId(undefined)
              setError(undefined)
            }}>
              {!composition && <option value={compositionId}>Choose a compatible composition</option>}
              {available.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label className={styles.control}><span>Emitter layer</span>
            <select value={layer?.id ?? ''} disabled={!composition} onChange={event => {
              setLayerId(event.currentTarget.value)
              setError(undefined)
            }}>
              {!layer && <option value="">Choose an emitter layer</option>}
              {composition?.emitters?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <dl className={styles.summary}>
            <dt>Playback</dt><dd>Analytical · composition timeline</dd>
            <dt>Placement</dt><dd>World · linked 2D Actor</dd>
          </dl>
        </section> : <p>Create a 2D composition with a Simple particle emitter in 2D Graphics, then return here to place it.</p>}
        {error && <p className={styles.error} role="alert">{error}</p>}
      </div>
      <footer className={styles.footer}>
        <button type="button" data-cancel className="desktop-project-button" onClick={onCancel}>Cancel</button>
        <button type="submit" className="desktop-project-button desktop-project-accent" disabled={!composition || !layer}>
          {current ? 'Relink Emitter' : 'Place Emitter'}
        </button>
      </footer>
    </form>
  </dialog>
}
