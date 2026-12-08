import { useState } from 'react'
import { Icon } from '../Icon'
import { Select } from '../Select'
import { hasTauri } from '../../ipc/tauri'
import { createProfile, installVersion, setFpsBoost } from '../../ipc/commands'
import { hardwareVideo } from '../../lib/perfTier'
import { realLaunch } from '../../lib/launch'
import { randomIcon } from '../../lib/buildIcon'
import { trackFailure } from '../../lib/telemetry'
import { useProfiles } from '../../state/profiles'
import { openBuildSettings } from '../../state/instance'
import { showToast } from '../../state/ui'
import { tx, useT } from '../../i18n'
import {
  PRESET_CARDS,
  isSoon,
  pickedSub,
  presetProfileName,
  readPicks,
  verifiedSubs,
  writePicks,
  type PresetCard,
} from '../../lib/versionPresets'
import '../../styles/pixel/versions.css'

const SEL_KEY = 'm-ver-sel'
const LOADER_LABEL = { fabric: 'Fabric', forge: 'Forge' } as const

const VIA_PROJECT = 'viafabricplus'

async function installPinnedVia(profile: string, versionId: string): Promise<void> {
  try {
    const got = await installVersion(VIA_PROJECT, versionId, profile, 'mod')
    if (got.mismatch) trackFailure('versions', got.mismatch, { step: 'via', versionId })
  } catch (e) {
    trackFailure('versions', e, { step: 'via', versionId })
  }
}

function readSel(): string {
  try {
    return localStorage.getItem(SEL_KEY) || PRESET_CARDS[0].id
  } catch {
    return PRESET_CARDS[0].id
  }
}

/**
 * Блок «Minecraft» первого входа: десять готовых версий и ряд выбранной
 * (подверсия, состав набора, «Играть»). Карточки — тот же `.ph-card`, что у остального хаба.
 */
export function VersionsView() {
  const t = useT()
  const profiles = useProfiles((s) => s.profiles)
  const [sel, setSel] = useState(readSel)
  const [picks, setPicks] = useState(readPicks)
  const [busy, setBusy] = useState<string | null>(null)

  const card = PRESET_CARDS.find((c) => c.id === sel) || PRESET_CARDS[0]
  const sub = pickedSub(card, picks)
  const soon = isSoon(card)

  const choose = (id: string) => {
    setSel(id)
    try {
      localStorage.setItem(SEL_KEY, id)
    } catch {}
  }

  const pickSub = (mc: string) => {
    const next = { ...picks, [card.id]: mc }
    setPicks(next)
    writePicks(next)
  }

  /** Профиль под выбранную подверсию: есть — берём, нет — собираем набор. */
  const ensure = async (c: PresetCard): Promise<string | null> => {
    const s = pickedSub(c, picks)
    if (!s) return null
    if (!hasTauri()) {
      showToast(t('Доступно в приложении'))
      return null
    }
    const name = presetProfileName(s)
    if (profiles.some((p) => p.name === name)) return name
    setBusy(c.id)
    try {
      await createProfile(name, s.mc, s.loader === 'fabric', s.loader, randomIcon(), null)
      await setFpsBoost(name, true, false, await hardwareVideo()).catch(() => undefined)
      if (s.via) await installPinnedVia(name, s.via)
      await useProfiles.getState().refresh()
      return name
    } catch (e) {
      showToast(t('Не удалось собрать профиль: {error}', { error: tx(e) }), 'error')
      return null
    } finally {
      setBusy(null)
    }
  }

  const play = async (c: PresetCard) => {
    const name = await ensure(c)
    if (name) realLaunch(name)
  }

  const settings = async (c: PresetCard) => {
    const name = await ensure(c)
    if (name) openBuildSettings(name, 'content', false)
  }

  const subOptions = verifiedSubs(card).map((s) => ({ value: s.mc, label: s.mc }))
  const shown = sub || card.subs[0]

  return (
    <div className="vz" data-section="versions" data-src="hub_card">
      <div className="hub-grid vz-grid" role="listbox" aria-label={t('Версии')}>
        {[...PRESET_CARDS.filter((c) => !isSoon(c)), ...PRESET_CARDS.filter(isSoon)].map((c) => {
          const s = pickedSub(c, picks) || c.subs[0]
          const cs = isSoon(c)
          const on = c.id === card.id
          return (
            <button
              key={c.id}
              type="button"
              role="option"
              aria-selected={on}
              className={'ph-card vz-card' + (on ? ' on' : '') + (cs ? ' soon' : '')}
              data-sound="nav"
              data-kind="version"
              data-id={c.id}
              onClick={() => choose(c.id)}
              onDoubleClick={() => !cs && void play(c)}
            >
              <span className="ph-card-art">
                {c.cover ? <img src={c.cover} alt="" loading="lazy" draggable={false} /> : null}
                {cs ? <span className="ph-card-tag vz-soon">{t('Скоро')}</span> : null}
              </span>
              <span className="ph-card-body">
                <b>{'Millida ' + c.id}</b>
                <span className="ph-card-meta">{s.mc + ' · ' + LOADER_LABEL[s.loader]}</span>
              </span>
              <span
                className="mk-px-ring"
                aria-hidden="true"
                style={{ ['--px-n' as string]: '10px', ['--px-fw' as string]: '3px', ['--px-f' as string]: on ? 'var(--m-accent)' : 'transparent' }}
              />
            </button>
          )
        })}
      </div>

      <div className="vz-bar card">
        <div className="vz-bar-name">
          <b>{'Millida ' + card.id}</b>
          <span>{shown ? LOADER_LABEL[shown.loader] : ''}</span>
        </div>
        <div className="vz-bar-ver">
          {soon ? (
            <span className="vz-val">{t('Скоро')}</span>
          ) : (
            <Select value={sub ? sub.mc : ''} options={subOptions} onChange={pickSub} width={130} disabled={subOptions.length < 2} />
          )}
        </div>
        <ul className="vz-set">
          <li><Icon id="i-check" />{t('Мод Millida')}</li>
          {sub && sub.mc !== '1.7.10' ? <li><Icon id="i-check" />{t('Моды на FPS')}</li> : null}
          {sub && sub.via ? <li><Icon id="i-check" />ViaFabricPlus</li> : null}
        </ul>
        <div className="vz-acts">
          <button
            type="button"
            className="btn md secondary vz-gear"
            aria-label={t('Настройки')}
            disabled={soon || busy === card.id}
            onClick={() => void settings(card)}
          >
            <Icon id="i-settings" />
          </button>
          <button type="button" className="btn md primary vz-play" disabled={soon || busy === card.id} onClick={() => void play(card)}>
            <Icon id={soon ? 'i-clock' : 'i-play'} />
            {soon ? t('Скоро') : busy === card.id ? t('Собираем…') : t('Играть')}
          </button>
        </div>
      </div>
    </div>
  )
}
