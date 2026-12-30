import { isLookAtWeight, lookAtWeightPaths } from '../links/lookAtWeight'
import { dependencyOrder } from '../../core/graph/dependencyOrder'
import { primitiveChannelPaths } from '../animation/modelPrimitiveChannels'
import { sceneCameraChannelPaths } from '../animation/modelSceneCameraChannels'
import { modelTrackPresentation } from '../animation/modelTrackPresentation'
import { boundModelFaceChannels, modelFaceValuePath, MODEL_POSE_DRIVER_CONTROLS, modelPoseDriverControlPath } from '../animation/modelCharacterPath'
import { modelContentPaths } from '../content/modelContent'
import type { ModelParameter } from '../content/types'
import { orderedModelRigParameters } from '../rig/modelRigWires'
import type { Model3DData } from '../types'

export interface ModelWireConnection {
  readonly id: string
  readonly source: string
  readonly target: string
  readonly multiplier: number
  readonly offset: number
  readonly enabled: boolean
}

/** Model-owned portable connections. Endpoints are layer-relative 3D channel
 * paths with authored stable IDs. Array positions are resolved by the frame. */
export interface ModelWireSource {
  readonly version: 1
  readonly connections: readonly ModelWireConnection[]
}

export interface ModelWireChannel {
  readonly path: string
  readonly label: string
  readonly group: string
  /** Stable owner address so duplicate display names remain selectable. */
  readonly groupKey: string
  readonly unit: string
}

export type ModelWireDriver =
  | { readonly kind: 'wire'; readonly wire: ModelWireConnection }
  | { readonly kind: 'legacy'; readonly parameter: ModelParameter }

const MAX_CONNECTIONS = 128
const connectionFields = 'enabled,id,multiplier,offset,source,target'
const importedTransform = /^model3d\.content\.instances\.([^.]+)\.(?:nodes\.(n\d+)\.)?(position|rotation|scale)(?:\.[xyz])?$/
const scalePath = /\.scale(?:\.[xyz])?$/

/** Keep imported transform paths only when their current sample is available to Wire. */
function supportedImportedPath(data: Model3DData, path: string): boolean {
  const transform = importedTransform.exec(path)
  if (!transform) return false
  const [, instanceId, nodeId, field] = transform
  // Embedded GLB clip samples belong to the renderer's mixer. Private 3D
  // Timeline keys are available through the shared numeric frame.
  return !nodeId || !data.content?.instances[instanceId]?.native?.channels.some(
    owned => owned.nodeId === nodeId && owned.field === field,
  )
}

/** Resolve only admitted addresses. Validation and structural cleanup need
 * paths without allocating labels for each imported node. */
function modelWirePaths(data: Model3DData): readonly string[] {
  const areaLights = new Set((data.sceneObjects?.objects ?? []).flatMap(object =>
    object.kind === 'light' && object.lightType === 'area' ? [object.id] : [],
  ))
  return [
    ...Object.entries(data.content?.instances ?? {}).flatMap(([id,instance]) =>
      boundModelFaceChannels(instance.face).map(channel=>modelFaceValuePath(id,channel))),
    ...lookAtWeightPaths(data),
    ...primitiveChannelPaths(data).filter(path => !/\.(visible|color)$/.test(path)),
    ...modelContentPaths(data.content).filter(path => supportedImportedPath(data, path)),
    ...Object.entries(data.content?.instances ?? {}).flatMap(([id, instance]) => instance.poseDriver
      ? MODEL_POSE_DRIVER_CONTROLS.map(control => modelPoseDriverControlPath(id, control)) : []),
    ...sceneCameraChannelPaths(data).filter(path => !path.endsWith('.color') && !areaLights.has(path.split('.')[3])),
  ]
}

/** Numeric Wire endpoints with the same stable ID addresses as the 3D Timeline.
 * The first catalog covers native object transforms and dimensions, imported
 * transforms, named face inputs, helper weights, mapped face channels and camera/punctual-light controls. Color, visibility, mixer-owned
 * channels and render-unsupported Area lights are outside this catalog.
 * Units describe authored values, including local glTF node positions. */
export function modelWireChannels(data: Model3DData): readonly ModelWireChannel[] {
  return modelWirePaths(data).map(path => {
    const { section, label, group, unit } = modelTrackPresentation(data, path)
    const display = section === label || /^model3d\.sceneObjects\./.test(path) ? label : `${section} ${label}`
    if (section.startsWith('Face ')) return { path, group: group+' · '+section,
      groupKey:path.split('.').slice(0,4).join('.')+'.'+section,label,unit }
    const groupKey = path.split('.').slice(0, isLookAtWeight(path) ? 5 : importedTransform.exec(path)?.[2] ? 6 : 4).join('.')
    return { path, group, groupKey, label: display === 'Fov' ? 'Field of view' : display, unit: scalePath.test(path) ? '' : unit }
  })
}

/** Collect enabled destinations for the shared channel ownership checks.
 * A disabled connection keeps its endpoints and does not own a channel. */
export function modelWireTargetPaths(data?: Model3DData): ReadonlySet<string> {
  return new Set(data?.wires?.connections.filter(wire => wire.enabled).map(wire => wire.target))
}

/** Sort enabled wires and legacy parameters together by their exact authored
 * paths. Unconnected legacy parameters supply values from the same graph.
 * Reject duplicate writers even when one is a legacy manual parameter. */
function planModelWireDrivers(data: Model3DData): readonly ModelWireDriver[] {
  const drivers = new Map<string, ModelWireDriver>()
  const edges: [string, string][] = []
  const add = (target: string, driver: ModelWireDriver, source?: string) => {
    if (drivers.has(target)) throw new Error('A 3D channel already has an active Wire or exposed input.')
    drivers.set(target, driver)
    if (source) edges.push([source, target])
  }
  for (const parameter of Object.values(data.content?.parameters ?? {})) {
    add(parameter.target, { kind: 'legacy', parameter }, parameter.wire?.source)
  }
  for (const wire of data.wires?.connections ?? []) {
    if (wire.enabled) add(wire.target, { kind: 'wire', wire }, wire.source)
  }
  const { order, blocked } = dependencyOrder(drivers.keys(), edges)
  if (blocked.size) throw new Error('3D Wire connections cannot form a cycle.')
  return order.flatMap(path => drivers.get(path) ?? [])
}

const plans = new WeakMap<Model3DData, {
  source: ModelWireSource; parameters?: Record<string, ModelParameter>; drivers: readonly ModelWireDriver[]
}>()

/** Borrow the deterministic evaluation order for immutable authored data.
 * The cache keeps no model alive. Legacy-only models preserve their previous
 * ordering. Source validation always recomputes the mixed plan on admission. */
export function orderedModelWireDrivers(data: Model3DData): readonly ModelWireDriver[] {
  if (!data.wires) return data.content
    ? orderedModelRigParameters(data.content).map(parameter => ({ kind: 'legacy', parameter }))
    : []
  const cached = plans.get(data)
  if (cached?.source === data.wires && cached.parameters === data.content?.parameters) return cached.drivers
  const drivers = planModelWireDrivers(data)
  plans.set(data, { source: data.wires, parameters: data.content?.parameters, drivers })
  return drivers
}

/** Validate a model-level Wire source after its other authored domains.
 * Exact existing numeric paths are required even when a Wire is disabled.
 * Timeline and external drivers are verified by the scene ownership validator. */
export function assertModelWires(data: Model3DData): void {
  const source = data.wires
  if (source === undefined) return
  if (!source || typeof source !== 'object' || Object.keys(source).sort().join(',') !== 'connections,version'
    || source.version !== 1 || !Array.isArray(source.connections) || source.connections.length > MAX_CONNECTIONS) {
    throw new Error('Invalid 3D Wire source.')
  }
  const catalog = new Set(modelWirePaths(data))
  const ids = new Set<string>()
  for (const wire of source.connections) {
    if (!wire || typeof wire !== 'object' || Object.keys(wire).sort().join(',') !== connectionFields
      || typeof wire.id !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(wire.id) || ids.has(wire.id)
      || typeof wire.enabled !== 'boolean' || wire.source === wire.target
      || !catalog.has(wire.source) || !catalog.has(wire.target)
      || !Number.isFinite(wire.multiplier) || Math.abs(wire.multiplier) > 1000
      || !Number.isFinite(wire.offset) || Math.abs(wire.offset) > 1e6) {
      throw new Error('Invalid 3D Wire connection. Choose distinct available numeric channels.')
    }
    ids.add(wire.id)
  }
  const drivers = planModelWireDrivers(data)
  plans.set(data, { source, parameters: data.content?.parameters, drivers })
}

/** Give the draft an owned connection list, removing an empty optional record. */
function replaceConnections(data: Model3DData, connections: readonly ModelWireConnection[]): Model3DData {
  if (connections.length) return { ...data, wires: { version: 1, connections } }
  const { wires: _removed, ...next } = data
  return next
}

/** Add or replace a connection with a stable ID, validating before the caller
 * can publish the immutable result through the model draft's Undo command. */
export function withModelWire(data: Model3DData, connection: ModelWireConnection): Model3DData {
  const existing = data.wires?.connections ?? []
  const copy = { ...connection }
  const next = replaceConnections(data, existing.some(wire => wire.id === copy.id)
    ? existing.map(wire => wire.id === copy.id ? copy : wire)
    : [...existing, copy])
  assertModelWires(next)
  return next
}

/** Remove a connection by identity. A missing ID keeps the authored snapshot. */
export function withoutModelWire(data: Model3DData, id: string): Model3DData {
  const existing = data.wires?.connections
  if (!existing?.some(wire => wire.id === id)) return data
  return replaceConnections(data, existing.filter(wire => wire.id !== id))
}

/** Drop connections whose existing endpoint is being removed by the same
 * authored scene edit. Keep disabled connections while their paths exist. */
export function pruneModelWires(data: Model3DData): Model3DData {
  const existing = data.wires?.connections
  if (!existing?.length) return data
  const available = new Set(modelWirePaths(data))
  const remaining = existing.filter(wire => available.has(wire.source) && available.has(wire.target))
  return remaining.length === existing.length ? data : replaceConnections(data, remaining)
}
