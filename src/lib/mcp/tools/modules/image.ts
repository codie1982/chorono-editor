/** Texture and image assignment currently edit a 2D source. Pixel documents
 * and UV topology on native 3D meshes require their own owners. */
export const image = {
  document: ['open_image_document','get_image_document','edit_image_document','apply_image_document','discard_image_document'],
  texture: ['assign_layer_image', 'set_mesh2d_texture', 'set_mesh2d_uv_map'],
} as const
