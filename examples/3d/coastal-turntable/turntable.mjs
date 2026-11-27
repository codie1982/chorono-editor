export const STEP_DEGREES = 45
const DURATION_MS = 440

/** Return a whole, clockwise dial angle in [0, 359]. Internal animation keeps
 * signed, unwrapped degrees so crossing 0° preserves the commanded direction. */
export function dialDegrees(angle) {
  return ((Math.round(angle) % 360) + 360) % 360
}

/** Manage one on-demand animation for a turntable. Every ±1 input adds one
 * step to the current target, including when a previous step is in flight.
 * Render receives the smoothly interpolated degrees and settled fires once
 * for the latest target. Call dispose to cancel any pending browser frame. */
export function createTurntable({ render, settled, reducedMotion }) {
  let angle = 0
  let target = 0
  let frame = null

  /** Stop any tween and immediately render and announce its exact target. */
  function finish() {
    if (frame !== null) cancelAnimationFrame(frame)
    frame = null
    target %= 360
    angle = target
    render(angle)
    settled(dialDegrees(angle))
  }

  /** Retarget from the displayed pose, with time measured in browser ms. */
  function turn(direction) {
    target += direction * STEP_DEGREES
    if (reducedMotion.matches || angle === target) {
      finish()
      return
    }
    if (frame !== null) cancelAnimationFrame(frame)
    const from = angle
    const start = performance.now()

    /** Ease toward the target, emitting at most one update per browser frame. */
    function tick(now) {
      frame = null
      const progress = Math.min(1, Math.max(0, (now - start) / DURATION_MS))
      if (progress === 1) {
        finish()
        return
      }
      const eased = 1 - (1 - progress) ** 3
      angle = from + (target - from) * eased
      render(angle)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
  }

  /** Finish motion already in progress when the OS preference changes. */
  function onMotionPreference() {
    if (frame !== null && reducedMotion.matches) finish()
  }
  reducedMotion.addEventListener('change', onMotionPreference)

  /** Release frame and media-query subscriptions without moving the model. */
  function dispose() {
    if (frame !== null) cancelAnimationFrame(frame)
    frame = null
    reducedMotion.removeEventListener('change', onMotionPreference)
  }

  return { turn, dispose }
}
