#!/usr/bin/env bash
# Prepare the verified OIDN CPU SDK in the CI runner's temporary directory.
# Optional first argument is an already downloaded archive for local checks.
set -euo pipefail
[[ "$(uname -s)" == Darwin && "$(uname -m)" == arm64 ]] || { echo "Expected Apple arm64" >&2; exit 1; }
root=$(mktemp -d "${RUNNER_TEMP:?}/chorono-oidn.XXXXXX")
name=oidn-2.5.0.arm64.macos
archive=${1:-"$root/$name.tar.gz"}
if [[ $# == 0 ]]; then
  curl --fail --location --silent --show-error --retry 3 \
    "https://github.com/RenderKit/oidn/releases/download/v2.5.0/$name.tar.gz" --output "$archive"
fi
printf '%s  %s\n' '586142ec125de0bf5b01d3cc4c76985d4fafb0fc91e9f6562e32f3b669f86be5' "$archive" | shasum -a 256 -c - >&2
tar -xzf "$archive" -C "$root"
test -f "$root/$name/lib/libOpenImageDenoise_device_cpu.2.5.0.dylib"
printf '%s\n' "$root/$name"
