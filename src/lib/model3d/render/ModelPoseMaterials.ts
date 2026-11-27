import { Mesh, MeshPhysicalMaterial, MeshStandardMaterial, SRGBColorSpace, TangentSpaceNormalMap, type BufferGeometry, type Material, type Object3D } from 'three'
import { editorResourceBudget, type ResourceReservation } from '../../resources/budget'
import { assertImportedMaterialBindings } from '../content/assertInstanceInventory'
import type { ModelContentInstance } from '../content/types'
import { boundMaterialId, importedMaterialSourceId, importedMaterialSurface } from '../material/importedMaterialBindings'
import { MODEL_TEXTURE_INPUTS } from '../material/materialTextureInputs'
import { evaluateMaterialTextureGraph } from '../material/evaluateMaterialTextureGraph'
import { evaluateMaterialGraph } from '../material/evaluateMaterialGraph'
import type { MaterialTexturePortId } from '../material/materialGraph'
import { applyPbrSurface, cloneMaterialForPose } from '../material/pbrSurface'
import type { ModelMeshMaterialSlots } from '../resources/indexModelMaterialSlots'
import type { ModelPreparedSource } from '../resources/modelInventory'
import { assertGraphTextureUv, ModelGraphTextures } from './ModelGraphTextures'

interface MaterialCopy { material: Material; id: string; baseline?: MeshStandardMaterial; reservation?: ResourceReservation }
interface MeshBinding { mesh: Mesh; geometry: BufferGeometry; originals: readonly Material[]; wasArray: boolean; binding?: ModelMeshMaterialSlots }

/** Owns mutable imported materials for one pose. Copies are resolved per
 * original geometry material and effective asset ID. The pose borrows image
 * and geometry data, and discards replaced copies after a successful sample. */
export class ModelPoseMaterials {
  private readonly meshes: MeshBinding[] = []
  private copies = new Map<Material, Map<string, MaterialCopy>>()
  private readonly graphTextures: ModelGraphTextures
  private readonly derivativeGeometries = new Map<BufferGeometry, { geometry: BufferGeometry; reservation: ResourceReservation }>()

  constructor(private readonly source: ModelPreparedSource, root: Object3D) {
    this.graphTextures = new ModelGraphTextures(source.textures)
    root.traverse(mesh => {
      if (!(mesh instanceof Mesh)) return
      const wasArray = Array.isArray(mesh.material)
      this.meshes.push({ mesh, geometry: mesh.geometry, originals: Array.isArray(mesh.material) ? mesh.material.slice() : [mesh.material], wasArray,
        binding: mesh.userData.choronoMaterialSlots })
    })
  }

  /** Apply one absolute sample, with unbound slots returning to their glTF
   * material on Undo or an older sample. Stage replacements before swapping meshes. */
  sample(instance?: ModelContentInstance): void {
    if (instance?.materialBindings) assertImportedMaterialBindings(instance, this.source.inventory)
    const next = new Map<Material, Map<string, MaterialCopy>>()
    const staged = new Set<MaterialCopy>()
    const usedGeometries = new Set<BufferGeometry>()
    const stagedGeometries = new Set<BufferGeometry>()
    try {
      const updates = this.meshes.map(({ mesh, geometry, originals, wasArray, binding }) => {
        const resolved = originals.map((original, i) => {
          const slot = binding?.slots[i]
          const originalId: string = original.userData.choronoMaterial ?? ''
          const id = binding && slot ? boundMaterialId(instance, binding.ownerId, slot) : originalId
          const byId = next.get(original) ?? new Map<string, MaterialCopy>()
          const existing = byId.get(id)
          if (existing) return existing.material
          let copy = this.copies.get(original)?.get(id)
          if (!copy) { copy = this.makeCopy(instance, original, originalId, id); staged.add(copy) }
          this.applyCopy(copy, instance)
          byId.set(id, copy)
          next.set(original, byId)
          return copy.material
        })
        for (const material of resolved) if (material instanceof MeshStandardMaterial && material.userData.choronoTextureGraph)
          for (const [slot] of MODEL_TEXTURE_INPUTS) assertGraphTextureUv(material[slot], geometry)
        let geometryForGraph = geometry
        if (geometry.hasAttribute('tangent') && resolved.some(material => material.userData.choronoGraphNormal)) {
          if (!this.derivativeGeometries.has(geometry)) {
            this.createDerivativeGeometry(geometry)
            stagedGeometries.add(geometry)
          }
          usedGeometries.add(geometry)
          geometryForGraph = this.derivativeGeometries.get(geometry)!.geometry
        }
        return { mesh, material: wasArray ? resolved : resolved[0], geometry: geometryForGraph }
      })
      for (const { mesh, material, geometry } of updates) { mesh.material = material; mesh.geometry = geometry }
    } catch (error) {
      for (const copy of Array.from(staged)) this.release(copy)
      for (const geometry of Array.from(stagedGeometries)) this.releaseDerivativeGeometry(geometry)
      this.graphTextures.finishSample(false)
      throw error
    }
    for (const [original, byId] of Array.from(this.copies))
      for (const [id, copy] of Array.from(byId)) if (!next.get(original)?.has(id)) this.release(copy)
    this.copies = next
    for (const geometry of Array.from(this.derivativeGeometries.keys()))
      if (!usedGeometries.has(geometry)) this.releaseDerivativeGeometry(geometry)
    this.graphTextures.finishSample(true)
  }

  private makeCopy(instance: ModelContentInstance | undefined, original: Material, originalId: string, id: string): MaterialCopy {
    const sourceId = importedMaterialSourceId(instance, id)
    const template = sourceId === originalId || id === originalId ? original : sourceId && this.source.materials.get(sourceId)
    const reservation = id !== originalId ? editorResourceBudget.reserve('derived', 4096) ?? undefined : undefined
    if (id !== originalId && !reservation) throw new Error('3D material assignments exceed the managed resource budget.')
    try {
      const material = template ? cloneMaterialForPose(template) : new MeshPhysicalMaterial()
      material.vertexColors = original.vertexColors
      if (material instanceof MeshStandardMaterial && original instanceof MeshStandardMaterial) material.flatShading = original.flatShading
      material.name = instance?.materialAssets?.[id]?.name ?? this.source.inventory.materialNames?.[id] ?? material.name
      reservation?.commit()
      return { material, id, baseline: template instanceof MeshStandardMaterial ? template : undefined, reservation }
    } catch (error) { reservation?.release(); throw error }
  }

  private applyCopy(copy: MaterialCopy, instance?: ModelContentInstance): void {
    const { material, id, baseline } = copy
    const surface = importedMaterialSurface(instance, this.source.inventory, id)
    if (!surface) return
    if (!(material instanceof MeshStandardMaterial)) throw new Error('Material override requires an imported PBR material.')
    applyPbrSurface(material, surface, baseline)
    const uniform = surface.graph?.nodes.some(node => node.kind === 'mix') ? evaluateMaterialGraph(surface).input : undefined
    const graph = evaluateMaterialTextureGraph(surface.graph, uniform).output
    material.userData.choronoTextureGraph = Object.keys(graph).length > 0
    const normal = graph.normalMap && 'image' in graph.normalMap ? graph.normalMap.normal : undefined
    material.userData.choronoGraphNormal = !!normal
    const normalMapType = normal ? TangentSpaceNormalMap : baseline?.normalMapType ?? TangentSpaceNormalMap
    if (material.normalMapType !== normalMapType) { material.normalMapType = normalMapType; material.needsUpdate = true }
    if (normal) material.normalScale.set(normal.strength, normal.convention === 'directx' ? normal.strength : -normal.strength)
    for (const [slot, , colorSpace] of MODEL_TEXTURE_INPUTS) {
      const sample = graph[slot as MaterialTexturePortId]
      const index = surface[slot] ?? -1
      const texture = sample ? this.graphTextures.resolve(sample, slot as MaterialTexturePortId) : index < 0 ? null : this.source.textures[index]
      if (index >= 0 && !texture) throw new Error('Embedded 3D texture index is missing.')
      if (texture && (texture.colorSpace === SRGBColorSpace) !== (colorSpace === 'srgb')) throw new Error('Texture color space does not match this material slot.')
      if (material[slot] !== texture) { material[slot] = texture; material.needsUpdate = true }
    }
  }

  /** Derive tangent space from the selected/modulated UVs. Imported explicit
   * tangents describe the source material's UV basis. The geometry copy is
   * pose-owned, budgeted, and swapped back on disconnect. */
  private createDerivativeGeometry(source: BufferGeometry): void {
    const attributes = [...Object.values(source.attributes), ...Object.values(source.morphAttributes).flat()]
    const bytes = 2048 + (source.index?.array.byteLength ?? 0) + attributes.reduce((n, attribute) => n + attribute.array.byteLength, 0)
    const reservation = editorResourceBudget.reserve('derived', bytes)
    if (!reservation) throw new Error('Normal Decode tangent geometry exceeds the managed geometry budget.')
    try {
      const geometry = source.clone()
      geometry.deleteAttribute('tangent')
      reservation.commit()
      this.derivativeGeometries.set(source, { geometry, reservation })
    } catch (error) { reservation.release(); throw error }
  }

  private releaseDerivativeGeometry(source: BufferGeometry): void {
    const entry = this.derivativeGeometries.get(source)
    if (!entry) return
    entry.geometry.dispose()
    entry.reservation.release()
    this.derivativeGeometries.delete(source)
  }

  private release(copy: MaterialCopy): void { copy.material.dispose(); copy.reservation?.release() }

  /** Release only this pose's materials and their supplemental budget leases. */
  dispose(): void {
    for (const byId of Array.from(this.copies.values())) for (const copy of Array.from(byId.values())) this.release(copy)
    this.copies.clear()
    for (const geometry of Array.from(this.derivativeGeometries.keys())) this.releaseDerivativeGeometry(geometry)
    this.graphTextures.dispose()
  }
}
