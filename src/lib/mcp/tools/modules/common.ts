/** Shared Desktop operations. Source edits in this group use the open
 * composition's history, even when their arguments include 3D assets. */
export const common = {
  discovery: ['list_sessions', 'get_capabilities'],
  project: ['edit_project_3d_scene', 'edit_project_2d_scene', 'list_project_documents', 'select_project_document', 'save_project', 'load_project', 'list_projects'],
  source: ['get_handoff_context', 'get_scene', 'get_scene_json', 'validate_scene', 'batch_actions', 'undo', 'redo'],
  assets: ['edit_project_assets', 'get_project_dependencies', 'get_project_asset_usage', 'reimport_asset', 'list_assets', 'import_asset'],
} as const
