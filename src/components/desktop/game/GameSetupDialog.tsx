'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import {
  DEFAULT_GAME_SETTINGS, gameDisplayIssue, gameNameIssue, type GameSetupRequest, type GameTemplate,
} from '@/lib/game/setup/gameSettings'
import { GameDisplayFields, GameTargetField } from './GameSetupFields'
import styles from './gameSetup.module.css'

const templates: readonly { id: string; label: string; description: string; choice?: GameTemplate }[] = [
  { id: 'blank', label: 'Blank 2D', description: 'Empty level with a start point.', choice: 'blank-2d' },
  { id: 'top-down', label: 'Top Down', description: 'Player and four-direction movement.', choice: 'top-down' },
  { id: 'platformer', label: 'Platformer', description: 'Requires platform movement.' },
  { id: 'isometric', label: 'Isometric', description: 'Requires isometric tools.' },
  // TODO(Game Setup GS-3D-01): Enable Blank 3D with the versioned spatial template and validated starter assets.
  { id: 'blank-3d', label: 'Blank 3D', description: 'Requires 3D Game runtime.' },
]
const steps = ['Template', 'Project defaults', 'Review'] as const

/** Collect one new game in a private draft. Only Create Game calls the project
 * owner. A rejected command leaves the wizard and its draft open. */
export function GameSetupDialog({ onCreate, onClose }: {
  onCreate(request: GameSetupRequest): boolean | void
  onClose(): void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const progressHeading = useRef<HTMLHeadingElement>(null)
  const errorId = useId()
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState<GameSetupRequest>(() => ({
    name: 'Game', template: DEFAULT_GAME_SETTINGS.template, display: DEFAULT_GAME_SETTINGS.display, buildProfile: 'web',
  }))
  const [error, setError] = useState<string>()
  useNativeModal(ref, 'input[type="radio"]:checked')
  useEffect(() => {
    if (step > 0) progressHeading.current?.focus()
    else ref.current?.querySelector<HTMLElement>('input[type="radio"]:checked')?.focus()
  }, [step])

  /** Preserve field edits between screens and clear errors when correcting them. */
  const edit = (update: Partial<GameSetupRequest>) => {
    setDraft(previous => ({ ...previous, ...update }))
    setError(undefined)
  }

  /** Progress through the wizard and perform the single creation command. */
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const invalidInput = event.currentTarget.querySelector<HTMLElement>('[aria-invalid="true"]')
    const issue = step > 0 ? gameNameIssue(draft.name) ?? gameDisplayIssue(draft.display) : undefined
    if (issue || invalidInput) {
      invalidInput?.focus()
      setError(issue ?? 'Correct the highlighted setting before continuing.')
      return
    }
    if (step < steps.length - 1) { setStep(step + 1); return }
    try {
      if (onCreate({ ...draft, name: draft.name.trim() }) === false) {
        setError('The game could not be created. Your settings are still available.')
        return
      }
      onClose()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The game could not be created.')
    }
  }

  return <dialog ref={ref} aria-label="Game Setup" className={styles.dialog}
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={event => event.stopPropagation()}>
    <form className={styles.form} onSubmit={submit}>
      <header className={styles.header}>
        <h2>Game Setup</h2>
        <ol className={styles.steps} aria-label="Game Setup progress">
          {steps.map((label, index) => <li key={label} aria-current={index === step ? 'step' : undefined}>{label}</li>)}
        </ol>
      </header>
      <div className={styles.scroll}>
        {step === 0 && <fieldset className={styles.templates}>
          <legend>Choose a game template</legend>
          {templates.map(item => <label className={styles.template} key={item.id}>
            <input type="radio" name="game-template" disabled={!item.choice} checked={item.choice === draft.template}
              onChange={() => { if (item.choice) edit({ template: item.choice }) }} />
            <span className={styles.templateIcon}><WelcomeIcon name={item.id === 'blank-3d' ? 'box' : 'game'} size={22} /></span>
            <span><strong>{item.label}</strong><small>{item.description}</small></span>
          </label>)}
        </fieldset>}
        {step === 1 && <section className={styles.fields} aria-label="Project defaults">
          <h3 ref={progressHeading} tabIndex={-1}>Project defaults</h3>
          <label className={styles.control}><span>Game name</span>
            <input value={draft.name} maxLength={120} aria-invalid={!!error && !!gameNameIssue(draft.name)}
              aria-describedby={error ? errorId : undefined} onChange={event => edit({ name: event.currentTarget.value })} />
          </label>
          <GameDisplayFields display={draft.display} onChange={display => edit({ display })} />
          <GameTargetField value={draft.buildProfile} onChange={buildProfile => edit({ buildProfile })} />
        </section>}
        {step === 2 && <section className={styles.fields} aria-label="Review game">
          <h3 ref={progressHeading} tabIndex={-1}>Review game</h3>
          <dl className={styles.summary}>
            <dt>Game name</dt><dd>{draft.name.trim()}</dd>
            <dt>Template</dt><dd>{templates.find(item => item.choice === draft.template)?.label}</dd>
            <dt>Design resolution</dt><dd>{draft.display.width} × {draft.display.height} px</dd>
            <dt>Build target</dt><dd>{draft.buildProfile === 'mac-arm64' ? 'macOS ARM64' : draft.buildProfile === 'web' ? 'Web' : 'Choose at export'}</dd>
            <dt>Location</dt><dd>Current project / Game</dd>
          </dl>
        </section>}
        {error && <p className={styles.error} id={errorId} role="alert">{error}</p>}
      </div>
      <footer className={styles.footer}>
        <button type="button" className="desktop-project-button" onClick={onClose}>Cancel</button>
        {step > 0 && <button type="button" className="desktop-project-button"
          onClick={() => { setError(undefined); setStep(step - 1) }}>Back</button>}
        <button type="submit" className="desktop-primary desktop-project-submit">{step < steps.length - 1 ? 'Next' : 'Create Game'}</button>
      </footer>
    </form>
  </dialog>
}
