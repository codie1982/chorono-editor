import type { ChronoScene } from '../../types'
import { parseTrackTarget } from '../../timeline/TrackTargetParser'
import { propertyPathsOverlap } from '../../scene/properties/propertyPathsOverlap'
import { assertMeshSkin2D, assertSkinUnit } from './SkinWeights'

/** Admit portable skin records and their supported Timeline channels. Missing
 * bones/stale rest geometry remain saveable diagnostics; malformed attributes,
 * orphan envelope tracks and animated rest/weight arrays are rejected. Scalar
 * controllers may drive the global envelope; frame materialization clamps it
 * consistently to [0,1]. No source normalization or mutation takes place. */
export function assertSceneSkinData(scene: Pick<ChronoScene, 'layers' | 'timelines'>): void {
  const layers = new Map(scene.layers.map(layer => [layer.id, layer]))
  for (const layer of scene.layers) if (layer.mesh2d?.skin) {
    if (layer.type !== 'mesh2d') throw new Error('Only Mesh2D can own a weighted skin.')
    assertMeshSkin2D(layer.mesh2d.skin)
  }
  for (const timeline of scene.timelines ?? []) for (const track of timeline.tracks) {
    const target = parseTrackTarget(track.target)
    if (target?.entityType !== 'layer') continue
    const layer = layers.get(target.entityId), path = target.propertyPath
    if (layer?.mesh2d?.skin && ['mesh2d.geometry', 'mesh2d.source'].some(field => propertyPathsOverlap(field, path))) {
      throw new Error('Weighted skin rest geometry cannot be animated. Use a deformation clip or rebind.')
    }
    if (path !== 'mesh2d.skin' && !path.startsWith('mesh2d.skin.')) continue
    if (!layer?.mesh2d?.skin || path !== 'mesh2d.skin.envelope') throw new Error('Skin Timeline channels require a binding and support only the global envelope.')
    for (const key of track.keyframes) assertSkinUnit(key.value)
  }
}
