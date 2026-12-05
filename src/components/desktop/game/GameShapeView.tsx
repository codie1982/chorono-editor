'use client'

import { useLayoutEffect, useRef } from 'react'
import { drawGameShape2D } from '@/lib/game/render/gameShape2D'
import type { GameShape2D } from '@/lib/game/types'

/** Rasterize the same centered path as the player. CSS applies the authored
 * pose. Cap each backing dimension to keep large authored shapes bounded. */
export function GameShapeView({ shape }: { shape: GameShape2D }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { width, height, kind, color } = shape
  const backingWidth = Math.max(1, Math.min(256, Math.ceil(width)))
  const backingHeight = Math.max(1, Math.min(256, Math.ceil(height)))
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, backingWidth, backingHeight)
    ctx.setTransform(backingWidth / width, 0, 0, backingHeight / height, backingWidth / 2, backingHeight / 2)
    drawGameShape2D(ctx, { width, height, kind, color })
  }, [width, height, kind, color, backingWidth, backingHeight])
  return <canvas ref={ref} aria-hidden="true" data-game-shape={kind} width={backingWidth} height={backingHeight}
    style={{ display: 'block', width: '100%', height: '100%' }} />
}
