import { describeParticleSchema } from './describeParticleSchema'
import { extra } from '../tools/extraTool'
const layerId = { type: 'string', minLength: 1, description: 'Existing particle simulation layer ID.' }
const tick = { type: 'integer', minimum: 0, maximum: 36000 }
/** Phase-one host workflows; normal graph source commands remain in ActionRegistry. */
export const PARTICLE_TOOLS = [
  extra('inspect_particle_simulation', 'Evaluate/read an exact fixed physics tick without changing source/history. IDs are uint64 decimal strings. Returns world/local SI state, events and hits with snapshot/generation metadata. Optional recordedTick reads capture, never fabricates a missing tick. Pagination affects display only.', {
    layerId, timeMs: { type: 'number', minimum: 0 }, recordedTick: tick, particleId: { type: 'string', pattern: '^[1-9][0-9]{0,19}$' },
    offset: { type: 'integer', minimum: 0, maximum: 1000000 }, limit: { type: 'integer', minimum: 1, maximum: 200 },
  }, ['layerId'], true),
  extra('control_particle_capture', 'Start/stop a bounded full tick diagnostic capture or reset the live generation. Start requires a ready live simulation and an explicit inclusive range and byte/event budgets. Runtime state stays outside scene/history. Capture stops at the last complete tick on overflow.', {
    layerId, operation: { enum: ['start', 'stop', 'reset'] }, startTick: tick, endTick: tick,
    maxBytes: { type: 'integer', minimum: 1, maximum: 67108864 }, maxEvents: { type: 'integer', minimum: 0, maximum: 1000000 },
  }, ['layerId', 'operation']),
  extra('export_particle_capture', 'Export the complete bounded diagnostic capture as JSON/CSV, including identity/time/units, all IDs/events/hits and explicit incomplete-range metadata. Does not create playback or a solver checkpoint. Returns base64 content.', { layerId, format: { enum: ['json', 'csv'] } }, ['layerId', 'format']),
  extra('prepare_particle_bake', 'Prepare one document-owned typed particle playback candidate through the common BakeService. Source/readToken binds the immutable source and accepted generation. Returns immediately; inspect get_particle_bake, then explicitly commit_particle_bake with a fresh source read. Previous applied playback is preserved.', {
    layerId, firstTick: tick, lastTick: tick, maxBytes: { type: 'integer', minimum: 1024, maximum: 33554432 },
  }, ['layerId']),
  extra('get_particle_bake', 'Read/control the document-owned particle bake candidate shared with the Particle and Jobs panels. Optional tick reads its complete solver-free preview. cancel/discard affect only unpublished work.', {
    operation: { enum: ['status', 'cancel', 'discard'] }, tick,
  }, []),
  extra('commit_particle_bake', 'Apply the reviewed current particle playback candidate as one undoable typed asset/binding transaction. Rejects stale source or accepted-generation conflicts. Requires a fresh get_scene readToken and expectedRevision.', {}, []),
].map(tool => ({ ...tool, inputSchema: describeParticleSchema(tool.inputSchema) }))
