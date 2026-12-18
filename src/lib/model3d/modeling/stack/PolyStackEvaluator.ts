import type { ModifierRecord } from '../../../modifiers/types'
import { ModifierStack } from '../../../modifiers/ModifierStack'
import { polyModifierRegistry } from './polyModifiers'
import { topologyFingerprint } from './contracts'
import type { PolyStackContext, PolyStage } from './polyStackSource'

interface Checkpoint { signature: string; value: PolyStage }
interface Entry { key: readonly unknown[]; source: PolyStage; steps: Checkpoint[]; bytes: number }

/** Owns a bounded CPU-only checkpoint cache over immutable authoring sources.
 * Base field references identify rest geometry/UV/slots/mask; canonical record
 * and output-attribute JSON identify each static stage. A changed prefix drops
 * all dependent checkpoints. Context has no clock, GPU or external dependency
 * in this profile. Failed computations never publish partial cache entries.
 * At most eight entries / 16 MiB conservative payload estimate are retained;
 * oversized results remain caller-owned and uncached. clear releases all refs. */
export class PolyStackEvaluator {
  private entries: Entry[] = []
  private bytes = 0

  /** Evaluate a source prefix using the shared domain-independent runner.
   * Every record validates even when disabled/cached. Returned CPU snapshots
   * are borrowed immutable values; callers must never change their buffers. */
  execute(key: readonly unknown[], makeSource: () => PolyStage, records: readonly ModifierRecord[], context: PolyStackContext,
    stopBefore = records.length): PolyStage {
    if (records.length > 32 || !Number.isInteger(stopBefore) || stopBefore < 0 || stopBefore > records.length) throw new Error('Invalid modifier stack prefix/budget.')
    const ids = new Set<string>()
    let skinned=false
    for (const record of records) {
      if (skinned && record.enabled && record.type === 'optimize') throw Error('Needs Rebind: move Mesh Optimize before Skin.')
      if (record.enabled && record.type === 'skin') skinned=true
      if (ids.has(record.id)) throw new Error('Duplicate modifier instance ID.')
      ids.add(record.id); polyModifierRegistry.create(record)
    }
    key = [...key, context.quality ?? 'viewport']
    const cached = this.entries.find(entry => entry.key.length === key.length && entry.key.every((value, i) => value === key[i]))
    const source = cached?.source ?? makeSource(), steps: Checkpoint[] = []
    const validateValue = (value: PolyStage) => {
      const vertices = new Set(value.mesh.vertices.map(vertex => vertex.id))
      if (value.mask?.some(id => !vertices.has(id))) throw new Error('Needs Rebind: selection mask vertex is missing.')
    }
    validateValue(source)
    let value = source, reusable = true
    for (let index = 0; index < stopBefore; index++) {
      const record = records[index], signature = JSON.stringify([record, context.outputs?.[record.id]])
      const previous = cached?.steps[index]
      reusable = reusable && previous?.signature === signature
      const before = value
      value = reusable ? previous!.value : new ModifierStack({ version: 1, source: value, modifiers: [record] }, polyModifierRegistry, { validateValue }).execute(context)
      if (before.restUvw && (!value.restUvw || before.mesh.faces !== value.mesh.faces
        && topologyFingerprint(value.mesh) !== before.restUvw.fingerprint)) {
        throw new Error('Move topology-changing modifiers before XYZ to UVW to retain its rest coordinate binding.')
      }
      steps.push({ signature, value })
    }
    // Prefix inspection can keep a compatible longer cached tail. It must not
    // replace a newer/different signature with an old result after a mutation.
    const kept = reusable && cached && cached.steps.length > steps.length ? cached.steps : steps
    const estimate = (stage: PolyStage) => stage.mesh.vertices.length * 96 + stage.mesh.halfEdges.length * 192
      + stage.uv.channels.reduce((sum, channel) => sum + Object.keys(channel.points).length * 96, 0) + (stage.faceDomain?.parents.size ?? 0) * 96
      + (stage.restUvw ? stage.restUvw.vertices.size * 96 + stage.restUvw.faces.size * 48 + stage.restUvw.fingerprint.length * 2 : 0)
    const bytes = estimate(source) + kept.reduce((sum, step) => sum + estimate(step.value) + step.signature.length * 2, 0)
    if (cached) { this.entries = this.entries.filter(entry => entry !== cached); this.bytes -= cached.bytes }
    if (bytes <= 16 * 1024 ** 2) {
      while (this.entries.length >= 8 || this.bytes + bytes > 16 * 1024 ** 2) this.bytes -= this.entries.pop()!.bytes
      this.entries.unshift({ key, source, steps: kept, bytes }); this.bytes += bytes
    }
    return value
  }

  /** Drop all CPU checkpoints. No scene data or renderer resource is owned. */
  clear(): void { this.entries = []; this.bytes = 0 }
}

export const polyStackEvaluator = new PolyStackEvaluator()
