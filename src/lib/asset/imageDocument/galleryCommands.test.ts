import { describe, expect, it } from 'vitest'
import { emptyScene, newImageLayer } from '../../defaults'
import type { Asset } from '../../types'
import { newImageDocument } from './operations'
import { makeDeleteGalleryImageCmd, makeDuplicateGalleryImageCmd, makeRenameGalleryImageCmd } from './galleryCommands'

describe('image gallery source commands', () => {
  const original: Asset = { id: 'art', type: 'image', name: 'Art', url: 'data:image/png;base64,AA==',
    editableImage: newImageDocument(32, 32, 'Art') }
  const source = { ...emptyScene(), assets: [original] }

  it('renames without changing either asset or document identity', () => {
    const command = makeRenameGalleryImageCmd(source, 'art', '  Label  ')
    const next = command.execute(source)
    expect(next.assets[0]).toMatchObject({ id: 'art', name: 'Label', editableImage: { id: original.editableImage!.id, name: 'Label' } })
    expect(command.undo(next)).toBe(source)
  })

  it('copies editable image state under independent identities with the same preview bytes', () => {
    const command = makeDuplicateGalleryImageCmd(source, 'art')
    const next = command.execute(source), copy = next.assets[1]
    expect(copy).toMatchObject({ name: 'Art Copy', url: original.url })
    expect(copy.id).not.toBe(original.id)
    expect(copy.editableImage?.id).not.toBe(original.editableImage!.id)
    expect(copy.editableImage?.layers).not.toBe(original.editableImage!.layers)
    expect(command.undo(next)).toEqual(source)
  })

  it('rejects in-use assets even in another scene, and removes unused entries reversibly', () => {
    const used = { ...source, layers: [newImageLayer(original.id, 32, 32)] }
    expect(() => makeDeleteGalleryImageCmd(source, original.id, [used])).toThrow(/used in a scene/)
    const command = makeDeleteGalleryImageCmd(source, original.id)
    const next = command.execute(source)
    expect(next.assets).toHaveLength(0)
    expect(command.undo(next)).toBe(source)
  })
})
