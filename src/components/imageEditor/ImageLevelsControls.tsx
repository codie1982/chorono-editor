import { useEffect, useRef, useState } from 'react'
import type { ImageCorrectionChannel } from '@/lib/asset/imageDocument/f1/effects'
import { imageLevelsAuto, imageLevelsDropper, imageLevelsHistogram, imageLevelsSample, type ImageLevelsDropper } from '@/lib/asset/imageDocument/f1/levelsAnalysis'
import type { ImageViewportSample } from './ImageCanvas'
import styles from './imageEditor.module.css'

export type ReadImageEffectInput = <T>(effectId: string, signal: AbortSignal,
  consume: (pixels: Uint8ClampedArray) => T) => Promise<T>

interface ImageLevelsControlsProps {
  effectId: string
  channel: ImageCorrectionChannel
  params: Readonly<Record<string, number>>
  width: number
  readInput: ReadImageEffectInput
  requestSample(sample?: ImageViewportSample): void
  onCommit(patch: Record<string, number>): void
}

const dropperKinds = ['black', 'gray', 'white'] as const

/** Read only the selected Levels stage. Histogram retains 256 counts and a
 * one-shot sampler borrows display bytes during its cancellable worker read. */
export function ImageLevelsControls({ effectId, channel, params, width, readInput, requestSample, onCommit }: ImageLevelsControlsProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const sampleRead = useRef<AbortController>()
  const [armed, setArmed] = useState<ImageLevelsDropper>()
  const [bins, setBins] = useState<Float64Array>()
  const [status, setStatus] = useState('Loading histogram…')
  const [error, setError] = useState('')
  const auto = bins && imageLevelsAuto(bins)

  useEffect(() => {
    const abort = new AbortController()
    setBins(undefined)
    setError('')
    setStatus('Loading histogram…')
    readInput(effectId, abort.signal, pixels => imageLevelsHistogram(pixels, channel)).then(result => {
      if (abort.signal.aborted) return
      setBins(result)
      setStatus(result.some(weight => weight > 0) ? '' : 'No visible pixels in this effect input')
    }).catch((cause: unknown) => {
      if (!abort.signal.aborted) setStatus(cause instanceof Error ? cause.message : 'Histogram unavailable')
    })
    return () => abort.abort()
  }, [effectId, channel, readInput])

  useEffect(() => {
    const chart = canvas.current!
    const context = chart.getContext('2d')!
    context.clearRect(0, 0, chart.width, chart.height)
    if (!bins) return
    const highest = bins.reduce((max, weight) => Math.max(max, weight), 0)
    context.fillStyle = ['#b5cced', '#ef737d', '#7fd89b', '#84c1ff'][channel]
    if (highest) bins.forEach((weight, index) => {
      const height = weight / highest * chart.height
      context.fillRect(index, chart.height - height, 1, height)
    })
  }, [bins, channel])

  useEffect(() => {
    setArmed(undefined)
    return () => { requestSample(); sampleRead.current?.abort() }
  }, [effectId, channel, readInput, requestSample])

  function arm(kind: ImageLevelsDropper) {
    sampleRead.current?.abort()
    setError('')
    const cancel = () => { setArmed(undefined); requestSample() }
    if (armed === kind) { cancel(); return }
    setArmed(kind)
    requestSample({ cancel, pick(x, y) {
      cancel()
      const abort = new AbortController()
      sampleRead.current = abort
      readInput(effectId, abort.signal, pixels => imageLevelsSample(pixels, width, x, y, channel)).then(value => {
        if (abort.signal.aborted) return
        if (value === undefined) { setError('Choose a visible pixel from the effect input.'); return }
        const patch = imageLevelsDropper(kind, value, params)
        if (patch) onCommit(patch)
        else setError(kind === 'gray' ? 'Choose a gray point inside the input range and within the gamma limits.'
          : 'Input black must be below input white.')
      }).catch((cause: unknown) => {
        if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not sample the effect input.')
      })
    } })
  }

  return <>
    <div className={styles.histogram}>
      <canvas ref={canvas} width={256} height={43} role="img" aria-label="Levels input histogram, visible alpha weighted" />
      {status && <p role="status" className={styles.note}>{status}</p>}
    </div>
    <div className={styles.row} aria-label="Levels input controls">
      <button type="button" disabled={!auto} onClick={() => { setError(''); if (auto) onCommit(auto) }}>Auto</button>
      {dropperKinds.map(kind => <button type="button" key={kind} aria-pressed={armed === kind}
        aria-label={`Sample Levels ${kind} point`} onClick={() => arm(kind)}>
        {kind[0].toUpperCase() + kind.slice(1)}
      </button>)}
    </div>
    {error && <p role="alert" className={styles.note}>{error}</p>}
  </>
}
