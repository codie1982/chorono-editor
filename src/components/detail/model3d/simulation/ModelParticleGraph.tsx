'use client'

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { layoutDirectedGraph } from '@/lib/core/graph/layoutDirectedGraph'
import { useGraphNavigation, type GraphCamera, type GraphPoint } from '@/components/graph/useGraphNavigation'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { particleNodeDefinition, sameParticlePortType, type ParticleGraphLink, type ParticleNodeKind, type ParticlePort } from '@/lib/particles/graph'
import type { ParticleSimulationSource } from '@/lib/particles/simulation/ParticleSimulationSource'
import type { ModelEmitterBindings, ModelParticleSourceKind } from '@/lib/model3d/simulation/modelEmitterSource'
import type { ParticleGraphEdit } from '@/lib/particles/simulation/ParticleGraphEditing'
import { ParticleHint } from './ModelParticleAction'
import { ModelParticleGraphToolbar, particleNodeIcons, type ParticleMenuAnchor } from './ModelParticleGraphToolbar'
import { particleNodePresentation, particlePortDetails, particlePortLabel } from './particleNodePresentation'
import styles from './ModelParticleGraph.module.css'

type Endpoint = ParticleGraphLink['from']
type Direction = 'input' | 'output'
const cardWidth = 272, headerHeight = 48, rowHeight = 44, socketInset = 9
const arrows: Record<string, [number, number] | undefined> = {
  ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10],
}

export type AddParticleGraphSource = (node: { id: string; kind: ModelParticleSourceKind }, position: GraphPoint) => string | undefined

interface Props {
  cameraKey: string
  cameras: Map<string, GraphCamera>
  source: ParticleSimulationSource
  /** Apply one source command and return an error message if the host rejected it. */
  edit: (edit: ParticleGraphEdit, copiedBindings?: ModelEmitterBindings) => string | undefined
  addSource: AddParticleGraphSource
  emitterBindings?: ModelEmitterBindings
  selected: readonly string[]
  select(ids: readonly string[]): void
  disabled?: boolean
}

/** Render the source's typed ports and links. The parent stores each camera
 * under its system ID. Menus and in-flight gestures belong to this tab only. */
export function ModelParticleGraph({ cameraKey, cameras, source, edit, addSource, emitterBindings, selected, select, disabled = false }: Props) {
  const clipboard = useRef<{ fragment: ParticleSimulationSource; ids: readonly string[]; bindings?: ModelEmitterBindings } | null>(null)
  const [canPaste, setCanPaste] = useState(false)
  const nav = useGraphNavigation(cameras, cameraKey, 'particles.graph')
  const [menu, setMenu] = useState<ParticleMenuAnchor>()
  const [wire, setWire] = useState<Endpoint>()
  const [preview, setPreview] = useState<GraphPoint>()
  const [dragTarget, setDragTarget] = useState<Endpoint>()
  const [message, setMessage] = useState('')
  const [draft, setDraft] = useState<Record<string, GraphPoint>>({})
  const consumedClick = useRef(false)
  const { nodes, links } = source.asset.topology
  const definitions = new Map(nodes.map(node => [node.id, particleNodeDefinition(node)!]))
  const position = (id: string) => draft[id] ?? source.asset.positions[id] ?? { x: Math.max(0, nodes.findIndex(node => node.id === id)) * 300, y: 40 }
  const cards = nodes.map(node => {
    const { inputs, outputs } = definitions.get(node.id)!
    return { id: node.id, ...position(node.id), width: cardWidth, height: headerHeight + Math.max(inputs.length, outputs.length) * rowHeight }
  })
  /** Lay out typed nodes in one move through the owning emitter transaction. */
  const autoLayout = () => {
    const positions = layoutDirectedGraph(cards, links.map(link => ({
      from: link.from.node, to: link.to.node,
      fromOrder: definitions.get(link.from.node)?.outputs.findIndex(port => port.id === link.from.port),
      toOrder: definitions.get(link.to.node)?.inputs.findIndex(port => port.id === link.to.port),
    })))
    if (run({ kind: 'move', positions })) nav.fit(cards.map(card => ({ ...card, ...positions[card.id] })))
  }
  const output = wire && definitions.get(wire.node)?.outputs.find(port => port.id === wire.port)
  const pending = output ? wire : undefined
  const current = useRef({ edit, disabled })
  current.current = { edit, disabled }

  useEffect(() => {
    if (disabled) { setMenu(undefined); setWire(undefined); setPreview(undefined); setDragTarget(undefined) }
  }, [disabled])

  /** Transform a pointer or viewport center back into the graph coordinates persisted with a node. */
  const graphPoint = (x: number, y: number): GraphPoint => {
    const bounds = nav.viewport.current!.getBoundingClientRect(), camera = nav.current.current
    return { x: (x - bounds.left - camera.x) / camera.zoom, y: (y - bounds.top - camera.y) / camera.zoom }
  }
  /** Port anchors share the card dimensions and row indices used by their actual buttons. */
  const point = (endpoint: Endpoint, direction: Direction): GraphPoint | undefined => {
    const definition = definitions.get(endpoint.node)
    const index = (direction === 'output' ? definition?.outputs : definition?.inputs)?.findIndex(port => port.id === endpoint.port) ?? -1
    if (index < 0) return undefined
    const p = position(endpoint.node)
    return {
      x: p.x + (direction === 'output' ? cardWidth - socketInset : socketInset),
      y: p.y + headerHeight + (index + .5) * rowHeight,
    }
  }

  /** Emit one history transaction and keep graph diagnostics beside the initiating gesture. */
  const run = (operation: ParticleGraphEdit, bindings?: ModelEmitterBindings) => {
    if (current.current.disabled) return false
    const error = current.current.edit(operation, bindings)
    setMessage(error ?? '')
    return !error
  }
  const copy = () => {
    if (!selected.length) return
    clipboard.current = { fragment: structuredClone(source), ids: [...selected], bindings: structuredClone(emitterBindings) }
    setCanPaste(true)
  }
  const duplicate = () => {
    if (!selected.length) return
    const idMap = Object.fromEntries(selected.map(id => [id, crypto.randomUUID()]))
    if (run({ kind: 'copy', ids: selected, idMap })) select(Object.values(idMap))
  }
  const paste = () => {
    const data = clipboard.current
    if (!data) return
    const idMap = Object.fromEntries(data.ids.map(id => [id, crypto.randomUUID()]))
    if (run({ kind: 'paste', fragment: data.fragment, ids: data.ids, idMap }, data.bindings)) select(Object.values(idMap))
  }
  const remove = () => {
    if (selected.length && run({ kind: 'remove', ids: selected })) { select([]); setWire(undefined) }
  }

  /** Keep the insertion point independent from menu placement or focus changes. */
  const openMenu = (x: number, y: number, position: GraphPoint, returnFocus?: HTMLElement, scope: ParticleMenuAnchor['scope'] = 'nodes') => {
    if (disabled) return
    setWire(undefined); setPreview(undefined); setDragTarget(undefined); setMessage('')
    setMenu({ x, y, position, returnFocus, scope })
  }
  const openFromToolbar = (anchor: HTMLElement, scope?: ParticleMenuAnchor['scope']) => {
    const bounds = anchor.getBoundingClientRect(), view = nav.viewport.current!.getBoundingClientRect()
    openMenu(bounds.left, bounds.bottom, graphPoint(view.left + view.width / 2, view.top + view.height / 2), anchor, scope)
  }
  const closeMenu = () => {
    const focus = menu?.returnFocus
    if (focus?.isConnected && menu && (focus === nav.viewport.current || focus.ownerDocument.activeElement?.closest('[data-context-menu]'))) {
      focus.focus({ preventScroll: true })
    }
    setMenu(undefined)
  }
  const add = (kind: ParticleNodeKind, anchor: ParticleMenuAnchor) => {
    const id = crypto.randomUUID()
    if (run({ kind: 'add', node: { id, kind }, position: anchor.position })) select([id])
  }
  /** Place an auto-wired source near the graph center, clear of existing cards.
   * Repeated adds start from the same anchor and find the next open row. */
  const addConnectedSource = (kind: ModelParticleSourceKind, anchor: ParticleMenuAnchor) => {
    const node = { id: crypto.randomUUID(), kind }
    const definition = particleNodeDefinition(node)!
    const height = headerHeight + Math.max(definition.inputs.length, definition.outputs.length) * rowHeight
    const x = anchor.position.x - cardWidth / 2
    let y = anchor.position.y - height / 2
    const overlaps = (card: typeof cards[number]) => x < card.x + card.width + 8 && x + cardWidth + 8 > card.x
      && y < card.y + card.height + 8 && y + height + 8 > card.y
    let blocking = cards.find(overlaps)
    while (blocking) {
      y = blocking.y + blocking.height + 8
      blocking = cards.find(overlaps)
    }
    const error = addSource(node, { x, y })
    setMessage(error ?? '')
    if (!error) {
      select([node.id])
      nav.fit([{ x, y, width: cardWidth, height }], nav.camera.zoom)
    }
  }
  const sameEndpoint = (a: Endpoint | undefined, b: Endpoint) => a?.node === b.node && a.port === b.port

  /** Route click, keyboard and native pointer release through the same typed command. */
  const connect = (from: Endpoint, to: Endpoint, combine: boolean) => {
    return run({ kind: 'connect', link: { from, to }, combine })
  }

  /** Hit-test in the owning document because pointer capture keeps the output as the event target. */
  const inputAt = (x: number, y: number): Endpoint | undefined => {
    const viewport = nav.viewport.current
    const hit = viewport?.ownerDocument.elementFromPoint(x, y)?.closest<HTMLElement>('[data-graph-input]')
    if (!hit || !viewport?.contains(hit) || !hit.dataset.node || !hit.dataset.graphInput) return undefined
    return { node: hit.dataset.node, port: hit.dataset.graphInput }
  }

  /** Preview only while dragging. A real release commits once or cancels without changing the source. */
  const startWire = (event: PointerEvent<HTMLButtonElement>, from: Endpoint) => {
    if (disabled || event.button !== 0 || event.ctrlKey) return
    event.stopPropagation()
    consumedClick.current = false
    const { clientX, clientY } = event
    nav.start(event, delta => {
      const x = clientX + delta.x, y = clientY + delta.y
      setWire(from); setPreview(graphPoint(x, y)); setDragTarget(inputAt(x, y))
    }, (delta, sample) => {
      if (!delta) return
      consumedClick.current = true
      const to = inputAt(sample.clientX, sample.clientY)
      if (to) connect(from, to, sample.shiftKey)
      setWire(undefined); setPreview(undefined); setDragTarget(undefined)
    }, () => {
      consumedClick.current = true
      setWire(undefined); setPreview(undefined); setDragTarget(undefined)
    })
  }

  /** Each socket is a separate button and announces direction, signature, and current connection state. */
  const renderPort = (node: string, port: ParticlePort, direction: Direction) => {
    const endpoint = { node, port: port.id }, isOutput = direction === 'output'
    const name = particlePortLabel(port.id), detail = particlePortDetails(port.type)
    const linked = links.some(link => sameEndpoint(isOutput ? link.from : link.to, endpoint))
    const pressed = isOutput && sameEndpoint(pending, endpoint)
    const compatible = !isOutput && !!output && pending?.node !== node && sameParticlePortType(output.type, port.type)
    const active = pressed || sameEndpoint(dragTarget, endpoint)
    const hint = `${detail}. ${linked ? 'Connected. ' : ''}${isOutput ? 'Drag to an input or select this output first.' : 'Select to connect a pending output. Delete disconnects this input.'}`
    return <ParticleHint text={hint} key={port.id} className={styles.portHint}>{descriptionId =>
      <button type="button" className={styles.port} disabled={disabled} aria-label={`${direction === 'input' ? 'Input' : 'Output'} ${name}`}
        aria-describedby={descriptionId} aria-pressed={isOutput ? pressed : undefined} data-direction={direction}
        data-graph-input={isOutput ? undefined : port.id} data-node={node}
        data-linked={linked} data-active={active} data-compatible={compatible}
        onPointerDown={isOutput ? event => startWire(event, endpoint) : undefined}
        onClick={event => {
          if (isOutput) {
            if (consumedClick.current && event.detail !== 0) { consumedClick.current = false; return }
            setWire(endpoint); setMessage('')
          } else if (pending && connect(pending, endpoint, event.shiftKey)) setWire(undefined)
        }}
        onKeyDown={event => {
          if (isOutput || !linked || !['Delete', 'Backspace'].includes(event.key)) return
          event.preventDefault(); event.stopPropagation(); run({ kind: 'disconnect', target: endpoint })
        }}
        onDoubleClick={() => { if (!isOutput && linked && !pending) run({ kind: 'disconnect', target: endpoint }) }}>
        <span className={styles.socket} aria-hidden="true" />
        <span>{name}</span><small>{detail}</small>
      </button>}
    </ParticleHint>
  }

  const cable = (a: GraphPoint, b: GraphPoint) => {
    const handle = Math.max(30, Math.min(100, Math.abs(b.x - a.x) / 2))
    return `M ${a.x} ${a.y} C ${a.x + handle} ${a.y}, ${b.x - handle} ${b.y}, ${b.x} ${b.y}`
  }
  const previewStart = pending && point(pending, 'output')
  const layout = {
    '--graph-card-width': `${cardWidth}px`, '--graph-header-height': `${headerHeight}px`, '--graph-row-height': `${rowHeight}px`,
    '--graph-position': `${nav.camera.x}px ${nav.camera.y}px`,
  } as CSSProperties
  return <section aria-label="Particle node graph" className={styles.graph} style={layout}>
    <ModelParticleGraphToolbar menu={menu} nodeCount={nodes.length} disabled={disabled}
      open={openFromToolbar} close={closeMenu} add={add} addSource={addConnectedSource} zoom={Math.round(nav.camera.zoom * 100)}
      actions={[
        { icon: 'grid', label: 'Auto Layout', hint: 'Arrange connected nodes and stack unconnected nodes at the right.', disabled: disabled || !nodes.length, onClick: autoLayout },
        { icon: 'fit', label: 'Fit Graph', hint: 'Fit the full graph in the visible canvas.', onClick: () => nav.fit(cards) },
        { icon: 'copy', label: 'Copy Nodes', hint: 'Copy the selection, including connections between selected nodes.', disabled: disabled || !selected.length, onClick: copy },
        { icon: 'file', label: 'Paste Nodes', hint: 'Paste copied nodes into this graph.', disabled: disabled || !canPaste, onClick: paste },
        { icon: 'layers', label: 'Duplicate Nodes', hint: 'Duplicate the selected nodes and their shared connections.', disabled: disabled || !selected.length, onClick: duplicate },
        { icon: 'trash', label: 'Delete Nodes', hint: 'Remove the selected nodes and their connections.', disabled: disabled || !selected.length, onClick: remove },
        { icon: 'refresh', label: 'Reset Graph View', hint: 'Reset graph pan and zoom.', onClick: () => { setWire(undefined); nav.reset() } },
        { icon: 'minus', label: 'Zoom Graph Out', hint: 'Show more of the graph.', onClick: () => nav.zoom(.8) },
        { icon: 'plus', label: 'Zoom Graph In', hint: 'Enlarge nodes and ports.', onClick: () => nav.zoom(1.25) },
      ]} />
    <p className={styles.status} role="status" data-error={!!message}>
      {message || (pending ? `Connect ${particlePortLabel(pending.port)}: choose an input. Esc cancels.`
        : 'Right-click to add a node. Drag between ports or select an output, then an input.')}
    </p>
    <div ref={nav.viewport} className={styles.viewport} tabIndex={0} role="group" aria-label="Node canvas" data-panning={nav.panning} data-particle-wiring={!!pending}
      onPointerDown={nav.startPan} onAuxClick={event => { if (event.button === 1) event.preventDefault() }}
      onFocusCapture={event => nav.reveal(event.target)}
      onContextMenu={event => {
        event.preventDefault(); event.stopPropagation()
        if ((event.target as HTMLElement).closest('article')) return
        openMenu(event.clientX, event.clientY, graphPoint(event.clientX, event.clientY))
      }}
      onKeyDown={event => {
        if (event.defaultPrevented) return
        if (event.key === 'Escape' && pending) { event.preventDefault(); event.stopPropagation(); setWire(undefined); setMessage(''); return }
        if (disabled || event.target !== event.currentTarget && !(event.target as HTMLElement).dataset.particleNode) return
        if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') {
          const bounds = event.currentTarget.getBoundingClientRect(), x = bounds.left + bounds.width / 2, y = bounds.top + bounds.height / 2
          event.preventDefault(); event.stopPropagation(); openMenu(x, y, graphPoint(x, y), event.target as HTMLElement)
          return
        }
        const shortcut = event.metaKey || event.ctrlKey
        const key = event.key.toLowerCase(), delta = arrows[event.key]
        if (event.key === 'Delete' || event.key === 'Backspace') remove()
        else if (shortcut && key === 'c') copy()
        else if (shortcut && key === 'v') paste()
        else if (shortcut && key === 'd') duplicate()
        else if (key === 'f') nav.fit(cards.filter((_, index) => !selected.length || selected.includes(nodes[index].id)))
        else if (delta && !selected.length) nav.pan(delta[0], delta[1])
        else if (delta) run({ kind: 'move', positions: Object.fromEntries(selected.map(id => [id, { x: position(id).x + delta[0], y: position(id).y + delta[1] }])) })
        else return
        event.preventDefault(); event.stopPropagation()
      }}>
      <div className={styles.canvas} style={{ transform: `translate(${nav.camera.x}px, ${nav.camera.y}px) scale(${nav.camera.zoom})` }}>
        <svg className={styles.wires} aria-hidden="true" width="1" height="1">
          {links.map(link => {
            const a = point(link.from, 'output'), b = point(link.to, 'input')
            return a && b && <path key={`${link.from.node}:${link.from.port}:${link.to.node}:${link.to.port}`}
              data-graph-link={`${link.from.node}:${link.from.port} → ${link.to.node}:${link.to.port}`}
              d={cable(a, b)} stroke="var(--graph-focus)" fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          })}
          {previewStart && preview && <path d={cable(previewStart, preview)} stroke="var(--graph-focus)" fill="none"
            strokeDasharray="5 4" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
        </svg>
        {nodes.map(node => {
          const [title, group, description] = particleNodePresentation[node.kind as ParticleNodeKind]
          const { inputs, outputs } = definitions.get(node.id)!, at = position(node.id)
          const isSelected = selected.includes(node.id)
          return <article key={node.id} aria-label={title} data-node-id={node.id} data-node-kind={node.kind} data-selected={isSelected}
            className={styles.card} style={{ left: at.x, top: at.y }}>
            <ParticleHint text={description} className={styles.portHint}>{descriptionId =>
              <button type="button" className={styles.heading} data-particle-node={node.id} disabled={disabled}
                aria-pressed={isSelected} aria-describedby={descriptionId}
                onClick={event => {
                  if (event.detail === 0) select(event.shiftKey ? Array.from(new Set([...selected, node.id])) : [node.id])
                }}
                onPointerDown={event => {
                  if (disabled || event.button !== 0 || event.ctrlKey) return
                  event.stopPropagation()
                  const ids = isSelected ? selected : event.shiftKey ? [...selected, node.id] : [node.id]
                  select(ids)
                  const origin = Object.fromEntries(ids.map(id => [id, position(id)])), zoom = nav.current.current.zoom
                  const moved = (delta: GraphPoint) => Object.fromEntries(ids.map(id => [id, { x: origin[id].x + delta.x / zoom, y: origin[id].y + delta.y / zoom }]))
                  nav.start(event, delta => setDraft(moved(delta)), delta => {
                    setDraft({}); if (delta) run({ kind: 'move', positions: moved(delta) })
                  }, () => setDraft({}))
                }}><WelcomeIcon size={16} name={particleNodeIcons[group]} />{title}</button>}
            </ParticleHint>
            <div className={styles.ports}>
              <div>{inputs.map(port => renderPort(node.id, port, 'input'))}</div>
              <div>{outputs.map(port => renderPort(node.id, port, 'output'))}</div>
            </div>
          </article>
        })}
      </div>
    </div>
  </section>
}
