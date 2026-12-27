import { SceneViewport } from 'chorono-render-source/companion/viewport.ts'

const api = window.renderCLI
let viewport
try {
  // A sequence receives the next pose via the previous finish reply.
  // A still or disposal returns null. Never poll a closing window.
  let request = await api.load()
  while (request) {
    const { source, settings, hdr, environment, png, inkStep } = request
    if (png) {
      const bitmap = await createImageBitmap(new Blob([png], { type: 'image/png' }))
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      canvas.getContext('2d').drawImage(bitmap, 0, 0)
      bitmap.close()
      await api.writeFrame(0, canvas.toDataURL('image/webp', 0.95))
      request = await api.finish({})
    } else {
      // The shared viewport initializes the studio's pane controls on scene load.
      if (!document.getElementById('viewport-panes')) {
        const panes = document.createElement('div')
        panes.id = 'viewport-panes'
        panes.hidden = true
        document.body.append(panes)
      }
      viewport ??= new SceneViewport(
        document.getElementById('surface'),
        document.getElementById('frame'),
        settings.transparentToon === true,
      )
      if (!viewport.gpuAvailable()) throw new Error('Hardware GPU rendering is unavailable.')
      await viewport.load(source, undefined, (id) => api.asset(id), !!inkStep && !inkStep.cut)
      viewport.setRatio(settings.width, settings.height)
      if (environment) viewport.setHDR(hdr, environment)
      await viewport.setRenderer(settings.renderer, 'image')
      const rendered = viewport.captureFrame(
        settings.width,
        settings.height,
        0,
        settings.style,
        settings.toonProfile,
        settings.antiAliasing,
        settings.pbrProfile,
        settings.pbrLighting,
        inkStep,
      )
      await viewport.validateFrame()
      await api.writeFrame(0, rendered)
      request = await api.finish({ ...viewport.gpuInfo(), transparentToon: settings.transparentToon === true })
    }
  }
} catch (error) {
  await api.error(error instanceof Error ? error.message : String(error))
} finally {
  viewport?.dispose()
}
