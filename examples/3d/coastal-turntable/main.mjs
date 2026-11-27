import { createScene } from './scene.mjs'
import { createTurntable, dialDegrees, STEP_DEGREES } from './turntable.mjs'

const canvas = document.querySelector('#radar')
const dial = document.querySelector('#dial')
const angle = document.querySelector('#angle')
const message = document.querySelector('#stage-message')
const status = document.querySelector('#turn-status')
const buttons = document.querySelectorAll('[data-turn]')
document.querySelector('#turn-step').textContent = `${STEP_DEGREES}°`

/** Connect the two accessible HTML controls to the WebGL pose and dial.
 * Initialization failure leaves controls disabled and reports it in the stage.
 * Page-cache navigation retains the view and its current pose. */
function mount() {
  let view
  try {
    view = createScene(canvas)
  } catch (error) {
    message.textContent = '3D sahne açılamadı. WebGL 2 destekleyen bir tarayıcıyla tekrar dene.'
    console.error(error)
    return
  }

  const turntable = createTurntable({
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)'),
    render(value) {
      view.render(value)
      const degrees = dialDegrees(value)
      dial.style.setProperty('--turn', String(degrees / 360))
      angle.value = `${String(degrees).padStart(3, '0')}°`
    },
    settled(degrees) {
      status.textContent = `Dönüş açısı ${degrees} derece.`
    },
  })

  const listeners = new AbortController()
  const { signal } = listeners
  message.hidden = true
  for (const button of buttons) {
    button.disabled = false
    button.addEventListener('click', () => turntable.turn(Number(button.dataset.turn)), { signal })
  }

  window.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    if (!event.repeat) turntable.turn(event.key === 'ArrowLeft' ? -1 : 1)
  }, { signal })

  window.addEventListener('pagehide', event => {
    if (event.persisted) return
    listeners.abort()
    turntable.dispose()
    view.dispose()
  }, { signal })
}

mount()
