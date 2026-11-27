import type { DockNode } from '@/components/dock/types'
import type { ModelWorkspace } from './modelWorkspaces'

export const MODEL_PANEL_STORAGE_KEY = 'chorono.model3d.panels.v2'
export const REQUIRED_MODEL_PANELS = ['explorer', 'viewport'] as const

/** List openable panels in compact navigation order for the active workspace. */
export function modelPanelOrder(workspace: ModelWorkspace): string[] {
  if (workspace === 'sculpt') return ['viewport', 'brushes', 'explorer', 'properties']
  if (workspace === 'modeling') return ['viewport', 'explorer', 'properties']
  if (workspace === 'animation') return ['explorer', 'viewport', 'properties', 'timeline']
  return ['explorer', 'viewport', 'properties']
}

/** Initial 3D arrangement: one object tree at left, viewport in the middle,
 * and object properties at right. This is view state, not scene data. */
export function createModelPanelLayout(workspace: ModelWorkspace = 'modeling'): DockNode {
  const main: DockNode = { kind: 'split', id: 'model-root', direction: 'h', ratio: .19, children: [
    { kind: 'leaf', id: 'model-explorer', panels: workspace === 'sculpt' ? ['brushes', 'explorer'] : ['explorer'], activeIndex: 0 },
    { kind: 'split', id: 'model-center', direction: 'h', ratio: .72, children: [
      { kind: 'leaf', id: 'model-viewport', panels: ['viewport'], activeIndex: 0 },
      { kind: 'leaf', id: 'model-properties', panels: ['properties'], activeIndex: 0 },
    ] },
  ] }
  return workspace === 'animation'
    ? { kind: 'split', id: 'model-animation-root', direction: 'v', ratio: .4, children: [
      main, { kind: 'leaf', id: 'model-timeline', panels: ['timeline'], activeIndex: 0 },
    ] }
    : main
}
