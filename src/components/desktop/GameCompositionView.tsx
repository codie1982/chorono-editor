'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import { createGameVisualPlayback } from '@/lib/game/render/GameVisualPlayback'

/** Present a project composition at the Game clock, scoped to one entity's canvas. */
export function GameCompositionView({ scene, timeMs }: { scene: ChronoScene; timeMs: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const playback = useRef<ReturnType<typeof createGameVisualPlayback>>()
  const [error, setError] = useState<string>()
  useLayoutEffect(() => {
    try {
      const owned = createGameVisualPlayback(canvas.current!, scene)
      playback.current = owned
      setError(undefined)
      return () => { playback.current = undefined; owned.dispose() }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [scene])
  useLayoutEffect(() => { playback.current?.sample(timeMs) }, [scene, timeMs])
  return <>
    <canvas ref={canvas} width={scene.composition.width} height={scene.composition.height} aria-hidden="true"
      className="block size-full pointer-events-none" />
    {error && <span role="status" className="absolute inset-0 overflow-hidden bg-slate-900 p-1 text-[10px]">{error}</span>}
  </>
}
