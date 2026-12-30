import { planNativeRestUvwBake, type NativeRestUvwBakePlan } from './nativeRestUvwBake'
import type { Model3DData } from '../types'
import { resolvePrimitiveReference } from '../modeling/poly/primitiveReference'
import { nativeSkinRecord } from '../modeling/organic/nativeRigState'
import { Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, ShaderMaterial, type BufferGeometry, type Material, type Object3D } from 'three'
import type { MaterialTexturePortId } from '../material/materialGraph'
import { MODEL_TEXTURE_INPUTS } from '../material/materialTextureInputs'
import { sameModelTextureSampling } from './ModelGraphTextures'
import { modelTextureImage } from './modelTextureImage'
import type { GlbUvLayout } from '../uv/pack/glbUvLayouts'

export type GlbMaterialCapability = 'native' | 'baked' | 'approximate' | 'needs-bake' | 'unsupported'

export interface GlbMaterialEntry {
  feature: string
  status: GlbMaterialCapability
  detail: string
}

export interface GlbMaterialReport {
  name: string
  meshCount: number
  entries: readonly GlbMaterialEntry[]
}

export interface GlbTextureNotice {
  readonly object: string
  readonly port: MaterialTexturePortId
  readonly action: 'rebake' | 'reproject'
  readonly tile: number
  readonly detail: string
}

export interface ModelGlbReport {
  profile: 'glb-current-pose'
  timeMs: number
  sources: readonly { instance: string; revision: string; clipId?: string; clipTimeMs?: number }[]
  materials: readonly GlbMaterialReport[]
  blockers: readonly string[]
  uvLayouts?: readonly GlbUvLayout[]
  textureNotices?: readonly GlbTextureNotice[]
  geometryNotes?: readonly string[]
}

/** Compare prepared channels against the metallic/roughness sampler shared
 * by glTF. Graph-authored conflicts block export. Imported legacy conflicts
 * preserve their existing export behavior and are reported as approximate. */
function metalRoughIssue(material: MeshStandardMaterial): GlbMaterialEntry | undefined {
  const metal = material.metalnessMap, rough = material.roughnessMap
  if (!metal || !rough || metal === rough || sameModelTextureSampling(metal, rough)) return
  const graph = metal.userData.choronoGraphTexture || rough.userData.choronoGraphTexture
  return { feature: 'Metallic / Roughness', status: graph ? 'needs-bake' : 'approximate',
    detail: graph
      ? 'Use matching UV transforms and samplers for both maps, or bake them to one shared UV layout.'
      : 'Both image channels are packed with the metallic map’s UV transform and sampler.' }
}

/** Examine only visible mesh draw ranges, grouping shared material instances.
 * Borrow the evaluated Three scene without exporting or allocating image
 * copies. The report contains only strings and numbers and outlives the pose. */
export function inspectGlbMaterials(root: Object3D, uvwBakePlans?: Map<BufferGeometry, NativeRestUvwBakePlan>): Pick<ModelGlbReport, 'materials' | 'blockers'> {
  const uses = new Map<Material, { count: number; convertNormal: boolean; uvw?: ReturnType<typeof planNativeRestUvwBake> }>()
  root.traverseVisible(node => {
    if (!(node instanceof Mesh)) return
    const geometry: BufferGeometry = node.geometry
    const bound: Material | Material[] = node.material
    const materials = Array.isArray(bound)
      ? new Set(geometry.groups.filter(group => group.count > 0).map(group => bound[group.materialIndex ?? 0]))
      : new Set([bound])
    const checker = Array.from(materials).some(material => material?.userData.choronoRestUvw) ? planNativeRestUvwBake(node) : undefined
    if (checker && 'plan' in checker) uvwBakePlans?.set(geometry, checker.plan)
    for (const material of Array.from(materials)) {
      if (!material) continue
      const usage = uses.get(material) ?? { count: 0, convertNormal: false }
      usage.count++
      if (checker && material.userData.choronoRestUvw && (!usage.uvw || 'reason' in checker)) usage.uvw = checker
      if (material instanceof MeshStandardMaterial && material.normalMap) {
        // Match GLTFExporter’s tangent-dependent sign conversion on the actual geometry.
        usage.convertNormal ||= material.normalScale.x < 0
          || (node.geometry.hasAttribute('tangent') ? material.normalScale.y < 0 : material.normalScale.y > 0)
      }
      uses.set(material, usage)
    }
  })
  const materials = Array.from(uses, ([material, usage], index) => ({
    name: material.name || `Material ${index + 1}`, meshCount: usage.count,
    entries: materialEntries(material, usage.convertNormal, usage.uvw),
  }))
  const blockers = materials.flatMap(report => report.entries.flatMap(entry =>
    entry.status === 'needs-bake' ? [`${report.name} · ${entry.feature}. ${entry.detail}`] : []))
  return { materials, blockers }
}

/** Describe the supported core PBR surface, bound texture paths and known
 * export conversions. Custom shader programs have no GLB material mapping. */
function materialEntries(material: Material, convertNormal: boolean, uvw?: ReturnType<typeof planNativeRestUvwBake>): GlbMaterialEntry[] {
  if (!(material instanceof MeshStandardMaterial)) {
    if (material instanceof MeshBasicMaterial)
      return [{ feature: 'Unlit surface', status: 'native', detail: 'KHR_materials_unlit' }]
    return [{ feature: 'Surface', status: material instanceof ShaderMaterial ? 'unsupported' : 'approximate',
      detail: material instanceof ShaderMaterial ? 'GLB omits the custom shader.' : 'GLB writes a basic material fallback.' }]
  }

  const extensions = []
  if (material instanceof MeshPhysicalMaterial && material.specularIntensity !== 1) extensions.push('KHR_materials_specular')
  if (material.emissiveIntensity !== 1) extensions.push('KHR_materials_emissive_strength')
  const alpha = material.transparent ? 'Blend' : material.alphaTest > 0 ? `Mask (${material.alphaTest})` : 'Opaque'
  const entries: GlbMaterialEntry[] = [{ feature: 'PBR surface', status: 'native',
    detail: [`Metallic / roughness · ${alpha}`, ...extensions].join(' · ') }]
  if (material.userData.choronoToon) entries.push({ feature:'Toon surface',status:'approximate',
    detail:'Chorono Desktop reads ramp and outline metadata. Standard GLB viewers use PBR without dynamic bands or ink.' })
  // The same GLB transports frozen poses to Desktop. Regional metadata
  // survives that trip, while generic viewers fall back to the PBR maps.
  if (material.userData.choronoToon?.region) entries.push({feature:'Toon region',status:'approximate',
    detail:'Paint and fixed palette remain Chorono metadata. Standard GLB needs a UV bake for fixed color. Moving light bands and camera-dependent ink cannot be baked losslessly.'})
  if (uvw) entries.push('plan' in uvw ? { feature: 'XYZ to UVW', status: 'baked',
    detail: `GLB bakes the rest-space checker to ${uvw.plan.size} × ${uvw.plan.size} Base Color on UV${uvw.plan.uvSet}.` }
    : { feature: 'XYZ to UVW', status: 'needs-bake', detail: uvw.reason })
  for (const [slot, label] of MODEL_TEXTURE_INPUTS) {
    const texture = material[slot]
    if (!texture) continue
    const bake = typeof texture.userData.choronoGraphBake === 'string' ? texture.userData.choronoGraphBake : undefined
    const normal = slot === 'normalMap' && convertNormal ? 'glTF normal channel conversion' : undefined
    const image = modelTextureImage(texture.image)
    const size = image ? `${image.width} × ${image.height}` : undefined
    const textureSet = texture.userData.choronoLayerStack ? 'Editable layers are stored in the Chorono project.' : undefined
    entries.push({ feature: `${label} map`, status: bake || normal ? 'baked' : 'native',
      detail: [`UV${texture.channel}`, size, bake, normal, textureSet].filter(Boolean).join(' · ') })
  }

  const issue = metalRoughIssue(material)
  if (issue) entries.push(issue)
  else if (material.metalnessMap !== material.roughnessMap)
    entries.push({ feature: 'Metallic / Roughness', status: 'baked', detail: 'GLB packs roughness into G and metallic into B.' })
  if (material.alphaMap) entries.push({ feature: 'Separate alpha map', status: 'unsupported',
    detail: 'GLB reads coverage from the Base Color image alpha.' })
  return entries
}


/** Describe native rig authoring data that stays in the editable project. */
export function nativeGlbGeometryNotes(data: Model3DData): readonly string[] {
  const unbound = (data.rigSkeletons?.skeletons ?? []).map(skeleton =>
    `${skeleton.name}: Unbound skeletons stay in the Chorono project.`)
  const native = (data.modeling?.objects ?? []).filter(object => object.visible !== false && object.renderable !== false
    && nativeSkinRecord(resolvePrimitiveReference(object, data.modeling?.objects ?? []))).map(object =>
    `${object.name}: Native Skin and correctives are baked into the exported mesh pose. Editable bones, weights and targets stay in the Chorono project. This GLB profile does not export a native skeleton.`)
  const imported = Object.values(data.content?.instances ?? {}).flatMap(instance => instance.visible !== false && instance.renderable !== false
    && Object.keys(instance.meshSkins ?? {}).some(id => instance.nodes[id]?.visible && instance.nodes[id]?.renderable !== false)
    ? [`${instance.name}: Loop FK is baked into the mesh before its original glTF skin. Editable loop bones and helpers stay in the Chorono project.`] : [])
  const weights=Object.values(data.content?.instances??{}).flatMap(i=>i.skinWeights && i.visible!==false && i.renderable!==false
    ? [i.name+' uses edited skin weights. Only the Chorono project retains the editable overrides.'] : [])
  return [...native, ...imported, ...weights, ...unbound]
}

/** Curves retain exact parametric source in Chorono and raster output. This
 * first native Shape profile exports surfaces only: prevent silently dropping
 * curves until the importer/exporter line contract has an accepted roundtrip. */
export function nativeShapeGlbBlockers(data: Model3DData): readonly string[] {
  return (data.shapes?.objects ?? []).filter(o => o.visible !== false && o.renderable !== false).map(o =>
    `${o.name}: native Shape curve GLB export is not supported. Snapshot into a surface modifier and disable curve rendering before export.`)
}
