'use client'

import { useId, useState } from 'react'
import { welcomeIconNames, type WelcomeIconName } from '@/components/welcome/WelcomeIcon'
import { MenuGlyph, useMenuIconSettings } from '../menus/DesktopMenuIcons'
import styles from './SettingsMenuIcons.module.css'

/** Turn the short internal SVG names into accessible radio labels. */
function iconLabel(name: WelcomeIconName) {
  return name[0].toUpperCase() + name.slice(1).replace(/[A-Z]/g, char => ' ' + char.toLowerCase())
}

/** Configure the live command list using the same SVGs as the menu bar.
 * A command's default follows its active state. Choosing it removes the
 * override. The radio group provides a single Tab stop and arrow navigation. */
export function SettingsMenuIcons() {
  const { commands, icons, save } = useMenuIconSettings()
  const [query, setQuery] = useState('')
  const [key, setKey] = useState('')
  const [failed, setFailed] = useState(false)
  const group = useId()
  const filter = query.trim().toLowerCase()
  const rows = commands.filter(row => [row.menu, row.section, row.label].join(' ').toLowerCase().includes(filter))
  const selected = rows.find(row => row.key === key) ?? rows[0]
  const current = selected && (icons.get(selected.key) ?? selected.defaultIcon)
  const setIcon = (name: WelcomeIconName) => {
    const next = new Map(icons)
    if (name === selected.defaultIcon) next.delete(selected.key)
    else next.set(selected.key, name)
    setFailed(!save(next))
  }
  return <div className={styles.picker}>
    <div className={styles.filters}>
      <label>Filter commands
        <input type="search" placeholder="Find a menu or command" value={query}
          onChange={event => setQuery(event.currentTarget.value)} />
      </label>
      <div data-setting-info="">
        <label htmlFor={group + '-command'}>Menu command</label>
        <select id={group + '-command'} value={selected?.key ?? ''} disabled={!selected} onChange={event => setKey(event.currentTarget.value)}>
          {rows.map(row => <option key={row.key} value={row.key}>
            {[row.menu, row.section, row.label].filter((text, i, values) => i === 0 || text !== values[i - 1]).join(' › ')}
          </option>)}
        </select>
      </div>
    </div>
    {!selected && <p role="status">No matching commands.</p>}
    {selected && <>
      <div className={styles.preview}>
        <span className={styles.sample} aria-live="polite">
          <MenuGlyph name={current} />{selected.label}<small>{iconLabel(current)}</small>
        </span>
        <button type="button" className="desktop-project-button" disabled={!icons.has(selected.key)}
          onClick={() => setIcon(selected.defaultIcon)}>Use default</button>
      </div>
      <fieldset>
        <legend>Command icon</legend>
        <div className={styles.icons}>
          {welcomeIconNames.map(name => <label key={name} title={iconLabel(name)}>
            <input type="radio" aria-label={iconLabel(name)} name={group} value={name}
              checked={current === name} onChange={() => setIcon(name)} />
            <MenuGlyph name={name} />
          </label>)}
        </div>
      </fieldset>
    </>}
    {failed && <p role="alert">Could not save menu icons on this device. Your previous choices are still active.</p>}
    <div className={styles.reset}>
      <button type="button" className="desktop-project-button" disabled={!icons.size}
        onClick={() => setFailed(!save(new Map()))}>Restore all menu icons</button>
      <small>Resets all workspaces on this device.</small>
    </div>
  </div>
}
