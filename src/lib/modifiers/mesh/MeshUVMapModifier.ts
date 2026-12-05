import { Modifier } from '../Modifier'
import type { GeometryModifierDescriptor, ModifierContext, ModifierGeometry } from '../geometryTypes'
import { numberSetting } from '../settings'
import { DEFAULT_MESH2D_TEXTURE_TRANSFORM, mesh2DTextureSourcePoint, resolveMesh2DTexturePlacement } from '../../mesh2d/Mesh2DTextureMapping'
import type { Mesh2DGeometry, Mesh2DTextureTransform } from '../../types/mesh2d'

export const MESH_UV_MAP_TYPE = 'meshUVMap'

const fields = [
  { key: 'offsetX', label: 'Offset X', min: -8192, max: 8192, step: 1, unit: 'local px' },
  { key: 'offsetY', label: 'Offset Y', min: -8192, max: 8192, step: 1, unit: 'local px' },
  { key: 'scaleX', label: 'Scale X', min: .01, max: 100, step: .01 },
  { key: 'scaleY', label: 'Scale Y', min: .01, max: 100, step: .01 },
  { key: 'rotationDeg', label: 'Rotation', min: -3600, max: 3600, step: 1, unit: '°' },
  { key: 'pivotU', label: 'Pivot U', min: 0, max: 1, step: .01 },
  { key: 'pivotV', label: 'Pivot V', min: 0, max: 1, step: .01 },
] as const

/** Resolve the editable planar map in local pixels, clockwise degrees, and
 * normalized pivot coordinates. Bounds and validation match the inspector. */
export function meshUVMapTransform(settings: Readonly<Record<string, unknown>>): Mesh2DTextureTransform {
  const mapped = { ...DEFAULT_MESH2D_TEXTURE_TRANSFORM }
  if (typeof settings.flipX !== 'boolean' || typeof settings.flipY !== 'boolean') throw new Error('Choose valid UV flip settings.')
  mapped.flipX = settings.flipX
  mapped.flipY = settings.flipY
  for (const field of fields) mapped[field.key] = numberSetting(settings, field.key, field.min, field.max)
  return mapped
}

/** The gizmo moves the unit image rectangle in rest-local pixels. UV sampling
 * uses the inverse of that same affine. Coordinates outside the unit square
 * remain finite and the existing texture sampler owns clipping.
 */
export function applyMeshUVMap(geometry: Mesh2DGeometry, transform: Mesh2DTextureTransform): Mesh2DGeometry {
  if (transform.offsetX === 0 && transform.offsetY === 0 && transform.scaleX === 1
    && transform.scaleY === 1 && transform.rotationDeg === 0 && !transform.flipX && !transform.flipY) return geometry
  const placement = resolveMesh2DTexturePlacement(geometry, 1, 1, transform)
  if (!placement) throw new Error('UV Map needs nonzero mesh width and height.')
  const uvs = new Array<number>(geometry.uvs.length)
  for (let index = 0; index < uvs.length / 2; index++) {
    const sample = mesh2DTextureSourcePoint(geometry, index, placement)
    uvs[index * 2] = sample.x
    uvs[index * 2 + 1] = sample.y
  }
  return { ...geometry, uvs, textureReferenceBounds: placement.bounds }
}

/** Non-destructive planar UV edit. Geometry positions, connectivity, vertex
 * identities, and runtime deformation ownership all stay with the input.
 * Image fit and sampling are applied later by the renderer. */
export class MeshUVMapModifier extends Modifier<ModifierGeometry, ModifierContext, GeometryModifierDescriptor> {
  static readonly descriptor: GeometryModifierDescriptor = {
    type: MESH_UV_MAP_TYPE, label: 'UV Map', category: 'mesh', inputs: ['mesh2d'], output: 'mesh2d', addable: true,
    preservesSourceEditing: true,
    fields: [
      ...fields.map(field => ({ kind: 'number' as const, ...field, animationDefault: DEFAULT_MESH2D_TEXTURE_TRANSFORM[field.key] })),
      { kind: 'boolean', key: 'flipX', label: 'Flip U', animationDefault: false },
      { kind: 'boolean', key: 'flipY', label: 'Flip V', animationDefault: false },
      { kind: 'boolean', key: 'tile', label: 'Tile', animationDefault: false },
    ],
  }
  readonly descriptor = MeshUVMapModifier.descriptor

  /** Identity placement for new records, independent of imported image size. */
  static defaults() {
    return { ...Object.fromEntries(fields.map(field => [field.key, DEFAULT_MESH2D_TEXTURE_TRANSFORM[field.key]])),
      flipX: false, flipY: false, tile: false }
  }

  validate(): void {
    meshUVMapTransform(this.settings)
    if (this.settings.tile !== undefined && typeof this.settings.tile !== 'boolean') {
      throw new Error('Choose a valid UV Tile setting.')
    }
  }

  protected evaluate(input: ModifierGeometry): ModifierGeometry {
    if (input.kind !== 'mesh2d') throw new Error('UV Map requires Mesh geometry.')
    let geometry = applyMeshUVMap(input.mesh.geometry, meshUVMapTransform(this.settings))
    const tile = this.settings.tile
    // Legacy rows leave any incoming texture sampling profile intact.
    if (tile === true && !geometry.textureWrap) geometry = { ...geometry, textureWrap: 'repeat' }
    if (tile === false && geometry.textureWrap) {
      const { textureWrap: _repeat, ...clipped } = geometry
      geometry = clipped
    }
    return geometry === input.mesh.geometry ? input : { kind: 'mesh2d', mesh: { ...input.mesh, geometry } }
  }
}
