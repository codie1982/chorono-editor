import { useRef, useState } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import type { HubBridge } from '../desktopHub'
import { CloudSearch } from './CloudSearch'
import type { CloudAsset } from './model'
import styles from './CloudSearch.module.css'

/** Keep the destination visible and independent of the narrow Project dock.
 * The native dialog traps keyboard focus and returns it to the opener on close.
 * The main process rechecks ownership and revision before copying a selection. */
export function CloudSearchDialog({ api, owner, folder, projectKey, onClose }: {
  api: HubBridge; owner: string; folder: string; projectKey: string; onClose(imported: boolean): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useNativeModal(dialog, 'input[type=search]')

  /** Keep a failed selection visible for retry. Ignore a late completion
   * after a sign-out or change of project unmounted the picker. */
  async function copy(asset: CloudAsset) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api.importFile(projectKey, asset.projectId, asset.assetId, folder, owner, asset.revision)
      if (dialog.current) onClose(true)
    } catch (error) {
      setError((error as Error).message.replace(/^Error invoking remote method .*?: Error: /, ''))
      setBusy(false)
    }
  }
  return <dialog ref={dialog} aria-label="Search and import from Hub" className={styles.dialog}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(false) }} onKeyDown={event => {
      event.stopPropagation()
      // Chromium otherwise consumes the first Escape in a nonempty search input.
      if (event.key === 'Escape' && !event.nativeEvent.isComposing && !event.defaultPrevented) {
        event.preventDefault()
        if (!busy) onClose(false)
      }
    }}>
    <header><div><h2>Add from Hub</h2><p>Destination <strong>{folder}</strong></p></div>
      <button type="button" disabled={busy} onClick={() => onClose(false)}>Close</button>
      {busy && <p role="status">Importing file…</p>}
      {error && <p role="alert">{error}</p>}
    </header>
    <CloudSearch api={api} owner={owner} onImport={copy} busy={busy} />
  </dialog>
}
