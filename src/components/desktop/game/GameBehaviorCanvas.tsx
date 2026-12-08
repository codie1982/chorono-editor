'use client'

import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from 'react'
import { useGraphNavigation, type GraphCamera, type GraphPoint } from '@/components/graph/useGraphNavigation'
import type { GameBehaviorBreakpoint } from '@/lib/game/behavior/debugger'
import { gameBehaviorDataPins, type GameBehaviorDataPin, type GameBehaviorDataPinType } from '@/lib/game/behavior/dataPins'
import type { GameBehaviorDataPort, GameBehaviorGraph } from '@/lib/game/behavior/types'
import type { GameBehaviorSocketSources } from './gameBehaviorSocketSources'
import type { GameBehaviorDebugBridge } from './gameBehaviorDebugBridge'
import { gameBehaviorCanvasEntries, gameBehaviorDataCaption, gameBehaviorDataLabels, gameBehaviorDataPinY, gameBehaviorEventCard, gameBehaviorEventLabels,
  gameBehaviorInputY, gameBehaviorLayout, gameBehaviorOutputs, gameBehaviorPortLabels, gameBehaviorTarget,
  sameGameBehaviorDataPort, type GameBehaviorPort, type GameBehaviorVisualNode } from './gameBehaviorGraphView'
import styles from './gameBehaviorEditor.module.css'

const noBreakpoints: readonly GameBehaviorBreakpoint[] = []
const ignoreDebug = () => () => undefined

type OutputPort = GameBehaviorPort | GameBehaviorDataPort

/** Render typed data and execution links from saved source. Pan, zoom and an in-flight cable
 * belong to the open editor. Completing one cable submits one source command. */
export function GameBehaviorCanvas({ graph, titles, sockets, selected, disabled, debug, onSelect, onConnect, onConnectData }: {
  graph: GameBehaviorGraph
  titles: ReadonlyMap<string, string>
  sockets: GameBehaviorSocketSources
  selected?: string
  disabled: boolean
  debug?: GameBehaviorDebugBridge
  onSelect(id: string): void
  onConnect(port: GameBehaviorPort, nodeId?: string): boolean
  onConnectData(to: GameBehaviorDataPort, from?: GameBehaviorDataPort): boolean
}) {
  const memory = useRef(new Map<string, GraphCamera>())
  const nav = useGraphNavigation(memory.current, graph.id, 'Game Visual Code')
  const breakpoints = useSyncExternalStore(debug?.subscribe ?? ignoreDebug,
    () => debug?.getSnapshot().breakpoints ?? noBreakpoints, () => noBreakpoints)
  const marked = useMemo(() => new Set(breakpoints.filter(point => point.graphId === graph.id).map(point => point.nodeId)), [breakpoints, graph.id])
  const layout = useMemo(() => gameBehaviorLayout(graph), [graph])
  const { viewport, reveal } = nav
  const [pending, setPending] = useState<{ port: OutputPort; button: HTMLButtonElement }>()
  const [connectionError, setConnectionError] = useState('')
  const dataNodes = useMemo(() => new Map([...graph.nodes, ...(graph.dataNodes ?? [])].map(node => [node.id, node])), [graph])
  const [cursor, setCursor] = useState<GraphPoint>()
  const swallowClick = useRef(false)
  const wires = useMemo(() => {
    const ports: readonly GameBehaviorPort[] = [...gameBehaviorCanvasEntries.map(entry => ({ entry })), ...graph.nodes.flatMap(gameBehaviorOutputs)]
    return new Map(ports.map(port => [portKey(port), { port, target: gameBehaviorTarget(graph, port) }]))
  }, [graph])
  const wiredInputs = useMemo(() => new Set(Array.from(wires.values(), wire => wire.target)), [wires])
  const fit = () => nav.fit([gameBehaviorEventCard, ...Array.from(layout.values())])
  const initialFit = useRef(false)
  /** Linking typed ports can change dependency columns while the keyboard
   * focus stays on the destination. Pan again from its committed location. */
  useLayoutEffect(() => {
    const host = viewport.current
    const owner = host?.ownerDocument.defaultView
    const focused = host?.ownerDocument.activeElement
    if (!host || !owner || !(focused instanceof owner.HTMLElement) || !host.contains(focused)) return
    if (!focused.matches(':focus-visible')) return
    reveal(focused)
    const frame = owner.requestAnimationFrame(() => {
      if (focused.ownerDocument.activeElement === focused) focused.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
    return () => owner.cancelAnimationFrame(frame)
  }, [layout, reveal, viewport])
  useLayoutEffect(() => {
    const host = nav.viewport.current
    if (initialFit.current || !layout.size || !host) return
    const owner = host.ownerDocument.defaultView
    if (!owner) return
    // An unopened native dialog has no layout boxes. Fit the first visible
    // layout so a background mount cannot seed a subpixel camera scale.
    const observer = new owner.ResizeObserver(() => {
      if (!host.clientWidth || !host.clientHeight) return
      initialFit.current = true
      fit()
      observer.disconnect()
    })
    observer.observe(host)
    return () => observer.disconnect()
  })

  /** Convert client coordinates to the unscaled graph plane. */
  const graphPointAt = (x: number, y: number): GraphPoint => {
    const bounds = nav.viewport.current!.getBoundingClientRect(), camera = nav.current.current
    return { x: (x - bounds.left - camera.x) / camera.zoom, y: (y - bounds.top - camera.y) / camera.zoom }
  }

  /** Match the pin row positions used by the same cards below. */
  const portPoint = (port: GameBehaviorPort): GraphPoint | undefined => {
    if ('entry' in port) {
      return { x: gameBehaviorEventCard.x + gameBehaviorEventCard.width - 13,
        y: gameBehaviorEventCard.y + 44 + gameBehaviorCanvasEntries.findIndex(entry => entry === port.entry) * 27 }
    }
    const rect = layout.get(port.nodeId)
    return rect && { x: rect.x + rect.width - 13, y: rect.y + (port.field === 'ifFalse' ? 88 : 65) }
  }

  /** Position a typed input on the left and a typed output on the right.
   * Both the pin control and its cable use the same graph-coordinate row. */
  const dataPortPoint = (port: GameBehaviorDataPort): { point: GraphPoint; type: GameBehaviorDataPinType } | undefined => {
    const node = dataNodes.get(port.nodeId), rect = layout.get(port.nodeId)
    if (!node || !rect) return undefined
    const pins = gameBehaviorDataPins(node)
    const index = pins.findIndex(pin => pin.id === port.pinId)
    const pin = pins[index]
    if (!pin) return undefined
    return { type: pin.type, point: {
      x: rect.x + (pin.direction === 'input' ? 13 : rect.width - 13),
      y: rect.y + gameBehaviorDataPinY(index, node) + 12,
    } }
  }

  /** Return focus to the originating pin when abandoning a keyboard cable. */
  const cancel = () => {
    pending?.button.focus()
    setPending(undefined)
    setCursor(undefined)
    setConnectionError('')
  }

  /** Complete a click, keyboard or captured drag through the same source command. */
  const complete = (port: OutputPort, target: string | GameBehaviorDataPort) => {
    if (disabled) return false
    let connected: boolean
    if ('pinId' in port && typeof target !== 'string') connected = onConnectData(target, port)
    else if (!('pinId' in port) && typeof target === 'string') connected = onConnect(port, target)
    else {
      setConnectionError('Execution pins and data pins need separate connections.')
      return false
    }
    setConnectionError(connected ? '' : 'Connection rejected. Check Diagnostics.')
    if (connected) setPending(undefined)
    return connected
  }

  /** Reuse the graph's shared window-scoped capture. Resolve the underlying
   * input on release even when pointer capture sends the event to the output. */
  const dragPort = (port: OutputPort, event: PointerEvent<HTMLButtonElement>) => {
    if (disabled || event.button !== 0 || event.ctrlKey) return
    event.stopPropagation()
    const origin = event.currentTarget
    const start = { x: event.clientX, y: event.clientY }
    swallowClick.current = false
    setConnectionError('')
    nav.start(event, delta => {
      setPending({ port, button: origin })
      setCursor(graphPointAt(start.x + delta.x, start.y + delta.y))
    }, (delta, sample) => {
      setCursor(undefined)
      if (!delta) return
      swallowClick.current = true
      const target = origin.ownerDocument.elementFromPoint(sample.clientX, sample.clientY)
        ?.closest<HTMLButtonElement>('[data-game-behavior-in], [data-game-behavior-data-in]')
      const id = target?.dataset.gameBehaviorIn
      const nodeId = target?.dataset.gameBehaviorDataIn, pinId = target?.dataset.gameBehaviorPin
      const input = id || (nodeId && pinId ? { nodeId, pinId } : undefined)
      if (target && input && nav.viewport.current?.contains(target)) {
        if (complete(port, input)) target.focus()
        else origin.focus()
      } else {
        setPending(undefined)
        origin.focus()
      }
    }, () => {
      swallowClick.current = true
      setPending(undefined)
      setCursor(undefined)
      origin.focus()
    })
  }

  /** Let the background pan by keyboard and consume Escape while a cable is armed. */
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && pending) {
      event.preventDefault()
      event.stopPropagation()
      cancel()
      return
    }
    if (event.target !== event.currentTarget) return
    switch (event.key) {
      case 'ArrowLeft': nav.pan(45, 0); break
      case 'ArrowRight': nav.pan(-45, 0); break
      case 'ArrowUp': nav.pan(0, 45); break
      case 'ArrowDown': nav.pan(0, -45); break
      case '+': nav.zoom(1.2); break
      case '-': nav.zoom(1 / 1.2); break
      default: return
    }
    event.preventDefault()
  }

  /** Match click and keyboard activation without replaying a completed drag. */
  const arm = (port: OutputPort, event: { detail: number; currentTarget: HTMLButtonElement }) => {
    if (!swallowClick.current || event.detail === 0) {
      setPending({ port, button: event.currentTarget })
      setConnectionError('')
    }
    swallowClick.current = false
  }

  /** An output is also a button so wiring uses the same controls without dragging. */
  const output = (port: GameBehaviorPort, label: string, nodeTitle?: string) => {
    const key = portKey(port)
    return <button type="button" className={styles.outputPin}
      aria-label={`Connect ${nodeTitle ? `${nodeTitle} ${label}` : label}`}
      aria-pressed={!!pending && portKey(pending.port) === key}
      data-wired={!!wires.get(key)?.target} disabled={disabled} onPointerDown={event => dragPort(port, event)}
      onClick={event => arm(port, event)}><span>{label}</span><i aria-hidden="true" /></button>
  }

  /** A typed port is a button in both pointer and keyboard wiring workflows. */
  const dataPin = (node: GameBehaviorVisualNode, pin: GameBehaviorDataPin, index: number) => {
    const title = titles.get(node.id), port = { nodeId: node.id, pinId: pin.id }
    const input = pin.direction === 'input'
    const typeLabel = pin.unit || gameBehaviorDataLabels[pin.type]
    const wired = graph.dataLinks?.some(link => sameGameBehaviorDataPort(input ? link.to : link.from, port)) ?? false
    return <div key={pin.id} className={styles.dataPinRow} data-direction={pin.direction}
      style={{ top: gameBehaviorDataPinY(index, node) }}>
      <button type="button" className={styles.dataPin} data-pin-type={pin.type} data-wired={wired}
        data-game-behavior-data-in={input ? node.id : undefined} data-game-behavior-pin={pin.id}
        aria-label={input ? `Connect to ${title} ${pin.label} input` : `Connect ${title} ${pin.label} output`}
        aria-description={typeLabel} title={`${pin.label} · ${typeLabel}`}
        aria-pressed={!input ? !!pending && portKey(pending.port) === portKey(port) : undefined} disabled={disabled}
        onPointerDown={input ? undefined : event => dragPort(port, event)}
        onClick={event => {
          if (!input) arm(port, event)
          else if (pending) complete(pending.port, port)
          else onSelect(node.id)
        }}>
        <i aria-hidden="true" /><span>{pin.label}</span><small>{typeLabel}</small>
      </button>
    </div>
  }

  const dataDraft = pending && 'pinId' in pending.port ? dataPortPoint(pending.port) : undefined
  const draft = pending && cursor && ('pinId' in pending.port ? dataDraft?.point : portPoint(pending.port))
  const pendingExecution = pending && !('pinId' in pending.port) ? pending.port : undefined
  return <section className={styles.canvasPanel} aria-label="Behavior graph">
    <div className={styles.canvasTools}>
      <h3>Behavior Graph</h3>
      <button type="button" className="desktop-project-button" aria-label="Zoom out" onClick={() => nav.zoom(1 / 1.25)}>−</button>
      <output aria-label="Graph zoom">{Math.round(nav.camera.zoom * 100)}%</output>
      <button type="button" className="desktop-project-button" aria-label="Zoom in" onClick={() => nav.zoom(1.25)}>+</button>
      <button type="button" className="desktop-project-button" onClick={fit}>Fit Graph</button>
    </div>
    <div ref={nav.viewport} className={styles.canvas} role="group" aria-label="Behavior graph canvas" tabIndex={0}
      data-panning={nav.panning} onPointerDown={nav.startPan} onKeyDown={onKeyDown}
      onFocusCapture={event => reveal(event.target as HTMLElement)}>
      <div className={styles.graphPlane} style={{ transform: `translate(${nav.camera.x}px, ${nav.camera.y}px) scale(${nav.camera.zoom})` }}>
        <svg className={styles.wires} aria-hidden="true">
          {Array.from(wires, ([key, { port, target: id }]) => {
            const from = portPoint(port), to = id && layout.get(id)
            if (!from || !to) return null
            return <path key={key}
              d={behaviorWire(from, { x: to.x + 13, y: to.y + gameBehaviorInputY })}
              data-game-behavior-wire={id} />
          })}
          {graph.dataLinks?.map(link => {
            const from = dataPortPoint(link.from), to = dataPortPoint(link.to)
            if (!from || !to) return null
            return <path key={portKey(link.to)} data-game-behavior-data-wire={link.to.nodeId}
              data-game-behavior-pin={link.to.pinId} data-pin-type={to.type} d={behaviorWire(from.point, to.point)} />
          })}
          {draft && cursor && <path className={styles.draftWire} data-pin-type={dataDraft?.type} d={behaviorWire(draft, cursor)} />}
        </svg>
        <article className={styles.card} data-kind="event" style={{ left: gameBehaviorEventCard.x, top: gameBehaviorEventCard.y, width: gameBehaviorEventCard.width, height: gameBehaviorEventCard.height }}>
          <h4>Events</h4>
          {gameBehaviorCanvasEntries.map((entry, index) => <div key={entry} className={styles.pinRow} style={{ top: 32 + index * 27 }}>
            {output({ entry }, gameBehaviorEventLabels[entry])}
          </div>)}
        </article>
        {graph.nodes.map(node => {
          const at = layout.get(node.id)!
          const title = titles.get(node.id)!
          const outputs = gameBehaviorOutputs(node)
          return <article key={node.id} className={styles.card} data-picked={selected === node.id} data-breakpoint={marked.has(node.id)}
            data-kind={outputs.length === 2 ? 'condition' : 'action'} style={{ left: at.x, top: at.y, width: at.width, height: at.height }}>
            <button type="button" className={styles.nodeTitle} aria-pressed={selected === node.id}
              data-behavior-node-heading={node.id} onClick={() => onSelect(node.id)}>{title}</button>
            {marked.has(node.id) && <span className={styles.breakpointMarker} role="img" aria-label="Breakpoint set" title="Breakpoint set" />}
            <button type="button" className={styles.inputPin} data-game-behavior-in={node.id} data-wired={wiredInputs.has(node.id)}
              aria-label={`Connect to ${title}`} disabled={disabled} onClick={() => {
                if (pending) complete(pending.port, node.id)
                else onSelect(node.id)
              }}><i aria-hidden="true" /><span>In</span></button>
            {outputs.map((port, index) => <div key={port.field} className={styles.pinRow} style={{ top: 53 + index * 23 }}>
              {output(port, gameBehaviorPortLabels[port.field], title)}
            </div>)}
            {gameBehaviorDataPins(node).map((pin, index) => dataPin(node, pin, index))}
          </article>
        })}
        {graph.dataNodes?.map(node => {
          const at = layout.get(node.id)!
          const caption = gameBehaviorDataCaption(node, sockets)
          return <article key={node.id} className={styles.card} data-picked={selected === node.id} data-kind="data"
            data-breakpoint={marked.has(node.id)}
            style={{ left: at.x, top: at.y, width: at.width, height: at.height }}>
            <button type="button" className={styles.nodeTitle} aria-pressed={selected === node.id}
              data-behavior-node-heading={node.id} onClick={() => onSelect(node.id)}>{titles.get(node.id)}</button>
            {marked.has(node.id) && <span className={styles.breakpointMarker} role="img" aria-label="Breakpoint set" title="Breakpoint set" />}
            {caption && <p className={styles.dataCaption} title={caption}>{caption}</p>}
            {gameBehaviorDataPins(node).map((pin, index) => dataPin(node, pin, index))}
          </article>
        })}
      </div>
      {layout.size === 0 && <p className={styles.emptyBoard}>Add a node from the palette, then connect an event.</p>}
    </div>
    <div className={styles.canvasStatus}>
      <span role="status">{connectionError || (pending
        ? dataDraft ? `Choose a ${gameBehaviorDataLabels[dataDraft.type]} input.` : 'Choose an execution input.'
        : 'Select an output, then an input. Esc cancels.')}</span>
      {pending && <>
        {pendingExecution && wires.get(portKey(pendingExecution))?.target
          && ('entry' in pendingExecution || pendingExecution.field !== 'ifTrue'
            || dataNodes.get(pendingExecution.nodeId)?.type === 'branchCondition') &&
          <button type="button" className="desktop-project-button" disabled={disabled} onClick={() => {
            if (onConnect(pendingExecution)) cancel()
          }}>Disconnect</button>}
        <button type="button" className="desktop-project-button" onClick={cancel}>Cancel Connection</button>
      </>}
    </div>
  </section>
}

/** Give a fixed event or authored node output a stable view key. */
function portKey(port: OutputPort): string {
  if ('pinId' in port) return JSON.stringify(['data', port.nodeId, port.pinId])
  return 'entry' in port ? `event:${port.entry}` : JSON.stringify(['node', port.nodeId, port.field])
}

/** Shape one Bézier cable in unscaled graph coordinates. */
function behaviorWire(from: GraphPoint, to: GraphPoint): string {
  const bend = Math.max(26, Math.abs(to.x - from.x) * .45)
  return `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`
}
