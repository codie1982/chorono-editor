/** Round a scalar to a positive increment. Invalid/nonpositive steps preserve
 * input. Shared by 2D pixel/angle/scale and 3D metre/angle/scale adapters;
 * callers retain their enablement and coordinate-space contracts. */
export function snapIncrement(value: number, step: number): number {
  return Number.isFinite(step) && step > 0 ? Math.round(value / step) * step : value
}
