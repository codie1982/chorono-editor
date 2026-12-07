'use client'

import { useId, useRef } from 'react'
import type { Asset } from '@/lib/types'
import { useNativeModal } from '../ui/useNativeModal'

/** Confirm layer deletion and the optional removal of explicitly listed
 * library entries. Cancel restores the invoker through the native modal hook. */
export function LayerMediaDeletionDialog({ removable, retained, onCancel, onConfirm }: {
  removable: readonly Asset[]
  retained: readonly Asset[]
  onCancel(): void
  onConfirm(removeMedia: boolean): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId(), description = useId()
  useNativeModal(dialog, 'button[data-cancel]')
  return <dialog ref={dialog} className="desktop-project-center desktop-layer-media-delete" aria-labelledby={heading} aria-describedby={description}
    onCancel={event => { event.preventDefault(); onCancel() }} onKeyDown={event => event.stopPropagation()}>
    <h2 id={heading}>Delete layers and linked media?</h2>
    <p id={description}>{removable.length ? 'Choose whether to keep the linked media in Assets. Files on disk are kept.'
      : 'The linked media is still available elsewhere in your project or clipboard.'}</p>
    {!!removable.length && <ul aria-label="Media you can remove">
      {removable.map(asset => <li key={asset.id}>{asset.name}</li>)}
    </ul>}
    {!!retained.length && <ul aria-label="Media that will be kept">
      {retained.map(asset => <li key={asset.id}>{asset.name} <small>Kept</small></li>)}
    </ul>}
    <footer>
      <button type="button" className="desktop-project-button" data-cancel onClick={onCancel}>Cancel</button>
      <button type="button" className="desktop-project-button" onClick={() => onConfirm(false)}>Delete layers only</button>
      {!!removable.length && <button type="button" className="desktop-project-button desktop-layer-media-remove"
        onClick={() => onConfirm(true)}>Delete layers and remove media</button>}
    </footer>
  </dialog>
}
