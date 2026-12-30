import type { Model3DData } from '../types'
import { primitiveRenderPath } from './modelPrimitiveChannels'
import { sceneCameraRenderPath } from './modelSceneCameraChannels'
import { lookAtRenderPath } from '../links/lookAtWeight'

/** Convert virtual authored addresses once per frame. Both private clips,
 * the detail preview and Wires use the current snapshot's array order. */
export function modelChannelRenderPath(data: Model3DData, path: string): string {
  return lookAtRenderPath(data, sceneCameraRenderPath(data, primitiveRenderPath(data, path)))
}
