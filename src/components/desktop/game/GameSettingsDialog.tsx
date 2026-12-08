'use client'

import { useId, useRef, useState, type FormEvent } from 'react'
import { useNativeModal } from '@/components/ui/useNativeModal'
import ScrubInput from '@/components/inputs/ScrubInput'
import { assertGameHud, DEFAULT_GAME_HUD } from '@/lib/game/hud/gameHud'
import { assertGameInputMap } from '@/lib/game/input/gameInputMap'
import { createGameEntryFlow, gameEntryFlowConnectionIssue, gameEntryLevelId, gameEntrySpawnIssue, retargetGameEntryFlow,
  setGameEntryFlowSpawn } from '@/lib/game/setup/gameEntryFlow'
import { GAME_BUILD_NUMBER_MAX, GAME_METADATA_TEXT_FIELDS, gameMetadataIssue, type GameMetadata } from '@/lib/game/setup/gameMetadata'
import {
  DEFAULT_GAME_SETTINGS, GAME_TEMPLATE_LABELS, gameDisplayIssue, gameNameIssue, gameSettingsFor, gameVersionIssue, type GameSettingsDraft,
} from '@/lib/game/setup/gameSettings'
import { GAME_STEP_HZ } from '@/lib/game/runtime/GameClock'
import type { EntityDefinition, GameDefinition, Level, SceneEntity } from '@/lib/game/types'
import {
  describeGameHudCompositionIssue, describeGameHudScreenIssue, describeGameLoadingScreenIssue, describeGameMainMenuScreenIssue,
  describeGamePauseScreenIssue, describeGameResultScreenIssue, gameUiScreenParameterCandidates,
  type GameHudCompositionSource, type GameUiScreenV1,
} from '@/lib/game/ui-screen'
import { GameCameraSettings } from './GameCameraSettings'
import { GameEntryFlowFields } from './GameEntryFlowFields'
import { GameHudSettings } from './GameHudSettings'
import { assertGameDataFields } from '@/lib/game/data/gameData'
import { GameDataSettings } from './GameDataSettings'
import { GameHudCompositionSettings } from './GameHudCompositionSettings'
import { GameInputSettings } from './GameInputSettings'
import { GameUiScreenSettingsField } from './GameUiScreenSettingsField'
import { GameDisplayFields, GameLevelProfileField, GamePhysicsFields, GameTargetField } from './GameSetupFields'
import type { GameVisualRenderer } from './GameViewport'
import type { GameCompositionOption } from './gameAuthoring'
import styles from './gameSetup.module.css'

const sections = [
  { id: 'general', label: 'General', keywords: 'project name version identity template build number language default level profile 2d 2.5d isometric ' +
    GAME_METADATA_TEXT_FIELDS.map(field => field.label.toLowerCase()).join(' ') },
  { id: 'startup', label: 'Startup & Flow', keywords: 'entryflow entry level spawn editor runtime opening scene game play loading result node main menu start retry continue checkpoint' },
  { id: 'data', label: 'Game Data', keywords: 'values variables number boolean default score lives quest hud' },
  { id: 'gameplay', label: 'Gameplay', keywords: 'hud health pause resume screen ui safe area insets anchors label margin preview link 2d motion graphics composition' },
  { id: 'display', label: 'Display & Window', keywords: 'resolution screen width height pixel portrait landscape square scaling mode aspect 9:16 16:9 1:1 4:3 21:9 fit fill stretch integer' },
  { id: 'camera', label: 'Camera', keywords: 'camera2d orthographic game frame center world coverage inspector follow target dead zone smoothing bounds camera zone' },
  { id: 'physics', label: 'Physics & Collision', keywords: 'gravity fall speed sidescroller side scroller top down preset collision tick next play default level' },
  { id: 'input', label: 'Input', keywords: 'input devices keyboard touch gamepad move jump space interact pause buttons controls action map bindings listen dead zone sensitivity invert test capture trace' },
  { id: 'platforms', label: 'Platforms', keywords: 'build target export web macOS arm64 package' },
] as const
type SectionId = typeof sections[number]['id']
const BUILT_IN_HUD = ':legacy'
const COMPOSITION_HUD_PREFIX = ':2d:'
const EMPTY_HUD_SOURCES: ReadonlyMap<string, GameHudCompositionSource> = new Map()
const flowScreenFields = [
  { field: 'mainMenuScreenId', role: 'main-menu', label: 'Main Menu', fallback: 'Default startup', describe: describeGameMainMenuScreenIssue },
  { field: 'loadingScreenId', role: 'loading', label: 'Loading', fallback: 'Built-in Loading screen', describe: describeGameLoadingScreenIssue },
  { field: 'resultScreenId', role: 'result', label: 'Result', fallback: 'Built-in Result screen', describe: describeGameResultScreenIssue },
] as const

/** Take an isolated form snapshot from the current authored game. */
function draftFor(game: GameDefinition): GameSettingsDraft {
  return { name: game.name, entryLevelId: gameEntryLevelId(game), entryFlow: game.entryFlow,
    buildProfile: game.buildProfile, settings: gameSettingsFor(game), levelPhysics: undefined }
}

/** Match all search terms to a section and its authored field names. */
function searchSections(query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/)
  return sections.filter(section => terms.every(term => `${section.label.toLowerCase()} ${section.keywords.toLowerCase()}`.includes(term)))
}

/** Search and edit the current Game definition. Apply uses the project's
 * command owner. Save follows Apply with the owner's normal project save. */
export function GameSettingsDialog({ game, levels, activeLevel, cameraActors, hudCompositions, renderHudComposition,
  uiScreens, uiScreenSources = EMPTY_HUD_SOURCES, uiDefinitions, onOpenUiScreen,
  editorStartupLevelId, onApply, onSave, onClose, onPlayFlow, onOpenCamera, onOpenHudComposition }: {
  game: GameDefinition
  levels: readonly Level[]
  activeLevel?: Level
  cameraActors?: readonly SceneEntity[]
  hudCompositions?: readonly GameCompositionOption[]
  renderHudComposition?: GameVisualRenderer
  uiScreens?: readonly GameUiScreenV1[]
  uiScreenSources?: ReadonlyMap<string, GameHudCompositionSource>
  uiDefinitions?: readonly EntityDefinition[]
  onOpenUiScreen?(id: string, opener: HTMLButtonElement): void
  editorStartupLevelId?: string
  onApply(draft: GameSettingsDraft, editorStartupLevelId?: string): boolean | void
  onSave?(): boolean | void | Promise<boolean | void>
  onClose(): void
  onPlayFlow?(): void
  onOpenCamera?(): void
  onOpenHudComposition?(compositionId: string): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const errorId = useId()
  const [draft, setDraft] = useState(() => draftFor(game))
  const [editorLevelId, setEditorLevelId] = useState(editorStartupLevelId)
  const [section, setSection] = useState<SectionId>('general')
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string>()
  const [errorSection, setErrorSection] = useState<SectionId>()
  const [saving, setSaving] = useState(false)
  const [applied, setApplied] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [displayRevision, setDisplayRevision] = useState(0)
  const [inputRevision, setInputRevision] = useState(0)
  const [hudRevision, setHudRevision] = useState(0)
  const rememberedHud = useRef(draft.settings.hud)
  const hudScreens = uiScreens?.filter(screen => screen.role === 'hud') ?? []
  const pauseScreens = uiScreens?.filter(screen => screen.role === 'pause') ?? []
  const flowScreens = flowScreenFields.map(field => {
    const id = draft.settings[field.field]
    const screens = uiScreens?.filter(screen => screen.role === field.role) ?? []
    return { ...field, id, screens, screen: screens.find(screen => screen.id === id),
      issue: field.describe(id, uiScreens, uiScreenSources, uiDefinitions) }
  })
  const [mainMenu, loading, result] = flowScreens
  const hudScreenId = draft.settings.hudScreenId
  const hudComposition = draft.settings.hudComposition
  const hudSource = hudComposition && uiScreenSources.get(hudComposition.compositionId)
  const hudCompositionValue = hudComposition && COMPOSITION_HUD_PREFIX + hudComposition.compositionId
  const directChoices = hudCompositions?.filter(item => uiScreenSources.has(item.id))
    .map(item => [COMPOSITION_HUD_PREFIX + item.id, item.name] as const) ?? []
  const pauseScreenId = draft.settings.pauseScreenId
  const selectedHudScreen = uiScreens?.find(screen => screen.id === hudScreenId)
  const selectedPauseScreen = uiScreens?.find(screen => screen.id === pauseScreenId)
  const hasHudPicker = !!hudComposition || directChoices.length > 0 || hudScreenId !== undefined || hudScreens.length > 0
  const hudScreenIssue = hudComposition ? undefined : describeGameHudScreenIssue(hudScreenId, uiScreens, uiScreenSources, uiDefinitions)
  const directHudIssue = describeGameHudCompositionIssue(hudComposition, uiScreenSources, draft.settings.data ?? [])
  const boundParameter = hudComposition?.parameterBinding?.parameterId
  const hudParameters = gameUiScreenParameterCandidates(hudSource).filter(parameter =>
    !hudComposition?.dataBindings?.some(binding => binding.parameterId === parameter.id))
  const parameterUnavailable = !!hudSource && boundParameter !== undefined && !hudParameters.some(parameter => parameter.id === boundParameter)
  const hudPickerIssue = parameterUnavailable ? undefined : directHudIssue ?? hudScreenIssue
  const pauseScreenIssue = describeGamePauseScreenIssue(pauseScreenId, uiScreens, uiScreenSources, uiDefinitions)
  const matches = searchSections(query)
  const shown = matches.find(item => item.id === section) ?? matches[0]
  const available = levels.filter(level => game.levelIds.includes(level.id))
  const metadata = draft.settings.metadata
  const levelPhysics = draft.levelPhysics && draft.levelPhysics.levelId === activeLevel?.id
    ? draft.levelPhysics.physics2d : activeLevel?.physics2d
  const invalidMetadataField = errorSection === 'general' ? gameMetadataIssue(metadata)?.field : undefined
  const availableLevel = (id: string) => available.some(level => level.id === id)
  useNativeModal(dialog, 'input[type="search"]')

  /** Keep the settings draft private until Apply or Save succeeds. */
  const edit = (change?: Partial<GameSettingsDraft>) => {
    if (change) setDraft(previous => ({ ...previous, ...change }))
    setError(undefined)
    setErrorSection(undefined)
    setApplied(false)
    setDirty(true)
  }

  /** Select a HUD route by stable asset identity. The direct composition is
   * the full HUD. Returning to the built-in option can reuse its draft values. */
  const chooseHudScreen = (value: string) => {
    const { settings } = draft
    if (settings.hud) rememberedHud.current = settings.hud
    if (value.startsWith(COMPOSITION_HUD_PREFIX)) {
      if (!directChoices.some(([id]) => id === value)) return
      const compositionId = value.slice(COMPOSITION_HUD_PREFIX.length)
      if (compositionId === hudComposition?.compositionId) return
      edit({ settings: { ...settings, hudComposition: { compositionId } } })
    } else if (!value || value === BUILT_IN_HUD) {
      const hud = value ? settings.hud ?? rememberedHud.current ?? DEFAULT_GAME_HUD : undefined
      edit({ settings: { ...settings, hud, hudScreenId: undefined, hudComposition: undefined } })
    } else if (hudScreens.some(screen => screen.id === value)) {
      edit({ settings: { ...settings, hudScreenId: value, hudComposition: undefined } })
    }
  }

  /** Keep publishing metadata with the Game draft until the project command commits it. */
  const editMetadata = (change: Partial<GameMetadata>) => edit({
    settings: { ...draft.settings, metadata: { ...metadata, ...change } },
  })

  /** Retarget the same two persisted nodes, or stage a flow for a legacy entry. */
  const editEntryLevel = (entryLevelId: string) => edit({
    entryLevelId,
    entryFlow: draft.entryFlow ? retargetGameEntryFlow(draft.entryFlow, entryLevelId) : createGameEntryFlow(game.id, entryLevelId),
  })

  /** Upgrade a legacy entry only when an explicit runtime spawn is selected. */
  const editEntrySpawn = (spawnId?: string) => edit({
    entryFlow: setGameEntryFlowSpawn(draft.entryFlow ?? createGameEntryFlow(game.id, draft.entryLevelId), spawnId),
  })

  /** Route validation feedback to the relevant section, even when filtered out. */
  const report = (sectionId: SectionId, reason: string) => {
    setQuery('')
    setSection(sectionId)
    setError(reason)
    setErrorSection(sectionId)
  }

  /** Validate all sections before issuing a history command. */
  const apply = (form: HTMLFormElement) => {
    const invalidInput = form.querySelector<HTMLElement>('[data-display-settings] [aria-invalid="true"]')
    const nameIssue = gameNameIssue(draft.name) ?? gameVersionIssue(draft.settings.version.trim())
    if (nameIssue) { report('general', nameIssue); return false }
    const metadataIssue = gameMetadataIssue(metadata)
    const invalidBuildNumber = form.querySelector<HTMLElement>('[data-game-build-number] [aria-invalid="true"]')
    if (metadataIssue || invalidBuildNumber) {
      report('general', metadataIssue?.message ?? 'Correct the build number before applying.')
      if (shown?.id === 'general') invalidBuildNumber?.focus()
      return false
    }
    const entryLevel = available.find(level => level.id === draft.entryLevelId)
    const connectionIssue = draft.entryFlow && gameEntryFlowConnectionIssue(draft.entryFlow)
    const spawnIssue = entryLevel && gameEntrySpawnIssue(draft.entryFlow, entryLevel)
    if (connectionIssue || spawnIssue || !entryLevel) {
      report('startup', connectionIssue ?? spawnIssue ?? 'Choose a runtime entry level in this game.')
      return false
    }
    if (editorLevelId && !availableLevel(editorLevelId)) { report('startup', 'Choose an editor startup level in this game.'); return false }
    if (draft.levelPhysics && !availableLevel(draft.levelPhysics.levelId)) {
      report('physics', 'The level for this physics edit is no longer available.')
      return false
    }
    const displayIssue = gameDisplayIssue(draft.settings.display)
    if (displayIssue || invalidInput) {
      report('display', displayIssue ?? 'Correct the highlighted setting before applying.')
      if (shown?.id === 'display') invalidInput?.focus()
      return false
    }
    try { assertGameDataFields(draft.settings.data ?? []) }
    catch (reason) { report('data', (reason as Error).message); return false }
    const invalidHud = form.querySelector<HTMLElement>('[data-game-hud-settings] input[aria-invalid="true"]')
    try {
      if (draft.settings.hud !== undefined) assertGameHud(draft.settings.hud)
    } catch (reason) {
      report('gameplay', reason instanceof Error ? reason.message : 'Correct the HUD settings before applying.')
      if (shown?.id === 'gameplay') invalidHud?.focus()
      return false
    }
    if (invalidHud) {
      report('gameplay', 'Correct the highlighted HUD setting before applying.')
      if (shown?.id === 'gameplay') invalidHud.focus()
      return false
    }
    if (hudScreenIssue && hudScreenId !== game.settings?.hudScreenId) {
      report('gameplay', hudScreenIssue)
      return false
    }
    if (directHudIssue && (hudComposition?.compositionId !== game.settings?.hudComposition?.compositionId
      || boundParameter !== game.settings?.hudComposition?.parameterBinding?.parameterId
      || hudComposition?.dataBindings !== game.settings?.hudComposition?.dataBindings
      || draft.settings.data !== game.settings?.data)) {
      report('gameplay', directHudIssue)
      if (shown?.id === 'gameplay') form.querySelector<HTMLElement>('[data-game-hud-settings] select[aria-invalid="true"]')?.focus()
      return false
    }
    if (pauseScreenIssue && pauseScreenId !== game.settings?.pauseScreenId) {
      report('gameplay', pauseScreenIssue)
      return false
    }
    const flowScreenIssue = flowScreens.find(({ field, id, issue }) => issue && id !== game.settings?.[field])?.issue
    if (flowScreenIssue) {
      report('startup', flowScreenIssue)
      return false
    }
    const invalidCalibration = form.querySelector<HTMLElement>('[data-game-input-settings] [aria-invalid="true"]')
    if (invalidCalibration) {
      report('input', 'Correct the highlighted calibration setting before applying.')
      if (shown?.id === 'input') invalidCalibration.focus()
      return false
    }
    try {
      if (draft.settings.input !== undefined) assertGameInputMap(draft.settings.input)
    } catch (reason) {
      report('input', reason instanceof Error ? reason.message : 'Correct the Game input map before applying.')
      return false
    }
    try {
      if (!applied && onApply({
        ...draft, name: draft.name.trim(), settings: { ...draft.settings, version: draft.settings.version.trim() },
      }, editorLevelId) === false) {
        setError('The settings could not be applied. Your changes are still available.')
        return false
      }
      setError(undefined)
      setErrorSection(undefined)
      setApplied(true)
      setDirty(false)
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The settings could not be applied.')
      return false
    }
  }

  /** Save only when the draft is valid and the project accepts the command. */
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const button = (event.nativeEvent as SubmitEvent).submitter
    if (saving || !apply(event.currentTarget) || button?.getAttribute('value') !== 'save') return
    setSaving(true)
    try {
      if (await onSave?.() === false) {
        setError('The project could not be saved. You can retry from here.')
      } else {
        onClose()
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The project could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  /** Preserve section drafts while navigating and show source-scoped errors. */
  const fieldError = (target: SectionId) => errorSection === target && error
    ? <p className={styles.fieldError} id={errorId} role="alert">{error}</p> : null

  return <dialog ref={dialog} aria-label="Game Settings" className={`${styles.dialog} ${styles.settingsDialog}`}
    onCancel={event => { event.preventDefault(); if (!saving) onClose() }} onKeyDown={event => event.stopPropagation()}>
    <form className={styles.form} onSubmit={submit} aria-describedby={error ? errorId : undefined}>
      <header className={styles.header}>
        <h2>Game Settings</h2>
        <label className={styles.control}><span className={styles.visuallyHidden}>Search Game Settings</span>
          <input type="search" placeholder="Search settings" value={query} onChange={event => setQuery(event.currentTarget.value)}
            onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }} />
        </label>
      </header>
      <div className={`${styles.scroll} ${styles.settingsBody}`}>
        <nav className={styles.sectionNav} aria-label="Settings sections">
          {matches.map(item => <button key={item.id} type="button" aria-current={shown?.id === item.id ? 'true' : undefined}
            onClick={() => setSection(item.id)}>{item.label}</button>)}
        </nav>
        <div>
          {!shown && <p role="status">No matching settings.</p>}
          <section className={styles.fields} aria-label="General" hidden={shown?.id !== 'general'}>
            <h3>General</h3>
            <label className={styles.control}><span>Game name</span>
              <input value={draft.name} maxLength={120} aria-invalid={errorSection === 'general' && !!gameNameIssue(draft.name)}
                onChange={event => edit({ name: event.currentTarget.value })} />
            </label>
            <label className={styles.control}><span>Game version</span>
              <input value={draft.settings.version} maxLength={96} spellCheck={false}
                aria-invalid={errorSection === 'general' && !!gameVersionIssue(draft.settings.version.trim())}
                onChange={event => edit({ settings: { ...draft.settings, version: event.currentTarget.value } })} />
            </label>
            <dl className={styles.summary}>
              <dt>Game ID</dt><dd>{game.id}</dd>
              <dt>Template</dt><dd>{GAME_TEMPLATE_LABELS[draft.settings.template]}</dd>
            </dl>
            <GameLevelProfileField value={draft.settings.defaultLevelProfile} onChange={defaultLevelProfile =>
              edit({ settings: { ...draft.settings, defaultLevelProfile } })} />
            <div className={styles.control} data-game-build-number>
              <span>Build number</span>
              <ScrubInput fieldLabel="Build number" value={metadata?.buildNumber ?? 1} integer
                step={1} min={1} max={GAME_BUILD_NUMBER_MAX} resetValue={1} clampInput={false}
                onChange={buildNumber => editMetadata({ buildNumber })} />
            </div>
            {GAME_METADATA_TEXT_FIELDS.map(({ key, label, limit }) => {
              const invalid = key === invalidMetadataField
              const props = {
                value: metadata?.[key] ?? '', maxLength: limit, 'aria-invalid': invalid,
                'aria-describedby': invalid ? errorId : undefined,
                onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                  editMetadata({ [key]: event.currentTarget.value || undefined }),
              }
              return <label className={styles.control} key={key}><span>{label}</span>
                {key === 'description' ? <textarea rows={3} {...props} /> : <input {...props} />}
              </label>
            })}
            {fieldError('general')}
          </section>
          <section className={styles.fields} aria-label="Startup & Flow" hidden={shown?.id !== 'startup'}>
            <h3>Startup &amp; Flow</h3>
            {flowScreens.map(({ field, label, fallback, id, screens, screen, issue }) =>
              <GameUiScreenSettingsField key={field} label={`${label} screen`} region={`Game ${label} selection`}
                value={id ?? ''} sourceId={id} alternatives={[[ '', fallback ]]} screens={screens}
                openLabel={`Open ${label}`} openScreen={screen} onOpen={onOpenUiScreen} onChange={value => {
                  if (!value || screens.some(candidate => candidate.id === value)) {
                    edit({ settings: { ...draft.settings, [field]: value || undefined } })
                  }
                }} issue={issue} showIssue={error !== issue} dirty={dirty} saving={saving} />)}
            <GameEntryFlowFields levels={available} editorLevelId={editorLevelId} entryLevelId={draft.entryLevelId}
              entryFlow={draft.entryFlow} savedFlow={game.entryFlow} mainMenu={mainMenu.screen}
              loadingScreen={loading.screen} resultScreen={result.screen}
              onEntryLevelChange={editEntryLevel} onEntrySpawnChange={editEntrySpawn}
              onEditorLevelChange={id => { setEditorLevelId(id); edit() }}
              onPlayFlow={saving || flowScreens.some(screen => screen.issue) ? undefined : onPlayFlow}
              navigationBlocked={dirty} />
            {fieldError('startup')}
          </section>
          <section className={styles.fields} aria-label="Game Data" hidden={shown?.id !== 'data'}>
            <h3>Game Data</h3>
            <GameDataSettings fields={draft.settings.data ?? []} disabled={saving}
              onChange={data => edit({ settings: { ...draft.settings, data } })} />
            {fieldError('data')}
          </section>
          <section className={styles.fields} aria-label="Gameplay" hidden={shown?.id !== 'gameplay'} data-game-hud-settings>
            <h3>Gameplay</h3>
            {hasHudPicker && <GameUiScreenSettingsField label="HUD screen" region="Game HUD selection"
              value={hudCompositionValue ?? hudScreenId ?? (draft.settings.hud ? BUILT_IN_HUD : '')}
              sourceId={hudComposition ? undefined : hudScreenId}
              alternatives={[[ '', 'None' ], [BUILT_IN_HUD, 'Built-in Health HUD']]} screens={hudScreens}
              directChoices={directChoices}
              unavailableDirect={hudCompositionValue && hudComposition && !directChoices.some(([id]) => id === hudCompositionValue)
                ? [hudCompositionValue, `Unavailable 2D composition · ${hudComposition.compositionId}`] : undefined}
              openLabel="Open UI Screen" openScreen={hudComposition ? undefined : selectedHudScreen} onOpen={onOpenUiScreen} onChange={chooseHudScreen}
              issue={hudPickerIssue} showIssue={error !== hudPickerIssue} dirty={dirty} saving={saving}>
              {hudComposition && <GameHudCompositionSettings link={hudComposition} source={hudSource}
                parameters={hudParameters} fields={draft.settings.data ?? []} parameterUnavailable={parameterUnavailable}
                issue={directHudIssue} showIssue={error !== directHudIssue} saving={saving} dirty={dirty} onOpen={onOpenHudComposition}
                onChange={hudComposition => edit({ settings: { ...draft.settings, hudComposition } })} />}
            </GameUiScreenSettingsField>}
            <GameUiScreenSettingsField label="Pause screen" region="Game Pause selection"
              value={pauseScreenId ?? ''} sourceId={pauseScreenId} alternatives={[[ '', 'Built-in Pause controls' ]]} screens={pauseScreens}
              openLabel="Open Pause Screen" openScreen={selectedPauseScreen} onOpen={onOpenUiScreen}
              onChange={value => {
                if (!value || pauseScreens.some(screen => screen.id === value)) {
                  edit({ settings: { ...draft.settings, pauseScreenId: value || undefined } })
                }
              }}
              issue={pauseScreenIssue} showIssue={error !== pauseScreenIssue} dirty={dirty} saving={saving} />
            {!hudComposition && hudScreenId === undefined && (!hasHudPicker || draft.settings.hud) && <GameHudSettings key={hudRevision}
              hud={draft.settings.hud} display={draft.settings.display} showEnable={!hasHudPicker}
              previewHealth={activeLevel?.initialHealth ?? 100} compositions={hudCompositions} renderVisual={renderHudComposition}
              disabled={saving} active={shown?.id === 'gameplay'} navigationBlocked={dirty} onOpenSource={onOpenHudComposition}
              onChange={hud => edit({ settings: { ...draft.settings, hud } })} />}
            {fieldError('gameplay')}
          </section>
          <section className={styles.fields} aria-label="Display & Window" hidden={shown?.id !== 'display'} data-display-settings>
            <h3>Display &amp; Window</h3>
            <GameDisplayFields key={displayRevision} display={draft.settings.display} onChange={display => edit({ settings: { ...draft.settings, display } })} />
            <button type="button" className={`desktop-project-button ${styles.reset}`}
              onClick={() => {
                edit({ settings: { ...draft.settings, display: DEFAULT_GAME_SETTINGS.display } })
                setDisplayRevision(value => value + 1)
              }}>Reset display defaults</button>
            {fieldError('display')}
          </section>
          <section className={styles.fields} aria-label="Camera" hidden={shown?.id !== 'camera'}>
            <h3>Camera</h3>
            <GameCameraSettings level={activeLevel} actors={cameraActors} display={draft.settings.display}
              onOpenCamera={saving ? undefined : onOpenCamera} navigationBlocked={dirty} />
          </section>
          <section className={styles.fields} aria-label="Physics & Collision" hidden={shown?.id !== 'physics'}>
            <h3>Physics &amp; Collision</h3>
            <dl className={styles.summary}><dt>Fixed tick</dt><dd>{GAME_STEP_HZ} Hz</dd></dl>
            {activeLevel && <div className={styles.settingsCard}>
              <h4>{activeLevel.name} · Next Play</h4>
              <GamePhysicsFields physics2d={levelPhysics} disabled={saving} onChange={physics2d =>
                edit({ levelPhysics: { levelId: activeLevel.id, physics2d } })} />
            </div>}
            <div className={styles.settingsCard}>
              <h4>New levels</h4>
              <GamePhysicsFields physics2d={draft.settings.defaultPhysics2d} defaultScope disabled={saving} onChange={defaultPhysics2d =>
                edit({ settings: { ...draft.settings, defaultPhysics2d } })} />
            </div>
            {fieldError('physics')}
          </section>
          <section className={styles.fields} aria-label="Input" hidden={shown?.id !== 'input'} data-game-input-settings>
            <h3>Input</h3>
            <GameInputSettings key={inputRevision} input={draft.settings.input} savedInput={game.settings?.input}
              active={shown?.id === 'input'} disabled={saving} levelName={activeLevel?.name}
              sideScroller={activeLevel ? !!levelPhysics : !!draft.settings.defaultPhysics2d}
              onChange={input => edit({ settings: { ...draft.settings, input } })} />
            {fieldError('input')}
          </section>
          <section className={styles.fields} aria-label="Platforms" hidden={shown?.id !== 'platforms'}>
            <h3>Platforms</h3>
            <GameTargetField value={draft.buildProfile} onChange={buildProfile => edit({ buildProfile })} />
          </section>
        </div>
      </div>
      {error && !errorSection && <p className={styles.error} id={errorId} role="alert">{error}</p>}
      {applied && !error && <p className={styles.status} role="status">Settings applied.</p>}
      <footer className={styles.footer}>
        <p className={styles.scope}>Scope · {shown?.id === 'startup' ? 'Workspace and Game'
          : shown?.id === 'camera' ? 'Level Camera2D' : shown?.id === 'physics' ? 'Level physics and Game defaults'
            : shown?.id === 'input' || shown?.id === 'gameplay'
              ? <><span className={styles.scopeName} title={game.name}>{game.name}</span> · All levels · Next Play</> : 'Game defaults'}</p>
        <button type="button" className="desktop-project-button" disabled={saving}
          onClick={() => {
            edit(draftFor(game))
            setDirty(false)
            setEditorLevelId(editorStartupLevelId)
            setDisplayRevision(value => value + 1)
            setInputRevision(value => value + 1)
            setHudRevision(value => value + 1)
          }}>Revert changes</button>
        <button type="button" className="desktop-project-button" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" value="apply" className="desktop-project-button" disabled={saving || applied}>Apply</button>
        <button type="submit" value="save" className="desktop-primary desktop-project-submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
      </footer>
    </form>
  </dialog>
}
