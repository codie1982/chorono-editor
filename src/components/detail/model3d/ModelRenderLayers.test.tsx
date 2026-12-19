import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ModelRenderLayers } from './ModelRenderLayers'

/** Render the actual controls, including disabled states after engine changes. */
function controls(cpu: boolean, visibleTarget?: string) {
  return renderToStaticMarkup(<ModelRenderLayers cpu={cpu} transparentToon={!cpu}
    visibleTarget={visibleTarget} passes={['beauty','depth']} onChange={() => {}} pixels={1024 ** 2} />)
}

it('offers native data and charges only selected outputs before capture', () => {
  const html = controls(true, 'Ada')
  expect(html).toContain('Visible Mask · Ada')
  expect(html).toContain('24.0 MiB')
  expect(html).not.toContain('role="alert"')
  expect(html).toContain('World XYZ')
  expect(controls(true)).toMatch(/disabled=""[^>]*\/>Visible Mask · Select a model/)
})

it('retains incompatible checked depth for removal without offering unsupported ID passes', () => {
  const html = controls(false)
  expect(html).toContain('role="alert"')
  expect(html).toMatch(/disabled=""[^>]*\/>Object ID · CPU only/)
  expect(html).toMatch(/<input type="checkbox" checked=""\/>Depth \/ Z · CPU only/)
})
