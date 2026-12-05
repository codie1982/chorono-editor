import { resolveInstanceLayer } from '@/lib/clone/InstanceResolver'
import type { MCPHost } from '../editor'
import type { JsonObject } from '../protocol'
import type { OutputScope } from '@/lib/export/resources'
import { outputBase64, outputUtf8 } from '@/lib/export/resources'
import { particleSessionForDocument } from '@/lib/particles/editor/ParticleDocumentSessions'
import { particleBakeForDocument } from '@/lib/particles/bake/ParticleBakeController'
import { validParticleSerial } from '@/lib/particles/inspection/ParticleMeasurementValidation'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { openParticleGeometryMeasurement } from '@/lib/particles/adapters/ParticleGeometryMeasurement'
import { editorResourceBudget } from '@/lib/resources/budget'

/** Host-only particle workflows borrow document owners. Source application uses the caller's authorized normal commit boundary; diagnostic/export buffers use its output lifetime. */
export async function executeParticleTool(
  method: string, args: JsonObject, host: MCPHost, scope: OutputScope, publish: (command: EditorCommand) => unknown,
  signal?: AbortSignal, assertCurrentSource?: () => void,
): Promise<unknown> {
  const scene = host.editor.getScene(), revision = host.editor.getRevision()
  const session = particleSessionForDocument(host.editor.getDocumentSignal())
  if (method === 'prepare_particle_bake' || method === 'get_particle_bake' || method === 'commit_particle_bake') {
    const bake = particleBakeForDocument(host.editor)
    if (args.jobId !== undefined && args.jobId !== bake.getSnapshot()?.id) throw new Error('Particle bake candidate changed. Review the current job.')
    if (method === 'prepare_particle_bake') bake.start(args.layerId, args.firstTick, args.lastTick, args.maxBytes)
    if (method === 'commit_particle_bake') await bake.commit(command => { publish(command) })
    if (args.operation === 'cancel') bake.cancel()
    if (args.operation === 'discard') bake.discard()
    const snapshot = bake.getSnapshot()
    return { revision: host.editor.getRevision(), bakeJob: snapshot ? { ...snapshot, jobId: snapshot.id, preview: undefined,
      range: snapshot.preview ? { firstTick: snapshot.preview.clip.firstTick, lastTick: snapshot.preview.clip.lastTick } : undefined,
      frame: args.tick === undefined ? undefined : snapshot.preview?.clip.frame(args.tick) } : null }
  }
  const raw = scene.layers.find(layer => layer.id === args.layerId)
  const layer = raw && resolveInstanceLayer(raw, scene.layers)
  if (!layer?.particleEmitter?.simulation) throw new Error('Particle simulation layer is missing')
  if (method === 'control_particle_capture') {
    if (args.operation === 'reset') session.reset(layer.id,
      layer.particleEmitter.mode === 'simulation' && layer.particleEmitter.playback?.enabled === true)
    if (args.operation === 'stop') session.stopCapture(layer.id)
    if (args.operation === 'start') {
      if (['startTick', 'endTick', 'maxBytes', 'maxEvents'].some(key => args[key] === undefined)) throw new Error('Capture requires explicit range, byte and event budgets')
      await session.prepareFrame(scene, layer, host.currentTimeMs, signal)
      // A script's authorization can expire during asynchronous preparation.
      // Validate it before replacing the previously recorded capture.
      assertCurrentSource?.()
      session.beginCapture(layer.id, { startTick: args.startTick, endTick: args.endTick, maxBytes: args.maxBytes, maxEvents: args.maxEvents })
    }
    return { revision, status: session.getStatus(layer.id) }
  }
  if (method === 'export_particle_capture') {
    const capture = session.capture(layer.id)
    if (!capture) throw new Error('No recorded particle capture')
    // CSV quoting/vector metadata and JSON encoding can expand retained text.
    const text = scope.own(Math.max(65536, capture.getStatus().bytes * 16), () => args.format === 'csv' ? capture.exportCsv() : capture.exportJson())
    const bytes = outputUtf8(scope, text.value)
    return { revision, format: args.format, extension: `.${args.format}`, status: capture.getStatus(), data: outputBase64(scope, bytes.value, 24 * 1024 ** 2, signal).value }
  }
  const recorded = args.recordedTick !== undefined
  if (args.particleId && !validParticleSerial(args.particleId)) throw new Error('Invalid uint64 decimal particle ID')
  if (method === 'measure_particle_geometry' && recorded && args.timeMs !== undefined)
    throw new Error('Choose live time or a recorded tick.')
  const frame = recorded ? session.capture(layer.id)?.frame(args.recordedTick) : await session.prepareFrame(scene, layer, args.timeMs ?? host.currentTimeMs, signal)
  if (!frame) return { revision, status: 'not-recorded', reason: 'Requested tick was not recorded' }
  if (method === 'measure_particle_geometry') {
    const result = { revision, identity: frame.identity, tick: frame.tick, timeSeconds: frame.timeSeconds, snapshotId: frame.snapshotId,
      particleId: args.particleId, target: args.target }
    const particle = frame.particles.find(item => item.particleId === args.particleId)
    if (!particle?.alive) return { ...result, status: particle ? 'not-alive' : 'not-present' }
    const probe = await openParticleGeometryMeasurement(scene, layer.id, frame.identity, args.target, recorded,
      editorResourceBudget, signal)
    try { return { ...result, status: 'found', measurement: probe.measure(particle, frame.timeSeconds) } }
    finally { probe.release() }
  }
  const offset = args.offset ?? 0, limit = args.limit ?? 50
  const particles = args.particleId ? frame.particles.filter(particle => particle.particleId === args.particleId) : frame.particles
  const events = args.particleId ? frame.events.filter(event => event.particleId === args.particleId) : frame.events
  const hits = args.particleId ? frame.hits.filter(hit => hit.particleId === args.particleId) : frame.hits
  return { revision, identity: frame.identity, tick: frame.tick, timeSeconds: frame.timeSeconds, snapshotId: frame.snapshotId,
    status: args.particleId && !particles.length ? 'not-present' : 'found', offset, limit,
    totals: { particles: particles.length, events: events.length, hits: hits.length },
    particles: particles.slice(offset, offset + limit), events: events.slice(offset, offset + limit), hits: hits.slice(offset, offset + limit),
    runtime: session.getStatus(layer.id) }
}
