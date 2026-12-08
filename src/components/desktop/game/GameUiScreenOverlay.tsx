'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { GameUiScreenPainter } from '@/lib/game/render/GameUiScreenPainter'
import type { GameDisplaySize } from '@/lib/game/render/gameDisplayTransform'
import type { GameFrame } from '@/lib/game/runtime'
import { gameUiScreenText, sampleGameUiScreenValues, type GameUiScreenActionAvailability, type GameUiScreenV1 } from '@/lib/game/ui-screen'
import type { EntityDefinition } from '@/lib/game/types'
import type { ChronoScene } from '@/lib/types'

const emptyScenes: ReadonlyMap<string, ChronoScene> = new Map()

/** Draw the same pinned HUD as the standalone player, over the preview's device
 * frame. This surface never consumes gameplay pointer or keyboard events. */
export function GameUiScreenOverlay({ screen, sources = emptyScenes, definitions, device, size, frame, availability,
  independentClock = false, hidden = false, previousSignals }: {
  screen: GameUiScreenV1
  sources?: ReadonlyMap<string, ChronoScene>
  definitions?: readonly EntityDefinition[]
  device: GameDisplaySize
  size: GameDisplaySize
  frame?: GameFrame
  availability?: GameUiScreenActionAvailability
  independentClock?: boolean
  hidden?: boolean
  previousSignals?: GameFrame['hudSignals']
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const painter = useRef<GameUiScreenPainter>()
  const repaint = useRef<(timeMs?: number) => void>()
  const menuTime = useRef(0)
  const [issue, setIssue] = useState<string>()
  useLayoutEffect(() => {
    const surface = canvas.current!
    try {
      const owned = new GameUiScreenPainter(screen, sources, surface.ownerDocument,
        () => repaint.current?.(independentClock ? menuTime.current : undefined), definitions, previousSignals)
      painter.current = owned
      setIssue(undefined)
      return () => { repaint.current = undefined; painter.current = undefined; owned.dispose() }
    } catch (error) {
      setIssue(error instanceof Error ? error.message : String(error))
    }
  }, [screen, sources, definitions, independentClock, previousSignals])
  useLayoutEffect(() => {
    const surface = canvas.current!
    const ctx = surface.getContext('2d')
    if (!ctx || !painter.current) return
    const ratio = Math.min(surface.ownerDocument.defaultView?.devicePixelRatio || 1, 1600 / size.width, 900 / size.height)
    const width = Math.max(1, Math.round(size.width * ratio)), height = Math.max(1, Math.round(size.height * ratio))
    if (surface.width !== width) surface.width = width
    if (surface.height !== height) surface.height = height
    repaint.current = timeMs => {
      ctx.clearRect(0, 0, width, height)
      try { painter.current?.draw(ctx, device, { width, height }, frame, timeMs, availability) }
      catch (error) { setIssue(error instanceof Error ? error.message : String(error)) }
    }
    repaint.current(independentClock ? menuTime.current : undefined)
  }, [screen, sources, definitions, device, size, frame, availability, independentClock])
  useLayoutEffect(() => {
    if (!independentClock) return
    const owner = canvas.current?.ownerDocument
    const view = owner?.defaultView
    if (!owner || !view) return
    menuTime.current = 0
    let previous: number | undefined, request = 0
    const resetPrevious = () => { previous = undefined }
    const advance = (now: number) => {
      if (!owner.hidden && previous !== undefined) menuTime.current += Math.max(0, now - previous)
      previous = owner.hidden ? undefined : now
      repaint.current?.(menuTime.current)
      request = view.requestAnimationFrame(advance)
    }
    owner.addEventListener('visibilitychange', resetPrevious)
    request = view.requestAnimationFrame(advance)
    return () => {
      owner.removeEventListener('visibilitychange', resetPrevious)
      view.cancelAnimationFrame(request)
      menuTime.current = 0
    }
  }, [screen, independentClock])
  const values = sampleGameUiScreenValues(frame)
  return <>
    <canvas ref={canvas} aria-hidden="true" data-game-ui-screen={screen.id} data-game-ui-health={values.health} style={{ visibility: hidden ? 'hidden' : undefined }}
      className="pointer-events-none absolute inset-0 size-full" />
    <div className="sr-only" aria-label={screen.name} hidden={hidden}>
      {!issue && screen.elements.map(element => element.visible && element.kind === 'text'
        ? <span key={element.id} data-game-ui-screen-text={element.id}>{gameUiScreenText(element, values)}</span> : null)}
    </div>
    {issue && !hidden && <span role="status" className="pointer-events-none absolute left-2 top-2">{issue}</span>}
  </>
}
