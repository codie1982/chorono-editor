import { importedMeshIn, importedRigTopology } from './importedRigTopology'
import { bakeCharacter } from '../character/bakeCharacter'
import type { BakedCharacterFrame } from '../character/bakedCharacter'
import { utilityViewportDisplay } from '../inspection/viewportDisplay'
import { modelFraming } from './modelFraming'
import { BufferGeometry, Material, Texture, Mesh, Line, Points, Object3D, AnimationClip } from 'three'
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js'
import type { Model3DData, Model3DResource } from '../types'
import { DEFAULT_VIEWPORT_GRAPHICS, type ModelInspection, type ModelResourceLookup, type ModelViewportGraphics } from '../inspection/types'
import { MAX_MODEL_BOX_SIDE, validateModelPlacement } from '../source/modelDefaults'
import { prepareModelSource, type ModelPreparedSource } from '../resources/modelInventory'
import { readFaceUvTriangles } from '../resources/readFaceUvTriangles'
import { readModelUvLayouts, readModelUvMesh } from '../resources/readModelUvLayouts'
import { ModelComposition } from './ModelComposition'
import { sceneShadowsEnabled } from '../source/modelSceneObjects'
import { liveGpuPbrSettings } from '../renderSettings/modelRenderSettings'
import { ModelGpuSurface } from './ModelGpuSurface'
import { ModelClusteredPreview } from './ModelClusteredPreview'
import { modelTextureImage } from './modelTextureImage'
import { isExtendedCanvasContext } from '../../render/color/ExtendedCanvas'

/** Prepared models share a lazy bounded WebGL2 renderer. Custom viewport
 * preferences alone may need a second, budgeted context. Each resource
 * owns a mutable composition; source geometry/textures remain immutable and shared.
 * Draws settle synchronously. No playback timer or inspection state enters source.
 */
export class ThreeModelBackend {
  private surface?: ModelGpuSurface
  private viewportSurface?: ModelGpuSurface
  private users = 0
  private readonly worlds = new Set<ModelComposition>()
  private readonly sources = new WeakMap<Model3DResource, ModelPreparedSource>()

  /** Pin viewport context attributes until the last resource closes. Multiple
   * panes cannot invalidate each other's contexts. Camera thumbnails, boxed
   * layers and final output always request the original default surface. */
  private surfaceFor(graphics?: ModelViewportGraphics): ModelGpuSurface {
    if (!graphics) return this.surface ??= new ModelGpuSurface()
    if (this.viewportSurface) return this.viewportSurface
    const shared = graphics.powerPreference === DEFAULT_VIEWPORT_GRAPHICS.powerPreference &&
      graphics.antialias === DEFAULT_VIEWPORT_GRAPHICS.antialias
    this.viewportSurface = shared ? (this.surface ??= new ModelGpuSurface()) : new ModelGpuSurface(graphics)
    return this.viewportSurface
  }
  /** Adopt parsed ownership; resource disposal destroys its poses before shared
   * trees. Metadata only escapes through inventory. Legacy direct adoption is
   * supported for tests/static callers without loader associations. */
  adopt(root: Object3D, allScenes: readonly Object3D[], bytes: number, extras: readonly unknown[] = [], options: { clips?: readonly AnimationClip[]; parser?: GLTFParser; revision?: string } = {}): Model3DResource {
    const { radius } = modelFraming(root)
    const source = prepareModelSource(root, options.clips ?? [], options.parser, options.revision ?? '0'.repeat(64))
    const world = new ModelComposition(source, r => this.sources.get(r))
    const clustered = new ModelClusteredPreview()
    this.users++; this.worlds.add(world)
    let disposed = false
    const configure = (data: Model3DData, width: number, height: number, resources?: ModelResourceLookup, inspection?: ModelInspection, glb = false, bakedFrame?: BakedCharacterFrame,
      capture?: import('../links/applyModelLookAt').LookAtCapture) => {
      if (disposed) throw new Error('3D resource lease has expired.')
      validateModelPlacement(data)
      if (!(width > 0 && height > 0 && width <= MAX_MODEL_BOX_SIDE && height <= MAX_MODEL_BOX_SIDE)) throw new Error(`3D layer size must be 1..${MAX_MODEL_BOX_SIDE} px.`)
      world.configure(data, width, height, resources, inspection, glb || resources?.requireTextureImages, glb ? 'atlas' : 'sparse-pages', bakedFrame, capture)
    }
    const placements = new Set<() => void>()
    const resource: Model3DResource = { bytes, inventory: source.inventory, isExplicitEmptyScene: source.root.userData.choronoEmptyScene === true,
      createPlacement: (data, lookup) => {
        if (disposed) throw new Error('3D resource lease has expired.')
        validateModelPlacement(data)
        const pose = new ModelComposition(source, asset => this.sources.get(asset))
        try {
          pose.configure(data, 1, 1, lookup)
          const root = pose.detachPlacement()
          const dispose = () => {
            if (!placements.delete(dispose)) return
            root.removeFromParent()
            this.worlds.delete(pose)
            pose.dispose()
          }
          placements.add(dispose)
          this.worlds.add(pose)
          return { root, dispose }
        } catch (error) { pose.dispose(); throw error }
      },
      inspector: {
        pointParentMatrix: (data, ref, lookup) => {
          configure(data, 1, 1, lookup)
          return world.pointParentMatrix(ref)
        },
        captureLookAtOffsets: (data, sources, lookup) => {
          const offsets = new Map<string, import('../../geometry/UnitQuaternion').UnitQuaternion>()
          configure(data, 1, 1, lookup, undefined, false, undefined, { sources, offsets })
          return offsets
        },
        lookAtPoint: (data, sources, axis, lookup) => {
          configure(data, 1, 1, lookup)
          return world.lookAtPoint(sources, axis)
        },
        jointSockets: (data, links, lookup,timeMs) => {
          configure(data, 1, 1, lookup)
          return links.map(link => world.jointWorld(link,timeMs))
        },
        projectJoint:(data,link,w,h,lookup,timeMs)=>{configure(data,w,h,lookup);return world.projectJoint(link,w,h,timeMs)},
        projectSkeleton: (data, id, w, h, view, lookup) => { configure(data, w, h, lookup, view); return world.projectSkeleton(id, w, h) },
        pick: (data, x, y, w, h, view, lookup) => { configure(data, w, h, lookup, view); return world.pick(x, y, w, h) },
        pickUvFace: (data, target, x, y, w, h, view, lookup) => {
          configure(data, w, h, lookup, view)
          return world.pickUvFace(target, x, y, w, h)
        },
        textureFaceIds: (data, target, lookup, options) => {
          configure(data, 1, 1, lookup)
          return world.textureFaceIds(data, target, options)
        },
        pickTextureAssignment: (data, x, y, w, h, view, lookup) => {
          configure(data, w, h, lookup, view)
          return world.pickTextureAssignment(data, x, y, w, h)
        },
        pickTextureFace: (data, target, x, y, w, h, view, lookup) => {
          configure(data, w, h, lookup, view)
          return world.pickTextureFace(data, target, x, y, w, h)
        },
        captureTextureBake: (data, target, source, lookup, mode) => {
          configure(data, 1, 1, lookup)
          return world.captureTextureBake(data, target, source, mode)
        },
        captureTextureReprojection: (data, target, destination, port, lookup) => {
          configure(data, 1, 1, lookup)
          return world.captureTextureReprojection(data, target, destination, port)
        },
        captureTextureSurface: (data, target, w, h, bounds, view, lookup) => {
          configure(data, w, h, lookup, view)
          return world.captureTextureSurface(data, target, w, h, bounds)
        },
        captureSkinWeights: (data, id, w, h, view, lookup) => {
          configure(data, w, h, lookup, view)
          return world.captureSkinWeights(id, w, h)
        },
        projectUvFaces: (data, target, ids, w, h, view, lookup) => {
          configure(data, w, h, lookup, view)
          return world.projectUvFaces(target, ids, w, h)
        },
        uvWorldMatrix: (data, target, lookup) => {
          configure(data, 1, 1, lookup)
          return world.uvWorldMatrix(target)
        },
        selectRegion: (data, region, containment, w, h, view, lookup) => { configure(data, w, h, lookup, view); return world.selectRegion(region, containment, w, h) },
        projectEmitters: (data, emitters, w, h, view, lookup) => {
          configure(data, w, h, lookup, view); return world.projectEmitters(emitters, w, h)
        },
        pickEmitterPoint: (data, x, y, w, h, view, lookup) => {
          configure(data, w, h, lookup, view); return world.pickEmitterPoint(x, y, w, h)
        },
        gizmo: (data, w, h, view, lookup) => { configure(data, w, h, lookup, view); return world.gizmo(w, h) },
        measure: (data, selection, view, lookup) => { configure(data, 600, 400, lookup, view); return world.measure(selection) },
        frame: (data, view, lookup) => { configure(data, 1, 1, lookup, view); return world.frame() },
        importedPositionFrame: (data, selection, lookup) => {
          if (disposed) throw new Error('3D resource lease has expired.')
          validateModelPlacement(data)
          return world.importedPositionFrame(data, selection, lookup)
        },
        poly: {
          project: (data, id, w, h, view, lookup) => { configure(data, w, h, lookup, view); return world.projectPoly(id, w, h) },
          pick: (data, id, mode, x, y, w, h, view, lookup) => { configure(data, w, h, lookup, view); return world.pickPoly(id, mode, x, y, w, h) },
          selectRegion: (data, id, mode, region, containment, w, h, view, lookup) => {
            configure(data, w, h, lookup, view)
            return world.selectPolyRegion(id, mode, region, containment, w, h)
          },
        },
      },
      realtimeStatus: clustered.getStatus,
      subscribeRealtime: clustered.subscribe,
      readRigMesh: (nodeId, meshId) => {
        const mesh = !disposed && importedMeshIn(root, nodeId, meshId)
        const guide = mesh && importedRigTopology(mesh.geometry, true)?.mesh
        const bind = mesh && importedRigTopology(mesh.geometry)?.mesh
        return guide && bind ? { guide, bind } : undefined
      },
      readFaceUvTriangles: async (instance, materialId, headId, signal) => {
        if (disposed) throw Error('3D resource lease has expired.')
        if(instance.revision!==source.inventory.revision) throw Error('The model revision changed. Reload the selected slot.')
        const triangles = await readFaceUvTriangles(root, instance, materialId, headId, signal)
        if (disposed) throw Error('3D resource lease has expired.')
        return triangles
      },
      readUvLayouts: nodeId => disposed ? [] : readModelUvLayouts(root, nodeId),
      readUvMesh: (nodeId, mesh, source) => disposed ? undefined : readModelUvMesh(root, nodeId, mesh, source),
      textureSource: textureIndex => {
        if (disposed) return undefined
        const texture = source.textures[textureIndex]
        const drawable = modelTextureImage(texture?.image)
        if (!drawable) return undefined
        const transformed = texture.matrixAutoUpdate
          ? texture.offset.x !== 0 || texture.offset.y !== 0 || texture.repeat.x !== 1 || texture.repeat.y !== 1 || texture.rotation !== 0
          : texture.matrix.elements.some((value, index) => value !== (index % 4 === 0 ? 1 : 0))
        return { width: drawable.width, height: drawable.height, uvSet: texture.channel, transformed }
      },
      drawTexturePreview: (context, textureIndex, width, height) => {
        if (disposed) return undefined
        const drawable = modelTextureImage(source.textures[textureIndex]?.image)
        if (!drawable) return undefined
        const { image, width: w, height: h } = drawable
        const scale = Math.min(width / w, height / h)
        context.drawImage(image, (width - w * scale) / 2, (height - h * scale) / 2, w * scale, h * scale)
        return { width: w, height: h }
      },
      bakeCharacter: (model, options) => {
        if (disposed) return Promise.reject(new Error('3D resource lease has expired.'))
        return bakeCharacter(source, model, options)
      },
      draw: (context, data, width, height, resources, inspection, allowClustered, bakedFrame) => {
        configure(data, width, height, resources, inspection, undefined, bakedFrame)
        const lighting = liveGpuPbrSettings(data.render)
        const matrix = context.getTransform()
        const highQuality = lighting.antiAliasing === 'high'
        const scale = Math.max(Math.hypot(matrix.a, matrix.b), Math.hypot(matrix.c, matrix.d)) * (highQuality ? 2 : 1)
        const ratio = Math.min(1, 2048 / Math.max(width * scale, height * scale))
        const w = Math.max(1, Math.ceil(width * scale * ratio)), h = Math.max(1, Math.ceil(height * scale * ratio))
        const environment = data.content?.environment
        const intensity = lighting.pbrEnvironment * (environment?.intensity ?? 1)
        const exposure = 2 ** lighting.pbrExposure * (environment?.exposure ?? 1)
        const utilityDisplay = utilityViewportDisplay(inspection?.display)
        const shadows = !utilityDisplay && sceneShadowsEnabled(data, !!inspection && inspection.display !== 'realtime')
        const extendedRange = isExtendedCanvasContext(context)
        // The interactive canvas shader is applied by the WebGL material path.
        const live = allowClustered && !utilityDisplay && !inspection?.uvTexturePreview && !world.requiresRestUvwSampling()
          && data.realtimeEngine === 'gpu-webgpu-clustered' && !extendedRange
        const livePixels = live ? world.withRenderView((scene, camera) =>
          clustered.draw(scene, camera, w, h, { exposure, shadows, environment: intensity }), lighting) : null
        const pixels = livePixels ?? this.surfaceFor(inspection?.viewportGraphics).draw(w, h, utilityDisplay ? 1 : exposure, !utilityDisplay && intensity > 0, (renderer, studio) => {
          renderer.shadowMap.enabled = shadows
          world.draw(renderer, studio, intensity, lighting)
        }, extendedRange)
        const smoothing = context.imageSmoothingQuality
        try {
          if (highQuality) context.imageSmoothingQuality = 'high'
          context.drawImage(pixels, 0, 0, width, height)
        } finally { if (highQuality) context.imageSmoothingQuality = smoothing }
      },
      inspectGlb: (data, width, height, resources) => {
        configure(data, width, height, resources, undefined, true)
        return world.inspectGlb(data)
      },
      exportGlb: async (data, width, height, resources, renderParticleFrames) => {
        const captureResources = renderParticleFrames && resources
          ? Object.assign((id: string) => resources(id), resources, { simulationFrames: undefined }) : resources
        configure(data, width, height, captureResources, undefined, true)
        return world.exportGlb(renderParticleFrames)
      },
      dispose: () => {
        if (disposed) return
        disposed = true; placements.forEach(release => release()); clustered.dispose(); world.dispose(); this.worlds.delete(world); this.worlds.forEach(w => w.releaseSource(source)); this.sources.delete(resource); disposeModelTrees(allScenes, extras)
        if (--this.users === 0) {
          if (this.viewportSurface !== this.surface) this.viewportSurface?.dispose()
          this.viewportSurface = undefined
          this.surface?.dispose()
          this.surface = undefined
        }
      },
    }
    this.sources.set(resource, source); return resource
  }
}

/** Destroy unique shared geometries, materials and textures across all parsed
 * scenes, including unused scenes and native ImageBitmaps. Idempotent Three
 * dispose calls are deduplicated; source URLs belong to the asset source pool. */
export function disposeModelTrees(roots: readonly Object3D[], extras: readonly unknown[] = []): void {
  const geometries = new Set<BufferGeometry>(), materials = new Set<Material>(), textures = new Set<Texture>(), images = new Set<unknown>()
  const collect = (object: Object3D) => object.traverse(node => {
    if (node instanceof Mesh || node instanceof Line || node instanceof Points) {
      geometries.add(node.geometry)
      const list: Material[] = Array.isArray(node.material) ? node.material : [node.material]
      list.forEach(material => materials.add(material))
    }
  })
  roots.forEach(collect)
  extras.forEach(value => {
    if (value instanceof Object3D) collect(value)
    if (value instanceof Material) materials.add(value)
    if (value instanceof Texture) textures.add(value)
  })
  materials.forEach(material => Object.values(material).forEach(value => { if (value instanceof Texture) textures.add(value) }))
  geometries.forEach(value => value.dispose()); materials.forEach(value => value.dispose())
  textures.forEach(value => { const image: unknown = value.source?.data; if (image) images.add(image); value.dispose() })
  images.forEach(value => { if (value && typeof value === 'object' && 'close' in value && typeof value.close === 'function') value.close() })
}
