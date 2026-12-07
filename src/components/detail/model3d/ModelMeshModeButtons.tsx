'use client'

import { handleDesktopToolKeys } from '@/components/desktop/desktopToolKeys'
import { meshModeShortcuts } from '@/lib/model3d/modeling/poly/editModeShortcuts'
import type { PolySelectionMode } from '@/lib/model3d/modeling/poly/editSelection'

const icons = {
  vertex: 'M3 13 8 3l5 10M3 13h10M8 3v.1M3 13v.1M13 13v.1',
  edge: 'M3 12 13 4M3 12v.1M13 4v.1',
  polygon: 'M3 3h10v10H3zM3 3l10 10',
  border: 'M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4',
  element: 'M2 4h7v7H2zM9 7h5v7H7v-3',
}

/** Render the same component domains and shortcut labels in the viewport and
 * Inspector. The owner holds selection and locks mode switches during preview. */
export function ModelMeshModeButtons({ mode, onMode, disabled, className, label }: {
  mode: PolySelectionMode
  onMode(next: PolySelectionMode): void
  disabled?: boolean
  className: string
  label: string
}) {
  return <div role="group" aria-label={label} className={className} onKeyDown={event => handleDesktopToolKeys(event, 'horizontal')}>
    {meshModeShortcuts.map(({ mode: target, label, key }) => <button key={target} type="button"
      title={`${label} · ${key}`} aria-label={label} aria-keyshortcuts={key} data-mesh-component={target}
      disabled={disabled} aria-pressed={mode === target} onClick={() => onMode(target)}>
      <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor"
        strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round"><path d={icons[target]} /></svg>
      <span>{label}</span>
    </button>)}
  </div>
}
