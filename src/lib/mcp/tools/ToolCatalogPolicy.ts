import { INSPECT_MODEL_FACE, INSPECT_MODEL_IK, SET_MODEL_IK } from '../model3d/modelRigTools'
import { RIG_WRITE_NAMES, RIG_DIAGNOSTICS } from '../rig2d/tools'
import { FRACTURE_TOOLS } from '../fracture/tools'

/** Published discovery profiles. Standard is the focused authoring surface;
 * legacy preserves the pre-1.1 names in tools/list for existing integrations.
 * Both profiles accept every historical call through the same validation path. */
export type ToolCatalogProfile = 'standard' | 'legacy'

/** Transport-only aliases preserve the implementation's exact argument/output
 * contract. They do not rename SceneAPI methods or internal ActionRegistry IDs.
 * In particular replace_layer_fields retains shallow nested replacement. */
export const TOOL_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  create_layer: 'create_object',
  get_layer: 'describe_layer',
  get_timeline: 'describe_timeline',
  upsert_keyframes: 'set_keyframes',
  replace_layer_fields: 'patch_object',
  evaluate_timeline_values: 'evaluate_at_time',
  create_state_machine_state: 'add_sm_state',
  create_state_machine_transition: 'add_sm_transition',
  set_state_machine_initial_state: 'set_initial_state',
})

/** Earned top-level workflows, rather than every low-level variation. Advanced
 * native mutations can be schema-discovered and invoked inside batch_actions;
 * clients needing every historical tool directly select the legacy profile. */
export const STANDARD_TOOL_NAMES: readonly string[] = Object.freeze([
  ...Array.from(RIG_WRITE_NAMES), RIG_DIAGNOSTICS.name, 'add_rig_bone_2d', 'add_rig_ik_target_2d',
  ...FRACTURE_TOOLS.map(tool => tool.name),
  'list_sessions', 'get_capabilities', 'get_handoff_context', 'get_scene', 'select_layers', 'list_layers', 'get_layer',
  'list_timelines', 'get_timeline', 'list_assets', 'create_layer', 'update_layer',
  'edit_2d_effect_stack', 'edit_2d_masks', 'assign_layer_image', 'measure_2d', 'edit_viewport_helpers', 'set_dynamic_mesh', 'set_spline_dimension',
  'resolve_spline_boolean', 'transform_mesh2d_vertices', 'convert_layer_to_spline', 'edit_mesh2d_topology', 'edit_2d_modifier_stack',
  'convert_layer_to_mesh2d', 'split_mesh2d_edge', 'apply_mesh2d_subdivision',
  'create_mesh2d_from_source', 'regenerate_mesh2d', 'set_mesh2d_grid', 'get_mesh2d_selection', 'set_mesh2d_texture', 'set_mesh2d_uv_map',
  'set_mesh2d_pins', 'set_mesh2d_deformation', 'create_mesh2d_bone_chain', 'bind_mesh2d_skin', 'edit_mesh2d_skin', 'get_mesh2d_skin', 'configure_depth25d',
  'bake_rigid_bodies', 'bake_voronoi_fracture',
  'prepare_dynamic_mesh_bake', 'prepare_physics_world_bake', 'prepare_physics_simulation_bake', 'edit_physics_simulation', 'prepare_rigid_body_bake', 'prepare_voronoi_fracture_bake', 'get_bake_job',
  'preview_bake_job', 'cancel_bake_job', 'discard_bake_job', 'commit_bake_job',
  'get_physics_world', 'edit_physics_world', 'inspect_physics_bake', 'clear_physics_bake',
  'get_particle_node_catalog', 'edit_particle_graph', 'set_particle_appearance', 'inspect_particle_simulation', 'measure_particle_geometry', 'control_particle_capture', 'export_particle_capture', 'prepare_particle_bake', 'get_particle_bake', 'commit_particle_bake',
  'clone_timeline', 'delete_timeline', 'update_track', 'remove_track', 'add_modifier', 'bake_track',
  'add_path', 'assign_motion_path', 'trim_path', 'add_spline',
  'edit_timeline_item',
  'edit_motion_blur_bake',
  'preview_expression_bake',
  'apply_expression_bake',
  'export_2d',
  'upsert_keyframes', 'edit_timeline_keys', 'offset_layer_position', 'create_timeline', 'update_timeline', 'clone_layer',
  'array_layer', 'clone_layers', 'mirror_layers', 'group_layers', 'ungroup_layer', 'delete_layer', 'run_script',
  'apply_script_plan', 'prepare_spline_edit', 'apply_spline_edit', 'discard_spline_edit', 'batch_actions', 'render_preview', 'evaluate_frame',
  'get_model3d_texture','edit_model3d_texture',
  'open_image_document','get_image_document','edit_image_document','apply_image_document','discard_image_document',
  'get_model3d_character','edit_model3d_character','export_model3d_character',INSPECT_MODEL_FACE, INSPECT_MODEL_IK, SET_MODEL_IK, 'export_model3d_glb','list_model3d_render_jobs','export_model3d_layers','start_model3d_render', 'get_model3d_render_job', 'cancel_model3d_render', 'apply_model3d_render',
  'create_model3d_scene', 'get_model3d_mesh', 'get_model3d_material','edit_model3d_material', 'get_model3d_uv','edit_model3d_uv', 'edit_model3d_object', 'get_model3d_animation', 'edit_model3d_animation',
  'get_model3d_native_rig', 'edit_model3d_native_rig', 'get_model3d_wires', 'edit_model3d_wire',
  'list_wire_parameters', 'add_parameter_wire', 'get_runtime', 'control_playback', 'control_runtime', 'validate_scene',
  'get_project_asset_usage', 'edit_project_3d_scene', 'get_project_dependencies', 'edit_project_assets', 'query_scene_explorer', 'reimport_asset', 'edit_project_2d_scene', 'list_project_documents', 'select_project_document',
  'save_project', 'load_project', 'list_projects', 'import_asset', 'export_runtime',
  'export_svg', 'export_sequence', 'render_2d', 'export_audio', 'render_audio_preview',
  'set_audio_master','add_audio_clip','move_audio_clip','trim_audio_clip','split_audio_clip',
  'set_audio_gain','set_audio_fades','patch_audio_clip','normalize_audio_clip',
  'create_state_machine','create_state_machine_state','create_state_machine_transition','set_state_machine_initial_state',
  'add_parameter','add_trigger','add_binding','set_interactive','edit_entity',
  'get_audio_state', 'undo', 'redo', 'update_composition', 'update_model3d', 'extrude_model3d_face', 'edit_model3d_poly', 'transfer_model3d_mesh', 'edit_model3d_modifier_stack', 'duplicate_model3d_objects', 'array_model3d_objects',
])

/** Resolve only explicit own aliases. Unknown names remain unchanged so the
 * authoritative callable catalog can reject them (including prototype names). */
export function implementationToolName(name: string): string {
  return Object.prototype.hasOwnProperty.call(TOOL_ALIASES, name) ? TOOL_ALIASES[name] : name
}

/** Return the preferred transport name without changing legacy call semantics. */
export function canonicalToolName(implementationName: string): string {
  return Object.keys(TOOL_ALIASES).find(name => TOOL_ALIASES[name] === implementationName) ?? implementationName
}

/** Strict startup configuration: a misspelled profile must not silently change
 * which tools an integration discovers. Missing/empty value selects standard. */
export function parseToolCatalogProfile(value?: string): ToolCatalogProfile {
  if (!value) return 'standard'
  if (value === 'standard' || value === 'legacy') return value
  throw new Error('CHORONO_MCP_TOOL_PROFILE must be standard or legacy')
}
