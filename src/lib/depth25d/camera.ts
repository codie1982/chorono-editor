import type { Layer } from '../types'
import { newGroupLayer } from '../registry/definitions/scene/GroupDefinition'

/** Create a nonvisual planar camera controller. Reuses group identity/lifecycle;
 * no mesh, renderer resource or 3D model scene is created. At defaults, Z=0
 * artwork projects 1:1. More-positive camera Z dollies toward the artwork. */
export function newDepth25DCamera(): Layer {
  return { ...newGroupLayer(), name: '2.5D Camera', depth25d: { z: -1000 }, camera25d: { schemaVersion: 1, focalLength: 1000, near: 1 } }
}
