import type { MutableRefObject } from 'react'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'

/** Only the independent Image workspace can save on navigation. Linked
 * texture and mask editors retain their own Apply/Cancel transaction. */
export interface ImageProjectSave {
  /** Read the live image status before releasing its enclosing project. */
  closeState: MutableRefObject<null | (() => 'busy' | 'dirty' | 'clean')>
  leave: MutableRefObject<null | (() => Promise<boolean>)>
  persist(command: EditorCommand, assetId: string, name: string, isCurrent: () => boolean): Promise<boolean>
}
