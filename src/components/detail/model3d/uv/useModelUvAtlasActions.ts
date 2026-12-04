'use client'

import { useMemo, useState } from 'react'
import type { UvStitchOptions } from '@/lib/model3d/uv/join/uvStitch'
import type { UvWeldPlacement } from '@/lib/model3d/uv/join/uvWeld'
import type { ModelUvChannel, ModelUvEdit, UvEdgeEdit, UvPin } from '@/lib/model3d/uv/modelUvChannels'
import type { UvTopology } from '@/lib/model3d/uv/uvTopology'
import type { useModelUvProjection } from './useModelUvProjection'
import type { useModelUvSelection } from './useModelUvSelection'

/** Share pin and join settings between the atlas command buttons and the
 * inspector. The selected mesh, channel and preview owner validate each edit. */
export function useModelUvAtlasActions({ topology, channel, selection, projection, disabled, onEdit, onEdgeEdit }: {
  topology?: UvTopology
  channel?: ModelUvChannel
  selection: ReturnType<typeof useModelUvSelection>
  projection: ReturnType<typeof useModelUvProjection>
  disabled: boolean
  onEdit(edit: ModelUvEdit): void
  onEdgeEdit(operation: UvEdgeEdit, ids: readonly string[]): void
}) {
  const [pinKind, setPinKind] = useState<'hard' | 'soft'>('hard')
  const [pinWeight, setPinWeight] = useState(10)
  const [stitchSettings, setStitchSettings] = useState<UvStitchOptions>({ anchor: 'first', align: true, scale: true, bias: 0, weld: true })
  const [weldPlacement, setWeldPlacement] = useState<UvWeldPlacement>('coincident')
  const [weldBias, setWeldBias] = useState(.5)
  const { atlas, mode } = selection
  const locked = disabled || projection.blocked || !!projection.data
  const points = useMemo(() => {
    if (!topology || mode !== 'point' || !atlas.length) return []
    const ids = new Set(atlas)
    return Array.from(topology.faces.values()).flatMap(face => face.corners.filter(corner => ids.has(corner.pointId)))
  }, [topology, mode, atlas])
  const edges = mode === 'edge' ? atlas : []
  const canPin = !locked && !!channel && points.length > 0
  const canUnpin = canPin && points.some(point => !!channel?.pins?.[point.id])
  const canCut = !locked && !!topology && edges.some(id => !topology.cuts.has(id)) &&
    edges.every(id => topology.edges.get(id)?.uses.length === 2)
  const canStitch = !locked && mode === 'edge' && atlas.length > 0
  const canWeld = !locked && (mode === 'point' && atlas.length > 1 || mode === 'edge' && atlas.length > 0)

  /** Capture the selected UV copies at their current authored positions. */
  const pin = (remove = false) => {
    if (!channel || !(remove ? canUnpin : canPin)) return
    const values: Record<string, UvPin | null> = {}
    for (const { id, uv } of points) values[id] = remove ? null : pinKind === 'soft' ? { uv, weight: pinWeight } : { uv }
    onEdit({ kind: 'pins', channelId: channel.id, values })
  }
  const canToggleLive = !disabled && (!locked || !!projection.live.state)
  return {
    locked, pinKind, setPinKind, pinWeight, setPinWeight, pin, canPin, canUnpin, canCut, canStitch, canWeld, canToggleLive,
    stitchSettings, setStitchSettings, weldPlacement, setWeldPlacement, weldBias, setWeldBias,
    cut: () => { if (canCut) onEdgeEdit('cut', edges) },
    stitch: () => { if (canStitch) projection.join.stitch(edges, stitchSettings) },
    weld: () => { if (canWeld && (mode === 'point' || mode === 'edge')) projection.join.weld({ mode, ids: atlas }, weldPlacement, weldBias) },
  }
}

export type ModelUvAtlasActions = ReturnType<typeof useModelUvAtlasActions>
