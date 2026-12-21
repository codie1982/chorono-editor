const id = { type: 'string', minLength: 1, maxLength: 512 }
const frame = { type: 'integer', minimum: 0, maximum: 1000000 }
/** Additional integrated PNG options. Capture IDs are never project paths. */
export const renderOptions = {
  focus: { type:'object', additionalProperties:false, required:['distance','radius','protectEdges'], description:'Required with dof. Axial distance in scene units and maximum blur in pixels.',
    properties: {distance:{type:'number',minimum:.001,maximum:1e6}, radius:{type:'integer',minimum:1,maximum:24},protectEdges:{type:'boolean'}} },
  ao: { type: 'object', additionalProperties: false, required: ['radius','samples'], description: 'Only for AO. Scene radius and cosine hemisphere samples. Defaults to 1 and 16.',
    properties: { radius: { type:'number', minimum:.001, maximum:10000 }, samples:{type:'integer',minimum:1,maximum:128} } },
  passes: { type: 'array', minItems: 1, maxItems: 24, uniqueItems: true, description: 'Start with beauty. alpha needs transparent CPU or WebGL2 Toon, mask an isolated model. CPU adds objectId, materialId, depth, normal, ao, Toon clean, outline and indirectDiffuse with GI, PBR specular and environment reflection, and visibleMask (target.mode visible).',
    items: { type: 'string', enum: ['beauty', 'alpha', 'mask', 'objectId', 'materialId', 'visibleMask', 'depth', 'normal', 'ao', 'dof', 'clean', 'outline', 'faceShadow', 'indirectDiffuse', 'directBeautyLinear','diffuseGiRaw','diffuseGiApplied','giEligibleCoverage','giDepthMean', 'specular', 'reflection', 'primary','directD','directG','indirectD','indirectG','contactDelta','denoiseDelta','rawBeauty','sampleAO'] } },
  cameraId: { ...id, description: 'Enabled camera ID for this job only. Omit for the active camera or when supplying shots.' },
  background: { type: 'string', enum: ['transparent', 'opaque', 'hdri'], description: 'PNG background. Transparent requires CPU or WebGL2 Toon (material or ramp), opaque and hdri require GPU. HDRI needs an attached environment.' },
  target: { type: 'object', additionalProperties: false, required: ['mode'], description: 'Omit for the full scene. Choose exactly one primitiveId or imported instanceId. Isolation requires a transparent background.',
    properties: { mode: { type: 'string', enum: ['only', 'exclude', 'visible'], description: 'Keep only, exclude, or keep the full scene and generate visibleMask for the target.' },
      primitiveId: { ...id, description: 'Stable ID in modeling.objects.' }, instanceId: { ...id, description: 'Whole imported instance ID in content.instances.' } } },
  fps: { type: 'number', minimum: 1, maximum: 120, description: 'Output frames per second. Defaults to composition rate or 30 for a standalone scene.' },
  frameCount: { type: 'integer', minimum: 1, maximum: 1800, description: 'Consecutive PNG frames starting at timeMs. Do not combine with shots.' },
  shots: { type: 'array', minItems: 1, maxItems: 64, description: 'Ordered camera shots at output fps. A shared end/start frame belongs to the starting shot. Omit cameraId, timeMs and frameCount.',
    items: { type: 'object', additionalProperties: false, required: ['cameraId','firstFrame','lastFrame'], properties: {
      cameraId: { ...id, description: 'Enabled scene camera ID.' }, firstFrame: { ...frame, description: 'First source frame, zero-based.' },
      lastFrame: { ...frame, description: 'Last source frame, inclusive unless another shot starts there.' } } } },
}

/** Stable handles only. The bridge resolves the native scope after checking
 * connection, document and source revision. No filename or raw IPC endpoint. */
const singleEdit = {
  jobId: { type: 'string', pattern: '^[a-f0-9-]{36}$', description: 'Job handle from this connection’s start_model3d_render.' },
  operation: { type: 'string', enum: ['use_render', 'use_sequence', 'live_preview', 'add_layers', 'edit_clip', 'remove_clip'],
    description: 'Bind a still or complete sequence to a 2D box, restore the live camera or edit the saved Export composition.' },
  index: { ...frame, description: 'Zero-based frame for use_render or live_preview. Defaults to zero.' },
  expectedOutputRevision: { ...id, description: 'Required for composition edits. Read outputRevision from get_model3d_render_job.' },
  focus: { ...renderOptions.focus, description: 'Refocus a Beauty clip with retained Depth.' },
  ink: {type:'object',additionalProperties:false,required:['opacity'],description:'Adjust Beauty ink before focus. Requires retained clean and outline.',
    properties:{opacity:{type:'number',minimum:0,maximum:1,description:'0 restores Clean. 1 keeps full ink.'},
      color:{type:'string',pattern:'^#[0-9a-fA-F]{6}$',description:'Optional sRGB replacement. Omit to keep authored colors.'}}},
  clearInk:{type:'boolean',description:'Restore the original Beauty ink.'},
  clearFocus: { type:'boolean', description: 'Remove post focus from this clip.' },
  passes: { ...renderOptions.passes, maxItems: 7, items: { type: 'string', enum: ['beauty','alpha','mask','visibleMask','dof','clean','outline'] }, description: 'Required for add_layers. Subset of delivered IDs. Coverage clips start hidden.' },
  clipId: { ...id, description: 'Clip id returned for this job. Required for edit_clip and remove_clip.' },
  start: { ...frame, maximum: 1799, description: 'Timeline frame index for add_layers or edit_clip.' },
  inFrame: { ...frame, maximum: 1799, description: 'First source frame, inclusive.' },
  outFrame: { ...frame, maximum: 1800, description: 'Last source boundary, exclusive.' },
  hold: { type: 'integer', minimum: 1, maximum: 1800, description: 'Still duration in composition frames.' },
  opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Clip opacity as a fraction.' },
  blend: { type: 'string', enum: ['source-over','multiply','screen'], description: 'Clip blend mode.' },
  visible: { type: 'boolean', description: 'Show or hide a layer containing only clips from this job.' },
  layerIndex: { ...frame, maximum: 15, description: 'Move an exclusive layer to this zero-based top-first position.' },
  maskClipId: { type: 'string', maxLength: 100, description: 'Coverage clip of another owned job. Empty string detaches the mask.' },
  maskPass: { type:'string', enum:['alpha','mask'], description:'Optional coverage for use_sequence. The same job uses native alpha once. An external mask needs matching camera times, size, source and fps.' },
  maskJobId: { ...id, description: 'Owned mask job. For use_sequence with maskPass, omit to use this job. For edit_clip, pair with maskClipId.' },
  invertMask: { type: 'boolean', description: 'Invert the bound mask coverage.' },
}

const { jobId: _handle, expectedOutputRevision: _revision, ...change } = singleEdit
export const outputOptions = { ...singleEdit,
  operation: { ...singleEdit.operation, enum: [...singleEdit.operation.enum,'batch'] },
  edits: { type:'array', minItems:1, maxItems:32, description:'One atomic batch on this output. No nested batches or source changes.',
    items: {type:'object',additionalProperties:false,required:['operation'],
      properties:{...change,operation:{type:'string',enum:['edit_clip','remove_clip','add_layers']}}} },
}
export const scriptRenderTools = {
  list:'list_model3d_render_jobs', export:'export_model3d_layers',
  start: 'start_model3d_render', capabilities: 'start_model3d_render',
  status: 'get_model3d_render_job', outputs: 'get_model3d_render_job', composition: 'get_model3d_render_job',
  preview: 'get_model3d_render_job', cancel: 'cancel_model3d_render', edit: 'apply_model3d_render',
} as const
export type ScriptRenderRequest = { name: typeof scriptRenderTools[keyof typeof scriptRenderTools], input: Record<string, unknown> }

/** Keep unrelated edit fields out of a validated operation. The outer
 * transport has already stripped session, revision and read credentials. */
export function assertOutputEdit(input: Record<string, unknown>) {
  const { operation, jobId: _jobId, ...fields } = input
  if (operation === 'batch') {
    if (!fields.expectedOutputRevision || !Array.isArray(fields.edits) ||
      Object.keys(fields).some(key=>!['expectedOutputRevision','edits'].includes(key))) throw Error('Supply edits and expectedOutputRevision.')
    for (const edit of fields.edits) assertOutputEdit({...edit,expectedOutputRevision:fields.expectedOutputRevision})
    return
  }
  const box = operation === 'use_render' || operation === 'live_preview'
  const common = ['expectedOutputRevision', 'clipId']
  const allowed = operation === 'use_sequence' ? ['maskPass','maskJobId','invertMask'] : box ? ['index'] : operation === 'add_layers' ? ['expectedOutputRevision', 'passes', 'start']
    : operation === 'remove_clip' ? common
      : [...common, 'focus', 'clearFocus', 'ink', 'clearInk', 'start', 'inFrame', 'outFrame', 'hold', 'opacity', 'blend', 'visible', 'layerIndex', 'maskClipId', 'maskJobId', 'invertMask']
  if (Object.keys(fields).some(field => !allowed.includes(field))) throw new Error('Incompatible render edit fields.')
  if (operation === 'use_sequence') {
    if (!fields.maskPass && (fields.maskJobId || fields.invertMask !== undefined)) throw new Error('Choose a sequence maskPass first.')
    return
  }
  if (box) return
  if (fields.clearInk !== undefined && (!fields.clearInk || fields.ink)) throw Error('Choose ink or clearInk.')
  if (fields.clearFocus !== undefined && (!fields.clearFocus || fields.focus)) throw Error('Choose focus or clearFocus.')
  if (!fields.expectedOutputRevision) throw new Error('Read outputRevision and supply expectedOutputRevision.')
  if (operation === 'add_layers' ? !fields.passes : !fields.clipId) throw new Error('Choose delivered passes or an existing clip.')
  if (operation === 'edit_clip' && Object.keys(fields).length === common.length) throw new Error('Supply a clip change.')
  if (!!fields.maskClipId !== !!fields.maskJobId) throw new Error('Choose both maskJobId and maskClipId when binding a mask.')
}
