import type { AIToolProperty } from '@/lib/ai/types'

const id = { type: 'string', minLength: 1, maxLength: 256, description: 'Unique ID for Add, or a saved source ID from get_physics_world.' }
const number = (description: string): AIToolProperty => ({ type: 'number', description })
const integer = (description: string): AIToolProperty => ({ type: 'integer', description })
const boolean = (description: string): AIToolProperty => ({ type: 'boolean', description })
const nullable = (schema: AIToolProperty, description: string): AIToolProperty => ({ description, anyOf: [schema, { type: 'null' }] })

/** Strict transport records delegate numerical and cross-field validation to each simulation family. */
function record(properties: Record<string, AIToolProperty>, required = Object.keys(properties)): AIToolProperty {
  return { type: 'object', properties, required, additionalProperties: false }
}

const point = record({ x: number('X component.'), y: number('Y component.') })
const regionFields = { x: number('Left edge in composition pixels.'), y: number('Top edge in composition pixels.'),
  width: number('Width in composition pixels.'), height: number('Height in composition pixels.') }
const region = record(regionFields)
const pin: AIToolProperty = { description: 'Keep this Rope endpoint free, fixed, or following an animated layer.', anyOf: [
  record({ kind: { enum: ['free', 'fixed'], description: 'Free endpoint or pin to the authored rest point.' } }),
  record({ kind: { enum: ['layer'], description: 'Follow a layer on the Physics Scene Timeline.' },
    layerId: { ...id, description: 'Existing layer whose pivot drives this endpoint.' } }),
] }
const combustion = record({ fuelPerSecond: number('Fuel fraction injected per second.'), ignitionK: number('Ignition temperature in Kelvin.'),
  burnRate: number('Reaction rate in inverse seconds.'), heatReleaseK: number('Heat released per unit fuel in Kelvin.'),
  smokeYield: number('Soot produced per unit burnt fuel.') })
const compliance = { stretchCompliance: number('Stretch compliance in metres per newton.'), bendCompliance: number('Bend compliance in metres per newton.'),
  dampingPerSecond: number('Velocity damping in inverse seconds.'), iterations: integer('Constraint iterations per solver tick.') }
const surface = record({ enabled: boolean('Reconstruct a Metaball surface from the existing Liquid samples.'),
  radiusPx: number('Metaball kernel radius in composition pixels.'), threshold: number('Scalar field isovalue.'),
  viewportCellPx: number('Viewport field-grid cell size in composition pixels.'), finalCellPx: number('Final render field-grid cell size in composition pixels.') }, [])
const look = record({ extinctionM2Kg: number('Mass extinction in square metres per kilogram.'), depthM: number('Optical slab depth in metres.'),
  flame: { ...record({ color: { type: 'string', maxLength: 128, description: 'CSS color for visible Flame emission.' },
    gain: number('Exposure multiplier for Flame emission.') }, []), description: 'Partial Flame material settings.' },
}, [])

const variants = (family: string, add: Record<string, AIToolProperty>, settings: Record<string, AIToolProperty>) => [
  operation(family, 'add', { id, ...add }),
  operation(family, 'update', { id, settings: { ...record(settings, []), description: 'Partial source settings; omitted fields are preserved.' } }),
  operation(family, 'remove', { id }),
  operation(family, 'clearBake', { id }),
]

/** One family edit is a closed source operation. Metaball and Flame material edits are layer appearance. */
function operation(family: string, kind: string, fields: Record<string, AIToolProperty>): AIToolProperty {
  return record({ family: { enum: [family], description: 'Simulation family to edit.' },
    kind: { enum: [kind], description: 'Source or appearance operation.' }, ...fields })
}

export const simulationFamilyOperationSchema: AIToolProperty = { description: 'One explicit simulation source or appearance edit.', anyOf: [
  ...variants('rope', { startPx: { ...point, description: 'Start point in composition pixels.' },
    endPx: { ...point, description: 'End point in composition pixels.' } }, {
    restStartPx: { ...point, description: 'Rest start in composition pixels.' }, restEndPx: { ...point, description: 'Rest end in composition pixels.' },
    restLengthPx: nullable(number('Total Rope rest length.'), 'Rest length in local pixels. Null uses endpoint distance.'),
    segments: integer('Number of Rope segments.'), widthPx: number('Ribbon width in local pixels.'),
    nodeMassKg: number('Mass per Rope node in kilograms.'), ...compliance,
    initialVelocityPxPerSecond: { ...point, description: 'Initial velocity in composition pixels per second.' }, startPin: pin, endPin: pin,
  }),
  ...variants('cloth', { layerId: { ...id, description: 'Existing independent fixed-topology Mesh2D layer.' } }, {
    surfaceDensityKgPerSquareMeter: number('Cloth surface density in kilograms per square metre.'), ...compliance,
    shearCompliance: number('Shear compliance in metres per newton.'),
    collisionRadiusPx: number('Node collision radius in composition pixels.'), pinTargetLayerId: nullable(id, 'Moving root layer ID. Null restores fixed pins.'),
  }),
  operation('cloth', 'pins', { id, preset: { enum: ['none', 'topEdge', 'topCorners', 'corners', 'boundary'],
    description: 'Replace the pinned vertex set with this Mesh2D preset.' } }),
  ...variants('liquid', {}, {
    boundsPx: { ...region, description: 'Liquid container bounds in composition pixels.' },
    emitterPx: { ...record({ ...regionFields, rate: number('Particles born per second.'),
      initialCount: integer('Particles emitted at the initial tick.'), seed: integer('Deterministic unsigned 32-bit emission seed.') }),
      description: 'Emitter region and emission settings; must fit inside the container.' },
    drainPx: nullable(region, 'Drain region inside the container. Null removes the drain.'),
    spacingPx: number('Particle rest spacing in composition pixels.'), restDensityKgM2: number('Rest areal density in kilograms per square metre.'),
    iterations: integer('Density constraint iterations per solver tick.'),
  }),
  operation('liquid', 'surface', { id, settings: { ...surface, description: 'Partial Metaball render settings; the physics cache remains valid.' } }),
  ...variants('smoke', {}, {
    domainPx: { ...region, description: 'Gas domain in composition pixels.' },
    emitterPx: { ...region, description: 'Emitter region inside the gas domain.' },
    cellSizePx: number('Target grid cell size in composition pixels.'),
    smokePerSecond: number('Smoke density input in kilograms per cubic metre per second.'),
    heatPerSecond: number('Temperature input in Kelvin per second.'),
    emitterVelocityX: number('Horizontal emitter velocity in composition pixels per second.'),
    emitterVelocityY: number('Vertical emitter velocity in composition pixels per second.'),
    ambientK: number('Ambient temperature in Kelvin.'), thermalLift: number('Upward acceleration per Kelvin above ambient.'),
    smokeWeight: number('Downward acceleration per unit smoke density.'), smokeDecay: number('Smoke decay in inverse seconds.'),
    cooling: number('Thermal relaxation in inverse seconds.'), openTop: boolean('Permit gas to leave at the top boundary.'),
  }),
  operation('smoke', 'combustion', { id, settings: nullable(combustion, 'Complete Flame reaction profile. Null turns combustion off.') }),
  operation('smoke', 'look', { id, settings: { ...look, description: 'Partial Smoke optical and Flame display material. Leaves the physical cache unchanged.' } }),
] }

export const simulationFamilyBakeProperties = {
  family: { enum: ['rope', 'cloth', 'liquid', 'smoke'], description: 'Simulation family that owns the saved source.' },
  id: { ...id, description: 'Saved simulation source ID from get_physics_world.' },
}
