import { modelCapacity } from '../resources/modelLimits'
import { PARTICLE_TOOLS } from './particles/tools'
import { executeParticleTool } from './particles/executeParticleTool'
import { RIG_WRITE_NAMES, RIG_DIAGNOSTICS } from './rig2d/tools'
import { buildRigCommand, readRigDiagnostics, type DisplayedRig } from './rig2d/editorRig'
import { prepareEditorSplineReply } from './spline/prepareEditorSplineReply'
import type { SplineExecutors } from './spline/prepareSplineWorkload'
import { INSPECT_FRACTURE, PREPARE_APPLIED_FRACTURE_BAKE, PREPARE_FRACTURE } from './fracture/tools'
import { inspectFractureManifest } from '../fracture/manifestInspection'
import { prepareEditorFractureReply, type FracturePlanInput, type FracturePreviewPreparer } from './fracture/prepareEditorFractureReply'
import type { AppliedFractureBakeInput } from '../physics/AppliedFractureBakeCompiler'
import { AuthoringHintCollector } from '../editor/authoring/AuthoringHints'
import { commandAuthoringHints } from '../editor/authoring/AuthoringCommand'
import type { AuthoringHints } from '../types/authoring'
import type { Depth25DView } from '../depth25d'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { AssetElementMap } from '../renderer'
import type { ChronoScene } from '../types'
import { actionRegistry } from '../ai/ActionRegistry'
import { bootstrapMCPActions } from './actions'
import { shaderReport } from '../model3d/material/toonSurface'
import { materialMethods } from './model3d/materialTools'
import { runMaterialOperation } from './model3d/materialAuthoring'
import { textureOperation } from './texture/operation'
import { textureMethods } from './texture/tools'
import { imageOperation } from './image/drafts'
import { validateToolCall } from './catalog'
import { assertCloneBudget, assertScene, LIMITS, summarize, type BridgeJob, type JsonObject, type Snapshot } from './protocol'
import { ChronoPlayer } from '../player/ChronoPlayer'
import type { OverrideMap } from '../evaluator'
import type { ParamValueMap } from '../runtime/paramResolver'
import {svgInScope} from '../export/vector/SVGOutput'
import { renderSequenceOutput } from '../export/sequence/SequenceExportEngine'
import { renderRasterFrame } from '../export/raster/renderRasterFrame'
import { deliverVideo,inspectDelivery,planDelivery,maxDelivery } from './videoDelivery'
import { exportDesktopRender } from './model3d/renderDelivery'
import {selectRenderTimelines as filteredScene} from '../export/render/RenderTimelineSelection'
import { probeChoronoRender, transferToChoronoRender } from '../export/choronoRender/ChoronoRenderBridge'
import { defaultRuntimeExporter } from '../export'
import { initImportPipeline, importManager } from '../import/initImportPipeline'
import { ImportTransactionBuilder } from '../import/ImportTransactionBuilder'
import { makeImportProjectModelCmd } from '../editor/commands-project-model'
import { emptyModelSceneDocument } from '../model3d/source/emptyModelScene'
import { withModelContent } from '../model3d/content/modelContent'
import { modelAssetService } from '../model3d/resources/ModelAssetService'
import { renderAudioMixInScope, normalizedClipGain } from '../audio/audioRender'
import { makePatchAudioClipCmd } from '../editor/commands-audio'
import { assetSourcePool } from '../asset/sources'
import { releaseImportSources } from '../import/resources/importSources'
import {acquirePortableScene,portableSceneInScope} from '../export/portable'
import {editorOutputResources,outputBase64,outputBlobBase64,outputUtf8,outputJson,type OutputScope} from '../export/resources'
import { exportComposition } from './output/exportComposition'
import {previewOutput} from './output/PreviewOutput'
import {runtimePackageInScope} from '../export/runtime/RuntimeOutput'
import { editModelIk, inspectModelIk, withModelInventory } from './model3d/modelRigAuthoring'
import { inspectModelFace } from '../model3d/face/inspectModelFace'
import { INSPECT_MODEL_FACE, INSPECT_MODEL_IK, SET_MODEL_IK } from './model3d/modelRigTools'
import { applyRenderOutput, readOutputEdits } from './model3d/renderOutput'
import { coverageThumbnail } from '../model3d/render/coveragePreview'
import { isDataPass, estimatedFrameBytes, supportedPasses, deliveredPasses } from '../model3d/render/renderPasses'
import { withRenderOptions } from './model3d/renderOptions'
import { preparationStatus } from './model3d/renderUpload'
import { renderOptions } from './model3d/renderSchema'
import { desktopStill, submitDesktopRender, lookupDesktopRender, desktopRenderStatus, type DesktopRenderHost } from './model3d/desktopRender'
import {prepareModelRenderGlb} from './model3d/prepareModelRenderGlb'
import {transportSupportError} from '../model3d/renderSettings/transport'
import {assertModelRenderSettings,defaultModelRenderSettings} from '../model3d/renderSettings/modelRenderSettings'
import {implementationToolName} from './tools/ToolCatalogPolicy'
import { startMCPDynamicMeshBake, controlMCPDynamicMeshBake, isMCPDynamicMeshBake } from './bake/MCPDynamicMeshBake'
import {editorDocumentEpoch, assertEditorSourceAuthorization} from './source/EditorSourceIdentity'
import type { SourceDocument } from './source/SourceDocument'
import {isSourceMutation} from './source/ToolSourcePolicy'
import {SourceAccessError} from './source/SourceAccessError'
import {summarizeSourceChanges} from './source/SourceChangeSummary'
import {nativeToolArguments} from './source/NativeArguments'
import type { AgentHandoffContext } from '../agentHandoff/prompt'
import type { LayerSelection } from '../selection/layerSelection'
import { captureSceneSelection } from './selection/SceneSelection'
import { SELECT_LAYERS, selectSceneLayers } from './selection/selectLayers'
import { commandMilestone, type AnalyticsCommand, type AnalyticsMilestone } from '../editor/analytics/events'
import {
  prepareMCPRigidBake,
  prepareMCPVoronoiBake,
  type MCPRigidBakeInput,
  type MCPVoronoiBakeInput,
} from './bake/MCPRigidBake'
import { mcpPhysicsBakeJobs } from './bake/MCPPhysicsBakeJobManager'
import { controlMCPSimulationFamilyBake, isMCPSimulationFamilyBake, startMCPSimulationFamilyBake, type SimulationFamilyBakeHost } from './bake/MCPSimulationFamilyBake'
import { makeClearRigidBakeCmd } from '../editor/commands-rigid-bake-lifecycle'
import { RigidBakeOwnershipInspector } from '../physics/RigidBakeOwnership'
import { FractureRenderColliderAnalyzer } from '../fracture/FractureRenderColliderAnalyzer'

import { documentExpressionReview } from '../editor/inputExpressions/ExpressionBakeReview'
import { querySceneExplorer } from '../script/api/ExplorerAPI'
import { readDependencies } from './project/dependencies'
import { makeAssetCollectionCmd } from '../editor/commands-asset-collections'
import { makeRemoveUnusedAssetsCmd } from '../editor/commands-project-assets'
import { projectModelCommand } from './project/models'
import { projectModelUsage } from '../editor/session/ProjectModelUsage'
import { inspectProjectAsset, replacementFile } from './project/assets'
import { publishAssetReimport } from '../editor/publishAssetReimport'
import type { Project2DEdit } from '../editor/session/Project2DWorkspace'
import type { AuthoringStamp } from '../types/authoring'
import { projectDocuments, requireDocument, type ProjectRef } from './project/documents'

export interface MCPHost {
  render?: DesktopRenderHost
  /** Folder workspace operations are available only in Desktop. */
  project?: {
    assertReady?(): void
    select(ref: ProjectRef): void
    edit2D?(edit: Project2DEdit, stamp: AuthoringStamp): { id: string; restoreUntilMs?: number }
  }
  /** Live Desktop history owner. Read at snapshot and before each commit. */
  getSourceDocument?: () => SourceDocument
  /** Optional platform adapters; production uses the native bounded workers. */
  splineExecutors?: SplineExecutors
  fracturePreparer?: FracturePreviewPreparer
  simulationFamilyBake?: SimulationFamilyBakeHost
  editor: EditorStateReturn
  assets: AssetElementMap
  selectedTimelineId: string
  currentTimeMs: number
  isPlaying: boolean
  getLiveFrame: () => { overrides: OverrideMap; paramValues: ParamValueMap }
  /** Displayed FK and solved pose with the same key authoring clock as Link & IK. */
  getDisplayedRig?: () => DisplayedRig
  getRuntimeState: () => JsonObject
  setRuntimeTest: (active: boolean) => void
  selectTimeline: (id: string) => void
  isolateTimelines: (ids: string[] | null) => void
  seek: (time: number) => void
  playToggle: () => void
  setSpeed: (speed: number) => void
  setParameter: (id: string, value: any) => void
  dispatchEvent: (event: string, machineId?: string) => void
  getAudioState?: () => unknown
  getAgentHandoff?: (id: string) => AgentHandoffContext | undefined
  /** Borrow the current UI selection synchronously. Omit for embedded hosts
   * without selection support; their snapshot reports selected:null. */
  getLayerSelection?: () => LayerSelection
  /** Replace current 2D UI focus synchronously. The host may reject an inactive
   * or isolated viewport. Source, authoring ledger and revision stay untouched. */
  setLayerSelection?: (selection: LayerSelection) => void
  /** Optional usage observer, called only after a changed scene is committed.
   * The bridge supplies bounded metadata; names and tool arguments stay local. */
  onCommandCommitted?: (command: AnalyticsCommand, workspace: '2d' | '3d') => void
  /** Observe dedicated feature events from committed native batches and scene creation. */
  onMilestone?: (milestone: AnalyticsMilestone, workspace: '2d' | '3d') => void
  /** Observe successful native imports without receiving names, IDs or bytes. */
  onAssetImported?: (format: string, workspace: '2d' | '3d') => void
}

/** Legacy raw portable-scene handoff; construction is bounded, returned source
 * data is caller-owned outside managed lifetime. Live MCP uses the in-scope
 * converter and retains its output through actual serialized reply settlement. */
export async function portableScene(scene: ChronoScene, fetcher: typeof fetch = fetch): Promise<ChronoScene> {
  const lease=await acquirePortableScene(scene,{fetch:fetcher})
  try{assertScene(lease.value);return lease.value}finally{lease.release()}
}

/** Legacy direct job adapter for embedded callers/tests. Consumers retaining raw
 * output own it after return; browser bridge uses withEditorReply instead. */
export async function executeEditorJob(job:BridgeJob,host:MCPHost,signal?:AbortSignal):Promise<any>{
  const lease=await editorOutputResources.run((scope,native)=>executeEditorJobInScope(job,host,scope,native),{signal})
  try{return lease.value}finally{lease.release()}
}

/** Native command/output dispatch inside an already admitted job. Output steps
 * share its scope; never recursively submit to the same bounded output queue.
 * Face reads borrow the addressed inventory and discard results if the owner
 * document or revision changes during decode. No history entry is created. */
export async function executeEditorJobInScope(job: BridgeJob, host: MCPHost, scope:OutputScope,signal?: AbortSignal): Promise<any> {
  await bootstrapMCPActions()
  const { method: requestedMethod, args } = job
  const method = implementationToolName(requestedMethod)
  const { editor } = host
  const before = editor.getScene()
  const revision = editor.getRevision(), documentEpoch = editorDocumentEpoch(editor)
  const transactionActive = editor.isTransactionActive()
  const readsSnapshot = method === 'snapshot' || method === 'get_handoff_context' || method === 'portable_snapshot'
  const selected = readsSnapshot ? captureSceneSelection(before, host.getLayerSelection?.()) : null
  const ensureWritable = () => {
    if (signal?.aborted) throw new Error('MCP connection closed; operation cancelled')
    assertEditorSourceAuthorization(job.sourceAuthorization, { documentEpoch: editorDocumentEpoch(editor),
      sourceDocument: host.getSourceDocument?.(), revision: editor.getRevision(), transactionActive: editor.isTransactionActive() })
    if (args.expectedRevision !== job.sourceAuthorization!.expectedRevision) throw new SourceAccessError('SOURCE_REVISION_CONFLICT')
  }
  const boundParticleRequest = !!job.sourceAuthorization && (method === 'inspect_particle_simulation' || method === 'measure_particle_geometry' || method === 'control_particle_capture')
  if (isSourceMutation(method) || boundParticleRequest) ensureWritable()
  return assetSourcePool.withAssets(before.assets, async () => {
    const snapshot = (): Snapshot => ({ modelCapacity, scene: before, revision, documentEpoch, transactionActive,
      ...(host.getSourceDocument && { sourceDocument: host.getSourceDocument() }),
      selectedTimelineId: host.selectedTimelineId, currentTimeMs: host.currentTimeMs, selected })
    const commit = (next: ChronoScene, label: string, hints: AuthoringHints = {}, viewportProjection?: Depth25DView,
      analyticsCommand: AnalyticsCommand = 'apply_edit', workspace = method.includes('model3d') ? '3d' as const : '2d' as const) => {
      ensureWritable()
      if (editor.getRevision() !== revision) throw new Error('Scene changed while preparing the operation; read and retry')
      assertScene(next)
      editor.dispatchCommand({ label, viewportProjection, execute: () => next, undo: () => before, authoring: { ...hints,
        mode: job.sourceAuthorization?.sourceMode ?? hints.mode, stamp: job.sourceAuthorization?.authoring } })
      if (next !== before) host.onCommandCommitted?.(analyticsCommand, workspace)
      if (!next.timelines.some(t => t.id === host.selectedTimelineId)) host.selectTimeline(next.timelines[0]?.id ?? '')
      return { revision: editor.getRevision(), ...summarize(next), changeSummary: summarizeSourceChanges(before, next),
        addedLayerIds: next.layers.filter(l => !before.layers.some(prev => prev.id === l.id)).map(l => l.id),
        addedProjectModelSceneIds: (next.projectModelScenes ?? []).filter(item =>
          !before.projectModelScenes?.some(previous => previous.id === item.id)).map(item => item.id) }
    }
    if (method===textureMethods.read||method===textureMethods.edit) {
      const lifetime=editor.getDocumentSignal()
      return textureOperation({scene:before,revision,lifetime,signal:signal?AbortSignal.any([signal,lifetime]):lifetime,
        writable:ensureWritable,commit:(next,label)=>commit(next,label,{},undefined,'edit_texture','3d')},args,method)
    }
    if (method==='image_document_operation') return imageOperation(before,revision,editor.getDocumentSignal(),
      args,ensureWritable,command=>commit(command.execute(before),command.label,commandAuthoringHints(command),undefined,'edit_texture'),
      bytes=>outputBase64(scope,bytes,4*1024**2,signal).value,signal)
    if (PARTICLE_TOOLS.some(tool => tool.name === method)) {
      const result = await executeParticleTool(method, args, host, scope,
        command => commit(command.execute(editor.getScene()), command.label, commandAuthoringHints(command)),
        signal, boundParticleRequest ? ensureWritable : undefined)
      if (boundParticleRequest) ensureWritable()
      return result
    }
    if (method === 'snapshot') return snapshot()
    if (method === 'preview_expression_bake' || method === 'apply_expression_bake') {
      if (transactionActive) throw new SourceAccessError('SOURCE_EDITOR_BUSY')
      const review = documentExpressionReview(editor.getDocumentSignal())
      const parameters = host.getLiveFrame().paramValues
      if (method === 'preview_expression_bake')
        return { revision, documentEpoch, ...review.preview(before, {
          layerId: args.layerId, path: args.path, startMs: args.startMs, endMs: args.endMs,
          fps: args.fps, tolerance: args.tolerance,
        }, parameters, revision) }
      const command = review.consume(before, args.previewId, parameters, revision)
      return commit(command.execute(before), command.label, commandAuthoringHints(command))
    }
    if (method === 'query_scene_explorer') {
      const timelineId = before.timelines.find(t => t.id === host.selectedTimelineId)?.id ?? before.timelines[0]?.id
      return { revision, documentEpoch, ...querySceneExplorer(before, { ...args, limit: args.limit ?? 100 }, timelineId) }
    }
    if (method === 'get_project_dependencies') {
      return { revision, documentEpoch, ...readDependencies(editor.getCommittedHistory(), args) }
    }
    if (method === 'edit_project_assets') {
      host.project?.assertReady?.()
      if (args.edit.operation !== 'remove') {
        const command = makeAssetCollectionCmd(before, args.edit)
        const next = command.execute(before)
        const result = next === before ? { revision, unchanged: true } : commit(next, command.label, commandAuthoringHints(command))
        return { ...result, collectionId: command.collectionId }
      }
      const command = makeRemoveUnusedAssetsCmd(editor.getCommittedHistory(), args.edit.assetIds)
      return commit(command.execute(before), command.label, commandAuthoringHints(command))
    }
    if (method === 'get_project_asset_usage') {
      return { revision, documentEpoch, ...inspectProjectAsset(editor.getCommittedHistory(), args.assetId) }
    }
    if (method === 'reimport_asset') {
      host.project?.assertReady?.()
      const { assetId, sourceRevision, name, mimeType, data } = args
      const file = replacementFile(editor.getCommittedHistory(), { assetId, sourceRevision, name, mimeType, data })
      const target = before.assets.find(asset => asset.id === assetId)
      if (!target) throw new Error('The selected asset changed before import.')
      initImportPipeline()
      const documentSignal = editor.getDocumentSignal()
      const loadSignal = signal ? AbortSignal.any([signal, documentSignal]) : documentSignal
      return await publishAssetReimport(before, target,
        () => importManager.importFile(file, {}, undefined, { signal: loadSignal }), loadSignal, command => {
          ensureWritable()
          const result = commit(command.execute(before), command.label, commandAuthoringHints(command))
          return { ...result, ...inspectProjectAsset(editor.getCommittedHistory(), assetId) }
        }, host.assets.media)
    }
    if (method === 'list_project_documents') {
      const history = editor.getCommittedHistory()
      return { documentEpoch, ...projectDocuments(history, host.getSourceDocument?.().draft ?? null, revision),
        ...(args.modelId ? { modelUsage: projectModelUsage(history, args.modelId) } : {}) }
    }
    if (method === 'edit_project_3d_scene') {
      host.project?.assertReady?.()
      const command = projectModelCommand(editor.getCommittedHistory(), args.edit)
      const next = command.execute(before)
      if (next === before) return { revision, unchanged: true }
      return commit(next, command.label, commandAuthoringHints(command), undefined, 'apply_edit', '3d')
    }
    if (method === 'edit_project_2d_scene') {
      if (!host.project?.edit2D) throw new Error('Open this project in Desktop to manage 2D scenes.')
      const result = host.project.edit2D(args.edit, job.sourceAuthorization!.authoring)
      return { ...result, revision: editor.getRevision(), documentEpoch: editorDocumentEpoch(editor),
        active2DId: editor.getCommittedHistory().workspace2D?.activeId }
    }
    if (method === 'select_project_document') {
      if (!host.project) throw new Error('Open this project in Desktop to select a document.')
      const ref: ProjectRef = { kind: args.kind, id: args.id }
      requireDocument(editor.getCommittedHistory(), ref)
      host.project.select(ref)
      return { selected: ref, revision: editor.getRevision(), documentEpoch: editorDocumentEpoch(editor) }
    }
    if (method === 'get_handoff_context') {
      if (transactionActive) throw new SourceAccessError('SOURCE_EDITOR_BUSY')
      const focus = host.getAgentHandoff?.(args.handoffId)
      if (!focus || focus.sessionId !== args.sessionId || focus.documentEpoch !== documentEpoch ||
          focus.sceneId !== before.composition.id ||
          focus.layers.some(layer => !before.layers.some(current => current.id === layer.id)) ||
          (focus.timelineId && !before.timelines.some(timeline => timeline.id === focus.timelineId))) {
        throw new Error('Agent handoff expired or its document/target changed; create a new handoff')
      }
      return { ...snapshot(), focus }
    }
    if (method === 'portable_snapshot') {
      const scene=await portableSceneInScope(before,scope,signal);assertScene(scene)
      return {...snapshot(),scene}
    }
    /** Validate changed Point parents even before the first Look At link.
     * The rig verifier owns dependency detection and releases decoded inventories. */
    const verifyLinks = async (next: ChronoScene) => {
      if (!next.projectModelScenes?.length && !next.layers.some(layer => layer.model3d)) return
      const { verifyLookAtEdits } = await import('./model3d/modelRigAuthoring')
      const document = editor.getDocumentSignal()
      await verifyLookAtEdits(before, next, signal ? AbortSignal.any([signal, document]) : document)
    }
    if (method === 'apply_scene') {
      assertScene(args.scene)
      await verifyLinks(args.scene)
      return commit(args.scene, args.label ?? 'MCP change', args.authoringHints ?? {})
    }
    const guardDelivery=()=>{
      scope.check(signal)
      if(editor.getRevision()!==revision||editorDocumentEpoch(editor)!==documentEpoch)
        throw new Error('Source changed during delivery. Render again.')
    }
    if(method==='export_model3d_character'){
      await validateToolCall(method,args)
      const {exportCharacter}=await import('./model3d/characterExport')
      const {summary,bytes}=await exportCharacter(before,args as Parameters<typeof exportCharacter>[1],signal??editor.getDocumentSignal())
      guardDelivery()
      return {...summary,revision,...(bytes&&{data:outputBase64(scope,bytes,32*1024**2,signal).value})}
    }
    if(method==='get_model3d_character'||method==='edit_model3d_character'){
      await validateToolCall(method,args)
      const documentSignal=editor.getDocumentSignal()
      const loadSignal=signal?AbortSignal.any([signal,documentSignal]):documentSignal
      const {inspectCharacter,editCharacter}=await import('./model3d/characterAuthoring')
      if(method==='get_model3d_character')return {revision,...await inspectCharacter(before,args as Parameters<typeof inspectCharacter>[1],loadSignal)}
      const next=await editCharacter(before,args as Parameters<typeof editCharacter>[1],loadSignal)
      ensureWritable()
      if(next===before)return {revision,changed:false}
      return {...commit(next,'Edit 3D character'),changed:true}
    }
    if (method==='export_model3d_glb') {
      await validateToolCall(method,args)
      const formats=Array.from(new Set(['glb',...await host.render?.api.formats?.()??[]]))
      if (args.format && !formats.includes(args.format)) throw Error('This converter is unavailable.')
      if (args.write && args.format && args.format!=='glb') throw Error('Use 3D Export for a converted file. Automation writes GLB only.')
      const {exchangeModel}=await import('./model3d/modelExchange')
      const {summary,bytes}=await exchangeModel(before,args.ownerId,args.timeMs??0,!!args.write,formats,signal??editor.getDocumentSignal())
      guardDelivery()
      return {...summary,revision,...(bytes&&{data:outputBase64(scope,bytes,16*1024**2,signal).value})}
    }
    if (method === 'list_desktop_renders') {
      const entries = []
      const byLayer = new Map<string,import('../../components/desktop/desktopRender').DesktopRenderJob[]>()
      for (const {jobId,ref} of args.handles) {
        if (!host.render || ref.projectKey!==host.render.projectKey || ref.documentEpoch!==documentEpoch) continue
        if (!byLayer.has(ref.layerId)) byLayer.set(ref.layerId,await host.render.api.list(ref.projectKey,ref.layerId))
        const item=byLayer.get(ref.layerId)!.find(job=>job.id===ref.outputId)
        if (item) entries.push({jobId,layerId:ref.layerId,...desktopRenderStatus(item),frameCount:item.frameCount,passes:item.passes})
      }
      guardDelivery()
      return {jobs:entries}
    }
    if (method==='export_desktop_layers') {
      const {api,scope:owner,job:output}=await lookupDesktopRender(host,args.ref)
      if (!api.channelArchive || output.state!=='completed') throw Error('Choose a completed Desktop job.')
      const check=async()=>{
        if (readOutputEdits(await api.getComposition(...owner),output).outputRevision!==args.expectedOutputRevision)
          throw Error('Read the current outputRevision before exporting.')
        guardDelivery()
      }
      await check()
      const bytes=await api.channelArchive(...owner,output.id,{passes:args.passes,from:args.from??0,count:args.count??1})
      await check()
      return {data:outputBase64(scope,bytes,30*1024**2,signal).value}
    }
    if(method==='export_desktop_render') {
      await validateToolCall('render_2d',args.input)
      const result=await exportDesktopRender(host,args.refs,args.input,scope,signal??editor.getDocumentSignal(),guardDelivery)
      return {...result,revision}
    }
    if (method === 'apply_desktop_render') {
      ensureWritable()
      return applyRenderOutput(host, args, ensureWritable,
        command => commit(command.execute(before), command.label, commandAuthoringHints(command)), signal)
    }
    if (method === 'inspect_desktop_render') {
      const preparing = preparationStatus(editor.getDocumentSignal(), args.ref.outputId, args.cancel)
      if (preparing) return preparing
      const { job: output, scope: owner, api } = await lookupDesktopRender(host, args.ref)
      const status = desktopRenderStatus(output)
      if (args.cancel && status.state === 'rendering') {
        await api.cancel(...owner, output.id)
        return desktopRenderStatus((await lookupDesktopRender(host, args.ref)).job)
      }
      if (status.state !== 'complete') return { ...status, readyPasses: [] }
      const result: JsonObject = { ...status, readyPasses: deliveredPasses(output),
        ...readOutputEdits(await api.getComposition(...owner), output) }
      if (args.previewIndex !== undefined) {
        if (args.previewIndex >= output.frameCount) throw new Error('Choose a completed frame index.')
        const pass = args.previewPass ?? 'beauty'
        if (!result.readyPasses.includes(pass)) throw new Error('This channel was not rendered.')
        if (args.pixel) {
          if (!isDataPass(pass) || !api.sample) throw Error('Choose an available CPU data channel for pixel readback.')
          result.pixel = { ...args.pixel, ...await api.sample(...owner, output.id, args.previewIndex, pass, args.pixel.x, args.pixel.y) }
        }
        const image = await api.frame(...owner, output.id, args.previewIndex, isDataPass(pass) ? { thumbnail: pass } : 'thumbnail')
        const bytes = pass === 'alpha' || pass === 'mask' ? await coverageThumbnail(image) : image
        result.preview = { pass, index: args.previewIndex, pngBase64: outputBase64(scope, bytes, 2 * 1024 ** 2, signal).value }
      }
      if (args.download) {
        const bytes = await api.frame(...owner, output.id, 0)
        result.data = outputBase64(scope, bytes, 32 * 1024 ** 2, signal).value
      }
      return result
    }
    await validateToolCall(method === 'prepare_model3d_render' ? 'start_model3d_render' : requestedMethod, args)
    if (method === SELECT_LAYERS) {
      scope.check(signal)
      if (editor.isTransactionActive()) throw new SourceAccessError('SOURCE_EDITOR_BUSY')
      if (args.documentEpoch !== editorDocumentEpoch(editor)) throw new SourceAccessError('SOURCE_DOCUMENT_CHANGED')
      if (args.expectedRevision !== undefined && args.expectedRevision !== editor.getRevision())
        throw new SourceAccessError('SOURCE_REVISION_CONFLICT')
      if (!host.setLayerSelection || !host.getLayerSelection) throw new Error('This editor host does not support layer selection.')
      const result = selectSceneLayers(editor.getScene(), host.getLayerSelection(), args.layerIds, args.primaryLayerId, host.setLayerSelection)
      return { ...result, revision: editor.getRevision(), documentEpoch }
    }
    if (RIG_WRITE_NAMES.has(method) || method === RIG_DIAGNOSTICS.name) {
      const live = host.getDisplayedRig?.()
      if (!live) throw new Error('This editor host does not expose the displayed Link & IK frame.')
      if (method === RIG_DIAGNOSTICS.name) return { revision, ...readRigDiagnostics(before, args, host.currentTimeMs, live) }
      const command = buildRigCommand(method, args, before, host.currentTimeMs, live)
      return commit(command.execute(before), command.label, commandAuthoringHints(command))
    }
    if (method===materialMethods.read || method===materialMethods.edit) {
      const lifetime = editor.getDocumentSignal()
      const input = args as Parameters<typeof runMaterialOperation>[1]
      const {result,command} = await runMaterialOperation(before,input,method===materialMethods.edit,
        signal?AbortSignal.any([signal,lifetime]):lifetime)
      if (result) return {revision,...result}
      if (!command) return {revision,changed:false}
      return commit(command.execute(before),command.label,commandAuthoringHints(command))
    }
    if (method === INSPECT_MODEL_FACE || method === INSPECT_MODEL_IK || method === SET_MODEL_IK) {
      const documentSignal = editor.getDocumentSignal()
      const loadSignal = signal ? AbortSignal.any([signal, documentSignal]) : documentSignal
      const address = { ownerId: args.ownerId, instanceId: args.instanceId }
      if (method === INSPECT_MODEL_FACE) {
        if (transactionActive) throw new SourceAccessError('SOURCE_EDITOR_BUSY')
        // A QuickJS request was prepared against its outer script's snapshot.
        // The direct read has no source authorization and samples this snapshot.
        if (job.sourceAuthorization) assertEditorSourceAuthorization(job.sourceAuthorization, {
          documentEpoch, revision, transactionActive, sourceDocument: host.getSourceDocument?.(),
        })
        const result = await withModelInventory(before, address, loadSignal, ({ data, layer }, inventory) =>
          inspectModelFace(data, inventory, address.instanceId, {
            frame: layer ? { scene: before, ownerId: layer.id } : undefined,
            startMs: layer?.startMs ?? 0, layerLocked: !!layer?.locked, timeMs: args.timeMs,
            offset: args.offset, limit: args.limit, assetRevision: args.assetRevision,
          }))
        loadSignal.throwIfAborted()
        if (editorDocumentEpoch(editor) !== documentEpoch) throw new SourceAccessError('SOURCE_DOCUMENT_CHANGED')
        if (editor.getRevision() !== revision) throw new SourceAccessError('SOURCE_REVISION_CONFLICT')
        if (editor.isTransactionActive()) throw new SourceAccessError('SOURCE_EDITOR_BUSY')
        return { revision, documentEpoch, ownerId: address.ownerId, ...result }
      }
      if (method === INSPECT_MODEL_IK) return { revision, ...await inspectModelIk(before, address, loadSignal) }
      const next = await editModelIk(before, { ...address, assetRevision: args.assetRevision, ik: args.ik }, loadSignal)
      ensureWritable()
      if (next === before) return { revision, changed: false }
      return { ...commit(next, args.ik === null ? 'Remove 3D IK' : 'Save 3D IK'), changed: true }
    }
    if (method === 'prepare_spline_edit') {
      return { revision, documentEpoch, ...await prepareEditorSplineReply(before,
        { ...args, operation: args.operation, timeMs: args.timeMs ?? host.currentTimeMs }, scope, ensureWritable, editor.getDocumentSignal(), signal, host.splineExecutors) }
    }
    if (method === PREPARE_FRACTURE) return { revision, documentEpoch, ...await prepareEditorFractureReply(before,
      args as unknown as FracturePlanInput, scope, ensureWritable, editor.getDocumentSignal(), signal, host.fracturePreparer) }
    if (method === INSPECT_FRACTURE) return { revision, fracture: inspectFractureManifest(before, {
      generationId: args.generationId, offset: args.offset, limit: args.limit,
    }) }
    if (method === 'undo' || method === 'redo') {
      ensureWritable()
      if (editor.stepSourceHistory) editor.stepSourceHistory(method, 'mcp')
      else editor[method]()
      const next = editor.getScene()
      return { revision: editor.getRevision(), ...summarize(next), changeSummary: summarizeSourceChanges(before, next) }
    }
    if (method === 'control_playback') {
      if (args.timelineIds) {
        if (args.timelineIds.some((id: string) => !before.timelines.some(t => t.id === id))) throw new Error('Timeline not found')
        host.isolateTimelines(args.timelineIds.length ? args.timelineIds : null)
      }
      if (args.timelineId) {
        if (!before.timelines.some(t => t.id === args.timelineId)) throw new Error('Timeline not found')
        host.selectTimeline(args.timelineId)
      }
      if (args.speed !== undefined) host.setSpeed(args.speed)
      if (args.timeMs !== undefined) host.seek(args.timeMs)
      if (args.action === 'stop') { if (host.isPlaying) host.playToggle(); host.seek(0) }
      else if ((args.action === 'play' && !host.isPlaying) || (args.action === 'pause' && host.isPlaying)) host.playToggle()
      return { revision, action: args.action, selectedTimelineId: args.timelineId ?? host.selectedTimelineId, timeMs: args.timeMs ?? host.currentTimeMs }
    }
    if (method === 'control_runtime') {
      if (args.event) {
        const machines = host.getRuntimeState().stateMachines ?? []
        if (!machines.length || (args.machineId && !machines.some((machine: any) => machine.id === args.machineId))) throw new Error('No matching live state machine; restore playback with control_playback timelineIds:[] before dispatching events')
      }
      if (args.testMode !== undefined) host.setRuntimeTest(args.testMode)
      for (const [id, value] of Object.entries(args.parameters ?? {})) {
        if (!before.parameters.some(p => p.id === id)) throw new Error(`Unknown parameter '${id}'`)
        host.setParameter(id, value)
      }
      if (args.event) { host.dispatchEvent(args.event, args.machineId); host.setRuntimeTest(true) }
      return { revision, parameters: args.parameters ?? {}, event: args.event }
    }
    if (method === 'get_runtime') return { revision, currentTimeMs: host.currentTimeMs, isPlaying: host.isPlaying, selectedTimelineId: host.selectedTimelineId, ...host.getRuntimeState() }
    if (method === 'get_audio_state') return { revision, currentTimeMs: host.currentTimeMs, isPlaying: host.isPlaying,
      audio: host.getAudioState?.() ?? { available: false } }
    if (method === 'prepare_model3d_render') {
      const layer = before.layers.find(item => item.id === args.layerId)
      const project = before.projectModelScenes?.find(item => item.id === args.layerId)
      const model = project?.model3d ?? (layer?.type === 'model3d' ? layer.model3d : undefined)
      if (!model) throw new Error('Choose an existing source Model3D layer or project 3D scene.')
      const settings = args.settings ?? model.render ?? defaultModelRenderSettings()
      assertModelRenderSettings(settings)
      const timeMs = args.timeMs ?? (project ? 0 : host.currentTimeMs)
      if (!Number.isFinite(timeMs) || timeMs < 0 || timeMs > (project ? 86400000 : before.composition.durationMs)) throw new Error('3D render time is outside the supported range.')
      if (settings.transport && (!host.render || settings.format !== 'png'))
        throw Error('Transport v2 requires local Desktop PNG output.')
      const extended = args.checkOnly || Object.keys(renderOptions).some(key => args[key] !== undefined)
      if (extended && !host.render) throw new Error('These render options require the Desktop queue.')
      if (host.render && (extended || (settings.device === 'cpu' && settings.format === 'png'))) {
        const base = desktopStill(before, args.layerId, settings, revision, timeMs)
        const capacity = await host.render.api.capacity?.(host.render.projectKey, args.layerId)
        if (editor.getRevision() !== revision || editorDocumentEpoch(editor) !== documentEpoch)
          throw new Error('Scene changed during capacity check. Read the scene and retry.')
        const transportError = transportSupportError(settings.transport, capacity?.transport)
        if (transportError) throw Error(transportError)
        const request = withRenderOptions(base, model, args, project ? 86400000 : before.composition.durationMs, capacity?.maxOutputBytes)
        if (args.checkOnly) return { checkOnly: true, capacity, shaderReport:shaderReport(settings), settings, renderer: request.renderer, frameCount: request.frameCount,
          supportedPasses: supportedPasses(settings.device === 'cpu', request.target?.mode === 'only', request.transparentToon, request.target?.mode === 'visible', settings.shader, !!settings.gi, !!settings.transport)
            .filter(pass => pass !== 'indirectDiffuse' || settings.toonGI?.enabled),
          passes: request.passes, ao: request.ao, focus: request.focus, target: request.target, cameraId: request.cameraId, shots: request.shots,
          estimatedUncompressedBytes: estimatedFrameBytes(settings.width * settings.height, request.frameCount, settings.device === 'cpu', request.passes, settings.toonFinish?.compactBeauty),
          derivedFrom: { alpha: 'beauty.a', mask: 'isolated beauty.a' }, addedFrameFiles: (request.passes?.filter(isDataPass).length ?? 0) +
            Number(request.passes?.some(pass => pass === 'objectId' || pass === 'materialId') ?? false) }
        return submitDesktopRender(host, host.render, before, args.layerId, request, signal)
      }
      const glb = await prepareModelRenderGlb(before, args.layerId, timeMs, settings, signal)
      if (editor.getRevision() !== revision || editorDocumentEpoch(editor) !== documentEpoch) throw new Error('Scene changed while preparing 3D render; read it and retry.')
      return { revision, timeMs, settings, data: outputBase64(scope, glb, 16 * 1024 * 1024, signal).value }
    }
    if (method === 'render_audio_preview' || method === 'export_audio') {
      if (args.expectedRevision !== undefined && args.expectedRevision !== revision) throw new Error(`Scene revision conflict: expected ${args.expectedRevision}, actual ${revision}`)
      const maxDurationMs = method === 'render_audio_preview' ? 10000 : 120000
      const startMs = args.startMs ?? 0
      const rendered = await renderAudioMixInScope(before, { startMs, durationMs: args.durationMs ?? Math.min(maxDurationMs, before.composition.durationMs - startMs),
        timelineIds: args.timelineIds, sampleRate: args.sampleRate, maxDurationMs },scope,signal)
      return { revision, extension: '.wav', data: outputBase64(scope,rendered.bytes,24*1024**2,signal).value, mimeType: rendered.mimeType,
        durationMs: rendered.durationMs, startMs, sampleRate: rendered.sampleRate, channels: rendered.channels,
        frames: rendered.frames, stats: rendered.stats, clips: rendered.clips, warnings: rendered.warnings }
    }
    if (method === 'normalize_audio_clip') {
      ensureWritable()
      const normalized = await normalizedClipGain(before, args.layerId, args.targetDbFS)
      const applied = commit(makePatchAudioClipCmd(args.layerId, { volume: normalized.volume }).execute(before), 'Normalize audio clip')
      return { ...applied, normalization: normalized }
    }
    if (method === 'render_preview' || method === 'evaluate_frame') {
      if (before.stateMachines?.length && !args.timelineIds && (args.timeMs !== undefined || args.parameters)) throw new Error('For deterministic state-machine previews specify timelineIds; omit timeMs/parameters to capture the current live state')
      const scene = filteredScene(before, args.timelineIds)
      const player = new ChronoPlayer(scene, null, { loop: false })
      for (const [id, value] of Object.entries(args.parameters ?? {})) player.setParam(id, value as any)
      const timeMs = args.timeMs ?? host.currentTimeMs
      const frame = args.timeMs === undefined && !args.timelineIds && !args.parameters ? host.getLiveFrame() : player.tick(timeMs)
      if (method === 'evaluate_frame') return { revision, values: Object.fromEntries(frame.overrides), parameters: Object.fromEntries(frame.paramValues) }
      const width = args.width ?? Math.min(1280, scene.composition.width)
      return {revision,...await previewOutput(scene,timeMs,width,frame,scope,signal,args.profile)}
    }
    if (method === 'validate_scene') {
      assertScene(before)
      try { const runtime = defaultRuntimeExporter.export(before); return { revision, valid: true, warnings: runtime.warnings } }
      catch (error: any) { return { revision, valid: false, errors: error.validation?.errors ?? [(error as Error).message] } }
    }
    if (method === 'export_2d') {
      const result = await exportComposition(before, { format: args.format, timelineId: args.timelineId,
        workArea: args.workArea, previewOnly: args.previewOnly }, scope, signal)
      return { revision, ...result }
    }
    if (method === 'export_runtime') {
      const runtime = await runtimePackageInScope(before,scope,signal)
      const json=outputJson(scope,runtime,{space:2,maxBytes:24*1024**2})
      const bytes=outputUtf8(scope,json.value)
      return { revision, extension: '.runtime.json', data: outputBase64(scope,bytes.value,24*1024**2,signal).value, warnings: runtime.warnings }
    }
    if (method === 'export_svg') {
      const exported = await svgInScope(before,scope,signal,{ timeMs: args.timeMs ?? 0 })
      const bytes=outputUtf8(scope,exported.svg)
      return { revision, extension: '.svg', data: outputBase64(scope,bytes.value,24*1024**2,signal).value, warnings: exported.warnings }
    }
    if (method === 'export_sequence') {
      if (before.stateMachines?.length && !args.timelineIds) throw new Error('Specify timelineIds to render fixed frames from a state-machine scene.')
      const scene = filteredScene(before, args.timelineIds)
      const fps = args.fps ?? scene.composition.frameRate
      const { durationMs, width, height } = scene.composition
      const { range, summary } = planDelivery(args, durationMs, fps, width, height)
      if (args.previewOnly) return { revision, previewOnly: true, ...summary }
      const exported = await renderSequenceOutput(scene, { format: 'png', fps, profile: args.profile, ...range },
        scope, signal, undefined, maxDelivery)
      return { revision, ...summary, extension: '.zip',
        data: (await outputBlobBase64(scope, exported.blob, maxDelivery, signal)).value, warnings: exported.warnings }
    }
    if (method === 'render_2d') {
      const delivery=inspectDelivery(args)
      if (before.stateMachines?.length && !args.timelineIds) throw new Error('Specify timelineIds to render fixed frames from a state-machine scene.')
      const scene = filteredScene(before, args.timelineIds)
      const intent = args.intent as 'still' | 'video'
      const fps = args.fps ?? scene.composition.frameRate
      const scale = args.scale ?? 1
      const background = args.background ?? 'scene'
      const profile = args.profile ?? 'final-native'
      const outputWidth = Math.round(scene.composition.width * scale)
      const outputHeight = Math.round(scene.composition.height * scale)
      if (!Number.isSafeInteger(scale) || (!args.encodingMethod && outputWidth * outputHeight > LIMITS.previewPixels)) {
        throw new Error('2D render limit: use an integer scale and at most 4,194,304 output pixels per frame')
      }
      const requestedBackend = args.backend ?? 'auto'
      const status = requestedBackend === 'builtin'
        ? { available: false, message: 'Built-in renderer selected.' }
        : await probeChoronoRender(signal)
      if (intent === 'video' && (status.integrated || delivery || args.container === 'png-sequence')) {
        if(!status.integrated&&args.backend==='chorono')throw new Error('A Desktop profile is required.')
        const output=await deliverVideo(scene,args,status,scope,signal,{fps,width:outputWidth,height:outputHeight,
          duration:scene.composition.durationMs})
        guardDelivery()
        return {revision,...output}
      }
      if (requestedBackend === 'chorono' && !status.available) throw new Error(status.message)
      const useChorono = requestedBackend !== 'builtin' && status.available && !status.integrated
      const plan = intent === 'video' ? planDelivery(args, scene.composition.durationMs, fps, outputWidth,
        outputHeight, { transfer: useChorono }) : undefined
      if (useChorono) {
        if (outputWidth > 4096 || outputHeight > 4096) throw new Error('Chorono Render accepts dimensions up to 4096 px')
        if (intent === 'video' && (outputWidth % 2 !== 0 || outputHeight % 2 !== 0)) throw new Error('MP4 requires even pixel dimensions')
        if (args.previewOnly) return { revision, previewOnly: true, ...plan?.summary }
        const exported = await renderSequenceOutput(scene, {
          format: 'png', fps, scale, background, profile,
          ...(intent === 'still' ? { startTimeMs: args.timeMs ?? host.currentTimeMs, frameCount: 1 } : plan?.range),
        }, scope, signal)
        const transfer = await transferToChoronoRender(exported.blob, {
          title: args.name ?? (scene.composition.id.trim() || 'Chorono 2D scene'),
          fps,
          intent: intent === 'still' ? 'still' : 'mp4',
        }, signal)
        return { revision, ...plan?.summary, backend: 'chorono', intent, artifact: intent === 'still' ? 'png' : 'mp4',
          frameCount: transfer.frameCount, transfer, warnings: exported.warnings }
      }
      if (intent === 'still') {
        const rendered = await renderRasterFrame(scene, {
          format: 'png', timeMs: args.timeMs ?? host.currentTimeMs, scale, background, profile,
        }, scope, signal)
        return { revision, backend: 'builtin', intent, artifact: 'png', frameCount: 1,
          width: rendered.width, height: rendered.height, extension: '.png',
          data: (await outputBlobBase64(scope, rendered.blob, 24 * 1024 ** 2, signal)).value,
          warnings: [...rendered.warnings, ...(requestedBackend === 'auto' ? [status.message] : [])] }
      }
      if (args.previewOnly) return { revision, previewOnly: true, ...plan?.summary }
      const exported = await renderSequenceOutput(scene, { format: 'png', fps, scale, background, profile,
        ...plan?.range }, scope, signal, undefined, maxDelivery)
      return { revision, ...plan?.summary, backend: 'builtin', intent, artifact: 'png-sequence', frameCount: exported.frameCount,
        extension: '.zip', data: (await outputBlobBase64(scope, exported.blob, 24 * 1024 ** 2, signal)).value,
        warnings: [...exported.warnings, ...(requestedBackend === 'auto' ? [status.message] : [])] }
    }
    if (method === 'prepare_dynamic_mesh_bake') {
      ensureWritable()
      return { revision, bakeJob: startMCPDynamicMeshBake(editor, { layerId: args.layerId, modifierId: args.modifierId }) }
    }
    if (method === 'prepare_physics_simulation_bake') {
      ensureWritable()
      if (!host.simulationFamilyBake) throw new Error('This editor has no simulation family bake controller.')
      return { revision, bakeJob: startMCPSimulationFamilyBake(host.simulationFamilyBake, editor.getDocumentSignal(),
        { family: args.family, id: args.id }) }
    }
    if (['get_bake_job', 'preview_bake_job', 'commit_bake_job', 'cancel_bake_job', 'discard_bake_job'].includes(method)
        && isMCPSimulationFamilyBake(args.jobId)) {
      if (!host.simulationFamilyBake) throw new Error('This editor has no simulation family bake controller.')
      let applied: ReturnType<typeof commit> | undefined
      const result = await controlMCPSimulationFamilyBake(host.simulationFamilyBake, editor.getDocumentSignal(), args.jobId, method, args.timeMs ?? 0,
        command => { applied = commit(command.execute(before), command.label, commandAuthoringHints(command)) })
      return { revision, ...result, ...applied }
    }
    if (['get_bake_job', 'preview_bake_job', 'commit_bake_job', 'cancel_bake_job', 'discard_bake_job'].includes(method)
        && isMCPDynamicMeshBake(args.jobId)) {
      let applied: ReturnType<typeof commit> | undefined
      const result = await controlMCPDynamicMeshBake(editor, args.jobId, method, args.timeMs ?? host.currentTimeMs,
        command => { applied = commit(command.execute(before), command.label, commandAuthoringHints(command)) })
      return { revision, ...result, ...applied }
    }
    if (method === 'prepare_physics_world_bake') {
      ensureWritable()
      return { revision, bakeJob: mcpPhysicsBakeJobs.startWorld(editor) }
    }
    if (method === PREPARE_APPLIED_FRACTURE_BAKE) {
      ensureWritable()
      return { revision, bakeJob: mcpPhysicsBakeJobs.startAppliedFracture(editor, args as unknown as AppliedFractureBakeInput) }
    }
    if (method === 'prepare_rigid_body_bake' || method === 'prepare_voronoi_fracture_bake') {
      ensureWritable()
      const bakeJob = method === 'prepare_rigid_body_bake'
        ? mcpPhysicsBakeJobs.startRigid(editor, args as unknown as MCPRigidBakeInput)
        : mcpPhysicsBakeJobs.startVoronoi(editor, args as unknown as MCPVoronoiBakeInput)
      return { revision, bakeJob }
    }
    if (method === 'get_bake_job') {
      return { revision: editor.getRevision(), bakeJob: mcpPhysicsBakeJobs.status(args.jobId) }
    }
    if (method === 'preview_bake_job') {
      return { revision: editor.getRevision(), preview: mcpPhysicsBakeJobs.preview(args.jobId, args.timeMs) }
    }
    if (method === 'cancel_bake_job') {
      return { revision: editor.getRevision(), bakeJob: mcpPhysicsBakeJobs.cancel(args.jobId) }
    }
    if (method === 'discard_bake_job') {
      return { revision: editor.getRevision(), discarded: true, bakeJob: mcpPhysicsBakeJobs.discard(args.jobId) }
    }
    if (method === 'inspect_physics_bake') {
      const inspection = new RigidBakeOwnershipInspector().inspect(before, args.recordId)
      const fractureEvent = inspection.record.recipe.fractureEvents?.[0]
      const fractureEvents = inspection.record.recipe.fractureEvents ?? []
      const fractureHierarchy = inspection.record.recipe.fractureHierarchy
      const cluster = inspection.record.recipe.fractureClusters?.[0]
      const bondBreakEvents = inspection.record.recipe.fractureBondBreakEvents ?? []
      const renderColliderQuality = fractureEvent
        ? new FractureRenderColliderAnalyzer().analyzeCommittedEvent(before, inspection.record.id)
        : undefined
      return { revision, bake: {
        recordId: inspection.record.id,
        mode: inspection.mode,
        ownershipState: inspection.ownershipState,
        sourceState: inspection.sourceState,
        canSafelyMutate: inspection.canSafelyMutate,
        trackCount: inspection.record.tracks.length,
        generatedLayerCount: inspection.record.generatedLayers?.length ?? 0,
        generationId: inspection.generation?.generationId,
        generationCount: inspection.generations?.length ?? (inspection.generation ? 1 : 0),
        ...(fractureEvent ? { topologyEvent: {
          sourceBodyId: fractureEvent.sourceBodyId,
          fragmentBodyIds: fractureEvent.fragmentBodyIds,
          localTimeMs: fractureEvent.timeMs,
          absoluteTimeMs: inspection.record.recipe.startTimeMs + fractureEvent.timeMs,
          tick: fractureEvent.tick,
          ...(fractureEvent.outcome ? { outcome: fractureEvent.outcome } : {}),
          ...(fractureEvent.realization ? { realization: fractureEvent.realization } : {}),
        }, topologyEvents: fractureEvents.map(event => ({
          eventId: event.id,
          sourceBodyId: event.sourceBodyId,
          fragmentBodyIds: event.fragmentBodyIds,
          localTimeMs: event.timeMs,
          absoluteTimeMs: inspection.record.recipe.startTimeMs + event.timeMs,
          tick: event.tick,
        })), renderColliderQuality } : {}),
        ...(fractureHierarchy ? { recursiveHierarchy: {
          rootGenerationId: fractureHierarchy.rootGenerationId,
          entries: fractureHierarchy.entries,
          limits: fractureHierarchy.limits,
          usage: fractureHierarchy.usage,
          hierarchyHash: fractureHierarchy.hierarchyHash,
        } } : {}),
        ...(cluster ? { bondedCluster: {
          graphId: cluster.graph.graphId,
          strategy: cluster.strategy,
          fragmentCount: cluster.graph.fragmentIds.length,
          bondCount: cluster.graph.bonds.length,
          manualBondCount: cluster.graph.bonds.filter(bond => bond.origin === 'manual').length,
          unbreakableBondCount: cluster.graph.bonds.filter(bond => bond.unbreakable).length,
          forcedBreakCount: cluster.forcedBreaks?.length ?? 0,
          damageResetCount: cluster.damageResets?.length ?? 0,
          breakCount: bondBreakEvents.length,
          splitCount: bondBreakEvents.filter(event => event.componentIds.length > 1).length,
          defaults: cluster.graph.defaults,
          forcedBreaks: cluster.forcedBreaks ?? [],
          damageResets: cluster.damageResets ?? [],
          breakEvents: bondBreakEvents,
        } } : {}),
        issues: inspection.issues,
      } }
    }
    if (method === 'clear_physics_bake') {
      ensureWritable()
      const command = makeClearRigidBakeCmd({
        recordId: args.recordId,
        conflictPolicy: args.discardEdited ? 'discard-edits' : 'reject',
      })
      return commit(command.execute(before), command.label, commandAuthoringHints(command))
    }
    if (method === 'commit_bake_job') {
      ensureWritable()
      let applied: ReturnType<typeof commit> | undefined
      const bakeJob = await mcpPhysicsBakeJobs.commit(args.jobId, command => {
        applied = commit(command.execute(before), command.label, commandAuthoringHints(command))
      }, args.replaceEdited ? 'discard-edits' : 'reject')
      if (!applied) throw new Error('Bake job did not publish an editor command')
      return { ...applied, bakeJob }
    }
    if (method === 'bake_rigid_bodies' || method === 'bake_voronoi_fracture') {
      ensureWritable()
      const baked = method === 'bake_rigid_bodies'
        ? await prepareMCPRigidBake(before, args as unknown as MCPRigidBakeInput, signal)
        : await prepareMCPVoronoiBake(before, args as unknown as MCPVoronoiBakeInput, signal)
      const applied = commit(baked.scene, method === 'bake_rigid_bodies' ? 'MCP rigid body bake' : 'MCP Voronoi fracture bake')
      return { ...applied, bake: {
        recipeHash: baked.recipeHash,
        report: baked.report,
        ...(baked.generationId ? {
          generationId: baked.generationId,
          fragmentCount: baked.fragmentCount,
          generationCount: baked.generationCount,
          totalFragmentCount: baked.totalFragmentCount,
        } : {}),
      } }
    }
    if (method === 'import_asset' || method === 'create_model3d_scene') {
      ensureWritable()
      const createEmpty = method === 'create_model3d_scene'
      const name = createEmpty ? args.name : args.projectSceneName
      if (name !== undefined && !createEmpty && !['model/gltf-binary', 'model/gltf+json'].includes(args.mimeType)) {
        throw new Error('A standalone project 3D scene requires GLB or self-contained glTF.')
      }
      if (name !== undefined && (before.projectModelScenes?.length ?? 0) >= 1000) throw new Error('A folder project supports up to 1000 3D scenes.')
      const file = createEmpty
        ? new File([JSON.stringify(emptyModelSceneDocument())], 'Empty 3D Scene.gltf', { type: 'model/gltf+json' })
        : new File([Uint8Array.from(atob(args.data), c => c.charCodeAt(0))], args.name, { type: args.mimeType })
      initImportPipeline()
      const documentSignal = editor.getDocumentSignal()
      const loadSignal = signal ? AbortSignal.any([signal, documentSignal]) : documentSignal
      const imported = await importManager.importFile(file, {}, undefined, { signal: loadSignal })
      try {
        ensureWritable()
        if (imported.errors.length) throw new Error(imported.errors.map(e => e.message).join('; '))
        if (name !== undefined) {
          const layer = imported.layers[0], asset = imported.assets[0]
          if (!layer?.model3d || asset?.type !== 'model3d') throw new Error('The import did not produce a Model3D source.')
          let owner = layer
          if (!layer.model3d.content) {
            const lease = await modelAssetService.acquire(asset, { signal: loadSignal })
            try {
              if (!lease.value.inventory) throw new Error('The imported model has no editable inventory.')
              owner = { ...layer, model3d: withModelContent(layer.model3d, lease.value.inventory) }
            } finally { lease.release() }
          }
          const command = makeImportProjectModelCmd(owner, imported.assets, name)
          const result = commit(command.execute(before), createEmpty ? 'Create 3D scene' : 'Import 3D scene', {}, undefined, 'edit_model', '3d')
          if (createEmpty) host.onMilestone?.('model_scene_created', '3d')
          else host.onAssetImported?.(imported.format, '3d')
          return result
        }
        const result = commit(new ImportTransactionBuilder().build(imported, { timelineId: args.timelineId ?? host.selectedTimelineId, startMs: args.startMs ?? host.currentTimeMs }).execute(before), 'MCP import asset')
        host.onAssetImported?.(imported.format, '2d')
        return result
      } finally { releaseImportSources(imported) }
    }
    const def = actionRegistry.get(method)
    if (def?.read) return { revision, content: def.read(args, before) }
    if (method === 'run_script') throw new Error('Scripts must run in the MCP sandbox')
    ensureWritable()
    const calls = method === 'batch_actions' ? args.actions : [{ name: method, arguments: args }]
    let working = before
    let viewportProjection: Depth25DView | undefined
    const authoring = new AuthoringHintCollector()
    let analyticsCommand: AnalyticsCommand | undefined
    const batchMilestones = new Set<AnalyticsMilestone>()
    let includes2D = false, includes3D = false
    for (const call of calls) {
      await validateToolCall(call.name, call.arguments, { withinBatch: true })
      const implementation = implementationToolName(call.name)
      const action = actionRegistry.get(implementation)
      if (implementation === 'run_script' || !action?.toCommand) throw new Error(`Tool '${call.name}' cannot be used in a native batch`)
      if (implementation === 'bake_track') {
        const tl = working.timelines.find(t => t.id === call.arguments.timelineId)
        if (tl && tl.durationMs * (call.arguments.fps ?? 60) / 1000 > LIMITS.keyframes) throw new Error('Bake sample limit exceeded')
      }
      if (implementation === 'clone_layer') assertCloneBudget(working, call.arguments.layerId, call.arguments.count ?? 1)
      const command = action.toCommand(nativeToolArguments(call.arguments), working)
      if (command?.label.startsWith('AI ERROR')) throw new Error(command.label)
      if (command) {
        const next = command.execute(working)
        if (next !== working) {
          if (implementation.includes('model3d')) includes3D = true
          else includes2D = true
          if (method === 'batch_actions') {
            const milestone = commandMilestone(command.analyticsCommand)
            if (milestone) batchMilestones.add(milestone)
          }
          analyticsCommand = method === 'batch_actions' ? 'apply_edit'
            : command.analyticsCommand ?? (includes3D ? 'edit_model' : undefined)
        }
        working = next
        authoring.add(commandAuthoringHints(command))
        viewportProjection = command.viewportProjection ?? viewportProjection
      }
      assertScene(working)
    }
    if (includes3D) await verifyLinks(working)
    const workspace = includes3D && !includes2D ? '3d' : '2d'
    const result = commit(working, method === 'batch_actions' ? 'MCP batch' : `MCP ${method}`, authoring.hints,
      viewportProjection, analyticsCommand, workspace)
    if (working !== before) batchMilestones.forEach(milestone => host.onMilestone?.(milestone, workspace))
    return result
  })
}
