import { execFileSync } from 'node:child_process'

/**
 * Verify a macOS release file against Apple's Developer ID Application certificate chain
 * and the product's authored signing identifier. Nested code is verified for app bundles.
 * The caller supplies the absolute artifact path and a trusted identifier. Throws when
 * codesign cannot open the artifact or the signature fails verification.
 */
export function verifyDeveloperId(path, identifier) {
  const options = ['--verify', '--strict']
  if (path.endsWith('.app')) options.push('--deep')

  // The leading '=' tells codesign to parse a requirement expression instead of reading a file.
  const requirement = '=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists'
    + ' and identifier "' + identifier + '"'
  execFileSync('/usr/bin/codesign', [...options, '-R', requirement, path], { stdio: 'inherit' })
}
