import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { AIToolProperty } from '../../ai/types'
import { MAX_HELPER_ACCELERATION } from '../../geometry/guides/physicsHelper'
import { circleLabels, helperPointCount, linePurposes } from '../../geometry/guides/ViewportMeasurement'
import { makeEditViewportHelperCmd, measureViewport, type ViewportHelperEdit, type MeasurementQuery } from './measurementCommands'

const num = { type: 'number' }, id = { type: 'string', description: 'Stable scene or helper identifier.' }
const kind = { description: 'Measurement or helper geometry kind.', enum: Object.keys(helperPointCount) }
const points = { description: 'Ordered points in composition pixels. Angle uses its vertex as point two.', type: 'array', minItems: 1, maxItems: 3, items: { type: 'object',
  properties: { x: num, y: num }, required: ['x', 'y'] } }
const settings = { points, locked: { type: 'boolean', description: 'Prevent moving helper points until unlocked.' },
  lengthLocked: { type: 'boolean', description: 'Protect an individual line length without blocking translation.' },
  sides: { type: 'integer', minimum: 3, maximum: 64, description: 'Regular polygon vertex count. Defaults to six.' },
  name: { type: 'string', minLength: 1, maxLength: 128, description: 'Scene Explorer label independent of the stable helper ID.' },
  linePurpose: { type: 'string', enum: [...linePurposes], description: 'Guide Line and Distance only. Construction extends to infinity.' },
  circleLabels: { type: 'object', additionalProperties: false, description: 'Circle, Radius and Diameter label visibility.',
    properties: Object.fromEntries(circleLabels.map(key => [key,
      { type: 'boolean', description: `Show the circle's ${key} label in the viewport.` }])) },
  hidden: { type: 'boolean', description: 'Hide this helper and its snap targets.' },
  physics: { type: 'object', additionalProperties: false, description: 'Collider layer, or Gravity/Wind acceleration in m/s² with optional composition-pixel radius.',
    properties: { layerId: id,
      magnitude: { ...num, minimum: 0, maximum: MAX_HELPER_ACCELERATION, description: 'Gravity or Wind acceleration magnitude in m/s² along the helper direction.' },
      radiusPx: { ...num, exclusiveMinimum: 0, description: 'Local influence radius in composition pixels. Omit for a global Gravity or Wind helper.' },
    } },
  color: { type: 'string', maxLength: 512, description: 'Optional editor-only helper color.' } }

/** Describe each independent helper edit without accepting unvalidated fields. */
function operation(name: string, properties: Record<string, AIToolProperty>, required = Object.keys(properties)): AIToolProperty {
  return { type: 'object', additionalProperties: false, properties: { kind: { enum: [name], description: 'Helper action to apply.' }, ...properties }, required: ['kind', ...required] }
}

/** Expose calibrated read queries and authored helper edits independently. */
export function registerMeasurementActions(reg: ActionRegistry): void {
  reg.register<MeasurementQuery>({
    id: 'viewport.measure', toolName: 'measure_2d',
    description: 'Measure point, box, circle, ellipse, triangle, regular hexagon (polygon), distance, radius, diameter, angle or guideLine in composition pixels using viewport calibration. Tangent with one origin and layerId returns contacts for Circle, equal-axis Ellipse, spline or path. Two points measure length.',
    parameters: { type: 'object', properties: { kind, points, layerId: id, timeMs: { ...num, minimum: 0 } }, required: ['kind', 'points'] },
    read: (p, scene) => JSON.stringify(measureViewport(scene, p)),
  })
  reg.register<{ operation: ViewportHelperEdit }>({
    id: 'viewport.editHelpers', toolName: 'edit_viewport_helpers',
    description: 'Add, update or remove a persistent viewport helper, or calibrate px/cm/in using pixels per physical inch. Helpers use composition pixel coordinates and stable IDs.',
    parameters: { type: 'object', required: ['operation'], properties: { operation: { anyOf: [
      operation('calibrate', { calibration: { type: 'object', description: 'Unit and mapping from physical inches to composition pixels.', required: ['unit', 'pixelsPerInch'], properties: {
        unit: { enum: ['px', 'cm', 'in'], description: 'Display and input unit for this viewport.' }, pixelsPerInch: { ...num, description: 'Composition pixels per physical inch.', minimum: 1, maximum: 100000 },
      } } }),
      operation('add', { helper: { type: 'object', description: 'New helper with geometry and a unique ID.', additionalProperties: false, properties: { id, kind, ...settings }, required: ['id', 'kind', 'points'] } }),
      operation('update', { id, patch: { type: 'object', description: 'Helper fields to update. Omitted fields retain their values.', additionalProperties: false, properties: settings } }),
      operation('remove', { id }),
      operation('link', { id, link: { type: 'object', description: 'Directed helper-only link. No layer inputs.', anyOf: [
        operation('point', { source: id }), operation('center', { source: id }),
        operation('intersection', { source: id, other: id }), operation('measurement', { source: id, other: id }),
        operation('tangent', { source: id, other: id, branch: { type:'integer', minimum:0, maximum:1, description: 'Circle contact index from the external Point.' } }),
        operation('gap', { source: id,
          side: { enum: ['left','right','top','bottom'], description: 'Side of the source box on which to place the linked box.' },
          gapPx: { ...num, minimum: 0, description: 'Distance between the facing edges in composition pixels.' } }),
      ] } }),
      operation('unlink', { id }),
      operation('setGap', { id, lengthPx: { ...num, minimum: 0, description: 'Move second Box horizontally. First stays fixed.' } }),
    ] } } },
    toCommand: (p, scene) => makeEditViewportHelperCmd(scene, p.operation),
  })
}
