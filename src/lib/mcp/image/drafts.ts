import { imageFrameTicks } from '../../asset/imageDocument/timing'
import type { ChronoScene } from '../../types'
import type { EditorCommand } from '../../editor/commands-keyframe'
import { ImageDocumentStore } from '../../asset/imageDocument/ImageDocumentStore'
import { imageId, newImageDocument } from '../../asset/imageDocument/operations'
import { acquireImageDocumentRaster } from '../../asset/imageDocument/output'
import { imageDocumentFromAsset, makeApplyImageDocumentCmd } from '../../asset/imageDocument/sceneAdapter'
import { assetSourcePool } from '../../asset/sources'
import type { JsonObject } from '../protocol'
import { imageMethods } from './tools'
import { proposedEdit } from './edits'

interface Draft {
  id: string
  revision: number
  source: number
  assetId?: string
  store: ImageDocumentStore
  close(): void
  touch(): void
  edits: WeakMap<object,JsonObject>
}
const documents = new WeakMap<AbortSignal,Map<string,Draft>>()

/** The editor document and the broker's authenticated client jointly own
 * a private history. Releasing a draft drops all source leases, including
 * undo snapshots. Abandoned connections expire after 15 minutes of inactivity. */
function open(drafts: Map<string,Draft>, scene: ChronoScene, revision: number, lifetime: AbortSignal, args: JsonObject) {
  const {assetId,owner,width,height,name} = args
  if (drafts.has(owner)) throw new Error('Apply or discard the current image draft first.')
  if (drafts.size>=4) throw new Error('Image draft limit reached.')
  const asset = scene.assets.find(a=>a.id===assetId)
  if (assetId && !asset) throw new Error('Unknown source asset.')
  if (asset && (width || height || name)) throw new Error('New document options cannot override a source image.')
  const source = asset ? imageDocumentFromAsset(asset,scene.assets) : {document:newImageDocument(width,height,name),assets:[]}
  const store = new ImageDocumentStore(source.document,source.assets)
  let timer: ReturnType<typeof setTimeout>
  const close = () => {
    clearTimeout(timer)
    lifetime.removeEventListener('abort',close)
    drafts.delete(owner)
    store.stop()
  }
  const touch = () => {
    clearTimeout(timer)
    timer = setTimeout(close,15*60_000)
    timer.unref?.()
  }
  store.start()
  lifetime.addEventListener('abort',close,{once:true})
  const draft: Draft = {id:imageId(),revision:0,assetId,source:revision,store,close,touch,edits:new WeakMap()}
  drafts.set(owner,draft)
  return draft
}

/** Validate the caller's draft generation again after every asynchronous
 * raster operation. No scene publication happens before Apply succeeds. */
export async function imageOperation(scene: ChronoScene, revision: number, lifetime: AbortSignal, args: JsonObject,
  ensureWritable: ()=>void, commit: (command: EditorCommand)=>JsonObject, encode: (data:Uint8Array)=>string, signal?: AbortSignal) {
  const {operationName:op,owner,edit} = args
  lifetime.throwIfAborted()
  signal?.throwIfAborted()
  if (op!==imageMethods.read) ensureWritable()
  const drafts = documents.get(lifetime) ?? new Map<string,Draft>()
  documents.set(lifetime,drafts)
  const draft = op===imageMethods.open ? open(drafts,scene,revision,lifetime,args) : drafts.get(owner)
  if (!draft || (op!==imageMethods.open && draft.id!==args.draftId)) throw new Error('Unknown or expired image draft.')
  const check = () => {
    signal?.throwIfAborted()
    if (op!==imageMethods.read) ensureWritable()
    if (drafts.get(owner)!==draft || (args.draftRevision!==undefined && args.draftRevision!==draft.revision))
      throw new Error('Image draft revision conflict.')
  }
  check()
  draft.touch()
  if (op===imageMethods.discard) { draft.close(); return {revision,discarded:true} }
  const {store} = draft
  const snapshot = store.getSnapshot()
  let {document} = snapshot
  if (op===imageMethods.apply) {
    if (draft.source!==revision) throw new Error('Scene changed. Discard and reopen the image source.')
    if (args.mode==='save' && !draft.assetId) throw new Error('Use saveAs for a new document.')
    document = {...document,name:args.name??document.name,id:args.mode==='saveAs'?imageId():document.id}
    const output = await acquireImageDocumentRaster(document,snapshot.assets,{sheet:document.frames.length>1,signal})
    try {
      check()
      const preview = assetSourcePool.create(output.value.blob)
      try {
        const {command,assetId,layerId} = makeApplyImageDocumentCmd(scene,document,snapshot.assets,preview.url,
          output.value.blob.size,{replaceId:args.mode==='save'?draft.assetId:undefined,addLayer:args.addLayer,targetLayerId:args.targetLayerId})
        const committed = commit(command)
        draft.close()
        return {...committed,assetId,layerId}
      } finally { preview.release() }
    } finally { output.release() }
  }
  if (op===imageMethods.edit) {
    if (edit.kind==='undo' || edit.kind==='redo') {
      if (args.previewOnly) throw new Error('History navigation cannot be previewed.')
      if (edit.kind==='undo'?!store.canUndo:!store.canRedo) throw new Error('No history in that direction.')
      if (edit.kind==='undo') store.undo()
      else store.redo()
      document = store.getSnapshot().document
    } else {
      document = await proposedEdit(snapshot,edit,signal)
      check()
      if (!args.previewOnly) {
        store.commit(document)
        draft.edits.set(document,edit)
      }
    }
    if (!args.previewOnly) draft.revision++
  }
  const frame = args.frameId ?? (edit?.kind==='removeFrame'?document.frames[0]:edit?.kind==='addFrame'?document.frames.at(-1)!:edit?.frameId??document.frames[0])
  if (!document.frames.includes(frame)) throw new Error('Unknown image frame.')
  let pngBase64: string | undefined
  if (args.preview || args.previewOnly) {
    const raster = await acquireImageDocumentRaster(document,snapshot.assets,{frame,signal})
    try {
      const bytes = new Uint8Array(await raster.value.blob.arrayBuffer())
      check()
      pngBase64 = encode(bytes)
    } finally { raster.release() }
  }
  return {revision,draftId:draft.id,draftRevision:draft.revision,sourceRevision:draft.source,assetId:draft.assetId,
    name:document.name,width:document.width,height:document.height,frames:document.frames,frame,pngBase64,fps:document.fps,
    frameInfo:document.frames.map(id=>({id,ticks:imageFrameTicks(document,id),durationMs:1000*imageFrameTicks(document,id)/document.fps})),
    canUndo:store.canUndo,canRedo:store.canRedo,previewOnly:args.previewOnly,lastEdit:args.previewOnly?edit:draft.edits.get(document),
    selectionSpace:'document pixels',overflow:'clip',layers:document.layers.map(({id,parentId,name,kind,opacity,blend,visible,locked,mask,effects,cels})=>({
      cels:Object.entries(cels).map(([frameId,cel])=>({id:JSON.stringify([id,frameId]),frameId,operationCount:cel.operations.length})),
      id,parentId,name,kind,opacity,blend,visible,locked,effects,mask:mask && {scope:mask.scope??'frame',enabled:mask.enabled,linked:mask.linked,inverted:mask.inverted},
    }))}
}
