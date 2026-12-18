/** Return the one-use code and state only to the Editor that opened this window. */
export function GET() {
  return new Response(`<!doctype html><meta charset="utf-8"><title>Chorono</title>
    <p>Return to Chorono Editor to continue.</p><script>
    const params = new URLSearchParams(location.search)
    history.replaceState(null, '', location.pathname)
    const message = { state: params.get('state'), code: params.get('code') }
    if (opener) {
      opener.postMessage(message, location.origin)
      if (location.hostname === '127.0.0.1') opener.postMessage(message, 'http://localhost:' + location.port)
    }
    </script>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; frame-ancestors 'none'" } })
}
