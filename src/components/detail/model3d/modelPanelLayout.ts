import type { DockNode, DockSplit } from '@/components/dock/types'
import { dropPanel, findLeafOfPanel, removePanel, setSplitRatio } from '@/components/dock/layoutOps'
import type { ModelWorkspace } from './modelWorkspaces'
import type { ModelSimulationTask } from './simulation/ModelSimulationTasks'

export const MODELING_OBJECT_TOOL_PANEL = 'modeling-object-tool'
export const MODELING_TOOLBOX_PANEL = 'modeling-toolbox'
export const MODEL_WIRE_PANEL = 'wire-parameters'
export const MODEL_LOOK_AT_PANEL = 'look-at'
export const MODELING_SNAP_PANEL = 'modeling-snap'
export const MODELING_TOOLBOX_EDGES = ['left', 'right', 'bottom'] as const
export type ModelingToolboxEdge = typeof MODELING_TOOLBOX_EDGES[number]

export const MODEL_PANEL_STORAGE_KEY = 'chorono.model3d.panels.v2'
export const REQUIRED_MODEL_PANELS = ['explorer', 'viewport'] as const
export const REQUIRED_MATERIAL_PANELS = [...REQUIRED_MODEL_PANELS, 'material-graph'] as const
/** Keep the rig shelf in the existing persisted rig layout profile. */
export type ModelDockLayout = ModelWorkspace
const shelves: Partial<Record<ModelDockLayout, string>> = { material: 'materials', rig: 'skeleton' }
const secondary: Partial<Record<ModelDockLayout, string>> = { uv: 'atlas' }
export const MATERIAL_PREVIEW_RATIO = .4
export const MODEL_ANIMATION_LAYOUTS = {
  timeline: 'Timeline',
  dope: 'Dope Sheet',
  curve: 'Curve Editor',
  combined: 'Timeline + Curves',
} as const
export type ModelAnimationLayout = keyof typeof MODEL_ANIMATION_LAYOUTS

/** Fall back to the viewport-over-Timeline arrangement for older profiles. */
export function readModelAnimationLayout(value: string | null): ModelAnimationLayout {
  return value && Object.hasOwn(MODEL_ANIMATION_LAYOUTS, value) ? value as ModelAnimationLayout : 'timeline'
}

/** Links and Wires share the active model draft. Menu calls from other
 * workspaces use Modeling, which owns the general-purpose driver controls. */
export function modelDriverWorkspace(workspace: ModelDockLayout) {
  return workspace === 'animation' || workspace === 'rig' ? workspace : 'modeling'
}

/** List openable panels in compact navigation order for the active workspace. */
export function modelPanelOrder(workspace: ModelDockLayout, animationLayout: ModelAnimationLayout = 'timeline',
  simulationTask: ModelSimulationTask = 'particles'): string[] {
  if (workspace === 'render') return ['explorer', 'viewport', 'properties']
  if (workspace === 'simulation') return simulationTask === 'particles'
    ? ['viewport', 'simulation-graph', 'simulation-bake', 'explorer', 'properties']
    : ['viewport', 'explorer', 'properties', 'simulation-bake']
  const dock = ['viewport']
  if (workspace === 'material') dock.push('material-graph')
  const task = secondary[workspace] ?? shelves[workspace]
  if (task) dock.push(task)
  dock.push('explorer', 'properties')
  if (workspace === 'uv') dock.push('texture-image')
  if (workspace === 'animation') {
    dock.push('timeline')
    if (animationLayout === 'combined') dock.push('curve-editor')
  }
  if (workspace === modelDriverWorkspace(workspace)) dock.push(MODEL_LOOK_AT_PANEL, MODEL_WIRE_PANEL)
  if (workspace === 'modeling') dock.push(MODELING_TOOLBOX_PANEL, MODELING_OBJECT_TOOL_PANEL, MODELING_SNAP_PANEL)
  return dock
}

/** Initial 3D arrangement: one object tree at left, viewport in the middle,
 * and object properties at right. This is view state, not scene data. */
export function createModelPanelLayout(workspace: ModelDockLayout = 'modeling', animationLayout: ModelAnimationLayout = 'timeline',
  simulationTask: ModelSimulationTask = 'particles'): DockNode {
  const material = workspace === 'material'
  const shelf = shelves[workspace], companion = secondary[workspace]
  const viewport: DockNode = { kind: 'leaf', id: 'model-viewport', panels: ['viewport'], activeIndex: 0 }
  if (workspace === 'simulation') return createSimulationLayout(viewport, simulationTask)
  const curveAtRight = workspace === 'animation' && (animationLayout === 'curve' || animationLayout === 'combined')
  const curvePanel = animationLayout === 'curve' ? 'timeline' : 'curve-editor'
  const stage: DockNode = curveAtRight ? { kind: 'split', id: 'model-animation-views', direction: 'h', ratio: .52, children: [
    viewport, { kind: 'leaf', id: 'model-curve-editor', panels: [curvePanel], activeIndex: 0 },
  ] } : material ? createMaterialPair() : companion ? { kind: 'split', id: 'model-preview-pair', direction: 'h', ratio: .52, children: [
    viewport, { kind: 'leaf', id: 'model-companion', panels: [companion], activeIndex: 0 },
  ] } : viewport
  const main: DockNode = { kind: 'split', id: 'model-root', direction: 'h', ratio: material ? .15 : .19, children: [
    { kind: 'leaf', id: 'model-explorer', panels: shelf ? [shelf, 'explorer'] : ['explorer'], activeIndex: 0 },
    { kind: 'split', id: 'model-center', direction: 'h', ratio: material ? .805 : .72, children: [
      stage,
      { kind: 'leaf', id: 'model-properties', panels: ['properties'], activeIndex: 0 },
    ] },
  ] }
  return workspace === 'animation' && animationLayout !== 'curve'
    ? { kind: 'split', id: 'model-animation-root', direction: 'v', ratio: .6, children: [
      main, { kind: 'leaf', id: 'model-timeline', panels: ['timeline'], activeIndex: 0 },
    ] }
    : main
}

/** Give particle authoring a graph dock below the viewport. Jobs & Bake remains available on every task. */
function createSimulationLayout(viewport: DockNode, task: ModelSimulationTask): DockNode {
  const particles = task === 'particles'
  return { kind: 'split', id: 'simulation-root', direction: 'h', ratio: .18, children: [
    { kind: 'leaf', id: 'model-explorer', panels: ['explorer'], activeIndex: 0 },
    { kind: 'split', id: 'simulation-center', direction: 'h', ratio: .72, children: [
      particles ? { kind: 'split', id: 'simulation-stage', direction: 'v', ratio: .54, children: [
        viewport, { kind: 'leaf', id: 'simulation-graph', panels: ['simulation-graph', 'simulation-bake'], activeIndex: 0 },
      ] } : viewport,
      { kind: 'leaf', id: 'model-properties', panels: particles ? ['properties'] : ['properties', 'simulation-bake'], activeIndex: 0 },
    ] },
  ] }
}

/** Collapse the retired Systems shelf in a saved particle dock while keeping adjacent panels and divider ratios. */
export function migrateSimulationDock(layout: DockNode): DockNode {
  return removePanel(layout, 'simulation-systems')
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
