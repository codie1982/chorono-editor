import { extra } from '../tools/extraTool'
import { FRACTURE_MAX_POINT_GUIDES } from '../../fracture/FractureVariableDistribution'

export const PREPARE_FRACTURE = 'prepare_fracture_geometry'
export const APPLY_FRACTURE = 'apply_fracture_geometry'
export const DISCARD_FRACTURE = 'discard_fracture_geometry'
export const INSPECT_FRACTURE = 'inspect_fracture_geometry'
export const PREPARE_APPLIED_FRACTURE_BAKE = 'prepare_applied_fracture_bake'

type Schema = Record<string, unknown>
const object = (properties: Schema, required = Object.keys(properties)) => ({ type: 'object', additionalProperties: false, properties, required })
const value = (description: string, limits: Schema = {}) => ({ type: 'number', description, ...limits })
const integer = (minimum: number, maximum: number, description: string) => ({ type: 'integer', minimum, maximum, description })
const named = (description: string) => ({ type: 'string', minLength: 1, maxLength: 128, description })
const version = { const: 1, description: 'Source options version.' }
const seed = integer(0, 0xffffffff, 'Unsigned deterministic seed.')
const positive = { exclusiveMinimum: 0 }
const ratio = { minimum: 0, maximum: 1 }
const targetSize = value('Target equivalent square side in source-local px.', { minimum: 1, maximum: 100000 })
const generationId = named('Stable fracture generation ID from Preview or source.')
const planId = named('Unconsumed plan ID from prepare_fracture_geometry.')

const pointGuide = object({ helperId: named('Existing Point helper ID from editorGuides.'),
  radiusPx: value('Point influence radius in composition px.', { ...positive, maximum: 100000 }),
  strength: value('Normalized guide strength.', ratio),
  falloff: value('Radial influence exponent; default 2.', { minimum: .25, maximum: 8 }),
}, ['helperId', 'radiusPx', 'strength'])
const distribution = { description: 'Native uniform or variable cell distribution.', oneOf: [
  object({ kind: { const: 'uniform', description: 'Sample sites with uniform density.' } }),
  object({ schemaVersion: version, kind: { const: 'variable', description: 'Vary site density with target sizes and available guides.' },
    sizing: { enum: ['count', 'targetSize'], description: 'Use the requested count or derive the count from target sizes.' },
    minSizePx: targetSize, maxSizePx: targetSize, guides: { type: 'array', maxItems: FRACTURE_MAX_POINT_GUIDES, items: pointGuide, description: 'Point helpers that modify site density within their influence radii.' },
  }),
] }
const splineGuide = object({ schemaVersion: version, layerId: named('An existing Spline layer ID.'),
  contourId: named('An open contour from the guide Spline.'),
  mode: { enum: ['density', 'cut'], description: 'Variable-site density or an actual boundary cut.' },
  startSizePx: targetSize, endSizePx: targetSize,
  influenceWidthPx: value('Maximum influence distance in composition px.', { minimum: 1, maximum: 100000 }),
  reverse: { type: 'boolean', description: 'Swap density direction along the guide.' },
  noise: { ...object({ amplitudePx: value('Normal displacement in composition px.', { minimum: 0, maximum: 100000 }),
    frequency: value('Noise frequency per 100 composition px.', { minimum: .01, maximum: 100 }), seed }),
    description: 'Optional deterministic displacement normal to the open Spline.' },
}, ['schemaVersion', 'layerId', 'contourId', 'mode', 'startSizePx', 'endSizePx', 'influenceWidthPx', 'reverse'])
const patternProperties = { schemaVersion: version, angleDeg: value('Clockwise source-local degrees.') }
const pattern = { description: 'Native deterministic fracture pattern. Omit for Voronoi.', oneOf: [
  object({ ...patternProperties, kind: { enum: ['grid', 'brick'], description: 'Regular grid or staggered brick cells.' },
    rows: integer(1, 100, 'Grid/Brick row count.'), columns: integer(1, 100, 'Grid/Brick column count.') }),
  object({ ...patternProperties, kind: { const: 'angled', description: 'Parallel strips oriented at the chosen angle.' }, bands: integer(2, 100, 'Angled strip count.') }),
  object({ ...patternProperties, kind: { const: 'wood', description: 'Elongated cells oriented along the chosen grain.' }, count: integer(2, 100, 'Directional cell count.'),
    stretch: value('Aspect elongation along the grain.', { minimum: 1, maximum: 16 }) }),
  object({ ...patternProperties, kind: { const: 'glass', description: 'Radial cells spread around a common center.' }, spokes: integer(3, 64, 'Radial crack ray count.'),
    center: { ...object({ helperId: named('Existing Point helper ID for the radial origin.') }),
      description: 'Optional Point guide for the center of the glass pattern.' },
  }, ['schemaVersion', 'angleDeg', 'kind', 'spokes']),
] }
const maskMap = object({ schemaVersion: version, assetId: named('Current linked Image or Texture Edit asset ID.'),
  threshold: value('Alpha-weighted sRGB crack threshold.', { ...positive, maximum: 1 }),
  gapTolerancePx: value('Maximum crack gap in source image pixels.', { minimum: 0, maximum: 32 }),
  transform: { ...object({ schemaVersion: version,
    fit: { enum: ['stretch', 'contain', 'cover', 'fitX', 'fitY', 'original'], description: 'Fit the mask image into the source bounds with this texture layout mode.' },
    offsetX: value('Horizontal texture offset in source-local px.'), offsetY: value('Vertical texture offset in source-local px.'),
    scaleX: value('Horizontal texture scale.', positive), scaleY: value('Vertical texture scale.', positive),
    rotationDeg: value('Clockwise texture rotation in degrees.'),
    pivotU: value('Normalized horizontal texture pivot.', ratio), pivotV: value('Normalized vertical texture pivot.', ratio),
    flipX: { type: 'boolean', description: 'Reflect the projected mask horizontally.' },
    flipY: { type: 'boolean', description: 'Reflect the projected mask vertically.' } }, []),
    description: 'Optional image-to-source mapping for the crack raster.' },
}, ['schemaVersion', 'assetId', 'threshold', 'gapTolerancePx'])

const settings = object({ sourceLayerId: named('Static editable source layer, or a fragment from an applied generation.'),
  seed, fragmentCount: integer(2, 100, 'Requested Voronoi cell count; pattern, cut and target-size profiles derive this.'),
  minimumAreaRatio: value('Minimum component area relative to mean cell area. Omit for native default.', ratio),
  distribution,
  splineGuide: { ...splineGuide, description: 'Optional open Spline used for cut or density guidance.' },
  pattern, maskMap: { ...maskMap, description: 'Optional linked image whose bright pixels trace crack boundaries.' },
}, ['sourceLayerId', 'seed', 'fragmentCount'])

const trigger = { oneOf: [
  object({ kind: { const: 'time', description: 'Release the assembly on an exact configured Physics Scene tick.' }, timeMs: value('Local Physics Scene milliseconds.', positive) }),
  object({ kind: { const: 'impact', description: 'Release on qualifying contact with a named moving collider.' },
    colliderLayerIds: { type: 'array', minItems: 1, maxItems: 256, uniqueItems: true,
      items: named('Existing Dynamic/Kinematic Physics Scene member ID.'), description: 'Moving bodies eligible to trigger the impact.' },
    minimumRelativeNormalSpeedPxPerSecond: value('Pre-solve normal closing-speed threshold in composition px/s.', positive) }),
] }
const radialImpulse = object({ centerWorldPx: { ...object({ x: value('Composition x in px.'), y: value('Composition y in px.') }),
  description: 'Center of the radial impulse in composition pixels.' },
  radiusPx: value('Radius in composition pixels.', positive), impulseNewtonSeconds: value('Peak impulse in newton-seconds.', { minimum: 0 }),
  falloff: value('Positive distance falloff exponent.', positive) })
const bondDefaults = object({ impulseStrength: value('One-shot bond strength in solver impulse units.', positive),
  damageThreshold: value('Accumulated damage threshold.', positive),
  damageDecayPerSecond: value('Per-second damage decay.', { minimum: 0 }),
  relativeNormalSpeedScale: value('Normal closing-speed contribution.', { minimum: 0 }),
  variation: value('Normalized seeded variation.', ratio), seed }, [])

/** Public geometry planning and applied Physics use independent native units,
 * ownership and commit points. Neither command runs the historical combined bake. */
export const FRACTURE_TOOLS = [
  extra(PREPARE_FRACTURE, 'Prepare geometry-only Voronoi/Pattern/Mask Map fracture from an explicit source. Returns a plan-bound token, bounded fragment manifest and optional actual PNG. Source and Timeline changes are deferred until apply_fracture_geometry. Use existing Point, open Spline or Image asset IDs as guides.', {
    settings: { ...settings, description: 'Source layer and deterministic geometry options for this draft.' },
    previewWidth: { oneOf: [{ const: 0 }, integer(16, 1280, 'Actual draft PNG width.')], description: 'Omit for min(640, composition width). Zero skips PNG.' },
  }, ['settings']),
  extra(APPLY_FRACTURE, 'Apply the exact prepared geometry as an editable group and Mesh2D fragments in one Undo. Existing Timeline keys are preserved. Use the new plan-bound token returned by prepare_fracture_geometry.', { planId }, ['planId']),
  extra(DISCARD_FRACTURE, 'Release this client’s fracture geometry plan and its token without editing the source.', { planId }, ['planId'], true),
  extra(INSPECT_FRACTURE, 'Read and page an independently applied fracture manifest. Includes stable fragment topology IDs, source-local rings, collider counts and editor palette colors.', {
    generationId, offset: integer(0, 255, 'Fragment page starting index.'), limit: integer(1, 24, 'Fragment page size; default 16.'),
  }, ['generationId'], true),
  extra(PREPARE_APPLIED_FRACTURE_BAKE, 'Prepare separate Physics for an applied fracture using the saved Physics Scene. Time/Impact, hold, radial SI impulse and optional Bonds share the native rigid bake job. Preview or commit using the returned bakeJob.jobId.', {
    generationId, trigger: { ...trigger, description: 'Release at a Physics Scene time or a qualifying impact.' },
    waitForTrigger: { type: 'boolean', description: 'Keep the assembled source stationary until release.' },
    radialImpulse: { ...radialImpulse, description: 'Optional mass-dependent impulse within a composition-space radius.' },
    bonds: { ...object({ defaults: { ...bondDefaults, description: 'Optional overrides for automatically created shared-boundary bonds.' } }, []), description: 'Optional automatic bonds and break settings for the fragment cluster.' },
  }, ['generationId', 'trigger', 'waitForTrigger']),
]
