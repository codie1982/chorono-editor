import type { DocumentationTopic } from '@/components/help/documentation'

/** Ephemeral 3D detail workspaces. Switching context changes only the visible
 * editing tools; the model, camera, clip draft and undo history stay shared.
 * This UI choice is deliberately absent from portable scene data. */
export const modelWorkspaces = [
  { id: 'modeling', label: 'Modeling', shortcut: '1', helpTopic: 'editor/3d/modeling' },
  { id: 'uv', label: 'UV', navigationLabel: 'UV Layout', shortcut: '2', helpTopic: 'editor/3d/uv' },
  { id: 'texture', label: 'Texture', navigationLabel: 'Texture Edit', shortcut: '3', helpTopic: 'editor/3d/texture' },
  { id: 'material', label: 'Material', shortcut: '4', helpTopic: 'editor/3d/material' },
  { id: 'animation', label: 'Animation', shortcut: '5', helpTopic: 'editor/3d/animation' },
  { id: 'simulation', label: 'Simulation', helpTopic: 'editor/3d/simulation' },
  { id: 'export', label: 'Export', helpTopic: 'editor/3d/export' },
  { id: 'render', label: 'Render', helpTopic: 'editor/3d/render' },
] as const satisfies readonly { id: string; label: string; navigationLabel?: string; shortcut?: string; helpTopic: DocumentationTopic }[]

export type ModelWorkspace = (typeof modelWorkspaces)[number]['id']

/** UV layout and texture editing are two views of the UVW Map workspace. */
export function isModelUVWWorkspace(workspace: ModelWorkspace): workspace is 'uv' | 'texture' {
  return workspace === 'uv' || workspace === 'texture'
}

/** Resolve the Command digit in the declared navigation order. */
export function modelWorkspaceForShortcut(key: string) {
  return modelWorkspaces.find(item => 'shortcut' in item && item.shortcut === key)
}
