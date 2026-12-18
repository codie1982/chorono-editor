import type { LayeredImageDocument } from './types'

/** Resolve optional integer holds in document FPS ticks. Old documents use one tick. */
export function imageFrameTicks(doc: LayeredImageDocument, frame: string) {
  return doc.frameHolds && Object.hasOwn(doc.frameHolds, frame) ? doc.frameHolds[frame] : 1
}

/** Compile a validated document to the existing fixed-rate sprite grid. Only the
 * output repeats cells. Source frame IDs, cels and mask recipes stay unique. */
export function imagePlaybackFrames(doc: LayeredImageDocument) {
  return doc.frames.flatMap(frame => Array<string>(imageFrameTicks(doc,frame)).fill(frame))
}
