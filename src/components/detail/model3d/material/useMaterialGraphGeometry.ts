'use client'

import { useLayoutEffect, useState, type RefObject } from 'react'
import type { MaterialGraphPoint } from '@/lib/model3d/material/materialGraph'
import type { MaterialGraphCamera, MaterialGraphRect } from './useMaterialGraphNavigation'

interface MeasuredPort extends MaterialGraphPoint { node: string }
interface MaterialGraphGeometry {
  cards: ReadonlyMap<string, MaterialGraphRect>
  ports: ReadonlyMap<string, MeasuredPort>
}

/** Measure the default grid and each socket's card-local center. Card drags
 * and camera transforms reuse these graph-pixel measurements without layout reads. */
export function useMaterialGraphGeometry(canvas: RefObject<HTMLDivElement | null>, camera: Readonly<{ current: MaterialGraphCamera }>, cardKey: string) {
  const [geometry, setGeometry] = useState<MaterialGraphGeometry>(() => ({ cards: new Map(), ports: new Map() }))
  useLayoutEffect(() => {
    const host = canvas.current
    if (!host) return
    const elements = Array.from(host.querySelectorAll<HTMLElement>('article[data-node]'))
    /** Record actual card sizes and CSS grid slots after a resize or card change. */
    const measure = () => {
      if (!host.offsetWidth) return
      const scale = camera.current.zoom
      const cards = new Map<string, MaterialGraphRect>(), ports = new Map<string, MeasuredPort>()
      for (const card of elements) {
        const node = card.dataset.node!, bounds = card.getBoundingClientRect()
        cards.set(node, { x: card.offsetLeft, y: card.offsetTop, width: card.offsetWidth, height: card.offsetHeight })
        for (const dot of Array.from(card.querySelectorAll<HTMLElement>('[data-socket]'))) {
          const rect = dot.getBoundingClientRect()
          ports.set(dot.dataset.socket!, { node, x: (rect.left + rect.width / 2 - bounds.left) / scale,
            y: (rect.top + rect.height / 2 - bounds.top) / scale })
        }
      }
      setGeometry({ cards, ports })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    elements.forEach(card => observer.observe(card))
    return () => observer.disconnect()
  }, [canvas, camera, cardKey])
  return geometry
}
