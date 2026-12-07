import Ajv from 'ajv'
import type { ActionRegistry } from '@/lib/ai/ActionRegistry'
import type { AIToolProperty } from '@/lib/ai/types'
import type { ChronoScene } from '@/lib/types'
import type { PhysicsWorldEdit } from '@/lib/physics/worldAuthoring'
import { makeEditPhysicsWorldCmd } from './worldCommands'

const id = { type: 'string', minLength: 1, maxLength: 256, description: 'Stable scene object identifier.' }
const number = { type: 'number' }
const motionType = { enum: ['dynamic', 'static', 'kinematic'], description: 'Solver motion policy for the existing artwork layer.' }
const coefficient = { type: 'number', minimum: 0, maximum: 1 }
const positive = { type: 'number', exclusiveMinimum: 0 }

function record(properties: Record<string, AIToolProperty>, required = Object.keys(properties)): AIToolProperty {
  return { type: 'object', properties, required, additionalProperties: false }
}

function operation(kind: PhysicsWorldEdit['kind'], properties: Record<string, AIToolProperty>, required = Object.keys(properties)) {
  return record({ kind: { enum: [kind], description: 'Physics Scene edit to perform.' }, ...properties }, ['kind', ...required])
}

const body = record({
  layerId: id, motionType, collider: { enum: ['rectangle', 'circle', 'convexPolygon', 'compoundPolygon'], description: 'Existing body collider profile, matching current source geometry.' },
  contactMaterial: { enum: ['authored'], description: 'Use the authored static surface material.' },
  initialActivation: { enum: ['immediately', 'onImpact'], description: 'When the dynamic body begins responding to forces.' },
  collisionFilter: { ...record({ category: { type: 'integer', minimum: 1, maximum: 32768, description: 'A single collision category bit.' },
    mask: { type: 'integer', minimum: 0, maximum: 65535, description: 'Bitmask of accepted collision categories.' } }), description: 'Optional collision category and mask.' },
  material: { ...record({ densityKgPerSquareMeter: { ...positive, description: 'Mass density in kg/m².' },
    friction: { ...coefficient, description: 'Sliding friction coefficient.' }, restitution: { ...coefficient, description: 'Restitution coefficient.' },
    airFriction: { type: 'number', minimum: 0, exclusiveMaximum: 1, description: 'Linear drag coefficient, from zero up to one.' } }), description: 'Rigid body material.' },
  initialVelocityPxPerSecond: { ...record({ x: { ...number, description: 'X velocity in px/s.' }, y: { ...number, description: 'Y velocity in px/s.' } }), description: 'Initial translation in composition px/s.' },
  initialAngularVelocityDegPerSecond: { ...number, description: 'Initial angular velocity in deg/s.' },
  massKg: { ...positive, description: 'Optional explicit mass in kg, which takes precedence over density.' },
}, ['layerId', 'motionType', 'collider', 'material', 'initialVelocityPxPerSecond', 'initialAngularVelocityDegPerSecond'])

const physicsWorldOperation: AIToolProperty = { description: 'One validated Physics Scene edit.', anyOf: [
  operation('create', { timelineId: id }, []),
  operation('add', { layerId: id, motionType }),
  operation('update', { body: { ...body, description: 'Complete body settings for an existing member. Read the current world before replacing fields.' } }),
  operation('remove', { layerId: id }),
  operation('helper', { helperId: id, enabled: { type: 'boolean', description: 'Include this saved viewport helper in the Physics Scene.' } }),
  operation('settings', { settings: { ...record({
    timelineId: { type: 'string', maxLength: 256, description: 'Timeline that receives the eventual baked playback.' },
    startTimeMs: { type: 'number', minimum: 0, description: 'Simulation start on the Timeline, in ms.' },
    durationMs: { ...positive, description: 'Simulation duration in ms.' },
    stepHz: { type: 'integer', minimum: 1, maximum: 1000, description: 'Fixed solver steps per second.' },
    sampleFps: { type: 'integer', minimum: 1, maximum: 240, description: 'Baked playback samples per second.' },
    pixelsPerMeter: { ...positive, description: 'Composition pixels per world metre.' },
    gravityX: { ...number, description: 'Horizontal gravity in m/s², positive to the right.' },
    gravityY: { ...number, description: 'Vertical gravity in m/s², positive downward.' },
  }), description: 'Replace the saved world timing, unit scale and acceleration settings.' } }),
] }

const ajv = new Ajv({ strict: false })
const validateOperation = ajv.compile<PhysicsWorldEdit>(physicsWorldOperation)

/** Share the closed transport schema and the native undoable world edit with scripts.
 * Timeline times are in ms, body velocities in px/s and deg/s, and gravity in m/s².
 */
export function makePhysicsWorldActionCommand(edit: unknown) {
  if (!validateOperation(edit)) throw new Error('Invalid Physics Scene operation: ' + ajv.errorsText(validateOperation.errors))
  return makeEditPhysicsWorldCmd(edit)
}

/** Read only persisted source, with stable member and helper IDs. */
export function readPhysicsWorld(scene: ChronoScene) {
  return scene.physics?.world ?? null
}

/** Expose Physics Scene membership and authored settings via MCP discovery. */
export function registerPhysicsWorldActions(registry: ActionRegistry): void {
  registry.register({
    id: 'physics.world.read', toolName: 'get_physics_world',
    description: 'Read the saved Physics Scene definition, including explicit bodies, materials, helper IDs and timing. Returns null before a Physics Scene is created.',
    parameters: { type: 'object', properties: {} },
    read: (_, scene) => JSON.stringify(readPhysicsWorld(scene)),
  })
  registry.register<{ operation: PhysicsWorldEdit }>({
    id: 'physics.world.edit', toolName: 'edit_physics_world',
    description: 'Create a Physics Scene, add or remove members, update body material and collision policy, register a helper, or set world timing and gravity. Changes are undoable.',
    parameters: { type: 'object', properties: { operation: physicsWorldOperation }, required: ['operation'] },
    toCommand: ({ operation }) => makePhysicsWorldActionCommand(operation),
  })
}
