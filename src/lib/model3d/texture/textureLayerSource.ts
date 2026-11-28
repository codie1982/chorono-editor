import { MATERIAL_TEXTURE_PORTS, type MaterialTexturePortId } from '../material/materialGraph'
import type { UvPoint } from '../uv/modelUvChannels'
import { validUvResolution } from '../uv/uvMetricSpace'
import { MAX_UV_COORDINATE, validUvTile } from '../uv/uvTiles'
import { assertTextureLayerTree } from './textureLayerTree'
import type { TextureSurfacePatch, TextureUvTriangle } from './textureSurfaceProjection'

export const MAX_TEXTURE_LAYERS = 64
export const MAX_TEXTURE_STROKES = 1024
export const MAX_TEXTURE_STROKE_POINTS = 4096
const MAX_TEXTURE_SET_POINTS = 65536
export const MAX_TEXTURE_SURFACE_PATCHES = 4096
export const MAX_TEXTURE_MASK_EFFECTS = 8
export const MAX_TEXTURE_FACE_IDS = 8192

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
  readonly pressureGamma?: number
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

/** Durable UV-space paint mark. Captured triangles and admitted tile IDs stay
 * fixed when UVs or tile registration change. Source order and connectivity
 * identity remain available for a later surface reproject operation. */
export interface PolygonTextureFill {
  readonly projection: 'polygon-fill'
  readonly operation: 'paint'
  readonly value: TextureLayerValue
  readonly opacity: number
  readonly topology: string
  readonly triangles: readonly { readonly ordinal: number; readonly uv: TextureUvTriangle }[]
  readonly tiles: readonly number[]
}

/** Ordered contributions to one paint surface, including historic brush paths. */
export type TexturePaintMark = TextureStroke | PolygonTextureFill

export type TextureGroupMode = 'isolated' | 'pass-through'
export type TextureLayerBlend = 'normal' | 'multiply'
export type TextureAnchorStage = 'source' | 'result'
export type TextureMaskSource =
  | { readonly kind: 'paint'; readonly value: number; readonly strokes: readonly TexturePaintMark[] }
  | { readonly kind: 'anchor'; readonly layerId: string; readonly stage: TextureAnchorStage }
  | { readonly kind: 'faceIds'; readonly ids: readonly string[]; readonly topology: string }

export type TextureMaskEffect =
  | { readonly kind: 'invert' }
  | { readonly kind: 'blur'; readonly radius: number }
  | { readonly kind: 'levels'; readonly black: number; readonly white: number; readonly gamma: number }

/** The coverage surface is separate from layer color. Effects are evaluated
 * in array order. Blur radius uses the authored tile's texels. */
export interface TextureLayerMask {
  readonly source: TextureMaskSource
  readonly effects: readonly TextureMaskEffect[]
}

interface TextureLayerBase {
  readonly id: string
  readonly name: string
  readonly port: MaterialTexturePortId
  readonly enabled: boolean
  readonly opacity: number
  readonly parentId?: string
  readonly blend?: TextureLayerBlend
  readonly mask?: TextureLayerMask
}

export type TextureLayer = TextureLayerBase & (
  { readonly kind: 'fill'; readonly value: TextureLayerValue }
  | { readonly kind: 'paint'; readonly strokes: readonly TexturePaintMark[] }
  | { readonly kind: 'group'; readonly mode: TextureGroupMode }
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

/** Portable revision fingerprints use the compact canonical record hash. */
function validTextureTopologyId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-f0-9]{16}$/.test(id)
}

/** Check source sample type before parsing RGB or evaluating a scalar. */
export function validTextureLayerValue(port: MaterialTexturePortId, value: TextureLayerValue): boolean {
  return textureLayerType(port) === 'texture-scalar' ? typeof value === 'number' && inRange(value, 0, 1)
    : typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
}

/** Validate a new or reopened stack before it reaches history or the
 * compositor. Layers are stored bottom-first and optional in legacy sets. */
export function assertTextureLayers(source?: readonly TextureLayer[]): void {
  if (source === undefined) return
  if (!Array.isArray(source) || source.length > MAX_TEXTURE_LAYERS) throw new Error('Invalid Texture Set layer count.')
  const ids = new Set<string>()
  const budget = { points: 0, strokes: 0 }
  for (const layer of source as readonly TextureLayer[]) {
    if (!layer || typeof layer.id !== 'string' || !/^tl_[a-z0-9]{1,48}$/.test(layer.id) || ids.has(layer.id)
      || typeof layer.name !== 'string' || !layer.name.trim() || layer.name.length > 80
      || !MATERIAL_TEXTURE_PORTS.some(entry => entry.id === layer.port) || typeof layer.enabled !== 'boolean'
      || !inRange(layer.opacity, 0, 1)
      || layer.blend !== undefined && layer.blend !== 'normal' && !(layer.blend === 'multiply' && layer.port !== 'normalMap'
        && (layer.kind !== 'group' || layer.mode === 'isolated')))
      throw new Error('Invalid Texture Set layer identity or channel.')
    ids.add(layer.id)
    if (layer.mask !== undefined) assertTextureLayerMask(layer.mask, budget)
    if (layer.kind === 'group' && (layer.mode === 'isolated' || layer.mode === 'pass-through')) continue
    if (layer.kind === 'fill' && validTextureLayerValue(layer.port, layer.value)) continue
    if (layer.kind !== 'paint') throw new Error('Invalid Texture Set layer value.')
    assertTextureStrokes(layer.strokes, value => validTextureLayerValue(layer.port, value), budget)
  }
  assertTextureLayerTree(source)
}

/** Masks carry unit-interval data only. They share the parent set's stroke
 * and projection budgets, including paint on multiple UDIM tiles. */
function assertTextureLayerMask(mask: TextureLayerMask, budget: { points: number; strokes: number }): void {
  const source = mask?.source
  if (!source || !Array.isArray(mask.effects) || mask.effects.length > MAX_TEXTURE_MASK_EFFECTS
    || mask.effects.some(effect => !validTextureMaskEffect(effect))) throw new Error('Invalid Texture Set mask effects.')
  if (source.kind === 'anchor' && typeof source.layerId === 'string'
    && (source.stage === 'source' || source.stage === 'result')) return
  if (source.kind === 'faceIds') {
    if (!validTextureTopologyId(source.topology)
      || !Array.isArray(source.ids) || source.ids.length > MAX_TEXTURE_FACE_IDS || new Set(source.ids).size !== source.ids.length
      || source.ids.some(id => typeof id !== 'string' || !/^f(?:0|[1-9][0-9]{0,7})$/.test(id)))
      throw new Error('Invalid Texture Set face ID mask.')
    return
  }
  if (source.kind !== 'paint' || !inRange(source.value, 0, 1)) throw new Error('Invalid Texture Set mask source.')
  assertTextureStrokes(source.strokes, value => typeof value === 'number' && inRange(value, 0, 1), budget)
}

/** Keep ordered effect parameters finite, with levels endpoints distinct. */
function validTextureMaskEffect(effect: TextureMaskEffect): boolean {
  if (!effect) return false
  if (effect.kind === 'invert') return true
  if (effect.kind === 'blur') return inRange(effect.radius, 0, 512)
  return effect.kind === 'levels' && inRange(effect.black, 0, 1) && inRange(effect.white, 0, 1)
    && effect.black < effect.white && inRange(effect.gamma, .1, 4)
}

/** Validate a portable brush snapshot shared by strokes and named presets. */
export function validTextureBrush(brush: TextureBrush, validValue: (value: TextureLayerValue) => boolean): boolean {
  return !!brush && validValue(brush.value) && (brush.operation === 'paint' || brush.operation === 'erase')
    && inRange(brush.diameter, 1, 1024) && inRange(brush.spacing, .05, 1) && inRange(brush.opacity, 0, 1)
    && inRange(brush.flow, 0, 1) && inRange(brush.hardness, 0, 1)
    && (brush.pressureGamma === undefined || inRange(brush.pressureGamma, .25, 4))
}

/** Validate stored paint and mask strokes against one shared count and point
 * budget. Projection snapshots remain bounded and portable. */
function assertTextureStrokes(strokes: readonly TexturePaintMark[], validValue: (value: TextureLayerValue) => boolean,
  budget: { points: number; strokes: number }): void {
  if (!Array.isArray(strokes)) throw new Error('Invalid Texture Set layer strokes.')
  budget.strokes += strokes.length
  if (budget.strokes > MAX_TEXTURE_STROKES) throw new Error('Texture Set stroke limit reached.')
  for (const stroke of strokes as readonly TexturePaintMark[]) {
    if (stroke?.projection === 'polygon-fill') {
      assertPolygonFill(stroke, validValue)
      budget.points += 3 * stroke.triangles.length
      if (budget.points > MAX_TEXTURE_SET_POINTS) throw new Error('Texture Set paint point budget exceeded.')
      continue
    }
    if (!validTextureBrush(stroke, validValue) || !Array.isArray(stroke.points)
      || !stroke.points.length || stroke.points.length > MAX_TEXTURE_STROKE_POINTS)
      throw new Error('Invalid Texture Set stroke settings.')
    const bounds = stroke.projection === 'surface' ? stroke.frame : [1, 1]
    if (stroke.projection === 'surface') {
      assertSurfaceStroke(stroke)
      budget.points += 3 * stroke.patches.length
    } else if (stroke.projection !== undefined || !validUvResolution(stroke.resolution) || stroke.tile !== undefined && !validUvTile(stroke.tile)) {
      throw new Error('Invalid Texture Set stroke resolution.')
    }
    budget.points += stroke.points.length
    if (budget.points > MAX_TEXTURE_SET_POINTS || stroke.points.some(point =>
      !Array.isArray(point) || point.length !== 3 || !inRange(point[0], 0, bounds[0])
      || !inRange(point[1], 0, bounds[1]) || !inRange(point[2], 0, 1)))
      throw new Error('Invalid Texture Set stroke points or point budget exceeded.')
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

/** Admit only finite triangle snapshots with unique stable draw ordinals.
 * The portable tile manifest may include all UV pack tiles and base tile. */
function assertPolygonFill(mark: PolygonTextureFill, validValue: (value: TextureLayerValue) => boolean): void {
  if (mark.operation !== 'paint' || !validValue(mark.value) || !inRange(mark.opacity, 0, 1) || !validTextureTopologyId(mark.topology)
    || !Array.isArray(mark.tiles) || !mark.tiles.length || mark.tiles.length > 129
    || new Set(mark.tiles).size !== mark.tiles.length || !mark.tiles.every(validUvTile)
    || !Array.isArray(mark.triangles) || !mark.triangles.length || mark.triangles.length > MAX_TEXTURE_FACE_IDS)
    throw new Error('Invalid Texture Set polygon fill.')
  const seen = new Set<number>()
  for (const triangle of mark.triangles as PolygonTextureFill['triangles']) {
    if (!triangle || !Number.isSafeInteger(triangle.ordinal) || triangle.ordinal < 0 || seen.has(triangle.ordinal)
      || !Array.isArray(triangle.uv) || triangle.uv.length !== 3 || triangle.uv.some(point =>
        !Array.isArray(point) || point.length !== 2 || point.some(value => !inRange(value, -MAX_UV_COORDINATE, MAX_UV_COORDINATE))))
      throw new Error('Invalid Texture Set polygon fill triangle.')
    seen.add(triangle.ordinal)
  }
}
