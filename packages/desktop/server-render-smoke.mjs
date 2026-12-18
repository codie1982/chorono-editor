import assert from 'node:assert/strict'
import { beginFolder } from './document-smoke.mjs'
import { smoke } from './smoke.mjs'

/** Open a temporary real 3D document. The isolated guest must see the CPU
 * destination and a sign-in gate before any upload can be triggered. */
await smoke(async ctx => {
  const { page } = ctx
  await beginFolder(ctx, 'Server render', '3D Modeling & Animation')
  const nav = page.getByRole('navigation', { name: '3D workspace · Beta' })
  const chooser = nav.getByRole('combobox', { name: '3D workspace' })
  if (await chooser.isVisible()) await chooser.selectOption({ label: 'Render' })
  else await nav.getByRole('button', { name: 'Render', exact:true }).click()
  const panel = page.getByRole('region', { name:'Chorono Render settings' })
  const remote = panel.getByRole('button', { name:'Render on server', exact:true })
  await remote.focus()
  await remote.press('Enter')
  assert.equal(await remote.getAttribute('aria-pressed'),'true')
  const output = panel.getByLabel('Server output')
  await output.selectOption('sequence')
  await panel.getByLabel('Frames per second',{exact:true}).waitFor()
  await output.selectOption('mp4')
  await panel.getByLabel('Video quality').selectOption('high')
  await panel.getByRole('button',{name:'Sign in to Chorono'}).waitFor()
  assert.equal(await page.evaluate(() => typeof window.choronoHub.renderRequest), 'function')
  assert.equal(await page.evaluate(() => typeof window.choronoHub.renderRead), 'function')
  if (process.env.CHORONO_DESKTOP_OUTPUT_ROOT)
    await page.screenshot({path:process.env.CHORONO_DESKTOP_OUTPUT_ROOT + '/server-render.png'})
  await panel.getByRole('button',{name:'Local',exact:true}).click()
  await panel.getByLabel('Render engine').waitFor()
  await remote.click()
  assert.equal(await output.inputValue(),'mp4')
  console.log('Server render destination, guest gate, IPC, MP4 and sequence controls verified.')
})
