'use client'

import { useRef, useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { AssetElementMap } from '@/lib/renderer'
import { ChoronoView } from '@/lib/player/react/ChoronoView'

/** Runs the current composition in an isolated Player instance. Stop and
 * leaving Game dispose of playback and runtime state without editing source.
 */
export function DesktopGameWorkspace({ scene, assets }: { scene: ChronoScene; assets: AssetElementMap }) {
  const [playing, setPlaying] = useState(false)
  const viewport = useRef<HTMLDivElement | null>(null)
  const transport = useRef<HTMLButtonElement | null>(null)
  return <section aria-labelledby="desktop-game-title" className="absolute inset-0 flex flex-col">
    <header className="desktop-surface flex shrink-0 items-center gap-3 border-b px-4 py-2">
      <h1 id="desktop-game-title" className="text-sm font-semibold">Game Preview</h1>
      <span className="desktop-muted text-xs">Current 2D composition</span>
      <button ref={transport} type="button" className="desktop-primary ml-auto min-h-8 min-w-16 rounded px-3 text-xs font-semibold"
        onClick={() => { setPlaying(!playing); if (!playing) viewport.current?.focus() }}>{playing ? 'Stop' : 'Play'}</button>
    </header>
    <div ref={viewport} role="group" aria-label="Game preview viewport" tabIndex={0}
      className="min-h-0 flex-1 p-3 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--desktop-focus)]"
      onKeyDown={event => {
        if (event.key !== 'Escape' || !playing) return
        event.preventDefault()
        event.stopPropagation()
        setPlaying(false)
        transport.current?.focus()
      }}>
      <ChoronoView scene={scene} assets={assets} autoplay={playing} className="h-full w-full object-contain" />
    </div>
  </section>
}
