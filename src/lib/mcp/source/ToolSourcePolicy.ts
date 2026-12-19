import { SET_MODEL_IK } from '../model3d/modelRigTools'
import { RIG_WRITE_NAMES } from '../rig2d/tools'
import { actionRegistry } from '../../ai/ActionRegistry'
import { implementationToolName } from '../tools/ToolCatalogPolicy'
import { SourceAccessError } from './SourceAccessError'
import { READ_ACCESS_TTL_MS } from './ReadAccessRegistry'
import { PREPARE_FRACTURE, APPLY_FRACTURE, PREPARE_APPLIED_FRACTURE_BAKE } from '../fracture/tools'

/** Advertised protocol contract; mandatory guards cannot be disabled by the
 * catalog's legacy profile or by choosing a different spelling of an action. */
export const SOURCE_EDITING_CAPABILITIES = Object.freeze({ version: 1, required: true, readTool: 'get_scene',
  fields: ['expectedRevision', 'readToken'], tokenTtlMs: READ_ACCESS_TTL_MS, oneUse: true,
  scope: ['clientConnection', 'editorSession', 'documentEpoch', 'revision'],
  sourceDocument: { history: 'scene', fields: ['sceneId', 'generation', 'draft'], draftBlocksWrites: true },
  batchAuthorization: 'outer-call', dryRunAuthorization: 'returns-plan-bound-readToken',
  legacyMutationBypass: false, authoring: { version: 1, sceneField: 'authoring',
    actors: ['human', 'agent', 'import', 'unknown'], missing: 'unknown',
    creationSeparateFromLastWriter: true, undoRedo: 'snapshot-restore', runtime: 'omitted',
    addressEncoding: 'JSON string tuples', recordLimit: 8000, fieldLimit: 16000, charLimit: 2097152 } })

const SOURCE_EXTRAS = new Set(['edit_model3d_character','edit_model3d_material','edit_model3d_texture','open_image_document','edit_image_document','apply_image_document','discard_image_document','apply_model3d_render', ...Array.from(RIG_WRITE_NAMES), SET_MODEL_IK, 'run_script', 'apply_script_plan', 'prepare_spline_edit', 'apply_spline_edit', 'batch_actions', 'load_project',
  'apply_expression_bake', 'edit_project_3d_scene', 'edit_project_assets', 'reimport_asset', 'edit_project_2d_scene', 'select_project_document', 'import_asset', 'create_model3d_scene', 'normalize_audio_clip', 'bake_rigid_bodies', 'bake_voronoi_fracture',
  'prepare_dynamic_mesh_bake', 'prepare_physics_world_bake', 'prepare_physics_simulation_bake', 'prepare_rigid_body_bake', 'prepare_voronoi_fracture_bake', 'commit_bake_job',
  'clear_physics_bake', 'prepare_particle_bake', 'commit_particle_bake',
  PREPARE_FRACTURE, APPLY_FRACTURE, PREPARE_APPLIED_FRACTURE_BAKE,
  'undo', 'redo', 'apply_scene'])

/** Authored-source policy, separate from readOnlyHint (which also accounts for
 * local file writes). Native commands derive from their owning registry. File
 * exports, runtime controls and reads do not require a source-write lease.
 * Call after action bootstrap; unknown names must still be schema-rejected. */
export function isSourceMutation(name: string): boolean {
  const implementation = implementationToolName(name)
  return SOURCE_EXTRAS.has(implementation) || !!actionRegistry.get(implementation)?.toCommand
}

/** A batch has one outer authorization. Sub-action validation checks its native
 * payload without pretending each sub-action has a separate source revision. */
export function assertSourceFields(name: string, args: Record<string, unknown>): void {
  if (!isSourceMutation(name)) return
  if (!Number.isSafeInteger(args?.expectedRevision) || Number(args.expectedRevision) < 0) throw new SourceAccessError('EXPECTED_REVISION_REQUIRED')
  if (typeof args?.readToken !== 'string' || !/^[a-f0-9]{64}$/.test(args.readToken)) throw new SourceAccessError('SOURCE_READ_REQUIRED')
}
