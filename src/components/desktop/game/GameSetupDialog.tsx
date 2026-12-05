'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { DEFAULT_GAME_INPUT_MAP, type GameInputMap } from '@/lib/game/input/gameInputMap'
import {
  DEFAULT_GAME_SETTINGS, gameDisplayIssue, gameNameIssue, gameSetupPhysics, type GameSetupRequest, type GameTemplate,
} from '@/lib/game/setup/gameSettings'
import { GAME_LEVEL_PROFILES } from '@/lib/game/levelProfile'
import { GameDisplayFields, GameLevelProfileField, GameMovementBindings, GamePhysicsFields, GameTargetField } from './GameSetupFields'
import styles from './gameSetup.module.css'

const templates: readonly { id: string; label: string; description: string; choice?: GameTemplate }[] = [
  { id: 'blank', label: 'Blank 2D', description: 'Empty level. Add a player or spawn point when you need one.', choice: 'blank-2d' },
  { id: 'top-down', label: 'Top Down', description: 'Player and four-direction movement.', choice: 'top-down' },
  { id: 'side-scroller', label: 'Side Scroller', description: 'Horizontal movement, jumping and a solid starting floor.', choice: 'side-scroller' },
  { id: 'platformer', label: 'Platformer', description: 'Multi-platform starter.' },
  { id: 'isometric', label: 'Isometric', description: 'Requires an authored isometric starter kit.' },
  // TODO(Game Setup GS-3D-01): Enable Blank 3D with the versioned spatial template and validated starter assets.
  { id: 'blank-3d', label: 'Blank 3D', description: 'Requires 3D Game runtime.' },
]
const steps = ['Template', 'Project defaults', 'Review'] as const
const inputPresets: readonly { id: string; label: string; input?: GameInputMap }[] = [
  { id: 'built-in', label: 'Built-in controls (template default)' },
  { id: 'standard', label: 'Keyboard + Gamepad + Touch', input: DEFAULT_GAME_INPUT_MAP },
  { id: 'keyboard-touch', label: 'Keyboard + Touch', input: { ...DEFAULT_GAME_INPUT_MAP, devices: { keyboard: true, gamepad: false, touch: true } } },
  { id: 'keyboard', label: 'Keyboard only', input: { ...DEFAULT_GAME_INPUT_MAP, devices: { keyboard: true, gamepad: false, touch: false } } },
]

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
  const physics2d = gameSetupPhysics(draft)
  const inputPreset = inputPresets.find(preset => preset.input === draft.input) ?? inputPresets[0]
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
              onChange={() => { if (item.choice && item.choice !== draft.template) edit({ template: item.choice, defaultPhysics2d: undefined }) }} />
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
          <GameLevelProfileField value={draft.defaultLevelProfile} onChange={defaultLevelProfile => edit({ defaultLevelProfile })} />
          <GameDisplayFields display={draft.display} onChange={display => edit({ display })} />
          <div className={styles.settingsCard}>
            <h4>Physics &amp; Collision</h4>
            <GamePhysicsFields physics2d={physics2d} defaultScope onChange={value => edit({ defaultPhysics2d: value ?? null })} />
          </div>
          <div className={styles.settingsCard}>
            <h4>Device controls</h4>
            <label className={styles.control}><span>Input preset</span>
              <select value={inputPreset.id} onChange={event => {
                const preset = inputPresets.find(item => item.id === event.currentTarget.value)
                if (preset) edit({ input: preset.input })
              }}>
                {inputPresets.map(preset => <option value={preset.id} key={preset.id}>{preset.label}</option>)}
              </select>
            </label>
            {physics2d && !draft.input && <GameMovementBindings sideScroller />}
          </div>
          <GameTargetField value={draft.buildProfile} onChange={buildProfile => edit({ buildProfile })} />
        </section>}
        {step === 2 && <section className={styles.fields} aria-label="Review game">
          <h3 ref={progressHeading} tabIndex={-1}>Review game</h3>
          <dl className={styles.summary}>
            <dt>Game name</dt><dd>{draft.name.trim()}</dd>
            <dt>Template</dt><dd>{templates.find(item => item.choice === draft.template)?.label}</dd>
            <dt>Initial content</dt><dd>{draft.template === 'side-scroller' ? 'Player, Start spawn and solid ground'
              : draft.template === 'top-down' ? 'Level with a player and Start spawn' : 'Empty level'}</dd>
            <dt>Level profile</dt><dd>{GAME_LEVEL_PROFILES.find(profile => profile.id === (draft.defaultLevelProfile ?? '2d'))?.label}</dd>
            <dt>Physics</dt><dd>{physics2d ? `Side Scroller · Gravity ${physics2d.gravityY} du/s²` : 'Top Down'}</dd>
            <dt>Input</dt><dd>{inputPreset.label}</dd>
            <dt>Game camera</dt><dd>Orthographic · Frame initial level</dd>
            <dt>Runtime entry</dt><dd>Start → Load initial level</dd>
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
