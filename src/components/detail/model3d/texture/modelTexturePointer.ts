import type { PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'

/** Mouse and touch use unit pressure. Pen pressure is retained and a terminal
 * zero uses the last pressed value so release does not dim the final dab. */
export function modelTexturePressure(sample: PointerGestureSample, previous?: number, release = false): number {
  if (sample.pointerType !== 'pen') return 1
  const pressure = sample.pressure
  if (!Number.isFinite(pressure) || release && !pressure) return previous ?? 1
  return Math.max(0, Math.min(1, pressure!))
}
