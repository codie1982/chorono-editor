'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { GAME_UI_SCREEN_ROLES, type GameUiScreenRole } from '@/lib/game/ui-screen'
import { GameUiScreenModal, type GameUiScreenModalHost } from './GameUiScreenModal'
import modal from './gameSetup.module.css'
import styles from './gameUiScreen.module.css'

interface CreateScreenProps {
  locked?: boolean
  onCreate(name: string, role: GameUiScreenRole): boolean | string
}

/** Create one blank library screen, keeping the proposed name/role in the form until the project accepts it. */
export function GameUiScreenCreateDialog({ locked, onCreate, ...host }: CreateScreenProps & GameUiScreenModalHost) {
  return <GameUiScreenModal {...host}>{close => <ScreenCreateForm locked={locked} onCreate={onCreate} onClose={close} />}</GameUiScreenModal>
}

/** Hold only uncommitted input. A rejected create stays open with its validation message. */
function ScreenCreateForm({ locked, onCreate, onClose }: CreateScreenProps & { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [name, setName] = useState('')
  const [role, setRole] = useState<GameUiScreenRole>('hud')
  const [issue, setIssue] = useState<string>()
  useNativeModal(dialog, 'input')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (locked || !name.trim()) return
    const result = onCreate(name.trim(), role)
    if (result !== true) setIssue(typeof result === 'string' ? result : 'The screen could not be created.')
  }
  return <dialog ref={dialog} className={`${modal.dialog} ${styles.createDialog}`} aria-labelledby={title}
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={event => event.stopPropagation()}>
    <form className={modal.form} onSubmit={submit}>
      <header className={modal.header}><h2 id={title}>New UI Screen</h2></header>
      <div className={`${modal.scroll} ${styles.createBody}`}>
        <label className={modal.control}>
          <span>Screen name</span>
          <input value={name} maxLength={80} required disabled={locked}
            onChange={event => { setName(event.currentTarget.value); setIssue(undefined) }} />
        </label>
        <label className={modal.control}>
          <span>Screen role</span>
          <select value={role} disabled={locked}
            onChange={event => { setRole(event.currentTarget.value as GameUiScreenRole); setIssue(undefined) }}>
            {Object.entries(GAME_UI_SCREEN_ROLES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {issue && <p className={modal.fieldError} role="alert">{issue}</p>}
      </div>
      <footer className={modal.footer}>
        <button type="button" className="desktop-project-button" onClick={onClose}>Cancel</button>
        <button type="submit" className="desktop-project-button desktop-primary" disabled={locked || !name.trim()}>Create Screen</button>
      </footer>
    </form>
  </dialog>
}
