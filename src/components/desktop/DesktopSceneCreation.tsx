'use client'

import { useRef, useState, type FormEvent } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { Project2DSceneSettings } from '@/lib/editor/session/Project2DWorkspace'
import { COMPOSITION_SETTINGS_LIMITS, compositionSettingsValid } from '@/lib/scene/compositionSettings'
import { DesktopCreationPage } from './DesktopCreationPage'
import styles from './DesktopCreationPage.module.css'

const formats = [
  { name: 'Landscape', width: 1920, height: 1080 },
  { name: 'Square', width: 1080, height: 1080 },
  { name: 'Portrait', width: 1080, height: 1920 },
] as const
const limits = COMPOSITION_SETTINGS_LIMITS

/** Collect a named scene and its initial output size before opening the editor.
 * 2D timing is saved in milliseconds. The host validates the name and applies
 * the draft to its project only on successful submission. */
export function DesktopSceneCreation({ kind, name: suggestedName, initial, onCreate, onClose }: {
  kind: '2D' | '3D'
  name: string
  initial: Project2DSceneSettings
  onCreate(name: string, settings: Project2DSceneSettings): string | undefined | Promise<string | undefined>
  onClose(): void
}) {
  const [name, setName] = useState(suggestedName)
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submitInFlight = useRef(false)
  const is2d = kind === '2D'
  const min = is2d ? limits.minSize : 32, max = is2d ? limits.maxSize : 2048
  const { width, height, frameRate, durationMs, backgroundColor } = draft
  const aspect = width / height
  const update = (patch: Partial<Project2DSceneSettings>) => { setDraft(current => ({ ...current, ...patch })); setError('') }

  /** Admit one submission at a time, leaving a rejected draft available for correction. */
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitInFlight.current) return
    const invalid = event.currentTarget.querySelector<HTMLInputElement>('input[aria-invalid="true"]')
    if (invalid) { invalid.focus(); setError('Correct the highlighted value before creating the scene.'); return }
    if (is2d && !compositionSettingsValid(draft)) { setError('Enter valid canvas dimensions and timing.'); return }
    submitInFlight.current = true
    setBusy(true)
    try {
      const failure = await onCreate(name, draft)
      if (failure) setError(failure)
      else onClose()
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
    finally { submitInFlight.current = false; setBusy(false) }
  }

  return <DesktopCreationPage title={`New ${kind} scene`} icon={is2d ? 'layers' : 'box'} onBack={busy ? undefined : onClose}
    description={is2d ? 'Set the canvas and timing for your animation.' : 'Set the render frame for your 3D scene.'}
    aside={<section className={styles.summary} aria-label="Frame preview">
      <h2>Frame preview</h2>
      <div className={styles.preview} aria-hidden="true">
        <div className={styles.frame} style={{ width: Math.min(174, 136 * aspect), height: Math.min(136, 174 / aspect), backgroundColor: is2d ? backgroundColor : undefined }}>
          {!is2d && <WelcomeIcon name="box" size={32} />}
        </div>
      </div>
      <div className={styles.summaryLine}><span>{width} × {height} px</span>{is2d && <span>{frameRate} FPS · {durationMs / 1000} s</span>}</div>
    </section>}>
    <form className={styles.form} onSubmit={create} aria-busy={busy}>
      <label className={styles.field}>Scene name<input autoFocus required maxLength={80} value={name} disabled={busy}
        onChange={event => { setName(event.currentTarget.value); setError('') }} /></label>
      <fieldset disabled={busy}>
        <legend>{is2d ? 'Canvas size' : 'Render frame'}</legend>
        <div className={styles.presets}>{formats.map(format => <button key={format.name} type="button" className={styles.preset}
          aria-pressed={width === format.width && height === format.height}
          onClick={() => update({ width: format.width, height: format.height })}>
          <strong>{format.name}</strong><small>{format.width} × {format.height}</small>
        </button>)}</div>
      </fieldset>
      <div className={styles.fields}>
        <div className={styles.field}>Width (px)<ScrubInput fieldLabel="Width (px)" value={width} disabled={busy}
          min={min} max={max} integer resetValue={initial.width} onChange={value => update({ width: value })} /></div>
        <div className={styles.field}>Height (px)<ScrubInput fieldLabel="Height (px)" value={height} disabled={busy}
          min={min} max={max} integer resetValue={initial.height} onChange={value => update({ height: value })} /></div>
      </div>
      {is2d && <>
        <div className={styles.fields}>
          <div className={styles.field}>Frame rate<ScrubInput fieldLabel="Frame rate" value={frameRate} disabled={busy}
            min={limits.minFps} max={limits.maxFps} resetValue={initial.frameRate} onChange={value => update({ frameRate: value })} /></div>
          <div className={styles.field}>Duration (seconds)<ScrubInput fieldLabel="Duration (seconds)" value={durationMs / 1000}
            min={0} max={limits.maxDurationMs / 1000} step={.1} resetValue={initial.durationMs / 1000} disabled={busy}
            onChange={value => update({ durationMs: Math.round(value * 1000) })} /></div>
        </div>
        <label className={styles.field}>Background color<input type="color" value={backgroundColor} disabled={busy}
          onChange={event => update({ backgroundColor: event.currentTarget.value })} /></label>
      </>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div className={styles.actions}>
        <button type="submit" className="desktop-project-button desktop-primary" disabled={busy}>{busy ? 'Creating…' : 'Create scene'}</button>
        <button type="button" className="desktop-project-button" onClick={onClose} disabled={busy}>Cancel</button>
      </div>
    </form>
  </DesktopCreationPage>
}
