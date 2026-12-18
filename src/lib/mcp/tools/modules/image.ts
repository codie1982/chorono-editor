/** Keep 2D scene assignment, private pixel drafts and 3D slot edits separate.
 * UV topology belongs to the mesh in the 3D workflow. */
export const image = {
  surface: ['get_model3d_texture','edit_model3d_texture'],
  document: ['open_image_document','get_image_document','edit_image_document','apply_image_document','discard_image_document'],
  texture: ['assign_layer_image', 'set_mesh2d_texture', 'set_mesh2d_uv_map'],
} as const
