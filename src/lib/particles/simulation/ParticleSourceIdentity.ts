import { hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'

/** Versioned change detector for a compiled graph plus its exact scene dependency snapshot; not a cryptographic file checksum. */
export function evaluatedParticleSourceHash(programHash: string, dependencyHash: string): string {
  return hashCanonicalRecords('particle-evaluated-source-v1', [programHash, dependencyHash])
}
