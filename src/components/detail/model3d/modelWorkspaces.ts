import type { DocumentationTopic } from '@/components/help/documentation'

/** Ephemeral 3D detail workspaces. Switching context changes only the visible
 * editing tools; the model, camera, clip draft and undo history stay shared.
 * This UI choice is deliberately absent from portable scene data. */
export const modelWorkspaces = [
  { id: 'modeling', label: 'Modeling', shortcut: '1', helpTopic: 'editor/3d/modeling' },
  { id: 'uv', label: 'UVW Map', shortcut: '2', helpTopic: 'editor/3d/uv' },
  { id: 'material', label: 'Material', shortcut: '4', helpTopic: 'editor/3d/material' },
  { id: 'rig', label: 'IK / Rig', helpTopic: 'editor/3d/animation' },
  { id: 'animation', label: 'Animation', shortcut: '5', helpTopic: 'editor/3d/animation' },
  { id: 'simulation', label: 'Simulation', helpTopic: 'editor/3d/simulation' },
  { id: 'render', label: 'Render', helpTopic: 'editor/3d/render' },
  { id: 'export', label: 'Export', helpTopic: 'editor/3d/export' },
] as const satisfies readonly { id: string; label: string; shortcut?: string; helpTopic: DocumentationTopic }[]

export type ModelWorkspace = (typeof modelWorkspaces)[number]['id']

/** Resolve the Command digit in the declared navigation order. */
export function modelWorkspaceForShortcut(key: string) {
  if (key === '3') return { id: 'uv', shortcut: '3' } as const
  return modelWorkspaces.find(item => 'shortcut' in item && item.shortcut === key)
}
