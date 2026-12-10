import type { ItemRef, Workshop } from '../../lib/rubies'
import { Head, Shard, toneStyle } from './parts'
import { CasesSection } from './Cases'
import type { Shop } from './ShopKit'
import { Icon } from '../Icon'
import { ItemShot } from './Today'
import { intlTag, useT } from '../../i18n'

/**
 * «За осколки» (09.12.2026): отдельная страница, не лента магазина. Вещи линии продаются только за осколки,
 * целиком; в рубиновом магазине их нет, докупки за рубины нет. Цена — число рядом с осколком.
 */
export function ShardsPage({ s }: { s: Shop }) {
  const t = useT()
  const data: Workshop = s.workshop!
  const busy = s.busy
  const onCraft: (w: { item: ItemRef; cost: number }) => void = s.doCraft
  const cases = s.cases?.filter((c) => c.currency === 'shards') ?? null
  const items = data.workshop.items
  return (
    <div className="sh-flow sv-flow" id="shop-shards" data-section="shards">
      <section className="sv-sec">
        <Head title={t('За осколки')}>
          <span className="sh-bal sd-bal">
            <Shard size={20} />
            <b>{data.shards.toLocaleString(intlTag())}</b>
          </span>
        </Head>
        <div className="td-grid is-row">
          {items.map((w) => (
            <div key={w.item.code} className="sh-card td-tile" style={toneStyle(w.item)} data-kind="craft" data-id={w.item.code} data-owned={w.owned ? '' : undefined}>
              <button className="sv-card-pick td-pick" aria-label={w.item.name} disabled={w.owned || busy === w.item.code} data-track="craft_pick" onClick={() => onCraft(w)}>
                <ItemShot item={w.item} />
              </button>
              <b className="sv-card-name">{w.item.name}</b>
              {w.owned ? (
                <span className="sd-half">
                  <Icon id="i-check" />
                </span>
              ) : (
                <button
                  className={'btn md ' + (w.cost > data.shards ? 'secondary' : 'primary') + ' sv-pbtn'}
                  disabled={busy === w.item.code}
                  data-track="craft"
                  onClick={() => onCraft(w)}
                >
                  <Shard size={16} />
                  {w.cost.toLocaleString(intlTag())}
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
      {cases?.length ? (
        <CasesSection cases={cases} drops={s.drops} ofDayPct={s.ofDayPct} balance={s.balance} busy={!!s.opening} onOpen={s.doOpenCase} />
      ) : null}
    </div>
  )
}
