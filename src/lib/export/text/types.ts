import type {HTMLExportOptions} from '../html/htmlExport'
import type {SVGExportOptions} from '../vector/SVGExporter'
import type {RuntimeExportOptions} from '../runtimeExport'
import type { HistoryState } from '../../editor/history'
import type { LottieExportOptions } from '../../format/lottie/LottieExporter'

/** Existing serialization workflows retain their distinct schemas; canonical
 * export schema/parity is a later phase. Source-only editor-json/html retain their former source-URL policy. An
 * editor-json session option explicitly prepares a portable history envelope. */
export type SceneTextKind='editor-json'|'runtime-json'|'legacy-runtime-json'|'web-player-json'|'html'|'svg'|'lottie-json'
export interface SceneTextOptions {
  html?:HTMLExportOptions
  svg?:SVGExportOptions
  runtime?:RuntimeExportOptions
  lottie?:LottieExportOptions
  session?: {
    reuseMedia?:import('../../model3d/render/boxSequence/folder').ReuseMedia
    storeModel?:import('../../model3d/resources/folderModels').StoreModel
    storeFrame?:import('../../model3d/render/boxSequence/folder').StoreFrame
    sessionId:string
    history:HistoryState
    start?:import('../../../../packages/desktop/project/document.cjs').DocumentRef
  }
}
export interface TextOutputResult{
  readonly text:string
  readonly filename:string
  readonly mimeType:string
  readonly byteLength:number
  readonly lines:number
  readonly warnings:readonly string[]
}
export interface TextDownloadResult{readonly blob:Blob;readonly filename:string;readonly warnings:readonly string[]}
