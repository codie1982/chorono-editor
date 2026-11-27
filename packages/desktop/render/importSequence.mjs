import { parentPort, workerData } from 'node:worker_threads'
import { dirname } from 'node:path'
import { SequenceLibrary } from 'chorono-render-sequence'

// This isolated worker is bundled with Chorono Render's ZIP, PNG and manifest
// validation. It owns only the staging library inside the caller's job folder.
const { archive, directory, title, fps } = workerData
const library = new SequenceLibrary(directory)
try {
  const asset = await library.importArchive(archive, { title, fps })
  parentPort.postMessage({ width: asset.width, height: asset.height, frameCount: asset.frameCount,
    directory: dirname(library.framePattern(asset.id)) })
} catch (error) {
  parentPort.postMessage({ error: error instanceof Error ? error.message : String(error) })
}
