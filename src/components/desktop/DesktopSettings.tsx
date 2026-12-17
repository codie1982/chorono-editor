'use client'

import { focusSetting, SettingsSearch } from './settings/SettingsSearch'
import { Fragment, useId, useLayoutEffect, useRef, useState } from 'react'
import { desktopSettingsSections, type SettingsSection, type SettingsSectionId } from './settings/desktopSettingsModel'
import { useDesktopSettingsContributions } from './settings/DesktopSettingsScope'
import { SettingsMenuIcons } from './settings/SettingsMenuIcons'
import { GraphicsSettings } from './settings/GraphicsSettings'

/** Desktop Settings renders the active feature owners' controls in a native
 * modal. It owns selected section, keyboard navigation and focus restoration. */
export function DesktopSettings({ initialSection, sections, scope, onClose }: {
  initialSection: SettingsSectionId; sections: SettingsSection[]; scope: string; onClose(): void
}) {
  const [query, setQuery] = useState('')
  const requestedRow = useRef<number>()
  const dialog = useRef<HTMLDialogElement>(null)
  const content = useRef<HTMLElement>(null)
  const tabs = useRef<Partial<Record<SettingsSectionId, HTMLButtonElement | null>>>({})
  const id = useId()
  const contributions = useDesktopSettingsContributions()
  const activeScope = contributions.at(-1)?.label ?? scope
  const entries = [...sections, { id: 'menuIcons', content: <SettingsMenuIcons /> },
    ...contributions.filter(entry => entry.label === activeScope).flatMap(entry => entry.sections)]
  const ids = (Object.keys(desktopSettingsSections) as SettingsSectionId[]).filter(section => entries.some(entry => entry.id === section))
  const [selection, setSelection] = useState({ request: initialSection, section: initialSection })
  const requestedSection = selection.request === initialSection ? selection.section : initialSection
  const selected = ids.includes(requestedSection) ? requestedSection : ids[0]
  const firstSection = useRef(selected)
  const chooseSection = (section: SettingsSectionId, row?: number) => {
    requestedRow.current = row
    setQuery('')
    setSelection({ request: initialSection, section })
  }

  useLayoutEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const shell = dialog.current
    shell?.showModal()
    tabs.current[firstSection.current]?.focus()
    return () => {
      shell?.close()
      if (previous?.isConnected) previous.focus()
    }
  }, [])

  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0
    if (requestedRow.current !== undefined && content.current) {
      focusSetting(content.current, requestedRow.current)
      requestedRow.current = undefined
      return
    }
    const focus = document.activeElement
    if (focus === dialog.current || (dialog.current?.contains(focus) && focus?.getAttribute('role') === 'tab')) {
      tabs.current[selected]?.focus()
    }
  }, [selected, activeScope, selection])

  return <dialog ref={dialog} role="dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-scope`}
    className="desktop-project-center desktop-preferences"
    onKeyDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); onClose() }}>
    <header>
      <div><h2 id={`${id}-title`}>Settings</h2><p id={`${id}-scope`}>{activeScope}</p></div>
      <SettingsSearch key={activeScope} content={content} query={query} change={setQuery} choose={chooseSection} />
      <button type="button" className="desktop-project-button" onClick={onClose}>Close</button>
    </header>
    <div className="desktop-preferences-body">
      <div role="tablist" aria-label="Settings sections" aria-orientation="vertical" onKeyDown={event => {
        const index = ids.indexOf(selected)
        const next = event.key === 'ArrowDown' ? (index + 1) % ids.length
          : event.key === 'ArrowUp' ? (index + ids.length - 1) % ids.length
          : event.key === 'Home' ? 0 : event.key === 'End' ? ids.length - 1 : -1
        if (next < 0) return
        event.preventDefault()
        chooseSection(ids[next])
        tabs.current[ids[next]]?.focus()
      }}>
        {ids.map(section => <Fragment key={section}>
          {section === 'general' && <span className="preferences-group">Workspace</span>}
          {section === ids.find(item => !['general','files','menuIcons','graphics','shortcuts','help'].includes(item)) && <span className="preferences-group">{activeScope}</span>}
          {section === 'shortcuts' && <span className="preferences-group">Reference</span>}
          <button key={section} type="button" role="tab" ref={node => { tabs.current[section] = node }}
          id={`${id}-tab-${section}`} aria-controls={`${id}-panel`} aria-selected={section === selected}
          tabIndex={section === selected ? 0 : -1} onClick={() => chooseSection(section)}>{desktopSettingsSections[section]}</button></Fragment>)}
      </div>
      <section ref={content} role="tabpanel" tabIndex={0} id={`${id}-panel`} aria-labelledby={`${id}-tab-${selected}`}>
        <h3>{desktopSettingsSections[selected]}</h3>
        <p className="preferences-scope">{selected === 'units' && activeScope === '2D Graphics' ? 'Device defaults and scene overrides' :
          selected === 'menuIcons' ? 'Choose a command in this workspace. Changes apply immediately on this device.' :
          selected === 'files' || selected === 'shortcuts' || selected === 'graphics' ? 'On this device' : selected === 'general' || selected === 'viewport'
            ? 'Preferences apply immediately on this device.' : activeScope}</p>
        {ids.filter(section => section === selected || !!query.trim()).map(section =>
          <div key={activeScope + section} data-settings-page={section} hidden={section !== selected}>
            {entries.filter(entry => entry.id === section).map((entry, index) =>
              <div className="desktop-preferences-section" key={index}>{entry.content}</div>)}
            {section === 'graphics' && <div className="desktop-preferences-section"><GraphicsSettings active={section === selected} /></div>}
          </div>)}
      </section>
    </div>
  </dialog>
}
