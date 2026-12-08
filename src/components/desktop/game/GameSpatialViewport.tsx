'use client'

import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { useAssetCache } from '@/app/hooks/useAssetCache'
import { modelResourceLookup } from '@/lib/model3d/inspection/modelResourceLookup'
import { GAME_MODEL_DRAG_TYPE, readGameModelKey } from '@/lib/game/model/gameModelLink'
import { GAME_MODEL_UNITS_PER_METRE } from '@/lib/game/model/gameModelSources'
import { DEFAULT_GAME_SPATIAL_VIEW, GameSpatialScene } from '@/lib/game/model/GameSpatialScene'
import type { GameModelLink, Level } from '@/lib/game/types'
import type { ChronoScene } from '@/lib/types'
import type { GamePlacement } from './gameAuthoring'
import { gameActorSelectionModifiers, type GameActorSelectionModifiers } from './gameInspection'
import styles from './gameSpatialViewport.module.css'

/** Spatial authoring for linked models. Drop and pick use the same rendered
 * camera. The view owns only a camera and borrowed media, never Actor source. */
export function GameSpatialViewport({ level, visuals, selected, showGrid, showColliders, onPlace, onSelect }: {
  level: Level
  visuals: ReadonlyMap<string, ChronoScene>
  selected: ReadonlySet<string>
  showGrid: boolean
  showColliders: boolean
  onPlace(link: GameModelLink, position: GamePlacement): void
  onSelect(id?: string, modifiers?: GameActorSelectionModifiers): void
}) {
  const modelSources = useMemo(() => {
    const sources = new Map<string, ChronoScene>()
    for (const actor of level.entities) for (const visual of actor.components) {
      if (visual.type !== 'visual2d' || !visual.model) continue
      const source = visuals.get(visual.compositionId)
      if (source) sources.set(visual.compositionId, source)
    }
    return sources
  }, [level.entities, visuals])
  const assets = useMemo(() => Array.from(new Map(Array.from(modelSources.values())
    .flatMap(visual => visual.assets.map(asset => [asset.id, asset] as const))).values()), [modelSources])
  const cache = useAssetCache(assets)
  const lookup = useMemo(() => modelResourceLookup(cache), [cache])
  const canvas = useRef<HTMLCanvasElement>(null)
  const renderer = useRef<GameSpatialScene>()
  const drag = useRef<{ id: number; x: number; y: number; pan: boolean }>()
  const [view, setView] = useState(DEFAULT_GAME_SPATIAL_VIEW)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [status, setStatus] = useState<string>()
  const [dropTarget, setDropTarget] = useState(false)
  const available = useRef(false)

  useLayoutEffect(() => {
    const element = canvas.current!
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    try { renderer.current = new GameSpatialScene() }
    catch (error) { setStatus(String(error)) }
    return () => {
      observer.disconnect()
      renderer.current?.dispose()
      renderer.current = undefined
      available.current = false
    }
  }, [])

  useLayoutEffect(() => {
    const world = renderer.current
    if (!world) return
    const { missing, pending } = world.sync(level, modelSources, lookup, selected, showColliders)
    const errors = cache.media?.snapshot().errors
    const messages = [...missing, ...pending.flatMap(id => errors?.[id] ? [`${id}: ${errors[id]}`] : [])]
    setStatus(messages.join(' · ') || (pending.length ? 'Preparing linked models…' : undefined))
  }, [level, modelSources, lookup, selected, showColliders, cache])

  useLayoutEffect(() => {
    const world = renderer.current
    if (!world || !size.width || !size.height) return
    const element = canvas.current!
    const ratio = Math.min(element.ownerDocument.defaultView?.devicePixelRatio ?? 1, 1600 / Math.max(size.width, size.height))
    const width = Math.max(1, Math.round(size.width * ratio)), height = Math.max(1, Math.round(size.height * ratio))
    try {
      const pixels = world.draw(width, height, level, view, showGrid)
      element.width = width; element.height = height
      const context = element.getContext('2d')
      if (!context) throw new Error('The 3D viewport canvas is unavailable.')
      context.drawImage(pixels, 0, 0, width, height)
      available.current = true
      element.dataset.gameSpatialReady = 'true'
    } catch (error) {
      available.current = false
      delete element.dataset.gameSpatialReady
      setStatus(error instanceof Error ? error.message : String(error))
    }
  }, [size, level, lookup, modelSources, selected, showColliders, showGrid, view])

  /** Convert local CSS pixels to normalized GPU viewport coordinates. */
  const point = (event: MouseEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height] as const
  }

  return <div className={styles.view} data-drop-target={dropTarget}>
    <canvas ref={canvas} aria-label="3D Scene viewport" onContextMenu={event => event.preventDefault()}
      onPointerDown={event => {
        if (event.button !== 1 && event.button !== 2) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, pan: event.button === 1 }
      }}
      onPointerMove={event => {
        const gesture = drag.current
        if (gesture?.id !== event.pointerId) return
        const x = event.clientX - gesture.x, y = event.clientY - gesture.y
        drag.current = { ...gesture, x: event.clientX, y: event.clientY }
        setView(previous => {
          if (!gesture.pan) return { ...previous, yaw: previous.yaw - x * 0.008,
            elevation: Math.min(1.54, Math.max(0.2, previous.elevation + y * 0.008)) }
          const step = Math.max(level.width, level.height) / GAME_MODEL_UNITS_PER_METRE / Math.max(1, size.width) / previous.zoom
          const dx = -x * step, dz = -y * step / Math.sin(previous.elevation)
          return { ...previous, x: previous.x + Math.cos(previous.yaw) * dx + Math.sin(previous.yaw) * dz,
            z: previous.z - Math.sin(previous.yaw) * dx + Math.cos(previous.yaw) * dz }
        })
      }}
      onLostPointerCapture={() => { drag.current = undefined }}
      onWheel={event => setView(previous => ({ ...previous,
        zoom: Math.min(8, Math.max(0.25, previous.zoom * Math.exp(-event.deltaY * 0.001))) }))}
      onClick={event => {
        if (available.current) onSelect(renderer.current?.pick(...point(event)), gameActorSelectionModifiers(event))
      }}
      onDragOver={event => {
        if (!available.current || !event.dataTransfer.types.includes(GAME_MODEL_DRAG_TYPE)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setDropTarget(true)
      }}
      onDragLeave={() => setDropTarget(false)}
      onDrop={event => {
        setDropTarget(false)
        if (!available.current) return
        const link = readGameModelKey(event.dataTransfer.getData(GAME_MODEL_DRAG_TYPE))
        if (!link) return
        event.preventDefault()
        const position = renderer.current?.floorPoint(...point(event))
        if (position) onPlace(link, position)
      }} />
    <div className={styles.tools}>
      <span title="Right drag to orbit. Middle drag to pan. Scroll to zoom.">Orbit · Pan · Zoom</span>
      <button type="button" className="desktop-project-button" onClick={() => setView(DEFAULT_GAME_SPATIAL_VIEW)}>Frame 3D level</button>
    </div>
    <div className={styles.caption}>{status ? <span role="status">{status}</span> : '3D Scene · XZ floor · Planar collision'}</div>
  </div>
}
