'use client'

import { useLayoutEffect, useRef } from 'react'
import { GameUiScreenControls } from '@/lib/game/render/GameUiScreenControls'
import type { GameDisplaySize } from '@/lib/game/render/gameDisplayTransform'
import type { GameUiScreenAction, GameUiScreenActionAvailability, GameUiScreenV1 } from '@/lib/game/ui-screen'
import styles from './gameUiScreen.module.css'

/** Give the editor preview the same native control surface as the Player.
 * It persists across HUD/Pause swaps to retain the originating focus target. */
export function GameUiScreenActions({ screen, device, size, gamepadAllowed, availability, trapTab = true, onAction, focusFallback }: {
  screen?: GameUiScreenV1
  device: GameDisplaySize
  size: GameDisplaySize
  gamepadAllowed: boolean
  availability?: GameUiScreenActionAvailability
  trapTab?: boolean
  onAction(action: GameUiScreenAction, commandId?: string): void
  focusFallback(): HTMLElement | null
}) {
  const host = useRef<HTMLDivElement>(null)
  const controls = useRef<GameUiScreenControls>()
  const latest = useRef({ onAction, focusFallback })
  latest.current = { onAction, focusFallback }
  useLayoutEffect(() => {
    const owned = new GameUiScreenControls(host.current!, () => latest.current.focusFallback(),
      (action, commandId) => latest.current.onAction(action, commandId), trapTab)
    controls.current = owned
    return () => { owned.dispose(); controls.current = undefined }
  }, [trapTab])
  const { width, height } = device
  const { width: cssWidth, height: cssHeight } = size
  useLayoutEffect(() => {
    controls.current?.update(screen, { width, height }, { width: cssWidth, height: cssHeight }, gamepadAllowed, availability)
  }, [screen, width, height, cssWidth, cssHeight, gamepadAllowed, availability, trapTab])
  return <div className={styles.screenControls} ref={host} />
}
