'use client'

import type { GameDataField } from '@/lib/game/data/gameData'
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import type { ChronoScene } from '@/lib/types'
import type { EntityDefinition } from '@/lib/game/types'
import { findGameLayerArtwork } from '@/lib/game/render/gameLayerVisual'
import {
  createGameUiScreenElement, createGameUiScreenVisualButton, GAME_UI_SCREEN_ROLES, GAME_UI_SCREEN_SIZE_MAX, gameUiScreenVisualDefinition,
  orderGameUiScreenElement, putGameUiScreenElement, removeGameUiScreenElement,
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
const emptyDefinitions: readonly EntityDefinition[] = []

interface UiScreenDocumentProps {
  screen: GameUiScreenV1 | undefined
  compositions?: readonly GameCompositionOption[]
  compositionSources?: ReadonlyMap<string, ChronoScene>
  definitions?: readonly EntityDefinition[]
  dataFields?: readonly GameDataField[]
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
function ScreenWorkbench({ screen, compositions = [], compositionSources, definitions = emptyDefinitions, dataFields, onOpenComposition, locked = false, onEdit,
  onUndo, onRedo, canUndo, canRedo, onClose }: UiScreenDocumentProps & { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [selected, setSelected] = useState<string>()
  const [preview, setPreview] = useState<GameUiScreenPreview>('design')
  const [guides, setGuides] = useState(true)
  const [sourcePicker, setSourcePicker] = useState<'composition' | 'button'>()
  const [sourceId, setSourceId] = useState('')
  const sourcePickerOpener = useRef<HTMLButtonElement>()
  const newLayerFocus = useRef<string>()
  const [issue, setIssue] = useState<string>()
  useNativeModal(dialog, '[data-game-ui-screen-add-text]:enabled')

  const selectionIndex = screen?.elements.findIndex(item => item.id === selected) ?? -1
  const layer = screen?.elements[selectionIndex]
  const importedMotion = useMemo(() => sourcePicker === 'button' ? definitions.flatMap(definition => {
    const visual = gameUiScreenVisualDefinition(definition)
    if (!visual) return []
    const source = compositionSources?.get(visual.compositionId)
    const artwork = visual.sourceLayerId ? findGameLayerArtwork(source, visual.sourceLayerId) : source?.composition
    const composition = compositions.find(item => item.id === visual.compositionId)
    const label = composition ? `${definition.name} · ${composition.name}` : definition.name
    return [{ definition, label, artwork }]
  }) : [], [sourcePicker, definitions, compositionSources, compositions])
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
      setSourcePicker(undefined)
      setSourceId('')
    }
  }
  /** Use the imported source's frame-zero size in design pixels, scaled down
   * when necessary to fit inside the screen's safe area. The instance owns
   * layout and action, while the definition owns the linked artwork. */
  const addVisualButton = () => {
    const source = importedMotion.find(item => item.definition.id === sourceId)
    if (!source?.artwork || !screen) return
    const { width, height } = source.artwork
    const availableWidth = screen.display.width * (1 - screen.safeArea.left - screen.safeArea.right)
    const availableHeight = screen.display.height * (1 - screen.safeArea.top - screen.safeArea.bottom)
    const scale = Math.min(1, Math.min(availableWidth, GAME_UI_SCREEN_SIZE_MAX) / width,
      Math.min(availableHeight, GAME_UI_SCREEN_SIZE_MAX) / height)
    const copies = screen.elements.filter(element => element.kind === 'button' && element.visualDefinitionId === source.definition.id).length
    const name = copies ? `${source.definition.name.slice(0, 110)} ${copies + 1}` : source.definition.name
    const button = createGameUiScreenVisualButton(crypto.randomUUID(), source.definition, name)
    if (add({ ...button, width: Math.max(1, width * scale), height: Math.max(1, height * scale) })) {
      setSourcePicker(undefined)
      setSourceId('')
    }
  }
  /** Keep the chosen source local until placement commits. */
  const toggleSourcePicker = (kind: 'composition' | 'button', opener: HTMLButtonElement) => {
    sourcePickerOpener.current = opener
    setSourceId('')
    setSourcePicker(current => current === kind ? undefined : kind)
  }
  /** Return source-picking focus to its invoker without closing the workbench. */
  const cancelSourcePicker = () => {
    setSourcePicker(undefined)
    sourcePickerOpener.current?.focus()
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
            <button type="button" className="desktop-project-button"
              disabled={locked || !compositions.some(item => compositionSources?.has(item.id))}
              aria-expanded={sourcePicker === 'composition'} onClick={event => toggleSourcePicker('composition', event.currentTarget)}>Add 2D Source</button>
            <button type="button" className="desktop-project-button" disabled={locked}
              aria-expanded={sourcePicker === 'button'} onClick={event => toggleSourcePicker('button', event.currentTarget)}>Add Imported Button</button>
          </div>
          {sourcePicker && <fieldset className={styles.properties} disabled={locked}>
            <legend>{sourcePicker === 'button' ? 'Imported 2D Motion' : 'Link a 2D source'}</legend>
            <label className={modal.control}>
              <span>{sourcePicker === 'button' ? 'Button artwork' : '2D composition'}</span>
              <select value={sourceId} onChange={event => setSourceId(event.currentTarget.value)}>
                <option value="">{sourcePicker === 'button' ? 'Choose imported artwork' : 'Choose a composition'}</option>
                {sourcePicker === 'button' ? importedMotion.map(({ definition, label, artwork }) =>
                  <option key={definition.id} value={definition.id} disabled={!artwork}>
                    {label}{!artwork ? ' · Source unavailable' : ''}
                  </option>) : compositions.filter(item => compositionSources?.has(item.id)).map(item =>
                  <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            {sourcePicker === 'button' && importedMotion.length === 0 && <p className={styles.fieldHint}>
              Import a 2D Motion layer or group from Content Library first.
            </p>}
            <div className={styles.buttons}>
              {sourcePicker === 'button' ? <button type="button" className="desktop-project-button desktop-primary"
                disabled={!importedMotion.some(item => item.definition.id === sourceId && item.artwork)}
                onClick={addVisualButton}>Place as Button</button> : <button type="button" className="desktop-project-button desktop-primary"
                disabled={!sourceId || !compositionSources?.has(sourceId)} onClick={addComposition}>Add Layer</button>
              }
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
        <GameUiScreenCanvas screen={screen} compositionSources={compositionSources} definitions={definitions}
          selected={layer?.id} preview={preview} guides={guides}
          onPreview={setPreview} onGuides={setGuides} onSelect={setSelected} />
        <aside className={styles.inspector} aria-label="UI Screen Inspector">
          <h3>Inspector</h3>
          {layer ? <GameUiScreenLayerProperties key={layer.id} element={layer} screenId={screen.id} screenRole={screen.role}
            disabled={locked} compositions={compositions} definitions={definitions}
            compositionSources={compositionSources} dataFields={dataFields} onOpenComposition={onOpenComposition}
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
