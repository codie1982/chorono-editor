import type { ModelEnvironment } from '@/lib/model3d/renderSettings/modelEnvironment'
import type { ModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'

export type DesktopRenderer = 'cpu-embree' | 'gpu-webgl2' | 'gpu-webgpu-clustered' | 'gpu-webgpu-chorono'
export type RenderDeliveryFormat = 'png' | 'jpeg' | 'webp' | 'raw' | 'sequence' | 'mp4' | 'webm'
export type RenderScope = [projectKey: string | undefined, sceneId: string]

export interface DesktopRenderRequest {
  settings: ModelRenderSettings
  renderer: DesktopRenderer
  fps: number
  startMs: number
  frameCount: number
  revision: number
  environment: ModelEnvironment | null
}

/** Persisted render summary. Pixel bytes and captured source remain on disk. */
export interface DesktopRenderJob extends Omit<DesktopRenderRequest, 'renderer'> {
  settings: ModelRenderSettings & { renderer: DesktopRenderer }
  id: string
  createdAt: string
  state: 'preparing' | 'queued' | 'rendering' | 'completed' | 'cancelled' | 'failed' | 'interrupted'
  completed: number
  raw: boolean
  warnings: string[]
  error?: string
}

interface DesktopRenderApi {
  importScene(): Promise<{ name: string; bytes: Uint8Array; warnings: string[] } | null>
  formats(): Promise<string[]>
  exportScene(...args: [...RenderScope, Uint8Array, string, string]): Promise<{ name: string; warnings: string[] } | null>
  pickHdr(...scope: RenderScope): Promise<{ hash: string; name: string } | null>
  begin(...args: [...RenderScope, DesktopRenderRequest]): Promise<string>
  put(...args: [...RenderScope, string, number, Uint8Array]): Promise<void>
  submit(...args: [...RenderScope, string]): Promise<void>
  list(...scope: RenderScope): Promise<DesktopRenderJob[]>
  cancel(...args: [...RenderScope, string]): Promise<void>
  retry(...args: [...RenderScope, string]): Promise<void>
  frame(...args: [...RenderScope, jobId: string, index: number, variant?: 'thumbnail']): Promise<Uint8Array>
  exportOutput(...args: [...RenderScope, string, RenderDeliveryFormat, number]): Promise<{ name: string } | null>
  cancelExport(): Promise<void>
}

/** Native operations are available only inside the installed Electron editor. */
export function desktopRender(): DesktopRenderApi | undefined {
  return typeof window === 'undefined' ? undefined : (window as Window & { choronoRender?: DesktopRenderApi }).choronoRender
}
