import { canonicalJson, hashCanonicalRecords } from '../../../hash/CanonicalRecordHash'
import { prepareUvPack, validateUvPackCandidate, type UvPackRequest, type UvPackResult, type UvPackScore } from './planUvPack'
import { searchUvPackPass, UV_PACK_PLACEMENT_BUDGET, type UvPackPlacement } from './searchUvPack'

export const UV_PACK_SEARCH_VERSION = 1
export const MAX_PACK_CANDIDATES = 256
export const MAX_PACK_SEARCH_SECONDS = 30
export const MAX_PACK_SEED = 0xffffffff

export interface UvPackSearchSettings {
  readonly seed: number
  readonly candidates: number
  readonly seconds: number
}

interface UvPackImprovement {
  readonly candidate: number
  readonly foundAtMs: number
  readonly hash: string
  readonly score: UvPackScore
}

interface UvPackBest extends UvPackImprovement {
  readonly placements: readonly UvPackPlacement[]
  readonly result: UvPackResult
}

export interface UvPackCheckpoint {
  readonly version: number
  readonly dependency: string
  readonly seed: number
  /** Counter of fully explored candidate orders, including rejected ones. */
  readonly completed: number
  readonly attempts: number
  readonly best?: UvPackBest
  readonly improvements: readonly UvPackImprovement[]
}

export interface UvPackSearchUpdate {
  readonly checkpoint: UvPackCheckpoint
  readonly end?: 'budget' | 'deadline'
}

interface SearchObserver {
  report(update: UvPackSearchUpdate): void
  /** Monotonic epoch milliseconds, shared with the editor across workers. */
  now(): number
  /** Give the worker event loop a turn between bounded candidate orders. */
  yieldControl(): Promise<void>
}

/** Explore independent deterministic candidate orders in a private source
 * snapshot. A candidate enters a checkpoint only after exact UV validation.
 * The clock does not influence candidate order or ranking. A deadline
 * abandons the unfinished candidate and retains the last complete cursor.
 * The owner can terminate the worker at any instant and keep its last report. */
export async function runUvPackSearch(request: UvPackRequest, settings: UvPackSearchSettings, observer: SearchObserver,
  resume?: UvPackCheckpoint): Promise<UvPackSearchUpdate> {
  assertPackSearchSettings(settings)
  const deadline = observer.now() + settings.seconds * 1000
  const dependency = packDependency(request)
  const plan = prepareUvPack(request)
  let checkpoint = resume ? reopenPackCheckpoint(plan, resume, dependency, settings.seed)
    : { version: UV_PACK_SEARCH_VERSION, dependency, seed: settings.seed, completed: 0, attempts: 0, improvements: [] } as UvPackCheckpoint
  const limit = checkpoint.completed + settings.candidates
  const expired = () => observer.now() >= deadline
  let publishedAt = -Infinity
  while (checkpoint.completed < limit && !expired()) {
    const candidate = checkpoint.completed
    const { placements, attempts } = searchUvPackPass(plan.input, candidate, settings.seed, expired)
    if (expired()) break
    const trialAttempts = checkpoint.attempts + attempts
    const improvement = placements && improvePackCandidate(plan, checkpoint.best, placements, candidate, trialAttempts, observer.now)
    if (expired()) break
    checkpoint = {
      ...checkpoint,
      completed: candidate + 1,
      attempts: trialAttempts,
      best: improvement || checkpoint.best,
      improvements: improvement ? [...checkpoint.improvements.slice(-63), {
        candidate: improvement.candidate, foundAtMs: improvement.foundAtMs, hash: improvement.hash, score: improvement.score,
      }] : checkpoint.improvements,
    }
    const now = observer.now()
    // Improvements are checkpoints. Only repeated progress reports are throttled.
    if (improvement || now - publishedAt >= 100) {
      observer.report({ checkpoint })
      publishedAt = now
    }
    await observer.yieldControl()
  }
  return { checkpoint, end: checkpoint.completed < limit ? 'deadline' : 'budget' }
}

/** Validate finite work/clock bounds at the worker boundary. */
function assertPackSearchSettings({ seed, candidates, seconds }: UvPackSearchSettings): void {
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_PACK_SEED) throw new Error('Pack seed must be an unsigned 32-bit integer.')
  if (!Number.isInteger(candidates) || candidates < 1 || candidates > MAX_PACK_CANDIDATES)
    throw new Error(`Choose a candidate budget from 1 to ${MAX_PACK_CANDIDATES}.`)
  if (!Number.isFinite(seconds) || seconds < .01 || seconds > MAX_PACK_SEARCH_SECONDS)
    throw new Error(`Choose a pack time limit from 0.01 to ${MAX_PACK_SEARCH_SECONDS} seconds.`)
}

/** Own the source identity of an in-memory search. Faces carry ordered
 * corner IDs, vertices, positions and UVs. Cuts and pins add connectivity
 * and positional constraints. The hash is for change detection. */
function packDependency({ topology, faceIds, pins, packing, resolution, options }: UvPackRequest): string {
  const faces = Array.from(topology.faces.values()).sort((a, b) => a.id < b.id ? -1 : a.id === b.id ? 0 : 1)
  return hashCanonicalRecords('uv-pack-dependency-v1', [canonicalJson({
    faces, selection: [...faceIds].sort(), cuts: Array.from(topology.cuts).sort(), pins, packing, resolution, options,
  })])
}

/** Resume only the matching algorithm, source and seed. Recompute and
 * validate the saved proposal before using it as an incumbent. */
function reopenPackCheckpoint(plan: ReturnType<typeof prepareUvPack>, saved: UvPackCheckpoint, dependency: string, seed: number): UvPackCheckpoint {
  if (saved.version !== UV_PACK_SEARCH_VERSION || saved.dependency !== dependency || saved.seed !== seed
    || !Number.isSafeInteger(saved.completed) || saved.completed < 0 || saved.completed > 1_000_000
    || !Number.isSafeInteger(saved.attempts) || saved.attempts < 0 || saved.attempts > saved.completed * UV_PACK_PLACEMENT_BUDGET)
    throw new Error('This pack checkpoint belongs to a different source, settings or search version.')
  if (!saved.best) return saved
  const { best } = saved
  if (!Number.isInteger(best.candidate) || best.candidate < 0 || best.candidate >= saved.completed
    || placementHash(best.placements) !== best.hash) throw new Error('The pack checkpoint is invalid.')
  return { ...saved, best: { ...best, ...validateUvPackCandidate(plan, best.placements, best.result.attempts) } }
}

/** Accept only a verified strict score improvement, preserving candidate
 * order on ties. Failed validation never replaces the incumbent. */
function improvePackCandidate(plan: ReturnType<typeof prepareUvPack>, best: UvPackBest | undefined,
  placements: readonly UvPackPlacement[], candidate: number, attempts: number, now: () => number): UvPackBest | undefined {
  const hash = placementHash(placements)
  if (hash === best?.hash) return undefined
  try {
    const { result, score } = validateUvPackCandidate(plan, placements, attempts)
    const firstDifference = best && score.findIndex((value, index) => value !== best.score[index])
    if (!best || firstDifference !== undefined && firstDifference >= 0 && score[firstDifference] < best.score[firstDifference])
      return { candidate, foundAtMs: now(), hash, score, result, placements }
  } catch {
    // Numerical or constraint failure invalidates this candidate only.
  }
}

/** Identity of the placement map, independent of visitation and timing. */
function placementHash(placements: readonly UvPackPlacement[]): string {
  const records = [...placements].sort((a, b) => a.id < b.id ? -1 : a.id === b.id ? 0 : 1)
  return hashCanonicalRecords('uv-pack-placement-v1', [canonicalJson(records)])
}
