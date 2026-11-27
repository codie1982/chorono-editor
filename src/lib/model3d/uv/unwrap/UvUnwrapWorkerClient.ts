import { OneShotWorkerClient } from '../../../resources/jobs'
import type { UvUnwrapRequest, UvUnwrapResult } from './unwrapModelUv'

/** Runs each solve off the UI thread. The worker and its scratch memory are
 * terminated on cancellation, timeout or completion. No retained UV state. */
export const uvUnwrapWorker = new OneShotWorkerClient<UvUnwrapRequest, UvUnwrapResult>({
  label: 'UV unwrap',
  timeoutMs: 15000,
  createWorker: () => new Worker(new URL('./uvUnwrap.worker.ts', import.meta.url)),
})
