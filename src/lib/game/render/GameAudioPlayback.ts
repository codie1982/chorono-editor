import type { Asset } from '../../types'
import { getAudioAssetService } from '../../audio/AudioAssetService'

/** Own the one-shot voices for one Game world. The shared PCM service owns
 * decoding/cache, while this class owns source nodes and leases through playback. */
export class GameAudioPlayback {
  private readonly lifetime = new AbortController()
  private readonly voices = new Map<AudioBufferSourceNode, () => void>()
  private readonly assets: ReadonlyMap<string, Asset>
  private pending = 0

  constructor(assets: readonly Asset[]) {
    this.assets = new Map(assets.filter(asset => asset.type === 'audio').map(asset => [asset.id, asset]))
  }

  /** Call in the user's start gesture. It is safe to call again after a pause. */
  async unlock(): Promise<void> {
    if (!this.assets.size || this.lifetime.signal.aborted) return
    const context = getAudioAssetService().getContext()
    if (context.state === 'suspended') await context.resume()
  }

  /** Prepare and play an admitted voice once. Stale decode results release
   * their lease and never reach the audio graph of the next world. */
  async play(id: string): Promise<void> {
    if (this.lifetime.signal.aborted) return
    const asset = this.assets.get(id)
    if (!asset) throw new Error(`Missing Game sound ${id}.`)
    if (this.pending + this.voices.size >= 32) throw new Error('Game audio voice limit reached.')
    const service = getAudioAssetService()
    this.pending++
    try {
      const lease = await service.acquire(asset, { signal: this.lifetime.signal })
      if (this.lifetime.signal.aborted) { lease.release(); return }
      let node: AudioBufferSourceNode | undefined
      try {
        const context = service.getContext()
        const source = node = context.createBufferSource()
        source.buffer = lease.buffer
        source.connect(context.destination)
        const release = () => {
          if (!this.voices.delete(source)) return
          source.onended = null
          try { source.disconnect() } finally { lease.release() }
        }
        this.voices.set(source, release)
        source.onended = release
        source.start()
      } catch (error) {
        const release = node && this.voices.get(node)
        if (release) release()
        else lease.release()
        throw error
      }
    } finally { this.pending-- }
  }

  /** Cancel pending leases and stop the voices of only this world. */
  dispose(): void {
    this.lifetime.abort()
    this.voices.forEach((release, node) => {
      try { node.stop() } catch { /* The node may already have ended. */ }
      release()
    })
  }
}
