import { DirectionalLight, Group, Mesh, MeshBasicMaterial, PointLight, SphereGeometry, SpotLight, type Light, type Object3D } from 'three'
import { isPunctualSceneLight, MODEL_SPOT_HALF_ANGLE, type ModelPunctualLight, type ModelSceneObject } from '../source/modelSceneObjects'
import { effectiveSceneLightTarget } from '../source/modelLightAim'
import { editorResourceBudget, type ResourceReservation } from '../../resources/budget'
import { ModelSceneGuideView, type ModelSceneGuideOptions } from './ModelSceneGuideView'

/** Runtime adapter for authored punctual lights, inspection wires and picking.
 * Invisible picking proxies share a sphere and stay detached from the rendered
 * scene. Only the guide group is attached for drawing. Neither enters GLB. */
export class ModelSceneObjectView {
  readonly markers = new Group()
  readonly lights = new Group()
  readonly guide = new ModelSceneGuideView()
  private readonly markerGeometry = new SphereGeometry(.17, 8, 6)
  private readonly markerMaterial = new MeshBasicMaterial()
  private readonly byId = new Map<string, { marker: Object3D; source: ModelSceneObject }>()
  private authored: readonly ModelPunctualLight[] = []
  private shadowStorage?: ResourceReservation

  /** Rebuild bounded scene objects from validated source; output visibility is
   * independent of editor visibility. The caller owns both group attachments. */
  configure(objects: readonly ModelSceneObject[], inspection?: ModelSceneGuideOptions): void {
    const punctual = objects.filter(isPunctualSceneLight)
    const shadowCount = punctual.filter(object => object.shadows
      && (inspection ? object.visible !== false : object.renderable !== false)).length
    const bytes = shadowCount * 512 * 512 * 8
    if (bytes && !this.shadowStorage) {
      this.shadowStorage = editorResourceBudget.reserve('gpu', bytes) ?? undefined
      if (!this.shadowStorage) throw new Error('3D scene lights exceed the managed shadow budget.')
      this.shadowStorage.commit()
    } else if (bytes && this.shadowStorage && !this.shadowStorage.resize(bytes)) throw new Error('3D scene lights exceed the managed shadow budget.')
    this.clear()
    if (!bytes) { this.shadowStorage?.release(); this.shadowStorage = undefined }
    this.guide.configure(objects, inspection)
    this.authored = punctual.filter(object => object.renderable !== false)
    for (const object of objects) {
      if (inspection && object.id !== inspection.viewedId && object.visible !== false && (!inspection.isolated || inspection.isolated.has(object.id))) {
        const marker = new Mesh(this.markerGeometry, this.markerMaterial)
        marker.position.set(object.position.x, object.position.y, object.position.z)
        marker.userData.choronoSceneObjectId = object.id
        marker.userData.choronoFrozen = object.frozen === true
        this.markers.add(marker); this.byId.set(object.id, { marker, source: object })
      }
      if (isPunctualSceneLight(object) && (inspection ? object.visible !== false : object.renderable !== false))
        this.lights.add(createLight(object))
    }
    this.markers.updateMatrixWorld(true)
  }

  /** Return an editor marker for picking, framing and selected bounds. */
  marker(id: string): Object3D | undefined { return this.byId.get(id)?.marker }

  /** Return the visible aim point for framing both ends of a light or camera. */
  frameTarget(id: string): Readonly<ModelSceneObject['position']> | undefined {
    const object = this.byId.get(id)?.source
    if (object?.kind === 'light') return effectiveSceneLightTarget(object)
    return object?.kind === 'camera' && object.aim !== 'free' ? object.target : undefined
  }

  /** Copy authored light records into a detached export group. */
  exportLights(forRender = false): Group {
    const group = new Group()
    for (const source of this.authored) {
      const light = createLight(source)
      if (forRender) light.userData.choronoLight = { version: 1, castShadow: light.castShadow, id: source.id }
      group.add(light)
    }
    return group
  }

  /** Release marker geometry/materials and unlink all transient lights. */
  dispose(): void {
    this.clear(); this.guide.dispose(); this.markerGeometry.dispose(); this.markerMaterial.dispose()
    this.shadowStorage?.release(); this.shadowStorage = undefined
  }
  private clear(): void {
    this.markers.clear()
    for (const light of this.lights.children) if (light instanceof DirectionalLight || light instanceof SpotLight || light instanceof PointLight) light.shadow.dispose()
    this.lights.clear(); this.byId.clear(); this.authored = []
  }
}

/** Create a Y-up punctual Three light from one immutable metre-based source.
 * Directional/spot targets are children in local -Z after lookAt, which keeps
 * glTF exporter orientation stable without serializing editor target helpers. */
function createLight(source: ModelPunctualLight): Light {
  const light = source.lightType === 'directional' ? new DirectionalLight(source.color, source.intensity)
    : source.lightType === 'spot' ? new SpotLight(source.color, source.intensity, 0, MODEL_SPOT_HALF_ANGLE) : new PointLight(source.color, source.intensity)
  light.name = source.name; light.position.set(source.position.x, source.position.y, source.position.z)
  light.castShadow = source.shadows
  if (light instanceof DirectionalLight || light instanceof SpotLight || light instanceof PointLight) light.shadow.mapSize.set(512, 512)
  if (light instanceof DirectionalLight || light instanceof SpotLight) {
    const target = effectiveSceneLightTarget(source)
    light.lookAt(target.x, target.y, target.z)
    light.target.position.set(0, 0, -1); light.add(light.target)
  }
  return light
}
