'use client'

import { shortcutRegistry } from '@/lib/shortcuts'
import { useAssetCache } from '@/app/hooks/useAssetCache'
import type { Asset } from '@/lib/asset/types'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { ModelUvEditableMesh, ModelUvLayout } from '@/lib/model3d/inspection/modelUvLayout'
import type { ReactNode } from 'react'
import type { MeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'
import { MAX_UV_COORDINATE, type ModelUvChannel, type UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import { importedCornerPoint } from '@/lib/model3d/uv/importedUvCornerPatch'
import type { ImportedUvChannel } from '@/lib/model3d/uv/importedUvChannels'
import type { PrimitiveUvChannel } from '@/lib/model3d/uv/primitiveUvChannels'
import { selectionModeForModifiers, type SelectionMode } from '@/lib/selection/selectionGesture'
import { pointInRect } from '@/lib/selection/canvasShapes'
import type { UvTopology } from '@/lib/model3d/uv/uvTopology'
import { resolveUvTransformSelection } from '@/lib/model3d/uv/transform/uvTransformSelection'
import type { PackRect } from '@/lib/model3d/uv/pack/uvPackGeometry'
import { uvPackTiles } from '@/lib/model3d/uv/pack/uvPackingSource'
import { BASE_UV_TILE, uvTileOrigin } from '@/lib/model3d/uv/uvTiles'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import type { LiveUvPinHandle } from '@/lib/model3d/uv/unwrap/uvLivePinHandles'
import type { useModelUvProjection } from './useModelUvProjection'
import type { useModelUvSelection } from './useModelUvSelection'
import { useModelUvAtlasBrush } from './useModelUvAtlasBrush'
import { ModelUvAtlasBackdrop, ModelUvAtlasDisplayControls } from './ModelUvAtlasDisplay'
import type { useModelUvAtlasDisplay } from './useModelUvAtlasDisplay'
import { atlasX, atlasY, UNIT_UV_ATLAS_BOUNDS, UV_ATLAS_TILE_SIZE, uvAtlasRect, uvAtlasRepeatBounds } from './uvAtlasCoordinates'
import { ModelUvAction } from './ModelUvAction'
import { ModelUvAtlasToolbar, type UvAtlasTool } from './ModelUvAtlasToolbar'
import { ModelUvAtlasTransformGizmo } from './ModelUvAtlasTransformGizmo'
import { useModelUvAtlasTransform, type UvAtlasTransformOwner } from './useModelUvAtlasTransform'
import type { ModelUvAtlasActions } from './useModelUvAtlasActions'
import styles from '../ModelTaskWorkspace.module.css'

/** Display imported triangles or a native primitive's logical face corners.
 * U increases right and V up. An unsegmented texture repeats past its unit square. */
export function ModelUvAtlas({ layout, mesh, imported, channel, pointId, selectedFaces, topology, selection, live, brush, pack, activeQuad, qualityColors, display, texture, viewTile, onViewTile, onSelect, onPoint, actions, transformOwner, joinPreview, pinPreview }: {
  layout?: ModelUvLayout; mesh?: MeshSnapshot; imported?: ModelUvEditableMesh; channel?: ModelUvChannel; pointId?: string
  selectedFaces?: ReadonlySet<string>; topology?: UvTopology; selection?: ReturnType<typeof useModelUvSelection>
  live?: ReturnType<typeof useModelUvProjection>['live']
  brush?: ReturnType<typeof useModelUvProjection>['brush']
  pack?: ReturnType<typeof useModelUvProjection>['pack']['result']
  activeQuad?: string
  qualityColors?: ReadonlyMap<string, string>
  display: ReturnType<typeof useModelUvAtlasDisplay>
  texture?: { asset?: Asset; visible: boolean; toggle(): void }
  actions?: ModelUvAtlasActions
  transformOwner?: UvAtlasTransformOwner
  joinPreview?: { label: 'Stitch' | 'Weld'; apply(): void; cancel(): void }
  pinPreview?: { apply(): void }
  viewTile: number
  onViewTile(tile: number): void
  onSelect?(ids: readonly string[], mode: SelectionMode): void; onPoint(id: string): void
}) {
  const [tool, setTool] = useState<UvAtlasTool>('select')
  const boxSelect = tool === 'box'
  const direct = tool === 'move' || tool === 'rotate' || tool === 'scale'
  const [showDisplay, setShowDisplay] = useState(false)
  const displayId = useId()
  const tileClipId = useId()
  const tiles = useMemo(() => {
    const base = uvPackTiles(channel?.packing, brush?.resolution ?? [1024, 1024])
    if (!channel?.textures?.length) return base
    const result = new Map(base)
    for (const { tile } of channel.textures) {
      if (!result.has(tile)) result.set(tile, base.get(BASE_UV_TILE)!)
    }
    return result
  }, [channel?.packing, channel?.textures, brush?.resolution])
  const tile = tiles.has(viewTile) ? viewTile : BASE_UV_TILE
  const textureAsset = texture?.asset
  const textureDemand = useMemo(() => textureAsset ? [textureAsset] : [], [textureAsset])
  const textureElement = useAssetCache(textureDemand).get(textureAsset?.id ?? '')
  const origin = uvTileOrigin(tile), [originU, originV] = origin, resolution = tiles.get(tile)!
  useEffect(() => {
    if (pack?.tiles.length === 1) onViewTile(pack.tiles[0].tile)
  }, [pack, onViewTile])
  const atlasBrush = useModelUvAtlasBrush(origin, resolution, brush)
  const brushEnabled = !!brush?.enabled
  const modeActive = selection?.active ?? true
  const marqueeEnabled = modeActive && boxSelect && !!onSelect && !brushEnabled
  const svg = useRef<SVGSVGElement>(null), pinGesture = useRef<PointerGestureSession>()
  const transform = useModelUvAtlasTransform({ tool, owner: transformOwner, root: svg, topology, origin, resolution })
  const repeat = tiles.size === 1
  const gridBounds = useMemo(() => repeat
    ? uvAtlasRepeatBounds(visibleAtlasPoints(channel, topology, layout), [originU, originV])
    : UNIT_UV_ATLAS_BOUNDS, [repeat, channel, topology, layout, originU, originV])
  const viewScope = transformOwner?.scope ?? channel?.id ?? ''
  const [framed, setFramed] = useState({ tile, scope: viewScope, bounds: gridBounds })
  const editing = transformOwner?.dragging || !!live?.state || atlasBrush.stroke.length > 0
  // Update the repeated background immediately. Fit the whole new extent when
  // the gesture settles so the captured pointer transform keeps its scale.
  useLayoutEffect(() => {
    if (editing) return
    setFramed(previous => previous.tile === tile && previous.scope === viewScope
      && previous.bounds.every((value, index) => value === gridBounds[index]) ? previous
      : { tile, scope: viewScope, bounds: gridBounds })
  }, [editing, gridBounds, tile, viewScope])
  const { x, y, width, height } = uvAtlasRect(editing && framed.tile === tile && framed.scope === viewScope
    ? framed.bounds : gridBounds, 20)
  const liveRef = useRef(live)
  liveRef.current = live
  useEffect(() => () => {
    pinGesture.current?.dispose()
    pinGesture.current = undefined
  }, [live?.scope, live?.enabled, tile])
  const drag = useRef<{ anchor: { x: number; y: number }; mode: SelectionMode }>()
  const [bounds, setBounds] = useState<{ x: number; y: number; w: number; h: number }>()
  const mode = selection?.mode ?? 'face'
  const selected = useMemo(() => new Set(selection?.atlas), [selection?.atlas])
  const componentScope = useMemo(() => selection?.active && selection.atlas.length
    ? { mode: selection.mode, ids: selection.atlas } : undefined, [selection?.active, selection?.mode, selection?.atlas])
  const transformPoints = useMemo(() => {
    if (!topology || !componentScope) return []
    try { return resolveUvTransformSelection(topology, componentScope).points.map(vertex => vertex.point) }
    catch { return [] }
  }, [topology, componentScope])
  const paths = useMemo(() => {
    const at = (u: number, v: number) => point(u - originU, v - originV)
    if (imported && channel) {
      const result: { id: string; path: string }[] = [], vertices = imported.triangles, points = channel.points
      const source = channel as ImportedUvChannel
      for (let i = 0; i < vertices.length; i += 3) {
        const ordinal = i * imported.triangleStride
        const uv = [0, 1, 2].map(j => points[importedCornerPoint(source, `c${ordinal + j}`) ?? `p${vertices[i + j]}`])
        if (uv.every(Boolean)) result.push({ id: `f${ordinal / 3}`, path: `M${uv.map(value => at(...value)).join('L')}Z` })
      }
      return result
    }
    if (layout) {
      const result: { id: string; path: string }[] = [], data = layout.triangles
      for (let i = 0; i < data.length; i += 6) {
        if (!data.subarray(i, i + 6).every(Number.isFinite)) continue
        result.push({ id: `f${i / 6}`, path: `M${at(data[i], data[i + 1])}L${at(data[i + 2], data[i + 3])}L${at(data[i + 4], data[i + 5])}Z` })
      }
      return result
    }
    if (!mesh || !channel || !('corners' in channel)) return []
    const { corners, points } = channel as PrimitiveUvChannel
    return mesh.faces.map(face => ({ id: face.id, path: `M${face.corners.map(corner => at(...points[corners[corner.halfEdgeId]])).join('L')}Z` }))
  }, [layout, mesh, imported, channel, originU, originV])
  const quadPath = activeQuad && paths.find(face => face.id === activeQuad)?.path
  const quadEdge = activeQuad && topology?.faces.get(activeQuad)?.corners.slice(0, 2).map(({ uv }) =>
    point(uv[0] - originU, uv[1] - originV)).join('L')
  const outlines = useMemo(() => paths.map(face => face.path).join(''), [paths])
  const highlighted = useMemo(() => mode === 'face' || mode === 'island'
    ? paths.filter(face => selectedFaces?.has(face.id)).map(face => face.path).join('') : '', [paths, selectedFaces, mode])
  const faceTargets = useMemo(() => direct && selectedFaces?.size
    ? [...paths.filter(face => !selectedFaces.has(face.id)), ...paths.filter(face => selectedFaces.has(face.id))]
    : paths, [paths, direct, selectedFaces])
  const pinHandles = useMemo(() => {
    const pinned = new Map<string, 'hard' | 'soft'>()
    if (!channel?.pins || !topology) return pinned
    for (const face of Array.from(topology.faces.values())) for (const corner of face.corners) {
      const pin = channel.pins[corner.id]
      if (pin && pinned.get(corner.pointId) !== 'hard') pinned.set(corner.pointId, pin.weight === undefined ? 'hard' : 'soft')
    }
    return pinned
  }, [channel, topology])
  const edges = useMemo(() => topology && Array.from(topology.edges.values(), edge => ({
    id: edge.id,
    path: edge.uses.map(use => {
      const a = channel?.points[use.from.pointId] ?? use.from.uv, b = channel?.points[use.to.pointId] ?? use.to.uv
      return `M${point(a[0] - originU, a[1] - originV)}L${point(b[0] - originU, b[1] - originV)}`
    }).join(''),
  })), [topology, channel, originU, originV])
  const edgeTargets = useMemo(() => direct && mode === 'edge' && selected.size && edges
    ? [...edges.filter(edge => !selected.has(edge.id)), ...edges.filter(edge => selected.has(edge.id))]
    : edges, [edges, direct, mode, selected])
  /** Convert pointer motion to the atlas viewBox and include fully enclosed components. */
  const marquee = (event: PointerEvent<SVGSVGElement>) => {
    const transform = event.currentTarget.getScreenCTM()
    if (!transform) return
    const position = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse())
    if (event.type === 'pointerdown') {
      if (event.button !== 0) return
      drag.current = { anchor: position, mode: selectionModeForModifiers(event) }
      event.currentTarget.setPointerCapture(event.pointerId)
      return
    }
    const state = drag.current
    if (!state) return
    const rect = { x: Math.min(state.anchor.x, position.x), y: Math.min(state.anchor.y, position.y),
      w: Math.abs(state.anchor.x - position.x), h: Math.abs(state.anchor.y - position.y) }
    if (event.type === 'pointermove') {
      setBounds(rect)
      return
    }
    drag.current = undefined
    setBounds(undefined)
    if (!topology || !channel || !onSelect) return
    const inside = ([u, v]: UvPoint) => (repeat || u >= originU && u <= originU + 1 && v >= originV && v <= originV + 1)
      && pointInRect({ x: atlasX(u - originU), y: atlasY(v - originV) }, rect)
    const faceIds = Array.from(topology.faces.values()).filter(face => face.corners.every(corner => inside(corner.uv))).map(face => face.id)
    let ids: readonly string[] = faceIds
    if (mode === 'island') ids = Array.from(new Set(faceIds.map(face => topology.faceIsland.get(face)!)))
    if (mode === 'point') ids = Array.from(topology.points.keys()).filter(id => inside(channel.points[id]))
    if (mode === 'edge') ids = Array.from(topology.edges.values()).filter(edge =>
      edge.uses.some(use => inside(use.from.uv) && inside(use.to.uv))).map(edge => edge.id)
    onSelect(ids, state.mode)
  }
  /** In a transform tool, grab the selected set or the clicked component
   * before the first pointer sample. Selection chords stay click-only. */
  const beginTransform = (id: string, event: PointerEvent<SVGElement>) => {
    if (!direct || !selection?.active || !onSelect || !transformOwner || brushEnabled || event.button !== 0) return
    const operation = selectionModeForModifiers(event)
    if (operation !== 'replace') { event.stopPropagation(); onSelect([id], operation); return }
    const ids = selected.has(id) ? selection.atlas : [id]
    if (!selected.has(id)) onSelect(ids, 'replace')
    transform.begin(event, { mode, ids })
  }
  /** Capture the stable atlas surface so stage rerenders can move or split
   * the visible UV corner without ending the native pointer gesture. */
  const beginPinDrag = (handle: LiveUvPinHandle, target: UvPoint, event: PointerEvent<SVGCircleElement>) => {
    const root = svg.current, ctm = root?.getScreenCTM(), host = root?.ownerDocument.defaultView
    if (!live || !root || !ctm || !host || event.button !== 0 || pinGesture.current) return
    event.preventDefault()
    event.stopPropagation()
    const inverse = ctm.inverse(), startX = event.clientX, startY = event.clientY, scope = live.scope
    const start = new DOMPoint(startX, startY).matrixTransform(inverse)
    let moved = false
    const bound = (value: number) => Math.min(MAX_UV_COORDINATE, Math.max(-MAX_UV_COORDINATE, value))
    /** Convert pointer displacement in the atlas view box to a UV delta. */
    const sample = (point: PointerGestureSample, quality: 'interactive' | 'final') => {
      const owner = liveRef.current
      if (owner?.scope !== scope || !owner.enabled) return
      if (!moved && Math.hypot(point.clientX - startX, point.clientY - startY) < 2) return
      moved = true
      const next = new DOMPoint(point.clientX, point.clientY).matrixTransform(inverse)
      owner.move(handle.id, [bound(target[0] + (next.x - start.x) / 280), bound(target[1] - (next.y - start.y) / 280)], quality)
    }
    pinGesture.current = new PointerGestureSession({
      eventTarget: host,
      move: point => sample(point, 'interactive'),
      up: point => { sample(point, 'final'); pinGesture.current = undefined },
      cancel: () => { pinGesture.current = undefined; if (moved && liveRef.current?.scope === scope) liveRef.current.cancel() },
      diagnostics: { owner: 'uv-live-pin' },
    }, { pointerId: event.pointerId, currentTarget: root, button: event.button, pointerType: event.pointerType })
  }
  const active = modeActive && pointId && (!topology || topology.points.has(pointId)) && channel?.points[pointId]
  const handlesEnabled = !!transformOwner && !brushEnabled && (!!onSelect && !actions?.locked || transformOwner.dragging)
  return <section aria-label="UV layout" tabIndex={0} onKeyDown={event => {
    if (event.defaultPrevented || event.repeat || event.nativeEvent.isComposing || editing
      || (event.target as Element).closest?.('input, select, textarea, [contenteditable], [role="menu"], [role="dialog"]')) return
    const id = shortcutRegistry.resolve(event.nativeEvent, 'modelUv')
    if (!id?.startsWith('modelUv.')) return
    const button = event.currentTarget.querySelector<HTMLButtonElement>(`[data-uv-shortcut="${id}"]:not(:disabled)`)
    if (!button) return
    event.preventDefault()
    event.stopPropagation()
    button.click()
  }} data-uv-selection={selection?.atlas.join(' ')} data-uv-atlas-tile={tile} className={`${styles.preview} ${styles.uvAtlasLayout}`}>
    <div className={styles.previewBar}><strong>{channel?.name ?? layout?.name ?? 'UV layout'}</strong>
      {tiles.size > 1 && <select className={styles.listButton} aria-label="Atlas tile" value={tile} onChange={event => {
        pinGesture.current?.cancel('escape')
        drag.current = undefined
        setBounds(undefined)
        onViewTile(Number(event.target.value))
      }}>{Array.from(tiles.keys(), id => <option key={id} value={id}>{id}</option>)}</select>}
      {outlines && <ModelUvAction label="Display" icon="eye" shortcut="display" hint="Choose which UV overlays appear in the atlas."
        aria-expanded={showDisplay} aria-controls={displayId} onClick={() => setShowDisplay(value => !value)} />}
      {texture?.asset && <ModelUvAction label="Show texture" icon="image" shortcut="textures" hint="Toggle the selected image behind the UV wireframe."
        aria-pressed={texture.visible} onClick={texture.toggle} />}
      {actions && topology && selection && <ModelUvAtlasToolbar mode={modeActive ? mode : undefined}
        onMode={next => {
          if (modeActive && next === mode) { setTool('select'); if (live?.enabled) live.setEnabled(false) }
          selection.toggleMode(next)
        }} tool={tool} onTool={next => {
          setTool(next)
          if (next !== 'select' && live?.enabled) live.setEnabled(false)
        }} actions={actions} live={!!live?.enabled}
        onLive={() => { setTool('select'); live?.setEnabled(!live.enabled) }} disabled={brushEnabled}
        canSelect={!!onSelect && !actions.locked} canClear={!!onSelect && !actions.locked && !!selection.atlas.length}
        onClear={() => onSelect?.([], 'replace')} />}
      {joinPreview && <>
        <ModelUvAction label={`Apply ${joinPreview.label}`} icon="apply" hint="Commit the proposed UV join." onClick={joinPreview.apply} />
        <ModelUvAction label={`Cancel ${joinPreview.label}`} icon="cancel" hint="Discard the proposed UV join." onClick={joinPreview.cancel} />
      </>}
      {live?.state && <>
        <ModelUvAction label="Apply pin move" icon="apply" hint="Commit the pin and its latest valid unwrap."
          disabled={!live.state.canApply || !pinPreview} onClick={pinPreview?.apply} />
        <ModelUvAction label="Cancel pin move" icon="cancel" hint="Discard the live pin preview." onClick={live.cancel} />
      </>}
    </div>
    {outlines && showDisplay && <ModelUvAtlasDisplayControls id={displayId} display={display} tile={tile} />}
    <div className={styles.previewStage} onPointerDownCapture={event => event.currentTarget.closest('section')?.focus({ preventScroll: true })}>{outlines ? <svg ref={svg} role="img" aria-label="Source UV outlines" viewBox={`${x} ${y} ${width} ${height}`}
      style={marqueeEnabled || brush?.canDraw || modeActive && direct ? {
        cursor: direct && modeActive ? 'move' : 'crosshair', touchAction: 'none',
      } : undefined}
      onClick={event => {
        if (modeActive && tool === 'select' && !brushEnabled && !(event.target as Element).closest('[data-uv-face], [data-uv-edge], [data-uv-point], [data-uv-live-pin]'))
          onSelect?.([], 'replace')
      }}
      onPointerDown={brushEnabled ? atlasBrush.begin : marqueeEnabled ? marquee : undefined}
      onPointerMove={brushEnabled ? atlasBrush.move : marqueeEnabled ? marquee : undefined}
      onPointerLeave={brushEnabled ? atlasBrush.leave : undefined}
      onPointerUp={marqueeEnabled ? marquee : undefined} onPointerCancel={() => { drag.current = undefined; setBounds(undefined) }}>
      <defs><clipPath id={tileClipId}><rect {...uvAtlasRect(UNIT_UV_ATLAS_BOUNDS)} /></clipPath></defs>
      <ModelUvAtlasBackdrop tile={tile} display={display} bounds={gridBounds}
        texture={texture?.visible && textureElement instanceof HTMLImageElement ? textureElement : undefined} />
      <g clipPath={repeat ? undefined : `url(#${tileClipId})`}>
        {pack?.tiles.some(item => item.tile === tile) && <>
          {pack.region && <UvPackGuide rect={pack.region} />}
          {pack.reserved.map((rect, index) => <UvPackGuide key={index} rect={rect} reserved />)}
        </>}
        {qualityColors && paths.map(({ id, path }) => {
          const color = qualityColors.get(id)
          return color ? <path key={id} data-uv-quality-face={id} d={path} fill={color} fillOpacity=".6" pointerEvents="none" /> : null
        })}
        <path d={outlines} fill="none" stroke="#82ccff" strokeWidth="1.4" strokeLinejoin="round" />
        {highlighted && <path d={highlighted} fill="#fbbf2438" stroke="#fbbf24" strokeWidth="2" pointerEvents="none" />}
        {quadPath && <path d={quadPath} data-uv-active-quad={activeQuad} fill="none"
          stroke="#34d399" strokeWidth="3" pointerEvents="none" />}
        {quadEdge && <path d={`M${quadEdge}`} stroke="#34d399" strokeWidth="5" pointerEvents="none" />}
        {edges?.map(({ id, path }) => {
          const marked = topology?.seams.has(id), cut = topology?.cuts.has(id), highlighted = mode === 'edge' && selected.has(id)
          return marked || cut || highlighted ? <path key={id} d={path} fill="none" pointerEvents="none"
            stroke={highlighted ? '#fbbf24' : cut ? '#22d3ee' : '#f472b6'} strokeWidth={highlighted ? 3 : 2}
            strokeDasharray={marked && !cut ? '5 3' : undefined} /> : null
        })}
        {modeActive && onSelect && !boxSelect && !brushEnabled && (mode === 'face' || mode === 'island') && faceTargets.map(({ id, path }) => {
          const component = mode === 'island' ? topology?.faceIsland.get(id) : id
          return component && <path key={id} d={path} fill="transparent" stroke="transparent" data-uv-face={id}
            data-uv-component={component} strokeWidth="4" className={styles.uvPoint}
            onPointerDown={event => beginTransform(component, event)}
            onClick={event => { if (!direct) onSelect([component], selectionModeForModifiers(event)) }}><title>{component}</title></path>
        })}
        {modeActive && onSelect && !boxSelect && !brushEnabled && mode === 'edge' && edgeTargets?.map(({ id, path }) => <path key={id} d={path} fill="none" stroke="transparent"
          strokeWidth="8" data-uv-edge={id} className={styles.uvPoint}
          onPointerDown={event => beginTransform(id, event)}
          onClick={event => { if (!direct) onSelect([id], selectionModeForModifiers(event)) }}><title>{id}</title></path>)}
        {channel && Object.entries(channel.points).map(([id, [u, v]]) => {
          const highlighted = modeActive && (mode === 'point' && selected.has(id) || id === pointId)
          // Imported channels retain backing vertices for untouched corners.
          // Draw only points referenced by the displayed topology.
          if (topology && !topology.points.has(id)) return null
          const pin = pinHandles.get(id)
          return <circle key={id} data-uv-point={id} data-uv-pin={pin} cx={atlasX(u - originU)} cy={atlasY(v - originV)} r={highlighted ? 5 : 3}
            fill={highlighted ? '#fbbf24' : pin === 'hard' ? '#fb7185' : pin ? '#c084fc' : '#82ccff'} className={styles.uvPoint}
            pointerEvents={!modeActive || boxSelect || brushEnabled || mode !== 'point' && !!onSelect ? 'none' : undefined}
            onPointerDown={event => { if (mode === 'point') beginTransform(id, event) }}
            onClick={event => {
              if (direct) return
              if (mode === 'point' && onSelect) onSelect([id], selectionModeForModifiers(event))
              else onPoint(id)
            }}><title>{pin ? `${id} · ${pin} pin` : id}</title></circle>
        })}
        {modeActive && !boxSelect && !brushEnabled && mode === 'point' && live?.enabled && live.handles.map(handle => {
          const moved = live.state?.handle.id === handle.id
          const target = moved && live.state ? live.state.target : handle.target
          return <circle key={handle.id} data-uv-live-pin={handle.id} aria-label={`Move UV pin ${handle.pointId}`}
            cx={atlasX(target[0] - originU)} cy={atlasY(target[1] - originV)} r={6} fill="#172033"
            stroke={moved && live.state?.error ? '#f87171' : handle.hard ? '#fb7185' : '#c084fc'}
            strokeWidth={2} style={{ cursor: 'grab', touchAction: 'none' }}
            onPointerDown={event => beginPinDrag(handle, target, event)}>
            <title>{`${handle.pointId} · ${handle.hard ? 'Hard' : 'Soft'} pin target`}</title>
          </circle>
        })}
      </g>
      {brush?.canDraw && <g clipPath={`url(#${tileClipId})`}><UvBrushOverlay hover={atlasBrush.hover} stroke={atlasBrush.stroke}
        radius={brush.settings.radius} resolution={resolution} /></g>}
      {componentScope && !brushEnabled && <ModelUvAtlasTransformGizmo points={transformPoints} origin={origin} bounds={gridBounds} tool={tool}
        enabled={handlesEnabled} onBegin={(event, axis) => transform.begin(event, componentScope, axis)}
        onNudge={(axis, dx, dy, large) => transform.nudge(componentScope, axis, dx, dy, large)} />}
      {bounds && <rect x={bounds.x} y={bounds.y} width={bounds.w} height={bounds.h} fill="#38bdf828" stroke="#38bdf8" pointerEvents="none" />}
      <g fontSize="10" fill="#b4c7df"><text x="16" y="23" textAnchor="end">{originV + 1}</text>
        <text x="16" y="305" textAnchor="end">{originV}</text><text x="299" y="314">{originU + 1}</text></g>
    </svg> : <p>Select a mesh with UV coordinates in the Scene Explorer.</p>}</div>
    {outlines && <div className={styles.previewFooter}>
      {tiles.size > 1 ? `Tile ${tile} · ${resolution[0]} × ${resolution[1]} px` : 'Unit tile'} · {active ? `${pointId} · U ${active[0].toFixed(3)} · V ${active[1].toFixed(3)}` : 'source coordinates'}
      {modeActive && direct && transformOwner?.error && <div role="status" className="text-red-300">{transformOwner.error}</div>}
    </div>}
  </section>
}

/** Frame points referenced by drawn faces. Imported channels can contain
 * backing vertices no longer used by their current corner topology. */
function* visibleAtlasPoints(channel?: ModelUvChannel, topology?: UvTopology, layout?: ModelUvLayout): Iterable<UvPoint> {
  if (channel) {
    for (const id of topology ? Array.from(topology.points.keys()) : Object.keys(channel.points)) {
      const coordinate = channel.points[id]
      if (coordinate) yield coordinate
    }
  } else if (layout) {
    const values = layout.triangles
    for (let i = 0; i < values.length; i += 2) yield [values[i], values[i + 1]]
  }
}

/** Show authored normalized bounds under the packed UV outlines. Fill kept
 * clear for the destination and tinted for reserved geometry. */
function UvPackGuide({ rect: [u0, v0, u1, v1], reserved }: { rect: PackRect; reserved?: boolean }) {
  return <rect data-uv-pack-guide={reserved ? 'reserved' : 'destination'} x={atlasX(u0)} y={atlasY(v1)}
    width={(u1 - u0) * UV_ATLAS_TILE_SIZE} height={(v1 - v0) * UV_ATLAS_TILE_SIZE} pointerEvents="none"
    stroke={reserved ? '#fb923c' : '#7dd3fc'} fill={reserved ? '#fb923c26' : 'none'} strokeDasharray="4 3" />
}

/** Select the active imported chart for inspection. This is viewport state. */
export function ModelUvInspector({ target, layouts, layout, children, onSelect }: {
  target?: string; layouts: readonly ModelUvLayout[]; layout?: ModelUvLayout; children?: ReactNode; onSelect(name: string): void
}) {
  return <section aria-label="UV inspector" className={styles.panel}>
    <header className={styles.panelHeader}><h2>{target ?? 'No mesh selected'}</h2><p>UV coordinates</p></header>
    {children ?? <div className={styles.section}><h3>UV Sets</h3>
      {layout ? <><label className={styles.field}>Displayed set<select value={layout.name} onChange={event => onSelect(event.target.value)}>
        {layouts.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
      </select></label><dl className={styles.facts}>
        <dt>Source triangles</dt><dd>{layout.triangleCount.toLocaleString()}</dd>
        {layout.triangles.length / 6 < layout.triangleCount && <><dt>Preview triangles</dt><dd>{(layout.triangles.length / 6).toLocaleString()}</dd></>}
      </dl></> : <p className={styles.muted}>No UV set is available for the selection.</p>}
    </div>}
    {layout && <p className={styles.muted}>Imported UVs shown in source coordinates.</p>}
  </section>
}

/** Draw the brush in texture pixels before converting to SVG viewBox units.
 * Rectangular textures therefore show the same ellipse as the worker uses. */
function UvBrushOverlay({ hover, stroke, radius, resolution: [width, height] }: {
  hover?: UvPoint; stroke: readonly UvPoint[]; radius: number; resolution: UvPoint
}) {
  const scaleX = UV_ATLAS_TILE_SIZE / width, scaleY = UV_ATLAS_TILE_SIZE / height
  return <g pointerEvents="none" aria-hidden="true">
    {stroke.length > 1 && <polyline data-uv-brush-stroke transform={`translate(${atlasX(0)} ${atlasY(0)}) scale(${scaleX} ${-scaleY})`}
      points={stroke.map(([u, v]) => `${u * width},${v * height}`).join(' ')} stroke="#38bdf8" strokeOpacity=".23"
      fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth={radius * 2} />}
    {hover && <ellipse data-uv-brush-radius cx={atlasX(hover[0])} cy={atlasY(hover[1])} rx={radius * scaleX} ry={radius * scaleY}
      fill="#38bdf815" stroke="#7dd3fc" strokeWidth="1.5" />}
  </g>
}

/** Convert a U/V coordinate to atlas pixels, rotating V into browser orientation. */
function point(u: number, v: number) { return `${atlasX(u).toFixed(2)} ${atlasY(v).toFixed(2)}` }
