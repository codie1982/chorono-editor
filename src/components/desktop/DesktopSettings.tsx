'use client'

import { useId, useLayoutEffect, useRef, useState } from 'react'
import { desktopSettingsSections, type SettingsSection, type SettingsSectionId } from './settings/desktopSettingsModel'
import { useDesktopSettingsContributions } from './settings/DesktopSettingsScope'

/** Desktop Settings renders the active feature owners' controls in a native
 * modal. It owns selected section, keyboard navigation and focus restoration. */
export function DesktopSettings({ initialSection, sections, scope, onClose }: {
  initialSection: SettingsSectionId; sections: SettingsSection[]; scope: string; onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const content = useRef<HTMLElement>(null)
  const tabs = useRef<Partial<Record<SettingsSectionId, HTMLButtonElement | null>>>({})
  const id = useId()
  const contributions = useDesktopSettingsContributions()
  const activeScope = contributions.at(-1)?.label ?? scope
  const entries = [...sections, ...contributions.filter(entry => entry.label === activeScope).flatMap(entry => entry.sections)]
  const ids = (Object.keys(desktopSettingsSections) as SettingsSectionId[]).filter(section => entries.some(entry => entry.id === section))
  const [selection, setSelection] = useState({ request: initialSection, section: initialSection })
  const requestedSection = selection.request === initialSection ? selection.section : initialSection
  const selected = ids.includes(requestedSection) ? requestedSection : ids[0]
  const firstSection = useRef(selected)
  const chooseSection = (section: SettingsSectionId) => setSelection({ request: initialSection, section })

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
    const focus = document.activeElement
    if (focus === dialog.current || (dialog.current?.contains(focus) && focus?.getAttribute('role') === 'tab')) {
      tabs.current[selected]?.focus()
    }
  }, [selected, activeScope])

  return <dialog ref={dialog} role="dialog" aria-labelledby={`${id}-title`} aria-describedby={`${id}-scope`}
    className="desktop-project-center desktop-preferences"
    onKeyDown={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); onClose() }}>
    <header>
      <div><h2 id={`${id}-title`}>Settings</h2><p id={`${id}-scope`}>{activeScope}</p></div>
      <button type="button" className="desktop-project-button" onClick={onClose}>Done</button>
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
        {ids.map(section => <button key={section} type="button" role="tab" ref={node => { tabs.current[section] = node }}
          id={`${id}-tab-${section}`} aria-controls={`${id}-panel`} aria-selected={section === selected}
          tabIndex={section === selected ? 0 : -1} onClick={() => chooseSection(section)}>{desktopSettingsSections[section]}</button>)}
      </div>
      <section ref={content} role="tabpanel" tabIndex={0} id={`${id}-panel`} aria-labelledby={`${id}-tab-${selected}`}>
        <h3>{desktopSettingsSections[selected]}</h3>
        {entries.filter(entry => entry.id === selected).map((entry, index) => <div className="desktop-preferences-section" key={`${activeScope}-${selected}-${index}`}>{entry.content}</div>)}
      </section>
    </div>
  </dialog>
}
