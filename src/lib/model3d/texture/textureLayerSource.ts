import { MATERIAL_TEXTURE_PORTS, type MaterialTexturePortId } from '../material/materialGraph'
import type { UvPoint } from '../uv/modelUvChannels'
import { validUvResolution } from '../uv/uvMetricSpace'
import { MAX_UV_COORDINATE, validUvTile } from '../uv/uvTiles'
import type { TextureSurfacePatch } from './textureSurfaceProjection'

export const MAX_TEXTURE_LAYERS = 64
export const MAX_TEXTURE_STROKES = 1024
export const MAX_TEXTURE_STROKE_POINTS = 4096
const MAX_TEXTURE_SET_POINTS = 65536
export const MAX_TEXTURE_SURFACE_PATCHES = 4096

export type TextureLayerValue = string | number
export type TextureStrokePoint = readonly [u: number, v: number, pressure: number]

/** Brush settings are snapshots; editing the tools cannot change earlier
 * strokes. Diameter is in texels of the recorded source resolution. */
export interface TextureBrush {
  readonly operation: 'paint' | 'erase'
  readonly diameter: number
  readonly spacing: number
  readonly flow: number
  readonly opacity: number
  readonly hardness: number
  readonly value: TextureLayerValue
}

/** Piecewise-linear tile-local path, U-right/V-up. Older strokes omit the projection. */
export interface ImageTextureStroke extends TextureBrush {
  readonly projection?: undefined
  readonly tile?: number
  readonly resolution: UvPoint
  readonly points: readonly TextureStrokePoint[]
}

/** Screen path in CSS pixels plus visible, perspective-correct UV patches
 * captured from the same pose. Its brush diameter is in CSS pixels. */
export interface SurfaceTextureStroke extends TextureBrush {
  readonly projection: 'surface'
  readonly frame: UvPoint
  readonly points: readonly TextureStrokePoint[]
  readonly patches: readonly TextureSurfacePatch[]
}

export type TextureStroke = ImageTextureStroke | SurfaceTextureStroke

interface TextureLayerBase {
  readonly id: string
  readonly name: string
  readonly port: MaterialTexturePortId
  readonly enabled: boolean
  readonly opacity: number
}

export type TextureLayer = TextureLayerBase & (
  { readonly kind: 'fill'; readonly value: TextureLayerValue }
  | { readonly kind: 'paint'; readonly strokes: readonly TextureStroke[] }
)

/** Derive the sample type from the same PBR port contract used by Material. */
export function textureLayerType(port: MaterialTexturePortId) {
  return MATERIAL_TEXTURE_PORTS.find(entry => entry.id === port)!.type
}

/** Values are portable RGB swatches (sRGB color or linear tangent normal)
 * or raw normalized scalar values. */
export function defaultTextureLayerValue(port: MaterialTexturePortId): TextureLayerValue {
  const type = textureLayerType(port)
  if (type === 'texture-color') return '#ffffff'
  if (type === 'texture-normal') return '#8080ff'
  return port === 'metalnessMap' ? 0 : port === 'aoMap' ? 1 : .5
}

/** Test a number against its finite, inclusive source range. */
function inRange(value: number, min: number, max: number): boolean {
  return Number.isFinite(value) && value >= min && value <= max
}

/** Check source sample type before parsing RGB or evaluating a scalar. */
function validTextureLayerValue(port: MaterialTexturePortId, value: TextureLayerValue): boolean {
  return textureLayerType(port) === 'texture-scalar' ? typeof value === 'number' && inRange(value, 0, 1)
    : typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

/** Validate a new or reopened stack before it reaches history or the
 * compositor. Layers are stored bottom-first and optional in legacy sets. */
export function assertTextureLayers(source?: readonly TextureLayer[]): void {
  if (source === undefined) return
  if (!Array.isArray(source) || source.length > MAX_TEXTURE_LAYERS) throw new Error('Invalid Texture Set layer count.')
  const ids = new Set<string>()
  let points = 0, strokes = 0
  for (const layer of source as readonly TextureLayer[]) {
    if (!layer || typeof layer.id !== 'string' || !/^tl_[a-z0-9]{1,48}$/.test(layer.id) || ids.has(layer.id)
      || typeof layer.name !== 'string' || !layer.name.trim() || layer.name.length > 80
      || !MATERIAL_TEXTURE_PORTS.some(entry => entry.id === layer.port) || typeof layer.enabled !== 'boolean'
      || !inRange(layer.opacity, 0, 1))
      throw new Error('Invalid Texture Set layer identity or channel.')
    ids.add(layer.id)
    if (layer.kind === 'fill' && validTextureLayerValue(layer.port, layer.value)) continue
    if (layer.kind !== 'paint' || !Array.isArray(layer.strokes)) throw new Error('Invalid Texture Set layer value.')
    strokes += layer.strokes.length
    if (strokes > MAX_TEXTURE_STROKES) throw new Error('Texture Set stroke limit reached.')
    for (const stroke of layer.strokes as readonly TextureStroke[]) {
      if (!stroke || !validTextureLayerValue(layer.port, stroke.value)
        || (stroke.operation !== 'paint' && stroke.operation !== 'erase') || !inRange(stroke.diameter, 1, 1024)
        || !inRange(stroke.spacing, .05, 1) || !inRange(stroke.opacity, 0, 1) || !inRange(stroke.flow, 0, 1)
        || !inRange(stroke.hardness, 0, 1) || !Array.isArray(stroke.points) || !stroke.points.length
        || stroke.points.length > MAX_TEXTURE_STROKE_POINTS)
        throw new Error('Invalid Texture Set stroke settings.')
      const bounds = stroke.projection === 'surface' ? stroke.frame : [1, 1]
      if (stroke.projection === 'surface') {
        assertSurfaceStroke(stroke)
        points += 3 * stroke.patches.length
      } else if (stroke.projection !== undefined || !validUvResolution(stroke.resolution) || stroke.tile !== undefined && !validUvTile(stroke.tile)) {
        throw new Error('Invalid Texture Set stroke resolution.')
      }
      points += stroke.points.length
      if (points > MAX_TEXTURE_SET_POINTS || stroke.points.some(point =>
        !Array.isArray(point) || point.length !== 3 || !inRange(point[0], 0, bounds[0])
        || !inRange(point[1], 0, bounds[1]) || !inRange(point[2], 0, 1)))
        throw new Error('Invalid Texture Set stroke points or point budget exceeded.')
    }
  }
}

/** Check detached projection data and cap its serialized contribution. A
 * tiny screen tolerance absorbs round-off from polygon subtraction. */
function assertSurfaceStroke(stroke: SurfaceTextureStroke): void {
  if (!validUvResolution(stroke.frame) || !Array.isArray(stroke.patches) || !stroke.patches.length
    || stroke.patches.length > MAX_TEXTURE_SURFACE_PATCHES
    || stroke.patches.some(patch => !Array.isArray(patch) || patch.length !== 3 || patch.some(vertex =>
      !Array.isArray(vertex) || vertex.length !== 5 || !inRange(vertex[0], -MAX_UV_COORDINATE, MAX_UV_COORDINATE)
      || !inRange(vertex[1], -MAX_UV_COORDINATE, MAX_UV_COORDINATE) || !inRange(vertex[2], -.001, stroke.frame[0] + .001)
      || !inRange(vertex[3], -.001, stroke.frame[1] + .001) || !inRange(vertex[4], .000001, 1e6))))
    throw new Error('Invalid Texture Set surface patches.')
}
