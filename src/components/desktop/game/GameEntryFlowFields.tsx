'use client'

import { useId, useState } from 'react'
import { gameEntryFlowConnectionIssue, gameEntrySpawnIssue, type GameEntryFlowV1 } from '@/lib/game/setup/gameEntryFlow'
import type { Level } from '@/lib/game/types'
import { resolveGameUiScreenButtons, type GameUiScreenV1 } from '@/lib/game/ui-screen'
import styles from './gameSetup.module.css'

interface GameEntryFlowFieldsProps {
  readonly levels: readonly Level[]
  readonly editorLevelId?: string
  readonly entryLevelId: string
  readonly entryFlow?: GameEntryFlowV1
  readonly savedFlow?: GameEntryFlowV1
  readonly mainMenu?: GameUiScreenV1
  readonly loadingScreen?: GameUiScreenV1
  readonly resultScreen?: GameUiScreenV1
  readonly navigationBlocked?: boolean
  onEditorLevelChange(id?: string): void
  onEntryLevelChange(id: string): void
  onEntrySpawnChange(id?: string): void
  onPlayFlow?(): void
}

/** Edit the destination in the Game Settings draft. Play Flow runs the saved
 * Game entry and screen assignments after both level and spawn validation. */
export function GameEntryFlowFields({ levels, editorLevelId, entryLevelId, entryFlow, savedFlow,
  mainMenu, loadingScreen, resultScreen, navigationBlocked, onEditorLevelChange, onEntryLevelChange, onEntrySpawnChange,
  onPlayFlow }: GameEntryFlowFieldsProps) {
  const headingId = useId()
  const detailsId = useId()
  const [open, setOpen] = useState(false)
  const editor = levels.find(level => level.id === editorLevelId)
  const entry = levels.find(level => level.id === entryLevelId)
  const connectionIssue = entryFlow && gameEntryFlowConnectionIssue(entryFlow)
  const spawnId = entryFlow?.loadLevel.spawnId
  const spawn = entry?.spawns.find(item => item.id === spawnId)
  const spawnIssue = entry && gameEntrySpawnIssue(entryFlow, entry)
  const showFlow = open && !!entryFlow
  const canPlayFlow = !navigationBlocked && !!entry && !connectionIssue && !spawnIssue && !!savedFlow && savedFlow === entryFlow
  const hasContinue = mainMenu && resolveGameUiScreenButtons(mainMenu).some(({ element }) => element.action === 'continueGame')

  return <div className={styles.startupGrid}>
    <section className={styles.settingsCard} aria-label="Startup levels">
      <h4>Startup levels</h4>
      <div className={styles.control}>
        <label htmlFor={`${headingId}-editor`}>Editor startup level</label>
        <select id={`${headingId}-editor`} value={editorLevelId ?? ''} aria-describedby={`${headingId}-editor-note`}
          aria-invalid={!!editorLevelId && !editor} onChange={event => onEditorLevelChange(event.currentTarget.value || undefined)}>
          <option value="">Use runtime entry level</option>
          {editorLevelId && !editor && <option value={editorLevelId} disabled>Missing level · {editorLevelId}</option>}
          {levels.map(level => <option key={level.id} value={level.id}>{level.name}</option>)}
        </select>
        <small id={`${headingId}-editor-note`}>Used when the workspace has no saved level selection.</small>
      </div>
      <label className={styles.control}><span>Runtime entry level</span>
        <select value={entryLevelId} aria-invalid={!entry} onChange={event => onEntryLevelChange(event.currentTarget.value)}>
          {!entry && <option value={entryLevelId} disabled>Missing level · {entryLevelId}</option>}
          {levels.map(level => <option key={level.id} value={level.id}>{level.name}</option>)}
        </select>
      </label>
      <label className={styles.control}><span>Runtime entry spawn</span>
        <select value={spawnId ?? ''} disabled={!entry} aria-invalid={!!spawnIssue || undefined}
          aria-describedby={spawnIssue ? `${headingId}-spawn-issue` : undefined}
          onChange={event => onEntrySpawnChange(event.currentTarget.value || undefined)}>
          <option value="">Automatic spawn</option>
          {spawnId && !spawn && <option value={spawnId} disabled>Missing spawn · {spawnId}</option>}
          {entry?.spawns.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        {spawnIssue && <small id={`${headingId}-spawn-issue`} className={styles.fieldError}>{spawnIssue}</small>}
      </label>
      {entryFlow
        ? <button type="button" className="desktop-project-button" aria-expanded={showFlow} aria-controls={detailsId}
          onClick={() => setOpen(value => !value)}>{showFlow ? 'Close Flow' : 'Open Flow'}</button>
        : <button type="button" className="desktop-project-button" disabled={!entry}
          onClick={() => { onEntryLevelChange(entryLevelId); setOpen(true) }}>Create Entry Flow</button>}
    </section>
    <section className={styles.settingsCard} aria-label="Launch routes">
      <h4>Launch routes</h4>
      <dl className={styles.summary}>
        <dt>Editor startup</dt><dd>Workspace · {editorLevelId ? editor?.name ?? 'Missing level' : entry?.name ?? 'Runtime entry'}</dd>
        {mainMenu && <><dt>Main Menu</dt><dd>{mainMenu.name}</dd></>}
        <dt>Runtime entry</dt><dd>{mainMenu ? 'Start Game' : 'Play Game and package'} · {entry?.name ?? 'Missing level'}</dd>
        <dt>Runtime spawn</dt><dd>{spawn?.name ?? (spawnId ? 'Missing spawn' : 'Automatic')}</dd>
        {hasContinue && <><dt>Continue</dt><dd>Verified checkpoint level and spawn</dd></>}
        {resultScreen && <><dt>Result</dt><dd>{resultScreen.name}</dd></>}
        <dt>EntryFlow</dt><dd>{entryFlow ? connectionIssue || spawnIssue ? 'Runtime entry needs repair' : 'Start → Load Level' : 'Legacy level entry'}</dd>
      </dl>
    </section>
    {entryFlow && <section id={detailsId} className={`${styles.settingsCard} ${styles.flowCard}`} hidden={!showFlow}
      aria-label="Runtime EntryFlow">
      <h4>Runtime EntryFlow</h4>
      <ol className={styles.entryFlowNodes} aria-label="EntryFlow steps">
        {mainMenu && <li><strong>Main Menu</strong><span>{mainMenu.name}</span></li>}
        <li><strong>Start</strong><span>{mainMenu ? 'Start Game action' : 'Game launch'}</span></li>
        {loadingScreen && <li><strong>Loading</strong><span>{loadingScreen.name}</span></li>}
        <li><strong>Load Level</strong><span>{entry?.name ?? 'Missing level'}{spawn && ` · ${spawn.name}`}</span></li>
      </ol>
      {hasContinue && <p>Continue opens the level and spawn from a verified checkpoint.</p>}
      {connectionIssue && <p className={styles.fieldError}>{connectionIssue}</p>}
      {connectionIssue && <button type="button" className="desktop-project-button" onClick={() => onEntryLevelChange(entryLevelId)}>Connect Start to Load Level</button>}
      {onPlayFlow && <button type="button" className="desktop-project-button" disabled={!canPlayFlow}
        onClick={onPlayFlow}>Play Flow</button>}
      {onPlayFlow && !canPlayFlow && !connectionIssue && !spawnIssue && entry && <small>Apply or revert pending settings before playing.</small>}
    </section>}
  </div>
}
