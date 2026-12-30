import type { TransportCapabilities } from '@/lib/model3d/renderSettings/transport'
import type { DesktopMovieFile } from '@/lib/export/render/DesktopMovieFile'
import type { DesktopFrameStream } from '@/lib/export/render/DesktopFrameStream'
import type { ModelEnvironment } from '@/lib/model3d/renderSettings/modelEnvironment'
import type { ModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import type { ModelRenderShotOutput } from '@/lib/model3d/render/modelRenderSequence'
import type { ModelRenderTarget } from '@/lib/model3d/render/modelRenderTarget'
import type { RenderComposition } from '@/lib/model3d/render/renderComposition'

export type DesktopRenderer = 'cpu-embree' | 'gpu-webgl2' | 'gpu-webgpu-clustered' | 'gpu-webgpu-chorono'
export type RenderDeliveryFormat = 'png' | 'jpeg' | 'webp' | 'raw' | 'sequence' | 'folder' | 'mov' | 'mp4' | 'webm'
export type CompositeDeliveryFormat = Extract<RenderDeliveryFormat, 'png' | 'sequence' | 'folder' | 'mov' | 'mp4' | 'webm'>
export type RenderScope = [projectKey: string | undefined, sceneId: string]

export interface DesktopRenderRequest {
  settings: ModelRenderSettings
  renderer: DesktopRenderer
  fps: number
  startMs: number
  frameCount: number
  revision: number
  environment: ModelEnvironment | null
  passes?: readonly import('@/lib/model3d/render/renderPasses').RenderPass[]
  focus?: import('@/lib/model3d/render/renderComposition').RenderFocus
  ao?: { radius: number; samples: number }
  transparentToon?: boolean
  target?: ModelRenderTarget
  cameraId?: string
  cameraName?: string
  /** Portable change detector for the originating 2D box's model. */
  modelSourceHash?: string
  name?: string
  autoSave?: boolean
  range?: 'frame' | 'animation' | 'camera-sequence'
  shots?: readonly ModelRenderShotOutput[]
}

/** Persisted render summary. Pixel bytes and captured source remain on disk. */
export interface DesktopRenderJob extends Omit<DesktopRenderRequest, 'renderer'> {
  settings: ModelRenderSettings & { renderer: DesktopRenderer }
  id: string
  passVersion?: number
  createdAt: string
  state: 'preparing' | 'queued' | 'rendering' | 'completed' | 'cancelled' | 'failed' | 'interrupted'
  completed: number
  raw: boolean
  imageBytes: number
  removalBlocked?: string
  savedToProject?: boolean
  projectOutput?: boolean
  warnings: string[]
  error?: string
}

export interface DesktopRenderLiveFrame {
  key: string
  index: number
  width: number
  height: number
  completedTiles: number
  totalTiles: number
  regions: { x: number; y: number; width: number; height: number }[]
  png: Uint8Array
}

export interface VideoOptions {
  codec?: 'h264'|'hevc'|'vp9'
  quality?: 'compact'|'balanced'|'high'
  bitrateKbps?: number
}
export interface VideoCapability {format:string;codec:string;audio:boolean}
interface DesktopRenderApi extends Partial<DesktopFrameStream>, Partial<Omit<DesktopMovieFile,'putComposite'|'cancelExport'>> {
  videoProfiles():Promise<VideoCapability[]>
  importScene(): Promise<{ name: string; bytes: Uint8Array; warnings: string[] } | null>
  formats(): Promise<string[]>
  exportScene(...args: [...RenderScope, Uint8Array, string, string]): Promise<{ name: string; warnings: string[] } | null>
  pickHdr(...scope: RenderScope): Promise<{ hash: string; name: string } | null>
  capacity?(...args: RenderScope): Promise<{ maxOutputBytes: number; maxSourceBytes: number; pressure: string; transport?: TransportCapabilities | null }>
  begin(...args: [...RenderScope, DesktopRenderRequest & { restoreJobId?: string }]): Promise<string>
  put(...args: [...RenderScope, string, number, Uint8Array]): Promise<void>
  submit(...args: [...RenderScope, string]): Promise<void>
  list(...scope: RenderScope): Promise<DesktopRenderJob[]>
  cancel(...args: [...RenderScope, string]): Promise<void>
  retry(...args: [...RenderScope, string]): Promise<void>
  save(...args: [...RenderScope, string]): Promise<void>
  remove(...args: [...RenderScope, string]): Promise<void>
  removeMany(...args: [...RenderScope, string[]]): Promise<{ removed: string[]; blocked: { id: string; reason: string }[] }>
  temporarySize(...scope: RenderScope): Promise<number>
  live(...args: [...RenderScope, jobId: string, after?: string]): Promise<DesktopRenderLiveFrame | null>
  frame(...args: [...RenderScope, jobId: string, index: number, variant?: 'thumbnail' | import('@/lib/model3d/render/renderComposition').FrameVariant | import('@/lib/model3d/render/renderPasses').DataPass | 'maskCoverage' | { thumbnail: import('@/lib/model3d/render/renderPasses').DataPass }]): Promise<Uint8Array>
  sample(...args: [...RenderScope, jobId: string, index: number, pass: import('@/lib/model3d/render/renderPasses').DataPass,
    x: number, y: number]): Promise<{value: number | number[]; identity?: string[]; unit: string}>
  channelArchive(...args: [...RenderScope, string, { passes:string[]; from:number; count:number }]): Promise<Uint8Array>
  exportOutput(...args: [...RenderScope, string, RenderDeliveryFormat | 'layers', number, ({from:number; count:number; name:string; passes?: string[]} & VideoOptions)?]): Promise<{ name: string } | null>
  getComposition(...scope: RenderScope): Promise<RenderComposition | null>
  setComposition(...args: [...RenderScope, RenderComposition, (RenderComposition | null)?]): Promise<void>
  beginComposite(request: VideoOptions & { width: number; height: number; fps: number; frameCount: number; format: CompositeDeliveryFormat; name: string }): Promise<string | null>
  putComposite(token: string, index: number, png: Uint8Array): Promise<void>
  finishComposite(token: string): Promise<{ name: string }>
  cancelExport(token?: string): Promise<void>
}

/** Native operations are available only inside the installed Electron editor. */
export function desktopRender(): DesktopRenderApi | undefined {
  return typeof window === 'undefined' ? undefined : (window as Window & { choronoRender?: DesktopRenderApi }).choronoRender
}


/** Expose the file route only when every v2 operation is available. */
export function desktopMovieFile(): DesktopMovieFile | undefined {
  const host=desktopRender()
  if(host?.beginMovieFile&&host.finishMovieFile&&host.movieRecovery&&host.putMovieAudio)
    return host as DesktopMovieFile
}

/** Older preloads can still use the bounded ZIP transport. Only advertise a
 * stream when the native host has the complete, cancellable operation. */
export function desktopFrameStream(): DesktopFrameStream | undefined {
  const host = desktopRender()
  const { beginFrameStream, finishFrameStream, putComposite, cancelExport } = host ?? {}
  if (beginFrameStream && finishFrameStream && putComposite && cancelExport) {
    return { beginFrameStream, finishFrameStream, putComposite, cancelExport }
  }
}
