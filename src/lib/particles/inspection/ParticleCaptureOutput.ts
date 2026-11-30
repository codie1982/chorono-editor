import type { ParticleCapture } from './ParticleCapture'
import type { OutputScope } from '@/lib/export/resources'

/** Build one complete diagnostic file under the caller's output lifetime. Admission covers CSV escaping/UTF-16 working copies plus the encoded Blob; disk delivery remains the host's responsibility. */
export function particleCaptureOutput(capture: ParticleCapture, format: 'json' | 'csv', scope: OutputScope): Blob {
  const bytes = Math.max(65536, capture.getStatus().bytes * 16)
  return scope.own(bytes, () => new Blob([format === 'csv' ? capture.exportCsv() : capture.exportJson()],
    { type: format === 'csv' ? 'text/csv' : 'application/json' })).value
}
