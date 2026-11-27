import type { DockNode } from '@/components/dock/types'
import { dropPanelToRoot, findLeafOfPanel } from '@/components/dock/layoutOps'
import type { ModelWorkspace } from './modelWorkspaces'

export const MODEL_PANEL_STORAGE_KEY = 'chorono.model3d.panels.v2'
export const REQUIRED_MODEL_PANELS = ['explorer', 'viewport'] as const
export const REQUIRED_MATERIAL_PANELS = [...REQUIRED_MODEL_PANELS, 'material-graph'] as const
const shelves: Partial<Record<ModelWorkspace, string>> = { material: 'materials', rig: 'skeleton' }
const secondary: Partial<Record<ModelWorkspace, string>> = { uv: 'atlas', texture: 'texture-image' }

/** List openable panels in compact navigation order for the active workspace. */
export function modelPanelOrder(workspace: ModelWorkspace): string[] {
  if (workspace === 'render') return ['explorer', 'viewport', 'properties']
  const dock = ['viewport']
  if (workspace === 'material') dock.push('material-graph')
  const task = secondary[workspace] ?? shelves[workspace]
  if (task) dock.push(task)
  dock.push('explorer', 'properties')
  if (workspace === 'animation') dock.push('timeline')
  return dock
}

/** Initial 3D arrangement: one object tree at left, viewport in the middle,
 * and object properties at right. This is view state, not scene data. */
export function createModelPanelLayout(workspace: ModelWorkspace = 'modeling'): DockNode {
  const shelf = shelves[workspace], companion = secondary[workspace]
  const viewport: DockNode = { kind: 'leaf', id: 'model-viewport', panels: ['viewport'], activeIndex: 0 }
  const stage: DockNode = companion ? { kind: 'split', id: 'model-preview-pair', direction: 'h', ratio: .52, children: [
    viewport, { kind: 'leaf', id: 'model-companion', panels: [companion], activeIndex: 0 },
  ] } : viewport
  const main: DockNode = { kind: 'split', id: 'model-root', direction: 'h', ratio: .19, children: [
    { kind: 'leaf', id: 'model-explorer', panels: shelf ? [shelf, 'explorer'] : ['explorer'], activeIndex: 0 },
    { kind: 'split', id: 'model-center', direction: 'h', ratio: .72, children: [
      stage,
      { kind: 'leaf', id: 'model-properties', panels: ['properties'], activeIndex: 0 },
    ] },
  ] }
  const bottom = workspace === 'animation' ? 'timeline' : workspace === 'material' ? 'material-graph' : undefined
  return bottom
    ? { kind: 'split', id: `model-${workspace}-root`, direction: 'v', ratio: .6, children: [
      main, { kind: 'leaf', id: `model-${bottom}`, panels: [bottom], activeIndex: 0 },
    ] }
    : main
}

/** Attach the new Material Graph to saved Material docks while keeping their top pane arrangement. */
export function migrateMaterialDock(layout: DockNode): DockNode {
  return findLeafOfPanel(layout, 'material-graph') ? layout : dropPanelToRoot(layout, 'material-graph', 'bottom')
}
