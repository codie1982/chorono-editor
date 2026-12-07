'use client'

import { useEffect, useId, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { DesktopMenuSlot, editorMenuAction } from '@/components/desktop/DesktopMenuBar'
import type { ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { modelViewportToolShortcut, type MODEL_VIEWPORT_TOOLS, type ModelViewportTool } from '@/lib/model3d/inspection/viewportTools'
import { usePanelOwnerDocument } from '@/components/ui/panelOwnerDocument'
import { ModelViewportTools } from './ModelViewportTools'
import type { ViewportToolbarEdge } from './modelViewportPreferences'
import styles from './ModelViewport.module.css'

export type ModelViewportMenu = 'add' | 'settings' | 'cameras'

/** Keep menu triggers and overlays inside their own viewport. The active
 * visible pane supplies the desktop command slots and retains keyboard focus
 * when its popup is dismissed with Escape. */
export function ModelViewportToolbar({ menu, onMenu, edge, tool, tools, onTool, selectionControls, saveView, add, settings, cameras, cameraShortcut, desktopCommands, modelingTools, createSections, viewSections, onFrame, onViewKey }: {
  menu: ModelViewportMenu | null; onMenu(menu: ModelViewportMenu | null): void
  edge: ViewportToolbarEdge; tool: ModelViewportTool; onTool(tool: ModelViewportTool): void; selectionControls?: ReactNode; saveView?: ReactNode
  add: ReactNode; settings: ReactNode; cameras?: ReactNode; cameraShortcut: string; desktopCommands: boolean; tools: typeof MODEL_VIEWPORT_TOOLS
  onViewKey(event: ReactKeyboardEvent): boolean
  modelingTools?: readonly ToolbarMenuSection[]; createSections: readonly ToolbarMenuSection[]; viewSections: readonly ToolbarMenuSection[]; onFrame?(): void
}) {
  const ownerDocument = usePanelOwnerDocument()
  const id = useId()
  const addTrigger = useRef<HTMLButtonElement>(null), settingsTrigger = useRef<HTMLButtonElement>(null), cameraTrigger = useRef<HTMLButtonElement>(null), panel = useRef<HTMLElement>(null)
  const change = useRef(onMenu)
  change.current = onMenu
  const vertical = edge === 'left' || edge === 'right'
  useEffect(() => {
    if (!menu || !ownerDocument) return
    const trigger = menu === 'add' ? addTrigger.current : menu === 'cameras' ? cameraTrigger.current : settingsTrigger.current
    panel.current?.querySelector<HTMLElement>('button:not(:disabled), select, input:not(:disabled), [tabindex="0"]')?.focus({ preventScroll: true })
    const outside = (event: PointerEvent) => {
      if (event.target && !panel.current?.contains(event.target as Node) && !trigger?.contains(event.target as Node)) change.current(null)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault(); event.stopPropagation(); change.current(null); trigger?.focus({ preventScroll: true })
    }
    ownerDocument.addEventListener('pointerdown', outside, true)
    ownerDocument.addEventListener('keydown', escape, true)
    return () => { ownerDocument.removeEventListener('pointerdown', outside, true); ownerDocument.removeEventListener('keydown', escape, true) }
  }, [menu, ownerDocument])
  return <>
    <div className={styles.toolbar} data-vertical={vertical} onKeyDown={onViewKey}>
      <button type="button" ref={settingsTrigger} className={styles.trigger} data-viewport-settings="" aria-label="Viewport settings" title="Viewport settings" aria-expanded={menu === 'settings'}
        aria-controls={menu === 'settings' ? id : undefined} onClick={() => onMenu(menu === 'settings' ? null : 'settings')}>
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8.5 2h3l.5 2 1.6.7 1.8-1 1.8 1.8-1 1.8.7 1.6 2 .5v2.5l-2 .5-.7 1.6 1 1.8-1.8 1.8-1.8-1-1.6.7-.5 2h-3l-.5-2-1.6-.7-1.8 1-1.8-1.8 1-1.8-.7-1.6-2-.5V8.5l2-.5.7-1.6-1-1.8L5 2.8l1.8 1L8.4 3l.1-1Z" />
          <circle cx="10" cy="10" r="2.5" />
        </svg>
      </button>
      <button type="button" ref={addTrigger} className={styles.trigger} aria-label="Add 3D object" title="Add 3D object" aria-expanded={menu === 'add'}
        aria-controls={menu === 'add' ? id : undefined} onClick={() => onMenu(menu === 'add' ? null : 'add')}>
        <svg aria-hidden="true" width="19" height="19" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="m9 2 7 4v6M9 2 2 6v8l7 4 4-2M2 6l7 4 7-4M9 10v8" />
          <path d="M16 13v6m-3-3h6" stroke="#67e8f9" strokeWidth="1.8" />
        </svg>
      </button>
      {cameras && <button type="button" ref={cameraTrigger} className={styles.trigger} aria-label="Scene cameras"
        title={`Scene cameras · ${cameraShortcut}`} aria-expanded={menu === 'cameras'} aria-controls={menu === 'cameras' ? id : undefined}
        onClick={() => onMenu(menu === 'cameras' ? null : 'cameras')}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
          <path d="M2.5 5.5h10v9h-10zM12.5 8l5-2.5v9l-5-2.5" />
        </svg>
      </button>}
      {saveView}
      <ModelViewportTools tool={tool} tools={tools} onChange={onTool} vertical={vertical} onFrame={onFrame}>
        {selectionControls}
      </ModelViewportTools>
    </div>
    {menu && (menu !== 'cameras' || cameras) && <section className={styles.popup} id={id} ref={panel} data-popup={menu} aria-label={menu === 'add' ? 'Add 3D object' : menu === 'cameras' ? '3D scene cameras' : '3D viewport settings'}>
      {menu === 'add' ? add : menu === 'cameras' ? cameras : settings}
    </section>}
    {desktopCommands && <>
      <DesktopMenuSlot name="Create" sections={[{ label: 'Create panel', items: [editorMenuAction('Add 3D object…', () => onMenu('add'))] }, ...createSections]} />
      <DesktopMenuSlot name="Tools" sections={[...(modelingTools ?? []), { label: 'Viewport Tools', items: [
        ...tools.map(item => ({ ...editorMenuAction(item.label, () => onTool(item.id)), current: item.id === tool, shortcut: modelViewportToolShortcut(item) })),
        ...(onFrame ? [{ ...editorMenuAction('Frame Selection', onFrame), shortcut: 'Z' }] : []),
        editorMenuAction('Viewport settings…', () => onMenu('settings')),
      ] }]} />
      <DesktopMenuSlot name="Views" sections={[...viewSections, { label: 'Viewport Setup', items: [
        ...(cameras ? [{ ...editorMenuAction('Scene Cameras…', () => onMenu('cameras')), shortcut: cameraShortcut }] : []),
        editorMenuAction('Viewport settings…', () => onMenu('settings')),
      ] }]} />
    </>}
  </>
}
