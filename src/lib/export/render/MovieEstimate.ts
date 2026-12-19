/** Seconds, bytes and timings from disposable runs on the actual output path.
 * The three samples are observations, not a probability distribution. */
export interface MovieSample {
  frames: number
  elapsedMs: number
  composeMs: number
  encodeMs: number
  verifyMs: number
  movieBytes: number
  stagedBytes: number
  audioBytes: number
  peakBytes?: number
}

/** Select first, central and final windows in source frame order.
 * Use a single window for very short clips. */
export function sampleWindows(total: number, fps: number) {
  const length = Math.max(1, Math.ceil(fps / 3))
  if (total <= length * 3) return [{ index: 0, count: total }]
  return [0, Math.floor((total - length) / 2), total - length].map(index => ({index, count:length}))
}

/** Linear extrapolation includes setup and flush in every sample, so short
 * GOPs and warmup tend to overestimate. Keep native process RSS separate. */
export function estimateMovie(samples: MovieSample[], frames: number) {
  if (!samples.length || samples.some(s => s.frames < 1)) throw new RangeError('Missing movie samples.')
  const scale = frames / samples.reduce((sum, s) => sum + s.frames, 0)
  const seconds = samples.map(s => s.elapsedMs * frames / s.frames / 1000)
  const movieBytes = Math.ceil(scale * samples.reduce((sum,s) => sum+s.movieBytes,0))
  const staging = Math.ceil(scale * samples.reduce((sum,s) => sum+s.stagedBytes+s.audioBytes,0))
  return { minSeconds: Math.min(...seconds), maxSeconds: Math.max(...seconds), movieBytes,
    staging, writeBytes: staging + movieBytes, peakBytes: Math.max(...samples.map(s=>s.peakBytes??0)),
    composeMs: scale*samples.reduce((sum,s)=>sum+s.composeMs,0),
    encodeMs: scale*samples.reduce((sum,s)=>sum+s.encodeMs,0),
    verifyMs: scale*samples.reduce((sum,s)=>sum+s.verifyMs,0) }
}
