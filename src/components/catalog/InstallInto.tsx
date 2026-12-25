import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../Icon'
import { BuildIcon } from '../playhub/BuildIcon'
import { useProfiles } from '../../state/profiles'
import { useMods } from '../../state/mods'
import { openModal } from '../../state/ui'
import { setNewBuildPreset } from '../../state/newBuild'
import { LOADER_NAME, loaderId } from '../../lib/format'
import { pickTargetName } from '../../lib/installKeys'
import { loaderLabel } from './site'
import type { Profile } from '../../ipc/commands'
import { useT } from '../../i18n'
import '../../styles/pixel/install-into.css'

export interface Need {
  versions: string[]
  loaders: string[]
  /** Ядро важно только у модов. */
  loader: boolean
}

/** Подходит ли сборка материалу: версия игры (если материал её называет) и ядро (у модов). */
export function fits(p: Profile, need: Need): boolean {
  if (need.versions.length && !need.versions.includes(p.version)) return false
  if (need.loader && need.loaders.length && !need.loaders.includes(loaderId(p))) return false
  return true
}

/**
 * Стрелка рядом с «Установить»: сборки списком (подходящие сверху, чужие серые с подписью,
 * внизу «Новая сборка»). Выбор — ставит сразу в эту сборку тем же путём, что главная кнопка.
 */
export function InstallInto({ need, onInstall, onNew }: { need: Need; onInstall: () => void; onNew: () => void }) {
  const t = useT()
  const profiles = useProfiles((s) => s.profiles)
  const selected = useProfiles((s) => s.selected)
  const scoped = useMods((s) => s.targetBuild)
  const current = pickTargetName(scoped, profiles.map((p) => p.name), selected || '')
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const r = btn.current.getBoundingClientRect()
    const w = 280
    setPos({ left: Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)), top: Math.min(r.bottom + 6, window.innerHeight - 340) })
  }, [open])
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      const n = e.target as Node
      if (pop.current?.contains(n) || btn.current?.contains(n)) return
      setOpen(false)
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    const close = () => setOpen(false)
    document.addEventListener('pointerdown', down)
    document.addEventListener('keydown', key)
    window.addEventListener('resize', close)
    document.addEventListener('scroll', close, true)
    return () => {
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('keydown', key)
      window.removeEventListener('resize', close)
      document.removeEventListener('scroll', close, true)
    }
  }, [open])
  const ok = profiles.filter((p) => fits(p, need))
  const bad = profiles.filter((p) => !fits(p, need))
  const why = need.versions[0] ? need.versions[0] + (need.loader && need.loaders[0] ? ' ' + loaderLabel(need.loaders[0]) : '') : need.loader && need.loaders[0] ? loaderLabel(need.loaders[0]) : ''
  const row = (p: Profile, fit: boolean) => (
    <button
      key={p.name}
      type="button"
      role="menuitem"
      className={'ii-item' + (fit ? '' : ' is-off') + (p.name === current ? ' on' : '')}
      aria-disabled={!fit}
      data-track="install_into"
      onClick={() => {
        if (!fit) return
        setOpen(false)
        useMods.setState({ targetBuild: p.name })
        setTimeout(onInstall, 0)
      }}
    >
      <BuildIcon icon={p.icon} name={p.name} size={28} />
      <span className="ii-t">
        <b>{p.name}</b>
        <small>{fit || !why ? p.version + ' · ' + LOADER_NAME(p) : t('нужна {need}', { need: why })}</small>
      </span>
      {fit && p.name === current ? <Icon id="i-check" /> : null}
    </button>
  )
  return (
    <>
      <button
        ref={btn}
        type="button"
        className="btn sm primary ii-arrow"
        aria-label={t('Выбрать сборку')}
        aria-haspopup="menu"
        aria-expanded={open}
        data-track="install_into_open"
        onClick={(e) => {
          e.stopPropagation()
          setOpen((v) => !v)
        }}
      >
        <Icon id="i-chev-d" />
      </button>
      {open && pos
        ? createPortal(
            <div ref={pop} className="ii-pop" role="menu" style={{ left: pos.left, top: pos.top }} onClick={(e) => e.stopPropagation()} data-private>
              <span className="mk-px-ring ii-ring" aria-hidden="true" />
              <div className="ii-list">
                {ok.map((p) => row(p, true))}
                {bad.map((p) => row(p, false))}
              </div>
              <button
                type="button"
                className="ii-new"
                role="menuitem"
                data-track="install_into_new"
                onClick={() => {
                  setOpen(false)
                  onNew()
                }}
              >
                <Icon id="i-plus" />
                {t('Новая сборка')}
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
  )
}

/** «Новая сборка» из материала: окно создания с версией и ядром, что нужны материалу. */
export function newBuildFor(need: Need): void {
  const v = need.versions[0]
  const l = need.loader ? need.loaders[0] : undefined
  if (v || l) setNewBuildPreset({ version: v, loader: l })
  openModal('nbModal')
}
