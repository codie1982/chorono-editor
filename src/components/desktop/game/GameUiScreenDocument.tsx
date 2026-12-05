'use client'

import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import type { ChronoScene } from '@/lib/types'
import {
  createGameUiScreenElement, GAME_UI_SCREEN_ROLES, orderGameUiScreenElement, putGameUiScreenElement, removeGameUiScreenElement,
  type GameUiScreenElement, type GameUiScreenV1,
} from '@/lib/game/ui-screen'
import { GameUiScreenCanvas, type GameUiScreenPreview } from './GameUiScreenCanvas'
import { GameUiScreenLayerProperties, GameUiScreenProperties } from './GameUiScreenInspector'
import { GameUiScreenModal, type GameUiScreenModalHost } from './GameUiScreenModal'
import type { GameCompositionOption } from './gameAuthoring'
import modal from './gameSetup.module.css'
import styles from './gameUiScreen.module.css'

const layerGlyphs: Record<GameUiScreenElement['kind'], string> = {
  text: 'T', shape: '□', composition: '2D', button: '↵',
}

interface UiScreenDocumentProps {
  screen: GameUiScreenV1 | undefined
  compositions?: readonly GameCompositionOption[]
  compositionSources?: ReadonlyMap<string, ChronoScene>
  onOpenComposition?(compositionId: string): void
  locked?: boolean
  onEdit(label: string, update: (screen: GameUiScreenV1) => GameUiScreenV1): boolean
  onUndo?(): void
  onRedo?(): void
  canUndo?: boolean
  canRedo?: boolean
}

/** Open a reusable Game UI Screen above its Content Library. Source edits and history stay in the project owner. */
export function GameUiScreenDocument({ opener, workspace, getLibraryOpener, onClose, ...document }: UiScreenDocumentProps & GameUiScreenModalHost) {
  return <GameUiScreenModal opener={opener} workspace={workspace} getLibraryOpener={getLibraryOpener} onClose={onClose}>
    {close => <ScreenWorkbench key={document.screen?.id} {...document} onClose={close} />}
  </GameUiScreenModal>
}

/** Keep preview device, guides and selection local. Commands resolve the latest project revision through the owner. */
function ScreenWorkbench({ screen, compositions = [], compositionSources, onOpenComposition, locked = false, onEdit,
  onUndo, onRedo, canUndo, canRedo, onClose }: UiScreenDocumentProps & { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [selected, setSelected] = useState<string>()
  const [preview, setPreview] = useState<GameUiScreenPreview>('design')
  const [guides, setGuides] = useState(true)
  const [sourcePicker, setSourcePicker] = useState(false)
  const [sourceId, setSourceId] = useState('')
  const sourceButton = useRef<HTMLButtonElement>(null)
  const newLayerFocus = useRef<string>()
  const [issue, setIssue] = useState<string>()
  useNativeModal(dialog, '[data-game-ui-screen-add-text]:enabled')

  const selectionIndex = screen?.elements.findIndex(item => item.id === selected) ?? -1
  const layer = screen?.elements[selectionIndex]
  useLayoutEffect(() => {
    if (sourcePicker || !selected || newLayerFocus.current !== selected) return
    newLayerFocus.current = undefined
    dialog.current?.querySelector<HTMLButtonElement>(`[data-ui-hierarchy-id="${selected}"]`)?.focus()
  }, [selected, sourcePicker])
  const edit: UiScreenDocumentProps['onEdit'] = (label, update) => {
    if (locked || !screen) return false
    const accepted = onEdit(label, update)
    setIssue(accepted ? undefined : 'The edit could not be applied.')
    return accepted
  }
  /** Mint a screen-local layer and publish its source in a single history command. */
  const add = (element: GameUiScreenElement) => {
    if (edit(`Add UI Screen ${element.name}`, current => putGameUiScreenElement(current, {
      ...element, y: element.y + (element.height + 12) * (current.elements.length % 6),
    }))) {
      if (element.kind === 'button' || element.kind === 'composition') newLayerFocus.current = element.id
      setSelected(element.id)
      return true
    }
    return false
  }
  /** Link the authored composition asset without copying its scene or changing its parameters. */
  const addComposition = () => {
    const source = compositions.find(item => item.id === sourceId)
    if (!source || !compositionSources?.has(source.id)) return
    const element = createGameUiScreenElement(crypto.randomUUID(), 'composition', source.id)
    if (add({ ...element, name: source.name.trim().slice(0, 80) || element.name })) {
      setSourcePicker(false)
      setSourceId('')
    }
  }
  /** Return source-picking focus to its invoker without closing the workbench. */
  const cancelSourcePicker = () => {
    setSourcePicker(false)
    sourceButton.current?.focus()
  }
  const order = (direction: -1 | 1) => {
    if (layer) edit('Reorder UI Screen Layer', current => orderGameUiScreenElement(current, layer.id, direction))
  }
  const remove = () => {
    if (layer && edit('Remove UI Screen Layer', current => removeGameUiScreenElement(current, layer.id))) {
      setSelected(screen?.elements[selectionIndex - 1]?.id ?? screen?.elements[selectionIndex + 1]?.id)
      if (screen?.elements.length === 1) dialog.current?.querySelector<HTMLButtonElement>('[data-game-ui-screen-add-text]')?.focus()
    }
  }
  const undo = () => { onUndo?.(); setIssue(undefined) }
  const redo = () => { onRedo?.(); setIssue(undefined) }
  const shortcuts = (event: KeyboardEvent<HTMLDialogElement>) => {
    event.stopPropagation()
    if (locked || event.defaultPrevented || event.nativeEvent.isComposing || !(event.metaKey || event.ctrlKey)
      || (event.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return
    if (event.key.toLowerCase() === 'z') {
      event.preventDefault()
      if (event.shiftKey && canRedo) redo()
      if (!event.shiftKey && canUndo) undo()
    }
  }
  return <dialog ref={dialog} aria-labelledby={title} data-game-ui-screen-document="" className={`${modal.dialog} ${styles.dialog}`}
    onCancel={event => { event.preventDefault(); if (sourcePicker) cancelSourcePicker(); else onClose() }} onKeyDown={shortcuts}>
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h2 id={title}>UI Screen</h2>
          {screen && <p>{screen.name} <span aria-hidden="true">·</span> {GAME_UI_SCREEN_ROLES[screen.role]}</p>}
        </div>
        <div className={styles.buttons}>
          <button type="button" className="desktop-project-button" disabled={locked || !canUndo} onClick={undo}>Undo</button>
          <button type="button" className="desktop-project-button" disabled={locked || !canRedo} onClick={redo}>Redo</button>
          <button type="button" className="desktop-project-button" data-game-ui-screen-close="" onClick={onClose}>Close</button>
        </div>
      </header>
      {screen ? <div className={styles.workbench}>
        <aside className={styles.hierarchy} aria-label="UI Screen hierarchy">
          <h3>Hierarchy</h3>
          <button className={styles.screenRoot} type="button" aria-pressed={!layer} onClick={() => setSelected(undefined)}>Screen settings</button>
          <div className={styles.buttons}>
            <button type="button" className="desktop-project-button" data-game-ui-screen-add-text=""
              disabled={locked} onClick={() => add(createGameUiScreenElement(crypto.randomUUID(), 'text'))}>Add Text</button>
            <button type="button" className="desktop-project-button" disabled={locked}
              onClick={() => add(createGameUiScreenElement(crypto.randomUUID(), 'shape'))}>Add Shape</button>
            <button type="button" className="desktop-project-button" disabled={locked}
              onClick={() => add(createGameUiScreenElement(crypto.randomUUID(), 'button'))}>Add Button</button>
            <button ref={sourceButton} type="button" className="desktop-project-button"
              disabled={locked || !compositions.some(item => compositionSources?.has(item.id))}
              aria-expanded={sourcePicker} onClick={() => setSourcePicker(open => !open)}>Add 2D Source</button>
          </div>
          {sourcePicker && <fieldset className={styles.properties} disabled={locked}>
            <legend>Link a 2D source</legend>
            <label className={modal.control}>
              <span>2D composition</span>
              <select value={sourceId} onChange={event => setSourceId(event.currentTarget.value)}>
                <option value="">Choose a composition</option>
                {compositions.filter(item => compositionSources?.has(item.id)).map(item =>
                  <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <div className={styles.buttons}>
              <button type="button" className="desktop-project-button desktop-primary"
                disabled={!sourceId || !compositionSources?.has(sourceId)} onClick={addComposition}>Add Layer</button>
              <button type="button" className="desktop-project-button" onClick={cancelSourcePicker}>Cancel</button>
            </div>
          </fieldset>}
          <ul className={styles.layers} aria-label="Screen layers">
            {screen.elements.slice().reverse().map(item => <li key={item.id}>
              <button type="button" className={styles.layerRow} data-ui-hierarchy-id={item.id}
                aria-pressed={layer?.id === item.id} onClick={() => setSelected(item.id)}>
                <span aria-hidden="true" className={styles.layerGlyph}>{layerGlyphs[item.kind]}</span>
                <span>{item.name}</span>
                {!item.visible && <small aria-hidden="true">Hidden</small>}
              </button>
            </li>)}
          </ul>
          {screen.elements.length > 0 && <div className={styles.buttons}>
            <button type="button" className="desktop-project-button" disabled={locked || !layer || selectionIndex === screen.elements.length - 1}
              aria-label="Bring forward" title="Bring forward" onClick={() => order(1)}>↑</button>
            <button type="button" className="desktop-project-button" disabled={locked || !layer || selectionIndex === 0}
              aria-label="Send backward" title="Send backward" onClick={() => order(-1)}>↓</button>
            <button type="button" className="desktop-project-button" disabled={locked || !layer} onClick={remove}>Remove Layer</button>
          </div>}
        </aside>
        <GameUiScreenCanvas screen={screen} compositionSources={compositionSources} selected={layer?.id} preview={preview} guides={guides}
          onPreview={setPreview} onGuides={setGuides} onSelect={setSelected} />
        <aside className={styles.inspector} aria-label="UI Screen Inspector">
          <h3>Inspector</h3>
          {layer ? <GameUiScreenLayerProperties key={layer.id} element={layer} screenId={screen.id} screenRole={screen.role}
            disabled={locked} compositions={compositions}
            compositionSources={compositionSources} onOpenComposition={onOpenComposition}
            onEdit={(label, update) => edit(label, current => {
              const target = current.elements.find(item => item.id === layer.id)
              return target ? putGameUiScreenElement(current, update(target)) : current
            })} /> : <GameUiScreenProperties screen={screen} disabled={locked} onEdit={edit} />}
        </aside>
      </div> : <p className={styles.notice}>The screen is unavailable. Redo its creation to restore it.</p>}
      {issue && <p role="alert" className={styles.notice}>{issue}</p>}
    </div>
  </dialog>
}
