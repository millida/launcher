import { useEffect, useMemo, useRef, useState } from 'react'
import { ELT_IDS, eltAlias, eltCode, eltUrl, loadEltAliases } from '../../lib/eltaller'
import { loadStickers, rememberSticker, useStickers, type Sticker } from '../../state/stickers'
import { useT } from '../../i18n'

const RECENT_ELT_KEY = 'm-chat-elt'
const RECENT_ELT = 8
const TAB_KEY = 'm-chat-smile-tab'

function recentElt(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(RECENT_ELT_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && ELT_IDS.includes(x)).slice(0, RECENT_ELT) : []
  } catch {
    return []
  }
}

function rememberElt(id: string) {
  try {
    localStorage.setItem(RECENT_ELT_KEY, JSON.stringify([id, ...recentElt().filter((x) => x !== id)].slice(0, RECENT_ELT)))
  } catch {
    /* приватное окно — недавние просто не запомнятся */
  }
}

/** Выбор над полем ввода: пиксельные смайлы и стикеры, как в Telegram, — вкладками снизу. Наборов нет — одни смайлы. */
export function SmilePop({ onSmile, onSticker }: { onSmile: (code: string) => void; onSticker: (s: Sticker) => void }) {
  const t = useT()
  const { packs, recent } = useStickers()
  const [tab, setTab] = useState(() => localStorage.getItem(TAB_KEY) || 'smile')
  const [smiles] = useState(() => {
    const last = recentElt()
    return [...last, ...ELT_IDS.filter((id) => !last.includes(id))]
  })
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void loadEltAliases()
    void loadStickers()
  }, [])
  const lately = useMemo(() => {
    const all = new Map(packs.flatMap((p) => p.stickers).map((s) => [s.id, s]))
    return recent.map((id) => all.get(id)).filter((s): s is Sticker => !!s)
  }, [packs, recent])
  const stickers = !!packs.length && tab === 'sticker'
  const pick = (next: string) => {
    setTab(next)
    localStorage.setItem(TAB_KEY, next)
  }
  const send = (s: Sticker) => {
    rememberSticker(s.id)
    onSticker(s)
  }
  const jump = (slug: string) => list.current?.querySelector('[data-pack="' + CSS.escape(slug) + '"]')?.scrollIntoView({ block: 'start' })
  const cells = (items: Sticker[]) => (
    <div className="tg-stk-grid">
      {items.map((s) => (
        <button key={s.id} title={s.alt || undefined} aria-label={s.alt || t('Стикер')} data-track="sticker_pick" onClick={() => send(s)}>
          <img src={s.url} alt="" loading="lazy" draggable={false} />
        </button>
      ))}
    </div>
  )
  return (
    <div className="tg-smile" onClick={(e) => e.stopPropagation()}>
      {stickers && packs.length > 1 ? (
        <div className="tg-stk-packs">
          {packs.map((p) => (
            <button key={p.slug} aria-label={p.title} title={p.title} data-track="sticker_pack" onClick={() => jump(p.slug)}>
              <img src={p.stickers[0]!.url} alt="" draggable={false} />
            </button>
          ))}
        </div>
      ) : null}
      <div className="tg-smile-list" ref={list}>
        {stickers ? (
          <>
            {lately.length ? (
              <section>
                <h4>{t('Недавние')}</h4>
                {cells(lately)}
              </section>
            ) : null}
            {packs.map((p) => (
              <section key={p.slug} data-pack={p.slug}>
                <h4>{p.title}</h4>
                {cells(p.stickers)}
              </section>
            ))}
          </>
        ) : (
          <div className="tg-elt-grid">
            {smiles.map((id) => (
              <button
                key={id}
                title={eltAlias(id) || undefined}
                data-track="emoji_pick"
                onClick={() => {
                  rememberElt(id)
                  onSmile(eltCode(id))
                }}
              >
                <img className="elt-emoji" src={eltUrl(id)} alt={eltAlias(id) || eltCode(id)} draggable={false} />
              </button>
            ))}
          </div>
        )}
      </div>
      {packs.length ? (
        <div className="tg-smile-tabs" role="tablist">
          <button role="tab" aria-selected={!stickers} data-track="smile_tab" onClick={() => pick('smile')}>
            {t('Смайлы')}
          </button>
          <button role="tab" aria-selected={stickers} data-track="sticker_tab" onClick={() => pick('sticker')}>
            {t('Стикеры')}
          </button>
        </div>
      ) : null}
    </div>
  )
}
