interface VerticalBounds {
  readonly bottom: number
  readonly top: number
  readonly left: number
  readonly right: number
}

interface OverlapRowIndex {
  readonly rows: readonly number[][]
  readonly first: Uint16Array
  readonly last: Uint16Array
}

/** Bucket the existing left-sorted sweep in V. The membership cap keeps
 * wide-height triangles from turning the index into a dense table. Small
 * or pathologically tall inputs use the original left sweep instead. */
export function indexUvOverlapRows(entries: readonly VerticalBounds[]): OverlapRowIndex | undefined {
  if (entries.length < 256) return undefined
  let low = Infinity, high = -Infinity
  for (const { bottom, top } of entries) { low = Math.min(low, bottom); high = Math.max(high, top) }
  if (!(high > low)) return undefined
  const count = Math.min(256, Math.ceil(Math.sqrt(entries.length)))
  const scale = count / (high - low)
  const rowOf = (v: number) => Math.max(0, Math.min(count - 1, Math.floor((v - low) * scale)))
  const first = new Uint16Array(entries.length), last = new Uint16Array(entries.length)
  let members = 0
  for (let i = 0; i < entries.length; i++) {
    first[i] = rowOf(entries[i].bottom)
    last[i] = rowOf(entries[i].top)
    members += last[i] - first[i] + 1
    if (members > entries.length * 8) return undefined
  }
  const rows = Array.from({ length: count }, () => [] as number[])
  for (let i = 0; i < entries.length; i++) {
    for (let row = first[i]; row <= last[i]; row++) rows[row].push(i)
  }
  return { rows, first, last }
}

/** Enumerate nearby sweep ranks exactly once, even for overlapping buckets.
 * Keep left-bound order so error selection, allowance calls and the pair
 * budget remain deterministic. The caller reuses the candidate array. */
export function findUvOverlapRowCandidates(index: OverlapRowIndex, entries: readonly VerticalBounds[], i: number,
  candidates: number[]): void {
  candidates.length = 0
  const { first, last, rows } = index
  const a = entries[i]
  for (let row = first[i]; row <= last[i]; row++) {
    const ranks = rows[row]
    for (let k = firstAfter(ranks, i); k < ranks.length; k++) {
      const rank = ranks[k], b = entries[rank]
      if (b.left >= a.right) break
      if (row !== Math.max(first[i], first[rank]) || b.bottom >= a.top || a.bottom >= b.top) continue
      candidates.push(rank)
    }
  }
  if (first[i] !== last[i]) candidates.sort((a, b) => a - b)
}

/** Lower bound for ranks strictly after the current sweep entry. */
function firstAfter(ranks: readonly number[], index: number): number {
  let lo = 0, hi = ranks.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (ranks[mid] <= index) lo = mid + 1
    else hi = mid
  }
  return lo
}
