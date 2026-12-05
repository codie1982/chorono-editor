import type { DockNode, DockSplit } from '@/components/dock/types'
import { dropPanel, findLeafOfPanel, setSplitRatio } from '@/components/dock/layoutOps'
import type { ModelWorkspace } from './modelWorkspaces'

export const MODELING_OBJECT_TOOL_PANEL = 'modeling-object-tool'
export const MODELING_TOOLBOX_PANEL = 'modeling-toolbox'
export const MODELING_SNAP_PANEL = 'modeling-snap'
export const MODELING_TOOLBOX_EDGES = ['left', 'right', 'bottom'] as const
export type ModelingToolboxEdge = typeof MODELING_TOOLBOX_EDGES[number]

export const MODEL_PANEL_STORAGE_KEY = 'chorono.model3d.panels.v2'
export const REQUIRED_MODEL_PANELS = ['explorer', 'viewport'] as const
export const REQUIRED_MATERIAL_PANELS = [...REQUIRED_MODEL_PANELS, 'material-graph'] as const
/** Skeleton and Pose share the former rig dock arrangement inside Animation. */
export type ModelDockLayout = ModelWorkspace | 'animation-rig'
const shelves: Partial<Record<ModelDockLayout, string>> = { material: 'materials', 'animation-rig': 'skeleton' }
const secondary: Partial<Record<ModelDockLayout, string>> = { uv: 'atlas', texture: 'texture-image' }
export const MATERIAL_PREVIEW_RATIO = .4

/** Reuse the legacy rig layout profile so existing dock sizes and tabs survive. */
export function modelDockProfile(layout: ModelDockLayout): string {
  return layout === 'animation-rig' ? 'rig' : layout
}

/** List openable panels in compact navigation order for the active workspace. */
export function modelPanelOrder(workspace: ModelDockLayout): string[] {
  if (workspace === 'render') return ['explorer', 'viewport', 'properties']
  if (workspace === 'simulation') return ['viewport', 'simulation-systems', 'simulation-graph', 'explorer', 'properties']
  const dock = ['viewport']
  if (workspace === 'material') dock.push('material-graph')
  const task = secondary[workspace] ?? shelves[workspace]
  if (task) dock.push(task)
  dock.push('explorer', 'properties')
  if (workspace === 'animation') dock.push('timeline')
  if (workspace === 'modeling') dock.push(MODELING_TOOLBOX_PANEL, MODELING_OBJECT_TOOL_PANEL, MODELING_SNAP_PANEL)
  return dock
}

/** Initial 3D arrangement: one object tree at left, viewport in the middle,
 * and object properties at right. This is view state, not scene data. */
export function createModelPanelLayout(workspace: ModelDockLayout = 'modeling'): DockNode {
  const material = workspace === 'material'
  const shelf = shelves[workspace], companion = secondary[workspace]
  const viewport: DockNode = { kind: 'leaf', id: 'model-viewport', panels: ['viewport'], activeIndex: 0 }
  if (workspace === 'simulation') return createSimulationLayout(viewport)
  const stage: DockNode = material ? createMaterialPair() : companion ? { kind: 'split', id: 'model-preview-pair', direction: 'h', ratio: .52, children: [
    viewport, { kind: 'leaf', id: 'model-companion', panels: [companion], activeIndex: 0 },
  ] } : viewport
  const main: DockNode = { kind: 'split', id: 'model-root', direction: 'h', ratio: material ? .15 : .19, children: [
    { kind: 'leaf', id: 'model-explorer', panels: shelf ? [shelf, 'explorer'] : ['explorer'], activeIndex: 0 },
    { kind: 'split', id: 'model-center', direction: 'h', ratio: material ? .805 : .72, children: [
      stage,
      { kind: 'leaf', id: 'model-properties', panels: ['properties'], activeIndex: 0 },
    ] },
  ] }
  return workspace === 'animation'
    ? { kind: 'split', id: 'model-animation-root', direction: 'v', ratio: .6, children: [
      main, { kind: 'leaf', id: 'model-timeline', panels: ['timeline'], activeIndex: 0 },
    ] }
    : main
}

/** Keep the native viewport wide and put the contextual graph below it.
 * Systems are separate from scene objects, with the Inspector always at right. */
function createSimulationLayout(viewport: DockNode): DockNode {
  const leaf = (id: string, panel: string): DockNode => ({ kind: 'leaf', id, panels: [panel], activeIndex: 0 })
  return { kind: 'split', id: 'simulation-root', direction: 'h', ratio: .18, children: [
    { kind: 'split', id: 'simulation-shelves', direction: 'v', ratio: .44, children: [
      leaf('model-explorer', 'explorer'), leaf('model-systems', 'simulation-systems'),
    ] },
    { kind: 'split', id: 'simulation-center', direction: 'h', ratio: .72, children: [
      { kind: 'split', id: 'simulation-stage', direction: 'v', ratio: .61, children: [
        viewport, leaf('simulation-graph', 'simulation-graph'),
      ] },
      leaf('model-properties', 'properties'),
    ] },
  ] }
}

/** Build the two Material work surfaces. Compact mode can borrow a saved divider ID and ratio. */
export function createMaterialPair(ratio = MATERIAL_PREVIEW_RATIO, id = 'model-material-pair'): DockSplit {
  return { kind: 'split', id, direction: 'h', ratio, children: [
    { kind: 'leaf', id: 'model-viewport', panels: ['viewport'], activeIndex: 0 },
    { kind: 'leaf', id: 'model-material-graph', panels: ['material-graph'], activeIndex: 0 },
  ] }
}

/** Find the horizontal divider with the viewport immediately before the editor. */
export function findMaterialPair(layout: DockNode): DockSplit | undefined {
  if (layout.kind !== 'split') return undefined
  const [left, right] = layout.children
  if (layout.direction === 'h' && left.kind === 'leaf' && left.panels.includes('viewport')
    && right.kind === 'leaf' && right.panels.includes('material-graph')) return layout
  return findMaterialPair(left) ?? findMaterialPair(right)
}

/** Move a previously stacked or missing Material Graph next to the viewport.
 * Existing sidebars and an already horizontal pair keep their sizes. */
export function migrateMaterialDock(layout: DockNode): DockNode {
  if (findMaterialPair(layout)) return layout
  const viewport = findLeafOfPanel(layout, 'viewport')
  if (!viewport) return layout
  const updated = dropPanel(layout, 'material-graph', viewport.id, 'right')
  const pair = findMaterialPair(updated)
  return pair ? setSplitRatio(updated, pair.id, MATERIAL_PREVIEW_RATIO) : updated
}
