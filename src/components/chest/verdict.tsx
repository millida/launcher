import { Icon } from '../Icon'
import { Ruby } from '../Ruby'
import { Shard } from '../shop/parts'
import { FragBar } from '../shop/rarityUi'
import { intlTag, useT } from '../../i18n'
import { NewCopy } from '../copy/CopyMark'
import type { Shown } from './fx/plan'

/** Подписи развязки сундука: одни и те же у сцены (CaseStage) и у ролика (ChestFilm). */

export function Coins({ kind, n, big, size = big ? 40 : 18 }: { kind: 'rubies' | 'shards'; n: number; big?: boolean; size?: number }) {
  return (
    <span className={'cst-coins' + (big ? ' is-big' : '')}>
      {kind === 'rubies' ? <Ruby size={size} /> : <Shard size={size} />}
      <b>+{n.toLocaleString(intlTag())}</b>
    </span>
  )
}

/** Что именно выпало — одной строкой: «Твоё», «Уже есть у тебя» и осколки, «собери ещё 2». */
export function Verdict({ s, count = 1, piece = 1, crumbled = true, small }: { s: Shown; count?: number; piece?: number; crumbled?: boolean; small?: boolean }) {
  const t = useT()
  const { r, back } = s
  if (!r.item) return null
  const frag = r.kind === 'fragments' ? r.frag : undefined
  if (frag) {
    const gain = r.amount ?? 0
    const have = Math.min(frag.need, frag.have - gain + Math.round(gain * piece))
    const done = !!frag.done && piece >= 1
    return (
      <>
        <FragBar have={done ? frag.need : have} need={frag.need} rarity={r.item.rarity} gain={done ? 0 : Math.round(gain * piece)} />
        {done ? (
          <span className="cst-own">
            <Icon id="i-check" />
            {t('Твоё')}
          </span>
        ) : small ? null : (
          <span className="cst-note">{t('собери ещё {n}', { n: Math.max(0, frag.need - have) })}</span>
        )}
      </>
    )
  }
  if (r.dup)
    return (
      <span className="cst-dup">
        <span className="cst-note">{t('Уже есть у тебя')}</span>
        {back && crumbled && count > 0 ? <Coins kind="shards" n={Math.round(back * count)} big={!small} /> : null}
      </span>
    )
  return (
    <>
      <span className="cst-own">
        <Icon id="i-check" />
        {t('Твоё')}
      </span>
      <NewCopy code={r.item.code} rarity={r.item.rarity} small={small} />
    </>
  )
}
