const OBJECT_STEP_MS = 1000 / 60
const SAME_SAMPLE_MS = 1e-10

export interface DynamicParticleCadence {
  readonly origin: number
  readonly stepHz: number
  readonly first: number
  readonly last: number
}

interface ParticleCursor {
  readonly cadence: DynamicParticleCadence
  readonly targetIndex: number
  tick: number
  timeMs: number
}

/** Merge the 60 Hz object samples with exact recorded particle ticks, in
 * composition ms. Coincident ticks share one sample. The object cadence still
 * samples all targets. Intermediate ticks sample only the due particle targets.
 * One cursor per recording bounds memory even on long mixed-rate inputs. */
export function* dynamicContactSchedule(startMs: number, endMs: number, particleCadences: readonly (DynamicParticleCadence | undefined)[]) {
  const steps = Math.ceil((endMs - startMs) / OBJECT_STEP_MS)
  const cursors: ParticleCursor[] = []
  const updateTime = (cursor: ParticleCursor) => {
    const { origin, stepHz, last } = cursor.cadence
    const exactTime = origin + cursor.tick / stepHz * 1000
    cursor.timeMs = cursor.tick > last || exactTime > endMs + SAME_SAMPLE_MS ? Infinity
      : Math.max(startMs, Math.min(exactTime, endMs))
  }
  particleCadences.forEach((cadence, targetIndex) => {
    if (!cadence) return
    const firstTime = cadence.origin + cadence.first / cadence.stepHz * 1000
    const tick = cadence.first + Number(firstTime < startMs - SAME_SAMPLE_MS)
    const cursor = { cadence, targetIndex, tick, timeMs: Infinity }
    updateTime(cursor)
    cursors.push(cursor)
  })
  let index = 0
  while (true) {
    const base = index <= steps ? Math.min(endMs, startMs + index * OBJECT_STEP_MS) : Infinity
    let timeMs = base
    for (const cursor of cursors) timeMs = Math.min(timeMs, cursor.timeMs)
    if (!Number.isFinite(timeMs)) return
    const targets: number[] = []
    const regular = base <= timeMs + SAME_SAMPLE_MS
    if (regular) {
      timeMs = base
      index = base === endMs ? steps + 1 : index + 1
    }
    for (const cursor of cursors) {
      if (cursor.timeMs > timeMs + SAME_SAMPLE_MS) continue
      targets.push(cursor.targetIndex)
      cursor.tick++
      updateTime(cursor)
    }
    yield { timeMs, regular, targets }
  }
}
