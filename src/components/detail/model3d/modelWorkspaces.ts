/** Ephemeral 3D detail workspaces. Switching context changes only the visible
 * editing tools; the model, camera, clip draft and undo history stay shared.
 * This UI choice is deliberately absent from portable scene data. */
export const modelWorkspaces = [
  { id: 'modeling', label: 'Modeling' },
  { id: 'uv', label: 'UV' },
  { id: 'texture', label: 'Texture' },
  { id: 'material', label: 'Material' },
  { id: 'rig', label: 'Rig Setup' },
  { id: 'animation', label: 'Animation' },
  { id: 'simulation', label: 'Simulation' },
  { id: 'export', label: 'Export' },
  { id: 'render', label: 'Render' },
] as const

export type ModelWorkspace = (typeof modelWorkspaces)[number]['id']
