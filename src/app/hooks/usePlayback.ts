'use client'
import { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react'
import { PlaybackClock, playbackWindow, type PlaybackRange } from '@/lib/timeline/playbackClock'

interface UsePlaybackReturn {
  currentTimeMs: number
  /** Last sampled frame, available synchronously before a save or scene switch. */
  getCurrentTimeMs: () => number
  isPlaying: boolean
  playbackSpeed: number
  handlePlayToggle: () => boolean
  /** Idempotently pause the live clock, preserving its current playhead. */
  handlePause: () => void
  handleSeek: (ms: number) => void
  setPlaybackSpeed: (speed: number) => void
}

interface UsePlaybackOptions {
  /** Total span the playhead should cover before stopping (or wrapping). */
  maxDuration: number
  /**
   * When true, the playhead wraps back to 0 after maxDuration (timelines with
   * `loop` or `pingPong` keep cycling forever). When false the playhead
   * auto-pauses at maxDuration — matches users' expectation for one-shot
   * compositions and bounded loopCount runs.
   */
  wrapAtEnd: boolean
  /**
   * Optional work area. When both bounds are set, playback is confined to
   * [workAreaInMs, workAreaOutMs]: it starts from the IN point and either loops
   * back to it (wrapAtEnd) or pauses at the OUT point.
   */
  workAreaInMs?: number
  workAreaOutMs?: number
  /** Explicit local span and cycle policy. Overrides, but does not edit, Work Area. */
  range?: PlaybackRange | null
  /** A hidden/unsupported workspace pauses its clock and refuses Play until
   * available. Re-enabling never resumes automatically or resets the playhead. */
  enabled?: boolean
  /** Restore this document's paused playhead once after its window is configured.
   * Later saves may update the metadata for the same document without seeking. */
  restore?: { document: AbortSignal; timeMs: number }
}

/**
 * rAF adapter over the monotonic PlaybackClock. The live clock owns time and
 * transport state; published React values may lag the most recent sample.
 * Unmount cancels its frame request. Explicit pause never restarts an ended
 * clock, making it appropriate for transitions into editing tools.
 */
export function usePlayback(opts: UsePlaybackOptions): UsePlaybackReturn {
  const window = playbackWindow(opts)
  const clock = useRef<PlaybackClock | null>(null)
  if (!clock.current) clock.current = new PlaybackClock(window)
  const [currentTimeMs, setTimeMs] = useState(clock.current.timeMs)
  const [isPlaying, setPlaying]      = useState(false)
  const [playbackSpeed, setSpeed]    = useState(1)
  const rafRef = useRef<number | null>(null)
  const restoredDocument = useRef<AbortSignal>()
  const document = opts.restore?.document
  const getCurrentTimeMs = useCallback(() => clock.current!.timeMs, [])
  const enabled = useRef(opts.enabled !== false); enabled.current = opts.enabled !== false
  const publish = useCallback(() => {
    setTimeMs(clock.current!.timeMs)
    setPlaying(clock.current!.playing)
    setSpeed(clock.current!.speed)
  }, [])

  useLayoutEffect(() => {
    const live = clock.current!, now = performance.now()
    const replacing = document && restoredDocument.current !== document
    if (replacing) live.pause(now)
    live.configure(window, now)
    if (replacing) {
      live.seek(opts.restore!.timeMs, now)
      restoredDocument.current = document
    }
    publish()
    // Only a new document applies the stored position. Scalar bounds describe
    // the playback window independently of renders and bookmark updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [document, window.durationMs, window.startMs, window.endMs, window.wrapAtEnd, window.rangeCycle?.durationMs,
    window.rangeCycle?.loop, window.rangeCycle?.pingPong, window.rangeCycle?.loopCount, publish])

  const tick = useCallback((now: number) => {
    rafRef.current = null
    clock.current!.sample(now)
    publish()
    if (clock.current!.playing) rafRef.current = requestAnimationFrame(tick)
  }, [publish])

  useEffect(() => {
    if (isPlaying) rafRef.current = requestAnimationFrame(tick)
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [isPlaying, tick])

  /** Toggle the live clock and report whether this call started playback. */
  const handlePlayToggle = useCallback(() => {
    if (!enabled.current) return false
    const current = clock.current!
    if (current.playing) current.pause(performance.now())
    else current.play(performance.now())
    publish()
    return current.playing
  }, [publish])

  const handleSeek = useCallback((ms: number) => {
    clock.current!.seek(ms, performance.now())
    publish()
  }, [publish])

  /** Sample and pause using the live clock rather than a possibly stale React
   * isPlaying snapshot. Repeated calls preserve paused time and never toggle. */
  const handlePause = useCallback(() => {
    clock.current!.pause(performance.now())
    publish()
  }, [publish])
  useEffect(() => { if (opts.enabled === false) handlePause() }, [opts.enabled, handlePause])

  const setPlaybackSpeed = useCallback((speed: number) => {
    clock.current!.setSpeed(speed, performance.now())
    publish()
  }, [publish])

  return { currentTimeMs, getCurrentTimeMs, isPlaying, playbackSpeed, handlePlayToggle, handlePause, handleSeek, setPlaybackSpeed }
}
