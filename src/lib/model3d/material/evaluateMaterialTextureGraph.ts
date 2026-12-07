import { MATERIAL_TEXTURE_PORTS, materialStackFallbackPort, type MaterialCheckerSettings, type MaterialNoiseSettings, type MaterialGraph, type MaterialImageChannel, type MaterialNormalConvention, type MaterialPortRef, type MaterialTexturePortId, type MaterialUvTransform } from './materialGraph'
import type { evaluateMaterialGraph } from './evaluateMaterialGraph'
import type { LinearMaterialRgba, MaterialImageOperation } from './materialImageBlend'

/** One sampled image from the owning model revision. A missing UV link
 * preserves the texture's original coordinates and sampler. */
export interface BitmapSample {
  image: number; uv?: MaterialUvTransform; channel?: MaterialImageChannel
  normal?: { convention: MaterialNormalConvention; strength: number }
}
export interface BlendTextureSample {
  operation: MaterialImageOperation; first: MaterialTextureInput; second: MaterialTextureInput; amount: number
}
export type CheckerTextureSample = { pattern: 'checker'; uv?: MaterialUvTransform } & MaterialCheckerSettings
export type NoiseTextureSample = { pattern: 'noise'; uv?: MaterialUvTransform; scalar: boolean } & MaterialNoiseSettings
export type MaterialPatternSample = CheckerTextureSample | NoiseTextureSample
export interface LayerStackTextureSample { layerStack: MaterialTexturePortId }
export interface MaskTextureSample { operation: 'mask'; color: MaterialTextureSample; coverage: BitmapSample | NoiseTextureSample | LayerStackTextureSample }
export type MaterialTextureSample = BitmapSample | BlendTextureSample | MaskTextureSample | MaterialPatternSample | LayerStackTextureSample
export type MaterialTextureInput = MaterialTextureSample | LinearMaterialRgba
/** Separate a texture recipe from a uniform linear RGBA tuple. */
export function isMaterialTextureSample(value: MaterialTextureInput): value is MaterialTextureSample {
  return !Array.isArray(value)
}

/** Detect context-sensitive recipes below common color and mask processors. */
export function materialTextureUsesLayerStack(value: MaterialTextureInput): boolean {
  if (!isMaterialTextureSample(value)) return false
  if ('layerStack' in value) return true
  if (!('operation' in value)) return false
  return value.operation === 'mask' ? materialTextureUsesLayerStack(value.color) || 'layerStack' in value.coverage
    : materialTextureUsesLayerStack(value.first) || materialTextureUsesLayerStack(value.second)
}

const transparent: LinearMaterialRgba = [0, 0, 0, 0]
const black: LinearMaterialRgba = [0, 0, 0, 1], white: LinearMaterialRgba = [1, 1, 1, 1]

/** Resolve texture recipes from a validated graph without reading pixels,
 * allocating native handles or changing uniform surface evaluation. A
 * disconnected bitmap or channel leaves its destination's base binding active. */
export function evaluateMaterialTextureGraph(graph?: MaterialGraph, uniform?: ReturnType<typeof evaluateMaterialGraph>['input'],
  availableStack?: (port: MaterialTexturePortId) => boolean, availableProjectImage?: () => boolean) {
  const output: Partial<Record<MaterialTexturePortId, MaterialTextureSample>> = {}
  const nodes = new Map(graph?.version === 2 ? graph.nodes.map(node => [node.id, node]) : [])
  const links = new Map(graph?.version === 2 ? graph.links.map(link => [`${link.to.node}.${link.to.port}`, link.from]) : [])
  const cache = new Map<string, MaterialTextureSample | undefined>()
  const value = ({ node: id, port }: MaterialPortRef): MaterialTextureSample | undefined => {
    const node = nodes.get(id)
    const uvSource = links.get(`${id}.uv`)
    const uvNode = uvSource && nodes.get(uvSource.node)
    const uv = uvNode?.kind === 'uvTransform' ? uvNode.transform : undefined
    if (node?.kind === 'bitmap' && node.image >= 0)
      return { image: node.image, ...(uv ? { uv } : {}), ...(port === 'alpha' ? { channel: 'a' } : {}) }
    if (node?.kind === 'projectImage') {
      if (availableProjectImage?.()) return { layerStack: 'map' }
      return result(links.get(`${id}.fallback`))
    }
    if (node?.kind === 'layerStack') {
      const channel = MATERIAL_TEXTURE_PORTS.find(({ id }) => id === (port || 'map'))?.id
      if (channel) return !availableStack || availableStack(channel)
        ? { layerStack: channel } : result(links.get(`${id}.${materialStackFallbackPort(channel)}`))
    }
    if (node?.kind === 'checker')
      return { pattern: 'checker', uv, colorA: node.colorA, colorB: node.colorB, tilesU: node.tilesU, tilesV: node.tilesV }
    if (node?.kind === 'noise')
      return { pattern: 'noise', uv, algorithm: node.algorithm, seed: node.seed, scale: node.scale, octaves: node.octaves, scalar: port === 'scalar' }
    if (node?.kind === 'channelExtract') {
      const source = result(links.get(`${node.id}.data`))
      if (source && 'image' in source) return { ...source, channel: node.channel }
    }
    if (node?.kind === 'normalDecode') {
      const source = result(links.get(`${id}.data`))
      if (source && 'image' in source) return { ...source, normal: { convention: node.convention, strength: node.strength } }
    }
    if (node?.kind === 'mask') {
      const color = result(links.get(`${id}.image`))
      const coverage = result(links.get(`${id}.coverage`))
      if (color) return coverage && ('image' in coverage || 'layerStack' in coverage || 'pattern' in coverage && coverage.pattern === 'noise' && coverage.scalar) ? { operation: 'mask', color, coverage } : color
    }
    if (node?.kind === 'mix' || node?.kind === 'compositeColor') {
      const mix = node.kind === 'mix'
      const first = result(links.get(`${id}.${mix ? 'image1' : 'background'}`))
      const second = result(links.get(`${id}.${mix ? 'image2' : 'foreground'}`))
      if (!first && !second) return
      const a = mix && uniform?.({ node: id, port: 'color1' })
      const b = mix && uniform?.({ node: id, port: 'color2' })
      return { operation: mix ? 'mix' : 'composite', amount: mix ? node.factor : node.opacity,
        first: first ?? (mix ? Array.isArray(a) ? [a[0], a[1], a[2], 1] : black : transparent),
        second: second ?? (mix ? Array.isArray(b) ? [b[0], b[1], b[2], 1] : white : transparent) }
    }
  }
  const result = (from: MaterialPortRef | undefined): MaterialTextureSample | undefined => {
    if (!from) return
    // Store a separate recipe for the linear scalar output when the node also emits color.
    const kind = nodes.get(from.node)?.kind
    const key = from.port === 'alpha' || kind === 'layerStack' || from.port === 'scalar' && kind === 'noise'
      ? `${from.node}.${from.port}` : from.node
    if (!cache.has(key)) cache.set(key, value(from))
    return cache.get(key)
  }
  for (const { id } of MATERIAL_TEXTURE_PORTS) {
    const sample = result(links.get(`output.${id}`))
    if (sample) output[id] = sample
  }
  return { output, preview: (node: string) => {
    if (nodes.get(node)?.kind !== 'layerStack') return result({ node, port: '' })
    const port = MATERIAL_TEXTURE_PORTS.find(({ id }) => !availableStack || availableStack(id))
    return port ? result({ node, port: port.id }) : undefined
  } }
}

/** glTF affine coefficients in row order. Rotate scaled coordinates about
 * the pivot, then add the offset. The last column converts the pivot to a
 * plain KHR_texture_transform translation. */
export function materialUvAffine({ offsetU, offsetV, scaleU, scaleV, rotation, pivotU, pivotV }: MaterialUvTransform) {
  const radians = rotation * Math.PI / 180
  const c = Math.cos(radians), s = Math.sin(radians)
  const a = c * scaleU, b = -s * scaleV, d = s * scaleU, e = c * scaleV
  return [a, b, offsetU + pivotU - a * pivotU - b * pivotV, d, e, offsetV + pivotV - d * pivotU - e * pivotV] as const
}
