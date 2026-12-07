import type { Asset } from '../../types'
import { AssetSourceOwner } from '../sources'
import { measureJson } from '../../format/json'
import { assertImageDocumentAssets } from './validation'
import { editImageDocument,type ImageEdit } from './operations'
import type { LayeredImageDocument } from './types'
export interface ImageDocumentSnapshot { readonly document:LayeredImageDocument; readonly assets:Asset[] }
/** Scoped draft/history owner. Immutable recipe snapshots, at most 32 undo
 * steps and 16 MiB measured source history (no decoded pixel copies). Source
 * URL leases cover current/past/future; stop/start tolerates StrictMode replay.
 * Source scene is touched only by the separate Apply command. */
export class ImageDocumentStore {
  private current:ImageDocumentSnapshot
  private past:ImageDocumentSnapshot[]=[]
  private future:ImageDocumentSnapshot[]=[]
  private readonly listeners=new Set<()=>void>()
  private readonly sources=new AssetSourceOwner()
  private base:ImageDocumentSnapshot
  constructor(document:LayeredImageDocument,assets:Asset[]=[]){assertSnapshot(document,assets);this.current=this.base={document,assets};this.sync()}
  readonly getSnapshot=()=>this.current
  readonly subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener)}}
  get canUndo():boolean{return !!this.past.length}
  get canRedo():boolean{return !!this.future.length}
  get dirty():boolean{return this.current.document!==this.base.document||this.current.assets!==this.base.assets}
  /** Activate URL ownership at mount; construction itself starts no resources. */
  start():void{this.sources.start()}
  /** Release all runtime pins; immutable snapshots may be reactivated by start. */
  stop():void{this.sources.stop()}
  /** Replace the workspace's document after validation. History and the saved
   * baseline belong to the new document, not the previous file. */
  replace(document:LayeredImageDocument,assets:Asset[]=[]):void{
    assertSnapshot(document,assets)
    this.current=this.base={document,assets}
    this.past=[];this.future=[];this.publish()
  }
  /** Mark the exact downloaded snapshot as the baseline; a late completion
   * must not mark a subsequent edit or a different document as saved. */
  markSaved(snapshot:ImageDocumentSnapshot):void{
    if(snapshot!==this.current)return
    this.base=snapshot;this.current={...snapshot}
    this.publish()
  }
  /** Publish one complete source edit; caller must finish/cancel pointer drafts
   * before invoking. Invalid/oversized edits preserve history and source. */
  commit(document:LayeredImageDocument,assets=this.current.assets):void {
    if(document===this.current.document&&assets===this.current.assets)return
    assertSnapshot(document,assets)
    const past=[...this.past,this.current].slice(-32);let bytes=0
    const keep:ImageDocumentSnapshot[]=[]
    for(let i=past.length-1;i>=0;i--){const measured=measureJson(past[i].document,{maxChars:12*1024**2,maxBytes:24*1024**2});if(bytes+measured.chars*2>16*1024**2)break;bytes+=measured.chars*2;keep.unshift(past[i])}
    this.past=keep;this.future=[];this.current={document,assets};this.publish()
  }
  /** Apply pure native image edit with one history entry. */
  edit(edit:ImageEdit):void{this.commit(editImageDocument(this.current.document,edit))}
  /** History restores exact immutable snapshots, including image dependencies. */
  undo():void{const prev=this.past.at(-1);if(!prev)return;this.future=[this.current,...this.future];this.past=this.past.slice(0,-1);this.current=prev;this.publish()}
  /** Restore one undone source version without recomputing any brush samples. */
  redo():void{const next=this.future[0];if(!next)return;this.past=[...this.past,this.current];this.future=this.future.slice(1);this.current=next;this.publish()}
  private sync():void{this.sources.update([this.current,...this.past,...this.future].map(s=>s.assets))}
  private publish():void{this.sync();this.listeners.forEach(l=>l())}
}
/** Apply identical source and recipe admission limits at open and each edit. */
function assertSnapshot(document:LayeredImageDocument,assets:Asset[]):void{
  assertImageDocumentAssets(document,assets)
  if(assets.length>128||assets.reduce((sum,a)=>sum+(a.metadata?.filesize??0),0)>64*1024**2)throw new RangeError('Image sources exceed 128 assets / 64 MiB encoded input.')
  measureJson({document,assets},{maxChars:12*1024**2,maxBytes:24*1024**2})
}
