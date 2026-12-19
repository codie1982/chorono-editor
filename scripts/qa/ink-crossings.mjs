/** Measure horizontal and vertical coverage across isolated thin ink strokes.
 * Find 1–4 pixels with at least half coverage in the reference, bounded by a
 * sample on each side and then an empty margin (< 0.1). Integrate candidate
 * and reference alpha in the same window, including those two side samples.
 * A missing stroke contributes zero candidate width. Axis-aligned widths
 * in pixels include foreshortening and must be reported by axis. */
export function crossings(reference, candidate, width, height, vertical) {
  const stride = vertical ? width : 1, length = vertical ? height : width
  const rows = vertical ? width : height
  let count = 0, source = 0, observed = 0, error = 0
  for (let line = 0; line < rows; line++) {
    const base = vertical ? line : line * width
    for (let pos = 0; pos < length;) {
      if (!(reference[base + pos * stride] >= .5)) { pos++; continue }
      const start = pos
      while (pos < length && reference[base + pos * stride] >= .5) pos++
      if (start < 2 || pos + 1 >= length || pos - start > 4 ||
          reference[base + (start - 2) * stride] >= .1 || reference[base + (pos + 1) * stride] >= .1) continue
      let a = 0, b = 0
      for (let j = start - 1; j <= pos; j++) {
        a += reference[base + j * stride]
        b += candidate[base + j * stride]
      }
      source += a
      observed += b
      error += Math.abs(a - b)
      count++
    }
  }
  return { count, source, observed, error }
}
