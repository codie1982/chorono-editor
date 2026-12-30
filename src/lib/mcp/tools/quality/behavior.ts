import { INSPECT_MODEL_FACE, INSPECT_MODEL_IK, SET_MODEL_IK } from '../../model3d/modelRigTools'
import { RIG_WRITE_NAMES, RIG_DIAGNOSTICS } from '../../rig2d/tools'
import type { ToolDefinition } from '../../protocol'
import { APPLY_FRACTURE, DISCARD_FRACTURE, INSPECT_FRACTURE, PREPARE_APPLIED_FRACTURE_BAKE, PREPARE_FRACTURE } from '../../fracture/tools'

const READERS = new Set(['get_model3d_character','list_model3d_render_jobs','preview_expression_bake', 'query_scene_explorer', 'get_project_dependencies', 'get_image_document', 'get_project_asset_usage', 'list_project_documents', INSPECT_FRACTURE, DISCARD_FRACTURE, 'measure_2d', 'get_mesh2d_skin', 'get_mesh2d_selection', 'get_physics_world', 'get_particle_node_catalog', 'inspect_particle_simulation', 'measure_particle_geometry', RIG_DIAGNOSTICS.name, INSPECT_MODEL_FACE, INSPECT_MODEL_IK, 'list_layers', 'list_assets', 'describe_layer', 'describe_timeline', 'get_scene_json',
  'evaluate_at_time', 'list_timelines', 'list_sessions', 'get_capabilities', 'get_scene', 'render_preview',
  'discard_spline_edit', 'evaluate_frame', 'list_wire_parameters', 'get_runtime', 'get_audio_state', 'validate_scene', 'get_bake_job', 'preview_bake_job',
  'inspect_physics_bake', 'get_model3d_animation', 'get_model3d_mesh','get_model3d_material','get_model3d_uv','get_model3d_texture', 'get_model3d_native_rig', 'get_model3d_wires'])
const APPEND_ONLY = new Set(['add_layer', 'create_object', 'create_timeline', 'clone_timeline', 'add_particle_emitter',
  'create_state_machine', 'add_sm_state', 'add_sm_transition', 'add_parameter', 'add_trigger', 'add_binding',
  'add_parameter_wire', 'clone_layer', 'clone_layers', 'array_layer', 'mirror_layers', 'add_path', 'add_spline', 'add_audio_clip', 'add_modifier', 'import_asset', 'create_model3d_scene', 'add_rig_bone_2d', 'add_rig_ik_target_2d'])
const NEW_FILES = new Set(['export_model3d_character','export_model3d_glb','export_model3d_layers','get_model3d_render_job', 'render_audio_preview', 'export_audio', 'export_runtime', 'export_svg', 'export_2d', 'export_sequence', 'render_2d', 'start_model3d_render'])
const REMOTE_ASSETS = new Set(['get_model3d_character','edit_model3d_character','export_model3d_character','get_model3d_texture','edit_model3d_texture','export_model3d_glb','get_model3d_material','edit_model3d_material','get_image_document','edit_image_document','apply_image_document',PREPARE_FRACTURE, 'prepare_dynamic_mesh_bake', 'inspect_particle_simulation', 'measure_particle_geometry', 'prepare_particle_bake', INSPECT_MODEL_FACE, INSPECT_MODEL_IK, SET_MODEL_IK, 'render_preview', 'export_2d', 'export_sequence', 'render_2d', 'render_audio_preview', 'export_audio', 'normalize_audio_clip', 'prepare_spline_edit', 'start_model3d_render'])
const RUNTIME_JOB_CONTROLS = new Set([PREPARE_FRACTURE, PREPARE_APPLIED_FRACTURE_BAKE, 'control_particle_capture', 'prepare_particle_bake', 'get_particle_bake', 'export_particle_capture', 'prepare_dynamic_mesh_bake', 'prepare_physics_world_bake', 'prepare_physics_simulation_bake', 'prepare_rigid_body_bake', 'prepare_voronoi_fracture_bake', 'cancel_bake_job', 'discard_bake_job'])

/** Conservative behavioral hints for the actual implementation, not the public
 * spelling. Unknown mutators/scripts/batches do not claim idempotency or safety.
 * A reversible source edit can still overwrite/remove data: undo support is not
 * a reason to mark destructiveHint=false. Reads may evaluate cached state.
 *
 * Artifacts are real local-file writes, even when source remains unchanged.
 * list_projects may initialize its configured directory, an idempotent write.
 * Rendering/audio may load already-authored remote assets; portable conversion
 * reads blob: media only and preserves remote references without downloading.
 */
export function toolBehavior(implementationName: string, original?: ToolDefinition['annotations']): NonNullable<ToolDefinition['annotations']> {
  const readOnly = READERS.has(implementationName)
  const localNonDestructive = NEW_FILES.has(implementationName) || APPEND_ONLY.has(implementationName)
    || RUNTIME_JOB_CONTROLS.has(implementationName) || implementationName === 'list_projects' || implementationName === 'prepare_spline_edit'
  const transport = implementationName === 'select_project_document' || implementationName === 'select_layers' || implementationName === 'control_playback' || implementationName === 'control_runtime' || implementationName === 'cancel_model3d_render'
  return {
    ...original,
    readOnlyHint: readOnly,
    destructiveHint: !readOnly && !localNonDestructive && !transport,
    idempotentHint: readOnly || implementationName === 'list_projects',
    openWorldHint: REMOTE_ASSETS.has(implementationName) || (!readOnly && !localNonDestructive && !transport
      && !RIG_WRITE_NAMES.has(implementationName) && ![APPLY_FRACTURE, 'apply_model3d_render', 'edit_project_3d_scene', 'edit_project_assets', 'reimport_asset', 'edit_project_2d_scene', 'save_project', 'load_project', 'run_script', 'batch_actions', 'apply_script_plan', 'prepare_spline_edit', 'apply_spline_edit', 'discard_spline_edit', 'undo', 'redo',
        'edit_2d_effect_stack', 'edit_2d_masks', 'edit_viewport_helpers', 'set_spline_dimension', 'assign_layer_image',
        'resolve_spline_boolean', 'transform_mesh2d_vertices', 'convert_layer_to_spline', 'edit_mesh2d_topology', 'set_mesh2d_grid', 'set_mesh2d_uv_map', 'set_dynamic_mesh', 'edit_physics_world', 'edit_2d_modifier_stack', 'clear_scene', 'update_composition', 'update_layer', 'delete_layer', 'patch_object', 'update_model3d', 'update_timeline',
        'edit_timeline_item', 'edit_motion_blur_bake', 'apply_expression_bake', 'delete_timeline', 'add_keyframes', 'set_keyframes', 'edit_timeline_keys', 'edit_model3d_character','edit_model3d_animation', 'edit_model3d_object','edit_model3d_material','edit_model3d_uv','edit_model3d_texture', 'edit_model3d_native_rig', 'edit_model3d_wire', 'offset_layer_position', 'update_track', 'remove_track', 'add_modifier',
        'bake_track', 'configure_particles', 'edit_particle_graph', 'set_particle_appearance', 'commit_particle_bake', 'set_initial_state', 'set_interactive', 'edit_entity',
        'bake_rigid_bodies', 'bake_voronoi_fracture', 'commit_bake_job', 'clear_physics_bake',
        'configure_depth25d', 'create_mesh2d_bone_chain', 'bind_mesh2d_skin', 'edit_mesh2d_skin', 'group_layers', 'ungroup_layer', 'assign_motion_path', 'trim_path', 'set_audio_master', 'set_audio_gain',
        'set_audio_fades', 'move_audio_clip', 'trim_audio_clip', 'split_audio_clip', 'patch_audio_clip'].includes(implementationName)),
  }
}
