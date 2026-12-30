#!/usr/bin/env bash
# Stage the pinned CPU SDK in the runner's temp directory. Print only its
# CMake path on stdout. An optional local archive follows the same checks.
set -euo pipefail
case "${RUNNER_OS:-$(uname -s)}-${RUNNER_ARCH:-$(uname -m)}" in
  macOS-ARM64|Darwin-arm64)
    name=oidn-2.5.0.arm64.macos
    digest=586142ec125de0bf5b01d3cc4c76985d4fafb0fc91e9f6562e32f3b669f86be5
    cpu=lib/libOpenImageDenoise_device_cpu.2.5.0.dylib ;;
  macOS-X64|Darwin-x86_64)
    name=oidn-2.5.0.x86_64.macos
    digest=afa810e4a184df145659a0ab140c1fd126897a529819f14e083e9c2de191ac31
    cpu=lib/libOpenImageDenoise_device_cpu.2.5.0.dylib ;;
  Linux-X64|Linux-x86_64)
    name=oidn-2.5.0.x86_64.linux
    digest=254a8355856f8cd433edb7dd832b5fb02e7157d073f7d22e331ce06533fb491f
    cpu=lib/libOpenImageDenoise_device_cpu.so.2.5.0 ;;
  Windows-X64)
    name=oidn-2.5.0.x64.windows
    digest=6ae0474ef7606d68647c1e2c2842832d6af01128ee84a523d30368a91013b707
    cpu=bin/OpenImageDenoise_device_cpu.dll ;;
  *) echo 'Unsupported OIDN runner.' >&2; exit 1 ;;
esac
temp=${RUNNER_TEMP:?}
if command -v cygpath >/dev/null; then temp=$(cygpath -u "$temp"); fi
root=$(mktemp -d "$temp/chorono-oidn.XXXXXX")
extension=tar.gz
if [[ "$name" == *.windows ]]; then extension=zip; fi
archive=${1:-"$root/$name.$extension"}
if [[ $# == 0 ]]; then
  curl --fail --location --silent --show-error --retry 3 \
    "https://github.com/RenderKit/oidn/releases/download/v2.5.0/$name.$extension" --output "$archive"
fi
if [[ "$archive" != /* ]]; then archive="$PWD/$archive"; fi
actual=$(cmake -E sha256sum "$archive")
[[ "${actual%% *}" == "$digest" ]] || { echo "Invalid checksum for $name" >&2; exit 1; }
# CMake extracts both tar.gz and ZIP, including on the Git Bash runner.
(cd "$root" && cmake -E tar xf "$archive")
test -s "$root/$name/$cpu"
test -s "$root/$name/doc/LICENSE.txt"
if command -v cygpath >/dev/null; then root=$(cygpath -m "$root"); fi
printf '%s\n' "$root/$name"
