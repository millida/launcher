import { Overlay } from './v8/Overlay'
import { useEffect, useRef, type CSSProperties } from 'react'
import { Icon } from './Icon'
import { LOADER_NAME } from '../lib/format'
import { BuildIcon } from './playhub/BuildIcon'
import { useBuildPicker } from '../state/buildPicker'
import { useProfiles } from '../state/profiles'
import { openModal } from '../state/ui'
import { setNewBuildPreset } from '../state/newBuild'
import { versionFits } from '../lib/mcVersion'
import { useT } from '../i18n'
import '../styles/pixel/bp-pop.css'

export function BuildPicker() {
  const t = useT()
  const { open, anchor, kindLabel, choose, title, sub, wanted, only, preset } = useBuildPicker()
  const pop = useRef<HTMLDivElement>(null)
  const all = useProfiles((s) => s.profiles)
  const profiles = only ? all.filter((p) => only.includes(p.name)) : all
  const list = wanted.length
    ? [...profiles].sort((a, b) => Number(versionFits(b.version, wanted)) - Number(versionFits(a.version, wanted)))
    : profiles

  useEffect(() => {
    if (!open || !anchor) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && choose(null)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, anchor, choose])
  useEffect(() => {
    if (open && anchor) pop.current?.querySelector<HTMLElement>('.bp-item, button')?.focus({ preventScroll: true })
  }, [open, anchor])

  if (!open) return null

  const newBuild = () => {
    choose(null)
    if (preset) setNewBuildPreset(preset)
    openModal('nbModal')
  }

  // Установка из каталога: список сборок поповером у нажатой кнопки, без окна посреди экрана (владелец 15.12.2026).
  if (anchor) {
    const W = 320
    const left = Math.round(Math.min(Math.max(8, anchor.left + anchor.width / 2 - W / 2), window.innerWidth - W - 8))
    const up = anchor.top > window.innerHeight / 2
    const place: CSSProperties = up
      ? { left, bottom: Math.round(window.innerHeight - anchor.top + 6), width: W, maxHeight: Math.round(anchor.top - 14) }
      : { left, top: Math.round(anchor.top + anchor.height + 6), width: W, maxHeight: Math.round(window.innerHeight - anchor.top - anchor.height - 14) }
    return (
      <div className="bp-pop-bg" style={{ zIndex: 470 }} onPointerDown={() => choose(null)}>
        <div ref={pop} className="bp-pop" role="dialog" aria-label={title || t('Куда добавить {kind}?', { kind: kindLabel })} style={place} onPointerDown={(e) => e.stopPropagation()}>
          <span className="mk-px-ring" aria-hidden="true" />
          <div className="bp-pop-h">{title || t('Куда добавить {kind}?', { kind: kindLabel })}</div>
          {list.length ? (
            <div className="bp-list">
              {list.map((p) => {
                const off = wanted.length > 0 && !versionFits(p.version, wanted)
                return (
                  <button key={p.name} className="bp-item" onClick={() => choose(p.name)}>
                    <span className="bp-cover">
                      <BuildIcon icon={p.icon} name={p.name} size={32} />
                    </span>
                    <span className="bp-meta">
                      <b>{p.name}</b>
                      <span>{LOADER_NAME(p) + ' · ' + p.version + (off ? ' · ' + t('не та версия') : '')}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          ) : (
            <div className="bp-pop-empty">{only && all.length ? t('Подходящей сборки нет') : t('Сборок пока нет')}</div>
          )}
          <button className={'btn sm ' + (list.length ? 'secondary' : 'primary') + ' bp-pop-new'} onClick={newBuild}>
            <Icon id="i-plus" /> {t('Новая сборка')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <Overlay center size={420} z={470} backdrop onClose={() => choose(null)}>
      <div>
        <h3>{title || t('Куда добавить {kind}?', { kind: kindLabel })}</h3>
        {sub ? <div className="sub">{sub}</div> : null}

        {list.length ? (
          <div className="bp-list">
            {list.map((p) => {
              const off = wanted.length > 0 && !versionFits(p.version, wanted)
              return (
                <button key={p.name} className="bp-item" onClick={() => choose(p.name)}>
                  <span className="bp-cover">
                    <BuildIcon icon={p.icon} name={p.name} size={44} />
                  </span>
                  <span className="bp-meta">
                    <b>{p.name}</b>
                    <span>{LOADER_NAME(p) + ' · ' + p.version + (off ? ' · ' + t('не та версия') : '')}</span>
                  </span>
                  <Icon id="i-chev-r" />
                </button>
              )
            })}
          </div>
        ) : (
          <div className="bx-mini-empty">
            <Icon id="i-box2" />
            <b>{only && all.length ? t('Подходящей сборки нет') : t('Сборок пока нет')}</b>
          </div>
        )}

        <div style={{ display: 'flex', gap: '10px', marginTop: '18px' }}>
          <button
            className={'btn md ' + (list.length ? 'secondary' : 'primary')}
            style={{ flex: 1 }}
            onClick={newBuild}
          >
            <Icon id="i-plus" /> {t('Новая сборка')}
          </button>
          <button className="btn md ghost" onClick={() => choose(null)}>
            {t('Отмена')}
          </button>
        </div>
      </div>
    </Overlay>
  )
}
