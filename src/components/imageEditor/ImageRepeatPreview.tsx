import { useEffect, useRef } from 'react'
import styles from './imageEditor.module.css'

/** Draw the eight neighboring tiles from the overlay-free frame. The native
 * center canvas owns pointer input, rulers and document pixel coordinates. */
export function ImageRepeatPreview({ frame }: { frame: { canvas: HTMLCanvasElement } | null }) {
  const target = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const output = target.current
    if (!output || !frame) return
    const image = frame.canvas
    const scale = Math.min(1, 256 / Math.max(image.width, image.height))
    const width = Math.max(1, Math.round(scale * image.width))
    const height = Math.max(1, Math.round(scale * image.height))
    output.width = width * 3
    output.height = height * 3
    const context = output.getContext('2d')!
    context.imageSmoothingEnabled = false
    for (let row = 0; row < 3; row++) for (let column = 0; column < 3; column++) {
      if (column !== 1 || row !== 1) context.drawImage(image, column * width, row * height, width, height)
    }
  }, [frame])
  return <canvas ref={target} className={styles.repeatCanvas} role="img" aria-label="Texture repeated in a 3 by 3 grid" />
}
