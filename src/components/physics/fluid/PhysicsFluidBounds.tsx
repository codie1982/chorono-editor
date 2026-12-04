'use client'

import type { PhysicsFluidAuthoring } from '@/lib/types/physics'

export type FluidRect = PhysicsFluidAuthoring['boundsPx']
type BoundsKind = 'container' | 'emitter' | 'drain'

const rectStyles = {
  container: 'fill-none stroke-slate-300',
  emitter: 'fill-sky-400/10 stroke-sky-400',
  drain: 'fill-amber-400/10 stroke-amber-300',
} as const

/** Draw authored bounds in composition pixels. Outline styles also distinguish
 * roles without relying on colour. Used in both source and sampled previews. */
export function PhysicsFluidBounds({ fluid }: { fluid: PhysicsFluidAuthoring }) {
  return <>
    <BoundsRect kind="container" rect={fluid.boundsPx} />
    <BoundsRect kind="emitter" rect={fluid.emitterPx} />
    {fluid.drainPx && <BoundsRect kind="drain" rect={fluid.drainPx} />}
  </>
}

/** Expose one rectangle to overlays without changing authored geometry. */
function BoundsRect({ kind, rect }: { kind: BoundsKind; rect: FluidRect }) {
  return <rect x={rect.x} y={rect.y} width={rect.width} height={rect.height} data-liquid-bounds={kind}
    className={rectStyles[kind]} strokeDasharray={kind === 'drain' ? '2 4' : kind === 'emitter' ? '6 3' : undefined}
    strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
}

/** Keep composition-pixel aspect and a pane-independent margin around the tank. */
export function fluidBoundsViewBox({ x, y, width, height }: FluidRect): string {
  const margin = Math.max(width, height) * 0.035
  return `${x - margin} ${y - margin} ${width + 2 * margin} ${height + 2 * margin}`
}

/** Choose an editable first drain inside the tank, aligned to its bottom. */
export function initialFluidDrain({ x, y, width, height }: FluidRect): FluidRect {
  const drainWidth = Math.max(1, width / 3)
  const drainHeight = Math.max(1, height / 5)
  return { x: x + (width - drainWidth) / 2, y: y + height - drainHeight, width: drainWidth, height: drainHeight }
}
