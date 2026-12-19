import { LATTICE_TYPE, readLattice, resetLattice } from '../../modifiers/mesh/LatticeModifier'
import { componentLabels } from '../../geometry/mesh2d/edit/componentTools'
import { planarMeshEditEnd,withPlanarMeshEdit } from './meshEditStageId'
import type { AnimatableValue, ChronoScene, Layer } from '../../types'
import type { EditorCommand } from '../commands-keyframe'
import type { ModifierGeometry, ModifierRecord, GeometryModifierStackData } from '../../modifiers'
import { geometryModifierRegistry, modifierStackService } from '../../modifiers'
import { applySplineModifierTargets, captureSplineModifierSelection, type SplineModifierSelection } from '../../modifiers/spline/selectionScope'
import { meshModifierRestIdentity } from '../../modifiers/mesh/restIdentity'
import { captureMeshModifierSelection, type MeshModifierSelection } from './meshSelectionScope'
import { uid } from '../../spline/util/uid'
import { assertLayerAncestors } from '../../scene/hierarchy/assertLayerAncestors'

import { hasModifierParameterAnimation, removeModifierParameterTracks } from '../../modifiers/parameterAnimation'
import { sampleModifierStackForFrame } from '../../modifiers/scene'
import { modifierGeometryDriverReason } from '../../modifiers/sourcePolicy'
import { accumulateMeshTransform, readMeshTransformSettings } from '../../modifiers/mesh/meshTransformSettings'
import { meshTopologyChanges } from '../../geometry/mesh2d/edit/topologyChanges'
import type { MeshTopologyEdit } from '../../geometry/mesh2d/edit/topologyEdit'
import { accumulateMeshVertexEdits, readMeshVertexEdits } from '../../modifiers/mesh/meshVertexEdits'
export { editable as editableGeometryLayer }

/** Static geometry authority. Transform/paint playback remains supported;
 * source/topology drivers cannot be silently captured at one evaluated pose. */
function editable(scene: ChronoScene, id: string): Layer {
  const layer = scene.layers.find(item => item.id === id)
  if (!layer || layer.locked || layer.frozen || layer.hidden || layer.instanceOf || layer.booleanResultFor || layer.booleanOperation)
    throw new Error('Select an unlocked independent geometry source.')
  assertLayerAncestors(scene, layer, { editable: true })
  const reason = modifierGeometryDriverReason(scene, layer)
  if (reason) throw new Error(reason)
  return layer
}

/** CAS command over a complete recomputed result. Undo restores the exact base,
 * stack order/settings, result and unrelated source. No preview mutates history. */
function replace(scene: ChronoScene, layer: Layer, stack: GeometryModifierStackData | null, label: string, bakedRecipe?: GeometryModifierStackData): EditorCommand {
  const result = stack ? modifierStackService.execute(layer, stack) : modifierStackService.bake(layer, bakedRecipe)
  const retained = new Set(stack?.modifiers.map(record => record.id))
  const removed = new Set(layer.modifierStack?.modifiers.filter(record => !retained.has(record.id)).map(record => record.id))
  const candidate = { ...scene, layers: scene.layers.map(item => item.id === layer.id ? result : item),
    timelines: removeModifierParameterTracks(scene, layer.id, removed) }
  return { label, execute(current) {
    if (current !== scene) throw new Error('Scene changed while editing modifiers. Apply again from the current source.')
    editable(current, layer.id)
    return candidate
  }, undo: () => scene }
}

/** Add a real, persisted instance. Valid defaults enable immediately. When the
 * solver rejects a default (e.g. no sharp corners), add it explicitly disabled
 * so its settings can be configured without admitting an invalid result.
 * Optional initialSettings validates/applies the first recipe atomically; old
 * callers retain defaults. Only one input-editing owner is admitted per stack. */
export function prepareAddModifier(scene: ChronoScene, layerId: string, type: string,
  selection?: SplineModifierSelection | MeshModifierSelection, initialSettings?: Readonly<Record<string, unknown>>) {
  const layer = editable(scene, layerId), stack = modifierStackService.stackFor(layer)
  const input = modifierStackService.evaluator.execute(stack, { layerId })
  const definition = geometryModifierRegistry.get(type).descriptor
  if (!definition.addable || !definition.inputs.includes(input.kind)) throw new Error(`${definition.label} is not available for ${input.kind}.`)
  let id: string
  do { id = uid('modifier') } while (stack.modifiers.some(item => item.id === id))
  if (definition.sourceEditing && stack.modifiers.some(item => geometryModifierRegistry.get(item.type).descriptor.sourceEditing)) throw new Error('This stack already has a live source owner. Edit its Outline settings instead.')
  let record = geometryModifierRegistry.newRecord(type, id, input)
  if (initialSettings) record = geometryModifierRegistry.create({ ...record, settings:
    type === LATTICE_TYPE ? stageSettings(scene,layerId,record,input,initialSettings) : { ...record.settings, ...initialSettings } }).toRecord()
  if (selection && 'kind' in selection) {
    if (input.kind !== 'mesh2d' || !definition.meshVertexScope)
      throw new Error(`${definition.label} is only available on the whole mesh.`)
    record = { ...record, settings: { ...record.settings, vertexScope: captureMeshModifierSelection(input.mesh.geometry, layer, selection) } }
  } else if (selection) {
    if (input.kind !== 'spline') throw new Error('Spline components require a Spline modifier input.')
    record = { ...record, settings: captureSplineModifierSelection(input.spline, definition, selection, record.settings) }
  }
  let candidate = { ...stack, modifiers: [...stack.modifiers, record] }, warning: string | undefined
  try { modifierStackService.execute(layer, candidate) } catch (error) {
    warning = `Added disabled: ${error instanceof Error ? error.message : String(error)}`
    record = { ...record, enabled: false }; candidate = { ...stack, modifiers: [...stack.modifiers, record] }
  }
  return { modifierId: id, warning, command: replace(scene, layer, candidate, `Add ${definition.label} modifier`) }
}

/** Update one instance's own settings, never a derived result geometry. Explicit
 * targets capture topology identity so reordered upstream stages cannot rebind
 * the same IDs to different corners. Asset existence is checked when chosen. */
export function makeSetModifierSettingsCmd(scene: ChronoScene, layerId: string, modifierId: string, patch: Readonly<Record<string, unknown>>): EditorCommand {
  return makeExecuteModifierStackCmd(scene, layerId, { [modifierId]: patch })
}

/** Rename an existing row without changing its geometry or Timeline identity.
 * A blank input restores the strategy's default label. Undo restores the
 * exact original record and rejects changes against a stale scene snapshot. */
export function makeRenameModifierCmd(scene: ChronoScene, layerId: string, id: string, name: string): EditorCommand {
  const layer = scene.layers.find(item => item.id === layerId)
  const stack = layer?.modifierStack
  if (!layer || !stack || !stack.modifiers.some(record => record.id === id))
    throw new Error('Modifier no longer exists.')
  if (layer.locked || layer.hidden || layer.frozen || layer.instanceOf) throw new Error('Choose an editable layer.')
  assertLayerAncestors(scene, layer, { editable: true })
  const normalized = name.trim()
  if (normalized.length > 120) throw new Error('Modifier names can contain up to 120 characters.')
  const modifiers = stack.modifiers.map(record => {
    if (record.id !== id) return record
    const { name: _name, ...base } = record
    return normalized ? { ...base, name: normalized } : base
  })
  const next = { ...layer, modifierStack: { ...stack, modifiers } }
  return { label: 'Rename modifier', execute(current) {
    if (current !== scene) throw new Error('Scene changed while renaming the modifier.')
    return { ...current, layers: current.layers.map(item => item === layer ? next : item) }
  }, undo: () => scene }
}

/** Stage all supplied settings, execute the complete ordered pipeline and
 * commit only its final validated output in one undo command. Pending UI edits
 * never alter object geometry. A failing stage leaves both scene and history
 * untouched. Prefix execution supplies each instance's actual input contract.
 * Optional enableIds activates existing owners in the SAME Undo as settings;
 * omission preserves the old enabled-state contract. */
export function makeExecuteModifierStackCmd(scene: ChronoScene, layerId: string,
  patches: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {}, options: { enableIds?: readonly string[] } = {}): EditorCommand {
  const layer = editable(scene, layerId), stack = modifierStackService.stackFor(layer)
  for (const id of Object.keys(patches)) if (!stack.modifiers.some(item => item.id === id)) throw new Error('Modifier no longer exists.')
  for (const id of options.enableIds ?? []) if (!stack.modifiers.some(item => item.id === id)) throw new Error('Modifier no longer exists.')
  const modifiers = stack.modifiers.map(item => options.enableIds?.includes(item.id) ? { ...item, enabled: true } : item)
  for (let index = 0; index < modifiers.length; index++) {
    const before = modifiers[index], patch = patches[before.id]
    if (!patch) continue
    const input = modifierStackService.evaluator.execute({ ...stack, modifiers }, { layerId }, index)
    modifiers[index] = { ...before, settings: stageSettings(scene, layerId, before, input, patch) }
  }
  return replace(scene, layer, { ...stack, modifiers }, 'Execute modifier stack')
}

/** Instance-owned schema validation happens in its class. This integration
 * adapter admits scene asset references and captures explicit topology targets. */
function stageSettings(scene: ChronoScene, layerId:string, before: ModifierRecord, input: ModifierGeometry,
  patch: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const definition = geometryModifierRegistry.get(before.type).descriptor
  if (before.type === LATTICE_TYPE) {
    const current = readLattice(before.settings)
    const columns = patch.columns === undefined ? current.columns : patch.columns
    const rows = patch.rows === undefined ? current.rows : patch.rows
    if (columns !== current.columns || rows !== current.rows) {
      if (latticeHasDrivers(scene,layerId,before.id))
        throw new Error('Keep the current resolution or add a separate FFD. This lattice has animation or wires.')
      if (current.offsets.some(p=>p.x || p.y)) throw new Error('Reset and apply this lattice before changing resolution, or add another FFD.')
      if (typeof columns !== 'number' || typeof rows !== 'number') throw new Error('Invalid lattice dimensions.')
      return { topologyHash:before.settings.topologyHash, ...(before.settings.vertexScope ? {vertexScope:before.settings.vertexScope} : {}),
        ...resetLattice(columns,rows), ...patch }
    }
  }
  const merged = { ...before.settings, ...structuredClone(patch) }
  const settings: Record<string, unknown> = input.kind === 'spline'
    ? { ...applySplineModifierTargets(input.spline, definition, merged, patch, before.settings.selectionTopology !== undefined) }
    : merged
  if (typeof patch.assetId === 'string' && patch.assetId) {
    const field = definition.fields.find(item => item.kind === 'asset')
    if (field && !scene.assets.some(asset => asset.id === patch.assetId && asset.type === field.assetType)) throw new Error('Choose an existing compatible deformation asset.')
    if (input.kind === 'mesh2d') { settings.topologyHash = input.mesh.geometry.topology.topologyHash; settings.restIdentity = meshModifierRestIdentity(input.mesh.geometry) }
  }
  return settings
}

/** Structural edits must preserve Timeline and Wire addresses across every
 * scene timeline, even while the target modifier is disabled. */
export function latticeHasDrivers(scene:ChronoScene,layerId:string,id:string) {
  const prefix = 'modifierStack.'+id+'.settings.'
  return scene.timelines.some(t=>t.tracks.some(track=>track.target.startsWith('layers.'+layerId+'.'+prefix))) ||
    !!scene.parameterWires?.some(wire=>[wire.source,wire.target].some(ref=>ref.layerId===layerId && ref.propertyPath.startsWith(prefix)))
}

/** Duplicate only this modifier's authored settings, with a fresh ID. Existing
 * tracks and wires remain on the original. Reject invalid ordering atomically. */
export function prepareDuplicateModifier(scene:ChronoScene,layerId:string,id:string) {
  const layer=editable(scene,layerId), stack=modifierStackService.stackFor(layer)
  const index=stack.modifiers.findIndex(row=>row.id===id), original=stack.modifiers[index]
  if (!original || !geometryModifierRegistry.get(original.type).descriptor.addable)
    throw new Error('This source step cannot be duplicated.')
  const copy={...structuredClone(original),id:uid('modifier')}
  const modifiers=[...stack.modifiers]
  modifiers.splice(index+1,0,copy)
  return {modifierId:copy.id,command:replace(scene,layer,{...stack,modifiers},'Duplicate modifier')}
}

/** Toggle by stable instance ID. Incompatible conversion/deformation order
 * refuses atomically; disabled stages do not change the geometry type. */
export function makeToggleModifierCmd(scene: ChronoScene, layerId: string, id: string, enabled: boolean): EditorCommand {
  const layer = editable(scene, layerId), stack = modifierStackService.stackFor(layer)
  if (!stack.modifiers.some(item => item.id === id)) throw new Error('Modifier no longer exists.')
  return replace(scene, layer, { ...stack, modifiers: stack.modifiers.map(item => item.id === id ? { ...item, enabled } : item) }, enabled ? 'Enable modifier' : 'Disable modifier')
}
/** Retain stable associations until the author explicitly removes the Wire. */
function assertNoModifierWires(scene: ChronoScene, layerId: string, ids: readonly string[]): void {
  const paths = ids.map(id => 'modifierStack.' + id + '.settings.')
  if (scene.parameterWires?.some(wire => [wire.source, wire.target].some(ref =>
    ref.layerId === layerId && paths.some(path => ref.propertyPath.startsWith(path))))) {
    throw new Error('Remove Wires using these modifier settings before removing or collapsing the stack.')
  }
}

/** Remove any dependency-compatible stage, not only the final list row. */
export function makeRemoveModifierCmd(scene: ChronoScene, layerId: string, id: string): EditorCommand {
  const layer = editable(scene, layerId), stack = modifierStackService.stackFor(layer)
  if (!stack.modifiers.some(item => item.id === id)) throw new Error('Modifier no longer exists.')
  assertNoModifierWires(scene, layerId, [id])
  return replace(scene, layer, { ...stack, modifiers: stack.modifiers.filter(item => item.id !== id) }, 'Remove modifier')
}
/** Ordered move uses the same evaluator as settings/render/output. No silent
 * source-type adaptation or automatic target remapping is performed. */
export function makeMoveModifierCmd(scene: ChronoScene, layerId: string, id: string, direction: number): EditorCommand {
  const layer = editable(scene, layerId), stack = modifierStackService.stackFor(layer)
  const index = stack.modifiers.findIndex(item => item.id === id), next = index + direction
  if (index < 0 || !Number.isInteger(direction) || direction === 0 || next < 0 || next >= stack.modifiers.length)
    throw new Error('Modifier cannot move past the stack boundary.')
  const modifiers = [...stack.modifiers]
  const [moved] = modifiers.splice(index, 1)
  modifiers.splice(next, 0, moved)
  return replace(scene, layer, { ...stack, modifiers }, 'Reorder modifiers')
}
/** Collapse to editable geometry. Animated stacks require the host's explicit
 * frame overrides in composition context. Freeze the evaluated stage settings,
 * then remove only the dropped rows' tracks in the same command. Undo restores
 * the original recipe, targets, settings and tracks exactly. */
export function makeBakeModifierStackCmd(scene: ChronoScene, layerId: string,
  frame?: { readonly overrides: ReadonlyMap<string, AnimatableValue> }): EditorCommand {
  const layer = editable(scene, layerId)
  assertNoModifierWires(scene, layerId, layer.modifierStack?.modifiers.map(row => row.id) ?? [])
  const animated = hasModifierParameterAnimation(scene, layerId)
  if (animated && !frame) throw new Error('Remove modifier parameter keys or explicitly collapse at the playhead. Collapse produces static geometry.')
  const bakedRecipe = animated && frame ? sampleModifierStackForFrame(layer, modifierStackService.stackFor(layer), frame.overrides) : undefined
  return replace(scene, layer, null, 'Bake modifier stack', bakedRecipe)
}
/** Source editing/rebuild recomputes downstream from the new base. Resetting
 * converted point overrides is explicit; ordinary parameter edits never guess. */
export function makeSetModifierSourceCmd(scene: ChronoScene, layerId: string, source: ModifierGeometry, resetConvertedEdits = false): EditorCommand {
  const layer = editable(scene, layerId), stack = modifierStackService.stackFor(layer)
  const modifiers: readonly ModifierRecord[] = resetConvertedEdits ? stack.modifiers.map(item => {
    if (item.type !== 'convertSpline') return item
    const { edited: _edited, ...settings } = item.settings; return { ...item, settings }
  }) : stack.modifiers
  return replace(scene, layer, { ...stack, source: structuredClone(source), modifiers }, 'Update modifier source')
}

/** Only a Convert Spline with an authored replacement has a source override
 * to rebuild. Ordinary splines and untouched converted sources have no reset. */
export function hasConvertedSplineSourceEdits(stack: GeometryModifierStackData): boolean {
  return stack.modifiers.some(record => record.type === 'convertSpline' && record.settings.edited !== undefined)
}

/** Restore procedural source geometry while preserving the ordered stack.
 * The full evaluator rechecks later modifier targets before anything changes. */
export function makeRebuildModifierSourceCmd(scene: ChronoScene, layerId: string): EditorCommand {
  const stack = modifierStackService.stackFor(editable(scene, layerId))
  if (!hasConvertedSplineSourceEdits(stack)) throw new Error('This source has no converted spline edits to rebuild.')
  return { ...makeSetModifierSourceCmd(scene, layerId, stack.source, true), label: 'Rebuild from source' }
}

/** Convert through the registry without discarding existing modifiers. Shape →
 * Mesh adds the necessary Spline representation stage in memory/the same stack,
 * never a second scene object. Existing serializable source remains canonical. */
export function prepareConvertModifierStack(scene: ChronoScene, layerId: string, target: 'spline' | 'mesh2d') {
  const layer = editable(scene, layerId), stack = modifierStackService.stackFor(layer)
  let geometry = modifierStackService.evaluator.execute(stack, { layerId })
  const modifiers = [...stack.modifiers], taken = new Set(modifiers.map(item => item.id))
  const append = (type: string) => {
    let id: string
    do { id = uid('modifier') } while (taken.has(id))
    taken.add(id)
    const record = geometryModifierRegistry.newRecord(type, id, geometry)
    geometry = geometryModifierRegistry.create(record).execute(geometry, { layerId }); modifiers.push(record)
  }
  if (target === 'mesh2d') {
    if (geometry.kind === 'shape') append('convertSpline')
    if (geometry.kind !== 'spline') throw new Error('This object is already a 2D Mesh.')
    append('convertMesh2d')
  } else append('convertSpline')
  return { layerId, command: replace(scene, layer, { ...stack, modifiers }, `Convert to ${target === 'spline' ? 'Spline' : '2D Mesh'}`) }
}

/** One geometry-only edit against the gesture-start scene. A new session ID
 * appends a stage; an existing enabled tail Edit Mesh composes the delta AFTER
 * its current affine. Repeated previews never accumulate on a preview result.
 * Non-tail/disabled/other-type IDs refuse instead of silently changing order.
 * Each command has its own exact Undo snapshot, independent of the shared ID. */
export function makeTransformMeshGeometryCmd(scene: ChronoScene, layerId: string, modifierId: string,
  settings: Readonly<Record<string, unknown>>, vertexIds?: readonly string[], weights?: ReadonlyMap<string, number>): EditorCommand {
  const layer = editable(scene, layerId), stack = modifierStackService.stackFor(layer)
  if (layer.type !== 'mesh2d') throw new Error('Select a Mesh to edit its geometry.')
  const index = stack.modifiers.findIndex(item => item.id === modifierId), previous = stack.modifiers[index]
  if (previous && (index !== planarMeshEditEnd(stack.modifiers) - 1 || previous.type !== 'meshTransform' || !previous.enabled))
    throw new Error('Keep the active Edit Mesh enabled at the end of the stack, or exit and re-enter Edit mode.')
  const delta = readMeshTransformSettings(settings)
  const combined = vertexIds ? previous ? readMeshTransformSettings(previous.settings)
    : { ...delta, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }
    : previous ? accumulateMeshTransform(readMeshTransformSettings(previous.settings), delta) : delta
  const vertexEdits = accumulateMeshVertexEdits(previous?.settings, layer.mesh2d!.geometry, delta, vertexIds, weights)
  const record: ModifierRecord = { id: modifierId, type: 'meshTransform', version: 1, enabled: true, settings: { ...(previous?.settings.topologySteps ? {topologySteps: previous.settings.topologySteps} : {}), ...combined, ...(vertexEdits ? { vertexEdits } : {}) } }
  const modifiers = withPlanarMeshEdit(stack.modifiers,previous,record)
  return replace(scene, layer, { ...stack, modifiers }, 'Transform mesh geometry')
}

/** Freeze the pending local transform before the topology edit and keep future
 * movements in the same tail stage. Replace evaluates atomically against the
 * captured scene and restores the exact source/stack on Undo. The changes
 * getter lazily reports stable IDs and replacement components from this result. */
export function makeMeshTopologyCmd(scene: ChronoScene, layerId: string, modifierId: string, edit: MeshTopologyEdit) {
  const layer = editable(scene, layerId),
    mesh = layer.mesh2d
  if (!mesh || layer.type !== 'mesh2d') throw new Error('Select a Mesh.')
  if (layer.mesh2d?.pins?.vertexIds.length || layer.mesh2d?.deformation || mesh.skin || mesh.spatial)
    throw new Error('Remove pins, skin, deformation or vertex Z bindings before changing topology.')
  if (mesh.geometry.topology.topologyHash !== edit.topologyHash) throw new Error('Mesh topology changed. Select again.')
  const stack = modifierStackService.stackFor(layer),
    previous = stack.modifiers.find((r) => r.id === modifierId)
  if (previous && (previous !== stack.modifiers[planarMeshEditEnd(stack.modifiers)-1] || !previous.enabled || previous.type !== 'meshTransform'))
    throw new Error('Re-enter Mesh Edit to use an enabled tail Edit Mesh.')
  const identity = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, pivotX: 0, pivotY: 0 }
  const prior: Readonly<Record<string, unknown>> = previous?.settings ?? identity
  const { topologySteps = [], ...transform } = prior
  if (!Array.isArray(topologySteps)) throw new Error('Invalid Edit Mesh history.')
  const source =
    stack.source.kind === 'mesh2d' && stack.source.mesh.geometry.topology.topologyHash === edit.topologyHash
      ? stack.source.mesh.source
      : mesh.source
  const action = {
    ...edit,
    ...(source.kind === 'structuredGrid' && !mesh.geometry.topology.quadIndices ? { legacyGrid: source } : {}),
  }
  const record: ModifierRecord = {
    id: modifierId,
    type: 'meshTransform',
    version: 1,
    enabled: true,
    settings: { ...identity, topologySteps: [...topologySteps, { transform, edit: action }] },
  }
  const modifiers = withPlanarMeshEdit(stack.modifiers,previous,record)
  const command = replace(
    scene,
    layer,
    { ...stack, modifiers },
    { ...componentLabels, connectEdges: 'Connect Edges', addVertex: 'Add Vertex', connectVertices: 'Connect Vertices',
      breakVertices: 'Break Vertices', deleteVertex: 'Delete Vertex', collapseVertices: 'Collapse Vertices',
      splitEdge: 'Split Edge', fill: 'Fill', flipEdge: 'Flip Edge', deleteFace: 'Delete Face',
      weldVertices: 'Weld Vertices', targetWeld: 'Target Weld', extrudeVertex: 'Extrude Vertex', chamferVertex: 'Chamfer Vertex' }[edit.kind],
  )
  return {
    ...command,
    get changes() {
      const after = command.execute(scene).layers.find((item) => item.id === layerId)!.mesh2d!
      return meshTopologyChanges(mesh.geometry, after.geometry, action)
    },
  }
}

/** Apply independent layout translations after existing edits in the same
 * tail stage. Hash validation, face validity, pins and undo follow gesture rules. */
export function makeMeshLayoutCmd(
  scene: ChronoScene,
  layerId: string,
  modifierId: string,
  deltas: ReadonlyMap<string, { x: number; y: number }>,
) {
  const layer = editable(scene, layerId),
    mesh = layer.mesh2d
  if (!mesh) throw new Error('Select a Mesh.')
  if (!Array.from(deltas.values()).some((d) => Math.hypot(d.x, d.y) > 1e-9)) return null
  const stack = modifierStackService.stackFor(layer),
    previous = stack.modifiers.find((r) => r.id === modifierId)
  if (previous && (previous !== stack.modifiers[planarMeshEditEnd(stack.modifiers)-1] || !previous.enabled || previous.type !== 'meshTransform'))
    throw new Error('Re-enter Edit Mesh.')
  const settings = previous?.settings ?? { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, pivotX: 0, pivotY: 0 }
  const old = readMeshVertexEdits(settings),
    topologyHash = mesh.geometry.topology.topologyHash
  if (old && old.topologyHash !== topologyHash) throw new Error('Mesh topology changed.')
  const map = new Map(old?.offsets.map(([id, x, y]) => [id, { x, y }]))
  deltas.forEach((d, id) => {
    const p = map.get(id)
    map.set(id, { x: (p?.x ?? 0) + d.x, y: (p?.y ?? 0) + d.y })
  })
  const record: ModifierRecord = {
    id: modifierId,
    type: 'meshTransform',
    version: 1,
    enabled: true,
    settings: {
      ...settings,
      vertexEdits: {
        topologyHash,
        offsets: Array.from(map, ([id, p]) => [id, p.x, p.y]),
      },
    },
  }
  return replace(
    scene,
    layer,
    { ...stack, modifiers: withPlanarMeshEdit(stack.modifiers,previous,record) },
    'Arrange mesh components',
  )
}
