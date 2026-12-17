'use client'

import type { ChronoScene, Layer } from '@/lib/types'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { MeshComponentMode, MeshComponentSelection } from '@/lib/geometry/mesh2d/selection/MeshComponentSelection'
import { EditIconButton } from '@/components/editorGeometry/EditIconButton'
import { GeometryEditGlyph } from '@/components/editorGeometry/GeometryEditGlyph'
import { meshTopologyActions } from './topologyActions'
import type { MeshEditTools } from './meshEditSelection'

type QuickToolsProps = {
  layer: Layer
  mode: MeshComponentMode
  ids: readonly string[]
  getScene(): ChronoScene
  dispatch(cmd: EditorCommand): void
  warning(message: string): void
  modifierId: string | null
  model: MeshComponentSelection | null
  settings: MeshEditTools
  onChange?: (patch: Partial<MeshEditTools>) => void
}

/** Viewport actions for the current component mode. Parameters live in Edit
 * and use the same settings and native commands here. No geometry is changed
 * merely by displaying or arming a control. */
export function MeshViewportQuickTools({ layer, mode, ids, getScene, dispatch, warning, modifierId, model, settings, onChange }: QuickToolsProps) {
  const actions = meshTopologyActions(layer, {
    mode, ids, edgeIds: mode === 'border' ? model?.selectedEdges(mode, ids) : undefined,
    selectedVertexIsBoundary: mode === 'point' && ids.length === 1 ? model?.isBoundaryVertex(ids[0]) : undefined,
    modifierId, topologyHash: layer.mesh2d?.geometry.topology.topologyHash,
  }, getScene, dispatch, warning, settings.splitPercent / 100, {
    values: settings, deferPreview: true,
    armAddVertex: onChange ? () => onChange({ addVertex: !settings.addVertex, targetWeld: false }) : undefined,
    armTargetWeld: onChange ? () => onChange({ targetWeld: !settings.targetWeld, addVertex: false }) : undefined,
  })
  if (mode === 'object') return null
  const className = 'min-h-6 min-w-6'
  return <div role="group" aria-label="Mesh viewport tools" className="flex min-w-0 flex-wrap items-center gap-1">
    {onChange && <EditIconButton className={className} label="Soft Selection" aria-pressed={settings.soft.enabled}
      icon={<GeometryEditGlyph name="soft" />} onClick={() => onChange({ soft: { ...settings.soft, enabled: !settings.soft.enabled } })} />}
    {mode === 'edge' && onChange && (['ring', 'loop'] as const).map(path => <EditIconButton className={className} key={path}
      label={path === 'ring' ? 'Edge Ring' : 'Edge Loop'} hint="Shift-click a second edge"
      icon={<GeometryEditGlyph name={path} />} aria-pressed={settings.pathMode === path}
      onClick={() => onChange({ pathMode: settings.pathMode === path ? 'auto' : path })} />)}
    {actions.map(action => <EditIconButton className={className} key={action.tool} label={action.label} hint={action.disabledReason}
      disabled={action.disabled} onClick={action.onSelect} icon={<GeometryEditGlyph name={action.tool} />}
      aria-pressed={action.tool === 'targetWeld' ? settings.targetWeld : action.tool === 'addVertex' ? settings.addVertex : undefined} />)}
  </div>
}
