'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { combineLayerSelection, createLayerSelection } from '@/lib/selection/layerSelection'
import type { SelectionMode } from '@/lib/selection/selectionGesture'
import { uvComponentFaces, type UvComponentMode, type UvTopology } from '@/lib/model3d/uv/uvTopology'

type Surface = 'atlas' | 'viewport'
interface ScopedSelection {
  scope: string
  mode: UvComponentMode
  active: boolean
  atlas: readonly string[]
  viewport: readonly string[]
}
const empty: ScopedSelection = { scope: '', mode: 'face', active: true, atlas: [], viewport: [] }

/** Own per-mesh/channel component selection. Sync shares the atlas selection
 * with every pane, while an independent view can keep its own component IDs. */
export function useModelUvSelection(scope: string, topology?: UvTopology) {
  const [state, setState] = useState(empty)
  const [sync, setSync] = useState(true)
  const active = state.scope === scope ? state : { ...empty, scope }
  const { mode, atlas, active: modeActive } = active
  const viewport = sync ? atlas : active.viewport
  const atlasFaces = useMemo(() => topology ? uvComponentFaces(topology, mode, atlas) : new Set<string>(), [topology, mode, atlas])
  useEffect(() => { setState(current => current.scope === scope ? current : { ...empty, scope }) }, [scope])
  const previous = useRef({ scope, topology })
  useEffect(() => {
    const from = previous.current
    previous.current = { scope, topology }
    if (from.scope !== scope || !from.topology || !topology || from.topology === topology) return
    setState(current => {
      if (current.scope !== scope || current.mode !== 'point') return current
      const remap = (ids: readonly string[]) => {
        if (ids.every(id => topology.points.has(id))) return ids
        const result = new Set<string>()
        for (const id of ids) {
          if (topology.points.has(id)) {
            result.add(id)
            continue
          }
          for (const faceId of from.topology!.points.get(id) ?? []) {
            const old = from.topology!.faces.get(faceId)!
            const next = topology.faces.get(faceId)?.corners ?? []
            for (const corner of old.corners) {
              if (corner.pointId !== id) continue
              const active = next.find(sample => sample.id === corner.id)
              if (active) result.add(active.pointId)
            }
          }
        }
        return Array.from(result)
      }
      const atlas = remap(current.atlas), viewport = remap(current.viewport)
      return atlas === current.atlas && viewport === current.viewport ? current : { ...current, atlas, viewport }
    })
  }, [scope, topology])


  /** Replace or modify one surface selection using the shared editor chords. */
  const select = (surface: Surface, values: readonly string[], operation: SelectionMode = 'replace') => {
    const key = sync ? 'atlas' : surface
    setState(current => {
      const basis = current.scope === scope ? current : { ...empty, scope }
      if (!basis.active) return basis
      const selected = combineLayerSelection(createLayerSelection(basis[key]), values, operation)
      return { ...basis, [key]: Array.from(selected.selectedIds) }
    })
  }
  return {
    mode, active: modeActive, sync, atlas, viewport, atlasFaces, select,
    changeMode: (mode: UvComponentMode) => setState({ ...empty, scope, mode }),
    /** Clear all component selection when the toolbar turns a mode off. */
    toggleMode: (mode: UvComponentMode) => setState(current => {
      const basis = current.scope === scope ? current : empty
      return { ...empty, scope, mode, active: basis.mode !== mode || !basis.active }
    }),
    disableMode: () => setState({ ...empty, scope, mode, active: false }),
    selectFaces: (ids: readonly string[]) => setState({ ...empty, scope, mode: 'face', atlas: ids, viewport: ids }),
    setSync: (value: boolean) => {
      if (!value) setState({ ...active, viewport: atlas })
      setSync(value)
    },
  }
}
