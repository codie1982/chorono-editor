const { createHash, randomBytes } = require('node:crypto')
const { join } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { utilityProcess } = require('electron')

const local = new URL('http://127.0.0.1:47640')
// Smoke profiles use a separate origin so a running editor keeps its live project.
const overridePort = process.env.CHORONO_DESKTOP_SMOKE_PORT
if (overridePort && /^[1-9][0-9]{0,4}$/.test(overridePort) && Number(overridePort) <= 65535)
  local.port = overridePort
const origin = local.origin
const header = 'x-chorono-desktop-session'

/** Keep the local Render service used by disposable Desktop tests inside
 * their profile. Never let a test discover a user's running renderer, and
 * never forward an arbitrary service file from the shell to a regular app.
 * The test owns startup and cleanup of the optional service record. */
function smokeRenderEnvironment(profile, port) {
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535 || port === '47640') return {}
  return { CHORONO_RENDER_SERVICE_FILE: join(profile, 'render-test', 'editor-service.json') }
}

/** Owns the packaged Next process and its per-launch session credential. The
 * fixed origin keeps IndexedDB and dock preferences stable between launches.
 * MCP uses private state and a portable-project directory in the app profile.
 * Readiness rejects collisions and has a bounded timeout. Stop is idempotent.
 */
function startEditorHost(resources, profile, onExit, modelMemory = '0,standard') {
  const token = randomBytes(32).toString('hex')
  const proof = createHash('sha256').update(token).digest('hex')
  const lifetime = new AbortController()
  const child = utilityProcess.fork(join(resources, 'editor', 'server.js'), [], {
    env: {
      ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP } : {}),
      NODE_ENV: 'production', HOSTNAME: local.hostname, PORT: local.port,
      CHORONO_MODEL_MEMORY: modelMemory,
      CHORONO_DESKTOP_SESSION: token, CHORONO_DESKTOP_HOST: local.host,
      CHORONO_MCP_ENABLED: '1',
      CHORONO_MCP_STATE_DIR: join(profile, 'mcp'),
      CHORONO_MCP_PROJECT_DIR: join(profile, 'mcp', 'projects'),
      ...smokeRenderEnvironment(profile, local.port),
      CHORONO_INTEGRATED_RENDER: join(resources, 'chorono-render'),
      NEXT_TELEMETRY_DISABLED: '1',
    },
    serviceName: 'Chorono Editor Local Service',
  })
  child.once('exit', code => {
    if (lifetime.signal.aborted) return
    lifetime.abort(new Error(`The local editor service stopped (${code}).`))
    onExit(lifetime.signal.reason)
  })

  return {
    origin,
    /** Install on a private Electron session so unrelated windows get no token. */
    connect(session) {
      session.webRequest.onBeforeSendHeaders((request, done) => {
        const requestHeaders = Object.fromEntries(Object.entries(request.requestHeaders)
          .filter(([name]) => name.toLowerCase() !== header))
        if (new URL(request.url).origin === origin) requestHeaders[header] = token
        done({ requestHeaders })
      })
    },
    /** Poll a credential-free readiness URL before navigating the editor. */
    async ready() {
      const deadline = Date.now() + 20_000
      while (Date.now() < deadline) {
        lifetime.signal.throwIfAborted()
        const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(1000)])
        try {
          const response = await fetch(`${origin}/_chorono/desktop-ready`, { signal, redirect: 'error' })
          if (response.ok && await response.text() === proof) return
        } catch { /* A loopback refusal or timeout is normal during startup. */ }
        await delay(150, undefined, { signal: lifetime.signal })
      }
      throw new Error(`The editor did not start. Check whether port ${local.port} is already in use.`)
    },
    /** Ends the utility process when the application is quitting. */
    stop() {
      if (lifetime.signal.aborted) return
      lifetime.abort()
      child.kill()
    },
  }
}

module.exports = { startEditorHost, smokeRenderEnvironment }
