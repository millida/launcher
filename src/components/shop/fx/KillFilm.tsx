import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { KILL_STYLES } from './fxKill'

/**
 * Сцены убийства в магазине — съёмка из самой игры: что в карточке, то и в бою. Холст их не нарисует: там модели,
 * тело убитого и частицы. H.264 — единственный кодек, который видеокарты декодируют почти везде (docs/BUDGET.md).
 */
const BASE = 'https://cdn.millida.net/t/mod/visuals/kill/'

/** Чьих роликов на складе не нашлось: до перезапуска показывается рисунок, без нового запроса на каждую карточку. */
const missing = new Set<string>()

/** Что холст рисует сам, то рисует он; у остальных убийств — ролик. Новая сцена появляется в магазине без выпуска лаунчера. */
export const killFilmed = (style: string) => !KILL_STYLES.includes(style) && !missing.has(style)

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Плитка стоит постером и играет под мышью, крупный показ играет сразу. Не загрузилось — рисунок на холсте. */
export function KillFilm({ style, big, fallback }: { style: string; big: boolean; fallback: ReactNode }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [bad, setBad] = useState(false)
  const lost = useCallback(() => {
    missing.add(style)
    setBad(true)
  }, [style])
  useEffect(() => {
    const v = ref.current
    if (!v || still()) return
    const play = () => void v.play().catch((error: unknown) => {
      if ((error instanceof DOMException && error.name === 'NotSupportedError') || v.error?.code === 4) lost()
    })
    if (big) {
      play()
      return () => v.pause()
    }
    const host = v.closest('[data-fx-hover], .sic') ?? v.parentElement
    const leave = () => {
      v.pause()
      v.load()
    }
    host?.addEventListener('pointerenter', play)
    host?.addEventListener('focusin', play)
    host?.addEventListener('pointerleave', leave)
    host?.addEventListener('focusout', leave)
    return () => {
      host?.removeEventListener('pointerenter', play)
      host?.removeEventListener('focusin', play)
      host?.removeEventListener('pointerleave', leave)
      host?.removeEventListener('focusout', leave)
      v.pause()
    }
  }, [style, big, bad, lost])
  if (bad) return <>{fallback}</>
  // У плитки — квадратный ролик, крупно — от лица того, кто убил.
  const file = BASE + encodeURIComponent(style) + (big ? '.fp' : '.card')
  // Постер — своя картинка под роликом: у плитки ролик до наведения не грузится, и о пропавшем постере видео молчит.
  return (
    <>
      <img className="fx-film" src={file + '.jpg'} alt="" decoding="async" onError={lost} />
      <video ref={ref} className="fx-film" src={file + '.mp4'} muted loop playsInline preload={big ? 'auto' : 'none'} onError={lost} />
    </>
  )
}
