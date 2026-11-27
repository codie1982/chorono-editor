import { parseSceneJson } from '../format/scene/SceneJsonConverter'
import { editorResourceBudget } from '../resources/budget'
import { BoundedBinaryReader, BoundedTextReader } from '../resources/io'
import type { ChronoScene } from '../types'
import { assertPlaybackCompatibility } from './PlaybackCompatibility'

const inputLimit = 64 * 1024 ** 2
const binary = new BoundedBinaryReader({ maxBytes: inputLimit, budget: editorResourceBudget })
const text = new BoundedTextReader({ maxInputBytes: inputLimit, budget: editorResourceBudget })

/**
 * Fetch portable scene JSON using normal browser CORS rules. Relative asset URLs
 * are resolved against the final scene URL, including after a redirect. The
 * caller owns the parsed scene. Input buffers are released on success, failure
 * or abort. Native asset decoding is left to each player's media session.
 */
export async function fetchPlaybackScene(url: string, signal?: AbortSignal): Promise<ChronoScene> {
  const response = await fetch(url, { signal })
  const input = await binary.readResponse(response, { signal })
  try {
    return await text.withBytes(new Uint8Array(input.buffer), value => {
      const scene = parseSceneJson(value, true)
      assertPlaybackCompatibility(scene)
      for (const asset of scene.assets) {
        if (!/^[a-z][a-z0-9+.-]*:/i.test(asset.url)) asset.url = new URL(asset.url, response.url).href
      }
      return scene
    }, { signal, label: 'Chorono playback scene' })
  } finally { input.release() }
}
