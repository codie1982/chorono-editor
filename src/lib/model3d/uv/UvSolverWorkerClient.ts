import { OneShotWorkerClient } from '../../resources/jobs'
import type { UvPackSearchUpdate } from './pack/runUvPackSearch'
import type { UvSolverRequest, UvSolverResult } from './uvSolverTask'

/** Runs each UV tool off the UI thread. The worker and its scratch memory
 * are terminated on cancellation, timeout or completion. */
export const uvSolverWorker = new OneShotWorkerClient<UvSolverRequest, UvSolverResult, UvPackSearchUpdate>({
  label: 'UV solve',
  timeoutMs: 15000,
  createWorker: () => new Worker(new URL('./uvSolver.worker.ts', import.meta.url)),
})
