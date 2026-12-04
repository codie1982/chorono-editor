'use client'
import type { Layer, ChronoScene } from '@/lib/types'
import type { SplinePick } from '@/lib/spline/selection'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { setSplinePointType, setSegmentType } from '@/lib/spline'
import { splinePointTypes, type SplineToolAction } from './tools/splineEditTools'
import ContextMenu, { type MenuItem, type MenuActionItem } from '../ui/ContextMenu'
import { splineEditCommand } from './commands'
import type { SplineEditController } from './useSplineEditSelection'
import { useSplineTopologyActions } from './useSplineTopologyActions'
import type { SplineTangentClipboard } from './useSplineTangentClipboard'
import type { OverrideMap } from '@/lib/evaluator'
import { splineVertexTypes } from './tools/splineVertexTypes'
import { splineInterpolationPresets } from './tools/splineInterpolationPresets'
import { SplineToolIcon } from './tools/SplineToolIcon'
import { splineTopologyUi, type SplineUiAction } from './tools/splineTopologyUi'
import { SPLINE_EDIT_MODES } from './buildSplineEditModeMenu'

/** Context groups follow the active edit mode. Edge commands use the clicked
 * segment and parameter when applicable. Source commands share the inspector
 * guard and append one history entry only after successful validation. */
export function SplineEditMenu({ x, y, target, layer, controller, getScene, dispatch, warning, close, onExit, prefix = [], tools = [], tangentClipboard, timeMs, overrides, disabled, isTransactionActive }: {
  x: number; y: number; target: SplinePick | null; layer: Layer; controller: SplineEditController
  getScene(): ChronoScene; dispatch(command: EditorCommand): void; warning(message: string): void; close(): void; onExit?(): void; prefix?: MenuItem[]; tools?: readonly SplineToolAction[]
  tangentClipboard?: SplineTangentClipboard; timeMs?: number; overrides?: OverrideMap; disabled?: boolean; isTransactionActive?(): boolean
}) {
  const ids = controller.ids
  const edge = target?.kind === 'edge' ? target : undefined
  const locked = disabled || !!isTransactionActive?.() || !!(layer.locked || layer.hidden || layer.frozen || layer.instanceOf)
  const unavailable = locked ? 'Finish the current operation or unlock the layer first.' : undefined
  const shape = useSplineTopologyActions({ layer, controller, getScene, dispatch, warning, clipboard: tangentClipboard, timeMs, overrides, disabled: locked, isTransactionActive })
  const native = splineTopologyUi(layer, getScene(), controller, shape, { disabled: locked, edgeId: edge?.id, edgeT: edge?.t })
  const mutate = (fn: Parameters<typeof splineEditCommand>[3], kind: 'topology' | 'pointType' = 'topology') => {
    if (locked || isTransactionActive?.()) return
    try {
      const scene = getScene()
      if (scene.layers.find(item => item.id === layer.id)?.spline !== layer.spline) throw new Error('Spline changed. Select current elements again.')
      const command = splineEditCommand(scene, layer.id, { kind }, fn)
      if (command) dispatch(command)
    }
    catch (error) { warning(error instanceof Error ? error.message : String(error)) }
  }
  const action = ({ glyph, label, reason, run }: SplineUiAction): MenuActionItem =>
    ({ kind: 'action', label, icon: <SplineToolIcon glyph={glyph} />, disabled: !!reason, disabledReason: reason, onSelect: () => { run(); close() } })
  const items: MenuItem[] = []
  if (target?.kind === 'point' && controller.mode === 'point') {
    items.push({ kind: 'submenu', label: 'Point type', disabled: locked, icon: <SplineToolIcon glyph="point" />,
      items: splinePointTypes.map(({ label, value }) => action({ label, glyph: value === 'corner' ? 'point' : 'curve', reason: unavailable,
        run: () => mutate(source => ids.reduce((next, id) => setSplinePointType(next, id, value), source), 'pointType') })) })
  } else if (edge && controller.mode === 'edge') {
    items.push(...([['line', 'Convert to Line'], ['cubic', 'Convert to Bezier']] as const).map(([type, label]) =>
      action({ label, glyph: type === 'line' ? 'line' : 'curve', reason: unavailable,
        run: () => mutate(source => ids.reduce((next, id) => setSegmentType(next, id, type), source)) })))
  } else if (ids.length && controller.mode === 'object') {
    items.push(action(native.close), action(native.reverse))
  }

  for (const tool of shape.componentTools) {
    if (tool.id === 'addVertex') {
      if (edge && edge.t !== undefined && edge.t > 0 && edge.t < 1) {
        const t = edge.t
        items.push(action({ glyph: 'refine', label: 'Add Point Here', reason: tool.reason,
          run: () => shape.perform({ kind: 'addVertex', edgeId: edge.id, t, pointType: controller.vertexType }) }))
      }
      items.push({ kind: 'submenu', label: tool.label, icon: <SplineToolIcon glyph={tool.id} />, disabled: tool.disabled,
        items: splineVertexTypes.map(choice => action({ glyph: choice.value === 'corner' ? 'point' : 'curve', label: choice.label, reason: tool.reason,
          run: () => { controller.setVertexType(choice.value); controller.setEdgeTool('addVertex') } })) })
    } else if (tool.id === 'interpolation') {
      items.push({ kind: 'submenu', label: tool.label, icon: <SplineToolIcon glyph={tool.id} />, disabled: tool.disabled,
        items: splineInterpolationPresets.map(choice => action({ glyph: 'interpolation', label: choice.label, reason: tool.reason,
          run: () => tool.run({ tolerancePx: choice.value }) })) })
    } else {
      items.push(action({ glyph: tool.id, label: tool.label, reason: tool.reason,
        run: () => tool.run(edge && tool.id !== 'trim' && tool.id !== 'extend' ? { edgeId: edge.id, t: edge.t } : undefined) }))
    }
  }
  if (ids.length && controller.mode === 'edge') items.push(action(native.refine), action(native.divide), action(native.edgeConnect))
  if (controller.mode === 'point') items.push(action(native.connect), action(native.weld), action(native.targetWeld))
  if (ids.length) items.push(action(native.remove))
  const mode = SPLINE_EDIT_MODES.find(item => item.mode === controller.mode)!
  const previews = tools.map(tool => action({ glyph: tool.id, label: tool.label, reason: tool.reason, run: tool.run }))
  return <ContextMenu label="Spline" x={x} y={y} items={[
    ...prefix,
    ...(items.length ? [{ kind: 'separator' as const, heading: `${mode.label} operations` }, ...items] : []),
    ...(previews.length ? [{ kind: 'separator' as const, heading: 'Geometry preview' }, ...previews] : []),
    { kind: 'separator', heading: 'Edit mode' },
    ...SPLINE_EDIT_MODES.filter(item => item.mode !== controller.mode).map(item =>
      action({ glyph: item.mode, label: `Edit spline ${item.mode}`, run: () => controller.enter(item.mode) })),
    action({ glyph: 'exit', label: 'Exit Edit Mode', run: onExit ?? controller.exit }),
  ]} onClose={close} />
}
