import { MATERIAL_TEXTURE_PORTS, type MaterialGraph, type MaterialImageChannel, type MaterialNormalConvention, type MaterialPortRef, type MaterialTexturePortId, type MaterialUvTransform } from './materialGraph'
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
export interface MaskTextureSample { operation: 'mask'; color: MaterialTextureSample; coverage: BitmapSample }
export type MaterialTextureSample = BitmapSample | BlendTextureSample | MaskTextureSample
export type MaterialTextureInput = MaterialTextureSample | LinearMaterialRgba
const transparent: LinearMaterialRgba = [0, 0, 0, 0]
const black: LinearMaterialRgba = [0, 0, 0, 1], white: LinearMaterialRgba = [1, 1, 1, 1]

/** Resolve texture recipes from a validated graph without reading pixels,
 * allocating native handles or changing uniform surface evaluation. A
 * disconnected bitmap or channel leaves its destination's base binding active. */
export function evaluateMaterialTextureGraph(graph?: MaterialGraph, uniform?: ReturnType<typeof evaluateMaterialGraph>['input']) {
  const output: Partial<Record<MaterialTexturePortId, MaterialTextureSample>> = {}
  const nodes = new Map(graph?.version === 2 ? graph.nodes.map(node => [node.id, node]) : [])
  const links = new Map(graph?.version === 2 ? graph.links.map(link => [`${link.to.node}.${link.to.port}`, link.from]) : [])
  const cache = new Map<string, MaterialTextureSample | undefined>()
  const value = ({ node: id, port }: MaterialPortRef): MaterialTextureSample | undefined => {
    const node = nodes.get(id)
    if (node?.kind === 'bitmap' && node.image >= 0) {
      const uvSource = links.get(`${node.id}.uv`)
      const uv = uvSource && nodes.get(uvSource.node)
      return { image: node.image, ...(uv?.kind === 'uvTransform' ? { uv: uv.transform } : {}), ...(port === 'alpha' ? { channel: 'a' } : {}) }
    }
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
      if (color) return coverage && 'image' in coverage ? { operation: 'mask', color, coverage } : color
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
    // Bitmap color and raw RGBA share one image recipe. Its scalar alpha is distinct.
    const key = from.port === 'alpha' ? `${from.node}.alpha` : from.node
    if (!cache.has(key)) cache.set(key, value(from))
    return cache.get(key)
  }
  for (const { id } of MATERIAL_TEXTURE_PORTS) {
    const sample = result(links.get(`output.${id}`))
    if (sample) output[id] = sample
  }
  return { output, preview: (node: string) => result({ node, port: '' }) }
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
