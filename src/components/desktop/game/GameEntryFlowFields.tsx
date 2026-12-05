'use client'

import { useId, useState } from 'react'
import { gameEntryFlowConnectionIssue, type GameEntryFlowV1 } from '@/lib/game/setup/gameEntryFlow'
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
  readonly navigationBlocked?: boolean
  onEditorLevelChange(id?: string): void
  onEntryLevelChange(id: string): void
  onPlayFlow?(): void
}

/** Edit the startup route in the Game Settings draft and show the two menu
 * destinations. Play Flow runs the saved Game entry and menu assignment. */
export function GameEntryFlowFields({ levels, editorLevelId, entryLevelId, entryFlow, savedFlow,
  mainMenu, navigationBlocked, onEditorLevelChange, onEntryLevelChange, onPlayFlow }: GameEntryFlowFieldsProps) {
  const headingId = useId()
  const detailsId = useId()
  const [open, setOpen] = useState(false)
  const editor = levels.find(level => level.id === editorLevelId)
  const entry = levels.find(level => level.id === entryLevelId)
  const issue = entryFlow ? gameEntryFlowConnectionIssue(entryFlow) : undefined
  const showFlow = open && !!entryFlow
  const canPlayFlow = !navigationBlocked && !!entry && !issue && !!savedFlow && savedFlow === entryFlow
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
        {hasContinue && <><dt>Continue</dt><dd>Verified checkpoint level and spawn</dd></>}
        <dt>EntryFlow</dt><dd>{entryFlow ? issue ? 'Start link needs repair' : 'Start → Load Level' : 'Legacy level entry'}</dd>
      </dl>
    </section>
    {entryFlow && <section id={detailsId} className={`${styles.settingsCard} ${styles.flowCard}`} hidden={!showFlow}
      aria-label="Runtime EntryFlow">
      <h4>Runtime EntryFlow</h4>
      <ol className={styles.entryFlowNodes} aria-label="EntryFlow steps">
        {mainMenu && <li><strong>Main Menu</strong><span>{mainMenu.name}</span></li>}
        <li><strong>Start</strong><span>{mainMenu ? 'Start Game action' : 'Game launch'}</span></li>
        <li><strong>Load Level</strong><span>{entry?.name ?? 'Missing level'}</span></li>
      </ol>
      {hasContinue && <p>Continue opens the level and spawn from a verified checkpoint.</p>}
      {issue && <p className={styles.fieldError}>{issue}</p>}
      {issue && <button type="button" className="desktop-project-button" onClick={() => onEntryLevelChange(entryLevelId)}>Connect Start to Load Level</button>}
      {onPlayFlow && <button type="button" className="desktop-project-button" disabled={!canPlayFlow}
        onClick={onPlayFlow}>Play Flow</button>}
      {onPlayFlow && !canPlayFlow && !issue && entry && <small>Apply or revert pending settings before playing.</small>}
    </section>}
  </div>
}
