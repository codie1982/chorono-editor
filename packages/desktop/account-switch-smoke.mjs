import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { smoke } from './smoke.mjs'
import { beginFolder } from './document-smoke.mjs'

/** Supply two fictitious Web identities and a single-use local return.
 * No account on a real provider, password or browser profile is involved. */
async function fixture() {
  const key = () => randomBytes(32).toString('base64url')
  const users = ['Ada', 'Sam'].map(displayName => ({ displayName, id: randomUUID() }))
  const attempts = new Map(), sessions = new Map()
  const observed = { escaped: 0, sharedCookies: 0, logins: 0, exchanges: 0, revoked: 0 }
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1')
    const reply = data => response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
    const deny = () => response.writeHead(400).end()
    let raw = ''
    for await (const part of request) raw += part
    const body = raw ? JSON.parse(raw) : {}
    switch (url.pathname) {
      case '/other':
        observed.escaped++
        return deny()
      case '/auth/start': {
        const attempt = key()
        attempts.set(attempt, { ...body, codes: users.map(key) })
        return reply({ data: { attempt } })
      }
      case '/login': {
        const login = attempts.get(url.searchParams.get('desktop'))
        if (!login) return deny()
        observed.logins++
        if (request.headers.cookie) observed.sharedCookies++
        const buttons = users.map(({ displayName }, index) => {
          const target = new URL('http://127.0.0.1:' + login.port + '/oauth/callback')
          target.search = new URLSearchParams({ code: login.codes[index], state: login.state }).toString()
          return '<a href="' + target.href + '">' + displayName + '</a>'
        })
        response.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'fixture=active; HttpOnly; Path=/' })
        return response.end('<!doctype html><title>Test provider</title>' + buttons.join(' ') +
          ' <a href="/other">Leave</a>')
      }
      case '/auth/exchange': {
        const login = attempts.get(body.attempt)
        if (!login || login.challenge !== createHash('sha256').update(body.verifier).digest('base64url')) return deny()
        const user = users[login.codes.indexOf(body.code)]
        if (!user) return deny()
        attempts.delete(body.attempt)
        const access = key(), refresh = 'er.' + key()
        sessions.set(access, user)
        sessions.set(refresh, user)
        observed.exchanges++
        return reply({ access_token: access, refresh_token: refresh, expires_in: 1200 })
      }
      case '/auth/revoke':
        if (sessions.delete(body.refreshToken)) observed.revoked++
        return reply({})
    }
    const user = sessions.get(request.headers.authorization?.slice(7))
    if (!user) return deny()
    switch (url.pathname) {
      case '/hub/me': return reply({ data: user })
      case '/hub/dashboard': return reply({ data: { projects: 0, assets: 0 } })
      case '/hub/projects/storage': return reply({ data: { storage: {
        usedBytes: 0, reservedBytes: 0, limitBytes: 4096, availableBytes: 4096,
      } } })
      case '/hub/search/projects':
      case '/hub/library': return reply({ data: { items: [], limit: 25, page: 1, more: false } })
      default: return deny()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  return { origin, observed, server }
}

const { origin, observed, server } = await fixture()
process.env.CHORONO_DEV_HUB_WEB = origin
process.env.CHORONO_DEV_HUB_AUTH = origin + '/auth'
process.env.CHORONO_DEV_HUB_API = origin + '/hub'
try {
  await smoke(async ({ application, page, profile }) => {
    await page.getByRole('button', { name: 'Open editor', exact: true }).click()
    await page.getByRole('navigation', { name: 'Editor mode' }).getByRole('button', { name: 'Home', exact: true }).click()
    const home = page.getByRole('region', { name: 'Chorono Home', exact: true })
    const button = name => home.getByRole('button', { name, exact: true })
    const guest = 'Sign in with a different account'
    /** Check both the rendered login boundary and the absence of Editor privileges. */
    async function open(name, target = home) {
      const opened = application.waitForEvent('window', { timeout: 12000 })
      await target.getByRole('button', { name, exact: true }).press('Enter')
      const dialog = await opened
      console.log('Testing private window', name)
      dialog.setDefaultTimeout(10000)
      await dialog.getByRole('link', { name: 'Ada' }).waitFor()
      assert.equal(new URL(dialog.url()).origin, origin)
      assert.equal(await dialog.evaluate(() => !!(window.choronoHub || window.choronoDesktop || window.require)), false)
      assert.equal(await application.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find(w => w.getParentWindow())
        return win && !win.webContents.session.isPersistent() && win.webContents.session !== win.getParentWindow().webContents.session
      }), true)
      await target.getByRole('button', { name: 'Cancel sign-in', exact: true }).waitFor()
      return dialog
    }
    /** Select a local fixture identity through the normal browser return. */
    async function choose(name, user) {
      const dialog = await open(name)
      const closed = dialog.waitForEvent('close')
      await dialog.getByRole('link', { name: user }).click({ noWaitAfter: true })
      await closed
      await home.getByText('Welcome back, ' + user).waitFor()
      assert.doesNotMatch(await home.innerText(), user === 'Ada' ? /Sam/ : /Ada/)
    }
    const first = await open(guest)
    // The main process deliberately cancels this navigation before it can finish.
    await first.getByRole('link', { name: 'Leave' }).click({ noWaitAfter: true })
    assert.equal(new URL(first.url()).pathname, '/login')
    // Exercise Electron's main-process before-input-event via native input.
    const dismissed = first.waitForEvent('close')
    await application.evaluate(({ BrowserWindow }) => {
      const target = BrowserWindow.getAllWindows().find(win => win.getParentWindow())
      target.focus()
      target.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    })
    await dismissed
    await button(guest).waitFor()
    await choose(guest, 'Ada')
    const pending = await open('Switch account')
    await pending.close()
    await button('Switch account').waitFor()
    await home.getByText('Welcome back, Ada').waitFor()
    await choose('Switch account', 'Sam')
    await button('Sign out').click()
    await button(guest).waitFor()
    await choose(guest, 'Ada')
    await beginFolder({ application, page, profile }, 'Account switch fixture')
    const tree = page.getByRole('region', { name: 'Project tree', exact: true })
    if (!await tree.isVisible()) await page.getByRole('tab', { name: 'Project', exact: true }).click()
    const panel = tree.getByRole('region', { name: 'Hub assets', exact: true })
    await panel.getByRole('button', { name: 'Add from Hub' }).click()
    const projectLogin = await open('Switch account', panel)
    const closed = projectLogin.waitForEvent('close')
    await panel.getByRole('button', { name: 'Cancel sign-in', exact: true }).click()
    await closed
    await panel.getByRole('button', { name: 'Switch account', exact: true }).waitFor()
    assert.equal(await page.evaluate(async () => (await window.choronoHub.status()).profile.displayName), 'Ada')
    assert.deepEqual(observed, { escaped: 0, sharedCookies: 0, logins: 6, exchanges: 3, revoked: 2 })
    console.log('Packaged Home and Project passed. Guest, Escape, Ada, cancel, Sam, guest, Ada. Six clean sessions.')
  })
} finally {
  server.close()
  server.closeAllConnections()
}
