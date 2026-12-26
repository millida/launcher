// Moves what a person chose in the launcher from one window profile to the other (window_carry.rs). Runs inside the
// main window only. No network: the values go to the launcher's core and wait there on disk.
function (mode, given) {
  // Settings, accounts and builds are not here: the core keeps them on disk for every profile.
  var NAMES = [
    'm-catalog-stars', 'm-cosmetic-stars', 'm-catalog-hide', 'm-lobby-mode', 'm-lobby-oneblock', 'm-lobby-daytime', 'm-lobby-season',
    'm-recent-play', 'm-launch-window', 'm-minimize', 'm-tray-close', 'm-restore-exit', 'm-tray-hint', 'm-discord', 'm-voice-ptt',
    'm-audio-in', 'm-audio-out', 'm-audio-aec', 'm-audio-agc', 'm-call-camera', 'm-call-camera-quality', 'm-call-mic-gain', 'm-call-noise',
    'm-call-screen-quality', 'm-call-volume', 'm-party-peer-volume', 'm-party-packs', 'm-skin-source', 'm-skin-target', 'm-skin-variant',
    'm-first-skin', 'm-show-snapshots', 'm-content-sort', 'm-feed-sort', 'm-ver-sel', 'm-ver-pick', 'm-visuals-preset', 'm-host-pin',
    'm-chat-filter', 'm-chat-rules-v1', 'm-cl-side-collapsed', 'm-milli-size', 'milli-enhanced', 'm-rooms-joined', 'm-acc-order', 'm-invite-code', 'm-welcomed',
  ]
  var FAMILIES = [
    'm-outfits:', 'm-note-', 'm-ram-', 'm-last-', 'm-ver-fps:', 'm-server-mods-', 'm-server-pack-', 'm-packwiz-auto-', 'm-shared-', 'm-skip-',
    'milli-diary:', 'millida.mapWorld.',
  ]
  var LISTS = /^(m-catalog-stars|m-cosmetic-stars|m-outfits:)/
  var ONCE = 'm-carry-at'
  var LONGEST = 200000

  function ours(key) {
    return NAMES.indexOf(key) >= 0 || FAMILIES.some(function (f) { return key.indexOf(f) === 0 })
  }
  function parsed(text) {
    try { return JSON.parse(text) } catch (e) { return null }
  }
  function nameOf(row) {
    if (!row || typeof row !== 'object') return JSON.stringify(row)
    return row.card && row.card.slug ? row.section + ':' + row.card.slug : row.id || JSON.stringify(row)
  }
  /** The value this profile has stays; favourites and outfits get the rows it does not have. */
  function joined(key, mine, other) {
    if (mine === null) return other
    if (!LISTS.test(key)) return mine
    var a = parsed(mine), b = parsed(other)
    if (!Array.isArray(a) || !Array.isArray(b)) return mine
    var known = a.map(nameOf)
    var more = b.filter(function (row) { return known.indexOf(nameOf(row)) < 0 })
    return more.length ? JSON.stringify(a.concat(more)) : mine
  }

  if (mode === 'give') {
    var out = {}
    for (var i = 0; i < localStorage.length; i++) {
      var key = localStorage.key(i)
      var value = key && ours(key) ? localStorage.getItem(key) : null
      if (value !== null && value.length <= LONGEST) out[key] = value
    }
    return out
  }
  // Every load of the window runs this, a reload included; the hand-over is done once.
  if (localStorage.getItem(ONCE) === String(given.at)) return null
  Object.keys(given.data).forEach(function (key) {
    if (!ours(key)) return
    var mine = localStorage.getItem(key)
    var next = joined(key, mine, given.data[key])
    if (next !== mine) localStorage.setItem(key, next)
  })
  localStorage.setItem(ONCE, String(given.at))
  return null
}
