'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import { createGameVisualPlayback, type GameVisualSample } from '@/lib/game/render/GameVisualPlayback'
import { findGameLayerArtwork } from '@/lib/game/render/gameLayerVisual'

/** Present a project composition at the Game clock, scoped to one entity's canvas. */
export function GameCompositionView({ scene, timeMs, sample, sourceLayerId }: {
  scene: ChronoScene; timeMs: number; sample?: GameVisualSample; sourceLayerId?: string
}) {
  const artwork = sourceLayerId ? findGameLayerArtwork(scene, sourceLayerId) : undefined
  const visual = sourceLayerId ? artwork?.scene : scene
  const canvas = useRef<HTMLCanvasElement>(null)
  const playback = useRef<ReturnType<typeof createGameVisualPlayback>>()
  const [error, setError] = useState<string>()
  useLayoutEffect(() => {
    if (!visual) return
    try {
      const owned = createGameVisualPlayback(canvas.current!, visual)
      playback.current = owned
      setError(undefined)
      return () => { playback.current = undefined; owned.dispose() }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [visual])
  const timelineTime = sample ? undefined : timeMs
  useLayoutEffect(() => {
    if (sample) playback.current?.renderSample(sample)
    else if (timelineTime !== undefined) playback.current?.sample(timelineTime)
  }, [visual, sample, timelineTime])
  if (!visual) return <span role="status" className="text-[10px]">Linked 2D Motion layer unavailable.</span>
  const drawing = <canvas ref={canvas} width={scene.composition.width} height={scene.composition.height} aria-hidden="true"
      className="block size-full pointer-events-none" data-game-source-layer={sourceLayerId}
      style={artwork && { position: 'absolute', width: scene.composition.width, height: scene.composition.height,
        left: artwork.width / 2 - artwork.centerX, top: artwork.height / 2 - artwork.centerY }} />
  return <>
    {artwork ? <div className="relative size-full pointer-events-none">{drawing}</div> : drawing}
    {error && <span role="status" className="absolute inset-0 overflow-hidden bg-slate-900 p-1 text-[10px]">{error}</span>}
  </>
}
