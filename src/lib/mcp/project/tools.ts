import { COMPOSITION_SETTINGS_LIMITS as bounds } from '../../scene/compositionSettings'
import { MAX_MODEL_BYTES } from '../../model3d/source/readModelDocument'
import { extra } from '../tools/extraTool'

const assetId = { type: 'string', minLength: 1, maxLength: 256, description: 'Existing shared asset id from list_assets, not a layer or document name.' }
const assetIds = { type: 'array', minItems: 1, maxItems: 500, uniqueItems: true, items: assetId, description: 'Reviewed asset IDs.' }
const collectionId = { type: 'string', minLength: 1, maxLength: 256, description: 'Target collection ID from get_project_dependencies.' }
const title = { type: 'string', minLength: 1, maxLength: 80, pattern: '\\S', description: 'Unique 2D scene display name.' }
const size = { type: 'integer', minimum: bounds.minSize, maximum: bounds.maxSize, description: 'Canvas size in whole pixels.' }
const settings = {
  type: 'object', additionalProperties: false, description: 'Optional complete canvas settings. Omit to inherit the current size and timing.',
  properties: {
    width: size, height: size,
    frameRate: { type: 'number', minimum: bounds.minFps, maximum: bounds.maxFps, description: 'Frames per second.' },
    durationMs: { type: 'number', minimum: 0, maximum: bounds.maxDurationMs, description: 'Composition and initial timeline duration in milliseconds.' },
    backgroundColor: { type: 'string', pattern: '^#[a-fA-F0-9]{6}$', description: 'Opaque #RRGGBB canvas background.' },
  },
  required: ['width', 'height', 'frameRate', 'durationMs', 'backgroundColor'],
}
const documentId = { type: 'string', minLength: 1, maxLength: 256, description: 'Stable document id from list_project_documents within the selected kind. Never pass a display name.' }

/** Standalone Desktop operations. Navigation changes the live history owner,
 * so it requires a fresh scene grant and cannot participate in a scene batch. */
export const projectTools = [
  extra('get_project_dependencies',
    'Preview active library references across committed canvases, images and 3D scenes. Pass assetId to page through its consumers and their source asset IDs. No write grant or media bytes.', {
      assetId, unusedOnly: { type: 'boolean', description: 'List only assets without consumers. Omit when inspecting one ID.' },
      offset: { type: 'integer', minimum: 0, description: 'Zero-based record offset. Defaults to zero.' },
      limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Page size. Defaults to 50.' },
    }, [], true),
  extra('edit_project_assets',
    'Organize active canvas collections or remove unused library entries in one Undo. Review get_project_dependencies first. Rejects removal of used sources. Leaves files and other canvas copies intact. Standalone only.', {
      edit: { type: 'object', description: 'One atomic library operation.', oneOf: [
        { type: 'object', additionalProperties: false, properties: { operation: { const: 'remove', description: 'Remove unused records only.' }, assetIds },
          required: ['operation', 'assetIds'] },
        { type: 'object', additionalProperties: false, properties: { operation: { const: 'create', description: 'Create a collection containing these records.' },
          name: { ...title, description: 'Unique canvas collection name.' }, assetIds }, required: ['operation', 'name', 'assetIds'] },
        { type: 'object', additionalProperties: false, properties: { operation: { type: 'string', enum: ['add', 'detach'], description: 'Add or detach members.' },
          collectionId, assetIds }, required: ['operation', 'collectionId', 'assetIds'] },
        { type: 'object', additionalProperties: false, properties: { operation: { const: 'move', description: 'Move from one collection to another.' },
          fromId: { ...collectionId, description: 'Existing source collection ID.' }, collectionId, assetIds }, required: ['operation', 'fromId', 'collectionId', 'assetIds'] },
      ] },
    }, ['edit']),
  extra('get_project_asset_usage',
    'Read the current sourceRevision and direct references by 2D scene and layer, background, standalone 3D scene and editable image. Returns referenced and a reimport limitation when known. For models, modelMemory reports editor-wide cache estimates in bytes and the last admission retry, not process RAM. No bytes or write authorization.', { assetId }, ['assetId'], true),
  extra('reimport_asset',
    'Replace one reviewed static image or self-contained model using supplied base64 bytes. Preserves asset id and consumers. Read get_project_asset_usage for sourceRevision and get_scene for a fresh grant. Incompatible model edits and layered sources are refused. One Undo in the current scene. Standalone only.', {
      assetId,
      sourceRevision: { type: 'string', minLength: 1, maxLength: 64, description: 'Opaque source identity from get_project_asset_usage. Read again after any change.' },
      name: { type: 'string', minLength: 1, maxLength: 255, pattern: '^[^/\\\\\\x00-\\x1f]+$', description: 'Replacement filename and extension with no directory or URL.' },
      mimeType: { type: 'string', enum: ['image/png', 'image/jpeg', 'image/webp', 'image/avif', 'model/gltf-binary', 'model/gltf+json'], description: 'Media type matching the supplied bytes and target asset.' },
      data: { type: 'string', minLength: 1, maxLength: 4 * Math.ceil(MAX_MODEL_BYTES / 3), description: 'Raw base64 data only. Maximum 16 MiB before encoding, with native import limits.' },
    }, ['assetId', 'sourceRevision', 'name', 'mimeType', 'data']),
  extra('list_project_documents',
    'List committed 2D, standalone 3D and editable image documents in this Desktop project. Returns kind, id, name, opaque sourceRevision per document, active2DId, draft status and the editor revision. Pass modelId to inspect its folder links and shared 2D boxes. No navigation or read token. Use get_scene before editing.', { modelId: documentId }, [], true),
  extra('edit_project_3d_scene',
    'Manage one standalone model in the current project. Duplicate returns addedProjectModelSceneIds. Link or unlink library assets by folder role. Inspect shared boxes with list_project_documents before removing only the scene. One Undo. Standalone only.', {
      edit: { type: 'object', description: 'Choose one operation by stable 3D scene id.', oneOf: [
        { type: 'object', additionalProperties: false, properties: { operation: { const: 'rename' }, id: documentId,
          name: { ...title, description: 'Unique 3D scene name.' } }, required: ['operation','id','name'] },
        { type: 'object', additionalProperties: false, properties: { operation: { const: 'duplicate' }, id: documentId }, required: ['operation','id'] },
        { type: 'object', additionalProperties: false, properties: { operation: { const: 'remove' }, id: documentId,
          reviewedSharedBoxes: { type: 'boolean', description: 'Confirm review of boxes sharing model or texture assets.' } }, required: ['operation','id'] },
        { type: 'object', additionalProperties: false, properties: { operation: { type: 'string', enum: ['link','unlink'] },
          id: documentId, group: { type: 'string', enum: ['models','textures','images'], description: 'Scene folder role.' }, assetId },
          required: ['operation','id','group','assetId'] },
      ] },
    }, ['edit']),
  extra('edit_project_2d_scene',
    'Create and open a canvas, rename, duplicate, remove or restore one project 2D scene. Duplicate keeps focus. Remove returns the original id and restoreUntilMs for the latest deletion in this document (15 seconds). Keep one scene. Rename is undoable in its own history. Use select_project_document to switch. Standalone only.', {
      edit: { type: 'object', description: 'Choose one 2D organizer operation. Use the removed id when restoring.', oneOf: [
        { type: 'object', additionalProperties: false, properties: { operation: { const: 'create', description: 'Create a new active canvas.' }, name: title, settings }, required: ['operation', 'name'] },
        { type: 'object', additionalProperties: false, properties: { operation: { const: 'rename', description: 'Change only the display name.' }, id: documentId, name: title }, required: ['operation', 'id', 'name'] },
        { type: 'object', additionalProperties: false, properties: { operation: { type: 'string', enum: ['duplicate', 'remove', 'restore'], description: 'Duplicate, remove or restore by stable id.' }, id: documentId }, required: ['operation', 'id'] },
      ] },
    }, ['edit']),
  extra('select_project_document',
    'Open a listed document by kind and id. Saves the outgoing 2D playhead. Opening 3D or Image enters a separate user draft. Finish open drafts in Desktop first. Read get_scene again after switching. Standalone only.', {
      kind: { type: 'string', enum: ['2d', '3d', 'image'], description: 'Type of the listed folder document to open.' },
      id: documentId,
    }, ['kind', 'id']),
]
