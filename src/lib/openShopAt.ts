import { setScreen } from '../state/ui'
import { tabOfAnchor, useShopTab } from '../state/shopTab'

/** Бонус дня: в декабре он в календаре, в остальные месяцы — в батл-пасе. */
export const passBlock = (): HTMLElement | null => document.getElementById('shop-calendar') ?? document.getElementById('shop-pass')

/**
 * Сундук дня и пропуск — в магазине, а не отдельным окном (владелец 09.10.2026:
 * окно поверх экрана путало и листалось). Открыть магазин и доехать до раздела.
 */
export function openShopAt(id = 'shop-pass') {
  // «Гардероб»: скины, мои вещи и лента предметов — три кнопки; якорь сам выбирает свою.
  useShopTab.getState().setTab(tabOfAnchor(id))
  useShopTab.setState({ coll: id.startsWith('shop-coll-') ? id.slice('shop-coll-'.length) : '' })
  setScreen('rubies')
  let tries = 0
  // Карточка внутри раздела: едем к его заголовку, а не к самой карточке. Шапки и крылья — уже разделы внутри ленты вещей:
  // подъём до ленты всегда приводил к плащам, с которых она начинается.
  const spot = () => {
    const at = id === 'shop-pass' ? passBlock() : document.getElementById(id)
    if (id.startsWith('shop-cat-')) return at
    return at?.closest<HTMLElement>('section[id^="shop-"]') ?? at
  }
  const go = () => {
    const el = spot()
    // Держим раздел под полосой, пока выше догружаются ленивые блоки.
    if (el) void import('../components/shop/shopJump').then((m) => m.jumpToSection(spot, el.id))
    else if (++tries < 60) {
      // Блок лежит внутри раздела, который ещё не смонтирован: просим его, иначе якоря не будет никогда
      // («Открыть сундук» в лобби оставлял на подписке, 22.12.2026). Событие — MOUNT_EVENT из LazyGate.
      const asks = id === 'shop-playchests' ? ['shop-cases'] : tries < 10 ? [] : [...document.querySelectorAll('.v8-shop [data-lazy]')].map((x) => x.id)
      for (const detail of asks) window.dispatchEvent(new CustomEvent('m-shop-mount', { detail }))
      window.setTimeout(go, 150)
    }
  }
  window.setTimeout(go, 120)
}
