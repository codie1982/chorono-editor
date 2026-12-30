import { MOVIE_FRAMES } from '../../../packages/desktop/render/moviePlan.cjs'
import { formatExtensions } from './output/formats'
import { PARTICLE_TOOLS } from './particles/tools'
import { outputOptions, renderOptions } from './model3d/renderSchema'
import { materialTools } from './model3d/materialTools'
import { textureTools } from './texture/tools'
import { imageTools } from './image/tools'
import { characterTools } from './model3d/characterTools'
import { MODEL_RIG_TOOLS } from './model3d/modelRigTools'
import { RIG_WRITES, RIG_DIAGNOSTICS } from './rig2d/tools'
import { SPLINE_TOOLS } from './spline/tools'
import { FRACTURE_TOOLS } from './fracture/tools'
import { extra } from './tools/extraTool'
import { moduleFilters } from './tools/modules/ToolModules'
import { projectTools } from './project/tools'
import { selectLayersTool } from './selection/selectLayers'
import { LIMITS, type JsonObject, type ToolDefinition } from './protocol'
import { MAX_MODEL_BYTES } from '../model3d/source/readModelDocument'
import { simulationFamilyBakeProperties } from '../editor/physics/SimulationFamilySchema'

const timeMs = { type: 'number', minimum: 0, description: 'Absolute timeline time in milliseconds. Omit to use the current editor playhead.' }
const timelineIds = {
  type: 'array', items: { type: 'string' },
  description: 'Nonempty list of existing timeline ids to evaluate together, bypassing state machines. Omit to use normal scene evaluation; [] is invalid for rendering/evaluation/export.',
}
const parameters = { type: 'object', description: 'Map of scene parameter ids to values, for this evaluation only; values must match the scene parameter types.' }
const sequenceRange = {
  startTimeMs: { type: 'number', minimum: 0, description: 'First composition time in ms. Retained outputs require an output frame boundary.' },
  endTimeMs: { type: 'number', exclusiveMinimum: 0, description: 'Exclusive range end in ms. Defaults to source duration.' },
  previewOnly: { type: 'boolean', description: 'Plan a sequence or video without sampling frames or writing files. Reports totalRawBytes and frame times. Compressed size depends on content.' },
  maxRawBytes: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER, description: 'Optional aggregate RGBA8 and stereo WAV byte budget. Reject larger jobs before the first frame. Separate from the encoded file limit.' },
}
const exportName = {
  type: 'string',
  description: 'Output basename, optionally including the output extension. Starts with a letter/digit; at most 100 characters before extension, using letters, digits, dots, underscores or hyphens. No paths or "..". Omit for animation-<timestamp>. Existing files are never overwritten.',
}
const projectName = {
  type: 'string',
  description: 'Project basename, optionally ending in .chorono.json. Starts with a letter/digit; at most 100 characters before extension, using letters, digits, dots, underscores or hyphens. No paths or "..".',
}
const renderProfile = { type:'string', enum:['final-native','final-high'],
  description:'Final Native draws at delivery resolution. Final High draws at 2× per axis before downsampling.' }
const rigidMaterial = {
  type: 'object', additionalProperties: false,
  description: 'Optional physical material. Omitted fields use density 1, friction 0.2, restitution 0.2 and airFriction 0.01.',
  properties: {
    densityKgPerSquareMeter: { type: 'number', exclusiveMinimum: 0, description: 'Positive mass per square metre before conversion to solver units.' },
    friction: { type: 'number', minimum: 0, maximum: 1, description: 'Surface friction from 0 to 1.' },
    restitution: { type: 'number', minimum: 0, maximum: 1, description: 'Bounce coefficient from 0 to 1.' },
    airFriction: { type: 'number', minimum: 0, exclusiveMaximum: 1, description: 'Per-step air damping in [0,1).' },
  },
}
const rigidVelocity = {
  type: 'object', additionalProperties: false,
  description: 'Initial composition-pixel velocity; omitted axes default to zero.',
  properties: {
    x: { type: 'number', description: 'Horizontal pixels per second, positive right.' },
    y: { type: 'number', description: 'Vertical pixels per second, positive down.' },
  },
}
const gravity = {
  type: 'object', additionalProperties: false,
  description: 'Gravity in metres per second squared; defaults to {x:0,y:9.81}.',
  properties: {
    x: { type: 'number', description: 'Horizontal gravity, positive right.' },
    y: { type: 'number', description: 'Vertical gravity, positive down.' },
  },
}
const rigidBakeProperties = {
  timelineId: { type: 'string', description: 'Existing target timeline id; its transform targets must not already be animated or driven.' },
  startTimeMs: { type: 'number', minimum: 0, description: 'Bake start in target-timeline milliseconds; defaults to zero.' },
  durationMs: { type: 'number', exclusiveMinimum: 0, maximum: 120000, description: 'Positive simulation duration in milliseconds within the target timeline.' },
  stepHz: { type: 'number', minimum: 1, maximum: 240, description: 'Fixed solver ticks per second; defaults to 120.' },
  sampleFps: { type: 'number', minimum: 1, maximum: 120, description: 'Editable output key samples per second; defaults to 30 and must align with stepHz.' },
  pixelsPerMeter: { type: 'number', exclusiveMinimum: 0, maximum: 10000, description: 'Composition pixels per physics metre; defaults to 100.' },
  gravity,
  bodies: {
    type: 'array', minItems: 1, maxItems: 128,
    description: 'Unique supported rectangle layers; at least one must be dynamic.',
    items: { type: 'object', additionalProperties: false, required: ['layerId', 'motionType'], properties: {
      layerId: { type: 'string', description: 'Root, non-instanced rectangle shape layer id.' },
      motionType: { type: 'string', enum: ['dynamic', 'static'], description: 'dynamic receives tracks; static acts only as a collider.' },
      material: rigidMaterial,
      initialVelocityPxPerSecond: rigidVelocity,
      initialAngularVelocityDegPerSecond: { type: 'number', description: 'Initial clockwise degrees per second; defaults to zero.' },
    } },
  },
  recordId: { type: 'string', minLength: 1, maxLength: 256, description: 'Optional unique persisted ownership id; omit for a deterministic recipe-derived id.' },
  replaceRecordId: { type: 'string', minLength: 1, maxLength: 256, description: 'Existing rigid bake record to replace. Its owned output is removed only at commit; cannot be combined with recordId.' },
  replaceEdited: { type: 'boolean', description: 'Direct bake only: true explicitly permits replacing edited/legacy owned output. Default false refuses hash conflicts. Persistent jobs choose this on commit_bake_job.' },
}
const voronoiBakeProperties = {
  sourceLayerId: { type: 'string', description: 'Root fully opaque solid closed shape/spline, fixed-topology Mesh2D, or image rectangle with persisted dimensions; becomes the dynamic fracture source. Concave, holed and multi-ring sources preserve connected region topology with compound colliders. Deformation-bound Mesh2D must be baked first.' },
  staticLayerIds: { type: 'array', maxItems: 127, uniqueItems: true, items: { type: 'string' }, description: 'Optional root rectangle colliders such as floor and walls.' },
  timelineId: { type: 'string', description: 'Existing target timeline id with no colliding source/fragment transform or visibility tracks.' },
  startTimeMs: { type: 'number', minimum: 0, description: 'Bake start in target-timeline milliseconds; defaults to zero.' },
  durationMs: { type: 'number', exclusiveMinimum: 0, maximum: 120000, description: 'Positive simulation duration in milliseconds within the target timeline.' },
  fractureTimeMs: { type: 'number', exclusiveMinimum: 0, description: 'Simulation-local fracture time aligned to an interior fixed-step tick. Required for the default/time trigger; omit for impact.' },
  fractureTrigger: {
    type: 'object', additionalProperties: false,
    description: 'Optional trigger policy. Omit or use kind=time with fractureTimeMs. Impact uses the first qualifying pre-solve contact and requires selected static colliders.',
    required: ['kind'],
    properties: {
      kind: { type: 'string', enum: ['time', 'impact'], description: 'Fracture on the scheduled tick or on a qualifying contact.' },
      minimumRelativeNormalSpeedPxPerSecond: { type: 'number', exclusiveMinimum: 0, description: 'Required for impact: minimum contact-point closing speed in composition pixels/s.' },
      colliderLayerIds: { type: 'array', minItems: 1, maxItems: 127, uniqueItems: true, items: { type: 'string' }, description: 'Impact-only subset of staticLayerIds. Omit to use every selected static collider.' },
    },
  },
  explosion: {
    type: 'object', additionalProperties: false,
    description: 'Optional artistic external energy applied once at fracture; this is separate from physical impact energy.',
    required: ['centerLocalOffsetPx', 'radialVelocityPxPerSecond', 'directionDeg', 'directionalVelocityPxPerSecond', 'spinVelocityDegPerSecond', 'variation', 'seed'],
    properties: {
      centerLocalOffsetPx: { type: 'object', description: 'Offset from the source centre of mass, in source-local pixels.', additionalProperties: false, required: ['x', 'y'], properties: {
        x: { type: 'number', description: 'Source-local horizontal offset from the source centre of mass.' },
        y: { type: 'number', description: 'Source-local vertical offset from the source centre of mass.' },
      } },
      radialVelocityPxPerSecond: { type: 'number', minimum: 0, description: 'Outward velocity added at fracture in composition pixels per second.' },
      directionDeg: { type: 'number', description: 'Composition-space clockwise direction; 0 right, 90 down.' },
      directionalVelocityPxPerSecond: { type: 'number', minimum: 0, description: 'Additional velocity along directionDeg in composition pixels per second.' },
      spinVelocityDegPerSecond: { type: 'number', minimum: 0, description: 'Magnitude of the additional spin in degrees per second.' },
      variation: { type: 'number', minimum: 0, maximum: 1, description: 'Seeded per-fragment multiplier range around one.' },
      seed: { type: 'integer', minimum: 0, maximum: 4294967295, description: 'Unsigned seed for repeatable fragment variation.' },
    },
  },
  fragmentCount: { type: 'integer', minimum: 2, maximum: 100, description: 'Requested Voronoi cell count. Concave or holed intersections may realize additional disconnected fragment bodies; no filled region is silently dropped.' },
  seed: { type: 'integer', minimum: 0, maximum: 4294967295, description: 'Unsigned deterministic random seed.' },
  generationId: { type: 'string', minLength: 1, maxLength: 110, pattern: '^[A-Za-z0-9_-]+$', description: 'Unique stable ASCII topology prefix. Generated fragment layer ids append -fragment-N and remain valid portable scene ids.' },
  cluster: {
    type: 'object', additionalProperties: false,
    description: 'Optional FRACTURE2 bonded cluster. Presence starts all fragments as compound connected components. Contact load breaks shared-boundary bonds, then components split with mass/centre/momentum checks. Cannot be combined with artistic explosion.',
    properties: {
      graphId: { type: 'string', minLength: 1, maxLength: 96, pattern: '^[A-Za-z0-9_-]+$', description: 'Stable graph prefix; defaults to <generationId>-cluster.' },
      defaults: {
        type: 'object', additionalProperties: false,
        description: 'Automatic shared-boundary bond material. Omitted fields use the editor defaults.',
        properties: {
          impulseStrength: { type: 'number', exclusiveMinimum: 0, description: 'One-tick solver contact load that immediately breaks a bond; default 40.' },
          damageThreshold: { type: 'number', exclusiveMinimum: 0, description: 'Accumulated scalar damage that breaks a bond; default 80.' },
          damageDecayPerSecond: { type: 'number', minimum: 0, description: 'Non-healing damage reduction per second; default 0.' },
          relativeNormalSpeedScale: { type: 'number', minimum: 0, description: 'Contact normal speed contribution to bond load; default 0.1.' },
          variation: { type: 'number', minimum: 0, maximum: 1, description: 'Seeded per-bond strength/toughness variation around one; default 0.1.' },
          seed: { type: 'integer', minimum: 0, maximum: 4294967295, description: 'Bond variation seed; defaults to the fracture seed.' },
        },
      },
      overrides: {
        type: 'array', maxItems: 1024,
        description: 'Optional unordered fragment-pair overrides. Generated fragment ids are <generationId>-fragment-N. mode=disabled removes an automatic bond; mode=manual may add a non-adjacent bond.',
        items: {
          type: 'object', additionalProperties: false, required: ['fragmentAId', 'fragmentBId'],
          properties: {
            fragmentAId: { type: 'string', minLength: 1, maxLength: 128, description: 'First stable fragment ID of the unordered pair.' },
            fragmentBId: { type: 'string', minLength: 1, maxLength: 128, description: 'Second stable fragment ID of the unordered pair.' },
            mode: { type: 'string', enum: ['auto', 'disabled', 'manual'], description: 'Keep, disable or add the bond between this pair.' },
            impulseStrength: { type: 'number', exclusiveMinimum: 0, description: 'Override the one-tick contact load threshold for this bond.' },
            damageThreshold: { type: 'number', exclusiveMinimum: 0, description: 'Override the accumulated damage threshold for this bond.' },
            damageDecayPerSecond: { type: 'number', minimum: 0, description: 'Override damage reduction per second for this bond.' },
            relativeNormalSpeedScale: { type: 'number', minimum: 0, description: 'Override how relative normal contact speed contributes to bond load.' },
            unbreakable: { type: 'boolean', description: 'Prevent contact damage from breaking this bond.' },
          },
        },
      },
      forcedBreaks: {
        type: 'array', maxItems: 1024,
        description: 'Optional fixed-tick bond breaks. timeMs is simulation-local and must align to stepHz; source=user records an explicit Break at playhead action.',
        items: {
          type: 'object', additionalProperties: false, required: ['bondId', 'timeMs', 'source'],
          properties: {
            bondId: { type: 'string', minLength: 1, maxLength: 160, description: 'Stable bond ID from the prepared generation.' },
            timeMs: { type: 'number', exclusiveMinimum: 0 },
            source: { type: 'string', enum: ['timeline', 'user'], description: 'Provenance for the authored break or damage reset.' },
          },
        },
      },
      damageResets: {
        type: 'array', maxItems: 1024,
        description: 'Optional fixed-tick accumulated-damage resets. Omit bondId to reset the complete graph; timeMs is simulation-local and aligned to stepHz.',
        items: {
          type: 'object', additionalProperties: false, required: ['timeMs', 'source'],
          properties: {
            bondId: { type: 'string', minLength: 1, maxLength: 160, description: 'Stable bond ID from the prepared generation.' },
            timeMs: { type: 'number', exclusiveMinimum: 0 },
            source: { type: 'string', enum: ['timeline', 'user'], description: 'Provenance for the authored break or damage reset.' },
          },
        },
      },
    },
  },
  secondary: {
    type: 'object', additionalProperties: false,
    description: 'Optional FRACTURE3 precomputed child generation. It replaces one convex root fragment at a later fixed-time tick. The first slice supports one child generation, convex roots, and cannot be combined with impact or a bonded root cluster.',
    required: ['parentFragmentIndex', 'fractureTimeMs', 'fragmentCount', 'seed'],
    properties: {
      parentFragmentIndex: { type: 'integer', minimum: 0, maximum: 99, description: 'Zero-based root fragment index selected as the child source.' },
      fractureTimeMs: { type: 'number', exclusiveMinimum: 0, description: 'Simulation-local child event time on an interior fixed tick after the root event.' },
      fragmentCount: { type: 'integer', minimum: 2, maximum: 100, description: 'Requested child Voronoi fragment count.' },
      seed: { type: 'integer', minimum: 0, maximum: 4294967295, description: 'Unsigned deterministic child-generation seed.' },
      generationId: { type: 'string', minLength: 1, maxLength: 110, pattern: '^[A-Za-z0-9_-]+$', description: 'Stable child topology prefix. Omit for <root>-g1-p<index>.' },
      budgets: {
        type: 'object', additionalProperties: false,
        description: 'Optional admission limits measured from both realized generation manifests before solver allocation.',
        properties: {
          maxDepth: { type: 'integer', minimum: 1, maximum: 8, description: 'Maximum hierarchy depth; this first slice realizes depth 1.' },
          maxGenerations: { type: 'integer', minimum: 1, maximum: 32, description: 'Maximum total generation count; root plus child requires 2.' },
          maxFragments: { type: 'integer', minimum: 1, maximum: 4096, description: 'Maximum realized fragments across the hierarchy.' },
          maxTriangles: { type: 'integer', minimum: 1, maximum: 65536, description: 'Maximum realized render triangles across the hierarchy.' },
          maxPortableBytes: { type: 'integer', minimum: 1, maximum: 67108864, description: 'Maximum UTF-8 JSON bytes for realized generation manifests.' },
        },
      },
    },
  },
  recordId: { type: 'string', minLength: 1, maxLength: 256, description: 'Optional unique persisted bake ownership id.' },
  replaceRecordId: { type: 'string', minLength: 1, maxLength: 256, description: 'Existing fracture bake record to replace atomically. Its generated layers/topology remain until commit; cannot combine with recordId.' },
  replaceEdited: { type: 'boolean', description: 'Direct bake only: true explicitly permits replacing edited/legacy owned output. Default false refuses hash conflicts. Persistent jobs choose this on commit_bake_job.' },
  stepHz: { type: 'number', minimum: 1, maximum: 240, description: 'Fixed solver ticks per second; defaults to 120.' },
  sampleFps: { type: 'number', minimum: 1, maximum: 120, description: 'Editable output key samples per second; defaults to 30 and must align with stepHz.' },
  pixelsPerMeter: { type: 'number', exclusiveMinimum: 0, maximum: 10000, description: 'Composition pixels per physics metre; defaults to 100.' },
  gravity,
  material: rigidMaterial,
  initialVelocityPxPerSecond: rigidVelocity,
  initialAngularVelocityDegPerSecond: { type: 'number', description: 'Source initial clockwise degrees per second; defaults to zero.' },
}
const bakeJobId = {
  type: 'string', pattern: '^bake-[A-Za-z0-9_-]{8,120}$',
  description: 'Opaque persistent id returned by a prepare_*_bake call in this MCP client/editor session.',
}

/**
 * Metadata for tools implemented by the broker/editor rather than ActionRegistry.
 * The shared bridge parameter adapter is applied by getToolCatalog. Keep defaults,
 * output fields and limitations synchronized with broker.ts, editor.ts and storage.ts.
 */
export const EXTRA_TOOLS: ToolDefinition[] = [
  ...PARTICLE_TOOLS,
  extra('list_sessions',
    'Find explicitly paired Chorono Desktop sessions. Returns JSON text with sessions: [{id,label,lastSeenAt}]; an empty list means no connected editor. Use an id as sessionId to select a window. This read does not launch or pair the app.', {}, [], true),
  extra('get_capabilities',
    'Discover supported tools, object kinds/property controls, particle preset ids, limits, exports and the SceneAPI reference. Returns this metadata as JSON text without requiring a running editor. Use get_scene for actual project data; verify pairing with list_sessions. summary:true omits large schemas; toolName returns one exact callable schema and batch support.', {
      summary: { type: 'boolean', description: 'Lightweight discovery without full schemas/property groups/script help. Cannot combine true with toolName.' },
      toolName: { type: 'string', description: 'Exact canonical or historical tool name to inspect; no editor operation runs.' },
      ...moduleFilters,
    }, [], true),
  extra('get_handoff_context',
    'Read the selected focus captured by an Agent menu handoff together with the current complete scene and revision. The handoff belongs to one desktop window, expires after ten minutes, and fails if the document or selected target changed. This read does not issue a source-edit readToken; call get_scene before every mutation. Inspect render_preview PNGs and validate_scene to verify results.', {
      handoffId: { type: 'string', minLength: 1, maxLength: 100, description: 'Opaque ID copied by an Agent menu transfer action in this editor window.' },
    }, ['handoffId'], true),
  extra('get_scene',
    'Read the complete scene, revision, selected UI layers, selectedTimelineId and currentTimeMs from a connected editor as JSON text. selected contains primaryLayerId, layerIds and layer identity metadata (id/name/type/address/parentId); full properties remain in scene.layers. Empty lists mean no selection; null or missing means unavailable. Use selection only when relevant to the user request. Returns a one-use readToken for source edits at this revision in this connection, valid five minutes. Reading does not embed temporary blob media; save_project creates a portable file.', {}, [], true),
  extra('run_script',
    'Build editable layers and animation with synchronous SceneAPI JavaScript in isolated QuickJS, with no Node, DOM, network, imports or filesystem. Failure discards all edits. Returns JSON text with scene summaries, logs and commandCount; a commit also returns revision. dryRun adds planId and a new plan-bound readToken/revision without editing; use apply_script_plan to commit it. Use batch_actions for native tool calls.', {
      code: { type: 'string', maxLength: LIMITS.scriptBytes, description: 'Synchronous authoring code using the documented scene API in chorono://scripting. Maximum 128 KiB; execution is limited to 2 seconds and a 32 MiB isolated heap.' },
      dryRun: { type: 'boolean', description: 'Default false. If true, prepare a plan valid for five minutes in this session, returning planId and the unchanged revision. Does not apply edits.' },
    }, ['code']),
  extra('apply_script_plan',
    'Commit the exact scene prepared by run_script dryRun, preserving its generated ids without executing code again. Requires the same editor and unchanged scene revision; expired, consumed or foreign plans fail. Successful plans are consumed. Returns JSON text with revision, scene summaries, logs and commandCount; use run_script to prepare a new plan.', {
      planId: { type: 'string', description: 'Unconsumed planId returned by run_script dryRun in this editor session within the last five minutes.' },
    }, ['planId']),
  ...SPLINE_TOOLS, ...FRACTURE_TOOLS, ...RIG_WRITES, RIG_DIAGNOSTICS, ...MODEL_RIG_TOOLS, ...characterTools, ...imageTools, ...textureTools, ...materialTools,
  extra('batch_actions',
    'Apply ordered native scene actions atomically as one undo step. Later actions see earlier changes; any failure discards the batch. Returns JSON text with revision, composition, layer/timeline summaries and addedLayerIds. Supports ActionRegistry mutations only, not scripts, reads, playback or file tools; use run_script for procedural authoring.', {
      actions: {
        type: 'array', minItems: 1, maxItems: 100,
        description: 'One to 100 ordered native mutations; put sessionId, expectedRevision, readToken and requestId on the outer batch, not individual actions.',
        items: {
          type: 'object', required: ['name', 'arguments'], additionalProperties: false,
          properties: {
            name: { type: 'string', description: 'Native mutation tool name, for example create_object or set_keyframes.' },
            arguments: { type: 'object', description: 'Arguments matching the named tool input schema. References may use ids created earlier in this batch.' },
          },
        },
      },
    }, ['actions']),
  extra('render_preview',
    'Inspect an actual PNG frame from a connected editor without changing the scene. Returns an MCP image plus JSON text with revision, width, height and timeMs. With no time/timelines/parameters, captures the live runtime state. For a timed or parameter-overridden state-machine frame specify timelineIds. Use evaluate_frame for values; it cannot prove visual quality. Oversized previews fail.', {
      timeMs, timelineIds,
      width: { type: 'integer', minimum: 16, maximum: 2048, description: 'Output width in pixels; aspect ratio is preserved. Default min(1280, composition.width). Output is limited to 4,194,304 pixels; source composition to 16,777,216 pixels.' },
      parameters, profile:renderProfile,
    }, [], true),
  extra('export_model3d_glb','Inspect the current 3D pose, units, installed formats and GLB losses. Only write:true creates a self-contained GLB in exports.',{
    ownerId:{type:'string',minLength:1,maxLength:128,description:'Source 3D layer or project scene ID.'},
    timeMs:{...timeMs,description:'Pose time in milliseconds, default zero.'},
    format:{type:'string',minLength:1,maxLength:25,description:'Require this installed format during preflight. Automated output supports glb.'},
    write:{type:'boolean',description:'Write and verify the embedded GLB. Defaults to inspection only.'},
    name:{type:'string',pattern:'^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$',description:'New GLB base name.'},
  },['ownerId']),
  extra('list_model3d_render_jobs','List current Desktop renders started by this connection in the active document. Does not download images.',{},[],true),
  extra('export_model3d_layers','Export original CPU or GPU layers and identity tables to a verified ZIP in exports. Limit 30 MiB per request.',{
    jobId:outputOptions.jobId, expectedOutputRevision:outputOptions.expectedOutputRevision,
    passes:{...renderOptions.passes,description:'Select one or more completed layers. Beauty is optional.'},
    from:{type:'integer',minimum:0,maximum:1799,description:'First output frame, zero based.'},
    count:{type:'integer',minimum:1,maximum:1800,description:'Frame count. Defaults to one.'},
    name:{type:'string',pattern:'^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$',description:'New archive base name.'},
  },['jobId','expectedOutputRevision','passes']),
  extra('start_model3d_render',
    'Render a Model3D layer or project scene. CPU PNG and explicit camera, scope or animation options use the Desktop queue. Other stills use the local Render service. Uses saved settings unless supplied. Poll get_model3d_render_job with the returned jobId.', {
      ...renderOptions,
      checkOnly: { type: 'boolean', description: 'Validate PNG options and return supported layers, byte estimates and host capacity when available without queueing a job.' },
      layerId: { type: 'string', minLength: 1, description: 'Model3D layer ID or projectModelScenes ID, as returned by get_scene.' },
      timeMs: { type: 'number', minimum: 0, description: 'Composition milliseconds for a boxed layer (playhead default), model-local milliseconds for a project 3D scene (0 default).' },
      name: exportName,
      settings: { type: 'object', description: 'Optional complete Chorono Render settings object. Omit to use this 3D layer’s saved Render panel settings or defaults.', additionalProperties: false, required: ['device', 'shader', 'antiAliasing', 'width', 'height', 'format', 'samples', 'threads', 'pbrProfile', 'pbrExposure', 'pbrAmbient', 'pbrDirectional', 'pbrEnvironment', 'toonProfile'], properties: {
        device: { type: 'string', enum: ['cpu', 'gpu'], description: 'Device used by the renderer for this output.' }, shader: { type: 'string', enum: ['pbr', 'toon'], description: 'Physically based or toon shading.' }, antiAliasing: { type: 'string', enum: ['standard', 'high'], description: 'Standard or high anti-aliasing quality.' },
        width: { type: 'integer', minimum: 32, maximum: 2048 }, height: { type: 'integer', minimum: 32, maximum: 2048 }, format: { type: 'string', enum: ['png', 'jpeg', 'webp'], description: 'File encoding for the rendered image.' },
        samples: { type: 'integer', minimum: 1, maximum: 256, description: 'Camera samples used by applicable output modes.' }, threads: { type: 'integer', minimum: 0, maximum: 256, description: 'CPU render thread limit, or zero for the renderer default.' }, pbrProfile: { type: 'string', enum: ['balanced', 'legacy'], description: 'Lighting profile for physically based output.' },
        transport:{type:'object',description:'Desktop CPU PBR transport v2. Uses saved HDR or scene lights only. Excludes gi and toonGI.',additionalProperties:false,
          required:['version','maxBounces','environmentSamples','lightSamples','denoise','guides','sobol'],properties:{
            version:{const:2,description:'CPU transport revision.'}, maxBounces:{type:'integer',minimum:0,maximum:4,description:'Additional scattering surfaces.'},
            environmentSamples:{type:'integer',minimum:1,maximum:64,description:'HDR samples per hit.'},
            lightSamples:{type:'integer',minimum:1,maximum:64,description:'Samples per rectangular emitter.'},
            denoise:{type:'number',minimum:0,maximum:1,description:'Full-frame OIDN strength or zero to disable.'},
            guides:{type:'string',enum:['none','preview','prefilter'],description:'Color only, noisy or prefiltered albedo and normal.'},
            adaptive:{type:'boolean',description:'Four independent pilots choose up to four times the base samples before the optional glossy minimum.'},
            temporal:{type:'boolean',description:'Reuse denoised CPU PBR surfaces within each shot. Requires positive denoise strength, a compatible runtime and at most 2048 pixels per axis.'},
            glossyMinSamples:{type:'integer',minimum:1,maximum:4096,description:'Requires adaptive sampling. Minimum samples for roughness ≤ 0.2, even above the fourfold limit.'},
            sobol:{type:'boolean',description:'Enable Owen-scrambled Sobol lighting samples.'},
            contact:{type:'object',additionalProperties:false,required:['instanceId','nodeId','slotId','strength'],description:'Extra indirect diffuse shading from one imported occlusion map.',properties:{
              instanceId:{type:'string',minLength:1,maxLength:512,description:'Imported model instance.'},
              nodeId:{type:'string',minLength:1,maxLength:512,description:'Mesh owner node.'},
              slotId:{type:'string',minLength:1,maxLength:512,description:'Saved material slot.'},
              strength:{type:'number',minimum:0,maximum:1,description:'Contact correction gain.'}}}}},
        toonFinish:{type:'object',description:'Local Desktop CPU Toon. Requires at least two samples. GI controls require Diffuse GI.',additionalProperties:false,
          required:['version','look','shadowWidthPx','outline','normalBlend','terminator','giSamples','denoise','giHistory'],properties:{
            version:{description:'Toon finish schema revision.',const:1},look:{description:'Scene lighting or a temporary soft cel studio override.',type:'string',enum:['authored','studio']},shadowWidthPx:{description:'Full transition width in output pixels.',type:'number',minimum:1,maximum:2},
            compactBeauty:{description:'Keep PNG without linear RAW for Beauty with optional alpha or mask. Data layers always retain RAW.',type:'boolean'},
            outline:{description:'Use adaptive contour sampling.',type:'boolean'},normalBlend:{description:'Smoothing weight for the key light.',type:'number',minimum:0,maximum:1},terminator:{description:'Correct direct diffuse terminators.',type:'boolean'},
            giSamples:{description:'Path budget per pixel. Zero disables additional paths.',type:'integer',minimum:0,maximum:32,not:{const:1}},denoise:{description:'Edge-aware diffuse filter strength.',type:'number',minimum:0,maximum:1},giHistory:{description:'Reprojected variance weight for stabilized sequences.',type:'number',minimum:0,maximum:.8}}},
        history:{type:'object',description:'Desktop CPU Toon temporal ink. Omit for independent frames.',additionalProperties:false,
          required:['version','method','weight','relativeDepth','normalDegrees'],properties:{
            version:{description:'Temporal ink settings version.',const:1},method:{description:'Reproject contour coverage between successive frames.',const:'ink-coverage'},weight:{description:'Maximum fraction of prior coverage retained.',type:'number',minimum:0,maximum:.95},
            relativeDepth:{description:'Relative depth tolerance for accepting history.',type:'number',minimum:0,maximum:.1},normalDegrees:{description:'Maximum surface normal angle difference in degrees.',type:'number',minimum:0,maximum:90}}},
        gi: { type:'object', description:'CPU Diffuse GI v1. One path per camera sample. Omit when using toonGI.', additionalProperties:false,
          required:['version','enabled','bounces','intensity','colorBleed','toonCap','seed'], properties:{
            version:{const:1,description:'Diffuse contract version.'},enabled:{const:true,description:'Enable CPU diffuse transport.'},
            bounces:{type:'integer',minimum:1,maximum:4,description:'Maximum diffuse path length.'},
            intensity:{type:'number',minimum:0,maximum:3,description:'Linear fill gain.'},
            colorBleed:{type:'number',minimum:0,maximum:1,description:'Reflected saturation.'},
            toonCap:{type:'number',minimum:0,maximum:2,description:'Toon luminance limit. Use 0.15 for PBR.'},
            seed:{type:'integer',minimum:0,maximum:4294967295,description:'Indirect path seed, independent of camera AA.'} } },
        toonGI: { type: 'object', description: 'One diffuse bounce on CPU Toon or WebGL2 Toon (ramp v3 or geometry v4). WebGL2 uses CPU probes for each frame.', additionalProperties: false,
          required: ['enabled', 'quality', 'strength'], properties: { enabled: { type: 'boolean', description: 'Enable indirect light for supported Toon output profiles.' },
            quality: { type: 'string', enum: ['eco', 'balanced', 'high','reference'], description: 'Eco, Balanced or High for probes. Reference uses CPU Toon only.' },
            reference: {description:'Optional CPU-only controls for the Reference single-bounce integrator.',type:'object',additionalProperties:false,required:['samples','seed','maxDistance','saturation','shadowMix'],
              properties:{samples:{description:'Number of indirect rays sampled per surface point.',type:'integer',minimum:1,maximum:256},seed:{description:'Deterministic seed for the indirect ray sequence.',type:'integer',minimum:0,maximum:4294967295},
                maxDistance:{description:'Maximum length of the indirect ray in scene units.',type:'number',minimum:.001,maximum:1000000},saturation:{description:'Amount of bounced color retained, from grayscale to full color.',type:'number',minimum:0,maximum:1},
                shadowMix:{description:'Indirect light multiplier on the shadow side of the key band.',type:'number',minimum:0,maximum:1}}},
            strength: { type: 'number', minimum: 0, maximum: 12, description: 'Reference 0–4 or probe grid 0.1–12.' } } },
        pbrExposure: { type: 'number', minimum: -6, maximum: 6, description: 'Physically based exposure adjustment in stops.' }, pbrAmbient: { type: 'number', minimum: 0, maximum: 4, description: 'Ambient light strength for physically based output.' }, pbrDirectional: { type: 'number', minimum: 0, maximum: 4, description: 'Directional light strength for physically based output.' }, pbrEnvironment: { type: 'number', minimum: 0, maximum: 4, description: 'Environment lighting strength for physically based output.' }, toonProfile: { type: 'string', enum: ['linear', 'geometry', 'ramp', 'material', 'legacy'], description: 'Toon shading profile used for compatible output modes.' },
      } },
    }, ['layerId']),
  extra('apply_model3d_render', 'Use a completed Desktop frame or sequence with optional coverage, or restore Live Preview in the original 2D box. Add, edit or remove Export clips with expectedOutputRevision. Does not alter the original PNG.', outputOptions, ['jobId','operation']),
  extra('get_model3d_render_job', 'Read the status of a Chorono Render job started by this MCP connection. The first completed Desktop still read saves one verified PNG in exports. Stills return a path, size, SHA-256 and warnings. Desktop sequences return frame counts and shots. This does not modify the scene.', {
    pixel: { type: 'object', additionalProperties: false, required: ['x','y'], description: 'Exact data plane pixel at top-left origin. Requires a CPU data previewPass.',
      properties: { x: { type: 'integer', minimum: 0, maximum: 2047 }, y: { type: 'integer', minimum: 0, maximum: 2047 } } },
    previewPass: { ...renderOptions.passes.items, description: 'Preview a delivered channel. Defaults to Beauty. Supplying this alone selects frame zero.' },
    previewIndex: { type: 'integer', minimum: 0, maximum: 1799, description: 'Request a bounded PNG preview of this completed Desktop frame (zero-based).' },
    jobId: { type: 'string', pattern: '^[a-f0-9-]{36}$', description: 'Job id from start_model3d_render.' },
  }, ['jobId']),
  extra('cancel_model3d_render', 'Cancel a Chorono Render job started by this MCP connection. A finished job remains finished; an active renderer request is aborted. Does not change the scene or remove completed files.', {
    jobId: { type: 'string', pattern: '^[a-f0-9-]{36}$', description: 'Job id from start_model3d_render.' },
  }, ['jobId']),
  extra('render_audio_preview', 'Render an actual stereo WAV preview (up to 10 seconds) through the shared audio mixer. Saves a playable WAV and returns measured peak/RMS/clipping. PNG/evaluate_frame cannot verify audio. Specify timelineIds for state-machine scenes.', { name: exportName, startMs: { type: 'number', minimum: 0, description: 'Mix start time in milliseconds; defaults to zero.' }, durationMs: { type: 'number', exclusiveMinimum: 0, maximum: 10000, description: 'Preview duration in milliseconds; defaults to remaining composition duration capped at 10000.' }, timelineIds, sampleRate: { type: 'integer', enum: [44100, 48000], description: 'Output sample rate in Hz: 44100 or 48000.' } }, [], true),
  extra('export_audio', 'Mix the selected timeline audio to an actual stereo PCM WAV (up to 120 seconds, 24 MB). Applies gain automation, fades, pan and saved master gain. Specify timelineIds for state-machine scenes.', { name: exportName, startMs: { type: 'number', minimum: 0, description: 'Mix start time in milliseconds; defaults to zero.' }, durationMs: { type: 'number', exclusiveMinimum: 0, maximum: 120000, description: 'Export duration in milliseconds; defaults to remaining composition duration capped at 120000.' }, timelineIds, sampleRate: { type: 'integer', enum: [44100, 48000], description: 'Output sample rate in Hz: 44100 or 48000.' } }),
  extra('get_audio_state', 'Read live audio transport, decoded source status, effective source/gain/pan/rate and master meters. Does not mutate playback.', {}, [], true),
  extra('normalize_audio_clip', 'Measure the trimmed source peak and set clip gain to the requested peak dBFS (default -1). Returns actual normalization gain; automation must be removed first.', { layerId: { type: 'string', description: 'Existing audio clip layer id to normalize.' }, targetDbFS: { type: 'number', minimum: -24, maximum: 0, description: 'Target peak in dBFS, from -24 to 0; defaults to -1.' } }, ['layerId']),
  ...projectTools,
  extra('preview_expression_bake', 'Preview conversion of one live Inspector formula into keys. Samples current parameter values, up to 20000 samples. Replaces the last document preview. Inspect resultType and report before apply_expression_bake.', {
    layerId: { type: 'string', minLength: 1, description: 'Existing source layer ID.' },
    path: { type: 'string', minLength: 1, description: 'Layer-relative live formula path, such as size.width.' },
    startMs: { type: 'number', minimum: 0, description: 'Inclusive composition start in milliseconds.' },
    endMs: { type: 'number', minimum: 0, description: 'Inclusive composition end in milliseconds.' },
    fps: { type: 'number', exclusiveMinimum: 0, maximum: 240, description: 'Samples per second.' },
    tolerance: { type: 'number', minimum: 0, maximum: 1, description: 'Fraction of sampled value range. Zero keeps all samples.' },
  }, ['layerId','path','startMs','endMs','fps','tolerance'], true),
  extra('apply_expression_bake', 'Consume a reviewed preview within five minutes. Create one timeline and remove only the sampled formula. Refuse changed source or parameters. One Undo. Fresh get_scene grant required.', {
    previewId: { type: 'string', minLength: 1, description: 'Single-use ID returned by preview_expression_bake.' },
  }, ['previewId']),
  extra('query_scene_explorer',
    'Read Scene Explorer hierarchy in authored order, including IDs, flags, track summaries and world bounds. Returns total, offset and nodes. Edit with scene.explorer in run_script.', {
      search: { type: 'string', maxLength: 1024, description: 'Explorer facets, for example type:rect name:logo -is:hidden.' },
      parentId: { anyOf: [{ type: 'string', minLength: 1, maxLength: 256 }, { type: 'null' }], description: 'Scope to children of this layer. Null means roots. Omit for all.' },
      recursive: { type: 'boolean', description: 'Search all descendants of the specified parent.' },
      includeAncestors: { type: 'boolean', description: 'Keep matched ancestor chains before paging.' },
      timelineId: { type: 'string', minLength: 1, maxLength: 256, description: 'Timeline for animation filters and bounds. Defaults to selected or first.' },
      timeMs: { type: 'number', minimum: 0, maximum: 3600000, description: 'Evaluation time in milliseconds. Defaults to zero.' },
      offset: { type: 'integer', minimum: 0, description: 'Zero-based result offset.' },
      limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Page size. Defaults to 100.' },
    }, [], true),
  selectLayersTool,
  extra('control_playback',
    'Play, pause, stop or seek the connected editor viewport and optionally change timeline selection, isolation or speed. Stop pauses and resets the playhead to zero. Does not create keyframes or an undo step. Returns JSON text with revision, action, selectedTimelineId and timeMs. Use render_preview to inspect pixels or get_runtime for live playback state.', {
      action: { type: 'string', enum: ['play', 'pause', 'stop', 'seek'], description: 'Transport operation. seek uses timeMs; with no timeMs it leaves the playhead unchanged.' },
      timeMs,
      timelineId: { type: 'string', description: 'Existing timeline to select in the UI. Omit to retain the current selection; selection alone does not isolate evaluation.' },
      timelineIds: { type: 'array', items: { type: 'string' }, description: 'Existing timelines to isolate in the live viewport. [] restores all timelines and state-machine control; omission retains current isolation.' },
      speed: { type: 'number', minimum: 0.1, maximum: 4, description: 'Live playback multiplier, 1 = normal speed. Omit to keep the current rate; does not change saved keyframe times.' },
    }, ['action']),
  extra('control_runtime',
    'Set live scene parameters or dispatch a state-machine event for interactive testing. Does not save parameter defaults or create an undo step; use edit_entity for authored data. Returns JSON text with revision and requested parameters/event. Unknown parameters or unavailable machines fail. Changes apply sequentially, so an error can leave earlier live parameter changes applied; inspect get_runtime.', {
      parameters: { type: 'object', description: 'Map of existing scene parameter ids to live values. Omit to leave parameters unchanged; this does not change their authored defaults.' },
      event: { type: 'string', description: 'Event name to dispatch. Requires an active state machine and enables runtime test ticks, even while playback is paused. Restore isolation with control_playback timelineIds:[] if needed.' },
      machineId: { type: 'string', description: 'Target active state-machine id for event dispatch. Omit to use normal runtime event routing.' },
      testMode: { type: 'boolean', description: 'Enable/disable runtime test ticks while paused. Omit to retain the current mode; supplying event always enables it, even with testMode:false.' },
    }),
  extra('get_runtime',
    'Inspect live parameters, state-machine states, active timelines and playback state in a connected editor. Returns JSON text including revision, currentTimeMs, isPlaying and selectedTimelineId plus runtime state. Does not change playback. Use get_scene for authored defaults; use control_runtime to test events and live values.', {}, [], true),
  extra('evaluate_frame',
    'Evaluate animation and runtime wiring without drawing pixels or changing the scene. Returns JSON text with revision, values (target-path overrides) and parameters. Omitting time/timelines/parameters reads the live frame. Timed state-machine evaluation requires timelineIds. Use render_preview for visual inspection; evaluate_at_time only evaluates timeline tracks without runtime wiring.', { timeMs, timelineIds, parameters }, [], true),
  extra('undo',
    'Reverse the most recent undoable scene transaction in the connected editor, including manual edits. A script or native batch is one transaction. An empty undo history leaves the scene/revision unchanged. Returns JSON text with revision and scene summaries. Use redo to reapply; this does not remove files written by save_project or exports.'),
  extra('redo',
    'Reapply the most recently undone scene transaction in the connected editor. Requires an earlier undo; a new scene edit clears redo history. Empty redo history leaves the scene/revision unchanged. Returns JSON text with revision and scene summaries. Use undo to reverse again; this does not rerun scripts or file exports.'),
  extra('save_project',
    'Save a portable .chorono.json project from the connected editor, embedding local blob media. Writes under mcp/projects in the desktop profile; returns JSON text with path, bytes, sha256 and revision. Existing files fail unless overwrite:true. Media packaging/size failures are reported. Use this for later editing/reopening; export_runtime is a player output, not the source project.', {
      name: { ...projectName, description: `${projectName.description} Omit to derive the basename from composition.id.` },
      overwrite: { type: 'boolean', description: 'Default false. True atomically replaces an existing regular project file; symlinks and non-regular targets are refused.' },
    }),
  extra('list_projects',
    'Find saved .chorono.json files under mcp/projects in the desktop profile. Returns JSON text with projects: [{name,bytes,modifiedAt}]; an empty directory returns []. Symlinks/non-regular files are excluded. Requires the local editor server but no paired window. Use load_project with a returned name; this does not list exports.', {}, [], true),
  extra('load_project',
    'Replace the connected editor scene with a saved .chorono.json file from the configured project directory, as one undoable edit. Returns JSON text with revision and scene summaries. Missing, invalid, oversized or symlinked files fail before applying. Use list_projects to find names and save_project to preserve the current scene first; not for importing SVG or runtime JSON.', { name: projectName }, ['name']),
  extra('export_2d', 'Convert one editable timeline or a whole web scene using the desktop converters. Use previewOnly for a compatibility check, byte count, losses and requirements. Writes a new file under exports (24 MiB limit), returning path, hash and report. Unsupported content blocks export. HTML needs a CDN. After Effects needs Chorono Bridge.', {
    name: exportName,
    format: { type: 'string', enum: Object.keys(formatExtensions), description: 'Desktop delivery format. Lottie JSON is vector-only. dotLottie and After Effects packages can include raster media.' },
    timelineId: { type: 'string', minLength: 1, description: 'Editable formats only. Defaults to the first timeline. Specify a timeline for state-machine scenes.' },
    workArea: { type: 'boolean', description: 'Use selected timeline in/out bounds for editable formats. Defaults to the complete timeline.' },
    previewOnly: { type: 'boolean', description: 'Run the converter without writing a file. Check supported, losses, requirements and warnings.' },
  }, ['format']),
  extra('export_runtime',
    'Export validated, optimized runtime JSON for Chorono players from the connected scene, embedding local blob media. The player payload preserves visual layers/visibility, assets, timelines, parameters, wires, state machines and initial state; editor guides, authoring provenance and physics ownership recipes are omitted because committed physics already plays through ordinary tracks. Writes .runtime.json under the configured project directory/exports. Returns JSON text with path, bytes, sha256, revision and warnings; inspect warnings for conversion loss. Existing filenames fail. Use save_project for editable source, export_svg for a vector frame, or export_sequence for raster frames.', { name: exportName }),
  extra('export_svg',
    'Export one vector SVG frame from the connected scene. Writes .svg under mcp/projects/exports in the desktop profile; never overwrites files. Returns JSON text with path, bytes, sha256, revision and warnings. Unsupported layer kinds may be skipped: inspect warnings. Use render_preview for PNG pixels, export_sequence for animation frames, or save_project for the editable source.', {
      name: exportName,
      timeMs: { type: 'number', minimum: 0, description: 'Absolute timeline time in milliseconds for this vector frame. Default 0, independent of the editor playhead.' },
    }),
  extra('export_sequence',
    'Render PNG animation frames into a ZIP from the connected scene, using composition duration/resolution. Writes .zip in the configured project directory/exports without overwriting. Returns JSON text with path, bytes, sha256, revision and warnings. Limited to 300 frames, 4,194,304 pixels/frame and a 24 MiB ZIP; exceeding limits fails. No audio or MP4 encoding. Use render_preview for one frame or save_project for editable source.', {
      ...sequenceRange, name: exportName,
      fps: { type: 'number', minimum: 1, maximum: 60, description: 'Frames per second; defaults to composition.frameRate. Reduce duration, resolution or FPS if export limits are exceeded.' },
      timelineIds, profile:renderProfile,
    }),
  extra('bake_rigid_bodies',
    'Run the deterministic Matter.js fixed-step solver for supported root rectangle layers and publish ordinary transform tracks plus a versioned rigid-bake ownership record as one undoable scene transaction. Dense solver samples and runtime objects are not stored in scene JSON. Prefer prepare_rigid_body_bake plus status/preview/commit when the result must be reviewed or cancelled.',
    rigidBakeProperties, ['timelineId', 'durationMs', 'bodies']),
  extra('bake_voronoi_fracture',
    'Generate deterministic Voronoi fracture for a supported closed shape/spline, fixed-topology Mesh2D or image rectangle; trigger the root by fixed time or qualifying impact; optionally use one-shot artistic explosion, a FRACTURE2 bonded compound cluster, or one FRACTURE3 precomputed convex child generation. Recursive input records stable lineage and enforces realized depth/generation/fragment/triangle/byte budgets before simulation. Cluster contact load breaks bonds and rebuilds connected components. Concave, holed or multi-ring roots publish connected Mesh2D fragments with compound colliders. Prefer prepare_voronoi_fracture_bake for review or cancellation.',
    voronoiBakeProperties, ['sourceLayerId', 'timelineId', 'durationMs', 'fragmentCount', 'seed', 'generationId']),
  extra('prepare_dynamic_mesh_bake',
    'Prepare a Dynamic Mesh contact atlas through the document job. Preview reports sampled grayscale coverage at composition time. Commit attaches the contact asset to the selected modifier; the authored layers remain editable.',
    { layerId: { type: 'string', description: 'The receiving flat Mesh2D layer.' },
      modifierId: { type: 'string', description: 'Stable ID of the enabled Dynamic Mesh modifier on the receiving layer.' } }, ['layerId', 'modifierId']),
  extra('prepare_physics_simulation_bake',
    'Prepare the saved Rope, Cloth, Liquid or Smoke source using the Physics panel job. Returns a jobId for status, bounded preview at simulation-local milliseconds and explicit commit; the Metaball and Flame look use the published Liquid or Smoke cache.',
    simulationFamilyBakeProperties, ['family', 'id']),
  extra('prepare_physics_world_bake',
    'Start the saved Physics Scene with authored bodies, timing and environment helper membership. Requires a fresh source read. Returns a jobId for status, preview, cancel, discard and commit_bake_job.',
    {}),
  extra('prepare_rigid_body_bake',
    'Start a persistent rigid-body Worker preview without changing scene JSON or undo history. Requires a fresh get_scene revision/readToken to bind the prepared source. Returns immediately with bakeJob.jobId; poll get_bake_job, inspect preview_bake_job, then commit_bake_job with a new source read, or cancel/discard it.',
    rigidBakeProperties, ['timelineId', 'durationMs', 'bodies']),
  extra('prepare_voronoi_fracture_bake',
    'Start a persistent deterministic Voronoi/rigid Worker preview. It retains root time/impact, optional artistic explosion or bonded cluster, and optional FRACTURE3 one-child fixed-time recursion with lineage/resource budgets. Recursive preview exposes both topology events and merged parent visibility; no fragments or tracks are created before commit. Concave roots retain compound topology, while the first recursive child slice requires a convex root and cannot combine with impact or a bonded cluster. Requires a fresh get_scene revision/readToken.',
    voronoiBakeProperties, ['sourceLayerId', 'timelineId', 'durationMs', 'fragmentCount', 'seed', 'generationId']),
  extra('get_bake_job',
    'Read one persistent bake job status, monotonic progress, retained report and source-stale diagnostics. The job belongs to the MCP client/editor session that prepared it. This does not change scene source or playback.',
    { jobId: bakeJobId }, ['jobId'], true),
  extra('preview_bake_job',
    'Sample one ready physics preview at local simulation time without changing scene source, playback or undo. Returns the requested bake family’s poses, contact atlas coverage, mesh positions, Liquid mass or Smoke field summary.', {
      jobId: bakeJobId,
      timeMs: { type: 'number', minimum: 0, description: 'Simulation-local preview time in milliseconds; clamped to the prepared duration. Omit to use the fracture event or a representative early frame.' },
    }, ['jobId'], true),
  extra('cancel_bake_job',
    'Request cooperative cancellation for a queued/running persistent bake. It never removes committed scene data. Status remains queryable until discard_bake_job releases the record.',
    { jobId: bakeJobId }, ['jobId']),
  extra('discard_bake_job',
    'Release a persistent bake job and any unpublished dense preview buffers. This does not undo a completed scene commit and the job id becomes invalid.',
    { jobId: bakeJobId }, ['jobId']),
  extra('inspect_physics_bake',
    'Inspect one committed rigid/fracture bake without mutation. Reports current/edited/incomplete/legacy ownership, source state and exact hash/identity issues. Fracture records report topology events and exact-event render/collider quality. Recursive records include generation lineage plus admitted/used depth, generation, fragment, triangle and byte budgets. Bonded records include graph/material and break/split actions. Read this before Clear or Re-bake.',
    { recordId: { type: 'string', minLength: 1, maxLength: 256, description: 'Persisted rigid bake record id from get_scene.' } }, ['recordId'], true),
  extra('clear_physics_bake',
    'Remove only the tracks, fragment layers, topology and timeline memberships owned by one committed bake as one undoable edit. Default refuses edited, incomplete or legacy output. Set discardEdited:true only after explicitly deciding to delete those edits; ambiguous duplicate targets still refuse.', {
      recordId: { type: 'string', minLength: 1, maxLength: 256, description: 'Persisted rigid bake record id to clear.' },
      discardEdited: { type: 'boolean', description: 'Default false. True explicitly deletes remaining edited/legacy bake-owned output; duplicate target/layer ids still refuse.' },
    }, ['recordId']),
  extra('commit_bake_job',
    'Publish one ready, reviewed bake preview as ordinary editable tracks and provenance in a single undoable source edit. A replacement defaults to preserving edited output and refuses hash conflicts; set replaceEdited:true only for an explicit destructive Replace choice. Read get_scene immediately before commit and pass its expectedRevision/readToken.',
    { jobId: bakeJobId, replaceEdited: { type: 'boolean', description: 'Default false. True explicitly replaces edited/legacy output for a job prepared with replaceRecordId.' } }, ['jobId']),
  extra('render_2d',
    'Render a PNG, numbered PNG archive or video. Desktop supports MP4/MOV with H.264 or HEVC and WebM/VP9. Explicit profiles require support and never fall back. Choose authored timelines for a state machine. Use owned renderJobIds for a retained 3D output. Writes under exports without changing the scene.', {
      encodingMethod:{type:'string',enum:['saved','direct'],description:'Desktop 2D file delivery. saved retains verified PNGs for retries. direct sends RGBA to one encoder without recovery. Requires a video container.'},
      measurePerformance:{type:'boolean',description:'With previewOnly and encodingMethod, time disposable first, middle and final samples through the selected encoder.'},
      repairFromFrame:{type:'integer',minimum:1,maximum:MOVIE_FRAMES,description:'For saved files, regenerate this one-based output frame and its suffix.'},
      container: {type:'string',enum:['mp4','mov','webm','png-sequence'],description:'Video delivery container or numbered PNG archive. Explicit video profiles require Desktop. Omit for legacy auto behavior.'},
      codec:{type:'string',enum:['h264','hevc','vp9'],description:'Video encoder. h264 or hevc for MP4/MOV, vp9 for WebM.'},
      quality:{type:'string',enum:['compact','balanced','high'],description:'Video compression quality, exclusive with bitrateKbps. Default balanced.'},
      bitrateKbps:{type:'integer',minimum:100,maximum:100000,description:'Target video bitrate in kilobits per second instead of a quality preset.'},
      includeAudio:{type:'boolean',description:'Include a stereo mix of authored audio layers. Requires a non-silent mix and a supported video container.'},
      sampleRate:{type:'integer',enum:[44100,48000],description:'Stereo sample rate in Hz with includeAudio. Default 48000. WebM requires 48000.'},
      ...sequenceRange,
      renderJobIds:{type:'array',minItems:1,maxItems:32,uniqueItems:true,items:{type:'string',pattern:'^[a-f0-9-]{36}$',description:'Owned Desktop job ID.'},description:'Retained output jobs, including any mask dependencies. Supply renderSource and expectedOutputRevision. No 2D audio.'},
      renderSource:{type:'string',enum:['original','layer','composition'],description:'Original single job, selected clip layer, or visible composition. All sampled jobs must belong to this connection.'},
      renderClipId:{type:'string',minLength:1,maxLength:100,description:'For layer delivery, a clip ID from the first job identifying the layer to isolate.'},
      expectedOutputRevision:{type:'string',minLength:1,maxLength:128,description:'Required for retained output. Read outputRevision with get_model3d_render_job before exporting.'},
      name: { ...exportName, description: 'Optional local output basename and Chorono Render title. No path components; existing local files are never overwritten.' },
      intent: { type: 'string', enum: ['still', 'video'], description: 'still renders one frame at timeMs; video samples the requested range or the full composition.' },
      backend: { type: 'string', enum: ['auto', 'chorono', 'builtin'], description: 'auto (default) uses the available render backend by intent. builtin requests local PNG/ZIP. chorono requires the legacy companion on the web and uses the installed encoder in desktop.' },
      timeMs: { type: 'number', minimum: 0, description: 'Still-frame composition time in milliseconds; defaults to the current editor playhead. Ignored for video.' },
      fps: { type: 'number', minimum: 1, maximum: 60, description: 'Sampling frame rate; defaults to composition.frameRate. Used for video and recorded with transferred stills.' },
      scale: { type: 'number', minimum: 1, maximum: 4, description: 'Integer-like output resolution multiplier from 1 to 4; dimensions and memory limits still apply.' },
      background: { type: 'string', enum: ['scene', 'transparent'], description: 'Use the saved scene background or preserve PNG alpha. MP4 finishing composites transparent pixels on black.' },
      timelineIds, profile:renderProfile,
    }, ['intent']),
  extra('create_model3d_scene',
    'Create an empty standalone 3D scene in the connected project using the same portable glTF baseline as the desktop editor. Returns addedProjectModelSceneIds. Requires a fresh scene read.', {
      name: { type: 'string', minLength: 1, maxLength: 80, description: 'Unique project 3D scene name.' },
    }, ['name']),
  extra('import_asset',
    'Import supplied base64 file bytes through the editor import pipeline as one undoable scene edit, including a self-contained GLB 2 or glTF 2 model. Returns JSON text with revision, scene summaries and addedLayerIds; parser/validation errors do not commit. No arbitrary local path or server-side URL fetch is accepted. Use list_assets to reuse existing assets; load_project restores a saved Chorono project.', {
      name: { type: 'string', description: 'Source filename including extension, for example logo.png. Used by the import pipeline; not a local filesystem path.' },
      timelineId: { type: 'string', description: 'For audio placement, target timeline id; defaults to the selected timeline.' },
      startMs: { type: 'number', minimum: 0, description: 'For audio placement, start time in milliseconds; defaults to the current playhead.' },
      projectSceneName: { type: 'string', minLength: 1, maxLength: 80, description: 'For GLB/self-contained glTF, create a standalone project 3D scene with this name instead of a boxed layer. Returns addedProjectModelSceneIds.' },
      mimeType: { type: 'string', description: 'MIME type matching the supplied bytes, for example image/png or image/svg+xml.' },
      data: { type: 'string', maxLength: 4 * Math.ceil(MAX_MODEL_BYTES / 3), description: 'Raw base64-encoded file bytes, without a data: URL prefix. Encoded limit permits a 16 MiB raw GLB/glTF source; each format has its own native admission rules.' },
    }, ['name', 'mimeType', 'data']),
  extra('validate_scene',
    'Check the connected scene structure and runtime-export compatibility without changing the scene or writing files. Returns JSON text with revision, valid and warnings or errors; structural validation failures return a tool error. Use before export_runtime; validation does not inspect rendered appearance, so use render_preview for visual quality.', {}, [], true),
]
