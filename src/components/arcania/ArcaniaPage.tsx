import { useEffect, useRef, type ReactNode } from 'react'
import { useT } from '../../i18n'
import { HEAD } from './content'
import { HeroCast } from './HeroCast'
import { Release } from './Release'
import { Bosses } from './Bosses'
import { World } from './World'
import './arcania.css'

/**
 * Содержимое страницы Arcania 2.0. Название, факты и главная кнопка — в общей шапке страницы сборки (stage/StagePage), здесь её
 * лицо: герои буквами названия, ролики, боссы, мир. `offer` — тарифы и ключ, пока сборка не куплена.
 */
export function ArcaniaPage({ offer, kin, legacy, act, onAct }: { offer: ReactNode; kin: ReactNode; legacy: ReactNode; act: string; onAct: () => void }) {
  const t = useT()
  // Sections size their frames by the visible scroll area, not the window.
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = root.current
    const scroller = el?.closest('.inst-body')
    if (!el || !scroller) return
    const ro = new ResizeObserver(() => el.style.setProperty('--avail', scroller.clientHeight + 'px'))
    ro.observe(scroller)
    return () => ro.disconnect()
  }, [])
  return (
    <div className="arc" ref={root}>
      <div className="arc-first">
        <HeroCast act={act} onAct={onAct} />
        <p className="arc-lead">{t(HEAD.lead)}</p>
        {offer}
        {kin}
      </div>
      <Release />
      <Bosses />
      <World />
      <div className="arc-legacy">{legacy}</div>
    </div>
  )
}
