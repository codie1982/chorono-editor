import { IMAGE_BLEND_MODES } from '../../asset/imageDocument/f1/blend'
import { extra } from '../tools/extraTool'

export const imageMethods = {
  open: 'open_image_document', read: 'get_image_document', edit: 'edit_image_document',
  apply: 'apply_image_document', discard: 'discard_image_document',
} as const
const id = { type: 'string', minLength: 1, maxLength: 256 }
const name = { ...id, maxLength: 100, description: 'Name of the document or layer.' }
const scalar = { type: 'number', minimum: -16384, maximum: 16384 }
const point = { type: 'object', additionalProperties: false, required: ['x','y'], properties: {
  x: { ...scalar, description: 'Horizontal document pixels from the left.' },
  y: { ...scalar, description: 'Vertical document pixels from the top.' },
} }
const ref = { draftId: { ...id, description: 'Private draft handle returned by open_image_document.' } }
const current = { ...ref, draftRevision: { type: 'integer', minimum: 0, description: 'Latest image draft revision.' } }
const dimension = { type: 'integer', minimum: 1, maximum: 4096, description: 'Canvas size in pixels for a new document.' }
const frameId = { ...id, description: 'Image frame ID. Defaults to the first frame.' }
const layer = { layerId: { ...id, description: 'ID of the raster layer or group inside the image.' } }
const opacity = { type: 'number', minimum: 0, maximum: 1, description: 'Opacity from transparent to opaque.' }
const selection = { description: 'Explicit selection in document pixels. Empty selections are rejected. Results clip at canvas edges.',
  oneOf: [
    { type: 'object', additionalProperties: false, required: ['start','end'], properties: { start: point, end: point } },
    { type: 'object', additionalProperties: false, required: ['lasso'], properties: { lasso: { type: 'array', minItems: 3,
      maxItems: 4096, items: point, description: 'Closed even-odd lasso outline.' } } },
    { type: 'object', additionalProperties: false, required: ['seed','tolerance'], properties: { seed: point,
      tolerance: { type: 'integer', minimum: 0, maximum: 255, description: 'Four-connected Magic Wand. Maximum RGBA8 channel difference.' } } },
  ] }

/** Strict variants keep a typo in a selection or layer ID from widening a paint operation. */
function operation(kind: string, properties: Record<string, unknown>, required: string[]) {
  return { type: 'object', additionalProperties: false, required: ['kind', ...required],
    properties: { kind: { type: 'string', const: kind, description: 'Image document command.' }, ...properties } }
}
const edits = [
  operation('addLayer', { name, group: { type: 'boolean', description: 'Create a group.' }, parentId: id }, ['name']),
  operation('duplicateLayer', { ...layer, name }, ['layerId']),
  operation('removeLayer', layer, ['layerId']),
  operation('moveLayer', { ...layer, direction: { type: 'integer', enum: [-1,1], description: 'One sibling forward (+1) or back (-1).' } }, ['layerId','direction']),
  operation('patchLayer', { ...layer, patch: { type: 'object', minProperties: 1, additionalProperties: false,
    properties: { name, opacity, visible: { type: 'boolean' }, locked: { type: 'boolean' },
      blend: { type: 'string', enum: [...IMAGE_BLEND_MODES, 'source-over'], description: 'Native blend mode. Use normal for a new image.' } } } }, ['layerId','patch']),
  operation('mask', { ...layer, action: { type: 'string', enum: ['add','remove','invert','toggle','link'] },
    scope: { type: 'string', enum: ['all','frame'], description: 'Create one shared mask or independent frame masks.' } }, ['layerId','action']),
  operation('fill', { ...layer, frameId, selection, opacity, color: { type: 'string', pattern: '^#[a-fA-F0-9]{6}$' },
    mask: { type: 'boolean', description: 'Edit the layer mask instead of the image.' }, erase: { type: 'boolean' } }, ['layerId','color']),
  operation('movePixels', { ...layer, frameId, selection, delta: point, copy: { type: 'boolean' } }, ['layerId','selection','delta']),
  operation('transformPixels', { ...layer, frameId, selection, degrees: scalar, scaleX: scalar, scaleY: scalar },
    ['layerId','selection','degrees','scaleX','scaleY']),
  operation('addFrame', { from: { ...id, description: 'Copy this frame. Omit for blank.' } }, []),
  operation('undo', {}, []), operation('redo', {}, []),
]
export const imageTools = [
  extra(imageMethods.open, 'Create a private image draft or open a scene image/sprite asset. A manual editor draft blocks this operation. One draft per connection and document.', {
    assetId: { ...id, description: 'Existing image or sprite sheet. Omit to create a new transparent document.' }, width: dimension, height: dimension, name,
  }),
  extra(imageMethods.read, 'Read layers in painter order, frame IDs and draft history. Set preview to request PNG bytes for one frame.', {
    ...ref, preview: { type: 'boolean', description: 'Include a PNG preview of the selected image frame.' }, frameId,
  }, ['draftId'], true),
  extra(imageMethods.edit, 'Edit a private image draft. The revision advances on edits, undo and redo. Fill without a selection covers the full canvas. A preview-only edit leaves history untouched.', {
    ...current, edit: { description: 'One native layer, mask, selection, frame or history operation.', oneOf: edits },
    previewOnly: { type: 'boolean', description: 'Evaluate one proposed edit and return its PNG without committing it.' },
  }, ['draftId','draftRevision','edit']),
  extra(imageMethods.apply, 'Publish the layered recipe and flattened image or sprite in one source Undo. Save updates all references. Save As creates a separate asset. Success closes the draft.', {
    ...current, mode: { type: 'string', enum: ['save','saveAs'] }, name, addLayer: { type: 'boolean', description: 'Also create a 2D image or sprite layer.' },
    targetLayerId: { ...id, description: 'Assign the single image to this 2D layer instead of adding one.' },
  }, ['draftId','draftRevision','mode']),
  extra(imageMethods.discard, 'Release the connection-owned image draft without changing the scene.', current, ['draftId','draftRevision']),
]
