'use client'

import { useEffect, useId, useRef } from 'react'
import { atlasX, atlasY, UV_ATLAS_TILE_SIZE } from './uvAtlasCoordinates'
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

/** Place an eight-cell checker and the selected reference below UV geometry.
 * An already decoded native image is fitted to the normalized tile. Its top
 * row maps to V=1 and its bottom row to V=0. This layer consumes no pointer
 * input and never changes the resolution used by a UV command. */
export function ModelUvAtlasBackdrop({ tile, display, texture }: {
  tile: number
  display: ReturnType<typeof useModelUvAtlasDisplay>
  texture?: HTMLImageElement
}) {
  const pattern = useId()
  const host = useRef<HTMLDivElement>(null)
  const image = display.reference?.tile === tile && display.showReference ? display.reference.image : undefined
  useEffect(() => {
    const target = host.current
    if (!image || !target) return
    target.append(image)
    return () => { if (image.parentNode === target) target.removeChild(image) }
  }, [image])

  const x = atlasX(0), y = atlasY(1), size = UV_ATLAS_TILE_SIZE, cell = size / UV_CHECKER.cells
  return <g pointerEvents="none" aria-hidden="true">
    {display.checker && <>
      <defs><pattern id={pattern} x={x} y={y} width={2 * cell} height={2 * cell} patternUnits="userSpaceOnUse">
        <rect width={2 * cell} height={2 * cell} fill={UV_CHECKER.light} />
        <rect width={cell} height={cell} fill={UV_CHECKER.dark} />
        <rect x={cell} y={cell} width={cell} height={cell} fill={UV_CHECKER.dark} />
      </pattern></defs>
      <rect data-uv-atlas-checker={tile} x={x} y={y} width={size} height={size} fill={`url(#${pattern})`} />
    </>}
    {texture && !image && <image data-uv-atlas-texture={tile} href={texture.currentSrc || texture.src}
      x={x} y={y} width={size} height={size} preserveAspectRatio="none" />}
    {image && <foreignObject data-uv-atlas-reference={tile} x={x} y={y} width={size} height={size}>
      <div ref={host} className={styles.uvAtlasImage} />
    </foreignObject>}
  </g>
}
