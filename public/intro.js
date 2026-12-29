// The opening of the launcher: a film over the boot layer, once per start, while the interface loads under it.
// Plain old syntax and no bundle on purpose: it begins with the first paint. lib/boot.ts asks it when the layer may go.
// Any trouble (no codec, no file, playback refused) ends it quietly: the layer stays the plain one with the logo.
;(function () {
  /** A sound of its own, longer than the film: it plays on over the lobby and dies away by itself. '' - the sound inside the film. */
  var SOUND = 'sound.m4a'
  /** The music of the lobby waits for the sound no longer than this. */
  var SOUND_MS = 9000
  var FILM_MS = 3500
  /** The word is in place at 2.70 s; the logo then stands still for a whole second, and the lobby comes through. */
  var LEAVE_MS = 3700
  /** No first frame by then: the machine will not play it in time. */
  var START_MS = 1500
  var STILL_MS = 500
  var boot = document.getElementById('boot')
  // The copy an update has just opened goes on with its screen (boot.js), not with the film.
  var root = document.documentElement
  if (!boot || (root && root.getAttribute && root.getAttribute('data-upd'))) return
  var waiting = []
  var over = false
  var end = ''
  var began = 0
  var video = null
  var url = ''
  var voice = null
  var voiceUrl = ''
  var silent = false
  var listening = []
  var timers = []
  var now = function () { return window.performance ? performance.now() : Date.now() }
  var later = function (fn, ms) { timers.push(setTimeout(fn, ms)) }

  function finish(why) {
    if (over) return
    over = true
    end = why
    document.removeEventListener('keydown', press, true)
    boot.removeEventListener('pointerdown', press)
    for (var i = 0; i < timers.length; i++) clearTimeout(timers[i])
    var list = waiting
    waiting = []
    for (var j = 0; j < list.length; j++) list[j]()
  }
  /** Nothing sounds any more: the music may start. */
  function quiet() {
    if (silent) return
    silent = true
    if (voiceUrl) URL.revokeObjectURL(voiceUrl)
    voice = null
    voiceUrl = ''
    var list = listening
    listening = []
    for (var i = 0; i < list.length; i++) list[i]()
  }
  /** The film cannot be shown: back to the plain logo. */
  function drop(why) {
    if (over) return
    boot.className = boot.className.replace(/\s*has-film/, '')
    if (video && video.parentNode) video.parentNode.removeChild(video)
    if (voice) voice.pause()
    clean()
    quiet()
    finish(why)
  }
  /** The layer is gone. A sound of its own plays on; the sound inside the film ends with it. */
  function clean() {
    if (!voice) quiet()
    if (video) {
      try {
        video.pause()
        video.removeAttribute('src')
        video.load()
      } catch (e) {}
    }
    video = null
    if (url) URL.revokeObjectURL(url)
    url = ''
  }
  function press(e) {
    if (e && e.type === 'keydown' && (e.ctrlKey || e.metaKey || e.altKey)) return
    hush()
    finish('skipped')
  }
  /** Skipped: the sound does not break off with a click. */
  function hush() {
    var v = voice || video
    if (!v || v.muted) return quiet()
    var from = v.volume
    var n = 0
    var id = setInterval(function () {
      n++
      v.volume = Math.max(0, from * (1 - n / 15))
      if (n < 15) return
      clearInterval(id)
      v.muted = true
      if (v === voice) v.pause()
      quiet()
    }, 20)
  }

  window.__intro = {
    /** Calls back when the layer may go: the logo has come to rest, the person has skipped it, or there is no film. */
    whenOver: function (cb) { if (over) cb(); else waiting.push(cb) },
    /** Calls back when the sound of the film has died away. */
    whenQuiet: function (cb) { if (silent) cb(); else listening.push(cb) },
    /** How it ended and when: played, skipped, still, off, or the trouble. */
    report: function () { return { end: end, began: Math.round(began) } },
    clean: clean,
    stop: function () { drop('update') }
  }

  var read = function (key) { try { return localStorage.getItem(key) } catch (e) { return null } }
  function wanted() {
    if (location.hash.indexOf('overlay') >= 0) return 'overlay'
    if (window.__MILLIDA_REOPENED__) return 'reopened'
    try {
      // The page of a running launcher was only reloaded.
      if (sessionStorage.getItem('m-intro')) return 'reloaded'
      sessionStorage.setItem('m-intro', '1')
    } catch (e) {}
    if (document.hidden) return 'hidden'
    try {
      var promo = JSON.parse(read('m-promo') || '{}')
      if (promo && promo.intro === false) return 'off'
    } catch (e) {}
    return ''
  }
  var no = wanted()
  if (no) { quiet(); return finish(no) }

  document.addEventListener('keydown', press, true)
  boot.addEventListener('pointerdown', press)
  boot.className += ' has-film'

  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var still = new Image()
    still.onload = function () { boot.appendChild(still); began = now(); later(function () { finish('still') }, STILL_MS) }
    still.onerror = function () { drop('no-still') }
    still.id = 'boot-film'
    still.alt = ''
    still.src = '/intro/last.webp'
    return quiet()
  }

  var v = document.createElement('video')
  // Windows without the media pack and old Linux have no H.264.
  var file = v.canPlayType && v.canPlayType('video/mp4; codecs="avc1.640028, mp4a.40.2"') ? 'intro.mp4' : v.canPlayType && v.canPlayType('video/webm; codecs="vp9, opus"') ? 'intro.webm' : ''
  if (!file || !window.fetch) return drop('no-codec')
  video = v
  v.id = 'boot-film'
  v.setAttribute('playsinline', '')
  v.preload = 'auto'
  // The same switch as every sound of the launcher (lib/soundPrefs.ts).
  var mode = read('m-sound-mode') || (read('m-sound') === '0' ? 'off' : read('m-sound-ui') === '0' || read('m-ui-sfx') === '0' ? 'notify' : 'all')
  var level = parseInt(read('m-sound-vol') || '60', 10)
  v.muted = mode !== 'all' || !(level > 0)
  v.volume = Math.max(0, Math.min(1, (level >= 0 ? level : 60) / 100))
  v.onplaying = function () {
    if (began || over) return
    began = now()
    if (voice) speak()
    else if (v.muted) quiet()
    later(function () { finish('played') }, LEAVE_MS)
  }
  v.onerror = function () { drop('error') }
  later(function () { if (!began) drop('late') }, START_MS)
  // Whatever happens, the launcher opens.
  later(function () { finish('stuck') }, START_MS + FILM_MS + 500)
  boot.appendChild(v)
  setTimeout(quiet, SOUND_MS)
  /** Starts with the first frame. Not allowed without a click - the film goes silent, as with its own sound. */
  function speak() {
    var a = voice
    a.onended = quiet
    a.onerror = quiet
    var p = a.play()
    if (p && p.catch) p.catch(quiet)
  }
  var blobOf = function (path) {
    return fetch('/intro/' + path).then(function (r) {
      if (!r.ok) throw new Error('intro ' + r.status)
      return r.blob()
    })
  }
  var play = function () {
    var p = v.play()
    if (p && p.catch) p.catch(function () {
      if (over || v.muted) return drop('refused')
      // Sound without a click is not allowed here: the picture still is.
      v.muted = true
      var q = v.play()
      if (q && q.catch) q.catch(function () { drop('refused') })
    })
  }
  // Through a blob: the embedded files are not served by ranges, and WebKit does not play such an address.
  // No sound of its own has come - the one inside the film plays.
  var track = SOUND && !v.muted && file === 'intro.mp4' ? blobOf(SOUND).catch(function () { return null }) : Promise.resolve(null)
  Promise.all([blobOf(file), track]).then(function (got) {
    var b = got[0]
    if (over || !video) return
    if (got[1]) {
      voiceUrl = URL.createObjectURL(got[1])
      voice = new Audio(voiceUrl)
      voice.volume = v.volume
      v.muted = true
    }
    url = URL.createObjectURL(b.type ? b : new Blob([b], { type: file === 'intro.mp4' ? 'video/mp4' : 'video/webm' }))
    v.src = url
    play()
  }).catch(function () { drop('no-file') })
})()
