import type { Layer } from '../../types'
import type { Model3DData } from '../types'
import type { ModelSelection } from '../inspection/types'
import { MODEL_INSTANCE_NODE_ID } from '../inspection/modelSelection'
import { PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import { SHAPE_SELECTION_INSTANCE } from '../modeling/creation/nativeShapeSource'

const root = 'model3d.lookAt.bySource.'

/** Stable rotation driver identity, independent of target and link ordering.
 * Encode reserved native IDs separately from imported instance names. */
export function lookAtWeightPath({ instanceId, nodeId }: ModelSelection): string {
  const owner = instanceId === PRIMITIVE_SELECTION_INSTANCE ? 'primitive'
    : instanceId === SHAPE_SELECTION_INSTANCE ? 'shape' : 'instance_' + instanceId
  return root + owner + '.' + (nodeId === MODEL_INSTANCE_NODE_ID ? 'pivot' : nodeId) + '.weight'
}

/** Remap copied rotation drivers, never a link targeting a copied object.
 * The kind disambiguates reused source-local IDs. */
export function copiedLookAtWeight(path:string,kind:'native'|'instance',ids:Readonly<Record<string,string>>){
  if(!path.startsWith(root))return path
  const [owner,node,leaf]=path.slice(root.length).split('.')
  if(leaf!=='weight')return path
  if(kind==='native'&&(owner==='primitive'||owner==='shape')&&Object.hasOwn(ids,node))
    return root+owner+'.'+ids[node]+'.weight'
  if(kind==='instance'&&owner.startsWith('instance_')&&Object.hasOwn(ids,owner.slice(9)))
    return root+'instance_'+ids[owner.slice(9)]+'.'+node+'.weight'
  return path
}

/** Each existing link owns exactly one animatable normalized influence. */
export function lookAtWeightPaths(data?: Model3DData): string[] {
  return data?.lookAt?.links.map(link => lookAtWeightPath(link.source)) ?? []
}

/** Distinguish virtual source addresses from transient frame indices. */
export function isLookAtWeight(path: string) { return path.startsWith(root) }

/** Resolve the current index without accepting a numeric index from a project. */
export function weightLink(data: Model3DData | undefined, path: string) {
  return data?.lookAt?.links.find(link => lookAtWeightPath(link.source) === path)
}

/** Legacy links implicitly have full influence. Missing links have no channel. */
export function readLookAtWeight(layer: Layer, path: string) {
  const link = weightLink(layer.model3d, path)
  return link && (link.weight ?? 1)
}

/** Update the authored fallback immutably. Sampling overshoot is handled by
 * sampleModelChannel before an evaluated value reaches this boundary. */
export function writeLookAtWeight(layer: Layer, path: string, weight: unknown): Layer {
  const link = weightLink(layer.model3d, path)
  if (!link || !layer.model3d?.lookAt) throw Error('Missing Look At source.')
  if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0 || weight > 1)
    throw Error('Look At weight must be between 0 and 1.')
  if ((link.weight ?? 1) === weight) return layer
  const links = layer.model3d.lookAt.links.map(item => item === link ? { ...item, weight } : item)
  return { ...layer, model3d: { ...layer.model3d, lookAt: { version: 1, links } } }
}

/** Project a stable source address onto one already-validated snapshot. */
export function lookAtRenderPath(data: Model3DData, path: string) {
  if (!isLookAtWeight(path)) return path
  const index = data.lookAt?.links.findIndex(link => lookAtWeightPath(link.source) === path) ?? -1
  if (index < 0) throw Error('Missing animated Look At source.')
  return 'model3d.lookAt.links.' + index + '.weight'
}
