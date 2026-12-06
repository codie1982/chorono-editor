'use client'

import type { GameDataField } from '@/lib/game/data/gameData'
import { useId, useState, type ChangeEvent, type KeyboardEvent } from 'react'
import { findGameLayerArtwork } from '@/lib/game/render/gameLayerVisual'
import { DEFAULT_GAME_SETTINGS, GAME_DISPLAY_MAX, GAME_DISPLAY_PRESETS, GAME_DISPLAY_SCALING } from '@/lib/game/setup/gameSettings'
import type { EntityDefinition } from '@/lib/game/types'
import type { ChronoScene } from '@/lib/types'
import {
  createGameUiScreenElement, describeGameUiScreenButtonIssue, describeGameUiScreenElementIssue, gameUiScreenActionsForRole,
  GAME_UI_SCREEN_ACTION_LABELS, GAME_UI_SCREEN_DEFAULT_SAFE_AREA, GAME_UI_SCREEN_FONT_MAX, GAME_UI_SCREEN_POSITION_MAX,
  GAME_UI_SCREEN_ANCHORS_X, GAME_UI_SCREEN_ANCHORS_Y, GAME_UI_SCREEN_ROLES, GAME_UI_SCREEN_SAFE_AREA_MAX,
  GAME_UI_SCREEN_SIZE_MAX, GAME_UI_SCREEN_TAB_ORDER_MAX, GAME_UI_SCREEN_TEXT_MAX,
  resolveGameUiScreenVisualLink, type GameUiScreenButton, type GameUiScreenElement, type GameUiScreenRole, type GameUiScreenV1,
} from '@/lib/game/ui-screen'
import { NameField, NumberField } from './GameInspectorInputs'
import { GameUiScreenLayerData } from './GameUiScreenLayerData'
import type { GameCompositionOption } from './gameAuthoring'
import fields from './gameSetup.module.css'
import styles from './gameUiScreen.module.css'

const safeAreaEdges = ['top', 'right', 'bottom', 'left'] as const
const emptyCompositions: ReadonlyMap<string, ChronoScene> = new Map()
const capitalized = (value: string) => value[0].toUpperCase() + value.slice(1)
const anchors = GAME_UI_SCREEN_ANCHORS_Y.flatMap(y => GAME_UI_SCREEN_ANCHORS_X.map(x => ({ x, y,
  value: `${x}-${y}`, label: x === 'center' && y === 'center' ? 'Center' : `${capitalized(y)} ${capitalized(x)}` })))

type ScreenEdit = (label: string, update: (screen: GameUiScreenV1) => GameUiScreenV1) => boolean
type LayerEdit = (label: string, update: (element: GameUiScreenElement) => GameUiScreenElement) => boolean

/** The root Inspector authors design pixels and safe fractions in a single project edit for each committed field. */
export function GameUiScreenProperties({ screen, disabled, onEdit }: {
  screen: GameUiScreenV1
  disabled: boolean
  onEdit: ScreenEdit
}) {
  const { display, safeArea } = screen
  const preset = GAME_DISPLAY_PRESETS.find(item => item.width === display.width && item.height === display.height)
  return <>
    <fieldset className={styles.properties} disabled={disabled}>
      <legend>Screen</legend>
      <NameField label="Screen name" value={screen.name} disabled={disabled} maxLength={80}
        onChange={name => onEdit('Rename UI Screen', current => ({ ...current, name }))} />
      <label className={fields.control}>
        <span>Screen role</span>
        <select value={screen.role} onChange={event => {
          const role = event.currentTarget.value as GameUiScreenRole
          onEdit('Change UI Screen Role', current => ({ ...current, role }))
        }}>
          {Object.entries(GAME_UI_SCREEN_ROLES).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
        </select>
      </label>
    </fieldset>
    <fieldset className={styles.properties} disabled={disabled}>
      <legend>Design Resolution</legend>
      <label className={fields.control}>
        <span>Resolution preset</span>
        <select value={preset?.id ?? ''} onChange={event => {
          const next = GAME_DISPLAY_PRESETS.find(item => item.id === event.currentTarget.value)
          if (next) onEdit('Set UI Screen Resolution', current => ({ ...current,
            display: { ...current.display, width: next.width, height: next.height } }))
        }}>
          <option value="" disabled>Custom size</option>
          {GAME_DISPLAY_PRESETS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      {(['width', 'height'] as const).map(axis => <NumberField key={axis} label={`Design ${axis}`} unit="px"
        value={display[axis]} sourceRevision={display} disabled={disabled} min={1} max={GAME_DISPLAY_MAX} integer
        resetValue={DEFAULT_GAME_SETTINGS.display[axis]}
        onChange={value => onEdit('Set UI Screen Resolution', current => ({ ...current, display: { ...current.display, [axis]: value } }))} />)}
      <label className={fields.control}>
        <span>Scaling mode</span>
        <select value={display.scaling} onChange={event => {
          const scaling = GAME_DISPLAY_SCALING.find(item => item === event.currentTarget.value)
          if (scaling) onEdit('Set UI Screen Scaling', current => ({ ...current, display: { ...current.display, scaling } }))
        }}>
          {GAME_DISPLAY_SCALING.map(scaling => <option key={scaling} value={scaling}>{capitalized(scaling)}</option>)}
        </select>
      </label>
    </fieldset>
    <fieldset className={styles.properties} disabled={disabled}>
      <legend>Safe Area</legend>
      {safeAreaEdges.map(edge => <NumberField key={edge} label={`Safe area ${edge}`} unit="%"
        value={safeArea[edge] * 100} sourceRevision={safeArea} disabled={disabled} min={0} max={GAME_UI_SCREEN_SAFE_AREA_MAX * 100}
        resetValue={GAME_UI_SCREEN_DEFAULT_SAFE_AREA[edge] * 100}
        onChange={value => onEdit('Set UI Screen Safe Area', current => ({ ...current, safeArea: { ...current.safeArea, [edge]: value / 100 } }))} />)}
    </fieldset>
  </>
}

/** Edit one layer by stable identity. The owning project resolves the current record before each update. */
export function GameUiScreenLayerProperties({ element, screenId, screenRole, disabled, compositions, compositionSources = emptyCompositions,
  definitions, dataFields, onOpenComposition, onEdit }: {
  element: GameUiScreenElement
  screenId: string
  screenRole: GameUiScreenRole
  disabled: boolean
  compositions: readonly GameCompositionOption[]
  compositionSources?: ReadonlyMap<string, ChronoScene>
  definitions: readonly EntityDefinition[]
  dataFields?: readonly GameDataField[]
  onOpenComposition?(id: string): void
  onEdit: LayerEdit
}) {
  const defaults = element.kind === 'composition' ? createGameUiScreenElement(element.id, 'composition', element.compositionId)
    : createGameUiScreenElement(element.id, element.kind)
  const labelX = element.anchorX === 'right' ? 'Right edge' : capitalized(element.anchorX)
  const labelY = element.anchorY === 'bottom' ? 'Bottom edge' : capitalized(element.anchorY)
  const artworkId = element.kind === 'button' ? element.visualDefinitionId : undefined
  return <>
    <fieldset className={styles.properties} disabled={disabled}>
      <legend>Layer</legend>
      <NameField label="Layer name" value={element.name} disabled={disabled}
        onChange={name => onEdit('Rename UI Screen Layer', current => ({ ...current, name }))} />
      <label className={styles.check}>
        <input type="checkbox" checked={element.visible} onChange={event => {
          const visible = event.currentTarget.checked
          onEdit('Set UI Screen Layer Visibility', current => ({ ...current, visible }))
        }} /> Visible
      </label>
    </fieldset>
    {element.kind === 'button' && defaults.kind === 'button'
      ? <GameUiScreenButtonInteraction element={element} defaults={defaults} screenId={screenId} role={screenRole}
        disabled={disabled} onEdit={onEdit} />
      : <GameUiScreenLayerData element={element} disabled={disabled} compositions={compositions}
        compositionSources={compositionSources} dataFields={screenRole === 'hud' ? dataFields : undefined} onOpenComposition={onOpenComposition} onEdit={onEdit} />}
    {element.kind === 'button' && artworkId && <GameUiScreenButtonArtwork element={element} screenId={screenId}
      disabled={disabled} definitions={definitions} sources={compositionSources} onOpenComposition={onOpenComposition} />}
    <fieldset className={styles.properties} disabled={disabled}>
      <legend>Layout</legend>
      <label className={fields.control}>
        <span>Anchor</span>
        <select value={`${element.anchorX}-${element.anchorY}`} onChange={event => {
          const next = anchors.find(anchor => anchor.value === event.currentTarget.value)
          if (next) onEdit('Set UI Screen Layer Anchor', current => ({ ...current, anchorX: next.x, anchorY: next.y }))
        }}>
          {anchors.map(anchor => <option key={anchor.value} value={anchor.value}>{anchor.label}</option>)}
        </select>
      </label>
      <div className={styles.position}>
        <NumberField label="X offset" unit="px" disabled={disabled} sourceRevision={element} value={element.x}
          min={-GAME_UI_SCREEN_POSITION_MAX} max={GAME_UI_SCREEN_POSITION_MAX} resetValue={defaults.x}
          onChange={x => onEdit('Move UI Screen Layer', current => ({ ...current, x }))} />
        <NumberField label="Y offset" unit="px" disabled={disabled} sourceRevision={element} value={element.y}
          min={-GAME_UI_SCREEN_POSITION_MAX} max={GAME_UI_SCREEN_POSITION_MAX} resetValue={defaults.y}
          onChange={y => onEdit('Move UI Screen Layer', current => ({ ...current, y }))} />
      </div>
      <p className={styles.fieldHint}>Offsets from {labelX.toLowerCase()} and {labelY.toLowerCase()}. Right and bottom offsets increase inwards.</p>
      {(['width', 'height'] as const).map(axis => <NumberField key={axis} label={capitalized(axis)} unit="px"
        value={element[axis]} sourceRevision={element} disabled={disabled} min={1} max={GAME_UI_SCREEN_SIZE_MAX}
        resetValue={defaults[axis]}
        onChange={value => onEdit('Resize UI Screen Layer', current => ({ ...current, [axis]: value }))} />)}
      <label className={styles.check}>
        <input type="checkbox" checked={element.safeArea} onChange={event => {
          const safeArea = event.currentTarget.checked
          onEdit('Set UI Screen Layer Safe Area', current => ({ ...current, safeArea }))
        }} /> Use safe area
      </label>
    </fieldset>
    {element.kind !== 'composition' && <fieldset className={styles.properties} disabled={disabled}>
      <legend>Appearance</legend>
      {element.kind === 'text' && defaults.kind === 'text' ? <>
        <ScreenTextField multiline label="Text content" value={element.text} maxLength={GAME_UI_SCREEN_TEXT_MAX}
          onChange={text => onEdit('Edit UI Screen Text', current => current.kind === 'text' ? { ...current, text } : current)} />
        <NumberField label="Font size" unit="px" value={element.fontSize} sourceRevision={element} disabled={disabled}
          min={1} max={GAME_UI_SCREEN_FONT_MAX} resetValue={defaults.fontSize}
          onChange={fontSize => onEdit('Set UI Screen Font Size', current => current.kind === 'text' ? { ...current, fontSize } : current)} />
      </> : element.kind === 'button' && defaults.kind === 'button' ? <>
        <ScreenTextField multiline label="Button label" value={element.text} maxLength={GAME_UI_SCREEN_TEXT_MAX}
          onChange={text => onEdit('Rename UI Screen Button Label', current => current.kind === 'button' ? { ...current, text } : current)} />
        <NumberField label="Font size" unit="px" value={element.fontSize} sourceRevision={element} disabled={disabled}
          min={1} max={GAME_UI_SCREEN_FONT_MAX} resetValue={defaults.fontSize}
          onChange={fontSize => onEdit('Set UI Screen Button Font Size', current => current.kind === 'button' ? { ...current, fontSize } : current)} />
        <ScreenTextField hex label="Text color" value={element.textColor} maxLength={7}
          onChange={textColor => onEdit('Set UI Screen Button Text Color', current => current.kind === 'button' ? { ...current, textColor } : current)} />
      </> : element.kind === 'shape' && <label className={fields.control}>
        <span>Shape type</span>
        <select value={element.shape} onChange={event => {
          const shape = event.currentTarget.value === 'ellipse' ? 'ellipse' : 'rectangle'
          onEdit('Change UI Screen Shape', current => current.kind === 'shape' ? { ...current, shape } : current)
        }}>
          <option value="rectangle">Rectangle</option><option value="ellipse">Ellipse</option>
        </select>
      </label>}
      {!artworkId && <ScreenTextField hex label={element.kind === 'button' ? 'Background color' : 'Color'} value={element.color} maxLength={7}
        onChange={color => onEdit('Set UI Screen Layer Color', current => ({ ...current, color }))} />}
    </fieldset>}
  </>
}

/** Show the reusable Game asset and direct source without changing button layout or behavior. */
function GameUiScreenButtonArtwork({ element, screenId, disabled, definitions, sources, onOpenComposition }: {
  element: GameUiScreenButton
  screenId: string
  disabled: boolean
  definitions: readonly EntityDefinition[]
  sources: ReadonlyMap<string, ChronoScene>
  onOpenComposition?(id: string): void
}) {
  const definition = definitions.find(definition => definition.id === element.visualDefinitionId)
  const sourceIssue = describeGameUiScreenElementIssue(screenId, element, sources, definitions)
  const link = sourceIssue ? undefined : resolveGameUiScreenVisualLink(element, definitions)
  const issue = sourceIssue ?? (link?.layerId && !findGameLayerArtwork(sources.get(link.compositionId), link.layerId)
    ? 'The linked 2D Motion layer is unavailable. Relink the Game asset from Content Library.' : undefined)
  return <fieldset className={styles.properties} disabled={disabled}>
    <legend>Linked 2D Motion</legend>
    <p className={styles.fieldHint}>{definition?.name ?? element.visualDefinitionId}</p>
    {link && onOpenComposition && <button type="button" className="desktop-project-button"
      onClick={() => onOpenComposition(link.compositionId)}>Open 2D Source</button>}
    {issue && <small className={fields.fieldError} role="status">{issue}</small>}
  </fieldset>
}

/** Author focus metadata and one action allowed by the containing screen role. */
function GameUiScreenButtonInteraction({ element, defaults, screenId, role, disabled, onEdit }: {
  element: GameUiScreenButton
  defaults: GameUiScreenButton
  screenId: string
  role: GameUiScreenRole
  disabled: boolean
  onEdit: LayerEdit
}) {
  const actions = gameUiScreenActionsForRole(role)
  const issue = describeGameUiScreenButtonIssue(screenId, role, element)
  const issueId = useId()
  const unavailable = element.action !== undefined && !actions.includes(element.action)
  return <fieldset className={styles.properties} disabled={disabled}>
    <legend>Interaction</legend>
    <label className={fields.control}>
      <span>On activate</span>
      <select value={element.action ?? ''} aria-invalid={!!issue || undefined} aria-describedby={issue ? issueId : undefined} onChange={event => {
        const action = actions.find(candidate => candidate === event.currentTarget.value)
        onEdit('Bind UI Screen Action', current => current.kind === 'button' && current.action !== action
          ? { ...current, action } : current)
      }}>
        <option value="">None</option>
        {unavailable && <option value={element.action} disabled>Unavailable · {GAME_UI_SCREEN_ACTION_LABELS[element.action!]}</option>}
        {actions.map(action => <option key={action} value={action}>{GAME_UI_SCREEN_ACTION_LABELS[action]}</option>)}
      </select>
    </label>
    {issue && <small className={fields.fieldError} role="status" id={issueId}>{issue}</small>}
    {element.action === 'continueGame' && <p className={styles.fieldHint}>Available when the game has a valid checkpoint.</p>}
    <ScreenTextField label="Accessible name" value={element.accessibleName} maxLength={120}
      onChange={value => onEdit('Set UI Screen Button Accessible Name', current => current.kind === 'button'
        ? { ...current, accessibleName: value.trim() } : current)} />
    <NumberField label="Tab order" value={element.tabOrder} sourceRevision={element} disabled={disabled}
      min={0} max={GAME_UI_SCREEN_TAB_ORDER_MAX} integer resetValue={defaults.tabOrder}
      onChange={tabOrder => onEdit('Set UI Screen Button Tab Order', current => current.kind === 'button' ? { ...current, tabOrder } : current)} />
  </fieldset>
}

/** Commit text on blur or Enter and multiline text on Ctrl/Cmd+Enter. Escape discards the draft. */
function ScreenTextField({ label, value, multiline = false, hex = false, maxLength, onChange }: {
  label: string
  value: string
  multiline?: boolean
  hex?: boolean
  maxLength: number
  onChange(value: string): boolean
}) {
  const [draft, setDraft] = useState<string>()
  const [issue, setIssue] = useState<string>()
  const control = {
    maxLength,
    value: draft ?? value,
    'aria-invalid': issue ? true : undefined,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setDraft(event.currentTarget.value)
      setIssue(undefined)
    },
    onBlur: () => {
      if (draft === undefined || draft === value) { setDraft(undefined); return }
      if (hex && !/^#[0-9a-f]{6}$/i.test(draft)) { setIssue('Enter a hex color, such as #E8EEF9.'); return }
      setDraft(undefined)
      setIssue(onChange(draft) ? undefined : 'The edit could not be applied.')
    },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Escape') { event.stopPropagation(); setDraft(undefined); setIssue(undefined) }
      if (event.key === 'Enter' && (!multiline || event.metaKey || event.ctrlKey)) { event.preventDefault(); event.currentTarget.blur() }
    },
  }
  return <label className={fields.control}>
    <span>{label}</span>
    {multiline ? <textarea rows={3} {...control} /> : <input {...control} />}
    {issue && <small className={fields.fieldError} role="alert">{issue}</small>}
  </label>
}
