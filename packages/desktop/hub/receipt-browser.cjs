const { createServer } = require('node:http')
const { randomBytes } = require('node:crypto')
const { once } = require('node:events')
const { production } = require('./account.cjs')

/** Strip the fragment before displaying the page. The receipt is sent only to
 * this temporary listener, never to a page loaded in the Editor renderer. */
function landing(nonce) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Chorono Editor</title>
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <style nonce="${nonce}">body{background:#111411;color:#f1f0e9;font:16px/1.6 system-ui;max-width:32rem;margin:15vh auto;padding:2rem}h1{color:#ffad7d}</style>
  <h1>Chorono Editor</h1><p id="result">Checking for a download in this browser…</p>
  <script nonce="${nonce}">
    const receipt = location.hash.slice(1)
    history.replaceState(null, '', '/download-return')
    const result = document.getElementById('result')
    fetch('/receipt', {method:'POST', body:receipt, credentials:'omit', redirect:'error'})
      .then(response => {
        if (!response.ok) throw Error()
        result.textContent = new URLSearchParams(receipt).has('code')
          ? 'Download code sent to the editor. You can close this tab.'
          : 'No matching download in this browser. You can close this tab and keep using the editor.'
      }).catch(() => { result.textContent = 'This request expired. You can close this tab.' })
  </script></html>`
}

/** Wait up to 60 seconds for a single direct browser handoff. Only an exact
 * loopback host, same-origin POST and fresh state may complete the request.
 * Abort closes the port. Missing cookies resolve to null, never a guess. */
async function browserReceipt({ openBrowser, target, version, signal }) {
  const state = randomBytes(32).toString('base64url')
  const nonce = randomBytes(16).toString('base64')
  const lifetime = AbortSignal.any([signal, AbortSignal.timeout(60000)])
  let origin, consumed = false
  const server = createServer({ requestTimeout: 5000, headersTimeout: 5000 }, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; connect-src 'self'; script-src 'nonce-" + nonce + "'; style-src 'nonce-" + nonce + "'")
    if (!origin || 'http://' + req.headers.host !== origin) return res.writeHead(403).end()
    if (req.method === 'GET' && req.url === '/download-return') {
      return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(landing(nonce))
    }
    if (req.method !== 'POST' || req.url !== '/receipt' || req.headers.origin !== origin ||
      !/^\d{1,3}$/.test(req.headers['content-length'] || '') || Number(req.headers['content-length']) > 160)
      return res.writeHead(403).end()
    let text = ''
    req.setEncoding('utf8')
    req.on('data', chunk => { text += chunk })
    req.on('error', () => res.destroy())
    req.on('end', () => {
      const receipt = new URLSearchParams(text)
      const code = receipt.get('code')
      if (consumed || lifetime.aborted || receipt.get('state') !== state ||
        (code !== null && !/^[A-Za-z0-9_-]{43}$/.test(code))) return res.writeHead(403).end()
      consumed = true
      res.writeHead(204).end()
      server.emit('receipt', code)
    })
  })
  server.unref()
  try {
    lifetime.throwIfAborted()
    server.listen(0, '127.0.0.1')
    await once(server, 'listening', { signal: lifetime })
    const port = String(server.address().port)
    origin = 'http://127.0.0.1:' + port
    const url = new URL('/download/verify', production.web)
    url.search = new URLSearchParams({ target, version, port, state }).toString()
    const [[code]] = await Promise.all([once(server, 'receipt', { signal: lifetime }), openBrowser(url.href)])
    return code
  } finally {
    server.close()
    if (lifetime.aborted) server.closeAllConnections()
  }
}

module.exports = { browserReceipt }
