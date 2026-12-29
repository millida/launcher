// The first script of the page, before the bundle. Tells the core that the page runs at all and hands it every error
// that comes before the interface is up: when the window stays blank, those lines go into the crash report and the
// error box (webview_health.rs, page_boot_note). Plain old syntax on purpose: it has to run where the bundle cannot.
;(function () {
  try {
    var core = window.__TAURI_INTERNALS__
    if (!core || typeof core.invoke !== 'function') return
    var left = 6
    var note = function (text) {
      if (left-- <= 0) return
      try {
        var sent = core.invoke('page_boot_note', { text: text == null ? null : String(text).slice(0, 500) })
        if (sent && sent.catch) sent.catch(function () {})
      } catch (e) {}
    }
    note(null)
    // Capture: a script or style that failed to load fires on its element and never reaches window otherwise.
    window.addEventListener('error', function (e) {
      var el = e && e.target
      if (el && el !== window && (el.src || el.href)) note('failed to load ' + (el.src || el.href))
      else note('error: ' + ((e && e.message) || '?') + ' at ' + ((e && e.filename) || '?') + ':' + ((e && e.lineno) || 0))
    }, true)
    window.addEventListener('unhandledrejection', function (e) {
      var r = e && e.reason
      note('rejection: ' + ((r && (r.stack || r.message)) || r))
    })
  } catch (e) {}
})()

try {
  var ac = JSON.parse(localStorage.getItem('m-accent') || 'null')
  if (ac) {
    var r = document.documentElement.style
    r.setProperty('--m-accent', ac.textC || ac.c)
    r.setProperty('--m-accent-hover', ac.h)
    r.setProperty('--m-accent-soft', ac.s)
    if (ac.fg) r.setProperty('--m-accent-fg', ac.fg)
    var hx = /^#?([0-9a-f]{6})$/i.exec(String(ac.c || ''))
    var rgb = ac.rgb
    if (!rgb && hx) {
      var n = parseInt(hx[1], 16)
      rgb = ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255)
    }
    if (rgb) r.setProperty('--m-accent-rgb', rgb)
    if (ac.grad) r.setProperty('--m-grad', ac.grad)
  }
} catch (e) {}
