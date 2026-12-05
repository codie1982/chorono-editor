'use client'

import { useEffect, useRef, useState } from 'react'
import type { SnapSettingsHook } from '@/app/hooks/useSnapSettings'
import { ViewportGridSettings } from '@/components/canvas/controls/ViewportGridSettings'
import { shortcutRegistry } from '@/lib/shortcuts'
import type { DesktopProjectController } from './useDesktopProjects'

const sections = ['Viewport', 'Workspace', 'Projects', 'Shortcuts'] as const

/** Desktop preferences use their existing feature owners. The modal owns tab
 * selection and focus only, so reopening it reads the current saved values. */
export function DesktopSettings({ snap, motionPath, setMotionPath, quickAppearance, setQuickAppearance, projects, resetLayout, animationLayout, onClose }: {
  snap: SnapSettingsHook
  motionPath: boolean
  setMotionPath(visible: boolean): void
  quickAppearance: boolean
  setQuickAppearance(visible: boolean): void
  projects: DesktopProjectController
  resetLayout(): void
  animationLayout(): void
  onClose(): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const tabs = useRef<Array<HTMLButtonElement | null>>([])
  const [index, setIndex] = useState(0)
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const window = dialog.current
    window?.showModal()
    tabs.current[0]?.focus()
    return () => { window?.close(); if (previous?.isConnected) previous.focus() }
  }, [])

  return <dialog ref={dialog} aria-label="Settings"
    className="desktop-project-center desktop-preferences"
    onCancel={event => { event.preventDefault(); onClose() }}>
    <header><h2>Settings</h2><button type="button" className="desktop-project-button" onClick={onClose}>Done</button></header>
    <div className="desktop-preferences-body">
      <div role="tablist" aria-label="Settings sections" aria-orientation="vertical" onKeyDown={event => {
        const next = event.key === 'ArrowDown' ? (index + 1) % sections.length
          : event.key === 'ArrowUp' ? (index + sections.length - 1) % sections.length
            : event.key === 'Home' ? 0 : event.key === 'End' ? sections.length - 1 : index
        if (next === index) return
        event.preventDefault()
        setIndex(next); tabs.current[next]?.focus()
      }}>
        {sections.map((section, at) => <button key={section} type="button" role="tab" ref={node => { tabs.current[at] = node }}
          id={`desktop-preference-tab-${at}`} aria-controls="desktop-preference-panel" aria-selected={at === index}
          tabIndex={at === index ? 0 : -1} onClick={() => setIndex(at)}>{section}</button>)}
      </div>
      <section role="tabpanel" tabIndex={0} id="desktop-preference-panel" aria-labelledby={`desktop-preference-tab-${index}`}>
        <h3>{sections[index]}</h3>
        {index === 0 && <>
          <label><input type="checkbox" checked={snap.settings.enabled} onChange={e => snap.setEnabled(e.target.checked)} />Enable snapping</label>
          <label><input type="checkbox" checked={motionPath} onChange={e => setMotionPath(e.target.checked)} />Show motion path</label>
          <label><input type="checkbox" checked={quickAppearance} onChange={e => setQuickAppearance(e.target.checked)} />Show quick appearance panel</label>
          <ViewportGridSettings embedded showGrid={snap.settings.grid.visible} onToggleGrid={() => snap.setGridVisible(!snap.settings.grid.visible)}
            gridInFront={snap.settings.grid.inFront} onToggleGridFront={() => snap.setGridInFront(!snap.settings.grid.inFront)}
            gridSize={snap.settings.grid.sizePx} onGridSizeChange={snap.setGridSize} onClose={onClose} />
        </>}
        {index === 1 && <div className="desktop-preferences-actions">
          <button type="button" className="desktop-project-button" onClick={resetLayout}>Reset Panel Layout</button>
          <button type="button" className="desktop-project-button" onClick={animationLayout}>Animation Layout</button>
        </div>}
        {index === 2 && <>
          <p>Default folder for new projects</p>
          <p className="desktop-preferences-path">{projects.defaultFolder}</p>
          <div className="desktop-preferences-actions">
            <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={projects.chooseDefaultFolder}>Choose Folder…</button>
            <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={projects.resetDefaultFolder}>Restore Default</button>
          </div>
          {projects.error && <p role="alert">{projects.error}</p>}
        </>}
        {index === 3 && <dl className="desktop-preferences-shortcuts">
          {shortcutRegistry.getAll().map(item => <div key={item.id}>
            <dt>{item.label}{item.binding.type === 'gesture' && item.description && <small>{item.description}</small>}</dt>
            <dd><kbd>{shortcutRegistry.displayString(item.id, true)}</kbd></dd>
          </div>)}
        </dl>}
      </section>
    </div>
  </dialog>
}
