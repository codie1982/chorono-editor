'use client'

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { encodeMaterialColor } from '@/lib/model3d/material/materialColor'
import type { evaluateMaterialGraph } from '@/lib/model3d/material/evaluateMaterialGraph'
import { connectMaterialPorts, materialGraphPorts, sameMaterialPort, type MaterialGraph, type MaterialGraphKind, type MaterialGraphNode, type MaterialPort, type MaterialPortRef } from '@/lib/model3d/material/materialGraph'
import type { Model3DResource } from '@/lib/model3d/types'
import type { ModelTextureInputSpec } from '../texture/ModelTextureInput'
import styles from './ModelMaterialNodes.module.css'

export interface MaterialImageNode { input: ModelTextureInputSpec; name: string; index: number }
type MaterialSample = ReturnType<typeof evaluateMaterialGraph>
type Point = { x: number; y: number }
const socketKey = (direction: 'in' | 'out', { node, port }: MaterialPortRef) => `${direction}:${node}.${port}`

/** Use stable IDs internally and readable local ordinals for duplicate node types. */
export function materialNodeTitle(node: MaterialGraphNode, nodes: readonly MaterialGraphNode[]): string {
  const name = node.kind === 'color' ? 'Color' : node.kind === 'mix' ? 'Mix Color' : node.kind === 'material' ? 'Material'
    : { roughness: 'Roughness', metalness: 'Metallic', specular: 'Specular' }[node.channel]
  const matching = nodes.filter(other => other.kind === node.kind && (node.kind !== 'number' || other.kind === 'number' && other.channel === node.channel))
  return `${name} ${matching.indexOf(node) + 1}`
}

/** Lay out graph cards in source, mix and output columns and draw the actual links
 * between their DOM sockets. Mouse drag and two keyboard-accessible button presses
 * share one validated source edit. Positions and pending connections are view state. */
export function MaterialGraphCanvas({ graph, sample, images, drawTexture, selected, disabled, onSelect, onChange }: {
  graph: MaterialGraph; sample: MaterialSample; images: readonly MaterialImageNode[]; drawTexture?: Model3DResource['drawTexturePreview']
  selected?: string; disabled?: boolean; onSelect(id: string): void; onChange(next: MaterialGraph): void
}) {
  const [pending, setPending] = useState<MaterialPortRef>(), [input, setInput] = useState<MaterialPortRef>()
  const [message, setMessage] = useState('')
  const canvas = useRef<HTMLDivElement>(null)
  const [points, setPoints] = useState<ReadonlyMap<string, Point>>(new Map())
  useLayoutEffect(() => {
    const host = canvas.current
    if (!host) return
    /** Measure port dots in the scrollable canvas coordinate space. */
    const measure = () => {
      const origin = host.getBoundingClientRect()
      setPoints(new Map(Array.from(host.querySelectorAll<HTMLElement>('[data-socket]'), dot => {
        const rect = dot.getBoundingClientRect()
        return [dot.dataset.socket!, { x: rect.left - origin.left + rect.width / 2, y: rect.top - origin.top + rect.height / 2 }]
      })))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    host.querySelectorAll('article').forEach(card => observer.observe(card))
    return () => observer.disconnect()
  }, [graph, images.length])

  /** Complete one pending connection. A replaced input and its new link share one Undo step. */
  const connect = (to: MaterialPortRef) => {
    if (disabled || !pending) return
    const next = connectMaterialPorts(graph, pending, to)
    if (!next) { setMessage('Use compatible ports and avoid loops.'); return }
    onChange(next)
    setPending(undefined)
    setInput(undefined)
    setMessage('')
  }
  /** Remove a chosen input link without changing the source node or other consumers. */
  const disconnect = (to: MaterialPortRef) => {
    onChange({ ...graph, links: graph.links.filter(link => !sameMaterialPort(link.to, to)) })
    setInput(undefined)
  }
  const selectedLink = input && graph.links.find(link => sameMaterialPort(link.to, input))
  const links = [
    ...graph.links.map(({ from, to }) => ({ from: socketKey('out', from), to: socketKey('in', to), color: ['color', 'color1', 'color2'].includes(to.port) ? 'color' : 'number' })),
    ...images.map(({ input: [slot] }) => ({ from: `image:out:${slot}`, to: `image:in:${slot}`, color: 'image' })),
  ]
  /** A socket button can pick a cable end, complete a pending link or select an input for removal. */
  const socket = (id: string, title: string, port: MaterialPort, direction: 'in' | 'out') => {
    const ref = { node: id, port: port.id }
    const isOutput = direction === 'out'
    const link = graph.links.find(link => sameMaterialPort(isOutput ? link.from : link.to, ref))
    return <button type="button" key={port.id} className={styles.socket} data-direction={direction} data-type={port.type}
      data-linked={!!link} aria-label={`${isOutput ? 'Output' : 'Input'} ${port.label} on ${title}`}
      aria-pressed={isOutput ? !!pending && sameMaterialPort(pending, ref) : !!input && sameMaterialPort(input, ref)}
      title={link ? `${port.label} · connected` : port.label} disabled={disabled} draggable={isOutput && !disabled}
      onClick={() => {
        setMessage('')
        if (isOutput) { setPending(ref); setInput(undefined) }
        else if (pending) connect(ref)
        else setInput(ref)
      }}
      onDragStart={isOutput ? event => {
        event.dataTransfer.setData('text/plain', port.label)
        event.dataTransfer.effectAllowed = 'link'
        setInput(undefined); setMessage(''); setPending(ref)
      } : undefined}
      onDragEnd={isOutput ? () => setPending(undefined) : undefined}
      onDragOver={!isOutput && pending ? event => { event.preventDefault(); event.dataTransfer.dropEffect = 'link' } : undefined}
      onDrop={!isOutput ? event => { event.preventDefault(); connect(ref) } : undefined}
      onKeyDown={!isOutput && link ? event => {
        if (event.key !== 'Delete' && event.key !== 'Backspace') return
        event.preventDefault(); event.stopPropagation(); disconnect(ref)
      } : undefined}>
      <i data-socket={socketKey(direction, ref)} aria-hidden="true" /><span>{port.label}</span>
    </button>
  }
  /** Render one node with its real evaluated swatch and independent input/output rows. */
  const card = (id: string, title: string, kind: MaterialGraphKind) => {
    const preview = id === 'output' ? sample.output.color : sample.value({ node: id, port: kind === 'number' ? 'value' : 'color' })
    return <NodeCard key={id} id={id} title={title} kind={kind} selected={selected === id} onSelect={onSelect}>
      <div className={styles.preview} style={{ backgroundColor: typeof preview === 'string' ? preview
        : typeof preview === 'number' ? `hsl(0 0% ${preview * 100}%)` : preview ? encodeMaterialColor(preview) : undefined }}>
        <output>{typeof preview === 'number' ? preview.toFixed(2) : typeof preview === 'string' ? preview : preview && encodeMaterialColor(preview)}</output>
      </div>
      <div className={styles.sockets}>
        {materialGraphPorts(kind, 'input').map(port => socket(id, title, port, 'in'))}
        {materialGraphPorts(kind, 'output').map(port => socket(id, title, port, 'out'))}
        {kind === 'output' && images.map(({ input: [field, label] }) =>
          <button key={field} type="button" className={styles.socket} data-direction="in" data-type="image" data-linked="true"
            onClick={() => onSelect(`image:${field}`)}><i data-socket={`image:in:${field}`} aria-hidden="true" /><span>{label} Texture</span></button>)}
      </div>
    </NodeCard>
  }
  return <div className={styles.graphArea} onKeyDown={event => {
    if (event.key === 'Escape' && (pending || input)) { setPending(undefined); setInput(undefined); setMessage(''); event.stopPropagation() }
  }}>
    <div className={styles.graphStatus}>
      <span role="status">{message || (pending ? 'Choose an input port' : 'Connect an output to an input')}</span>
      {selectedLink && <button type="button" disabled={disabled} onClick={() => disconnect(selectedLink.to)}>Disconnect</button>}
    </div>
    <div className={styles.graph} role="region" aria-label="Node connections" tabIndex={0}>
      <div ref={canvas} className={styles.canvas}>
        <svg aria-hidden="true" className={styles.wires}>
          {links.map(({ from, to, color }) => {
            const start = points.get(from), end = points.get(to)
            if (!start || !end) return null
            const handle = Math.max(14, Math.min(72, Math.abs(end.x - start.x) * .45))
            return <path key={to} data-link={to} data-type={color} d={`M ${start.x} ${start.y} C ${start.x + handle} ${start.y}, ${end.x - handle} ${end.y}, ${end.x} ${end.y}`} />
          })}
        </svg>
        <div className={styles.column}>
          {card('base', 'Base Material', 'base')}
          {graph.nodes.filter(node => node.kind !== 'mix').map(node => card(node.id, materialNodeTitle(node, graph.nodes), node.kind))}
        </div>
        <div className={styles.column}>
          {graph.nodes.filter(node => node.kind === 'mix').map(node => card(node.id, materialNodeTitle(node, graph.nodes), node.kind))}
          {images.map(({ input: [slot, label], name, index }) =>
            <NodeCard key={slot} id={`image:${slot}`} title={`Image Texture · ${label}`} kind="image" selected={selected === `image:${slot}`} onSelect={onSelect}>
              <TexturePreview index={index} draw={drawTexture} />
              <button type="button" className={styles.socket} data-direction="out" data-type="image" data-linked="true"
                title={name} onClick={() => onSelect(`image:${slot}`)}><i data-socket={`image:out:${slot}`} aria-hidden="true" /><span>{name}</span></button>
            </NodeCard>)}
        </div>
        <div className={styles.column}>{card('output', 'Material Output', 'output')}</div>
      </div>
    </div>
  </div>
}

/** A graph card owns its selectable header and measured preview and socket elements. */
function NodeCard({ id, title, kind, selected, onSelect, children }: {
  id: string; title: string; kind: string; selected: boolean; onSelect(id: string): void; children: ReactNode
}) {
  return <article aria-label={title} data-node={id} data-kind={kind} className={styles.card}>
    <button type="button" className={styles.cardTitle} aria-pressed={selected} onClick={() => onSelect(id)}>{title}</button>
    {children}
  </article>
}

/** Draw a borrowed embedded image at thumbnail size without keeping a bitmap copy. */
function TexturePreview({ index, draw }: { index: number; draw?: Model3DResource['drawTexturePreview'] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (ctx && draw) draw(ctx, index, ctx.canvas.width, ctx.canvas.height)
  }, [index, draw])
  return <canvas ref={ref} width={120} height={56} className={styles.texturePreview} aria-label="Embedded image preview" />
}
