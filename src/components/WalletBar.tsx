import { useEffect, useRef, useState } from 'react'
import { CurrencyIcon } from './CurrencyIcon'
import { Ruby } from './Ruby'
import { TierMark } from './TierMark'
import { Icon } from './Icon'
import { openShopAt } from '../lib/openShopAt'
import { intlTag, useT } from '../i18n'
import { useHasMillida } from '../state/auth'
import { usePlus } from '../state/plus'
import { showPlus } from '../state/plusFlow'
import { onRealtime } from '../lib/realtime'
import { FRAGMENTS_CHANGED, loadWorkshop } from '../lib/rubies'
import { DEMO_WALLET_CHANGED, balanceAmount } from '../lib/balanceAmount'
import { isMillidaKind, lookOwner, useAccounts } from '../state/accounts'
import { openRubyTopup, refreshRubyBalance, useRubyBalance } from '../state/rubyTopup'
import '../styles/pixel/wallet-bar.css'

/** Вид «+» на согласование: ?rv=a|b|c (только превью), по умолчанию — c (выбор владельца 18.12.2026). */
const rubyLook = (): string => {
  try {
    const v = new URLSearchParams(location.search).get('rv')
    return v === 'a' || v === 'b' ? v : 'c'
  } catch {
    return 'a'
  }
}

/** Вид кнопки без подписки: C — тёмная с жёлтой рамкой (выбор владельца 18.12.2026); ?pv=a|b — для сравнения. */
const plusLook = (): string => {
  try {
    const v = new URLSearchParams(location.search).get('pv')
    return v === 'a' || v === 'b' ? v : 'c'
  } catch {
    return 'a'
  }
}

const COUNT_MS = 800
/** Число не перескакивает, а убывает (или растёт) на глазах: покупка видна и в кошельке. */
function useCounted(value: number | null): number | null {
  const [shown, setShown] = useState(value)
  const at = useRef(value)
  at.current = shown
  useEffect(() => {
    const from = at.current
    if (value === null || from === null || from === value || document.documentElement.classList.contains('m-lite') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return setShown(value)
    const born = performance.now()
    let raf = 0
    const step = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - born) / COUNT_MS))
      setShown(Math.round(from + (value - from) * (1 - (1 - k) ** 3)))
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    // Окно свёрнуто — кадров нет: итог всё равно встаёт.
    const late = window.setTimeout(() => setShown(value), COUNT_MS + 200)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(late)
    }
  }, [value])
  return shown
}

export function WalletBar() {
  const t = useT()
  const millida = useHasMillida()
  const rubies = useRubyBalance((s) => s.rubies)
  const shownRubies = useCounted(balanceAmount(rubies))
  const tier = usePlus((s) => s.tier)
  const owner = useAccounts((s) => lookOwner(s.list.find((a) => isMillidaKind(a.kind)) ?? null))
  const [shardBalance, setShardBalance] = useState<{ owner: string; value: number | null } | null>(null)
  useEffect(() => {
    if (!millida) {
      setShardBalance(null)
      void refreshRubyBalance()
      return
    }
    let active = true
    let latest = 0
    const refresh = async () => {
      const request = ++latest
      // GET /rubies/shards: the workshop returns its own account balance, not a reward or a ruby conversion.
      const value = await loadWorkshop().then((workshop) => balanceAmount(workshop?.shards), () => null)
      if (active && request === latest) setShardBalance({ owner, value })
    }
    const refreshBoth = () => {
      void refreshRubyBalance()
      void refresh()
    }
    refreshBoth()
    const off = onRealtime('account', refreshBoth)
    window.addEventListener(FRAGMENTS_CHANGED, refresh)
    if (import.meta.env.DEV) window.addEventListener(DEMO_WALLET_CHANGED, refreshBoth)
    return () => {
      active = false
      off()
      window.removeEventListener(FRAGMENTS_CHANGED, refresh)
      if (import.meta.env.DEV) window.removeEventListener(DEMO_WALLET_CHANGED, refreshBoth)
    }
  }, [millida, owner])
  if (!millida) return null
  const rubiesText = shownRubies?.toLocaleString(intlTag()) ?? '—'
  const shardsText = (shardBalance?.owner === owner ? shardBalance.value : null)?.toLocaleString(intlTag()) ?? '—'
  return (
    <>
      {/* Подписи «Осколки»/«Рубины» убраны (владелец 20.12): понятно по значку — значок и число. */}
      {/* «Где их тратить» — самый частый вопрос про осколки (поддержка, 30.12.2026): счёт сам ведёт на полку. */}
      <button type="button" className="tb-wallet-shards" data-cur="shards" data-track="top_shards" aria-label={`${t('Осколки: {n}', { n: shardsText })}. ${t('За осколки')}`} onClick={() => openShopAt('shop-shards')}>
        <CurrencyIcon art="shard" size={20} />
        <span className="tb-wallet-value" aria-hidden="true"><b>{shardsText}</b></span>
      </button>
      <button type="button" className={'tb-rubies tb-rubies-btn rv-' + rubyLook()} data-cur="rubies" data-track="top_up" aria-label={`${t('Рубины: {n}', { n: rubiesText })}. ${t('Пополнить рубины')}`} onClick={openRubyTopup}>
        <Ruby size={20} />
        <span className="tb-wallet-value"><b>{rubiesText}</b></span>
        <span className="tb-rubies-add" aria-hidden="true">
          <Icon id="i-plus" />
        </span>
      </button>
      <button
        className={'tb-plus pv-' + (tier ? 'a' : plusLook()) + (tier ? ' is-sub' : '') + (tier === 'DIAMOND' ? ' is-diamond' : '')}
        data-track="top_plus"
        title={tier ? t('Подписка активна') : t('Стать PLUS')}
        onClick={() => showPlus(tier ?? 'PLUS')}
      >
        <TierMark tier={tier === 'DIAMOND' ? 'DIAMOND' : 'PLUS'} size={22} white={!!tier} />
        <span className="tb-plus-t">{tier === 'DIAMOND' ? 'DIAMOND' : tier ? 'PLUS' : t('Стать PLUS')}</span>
        {tier ? null : <span className="tb-plus-s">PLUS</span>}
        <span className="mk-px-ring" />
      </button>
    </>
  )
}
