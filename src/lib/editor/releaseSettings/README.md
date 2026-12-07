# Desktop release settings

On an installed Electron launch, the release gate lazily loads Firebase App
and Remote Config from the `chorono-editor` Spark project. The request uses
the Firebase SDK's installation identifier to fetch operational settings.
There is no Analytics SDK, audience targeting, diagnostic or scene payload.
The SDK caches successful results for one hour. The app resolves startup
within 3.8 seconds using packaged defaults when offline or unavailable.
Ordinary web, developer and smoke launches use packaged defaults directly.

Pass the Firebase Web app's `NEXT_PUBLIC_CHORONO_FIREBASE_PROJECT_ID`,
`NEXT_PUBLIC_CHORONO_FIREBASE_APP_ID` and `NEXT_PUBLIC_CHORONO_FIREBASE_API_KEY`
to the production desktop build. Without all three values, the editor uses
packaged defaults. Next.js embeds the client settings in the desktop renderer.
Use a Firebase client key limited to Firebase Remote Config and Firebase Installations.

| Remote Config key | Purpose |
| --- | --- |
| `editor_force_update` | `false` by default. Enable only after publishing the required package. |
| `editor_force_update_min_version` | The oldest supported SemVer. Only lower versions show the gate. |
| `editor_force_update_url` | HTTPS page on Chorono's website or the official Editor GitHub Releases path. |
| `editor_auto_version_check` | Defaults to `true`. Set `false` to pause background diagnostic version checks. |

To require a future release, publish its installer first. Set the minimum to
that release, set the download page, then publish `editor_force_update=true`.
Clients check at their next launch with their local cache policy. A missing
minimum, invalid URL, disabled flag or failed fetch leaves startup available.
Use `editor_force_update=false` to resume normal startup for older versions.

The required update screen appears before project recovery and editing.
Its button uses Electron's authenticated, allowlisted system-browser bridge.
The setting initiates no downloads, installation or restart. Manual update
checks and scene, Player, MCP and export formats are independent.
