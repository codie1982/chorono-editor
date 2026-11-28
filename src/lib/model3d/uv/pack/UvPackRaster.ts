import type { PackRect, PackShape } from './uvPackGeometry'

type Run = readonly [start: number, end: number]
export type PackRasterMask = ReadonlyMap<number, readonly Run[]>
type CandidateRows = readonly (readonly [row: number, runs: readonly Run[]])[]

const CELL_EPSILON = 1e-8

/** Conservative row runs for a polygon, using closed cells in target pixels.
 * A covered cell either intersects a contour edge or lies inside the shape.
 * Edge bands reserve the former, including thin and slanted edges, and center
 * scanlines cover the latter. Concave notches and internal holes survive when
 * they contain a whole cell. The resulting approximation only proposes
 * candidates, and an exact validator makes the admission decision. */
export function rasterizePackShape(shape: PackShape, cell: number, [l, b, r, t]: PackRect): PackRasterMask {
  const rows = new Map<number, Run[]>()
  const add = (y: number, min: number, max: number) => {
    const start = Math.max(l, Math.floor((min - CELL_EPSILON) / cell))
    const end = Math.min(r, Math.floor((max + CELL_EPSILON) / cell) + 1)
    if (start >= end) return
    const runs = rows.get(y) ?? []
    if (!rows.has(y)) rows.set(y, runs)
    runs.push([start, end])
  }
  for (const polygon of shape.polygons) {
    const crossings = new Map<number, number[]>()
    for (const ring of polygon) for (let i = 1; i < ring.length; i++) {
      const [x1, y1] = ring[i - 1], [x2, y2] = ring[i]
      const [minY, maxY] = y1 <= y2 ? [y1, y2] : [y2, y1]
      const start = Math.max(b, Math.floor((minY - CELL_EPSILON) / cell))
      const end = Math.min(t - 1, Math.floor((maxY + CELL_EPSILON) / cell))
      if (y1 === y2) {
        for (let row = start; row <= end; row++) add(row, Math.min(x1, x2), Math.max(x1, x2))
        continue
      }
      const xAt = (y: number) => x1 + (y - y1) * (x2 - x1) / (y2 - y1)
      for (let row = start; row <= end; row++) {
        const a = xAt(Math.max(minY, Math.min(maxY, row * cell)))
        const c = xAt(Math.max(minY, Math.min(maxY, (row + 1) * cell)))
        add(row, Math.min(a, c), Math.max(a, c))
        const center = (row + .5) * cell
        if (center >= minY && center < maxY) {
          const list = crossings.get(row) ?? []
          if (!crossings.has(row)) crossings.set(row, list)
          list.push(xAt(center))
        }
      }
    }
    for (const [row, hits] of Array.from(crossings)) {
      hits.sort((left, right) => left - right)
      for (let i = 1; i < hits.length; i += 2) add(row, hits[i - 1], hits[i])
    }
  }
  return new Map(Array.from(rows, ([row, runs]) => [row, mergeRuns(runs)]))
}

/** Combine touching and overlapping integer runs. Inputs are detached and
 * sorted here. Disjoint positive-length runs remain in ascending order. */
function mergeRuns(runs: Run[]): Run[] {
  runs.sort((a, b) => a[0] - b[0])
  const merged: Run[] = []
  for (const run of runs) {
    const last = merged.at(-1)
    if (last && last[1] >= run[0]) merged[merged.length - 1] = [last[0], Math.max(last[1], run[1])]
    else merged.push(run)
  }
  return merged
}

/** Mutable occupied cells for one bin and one deterministic search pass.
 * Candidate masks are read-only, and discarded between islands. No global
 * cache or image-sized allocation is retained. */
export class UvPackRaster {
  private readonly occupied = new Map<number, readonly Run[]>()

  constructor(readonly cell: number, private readonly columns: number, private readonly rows: number) {}

  /** Install the conservative footprint of fixed or already placed geometry. */
  occupy(shape: PackShape): void {
    const mask = rasterizePackShape(shape, this.cell, [0, 0, this.columns, this.rows])
    for (const [row, runs] of Array.from(mask)) this.occupied.set(row, mergeRuns([...(this.occupied.get(row) ?? []), ...runs]))
  }

  /** Prepare a candidate normalized to pixel [0,0]. Shift by whole cells
   * during search so a mask never substitutes for rerasterized rotation. */
  prepare(shape: PackShape): CandidateRows {
    return Array.from(rasterizePackShape(shape, this.cell, [-1, -1, this.columns + 1, this.rows + 1]))
  }

  /** Compare occupied runs at one grid offset. An intersecting interval
   * certifies that every column before the occupied run's end minus the
   * candidate's local start also collides. Jump to that column without
   * omitting any raster-valid candidate. Exact contacts use another path. */
  nextColumn(mask: CandidateRows, column: number, row: number): number {
    for (const [localRow, runs] of mask) {
      const against = this.occupied.get(row + localRow)
      if (!against) continue
      let at = 0
      for (const [from, to] of runs) {
        const left = from + column, right = to + column
        while (at < against.length && against[at][1] <= left) at++
        if (at < against.length && against[at][0] < right) return against[at][1] - from
      }
    }
    return column
  }
}
