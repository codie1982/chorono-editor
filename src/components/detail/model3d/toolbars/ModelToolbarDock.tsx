'use client'

import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { viewportToolbarDockEdge, viewportToolbarEdgeKeys, type ViewportToolbarDockEdge } from '@/components/desktop/viewportToolbarDockEdge'
import { handleDesktopToolKeys } from '@/components/desktop/desktopToolKeys'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { ModelToolbarActions, ModelToolbarBindings } from './modelToolbars'
import { ModelToolbarButton } from './ModelToolbarButton'
import type { ModelToolbarProfile } from './ModelToolbarSettings'
import styles from './ModelToolbarDock.module.css'

/** Place custom toolbars around the dock workspace. The center always mounts
 * the same panel tree, so dragging a toolbar retains scene and panel state. */
export function ModelToolbarDock({ profile, bindings, actions, children }: {
  profile: ModelToolbarProfile; bindings: ModelToolbarBindings; actions: ModelToolbarActions; children: ReactNode
}) {
  const area = useRef<HTMLDivElement>(null)
  const focusDocked = useRef<string>()
  const drag = useRef<{ toolbar: string; pointer: number; x: number; y: number }>()
  const [target, setTarget] = useState<ViewportToolbarDockEdge>()
  useSyncExternalStore(bindings.subscribe, bindings.snapshot, () => '')
  useLayoutEffect(() => {
    if (!focusDocked.current) return
    const grip = Array.from(area.current?.querySelectorAll<HTMLButtonElement>('button[data-toolbar-grip]') ?? [])
      .find(node => node.dataset.toolbarGrip === focusDocked.current)
    grip?.focus({ preventScroll: true })
    focusDocked.current = undefined
  }, [profile.toolbars])
  const place = (id: string, edge: ViewportToolbarDockEdge) => profile.update(id, item => ({ ...item, edge }))
  const cancel = () => { drag.current = undefined; setTarget(undefined) }
  const hit = (event: { pointerId: number; clientX: number; clientY: number }) => {
    const start = drag.current, bounds = area.current?.getBoundingClientRect()
    return start && bounds && event.pointerId === start.pointer
      ? viewportToolbarDockEdge(bounds, start, { x: event.clientX, y: event.clientY }) : null
  }
  const edgeToolbars = (edge: ViewportToolbarDockEdge) => {
    const items = profile.toolbars.filter(item => item.edge === edge)
    if (items.length === 0) return null
    const vertical = edge === 'left' || edge === 'right'
    return <div className={styles.edge} data-edge={edge}>
      {items.map(toolbar => <div key={toolbar.id} className={styles.toolbar} role="toolbar" aria-label={toolbar.name}
        aria-orientation={vertical ? 'vertical' : 'horizontal'} onKeyDown={handleDesktopToolKeys}>
        <button type="button" className={styles.grip} data-toolbar-grip={toolbar.id} aria-label={`Dock ${toolbar.name}`} title="Drag to a screen edge or use the arrow keys"
          onPointerDown={event => {
            if (event.button !== 0) return
            drag.current = { toolbar: toolbar.id, pointer: event.pointerId, x: event.clientX, y: event.clientY }
            event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onPointerMove={event => { if (drag.current?.toolbar === toolbar.id) setTarget(hit(event) ?? undefined) }}
          onPointerUp={event => { const edge = hit(event); cancel(); if (edge) place(toolbar.id, edge) }}
          onPointerCancel={cancel} onLostPointerCapture={cancel}
          onKeyDown={event => {
            const edge = viewportToolbarEdgeKeys[event.key]
            if (!edge && event.key !== 'Escape') return
            event.preventDefault(); event.stopPropagation(); cancel()
            if (edge) { focusDocked.current = toolbar.id; place(toolbar.id, edge) }
          }}><WelcomeIcon name="more" size={16} /></button>
        {toolbar.commands.map(command => <ModelToolbarButton key={command} command={command} actions={actions} bindings={bindings} />)}
      </div>)}
    </div>
  }
  return <div ref={area} className={styles.workArea} data-drop-edge={target}>
    {edgeToolbars('top')}
    <div className={styles.middle}>{edgeToolbars('left')}
      <div className={styles.content}>{children}</div>
      {edgeToolbars('right')}</div>
    {edgeToolbars('bottom')}
  </div>
}
