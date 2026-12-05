import { selectMesh2DPinPreset, setMesh2DDeformation, setMesh2DPins, type Mesh2DPinPreset } from '@/lib/mesh2d/Mesh2DAuthoring'
import { assertPhysicsWorld, physicsWorldSettings } from '@/lib/physics/worldAuthoring'
import { assertPhysicsCloth, isPhysicsClothMesh, newPhysicsCloth } from '@/lib/simulation/cloth/PhysicsClothAuthoring'
import { isPhysicsClothBakeCurrent, type PhysicsClothBakeRecipe } from '@/lib/simulation/cloth/PhysicsClothBake'
import type { Asset, ChronoScene } from '@/lib/types'
import type { PhysicsClothAuthoring, PhysicsWorldAuthoring } from '@/lib/types/physics'
import type { EditorCommand } from '../commands-keyframe'
import { makeApplyMeshDeformationBakeCmd } from '../commands-mesh-deformation-bake'
import { makeAddLayerToTimelineCmd } from '../commands-timeline'

/** Register an explicit, already authored Mesh2D. Keep its current pins,
 * including an empty authored selection. A fresh setup pins top corners. */
export function makeAddPhysicsClothCmd(layerId: string, id = 'cloth-' + crypto.randomUUID()): EditorCommand {
  const cloth = newPhysicsCloth(id, layerId)
  return editCloth('Add Cloth', scene => {
    const world = requiredWorld(scene)
    const layer = scene.layers.find(item => item.id === layerId)
    if (!layer || !isPhysicsClothMesh(layer) || layer.modifierStack?.modifiers.some(item => item.enabled)) {
      throw new Error('Choose an existing fixed-topology Mesh2D for Cloth.')
    }
    const next = withCloths(scene, world, [...(world.cloths ?? []), cloth])
    const bound = { ...next, layers: scene.layers.map(item => item.id === layerId && !item.mesh2d?.pins
      ? selectMesh2DPinPreset(item, 'topCorners') : item) }
    const timelineId = physicsWorldSettings(scene).timelineId
    return scene.timelines.some(timeline => timeline.id === timelineId && timeline.layerIds !== undefined)
      ? makeAddLayerToTimelineCmd(timelineId, layerId).execute(bound) : bound
  })
}

/** Update physical settings independently of mesh topology, shape and UVs. */
export function makeUpdatePhysicsClothCmd(cloth: PhysicsClothAuthoring): EditorCommand {
  assertPhysicsCloth(cloth)
  const captured = structuredClone(cloth)
  return editCloth('Edit Cloth', scene => {
    const world = requiredWorld(scene)
    if (requiredCloth(world, cloth.id).layerId !== cloth.layerId) throw new Error('Cloth mesh identity cannot change.')
    return withCloths(scene, world, world.cloths!.map(item => item.id === cloth.id ? captured : item))
  })
}

/** Update the mesh's existing stable-ID pin selection in one Undo step. */
export function makeSetPhysicsClothPinsCmd(id: string, preset: Mesh2DPinPreset | 'none'): EditorCommand {
  return editCloth('Set Cloth Pins', scene => {
    const cloth = requiredCloth(requiredWorld(scene), id)
    if (!scene.layers.some(item => item.id === cloth.layerId)) throw new Error('The Cloth mesh is missing.')
    return { ...scene, layers: scene.layers.map(layer => layer.id !== cloth.layerId ? layer
      : preset === 'none' ? setMesh2DPins(layer, []) : selectMesh2DPinPreset(layer, preset)) }
  })
}

/** Remove explicit Cloth membership while keeping normal editable artwork. */
export function makeRemovePhysicsClothCmd(id: string): EditorCommand {
  return editCloth('Remove Cloth Setup', scene => {
    const world = requiredWorld(scene)
    requiredCloth(world, id)
    return withCloths(scene, world, world.cloths!.filter(item => item.id !== id))
  })
}

/** Bind the existing fixed-topology binary asset only when the complete live
 * authored mesh, environment, pins and selected Timeline still match. */
export function makeApplyPhysicsClothBakeCmd(recipe: PhysicsClothBakeRecipe, asset: Asset): EditorCommand {
  const apply = makeApplyMeshDeformationBakeCmd({ recipe: recipe.meshRecipe, asset,
    playback: { startTimeMs: recipe.world.startTimeMs, playbackRate: 1, loop: false, sourceRecipeHash: recipe.source.revision } })
  return editCloth('Bake Cloth', scene => {
    if (!isPhysicsClothBakeCurrent(scene, recipe)) throw new Error('The Cloth source changed. Prepare a new preview.')
    return apply.execute(scene)
  })
}

/** Clear the playback binding. The texture, pins and referenced library
 * assets stay document-owned and available to Undo. */
export function makeClearPhysicsClothBakeCmd(id: string): EditorCommand {
  return editCloth('Clear Cloth Bake', scene => {
    const cloth = requiredCloth(requiredWorld(scene), id)
    const layer = scene.layers.find(item => item.id === cloth.layerId)
    if (!layer?.mesh2d?.deformation?.sourceRecipeHash) throw new Error('This Cloth has no applied physics bake.')
    return { ...scene, layers: scene.layers.map(item => item.id === layer.id ? setMesh2DDeformation(item, null) : item) }
  })
}

function editCloth(label: string, change: (scene: ChronoScene) => ChronoScene): EditorCommand {
  let before: ChronoScene | undefined
  return { label, execute(scene) { const next = change(scene); before = scene; return next },
    undo(scene) { return before ?? scene } }
}

function requiredWorld(scene: ChronoScene): PhysicsWorldAuthoring {
  if (!scene.physics?.world) throw new Error('Create a Physics Scene before using Cloth.')
  return scene.physics.world
}

function requiredCloth(world: PhysicsWorldAuthoring, id: string): PhysicsClothAuthoring {
  const cloth = world.cloths?.find(item => item.id === id)
  if (!cloth) throw new Error('Choose a Cloth source in this Physics Scene.')
  return cloth
}

function withCloths(scene: ChronoScene, world: PhysicsWorldAuthoring, cloths: readonly PhysicsClothAuthoring[]): ChronoScene {
  const next = { ...world, cloths }
  assertPhysicsWorld(next)
  return { ...scene, physics: { ...scene.physics!, world: next } }
}
