'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from '@/lib/toast/toast'
import type { DesktopProjectController } from './useDesktopProjects'
import type { ImageProjectSave } from '@/components/imageEditor/ImageProjectSave'

type CloseRequest = { key: string; revision: number; image: boolean }

/** Confirm unsaved work against one project revision. An independent image
 * owns a staged save of the entire project. Never save the older scene over it.
 * Failure, cancellation and concurrent edits leave the folder attached. */
export function useProjectClose(projects: DesktopProjectController, canClose: () => boolean,
  getRevision: () => number, image: Pick<ImageProjectSave, 'leave' | 'closeState'>) {
  const [request, setRequest] = useState<CloseRequest>()
  const [error, setError] = useState('')
  const [closing, setClosing] = useState(false)
  const lock = useRef(false)
  const project = projects.project
  const prompt = request && request.key === project?.key ? request : undefined
  const dirtyImage = () => image.closeState.current?.() === 'dirty'
  const cancel = () => { if (!lock.current) setRequest(undefined) }

  /** Release clean work immediately. A failed save never falls through to discard. */
  const finish = async (target: CloseRequest, save: boolean) => {
    if (lock.current || !project) return
    lock.current = true
    setClosing(true)
    setError('')
    try {
      if (target.key !== project.key || target.revision !== getRevision() || dirtyImage() !== target.image || !canClose())
        throw Error('The workspace changed. Cancel and review it before closing.')
      if (save) {
        const written = target.image ? await image.leave.current?.() : await projects.save(false, true)
        if (!written || dirtyImage()) throw Error('Could not save this project. Your changes are still open.')
      }
      if (!await projects.release(save ? getRevision() : target.revision))
        throw Error('Could not close this project. Finish the current operation and try again.')
      setRequest(undefined)
    } catch (reason) {
      const message = (reason as Error).message
      if (prompt) setError(message)
      else toast.warning(message)
    } finally {
      lock.current = false
      setClosing(false)
    }
  }

  const open = () => {
    if (!project || projects.busy || lock.current || prompt) return
    if (!canClose()) {
      toast.warning('Finish the current edit, import, bake or export before closing the project.')
      return
    }
    const target = { key: project.key, revision: getRevision(), image: dirtyImage() }
    setError('')
    if (projects.dirty || target.image) setRequest(target)
    else void finish(target, false)
  }
  const dialog = project && prompt ? <CloseDialog name={project.name} disabled={closing || projects.busy}
    error={error} cancel={cancel} confirm={save => void finish(prompt, save)} /> : null
  return { open, dialog, disabled: !project || projects.busy || closing }
}

/** Use native focus containment and Escape. Start on Cancel so Enter cannot discard work. */
function CloseDialog({ name, disabled, error, cancel, confirm }: {
  name: string; disabled: boolean; error: string; cancel(): void; confirm(save: boolean): void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    modal.querySelector('button')?.focus()
    return () => modal.close()
  }, [])
  return <dialog ref={dialog} aria-label="Close Project" aria-describedby="close-project-message"
    className="desktop-project-center desktop-scene-name desktop-close-project"
    onCancel={event => { event.preventDefault(); cancel() }} onKeyDown={event => event.stopPropagation()}>
    <form onSubmit={event => event.preventDefault()}>
      <h2>Save changes before closing?</h2>
      <p id="close-project-message">Closing “{name}” without saving will discard your unsaved changes.</p>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" className="desktop-project-button" disabled={disabled} onClick={cancel}>Cancel</button>
        <button type="button" className="desktop-project-button" disabled={disabled} onClick={() => confirm(false)}>Don’t Save</button>
        <button type="button" className="desktop-primary desktop-project-submit" disabled={disabled} onClick={() => confirm(true)}>Save and Close</button>
      </footer>
    </form>
  </dialog>
}
