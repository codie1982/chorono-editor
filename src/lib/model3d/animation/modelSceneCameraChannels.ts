import type { Layer } from '../../types'
import type { Model3DData } from '../types'
import type { ModelSceneObject } from '../source/modelSceneObjects'
import { readPropertyPath } from '../../scene/properties/readPropertyPath'

const root = 'model3d.sceneObjects.objectsById.'
const axes = ['x', 'y', 'z'] as const
const position = /^(position|target)\.(x|y|z)$/
const camera = /^(roll|fov|orthoHeight)$/
const light = /^(color|intensity)$/

/** Stable-ID channels for authored cameras and lights. Coordinates are world
 * metres and angles are degrees. Kind, projection and output ownership stay
 * static while existing position, target, optical and light values can key. */
export function sceneCameraChannelPaths(data?: Model3DData): string[] {
  return (data?.sceneObjects?.objects ?? []).flatMap(object => [
    ...axes.map(axis => `position.${axis}`),
    ...(object.kind !== 'point' ? axes.map(axis => `target.${axis}`) : []),
    ...(object.kind === 'camera' ? ['roll', 'fov', 'orthoHeight'] : object.kind === 'light' ? ['intensity', 'color'] : []),
  ].map(field => `${root}${object.id}.${field}`))
}

/** Resolve a virtual ID path against the current source order. A missing or
 * changed camera is an error, never an invitation to animate another object. */
function address(data: Model3DData | undefined, path: string): { object: ModelSceneObject; index: number; property: string } | null {
  if (!path.startsWith(root)) return null
  const suffix = path.slice(root.length), dot = suffix.indexOf('.')
  if (dot < 1) return null
  const id = suffix.slice(0, dot), property = suffix.slice(dot + 1)
  const index = data?.sceneObjects?.objects.findIndex(object => object.id === id) ?? -1
  const object = data?.sceneObjects?.objects[index]
  return object && (object.kind === 'point' ? /^position\.[xyz]$/.test(property) :
    position.test(property) || (object.kind === 'camera' ? camera : light).test(property))
    && readPropertyPath(object, property) !== undefined ? { object, index, property } : null
}

/** Recognize only the virtual scene-object namespace; leaf validity is checked
 * when the stable ID is resolved against a specific model source. */
export function isSceneCameraChannel(path: string): boolean { return path.startsWith(root) }

/** Read an existing authored camera or light value without exposing indices. */
export function readSceneCameraChannel(layer: Layer, path: string): unknown {
  const found = address(layer.model3d, path)
  return found ? readPropertyPath(found.object, found.property) : undefined
}

/** Convert a stable authored target to the array index in one render snapshot. */
export function sceneCameraRenderPath(data: Model3DData, path: string): string {
  if (!isSceneCameraChannel(path)) return path
  const found = address(data, path)
  if (!found) throw new Error(`The animated 3D scene target is missing: ${path}`)
  return `model3d.sceneObjects.objects.${found.index}.${found.property}`
}

/** Copy only the edited object and its containing array for a source edit. */
export function writeSceneCameraChannel(layer: Layer, path: string, value: unknown): Layer {
  const found = address(layer.model3d, path)
  if (!found || !layer.model3d?.sceneObjects) throw new Error(`The animated 3D scene target is missing: ${path}`)
  const [field, axis] = found.property.split('.')
  const replacement = axis ? { ...found.object, [field]: { ...(field === 'target' && found.object.kind !== 'point' ? found.object.target : found.object.position), [axis]: value } }
    : { ...found.object, [field]: value }
  return { ...layer, model3d: { ...layer.model3d, sceneObjects: { ...layer.model3d.sceneObjects,
    objects: layer.model3d.sceneObjects.objects.map((object, index) => index === found.index ? replacement as ModelSceneObject : object) } } }
}
