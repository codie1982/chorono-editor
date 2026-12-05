'use client'

import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { encodeMaterialColor } from '@/lib/model3d/material/materialColor'
import type { evaluateMaterialGraph } from '@/lib/model3d/material/evaluateMaterialGraph'
import { isMaterialTextureSample, type evaluateMaterialTextureGraph, type MaterialTextureInput, type MaterialTextureSample } from '@/lib/model3d/material/evaluateMaterialTextureGraph'
import { applyMaterialImageMask, blendMaterialImagePixels, fillMaterialImageChannel, type MaterialImagePixels } from '@/lib/model3d/material/materialImageBlend'
import { MATERIAL_GRAPH_POSITION_LIMIT, MAX_MATERIAL_GRAPH_NODES, SURFACE_PORTS, materialGraphPorts, materialNodeKind, sameMaterialPort, type MaterialGraph, type MaterialGraphKind, type MaterialGraphNode, type MaterialGraphPoint, type MaterialPort, type MaterialPortRef } from '@/lib/model3d/material/materialGraph'
import { drawTextureStackAtlas } from '@/lib/model3d/texture/drawTextureStackAtlas'
import { textureStackAtlasLayout } from '@/lib/model3d/texture/textureStackAtlas'
import type { ModelTextureStackBinding } from '@/lib/model3d/texture/modelTextureStackBinding'
import { rasterizeMaterialPattern } from '@/lib/model3d/material/materialPattern'
import type { Model3DResource } from '@/lib/model3d/types'
import ContextMenu, { type MenuItem } from '@/components/ui/ContextMenu'
import type { ModelTextureInputSpec } from '../texture/ModelTextureInput'
import { MATERIAL_NODE_CATALOG, MATERIAL_NODE_TRANSFER, readMaterialNodeRequest, type AddMaterialNode } from './materialNodeCreation'
import { useMaterialGraphGeometry } from './useMaterialGraphGeometry'
import { useMaterialGraphNavigation, type MaterialGraphCamera } from './useMaterialGraphNavigation'
import { materialCablePath, materialSocketKey as socketKey, useMaterialWireGesture } from './useMaterialWireGesture'
import { MaterialInlineValue, type MaterialInlineValues } from './MaterialInlineValue'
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
export function MaterialGraphCanvas({ graph, sample, textures, hasBitmaps, images, imageOptions, drawTexture, stack, surface, selected, disabled, onSelect, onChange, onSurfaceChange, onNodeChange, onAdd, cameraMemory, materialKey }: {
  graph: MaterialGraph; sample: MaterialSample; images: readonly MaterialImageNode[]; drawTexture?: Model3DResource['drawTexturePreview']
  textures: ReturnType<typeof evaluateMaterialTextureGraph>; hasBitmaps: boolean; stack?: ModelTextureStackBinding
  selected?: string; disabled?: boolean; onSelect(id: string): void; onChange(next: MaterialGraph): void
  surface: MaterialInlineValues; onSurfaceChange(patch: Partial<MaterialInlineValues>): void
  onNodeChange(id: string, patch: Partial<MaterialInlineValues>): void
  cameraMemory: Map<string, MaterialGraphCamera>; materialKey: string; imageOptions: readonly MaterialImageNode[]; onAdd: AddMaterialNode
}) {
  const [message, setMessage] = useState('')
  const [addMenu, setAddMenu] = useState<{ x: number; y: number; position: MaterialGraphPoint; keyboard: boolean }>()
  const canvas = useRef<HTMLDivElement>(null)
  const nav = useMaterialGraphNavigation(cameraMemory, materialKey)
  const wire = useMaterialWireGesture(nav, graph, disabled, onChange, setMessage)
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
  /** Commit only card coordinates on the latest graph so other source edits are preserved. */
  const moveTo = (id: string, next: MaterialGraphPoint) => {
    const latest = lastGraph.current
    if (latest.disabled || !geometry.cards.has(id)) return
    if (id !== 'base' && id !== 'output' && !id.startsWith('image:') && !latest.graph.nodes.some(node => node.id === id)) return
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
  /** Keep the graph point fixed while the shared context menu adjusts its screen position. */
  const openAddMenu = (x: number, y: number, bounds: DOMRect, keyboard = false) => {
    wire.clear()
    setMessage('')
    setAddMenu({ x, y, position: graphPointAt(x, y, bounds), keyboard })
  }
  const addItems: MenuItem[] = addMenu ? MATERIAL_NODE_CATALOG.map(([kind, title]) => ({
    kind: 'action', label: `Add ${title}`, disabled: disabled || graph.nodes.length >= MAX_MATERIAL_GRAPH_NODES || kind === 'bitmap' && !hasBitmaps,
    onSelect: () => onAdd({ kind }, addMenu.position),
  })) : []
  if (addMenu && imageOptions.length) addItems.push({ kind: 'submenu', label: 'Add Image Texture', disabled,
    items: imageOptions.map(({ input: [slot, label], name, index }) => ({
      kind: 'action', label: `${label} · ${name}`, onSelect: () => onAdd({ kind: 'image', slot, image: index }, addMenu.position),
    })) })
  /** Keep edits temporary until the captured node drag ends. */
  const startNode = (id: string, event: PointerEvent<HTMLButtonElement>) => {
    const before = position(id)
    if (event.button !== 0 || event.ctrlKey || disabled || !before) return
    swallowClick.current = false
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
    if (!direction || !before || disabled) return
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
      onSelect={event => {
        if (!swallowClick.current || event.detail === 0) onSelect(id)
        swallowClick.current = false
      }}>{children}</NodeCard>
  }

  /** Remove a chosen input link without changing the source node or other consumers. */
  const disconnect = (to: MaterialPortRef) => {
    onChange({ ...graph, links: graph.links.filter(link => !sameMaterialPort(link.to, to)) })
    wire.clear()
  }
  const pickedInput = wire.picked?.direction === 'in' ? wire.picked.ref : undefined
  const selectedLink = pickedInput && graph.links.find(link => sameMaterialPort(link.to, pickedInput))
  const wireOrigin = wire.preview && point(socketKey(wire.preview.origin.direction, wire.preview.origin.ref))
  const wireTarget = wire.preview?.target
  const wireEnd = (wireTarget && point(socketKey(wireTarget.direction, wireTarget.ref))) ?? wire.preview?.point
  const links = [
    ...graph.links.map(({ from, to }) => {
      const kind = materialNodeKind(graph, to.node)
      const port = kind && materialGraphPorts(kind, 'input', graph.version).find(port => port.id === to.port)
      return { from: socketKey('out', from), to: socketKey('in', to), color: port?.type }
    }),
    ...images.map(({ input: [slot] }) => ({ from: `image:out:${slot}`, to: `image:in:${slot}`, color: 'image' })),
  ]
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
      data-linked={!!link} aria-label={`${isOutput ? 'Output' : 'Input'} ${port.label} on ${title}`}
      aria-pressed={!!picked} title={link ? `${port.label} · connected` : port.label} disabled={disabled}
      onPointerDown={event => wire.start(event, endpoint)}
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
      {texture ? <TexturePreview texture={texture} draw={drawTexture} stack={stack} />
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
    if (event.key === 'Escape' && wire.picked) { wire.clear(); setMessage(''); event.stopPropagation() }
  }}>
    <div className={styles.graphStatus}>
      <span role="status" title={message || 'Right-click to add a node. Drag to pan. Scroll to zoom.'}>
        {message || (wire.picked ? `Choose an ${wire.picked.direction === 'out' ? 'input' : 'output'} port` : 'Right-click to add · Scroll to zoom')}
      </span>
      {selectedLink && <button type="button" disabled={disabled} onClick={() => disconnect(selectedLink.to)}>Disconnect</button>}
      <div className={styles.zoomControls} role="group" aria-label="Graph navigation">
        <button type="button" aria-label="Zoom graph out" title="Zoom out" onClick={() => nav.zoom(1 / 1.2)}>−</button>
        <button type="button" aria-label="Reset graph zoom" title="Reset pan and zoom" onClick={nav.reset}>{Math.round(nav.camera.zoom * 100)}%</button>
        <button type="button" aria-label="Zoom graph in" title="Zoom in" onClick={() => nav.zoom(1.2)}>+</button>
        <button type="button" aria-label="Fit graph nodes" title="Fit all nodes" onClick={fit}>Fit</button>
      </div>
    </div>
    <div ref={nav.viewport} className={styles.graph} role="region" aria-label="Node connections" tabIndex={0} data-panning={nav.panning}
      onPointerDown={nav.startPan} onAuxClick={event => { if (event.button === 1) event.preventDefault() }}
      onContextMenu={event => {
        event.preventDefault(); event.stopPropagation()
        if (!disabled) openAddMenu(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect())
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
        if (event.target !== event.currentTarget) return
        const direction = directionFor(event.key)
        if (!disabled && (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10')) {
          const bounds = event.currentTarget.getBoundingClientRect()
          openAddMenu(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2, bounds, true)
        } else if (direction) nav.pan(-48 * direction[0], -48 * direction[1])
        else if (event.key === 'f' || event.key === 'F') fit()
        else if (event.key === '+' || event.key === '=') nav.zoom(1.2)
        else if (event.key === '-') nav.zoom(1 / 1.2)
        else return
        event.preventDefault(); event.stopPropagation()
      }}>
      <div ref={canvas} data-graph-canvas="" data-graph-version={graph.version} data-output-only={outputOnly} className={styles.canvas}
        style={{ transform: `translate(${nav.camera.x}px, ${nav.camera.y}px) scale(${nav.camera.zoom})` }}>
        <svg aria-hidden="true" className={styles.wires}>
          {links.map(({ from, to, color }) => {
            const start = point(from), end = point(to)
            if (!start || !end) return null
            return <path key={to} data-link={to} data-type={color} d={materialCablePath(start, end)} />
          })}
          {wire.preview && wireOrigin && wireEnd &&
            <path data-wire-preview="" data-type={wire.preview.origin.type} vectorEffect="non-scaling-stroke"
              d={wire.preview.origin.direction === 'out' ? materialCablePath(wireOrigin, wireEnd) : materialCablePath(wireEnd, wireOrigin)} />}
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
              <TexturePreview index={index} draw={drawTexture} />
              <button type="button" className={styles.socket} data-direction="out" data-type="image" data-linked="true"
                title={name} onClick={() => onSelect(`image:${slot}`)}><i data-socket={`image:out:${slot}`} aria-hidden="true" /><span>{name}</span></button>
            </>))}
        </div>
        <div className={styles.column}>{card('output', 'Material Output', 'output')}</div>
      </div>
    </div>
    {addMenu && <ContextMenu x={addMenu.x} y={addMenu.y} items={addItems} autoFocus={addMenu.keyboard} onClose={() => {
      setAddMenu(undefined)
      if (addMenu.keyboard) nav.viewport.current?.focus({ preventScroll: true })
    }} />}
  </div>
}

/** A graph card owns its selectable header and measured preview and socket elements. */
function NodeCard({ id, title, kind, selected, moving, style, onPointerDown, onKeyDown, onSelect, children }: {
  id: string; title: string; kind: string; selected: boolean; moving: boolean; style?: CSSProperties; children: ReactNode
  onPointerDown(event: PointerEvent<HTMLButtonElement>): void; onKeyDown(event: KeyboardEvent<HTMLButtonElement>): void
  onSelect(event: React.MouseEvent<HTMLButtonElement>): void
}) {
  return <article aria-label={title} data-node={id} data-kind={kind} data-moving={moving} className={styles.card} style={style}>
    <button type="button" className={styles.cardTitle} aria-pressed={selected} title="Drag or use arrow keys to move"
      onPointerDown={onPointerDown} onKeyDown={onKeyDown} onClick={onSelect}>{title}</button>
    {children}
  </article>
}

/** Draw a recipe over one UV tile at thumbnail size, borrowing any embedded images. */
function TexturePreview({ index, texture, draw, stack }: {
  index?: number; texture?: MaterialTextureSample; draw?: Model3DResource['drawTexturePreview']; stack?: ModelTextureStackBinding
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const { width, height } = ctx.canvas
    ctx.clearRect(0, 0, width, height)
    if (!texture) {
      if (index !== undefined) draw?.(ctx, index, width, height)
      return
    }
    const cache = new Map<MaterialTextureSample, Uint8ClampedArray>()
    const inputPixels = (sample: MaterialTextureInput): MaterialImagePixels => isMaterialTextureSample(sample) ? pixels(sample) : sample
    const pixels = (sample: MaterialTextureSample): Uint8ClampedArray => {
      const existing = cache.get(sample)
      if (existing) return existing
      const image = ctx.createImageData(width, height)
      if ('operation' in sample) {
        if (sample.operation === 'mask') {
          image.data.set(pixels(sample.color))
          applyMaterialImageMask(image.data, pixels(sample.coverage))
        } else blendMaterialImagePixels(image.data, inputPixels(sample.first), inputPixels(sample.second), sample.amount, sample.operation)
      } else if ('pattern' in sample) {
        rasterizeMaterialPattern(sample, image.data, width, height)
      } else if ('layerStack' in sample) {
        if (stack) {
          try {
            const layout = textureStackAtlasLayout(stack.tiles, Math.max(512, width), Math.max(512, height))
            const canvas = drawTextureStackAtlas(stack, sample.layerStack, layout)
            ctx.clearRect(0, 0, width, height)
            ctx.drawImage(canvas, 0, 0, width, height)
            image.data.set(ctx.getImageData(0, 0, width, height).data)
          } catch { /* The material viewport and export report own sampling diagnostics. */ }
        }
      } else {
        ctx.clearRect(0, 0, width, height)
        draw?.(ctx, sample.image, width, height)
        image.data.set(ctx.getImageData(0, 0, width, height).data)
        if (sample.channel) fillMaterialImageChannel(image.data, 'rgba'.indexOf(sample.channel))
        if (sample.normal?.convention === 'directx')
          for (let i = 1; i < image.data.length; i += 4) image.data[i] = 255 - image.data[i]
      }
      cache.set(sample, image.data)
      return image.data
    }
    const image = ctx.createImageData(width, height)
    image.data.set(pixels(texture))
    ctx.putImageData(image, 0, 0)
  }, [index, texture, draw, stack])
  return <canvas ref={ref} width={120} height={56} className={styles.texturePreview} aria-label="Texture preview" />
}
