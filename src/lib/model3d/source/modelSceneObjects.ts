import type { Model3DData } from '../types'
import type { ModelViewCamera } from '../inspection/types'
import { rollCamera } from '../inspection/cameraNavigation'
import { assertAreaLightCoverage, DEFAULT_AREA_COVERAGE, type ModelAreaLightCoverage } from './modelAreaLight'
import { defaultModelAim, MODEL_SCENE_COORDINATE_LIMIT, modelAimDistance } from './modelAim'
import { assertModelCameraSensor, MODEL_CAMERA_FOV_LIMITS, type ModelCameraSensor } from './modelCameraLens'

export const SCENE_OBJECT_SELECTION_INSTANCE = '@scene'
export interface ScenePoint { x: number; y: number; z: number }
interface SceneObjectBase { id: string; name: string; visible?: boolean; frozen?: boolean; renderable?: boolean }
export type ModelCameraAim = 'target' | 'free'
export const MIN_SCENE_AIM_DISTANCE = .1
export const MODEL_CAMERA_CLIPPING_DEFAULTS = { near: .001, far: 10000 } as const
export const MODEL_CAMERA_CLIPPING_LIMITS = { near: .001, far: 100000, separation: .001 } as const

export interface ModelCameraClipping { near: number; far: number }

/** Authored Y-up camera. Target mode aims at a world-metre point. Free mode
 * stores its look direction as the offset from position to target so old
 * camera channels, raster and GLB share the same orientation. Missing aim
 * means target mode in projects saved before the mode was introduced. */
export interface ModelSceneCamera extends SceneObjectBase {
  kind: 'camera'; position: ScenePoint; target: ScenePoint; roll: number; aim?: ModelCameraAim
  projection: 'perspective' | 'orthographic'; fov: number; orthoHeight: number
  /** Horizontal sensor format for focal-length authoring. FOV stays canonical. */
  sensor?: ModelCameraSensor
  /** Authored clipping distances along the view in world metres. */
  clipping?: ModelCameraClipping
}
export const MODEL_LIGHT_TYPES = ['directional', 'point', 'spot', 'area'] as const
export type ModelLightType = typeof MODEL_LIGHT_TYPES[number]
export const MODEL_SPOT_FOV = 120
export const MODEL_SPOT_HALF_ANGLE = MODEL_SPOT_FOV * Math.PI / 360
interface SceneLightBase extends SceneObjectBase {
  kind: 'light'
  /** Point lights use the target for inspection. Directional light profiles use it to aim. */
  position: ScenePoint; target: ScenePoint; color: string; intensity: number; shadows: boolean
}
/** Punctual lamps contribute to the final render. Area coverage is editable
 * source for the workspace guide until an Area lighting backend is enabled. */
export type ModelPunctualLight = SceneLightBase & { lightType: Exclude<ModelLightType, 'area'>; area?: never }
export type ModelAreaLight = SceneLightBase & { lightType: 'area'; area: ModelAreaLightCoverage }
export type ModelSceneLight = ModelPunctualLight | ModelAreaLight
/** Viewport-only helper. The pivot uses world metres or the bound parent’s local coordinates and emits no light or geometry. */
export interface ModelScenePoint extends SceneObjectBase { kind: 'point'; position: ScenePoint; parent?: import('../links/modelLookAt').LookAtRef }
export type ModelSceneObject = ModelSceneCamera | ModelSceneLight | ModelScenePoint
export interface ModelSceneObjects { objects: ModelSceneObject[]; activeCameraId?: string }

/** Whether the object's authored aim is available as an editor target. Older
 * cameras with no explicit aim mode use a target, as do all light types. */
export function hasModelSceneTarget(object: ModelSceneObject | undefined): boolean {
  return !!object && (object.kind === 'light' || object.kind === 'camera' && object.aim !== 'free')
}

/** Create or convert a light while preserving source identity and transform.
 * An old point lamp may have a coincident target. Area conversion resolves
 * that case to a valid world direction; ordinary punctual lights retain it. */
export function withSceneLightType(light: SceneLightBase & { area?: ModelAreaLightCoverage }, lightType: ModelLightType): ModelSceneLight {
  const { area, ...source } = light
  if (lightType !== 'area') return { ...source, lightType }
  const { position, target } = source
  const aim = modelAimDistance(position, target) >= MIN_SCENE_AIM_DISTANCE ? target : defaultModelAim(position)
  return { ...source, lightType, target: aim, area: area ?? { ...DEFAULT_AREA_COVERAGE } }
}

/** The current renderer and portable playback consume punctual lights. */
export function isPunctualSceneLight(object: ModelSceneObject): object is ModelPunctualLight {
  return object.kind === 'light' && object.lightType !== 'area'
}

/** Capture an inspection view as an independent scene camera in world metres.
 * At a vertical pole, the saved position cannot encode yaw. Fold that yaw
 * into roll to preserve the screen axes after save and reopen. */
export function cameraFromView(id: string, view: ModelViewCamera, name = 'Camera'): ModelSceneCamera {
  const yaw = view.yaw * Math.PI / 180, pitch = view.pitch * Math.PI / 180
  const target = { x: view.targetX, y: view.targetY, z: view.targetZ }
  const vertical = Math.abs(view.pitch) === 90
  const horizontal = vertical ? 0 : view.distance * Math.cos(pitch)
  const roll = (vertical ? rollCamera(view, Math.sign(view.pitch) * view.yaw).roll : view.roll) ?? 0
  return { id, name, kind: 'camera', position: {
    x: target.x + horizontal * Math.sin(yaw),
    y: target.y + view.distance * Math.sin(pitch),
    z: target.z + horizontal * Math.cos(yaw),
  }, target, roll, projection: view.projection, fov: view.fov, orthoHeight: view.orthoHeight,
    ...(view.clipping ? { clipping: { ...view.clipping } } : {}) }
}

/** Derive the renderer's orbit view from the authored position and target. */
export function viewFromCamera(camera: ModelSceneCamera): ModelViewCamera {
  const dx = camera.position.x - camera.target.x, dy = camera.position.y - camera.target.y, dz = camera.position.z - camera.target.z
  const distance = Math.hypot(dx, dy, dz)
  return { yaw: Math.atan2(dx, dz) * 180 / Math.PI, pitch: Math.asin(Math.max(-1, Math.min(1, dy / distance))) * 180 / Math.PI,
    roll: camera.roll, distance, targetX: camera.target.x, targetY: camera.target.y, targetZ: camera.target.z,
    fov: camera.fov, projection: camera.projection, orthoHeight: camera.orthoHeight,
    ...(camera.clipping ? { clipping: camera.clipping } : {}) }
}

/** Resolve the explicitly active, render-enabled camera; missing means no render camera. */
export function activeSceneCamera(data: Model3DData): ModelSceneCamera | undefined {
  const scene = data.sceneObjects
  return scene?.objects.find((object): object is ModelSceneCamera => object.kind === 'camera' && object.id === scene.activeCameraId && object.renderable !== false)
}

/** Whether visible or output-active authored lighting needs shadow receivers. */
export function sceneShadowsEnabled(data: Model3DData, inspection: boolean): boolean {
  return !!data.content?.light.shadows || !!data.sceneObjects?.objects.some(object => isPunctualSceneLight(object)
    && object.shadows && (inspection ? object.visible !== false : object.renderable !== false))
}

/** Add an authored camera or light without touching legacy output settings. */
export function addSceneObject(data: Model3DData, object: ModelSceneObject): Model3DData {
  const scene = data.sceneObjects ?? { objects: [] }
  if (scene.objects.length >= 64 || scene.objects.some(existing => existing.id === object.id)) throw new Error('3D scene object limit or duplicate ID.')
  return { ...data, sceneObjects: { ...scene, objects: [...scene.objects, object],
    activeCameraId: object.kind === 'camera' && !scene.activeCameraId ? object.id : scene.activeCameraId } }
}

/** Replace one authored object immutably, retaining its ID and type. */
export function updateSceneObject(data: Model3DData, id: string, edit: (object: ModelSceneObject) => ModelSceneObject): Model3DData {
  const scene = data.sceneObjects
  if (!scene?.objects.some(object => object.id === id)) throw new Error('3D scene object no longer exists.')
  return { ...data, sceneObjects: { ...scene, objects: scene.objects.map(object => {
    if (object.id !== id) return object
    const next = edit(object)
    if (next.id !== id || next.kind !== object.kind) throw new Error('Cannot change a 3D object ID or type.')
    return next
  }) } }
}

/** Validate portable scene objects before source commit or load. */
export function assertSceneObjects(scene: ModelSceneObjects): void {
  if (!scene || !Array.isArray(scene.objects) || scene.objects.length > 64) throw new Error('Invalid 3D scene objects.')
  const ids = new Set<string>()
  for (const object of scene.objects) {
    if (!object || !/^[\w-]{1,100}$/.test(object.id) || ids.has(object.id) || !object.name?.trim() || object.name.length > 80
      || !['camera', 'light', 'point'].includes(object.kind)
      || ['visible', 'frozen', 'renderable'].some(flag => object[flag as keyof ModelSceneObject] !== undefined && typeof object[flag as keyof ModelSceneObject] !== 'boolean'))
      throw new Error('Invalid 3D scene object identity.')
    ids.add(object.id)
    if (object.kind === 'point') {
      if ('target' in object || [object.position?.x, object.position?.y, object.position?.z]
        .some(value => !Number.isFinite(value) || Math.abs(value) > MODEL_SCENE_COORDINATE_LIMIT))
        throw new Error('Invalid 3D Point position.')
      continue
    }
    const numbers = object.kind === 'camera'
      ? [object.position?.x, object.position?.y, object.position?.z, object.target?.x, object.target?.y, object.target?.z, object.roll, object.fov, object.orthoHeight]
      : [object.position?.x, object.position?.y, object.position?.z, object.target?.x, object.target?.y, object.target?.z, object.intensity]
    if (numbers.some(value => !Number.isFinite(value) || Math.abs(value) > MODEL_SCENE_COORDINATE_LIMIT)) throw new Error('Invalid 3D scene object coordinates.')
    if (object.kind === 'camera') {
      if (object.projection !== 'perspective' && object.projection !== 'orthographic'
        || object.fov < MODEL_CAMERA_FOV_LIMITS[0] || object.fov > MODEL_CAMERA_FOV_LIMITS[1]
        || object.aim !== undefined && object.aim !== 'free' && object.aim !== 'target'
        || object.orthoHeight <= 0 || modelAimDistance(object.position, object.target) < MIN_SCENE_AIM_DISTANCE)
        throw new Error('Invalid 3D scene camera.')
      if (object.sensor !== undefined) assertModelCameraSensor(object.sensor)
      if (object.clipping !== undefined) {
        const { near, far } = object.clipping ?? {}
        const limits = MODEL_CAMERA_CLIPPING_LIMITS
        if (typeof near !== 'number' || typeof far !== 'number' || !Number.isFinite(near) || !Number.isFinite(far) || near < limits.near
          || far > limits.far || near + limits.separation > far) throw new Error('Invalid 3D camera clipping planes.')
      }
    } else {
      if (!MODEL_LIGHT_TYPES.includes(object.lightType) || !/^#[0-9a-fA-F]{6}$/.test(object.color)
        || object.intensity < 0 || typeof object.shadows !== 'boolean') throw new Error('Invalid 3D scene light.')
      if (object.lightType === 'area') {
        assertAreaLightCoverage(object.area)
        if (modelAimDistance(object.position, object.target) < MIN_SCENE_AIM_DISTANCE)
          throw new Error('Area Light needs a direction. Its position and target must be at least 0.1 m apart.')
      }
    }
  }
  if (scene.activeCameraId !== undefined && !scene.objects.some(object => object.kind === 'camera' && object.id === scene.activeCameraId))
    throw new Error('Active 3D camera does not exist.')
}
