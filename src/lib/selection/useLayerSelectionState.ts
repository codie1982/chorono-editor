'use client'

import { useCallback, useRef, useState, type SetStateAction } from 'react'
import { sameLayerSelection, type LayerSelection } from './layerSelection'

/** Own transient selection for a viewport and publish the same snapshot to
 * synchronous callers and React. Analytics callbacks run outside state updaters,
 * once for a changed nonempty selection. Internal focus may omit the callback. */
export function useLayerSelectionState(initial: () => LayerSelection) {
  const [selection, setSelection] = useState(initial)
  const current = useRef(selection)
  const read = useCallback(() => current.current, [])
  const update = useCallback((action: SetStateAction<LayerSelection>, onSelected?: () => void) => {
    const before = current.current
    const next = typeof action === 'function' ? action(before) : action
    current.current = next
    setSelection(next)
    if (next.primaryId && !sameLayerSelection(before, next)) onSelected?.()
  }, [])
  return [selection, update, read] as const
}
