import { useEffect, useState } from 'react'
import { CurrencyIcon } from '../CurrencyIcon'
import { useT } from '../../i18n'
import { getAccount, useAccounts } from '../../state/accounts'
import { WELCOME_ART } from '../../state/welcomeGift'
import { STEP_IDS, doneCount, useFirstSteps, type StepId } from '../../state/firstSteps'
import { keptLookSkin } from '../../lib/lookCache'
import { textureSource } from '../../lib/textureSource'
import { useHeroStage } from './lobbyKeep'
import { FlintArt, HeadArt, TagArt } from './stepArt'
import '../../styles/pixel/first-steps.css'

/** Лицо героя: примеряемый скин, иначе последний надетый. */
function useFace(): string {
  const tried = useHeroStage((s) => (s.skin?.first ? '' : s.skin?.url))
  const active = useAccounts((s) => s.active)
  const own = useFirstSteps((s) => s.marks.skin === 'done')
  const [kept, setKept] = useState('')
  useEffect(() => {
    let alive = true
    const nick = getAccount()?.nick
    if (!nick || !own) return
    void keptLookSkin(nick)
      .then((k) => (k ? textureSource(k.skin) : ''))
      .then((url) => alive && url && setKept(url))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [active, own, tried])
  return tried || (own && kept) || ''
}

function Item({ id, face }: { id: StepId; face: string }) {
  if (id === 'skin') return !face ? <HeadArt /> : <span className="hb-face" style={{ '--face': 'url("' + face + '")' } as React.CSSProperties} />
  if (id === 'halo') return <img src={WELCOME_ART} alt="" draggable={false} />
  return id === 'friend' ? <TagArt /> : <FlintArt />
}

/**
 * Прогресс первых шагов — хотбар из Minecraft: предмет в ячейке — сделанный шаг, рамка — текущий,
 * зелёная полоска опыта над ним растёт за шаг, над ней уровень. Он же стоит в лобби, если путь прервали.
 */
export function Hotbar({ small, shut, load, onPick }: { small?: boolean; shut?: readonly StepId[]; load?: { pct: number; text: string } | null; onPick: (id: StepId) => void }) {
  const t = useT()
  const { marks, step, gain } = useFirstSteps()
  const face = useFace()
  const level = doneCount(marks)
  // Выбрал скин — полоска уже выросла; уровень придёт с «Это я».
  const tried = useHeroStage((s) => !!s.skin && !s.skin.first)
  const grown = level + (tried && step === 'skin' && marks.skin !== 'done' ? 1 : 0)
  const label: Record<StepId, string> = { skin: t('Скин'), halo: t('Нимб'), friend: t('Друг'), play: t('Игра') }
  return (
    <div className={'hb' + (small ? ' sm' : '')} role="group" aria-label={t('Первые шаги')}>
      <div className="hb-xp" aria-hidden="true">
        <span style={{ width: (load ? load.pct : (grown / STEP_IDS.length) * 100) + '%' }} />
        <b key={load ? 'load' : level} className={load ? 'load' : ''}>
          {load ? load.text : level || ''}
        </b>
      </div>
      <div className="hb-row">
        {STEP_IDS.map((id) => {
          const done = marks[id] === 'done'
          const cur = id === step
          return (
            <button
              key={id}
              className={'hb-cell' + (done ? ' done' : '') + (cur ? ' cur' : '') + (id === 'skin' && tried ? ' own' : '') + (shut?.includes(id) ? ' shut' : '')}
              aria-label={label[id]}
              aria-current={cur ? 'step' : undefined}
              data-track="first_steps_cell"
              data-id={id}
              data-sound="nav"
              onClick={() => onPick(id)}
            >
              <span className="hb-item">
                <Item id={id} face={face} />
              </span>
              {gain?.step === id ? (
                <span className="hb-gain">
                  <CurrencyIcon art="shard" size={20} />+{gain.n}
                </span>
              ) : null}
            </button>
          )
        })}
        <span className="mk-px-ring" />
      </div>
    </div>
  )
}
