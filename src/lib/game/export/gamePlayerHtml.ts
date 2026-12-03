import type { GamePackageManifest } from './packageFormat'

/** Static entry point without inline executable code. A relative bundle and
 * content manifest allow the same package to load at any HTTP subpath. */
export function gamePlayerHtml(manifest: GamePackageManifest): string {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' data: blob:; style-src 'unsafe-inline'; object-src 'none'; base-uri 'none'">
<title>Chorono Game</title>
<style>
html{color-scheme:dark}body{margin:0;background:#10151e;color:#edf2f9;font:15px system-ui,sans-serif}
[hidden]{display:none!important}
main{max-width:1100px;margin:auto;padding:1rem;display:grid;gap:.75rem}
h1,p{margin:0}h1{font-size:1.2rem}canvas{width:100%;max-height:68vh;object-fit:contain;background:#171f2d;outline-offset:3px}
canvas[data-game-display]{height:68vh;object-fit:fill}
#controls{display:flex;align-items:center;flex-wrap:wrap;gap:.35rem}
button{font:inherit;color:inherit;background:#26364c;border:1px solid #557092;border-radius:.35rem;padding:.55rem .8rem;min-height:44px;touch-action:none}
button:focus-visible,canvas:focus-visible{outline:2px solid #acddff}button:disabled{opacity:.5}
</style></head><body><main>
<h1 id="title">Chorono Game</h1>
<p id="status" role="status" aria-live="polite">Loading game…</p>
<canvas id="viewport" tabindex="0" aria-label="Game viewport" hidden></canvas>
<div id="controls" hidden>
<button id="start" type="button">Start</button>
<button id="continue" type="button" hidden>Continue</button>
<button id="save" type="button" disabled>Save checkpoint</button>
<button type="button" data-move="0,-1" aria-label="Move up">↑</button>
<button type="button" data-move="-1,0" aria-label="Move left">←</button>
<button type="button" data-move="0,1" aria-label="Move down">↓</button>
<button type="button" data-move="1,0" aria-label="Move right">→</button>
<button id="interact" type="button">Interact</button>
</div>
<p id="help" hidden>Move with WASD or arrow keys. Press E to interact.</p>
</main><script type="module" src="./game.js" integrity="${manifest.runtimeIntegrity}"></script></body></html>`
}
