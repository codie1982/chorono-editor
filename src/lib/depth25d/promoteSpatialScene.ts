import type { ChronoScene } from '../types'
import { usesSpatialSource } from './spatialChannels'
/** Promote additive optical/tilt source to v2 at command publication. Legacy
 * group XY/TRS remains ignored. No advanced payload means identity; promotion
 * needs an existing camera and never guesses one during a generic property edit. */
export function promoteSpatialScene(scene:ChronoScene):ChronoScene {
  const advanced=usesSpatialSource(scene)
  if(!advanced||scene.composition.depth25d?.schemaVersion===2)return scene
  const settings=scene.composition.depth25d
  if(!settings||!scene.layers.some(l=>l.id===settings.cameraId&&l.camera25d))throw new Error('Create a 2.5D camera before editing spatial pose.')
  return {...scene,composition:{...scene.composition,depth25d:{...settings,schemaVersion:2}}}
}
