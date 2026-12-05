'use client'

import { useState, type FormEvent } from 'react'
import { DesktopCreationPage } from '@/components/desktop/DesktopCreationPage'
import ScrubInput from '@/components/inputs/ScrubInput'
import styles from '@/components/desktop/DesktopCreationPage.module.css'
import { editImageDocument, IMAGE_DOCUMENT_LIMITS, newImageDocument, type ImageDocumentSnapshot } from '@/lib/asset/imageDocument'
import { imageSheetLayout } from '@/lib/asset/imageDocument/output'
import { resolveDocumentName } from '@/lib/editor/documentName'

const presets = [256, 512, 1024, 2048]

/** Collect the initial canvas and optional sprite timing. Creation prepares a
 * validated document in memory; the image editor still owns publishing it. */
export function TextureCreationPage({ onCreate, onCancel, occupiedNames }: {
  onCreate(draft: ImageDocumentSnapshot): void
  onCancel(): void
  occupiedNames: readonly string[]
}) {
  const [name, setName] = useState('')
  const [size, setSize] = useState({ width: 512, height: 512 })
  const [sizeRevision, setSizeRevision] = useState(0)
  const [animated, setAnimated] = useState(false)
  const [frames, setFrames] = useState(4)
  const [fps, setFps] = useState(12)
  const [error, setError] = useState('')
  const limit = animated ? IMAGE_DOCUMENT_LIMITS.animatedDimension : IMAGE_DOCUMENT_LIMITS.dimension
  const aspect = size.width / size.height

  /** Open the requested canvas only when typed inputs and sprite output fit. */
  const create = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const invalid = event.currentTarget.querySelector<HTMLInputElement>('input[aria-invalid="true"]')
    if (invalid) { invalid.focus(); return }
    setError('')
    try {
      let document = newImageDocument(size.width, size.height, resolveDocumentName(name, occupiedNames))
      if (animated) {
        document = editImageDocument(document, { kind: 'metadata', fps })
        for (let index = 1; index < frames; index++) document = editImageDocument(document, { kind: 'addFrame' })
        imageSheetLayout(document)
      }
      onCreate({ document, assets: [] })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The image could not be created.')
    }
  }

  return <DesktopCreationPage title="New image" icon="image" description="Create a texture or an animated sprite." onBack={onCancel} aside={
    <section className={styles.summary} aria-label="Canvas preview">
      <h2>Canvas preview</h2>
      <div className={styles.preview} aria-hidden="true">
        <div className={styles.frame} style={{ width: Math.min(174, 136 * aspect), height: Math.min(136, 174 / aspect) }} />
      </div>
      <div className={styles.summaryLine}>
        <span>{size.width} × {size.height} px</span>
        {animated && <span>{frames} frames · {fps} FPS</span>}
      </div>
    </section>
  }>
    <form className={styles.form} aria-label="Create an image" onSubmit={create}>
      <div className={styles.fields}>
        <label className={styles.field}>Document name
          <input autoFocus type="text" placeholder="Leave blank for an automatic name"
            value={name} maxLength={200} onChange={event => setName(event.target.value)} />
        </label>
        <label className={styles.field}>Document type
          <select value={animated ? 'sprite' : 'texture'} onChange={event => {
            const sprite = event.target.value === 'sprite'
            setAnimated(sprite)
            if (sprite) setSize(current => ({
              width: Math.min(current.width, IMAGE_DOCUMENT_LIMITS.animatedDimension),
              height: Math.min(current.height, IMAGE_DOCUMENT_LIMITS.animatedDimension),
            }))
            setError('')
          }}>
            <option value="texture">Texture</option>
            <option value="sprite">Animated sprite</option>
          </select>
        </label>
      </div>
      <fieldset>
        <legend>Canvas presets</legend>
        <div className={styles.presets}>
          {presets.map(edge => <button key={edge} type="button" className={styles.preset}
            aria-pressed={size.width === edge && size.height === edge} onClick={() => {
              setSize({ width: edge, height: edge })
              setSizeRevision(revision => revision + 1)
              setError('')
            }}>{edge} × {edge}</button>)}
        </div>
      </fieldset>
      <div className={styles.fields} key={`${animated}:${sizeRevision}`}>
        <div className={styles.field}>Width (px)
          <ScrubInput value={size.width} fieldLabel="Width (px)" min={1} max={limit} integer resetValue={512}
            onChange={width => { setSize(current => ({ ...current, width })); setError('') }} />
        </div>
        <div className={styles.field}>Height (px)
          <ScrubInput value={size.height} fieldLabel="Height (px)" min={1} max={limit} integer resetValue={512}
            onChange={height => { setSize(current => ({ ...current, height })); setError('') }} />
        </div>
      </div>
      {animated && <div className={styles.fields}>
        <div className={styles.field}>Frames
          <ScrubInput value={frames} fieldLabel="Frames" min={2} max={IMAGE_DOCUMENT_LIMITS.frames} integer resetValue={4}
            onChange={value => { setFrames(value); setError('') }} />
        </div>
        <div className={styles.field}>Frame rate (fps)
          <ScrubInput value={fps} fieldLabel="Frame rate (fps)" min={1} max={60} integer resetValue={12}
            onChange={value => { setFps(value); setError('') }} />
        </div>
      </div>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.actions}>
        <button type="submit" className="desktop-project-button desktop-primary">Create image</button>
        <button type="button" className="desktop-project-button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  </DesktopCreationPage>
}
