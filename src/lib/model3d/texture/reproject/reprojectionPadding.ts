import type { TextureFaceIdDomain } from '../textureFaceIds'
import type { UvLayoutTriangle } from '../../uv/validateUvLayout'
import { uvPackShape } from '../../uv/pack/uvPackGeometry'
import { uvPackClearance } from '../../uv/pack/uvPackClearance'
import { validateUvPack } from '../../uv/pack/validateUvPack'
import type { ReprojectionMipProfile, ReprojectionMipRequest } from './textureReprojection'

/** Match the existing packer's trilinear footprint to this output size.
 * Exact contours preserve holes. Bound the synchronous UV-island comparison
 * inside the worker job and report insufficient inter-island or outer space. */
export function validateReprojectionPadding(target: TextureFaceIdDomain, width: number, height: number,
  request: ReprojectionMipRequest): ReprojectionMipProfile {
  const { level, faceIslands } = request
  const charts = new Map<string, UvLayoutTriangle[]>()
  for (const { id, uv } of target.triangles) {
    const island = faceIslands[id]
    if (!island) throw new Error('The destination face has no UV island.')
    const chart = charts.get(island) ?? []
    if (!charts.has(island)) charts.set(island, chart)
    chart.push({ faceId: id, uv })
  }
  if (charts.size > 256 || target.triangles.length > 4096)
    throw new Error('Mip padding validation currently supports up to 256 islands and 4096 triangles per transfer.')
  const shapes = Array.from(charts, ([id, triangles]) => {
    const shape = uvPackShape(triangles, [width, height])
    if (!shape) throw new Error('A destination island has no area.')
    return { id, shape }
  })
  const clearance = uvPackClearance([width, height], 0, 0, { filter: 'trilinear', level, footprintScale: 1 })
  const { sampledLevel, requiredGap, requiredBorder } = clearance.mip!
  const result = validateUvPack(shapes, [], [0, 0, width, height], requiredGap, requiredBorder)
  return { level, sampledLevel, requiredGap, requiredBorder, edgeClearance: result.edgeClearance, minimumGap: result.minimumGap?.pixels }
}

/** Extend destination texels in a bounded square footprint. Original
 * geometry-covered texels, including transparent texels, remain untouched.
 * A row-major multi-source BFS picks deterministic nearest donors. */
export function dilateReprojection(pixels: Uint8ClampedArray, coverage: Uint8Array,
  width: number, height: number, radius: number): void {
  const pending = new Int32Array(coverage.length)
  const distance = new Uint8Array(coverage.length).fill(255)
  let length = 0
  for (let i = 0; i < coverage.length; i++) if (coverage[i]) {
    distance[i] = 0
    pending[length++] = i
  }
  for (let i = 0; i < length; i++) {
    const pixel = pending[i], steps = distance[pixel]
    if (steps >= radius) continue
    const x = pixel % width, y = Math.floor(pixel / width)
    for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++) {
      for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) {
        const next = yy * width + xx
        if (distance[next] !== 255) continue
        distance[next] = steps + 1
        const offset = pixel * 4
        pixels.copyWithin(next * 4, offset, offset + 4)
        pending[length++] = next
      }
    }
  }
}
