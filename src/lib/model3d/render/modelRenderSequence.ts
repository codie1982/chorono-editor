/** A camera range in zero-based source frames at the job's output FPS. */
export interface ModelRenderShot {
  cameraId: string
  firstFrame: number
  lastFrame: number
}

export interface ModelRenderShotOutput extends ModelRenderShot {
  cameraName: string
  frameCount: number
}

/** Resolve ordered shots and give a shared boundary to the shot that starts
 * there. Moving a row changes delivery order but preserves its source range.
 * The last frame is inclusive whenever no other shot begins on that frame. */
export function planModelRenderSequence(shots: readonly ModelRenderShot[], cameras: ReadonlyMap<string, string>, lastSourceFrame: number) {
  const items = shots.map((shot, index) => {
    const cameraName = cameras.get(shot.cameraId)
    const { firstFrame, lastFrame } = shot
    const valid = Number.isInteger(firstFrame) && Number.isInteger(lastFrame)
      && firstFrame >= 0 && lastFrame >= firstFrame && lastFrame <= lastSourceFrame
    const sharedBoundary = lastFrame > firstFrame && shots.some(other => other !== shot && other.firstFrame === lastFrame)
    const frameCount = valid ? lastFrame - firstFrame + (sharedBoundary ? 0 : 1) : 0
    const error = !cameraName ? `Shot ${index + 1}: choose an enabled camera.`
      : !valid ? `Shot ${index + 1}: enter a range from 0 to ${lastSourceFrame}.` : ''
    return { ...shot, cameraName: cameraName ?? '', frameCount, error }
  })
  const frameCount = items.reduce((count, shot) => count + shot.frameCount, 0)
  const error = items.find(shot => shot.error)?.error || (!items.length ? 'Add a camera shot.'
    : frameCount > 1800 ? 'The sequence exceeds 1800 output frames.' : '')
  return { items, frameCount, error }
}

/** Find the source frame corresponding to a zero-based output index. */
export function modelRenderShotFrame(shots: readonly ModelRenderShotOutput[] | undefined, index: number) {
  const sample = modelRenderShotSample(shots, index)
  if (sample) return { cameraName: sample.cameraName, sourceFrame: sample.sourceFrame }
}

/** Resolve the camera identity and source time for one sequence index. */
export function modelRenderShotSample(shots: readonly ModelRenderShotOutput[] | undefined, index: number) {
  if (!Number.isSafeInteger(index) || index < 0) return undefined
  for (const shot of shots ?? []) {
    if (index < shot.frameCount) return { cameraId: shot.cameraId, cameraName: shot.cameraName, sourceFrame: shot.firstFrame + index }
    index -= shot.frameCount
  }
}
