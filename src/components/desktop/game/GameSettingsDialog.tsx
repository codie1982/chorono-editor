'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import ScrubInput from '@/components/inputs/ScrubInput'
import { GAME_BUILD_NUMBER_MAX, GAME_METADATA_TEXT_FIELDS, gameMetadataIssue, type GameMetadata } from '@/lib/game/setup/gameMetadata'
import {
  DEFAULT_GAME_SETTINGS, gameDisplayIssue, gameNameIssue, gameSettingsFor, gameVersionIssue, type GameSettingsDraft,
} from '@/lib/game/setup/gameSettings'
import type { GameDefinition, Level } from '@/lib/game/types'
import { GameDisplayFields, GameTargetField } from './GameSetupFields'
import styles from './gameSetup.module.css'

const sections = [
  { id: 'general', label: 'General', keywords: 'project name version identity template build number language ' +
    GAME_METADATA_TEXT_FIELDS.map(field => field.label.toLowerCase()).join(' ') },
  { id: 'startup', label: 'Startup & Flow', keywords: 'entry level editor runtime opening scene game play' },
  { id: 'display', label: 'Display & Window', keywords: 'resolution screen width height pixel portrait landscape square scaling mode aspect 9:16 16:9 1:1 4:3 21:9 fit fill stretch integer' },
  { id: 'platforms', label: 'Platforms', keywords: 'build target export web macOS arm64 package' },
] as const
type SectionId = typeof sections[number]['id']

/** Take an isolated form snapshot from the current authored game. */
function draftFor(game: GameDefinition): GameSettingsDraft {
  return { name: game.name, entryLevelId: game.entryLevelId, buildProfile: game.buildProfile, settings: gameSettingsFor(game) }
}

/** Match all search terms to a section and its authored field names. */
function searchSections(query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/)
  return sections.filter(section => terms.every(term => `${section.label.toLowerCase()} ${section.keywords.toLowerCase()}`.includes(term)))
}

/** Search and edit the current Game definition. Apply uses the project's
 * command owner. Save follows Apply with the owner's normal project save. */
export function GameSettingsDialog({ game, levels, onApply, onSave, onClose }: {
  game: GameDefinition
  levels: readonly Level[]
  onApply(draft: GameSettingsDraft): boolean | void
  onSave?(): boolean | void | Promise<boolean | void>
  onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const errorId = useId()
  const [draft, setDraft] = useState(() => draftFor(game))
  const [section, setSection] = useState<SectionId>('general')
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string>()
  const [errorSection, setErrorSection] = useState<SectionId>()
  const [saving, setSaving] = useState(false)
  const [applied, setApplied] = useState(false)
  const [displayRevision, setDisplayRevision] = useState(0)
  const matches = searchSections(query)
  const shown = matches.find(item => item.id === section) ?? matches[0]
  const available = levels.filter(level => game.levelIds.includes(level.id))
  const editorLevelId = draft.settings.editorStartupLevelId ?? ''
  const metadata = draft.settings.metadata
  const invalidMetadataField = errorSection === 'general' ? gameMetadataIssue(metadata)?.field : undefined
  const availableLevel = (id: string) => available.some(level => level.id === id)
  useNativeModal(dialog, 'input[type="search"]')

  /** Keep the settings draft private until Apply or Save succeeds. */
  const edit = (change: Partial<GameSettingsDraft>) => {
    setDraft(previous => ({ ...previous, ...change }))
    setError(undefined)
    setErrorSection(undefined)
    setApplied(false)
  }

  /** Keep publishing metadata with the Game draft until the project command commits it. */
  const editMetadata = (change: Partial<GameMetadata>) => edit({
    settings: { ...draft.settings, metadata: { ...metadata, ...change } },
  })

  /** Route validation feedback to the relevant section, even when filtered out. */
  const report = (sectionId: SectionId, reason: string) => {
    setQuery('')
    setSection(sectionId)
    setError(reason)
    setErrorSection(sectionId)
  }

  /** Validate all sections before issuing a history command. */
  const apply = (form: HTMLFormElement) => {
    const invalidInput = form.querySelector<HTMLElement>('[data-display-settings] [aria-invalid="true"]')
    const nameIssue = gameNameIssue(draft.name) ?? gameVersionIssue(draft.settings.version.trim())
    if (nameIssue) { report('general', nameIssue); return false }
    const metadataIssue = gameMetadataIssue(metadata)
    const invalidBuildNumber = form.querySelector<HTMLElement>('[data-game-build-number] [aria-invalid="true"]')
    if (metadataIssue || invalidBuildNumber) {
      report('general', metadataIssue?.message ?? 'Correct the build number before applying.')
      if (shown?.id === 'general') invalidBuildNumber?.focus()
      return false
    }
    if (!availableLevel(draft.entryLevelId)) { report('startup', 'Choose a runtime entry level in this game.'); return false }
    if (editorLevelId && !availableLevel(editorLevelId)) { report('startup', 'Choose an editor startup level in this game.'); return false }
    const displayIssue = gameDisplayIssue(draft.settings.display)
    if (displayIssue || invalidInput) {
      report('display', displayIssue ?? 'Correct the highlighted setting before applying.')
      if (shown?.id === 'display') invalidInput?.focus()
      return false
    }
    try {
      if (!applied && onApply({
        ...draft, name: draft.name.trim(), settings: { ...draft.settings, version: draft.settings.version.trim() },
      }) === false) {
        setError('The settings could not be applied. Your changes are still available.')
        return false
      }
      setError(undefined)
      setErrorSection(undefined)
      setApplied(true)
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The settings could not be applied.')
      return false
    }
  }

  /** Save only when the draft is valid and the project accepts the command. */
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const button = (event.nativeEvent as SubmitEvent).submitter
    if (saving || !apply(event.currentTarget) || button?.getAttribute('value') !== 'save') return
    setSaving(true)
    try {
      if (await onSave?.() === false) {
        setError('The project could not be saved. You can retry from here.')
      } else {
        onClose()
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The project could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  /** Preserve section drafts while navigating and show source-scoped errors. */
  const fieldError = (target: SectionId) => errorSection === target && error
    ? <p className={styles.fieldError} id={errorId} role="alert">{error}</p> : null

  return <dialog ref={dialog} aria-label="Game Settings" className={`${styles.dialog} ${styles.settingsDialog}`}
    onCancel={event => { event.preventDefault(); if (!saving) onClose() }} onKeyDown={event => event.stopPropagation()}>
    <form className={styles.form} onSubmit={submit} aria-describedby={error ? errorId : undefined}>
      <header className={styles.header}>
        <h2>Game Settings</h2>
        <label className={styles.control}><span className={styles.visuallyHidden}>Search Game Settings</span>
          <input type="search" placeholder="Search settings" value={query} onChange={event => setQuery(event.currentTarget.value)}
            onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }} />
        </label>
      </header>
      <div className={`${styles.scroll} ${styles.settingsBody}`}>
        <nav className={styles.sectionNav} aria-label="Settings sections">
          {matches.map(item => <button key={item.id} type="button" aria-current={shown?.id === item.id ? 'true' : undefined}
            onClick={() => setSection(item.id)}>{item.label}</button>)}
        </nav>
        <div>
          {!shown && <p role="status">No matching settings.</p>}
          <section className={styles.fields} aria-label="General" hidden={shown?.id !== 'general'}>
            <h3>General</h3>
            <label className={styles.control}><span>Game name</span>
              <input value={draft.name} maxLength={120} aria-invalid={errorSection === 'general' && !!gameNameIssue(draft.name)}
                onChange={event => edit({ name: event.currentTarget.value })} />
            </label>
            <label className={styles.control}><span>Game version</span>
              <input value={draft.settings.version} maxLength={96} spellCheck={false}
                aria-invalid={errorSection === 'general' && !!gameVersionIssue(draft.settings.version.trim())}
                onChange={event => edit({ settings: { ...draft.settings, version: event.currentTarget.value } })} />
            </label>
            <dl className={styles.summary}>
              <dt>Game ID</dt><dd>{game.id}</dd>
              <dt>Template</dt><dd>{draft.settings.template === 'top-down' ? 'Top Down' : 'Blank 2D'}</dd>
            </dl>
            <div className={styles.control} data-game-build-number>
              <span>Build number</span>
              <ScrubInput fieldLabel="Build number" value={metadata?.buildNumber ?? 1} integer
                step={1} min={1} max={GAME_BUILD_NUMBER_MAX} resetValue={1} clampInput={false}
                onChange={buildNumber => editMetadata({ buildNumber })} />
            </div>
            {GAME_METADATA_TEXT_FIELDS.map(({ key, label, limit }) => {
              const invalid = key === invalidMetadataField
              const props = {
                value: metadata?.[key] ?? '', maxLength: limit, 'aria-invalid': invalid,
                'aria-describedby': invalid ? errorId : undefined,
                onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                  editMetadata({ [key]: event.currentTarget.value || undefined }),
              }
              return <label className={styles.control} key={key}><span>{label}</span>
                {key === 'description' ? <textarea rows={3} {...props} /> : <input {...props} />}
              </label>
            })}
            {fieldError('general')}
          </section>
          <section className={styles.fields} aria-label="Startup & Flow" hidden={shown?.id !== 'startup'}>
            <h3>Startup &amp; Flow</h3>
            <label className={styles.control}><span>Editor startup level</span>
              <select value={editorLevelId} onChange={event => edit({
                settings: { ...draft.settings, editorStartupLevelId: event.currentTarget.value || undefined },
              })}>
                <option value="">Use runtime entry level</option>
                {editorLevelId && !availableLevel(editorLevelId) && <option value={editorLevelId} disabled>Missing level</option>}
                {available.map(level => <option key={level.id} value={level.id}>{level.name}</option>)}
              </select>
              <small>Used when the project has no saved level selection.</small>
            </label>
            <label className={styles.control}><span>Runtime entry level</span>
              <select value={draft.entryLevelId} onChange={event => edit({ entryLevelId: event.currentTarget.value })}>
                {!availableLevel(draft.entryLevelId) && <option value={draft.entryLevelId} disabled>Missing level</option>}
                {available.map(level => <option key={level.id} value={level.id}>{level.name}</option>)}
              </select>
            </label>
            {fieldError('startup')}
          </section>
          <section className={styles.fields} aria-label="Display & Window" hidden={shown?.id !== 'display'} data-display-settings>
            <h3>Display &amp; Window</h3>
            <GameDisplayFields key={displayRevision} display={draft.settings.display} onChange={display => edit({ settings: { ...draft.settings, display } })} />
            <button type="button" className={`desktop-project-button ${styles.reset}`}
              onClick={() => {
                edit({ settings: { ...draft.settings, display: DEFAULT_GAME_SETTINGS.display } })
                setDisplayRevision(value => value + 1)
              }}>Reset display defaults</button>
            {fieldError('display')}
          </section>
          <section className={styles.fields} aria-label="Platforms" hidden={shown?.id !== 'platforms'}>
            <h3>Platforms</h3>
            <GameTargetField value={draft.buildProfile} onChange={buildProfile => edit({ buildProfile })} />
          </section>
        </div>
      </div>
      {error && !errorSection && <p className={styles.error} id={errorId} role="alert">{error}</p>}
      {applied && !error && <p className={styles.status} role="status">Settings applied.</p>}
      <footer className={styles.footer}>
        <p className={styles.scope}>Scope · Game defaults</p>
        <button type="button" className="desktop-project-button" disabled={saving}
          onClick={() => { edit(draftFor(game)); setDisplayRevision(value => value + 1) }}>Revert changes</button>
        <button type="button" className="desktop-project-button" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" value="apply" className="desktop-project-button" disabled={saving || applied}>Apply</button>
        <button type="submit" value="save" className="desktop-primary desktop-project-submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
      </footer>
    </form>
  </dialog>
}
