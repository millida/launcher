import { isLinuxDesktop, webkit } from '../lib/linuxWebkit'
import { sharedAudio } from '../lib/audioHub'
import { MUSIC_SRC } from '../lib/festiveMusic'
import { create } from 'zustand'
import { listenWindowVisibility } from '../ipc/events'
import { showToast, useUi } from './ui'
import { introQuiet } from '../lib/boot'
import { hydratePrefs, readPref, writePref } from '../lib/prefs'
import { hasTauri } from '../ipc/tauri'
import { convertFileSrc, mainWindowVisible, musicAdd, musicRemove, musicTracks, openMusicFolder } from '../ipc/commands'
import { MAX_LINKS, SERVICE_NAME, parseMusicLink, restoreLinks, type MusicLink } from '../lib/musicLinks'
import type { EmbedHooks, EmbedNow } from '../lib/musicEmbed'
import { t } from '../i18n'
import { ensureMedia, mediaUrl } from '../lib/media'
import { awakeInterval } from '../lib/renderGate'

const DEFAULT_LEVEL = 5

function storedLevel(): number {
  const v = parseInt(readPref('m-mus-vol', String(DEFAULT_LEVEL)), 10)
  return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : DEFAULT_LEVEL
}

const storedMuted = () => readPref('m-mus-muted', '0') === '1'

/// Музыка начинает играть сама только по выбору игрока: включил «Музыку при запуске» или сам запускал радио
/// и не ставил на паузу. Без выбора лаунчер молчит до первого нажатия «играть».
export function autostartChosen(auto: string, play: string): boolean {
  return auto === '1' || (auto !== '0' && play === '1')
}

export const musicAutostartOn = () => autostartChosen(readPref('m-mus-auto', ''), readPref('m-mus-play', ''))

/// Выбранный автозапуск уступает паузе, которую игрок нажал сам.
const storedPlaying = () => readPref('m-mus-play', '1') !== '0'

const storedRadio = () => readPref('m-mus-radio', '1') !== '0'

// One address per setting: the core caps a stored value at 256 bytes, a list
// of addresses in one value would not fit.
const LINK_SLOTS = ['m-mus-link-0', 'm-mus-link-1', 'm-mus-link-2', 'm-mus-link-3', 'm-mus-link-4', 'm-mus-link-5', 'm-mus-link-6', 'm-mus-link-7'] as const

const storedLinks = () => restoreLinks(LINK_SLOTS.map((k) => readPref(k, '')).filter(Boolean))

const saveLinks = (links: MusicLink[]) => LINK_SLOTS.forEach((k, i) => writePref(k, links[i]?.url || ''))

export interface Track {
  src: string
  title: string
  author?: string
  /** Лицензия и страница трека — для экрана «Авторы музыки» (CC BY требует указать автора). */
  license?: 'CC0 1.0' | 'CC BY 4.0'
  url?: string
  /** Имя файла в папке music — есть только у своих треков игрока. */
  file?: string
  /** Имя в media/manifest.json: трек радио качается ядром при первом обращении (src — только его опознавательный знак). */
  media?: string
  /** Плейлист по ссылке: играет встроенный плеер сервиса, а не наш audio. */
  link?: MusicLink
}

const SKIFF = 'https://ericskiff.com/music/'
const PPEAK = 'https://opengameart.org/content/free-action-chiptune-music-pack'
const JUNKALA = 'https://opengameart.org/content/5-chiptunes-action'
const ZANE = 'https://opengameart.org/content/starlight-city-loop-included'

/**
 * Радио Millida: чиптюн 115–160 BPM, мажор, громкость выровнена до −18 LUFS.
 * Первым идёт «Первый блок» (своя тема Millida) — с него радио начинает, когда игрок
 * его включил (само оно не стартует). Откуда треки и почему они — docs/MUSIC.md.
 */
export const RADIO: Track[] = [
  { src: '/music/m1-first-block.mp3', media: 'music/m1-first-block.mp3', title: 'Первый блок', author: 'Millida' },
  { src: '/music/m2-gold-hour.mp3', media: 'music/m2-gold-hour.mp3', title: 'Золотой час', author: 'Millida' },
  { src: '/music/m3-edge.mp3', media: 'music/m3-edge.mp3', title: 'Грань', author: 'Millida' },
  { src: '/music/m5-platformer.mp3', media: 'music/m5-platformer.mp3', title: 'Платформер', author: 'Millida' },
  { src: '/music/m6-desktop.mp3', media: 'music/m6-desktop.mp3', title: 'Рабочий стол', author: 'Millida' },
  { src: '/music/m7-cursor.mp3', media: 'music/m7-cursor.mp3', title: 'Курсор', author: 'Millida' },
  { src: '/music/01-starlight-city.mp3', media: 'music/01-starlight-city.mp3', title: 'Starlight City', author: 'Zane Little', license: 'CC0 1.0', url: ZANE },
  { src: '/music/02-chibi-ninja.mp3', media: 'music/02-chibi-ninja.mp3', title: 'Chibi Ninja', author: 'Eric Skiff', license: 'CC BY 4.0', url: SKIFF },
  { src: '/music/03-secret-base.mp3', media: 'music/03-secret-base.mp3', title: 'Secret Base', author: 'PPEAK', license: 'CC BY 4.0', url: PPEAK },
  { src: '/music/04-jumpshot.mp3', media: 'music/04-jumpshot.mp3', title: 'Jumpshot', author: 'Eric Skiff', license: 'CC BY 4.0', url: SKIFF },
  { src: '/music/05-level-2.mp3', media: 'music/05-level-2.mp3', title: 'Level 2', author: 'Juhani Junkala', license: 'CC0 1.0', url: JUNKALA },
  { src: '/music/06-hhavok.mp3', media: 'music/06-hhavok.mp3', title: 'HHavok', author: 'Eric Skiff', license: 'CC BY 4.0', url: SKIFF },
  { src: '/music/07-dizzy-spells.mp3', media: 'music/07-dizzy-spells.mp3', title: 'A Night Of Dizzy Spells', author: 'Eric Skiff', license: 'CC BY 4.0', url: SKIFF },
]

// Файлы лежат в media/music: внутри сборки или (MEDIA_REMOTE=1) на CDN, откуда их качает ядро при первом
// обращении (media/manifest.json, src/lib/media.ts); сборка без медиа (чистый checkout) должна собираться —
// флаг ставит vite.config.ts.
// typeof: тесты без vite (bun test) не знают этой константы — тогда считаем, что медиа в сборке нет.
const BUNDLED: Track[] = typeof __HAS_BUNDLED_MUSIC__ !== 'undefined' && __HAS_BUNDLED_MUSIC__ ? RADIO : []

/**
 * Свои треки игрока из папки music. Музыку Minecraft (C418, Lena Raine) радио
 * само не подмешивает: она спокойная и растворяла энергию лобби (docs/MUSIC.md,
 * 24.09.2026); команда ядра download_mc_music осталась, но не вызывается.
 */
async function loadOwn(): Promise<Track[]> {
  if (!hasTauri()) return []
  const list = await musicTracks()
  return list.map((track) => ({ src: convertFileSrc(track.path), title: track.title, author: t('Своя музыка'), file: track.file }))
}

const linkTrack = (link: MusicLink): Track => ({ src: link.url, title: link.title, author: SERVICE_NAME[link.service], link })

/**
 * Сезонный трек: новогодняя тема ставит <html data-season-track="/music/…">, и он встаёт вместо радио Millida
 * в этот же плеер — пауза, громкость и «без звука» у него общие с радио (владелец 29.11: «музыка должна быть
 * вместо обычного саундтрека, а я не могу её выключить»). Атрибут, а не импорт: слой темы грузится отдельно.
 */
const SEASON_ATTR = 'data-season-track'
function seasonTrack(): Track | null {
  const src = globalThis.document?.documentElement?.getAttribute?.(SEASON_ATTR)
  return src ? { src, title: 'Бубенцы', author: 'Millida' } : null
}

const radioTracks = (): Track[] => {
  const season = seasonTrack()
  return season ? [season] : BUNDLED
}

const playlist = (radio: boolean, own: Track[], links: MusicLink[]) => [...(radio ? radioTracks() : []), ...own, ...links.map(linkTrack)]

interface MusicState {
  level: number
  muted: boolean
  tracks: Track[]
  /** Встроенное радио Millida в плейлисте. Выключено — играют только свои треки. */
  radio: boolean
  own: Track[]
  links: MusicLink[]
  /** Что сейчас играет плейлист по ссылке: название приходит от плеера сервиса. */
  now: EmbedNow | null
  /** Плейлист собран хотя бы раз: пустой список до этого — «загружается», после — «нет треков». */
  loaded: boolean
  index: number
  playing: boolean
  /** Остался для совместимости: Play.tsx закрывает им старый поповер. Радио поповера не имеет. */
  open: boolean
  setOpen: (v: boolean) => void
  setVolume: (v: number) => void
  toggleMute: () => void
  togglePlay: () => void
  /** Радио: один тумблер. Включает с того места, где плейлист остановился. */
  toggleRadio: () => void
  next: () => void
  prev: () => void
  play: (index: number) => void
  setRadio: (on: boolean) => void
  refreshOwn: () => Promise<void>
  addOwn: () => Promise<void>
  removeOwn: (file: string) => Promise<void>
  /** Ложь — ссылку не взяли, причина уже показана. */
  addLink: (raw: string) => boolean
  removeLink: (key: string) => void
  openFolder: () => void
}

// The player lives outside the React tree so navigation cannot unmount audio.
let audio: HTMLAudioElement | null = null
let started = false

const FADE_MS = 900
const FADE_QUICK_MS = 180
const FADE_STEP_MS = 40

let decodedSeason: AudioBuffer | null = null
let decodingSeason: Promise<AudioBuffer> | null = null
let seasonOutput: { gain: GainNode; stop: () => void; at: () => number } | null = null
let playbackId = 0
let seasonRequested = false

function stopSeason() {
  seasonOutput?.stop()
  seasonOutput = null
}

async function playSeason(id: number) {
  const ctx = sharedAudio.context()
  if (!ctx) throw new Error('Web Audio unavailable')
  if (ctx.state !== 'running') await ctx.resume()
  if (!decodedSeason) {
    decodingSeason ??= fetch(MUSIC_SRC).then(async (response) => {
      if (!response.ok) throw new Error('HTTP ' + response.status)
      return ctx.decodeAudioData(await response.arrayBuffer())
    }).finally(() => { decodingSeason = null })
    decodedSeason = await decodingSeason
  }
  if (id !== playbackId) return
  const source = ctx.createBufferSource()
  const gain = ctx.createGain()
  source.buffer = decodedSeason
  source.connect(gain)
  gain.connect(ctx.destination)
  gain.gain.value = clamp01(useMusic.getState().level / 100)
  source.start()
  const began = ctx.currentTime
  const release = sharedAudio.lease()
  source.onended = () => {
    stopSeason()
    useMusic.getState().next()
  }
  seasonOutput = {
    gain,
    at: () => ctx.currentTime - began,
    stop() {
      source.onended = null
      source.stop()
      gain.disconnect()
      release()
    },
  }
}

function startSeason(allowMediaFallback = false) {
  const id = ++playbackId
  clearFade()
  seasonRequested = false
  audio?.pause()
  void playSeason(id).catch((e: unknown) => {
    if (id !== playbackId) return
    if (allowMediaFallback) {
      decodedSeason = null
      apply(0, true)
      return
    }
    console.warn('[music] seasonal track failed', e)
    useMusic.setState({ playing: false })
  })
}

const getAudio = () => {
  if (!audio) {
    audio = new Audio()
    audio.addEventListener('error', () => {
      const s = useMusic.getState()
      if (seasonRequested && audio?.error?.code === 4 && absoluteSrc(audio.src) === absoluteSrc(MUSIC_SRC) && s.tracks[s.index]?.src === MUSIC_SRC
        && s.playing && !s.muted && s.level > 0 && !seasonOutput) startSeason()
    })
    audio.addEventListener('ended', () => useMusic.getState().next())
  }
  return audio
}

const blobSrc = new Map<string, string>()
const blobTried = new Set<string>()

const absoluteSrc = (src: string) => new URL(src, location.href).href

const playableSrc = (src: string) => blobSrc.get(absoluteSrc(src)) ?? src

const isUnsupportedSource = (e: unknown) => e instanceof DOMException && e.name === 'NotSupportedError'

function retryAsBlob(href: string): boolean {
  if (!href || href.startsWith('blob:') || blobTried.has(href)) return false
  blobTried.add(href)
  fetch(href)
    .then((r) => {
      if (!r.ok) throw new Error('HTTP ' + r.status)
      return r.blob()
    })
    .then((b) => {
      blobSrc.set(href, URL.createObjectURL(b))
      apply(FADE_MS)
    })
    .catch((e: unknown) => {
      console.warn('[music] track did not load', e)
      useMusic.setState({ playing: false })
    })
  return true
}

/** Чем сейчас играет музыка: по ним считает такт герой лобби (motion/pet/musicClock). */
export const sounding = () => ({ audio, season: seasonOutput })

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

let fadeTimer: ReturnType<typeof setInterval> | null = null

function clearFade() {
  if (fadeTimer === null) return
  clearInterval(fadeTimer)
  fadeTimer = null
}

function fadeTo(to: number, ms: number, after?: () => void) {
  clearFade()
  const a = getAudio()
  const from = a.volume
  if (ms <= 0 || Math.abs(to - from) < 0.01) {
    a.volume = to
    if (after) after()
    return
  }
  const start = Date.now()
  fadeTimer = awakeInterval(() => {
    const p = Math.min(1, (Date.now() - start) / ms)
    a.volume = clamp01(from + (to - from) * p)
    if (p < 1) return
    clearFade()
    if (after) after()
  }, FADE_STEP_MS)
}

/** Плеер YouTube и SoundCloud: нужен только тем, кто добавил свою ссылку, поэтому в старт не входит. */
let embed: typeof import('../lib/musicEmbed') | null = null
const embedKey = () => embed?.embedKey() ?? null
const embedPause = () => embed?.embedPause()

const embedHooks: EmbedHooks = {
  onNow: (now) => useMusic.setState({ now }),
  onEnded: () => useMusic.getState().next(),
  onError: (text) => {
    showToast(text, 'error')
    const s = useMusic.getState()
    if (s.tracks.length > 1) s.next()
    else setPlaying(false, 0)
  },
}

function dropEmbed() {
  if (embedKey() === null) return
  embed?.embedStop()
  useMusic.setState({ now: null })
}

function applyLink(link: MusicLink) {
  const s = useMusic.getState()
  const a = getAudio()
  clearFade()
  if (!a.paused) a.pause()
  if (embedKey() !== link.key) useMusic.setState({ now: null })
  if (!s.playing || s.muted || s.level <= 0) return embedPause()
  if (embed) return embed.embedPlay(link, s.level, embedHooks)
  void import('../lib/musicEmbed').then((m) => {
    embed = m
    // Пока плеер грузился, могли переключить трек или выключить музыку.
    const { tracks, index } = useMusic.getState()
    if (tracks[index]?.link?.key === link.key) applyLink(link)
  })
}

let wroteWaiting = false

function waitForTrack(cur: Track, want: boolean) {
  if (!cur.media || !want) return
  if (!wroteWaiting) {
    wroteWaiting = true
    showToast(t('Радио ещё загружается'))
  }
  void ensureMedia([cur.media]).then(() => {
    const s = useMusic.getState()
    const now = s.tracks[s.index]
    if (now && now.src === cur.src && mediaUrl(cur.media as string)) apply(FADE_MS)
  })
}

/// Следующий трек качается заранее, пока играет этот: к его началу он уже в кэше.
function prefetchNext() {
  const { tracks, index } = useMusic.getState()
  const next = tracks[(index + 1) % Math.max(tracks.length, 1)]
  if (next && next.media && next !== tracks[index]) void ensureMedia([next.media])
}

function apply(fadeMs = 0, mediaOnly = false) {
  const s = useMusic.getState()
  const a = getAudio()
  const cur = s.tracks[s.index]
  const vol = s.muted ? 0 : clamp01(s.level / 100)
  const id = ++playbackId
  seasonRequested = cur?.src === MUSIC_SRC && s.playing && vol > 0
  const preferDecoded = !mediaOnly && isLinuxDesktop() && webkit()
  if (seasonRequested && (decodedSeason || decodingSeason || preferDecoded)) {
    clearFade()
    if (!a.paused) a.pause()
    if (seasonOutput) seasonOutput.gain.gain.value = vol
    else startSeason(preferDecoded)
    return
  }
  stopSeason()
  if (!cur) {
    clearFade()
    a.pause()
    dropEmbed()
    return
  }
  if (cur.link) {
    applyLink(cur.link)
    return
  }
  dropEmbed()
  const want = s.playing && !s.muted && s.level > 0
  // Трек радио ещё не скачан: ядро качает, пока играть нечем; как только файл лёг — доигрываем с этого места.
  const rawSrc = cur.media ? mediaUrl(cur.media) : cur.src
  const playSrc = rawSrc ? playableSrc(rawSrc) : rawSrc
  if (!playSrc) {
    clearFade()
    if (!a.paused) a.pause()
    waitForTrack(cur, want)
    return
  }
  const changed = a.src !== absoluteSrc(playSrc)
  if (changed) {
    clearFade()
    a.src = playSrc
    a.currentTime = 0
    prefetchNext()
  }
  if (!want) {
    if (a.paused) {
      clearFade()
      a.volume = vol
    } else if (fadeMs > 0) {
      fadeTo(0, fadeMs, () => a.pause())
    } else {
      clearFade()
      a.pause()
      a.volume = vol
    }
    return
  }
  if (!a.paused && !changed) {
    fadeTo(vol, fadeMs)
    return
  }
  clearFade()
  a.volume = fadeMs > 0 ? 0 : vol
  a.play()
    .then(() => { if (id === playbackId) fadeTo(vol, fadeMs) })
    .catch((e: unknown) => {
      if (id !== playbackId) return
      if (cur.src === MUSIC_SRC && (isUnsupportedSource(e) || a.error?.code === 4)) return startSeason()
      a.volume = vol
      if (isUnsupportedSource(e) && retryAsBlob(a.src)) return
      useMusic.setState({ playing: false })
    })
}

// Game start and the tray both stop the music on their own. They share one flag,
// so playback comes back only when it was us who stopped it: a pause the user
// asked for is never undone by a later automatic resume.
let autoPaused = false

function setPlaying(playing: boolean, fadeMs: number) {
  autoPaused = false
  writePref('m-mus-play', playing ? '1' : '0')
  useMusic.setState({ playing })
  apply(fadeMs)
}

// The current track keeps playing when the list changes around it; a track
// that left the list hands over to the start of the new one.
function rebuild(radio: boolean, own: Track[], links: MusicLink[] = useMusic.getState().links) {
  const s = useMusic.getState()
  const cur = s.tracks[s.index]
  const tracks = playlist(radio, own, links)
  const at = cur ? tracks.findIndex((t) => t.src === cur.src) : -1
  useMusic.setState({ radio, own, links, tracks, index: Math.max(0, at), loaded: true })
  if (!tracks.length) useMusic.setState({ playing: false })
  apply(FADE_MS)
}

const emptyHint = () =>
  useMusic.getState().loaded ? t('Нет треков: включи радио Millida или добавь свою музыку') : t('Радио ещё загружается')

function autoPause(fadeMs: number) {
  if (!useMusic.getState().playing) return
  autoPaused = true
  useMusic.setState({ playing: false })
  apply(fadeMs)
}

// The launcher started by the OS sits in the tray from its first frame, and the
// hide event fires before anyone listens, so the starting state is asked for.
let windowHidden = false
let visibilityReported = false

function startVisibility(): Promise<void> {
  if (!hasTauri()) return Promise.resolve()
  return mainWindowVisible()
    .then((visible) => {
      if (!visibilityReported) windowHidden = !visible
    })
    .catch((e: unknown) => console.error('[music] window visibility', e))
}

function onWindowVisibility(visible: boolean) {
  visibilityReported = true
  windowHidden = !visible
  if (visible) resumeMusic()
  else suspendMusic()
}

function autoResume(fadeMs: number) {
  if (!autoPaused) return
  autoPaused = false
  useMusic.setState({ playing: true })
  apply(fadeMs)
}

export const useMusic = create<MusicState>((set, get) => ({
  level: storedLevel(),
  muted: storedMuted(),
  tracks: [],
  radio: storedRadio(),
  own: [],
  links: [],
  now: null,
  loaded: false,
  index: 0,
  playing: false,
  open: false,
  setOpen: (v) => set({ open: v }),
  setVolume: (v) => {
    const level = Math.max(0, Math.min(100, Math.round(v)))
    writePref('m-mus-vol', String(level))
    writePref('m-mus-muted', '0')
    set({ level, muted: false })
    apply()
  },
  toggleMute: () => {
    const v = !get().muted
    writePref('m-mus-muted', v ? '1' : '0')
    set({ muted: v })
    apply(FADE_MS)
    showToast(v ? t('Музыка выключена') : t('Музыка включена'))
  },
  togglePlay: () => {
    if (!get().tracks.length) {
      showToast(emptyHint(), 'error')
      return
    }
    writePref('m-mus-muted', '0')
    set({ muted: false })
    setPlaying(!get().playing, FADE_MS)
  },
  toggleRadio: () => {
    const s = get()
    if (radioOn(s)) {
      setPlaying(false, FADE_MS)
      return
    }
    if (!s.tracks.length) {
      showToast(emptyHint(), 'error')
      return
    }
    // Выключенный звук или нулевая громкость — это тоже «радио выключено»:
    // включение обязано быть слышно, поэтому громкость возвращается к базовой.
    if (s.level === 0) {
      writePref('m-mus-vol', String(DEFAULT_LEVEL))
      set({ level: DEFAULT_LEVEL })
    }
    writePref('m-mus-muted', '0')
    set({ muted: false })
    setPlaying(true, FADE_MS)
  },
  // Плейлист идёт по кругу: после последнего трека снова первый.
  next: () => {
    const { tracks, index } = get()
    const inLink = Boolean(tracks[index]?.link)
    if (inLink && embed?.embedStep(1)) return
    if (inLink && tracks.length === 1) {
      embed?.embedRestart()
      return
    }
    set({ index: tracks.length ? (index + 1) % tracks.length : 0 })
    apply(FADE_MS)
  },
  prev: () => {
    const { tracks, index } = get()
    if (tracks[index]?.link && embed?.embedStep(-1)) return
    set({ index: tracks.length ? (index - 1 + tracks.length) % tracks.length : 0 })
    apply(FADE_MS)
  },
  play: (index) => {
    const s = get()
    if (!s.tracks[index]) return
    set({ index })
    if (s.level === 0) {
      writePref('m-mus-vol', String(DEFAULT_LEVEL))
      set({ level: DEFAULT_LEVEL })
    }
    writePref('m-mus-muted', '0')
    set({ muted: false })
    setPlaying(true, FADE_MS)
  },
  setRadio: (on) => {
    writePref('m-mus-radio', on ? '1' : '0')
    rebuild(on, get().own)
  },
  refreshOwn: async () => {
    if (!hasTauri()) return
    try {
      rebuild(get().radio, await loadOwn())
    } catch (e) {
      showToast(t('Не удалось прочитать папку с музыкой: {error}', { error: errText(e) }), 'error')
    }
  },
  addOwn: async () => {
    try {
      const res = await musicAdd()
      if (res.too_big.length) showToast(t('Больше 100 МБ, не добавлено: {list}', { list: res.too_big.join(', ') }), 'error')
      if (!res.added) return
      rebuild(get().radio, await loadOwn())
      showToast(res.added === 1 ? t('Трек добавлен') : t('Добавлено треков: {n}', { n: res.added }))
    } catch (e) {
      showToast(t('Музыку не добавили: {error}', { error: errText(e) }), 'error')
    }
  },
  removeOwn: async (file) => {
    try {
      await musicRemove(file)
      rebuild(get().radio, await loadOwn())
    } catch (e) {
      showToast(t('Трек не удалён: {error}', { error: errText(e) }), 'error')
    }
  },
  addLink: (raw) => {
    const v = parseMusicLink(raw)
    if (!v.ok) {
      showToast(v.error, 'error')
      return false
    }
    const s = get()
    const known = s.tracks.findIndex((t) => t.link?.key === v.link.key)
    if (known >= 0) {
      s.play(known)
      return true
    }
    if (s.links.length >= MAX_LINKS) {
      showToast(t('Плейлистов по ссылке может быть не больше {n} — убери лишний', { n: MAX_LINKS }), 'error')
      return false
    }
    const links = [...s.links, v.link]
    saveLinks(links)
    rebuild(s.radio, s.own, links)
    get().play(get().tracks.findIndex((t) => t.link?.key === v.link.key))
    return true
  },
  removeLink: (key) => {
    const s = get()
    const links = s.links.filter((l) => l.key !== key)
    saveLinks(links)
    rebuild(s.radio, s.own, links)
  },
  openFolder: () => {
    openMusicFolder().catch((e: unknown) => showToast(t('Папка не открылась: {error}', { error: errText(e) }), 'error'))
  },
}))

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

// Каждый запуск открывается одной и той же темой (как меню Brawl Stars):
// повтор первых секунд и делает её «звуком Millida». Дальше — по кругу.
/** Свой трек у каждой темы лаунчера: PLUS и Diamond открывают радио своим звуком, остальным — «Первый блок». */
const THEME_TRACK: Record<string, string> = { plus: 'm2-gold-hour', diamond: 'm3-edge' }

export function startIndex(list: Track[], theme: string | undefined): number {
  const want = THEME_TRACK[theme ?? '']
  const at = want ? list.findIndex((x) => x.src.includes(want)) : -1
  return at < 0 ? 0 : at
}

function pickStart(list: Track[]) {
  if (started || !list.length) return
  started = true
  useMusic.setState({ index: startIndex(list, globalThis.document?.documentElement?.dataset?.ptheme) })
}

let inited = false

export function initMusic() {
  if (inited) return
  inited = true

  // The store was built from web storage, which can be a start behind the disk
  // copy; the volume the user actually set is applied before anything plays.
  void Promise.all([hydratePrefs(), startVisibility(), introQuiet()]).then(() => {
    useMusic.setState({ level: storedLevel(), muted: storedMuted() })
    apply()
    return boot()
  })

  watchSeason()
  window.addEventListener('mc-started', () => autoPause(FADE_MS))
  window.addEventListener('mc-stopped', () => autoResume(FADE_MS))

  // Hidden in the tray the webview keeps running, so audio has to be stopped
  // explicitly — otherwise the launcher looks closed but still plays.
  void listenWindowVisibility(onWindowVisibility)
}

/** Новогодняя тема включила или убрала свой трек: плейлист пересобирается, фоновая музыка стартует сама. */
function watchSeason() {
  if (typeof MutationObserver === 'undefined') return
  new MutationObserver(() => {
    const s = useMusic.getState()
    if (!s.loaded) return
    rebuild(s.radio, s.own, s.links)
    if (seasonTrack()) {
      useMusic.setState({ index: 0 })
      autostart()
    } else if (useMusic.getState().playing && !musicAutostartOn()) {
      // Тему выключили: фон умолкает, пауза игрока в настройках не записывается.
      useMusic.setState({ playing: false })
      apply(FADE_MS)
    }
  }).observe(document.documentElement, { attributes: true, attributeFilter: [SEASON_ATTR] })
}

/** Радио играет: слышно прямо сейчас (или ждёт жеста пользователя, чтобы начать). */
export function radioOn(s: Pick<MusicState, 'playing' | 'muted' | 'level'>): boolean {
  return s.playing && !s.muted && s.level > 0
}

export function suspendMusic() {
  autoPause(FADE_QUICK_MS)
}

export function resumeMusic() {
  autoResume(FADE_MS)
}

// Turning autostart on is an explicit "play on launch", so an old manual pause
// must not keep the player silent forever.
export function setMusicAutostart(on: boolean) {
  writePref('m-mus-auto', on ? '1' : '0')
  if (on) writePref('m-mus-play', '1')
}

export function stopMusicNow() {
  playbackId++
  seasonRequested = false
  stopSeason()
  autoPaused = false
  clearFade()
  embedPause()
  if (!audio) return
  audio.pause()
  audio.volume = 0
}

function boot() {
  return loadOwn()
    .catch((e: unknown) => {
      showToast(t('Своя музыка не загрузилась: {error}', { error: errText(e) }), 'error')
      return [] as Track[]
    })
    .then((own) => {
      const radio = storedRadio()
      const links = storedLinks()
      const list = playlist(radio, own, links)
      useMusic.setState({ radio, own, links, tracks: list, loaded: true })
      pickStart(list)
      autostart()
    })
}

function autostart() {
  if (!useUi.getState().logged) return
  const s = useMusic.getState()
  if (!s.tracks.length || s.muted || s.level === 0) return
  // Сезонный трек играет фоном сам, пока игрок не нажал паузу.
  if (!musicAutostartOn() && !seasonTrack()) return
  // A pause the user asked for outlives the restart, so autostart stays quiet.
  if (!storedPlaying()) return
  if (windowHidden) {
    autoPaused = true
    return
  }
  autoPaused = false
  useMusic.setState({ playing: true })
  apply(FADE_MS)
  // Webviews block playback until a user gesture, so retry on the first click.
  const once = () => {
    const a = getAudio()
    const cur = useMusic.getState()
    const blocked = a.paused || Boolean(cur.tracks[cur.index]?.link)
    if (blocked && cur.playing && !cur.muted && cur.level > 0) apply(FADE_MS)
  }
  document.addEventListener('click', once, { once: true })
}

export function startMusicAfterLogin() {
  if (!inited) initMusic()
  // Музыка не ложится на звук заставки.
  void introQuiet().then(autostart)
}

// <html data-radio> — радио слышно сейчас (стили и слой темы читают атрибут, а не импортируют модуль:
// статическая связь перекраивала общие чанки и раздувала стартовый index).
useMusic.subscribe((s) => globalThis.document?.documentElement?.toggleAttribute('data-radio', radioOn(s)))
