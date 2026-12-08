'use client'

import { useRef, useState } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { gameVisualLinkKey, type GameVisualLink, type GameVisualLinkOption, type GameVisualLinkUse } from '@/lib/game/gameVisualLinks'
import styles from './gameWorkspace.module.css'
import dialogStyles from './gameViewportSettings.module.css'

/** Explicit source picker. Cancel restores the originating control through
 * the native dialog, and no binding changes until the host commits. */
export function GameRelinkSourceDialog({ source, options, disabled, onApply, onClose }: {
  source: GameVisualLinkUse
  options: readonly GameVisualLinkOption[]
  disabled: boolean
  onApply(link: GameVisualLink): string | undefined
  onClose(): void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useNativeModal(ref, 'select:not(:disabled), [data-relink-cancel]')
  const [selected, setSelected] = useState('')
  const [error, setError] = useState<string>()
  const choice = options.find(option => gameVisualLinkKey(option.link) === selected)
  return <dialog ref={ref} className={dialogStyles.dialog} aria-label="Relink source" onCancel={event => { event.preventDefault(); onClose() }}
    onKeyDown={event => event.stopPropagation()}>
    <form onSubmit={event => {
      event.preventDefault()
      if (disabled || !choice) return
      const issue = onApply(choice.link)
      if (issue) setError(issue)
      else onClose()
    }}>
      <h2>Relink source</h2>
      <p className={dialogStyles.field}>{source.name} · {source.actors} linked {source.actors === 1 ? 'Actor' : 'Actors'}</p>
      <label className={dialogStyles.field}><span>Replacement source</span>
        <select value={choice ? selected : ''} disabled={disabled || !options.length}
          onChange={event => { setSelected(event.currentTarget.value); setError(undefined) }}>
          <option value="">Choose a compatible source</option>
          {options.map(option => <option key={gameVisualLinkKey(option.link)} value={gameVisualLinkKey(option.link)}>{option.name}</option>)}
        </select>
      </label>
      {!options.length && <p role="status">Add a compatible source to the project first.</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <footer className={styles.groupActions}>
        <button type="button" data-relink-cancel className="desktop-project-button" onClick={onClose}>Cancel</button>
        <button type="submit" className="desktop-project-button desktop-primary" disabled={disabled || !choice}>Relink</button>
      </footer>
    </form>
  </dialog>
}
