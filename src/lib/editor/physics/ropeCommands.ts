import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { setMesh2DDeformation } from '@/lib/mesh2d/Mesh2DAuthoring'
import { assertPhysicsWorld, physicsWorldSettings } from '@/lib/physics/worldAuthoring'
import { assertPhysicsRope, newPhysicsRope } from '@/lib/simulation/rope/PhysicsRopeAuthoring'
import { isPhysicsRopeBakeCurrent, type PhysicsRopeBakeRecipe } from '@/lib/simulation/rope/PhysicsRopeBake'
import { buildRopeRestGeometry, createRopeLayer } from '@/lib/simulation/rope/RopeRibbon'
import type { Asset, ChronoScene, Layer } from '@/lib/types'
import type { PhysicsRopeAuthoring, PhysicsWorldAuthoring } from '@/lib/types/physics'
import type { EditorCommand } from '../commands-keyframe'
import { makeApplyMeshDeformationBakeCmd } from '../commands-mesh-deformation-bake'
import { makeAddLayerToTimelineCmd } from '../commands-timeline'

/** Publish an explicitly drawn Rope and its normal Mesh2D artwork together.
 * Both points are composition pixels. The artwork starts with identity TRS
 * and the existing Physics Scene Timeline gets ordinary layer membership. */
export function makeCreatePhysicsRopeCmd(startPx: Vec2, endPx: Vec2,
  ids = { ropeId: 'rope-' + crypto.randomUUID(), layerId: 'rope-mesh-' + crypto.randomUUID() }): EditorCommand {
  const rope = newPhysicsRope(ids.ropeId, ids.layerId, startPx, endPx)
  const layer = createRopeLayer(rope)
  return ropeCommand('Create Rope', scene => {
    const world = requiredWorld(scene)
    if (scene.layers.some(item => item.id === layer.id)) throw new Error('Rope artwork identity already exists.')
    const next = { ...withRopes(scene, world, [...(world.ropes ?? []), rope]), layers: [...scene.layers, layer] }
    const timelineId = physicsWorldSettings(scene).timelineId
    return scene.timelines.some(timeline => timeline.id === timelineId && timeline.layerIds !== undefined)
      ? makeAddLayerToTimelineCmd(timelineId, layer.id).execute(next) : next
  })
}

/** Replace one source record. Placement and segment edits regenerate its
 * ribbon in the same history step. Solver-only edits preserve the currently
 * bound clip as separately inspectable playback. Compatible UVs stay intact. */
export function makeUpdatePhysicsRopeCmd(rope: PhysicsRopeAuthoring): EditorCommand {
  assertPhysicsRope(rope)
  const nextSource = structuredClone(rope)
  return ropeCommand('Edit Rope', scene => {
    const world = requiredWorld(scene)
    const previous = requiredRope(world, rope.id)
    if (previous.layerId !== rope.layerId) throw new Error('Rope artwork identity cannot change.')
    const layer = requiredMesh(scene, rope.layerId)
    const from = buildRopeRestGeometry(previous), to = buildRopeRestGeometry(nextSource)
    const rigChanged = from.topology.topologyHash !== to.topology.topologyHash
    const positionChanged = from.positions.some((value, i) => value !== to.positions[i])
    const next = withRopes(scene, world, world.ropes!.map(item => item.id === rope.id ? nextSource : item))
    if (!rigChanged && !positionChanged) return next
    const mesh = layer.mesh2d!
    if (mesh.geometry.topology.topologyHash !== from.topology.topologyHash
      || mesh.geometry.positions.length !== from.positions.length
      || mesh.geometry.positions.some((value, i) => value !== from.positions[i])) {
      throw new Error('The Rope artwork has independent point edits. Restore its rest geometry before redrawing.')
    }
    const geometry = rigChanged ? to : { ...to, uvs: mesh.geometry.uvs }
    const edited = { ...layer, mesh2d: { ...mesh, geometry, pins: rigChanged ? undefined : mesh.pins, deformation: undefined } }
    return { ...next, layers: scene.layers.map(item => item.id === layer.id ? edited : item) }
  })
}

/** Remove the solver registration. The editable Mesh2D and its current asset
 * binding stay available as ordinary artwork. */
export function makeRemovePhysicsRopeCmd(ropeId: string): EditorCommand {
  return ropeCommand('Remove Rope from Physics Scene', scene => {
    const world = requiredWorld(scene)
    requiredRope(world, ropeId)
    return withRopes(scene, world, world.ropes!.filter(item => item.id !== ropeId))
  })
}

/** Atomically validate the complete scene, environment and pin-recipe
 * revision, then publish through the shared binary deformation command. */
export function makeApplyPhysicsRopeBakeCmd(recipe: PhysicsRopeBakeRecipe, asset: Asset): EditorCommand {
  const apply = makeApplyMeshDeformationBakeCmd({ recipe: recipe.meshRecipe, asset,
    playback: { startTimeMs: recipe.world.startTimeMs, playbackRate: 1, loop: false, sourceRecipeHash: recipe.source.revision } })
  return ropeCommand('Bake Rope', scene => {
    if (!isPhysicsRopeBakeCurrent(scene, recipe)) throw new Error('The Rope source changed. Prepare a new preview.')
    return apply.execute(scene)
  })
}

/** Clear the Rope's current binding. The managed binary asset remains in the
 * project library so its other references and Undo stay valid. */
export function makeClearPhysicsRopeBakeCmd(ropeId: string): EditorCommand {
  return ropeCommand('Clear Rope Bake', scene => {
    const rope = requiredRope(requiredWorld(scene), ropeId)
    const layer = requiredMesh(scene, rope.layerId)
    if (!layer.mesh2d?.deformation?.sourceRecipeHash) throw new Error('This Rope has no applied physics bake.')
    return { ...scene, layers: scene.layers.map(item => item.id === layer.id ? setMesh2DDeformation(item, null) : item) }
  })
}

/** Track all layer, timeline and physics changes as one reversible source
 * transaction. A failed edit never installs a partial snapshot. */
function ropeCommand(label: string, change: (scene: ChronoScene) => ChronoScene): EditorCommand {
  let before: ChronoScene | undefined
  return { label, execute(scene) { const next = change(scene); before = scene; return next },
    undo(scene) { return before ?? scene } }
}

function requiredWorld(scene: ChronoScene): PhysicsWorldAuthoring {
  if (!scene.physics?.world) throw new Error('Create a Physics Scene before using Rope.')
  return scene.physics.world
}

function requiredRope(world: PhysicsWorldAuthoring, id: string): PhysicsRopeAuthoring {
  const rope = world.ropes?.find(item => item.id === id)
  if (!rope) throw new Error('Choose a Rope in this Physics Scene.')
  return rope
}

function requiredMesh(scene: ChronoScene, id: string): Layer {
  const mesh = scene.layers.find(layer => layer.id === id)
  if (mesh?.type !== 'mesh2d' || !mesh.mesh2d) throw new Error('The Rope artwork is missing.')
  return mesh
}

function withRopes(scene: ChronoScene, world: PhysicsWorldAuthoring, ropes: readonly PhysicsRopeAuthoring[]): ChronoScene {
  const next = { ...world, ropes }
  assertPhysicsWorld(next)
  return { ...scene, physics: { ...scene.physics!, world: next } }
}
