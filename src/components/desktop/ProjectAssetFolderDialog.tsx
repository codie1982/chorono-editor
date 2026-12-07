'use client'

import { useEffect, useRef, useState } from 'react'
import type { AssetFolderOperation } from './desktopProjects'
import type { ProjectTreeRow } from './projectTreeRows'

type FolderRequest = { kind: 'create' | 'rename' | 'move' | 'merge'; path: string; name: string }
export type { FolderRequest }

/** List only destination directories in the same project, without offering a
 * folder as its own descendant. Native validation remains authoritative. */
function destinations(rows: ProjectTreeRow[], source: string, merge: boolean): string[] {
  return rows.flatMap(row => {
    const path = row.file?.assetLocation ? row.file.path : undefined
    if (path === source || path?.startsWith(source + '/')) return []
    return [
      ...(path && row.children && (!merge || !source.startsWith(path + '/')) ? [path] : []),
      ...(row.children ? destinations(row.children, source, merge) : []),
    ]
  })
}

/** Collect one folder operation and keep the form open on a broker error. */
export function ProjectAssetFolderDialog({ request, tree, error, onClose, onSubmit }: {
  request: FolderRequest
  tree: ProjectTreeRow[]
  error: string
  onClose(): void
  onSubmit(operation: AssetFolderOperation): Promise<boolean>
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [value, setValue] = useState(request.kind === 'rename' ? request.name : '')
  const [pending, setPending] = useState(false)
  const title = { create: 'New asset folder', rename: 'Rename asset item', move: 'Move asset item', merge: 'Merge asset folders' }[request.kind]
  const submit = { create: 'Create folder', rename: 'Rename', move: 'Move', merge: 'Merge' }[request.kind]
  const naming = request.kind === 'create' || request.kind === 'rename'
  const options = naming ? [] : destinations(tree, request.path, request.kind === 'merge')
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return <dialog ref={ref} className="desktop-project-center desktop-scene-name" aria-label={title}
    onCancel={event => { event.preventDefault(); if (!pending) onClose() }} onKeyDown={event => event.stopPropagation()}>
    <form onSubmit={async event => {
      event.preventDefault()
      if (pending || !value.trim()) return
      const operation: AssetFolderOperation = request.kind === 'create'
        ? { kind: 'create', destination: request.path, name: value }
        : request.kind === 'rename' ? { kind: 'rename', source: request.path, name: value }
          : { kind: request.kind, source: request.path, destination: value }
      setPending(true)
      if (await onSubmit(operation)) onClose()
      else setPending(false)
    }}>
      <h2>{title}</h2>
      <p className="desktop-project-path">{request.path}</p>
      {naming
        ? <label>{request.kind === 'create' ? 'Folder name' : 'Name'}<input autoFocus maxLength={request.kind === 'create' ? 72 : 200}
            value={value} onFocus={event => event.currentTarget.select()} onChange={event => setValue(event.currentTarget.value)} /></label>
        : <label>Destination folder<select autoFocus value={value} onChange={event => setValue(event.currentTarget.value)}>
            <option value="">Choose a folder…</option>
            {options.map(path => <option key={path} value={path}>{path}</option>)}
          </select></label>}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" className="desktop-project-button" disabled={pending} onClick={onClose}>Cancel</button>
        <button type="submit" className="desktop-primary desktop-project-submit" disabled={pending || !value.trim()}>
          {submit}
        </button>
      </footer>
    </form>
  </dialog>
}
