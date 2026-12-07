import { OneShotWorkerClient } from '../../../resources/jobs'
import type { Model3DData } from '../../types'
import { rememberTransientViewportStage } from '../poly/evaluatePolyObject'
import type { PrimitiveObject } from '../poly/primitiveSource'
import type { PolyStage } from '../stack/polyStackSource'
import { stageNativeSkinTestPose, type NativeSkinTestPose } from './nativeSkinTestPose'

const worker = new OneShotWorkerClient<PrimitiveObject, PolyStage>({
  label: 'Skin bend test', timeoutMs: 5000,
  createWorker: () => new Worker(new URL('./nativeSkinTest.worker.ts', import.meta.url)),
})

/** Evaluate one transient pose off-thread, keeping topology and attribute
 * ownership in the normal stack evaluator. Cancellation terminates the job
 * and discards its view-only result. Only the active object is cloned. */
export async function evaluateNativeSkinTestFrame(frame: Model3DData, objectId: string, test: NativeSkinTestPose,
  signal: AbortSignal): Promise<Model3DData> {
  const staged = stageNativeSkinTestPose(frame, objectId, test)
  if (staged === frame) return frame
  const object = staged.modeling?.objects.find(item => item.id === objectId)
  if (!object) return frame
  const stage = await worker.execute(object, signal)
  if (signal.aborted) throw new DOMException('Skin bend test cancelled.', 'AbortError')
  rememberTransientViewportStage(object, stage)
  return staged
}
