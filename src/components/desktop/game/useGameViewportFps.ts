import { useCallback, useEffect, useRef, useState } from 'react'

/** Measure visible viewport commits over half-second intervals. Restart the
 * sample when the presentation source changes, the page goes out of view, or
 * the stage loses its drawable size. `undefined` means no active clock. */
export function useGameViewportFps(clock?: 'editing' | 'playing') {
  const sample = useRef<{ start: number; frames: number }>()
  const [fps, setFps] = useState<number>()
  /** Clear both the incomplete interval and the last complete result. */
  const reset = useCallback(() => {
    sample.current = undefined
    setFps(undefined)
  }, [])

  useEffect(() => {
    reset()
    if (!clock) return
    document.addEventListener('visibilitychange', reset)
    return () => document.removeEventListener('visibilitychange', reset)
  }, [clock, reset])

  /** Record a viewport commit, or reset when the renderer reports no surface. */
  const onPresented = useCallback((atMs: number | null) => {
    if (atMs === null) { reset(); return }
    const current = sample.current
    if (!current) { sample.current = { start: atMs, frames: 0 }; return }
    current.frames++
    const elapsed = atMs - current.start
    if (elapsed < 500) return
    setFps(Math.round(current.frames * 1000 / elapsed))
    sample.current = { start: atMs, frames: 0 }
  }, [reset])

  return { fps: clock ? fps : undefined, onPresented: clock ? onPresented : undefined }
}
