import { formatExtensions } from './output/formats'
import { PreparedPlanStore, type PreparedPlan } from './plans/PreparedPlanStore'
import type { AuthoringHints } from '../types/authoring'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { getCapabilities, validateToolCall } from './catalog'
import { runSafeScript } from './sandbox'
import { assertScene, summarize, MCP_VERSION, type BridgeJob, type JsonObject, type Snapshot } from './protocol'
import { tokenEquals, writeArtifact, listProjects, loadProject, audit } from './storage'
import { implementationToolName } from './tools/ToolCatalogPolicy'
import { ClientConnections, type MCPClientIdentity } from './source/ClientConnections'
import { ReadAccessRegistry } from './source/ReadAccessRegistry'
import { SourceAccessError, sourceFailure } from './source/SourceAccessError'
import { isSourceMutation } from './source/ToolSourcePolicy'
import type { ScriptParticleHostRequest } from './particles/ScriptParticleHostRequest'
import { APPLY_FRACTURE, DISCARD_FRACTURE, PREPARE_APPLIED_FRACTURE_BAKE, PREPARE_FRACTURE } from './fracture/tools'
import type { SourceAuthorization } from './source/EditorSourceIdentity'
import { sourceHistoryKey } from './source/SourceDocument'
import { summarizeSourceChanges } from './source/SourceChangeSummary'
import { MCPBakeJobOwnership, type MCPBakeJobOwner } from './bake/MCPBakeJobOwnership'
import { desktopMethods, type DesktopRequest } from './desktopRequests'
import { DesktopRenderHandles } from './model3d/DesktopRenderHandles'
import { startModelRenderJob, getModelRenderJob, cancelModelRenderJob } from '../../server/model3d/render/ModelRenderJobs'
import { assertModelRenderSettings } from '../model3d/renderSettings/modelRenderSettings'

interface Pending { job: BridgeJob; resolve: (value: any) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }
interface Session { id: string; token: string; label: string; seenAt: number; queue: Pending[]; pending: Map<string, Pending>; wake?: () => void; tail: Promise<unknown>; results: Map<string, { hash: string; result: Promise<any> }> }
type Plan = PreparedPlan
interface BrokerState { renders?: DesktopRenderHandles; sessions: Map<string, Session>; plans: Map<string, Plan>; reads?: ReadAccessRegistry; clients?: ClientConnections; bakeJobs?: MCPBakeJobOwnership }
const globalBroker = globalThis as typeof globalThis & { __choronoBroker?: BrokerState }
const state: BrokerState = globalBroker.__choronoBroker ??= { sessions: new Map(), plans: new Map() }
const renders = state.renders ??= new DesktopRenderHandles()
const reads = state.reads ??= new ReadAccessRegistry(() => randomBytes(32).toString('hex'))
const bakeJobs = state.bakeJobs ??= new MCPBakeJobOwnership()
const clients = state.clients ??= new ClientConnections(() => randomBytes(32).toString('hex'), id => {
  reads.revoke({ clientId: id })
  for (const [planId, plan] of Array.from(state.plans)) if (plan.clientId === id) plans.delete(planId)
  cancelOwnedBakeJobs(bakeJobs.releaseClient(id))
})

const BAKE_START_TOOLS = new Set(['prepare_dynamic_mesh_bake', 'prepare_physics_world_bake', 'prepare_physics_simulation_bake', 'prepare_rigid_body_bake', 'prepare_voronoi_fracture_bake', PREPARE_APPLIED_FRACTURE_BAKE])
const BAKE_JOB_TOOLS = new Set(['get_bake_job', 'preview_bake_job', 'cancel_bake_job', 'discard_bake_job', 'commit_bake_job'])

const plans = new PreparedPlanStore(state.plans, id => reads.revoke({ planId: id }))

/** Authenticated local-transport registration. The supplied name is audit text,
 * never authority. Only the resulting private connection credential resolves
 * an identity; source access is deliberately incompatible with old bridges. */
export function openClientConnection(label: string, version: string) {
  if (version !== MCP_VERSION) throw new SourceAccessError('SOURCE_PROTOCOL_REQUIRED')
  return clients.open(label)
}
/** Called by the authenticated route, never from a model tool argument. */
export const getClientConnection = (token?: string): MCPClientIdentity => clients.require(token)
/** Revoke connection/plan/read state when STDIO closes; lazy TTL is fallback. */
export const closeClientConnection = (token: string): void => clients.close(token)

function cleanup() {
  for (const [id, session] of Array.from(state.sessions)) {
    if (Date.now() - session.seenAt <= 120000) continue
    // A renderer cannot long-poll while consuming its file job. Its bounded
    // request timer still applies. Never prolong a session for uncollected work.
    const rendering = Array.from(session.pending.values()).some(p =>
      p.job.method === 'render_2d' && p.job.args.encodingMethod && !session.queue.includes(p))
    if (!rendering) disconnect(id, session.token)
  }
  for (const [id, plan] of Array.from(state.plans)) if (plan.expiresAt < Date.now()) { plans.delete(id) }
  cancelOwnedBakeJobs(bakeJobs.prune())
}

export function pairEditor(label: string) {
  cleanup()
  if (state.sessions.size >= 12) throw new Error('Too many editor sessions')
  const id = randomUUID(), token = randomBytes(32).toString('hex')
  state.sessions.set(id, { id, token, label: label.slice(0, 100), seenAt: Date.now(), queue: [], pending: new Map(), tail: Promise.resolve(), results: new Map() })
  return { id, token }
}

function editorSession(id: string, token: string) {
  const session = state.sessions.get(id)
  if (!session || !tokenEquals(token, session.token)) throw new Error('Editor session not authorized')
  session.seenAt = Date.now()
  return session
}

export function disconnect(id: string, token: string) {
  const session = editorSession(id, token)
  for (const pending of Array.from(session.pending.values())) { clearTimeout(pending.timer); pending.reject(new Error('Editor disconnected')) }
  session.wake?.()
  state.sessions.delete(id)
  bakeJobs.releaseSession(id)
  reads.revoke({ sessionId: id })
  for (const [planId, plan] of Array.from(state.plans)) if (plan.sessionId === id) plans.delete(planId)
}

export function listSessions() {
  cleanup()
  return Array.from(state.sessions.values(), s => ({ id: s.id, label: s.label, lastSeenAt: new Date(s.seenAt).toISOString() }))
}

export async function pollEditor(id: string, token: string, signal?: AbortSignal): Promise<BridgeJob | null> {
  const session = editorSession(id, token)
  if (signal?.aborted) return null
  if (!session.queue.length) await new Promise<void>(resolve => {
    const timer = setTimeout(done, 15000)
    function done() { clearTimeout(timer); signal?.removeEventListener('abort', done); if (session.wake === done) session.wake = undefined; resolve() }
    session.wake?.()
    session.wake = done
    signal?.addEventListener('abort', done, { once: true })
  })
  session.seenAt = Date.now()
  if (signal?.aborted) return null
  return session.queue.shift()?.job ?? null
}

export function answerEditor(id: string, token: string, jobId: string, result: any, error?: string, errorData?: unknown) {
  const session = editorSession(id, token)
  const pending = session.pending.get(jobId)
  if (!pending) return
  session.pending.delete(jobId)
  clearTimeout(pending.timer)
  if (error || errorData) pending.reject(sourceFailure(errorData) ?? new Error((error ?? 'Editor operation failed').slice(0, 2000)))
  else pending.resolve(result)
}

function ask(session: Session, method: string, args: JsonObject = {}, timeoutMs = 30000, sourceAuthorization?: SourceAuthorization): Promise<any> {
  return new Promise((resolve, reject) => {
    const id = randomUUID()
    const timer = setTimeout(() => {
      session.pending.delete(id)
      session.queue = session.queue.filter(p => p.job.id !== id)
      reject(new Error('Editor response timed out; outcome may be unknown. Read the scene before retrying a mutation.'))
    }, timeoutMs)
    const pending = { job: { id, method, args, ...(sourceAuthorization ? { sourceAuthorization } : {}) }, resolve, reject, timer }
    session.pending.set(id, pending)
    session.queue.push(pending)
    session.wake?.()
  })
}

/** Best-effort cooperative cancellation when the owning MCP connection closes. */
function cancelOwnedBakeJobs(owners: readonly MCPBakeJobOwner[]): void {
  for (const owner of owners) {
    const session = state.sessions.get(owner.sessionId)
    if (!session) continue
    void ask(session, 'cancel_bake_job', { jobId: owner.jobId }, 30000).catch(() => {})
  }
}

function chooseSession(id?: string) {
  cleanup()
  if (id) { const session = state.sessions.get(id); if (!session) throw new Error('Editor session not found'); return session }
  if (state.sessions.size !== 1) throw new Error(state.sessions.size ? 'Multiple editors connected; choose sessionId using list_sessions' : 'No editor connected. Open Chorono Desktop and choose MCP → Connect this editor.')
  return Array.from(state.sessions.values())[0]
}

/** Validate the requested transport name, then execute its existing native
 * implementation. Retry identity retains the exact requested name: changing an
 * alias is a different request, even when the underlying command is identical.
 * Aliases share all revision, transaction, plan and audit gates below. */
export async function callEditorTool(requestedName: string, args: JsonObject, client?: MCPClientIdentity) {
  await validateToolCall(requestedName, args)
  const name = implementationToolName(requestedName)
  if (name === 'list_sessions') return { sessions: listSessions() }
  if (name === 'get_capabilities') return getCapabilities('standard', args)
  if (name === 'list_projects') return { projects: await listProjects() }
  const session = chooseSession(args.sessionId)
  const sourceWrite = isSourceMutation(name)
  if (sourceWrite || name === 'get_scene' || name === 'select_layers' || name === 'discard_spline_edit' || name === DISCARD_FRACTURE || name === 'get_handoff_context') clients.verify(client)
  if (BAKE_JOB_TOOLS.has(name)) {
    const identity = clients.verify(client)
    bakeJobs.require(String(args.jobId), identity.id, session.id)
  }
  const hash = createHash('sha256').update(JSON.stringify({ name: requestedName, args })).digest('hex')
  const requestKey = args.requestId && name !== 'get_scene' && name !== 'get_handoff_context' ? `${client?.id ?? 'read-only'}:${args.requestId}` : undefined
  if (requestKey && session.results.has(requestKey)) {
    const cached = session.results.get(requestKey)!
    if (cached.hash !== hash) throw new Error('requestId was already used with different arguments')
    return cached.result
  }
  const result = session.tail.catch(() => {}).then(async () => {
    const snapshot = (): Promise<Snapshot> => ask(session, 'snapshot')
    const checkRevision = (revision: number) => { if (args.expectedRevision !== undefined && args.expectedRevision !== revision) throw new Error(`Scene revision conflict: expected ${args.expectedRevision}, actual ${revision}`) }
    let before: Snapshot | undefined, authorization: SourceAuthorization | undefined
    if (sourceWrite || name === 'get_scene') {
      const identity = clients.verify(client)
      before = await snapshot()
      if (!before.documentEpoch || typeof before.transactionActive !== 'boolean') throw new SourceAccessError('SOURCE_PROTOCOL_REQUIRED')
      if (before.transactionActive) throw new SourceAccessError('SOURCE_EDITOR_BUSY')
      const historyKey = sourceHistoryKey(before.sourceDocument)
      const scope = { clientId: identity.id, sessionId: session.id, documentEpoch: before.documentEpoch, historyKey, revision: before.revision }
      if (before.sourceDocument?.draft) {
        if (name === 'get_scene') return { ...before, writeBlocked: 'SOURCE_DRAFT_ACTIVE' }
        throw new SourceAccessError('SOURCE_DRAFT_ACTIVE', before.revision)
      }
      if (name === 'get_scene') return { ...before, ...reads.issue(scope) }
      if (args.expectedRevision !== before.revision) throw new SourceAccessError('SOURCE_REVISION_CONFLICT', before.revision)
      reads.consume(args.readToken, scope, ['apply_script_plan', 'apply_spline_edit', APPLY_FRACTURE].includes(name) ? args.planId : undefined)
      authorization = { documentEpoch: before.documentEpoch, historyKey, expectedRevision: before.revision,
        authoring: { actor: { kind: 'agent', name: identity.label }, transactionId: randomUUID(), ...(args.requestId ? { requestId: args.requestId } : {}) },
        ...(name === 'load_project' ? { sourceMode: 'restore' } : name === 'import_asset' || name === 'reimport_asset' ? { sourceMode: 'import' } : {}) }
    }
    /** Native tools and QuickJS plans resolve the same connection-owned
     * handle. Only the broker can add a private desktop reference. */
    const runRender = async (name: string, args: JsonObject) => {
      if (name === 'list_model3d_render_jobs') {
        const handles=renders.owned(clients.verify(client).id,session.id).map(({summary,ref})=>({jobId:summary.jobId,ref}))
        return ask(session,'list_desktop_renders',{handles})
      }
      if (name === 'export_model3d_layers') {
        const native=renders.find(args.jobId,clients.verify(client).id,session.id)
        if (!native) throw Error('Choose an owned Desktop render.')
        const {data}=await ask(session,'export_desktop_layers',{...args,ref:native.ref},120000)
        clients.verify(client)
        return writeArtifact(args.name??'layers-'+Date.now(),'.zip',Buffer.from(data,'base64'),false,'exports')
      }
      if (name === 'apply_model3d_render') {
        const identity = clients.verify(client)
        const native = renders.find(args.jobId, identity.id, session.id)
        if (!native || !authorization) throw new Error('Choose an authorized Desktop render.')
        const resolveMask = (change:JsonObject) => {
          const mask = change.maskJobId && renders.find(change.maskJobId, identity.id, session.id)
          if ((change.maskClipId || change.maskJobId) && (!mask || mask.ref.documentEpoch !== native.ref.documentEpoch ||
            mask.ref.layerId !== native.ref.layerId || mask.ref.projectKey !== native.ref.projectKey))
            throw new Error('Choose an owned mask in the same scene.')
          return { ...change, maskOutputId: mask?.ref.outputId }
        }
        return ask(session, 'apply_desktop_render', { ...resolveMask(args), ref: native.ref, edits:args.edits?.map(resolveMask) }, args.operation==='use_sequence' ? 120000 : 30000, authorization)
      }
      if (name === 'get_model3d_render_job' || name === 'cancel_model3d_render') {
        const identity = clients.verify(client)
        const native = renders.find(args.jobId, identity.id, session.id)
        if (native) return renders.inspect(native, name === 'cancel_model3d_render', input => ask(session, 'inspect_desktop_render', input), args.previewIndex, args.previewPass, args.pixel)
        if (args.previewIndex !== undefined || args.previewPass || args.pixel) throw new Error('Frame previews require a Desktop output.')
        return name === 'get_model3d_render_job'
          ? getModelRenderJob(args.jobId, identity.id, session.id)
          : cancelModelRenderJob(args.jobId, identity.id, session.id)
      }
      if (name === 'start_model3d_render') {
        const identity = clients.verify(client)
        const prepared = await ask(session, 'prepare_model3d_render', args, 90000)
        clients.verify(client)
        assertModelRenderSettings(prepared.settings)
        if (prepared.checkOnly) return prepared
        if (prepared.desktop) return renders.register(identity.id, session.id, prepared, args.name)
        return startModelRenderJob({ ownerId: identity.id, sessionId: session.id, layerId: args.layerId,
          revision: prepared.revision, timeMs: prepared.timeMs, glb: Buffer.from(prepared.data, 'base64'),
          settings: prepared.settings, name: args.name })
      }
      throw new Error('Unknown render operation.')
    }
    const runDesktop = async (tool: string, input: JsonObject) => {
      if(tool==='export_model3d_character'){
        const {data,...metadata}=await ask(session,tool,input,120000)
        clients.verify(client)
        if(!data)return metadata
        return {...metadata,...await writeArtifact(input.name??'character-'+Date.now(),'.chorono-character.json',Buffer.from(data,'base64'),false,'exports')}
      }
      if (tool==='export_model3d_glb') {
        const {data,...metadata}=await ask(session,tool,input,120000)
        clients.verify(client)
        if (!data) return metadata
        return {...metadata,...await writeArtifact(input.name??'model-'+Date.now(),'.glb',Buffer.from(data,'base64'),false,'exports')}
      }
      if (Object.values(desktopMethods.render).some(item => item===tool)) return runRender(tool,input)
      if (Object.values(desktopMethods.texture).some(item=>item===tool))
        return ask(session,tool,{...input,owner:clients.verify(client).id},90000,authorization)
      if (Object.values(desktopMethods.image).some(item => item===tool))
        return ask(session,'image_document_operation',{...input,operationName:tool,owner:clients.verify(client).id},90000,authorization)
      if ([...Object.values(desktopMethods.model),...Object.values(desktopMethods.uv),...Object.values(desktopMethods.material)].some(item=>item===tool)) return ask(session,tool,input,60000,authorization)
      throw new Error('Unknown desktop operation.')
    }
    if (Object.values(desktopMethods).some(group => Object.values(group).some(item=>item===name))) return runDesktop(name,args)
    const scriptDesktop = async (request: DesktopRequest, dryRun = false) => {
      const input = isSourceMutation(request.name)
        ? { ...request.input, expectedRevision: before!.revision, readToken: args.readToken } : request.input
      await validateToolCall(request.name, input)
      return dryRun ? {} : runDesktop(request.name, input)
    }
    const startBake = async (tool: string, input: JsonObject) => {
      const started = await ask(session, tool, input, 30000, authorization)
      const jobId = started?.bakeJob?.jobId
      if (typeof jobId !== 'string') throw new Error('Editor did not return a persistent bake job id')
      // Particle candidates use the document's existing controller and its
      // dedicated status, discard and commit lifecycle.
      if (tool !== 'prepare_particle_bake') bakeJobs.register(jobId, client!.id, session.id)
      return started
    }
    const executeScriptParticle = async (request: ScriptParticleHostRequest, source: Snapshot) => {
      const input = { ...request.input, expectedRevision: source.revision }
      await validateToolCall(request.name, input)
      const response = await ask(session, request.name, input, 30000, authorization)
      clients.verify(client)
      return request.name === 'control_particle_capture'
        ? { revision: source.revision, particleCapture: response }
        : { revision: source.revision, particleRead: response }
    }
    if (name === 'discard_spline_edit' || name === DISCARD_FRACTURE) {
      const plan = plans.get(args.planId)
      if (!plan) return { discarded: false }
      const kind = name === DISCARD_FRACTURE ? 'fracture' : 'spline'
      if (plan.kind !== kind || plan.clientId !== client?.id || plan.sessionId !== session.id)
        throw new Error('Geometry plan belongs to another client/session or has a different kind.')
      plans.delete(args.planId); return { discarded: true }
    }
    const prepareGeometryPlan = async (tool: string, input: JsonObject) => {
      const source = before!, prepared = await ask(session, tool, input, 60000, authorization)
      clients.verify(client)
      if (prepared.revision !== source.revision || prepared.documentEpoch !== source.documentEpoch) throw new SourceAccessError('SOURCE_REVISION_CONFLICT')
      const planId = randomUUID(), access = reads.issue({ clientId: client!.id, sessionId: session.id,
        documentEpoch: source.documentEpoch, historyKey: sourceHistoryKey(source.sourceDocument), revision: source.revision }, planId)
      try { plans.put(planId, { kind: tool === PREPARE_FRACTURE ? 'fracture' : 'spline',
        clientId: client!.id, sessionId: session.id, documentEpoch: source.documentEpoch, revision: source.revision,
        scene: prepared.scene, result: prepared.result, authoringHints: prepared.authoringHints, commandCount: prepared.commandCount, logs: [], expiresAt: access.readTokenExpiresAtMs }) }
      catch (error) { reads.revoke({ planId }); throw error }
      const { scene: _scene, authoringHints: _hints, revision: _revision, documentEpoch: _epoch, ...metadata } = prepared
      return { ...metadata, planId, revision: source.revision, documentEpoch: source.documentEpoch, ...access, dryRun: true, changeSummary: summarizeSourceChanges(source.scene, prepared.scene) }
    }
    const startHostRequest = (tool: string, input: JsonObject) => tool === PREPARE_FRACTURE
      ? prepareGeometryPlan(tool, input) : startBake(tool, input)
    if (name === 'prepare_spline_edit' || name === PREPARE_FRACTURE) return prepareGeometryPlan(name, args)
    if (name === 'run_script') {
      const source = before!
      const generated = await runSafeScript(args.code, source.scene)
      clients.verify(client)
      if (generated.desktopRequest && args.dryRun) await scriptDesktop(generated.desktopRequest, true)
      const summary = { ...summarize(generated.scene), logs: generated.logs, commandCount: generated.commandCount,
        changeSummary: summarizeSourceChanges(source.scene, generated.scene),
        ...(generated.desktopRequest && args.dryRun ? { [Object.values(desktopMethods.render).some(t=>t===generated.desktopRequest!.name)?'pendingRender':'pendingOperation']:generated.desktopRequest } : {}),
        ...(generated.bakeRequest ? { pendingBake: generated.bakeRequest.name } : {}),
        ...(generated.particleRequest?.name === 'control_particle_capture'
          ? { pendingParticleCapture: generated.particleRequest.name }
          : generated.particleRequest ? { pendingParticleRead: generated.particleRequest.name } : {}) }
      if (args.dryRun) {
        const planId = randomUUID()
        const access = reads.issue({ clientId: client!.id, sessionId: session.id,
          documentEpoch: source.documentEpoch, historyKey: sourceHistoryKey(source.sourceDocument), revision: source.revision }, planId)
        try { plans.put(planId, { kind: 'script', clientId: client!.id, sessionId: session.id, documentEpoch: source.documentEpoch, revision: source.revision,
          ...generated, expiresAt: access.readTokenExpiresAtMs }) }
        catch (error) { reads.revoke({ planId }); throw error }
        return { planId, revision: source.revision, documentEpoch: source.documentEpoch, ...access, dryRun: true, ...summary }
      }
      if (generated.desktopRequest) return { ...summary, ...await scriptDesktop(generated.desktopRequest) }
      if (generated.bakeRequest) {
        const { name, input } = generated.bakeRequest
        const request = { ...input, expectedRevision: source.revision, readToken: args.readToken }
        await validateToolCall(name, request)
        return { ...summary, ...await startHostRequest(name, request) }
      }
      if (generated.particleRequest) return { ...summary, ...await executeScriptParticle(generated.particleRequest, source) }
      const applied = generated.commandCount ? await ask(session, 'apply_scene', { scene: generated.scene, authoringHints: generated.authoringHints, expectedRevision: source.revision, label: 'MCP script' }, 30000, authorization) : { revision: source.revision }
      return { ...applied, ...summary }
    }
    if (name === 'apply_script_plan' || name === 'apply_spline_edit' || name === APPLY_FRACTURE) {
      const plan = plans.get(args.planId)
      if (!plan || plan.sessionId !== session.id || plan.clientId !== client?.id || plan.expiresAt < Date.now()) throw new Error('Script plan expired or belongs to a different client/session')
      const kind = name === APPLY_FRACTURE ? 'fracture' : name === 'apply_spline_edit' ? 'spline' : 'script'
      if ((plan.kind ?? 'script') !== kind) {
        const target = kind === 'fracture' || plan.kind === 'fracture' ? 'script/spline/fracture' : 'script/spline'
        throw new Error('Use the matching ' + target + ' Apply tool for this plan.')
      }
      if (plan.documentEpoch !== before!.documentEpoch || plan.revision !== before!.revision) throw new SourceAccessError('SOURCE_REVISION_CONFLICT')
      const desktopRequest = plan.kind === 'script' ? plan.desktopRequest : undefined
      const bakeRequest = plan.kind === 'script' ? plan.bakeRequest : undefined
      const particleRequest = plan.kind === 'script' ? plan.particleRequest : undefined
      let started: unknown
      if (bakeRequest) {
        const request = { ...bakeRequest.input, expectedRevision: plan.revision, readToken: args.readToken }
        await validateToolCall(bakeRequest.name, request)
        started = await startHostRequest(bakeRequest.name, request)
      }
      const result = desktopRequest ? await scriptDesktop(desktopRequest) : bakeRequest ? started as JsonObject : particleRequest ? await executeScriptParticle(particleRequest, before!)
        : plan.commandCount ? await ask(session, 'apply_scene', { scene: plan.scene, authoringHints: plan.authoringHints, expectedRevision: plan.revision,
          label: kind === 'fracture' ? 'Apply Fracture' : kind === 'spline' ? 'MCP spline edit' : 'MCP script plan' }, 30000, authorization) : { revision: plan.revision }
      plans.delete(args.planId)
      if (desktopRequest) return { ...result, logs: plan.logs, commandCount: plan.commandCount }
      return { ...result, logs: plan.logs, commandCount: plan.commandCount, ...(kind !== 'script' ? { result: plan.result } : {}), ...summarize(plan.scene) }
    }
    if (BAKE_START_TOOLS.has(name)) return startBake(name, args)
    if (BAKE_JOB_TOOLS.has(name)) {
      const value = await ask(session, name, args, 30000, authorization)
      if (name === 'discard_bake_job') bakeJobs.remove(String(args.jobId))
      return value
    }
    if (name === 'save_project') {
      const before: Snapshot = await ask(session, 'portable_snapshot')
      checkRevision(before.revision)
      assertScene(before.scene)
      const defaultName = String(before.scene.composition.id || 'scene').replace(/[^a-zA-Z0-9_-]/g, '_')
      return { ...await writeArtifact(args.name ?? defaultName, '.chorono.json', JSON.stringify(before.scene, null, 2), args.overwrite), revision: before.revision }
    }
    if (name === 'load_project') {
      return ask(session, 'apply_scene', { scene: await loadProject(args.name), expectedRevision: before!.revision, label: 'Load MCP project' }, 30000, authorization)
    }
    if (['export_2d', 'export_runtime', 'export_svg', 'export_sequence', 'render_audio_preview', 'export_audio'].includes(name)) {
      const exported = await ask(session, name, args, 120000)
      if (name === 'export_2d') {
        if (args.previewOnly) return exported
        if (exported.extension !== formatExtensions[args.format as keyof typeof formatExtensions])
          throw new Error('Unexpected 2D format extension.')
      }
      if (name === 'export_sequence' && args.previewOnly) return exported
      const data = Buffer.from(exported.data, 'base64')
      const { data: _data, extension: _extension, ...metadata } = exported
      return { ...metadata, ...await writeArtifact(args.name ?? 'animation-' + Date.now(), exported.extension, data, false, 'exports'), revision: exported.revision, warnings: exported.warnings ?? [] }
    }
    if (name === 'render_2d') {
      const refs=args.renderJobIds?.map((id:string)=>{
        const handle=renders.find(id,clients.verify(client).id,session.id)
        if(!handle)throw new Error('Choose an owned Desktop render.')
        return handle.ref
      })
      const rendered = refs ? await ask(session,'export_desktop_render',{refs,input:args},120000)
        : await ask(session, name, args, args.encodingMethod ? 4*3600000 : 120000)
      if(refs)clients.verify(client)
      if (!rendered.data || !rendered.extension) return rendered
      if(!['.png','.zip','.mp4','.mov','.webm'].includes(rendered.extension))throw new Error('Unexpected render extension.')
      const data = Buffer.from(rendered.data, 'base64')
      const { data: _data, extension: _extension, ...metadata } = rendered
      return { ...metadata, ...await writeArtifact(args.name ?? 'render-' + Date.now(), rendered.extension, data, false, 'exports'),
        revision: rendered.revision, warnings: rendered.warnings ?? [] }
    }
    return ask(session, name, args,
      ['render_preview', 'bake_rigid_bodies', 'bake_voronoi_fracture'].includes(name) ? 120000 : 30000,
      authorization)
  })
  session.tail = result
  if (requestKey) {
    session.results.set(requestKey, { hash, result })
    if (session.results.size > 64) session.results.delete(session.results.keys().next().value!)
  }
  try {
    const value = await result
    await audit({ client: client?.label ?? 'MCP read-only client', sessionId: session.id, tool: requestedName, revision: value?.revision, ok: true }).catch(() => {})
    return value
  } catch (error) {
    await audit({ client: client?.label ?? 'MCP read-only client', sessionId: session.id, tool: requestedName, ok: false }).catch(() => {})
    throw error
  }
}
