'use client'

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { sampleGameUiComposition } from '@/lib/game/render/gameUiComposition'
import { resolveGameUiScreenArtwork } from '@/lib/game/render/gameUiScreenArtwork'
import { gameUiScreenCanvasPixels } from '@/lib/game/render/GameUiScreenPainter'
import { GAME_DISPLAY_PRESETS } from '@/lib/game/setup/gameSettings'
import type { EntityDefinition } from '@/lib/game/types'
import {
  gameUiScreenFill, gameUiScreenParameterCandidates, gameUiScreenParameterValues, gameUiScreenText, resolveGameUiScreenLayout,
  sampleGameUiScreenHealth, type GameUiScreenElement, type GameUiScreenV1, type GameUiScreenValues,
} from '@/lib/game/ui-screen'
import type { ChronoScene } from '@/lib/types'
import { GameCompositionView } from '../GameCompositionView'
import { NumberField } from './GameInspectorInputs'
import { GameShapeView } from './GameShapeView'
import fields from './gameSetup.module.css'
import styles from './gameUiScreen.module.css'

const previewDevices = [
  { ...GAME_DISPLAY_PRESETS[0], id: '16:9' },
  { ...GAME_DISPLAY_PRESETS[1], id: '9:16' },
  { ...GAME_DISPLAY_PRESETS[2], id: '1:1' },
] as const
export type GameUiScreenPreview = 'design' | typeof previewDevices[number]['id']
const DEFAULT_PREVIEW_HEALTH = 85
const EMPTY_COMPOSITIONS: ReadonlyMap<string, ChronoScene> = new Map()
const EMPTY_DEFINITIONS: readonly EntityDefinition[] = []
type ScreenArtwork = NonNullable<ReturnType<typeof resolveGameUiScreenArtwork>>

/** Check the same composition limits as Play before mounting a native canvas.
 * Keep valid layers in paint order and diagnose the unavailable layer locally. */
function resolvePreviewArtwork(screen: GameUiScreenV1, sources: ReadonlyMap<string, ChronoScene>, definitions: readonly EntityDefinition[]) {
  const artwork = new Map<string, ScreenArtwork | string>()
  let pixels = 0
  for (const element of screen.elements) {
    if (!element.visible || (element.kind !== 'composition' && !(element.kind === 'button' && element.visualDefinitionId))) continue
    try {
      const visual = resolveGameUiScreenArtwork(element, sources, definitions)
      if (!visual) continue
      pixels = gameUiScreenCanvasPixels({ ...screen, elements: [element] }, sources, pixels, definitions)
      artwork.set(element.id, visual)
    } catch (error) {
      artwork.set(element.id, error instanceof Error ? error.message : String(error))
    }
  }
  return artwork
}

/** Position one design-space rectangle relative to a positive design extent. */
function relativeBox(box: { x: number; y: number; width: number; height: number }, extent: { width: number; height: number }): CSSProperties {
  return { left: `${box.x / extent.width * 100}%`, top: `${box.y / extent.height * 100}%`,
    width: `${box.width / extent.width * 100}%`, height: `${box.height / extent.height * 100}%` }
}

/** Display authored layers through the shared design-to-device transform, with editor-only selection and guide overlays. */
export function GameUiScreenCanvas({ screen, compositionSources = EMPTY_COMPOSITIONS, definitions = EMPTY_DEFINITIONS,
  selected, preview, guides, onPreview, onGuides, onSelect }: {
  screen: GameUiScreenV1
  compositionSources?: ReadonlyMap<string, ChronoScene>
  definitions?: readonly EntityDefinition[]
  selected?: string
  preview: GameUiScreenPreview
  guides: boolean
  onPreview(preview: GameUiScreenPreview): void
  onGuides(visible: boolean): void
  onSelect(id?: string): void
}) {
  const canvas = useRef<HTMLElement>(null)
  const elapsed = useRef(0)
  const [playing, setPlaying] = useState(false)
  const [timeMs, setTimeMs] = useState(0)
  const [testData, setTestData] = useState(false)
  const [health, setHealth] = useState(DEFAULT_PREVIEW_HEALTH)
  const artwork = useMemo(() => resolvePreviewArtwork(screen, compositionSources, definitions), [screen, compositionSources, definitions])
  const hasBindings = screen.elements.some(element => element.kind === 'text' ? element.textBinding
    : element.kind === 'shape' ? element.fillBinding : element.kind === 'composition' && element.parameterBinding)
  const hasAnimatedSource = Array.from(artwork.values()).some(entry => typeof entry !== 'string')
  const values = useMemo(() => sampleGameUiScreenHealth(testData ? health : undefined), [testData, health])
  useEffect(() => {
    const owner = canvas.current?.ownerDocument.defaultView
    if (!owner || !playing || !hasAnimatedSource) return
    const start = elapsed.current
    let first: number | undefined
    let frame: number
    const advance = (now: number) => {
      first ??= now
      elapsed.current = start + now - first
      setTimeMs(elapsed.current)
      frame = owner.requestAnimationFrame(advance)
    }
    frame = owner.requestAnimationFrame(advance)
    return () => owner.cancelAnimationFrame(frame)
  }, [playing, hasAnimatedSource])

  const device = previewDevices.find(item => item.id === preview) ?? screen.display
  const layout = useMemo(() => resolveGameUiScreenLayout(screen, device), [screen, device])
  const { a: scaleX, d: scaleY, e: x, f: y } = layout.placement
  const design = screen.display
  const artboard = { x, y, width: design.width * scaleX, height: design.height * scaleY }
  const designMode = preview === 'design'
  const ratio = { '--game-ui-device-aspect': device.width / device.height } as CSSProperties
  return <section ref={canvas} className={styles.canvas} aria-label="Screen canvas">
    <header className={styles.canvasToolbar}>
      <label className={`${fields.control} ${styles.previewControl}`}>
        <span>Preview device</span>
        <select value={preview} onChange={event => onPreview(event.currentTarget.value as GameUiScreenPreview)}>
          <option value="design">Design dimensions</option>
          {previewDevices.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      <label className={styles.check}>
        <input type="checkbox" checked={guides} onChange={event => onGuides(event.currentTarget.checked)} /> Safe area guides
      </label>
      {hasAnimatedSource && <button type="button" className="desktop-project-button" aria-pressed={playing}
        onClick={() => setPlaying(active => !active)}>{playing ? 'Pause 2D sources' : 'Play 2D sources'}</button>}
      {hasBindings && <label className={styles.check}>
        <input type="checkbox" checked={testData} onChange={event => setTestData(event.currentTarget.checked)} /> Test data
      </label>}
      {hasBindings && testData && <div className={styles.testHealth}>
        <NumberField label="Preview health" unit="points" value={health} min={0} max={100} integer
          resetValue={DEFAULT_PREVIEW_HEALTH} disabled={false} onChange={setHealth} />
      </div>}
    </header>
    <div className={styles.stage}>
      <div data-game-ui-screen-frame="" className={styles.deviceFrame} style={ratio}>
        <div data-game-ui-screen-design-frame="" className={styles.artboard} data-design={designMode}
          style={relativeBox(artboard, device)} onClick={() => onSelect()}>
          {guides && <div aria-hidden="true" data-game-ui-screen-safe-area="" className={styles.safeArea}
            style={relativeBox(layout.safeArea, design)} />}
          {layout.elements.filter(({ element }) => element.visible).map(({ element, bounds }) => <button type="button"
            key={element.id} data-game-ui-screen-element={element.id} data-selected={designMode && selected === element.id}
            className={styles.canvasLayer} style={{ ...relativeBox(bounds, design),
              backgroundColor: element.kind === 'button' && !element.visualDefinitionId ? element.color : undefined }} tabIndex={-1}
            aria-label={`Select ${element.name} on canvas`} onClick={event => { event.stopPropagation(); onSelect(element.id) }}>
            {element.kind === 'shape' && <GameUiScreenShape element={element} values={values} />}
            {(element.kind === 'composition' || (element.kind === 'button' && element.visualDefinitionId)) &&
              <LinkedArtworkPreview element={element} artwork={artwork.get(element.id)} values={values} timeMs={timeMs} />}
            {(element.kind === 'text' || (element.kind === 'button' && element.text)) &&
              <span className={styles.displayText} data-button-label={element.kind === 'button'}
                data-button-artwork={element.kind === 'button' && !!element.visualDefinitionId} style={{
                color: element.kind === 'button' ? element.textColor : element.color,
                fontSize: `${element.fontSize * scaleY * 100 / artboard.width}cqw`,
                // Keep the line width in authored pixels when Stretch scales each axis differently.
                width: `${scaleY / scaleX * 100}%`, transform: `scaleX(${scaleX / scaleY})` }}>
                {element.kind === 'button' ? element.text : gameUiScreenText(element, values)}
              </span>}
          </button>)}
        </div>
      </div>
      {screen.elements.length === 0 && <div className={styles.emptyScreen}><strong>Empty screen</strong><span>Add a layer from Hierarchy.</span></div>}
    </div>
    <footer className={styles.canvasStatus}>
      <span>{device.width} × {device.height} px</span>
      <span>{designMode ? 'Design coordinates' : 'Device preview'}</span>
    </footer>
  </section>
}

/** Clip the artwork within its already anchored bounds. The selection keeps
 * its authored dimensions even when the sampled fill is empty. */
function GameUiScreenShape({ element, values }: {
  element: Extract<GameUiScreenElement, { kind: 'shape' }>
  values: GameUiScreenValues
}) {
  const fraction = gameUiScreenFill(element, values)
  return <span className={styles.canvasArtwork} data-game-ui-screen-fill={fraction}
    style={fraction < 1 ? { clipPath: `inset(0 ${(1 - fraction) * 100}% 0 0)` } : undefined}>
    <GameShapeView shape={{ kind: element.shape, width: element.width, height: element.height, color: element.color }} />
  </span>
}

/** Sample the same pinned source and crop as Play through the existing
 * 2D composition renderer. Positions stay in source-canvas pixels until the
 * crop is mapped to the button's independently authored hit region. */
function LinkedArtworkPreview({ element, artwork, values, timeMs }: {
  element: Extract<GameUiScreenElement, { kind: 'composition' | 'button' }>
  artwork?: ScreenArtwork | string
  values: GameUiScreenValues
  timeMs: number
}) {
  const visual = typeof artwork === 'string' ? undefined : artwork
  const source = visual?.scene
  const parameterValues = useMemo(() => element.kind === 'composition' &&
    gameUiScreenParameterCandidates(source).some(parameter => parameter.id === element.parameterBinding?.parameterId)
    ? gameUiScreenParameterValues(element, values) : undefined, [source, values, element])
  const sample = useMemo(() => source ? sampleGameUiComposition(source, timeMs, parameterValues) : undefined,
    [source, timeMs, parameterValues])
  if (!source || !sample) return <span className={styles.missingSource}
    title={typeof artwork === 'string' ? artwork : undefined}>2D preview unavailable</span>
  const crop = visual?.crop
  const drawing = <GameCompositionView scene={source} timeMs={timeMs} sample={sample} />
  return crop ? <span className={styles.croppedArtwork} style={relativeBox({
    x: -crop.x, y: -crop.y, width: source.composition.width, height: source.composition.height,
  }, crop)}>{drawing}</span> : drawing
}
