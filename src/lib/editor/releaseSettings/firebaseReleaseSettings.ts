import { defaultReleaseSettings, releaseFlags, type DesktopReleaseSettings } from './policy'

// Public identifiers for the Chorono Editor Desktop Firebase Web SDK registration.
const firebaseOptions = {
  projectId: 'chorono-editor',
  appId: '1:594537235067:web:c221c898d2ccaf0c1698de',
  apiKey: 'AIzaSyA9wRh-5CLoZdwjmCloyY4FS3sAc0V-oa0',
}
let pending: Promise<DesktopReleaseSettings> | undefined

/** Read one operational policy per installed Electron launch. Share it with
 * background update checks. Tests, unsupported environments and slow/offline
 * clients get packaged defaults within the startup deadline. */
export function loadDesktopReleaseSettings(): Promise<DesktopReleaseSettings> {
  if (typeof window === 'undefined' || process.env.NODE_ENV !== 'production' || navigator.webdriver || !navigator.onLine ||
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
  const config = remote.getRemoteConfig(initializeApp(firebaseOptions, 'chorono-editor-release-settings'))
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
