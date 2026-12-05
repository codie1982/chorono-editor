// ── Spline Point Inspector (BL-73 Sprint 5) ──────────────────────────────────
//
// Properties section for the currently-selected spline point. Lets the user
// change its type, edit its position, nudge its bezier handles, and delete it —
// the panel equivalent of the right-click point menu. All edits dispatch
// undoable makeUpdateLayerCmd commands via the mutation helpers.

'use client'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import { splinePointTypes } from './splineEdit/tools/splineEditTools'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import { SplineActionButton } from './splineEdit/tools/SplineActionButton'
import { WelcomeIcon } from './welcome/WelcomeIcon'
import { EditIconButton } from './editorGeometry/EditIconButton'

import { Vector2Input } from '@/components/inputs/Vector2Input'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { Layer } from '@/lib/types'
import type { SplinePathData, SplinePointType } from '@/lib/types/spline'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import {
  moveSplinePoint, moveSplineHandle, setSplinePointType, deleteSplinePoint,
} from '@/lib/spline'

interface Props {
  layer: Layer
  pointId: string | null
  dispatchCommand: (cmd: EditorCommand) => void
  /** Guarded host adoption; standalone legacy inspectors retain their command path. */
  /** Optional mode-owned deletion, including final two-anchor contour cleanup. */
  onDelete?: () => void
  onApply?: (next: SplinePathData, operation: 'point' | 'handle' | 'topology' | 'pointType', id: string) => void
  readOnlyReason?: string | null
  positionReason?: string | null
  displayed?: SplinePathData
  onPositionChange?: (position: Vec2) => void
  /** Native authoring callbacks address an extant handle by stable ID. */
  onHandlePositionChange?: (handleId: string, position: Vec2) => void
  onSetHandleKey?: (handleId: string) => void
}

const TYPES = splinePointTypes

/** Existing single-point editor with optional host guards. onApply adopts
 * immutable geometry through the owning edit context; legacy standalone hosts
 * keep native commands. readOnlyReason blocks source writes without removing
 * point/handle information or key data. No own selection/resource lifetime. */
export default function SplinePointInspector({ layer, pointId, dispatchCommand, onApply, onDelete, readOnlyReason, positionReason, displayed, onPositionChange, onHandlePositionChange, onSetHandleKey }: Props) {
  if (layer.type !== 'spline' || !layer.spline || !pointId) return null
  const spline = layer.spline
  const point = spline.points[pointId]
  if (!point) return null

  const handles = Object.values(spline.handles).filter(handle => handle.pointId === pointId)

  const apply = (next: SplinePathData, operation: 'point' | 'handle' | 'topology' | 'pointType' = 'topology', id = pointId) => {
    if (readOnlyReason || next === spline) return
    if (onApply) onApply(next, operation, id)
    else dispatchCommand(makeUpdateLayerCmd(layer.id, { spline: next }, layer))
  }

  return (
    <fieldset disabled={!!readOnlyReason} className="min-w-0 border-t border-gray-700 px-3 py-2 space-y-2" data-panel="spline-point">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-gray-200 uppercase tracking-wide">Spline Point</span>
        <DocumentationHelp topic="editor/canvas/splines#adjust-a-point" className="ml-auto mr-1" />
        {!onDelete && <SplineActionButton label="Delete point" glyph="delete"
          run={() => apply(deleteSplinePoint(spline, pointId))} />}
      </div>

      {/* Type */}
      <label className="flex items-center gap-2 text-[11px] text-gray-400">
        <span className="w-10">Type</span>
        <SelectControl
          value={point.type}
          onChange={(e) => apply(setSplinePointType(spline, pointId, e.target.value as SplinePointType), 'pointType')}
          className="flex-1 bg-gray-800 border border-gray-700 rounded px-1.5 py-0.5 text-gray-100 text-[11px]"
        >
          {TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
        </SelectControl>
      </label>

      <Vector2Input label="Point position" propertyPath={`spline.points.${pointId}`} value={displayed?.points[pointId] ?? point}
        editKeyedPosition={!!onPositionChange} disabled={!!positionReason && !onPositionChange}
        onChange={onPositionChange ?? (position => apply(moveSplinePoint(spline, pointId, position.x, position.y), 'point'))} />

      {(['in', 'out'] as const).map(kind => {
        const handle = handles.find(item => item.kind === kind)
        if (!handle) return null
        const label = kind === 'in' ? 'In handle' : 'Out handle'
        const locked = !!(point.locked || handle.locked)
        return <div key={handle.id} className="flex items-end gap-1">
          <div className="min-w-0 flex-1">
            <Vector2Input label={label} propertyPath={`spline.handles.${handle.id}`} value={displayed?.handles[handle.id] ?? handle}
              editKeyedPosition={!!onHandlePositionChange} disabled={locked || (!!positionReason && !onHandlePositionChange)}
              onChange={position => onHandlePositionChange ? onHandlePositionChange(handle.id, position)
                : apply(moveSplineHandle(spline, pointId, kind, position.x, position.y), 'handle', handle.id)} />
          </div>
          {onSetHandleKey && <EditIconButton label={`Set key for ${label.toLowerCase()}`} disabled={locked}
            hint="Set the displayed handle at the playhead. Coupled handles are keyed together." icon={<WelcomeIcon name="key" size={16} />}
            onClick={() => onSetHandleKey(handle.id)} />}
        </div>
      })}
      {(readOnlyReason || (!onPositionChange && positionReason)) && <p className="text-xs text-amber-300">{readOnlyReason || positionReason}</p>}
    </fieldset>
  )
}
