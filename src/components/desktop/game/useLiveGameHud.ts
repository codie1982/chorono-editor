'use client'

import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { EntityDefinition } from '@/lib/game/types'
import type { GameFrame } from '@/lib/game/runtime'
import type { GameLevelHud } from '@/lib/game/ui-screen/hudComposition'
import { gameHudVisualIds, stageGameHudSources } from '@/lib/game/ui-screen/liveHudSources'
import { gameLevelHudCanvasPixels } from '@/lib/game/render/GameUiScreenPainter'
import { assertGameWorldVisualBudget } from '@/lib/game/render/gameVisualBudget'

export type GamePreviewHudResolver = (levelId: string, sources: ReadonlyMap<string, ChronoScene>) => GameLevelHud
const emptySources: ReadonlyMap<string, ChronoScene> = new Map()

interface AcceptedHud {
  readonly world: object
  readonly hud: GameLevelHud
  readonly sources: ReadonlyMap<string, ChronoScene>
  readonly previousSignals?: GameFrame['hudSignals']
}

/** Resolve against the admitted Level, then validate a Motion-only revision at
 * a presentation boundary. The world, Game configuration and non-HUD visuals
 * stay pinned. A rejected candidate retains the last working HUD and controls. */
export function useLiveGameHud({ levelId, frame, resolve, fallback, pinned = emptySources, motionSourceIds, live,
  definitions, reservedPixels = 0 }: {
  levelId: string
  frame?: GameFrame
  resolve?: GamePreviewHudResolver
  fallback: GameLevelHud
  pinned?: ReadonlyMap<string, ChronoScene>
  motionSourceIds?: ReadonlySet<string>
  live?: ReadonlyMap<string, ChronoScene>
  definitions?: readonly EntityDefinition[]
  reservedPixels?: number
}) {
  const [accepted, setAccepted] = useState<AcceptedHud>()
  const [notice, setNotice] = useState<{ world: object; message: string; error?: boolean }>()
  const latest = useRef(frame)
  latest.current = frame
  const world = frame?.hudWorld
  const { base, motionIds } = useMemo(() => {
    if (!resolve || !world) return { base: undefined, motionIds: [] }
    const base = resolve(levelId, pinned)
    return { base, motionIds: gameHudVisualIds(base, definitions).filter(id => motionSourceIds?.has(id)) }
  }, [resolve, world, levelId, pinned, definitions, motionSourceIds])
  const previous = accepted?.world === world && accepted ? accepted : undefined
  useLayoutEffect(() => {
    if (!resolve || !world || !base || !latest.current || !live || !motionIds.length) return
    try {
      const candidate = stageGameHudSources(pinned, motionIds, live)
      if (motionIds.every(id => candidate.get(id) === (previous?.sources ?? pinned).get(id))) {
        setNotice(current => current?.world === world && current.error ? undefined : current)
        return
      }
      const hud = candidate === pinned ? base : resolve(levelId, candidate)
      const pixels = gameLevelHudCanvasPixels(hud, candidate, reservedPixels, definitions)
      assertGameWorldVisualBudget(latest.current, pinned, pixels)
      setAccepted({ world, hud, sources: candidate, previousSignals: latest.current.hudSignals })
      setNotice({ world, message: 'HUD source refreshed.' })
    } catch (error) {
      setNotice({ world, message: error instanceof Error ? error.message : String(error), error: true })
    }
  }, [resolve, world, base, live, motionIds, pinned, previous, levelId, reservedPixels, definitions])
  return { hud: previous?.hud ?? base ?? fallback, sources: previous?.sources ?? pinned, motionIds,
    previousSignals: previous?.previousSignals, notice: notice?.world === world ? notice : undefined }
}
