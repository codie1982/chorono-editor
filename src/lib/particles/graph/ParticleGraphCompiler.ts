import { dependencyOrder } from '@/lib/core/graph/dependencyOrder'
import { particleNodeDefinition } from './ParticleNodeCatalog'
import { validateParticleGraphShape } from './ParticleGraphSchema'
import { PARTICLE_GRAPH_STAGES } from './ParticleGraphTypes'
import type { ParticleGraphDiagnostic, ParticleGraphTopology, ParticlePortType } from './ParticleGraphTypes'

export type ParticleGraphCompileResult =
  | { readonly ok: true; readonly nodeOrder: readonly string[]; readonly executable: false }
  | { readonly ok: false; readonly diagnostics: readonly ParticleGraphDiagnostic[] }

/** Versioned program policy; draft callers retain the original strict stage/socket contract. */
export interface ParticleProgramTopologyPolicy {
  readonly flexibleDataStages: true
  readonly combinedAccelerationInputs: readonly string[]
}

/** Exact dimensional compatibility; neither literal broadcast nor coordinate projection is implicit. */
export function sameParticlePortType(a: ParticlePortType, b: ParticlePortType): boolean {
  return a.kind === b.kind && a.unit === b.unit && a.space === b.space
}

/** Test explicit ordering in a bounded DAG without recursion or source mutation. */
export function particleGraphReaches(start: string, target: string, outgoing: ReadonlyMap<string, readonly string[]>): boolean {
  const pending = [start], visited = new Set<string>()
  while (pending.length) {
    const id = pending.pop()!
    if (id === target) return true
    if (visited.has(id)) continue
    visited.add(id)
    pending.push(...(outgoing.get(id) ?? []))
  }
  return false
}

/**
 * Stateless compiler front end for phase-one topology drafts (handbook v1.1 pp.16–19).
 * Validates unknown JSON, sockets, stages, DAG and ambiguous same-stage attribute writers.
 * Explicitly ordered writers may form a chain; two integrators still cannot own one system.
 * Equal-stage ready nodes use lexical stable IDs, via the existing Kahn dependency helper.
 * Returns owned ID/diagnostic arrays; input is borrowed read-only and no jobs/resources exist.
 * Success is NOT executable support: parameters, set/mask lineage, required input bindings,
 * solver kernels, geometry/backend capabilities and scene transactions belong to later gates.
 */
export class ParticleGraphCompiler {
  /** Compile a bounded topology or return structured diagnostics; never throws for invalid JSON values. */
  compile(value: unknown, policy?: ParticleProgramTopologyPolicy): ParticleGraphCompileResult {
    if (!validateParticleGraphShape(value)) return { ok: false, diagnostics: [{
      code: 'schema', message: `${validateParticleGraphShape.errors?.[0]?.instancePath || '/'}: ${validateParticleGraphShape.errors?.[0]?.message}`,
    }] }
    const graph: ParticleGraphTopology = value
    const diagnostics: ParticleGraphDiagnostic[] = []
    const nodes = new Map(graph.nodes.map(node => [node.id, node]))
    const definitions = new Map(graph.nodes.map(node => [node.id, particleNodeDefinition(node)!]))
    const seenIds = new Set<string>()
    for (const node of graph.nodes) {
      if (seenIds.has(node.id)) diagnostics.push({ code: 'duplicate-node', nodeId: node.id, message: 'Node IDs must be unique' })
      seenIds.add(node.id)
    }
    if (diagnostics.length) return { ok: false, diagnostics }
    const inputs = new Set<string>(), edges: [string, string][] = [], outgoing = new Map<string, string[]>()
    graph.links.forEach((link, linkIndex) => {
      const from = definitions.get(link.from.node), to = definitions.get(link.to.node)
      const output = from?.outputs.find(port => port.id === link.from.port)
      const input = to?.inputs.find(port => port.id === link.to.port)
      const location = { linkIndex, nodeId: link.to.node, portId: link.to.port }
      if (!output || !input) {
        diagnostics.push({ code: 'port', ...location, message: 'Missing node or socket, or invalid socket direction' })
        return
      }
      if (!sameParticlePortType(output.type, input.type)) diagnostics.push({ code: 'type', ...location, message: 'Socket kind, SI unit and coordinate space must match exactly' })
      const key = `${link.to.node}:${link.to.port}`
      const combines = policy?.combinedAccelerationInputs.includes(link.to.node) && nodes.get(link.to.node)?.kind === 'solve.integrate' && link.to.port === 'acceleration'
      if (inputs.has(key) && !combines) diagnostics.push({ code: 'input-writer', ...location, message: 'An input accepts only one connection; combine explicitly' })
      inputs.add(key)
      if (!policy && PARTICLE_GRAPH_STAGES.indexOf(from!.stage) > PARTICLE_GRAPH_STAGES.indexOf(to!.stage)) {
        diagnostics.push({ code: 'stage', ...location, message: 'Same-tick data cannot flow backwards across solver stages; spawn requests belong to the next tick' })
      }
      edges.push([link.from.node, link.to.node])
      outgoing.set(link.from.node, [...(outgoing.get(link.from.node) ?? []), link.to.node])
    })
    if (diagnostics.length) return { ok: false, diagnostics }
    // Lexical ID order makes serialization/card order irrelevant. Standard sort is sufficient.
    const ids = Array.from(nodes.keys()).sort()
    edges.sort(([a, b], [c, d]) => a < c ? -1 : a > c ? 1 : b < d ? -1 : b > d ? 1 : 0)
    const dag = dependencyOrder(ids, edges)
    if (dag.blocked.size) return { ok: false, diagnostics: Array.from(dag.blocked).sort().map(nodeId => ({
      code: 'cycle', nodeId, message: 'Same-tick cycle or dependency blocked by a cycle',
    })) }
    const stageOrder = policy ? ['data', 'birth', 'initialize', 'field', 'selection', 'integrate', 'query', 'resolve', 'death', 'events', 'output'] as const : PARTICLE_GRAPH_STAGES
    const stages = new Map<string, number>()
    for (const id of dag.order) {
      const node = nodes.get(id)!, base = stageOrder.indexOf(definitions.get(id)!.stage)
      const incoming = edges.filter(([, target]) => target === id).map(([source]) => stages.get(source)!)
      const flexible = policy && (node.kind.startsWith('data.') || node.kind === 'state.readAttribute' || node.kind.startsWith('select.') || node.kind === 'event.filter')
      const earliest = Math.max(flexible ? 0 : base, ...incoming)
      if (earliest > base && !flexible) diagnostics.push({ code: 'stage', nodeId: id, message: 'Dependency requires data after this solver stage' })
      stages.set(id, earliest)
    }
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = definitions.get(ids[i])!, b = definitions.get(ids[j])!
      if (stages.get(ids[i]) !== stages.get(ids[j]) || !a.writes.some(attribute => b.writes.includes(attribute))) continue
      const doubleIntegrator = nodes.get(ids[i])!.kind === 'solve.integrate' && nodes.get(ids[j])!.kind === 'solve.integrate'
      if (doubleIntegrator || !particleGraphReaches(ids[i], ids[j], outgoing) && !particleGraphReaches(ids[j], ids[i], outgoing)) {
        diagnostics.push({ code: 'attribute-writer', nodeId: ids[j], message: `Conflicting ${a.stage} attribute ownership with ${ids[i]}` })
      }
    }
    if (diagnostics.length) return { ok: false, diagnostics }
    // Enforce stage boundaries without a quadratic set of synthetic dependency edges.
    const nodeOrder = stageOrder.flatMap((_, stage) => dag.order.filter(id => stages.get(id) === stage))
    return { ok: true, nodeOrder, executable: false }
  }
}
