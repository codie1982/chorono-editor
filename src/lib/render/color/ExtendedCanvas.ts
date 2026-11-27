const extendedContexts = new WeakSet<CanvasRenderingContext2D>()

/**
 * Acquire an sRGB float16 compositor on an owned, uninitialized canvas.
 * Browsers that ignore the float16 request are rejected. Float16 sRGB keeps
 * extended channel values for subsequent image copies and composition.
 */
export function createExtendedCanvasContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const settings = { colorSpace: 'srgb', colorType: 'float16' } as const
  const context = canvas.getContext('2d', settings) as CanvasRenderingContext2D | null
  const actual = context?.getContextAttributes() as (CanvasRenderingContext2DSettings & { colorType?: string }) | undefined
  if (!context || actual?.colorType !== 'float16') throw new Error('A float16 Canvas2D compositor is unavailable.')
  extendedContexts.add(context)
  return context
}

/** Whether this context belongs to the extended-range compositor or its scratch pool. */
export function isExtendedCanvasContext(context: CanvasRenderingContext2D): boolean {
  return extendedContexts.has(context)
}
