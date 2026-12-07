'use client'

import { useEffect, useRef, useState } from 'react'
import type { ImagePreviewLease } from '@/lib/asset/metadata'
import { editorMediaProbes } from '@/lib/asset/metadata/editorMediaProbes'

export interface UvAtlasReference {
  readonly tile: number
  readonly name: string
  readonly image: HTMLImageElement
  readonly width: number
  readonly height: number
}

export const UV_CHECKER = { cells: 8, light: '#273850', dark: '#142338' } as const

/** Own the model workspace's temporary atlas display and at most one ready
 * reference. The media probe admits the decode and owns its native image.
 * A successful replacement transfers the pin; failure keeps the last image.
 * New loads, removal and unmount cancel stale completions. Scene history,
 * material bindings and the editable channel are not inputs to this hook. */
export function useModelUvAtlasDisplay() {
  const [checker, setChecker] = useState(false)
  const [checkerOnModel, setCheckerOnModel] = useState(true)
  const [checkerImage, setCheckerImage] = useState<HTMLCanvasElement>()
  const [showReference, setShowReference] = useState(true)
  const [reference, setReference] = useState<UvAtlasReference>()
  const [loading, setLoading] = useState<string>()
  const [error, setError] = useState<string>()
  const job = useRef<AbortController>()
  const lease = useRef<ImagePreviewLease>()

  useEffect(() => {
    if (!checker || !checkerOnModel || checkerImage) return
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = UV_CHECKER.cells * 8
    const context = canvas.getContext('2d')
    if (!context) return
    for (let row = 0; row < UV_CHECKER.cells; row++) for (let column = 0; column < UV_CHECKER.cells; column++) {
      context.fillStyle = (row + column) % 2 ? UV_CHECKER.light : UV_CHECKER.dark
      context.fillRect(column * 8, row * 8, 8, 8)
    }
    setCheckerImage(canvas)
  }, [checker, checkerOnModel, checkerImage])

  useEffect(() => () => {
    job.current?.abort()
    job.current = undefined
    lease.current?.release()
    lease.current = undefined
  }, [])

  /** Decode one user-selected file for the tile active when it was chosen. */
  const load = async (file: File, tile: number) => {
    job.current?.abort()
    const owner = new AbortController()
    job.current = owner
    setError(undefined)
    setLoading(file.name)
    let candidate: ImagePreviewLease | undefined
    try {
      candidate = await editorMediaProbes.preview(file, { signal: owner.signal })
      if (job.current !== owner) return
      const next = { name: file.name, tile, image: candidate.element, width: candidate.width, height: candidate.height }
      lease.current?.release()
      lease.current = candidate
      candidate = undefined
      setReference(next)
      setShowReference(true)
    } catch (failure) {
      if (job.current === owner) setError(failure instanceof Error ? failure.message : 'The reference image could not be opened.')
    } finally {
      candidate?.release()
      if (job.current === owner) {
        job.current = undefined
        setLoading(undefined)
      }
    }
  }

  /** Remove the local reference and cancel any replacement still decoding. */
  const clear = () => {
    job.current?.abort()
    job.current = undefined
    lease.current?.release()
    lease.current = undefined
    setReference(undefined)
    setLoading(undefined)
    setError(undefined)
  }

  return { reference, showReference, setShowReference, checker, setChecker, checkerOnModel, setCheckerOnModel,
    checkerImage: checker && checkerOnModel ? checkerImage : undefined, loading, error, load, clear }
}
