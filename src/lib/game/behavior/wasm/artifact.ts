import { BoundedBinaryReader } from '@/lib/resources/io'
import build from './behaviorWasmBuild.json'
import { createWasmGameBehaviorEngine } from './engine'

export const GAME_BEHAVIOR_WASM_URL = '/game/chorono-behavior.wasm'
export const GAME_BEHAVIOR_WASM_FILE = 'behavior.wasm'
export const GAME_BEHAVIOR_WASM_MAX_BYTES = 64 * 1024
export const GAME_BEHAVIOR_WASM_INTEGRITY = build.integrity

/** Fetch a bounded binary and instantiate its validated, capability-limited
 * engine. Browser integrity checks run before bytes reach WebAssembly. */
export async function loadGameBehaviorEngine(url: string, signal?: AbortSignal) {
  const reader = new BoundedBinaryReader({ maxBytes: GAME_BEHAVIOR_WASM_MAX_BYTES })
  const bytes = await reader.readResponse(await fetch(url, { signal, integrity: GAME_BEHAVIOR_WASM_INTEGRITY }), { signal })
  try { return await createWasmGameBehaviorEngine(bytes.buffer) }
  finally { bytes.release() }
}
