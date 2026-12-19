import { RIG_DIAGNOSTICS, RIG_WRITE_NAMES } from '../../rig2d/tools'
import { FRACTURE_TOOLS } from '../../fracture/tools'
import { PARTICLE_TOOLS } from '../../particles/tools'
import { SPLINE_TOOLS } from '../../spline/tools'

/** Existing action IDs, grouped by workflow. Keep feature-owned tool families
 * together when a new action appears. Aliases are applied by the shared index. */
export const motion2d = {
  layers: ['query_scene_explorer', 'select_layers', 'list_layers', 'describe_layer', 'create_object', 'update_layer',
    'offset_layer_position', 'clone_layer', 'array_layer', 'clone_layers', 'mirror_layers',
    'group_layers', 'ungroup_layer', 'delete_layer', 'update_composition', 'clear_scene',
    'add_layer', 'patch_object', 'measure_2d', 'edit_viewport_helpers', 'configure_depth25d'],
  timeline: ['apply_expression_bake', 'preview_expression_bake', 'edit_timeline_item', 'list_timelines', 'describe_timeline', 'set_keyframes', 'edit_timeline_keys',
    'create_timeline', 'update_timeline', 'clone_timeline', 'delete_timeline', 'update_track',
    'remove_track', 'add_modifier', 'bake_track', 'add_keyframes', 'evaluate_at_time',
    'evaluate_frame', 'control_playback'],
  effects: ['edit_motion_blur_bake', 'edit_2d_effect_stack', 'edit_2d_masks', 'edit_2d_modifier_stack'],
  script: ['run_script', 'apply_script_plan'],
  interaction: ['list_wire_parameters', 'add_parameter_wire', 'get_runtime', 'control_runtime',
    'create_state_machine', 'add_sm_state', 'add_sm_transition', 'set_initial_state',
    'add_parameter', 'add_trigger', 'add_binding', 'set_interactive', 'edit_entity'],
  rig: [...Array.from(RIG_WRITE_NAMES), RIG_DIAGNOSTICS.name, 'add_rig_bone_2d', 'add_rig_ik_target_2d',
    'create_mesh2d_bone_chain', 'bind_mesh2d_skin', 'edit_mesh2d_skin', 'get_mesh2d_skin'],
  path: [...SPLINE_TOOLS.map(t => t.name), 'set_spline_dimension', 'resolve_spline_boolean',
    'convert_layer_to_spline', 'add_path', 'assign_motion_path', 'trim_path', 'add_spline'],
  mesh: ['set_dynamic_mesh', 'transform_mesh2d_vertices', 'edit_mesh2d_topology', 'convert_layer_to_mesh2d',
    'split_mesh2d_edge', 'apply_mesh2d_subdivision', 'create_mesh2d_from_source', 'regenerate_mesh2d',
    'set_mesh2d_grid', 'get_mesh2d_selection', 'set_mesh2d_pins', 'set_mesh2d_deformation'],
  audio: ['export_audio', 'render_audio_preview', 'get_audio_state', 'set_audio_master', 'add_audio_clip',
    'set_audio_gain', 'set_audio_fades', 'move_audio_clip', 'trim_audio_clip', 'split_audio_clip',
    'patch_audio_clip', 'normalize_audio_clip'],
  simulation: [...FRACTURE_TOOLS.map(t => t.name), 'bake_rigid_bodies', 'bake_voronoi_fracture',
    'prepare_dynamic_mesh_bake', 'prepare_physics_world_bake', 'prepare_physics_simulation_bake',
    'edit_physics_simulation', 'prepare_rigid_body_bake', 'prepare_voronoi_fracture_bake',
    'get_bake_job', 'preview_bake_job', 'cancel_bake_job', 'discard_bake_job', 'commit_bake_job',
    'get_physics_world', 'edit_physics_world', 'inspect_physics_bake', 'clear_physics_bake'],
  particles: [...PARTICLE_TOOLS.map(t => t.name), 'add_particle_emitter', 'configure_particles',
    'get_particle_node_catalog', 'edit_particle_graph', 'set_particle_appearance'],
  output: ['export_2d', 'render_preview', 'render_2d', 'export_svg', 'export_runtime', 'export_sequence'],
} as const
