import type { GamePackageManifest } from './packageFormat'

/** Static entry point without inline executable code. A relative bundle and
 * content manifest allow the same package to load at any HTTP subpath. */
export function gamePlayerHtml(manifest: GamePackageManifest): string {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' data: blob:; style-src 'unsafe-inline'; object-src 'none'; base-uri 'none'">
<title>Chorono Game</title>
<style>
html{color-scheme:dark}body{margin:0;background:#10151e;color:#edf2f9;font:15px system-ui,sans-serif}
[hidden]{display:none!important}
main{max-width:1100px;margin:auto;padding:1rem;display:grid;gap:.75rem}
h1,p{margin:0}h1{font-size:1.2rem}canvas{display:block;width:100%;max-height:68vh;object-fit:contain;background:#171f2d;outline-offset:3px}
canvas[data-game-display]{height:68vh;object-fit:fill}
#viewport-frame{position:relative}
#ui-screen-controls{position:absolute;inset:0;pointer-events:none}
#ui-screen-controls[data-game-ui-controls=pause],#ui-screen-controls[data-game-ui-controls=main-menu],
#ui-screen-controls[data-game-ui-controls=loading],#ui-screen-controls[data-game-ui-controls=result]{pointer-events:auto}
#ui-screen-controls>button{position:absolute;min-height:0;min-width:0;padding:0;border:0;border-radius:0;background:transparent;pointer-events:auto;touch-action:manipulation}
#ui-screen-controls>button:focus-visible{outline-offset:-2px}
.screen-reader-only{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
#controls,#touch-controls,#checkpoint-controls,#flow-controls{display:flex;align-items:center;flex-wrap:wrap;gap:.35rem}
#checkpoint-controls label{display:flex;align-items:center;gap:.45rem}
#checkpoint-detail{margin-inline:.25rem;color:#b7c9de}
button,select{font:inherit;color:inherit;background:#26364c;border:1px solid #557092;border-radius:.35rem;padding:.55rem .8rem;min-height:44px}
button{touch-action:none}
button:focus-visible,select:focus-visible,canvas:focus-visible{outline:2px solid #acddff}button:disabled,select:disabled{opacity:.5}
</style></head><body><main>
<h1 id="title">Chorono Game</h1>
<p id="status" role="status" aria-live="polite">Loading game…</p>
<div id="viewport-frame" hidden>
<canvas id="viewport" tabindex="0" aria-label="Game viewport" aria-describedby="help" hidden></canvas>
<div id="ui-screen-controls"></div>
</div>
<meter id="hud-health" class="screen-reader-only" min="0" max="100" hidden></meter>
<div id="controls" hidden>
<button id="start" type="button">Start</button>
<button id="continue" type="button" hidden>Continue</button>
<button id="save" type="button" disabled>Save checkpoint</button>
<button id="pause-playback" type="button" hidden>Pause</button>
<div id="flow-controls" role="group" aria-label="Game Flow" hidden>
<button id="cancel-load" type="button" hidden>Cancel loading</button>
<button id="retry-game" type="button" hidden>Retry</button>
<button id="return-main-menu" type="button" hidden>Main Menu</button>
</div>
<div id="touch-controls" role="group" aria-label="Touch controls">
<button type="button" data-move="0,-1" aria-label="Move up">↑</button>
<button type="button" data-move="-1,0" aria-label="Move left">←</button>
<button type="button" data-move="0,1" aria-label="Move down">↓</button>
<button type="button" data-move="1,0" aria-label="Move right">→</button>
<button id="jump" type="button" hidden disabled>Jump</button>
<button id="interact" type="button">Interact</button>
<button id="touch-pause" type="button" hidden aria-label="Pause with touch">Menu</button>
</div>
</div>
<div id="checkpoint-controls" role="group" aria-label="Checkpoints" hidden>
<label>Checkpoint slot <select id="checkpoint-slot" aria-describedby="checkpoint-detail"></select></label>
<button id="recover-checkpoint" type="button" hidden>Recover Previous</button>
<span id="checkpoint-detail" aria-live="polite"></span>
</div>
<p id="help" hidden>Move with WASD or arrow keys. Press E to interact.</p>
</main><script type="module" src="./game.js" integrity="${manifest.runtimeIntegrity}"></script></body></html>`
}
