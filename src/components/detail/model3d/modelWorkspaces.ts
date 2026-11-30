import type { DocumentationTopic } from '@/components/help/documentation'

/** Ephemeral 3D detail workspaces. Switching context changes only the visible
 * editing tools; the model, camera, clip draft and undo history stay shared.
 * This UI choice is deliberately absent from portable scene data. */
export const modelWorkspaces = [
  { id: 'modeling', label: 'Modeling', helpTopic: 'editor/3d/modeling' },
  { id: 'uv', label: 'UV', helpTopic: 'editor/3d/uv' },
  { id: 'texture', label: 'Texture', helpTopic: 'editor/3d/texture' },
  { id: 'material', label: 'Material', helpTopic: 'editor/3d/material' },
  { id: 'animation', label: 'Animation', helpTopic: 'editor/3d/animation' },
  { id: 'simulation', label: 'Simulation', helpTopic: 'editor/layers/particles' },
  { id: 'export', label: 'Export', helpTopic: 'editor/3d/export' },
  { id: 'render', label: 'Render', helpTopic: 'editor/3d/render' },
] as const satisfies readonly { id: string; label: string; helpTopic: DocumentationTopic }[]

export type ModelWorkspace = (typeof modelWorkspaces)[number]['id']
