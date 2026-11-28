/** One total span divided over closed occurrences or open endpoint gaps.
 * Open count 1 uses one gap, retaining the legacy 2D solver's finite no-op
 * behavior. Closed callers admit positive counts before allocation. Unitless;
 * equally valid for degrees, 2D pixels or 3D metres. Pure, no source mutation. */
export function arraySpanStep(span: number, count: number, closed = false): number {
  return span / (closed ? count : Math.max(1, count - 1))
}
