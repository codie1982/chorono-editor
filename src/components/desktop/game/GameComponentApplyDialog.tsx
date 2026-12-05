'use client'

import { useId, useRef, useState } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import dialogStyles from './gameSetup.module.css'
import styles from './gameComponentWorkshop.module.css'

/** Show the shared revision and values that will change before applying a
 * local field. A rejected command remains open for inspection or cancel. */
export function GameComponentApplyDialog({
  field, sourceName, sourceRevision, instanceValue, sourceValue, linkedCount, disabled, onApply, onClose,
}: {
  field: string
  sourceName: string
  sourceRevision: number
  instanceValue: string
  sourceValue: string
  linkedCount: number
  disabled: boolean
  onApply(): string | undefined
  onClose(): void
}) {
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState<string>()
  useNativeModal(dialog, '[data-cancel]')

  return <dialog ref={dialog} className={`${dialogStyles.dialog} ${styles.applyDialog}`}
    aria-labelledby={title} onKeyDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); onClose() }}>
    <form className={dialogStyles.form} onSubmit={event => {
      event.preventDefault()
      if (!disabled) setError(onApply())
    }}>
      <header className={dialogStyles.header}><h2 id={title}>Apply {field} to source</h2></header>
      <div className={`${dialogStyles.scroll} ${styles.applyBody}`}>
        <dl className={dialogStyles.summary}>
          <dt>Object definition</dt><dd>{sourceName} · Revision {sourceRevision}</dd>
          <dt>Definition value</dt><dd>{sourceValue}</dd>
          <dt>Scene instance value</dt><dd>{instanceValue}</dd>
          <dt>Linked instances</dt><dd>{linkedCount}</dd>
        </dl>
        <p className={styles.help}>Other instances keep their authored field differences.</p>
        {error && <p role="alert" className={styles.error}>{error}</p>}
      </div>
      <footer className={dialogStyles.footer}>
        <button type="button" className="desktop-project-button" data-cancel onClick={onClose}>Cancel</button>
        <button type="submit" className="desktop-primary desktop-project-submit" disabled={disabled}>Apply to Source</button>
      </footer>
    </form>
  </dialog>
}
