'use client'
import { createContext, useContext, useState, type ReactNode } from 'react'
import type { ChronoScene, GradientFill } from '@/lib/types'

interface Preview { source: GradientFill; value: GradientFill }
const PreviewContext = createContext<Preview | null>(null)
const SetPreviewContext = createContext<(source: GradientFill, value: GradientFill | null) => void>(() => {})

/** One transient paint draft for this editor workspace. A source identity
 * change (Undo, selection or document replacement) cannot retarget the draft. */
export function GradientPreviewProvider({ children }: { children: ReactNode }) {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [update] = useState(() => (source: GradientFill, value: GradientFill | null) =>
    setPreview(previous => value ? { source, value } : previous?.source === source ? null : previous))
  return <SetPreviewContext.Provider value={update}>
    <PreviewContext.Provider value={preview}>{children}</PreviewContext.Provider>
  </SetPreviewContext.Provider>
}

export const useGradientPreview = () => useContext(PreviewContext)
export const useSetGradientPreview = () => useContext(SetPreviewContext)

/** Borrow scene-level paints for viewport rendering only. All geometry,
 * authored paint, document revision, commands and history retain the source. */
export function previewSceneGradient(scene: ChronoScene, preview: Preview, layerId: string | null): ChronoScene {
  const { source, value } = preview
  const background = scene.composition.backgroundFill
  const composition = background?.gradient === source
    ? { ...scene.composition, backgroundFill: { ...background, gradient: value } } : scene.composition
  const layers = scene.layers.map(layer => {
    if (layer.id !== layerId) return layer
    const { fill, stroke } = layer.style ?? {}
    if (fill?.gradient === source) return { ...layer, style: { ...layer.style, fill: { ...fill, gradient: value } } }
    if (stroke?.gradient === source) return { ...layer, style: { ...layer.style, stroke: { ...stroke, gradient: value } } }
    if (layer.text?.gradient === source) return { ...layer, text: { ...layer.text, gradient: value } }
    return layer
  })
  return { ...scene, composition, layers }
}
