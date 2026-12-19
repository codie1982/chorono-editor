'use client'

import { projectModelCopyName } from '@/lib/model3d/source/projectModelScenes'
import { DismissibleDetailNotice } from './DismissibleDetailNotice'
import { useEffect, useRef, useState, type KeyboardEventHandler, type ReactNode } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ItemDetailSession } from '@/lib/editor/detail'
import { DesktopMenuSlot, editorMenuAction } from '@/components/desktop/DesktopMenuBar'
import type { ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import styles from './ItemDetailWorkspace.module.css'

export const DRAFT_HISTORY = Object.freeze({ maxSteps: 20, maxBytes: 16 * 1024 ** 2, maxNodes: 100000 })
export const detailButton = 'rounded border border-gray-600 bg-gray-700 px-3 py-1.5 text-xs text-gray-100 hover:bg-gray-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 disabled:opacity-50'
const button = detailButton

/** Common detail lifetime and focus boundary. A scoped editor supplies the
 * draft; this shell owns Back/Cancel confirmation and the single atomic main
 * commit. No source history or camera state leaks across editor contexts.
 */
export function DetailWorkspaceShell({ session, main, draft, dirty, draftError, onDismissDraftError, clipMode = false, nestedEditor = false, focus: controlledFocus, onFocusChange, onShortcut, onEscape, onClose, onApplied, children, desktop, editSections = [], fileSections = [] }: {
  session: ItemDetailSession; main: EditorStateReturn; draft: EditorStateReturn; dirty: boolean; desktop?: boolean
  draftError?: string | null; onDismissDraftError?(): void; clipMode?: boolean; focus?: boolean; onFocusChange?(focused: boolean): void;
  /** A child draft owns Save, Cancel and history until it returns. */
  nestedEditor?: boolean
  /** Return true after consuming Escape for a nested view-only mode. */
  onShortcut?: KeyboardEventHandler<HTMLElement>
  onEscape?(): boolean; onClose(): void; onApplied?(): void; children: ReactNode; editSections?: readonly ToolbarMenuSection[]; fileSections?: readonly ToolbarMenuSection[]
}) {
  const [error, setError] = useState<string | null>(null), [confirmExit, setConfirmExit] = useState(false), [localFocus, setLocalFocus] = useState(false)
  const [copyName, setCopyName] = useState<string | null>(null)
  const focus = controlledFocus ?? localFocus
  const backRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { backRef.current?.focus({ preventScroll: true }) }, [])
  const stale = main.getRevision() !== session.revision || main.getDocumentSignal() !== session.document || session.document.aborted
  /** Atomic source commit with synchronous revision/document/gesture checks. */
  const apply = () => {
    if (nestedEditor) return
    try {
      if (draft.isTransactionActive()) throw new Error('Finish the current detail pointer gesture first.')
      session.assertCurrent(main.getRevision(), main.getDocumentSignal(), main.isTransactionActive())
      const command = (clipMode ? session.prepareClipApply.bind(session) : session.prepareApply.bind(session))(draft.getCommittedScene(), main.getCommittedScene(), main.getRevision(), main.getDocumentSignal())
      if (command) main.dispatchCommand(command)
      onApplied?.()
      onClose()
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Name the copy before writing. Dismissing the prompt never closes the draft. */
  const startCopy = () => {
    if (!desktop || !clipMode || nestedEditor || stale || draft.isTransactionActive()) return
    setError(null)
    setCopyName(projectModelCopyName(main.getCommittedScene().projectModelScenes ?? [], session.layer.name))
  }
  /** Save a new owner with one main Undo step. Original preview and draft
   * identity belong to the old owner and must not be applied to this copy. */
  const saveCopy = () => {
    if (copyName === null || nestedEditor) return
    try {
      if (draft.isTransactionActive()) throw new Error('Finish the current detail pointer gesture first.')
      session.assertCurrent(main.getRevision(), main.getDocumentSignal(), main.isTransactionActive())
      main.dispatchCommand(session.prepareModelCopy(draft.getCommittedScene(), main.getCommittedScene(),
        main.getRevision(), main.getDocumentSignal(), copyName))
      onClose()
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** A click may follow a numeric input's blur commit before this render's dirty
   * value updates. Read the synchronous committed source before deciding exit. */
  const requestExit = () => {
    if (nestedEditor) return
    if (draft.isTransactionActive()) { setError('Finish or cancel the current gesture first.'); return }
    const committed = draft.getCommittedScene(), owner = committed.layers.find(layer => layer.id === session.layer.id)!
    const changed = clipMode ? JSON.stringify(session.animation!.model(committed)) !== JSON.stringify(session.layer.model3d)
      : session.adapter.fields.some(key => JSON.stringify(owner[key]) !== JSON.stringify(session.layer[key]))
    setCopyName(null)
    changed ? setConfirmExit(true) : onClose()
  }
  return <section aria-label="Item detail editor" data-panel="itemDetail" className={`${styles.workspace} ${focus ? styles.focus : ''}`}
    onKeyDownCapture={onShortcut} onKeyDown={event => {
      // Detail owns source shortcuts while main dispatch is suspended. Native
      // text inputs retain their browser Undo. Escape never discards a draft.
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((event.target as HTMLElement).tagName)) {
        event.preventDefault(); event.stopPropagation()
        if (!nestedEditor && !draft.isTransactionActive()) event.shiftKey ? draft.redo() : draft.undo()
      }
      if (event.key === 'Escape' && !event.defaultPrevented && !(event.target as HTMLElement).closest('[role="menu"], [role="dialog"]')) {
        if (draft.isTransactionActive()) return
        event.preventDefault()
        if (copyName !== null) { setCopyName(null); setError(null); backRef.current?.focus() }
        else onEscape?.() || (confirmExit ? setConfirmExit(false) : requestExit())
      }
      if (!draft.isTransactionActive()) event.stopPropagation()
    }}>
    {desktop && <DesktopMenuSlot name="Edit" sections={[{ label: 'Detail history', items: [
      editorMenuAction('Undo', draft.undo, nestedEditor || !draft.canUndo || draft.isTransactionActive()),
      editorMenuAction('Redo', draft.redo, nestedEditor || !draft.canRedo || draft.isTransactionActive()),
    ] }, ...editSections]} />}
    {desktop && clipMode && <DesktopMenuSlot name="File" sections={[{ label: '3D Scene Draft', items: [
      editorMenuAction('Apply & return', apply, nestedEditor || stale || draft.isTransactionActive()),
      editorMenuAction('Save as new 3D scene…', startCopy, nestedEditor || stale || draft.isTransactionActive()),
      editorMenuAction('Close 3D scene…', requestExit, nestedEditor || draft.isTransactionActive()),
    ] }, ...fileSections]} />}
    <header className={`${styles.header} ${desktop ? 'desktop-surface' : ''}`}>
      <button ref={backRef} type="button" className={button} disabled={nestedEditor} onClick={requestExit}>← Back</button>
      <nav className={styles.crumbs} aria-label="Detail breadcrumb">
        <button type="button" className={button} disabled={nestedEditor} onClick={requestExit}>{session.projectModel ? '3D Scenes' : 'Scene'}</button><span aria-hidden="true">›</span>
        <span aria-current="page" className={styles.name}>{session.layer.name}</span>
      </nav>
      <div className={styles.actions}>
        <span className="text-xs text-gray-300" role="status">{dirty ? 'Unsaved detail' : session.adapter.label}</span>
        <button type="button" className={button} disabled={nestedEditor || !draft.canUndo || draft.isTransactionActive()} onClick={draft.undo}>Undo</button>
        <button type="button" className={button} disabled={nestedEditor || !draft.canRedo || draft.isTransactionActive()} onClick={draft.redo}>Redo</button>
        <button type="button" className={button} aria-pressed={focus} disabled={nestedEditor} onClick={() => onFocusChange ? onFocusChange(!focus) : setLocalFocus(!focus)}>Focus view</button>
        <button type="button" className={button} disabled={nestedEditor} onClick={requestExit}>Cancel</button>
        <button type="button" className={`${button} ${desktop ? 'desktop-primary' : '!bg-sky-700'}`} disabled={nestedEditor || stale || draft.isTransactionActive()} onClick={apply}>Apply &amp; return</button>
      </div>
    </header>
    {copyName !== null && <form className={styles.decision} aria-label="Save 3D draft as a new scene"
      onSubmit={event => { event.preventDefault(); saveCopy() }}>
      <label className="text-sm">3D scene name <input autoFocus value={copyName} maxLength={80} onFocus={event => event.target.select()}
        className="rounded border border-gray-600 bg-gray-900 px-2 py-1" onChange={event => { setCopyName(event.target.value); setError(null) }} /></label>
      <button type="submit" className={button} disabled={!copyName.trim() || stale || nestedEditor}>Save copy &amp; return</button>
      <button type="button" className={button} onClick={() => { setCopyName(null); setError(null); backRef.current?.focus() }}>Cancel copy</button>
      <span className="text-xs">Creates a new scene in this project. Models are independent. Textures stay linked.</span>
    </form>}
    {confirmExit && copyName === null && <div role="group" aria-label="Unsaved detail changes" className={styles.decision}>
      <span className="text-sm">Keep your detail changes?</span>
      <button type="button" className={button} disabled={stale} onClick={apply}>Apply &amp; return</button>
      {desktop && clipMode && <button type="button" className={button} disabled={stale || nestedEditor} onClick={startCopy}>Save as new 3D scene…</button>}
      <button type="button" className={button} disabled={nestedEditor || draft.isTransactionActive()} onClick={onClose}>Discard &amp; return</button>
      <button type="button" className={button} onClick={() => { setConfirmExit(false); backRef.current?.focus() }}>Stay</button>
    </div>}
    {stale && <div role="alert" className={styles.notice}>The scene changed while this detail was open. Cancel and reopen it before applying; newer edits are preserved.</div>}
    {error && <div role="alert" className={styles.notice}>{error}</div>}
    {draftError && (onDismissDraftError ? <DismissibleDetailNotice message={draftError} onDismiss={onDismissDraftError} />
      : <div role="alert" className={styles.notice}>{draftError}</div>)}
    {children}
    <footer className={styles.footer}><span>Draft only · Apply creates one main Undo step</span>
      <span>{session.projectModel ? 'Project 3D scene · private Timeline' : clipMode ? 'Private content Timeline · outer keys remain in the scene' : 'Static content controls · existing keys are preserved'}</span>
      <span>History: up to 20 steps / 16 MiB policy · {draft.historyBudget.retainedSteps} retained</span></footer>
  </section>
}
