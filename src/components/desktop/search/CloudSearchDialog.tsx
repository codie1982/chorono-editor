import { useRef } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import type { HubBridge } from '../desktopHub'
import { CloudSearch } from './CloudSearch'
import type { CloudAsset } from './model'
import styles from './CloudSearch.module.css'

/**
 * Return the selected metadata to the owning project picker for review.
 * The account and project revision are rechecked before any file download.
 * Escape or Close dismisses the search without requesting a transfer.
 */
export function CloudSearchDialog({ api, owner, folder, onClose }: {
  api: HubBridge; owner: string; folder: string; onClose(asset?: CloudAsset): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useNativeModal(dialog, 'input[type=search]')

  return <dialog ref={dialog} aria-label="Search and import from Hub" className={styles.dialog}
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={event => {
      event.stopPropagation()
      if (event.key === 'Escape' && !event.nativeEvent.isComposing && !event.defaultPrevented) {
        event.preventDefault()
        onClose()
      }
    }}>
    <header><div><h2>Add from Hub</h2><p>Destination <strong>{folder}</strong></p></div>
      <button type="button" onClick={() => onClose()}>Close</button>
    </header>
    <CloudSearch api={api} owner={owner} onImport={onClose} />
  </dialog>
}
