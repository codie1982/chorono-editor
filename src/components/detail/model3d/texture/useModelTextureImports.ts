'use client'

import { useEffect, useRef, useState } from 'react'
import type { Asset } from '@/lib/asset/types'
import { ImageHandler } from '@/lib/import/handlers/asset/ImageHandler'
import { releaseImportSources } from '@/lib/import/resources/importSources'
import type { ImportResult } from '@/lib/import/types'

/** Import static images for an atlas or material binding. Keep the import
 * leases until the destination adopts all images in a synchronous command. */
export function useModelTextureImports() {
  const job = useRef<AbortController>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => () => job.current?.abort(), [])

  const importImages = async (files: readonly File[], adopt: (assets: Asset[]) => void) => {
    if (job.current || !files.length) return
    const controller = new AbortController(), results: ImportResult[] = []
    job.current = controller
    setBusy(true)
    setError('')
    try {
      const importer = new ImageHandler()
      for (const file of files) results.push(await importer.handle(file, undefined, undefined, { signal: controller.signal }))
      if (controller.signal.aborted) return
      const assets = results.flatMap(result => result.assets)
      if (!assets.length || assets.some(asset => asset.type !== 'image')) throw new Error('Choose a static texture image.')
      adopt(assets)
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      results.forEach(releaseImportSources)
      job.current = undefined
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return { busy, error, setError, importImages }
}
