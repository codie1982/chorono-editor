'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { frameRect } from '@/lib/frameSequence/frameMath'
import { paintGameTileCells } from '@/lib/game/tilemap/authoring'
import type { GameTileAtlasV1, GameTileMapV1, GameTilePaintLayer, GameTilePaintTool } from '@/lib/game/tilemap/types'
import type { FrameSequenceData } from '@/lib/types/media'
import styles from './gameTileMap.module.css'

export type GameTileMapZoom = 'fit' | '100' | '200'

type Stroke = {
  pointer: number; base: GameTileMapV1; layer: GameTilePaintLayer; tool: GameTilePaintTool; frame: number
  last: number; cells: Set<number>; draft: GameTileMapV1
}

/** Sample a compact line between pointer events in map-cell coordinates. */
function traceStroke(from: number, to: number, columns: number, cells: Set<number>): void {
  let x = from % columns, y = Math.floor(from / columns)
  const x1 = to % columns, y1 = Math.floor(to / columns)
  const dx = Math.abs(x1 - x), dy = -Math.abs(y1 - y)
  const sx = x < x1 ? 1 : -1, sy = y < y1 ? 1 : -1
  let error = dx + dy
  while (true) {
    cells.add(y * columns + x)
    if (x === x1 && y === y1) return
    const doubled = error * 2
    if (doubled >= dy) { error += dy; x += sx }
    if (doubled <= dx) { error += dx; y += sy }
  }
}

/** Convert the visible canvas pointer to one in-bounds map cell. */
function pointerCell(event: PointerEvent<HTMLCanvasElement>, map: GameTileMapV1): number | undefined {
  const bounds = event.currentTarget.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return undefined
  const x = Math.floor((event.clientX - bounds.left) / bounds.width * map.columns)
  const y = Math.floor((event.clientY - bounds.top) / bounds.height * map.rows)
  if (x >= 0 && x < map.columns && y >= 0 && y < map.rows) return y * map.columns + x
  return undefined
}

/** Render and edit one TileMap surface. The canvas draws the same atlas
 * rectangles as frame playback. Pointer capture owns the tentative stroke
 * until release. Escape, cancellation, or a replaced source drops it. */
export function GameTileMapCanvas({ map, atlas, grid, layer, tool, frame, overlay, zoom, disabled, onPaint }: {
  map: GameTileMapV1
  atlas: GameTileAtlasV1
  grid: FrameSequenceData
  layer: GameTilePaintLayer
  tool: GameTilePaintTool
  frame: number
  overlay: boolean
  zoom: GameTileMapZoom
  disabled: boolean
  onPaint(previous: GameTileMapV1, next: GameTileMapV1, layer: GameTilePaintLayer, tool: GameTilePaintTool): boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stroke = useRef<Stroke>()
  const statusId = useId()
  const [draft, setDraft] = useState<{ base: GameTileMapV1; next: GameTileMapV1 }>()
  const [selectedCell, setSelectedCell] = useState(0)
  const [media, setMedia] = useState<{ url: string; image?: HTMLImageElement }>()
  const [issue, setIssue] = useState<string>()
  const url = atlas.asset.url
  const prepared = media?.url === url ? media : undefined
  const view = draft?.base === map ? draft.next : map
  const cell = Math.min(selectedCell, map.tiles.length - 1)
  const column = cell % map.columns, row = Math.floor(cell / map.columns)
  const renderScale = 32 / Math.max(map.cellWidth, map.cellHeight)
  const width = Math.max(map.columns, Math.round(map.columns * map.cellWidth * renderScale))
  const height = Math.max(map.rows, Math.round(map.rows * map.cellHeight * renderScale))
  const stepX = width / map.columns, stepY = height / map.rows

  useEffect(() => {
    const image = new Image()
    image.onload = () => setMedia({ url, image })
    image.onerror = () => setMedia({ url })
    image.src = url
    return () => { image.onload = image.onerror = null }
  }, [url])

  useEffect(() => {
    if (!stroke.current || (stroke.current.base === map && !disabled)) return
    stroke.current = undefined
    setDraft(undefined)
  }, [map, disabled])

  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, width, height)
    context.imageSmoothingEnabled = false
    const image = prepared?.image
    for (let index = 0; index < view.tiles.length; index++) {
      const x = (index % view.columns) * stepX, y = Math.floor(index / view.columns) * stepY
      if (image && view.tiles[index] >= 0) {
        const { sx, sy, sw, sh } = frameRect(view.tiles[index], grid)
        context.drawImage(image, sx, sy, sw, sh, x, y, stepX, stepY)
      }
      if (overlay && view.collision[index]) {
        context.fillStyle = 'rgba(255, 172, 82, .42)'
        context.fillRect(x, y, stepX, stepY)
        context.strokeStyle = '#ffbf80'
        context.strokeRect(x + .5, y + .5, Math.max(0, stepX - 1), Math.max(0, stepY - 1))
      }
    }
    context.beginPath()
    for (let c = 1; c < view.columns; c++) {
      context.moveTo(c * stepX + .5, 0); context.lineTo(c * stepX + .5, height)
    }
    for (let r = 1; r < view.rows; r++) {
      context.moveTo(0, r * stepY + .5); context.lineTo(width, r * stepY + .5)
    }
    context.lineWidth = 1
    context.strokeStyle = 'rgba(139, 168, 206, .45)'
    context.stroke()
    context.strokeStyle = '#84c1ff'
    context.lineWidth = 2
    context.strokeRect(column * stepX + 1, row * stepY + 1, Math.max(0, stepX - 2), Math.max(0, stepY - 2))
  }, [prepared, view, grid, overlay, width, height, stepX, stepY, column, row])

  /** Publish once, using the committed snapshot from the first pointer event. */
  function publish(base: GameTileMapV1, next: GameTileMapV1, targetLayer: GameTilePaintLayer, operation: GameTilePaintTool) {
    if (base === next) return
    try { setIssue(onPaint(base, next, targetLayer, operation) ? undefined : 'The TileMap changed. Try that edit again.') }
    catch (error) { setIssue(error instanceof Error ? error.message : String(error)) }
  }

  /** Keep release, pointer cancellation, and Escape on the same cleanup path. */
  function finish(commit: boolean) {
    const active = stroke.current
    if (!active) return
    stroke.current = undefined
    setDraft(undefined)
    if (canvas.current?.hasPointerCapture(active.pointer)) canvas.current.releasePointerCapture(active.pointer)
    if (commit && active.base === map && !disabled) publish(active.base, active.draft, active.layer, active.tool)
  }

  function extend(active: Stroke, next: number) {
    if (active.tool === 'fill' || next === active.last) return
    const count = active.cells.size
    traceStroke(active.last, next, active.base.columns, active.cells)
    active.last = next
    setSelectedCell(next)
    if (active.cells.size === count) return
    active.draft = paintGameTileCells(active.base, active.layer, active.tool, Array.from(active.cells), active.frame)
    setDraft({ base: active.base, next: active.draft })
  }

  const editable = !disabled && !!prepared?.image
  /** Cell selection uses arrows. Space or Enter applies the active tool. */
  function keyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key === 'Escape' && stroke.current) {
      event.preventDefault(); event.stopPropagation(); finish(false); return
    }
    const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    const dy = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
    if (dx || dy) {
      event.preventDefault()
      event.stopPropagation()
      const x = Math.max(0, Math.min(map.columns - 1, column + dx))
      const y = Math.max(0, Math.min(map.rows - 1, row + dy))
      setSelectedCell(y * map.columns + x)
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      if (editable && !stroke.current) publish(map, paintGameTileCells(map, layer, tool, [cell], frame), layer, tool)
    }
  }

  return <div className={styles.surface}>
    <div className={styles.stage} data-fit={zoom === 'fit' || undefined}>
      <canvas ref={canvas} className={styles.canvas} width={width} height={height} tabIndex={0}
        data-game-tile-map-canvas={map.id} data-game-tile-map-columns={map.columns} data-game-tile-map-rows={map.rows}
        data-game-tile-map-ready={editable}
        role="application" aria-label="TileMap grid" aria-describedby={statusId} aria-disabled={!editable || undefined}
        style={zoom === 'fit' ? { width: `min(100cqw, ${width}px, calc(100cqh * ${width / height}))` }
          : { width: width * Number(zoom) / 100 }}
        onKeyDown={keyDown}
        onPointerDown={event => {
          if (event.button !== 0 || !editable || stroke.current) return
          const next = pointerCell(event, map)
          if (next === undefined) return
          event.preventDefault()
          event.currentTarget.focus({ preventScroll: true })
          event.currentTarget.setPointerCapture(event.pointerId)
          const painted = paintGameTileCells(map, layer, tool, [next], frame)
          stroke.current = { pointer: event.pointerId, base: map, layer, tool, frame, last: next, cells: new Set([next]), draft: painted }
          setSelectedCell(next)
          setIssue(undefined)
          setDraft({ base: map, next: painted })
        }} onPointerMove={event => {
          const active = stroke.current
          if (!active || active.pointer !== event.pointerId || active.base !== map) return
          const next = pointerCell(event, map)
          if (next !== undefined) extend(active, next)
        }} onPointerUp={event => {
          const active = stroke.current
          if (!active || active.pointer !== event.pointerId) return
          const next = pointerCell(event, map)
          if (next !== undefined && active.base === map) extend(active, next)
          finish(true)
        }} onPointerCancel={() => finish(false)} onLostPointerCapture={() => finish(false)} />
    </div>
    <div className={styles.canvasStatus}>
      <span id={statusId}>Arrows select a cell. Space applies the brush.</span>
      <output aria-live="polite" data-game-tile-map-cell={cell}>{column + 1}, {row + 1} · {view.tiles[cell] < 0 ? 'Empty' : `Tile ${view.tiles[cell] + 1}`} · {view.collision[cell] ? 'Solid' : 'Passable'}</output>
    </div>
    {prepared && !prepared.image && <p role="alert" className={styles.issue}>The Tileset image could not be decoded.</p>}
    {issue && <p role="alert" className={styles.issue}>{issue}</p>}
  </div>
}
