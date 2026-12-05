'use client'

import { useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import { GAME_COMPONENT_TYPES, GAME_COMPONENT_TYPE_IDS, type GameComponentType } from '@/lib/game/componentRegistry'
import type { GameCompositionOption } from './gameAuthoring'
import dialogStyles from './gameSetup.module.css'
import styles from './gameComponentWorkshop.module.css'

type Category = (typeof GAME_COMPONENT_TYPES)[GameComponentType]['category']

const categories: readonly Category[] = ['Visual', 'Animation', 'Physics', 'Input']

/** Choose one registered role and its required input before submitting the
 * owning command. Reasons stay focusable for keyboard and screen reader use.
 * Cancel never asks the project to allocate components or identities. */
export function GameComponentPicker({
  compositions, addedRoles, issue, disabled, onAdd, onClose, onCreateComposition, onChooseCode,
}: {
  compositions: readonly GameCompositionOption[]
  addedRoles(role: GameComponentType): readonly GameComponentType[]
  issue(role: GameComponentType, compositionId?: string): string | undefined
  disabled: boolean
  onAdd(role: GameComponentType, compositionId?: string): string | undefined
  onClose(): void
  onCreateComposition?(): void
  onChooseCode?(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const catalog = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const [query, setQuery] = useState('')
  const [role, setRole] = useState<GameComponentType>()
  const [compositionId, setCompositionId] = useState('')
  const [error, setError] = useState<string>()
  useNativeModal(dialog, 'input[type="search"]')

  const terms = query.trim().toLowerCase().split(/\s+/)
  const options = useMemo(() => GAME_COMPONENT_TYPE_IDS.map(id => {
    const rejection = issue(id)
    const additions = rejection ? [] : addedRoles(id)
    const needsComposition = additions.includes('visual2d')
    return { id, ...GAME_COMPONENT_TYPES[id], additions, needsComposition,
      reason: rejection ?? (needsComposition && !compositions.length ? 'A 2D composition is required.' : undefined) }
  }), [addedRoles, issue, compositions.length])
  const choices = options.filter(item => terms.every(term => `${item.label} ${item.category}`.toLowerCase().includes(term)))
  const code = onChooseCode && terms.every(term => 'code component behavior'.includes(term))
  const selected = choices.find(item => item.id === role)
  const composition = compositions.find(item => item.id === compositionId)
  const hasDependencies = selected && !selected.reason && selected.requires.length > 0
  const dependencies = hasDependencies ? selected.additions.filter(id => id !== selected.id) : []
  const missingComposition = selected?.needsComposition && !composition
  const submitIssue = selected?.reason ?? (selected?.needsComposition && composition ? issue(selected.id, composition.id) : undefined)

  /** Move among the visible choices without hiding reasons on blocked rows. */
  const navigate = (event: KeyboardEvent<HTMLElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const buttons = Array.from(catalog.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])
    if (!buttons.length) return
    event.preventDefault()
    const current = buttons.indexOf(event.target as HTMLButtonElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (Math.max(current, -1) + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length
    buttons[next]?.focus()
  }

  return <dialog ref={dialog} className={`${dialogStyles.dialog} ${styles.picker}`} aria-labelledby={titleId}
    onKeyDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); onClose() }}>
    <form className={dialogStyles.form} onSubmit={event => {
      event.preventDefault()
      if (!disabled && selected && !missingComposition && !submitIssue) {
        setError(onAdd(selected.id, selected.needsComposition ? composition?.id : undefined))
      }
    }}>
      <header className={dialogStyles.header}>
        <h2 id={titleId}>Add Component</h2>
        <label className={dialogStyles.control}>
          <span>Search components</span>
          <input type="search" value={query} onChange={event => { setQuery(event.currentTarget.value); setError(undefined) }}
            onKeyDown={event => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                const buttons = catalog.current?.querySelectorAll<HTMLButtonElement>('button')
                if (buttons?.length) buttons[event.key === 'ArrowUp' ? buttons.length - 1 : 0]?.focus()
              } else if (event.key === 'Enter') {
                event.preventDefault()
                catalog.current?.querySelector<HTMLButtonElement>('button:not([aria-disabled="true"])')?.click()
              }
            }} />
        </label>
      </header>
      <div className={`${dialogStyles.scroll} ${styles.catalogBody}`}>
        <div ref={catalog} className={styles.catalog} onKeyDown={navigate}>
          {categories.map(category => {
            const options = choices.filter(item => item.category === category)
            if (!options.length) return null
            return <section key={category} aria-label={category}>
              <h3>{category}</h3>
              <ul>{options.map(item => <li key={item.id}>
                <button type="button" className={styles.option} aria-pressed={item.id === role}
                  aria-disabled={!!item.reason || disabled}
                  aria-describedby={item.reason ? `${titleId}-${item.id}` : undefined}
                  onClick={() => { if (!item.reason && !disabled) { setRole(item.id); setError(undefined) } }}>
                  {item.label}
                </button>
                {item.reason && <small id={`${titleId}-${item.id}`}>{item.reason}</small>}
              </li>)}</ul>
            </section>
          })}
          {code && <section aria-label="Behavior"><h3>Behavior</h3>
            <button type="button" className={styles.option} disabled={disabled} onClick={onChooseCode}>Code Component</button>
          </section>}
        </div>
        {!choices.length && !code && <p role="status" className={styles.help}>No matching components.</p>}
        <div className={styles.choices}>
          {choices.some(item => item.needsComposition) && !compositions.length && onCreateComposition &&
            <button type="button" className="desktop-project-button" disabled={disabled}
              onClick={onCreateComposition}>Create 2D composition</button>}
          {selected?.needsComposition && compositions.length > 0 && <label className={dialogStyles.control}>
            <span>Visual source</span>
            <select required value={composition?.id ?? ''} onChange={event => { setCompositionId(event.currentTarget.value); setError(undefined) }}>
              <option value="">Choose a 2D composition</option>
              {compositions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>}
          {hasDependencies && <div className={styles.dependencies} role="status">
            <strong>Dependencies</strong>
            <p>{dependencies.length > 0
              ? `Also adds ${dependencies.map(id => GAME_COMPONENT_TYPES[id].label).join(', ')} in the same edit.`
              : `Uses existing ${selected.requires.map(id => GAME_COMPONENT_TYPES[id].label).join(', ')}.`}</p>
          </div>}
          {error && <p role="alert" className={styles.error}>{error}</p>}
        </div>
      </div>
      <footer className={dialogStyles.footer}>
        <button type="button" className="desktop-project-button" onClick={onClose}>Cancel</button>
        <button type="submit" className="desktop-primary desktop-project-submit"
          disabled={disabled || !selected || !!submitIssue || missingComposition}>Add</button>
      </footer>
    </form>
  </dialog>
}
