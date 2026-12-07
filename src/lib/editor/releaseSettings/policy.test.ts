import { describe, expect, it } from 'vitest'
import { defaultReleaseSettings, releaseFlags, requiredDesktopUpdate } from './policy'

describe('desktop required update policy', () => {
  const active = { ...defaultReleaseSettings, [releaseFlags.force]: 'true',
    [releaseFlags.minimum]: '0.6.1', [releaseFlags.website]: 'https://www.chorono.com/download' }

  it('is off by default and gates only versions below an explicit minimum', () => {
    expect(requiredDesktopUpdate(defaultReleaseSettings, '0.6.0')).toBeNull()
    expect(requiredDesktopUpdate(active, '0.6.0')).toEqual({ minimumVersion: '0.6.1', url: 'https://www.chorono.com/download' })
    expect(requiredDesktopUpdate(active, '0.6.1')).toBeNull()
    expect(requiredDesktopUpdate(active, '0.7.0')).toBeNull()
  })

  it('fails open for malformed thresholds and unsafe destinations', () => {
    expect(requiredDesktopUpdate({ ...active, [releaseFlags.minimum]: '' }, '0.6.0')).toBeNull()
    for (const website of ['javascript:alert(1)', 'http://www.chorono.com/', 'https://www.chorono.com.example/', 'https://other.example/']) {
      expect(requiredDesktopUpdate({ ...active, [releaseFlags.website]: website }, '0.6.0')).toBeNull()
    }
  })
})
