import { INSPECT_MODEL_FACE, INSPECT_MODEL_IK, SET_MODEL_IK } from '../../model3d/modelRigTools'

/** Native model operations for the existing boxed and project sources. */
export const model3d = {
  scene: ['export_model3d_glb','create_model3d_scene', 'update_model3d'],
  modeling: ['get_model3d_mesh', 'edit_model3d_object', 'edit_model3d_poly',
    'extrude_model3d_face', 'transfer_model3d_mesh', 'edit_model3d_modifier_stack',
    'duplicate_model3d_objects', 'array_model3d_objects'],
  uv: ['get_model3d_uv','edit_model3d_uv'],
  material: ['get_model3d_material','edit_model3d_material'],
  animation: ['get_model3d_animation', 'edit_model3d_animation', 'get_model3d_wires', 'edit_model3d_wire'],
  rig: ['get_model3d_character','edit_model3d_character','export_model3d_character',INSPECT_MODEL_FACE, INSPECT_MODEL_IK, SET_MODEL_IK, 'get_model3d_native_rig', 'edit_model3d_native_rig'],
  render: ['list_model3d_render_jobs','export_model3d_layers','start_model3d_render', 'get_model3d_render_job', 'cancel_model3d_render', 'apply_model3d_render'],
} as const
