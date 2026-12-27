import { evaluatedImportedUvChannels } from '../resources/readModelUvLayouts'
import { ModelImportedSkinGeometry } from './ModelImportedSkinGeometry'
import { assertImportedSkinInventory } from '../modeling/organic/importedSkinSource'
import { DoubleSide, FrontSide, MeshBasicMaterial, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, SRGBColorSpace, TangentSpaceNormalMap, type BufferGeometry, type Material, type Object3D, type Texture } from 'three'
import { editorResourceBudget, type ResourceReservation } from '../../resources/budget'
import { assertImportedMaterialBindings } from '../content/assertInstanceInventory'
import type { ModelContentInstance, ModelMaterial } from '../content/types'
import { boundMaterialId, importedMaterialSourceId, importedMaterialSurface } from '../material/importedMaterialBindings'
import { MODEL_TEXTURE_INPUTS } from '../material/materialTextureInputs'
import { evaluateMaterialTextureGraph, materialTextureUsesLayerStack } from '../material/evaluateMaterialTextureGraph'
import { evaluateMaterialGraph } from '../material/evaluateMaterialGraph'
import type { MaterialTexturePortId } from '../material/materialGraph'
import { applyPbrSurface, cloneMaterialForPose, pbrAlphaMode } from '../material/pbrSurface'
import type { ModelMeshMaterialSlots } from '../resources/indexModelMaterialSlots'
import type { ModelPreparedSource } from '../resources/modelInventory'
import { assertImportedUvInventory } from '../uv/importedUvChannels'
import { MODEL_UV_ATTRIBUTES } from '../uv/modelUvChannels'
import { assertGraphTextureUv, ModelGraphTextures } from './ModelGraphTextures'
import { bindModelReprojections, type ModelReprojectedMaps } from './modelReprojectionBinding'
import { modelBakeTargetKey } from './modelBakeTangents'
import { bindActiveMeshBakes, bindModelTextureStack, modelExplicitBaseColorReady, modelTextureStackHasOutput, type ModelTextureStackBinding, type ModelTextureStackContext } from '../texture/modelTextureStackBinding'
import { explicitModelBaseColorImage, hasModelMeshBakes } from '../texture/modelTextureSets'
import { usesTextureFaceIds } from '../texture/textureFaceIds'
import { importedTextureTopology, modelTextureFaceSource } from './modelTextureFaceSource'
import { ModelPoseUvGeometry } from './ModelPoseUvGeometry'
import { applySparseTexturePages } from './modelSparseTexturePages'
import type { ModelUvFaceTarget, ModelUvTexturePreview } from '../inspection/types'
import { applyModelUvTexturePreview, modelUvTexturePreviewSet } from './modelUvTexturePreview'

interface MaterialCopy { material: Material; baseline?: MeshStandardMaterial; reservation?: ResourceReservation }
interface MeshBinding { mesh: Mesh; geometry: BufferGeometry; originals: readonly Material[]; wasArray: boolean; binding?: ModelMeshMaterialSlots }
type SampledMaps = ReturnType<typeof evaluateMaterialTextureGraph>['output']
type UvSets = Partial<Record<MaterialTexturePortId, number>>
type PoseTextures = Partial<Record<MaterialTexturePortId, Texture | null>>
interface PreparedMaterial {
  copy: MaterialCopy
  surface?: ModelMaterial
  graph: SampledMaps
  textures: PoseTextures
  deriveTangents: boolean
  explicitTangents: boolean
  bakedNormal: boolean
  uvPreview?: Texture
  uvPreviewTile?: ModelUvTexturePreview['tile']
}

/** Owns pose materials, sampled textures and derived UV geometry. Equivalent
 * mesh bindings reuse a copy. Different per-slot UV bindings create renderer
 * variants of the same authored material without duplicating its source. */
export class ModelPoseMaterials {
  private readonly meshes: MeshBinding[] = []
  private copies = new Map<Material, Map<string, MaterialCopy>>()
  private readonly graphTextures: ModelGraphTextures
  private readonly geometries = new ModelPoseUvGeometry()
  private readonly skins = new ModelImportedSkinGeometry()

  constructor(private readonly source: ModelPreparedSource, root: Object3D) {
    this.graphTextures = new ModelGraphTextures(source.textures)
    root.traverse(mesh => {
      if (!(mesh instanceof Mesh)) return
      const wasArray = Array.isArray(mesh.material)
      this.meshes.push({ mesh, geometry: mesh.geometry, originals: Array.isArray(mesh.material) ? mesh.material.slice() : [mesh.material], wasArray,
        binding: mesh.userData.choronoMaterialSlots })
    })
  }

  /** Apply one absolute sample. Stage variant materials and derived geometry
   * before switching mesh references, so original imports stay immutable. */
  sample(instance?: ModelContentInstance, instanceId = 'primary', stacks?: ModelTextureStackContext,
    rest?: Pick<ModelUvFaceTarget, 'nodeId' | 'meshId'>, uvTexturePreview?: ModelUvTexturePreview): void {
    if (instance?.meshSkins || instance?.skinWeights) assertImportedSkinInventory(instance, this.source.inventory)
    if (instance?.materialBindings) assertImportedMaterialBindings(instance, this.source.inventory)
    if (instance?.meshUvs || instance?.materialUvBindings) assertImportedUvInventory(instance, this.source.inventory)
    const next = new Map<Material, Map<string, MaterialCopy>>()
    const staged = new Set<MaterialCopy>()
    const prepared = new Map<Material, PreparedMaterial>()
    const surfaces = new Map<string, { surface?: ModelMaterial; graph?: SampledMaps; uniform?: ReturnType<typeof evaluateMaterialGraph>['input'] }>()
    try {
      const updates = this.meshes.map(({ mesh, geometry, originals, wasArray, binding }) => {
        const descriptor = binding && this.source.inventory.uvMeshes?.[binding.ownerId]?.find(mesh => mesh.id === binding.meshId)
        const authored = binding && instance?.meshUvs?.[binding.ownerId]?.[binding.meshId]
        const channels = descriptor ? evaluatedImportedUvChannels(geometry, descriptor, authored) : []
        const changes = authored ? channels.filter(channel => channel.set !== channel.sourceSet || Object.keys(channel.points).length || Object.keys(channel.corners ?? {}).length) : []
        const requests = originals.map((original, i) => {
          const slot = binding?.slots[i]
          const originalId: string = original.userData.choronoMaterial ?? ''
          const id = binding && slot ? boundMaterialId(instance, binding.ownerId, slot) : originalId
          const requirements = binding && slot && instance?.materialUvBindings?.[binding.ownerId]?.[slot.id]
          const sets: UvSets = {}
          for (const [field] of MODEL_TEXTURE_INPUTS) {
            const channelId = requirements?.[field]
            if (channelId) sets[field] = channels.find(channel => channel.id === channelId)!.set
          }
          let selected = surfaces.get(id)
          if (!selected) {
            const surface = importedMaterialSurface(instance, this.source.inventory, id)
            const uniform = surface?.graph?.nodes.some(node => node.kind === 'mix') ? evaluateMaterialGraph(surface).input : undefined
            const usesStack = surface?.graph?.nodes.some(node => node.kind === 'layerStack' || node.kind === 'projectImage')
            selected = { surface, uniform, graph: usesStack ? undefined : evaluateMaterialTextureGraph(surface?.graph, uniform).output }
            surfaces.set(id, selected)
          }
          const owned = binding && slot ? stacks?.setFor({
            kind: 'imported', instanceId, revision: this.source.inventory.revision, nodeId: binding.ownerId, meshId: binding.meshId, slotId: slot.id,
          }) : undefined
          const set = !selected.graph || hasModelMeshBakes(owned) || owned?.reprojections?.length || explicitModelBaseColorImage(owned) ? owned : undefined
          const stack = set && stacks ? bindModelTextureStack(set, channels, stacks.image, stacks.requireImage, stacks.sampling) : undefined
          const graph = selected.graph ?? evaluateMaterialTextureGraph(selected.surface?.graph, selected.uniform,
            port => modelTextureStackHasOutput(stack, port), () => modelExplicitBaseColorReady(stack, true)).output
          return { original, originalId, id, sets, channels, surface: selected.surface,
            stack: stack && (explicitModelBaseColorImage(set) || set?.reprojections?.length || hasModelMeshBakes(set) || Object.values(graph).some(materialTextureUsesLayerStack)) ? stack : undefined, graph }
        })
        const deriveTangents = geometry.hasAttribute('tangent') && requests.some(({ surface, graph, sets }) => {
          if (graph.normalMap) return true
          const normal = surface && this.source.textures[surface.normalMap]
          return !!normal && (sets.normalMap !== undefined && sets.normalMap !== normal.channel
            || changes.some(channel => channel.set === (sets.normalMap ?? normal.channel)))
        })
        const evaluatedGeometry = this.geometries.resolve(geometry, changes, deriveTangents)
        const previewSet = binding && modelUvTexturePreviewSet(uvTexturePreview, {
          instanceId, nodeId: binding.ownerId, meshId: binding.meshId,
        }, channels, evaluatedGeometry)
        const uvPreview = uvTexturePreview && previewSet !== undefined
          ? this.graphTextures.resolveUvTexturePreview(uvTexturePreview, previewSet) : undefined
        const bakedStacks = requests.map(({ stack, surface }) => stack && hasModelMeshBakes(stack.set) && surface
          ? bindActiveMeshBakes(stack, modelBakeTargetKey(evaluatedGeometry, stack.uvSet)) : stack)
        const transfers = requests.map(({ channels, stack }) => bindModelReprojections(evaluatedGeometry, channels, stack))
        const explicitTangents = bakedStacks.some((stack, i) => !!(stack?.activeBakes?.normalMap?.length || transfers[i]?.normalMap))
        const resolved = requests.map(({ original, originalId, id, sets, surface, graph }, materialIndex) => {
          const stack = bakedStacks[materialIndex]
          const transfer = transfers[materialIndex]
          const bakedNormal = !!(stack?.activeBakes?.normalMap?.length || transfer?.normalMap)
          const baseColor = modelExplicitBaseColorReady(stack)
          const output: SampledMaps = {
            ...graph,
            ...(bakedNormal && { normalMap: { layerStack: 'normalMap' } }),
            ...(stack?.activeBakes?.aoMap?.length && { aoMap: { layerStack: 'aoMap' } }),
            ...(baseColor && { map: { layerStack: 'map' } }),
          }
          const variant = deriveTangents || explicitTangents || !!stack || !!uvPreview || Object.keys(sets).length > 0
          // A source can switch between an unlit glTF template and a lit
          // surface without changing its stable material or skin identity.
          const unlit = surface?.toon?.family==='unlit'
          const key = variant || unlit ? JSON.stringify([id, deriveTangents, explicitTangents, sets, stack?.set.id, uvPreview?.channel,unlit]) : id
          const byId = next.get(original) ?? new Map<string, MaterialCopy>()
          const existing = byId.get(key)
          if (existing) return existing.material
          let copy = this.copies.get(original)?.get(key)
          if (!copy) { copy = this.makeCopy(instance, original, originalId, id, variant, unlit); staged.add(copy) }
          if (surface && !unlit && !(copy.material instanceof MeshStandardMaterial)) throw new Error('Material override requires an imported PBR material.')
          const boundStack = stack && binding && usesTextureFaceIds(stack.set.layers) ? { ...stack,
            faces: modelTextureFaceSource(evaluatedGeometry, stack.uvSet,
              importedTextureTopology(this.source.inventory.revision, binding.ownerId, binding.meshId),
              stack.set.assignment.slotId, wasArray ? materialIndex : undefined),
          } : stack
          const textures = this.prepareTextures(surface, output, sets, boundStack, transfer, !!surface && pbrAlphaMode(surface, copy.baseline) === 'mask')
          prepared.set(copy.material, { copy, surface, graph: output, textures, deriveTangents, explicitTangents, bakedNormal,
            uvPreview, uvPreviewTile: uvTexturePreview?.tile })
          byId.set(key, copy)
          next.set(original, byId)
          return copy.material
        })
        const renderGeometry = explicitTangents ? this.geometries.resolve(geometry, changes, deriveTangents,
          resolved.map(material => prepared.get(material)?.textures.normalMap?.channel)) : evaluatedGeometry
        resolved.forEach((material, i) => {
          if (!(material instanceof MeshStandardMaterial)) return
          const textures = prepared.get(material)?.textures
          for (const [field] of MODEL_TEXTURE_INPUTS) {
            const texture = textures?.[field] ?? null
            assertGraphTextureUv(texture, renderGeometry)
            const set = requests[i].sets[field]
            if (texture && set !== undefined && !renderGeometry.getAttribute(MODEL_UV_ATTRIBUTES[set]))
              throw new Error(`Material UV binding requires UV${set} on its mesh.`)
          }
        })
        const skin = binding && instance?.meshSkins?.[binding.ownerId]?.[binding.meshId]
        const rows = binding && instance?.skinWeights?.[binding.ownerId+'.'+binding.meshId]
        const restMesh = rest && rest.nodeId === binding?.ownerId && rest.meshId === binding?.meshId
        return { mesh, material: wasArray ? resolved : resolved[0],
          geometry: (skin || rows) && !restMesh ? this.skins.resolve(mesh, geometry, renderGeometry, skin, rows, descriptor?.skinJoints) : renderGeometry }
      })
      for (const sample of Array.from(prepared.values())) this.applyCopy(sample)
      for (const { mesh, material, geometry } of updates) { mesh.material = material; mesh.geometry = geometry }
    } catch (error) {
      for (const copy of Array.from(staged)) this.release(copy)
      this.skins.finishSample(false)
      this.geometries.finishSample(false)
      this.graphTextures.finishSample(false)
      throw error
    }
    for (const [original, byId] of Array.from(this.copies))
      for (const [key, copy] of Array.from(byId)) if (!next.get(original)?.has(key)) this.release(copy)
    this.copies = next
    this.skins.finishSample(true)
    this.geometries.finishSample(true)
    this.graphTextures.finishSample(true)
  }

  /** Allocate a concrete material variant under the pose's resource budget. */
  private makeCopy(instance: ModelContentInstance | undefined, original: Material, originalId: string, id: string, variant: boolean, unlit: boolean): MaterialCopy {
    const sourceId = importedMaterialSourceId(instance, id)
    const template = sourceId === originalId || id === originalId ? original : sourceId && this.source.materials.get(sourceId)
    const supplemental = id !== originalId || variant
    const reservation = supplemental ? editorResourceBudget.reserve('derived', 4096) ?? undefined : undefined
    if (supplemental && !reservation) throw new Error('3D material assignments exceed the managed resource budget.')
    try {
      const material = unlit ? (template instanceof MeshBasicMaterial ? template.clone() : new MeshBasicMaterial())
        : template && !(template instanceof MeshBasicMaterial) ? cloneMaterialForPose(template) : new MeshPhysicalMaterial()
      material.vertexColors = original.vertexColors
      if (material instanceof MeshStandardMaterial && original instanceof MeshStandardMaterial) material.flatShading = original.flatShading
      material.name = instance?.materialAssets?.[id]?.name ?? this.source.inventory.materialNames?.[id] ?? material.name
      reservation?.commit()
      return { material, baseline: template instanceof MeshStandardMaterial ? template : undefined, reservation }
    } catch (error) { reservation?.release(); throw error }
  }

  /** Stage texture resources without mutating an existing pose material. A UV
   * binding changes the final lookup while retaining the image and transform. */
  private prepareTextures(surface: ModelMaterial | undefined, graph: SampledMaps, sets: UvSets, stack: ModelTextureStackBinding | undefined,
    transferred: ModelReprojectedMaps | undefined, cutout: boolean): PoseTextures {
    const textures: PoseTextures = {}
    if (!surface) return textures
    for (const [slot, , colorSpace] of MODEL_TEXTURE_INPUTS) {
      const transfer = slot === 'map' || slot === 'normalMap' ? transferred?.[slot] : undefined
      if (transfer) {
        textures[slot] = this.graphTextures.resolveReprojectedMap(transfer)
        continue
      }
      const sample = graph[slot], index = surface[slot] ?? -1
      const original = sample ? this.graphTextures.resolve(sample, slot, stack, slot !== 'map' || !cutout) : index < 0 ? null : this.source.textures[index]
      if (index >= 0 && !original) throw new Error('Embedded 3D texture index is missing.')
      if (original && (original.colorSpace === SRGBColorSpace) !== (colorSpace === 'srgb')) throw new Error('Texture color space does not match this material slot.')
      const set = sets[slot]
      textures[slot] = original && set !== undefined && !original.userData.choronoLayerStack ? this.graphTextures.remapUv(original, set) : original
    }
    return textures
  }

  /** Publish a validated variant after all resources and mesh attributes
   * have passed staging, preserving the original pose on allocation failure. */
  private applyCopy({ copy, surface, graph, textures, deriveTangents, explicitTangents, bakedNormal, uvPreview, uvPreviewTile }: PreparedMaterial): void {
    const { material, baseline } = copy
    applyModelUvTexturePreview(material, uvPreview, uvPreviewTile)
    if (surface && material instanceof MeshBasicMaterial) {
      const mode = pbrAlphaMode(surface)
      const map = textures.map??null
      const side = surface.doubleSided?DoubleSide:FrontSide
      const transparent = mode==='blend'
      const alphaTest = mode==='mask'?surface.alphaCutoff??.5:0
      if (map!==material.map || side!==material.side || transparent!==material.transparent || alphaTest!==material.alphaTest)
        material.needsUpdate = true
      material.color.set(evaluateMaterialGraph(surface).output.color)
      Object.assign(material,{map,side,transparent,alphaTest,opacity:surface.opacity,depthWrite:!transparent})
      delete material.userData.choronoToon
      return
    }
    if (!surface || !(material instanceof MeshStandardMaterial)) return
    applyPbrSurface(material, surface, baseline)
    material.userData.choronoTextureGraph = Object.keys(graph).length > 0
    const normal = graph.normalMap && 'image' in graph.normalMap ? graph.normalMap.normal
      : graph.normalMap && 'layerStack' in graph.normalMap ? { strength: 1, convention: 'opengl' } : undefined
    material.userData.choronoGraphNormal = !!normal
    const normalMapType = normal ? TangentSpaceNormalMap : baseline?.normalMapType ?? TangentSpaceNormalMap
    if (material.normalMapType !== normalMapType) { material.normalMapType = normalMapType; material.needsUpdate = true }
    if (normal) {
      const strength = bakedNormal ? surface.normalStrength ?? 1 : normal.strength
      const sign = (explicitTangents ? normal.convention !== 'directx' : normal.convention === 'directx') ? 1 : -1
      material.normalScale.set(strength, strength * sign)
    } else if (explicitTangents && normalMapType === TangentSpaceNormalMap) material.normalScale.y = Math.abs(material.normalScale.y)
    else if (deriveTangents && normalMapType === TangentSpaceNormalMap) material.normalScale.y *= -1
    for (const [slot] of MODEL_TEXTURE_INPUTS) {
      const texture = textures[slot] ?? null
      if (material[slot] !== texture) { material[slot] = texture; material.needsUpdate = true }
    }
    applySparseTexturePages(material)
  }

  private release(copy: MaterialCopy): void { copy.material.dispose(); copy.reservation?.release() }

  /** Release the pose's variants, UV attributes and sampler leases. */
  dispose(): void {
    for (const byId of Array.from(this.copies.values())) for (const copy of Array.from(byId.values())) this.release(copy)
    this.copies.clear()
    this.skins.finishSample(true)
    this.geometries.dispose()
    this.graphTextures.dispose()
  }
}
