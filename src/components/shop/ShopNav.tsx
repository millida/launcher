import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { t, useT } from '../../i18n'
import { MOUNTED_EVENT, mountShopSection } from './LazyGate'

/** Разделы ленты магазина: порядок = порядок денег (ТЗ магазина v2, 06.10.2026). */
export const SHOP_SECTIONS = [
  { id: 'shop-rubies', get name() { return t('Рубины') }, icon: 'i-gem' },
  { id: 'shop-pass', get name() { return t('Батл-пас') }, icon: 'i-star' },
  { id: 'shop-tasks', get name() { return t('Бонусы') }, icon: 'i-gift' },
  { id: 'shop-sets', get name() { return t('Наборы') }, icon: 'i-shirt' },
  { id: 'shop-cases', get name() { return t('Сундуки') }, icon: 'i-chest' },
] as const

/**
 * Липкая полоса якорей: прыжок прокруткой по ленте, активный раздел
 * подсвечен. Вкладок нет — страница одна.
 */
export function ShopNav({ on, order }: { on: boolean; /** Порядок разделов ленты (задания выше у новичков). */ order?: string[] }) {
  const t = useT()
  const list = order ? order.map((id) => SHOP_SECTIONS.find((s) => s.id === id)!).filter(Boolean) : SHOP_SECTIONS
  const [active, setActive] = useState<string>(SHOP_SECTIONS[0].id)
  // Ленивые разделы подменяют заглушку настоящим узлом — наблюдатель перечитывает их.
  const [rev, setRev] = useState(0)
  useEffect(() => {
    const bump = () => setRev((n) => n + 1)
    window.addEventListener(MOUNTED_EVENT, bump)
    return () => window.removeEventListener(MOUNTED_EVENT, bump)
  }, [])
  useEffect(() => {
    if (!on || typeof IntersectionObserver === 'undefined') return
    const visible = new Map<string, number>()
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) visible.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0)
        // Активен самый верхний из видимых разделов.
        const first = list.find((s) => (visible.get(s.id) ?? 0) > 0)
        if (first) setActive(first.id)
      },
      // Верхняя полоса экрана: раздел считается открытым, когда его начало пересекло 140 px от верха.
      { rootMargin: '-140px 0px -55% 0px', threshold: [0, 0.01] },
    )
    for (const s of SHOP_SECTIONS) {
      const el = document.getElementById(s.id)
      if (el) io.observe(el)
    }
    return () => io.disconnect()
  }, [on, rev, list.map((s) => s.id).join()])
  const go = (id: string) => {
    setActive(id)
    void mountShopSection(id).then(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  return (
    <nav className="sv-nav" aria-label={t('Разделы магазина')}>
      {list.map((s) => (
        <button key={s.id} className={'sv-chip' + (active === s.id ? ' on' : '')} aria-current={active === s.id} data-track={'shop_jump_' + s.id.slice(5)} onClick={() => go(s.id)}>
          <Icon id={s.icon} />
          {s.name}
        </button>
      ))}
    </nav>
  )
}
