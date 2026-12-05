import type { BakePreparationContext } from '../../bake/BakeContracts'
import { editorBakeExecutor } from '../../bake/editorBakeExecutor'
import { commandAuthoringHints } from '../../editor/authoring/AuthoringCommand'
import { makeApplyFractureGeometryCmd } from '../../editor/commands-fracture-geometry'
import type { OutputScope } from '../../export/resources'
import { captureDestructionPreviewRequest } from '../../fracture/destructionPreviewRequest'
import type { FractureGeometrySettings } from '../../fracture/FractureGeometryAuthoring'
import type { FractureGeometryCandidate } from '../../fracture/FractureGeometryWorkerClient'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import type { ChronoScene } from '../../types'
import { previewOutput } from '../output/PreviewOutput'
import { assertScene } from '../protocol'
import { summarizeFractureManifest } from '../../fracture/manifestInspection'

export interface FracturePlanInput {
  readonly settings: FractureGeometrySettings
  readonly previewWidth?: number
}

export type FracturePreviewPreparer = (scene: ChronoScene, settings: FractureGeometrySettings,
  context: BakePreparationContext) => Promise<FractureGeometryCandidate>

/** Prepare once through the native worker and shared bounded executor. Invoke
 * the real Apply command on a private draft for inspection and later atomic
 * publication. The worker's candidate reservation stays scoped to this call;
 * the plan store independently admits the detached draft after serialization. */
export async function prepareEditorFractureReply(scene: ChronoScene, { settings, previewWidth }: FracturePlanInput,
  scope: OutputScope, ensureCurrent: () => void, documentSignal: AbortSignal, requestSignal?: AbortSignal,
  platformPrepare?: FracturePreviewPreparer) {
  const signal = requestSignal ? AbortSignal.any([requestSignal, documentSignal]) : documentSignal
  const { prepare } = captureDestructionPreviewRequest(scene, settings)
  const candidate = await editorBakeExecutor.submit(jobSignal => {
    const context: BakePreparationContext = { signal: jobSignal, reportProgress() {} }
    return platformPrepare ? platformPrepare(scene, settings, context) : prepare(context)
  }, { signal, discard: candidate => candidate.release() })
  try {
    ensureCurrent()
    const command = makeApplyFractureGeometryCmd(candidate.preview, settings)
    const draft = command.execute(scene)
    assertScene(draft)
    const timeMs = 0, width = previewWidth ?? Math.min(640, scene.composition.width)
    const raster = width ? await previewOutput(draft, timeMs, width, evaluateSceneFrame(draft, timeMs), scope, signal) : undefined
    ensureCurrent()
    const { generation, distributionDiagnostics, maskCrackPreview } = candidate.preview
    const result = { ...summarizeFractureManifest(generation, { details: true }),
      ...(distributionDiagnostics ? { distributionDiagnostics } : {}),
      ...(maskCrackPreview ? { crackPathCount: maskCrackPreview.length } : {}),
    }
    return { scene: draft, result, commandCount: 1, authoringHints: commandAuthoringHints(command), timeMs, ...raster }
  } finally { candidate.release() }
}
