'use client'
import { useLayoutEffect, useState, type RefObject } from 'react'
import { desktopSettingsSections, type SettingsSectionId } from './desktopSettingsModel'

interface Match { section: SettingsSectionId; label: string; index: number }
const selector = '.desktop-setting-row, label, h4, dt, button, legend, [data-setting-info]'

/** Index actual, mode-specific labels and help. Exclude control internals,
 * paths, form values and FX buttons. No settings are written by search. */
function searchRows(panel: HTMLElement) {
  return Array.from(panel.querySelectorAll<HTMLElement>(selector)).filter(el =>
    !el.parentElement?.closest('.desktop-setting-row, label, .desktop-setting-control, [data-setting-info]') &&
    !el.closest('[hidden]:not([data-settings-page])') && !el.matches('button[aria-haspopup],button[aria-label^="Increase "],button[aria-label^="Decrease "]'))
}

/** Find an active control or focus the read-only result itself. Runs after
 * React has mounted the chosen section and closed the search results. */
export function focusSetting(panel: HTMLElement, index: number) {
  const row = searchRows(panel)[index] ?? panel
  const control = row.matches('button:enabled') ? row : row.querySelector<HTMLElement>('input:enabled, select:enabled, button:enabled') ?? row
  if (control.tabIndex < 0) control.tabIndex = -1
  control.focus({ preventScroll: true })
  row.scrollIntoView({ block: 'nearest' })
}

/** Search across available pages only while a query is active. The separate
 * shortcut editor retains its own command filter. */
export function SettingsSearch({ content, query, change, choose }: {
  content: RefObject<HTMLElement>; query: string; change(query: string): void
  choose(section: SettingsSectionId, index: number): void
}) {
  const [matches, setMatches] = useState<Match[]>([])
  useLayoutEffect(() => {
    const term = query.trim().toLowerCase()
    if (!term || !content.current) { setMatches([]); return }
    const rows: Match[] = []
    content.current.querySelectorAll<HTMLElement>('[data-settings-page]').forEach(page => {
      const section = page.dataset.settingsPage as SettingsSectionId
      const heading = desktopSettingsSections[section]
      if (heading.toLowerCase().includes(term)) rows.push({ section, label: heading, index: -1 })
      searchRows(page).forEach((el, index) => {
        const label = (el.querySelector('label') ?? el).textContent?.trim()
        const hint = el.querySelector('p')?.textContent ?? ''
        if (label && label !== 'fx' && (label + ' ' + hint).toLowerCase().includes(term)) rows.push({ section, label, index })
      })
    })
    setMatches(rows)
  }, [content, query])
  return <div className="preferences-lookup">
    <input type="search" value={query} onChange={e => change(e.currentTarget.value)} placeholder="Search settings"
      aria-label="Search settings" onKeyDown={e => {
        if (e.key === 'Enter' && matches[0]) { e.preventDefault(); choose(matches[0].section, matches[0].index) }
        if (e.key === 'ArrowDown') { e.preventDefault(); e.currentTarget.parentElement?.querySelector<HTMLButtonElement>('button[data-match]')?.focus() }
      }} />
    {!!query.trim() && <div className="preferences-results">
      <div className="flex items-center justify-between px-2"><span role="status">{matches.length ? matches.length + ' results' : 'No matching settings'}</span>
        <button type="button" onClick={() => change('')}>Clear</button></div>
      {matches.map(({ section, label, index }) => <button key={section + index} type="button" data-match=""
        onClick={() => choose(section, index)}>{label}{index >= 0 && <small>{desktopSettingsSections[section]}</small>}</button>)}
    </div>}
  </div>
}
