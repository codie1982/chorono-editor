/** Explain a missing inspection target without taking over the viewport.
 * The caller reveals the existing Scene Explorer dock in this workspace. */
export function ModelViewportSelectionPrompt({ workspace, onOpenExplorer }: {
  workspace: 'rig' | 'uv'; onOpenExplorer(): void
}) {
  return <div className="pointer-events-none absolute inset-x-0 bottom-10 z-30 flex justify-center px-3">
    <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-md border border-slate-600 bg-slate-950/95 px-3 py-2 text-xs text-slate-100 shadow-lg">
      <p role="status">{workspace === 'rig' ? 'Select a model to work on its rig.' : 'Select a mesh with UV coordinates.'}</p>
      <button type="button" className="rounded border border-slate-600 bg-slate-800 px-3 py-1.5 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400"
        onClick={onOpenExplorer}>Open Scene Explorer</button>
    </div>
  </div>
}
