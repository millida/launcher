import { useCallback, useEffect, useState } from 'react'
import { hasTauri } from '../ipc/tauri'
import { millidaModEnabled, millidaModFits, millidaModState, setMillidaModEnabled, setSkinMod, skinModState } from '../ipc/commands'
import { loaderId } from '../lib/format'
import { modOffWanted, parseHidden } from '../lib/modOff'
import { readPref, writePref } from '../lib/prefs'
import { useProfiles } from '../state/profiles'
import { useWornCount } from '../state/worn'
import { showToast } from '../state/ui'
import { tx, useT } from '../i18n'
import { Icon } from './Icon'
import '../styles/pixel/mod-off.css'

const HIDE = 'm-modoff-hide'

interface Off {
  profile: string
  enabled: boolean
  version: string
}

/** One quiet line where the figure stands: what is worn is not in the game, because the mod of this build is off. */
export function ModOffNote({ profile, on }: { profile: string | null | undefined; on: boolean }) {
  const t = useT()
  const worn = useWornCount((s) => s.count)
  const build = useProfiles((s) => s.profiles.find((p) => p.name === profile))
  const version = build?.version || ''
  const loader = build ? loaderId(build) : 'vanilla'
  const [off, setOff] = useState<Off | null>(null)
  const [busy, setBusy] = useState(false)

  const look = useCallback(async (): Promise<Off | null> => {
    // `?preview=user&modoff=1`: the browser has no core to ask, the line is shown for a look at it.
    if (import.meta.env.DEV && !hasTauri() && new URLSearchParams(location.search).has('modoff')) return { profile: profile ?? '', enabled: true, version: '' }
    if (!hasTauri() || !profile || !worn || !version || loader === 'vanilla') return null
    const [enabled, skin] = await Promise.all([millidaModEnabled(), skinModState(profile)])
    // A build the mod brought down is not offered it back: the next version returns there by itself.
    if (skin.quarantine || (enabled && skin.millidaOn !== false)) return null
    const [fits, state] = await Promise.all([millidaModFits(version, loader), millidaModState(profile)])
    const facts = { worn, enabled, on: skin.millidaOn !== false, fits, version: state.version }
    return modOffWanted(facts, parseHidden(readPref(HIDE, '')), Date.now()) ? { profile, enabled, version: state.version } : null
  }, [profile, worn, version, loader])

  useEffect(() => {
    if (!on) return
    let alive = true
    look()
      .catch(() => null)
      .then((r) => alive && setOff(r))
    return () => {
      alive = false
    }
  }, [look, on])

  if (!off || off.profile !== (profile ?? '')) return null

  const turnOn = async () => {
    setBusy(true)
    try {
      if (!off.enabled) await setMillidaModEnabled(true)
      await setSkinMod(off.profile, true)
      setOff(null)
      showToast(t('Косметика Millida вернётся в сборку при следующем запуске'), 'ok')
    } catch (e) {
      showToast(tx(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const hide = () => {
    writePref(HIDE, JSON.stringify({ at: Date.now(), version: off.version }))
    setOff(null)
  }

  return (
    <div className="mod-off">
      <span>{t('Вещи не видно в игре: мод выключен')}</span>
      <button className="btn sm secondary" data-track="mod_off_enable" disabled={busy} onClick={() => void turnOn()}>
        {t('Включить')}
      </button>
      <button className="mod-off-x" data-track="mod_off_hide" aria-label={t('Скрыть')} onClick={hide}>
        <Icon id="i-x" />
      </button>
    </div>
  )
}
