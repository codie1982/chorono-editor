import { defaultReleaseSettings, releaseFlags, type DesktopReleaseSettings } from './policy'

// Firebase Web SDK settings supplied by the release build.
const projectId = process.env.NEXT_PUBLIC_CHORONO_FIREBASE_PROJECT_ID
const appId = process.env.NEXT_PUBLIC_CHORONO_FIREBASE_APP_ID
const apiKey = process.env.NEXT_PUBLIC_CHORONO_FIREBASE_API_KEY
let pending: Promise<DesktopReleaseSettings> | undefined

/** Read one operational policy per installed Electron launch. Share it with
 * background update checks. Tests, unsupported environments and slow/offline
 * clients get packaged defaults within the startup deadline. */
export function loadDesktopReleaseSettings(): Promise<DesktopReleaseSettings> {
  if (!projectId || !appId || !apiKey || typeof window === 'undefined' || process.env.NODE_ENV !== 'production' || navigator.webdriver || !navigator.onLine ||
    (window as Window & { choronoDesktopEnvironment?: string }).choronoDesktopEnvironment !== 'production')
    return Promise.resolve(defaultReleaseSettings)
  return pending ??= new Promise(resolve => {
    const timeout = setTimeout(() => resolve(defaultReleaseSettings), 3800)
    void fetchReleaseSettings().then(resolve, () => resolve(defaultReleaseSettings)).finally(() => clearTimeout(timeout))
  })
}

/** Lazy Firebase Web SDK adapter. Use one hour of local caching and the
 * service's short fetch timeout; no realtime listener or Analytics SDK. */
async function fetchReleaseSettings(): Promise<DesktopReleaseSettings> {
  const [{ initializeApp }, remote] = await Promise.all([import('@firebase/app'), import('@firebase/remote-config')])
  if (!await remote.isSupported()) return defaultReleaseSettings
  const config = remote.getRemoteConfig(initializeApp({ projectId, appId, apiKey }, 'chorono-editor-release-settings'))
  config.defaultConfig = defaultReleaseSettings
  config.settings = { minimumFetchIntervalMillis: 60 * 60 * 1000, fetchTimeoutMillis: 3000 }
  await remote.fetchAndActivate(config)
  return {
    [releaseFlags.background]: remote.getValue(config, releaseFlags.background).asString(),
    [releaseFlags.force]: remote.getValue(config, releaseFlags.force).asString(),
    [releaseFlags.minimum]: remote.getValue(config, releaseFlags.minimum).asString(),
    [releaseFlags.website]: remote.getValue(config, releaseFlags.website).asString(),
  }
}
