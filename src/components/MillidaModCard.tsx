import { useCallback, useEffect, useRef, useState } from 'react'
import {
  liftMillidaModQuarantine,
  millidaModInstall,
  millidaModState,
  setSkinMod,
  skinModState,
  toggleContent,
  type MillidaModState,
  type ModFile,
  type SkinModState,
} from '../ipc/commands'
import { Icon } from './Icon'
import { showToast } from '../state/ui'
import { tx, useT } from '../i18n'

const jarVersion = (jar: string) =>
  jar
    .replace(/\.disabled$/, '')
    .replace(/\.jar$/, '')
    .split('-')
    .pop() || ''

export function MillidaModCard({ profile, jars, onChanged }: { profile: string; jars: ModFile[]; onChanged?: () => void }) {
  const t = useT()
  const [state, setState] = useState<MillidaModState | null>(null)
  const [skin, setSkin] = useState<SkinModState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const seq = useRef(0)

  const refresh = useCallback(async () => {
    const mine = ++seq.current
    const [mod, sw] = await Promise.allSettled([millidaModState(profile), skinModState(profile)])
    if (mine !== seq.current) return
    setState(mod.status === 'fulfilled' ? mod.value : null)
    setSkin(sw.status === 'fulfilled' ? sw.value : null)
    setError(mod.status === 'rejected' ? tx(mod.reason) : '')
  }, [profile])

  useEffect(() => {
    void refresh()
  }, [refresh])

  if (!state && !skin && !error) return null

  const globalOff = state ? !state.enabled : false
  const quarantine = skin?.quarantine ?? null
  const crashed = quarantine != null
  const chosenOn = skin ? (skin.millidaOn ?? skin.on) : true
  const on = !globalOff && chosenOn && !crashed
  const installed = state?.installed ?? ''
  const available = state?.available ?? ''
  const fresh = installed !== '' && installed === available
  const canInstall = on && available !== '' && !fresh
  const enabledJar = jars.find((j) => j.enabled)
  const disabledJar = jars.find((j) => !j.enabled)
  const shownJar = installed || disabledJar?.name || ''
  const version = quarantine || (shownJar ? jarVersion(shownJar) : '')
  const title = t('Косметика Millida')

  const act = async (run: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    let failure = ''
    try {
      await run()
      onChanged?.()
      if (done) showToast(done)
    } catch (e) {
      failure = tx(e)
    }
    await refresh()
    if (failure) setError(failure)
    setBusy(false)
  }

  const turnOn = () =>
    act(async () => {
      if (crashed) await liftMillidaModQuarantine(profile)
      if (!chosenOn) {
        if (disabledJar) await toggleContent(profile, 'mod', disabledJar.name, true)
        else await setSkinMod(profile, true)
      }
    }, t('Косметика Millida вернётся в сборку при следующем запуске'))

  const turnOff = () => act(() => (enabledJar ? toggleContent(profile, 'mod', enabledJar.name, false) : setSkinMod(profile, false)))

  const note = error
    ? error
    : globalOff
      ? state?.reason || ''
      : crashed
        ? quarantine
          ? t('Выключен после вылета игры (версия {version})', { version: quarantine })
          : t('Выключен после вылета игры')
        : !chosenOn
          ? skin?.offReason === 'removed'
            ? t('Удалён вручную')
            : t('Выключен вами')
          : fresh
            ? t('Установлен и подходит этой сборке')
            : installed
              ? t('Установлена другая версия — обновим')
              : available
                ? t('Скины, плащи, косметика и эмоции прямо в игре')
                : state?.reason || t('Под эту сборку мода пока нет')

  return (
    <div className={'bpg-row' + (on ? '' : ' off')} data-own-mod={crashed ? 'quarantine' : on ? 'on' : 'off'}>
      <div className="bpg-row-main">
        <span aria-hidden="true" />
        <span className="bpg-art">
          <Icon id="i-brush" />
        </span>
        <span className="bpg-body">
          <span className="bpg-title">
            <b>{title}</b>
            {on ? null : <span className="bpg-tag">{t('выключен')}</span>}
          </span>
          <span className="bpg-sub" title={note}>
            {note}
          </span>
        </span>
        <span className="bpg-ver">
          {crashed && !globalOff ? (
            <button className="btn sm secondary" data-own-mod-restore disabled={busy} onClick={() => void turnOn()}>
              {t('Включить снова')}
            </button>
          ) : canInstall ? (
            <button className="btn sm primary" disabled={busy} onClick={() => void act(() => millidaModInstall(profile))}>
              <Icon id="i-brush" />
              {busy ? t('Ставим…') : installed ? t('Обновить') : t('Установить')}
            </button>
          ) : (
            <>
              <b>{version || '—'}</b>
              <small>Millida</small>
            </>
          )}
        </span>
        <span className="bpg-acts">
          <span
            className={'tgl' + (on ? ' on' : '') + (busy || globalOff ? ' busy' : '')}
            data-tg-own-mod
            role="switch"
            aria-checked={on}
            aria-disabled={globalOff}
            aria-label={on ? t('Выключить {name}', { name: title }) : t('Включить {name}', { name: title })}
            tabIndex={0}
            onClick={() => {
              if (!busy && !globalOff) void (on ? turnOff() : turnOn())
            }}
            onKeyDown={(e) => {
              if (e.key !== ' ' && e.key !== 'Enter') return
              e.preventDefault()
              if (!busy && !globalOff) void (on ? turnOff() : turnOn())
            }}
          />
        </span>
      </div>
    </div>
  )
}
