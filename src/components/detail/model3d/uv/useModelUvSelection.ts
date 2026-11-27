'use client'

import { useEffect, useMemo, useState } from 'react'
import { combineLayerSelection, createLayerSelection } from '@/lib/selection/layerSelection'
import type { SelectionMode } from '@/lib/selection/selectionGesture'
import { uvComponentFaces, uvComponentIds, type UvComponentMode, type UvTopology } from '@/lib/model3d/uv/uvTopology'

type Surface = 'atlas' | 'viewport'
interface ScopedSelection {
  scope: string
  mode: UvComponentMode
  atlas: readonly string[]
  viewport: readonly string[]
}
const empty: ScopedSelection = { scope: '', mode: 'face', atlas: [], viewport: [] }

/** Own per-mesh/channel component selection. Sync shares the atlas selection
 * with every pane, while an independent view can keep its own component IDs. */
export function useModelUvSelection(scope: string, topology?: UvTopology) {
  const [state, setState] = useState(empty)
  const [sync, setSync] = useState(true)
  const active = state.scope === scope ? state : { ...empty, scope }
  const { mode, atlas } = active
  const viewport = sync ? atlas : active.viewport
  const ids = useMemo(() => topology ? uvComponentIds(topology, mode) : [], [topology, mode])
  const atlasFaces = useMemo(() => topology ? uvComponentFaces(topology, mode, atlas) : new Set<string>(), [topology, mode, atlas])
  useEffect(() => { setState(current => current.scope === scope ? current : { ...empty, scope }) }, [scope])

  /** Replace or modify one surface selection using the shared editor chords. */
  const select = (surface: Surface, values: readonly string[], operation: SelectionMode = 'replace') => {
    const key = sync ? 'atlas' : surface
    setState(current => {
      const basis = current.scope === scope ? current : { ...empty, scope }
      const selected = combineLayerSelection(createLayerSelection(basis[key]), values, operation)
      return { ...basis, [key]: Array.from(selected.selectedIds) }
    })
  }
  return {
    mode, sync, atlas, viewport, atlasFaces, ids, select,
    changeMode: (mode: UvComponentMode) => setState({ ...empty, scope, mode }),
    selectFaces: (ids: readonly string[]) => setState({ ...empty, scope, mode: 'face', atlas: ids, viewport: ids }),
    setSync: (value: boolean) => {
      if (!value) setState({ ...active, viewport: atlas })
      setSync(value)
    },
  }
}
