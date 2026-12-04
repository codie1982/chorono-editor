import { resolvePrimitiveReference } from './primitiveReference'
import { evaluatePolyObject } from './editableMesh'
import { Group, MathUtils, Mesh, MeshPhysicalMaterial, type BufferGeometry, type Texture } from 'three'
import { editorResourceBudget, type ResourceReservation } from '../../../resources/budget'
import type { ModelModelingSource, PrimitiveObject } from './primitiveSource'
import { assertModelingSource, PRIMITIVE_SELECTION_INSTANCE } from './primitiveSource'
import { type MeshSnapshot } from './meshSnapshot'
import { primitiveMaterialGroups, primitiveRenderGeometry } from './PrimitiveRenderGeometry'
import { evaluateMaterialGraph } from '../../material/evaluateMaterialGraph'
import { evaluateMaterialTextureGraph } from '../../material/evaluateMaterialTextureGraph'
import { MATERIAL_TEXTURE_PORTS, type MaterialTexturePortId } from '../../material/materialGraph'
import { assertGraphTextureUv, ModelGraphTextures } from '../../render/ModelGraphTextures'
import { applyNativeRestUvwMaterial, NATIVE_REST_UVW_ATTRIBUTE } from '../../render/nativeRestUvwMaterial'
import { applySparseTexturePages } from '../../render/modelSparseTexturePages'
import type { ModelUvTexturePreview } from '../../inspection/types'
import { applyModelUvTexturePreview, modelUvTexturePreviewSet } from '../../render/modelUvTexturePreview'
import { bindModelReprojections } from '../../render/modelReprojectionBinding'
import { explicitModelBaseColorImage, hasModelMeshBakes } from '../../texture/modelTextureSets'
import { usesTextureFaceIds } from '../../texture/textureFaceIds'
import { modelTextureFaceSource, nativeTextureTopology } from '../../render/modelTextureFaceSource'
import { DEFAULT_PRIMITIVE_UV_ID } from '../../uv/primitiveUvChannels'
import { modelBakeTargetKey, writeModelBakeTangents } from '../../render/modelBakeTangents'
import { activeMeshBakeRecords, bindActiveMeshBakes, bindModelTextureStack, modelExplicitBaseColorReady, modelTextureStackHasOutput, type ModelTextureStackContext } from '../../texture/modelTextureStackBinding'
import { applyPbrSurface, pbrAlphaMode } from '../../material/pbrSurface'
import { primitiveSlotSurface } from './primitiveMaterialSlots'
import type { PolyFaceDomain, PolyStage } from '../stack/polyStackSource'

type TextureBindings = ReadonlyMap<MaterialTexturePortId, Texture>

interface PrimitiveEntry {
  mesh: Mesh<BufferGeometry, MeshPhysicalMaterial | MeshPhysicalMaterial[]>
  topology: MeshSnapshot; signature: string; reservation: ResourceReservation; bytes: number; visible: boolean
  surfaceSignature: string; bakeTangentKey?: string; surfaces: Map<string, MeshPhysicalMaterial>
  faceDomain?: PolyFaceDomain
}

/** Owns derived Three meshes for authored primitives in one ModelComposition.
 * Geometry is rebuilt only when typed source parameters change; position and
 * material edits reuse it. No GPU object escapes into portable source or Undo.
 * Each entry holds a managed derived-memory lease and is disposed on removal,
 * replacement or composition teardown. Instances hold separate mutable state. */
export class PrimitiveScene {
  readonly root = new Group()
  private readonly graphTextures = new ModelGraphTextures([])
  private readonly entries = new Map<string, PrimitiveEntry>()

  /** Sync one validated source into the private scene. Inspection retains
   * render-disabled objects for authoring while output omits them. A replacement
   * is acquired before its predecessor is released, so allocation failure leaves
   * the last valid mesh intact for the caller's error display. */
  configure(source: ModelModelingSource | undefined, shadows: boolean, inspection = false,
    stacks?: ModelTextureStackContext, uvTexturePreview?: ModelUvTexturePreview): void {
    if (source) assertModelingSource(source)
    const quality = inspection ? 'viewport' : 'render'
    const authored = source?.objects ?? []
    const referenceIds = new Map(authored.filter(object => object.referenceOf !== undefined).map(object => [object.id, object.referenceOf!]))
    const resolved = authored.map(object => resolvePrimitiveReference(object, authored))
    const evaluated = new Map(resolved.map(object => [object.id, evaluatePolyObject(object, undefined, quality)]))
    const objects = resolved.map(object => (object.editPoly || object.modifierStack) ? { ...object, uv: evaluated.get(object.id)!.uv,
      faceSlots: { ...evaluated.get(object.id)!.faceSlots } } : object), keep = new Set(objects.map(object => object.id))
    const staged = new Map<string, PrimitiveEntry>()
    const maps = new Map<string, Map<string, TextureBindings>>()
    let uvPreview: Texture | undefined
    try {
      for (const object of objects) {
        const uv = object.uv?.channels.map(({ set, corners, points }) => ({ set, corners, points })).sort((a, b) => a.set - b.set)
        const signature = JSON.stringify([object.geometry, object.editableMesh, object.editPoly, object.modifierStack, uv, quality])
        if (this.entries.get(object.id)?.signature !== signature) staged.set(object.id, this.createEntry(object, signature, evaluated.get(object.id)!))
        const entry = staged.get(object.id) ?? this.entries.get(object.id)!
        if (inspection && uvTexturePreview) {
          const set = modelUvTexturePreviewSet(uvTexturePreview, { instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: object.id },
            object.uv?.channels ?? [{ id: DEFAULT_PRIMITIVE_UV_ID, set: 0 }], entry.mesh.geometry)
          if (set !== undefined) uvPreview = this.graphTextures.resolveUvTexturePreview(uvTexturePreview, set)
        }
        maps.set(object.id, this.resolveTextures(object, source!, entry, stacks, referenceIds.get(object.id)))
      }
      for (const object of objects) {
        const entry = staged.get(object.id) ?? this.entries.get(object.id)!
        this.configureMaterialGroups(entry, object.faceSlots)
        this.configureBakeTangents(entry, maps.get(object.id)!)
      }
    } catch (error) {
      this.graphTextures.finishSample(false)
      for (const entry of Array.from(staged.values())) this.release(entry)
      throw error
    }
    for (const object of objects) {
      const next = staged.get(object.id), old = this.entries.get(object.id)
      if (next) { this.root.add(next.mesh); if (old) this.release(old); this.entries.set(object.id, next) }
      this.applyObject(this.entries.get(object.id)!, object, source!, shadows, inspection, maps.get(object.id)!,
        uvTexturePreview?.target.nodeId === object.id ? uvPreview : undefined, uvTexturePreview?.tile)
    }
    for (const [id, old] of Array.from(this.entries)) if (!keep.has(id)) { this.release(old); this.entries.delete(id) }
    this.graphTextures.finishSample(true)
  }

  /** Rest-space procedural material requires the classic WebGL shader path. */
  requiresRestUvwSampling(): boolean {
    return Array.from(this.entries.values()).some(entry => entry.mesh.visible && entry.mesh.geometry.hasAttribute(NATIVE_REST_UVW_ATTRIBUTE))
  }

  /** Borrow a mesh only for adjacent pick, bounds and selection queries. */
  getNode(id: string): Mesh | undefined { return this.entries.get(id)?.mesh }
  /** Borrow logical edit topology derived from the same primitive parameters. */
  getTopology(id: string): MeshSnapshot | undefined { return this.entries.get(id)?.topology }

  /** Restrict this configured view to selected primitive IDs. Undefined
   * restores all; source geometry and visibility are never changed. */
  setInspectionIsolation(ids?: ReadonlySet<string>): void {
    for (const [id, entry] of Array.from(this.entries)) entry.mesh.visible = entry.visible && (!ids || ids.has(id))
  }

  private createEntry(object: PrimitiveObject, signature: string, stage: PolyStage): PrimitiveEntry {
    const { mesh: topology, faceDomain } = stage
    const geometry = primitiveRenderGeometry(topology, object.uv, !!object.editableMesh || !!object.editPoly || !!object.modifierStack, stage.restUvw)
    const material = new MeshPhysicalMaterial()
    const bytes = 2048 + (geometry.index?.array.byteLength ?? 0) + Object.values(geometry.attributes).reduce((sum, attribute) => sum + attribute.array.byteLength, 0)
    const reservation = editorResourceBudget.reserve('derived', bytes)
    if (!reservation) { geometry.dispose(); material.dispose(); throw new Error('3D primitive exceeds the managed geometry budget.') }
    const mesh = new Mesh(geometry, material)
    mesh.userData.choronoPrimitiveId = object.id
    reservation.commit()
    return { mesh, topology, faceDomain, signature, reservation, bytes, visible: object.visible !== false,
      surfaces: new Map([['base', material]]), surfaceSignature: '' }
  }

  /** Resolve graph maps before committing material changes. Native models own
   * their UV0 geometry and use procedural recipes without an embedded image table. */
  private resolveTextures(object: PrimitiveObject, source: ModelModelingSource, entry: PrimitiveEntry, stacks?: ModelTextureStackContext, referenceId?: string): Map<string, TextureBindings> {
    const geometry = entry.mesh.geometry
    const maps = new Map<string, TextureBindings>()
    for (const slot of Array.from(new Set(['base', ...Object.values(object.faceSlots ?? {})]))) {
      const surface = primitiveSlotSurface(source, object, slot)
      const set = stacks?.setFor({ kind: 'primitive', objectId: referenceId ?? object.id, slotId: slot })
      if (surface.graph?.version !== 2 && !hasModelMeshBakes(set) && !explicitModelBaseColorImage(set) && !set?.reprojections?.length) continue
      const channels = object.uv?.channels ?? [{ id: DEFAULT_PRIMITIVE_UV_ID, name: 'UV0', set: 0, points: {} }]
      let stack = set && stacks ? bindModelTextureStack(set, channels, stacks.image, stacks.requireImage, stacks.sampling) : undefined
      if (stack && usesTextureFaceIds(stack.set.layers)) stack = { ...stack, faces: modelTextureFaceSource(geometry, stack.uvSet,
        nativeTextureTopology(entry.faceDomain?.mesh ?? entry.topology), slot, undefined, { slotId: slot, faceSlots: object.faceSlots, faceAliases: entry.faceDomain?.parents }) }
      if (stack && hasModelMeshBakes(stack.set)) stack = bindActiveMeshBakes(stack, modelBakeTargetKey(geometry, stack.uvSet))
      const graph = evaluateMaterialTextureGraph(surface.graph, evaluateMaterialGraph(surface).input,
        port => modelTextureStackHasOutput(stack, port), () => modelExplicitBaseColorReady(stack, true)).output
      const textures = new Map<MaterialTexturePortId, Texture>()
      const baseColor = modelExplicitBaseColorReady(stack)
      const transfers = bindModelReprojections(geometry, channels, stack)
      for (const { id } of MATERIAL_TEXTURE_PORTS) {
        const sample = activeMeshBakeRecords(stack, id)?.length ? { layerStack: id }
          : id === 'map' && baseColor ? { layerStack: 'map' as const } : graph[id]
        const transfer = id === 'map' || id === 'normalMap' ? transfers?.[id] : undefined
        if (!sample && !transfer) continue
        const texture = transfer ? this.graphTextures.resolveReprojectedMap(transfer) : this.graphTextures.resolve(sample!, id, stack, id !== 'map' || pbrAlphaMode(surface) !== 'mask')
        assertGraphTextureUv(texture, geometry)
        textures.set(id, texture)
      }
      maps.set(slot, textures)
    }
    return maps
  }

  /** Apply placement, visibility and the staged per-slot surface bindings. */
  private applyObject(entry: PrimitiveEntry, object: PrimitiveObject, source: ModelModelingSource, shadows: boolean, inspection: boolean,
    maps: ReadonlyMap<string, TextureBindings>, uvPreview?: Texture, uvPreviewTile?: ModelUvTexturePreview['tile']): void {
    const mesh = entry.mesh
    entry.visible = object.visible !== false && (inspection || object.renderable !== false)
    mesh.visible = entry.visible
    mesh.userData.choronoFrozen = object.frozen === true
    mesh.name = object.name
    mesh.position.set(object.position.x, object.position.y, object.position.z)
    mesh.rotation.set(MathUtils.degToRad(object.rotation.x), MathUtils.degToRad(object.rotation.y), MathUtils.degToRad(object.rotation.z))
    mesh.scale.setScalar(object.scale)
    for (const [slot, material] of Array.from(entry.surfaces)) {
      const id = object.materialSlots?.[slot]
      material.name = id ? source.materials?.[id]?.name ?? '' : ''
      applyPbrSurface(material, primitiveSlotSurface(source, object, slot))
      const textures = maps.get(slot)
      for (const { id } of MATERIAL_TEXTURE_PORTS) {
        const texture = textures?.get(id) ?? null
        if (material[id] !== texture) { material[id] = texture; material.needsUpdate = true }
      }
      applySparseTexturePages(material)
      if (mesh.geometry.hasAttribute(NATIVE_REST_UVW_ATTRIBUTE)) applyNativeRestUvwMaterial(material)
      applyModelUvTexturePreview(material, uvPreview, uvPreviewTile)
    }
    mesh.castShadow = shadows; mesh.receiveShadow = shadows
  }

  /** Change draw ranges and retained material handles without rebuilding topology. */
  private configureMaterialGroups(entry: PrimitiveEntry, faceSlots?: Record<string, string>): void {
    const signature = faceSlots && Object.keys(faceSlots).length ? JSON.stringify(faceSlots) : ''
    if (entry.surfaceSignature === signature) return
    const geometry = entry.mesh.geometry
    const { slots, groups } = primitiveMaterialGroups(geometry, faceSlots)
    if (!entry.reservation.resize(entry.bytes + (slots.length - 1) * 4096 + groups.length * 32
      + (entry.mesh.geometry.getAttribute('tangent')?.array.byteLength ?? 0)))
      throw new Error('3D face materials exceed the managed geometry budget.')
    const surfaces = new Map(slots.map(slot => [slot, entry.surfaces.get(slot) ?? new MeshPhysicalMaterial()]))
    geometry.clearGroups()
    for (const group of groups) geometry.addGroup(group.start, group.count, group.materialIndex)
    geometry.userData.choronoMaterialGroupRevision = (geometry.userData.choronoMaterialGroupRevision ?? 0) + 1
    entry.mesh.material = groups.length ? Array.from(surfaces.values()) : surfaces.get('base')!
    for (const [slot, material] of Array.from(entry.surfaces)) if (!surfaces.has(slot)) material.dispose()
    entry.surfaces = surfaces
    entry.surfaceSignature = signature
  }

  /** Refresh explicitly baked frames only when a slot or sampler changes.
   * Restore the previous derivative-based native profile when cleared. */
  private configureBakeTangents(entry: PrimitiveEntry, maps: ReadonlyMap<string, TextureBindings>): void {
    const geometry = entry.mesh.geometry
    const sources = Array.from(entry.surfaces.keys(), slot => maps.get(slot)?.get('normalMap'))
    const sets = sources.map(map => map?.channel)
    const bake = sources.some(map => map?.userData.choronoNormalBake)
    const key = bake ? JSON.stringify([entry.surfaceSignature, sets]) : undefined
    if (entry.bakeTangentKey === key) return
    if (!entry.reservation.resize(entry.bytes + (entry.surfaces.size - 1) * 4096 + geometry.groups.length * 32
      + (bake ? geometry.getAttribute('position').count * 16 : 0)))
      throw new Error('Baked normal tangent frames exceed the managed geometry budget.')
    if (bake) writeModelBakeTangents(geometry, sets)
    else geometry.deleteAttribute('tangent')
    for (const material of Array.from(entry.surfaces.values())) material.needsUpdate = true
    entry.bakeTangentKey = key
  }

  private release(entry: PrimitiveEntry): void {
    entry.mesh.removeFromParent(); entry.mesh.geometry.dispose(); entry.surfaces.forEach(material => material.dispose()); entry.reservation.release()
  }

  /** Idempotently release all geometry, materials and managed leases. */
  dispose(): void {
    for (const entry of Array.from(this.entries.values())) this.release(entry)
    this.entries.clear()
    this.graphTextures.dispose()
    this.root.clear()
  }
}
