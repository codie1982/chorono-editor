/** Identity of an authored source and the selection, time and lifetime that
 * a temporary duplication plan is allowed to read. Callers choose the scope
 * signature, including any primary-object or selection ordering semantics. */
export interface DuplicationPreviewContext<Source> {
  readonly source: Source
  readonly scope: string
  readonly document?: AbortSignal
  readonly timeMs?: number
}

/** A pinned immutable-source preview basis shared by the 2D forest and native
 * 3D tools. It borrows the source and document, owns no listeners or resources,
 * and never allocates IDs or publishes edits. Owners discard the basis on close
 * and verify it again before committing a prepared command. */
export class DuplicationPreviewBasis<Source> {
  private readonly context: DuplicationPreviewContext<Source>

  constructor(context: DuplicationPreviewContext<Source>) {
    this.context = { ...context }
  }

  get source(): Source { return this.context.source }

  /** Check exact snapshot, scope and lifetime identity. A closed document or
   * a different authoring time invalidates even an identical selection. */
  isCurrent({ source, scope, document, timeMs }: DuplicationPreviewContext<Source>): boolean {
    const pinned = this.context
    return pinned.source === source && pinned.scope === scope && pinned.document === document
      && pinned.timeMs === timeMs && !pinned.document?.aborted
  }

  /** Solve against the pinned source only. Stale scopes and invalid geometry
   * return diagnostics before yielding any plan. No source state is written. */
  prepare<Plan>(context: DuplicationPreviewContext<Source>, solve: (source: Source) => Plan, staleError = ''):
    { plan: Plan | null; error: string } {
    if (!this.isCurrent(context)) return { plan: null, error: staleError }
    try { return { plan: solve(this.source), error: '' } }
    catch (error) { return { plan: null, error: error instanceof Error ? error.message : String(error) } }
  }
}
