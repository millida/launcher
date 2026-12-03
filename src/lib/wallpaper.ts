import { t } from '../i18n'
import { mediaUrl } from './media'

export interface VideoWp {
  id: string
  name: string
  src: string
  poster: string
}

// `src` is empty while the clip is not on disk (the core downloads it on first use, see lib/media.ts) or
// when the checkout has no clips: the poster stays in the installer, so such a wallpaper is a still frame
// instead of a black box.
const VIDEO_NAMES: ReadonlyArray<readonly [id: string, name: string]> = [
  ['bg1', 'Вишнёвая роща'],
  ['bg2', 'Уютная пещера'],
  ['bg3', 'Солнечный город'],
  ['bg4', 'У камина'],
]

export const VIDEOS: VideoWp[] = VIDEO_NAMES.map(([id, name]) => ({
  id,
  get name() {
    return t(name)
  },
  get src() {
    return __BUNDLED_VIDEOS__.includes(id) ? (mediaUrl('bg/' + id + '.mp4') ?? '') : ''
  },
  poster: '/bg/' + id + '.jpg',
}))

/// Имя клипа в кэше медиа или null, если у обоев нет клипа в этой сборке.
export const videoMediaOf = (id: string): string | null => (__BUNDLED_VIDEOS__.includes(id) ? 'bg/' + id + '.mp4' : null)

export const isVideoWp = (id: string) => VIDEOS.some((v) => v.id === id)

export interface StillWp {
  id: string
  name: string
  thumb: string
  src: string
}

export const STILLS: StillWp[] = [
  { id: 'bg5', get name() { return t('Золотой час') }, thumb: '/bg/bg5.jpg', src: '/lobby/world.webp' },
  { id: 'bg2', get name() { return t('Уютная пещера') }, thumb: '/bg/bg2.jpg', src: '/bg/bg2-wide.webp' },
  { id: 'bg3', get name() { return t('Солнечный город') }, thumb: '/bg/bg3.jpg', src: '/bg/bg3-wide.webp' },
  { id: 'bg4', get name() { return t('У камина') }, thumb: '/bg/bg4.jpg', src: '/bg/bg4-wide.webp' },
]

export const stillOf = (id: string) => STILLS.find((s) => s.id === id) ?? null

const brokenVideos = new Set<string>()

export const markVideoBroken = (id: string) => brokenVideos.add(id)

export const videoSrcOf = (id: string) => {
  if (brokenVideos.has(id)) return ''
  return VIDEOS.find((v) => v.id === id)?.src || ''
}
