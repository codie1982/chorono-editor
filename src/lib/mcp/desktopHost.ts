/** Check the runtime contract shared by Next middleware and route handlers.
 * Only the Electron host supplies a per-launch session and private profile.
 * This check enables the endpoint. Each operation still authenticates its caller. */
export function desktopMCPEnabled(): boolean {
  return process.env.CHORONO_MCP_ENABLED === '1'
    && /^[a-f0-9]{64}$/.test(process.env.CHORONO_DESKTOP_SESSION ?? '')
    && /^127\.0\.0\.1:[1-9]\d{0,4}$/.test(process.env.CHORONO_DESKTOP_HOST ?? '')
    && !!process.env.CHORONO_MCP_STATE_DIR && !!process.env.CHORONO_MCP_PROJECT_DIR
}
