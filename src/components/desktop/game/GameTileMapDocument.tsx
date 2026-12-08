'use client'

import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { frameRect } from '@/lib/frameSequence/frameMath'
import { buildSpriteGrid } from '@/lib/frameSequence/spriteGrid'
import type { GameTileAtlasV1, GameTileMapV1, GameTilePaintLayer, GameTilePaintTool } from '@/lib/game/tilemap/types'
import type { FrameSequenceData } from '@/lib/types/media'
import { GameTileMapCanvas, type GameTileMapZoom } from './GameTileMapCanvas'
import modal from './gameSetup.module.css'
import styles from './gameTileMap.module.css'

const tools = { paint: 'Paint', erase: 'Erase', fill: 'Fill' } as const
const layers = { visual: 'Visual', collision: 'Collision' } as const
const paletteColumns = 4

/** Show each atlas frame at its exact crop. The palette is one tab stop and
 * arrow navigation moves the brush between visible frame buttons. */
function TilePalette({ atlas, grid, frame, disabled, onSelect }: {
  atlas: GameTileAtlasV1; grid: FrameSequenceData; frame: number; disabled: boolean; onSelect(frame: number): void
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? grid.frameCount - 1
      : event.key === 'ArrowLeft' ? index - 1 : event.key === 'ArrowRight' ? index + 1
        : event.key === 'ArrowUp' ? index - paletteColumns : event.key === 'ArrowDown' ? index + paletteColumns : undefined
    if (next === undefined) return
    event.preventDefault()
    event.stopPropagation()
    const target = Math.max(0, Math.min(next, grid.frameCount - 1))
    onSelect(target)
    buttons.current[target]?.focus()
  }

  return <div className={styles.swatches} role="group" aria-label="Tile palette"
    style={{ '--game-tile-atlas-image': `url(${JSON.stringify(atlas.asset.url)})` } as CSSProperties}>
    {Array.from({ length: grid.frameCount }, (_, index) => {
      const { sx, sy, sw, sh } = frameRect(index, grid)
      return <button key={index} type="button" aria-label={`Tile ${index + 1}`} aria-pressed={frame === index}
        title={`Tile ${index + 1}`} tabIndex={frame === index ? 0 : -1} disabled={disabled}
        ref={button => { buttons.current[index] = button }} onClick={() => onSelect(index)} onKeyDown={event => navigate(event, index)}>
        <span aria-hidden="true" className={styles.tileCrop} style={{
          backgroundSize: `${atlas.asset.width * 100 / sw}% ${atlas.asset.height * 100 / sh}%`,
          backgroundPosition: `${sx * 100 / Math.max(1, atlas.asset.width - sw)}% ${sy * 100 / Math.max(1, atlas.asset.height - sh)}%`,
        }} />
      </button>
    })}
  </div>
}

/** The workbench keeps brush and presentation state local. Every committed
 * operation uses the existing Game command and history owner. The dialog can
 * remain open through Undo of map creation so Redo restores the same map. */
export function GameTileMapDocument({ map, atlas, levelName, disabled, canUndo, canRedo, onPaint, onUndo, onRedo, onClose }: {
  map?: GameTileMapV1
  atlas?: GameTileAtlasV1
  levelName: string
  disabled: boolean
  canUndo: boolean
  canRedo: boolean
  onPaint(previous: GameTileMapV1, next: GameTileMapV1, layer: GameTilePaintLayer, tool: GameTilePaintTool): boolean
  onUndo(): void
  onRedo(): void
  onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [layer, setLayer] = useState<GameTilePaintLayer>('visual')
  const [tool, setTool] = useState<GameTilePaintTool>('paint')
  const [frame, setFrame] = useState(0)
  const [overlay, setOverlay] = useState(true)
  const [zoom, setZoom] = useState<GameTileMapZoom>('fit')
  const grid = useMemo(() => atlas && buildSpriteGrid(atlas.asset.id, { imageWidth: atlas.asset.width, imageHeight: atlas.asset.height,
    columns: atlas.columns, rows: atlas.rows, frameCount: atlas.frameCount }), [atlas])
  const selected = grid ? Math.min(frame, grid.frameCount - 1) : 0
  const available = !!map && !!atlas && !!grid
  useNativeModal(dialog, '[data-game-tile-map-canvas], [data-game-tile-map-close]')

  /** Route workbench undo shortcuts to the project command instead of the
   * background Scene workspace, including steps that remove the current map. */
  function keyDown(event: KeyboardEvent<HTMLDialogElement>) {
    event.stopPropagation()
    if (event.defaultPrevented || event.altKey || (!event.metaKey && !event.ctrlKey) || event.key.toLowerCase() !== 'z') return
    event.preventDefault()
    if (!disabled && (event.shiftKey ? canRedo : canUndo)) (event.shiftKey ? onRedo : onUndo)()
  }

  return <dialog ref={dialog} className={`${modal.dialog} ${styles.document}`} aria-label="TileMap editor"
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={keyDown}>
    <div className={styles.shell}>
      <header className={styles.heading}>
        <div>
          <h2>{map?.name ?? 'TileMap'}</h2>
          <p>{levelName}{map && ` · ${map.columns} × ${map.rows} cells · ${map.cellWidth} × ${map.cellHeight} du · Origin ${map.x}, ${map.y}`}</p>
        </div>
        <div className={styles.buttons}>
          <button className="desktop-project-button" type="button" disabled={disabled || !canUndo} onClick={onUndo}>Undo</button>
          <button className="desktop-project-button" type="button" disabled={disabled || !canRedo} onClick={onRedo}>Redo</button>
          <button className="desktop-project-button" type="button" data-game-tile-map-close="" onClick={onClose}>Close</button>
        </div>
      </header>
      {available && map && atlas && grid ? <>
        <div className={styles.toolbar}>
          <div className={styles.buttons} role="group" aria-label="TileMap layer">
            {(Object.keys(layers) as GameTilePaintLayer[]).map(value => <button key={value} type="button"
              className="desktop-project-button" aria-pressed={layer === value} onClick={() => setLayer(value)}>{layers[value]}</button>)}
          </div>
          <div className={styles.buttons} role="group" aria-label="TileMap tools">
            {(Object.keys(tools) as GameTilePaintTool[]).map(value => <button key={value} type="button"
              className="desktop-project-button" aria-pressed={tool === value} disabled={disabled}
              onClick={() => setTool(value)}>{tools[value]}</button>)}
          </div>
          <label className={styles.check}><input type="checkbox" checked={overlay} onChange={event => setOverlay(event.currentTarget.checked)} /> Show collision</label>
          <label className={styles.zoom}>Zoom
            <select aria-label="TileMap zoom" value={zoom} onChange={event => setZoom(event.currentTarget.value as GameTileMapZoom)}>
              <option value="fit">Fit</option><option value="100">100%</option><option value="200">200%</option>
            </select>
          </label>
        </div>
        <div className={styles.workbench}>
          <aside className={styles.palette} aria-label="Tileset">
            <h3>{atlas.name}</h3>
            <p className={styles.note}>{grid.frameCount} tiles · Revision {atlas.revision}</p>
            <TilePalette atlas={atlas} grid={grid} frame={selected} onSelect={setFrame} disabled={layer === 'collision' || disabled} />
          </aside>
          <GameTileMapCanvas map={map} atlas={atlas} grid={grid} layer={layer} tool={tool} frame={selected}
            overlay={overlay} zoom={zoom} disabled={disabled} onPaint={onPaint} />
        </div>
      </> : <p className={styles.issue} role="status">{map ? 'The linked Tileset is unavailable.' : 'This TileMap is no longer on the Level.'}</p>}
    </div>
  </dialog>
}
