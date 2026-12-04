import type { Asset, ChronoScene, Layer } from '@/lib/types'
import type { PhysicsRegionPx, PhysicsWorldAuthoring } from '@/lib/types/physics'
import type { EditorCommand } from '../commands-keyframe'

/** Take a single history snapshot for one editable simulation state transition.
 * A failed change leaves both the previous scene and Undo owner untouched. */
export function editSimulationSource(label: string, change: (scene: ChronoScene) => ChronoScene): EditorCommand {
  let before: ChronoScene | undefined
  return { label, execute(scene) { const next = change(scene); before = scene; return next },
    undo(scene) { return before ?? scene } }
}

/** Scope simulation setup edits to an explicit Physics Scene. */
export function requiredSimulationWorld(scene: ChronoScene, name: string): PhysicsWorldAuthoring {
  if (!scene.physics?.world) throw new Error('Create a Physics Scene before using ' + name + '.')
  return scene.physics.world
}

/** Remove a replaced/cleared cache when it has no other explicit occurrence.
 * History retains the prior asset through the existing editor owner. */
export function removeOrphanSimulationClip(scene: ChronoScene, layer: Layer,
  binding: 'fluidPlayback' | 'gasPlayback', type: Asset['type']): ChronoScene {
  const id = layer[binding]?.assetId
  if (!id || scene.layers.some(item => item.id !== layer.id && item[binding]?.assetId === id)) return scene
  return { ...scene, assets: scene.assets.filter(asset => asset.id !== id || asset.type !== type) }
}

/** Preserve the authored display offset when the source or accepted domain
 * changes its local origin and selection bounds. */
export function placeSimulationLayer(layer: Layer, origin: Pick<PhysicsRegionPx, 'x' | 'y'>, bounds: PhysicsRegionPx): Layer {
  return { ...layer, size: { width: bounds.width, height: bounds.height },
    transform: { ...layer.transform, x: layer.transform.x + bounds.x - origin.x, y: layer.transform.y + bounds.y - origin.y } }
}
