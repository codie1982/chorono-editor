'use client'

import { useEffect, useRef, useState } from 'react'
import { layoutDirectedGraph } from '@/lib/core/graph/layoutDirectedGraph'
import { useGraphNavigation, type GraphCamera } from '@/components/graph/useGraphNavigation'
import { PARTICLE_NODE_KINDS, particleNodeDefinition } from '@/lib/particles/graph/ParticleNodeCatalog'
import type { ParticleGraphLink, ParticleGraphNode, ParticleNodeKind } from '@/lib/particles/graph'
import type { ParticleSimulationSource } from '@/lib/particles/simulation/ParticleSimulationSource'
import type { ParticleGraphEdit } from '@/lib/particles/simulation/ParticleGraphEditing'
import { particleNodeLabel } from './particleNodeLabel'

const action = 'min-h-11 rounded border border-gray-600 bg-gray-800 px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400'
interface Props {
  source: ParticleSimulationSource; edit: (edit: ParticleGraphEdit) => void
  selected: readonly string[]; select: (ids: readonly string[]) => void
  /** Use all space offered by a dock rather than a fixed-height embedded canvas. */
  fill?: boolean
  library?: boolean
}

/** Typed graph view. View camera/drag drafts are transient; each completed move, replacement connection or copy commits once. */
export function ParticleGraphEditor({ source, edit, selected, select, fill = false, library = false }: Props) {
  const clipboard = useRef<{ fragment: ParticleSimulationSource; ids: readonly string[] } | null>(null)
  const [canPaste, setCanPaste] = useState(false)
  const memory = useRef(new Map<string, GraphCamera>()).current
  const navigation = useGraphNavigation(memory, source.asset.id, 'particles.graph')
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState<ParticleNodeKind>('source.emitRate')
  const [wire, setWire] = useState<ParticleGraphLink['from'] | null>(null)
  const [draft, setDraft] = useState<Record<string, { x: number; y: number }>>({})
  const { nodes, links, spatialMode } = source.asset.topology
  const addKind = spatialMode !== 'plane2d' && kind === 'output.distanceToPoint' ? 'source.emitRate' : kind
  const query = search.toLowerCase()
  const matchingKinds = PARTICLE_NODE_KINDS.filter(candidate => {
    if (spatialMode !== 'plane2d' && candidate === 'output.distanceToPoint') return false
    const definition = particleNodeDefinition({ id: 'search', kind: candidate })
    return candidate === addKind || JSON.stringify({ kind: candidate, label: particleNodeLabel(candidate), ...definition }).toLowerCase().includes(query)
  })
  const position = (id: string) => draft[id] ?? source.asset.positions[id] ?? { x: Math.max(0, source.asset.topology.nodes.findIndex(node => node.id === id)) * 300, y: 40 }
  const cards = nodes.map(node => ({ id: node.id, ...position(node.id), width: 260, height: 52 + Math.max(particleNodeDefinition(node)?.inputs.length ?? 0, particleNodeDefinition(node)?.outputs.length ?? 0) * 44 }))
  // Fit once after the native panel's own styles and dimensions are ready.
  // Later node edits and resizes must leave a user-controlled camera alone.
  useEffect(() => {
    const host = navigation.viewport.current
    if (!library || !host || memory.has(source.asset.id) || !cards.length) return
    const observer = new ResizeObserver(() => {
      if (!host.clientWidth || !host.clientHeight) return
      observer.disconnect()
      if (!memory.has(source.asset.id)) navigation.fit(cards)
    })
    observer.observe(host)
    return () => observer.disconnect()
  }, [cards, library, memory, navigation, source.asset.id])
  /** Persist the complete arrangement as one editor undo step. */
  const autoLayout = () => {
    const definitions = new Map(nodes.map(node => [node.id, particleNodeDefinition(node)]))
    const positions = layoutDirectedGraph(cards, links.map(link => ({
      from: link.from.node, to: link.to.node,
      fromOrder: definitions.get(link.from.node)?.outputs.findIndex(port => port.id === link.from.port),
      toOrder: definitions.get(link.to.node)?.inputs.findIndex(port => port.id === link.to.port),
    })))
    edit({ kind: 'move', positions })
    navigation.fit(cards.map(card => ({ ...card, ...positions[card.id] })))
  }
  const duplicate = () => {
    const idMap = Object.fromEntries(selected.map(id => [id, crypto.randomUUID()]))
    edit({ kind: 'copy', ids: selected, idMap }); select(Object.values(idMap))
  }
  const copy = () => { clipboard.current = { fragment: structuredClone(source), ids: [...selected] }; setCanPaste(true) }
  const paste = () => { const data = clipboard.current; if (!data) return
    const idMap = Object.fromEntries(data.ids.map(id => [id, crypto.randomUUID()]))
    edit({ kind: 'paste', ...data, idMap }); select(Object.values(idMap))
  }
  const point = (endpoint: ParticleGraphLink['from'], output: boolean) => {
    const node = nodes.find(node => node.id === endpoint.node), definition = node && particleNodeDefinition(node)
    const index = (output ? definition?.outputs : definition?.inputs)?.findIndex(port => port.id === endpoint.port) ?? 0
    const p = position(endpoint.node)
    return { x: p.x + (output ? 260 : 0), y: p.y + 74 + Math.max(0, index) * 44 }
  }
  const groups = ['Sources', 'Initialize', 'Forces', 'Collision', 'Events', 'Output', 'Data']
  const family = (type: string) => type.startsWith('source.') ? 'Sources' : type.startsWith('state.') ? 'Initialize'
    : type.startsWith('field.') || type === 'solve.integrate' ? 'Forces' : type.startsWith('solve.') ? 'Collision'
      : type.startsWith('event.') ? 'Events' : type.startsWith('output.') ? 'Output' : 'Data'
  const create = (type: ParticleNodeKind) => {
    const id = crypto.randomUUID()
    edit({ kind: 'add', node: { id, kind: type }, position: { x: (40 - navigation.camera.x) / navigation.camera.zoom, y: (40 - navigation.camera.y) / navigation.camera.zoom } })
    select([id])
  }
  return <section aria-label="Particle node graph" className={fill ? 'flex min-h-0 min-w-0 flex-col bg-[var(--desktop-panel)]' : 'border-y border-gray-700'}>
    <div className={fill ? 'flex shrink-0 flex-wrap items-center gap-1 border-b border-[var(--desktop-line)] p-2' : 'flex flex-wrap gap-1 p-2'}>
      <input aria-label="Search nodes" className={`${action} ${fill ? 'min-w-0 flex-1 basis-36' : ''}`} placeholder={fill ? 'Filter node types' : 'Search node or socket type'} value={search} onChange={event => setSearch(event.target.value)} />
      <select aria-label="Node to add" className={action} value={addKind} onChange={event => setKind(event.target.value as ParticleNodeKind)}>
        {matchingKinds.map(kind => <option key={kind} value={kind}>{particleNodeLabel(kind)}</option>)}
      </select>
      <button className={action} onClick={() => create(addKind)}>Add node</button>
      <button className={action} onClick={() => navigation.fit(cards)}>Fit</button>
      <button className={action} disabled={!nodes.length} onClick={autoLayout}>Auto Layout</button>
      <button className={action} disabled={!selected.length} onClick={copy}>Copy</button>
      <button className={action} disabled={!canPaste} onClick={paste}>Paste</button>
      <button className={action} disabled={!selected.length} onClick={duplicate}>Duplicate</button>
      <button className={action} disabled={!selected.length} onClick={() => { edit({ kind: 'remove', ids: selected }); select([]) }}>Delete</button>
      <button className={action} onClick={() => { setWire(null); navigation.reset() }}>Reset view</button>
      {fill && <div role="group" aria-label="Graph zoom" className="inline-flex items-center gap-1">
        <button type="button" className={action} aria-label="Zoom graph out" onClick={() => navigation.zoom(.8)}>−</button>
        <span className="min-w-10 text-center text-xs tabular-nums text-[var(--desktop-muted)]">{Math.round(navigation.camera.zoom * 100)}%</span>
        <button type="button" className={action} aria-label="Zoom graph in" onClick={() => navigation.zoom(1.25)}>+</button>
      </div>}
    </div>
    <p className={fill ? 'shrink-0 px-2 py-1 text-xs text-[var(--desktop-muted)]' : 'px-2 text-xs text-gray-400'} role="status">
      {wire ? `Connect ${wire.port}: choose an input. Escape cancels. Shift adds a force to an explicit combination.`
        : fill ? 'Select an output, then an input. Drag to pan, scroll to zoom.' : 'Select an output, then an input. Delete on a focused input disconnects it. Copy/paste preserves scene bindings. Shift selects several nodes. Arrow keys move selected nodes.'}
    </p>
    <div className={library ? 'flex min-h-0 flex-1' : 'contents'}>
    {library && <aside aria-label="Node library" className="w-40 shrink-0 overflow-auto border-r border-gray-700 bg-[#111C2C] p-2">
      {groups.map(group => <div key={group}><h3 className="mb-1 mt-3 text-xs font-semibold text-sky-300">{group}</h3>
        {matchingKinds.filter(type => family(type) === group).map(type =>
          <button key={type} type="button" className="block min-h-8 w-full rounded px-1 text-left text-xs hover:bg-slate-700"
            onClick={() => create(type)}>{particleNodeLabel(type)}</button>)}</div>)}
    </aside>}
    <div ref={navigation.viewport} tabIndex={0} aria-label="Node canvas"
      className={`relative overflow-hidden bg-gray-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 ${fill ? 'min-h-0 flex-1 focus-visible:-outline-offset-2' : 'h-96'}`}
      onPointerDown={navigation.startPan} onFocusCapture={event => navigation.reveal(event.target as HTMLElement)}
      onKeyDown={event => {
        if (event.key === 'Escape' && wire) { event.stopPropagation(); setWire(null); return }
        if ((event.target as HTMLElement).closest('button, input, select')) return
        if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); edit({ kind: 'remove', ids: selected }); select([]) }
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'c') { event.preventDefault(); copy() }
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v') { event.preventDefault(); paste() }
        if (event.key.toLowerCase() === 'f') navigation.fit(cards.filter((_, index) => !selected.length || selected.includes(nodes[index].id)))
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicate() }
        const delta = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[event.key]
        if (delta) { event.preventDefault(); if (!selected.length) navigation.pan(delta[0], delta[1]); else edit({ kind: 'move', positions: Object.fromEntries(selected.map(id => [id, { x: position(id).x + delta[0], y: position(id).y + delta[1] }])) }) }
      }}>
      <div className="absolute origin-top-left" style={{ transform: `translate(${navigation.camera.x}px, ${navigation.camera.y}px) scale(${navigation.camera.zoom})` }}>
        <svg className="absolute overflow-visible pointer-events-none" width="1" height="1" aria-hidden>{links.map((link, index) => {
          const a = point(link.from, true), b = point(link.to, false)
          return <path key={index} d={`M${a.x},${a.y} C${a.x + 70},${a.y} ${b.x - 70},${b.y} ${b.x},${b.y}`} stroke="#60a5fa" fill="none" strokeWidth="2" />
        })}</svg>
        {nodes.map(node => {
          const definition = particleNodeDefinition(node)!, p = position(node.id)
          const label = particleNodeLabel(node.kind)
          return <article key={node.id} tabIndex={0} aria-label={label} aria-selected={selected.includes(node.id)} className={`absolute w-[260px] rounded border bg-gray-900 text-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 ${selected.includes(node.id) ? 'border-blue-400' : 'border-gray-600'}`} style={{ left: p.x, top: p.y }}
            onFocus={event => { if (event.target === event.currentTarget) select([node.id]) }}
            onClick={event => { if (event.target === event.currentTarget) select(event.shiftKey ? Array.from(new Set([...selected, node.id])) : [node.id]) }}>
            <div className="flex h-[52px] cursor-move items-center rounded-t bg-gray-800 px-2 text-xs font-semibold" onPointerDown={event => {
              if (event.button !== 0) return
              event.stopPropagation()
              const ids = selected.includes(node.id) ? selected : event.shiftKey ? [...selected, node.id] : [node.id]
              select(ids)
              const origin = Object.fromEntries(ids.map(id => [id, position(id)]))
              const moved = (delta: { x: number; y: number }) => Object.fromEntries(ids.map(id => [id, { x: origin[id].x + delta.x / navigation.camera.zoom, y: origin[id].y + delta.y / navigation.camera.zoom }]))
              navigation.start(event, delta => setDraft(moved(delta)), delta => { setDraft({}); if (delta) edit({ kind: 'move', positions: moved(delta) }) }, () => setDraft({}))
            }}>{label}</div>
            <div className="grid grid-cols-2">{[definition.inputs, definition.outputs].map((ports, side) => <div key={side}>{ports.map(port => <button key={port.id} className="flex h-11 w-full flex-col justify-center px-2 text-left text-[10px] hover:bg-blue-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400" aria-label={`${label} ${side ? 'output' : 'input'} ${port.id} ${port.type.kind} ${port.type.unit ?? ''} ${port.type.space ?? ''}`}
              title="Select output then input to connect; Delete disconnects a focused input"
              onKeyDown={event => { if (!side && ['Delete', 'Backspace'].includes(event.key)) { event.preventDefault(); event.stopPropagation(); edit({ kind: 'disconnect', target: { node: node.id, port: port.id } }) } }}
              onDoubleClick={() => { if (!side) edit({ kind: 'disconnect', target: { node: node.id, port: port.id } }) }}
              onClick={event => {
                if (side) setWire({ node: node.id, port: port.id })
                else if (wire) { edit({ kind: 'connect', link: { from: wire, to: { node: node.id, port: port.id } }, combine: event.shiftKey }); setWire(null) }
              }}><span>{side ? '◇' : '○'} {port.id}</span><span className="text-gray-400">{port.type.kind} {port.type.unit} {port.type.space}</span></button>)}</div>)}</div>
          </article>
        })}
      </div>
    </div>
    </div>
  </section>
}
