# Standalone macOS game

On Apple silicon macOS, export a Game web package from the editor, extract the ZIP, then run:

```sh
npm run desktop:build:game -- /path/to/extracted-game /path/to/output
```

The input folder must contain exactly `index.html`, `manifest.json`, `game.js` and `game.json`. The packager verifies the web manifest's content and runtime SHA-256 values and the entry's pinned module script. It packages those same files with the repository's pinned Electron distribution. The command prints the `.app` path after publication. Each completed artifact gets a distinct output directory. These local builds are ad-hoc signed and distribution or notarization is a separate step.

The app uses its own profile keyed by the stable game ID. A sandboxed renderer loads the package from the secure `chorono-game://player` origin. The native process serves only the four prevalidated files and enforces the offline resource policy. The game runtime retains normal browser storage in that private profile. Passing Electron a separate `--user-data-dir` selects a distinct profile for testing.

Use `node --test packages/desktop/game/package.test.cjs` to check package integrity, the file allowlist and the protocol response policy without launching an app.
