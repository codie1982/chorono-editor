'use client'
import { useId, type ReactNode } from 'react'
import styles from '../ItemDetailWorkspace.module.css'

const tabs = ['object', 'modifiers'] as const
export type ModelMeshInspectorTab = typeof tabs[number]

/** Two inspector views for one selected mesh. Keyboard navigation moves focus
 * with the selection. A live preview keeps its owning view accessible. */
export function ModelMeshInspectorTabs({ value, onChange, editing, locked, children }: {
  value: ModelMeshInspectorTab; onChange(tab: ModelMeshInspectorTab): void; editing: boolean; locked: boolean; children: ReactNode
}) {
  const id = useId()
  return <>
    <div role="tablist" aria-label="3D properties" className={styles.modelInspectorTabs}>
      {tabs.map((tab, index) => <button key={tab} id={`${id}-${tab}`} type="button" role="tab" aria-selected={value === tab}
        aria-controls={`${id}-panel`} aria-disabled={locked && value !== tab || undefined} tabIndex={value === tab ? 0 : -1}
        onClick={() => { if (!locked) onChange(tab) }} onKeyDown={event => {
          if (locked || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
          event.preventDefault()
          const next = tabs[event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - index]
          onChange(next)
          event.currentTarget.ownerDocument.getElementById(`${id}-${next}`)?.focus()
        }}>{tab === 'modifiers' ? 'Modifiers' : editing ? 'Edit Mesh' : 'Object'}</button>)}
    </div>
    <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`} className="min-w-0">{children}</div>
  </>
}
