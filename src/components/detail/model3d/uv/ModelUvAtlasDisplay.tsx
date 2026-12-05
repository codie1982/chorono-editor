'use client'

import { useEffect, useId, useRef } from 'react'
import { atlasX, atlasY, UV_ATLAS_TILE_SIZE, uvAtlasRect, type UvAtlasBounds } from './uvAtlasCoordinates'
import { UV_CHECKER, type useModelUvAtlasDisplay } from './useModelUvAtlasDisplay'
import styles from '../ModelTaskWorkspace.module.css'

/** Edit view settings for the active atlas tile. The file input has no path
 * into the project image picker or its asset import command. */
export function ModelUvAtlasDisplayControls({ id, tile, display }: {
  id: string
  tile: number
  display: ReturnType<typeof useModelUvAtlasDisplay>
}) {
  const input = useRef<HTMLInputElement>(null)
  const { reference, loading, error } = display
  return <section id={id} aria-label="UV atlas display" className={styles.uvAtlasDisplay}>
    <div className={styles.uvActions}>
      <label><input type="checkbox" checked={display.checker}
        onChange={event => display.setChecker(event.target.checked)} /> Checker background</label>
      <label><input type="checkbox" checked={display.checkerOnModel} disabled={!display.checker}
        onChange={event => display.setCheckerOnModel(event.target.checked)} /> Show on Model</label>
      {reference && <label><input type="checkbox" checked={display.showReference}
        onChange={event => display.setShowReference(event.target.checked)} /> Show reference image</label>}
    </div>
    <div className={styles.uvActions}>
      <input ref={input} type="file" accept="image/*" hidden onChange={event => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) void display.load(file, tile)
      }} />
      <button type="button" className={styles.listButton} onClick={() => input.current?.click()}>
        {reference ? 'Replace reference image' : 'Open reference image'}
      </button>
      {(reference || loading || error) && <button type="button" className={styles.listButton} onClick={display.clear}>Clear reference</button>}
    </div>
    {loading && <p role="status">Opening {loading}…</p>}
    {error && <p role="alert">{error}</p>}
    {reference && <p className={styles.muted} title={reference.name}>{reference.name} · {reference.width} × {reference.height} px · Tile {reference.tile}</p>}
  </section>
}

/** Repeat the guide background without allocating an element per tile. An
 * already decoded image still belongs to the active authored tile. Its top
 * row maps to V=1 and its bottom to V=0. The guides do not handle input. */
export function ModelUvAtlasBackdrop({ tile, display, texture, bounds }: {
  tile: number
  display: ReturnType<typeof useModelUvAtlasDisplay>
  texture?: HTMLImageElement
  bounds: UvAtlasBounds
}) {
  const checkerPattern = useId(), gridPattern = useId()
  const host = useRef<HTMLDivElement>(null)
  const image = display.reference?.tile === tile && display.showReference ? display.reference.image : undefined
  useEffect(() => {
    const target = host.current
    if (!image || !target) return
    target.append(image)
    return () => { if (image.parentNode === target) target.removeChild(image) }
  }, [image])

  const x = atlasX(0), y = atlasY(1), size = UV_ATLAS_TILE_SIZE, cell = size / UV_CHECKER.cells
  const rect = uvAtlasRect(bounds)
  return <g pointerEvents="none" aria-hidden="true">
    <rect {...rect} fill="#132236" />
    {display.checker && <>
      <defs><pattern id={checkerPattern} x={x} y={y} width={2 * cell} height={2 * cell} patternUnits="userSpaceOnUse">
        <rect width={2 * cell} height={2 * cell} fill={UV_CHECKER.light} />
        <rect width={cell} height={cell} fill={UV_CHECKER.dark} />
        <rect x={cell} y={cell} width={cell} height={cell} fill={UV_CHECKER.dark} />
      </pattern></defs>
      <rect data-uv-atlas-checker={tile} {...rect} fill={`url(#${checkerPattern})`} />
    </>}
    {texture && !image && <image data-uv-atlas-texture={tile} href={texture.currentSrc || texture.src}
      x={x} y={y} width={size} height={size} preserveAspectRatio="none" />}
    {image && <foreignObject data-uv-atlas-reference={tile} x={x} y={y} width={size} height={size}>
      <div ref={host} className={styles.uvAtlasImage} />
    </foreignObject>}
    <defs><pattern id={gridPattern} x={x} y={y} width={size} height={size} patternUnits="userSpaceOnUse">
      <path d="M0 70H280M0 140H280M0 210H280M70 0V280M140 0V280M210 0V280" stroke="#344966" />
      <rect width={size} height={size} fill="none" stroke="#6580a4" />
    </pattern></defs>
    <rect data-uv-atlas-grid="" {...rect} fill={`url(#${gridPattern})`} stroke="#6580a4" />
    <rect x={x} y={y} width={size} height={size} fill="none" stroke="#82a1c9" />
  </g>
}
