import { memo, useState, type CSSProperties } from 'react'
import { useT } from '../../i18n'
import { Icon } from '../Icon'
import { CAST, art, type ClassCard } from './content'
import { useArcaniaArt } from './useArcaniaArt'
import { useOffscreenPause } from '../shop/useOffscreen'
import './hero-cast.css'

const SPARKS = [
  ['22%', 5, 3.4, 0, -18],
  ['38%', 7, 4.2, 0.9, -8],
  ['50%', 4, 3.0, 1.7, 4],
  ['62%', 6, 3.8, 0.4, 12],
  ['76%', 4, 3.2, 1.3, 20],
] as const

/** `act` — слово главной кнопки страницы: средняя буква и любой герой делают то же, что она. */
export function HeroCast({ act, onAct: onPlay }: { act: string; onAct: () => void }) {
  useArcaniaArt()
  const paused = useOffscreenPause<HTMLDivElement>()
  const [lit, setLit] = useState<number | null>(null)
  const playIndex = CAST.findIndex((c) => 'play' in c)
  const all = lit === playIndex

  return (
    <div
      ref={paused}
      className="arc-cast"
      onMouseLeave={() => setLit(null)}
    >
      <div className="arc-cast-row">
        {CAST.map((c, i) =>
          'play' in c ? (
            <button
              key="play"
              className="arc-card arc-play"
              data-sound="open"
              data-track="arcania_play_card"
              onMouseEnter={() => setLit(i)}
              onFocus={() => setLit(i)}
              onClick={onPlay}
            >
              <Letter ch={c.letter} />
              <span className="arc-play-body">
                <Icon id="i-play" flat />
                <b>{act}</b>
              </span>
            </button>
          ) : (
            <ClassTile key={c.id} card={c} index={i} lit={lit === i || all} onEnter={setLit} onPlay={onPlay} />
          ),
        )}
      </div>
    </div>
  )
}

// Memoised with a stable onEnter: a hover re-renders only the two tiles whose light changes.
// The tile asks for the art itself, otherwise memo would keep it on the placeholder after the files land.
// The "Become …" label reads as a call to play, so the tile does what the play card does.
const ClassTile = memo(function ClassTile({
  card,
  index,
  lit,
  onEnter,
  onPlay,
}: {
  card: ClassCard
  index: number
  lit: boolean
  onEnter: (i: number) => void
  onPlay: () => void
}) {
  useArcaniaArt()
  const t = useT()
  return (
    <button
      className="arc-card arc-class"
      data-lit={lit || undefined}
      data-sound="open"
      data-track="arcania_class_card"
      style={{ '--c': card.color, '--h': card.height } as CSSProperties}
      onMouseEnter={() => onEnter(index)}
      onFocus={() => onEnter(index)}
      onClick={onPlay}
    >
      <Letter ch={card.letter} />
      <span className="arc-sparks" aria-hidden="true">
        {SPARKS.map(([x, s, dur, d, dx]) => (
          <i key={x} style={{ '--x': x, '--s': s + 'px', '--t': dur + 's', '--d': d + 's', '--dx': dx + 'px' } as CSSProperties} />
        ))}
      </span>
      <span className="arc-hero">
        <img src={art(card.id + '.webp')} alt="" draggable={false} />
      </span>
      <span className="arc-label">
        <small>{t('Стань')}</small>
        {t(card.role)}
      </span>
    </button>
  )
})

function Letter({ ch }: { ch: string }) {
  return (
    <span className="arc-letter" aria-hidden="true">
      {ch}
    </span>
  )
}
