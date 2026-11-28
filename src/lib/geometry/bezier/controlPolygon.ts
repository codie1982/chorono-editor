/** De Casteljau in an explicitly supplied affine space. Input is borrowed;
 * interpolation must return private values. Units and dimension belong to the
 * caller; t is finite in[0,1]. Supports degree zero through cubic consumers. */
export function splitBezierControls<T>(points: readonly T[], t: number, interpolate: (a: T, b: T, t: number) => T): [T[], T[]] {
  const left = [points[0]], right = [points.at(-1)!]
  let row = [...points]
  while (row.length > 1) {
    row = row.slice(1).map((p, i) => interpolate(row[i], p, t))
    left.push(row[0]); right.unshift(row.at(-1)!)
  }
  return [left, right]
}

/** Exact polynomial evaluation with the same affine interpolation as split. */
export function evaluateBezierControls<T>(points: readonly T[], t: number, interpolate: (a: T, b: T, t: number) => T): T {
  let row = points
  while (row.length > 1) row = row.slice(1).map((p, i) => interpolate(row[i], p, t))
  return row[0]
}
