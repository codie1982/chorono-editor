/** Closed GA4 vocabulary. Each command is assigned by its owning factory. */
export const analyticsCommands = [
  'add_layer', 'delete_layer', 'update_layer', 'move_layer', 'duplicate_layer',
  'rotate_layer', 'scale_layer', 'resize_layer', 'move_anchor', 'edit_geometry',
  'split_layer', 'trim_layer', 'toggle_layer', 'group_layers', 'ungroup_layers',
  'clone_layers', 'array_layers', 'add_keyframe', 'delete_keyframe', 'move_keyframe',
  'paste_keyframe', 'edit_keyframe', 'set_keyframe', 'change_easing',
  'edit_model', 'edit_texture', 'edit_game', 'create_state_machine', 'add_parameter_wire', 'create_timeline', 'apply_edit', 'undo', 'redo',
] as const
export type AnalyticsCommand = typeof analyticsCommands[number]

export const analyticsWorkspaces = [
  'home', '2d', '3d', 'texture', 'game', 'video',
  '3d_modeling', '3d_uv', '3d_material', '3d_rig', '3d_animation', '3d_simulation', '3d_render', '3d_export',
] as const
export type AnalyticsWorkspace = typeof analyticsWorkspaces[number]

export const interactionSources = ['user', 'mcp'] as const
export type InteractionSource = typeof interactionSources[number]
export const selectionKinds = ['layer', 'model_object', 'game_actor'] as const
export type SelectionKind = typeof selectionKinds[number]

export const analyticsMilestones = [
  'timeline_created', 'state_machine_created', 'parameter_wire_created',
  'model_scene_created', 'model_render_submitted', 'model_render_submit_failed',
  'game_created', 'game_level_created', 'mcp_connected', 'mcp_connection_failed',
] as const
export type AnalyticsMilestone = typeof analyticsMilestones[number]

const commandMilestones: Readonly<Partial<Record<AnalyticsCommand, AnalyticsMilestone>>> = Object.freeze({
  create_timeline: 'timeline_created',
  create_state_machine: 'state_machine_created',
  add_parameter_wire: 'parameter_wire_created',
})

/** Find the feature event for a creation command in a successful transaction. */
export function commandMilestone(command?: AnalyticsCommand): AnalyticsMilestone | undefined {
  return command && Object.hasOwn(commandMilestones, command) ? commandMilestones[command] : undefined
}

export const projectFailureReasons = ['open_error', 'disk_conflict', 'project_busy', 'write_error'] as const
export type ProjectFailureReason = typeof projectFailureReasons[number]

/** Roll native sub-workspaces up to 3D while keeping their reporting detail.
 * Callers validate workspace against the closed catalog before using the fields. */
export function analyticsLocation(workspace: AnalyticsWorkspace) {
  return { workspace, editor_mode: workspace.startsWith('3d_') ? '3d' : workspace }
}
