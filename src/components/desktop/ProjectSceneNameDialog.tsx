'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'

/** Name a new or existing project scene in its own keyboard focus scope.
 * The owner validates against the current project at submission. */
export function ProjectSceneNameDialog({ initialName, rename, kind = '3D', onClose, onSubmit }: {
  initialName: string
  rename: boolean
  kind?: '2D' | '3D' | 'project' | 'image'
  onClose(): void
  onSubmit(value: string): string | undefined
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(initialName)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    input.current?.focus()
    input.current?.select()
    return () => element?.close()
  }, [])

  /** Keep the editor open on rejected names and return focus for correction. */
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const failure = onSubmit(name)
    if (failure) { setError(failure); input.current?.focus() }
    else onClose()
  }
  const title = kind === 'project' || kind === 'image' ? `Rename ${kind}` : `${rename ? 'Rename' : 'New'} ${kind} scene`
  const contextName = kind === 'project' ? 'Project name' : kind === 'image' ? 'Document name' : 'Scene name'
  return <dialog ref={dialog} className="desktop-project-center desktop-scene-name" aria-label={title}
    onCancel={event => { event.preventDefault(); onClose() }} onKeyDown={event => event.stopPropagation()}>
    <form onSubmit={submit}>
      <h2>{title}</h2>
      <label>
        {contextName}
        <input ref={input} value={name} onChange={event => { setName(event.currentTarget.value); setError('') }}
          maxLength={80} aria-invalid={!!error} aria-describedby={error ? 'scene-name-error' : undefined} />
      </label>
      {error && <p id="scene-name-error" role="alert">{error}</p>}
      <footer>
        <button className="desktop-project-button" type="button" onClick={onClose}>Cancel</button>
        <button className="desktop-primary desktop-project-submit" type="submit">{kind === 'project' || kind === 'image' ? title : rename ? 'Rename scene' : 'Create scene'}</button>
      </footer>
    </form>
  </dialog>
}
