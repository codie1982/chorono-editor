'use client'

import { useId, type ReactNode } from 'react'
import type { GameUiScreenV1 } from '@/lib/game/ui-screen'
import styles from './gameSetup.module.css'

/** Choose and reopen a screen asset for one Game role without discarding a
 * settings draft. Keep stale links in the dropdown so they can be replaced. */
export function GameUiScreenSettingsField({ label, region, sourceId, value, alternatives, screens, openScreen, openLabel,
  directChoices, unavailableDirect, children, issue, showIssue, dirty, saving, onChange, onOpen }: {
  label: string
  region: string
  sourceId?: string
  value: string
  alternatives: readonly (readonly [string, string])[]
  screens: readonly GameUiScreenV1[]
  directChoices?: readonly (readonly [string, string])[]
  unavailableDirect?: readonly [value: string, label: string]
  children?: ReactNode
  openScreen?: GameUiScreenV1
  openLabel: string
  issue?: string
  showIssue: boolean
  dirty: boolean
  saving: boolean
  onChange(value: string): void
  onOpen?(id: string, opener: HTMLButtonElement): void
}) {
  const issueId = useId()
  const unavailable = sourceId !== undefined && !screens.some(screen => screen.id === sourceId)
  return <section className={styles.settingsCard} aria-label={region}>
    <label className={styles.control}>
      <span>{label}</span>
      <select value={value} disabled={saving} aria-invalid={!!issue || undefined} aria-describedby={issue && showIssue ? issueId : undefined}
        onChange={event => onChange(event.currentTarget.value)}>
        {alternatives.slice(0, 1).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        {unavailableDirect && <option value={unavailableDirect[0]} disabled>{unavailableDirect[1]}</option>}
        {!!directChoices?.length && <optgroup label="2D Motion Graphics">
          {directChoices.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </optgroup>}
        {alternatives.slice(1).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        {unavailable && <option value={sourceId} disabled>Unavailable UI Screen · {openScreen?.name ?? sourceId}</option>}
        {screens.length > 0 && <optgroup label="UI Screens">
          {screens.map(screen => <option key={screen.id} value={screen.id}>{screen.name}</option>)}
        </optgroup>}
      </select>
    </label>
    {openScreen && onOpen && <button type="button" className="desktop-project-button" disabled={saving || dirty}
      onClick={event => onOpen(openScreen.id, event.currentTarget)}>{openLabel}</button>}
    {openScreen && dirty && <small>Apply or revert settings before opening the screen.</small>}
    {issue && showIssue && <small className={styles.fieldError} id={issueId} role="status">{issue}</small>}
    {children}
  </section>
}
