import type { WorkerReply } from '../resources/jobs'
import { prepareFractureGeometry, type FractureGeometryPreview } from './FractureGeometryAuthoring'
import type { FractureGeometryWorkerRequest } from './FractureGeometryWorkerClient'

/** One detached geometry request. Cancelling the owning job terminates the worker. */
self.onmessage = ({ data }: MessageEvent<FractureGeometryWorkerRequest>) => {
  let reply: WorkerReply<FractureGeometryPreview>
  try { reply = { kind: 'result', result: prepareFractureGeometry(data.source, data.settings, data.maskRaster) } }
  catch (error) { reply = { kind: 'error', message: error instanceof Error ? error.message : String(error) } }
  self.postMessage(reply)
}
