'use client'

import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { layoutDirectedGraph } from '@/lib/core/graph/layoutDirectedGraph'
import { encodeMaterialColor } from '@/lib/model3d/material/materialColor'
import type { evaluateMaterialGraph } from '@/lib/model3d/material/evaluateMaterialGraph'
import type { evaluateMaterialTextureGraph } from '@/lib/model3d/material/evaluateMaterialTextureGraph'
import { MATERIAL_GRAPH_POSITION_LIMIT, MAX_MATERIAL_GRAPH_NODES, SURFACE_PORTS, materialGraphPorts, materialNodeKind, sameMaterialPort, type MaterialGraph, type MaterialGraphKind, type MaterialGraphNode, type MaterialGraphPoint, type MaterialPort, type MaterialPortRef, type MaterialTexturePortId } from '@/lib/model3d/material/materialGraph'
import type { ModelTextureStackBinding } from '@/lib/model3d/texture/modelTextureStackBinding'
import type { Model3DResource } from '@/lib/model3d/types'
import ContextMenu, { type MenuItem } from '@/components/ui/ContextMenu'
import type { ModelTextureInputSpec } from '../texture/ModelTextureInput'
import { MATERIAL_NODE_CATALOG, MATERIAL_NODE_TRANSFER, readMaterialNodeRequest, type AddMaterialNode, type MaterialEndpoint } from './materialNodeCreation'
import { useMaterialGraphGeometry } from './useMaterialGraphGeometry'
import { useMaterialGraphNavigation, type MaterialGraphCamera } from './useMaterialGraphNavigation'
import { materialCablePath, materialSocketKey as socketKey, useMaterialWireGesture } from './useMaterialWireGesture'
import { MaterialInlineValue, type MaterialInlineValues } from './MaterialInlineValue'
import { MaterialGraphTexturePreview } from './MaterialGraphTexturePreview'
import { MaterialNodePicker } from './ModelMaterialNodeLibrary'
import { materialNodeMenu, type MaterialMenuAnchor, type MaterialMenuTarget } from './materialGraphMenus'
import type { ModelMaterialTarget } from './modelMaterialTarget'
import styles from './ModelMaterialNodes.module.css'

export interface MaterialImageNode { input: ModelTextureInputSpec; name: string; index: number }
type MaterialSample = ReturnType<typeof evaluateMaterialGraph>
const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as const
const directionFor = (key: string) => arrows[key as keyof typeof arrows]
const textureSourceKinds = new Set<MaterialGraphKind>(['bitmap', 'projectImage', 'checker', 'noise', 'layerStack'])
const processingKinds = new Set<MaterialGraphKind>(['mix', 'channelExtract', 'compositeColor', 'mask', 'normalDecode'])

/** Use stable IDs internally and readable local ordinals for duplicate node types. */
export function materialNodeTitle(node: MaterialGraphNode, nodes: readonly MaterialGraphNode[]): string {
  const kind = node.kind === 'number' ? node.channel : node.kind
  const name = kind === 'projectImage' ? 'Image Texture' : MATERIAL_NODE_CATALOG.find(([entry]) => entry === kind)?.[1]
  const matching = nodes.filter(other => other.kind === node.kind && (node.kind !== 'number' || other.kind === 'number' && other.channel === node.channel))
  return `${name} ${matching.indexOf(node) + 1}`
}

/** Display the saved graph layout and actual port links. Camera and in-flight
 * drag state stay local. Releasing a node commits one position patch to the material. */
export function MaterialGraphCanvas({ graph, sample, textures, target, images, imageOptions, drawTexture, stack, surface, selected, focusPort, disabled, onSelect, onChange, onSurfaceChange, onNodeChange, onAdd, onRemove, cameraMemory, materialKey }: {
  graph: MaterialGraph; sample: MaterialSample; images: readonly MaterialImageNode[]; drawTexture?: Model3DResource['drawTexturePreview']
  textures: ReturnType<typeof evaluateMaterialTextureGraph>; target: ModelMaterialTarget; stack?: ModelTextureStackBinding
  selected?: string; focusPort?: MaterialTexturePortId; disabled?: boolean; onSelect(id: string): void; onChange(next: MaterialGraph): void
  surface: MaterialInlineValues; onSurfaceChange(patch: Partial<MaterialInlineValues>): void
  onNodeChange(id: string, patch: Partial<MaterialInlineValues>): void
  onRemove(id: string): void
  cameraMemory: Map<string, MaterialGraphCamera>; materialKey: string; imageOptions: readonly MaterialImageNode[]; onAdd: AddMaterialNode
}) {
  const [message, setMessage] = useState('')
  const [menu, setMenu] = useState<MaterialMenuAnchor>()
  const [pickedCable, setPickedCable] = useState<string>()
  const canvas = useRef<HTMLDivElement>(null)
  const focusedPort = useRef<MaterialTexturePortId | undefined>(undefined)
  const nav = useMaterialGraphNavigation(cameraMemory, materialKey)
  const wire = useMaterialWireGesture(nav, graph, disabled, onChange, setMessage, (endpoint, x, y) => {
    const viewport = nav.viewport.current
    if (viewport) openMenu(x, y, viewport, { kind: 'compatible', endpoint })
  })
  const showBase = graph.links.some(link => link.from.node === 'base')
  const outputOnly = !showBase && !graph.nodes.length && !images.length
  const geometry = useMaterialGraphGeometry(canvas, nav.current, JSON.stringify([
    graph.version, showBase, graph.nodes.map(node => node.id), images.map(({ input }) => input[0]),
  ]))
  const [drag, setDrag] = useState<{ id: string; position: MaterialGraphPoint }>()
  const swallowClick = useRef(false)
  const lastGraph = useRef({ graph, onChange, disabled })
  lastGraph.current = { graph, onChange, disabled }

  /** Resolve the position currently used by both a card and its cable endpoints. */
  const position = (id: string) => drag?.id === id ? drag.position : graph.positions?.[id] ?? geometry.cards.get(id)
  /** Translate a measured local socket center into graph space, before pan and zoom. */
  const point = (key: string) => {
    const dot = geometry.ports.get(key), at = dot && position(dot.node)
    return dot && at ? { x: dot.x + at.x, y: dot.y + at.y } : undefined
  }
  /** Fit visible cards, including repositioned built-ins and image cards. */
  const fit = () => nav.fit(Array.from(geometry.cards, ([id, bounds]) => ({ ...bounds, ...position(id) })))
  /** Frame an entire card at the largest readable scale the viewport can fit. */
  const focusNode = (id: string) => {
    const bounds = geometry.cards.get(id)
    if (bounds) nav.fit([{ ...bounds, ...position(id) }], 2.5)
  }
  /** Reveal the exact material input requested from the UVW Inspector. */
  useLayoutEffect(() => {
    if (!focusPort) { focusedPort.current = undefined; return }
    if (focusPort === focusedPort.current || !geometry.cards.has('output')) return
    const port = nav.viewport.current?.querySelector<HTMLButtonElement>(`[data-port-node="output"][data-port-id="${focusPort}"]`)
    if (!port) return
    focusedPort.current = focusPort
    onSelect('output')
    focusNode('output')
    port.focus({ preventScroll: true })
  })
  /** Commit only card coordinates on the latest graph so other source edits are preserved. */
  const moveTo = (id: string, next: MaterialGraphPoint) => {
    const latest = lastGraph.current
    if (latest.disabled || id === 'output' || !geometry.cards.has(id)) return
    if (id !== 'base' && !id.startsWith('image:') && !latest.graph.nodes.some(node => node.id === id)) return
    latest.onChange({ ...latest.graph, positions: { ...latest.graph.positions, [id]: next } })
  }
  /** Apply graph-space movement at any zoom, clamped to the portable coordinate range. */
  const offset = (start: MaterialGraphPoint, x: number, y: number) => {
    const limit = (value: number) => Math.max(-MATERIAL_GRAPH_POSITION_LIMIT, Math.min(MATERIAL_GRAPH_POSITION_LIMIT, Math.round(value)))
    return { x: limit(start.x + x), y: limit(start.y + y) }
  }
  /** Undo the current camera transform so a viewport pointer maps to a saved card origin. */
  const graphPointAt = (clientX: number, clientY: number, bounds: DOMRect) => {
    const { x, y, zoom } = nav.current.current
    return offset({ x: 0, y: 0 }, (clientX - bounds.left - x) / zoom, (clientY - bounds.top - y) / zoom)
  }
  /** Keep insertion coordinates independent of menu reflow and camera pan. */
  const openMenu = (x: number, y: number, returnFocus: HTMLElement | SVGElement, target: MaterialMenuTarget) => {
    const bounds = nav.viewport.current?.getBoundingClientRect()
    if (!bounds) return
    wire.clear()
    setPickedCable(undefined)
    setMessage('')
    setMenu({ x, y, position: graphPointAt(x, y, bounds), returnFocus, target })
  }
  /** Keep edits temporary until the captured node drag ends. */
  const startNode = (id: string, event: PointerEvent<HTMLButtonElement>) => {
    const before = position(id)
    if (event.button !== 0 || event.ctrlKey) return
    swallowClick.current = false
    event.currentTarget.focus({ preventScroll: true })
    if (disabled || id === 'output' || !before) return
    const scale = nav.current.current.zoom
    nav.start(event, delta => setDrag({ id, position: offset(before, delta.x / scale, delta.y / scale) }), delta => {
      setDrag(undefined)
      if (!delta) return
      swallowClick.current = true
      const next = offset(before, delta.x / scale, delta.y / scale)
      if (next.x !== before.x || next.y !== before.y) moveTo(id, next)
    }, () => { swallowClick.current = true; setDrag(undefined) })
  }
  /** Arrow keys move a focused node independently from graph background panning. */
  const nudgeNode = (id: string, event: KeyboardEvent<HTMLButtonElement>) => {
    const direction = directionFor(event.key), before = position(id)
    if (!direction || !before || disabled || id === 'output') return
    event.preventDefault(); event.stopPropagation()
    const step = event.shiftKey ? 32 : 8
    moveTo(id, offset(before, direction[0] * step, direction[1] * step))
  }
  /** Move a card and its ports without altering its automatic flow slot or the other cards. */
  const renderCard = (id: string, title: string, kind: string, children: ReactNode) => {
    const base = geometry.cards.get(id), at = position(id)
    const style = base && at && (at.x !== base.x || at.y !== base.y)
      ? { transform: `translate(${at.x - base.x}px, ${at.y - base.y}px)` } : undefined
    return <NodeCard key={id} id={id} title={title} kind={kind} selected={selected === id} moving={drag?.id === id} style={style}
      onPointerDown={event => startNode(id, event)} onKeyDown={event => nudgeNode(id, event)}
      onRemove={removable(id) && !disabled ? () => removeNode(id) : undefined} onFocusNode={() => { onSelect(id); focusNode(id) }}
      onSelect={event => {
        if (!swallowClick.current || event.detail === 0) { wire.clear(); setPickedCable(undefined); onSelect(id) }
        swallowClick.current = false
      }}>{children}</NodeCard>
  }

  /** Remove a chosen input link without changing the source node or other consumers. */
  const disconnect = (to: MaterialPortRef) => {
    onChange({ ...graph, links: graph.links.filter(link => !sameMaterialPort(link.to, to)) })
    wire.clear()
    setPickedCable(undefined)
  }
  const menuEndpoint = menu?.target.kind === 'compatible' ? menu.target.endpoint : undefined
  const previewOrigin = wire.preview?.origin ?? menuEndpoint
  const wireOrigin = previewOrigin && point(socketKey(previewOrigin.direction, previewOrigin.ref))
  const wireTarget = wire.preview?.target
  const wireEnd = (wireTarget && point(socketKey(wireTarget.direction, wireTarget.ref))) ?? wire.preview?.point ?? (menuEndpoint && menu?.position)
  const links = [
    ...graph.links.map(({ from, to }) => {
      const kind = materialNodeKind(graph, to.node)
      const port = kind && materialGraphPorts(kind, 'input', graph.version).find(port => port.id === to.port)
      return { from: socketKey('out', from), to: socketKey('in', to), sourceId: from.node, targetId: to.node, ref: to, color: port?.type }
    }),
    ...images.map(({ input: [slot] }) => ({ from: `image:out:${slot}`, to: `image:in:${slot}`, sourceId: `image:${slot}`, targetId: 'output', ref: undefined, color: 'image' })),
  ]
  const selectedLink = links.find(link => link.to === pickedCable)
  const removable = (id: string) => id.startsWith('image:') || graph.nodes.some(node => node.id === id)
  /** Restore keyboard focus after removing the control that previously owned it. */
  const removeNode = (id: string) => {
    if (disabled || !removable(id)) return
    wire.clear(); setPickedCable(undefined)
    nav.viewport.current?.focus({ preventScroll: true })
    onRemove(id)
  }
  /** Copy the authored properties and give the new, unconnected node its own position. */
  const duplicateNode = (id: string) => {
    const source = graph.nodes.find(node => node.id === id), at = position(id)
    if (!source || disabled || graph.nodes.length >= MAX_MATERIAL_GRAPH_NODES) return
    const node = { ...structuredClone(source), id: `node_${crypto.randomUUID().replaceAll('-', '')}` }
    onChange({ ...graph, nodes: [...graph.nodes, node], positions: { ...graph.positions, [node.id]: offset(at ?? { x: 0, y: 0 }, 24, 24) } })
    onSelect(node.id)
  }
  /** Delete only the selected cable, including legacy material image bindings. */
  const disconnectCable = (link: (typeof links)[number]) => {
    if (disabled) return
    nav.viewport.current?.focus({ preventScroll: true })
    if (link.ref) disconnect(link.ref)
    else removeNode(link.sourceId)
  }
  /** Persist one portable layout update, including the existing Output anchor. */
  const autoLayout = () => {
    if (disabled || !geometry.cards.has('output')) return
    const nodes = Array.from(geometry.cards, ([id, bounds]) => ({ id, ...bounds, ...position(id) }))
    const positions = layoutDirectedGraph(nodes, links.map(link => ({ from: link.sourceId, to: link.targetId,
      fromOrder: geometry.ports.get(link.from)?.y, toOrder: geometry.ports.get(link.to)?.y })), { anchorId: 'output' })
    const next = Object.fromEntries(Object.entries(positions).map(([id, at]) => [id, id === 'output' ? at : offset(at, 0, 0)]))
    if (Object.entries(next).some(([id, at]) => at.x !== position(id)?.x || at.y !== position(id)?.y))
      onChange({ ...graph, positions: { ...graph.positions, ...next } })
    nav.fit(nodes.map(node => ({ ...node, ...next[node.id] })))
  }
  /** The browser current target identifies a port, cable, node, or the canvas itself. */
  const openPointerMenu = (target: Element, x: number, y: number, viewport: HTMLDivElement, keyboard = false) => {
    const port = target.closest<HTMLButtonElement>('[data-port-node]')
    const cable = target.closest<SVGElement>('[data-wire-hit]')
    const node = target.closest<HTMLElement>('article[data-node]')
    if (port) {
      const { portNode, portId, direction, type } = port.dataset
      if (portNode && portId && (direction === 'in' || direction === 'out') && type)
        openMenu(x, y, port, { kind: 'socket', endpoint: { ref: { node: portNode, port: portId }, direction, type: type as MaterialPort['type'] } })
    } else if (cable?.dataset.wireHit) openMenu(x, y, cable, { kind: 'wire', key: cable.dataset.wireHit })
    else if (node?.dataset.node) {
      const focus = keyboard ? target as HTMLElement : node.querySelector<HTMLButtonElement>('[data-node-header]') ?? viewport
      openMenu(x, y, focus, { kind: 'node', id: node.dataset.node })
    }
    else openMenu(x, y, viewport, { kind: 'canvas' })
  }
  /** Offer only valid actions for the selected graph surface. */
  const menuItems = (): MenuItem[] => {
    if (!menu) return []
    const full = graph.nodes.length >= MAX_MATERIAL_GRAPH_NODES
    const catalog = (endpoint?: MaterialEndpoint) => materialNodeMenu(menu.position, graph.version, full,
      !!target.textures?.names.some(Boolean), imageOptions, onAdd, endpoint)
    const item = menu.target
    if (item.kind === 'compatible') {
      const matching = catalog(item.endpoint)
      return matching.length ? matching : [{ kind: 'action', label: 'No compatible nodes available', disabled: true, onSelect: () => {} }]
    }
    if (item.kind === 'socket') {
      const { endpoint } = item
      const connected = endpoint.direction === 'in' && graph.links.some(link => sameMaterialPort(link.to, endpoint.ref))
      const matching = catalog(endpoint)
      return [{ kind: 'action', label: 'Connect', onSelect: () => wire.pick(endpoint) },
        { kind: 'submenu', label: 'Add Compatible Node', disabled: !matching.length, items: matching },
        ...(connected ? [{ kind: 'action' as const, label: 'Disconnect', onSelect: () => disconnect(endpoint.ref) }] : [])]
    }
    if (item.kind === 'wire') {
      const link = links.find(entry => entry.to === item.key)
      return link ? [{ kind: 'action', label: 'Disconnect', onSelect: () => disconnectCable(link) }] : []
    }
    if (item.kind === 'node') {
      const id = item.id
      return [
        { kind: 'action', label: 'Focus Node', onSelect: () => { onSelect(id); focusNode(id) } },
        { kind: 'action', label: 'Duplicate', disabled: full || !graph.nodes.some(node => node.id === id), onSelect: () => duplicateNode(id) },
        { kind: 'action', label: 'Remove Node', disabled: !removable(id), onSelect: () => removeNode(id) },
      ]
    }
    return [{ kind: 'submenu', label: 'Add Node', items: catalog() },
      { kind: 'separator' }, { kind: 'action', label: 'Fit Graph', onSelect: fit },
      { kind: 'action', label: 'Auto Layout', onSelect: autoLayout }]
  }
  /** A socket button can pick a cable end, complete a pending link or select an input for removal. */
  const socket = (id: string, title: string, port: MaterialPort, direction: 'in' | 'out', values?: MaterialInlineValues) => {
    const ref = { node: id, port: port.id }
    const isOutput = direction === 'out'
    const link = graph.links.find(link => sameMaterialPort(isOutput ? link.from : link.to, ref))
    const endpoint = { ref, direction, type: port.type }
    const picked = wire.picked?.direction === direction && sameMaterialPort(wire.picked.ref, ref)
    const target = wire.preview?.target
    const button = <button type="button" key={port.id} className={styles.socket} data-direction={direction} data-type={port.type}
      data-port-node={id} data-port-id={port.id} data-wire-target={!!target && target.direction === direction && sameMaterialPort(target.ref, ref)}
      data-material-focus={id === 'output' && selected === id && port.id === focusPort}
      data-linked={!!link} aria-label={`${isOutput ? 'Output' : 'Input'} ${port.label} on ${title}`}
      aria-pressed={!!picked} title={link ? `${port.label} · connected` : port.label} disabled={disabled}
      onPointerDown={event => { setPickedCable(undefined); wire.start(event, endpoint) }}
      onClick={event => wire.choose(endpoint, event.detail === 0)}
      onKeyDown={!isOutput && link ? event => {
        if (event.key !== 'Delete' && event.key !== 'Backspace') return
        event.preventDefault(); event.stopPropagation(); disconnect(ref)
      } : undefined}>
      <i data-socket={socketKey(direction, ref)} aria-hidden="true" /><span>{port.label}</span>
    </button>
    const property = values && SURFACE_PORTS.find(item => item.id === port.id)?.id
    if (!property || !values) return button
    const incoming = isOutput ? undefined : link?.from
    const upstream = incoming && graph.nodes.find(node => node.id === incoming.node)
    const source = upstream ? materialNodeTitle(upstream, graph.nodes) : incoming ? 'Base Material' : undefined
    const value = (incoming ? sample.output : values)[property] ?? 1
    return <div key={port.id} className={styles.socketWithValue} data-direction={direction}>
      {button}
      <MaterialInlineValue label={`${port.label} on ${title}`} value={value} source={source} disabled={disabled}
        onChange={next => {
          const patch = { [property]: next }
          if (id === 'base' || id === 'output') onSurfaceChange(patch)
          else onNodeChange(id, patch)
        }} />
    </div>
  }
  /** Render one node with its real evaluated swatch and independent input/output rows. */
  const card = (id: string, title: string, kind: MaterialGraphKind, node?: MaterialGraphNode) => {
    const preview = id === 'output' ? sample.output.color : sample.value({ node: id, port: kind === 'number' ? 'value' : 'color' })
    const texture = textures.preview(id)
    const values = node?.kind === 'material' ? node : kind === 'base' || kind === 'output' ? surface : undefined
    return renderCard(id, title, kind, <>
      {texture ? <MaterialGraphTexturePreview texture={texture} draw={drawTexture} stack={stack} />
        : <div className={styles.preview} style={{ backgroundColor: typeof preview === 'string' ? preview
        : typeof preview === 'number' ? `hsl(0 0% ${preview * 100}%)` : preview ? encodeMaterialColor(preview) : undefined }}>
        <output>{node?.kind === 'uvTransform' ? `UV${node.transform.set}` : node?.kind === 'layerStack' || node?.kind === 'projectImage' ? 'No texture source' : typeof preview === 'number' ? preview.toFixed(2)
          : typeof preview === 'string' ? preview : preview && encodeMaterialColor(preview)}</output>
      </div>}
      <div className={styles.sockets}>
        {materialGraphPorts(kind, 'input', graph.version).map(port => socket(id, title, port, 'in', values))}
        {materialGraphPorts(kind, 'output', graph.version).map(port => socket(id, title, port, 'out', values))}
        {kind === 'output' && images.map(({ input: [field, label] }) =>
          <button key={field} type="button" className={styles.socket} data-direction="in" data-type="image" data-linked="true"
            onClick={() => onSelect(`image:${field}`)}><i data-socket={`image:in:${field}`} aria-hidden="true" /><span>{label} Texture</span></button>)}
      </div>
    </>)
  }
  return <div className={styles.graphArea} onKeyDown={event => {
    if (event.key === 'Escape' && (wire.picked || pickedCable)) {
      wire.clear(); setPickedCable(undefined); setMessage(''); event.stopPropagation()
    }
  }}>
    <div className={styles.graphStatus}>
      <MaterialNodePicker target={target} disabled={disabled} onAdd={onAdd} />
      <button type="button" disabled={disabled || !geometry.cards.size} onClick={autoLayout}>Auto Layout</button>
      <span role="status" title={message || 'Right-click to add a node. Drag to pan. Scroll to zoom.'}>
        {message || (selectedLink ? 'Connection selected' : wire.picked
          ? `Choose an ${wire.picked.direction === 'out' ? 'input' : 'output'} port` : 'Right-click for graph actions')}
      </span>
      {selectedLink && <button type="button" disabled={disabled} onClick={() => disconnectCable(selectedLink)}>Disconnect</button>}
    </div>
    <div ref={nav.viewport} className={styles.graph} role="region" aria-label="Node connections" tabIndex={0} data-panning={nav.panning}
      onPointerDown={event => {
        if ((event.target as Element).closest('[data-graph-control]')) return
        if (event.button === 0 && !(event.target as Element).closest('article,[data-wire-hit]')) setPickedCable(undefined)
        nav.startPan(event)
      }} onAuxClick={event => { if (event.button === 1) event.preventDefault() }}
      onContextMenu={event => {
        event.preventDefault(); event.stopPropagation()
        if (!disabled) openPointerMenu(event.target as Element, event.clientX, event.clientY, event.currentTarget)
      }}
      onDragOverCapture={event => {
        if (!event.dataTransfer.types.includes(MATERIAL_NODE_TRANSFER)) return
        event.preventDefault(); event.stopPropagation()
        event.dataTransfer.dropEffect = disabled ? 'none' : 'copy'
      }}
      onDropCapture={event => {
        if (!event.dataTransfer.types.includes(MATERIAL_NODE_TRANSFER)) return
        event.preventDefault(); event.stopPropagation()
        if (disabled) return
        const request = readMaterialNodeRequest(event.dataTransfer.getData(MATERIAL_NODE_TRANSFER))
        if (request) onAdd(request, graphPointAt(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect()))
      }}
      onFocusCapture={event => nav.reveal(event.target)}
      onKeyDown={event => {
        const target = event.target as Element
        if (event.defaultPrevented || target.closest('input,textarea,select,[contenteditable="true"],[data-graph-control]')) return
        const direction = directionFor(event.key)
        if (!disabled && (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10')) {
          const bounds = target.getBoundingClientRect()
          openPointerMenu(target, bounds.left + bounds.width / 2, bounds.top + bounds.height / 2, event.currentTarget, true)
        } else if (!disabled && (event.key === 'Delete' || event.key === 'Backspace')) {
          const id = target.closest<HTMLElement>('article[data-node]')?.dataset.node ?? selected
          if (selectedLink) disconnectCable(selectedLink)
          else if (id) removeNode(id)
        } else if (event.target !== event.currentTarget) return
        else if (direction) nav.pan(-48 * direction[0], -48 * direction[1])
        else if (event.key === 'f' || event.key === 'F') fit()
        else if (event.key === '+' || event.key === '=') nav.zoom(1.2)
        else if (event.key === '-') nav.zoom(1 / 1.2)
        else return
        event.preventDefault(); event.stopPropagation()
      }}>
      <div ref={canvas} data-graph-canvas="" data-graph-version={graph.version} data-output-only={outputOnly} className={styles.canvas}
        style={{ transform: `translate(${nav.camera.x}px, ${nav.camera.y}px) scale(${nav.camera.zoom})` }}>
        <svg className={styles.wires}>
          {links.map(link => {
            const { from, to, color } = link
            const start = point(from), end = point(to)
            if (!start || !end) return null
            const d = materialCablePath(start, end), active = to === pickedCable
            const activate = () => {
              if (active) disconnectCable(link)
              else { wire.clear(); setMessage(''); setPickedCable(to) }
            }
            const targetPort = link.ref && materialNodeKind(graph, link.ref.node)
            const label = targetPort ? materialGraphPorts(targetPort, 'input', graph.version).find(port => port.id === link.ref?.port)?.label : 'Image'
            return <g key={to}>
              <path aria-hidden="true" data-link={to} data-type={color} data-selected={active} d={d} vectorEffect="non-scaling-stroke" />
              {!disabled && <path data-wire-hit={to} role="button" tabIndex={0} aria-pressed={active} aria-label={`Connection to ${label ?? 'input'}`} d={d}
                vectorEffect="non-scaling-stroke" onPointerDown={event => {
                  if (event.button === 0 && !event.ctrlKey) { event.stopPropagation(); event.currentTarget.focus({ preventScroll: true }) }
                }} onClick={event => { if (!event.ctrlKey) activate() }} onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault(); event.stopPropagation(); activate()
                  } else if (event.key === 'Delete' || event.key === 'Backspace') {
                    event.preventDefault(); event.stopPropagation(); disconnectCable(link)
                  }
                }} />}
            </g>
          })}
          {previewOrigin && wireOrigin && wireEnd &&
            <path aria-hidden="true" data-wire-preview="" data-type={previewOrigin.type} vectorEffect="non-scaling-stroke"
              d={previewOrigin.direction === 'out' ? materialCablePath(wireOrigin, wireEnd) : materialCablePath(wireEnd, wireOrigin)} />}
        </svg>
        <div className={styles.column}>
          {showBase && card('base', 'Base Material', 'base')}
          {graph.nodes.filter(node => !textureSourceKinds.has(node.kind) && !processingKinds.has(node.kind))
            .map(node => card(node.id, materialNodeTitle(node, graph.nodes), node.kind, node))}
        </div>
        {graph.version === 2 && <div className={styles.column}>
          {graph.nodes.filter(node => textureSourceKinds.has(node.kind)).map(node => card(node.id, materialNodeTitle(node, graph.nodes), node.kind, node))}
        </div>}
        <div className={styles.column}>
          {graph.nodes.filter(node => processingKinds.has(node.kind)).map(node => card(node.id, materialNodeTitle(node, graph.nodes), node.kind, node))}
          {images.map(({ input: [slot, label], name, index }) =>
            renderCard(`image:${slot}`, `Image Texture · ${label}`, 'image', <>
              <MaterialGraphTexturePreview index={index} draw={drawTexture} />
              <button type="button" className={styles.socket} data-direction="out" data-type="image" data-linked="true"
                title={name} onClick={() => onSelect(`image:${slot}`)}><i data-socket={`image:out:${slot}`} aria-hidden="true" /><span>{name}</span></button>
            </>))}
        </div>
        <div className={styles.column}>{card('output', 'Material Output', 'output')}</div>
      </div>
      <div className={styles.zoomControls} role="group" aria-label="Graph navigation" data-graph-control="">
        <button type="button" aria-label="Zoom graph out" title="Zoom out" onClick={() => nav.zoom(1 / 1.2)}>−</button>
        <button type="button" aria-label="Reset graph zoom" title="Reset pan and zoom" onClick={nav.reset}>{Math.round(nav.camera.zoom * 100)}%</button>
        <button type="button" aria-label="Zoom graph in" title="Zoom in" onClick={() => nav.zoom(1.2)}>+</button>
        <button type="button" aria-label="Fit graph nodes" title="Fit all nodes" onClick={fit}>Fit</button>
      </div>
    </div>
    {menu && !disabled && <ContextMenu x={menu.x} y={menu.y} items={menuItems()} label="Material graph actions" autoFocus onClose={() => {
      const { returnFocus } = menu
      setMenu(undefined)
      if (returnFocus.isConnected && returnFocus.ownerDocument.activeElement?.closest('[data-context-menu]')) returnFocus.focus({ preventScroll: true })
    }} />}
  </div>
}

/** A graph card owns its selectable header and measured preview and socket elements. */
function NodeCard({ id, title, kind, selected, moving, style, onPointerDown, onKeyDown, onSelect, onRemove, onFocusNode, children }: {
  id: string; title: string; kind: string; selected: boolean; moving: boolean; style?: CSSProperties; children: ReactNode
  onPointerDown(event: PointerEvent<HTMLButtonElement>): void; onKeyDown(event: KeyboardEvent<HTMLButtonElement>): void
  onSelect(event: React.MouseEvent<HTMLButtonElement>): void
  onRemove?: () => void; onFocusNode(): void
}) {
  return <article aria-label={title} data-node={id} data-kind={kind} data-moving={moving} className={styles.card} style={style}
    onDoubleClick={event => {
      const interactive = (event.target as HTMLElement).closest('button,input,select,textarea')
      if (!interactive || interactive.hasAttribute('data-node-header')) onFocusNode()
    }}>
    <div className={styles.cardHeader}>
      <button type="button" className={styles.cardTitle} data-node-header="" aria-pressed={selected}
        title={id === 'output' ? 'Double-click to focus' : 'Double-click to focus · Drag or use arrow keys to move'}
        onPointerDown={onPointerDown} onKeyDown={onKeyDown} onClick={onSelect}>{title}</button>
      {onRemove && <button type="button" className={styles.removeNode} aria-label={`Remove ${title}`} title="Remove node" onClick={onRemove}>×</button>}
    </div>
    {children}
  </article>
}
