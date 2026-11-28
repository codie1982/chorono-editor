import type { UvPin, UvPoint } from '../modelUvChannels'
import type { UvChart } from './uvDiskCharts'

type UvChartVertices = Pick<UvChart, 'id' | 'vertices'>

export interface UvWeightedTarget {
  readonly vertex: number
  readonly point: UvPoint
  readonly weight: number
}

interface Targets {
  fixed: Map<number, UvPoint>
  soft: UvWeightedTarget[]
}

/** Validate and deduplicate corner-keyed targets on the actual chart vertices. */
export function uvPinTargets(chart: UvChartVertices, pins: Readonly<Record<string, UvPin>>): Targets {
  const fixed = new Map<number, UvPoint>(), soft: Targets['soft'] = []
  const hardOwners = new Map<string, number>()
  chart.vertices.forEach((corners, vertex) => {
    const seen = new Set<string>()
    for (const corner of corners) {
      const pin = pins[corner.id]
      if (!pin) continue
      const key = pin.uv.join(',')
      if (pin.weight === undefined) {
        const current = fixed.get(vertex)
        if (current && !sameUvPoint(current, pin.uv)) throw new Error(`Conflicting hard pins at ${corner.vertexId}.`)
        const owner = hardOwners.get(key)
        if (owner !== undefined && owner !== vertex) throw new Error(`Chart ${chart.id} has coincident hard pins.`)
        hardOwners.set(key, vertex)
        fixed.set(vertex, pin.uv)
      } else {
        const target = `${key}/${pin.weight}`
        if (seen.has(target)) continue
        seen.add(target)
        soft.push({ vertex, point: pin.uv, weight: pin.weight })
      }
    }
  })
  return { fixed, soft }
}

/** Exact portable point equality. */
export function sameUvPoint(a: UvPoint, b: UvPoint): boolean { return a[0] === b[0] && a[1] === b[1] }


/** Add weighted square-texel pin deviations to the supplied geometric energy. */
export function uvPinEnergy(points: readonly UvPoint[], soft: readonly UvWeightedTarget[], [mu, mv]: UvPoint, baseEnergy = 0): number {
  let energy = baseEnergy
  for (const { vertex, point, weight } of soft) {
    const [u, v] = points[vertex]
    energy += weight * (((u - point[0]) * mu) ** 2 + ((v - point[1]) * mv) ** 2)
  }
  return energy
}
