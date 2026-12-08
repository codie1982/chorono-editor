(() => {
  'use strict'

  const navigation = Array.from(document.querySelectorAll('[data-design]'))
  const requested = new URLSearchParams(location.search).get('screen')
  const active = navigation.find(link => link.dataset.design === requested) || navigation[0]
  const root = document.getElementById('design-screen')
  const draw = window.GameDesigns?.[active.dataset.design]
  active.setAttribute('aria-current', 'page')
  document.getElementById('design-name').textContent = active.textContent
  document.title = active.textContent + ' · Chorono Game'
  root.dataset.design = active.dataset.design
  if (draw) draw(root, { newScreen: active.dataset.design === 'ui' && new URLSearchParams(location.search).get('new') === '1' })
  else {
    const message = document.createElement('p')
    message.className = 'design-unavailable'
    message.textContent = 'Bu arayüzün taslak dosyası yüklenemedi.'
    root.replaceChildren(message)
  }
})()
