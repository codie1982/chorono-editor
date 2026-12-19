import { filmChoices, filmLimits } from '../../effects/film/fields'
import type { AIToolProperty } from '../../ai/types'
import type { ActionRegistry } from '../../ai/ActionRegistry'
import { PLUGIN_EFFECT_TYPES } from '../defaultPluginEffect'
import { makeEditLayerEffectCmd, makeEditLayerMaskCmd, type EffectEdit, type MaskEdit } from './appearanceCommands'
import { makeSplineDimensionCmd, type SplineDimensionValue } from '../spline/splineDimensions'
import { makeAssignLayerImageCmd } from '../commands-image-paint'

const id = { type: 'string', pattern: '^[\\w-]{1,128}$', description: 'Stable row ID. Supply a new ID when adding a row.' }
const layerId = { type: 'string', description: 'Existing visual layer ID.' }
const fields = { maskLayerId: { type: 'string', description: 'Existing layer that supplies the silhouette.' }, mode: { enum: ['add', 'subtract', 'intersect'], description: 'How the silhouette combines with earlier masks.' },
  opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Mask contribution from 0 to 1.' }, feather: { type: 'number', minimum: 0, description: 'Feather in pixels.' },
  inverted: { type: 'boolean', description: 'Use the complement of the silhouette.' } }

/** Publish one strict input variant per ordered appearance edit. Array positions
 * are zero-based destinations. The domain command owns validation and history. */
function operation(kind: string, properties: Record<string, AIToolProperty> = {}, required: string[] = []): AIToolProperty {
  return { type: 'object', additionalProperties: false, properties: { kind: { type: 'string', enum: [kind], description: 'Stack action to apply.' }, id, ...properties },
    required: ['kind', 'id', ...required] }
}

const orderEdits = [operation('remove'), operation('move', {
  index: { type: 'integer', minimum: 0, description: 'Zero-based final position in the stack.' },
}, ['index'])]
// Keep the generic object open for legacy plug-ins. effectPatch validates
// that supplied fields also belong to the addressed row, including updates.
const filmDescriptions: Record<string,string> = {
  widthPx:'Alpha contour width in composition pixels.', lineWidth:'Detail line width in composition pixels.',
  edgeThreshold:'Sobel magnitude for the center of the transition.', edgeSoftness:'Half-width of the edge transition.',
  ev:'Linear exposure in stops.', warmth:'Red and blue gain in opposite stops.', saturation:'Chroma multiplier.',
  hue:'Chroma rotation in degrees.', gamma:'Signed power curve denominator.',
  centerX:'Horizontal point as a fraction of width.', centerY:'Vertical point as a fraction of height.',
  spanX:'Horizontal radius as a fraction of width.', spanY:'Vertical radius as a fraction of height.',
  groundY:'Contact plane as a fraction from the top.', falloff:'Exponential attenuation with squared distance.',
  sigma:'Gaussian standard deviation in composition pixels.', gain:'Light or contact intensity multiplier.',
  placement:'Position relative to the alpha edge.', channel:'Gradient source for detail detection.',
  lineMode:'Show isolated ink or combine with the input.', lightMode:'Emit surface light or shade the ground.',
}
const filmParameters: Record<string, AIToolProperty> = {
  ...Object.fromEntries(Object.entries(filmLimits).map(([key,[minimum,maximum]])=>
    [key,{type:'number',minimum,maximum,description:filmDescriptions[key] ??
      (key.startsWith('gain')?'Linear channel gain for ':'Linear channel offset for ')+key.slice(-1)}])),
  ...Object.fromEntries(Object.entries(filmChoices).map(([key,options])=>[key,{type:'string',enum:[...options],description:filmDescriptions[key]}])),
  sourceId:{type:'string',description:'Flat visual layer anchor. Empty uses the normalized point.'},
}
const effectSettings = { params: { type: 'object', properties:filmParameters, description: 'Only supplied fields change. filmOutline: widthPx, placement outer/inner/center, opacity, color. filmLines: channel luma/alpha/both, lineMode overlay/lines, lineWidth, edgeThreshold, edgeSoftness, color, opacity. filmGrade: ev, warmth, saturation, hue, gamma, gainR/G/B, liftR/G/B, strength. filmLight: sourceId or normalized centerX/Y, spanX/Y, lightMode glow/contact, groundY, offsetX/Y, gain, falloff, sigma, color. filmVignette: centerX/Y, spanX/Y, innerStop, strength, color.' },
  enabled: { type: 'boolean', description: 'Whether the effect contributes to the rendered stack.' } }

/** Expose the same commands to the MCP registry and the QuickJS allowlist. */
export function registerLayerAppearanceActions(registry: ActionRegistry) {
  registry.register<{ layerId: string; operation: EffectEdit }>({ id: 'appearance.editEffects', toolName: 'edit_2d_effect_stack',
    description: 'Add, update, move or remove a visual effect row by stable id. Effect order and legacy animated references are guarded.',
    parameters: { type: 'object', properties: { layerId, operation: { anyOf: [
      operation('add', { ...effectSettings, type: { enum: [...PLUGIN_EFFECT_TYPES], description: 'Effect plugin to initialize.' } }, ['type']),
      operation('update', effectSettings), ...orderEdits,
    ] } }, required: ['layerId', 'operation'] },
    toCommand: (p, scene) => makeEditLayerEffectCmd(scene, p.layerId, p.operation),
  })
  registry.register<{ layerId: string; operation: MaskEdit }>({ id: 'appearance.editMasks', toolName: 'edit_2d_masks',
    description: 'Add, update, move or remove a silhouette mask by stable id. Cycles and edits that shift animated rows are rejected.',
    parameters: { type: 'object', properties: { layerId, operation: { anyOf: [
      operation('add', fields, ['maskLayerId']), operation('update', fields), ...orderEdits,
    ] } }, required: ['layerId', 'operation'] },
    toCommand: (p, scene) => makeEditLayerMaskCmd(scene, p.layerId, p.operation),
  })
  registry.register<SplineDimensionValue & { layerId: string }>({ id: 'appearance.splineDimension', toolName: 'set_spline_dimension',
    description: 'Set a generated circle radius or rectangle width/height, or scale a spline segment about its start by segment ID. Values use the viewport calibration unless unit is explicit. Segment controls and shared endpoint IDs are preserved.',
    parameters: { type: 'object', required: ['layerId', 'dimension', 'value'], properties: {
      layerId, dimension: { description: 'Generated primitive axis or measured curve length.', enum: ['radius', 'width', 'height', 'segmentLength'] }, segmentId: { type: 'string', description: 'Stable segment ID, required for segmentLength.' },
      value: { type: 'number', exclusiveMinimum: 0 }, unit: { description: 'Input unit. Defaults to the project viewport calibration.', enum: ['px', 'cm', 'in'] }, timeMs: { type: 'number', minimum: 0 },
    } }, toCommand: (p, scene) => makeSplineDimensionCmd(scene, p.layerId, p),
  })
  registry.register<{ layerId: string; assetId: string }>({ id: 'appearance.assignImage', toolName: 'assign_layer_image',
    description: 'Assign an existing static image asset by its id to a shape, closed Path/Spline, Mesh2D or image layer. Uses the existing layer and asset.',
    parameters: { type: 'object', properties: { layerId, assetId: { type: 'string', description: 'Existing image asset ID.' } },
      required: ['layerId', 'assetId'] },
    toCommand: p => makeAssignLayerImageCmd(p.layerId, p.assetId),
  })
}
