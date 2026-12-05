import { useEffect, useMemo, useState } from 'react'
import { createProfile, setHorizon } from '../../ipc/commands'
import { hasTauri } from '../../ipc/tauri'
import { randomIcon } from '../../lib/buildIcon'
import { loaderId } from '../../lib/format'
import { HORIZON_VERSION, horizonFits } from '../../lib/horizon'
import { HORIZON_MODS, contentOnly, modFits, useHorizonMods } from '../../lib/horizonMods'
import type { HorizonModEntry } from '../../lib/horizonMods'
import { useProfiles } from '../../state/profiles'
import { autoBuildName } from '../../state/newBuild'
import { showToast } from '../../state/ui'
import { tx, useT } from '../../i18n'
import { CatalogNotice } from '../catalog/CatalogShell'
import { CatalogRow } from '../catalog/CatalogRow'
import '../../styles/pixel/horizon.css'

/** Every build that Play starts through Horizon: vanilla 26.3. */
export function useHorizonBuilds(): string[] {
  const profiles = useProfiles((s) => s.profiles)
  return useMemo(() => profiles.filter((p) => horizonFits(p.version, loaderId(p))).map((p) => p.name), [profiles])
}

function Row({ m, profile }: { m: HorizonModEntry; profile: string }) {
  const t = useT()
  const have = useHorizonMods((s) => s.byBuild[profile]?.[m.id])
  const busy = useHorizonMods((s) => s.busy)
  const { install, remove } = useHorizonMods.getState()
  const fail = (e: unknown) => showToast(t('Не удалось поставить мод: {error}', { error: tx(e) }), 'error')
  const wait = busy === m.id
  const old = !!have && !!m.version && have.version !== m.version
  const act = !modFits(m)
    ? { label: t('Скоро'), done: true, disabled: true, onClick: () => {} }
    : have && !old
      ? {
          label: t('Удалить'),
          done: true,
          disabled: wait,
          onClick: () =>
            void remove(profile, m.id)
              .then(() => showToast(t('Мод удалён'), 'ok'))
              .catch(fail),
        }
      : {
          label: old ? t('Обновить') : t('Установить'),
          disabled: !!busy,
          onClick: () =>
            void install(profile, m.id)
              .then(() => showToast(t('Мод «{name}» установлен', { name: m.name }), 'ok'))
              .catch(fail),
        }
  return (
    <CatalogRow
      fallbackIcon="i-blocks"
      title={m.name}
      author={m.author}
      desc={t(m.summary)}
      aside={modFits(m) && contentOnly(m) ? <span className="hz-badge">{t('Только контент')}</span> : undefined}
      action={act}
      attrs={{ 'data-hzmod': m.id }}
      buttonClass={wait ? 'cat-busy' : undefined}
    />
  )
}

/** Horizon's mod catalogue for one build: install, remove, update. */
export function HorizonMods({ profile, q = '' }: { profile: string; q?: string }) {
  const load = useHorizonMods((s) => s.load)
  useEffect(() => {
    void load(profile).catch(() => {})
  }, [profile, load])
  return (
    <div className="stack hz-mods">
      {HORIZON_MODS.filter((m) => !q.trim() || (m.name + ' ' + m.summary).toLowerCase().includes(q.trim().toLowerCase())).map((m) => (
        <Row key={m.id} m={m} profile={profile} />
      ))}
    </div>
  )
}

/** The section of Millida's catalogue: pick a Horizon build, or make one with a single button. */
export function HorizonModsPane({ q = '' }: { q?: string }) {
  const t = useT()
  const builds = useHorizonBuilds()
  const selected = useProfiles((s) => s.selected)
  const [pick, setPick] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const target = pick && builds.includes(pick) ? pick : selected && builds.includes(selected) ? selected : builds[0] || null

  const create = async () => {
    if (busy) return
    setBusy(true)
    const names = useProfiles.getState().profiles.map((p) => p.name)
    const nm = autoBuildName(HORIZON_VERSION, names)
    try {
      if (hasTauri()) {
        const p = await createProfile(nm, HORIZON_VERSION, false, 'vanilla', randomIcon(), null)
        await setHorizon(p.name, true).catch(() => {})
        await useProfiles.getState().refresh()
        setPick(p.name)
      } else {
        useProfiles.setState((s) => ({ profiles: [...s.profiles, { name: nm, version: HORIZON_VERSION, fabric: false, loader: 'vanilla', icon: randomIcon() }] }))
        setPick(nm)
      }
    } catch (e) {
      showToast(t('Не удалось создать сборку: {error}', { error: tx(e) }), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="hz-pane">
      {target ? (
        <>
          {builds.length > 1 ? (
            <div className="segs hz-builds" role="tablist">
              {builds.slice(0, 6).map((b) => (
                <button key={b} className={'seg' + (b === target ? ' on' : '')} onClick={() => setPick(b)}>
                  {b}
                </button>
              ))}
            </div>
          ) : null}
          <HorizonMods profile={target} q={q} />
        </>
      ) : (
        <CatalogNotice note={{ icon: 'i-blocks', title: t('Нужна сборка Horizon'), action: { label: t('Создать сборку Horizon'), primary: true, onClick: () => void create() } }} />
      )}
    </div>
  )
}
