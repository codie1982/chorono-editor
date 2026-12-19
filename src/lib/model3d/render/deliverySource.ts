import type { RenderComposition } from './renderComposition'

/** Isolate one layer without dropping its hidden mask dependencies or moving
 * cuts on the composition clock. This snapshot never alters the saved edit. */
export function deliveryComposition(source:RenderComposition, layerId?:string):RenderComposition {
  if (layerId===undefined) return source
  return {...source,layers:source.layers.map(layer=>({...layer,visible:layer.id===layerId}))}
}

/** Classify still formats independently of sequence packaging and video profiles. */
export function deliveryKind(format:string) {
  if (['mp4','webm','mov'].includes(format)) return 'video'
  if (['sequence','folder'].includes(format)) return 'sequence'
  return 'still'
}
