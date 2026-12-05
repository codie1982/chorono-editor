'use client'

import { useLayoutEffect, useRef } from 'react'
import { GameUiScreenControls } from '@/lib/game/render/GameUiScreenControls'
import type { GameDisplaySize } from '@/lib/game/render/gameDisplayTransform'
import type { GameUiScreenAction, GameUiScreenV1 } from '@/lib/game/ui-screen'
import styles from './gameUiScreen.module.css'

/** Give the editor preview the same native control surface as the Player.
 * It persists across HUD/Pause swaps to retain the originating focus target. */
export function GameUiScreenActions({ screen, device, size, gamepadAllowed, onAction, focusFallback }: {
  screen?: GameUiScreenV1
  device: GameDisplaySize
  size: GameDisplaySize
  gamepadAllowed: boolean
  onAction(action: GameUiScreenAction): void
  focusFallback(): HTMLElement | null
}) {
  const host = useRef<HTMLDivElement>(null)
  const controls = useRef<GameUiScreenControls>()
  const latest = useRef({ onAction, focusFallback })
  latest.current = { onAction, focusFallback }
  useLayoutEffect(() => {
    const owned = new GameUiScreenControls(host.current!, () => latest.current.focusFallback(), action => latest.current.onAction(action))
    controls.current = owned
    return () => { owned.dispose(); controls.current = undefined }
  }, [])
  const { width, height } = device
  const { width: cssWidth, height: cssHeight } = size
  useLayoutEffect(() => {
    controls.current?.update(screen, { width, height }, { width: cssWidth, height: cssHeight }, gamepadAllowed)
  }, [screen, width, height, cssWidth, cssHeight, gamepadAllowed])
  return <div className={styles.screenControls} ref={host} />
}
