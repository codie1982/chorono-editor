import { MATERIAL_TEXTURE_PORTS, type MaterialGraph, type MaterialImageChannel, type MaterialPortRef, type MaterialTexturePortId, type MaterialUvTransform } from './materialGraph'

/** One sampled image from the owning model revision. A missing UV link
 * preserves the texture's original coordinates and sampler. */
export interface BitmapSample { image: number; uv?: MaterialUvTransform; channel?: MaterialImageChannel }

/** Resolve texture recipes from a validated graph without reading pixels,
 * allocating native handles or changing uniform surface evaluation. A
 * disconnected bitmap or channel leaves its destination's base binding active. */
export function evaluateMaterialTextureGraph(graph?: MaterialGraph) {
  const output: Partial<Record<MaterialTexturePortId, BitmapSample>> = {}
  const nodes = new Map(graph?.version === 2 ? graph.nodes.map(node => [node.id, node]) : [])
  const links = new Map(graph?.version === 2 ? graph.links.map(link => [`${link.to.node}.${link.to.port}`, link.from]) : [])
  const result = (from: MaterialPortRef | undefined): BitmapSample | undefined => {
    const node = from && nodes.get(from.node)
    if (node?.kind === 'bitmap' && node.image >= 0) {
      const uvSource = links.get(`${node.id}.uv`)
      const uv = uvSource && nodes.get(uvSource.node)
      return { image: node.image, ...(uv?.kind === 'uvTransform' ? { uv: uv.transform } : {}) }
    }
    if (node?.kind === 'channelExtract') {
      const source = result(links.get(`${node.id}.data`))
      if (source) return { ...source, channel: node.channel }
    }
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
