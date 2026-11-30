import { BoundedJobQueue } from '@/lib/resources/jobs'

/** Workspace composition root for existing BakeService instances. Services own their jobs, borrow this single bounded executor and never dispose other families' work. */
export const editorBakeExecutor = new BoundedJobQueue({ concurrency: 1, maxQueued: 16 })
