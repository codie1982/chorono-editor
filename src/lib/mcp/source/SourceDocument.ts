/** A temporary editor with its own unapplied state. None of these drafts is
 * the source returned by get_scene or participates in the scene's Undo stack. */
export interface SourceDraft {
  readonly kind: 'image' | 'model3d' | 'detail' | 'preview'
  readonly targetId?: string
}

/** Identifies the active scene history within one document lifetime. The
 * generation changes on opening or closing a draft even with no source edit. */
export interface SourceDocument {
  readonly history: 'scene'
  readonly sceneId: string
  readonly generation: number
  readonly draft: SourceDraft | null
}

/** Track committed UI ownership, independent of revisions and animation time.
 * Only the mounted bridge owns this state. No scene or draft payload is held. */
export class SourceDocumentTracker {
  private current?: SourceDocument

  /** Publish a new immutable identity on history or draft changes. */
  update(sceneId: string, draft: SourceDraft | null): void {
    const prev = this.current
    if (prev && prev.sceneId === sceneId && prev.draft?.kind === draft?.kind &&
      prev.draft?.targetId === draft?.targetId) return
    this.current = Object.freeze({ history: 'scene', sceneId, generation: (prev?.generation ?? 0) + 1,
      draft: draft && Object.freeze({ ...draft }) })
  }

  /** A queued job must obtain the live owner again immediately before commit. */
  read(): SourceDocument {
    if (!this.current) throw new Error('MCP scene history not initialized')
    return this.current
  }
}

/** Bind grants and prepared plans to the same history across both bridge
 * checks. Legacy hosts still use their existing document epoch and revision. */
export function sourceHistoryKey(document?: SourceDocument): string | undefined {
  return document && JSON.stringify([document.history, document.sceneId, document.generation])
}
