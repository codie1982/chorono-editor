// ── Chrono Player — runtime barrel ──────────────────────────────────────────────
// Framework-free runtime player. Web-SDK core; same protocol on every platform.

export { ChronoPlayer } from './ChronoPlayer'
export type { ChronoPlayerOptions, FrameResult } from './ChronoPlayer'
export { RenderAdapter, CanvasRenderAdapter } from './RenderAdapter'
export type { CanvasRenderAdapterOptions, RenderFrame } from './RenderAdapter'
export { EventBridge } from './EventBridge'
export { reconcileStateMachines } from './RuntimeSceneLoader'
export { fetchPlaybackScene } from './WebSceneSource'
export { assertPlaybackCompatibility, playbackRuntimeVersion } from './PlaybackCompatibility'
