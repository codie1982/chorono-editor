import type { Layer } from '../../types'
import type { Model3DData } from '../types'
import type { ModelSceneCamera } from '../source/modelSceneObjects'
import { readPropertyPath } from '../../scene/properties/readPropertyPath'

const root = 'model3d.sceneObjects.objectsById.'
const leaf = /^(position|target)\.(x|y|z)$|^(roll|fov|orthoHeight)$/

/** Stable-ID scalar channels for authored scene cameras. Coordinates are world
 * metres and angles are degrees. Only existing camera leaves are keyable; camera
 * identity, projection and output ownership stay static throughout a clip. */
export function sceneCameraChannelPaths(data?: Model3DData): string[] {
  return (data?.sceneObjects?.objects ?? []).flatMap(object => object.kind === 'camera'
    ? [...['position', 'target'].flatMap(field => ['x', 'y', 'z'].map(axis => `${root}${object.id}.${field}.${axis}`)),
        ...['roll', 'fov', 'orthoHeight'].map(field => `${root}${object.id}.${field}`)] : [])
}

/** Resolve a virtual ID path against the current source order. A missing or
 * changed camera is an error, never an invitation to animate another object. */
function address(data: Model3DData | undefined, path: string): { camera: ModelSceneCamera; index: number; property: string } | null {
  if (!path.startsWith(root)) return null
  const suffix = path.slice(root.length), dot = suffix.indexOf('.')
  if (dot < 1) return null
  const id = suffix.slice(0, dot), property = suffix.slice(dot + 1)
  if (!leaf.test(property)) return null
  const index = data?.sceneObjects?.objects.findIndex(object => object.id === id && object.kind === 'camera') ?? -1
  const camera = index < 0 ? undefined : data!.sceneObjects!.objects[index] as ModelSceneCamera
  return camera && readPropertyPath(camera, property) !== undefined ? { camera, index, property } : null
}

/** Recognize only the virtual scene-camera namespace; leaf validity is checked
 * when the stable ID is resolved against a specific model source. */
export function isSceneCameraChannel(path: string): boolean { return path.startsWith(root) }

/** Read an existing camera scalar without exposing array index or mutating source. */
export function readSceneCameraChannel(layer: Layer, path: string): unknown {
  const found = address(layer.model3d, path)
  return found ? readPropertyPath(found.camera, found.property) : undefined
}

/** Convert a stable authored target to the array index in one render snapshot. */
export function sceneCameraRenderPath(data: Model3DData, path: string): string {
  if (!isSceneCameraChannel(path)) return path
  const found = address(data, path)
  if (!found) throw new Error(`The animated 3D camera target is missing: ${path}`)
  return `model3d.sceneObjects.objects.${found.index}.${found.property}`
}

/** Copy only the edited camera and its containing array for a source edit. */
export function writeSceneCameraChannel(layer: Layer, path: string, value: unknown): Layer {
  const found = address(layer.model3d, path)
  if (!found || !layer.model3d?.sceneObjects) throw new Error(`The animated 3D camera target is missing: ${path}`)
  const [field, axis] = found.property.split('.')
  const camera = axis ? { ...found.camera, [field]: { ...found.camera[field as 'position' | 'target'], [axis]: value } }
    : { ...found.camera, [field]: value }
  return { ...layer, model3d: { ...layer.model3d, sceneObjects: { ...layer.model3d.sceneObjects,
    objects: layer.model3d.sceneObjects.objects.map((object, index) => index === found.index ? camera as ModelSceneCamera : object) } } }
}
