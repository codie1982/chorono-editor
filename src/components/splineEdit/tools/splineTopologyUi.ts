import { splineContinuation } from '@/lib/spline'
import { drivenSplineTopologyReason } from '@/lib/spline/edit/authoringGuard'
import type { Layer, ChronoScene } from '@/lib/types'
import type { SplineEditController } from '../useSplineEditSelection'
import type { SplineTopologyActions } from '../useSplineTopologyActions'
import type { SplineToolGlyph } from './SplineToolIcon'

export interface SplineUiAction {
  glyph: SplineToolGlyph
  label: string
  reason?: string
  active?: boolean
  run(): void
}

/** Share native selection actions across the inspector, Quick Tools and
 * viewport menu. An explicit pointer hit overrides the session's Refine position. */
export function splineTopologyUi(layer: Layer, scene: ChronoScene, controller: SplineEditController,
  actions: SplineTopologyActions, settings: { edgeT?: number; edgeId?: string; disabled?: boolean } = {}) {
  const { mode, ids } = controller
  const data = layer.spline!
  const blocked = settings.disabled ? 'Finish the current operation first.' : undefined
  const selected = ids.length ? undefined : `Select spline ${mode}s first.`
  const writer = drivenSplineTopologyReason(layer, scene) ?? undefined
  const assign = (label: string, glyph: SplineToolGlyph, run: () => void, reason = selected, guard: string | null | undefined = writer): SplineUiAction =>
    ({ glyph, label, run, reason: blocked ?? reason ?? guard ?? undefined })
  const deleteWriter = drivenSplineTopologyReason(layer, scene, true)
  const remove = assign(`Delete selected ${mode}s`, 'delete', () => actions.perform({ kind: 'delete' }), selected, deleteWriter)
  const pair = ids.length === 2 && ids.every(id => splineContinuation(data, id))
  const endpoints = pair ? undefined : 'Select two open endpoints first.'
  const contours = ids.flatMap(id => data.subShapes[id]?.contourIds ?? [])
  const closed = contours.every(id => data.contours[id]?.closed)
  return {
    remove,
    connect: assign('Join / Connect endpoints', 'connect', () => actions.perform({ kind: 'connect' }), endpoints),
    weld: assign('Weld points', 'weld', () => actions.perform({ kind: 'weldGroup', radiusPx: controller.weldRadiusPx ?? 5 }),
      ids.length < 2 ? 'Select at least two points to Weld.' : undefined),
    targetWeld: { glyph: 'targetWeld' as const, label: 'Target Weld', reason: blocked ?? writer
      ?? (controller.setPointTool ? undefined : 'Target Weld requires a viewport.'), active: controller.pointTool === 'targetWeld',
      run: () => controller.setPointTool?.(controller.pointTool ? null : 'targetWeld') },
    edgeConnect: assign('Connect edges', 'edgeConnect', () => actions.perform({ kind: 'edgeConnect', count: controller.edgeConnectCount ?? 1 }),
      ids.length !== 2 ? 'Select two different edges to connect.' : undefined),
    refine: assign('Refine edges', 'refine', () => actions.perform({ kind: 'refine', t: settings.edgeT ?? controller.edgeSettings.refinePercent / 100, edgeId: settings.edgeId })),
    divide: assign('Divide edges', 'divide', () => actions.perform({ kind: 'divide', parts: controller.edgeSettings.divideParts })),
    close: assign(closed ? 'Open contours' : 'Close contours', closed ? 'open' : 'closed', () => actions.perform({ kind: closed ? 'open' : 'close' })),
    reverse: assign('Reverse direction', 'reverse', () => actions.perform({ kind: 'reverse' })),
  }
}
