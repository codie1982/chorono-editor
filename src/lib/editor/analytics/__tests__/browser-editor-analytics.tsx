import { createRoot } from 'react-dom/client'
import { useEffect, useReducer } from 'react'
import { EditorAnalyticsConsentPrompt, EditorAnalyticsSettings } from '@/components/resources/analytics/EditorAnalyticsControls'
import { useOutputOperation } from '@/components/export/hooks/useOutputOperation'
import { acquireDiagnosticSharing } from '@/lib/diagnostics/browser/sharing'
import { editorOutputResources } from '@/lib/export/resources'
import { calls, editorAnalytics, environment, loads, observe, resetConsent } from './browserAdapter'

/** Real native consent dialog/settings/output hook with a transport that cannot
 * reach Google. Fixture environment and preference are deliberately memory-only. */
function Acceptance() {
  const [, refresh] = useReducer(value => value + 1, 0)
  const operation = useOutputOperation()
  useEffect(() => {
    const stop = observe(refresh), diagnostics = acquireDiagnosticSharing(() => false, null)
    editorAnalytics.start()
    return () => { stop(); diagnostics(); editorAnalytics.stop() }
  }, [])
  const choose = (mode: 'production' | 'development' | 'smoke' | 'localhost') => {
    environment.production = mode !== 'development'
    environment.desktop = mode !== 'localhost'
    environment.desktopEnvironment = mode === 'production' ? 'production' : 'test'
    editorAnalytics.synchronize(); refresh()
  }
  return <main>
    <h1>Editor analytics acceptance</h1>
    <p>Local fixture. The transport records only in memory and cannot contact Google.</p>
    <nav aria-label="Test environment">
      <button onClick={() => choose('production')}>Packaged production</button>
      <button onClick={() => choose('development')}>Development</button>
      <button onClick={() => choose('smoke')}>Smoke test</button>
      <button onClick={() => choose('localhost')}>Browser localhost</button>
      <button onClick={resetConsent}>Reset fixture consent</button>
    </nav>
    <EditorAnalyticsSettings />
    <section>
      <button onClick={() => { editorAnalytics.project('created', 'new'); refresh() }}>Create test project</button>
      <button onClick={() => { void operation.run(async () => editorOutputResources.own(1, () => 'synthetic output', () => {}), () => {}, undefined, 'png') }}>Export test PNG</button>
      <button onClick={() => { void operation.run(async () => { throw Error('PRIVATE_FILENAME') }, () => {}, () => {}, 'video') }}>Fail test video</button>
    </section>
    <output aria-label="Analytics test results">Tag loads: {loads}; events: {calls.length}</output>
    <pre aria-label="Recorded events">{JSON.stringify(calls, null, 2)}</pre>
    <EditorAnalyticsConsentPrompt visible />
  </main>
}

createRoot(document.getElementById('app')!).render(<Acceptance />)
