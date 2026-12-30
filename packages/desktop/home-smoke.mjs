import assert from 'node:assert/strict'
import { join } from 'node:path'
import { resizeWindow, smoke } from './smoke.mjs'

/** Inject deterministic read-only responses in the disposable test process.
 * The preload and renderer are real. No identity, token or DB is required. */
await smoke(async ({ application, page }) => {
  const root = process.env.CHORONO_DESKTOP_OUTPUT_ROOT
  await application.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('chorono:hub')
    let profile = null, reading = 0, downloaded = false, current, finish
    const status = () => ({ profile, signingIn: false })
    const calls = []
    const cards = Array.from({ length: 14 }, (_, n) => ({
      slug: 'sample-' + n, collection: 'art', title: 'Motion study ' + (n + 1), importable: true,
      description: 'Preview', format: '2D animation', secondaryCollections: [], path: '/animations/art/sample-' + n,
    }))
    const library = cards.slice(0, 3).map(card => ({ ...card, variant: 'default' }))
    const projects = cards.slice(0, 4).map((card, index) => ({
      projectId: card.slug, name: 'Project ' + index, size: 1200, assetCount: index,
      updatedAt: '2026-12-09', favorite: index === 1, modes: [index % 2 ? '3d' : '2d'],
    }))
    ipcMain.handle('chorono:hub', async (event, command, ...args) => {
      calls.push(command)
      if (command === 'status') return status()
      if (command === 'featured') return { items: cards.slice(0, 4), more: true }
      if (command === 'example') return { ...cards[0], variants: [{ key: 'default', label: 'Original' }] }
      if (command === 'examples') return { items: cards, more: false }
      if (command === 'exampleCollections') return [{ name: 'Art', slug: 'art', title: 'Art' }]
      if (command === 'library') return { items: library, more: false }
      if (command === 'signIn' || command === 'signInDifferent' || command === 'signOut') {
        const second = command === 'signInDifferent'
        profile = command === 'signOut' ? null : { id: second ? 'b' : 'a', displayName: second ? 'Sam Other' : 'Ada Test', email: 'fixture@example.invalid' }
        event.sender.send('chorono:hub-status', status())
        return status()
      }
      if (command === 'discoverDownloads') return profile?.id === 'a' && !downloaded
        ? [{ projectId: 'cloud', name: 'Cloud test', count: 2, bytes: 1572864, unknown: 0 }] : []
      if (command === 'reviewDownloads') {
        if (args[0] !== 'a' || args[1] !== 'cloud') throw Error('Wrong project or account')
        return { token: 'offer', name: 'Cloud test', destination: 'Demo/Assets', files: [
          { id: 'a1', path: 'assets/raw/sprite.png', size: 524288, action: 'missing' },
          { id: 'a2', path: 'assets/raw/second.png', size: globalThis.homeTestUnknown ? null : 1048576, action: 'missing' },
        ] }
      }
      if (command === 'listDownloads') return current ? [current] : []
      if (command === 'dismissDownload' || command === 'cancelDownloads') {
        if (!current) return
        if (command === 'cancelDownloads') {
          if (args[0] !== current.token || current.status !== 'running') throw Error('Unexpected cancellation')
          current = { ...current, status: 'cancelled', received: 0 }
          finish({ count: 0, bytes: 0 })
        } else {
          if (current.status === 'running' || args[1] !== current.token) throw Error('Unexpected dismissal')
          current = undefined
        }
        event.sender.send('chorono:hub-download', { owner: 'a', items: current ? [current] : [] })
        return
      }
      if (command === 'approveDownloads') {
        if (args[0] !== 'offer' || args[1]?.length !== 1 || args[1][0] !== 'a2') throw Error('Unexpected selection')
        if (current) throw Error('Duplicate download')
        current = { name: 'Cloud test', token: 'offer', projectId: 'cloud', destination: 'Demo/Assets',
          status: 'running', total: 1, totalBytes: globalThis.homeTestUnknown ? null : 1048576,
          count: 0, bytes: 0, path: 'assets/raw/second.png' }
        globalThis.advanceDownload = (received, complete = false) => {
          if (current?.status !== 'running') throw Error('Download did not remain active')
          current = { ...current, received }
          if (complete) {
            downloaded = true
            current = { ...current, status: 'completed', count: 1, bytes: received, path: '' }
            finish({ count: 1, bytes: received })
          }
          event.sender.send('chorono:hub-download', { owner: 'a', items: [current] })
        }
        globalThis.advanceDownload(262144)
        return new Promise(resolve => { finish = resolve })
      }
      if (command === 'search') {
        if (args[0] !== profile?.id) throw Error('Wrong account')
        return { [args[1]]: { items: args[1] === 'projects' ? projects.filter(p => !args[2].favorite || p.favorite) : [], more: false } }
      }
      if (command === 'dashboard') {
        if (args[0] !== profile?.id) throw Error('Wrong account')
        const first = profile.id === 'a'
        const storage = first ? { usedBytes: 6e9, limitBytes: 1e10, reservedBytes: 1e9, availableBytes: 3e9 }
          : ++reading === 1 ? null
          : reading === 2 ? { usedBytes: 0, limitBytes: 0, availableBytes: 0, reservedBytes: 0 }
          : { usedBytes: 11e9, limitBytes: 10e9, availableBytes: 0, reservedBytes: 0 }
        return { storage, assets: 421, projects: first ? 120 : 0, recent: first ? projects : [],
          library: { items: first ? library : [], total: first ? 52 : 0 }, linked: [] }
      }
      throw Error('Unexpected Hub mutation or command ' + command)
    })
    // Expose the call list in this test process only.
    globalThis.homeTestCalls = calls
  })
  await page.getByRole('button', { name: 'Open editor', exact: true }).click()
  await page.evaluate(feed => {
    const fetch = window.fetch.bind(window)
    window.fetch = (url, ...args) => String(url).startsWith('/api/editor/home')
      ? Promise.resolve(Response.json(feed)) : fetch(url, ...args)
  }, {
    stable: { status: 'ready', version: '0.6.3' },
    releases: [{ version: '0.6.3', preview: false, notes: 'Organize images, 2D and 3D scenes in one project.' }],
    news: ['Create your first animation', 'A guide to easing', 'Çok uzun başlıklı bir animasyon rehberi '.repeat(6)].map((title, i) =>
      ({ title, url: 'https://www.chorono.com/blog/guide-' + i })),
  })
  await page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Home', exact: true }).click()
  const home = page.getByRole('region', { name: 'Chorono Home', exact: true })
  await home.waitFor()
  const notes = page.getByRole('dialog', { name: 'What’s new in Chorono' })
  assert.equal(await notes.count(), 0)
  await page.getByText('Help', { exact: true }).filter({ visible: true }).first().click()
  await page.getByText('What’s New', { exact: true }).filter({ visible: true }).first().click()
  await notes.waitFor()
  assert.ok((await notes.textContent()).includes(await page.locator('.desktop-header-version').first().innerText()))
  await page.keyboard.press('Escape')
  await notes.waitFor({ state: 'hidden' })
  assert.ok(await home.isVisible())
  const click = name => home.getByRole('button', { name, exact: true }).click()
  async function check(view) {
    const metrics = await page.context().newCDPSession(page)
    for (const [width, height] of [[1920, 1200], [1440, 900], [1280, 800], [820, 560]]) {
      // Electron constrains native windows to the usable macOS desktop.
      // The device metrics override covers a full 1920 × 1200 content area.
      if (width === 1920) {
        await metrics.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
        await page.waitForFunction(() => innerWidth === 1920 && innerHeight === 1200)
      } else {
        if (width === 1440) { await metrics.send('Emulation.clearDeviceMetricsOverride'); await metrics.detach() }
        await resizeWindow(application, page, width, height)
      }
      assert.equal(await page.getByRole('dialog').count(), 0)
      const choice = home.getByRole('button', { name: view === 'guest' ? 'Sign in with a different account' : 'Switch account', exact: true })
      assert.ok(await choice.evaluate(el => {
        const box = el.getBoundingClientRect()
        return box.bottom <= innerHeight && box.top >= 0 && el.scrollWidth <= el.clientWidth + 1
      }))
      assert.ok(await home.evaluate(el => [el, ...el.children].every(element => element.scrollWidth <= element.clientWidth + 1)))
      await click('New Project')
      const group = home.getByRole('group', { name: 'New Project workspaces' })
      const box = await group.boundingBox()
      assert.ok(box && box.x + box.width <= width && box.y + box.height <= height)
      await page.keyboard.press('Escape')
      await group.waitFor({ state: 'hidden' })
      await page.screenshot({ path: join(root, view + '-fixture-' + width + '.png') })
    }
  }
  await home.getByText('Motion study 4', { exact: true }).waitFor()
  assert.equal(await home.getByText(/^Motion study \d+$/).count(), 4)
  await check('guest')
  // Inspect the destination and opener boundary without launching a browser.
  const news = home.getByRole('link', { name: /Create your first animation/ })
  assert.equal(await news.getAttribute('href'), 'https://www.chorono.com/blog/guide-0?utm_source=chorono_editor')
  assert.equal(await news.getAttribute('target'), '_blank')
  assert.equal(await news.getAttribute('rel'), 'noreferrer')
  assert.deepEqual(await application.evaluate(() => globalThis.homeTestCalls.filter(c =>
    ['examples', 'library', 'dashboard', 'search'].includes(c))), [])
  await click('All examples →')
  await click('Next')
  await home.getByText('Motion study 14').waitFor()
  await home.getByRole('searchbox').fill('study 8')
  await home.getByText('Motion study 8').waitFor()
  await click('Home')
  await click('Sign in')
  await home.getByText('Welcome back, Ada').waitFor()
  for (const text of ['6 GB','60%', '3 GB available', '1 GB reserved for uploads', '120', '52', '421']) {
    await home.getByText(text, { exact: true }).waitFor()
  }
  await check('account')
  await home.getByText('Available Hub assets · 2 files · 1.5 MiB').click()
  await click('Review files')
  const review = page.getByRole('dialog', { name: 'Download Hub assets' })
  await review.getByText('2 files · 1.5 MiB', { exact: true }).waitFor().catch(async error => {
    console.log('Fixture dialog', await page.locator('dialog').allTextContents(),
      await application.evaluate(() => globalThis.homeTestCalls.slice(-12)))
    await page.screenshot({ path: join(root, 'download-failure.png') })
    throw error
  })
  await page.screenshot({ path: join(root, 'download-review.png') })
  await review.getByRole('button', { name: 'Not now' }).click()
  await click('Review files')
  await page.keyboard.press('Escape')
  await review.waitFor({ state: 'hidden' })
  assert.equal(await application.evaluate(() => globalThis.homeTestCalls.includes('approveDownloads')), false)
  await application.evaluate(() => { globalThis.homeTestUnknown = true })
  await click('Review files')
  await review.getByRole('checkbox').first().uncheck()
  await review.getByText('1 file · Size unknown', { exact: true }).waitFor()
  await review.getByRole('button', { name: 'Download', exact: true }).click()
  const meter = review.getByRole('progressbar', { name: 'Download progress for Cloud test' })
  await review.getByText('256 KiB / Size unknown', { exact: true }).waitFor()
  assert.equal(await meter.evaluate(el => el.position), -1)
  assert.doesNotMatch(await review.innerText(), /%/)
  await review.getByRole('button', { name: 'Cancel download' }).click()
  await review.getByText('Download cancelled').waitFor()
  await review.getByRole('button', { name: 'Close' }).click()
  await application.evaluate(() => { globalThis.homeTestUnknown = false })
  await click('Review files')
  await review.getByRole('checkbox').first().uncheck()
  await review.getByText('1 file · 1 MiB', { exact: true }).waitFor()
  await review.getByRole('button', { name: 'Download', exact: true }).click()
  await review.getByText('256 KiB / 1 MiB', { exact: true }).waitFor()
  assert.equal(await meter.evaluate(el => el.value), 25)
  await page.screenshot({ path: join(root, 'download-progress.png') })
  await review.getByRole('button', { name: 'Run in background' }).click()
  await review.waitFor({ state: 'hidden' })
  const activity = home.getByRole('group', { name: 'Hub transfers' })
  await activity.getByText('Show progress').waitFor()
  await activity.scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(root, 'download-background.png') })
  await click('Favorites')
  await activity.waitFor({ state: 'hidden' })
  await application.evaluate(() => globalThis.advanceDownload(786432))
  await click('Dashboard')
  await activity.getByText('Show progress').click()
  await review.getByText('768 KiB / 1 MiB', { exact: true }).waitFor()
  assert.equal(await meter.evaluate(el => el.value), 75)
  await application.evaluate(() => globalThis.advanceDownload(1048576))
  await review.getByText('Verifying files…').waitFor()
  assert.equal(await meter.evaluate(el => el.value), 99)
  await page.keyboard.press('Escape')
  await review.waitFor({ state: 'hidden' })
  const modes = page.getByRole('navigation', { name: 'Editor mode', exact: true })
  await modes.getByRole('button', { name: '2D Graphics & Animation', exact: true }).click()
  await page.getByRole('region', { name: '2D Viewports', exact: true }).waitFor()
  await application.evaluate(() => globalThis.advanceDownload(1048576, true))
  await modes.getByRole('button', { name: 'Home', exact: true }).click()
  await activity.getByText('View details').click()
  await review.getByText('Downloaded 1 file · 1 MiB').waitFor()
  assert.equal(await meter.evaluate(el => el.value), 100)
  await review.getByRole('button', { name: 'Close' }).click()
  await activity.waitFor({ state: 'hidden' })
  assert.equal(await application.evaluate(() => globalThis.homeTestCalls.filter(c => c === 'approveDownloads').length), 2)
  await home.getByText(/Available Hub assets/).waitFor({ state: 'hidden' })
  await click('Favorites')
  await home.getByText('★ Project 1', { exact: true }).waitFor()
  assert.equal(await home.getByText(/Project [0-9]/).count(), 1)
  await click('Sign out')
  await home.getByText('Welcome to Chorono').waitFor()
  await home.getByRole('button', { name: 'Sign in with a different account', exact: true }).press('Enter')
  await home.getByText('Welcome back, Sam').waitFor()
  await home.getByText('Storage unavailable').waitFor()
  assert.doesNotMatch(await home.innerText(), /Ada|6 GB|Project 1/)
  await click('Try again')
  await home.getByText('No storage allocated').waitFor()
  await click('Refresh cloud data')
  await home.getByText('Over quota by 1 GB', { exact: true }).waitFor()
  await home.getByText('110%', { exact: true }).waitFor()
  assert.equal(await home.getByRole('progressbar', { name: 'Storage used' }).evaluate(el => el.value), 100)
  await home.getByRole('button', { name: 'Open folder…' }).click({ trial: true })
  const commands = await application.evaluate(() => globalThis.homeTestCalls)
  assert.equal(commands.includes('saveExample') || commands.includes('refresh'), false)
  console.log('Guest, dashboard, two fixture accounts, quota, retry, search, keyboard, four sizes, consent, cancellation, background progress and completion verified.')
})
