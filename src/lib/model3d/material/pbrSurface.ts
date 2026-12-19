import { validToonSurface, type ToonSurface } from './toonSurface'
import { DoubleSide, FrontSide, MeshPhysicalMaterial, MeshStandardMaterial, type Material } from 'three'
import { evaluateMaterialGraph } from './evaluateMaterialGraph'
import { validMaterialGraph, type MaterialGraph } from './materialGraph'
import { evaluateMaterialStack, validMaterialStack, type MaterialNode } from './materialStack'

/** Portable, sparse surface options shared by imported and authored meshes.
 * Missing fields preserve the pre-material appearance of older scenes. Texture
 * references belong to the revision-bound imported material record instead. */
export interface PbrSurfaceOptions {
  toon?: ToonSurface
  emissiveColor?: string
  emissiveIntensity?: number
  alphaMode?: 'opaque' | 'mask' | 'blend'
  alphaCutoff?: number
  doubleSided?: boolean
  normalStrength?: number
  aoStrength?: number
  /** Dielectric reflection intensity, with the glTF default of 1. */
  specular?: number
  /** Optional ordered surface composition. Older materials have only a base. */
  stack?: readonly MaterialNode[]
  /** Optional versioned connections between typed material ports. */
  graph?: MaterialGraph
}

export interface PbrSurface extends PbrSurfaceOptions {
  color: string
  roughness: number
  metalness: number
  opacity: number
}

export const primitiveSurfaceDefaults = { roughness: .7, metalness: .12, opacity: 1 } as const

/** Validate source-facing PBR factors before any renderer allocation. */
export function validPbrSurface(surface: PbrSurface): boolean {
  const range = (value: unknown, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
  return /^#[0-9a-f]{6}$/i.test(surface.color)
    && range(surface.roughness, 0, 1) && range(surface.metalness, 0, 1) && range(surface.opacity, 0, 1)
    && (surface.emissiveColor === undefined || /^#[0-9a-f]{6}$/i.test(surface.emissiveColor))
    && (surface.emissiveIntensity === undefined || range(surface.emissiveIntensity, 0, 20))
    && (surface.alphaMode === undefined || ['opaque', 'mask', 'blend'].includes(surface.alphaMode))
    && (surface.alphaCutoff === undefined || range(surface.alphaCutoff, 0, 1))
    && (surface.doubleSided === undefined || typeof surface.doubleSided === 'boolean')
    && (surface.normalStrength === undefined || range(surface.normalStrength, 0, 4))
    && (surface.aoStrength === undefined || range(surface.aoStrength, 0, 4))
    && (surface.specular === undefined || range(surface.specular, 0, 1))
    && (surface.toon === undefined || validToonSurface(surface.toon))
    && (surface.stack === undefined || validMaterialStack(surface.stack))
    && (surface.graph === undefined || validMaterialGraph(surface.graph))
}

/** Make an owned PBR copy that accepts specular edits without losing the
 * imported maps or constructing a second material for each sampled frame. */
export function cloneMaterialForPose(source: Material): Material {
  if (!(source instanceof MeshStandardMaterial) || source instanceof MeshPhysicalMaterial) return source.clone()
  const material = new MeshPhysicalMaterial()
  const defines = material.defines
  // Standard.copy preserves common texture references. Its STANDARD-only defines need restoring.
  MeshStandardMaterial.prototype.copy.call(material, source)
  material.defines = defines
  return material
}

/** Resolve how PBR and its shadow passes interpret alpha. An explicit mask
 * takes precedence over animated opacity. Legacy imports provide defaults. */
export function pbrAlphaMode(surface: PbrSurface, baseline?: MeshStandardMaterial): NonNullable<PbrSurface['alphaMode']> {
  return surface.alphaMode === 'mask' ? 'mask'
    : surface.opacity < 1 ? 'blend'
    : surface.alphaMode ?? (baseline?.alphaTest ? 'mask' : baseline?.transparent ? 'blend' : 'opaque')
}

/** Apply one validated, metre-independent surface to a pose-owned Three
 * material. This mutates only the material, never shared textures or geometry.
 * The baseline supplies legacy alpha and sidedness defaults on old scenes. */
export function applyPbrSurface(material: MeshStandardMaterial, surface: PbrSurface, baseline?: MeshStandardMaterial): void {
  const alphaMode = pbrAlphaMode(surface, baseline)
  const doubleSided = surface.doubleSided ?? (baseline?.side === DoubleSide)
  const transparent = alphaMode === 'blend', alphaTest = alphaMode === 'mask' ? surface.alphaCutoff ?? baseline?.alphaTest ?? .5 : 0
  const side = doubleSided ? DoubleSide : FrontSide
  if (material.transparent !== transparent || material.alphaTest !== alphaTest || material.side !== side) material.needsUpdate = true
  const graph = surface.graph && evaluateMaterialGraph({
    ...surface, specular: surface.specular ?? (baseline instanceof MeshPhysicalMaterial ? baseline.specularIntensity : undefined),
  }).output
  const composed = graph ?? evaluateMaterialStack(surface)
  // GLTFExporter writes this per-material record to extras. Reset pooled copies too.
  if (surface.toon) material.userData.choronoToon = {...surface.toon}
  else delete material.userData.choronoToon
  material.color.set(composed.color)
  material.roughness = composed.roughness
  material.metalness = composed.metalness
  if (material instanceof MeshPhysicalMaterial) material.specularIntensity = graph?.specular ?? surface.specular
    ?? (baseline instanceof MeshPhysicalMaterial ? baseline.specularIntensity : 1)
  material.opacity = surface.opacity
  material.emissive.set(surface.emissiveColor ?? baseline?.emissive ?? '#000000')
  material.emissiveIntensity = surface.emissiveIntensity ?? baseline?.emissiveIntensity ?? 1
  const normalStrength = surface.normalStrength ?? baseline?.normalScale.x ?? 1
  // GLTFLoader supplies a signed Y scale for meshes that derive tangents.
  material.normalScale.set(normalStrength, (baseline?.normalScale.y ?? 1) < 0 ? -normalStrength : normalStrength)
  material.aoMapIntensity = surface.aoStrength ?? baseline?.aoMapIntensity ?? 1
  material.transparent = transparent
  material.alphaTest = alphaTest
  material.depthWrite = !transparent
  material.side = side
}
