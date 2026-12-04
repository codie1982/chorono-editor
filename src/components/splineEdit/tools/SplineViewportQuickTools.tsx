'use client'
import { useSplineTopologyActions } from '../useSplineTopologyActions'
import { SplineActionButton } from './SplineActionButton'
import { splineTopologyUi } from './splineTopologyUi'
import type { SplineToolAction } from './splineEditTools'

/** Compact mode-sensitive viewport toolbar. Commands run against the same
 * live source and tool settings as the Edit pane. The toolbar
 * sits in the reserved footer, outside the hit region for spline handles. */
export function SplineViewportQuickTools(options: Parameters<typeof useSplineTopologyActions>[0] & {
  previewTools?: readonly SplineToolAction[]
  onDraw?(): void
}) {
  const { controller, layer, getScene, disabled, previewTools = [], onDraw } = options
  const topology = useSplineTopologyActions(options)
  if (!layer?.spline) return null
  const mode = controller.mode
  const native = splineTopologyUi(layer, getScene(), controller, topology, { disabled })
  const core = mode === 'point' ? ['break', 'fuse'] : mode === 'edge' ? ['addVertex', 'split', 'trim', 'extend'] : ['simplify', 'smooth', 'subdivide']
  const actions = mode === 'point' ? [native.connect, native.weld, native.targetWeld] : mode === 'edge' ? [native.refine, native.divide, native.edgeConnect] : [native.close, native.reverse]
  return <div role="toolbar" aria-label={`Spline quick ${mode} tools`} className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
    {topology.componentTools.filter(tool => core.includes(tool.id)).map(tool =>
      <SplineActionButton key={tool.id} label={tool.label} glyph={tool.id} reason={tool.reason} hint={tool.description}
        active={tool.id === 'addVertex' || tool.id === 'trim' || tool.id === 'extend' ? !!tool.active : undefined} run={() => tool.run()} />)}
    {actions.map(action => <SplineActionButton key={action.glyph} {...action} />)}
    {previewTools.map(tool => <SplineActionButton key={tool.id} glyph={tool.id} label={tool.label} hint={tool.description}
      reason={tool.reason} active={tool.active} run={tool.run} />)}
    {onDraw && <SplineActionButton glyph="draw" label="Add line object to spline" run={onDraw} />}
    <SplineActionButton {...native.remove} />
  </div>
}
