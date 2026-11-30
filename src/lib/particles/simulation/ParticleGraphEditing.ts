import type { Layer } from '@/lib/types'
import { ParticleGraphCompiler } from '../graph'
import type { ParticleGraphLink, ParticleGraphNode, ParticleNodeKind } from '../graph'
import { defaultParticleParameters } from './ParticleParameterSchema'
import { assertParticleSimulationDraft } from './ParticleProgramCompiler'
import type { ParticleNodeParameters, ParticleSimulationSource } from './ParticleSimulationSource'

export type ParticleGraphEdit =
  | { readonly kind: 'add'; readonly node: ParticleGraphNode; readonly position: { x: number; y: number } }
  | { readonly kind: 'remove'; readonly ids: readonly string[] }
  | { readonly kind: 'connect'; readonly link: ParticleGraphLink; readonly combine?: boolean }
  | { readonly kind: 'disconnect'; readonly target: ParticleGraphLink['to'] }
  | { readonly kind: 'parameters'; readonly nodeId: string; readonly patch: ParticleNodeParameters }
  | { readonly kind: 'types'; readonly nodeId: string; readonly types: ParticleGraphNode['types'] }
  | { readonly kind: 'move'; readonly positions: Readonly<Record<string, { x: number; y: number }>> }
  | { readonly kind: 'paste'; readonly fragment: ParticleSimulationSource; readonly ids: readonly string[]; readonly idMap: Readonly<Record<string, string>> }
  | { readonly kind: 'copy'; readonly ids: readonly string[]; readonly idMap: Readonly<Record<string, string>> }

/**
 * Pure graph transaction shared by native UI/MCP commands. Owns copied source
 * data; a connection replaces its previous writer atomically, and invalid
 * types/cycles preserve the caller's original graph. Incomplete drafts remain
 * editable and serializable; execution validation is a separate operation.
 */
export function editParticleGraph(source: ParticleSimulationSource, edit: ParticleGraphEdit): ParticleSimulationSource {
  const asset = structuredClone(source.asset), graph = asset.topology
  let nodes = [...graph.nodes], links = [...graph.links], parameters = { ...asset.parameters }, positions = { ...asset.positions }
  switch (edit.kind) {
    case 'add':
      if (nodes.some(node => node.id === edit.node.id)) throw new Error('Duplicate particle node ID')
      nodes.push(structuredClone(edit.node)); positions[edit.node.id] = { ...edit.position }
      parameters[edit.node.id] = defaultParticleParameters(edit.node.kind as ParticleNodeKind, graph.spatialMode === 'plane2d' ? 2 : 3)
      break
    case 'remove':
      nodes = nodes.filter(node => !edit.ids.includes(node.id)); links = links.filter(link => !edit.ids.includes(link.from.node) && !edit.ids.includes(link.to.node))
      edit.ids.forEach(id => { delete parameters[id]; delete positions[id] }); break
    case 'connect': {
      if (!edit.combine) links = links.filter(link => link.to.node !== edit.link.to.node || link.to.port !== edit.link.to.port)
      if (!links.some(link => link.from.node === edit.link.from.node && link.from.port === edit.link.from.port
        && link.to.node === edit.link.to.node && link.to.port === edit.link.to.port)) links.push(structuredClone(edit.link))
      break
    }
    case 'disconnect': links = links.filter(link => link.to.node !== edit.target.node || link.to.port !== edit.target.port); break
    case 'parameters':
      if (!nodes.some(node => node.id === edit.nodeId)) throw new Error('Particle node does not exist')
      parameters[edit.nodeId] = { ...parameters[edit.nodeId], ...structuredClone(edit.patch) }; break
    case 'types': {
      if (!nodes.some(node => node.id === edit.nodeId)) throw new Error('Particle node does not exist')
      nodes = nodes.map(node => node.id === edit.nodeId ? { ...node, types: structuredClone(edit.types) } : node)
      const node = nodes.find(node => node.id === edit.nodeId)!
      if (node.kind === 'state.writeAttribute') {
        const vector = ['position', 'velocity'].includes(edit.types?.attribute ?? 'position')
        if (vector !== Array.isArray(parameters[node.id]?.value)) parameters[node.id] = { ...parameters[node.id], value: vector ? graph.spatialMode === 'plane2d' ? [0, 0] : [0, 0, 0] : 0 }
      }
      break
    }
    case 'move': positions = { ...positions, ...structuredClone(edit.positions) }; break
    case 'paste': case 'copy': {
      if (edit.kind === 'paste') {
        assertParticleSimulationDraft(edit.fragment)
        if (edit.fragment.asset.topology.spatialMode !== graph.spatialMode) throw new Error('Particle paste requires matching spatial dimensions')
      }
      const origin = edit.kind === 'paste' ? edit.fragment.asset : asset
      const selected = origin.topology.nodes.filter(node => edit.ids.includes(node.id)), existing = new Set(nodes.map(node => node.id))
      for (const node of selected) {
        const id = edit.idMap[node.id]
        if (!id || existing.has(id)) throw new Error('Particle copy needs fresh unique IDs')
        existing.add(id); nodes.push({ ...structuredClone(node), id }); parameters[id] = structuredClone(origin.parameters[node.id] ?? {})
        positions[id] = { x: (origin.positions[node.id]?.x ?? 0) + 40, y: (origin.positions[node.id]?.y ?? 0) + 40 }
      }
      links.push(...origin.topology.links.filter(link => edit.ids.includes(link.from.node) && edit.ids.includes(link.to.node)).map(link => ({
        from: { ...link.from, node: edit.idMap[link.from.node] }, to: { ...link.to, node: edit.idMap[link.to.node] },
      })))
      break
    }
  }
  const next = { ...source, asset: { ...asset, topology: { ...graph, nodes, links }, parameters, positions } }
  assertParticleSimulationDraft(next)
  if (edit.kind === 'connect') {
    const result = new ParticleGraphCompiler().compile(next.asset.topology, { flexibleDataStages: true,
      combinedAccelerationInputs: nodes.filter(node => node.kind === 'solve.integrate' && parameters[node.id]?.fieldCombine).map(node => node.id) })
    if (!result.ok && result.diagnostics.some(d => d.code !== 'attribute-writer')) throw new Error(result.diagnostics.map(d => d.message).join('; '))
  }
  return next
}

/** Attach an owned editable program through the existing layer/history command path. */
export function withParticleSimulation(layer: Layer, source: ParticleSimulationSource): Layer {
  if (layer.type !== 'particleEmitter' || !layer.particleEmitter) throw new Error('Select a particle emitter first')
  assertParticleSimulationDraft(source)
  return { ...layer, particleEmitter: { ...layer.particleEmitter, mode: 'simulation', simulation: structuredClone(source) } }
}
