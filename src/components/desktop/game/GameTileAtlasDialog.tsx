'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { frameAtTime, frameRect } from '@/lib/frameSequence/frameMath'
import { buildSpriteGrid } from '@/lib/frameSequence/spriteGrid'
import { readGameTileAtlasImage } from '@/lib/game/tilemap/atlasFile'
import { GAME_TILE_ATLAS_MAX_FRAMES, type GameTileAtlasV1 } from '@/lib/game/tilemap/types'
import { GAME_TILE_IMAGE_MIMES } from '@/lib/game/tilemap/validation'
import type { FrameSequenceData } from '@/lib/types/media'
import dialogStyles from './gameViewportSettings.module.css'
import workspaceStyles from './gameWorkspace.module.css'
import styles from './gameTileAtlasDialog.module.css'

export type GameTileAtlasRequest = { kind: 'import'; atlasKind: GameTileAtlasV1['kind']; folder?: string }
  | { kind: 'preview'; atlas: GameTileAtlasV1 }
  | { kind: 'reimport'; atlas: GameTileAtlasV1 }

type AtlasImage = GameTileAtlasV1['asset']
const DEFAULT_FPS = 12

/** Show the full atlas and the current cell from the same source rectangles
 * used by sprite playback. The preview clock is local and stops on close. */
function AtlasPreview({ image, sequence, animate }: { image: AtlasImage; sequence?: FrameSequenceData; animate: boolean }) {
  const [frame, setFrame] = useState(0)
  const [playing, setPlaying] = useState(false)
  const preview = useRef<HTMLDivElement>(null)
  const frameCount = sequence?.frameCount ?? 0
  const current = Math.max(0, Math.min(frame, frameCount - 1))
  const rect = sequence && frameRect(current, sequence)
  useEffect(() => {
    const view = preview.current?.ownerDocument.defaultView
    if (!view || !playing || !sequence) return
    let handle = 0
    let start: number | undefined
    const play = (time: number) => {
      start ??= time
      setFrame(frameAtTime(time, start, sequence))
      handle = view.requestAnimationFrame(play)
    }
    handle = view.requestAnimationFrame(play)
    return () => view.cancelAnimationFrame(handle)
  }, [playing, sequence])
  return <div ref={preview} className={styles.preview}>
    <div className={styles.sheet} style={{ inlineSize: `min(100%, ${Math.min(340, image.width * 220 / image.height)}px)`,
      aspectRatio: `${image.width} / ${image.height}` }}>
      <img src={image.url} alt="Source atlas" draggable={false} />
      {sequence && <div className={styles.grid} aria-hidden="true" style={{ backgroundSize: `${100 / sequence.columns}% ${100 / sequence.rows}%` }} />}
      {rect && <div className={styles.selection} aria-hidden="true" style={{ left: `${100 * rect.sx / image.width}%`, top: `${100 * rect.sy / image.height}%`,
        inlineSize: `${100 * rect.sw / image.width}%`, blockSize: `${100 * rect.sh / image.height}%` }} />}
    </div>
    {sequence && rect && <section className={styles.cellPreview} aria-label="Cell preview">
      <div className={styles.cell} style={{ inlineSize: `min(100%, ${Math.min(150, rect.sw * 130 / rect.sh)}px)`,
        aspectRatio: `${rect.sw} / ${rect.sh}` }}>
        <img src={image.url} alt="Selected cell" draggable={false} style={{ inlineSize: `${100 * sequence.columns}%`,
          blockSize: `${100 * sequence.rows}%`, left: `${-100 * rect.sx / rect.sw}%`, top: `${-100 * rect.sy / rect.sh}%` }} />
      </div>
      {frameCount > 1 && <label className={styles.field}><span>{animate ? 'Preview frame' : 'Preview tile'}</span>
        <ScrubInput fieldLabel={animate ? 'Preview frame' : 'Preview tile'} value={current + 1} min={1} max={frameCount}
          integer step={1} resetValue={1} onChange={value => { setPlaying(false); setFrame(value - 1) }} />
      </label>}
      {animate && frameCount > 1 && <button type="button" className="desktop-project-button" aria-pressed={playing}
        onClick={() => setPlaying(value => !value)}>{playing ? 'Pause frames' : 'Play frames'}</button>}
    </section>}
  </div>
}

/** Decode a bounded local image, preview authored grid values, and commit one
 * source command when confirmed. Reimport retains the saved grid and revision
 * captured at open. Closing or replacing a pending image aborts its read. */
export function GameTileAtlasDialog({ request, disabled, onApply, onClose }: {
  request: GameTileAtlasRequest
  disabled: boolean
  onApply(atlas: GameTileAtlasV1): string | undefined
  onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = useRef<AbortController>()
  const previous = request.kind === 'import' ? undefined : request.atlas
  const atlasKind = request.kind === 'import' ? request.atlasKind : request.atlas.kind
  const sprite = atlasKind === 'sprite-sheet'
  const role = sprite ? 'Sprite Sheet' : 'Tileset'
  const previewOnly = request.kind === 'preview'
  const reimport = request.kind === 'reimport'
  const title = previewOnly ? `${role} Preview` : reimport ? `Reimport ${role.toLowerCase()}` : `Import ${role}`
  useNativeModal(dialog, previewOnly ? '[data-atlas-close]' : '[data-atlas-input]')
  useEffect(() => () => pending.current?.abort(), [])
  const [image, setImage] = useState<AtlasImage | undefined>(previewOnly ? previous?.asset : undefined)
  const [name, setName] = useState(previous?.name ?? '')
  const [columns, setColumns] = useState(previous?.columns ?? 1)
  const [rows, setRows] = useState(previous?.rows ?? 1)
  const [frameCount, setFrameCount] = useState(previous?.frameCount ?? 0)
  const [fps, setFps] = useState(previous?.fps ?? DEFAULT_FPS)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string>()
  const count = previous?.frameCount ?? (sprite && frameCount ? Math.min(frameCount, columns * rows) : columns * rows)
  const { sequence, gridIssue } = useMemo(() => {
    if (!image) return {}
    if (columns * rows > GAME_TILE_ATLAS_MAX_FRAMES) return { gridIssue: `Use at most ${GAME_TILE_ATLAS_MAX_FRAMES} cells.` }
    if (image.width % columns || image.height % rows) return { gridIssue: 'Columns and rows must divide the source pixels evenly.' }
    return { sequence: buildSpriteGrid(image.id, { imageWidth: image.width, imageHeight: image.height, columns, rows, frameCount: count, fps }) }
  }, [image, columns, rows, count, fps])

  /** Only the latest decode for this dialog can update its local preview. */
  const read = async (file: File) => {
    pending.current?.abort()
    const request = new AbortController()
    pending.current = request
    setLoading(true)
    setError(undefined)
    setImage(undefined)
    try {
      const next = await readGameTileAtlasImage(file, request.signal)
      if (request.signal.aborted) return
      setImage(next)
      setName(value => value || file.name.replace(/\.[^.]+$/, '').trim().slice(0, 80) || role)
    } catch (failure) {
      if (!request.signal.aborted) setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      if (!request.signal.aborted) setLoading(false)
    }
  }

  return <dialog ref={dialog} aria-label={title} className={`${dialogStyles.dialog} ${styles.dialog}`}
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={event => event.stopPropagation()}>
    <form onSubmit={event => {
      event.preventDefault()
      if (previewOnly || disabled || loading || !image || !sequence || !name.trim()) return
      const result = onApply({ version: 1, id: previous?.id ?? crypto.randomUUID(), revision: previous?.revision ?? 1,
        name: name.trim(), kind: atlasKind, asset: image, columns, rows, frameCount: count, fps })
      if (result) setError(result)
      else onClose()
    }}>
      <h2>{title}</h2>
      {previous && <p className={styles.summary}>{previous.name} · Revision {previous.revision}</p>}
      {!previewOnly && <label className={styles.field}><span>Source image</span>
        <input type="file" accept={GAME_TILE_IMAGE_MIMES.join(',')} data-atlas-input disabled={disabled}
          onChange={event => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) void read(file)
          }} />
      </label>}
      {request.kind === 'import' && <>
        <label className={styles.field}><span>Asset name</span>
          <input type="text" maxLength={80} value={name} disabled={disabled} onChange={event => setName(event.currentTarget.value)} />
        </label>
        <div className={styles.fields}>
          {([['Columns', columns, setColumns], ['Rows', rows, setRows]] as const).map(([label, value, change]) =>
            <label key={label} className={styles.field}><span>{label}</span>
              <ScrubInput fieldLabel={label} value={value} min={1} max={GAME_TILE_ATLAS_MAX_FRAMES} integer step={1}
                resetValue={1} onChange={change} disabled={disabled} />
            </label>)}
          {sprite && <>
            <label className={styles.field}><span>Frame count</span>
              <ScrubInput fieldLabel="Frame count" value={count} min={1} max={Math.min(GAME_TILE_ATLAS_MAX_FRAMES, columns * rows)}
                integer step={1} resetValue={Math.min(GAME_TILE_ATLAS_MAX_FRAMES, columns * rows)} onChange={setFrameCount} disabled={disabled} />
            </label>
            <label className={styles.field}><span>Frames per second</span>
              <ScrubInput fieldLabel="Frames per second" value={fps} min={1} max={120} integer step={1} resetValue={DEFAULT_FPS}
                onChange={setFps} disabled={disabled} />
            </label>
          </>}
        </div>
      </>}
      {image && <>
        <AtlasPreview image={image} sequence={sequence} animate={sprite} />
        <p className={styles.summary}>{image.width} × {image.height} px · {columns} × {rows} grid
          {sequence && ` · ${sequence.frameWidth} × ${sequence.frameHeight} px cells · ${count} ${sprite ? 'frame' : 'tile'}${count === 1 ? '' : 's'}`}
          {sprite && ` · ${fps} fps`}
        </p>
      </>}
      {loading && <p role="status" className={styles.summary}>Reading source image…</p>}
      {(error || gridIssue) && <p role="alert" className={workspaceStyles.error}>{error ?? gridIssue}</p>}
      <footer className={workspaceStyles.groupActions}>
        <button type="button" data-atlas-close className="desktop-project-button" onClick={onClose}>{previewOnly ? 'Close' : 'Cancel'}</button>
        {!previewOnly && <button type="submit" className="desktop-project-button desktop-primary"
          disabled={disabled || loading || !image || !sequence || !name.trim()}>{reimport ? 'Reimport' : 'Import'}</button>}
      </footer>
    </form>
  </dialog>
}
