import { ModalX } from './ModalX'
import { honestOnline } from '../lib/onlineHonest'
import { useEffect, useRef, useState } from 'react'
import { useT } from '../i18n'
import { Icon } from './Icon'
import { fmtN, motdParts } from '../lib/format'
import { useProfiles } from '../state/profiles'
import { setNewBuildPreset } from '../state/newBuild'
import { quickJoin } from '../lib/joinServer'
import { openModal, showToast } from '../state/ui'
import { useServerDetail } from '../state/serverDetail'
import { licenseRequired } from '../state/servers'
import { copyText } from '../lib/clipboard'
import { serverVersions, versionFits } from '../lib/mcVersion'
import { backdropClose } from '../lib/dismiss'
import { versionRange } from './ServerRow'
import { joinAddr } from '../lib/ownServer'

export function ServerDetail() {
  const t = useT()
  const { sv, close } = useServerDetail()
  const [label, setLabel] = useState('Играть')
  const busy = useRef(false)

  useEffect(() => {
    if (!sv) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [sv, close])

  if (!sv) return null
  const on = sv.isOnline

  const copyIp = async () => {
    if (!sv.ip) return
    showToast((await copyText(sv.ip)) ? t('Адрес скопирован: {ip}', { ip: sv.ip }) : t('Скопируй адрес вручную: {ip}', { ip: sv.ip }))
  }

  const join = () => {
    if (busy.current) return
    busy.current = true
    setLabel('Подготовка…')
    quickJoin(joinAddr(sv), sv.name || t('Сервер'), licenseRequired(sv.lic), sv.versions)
      .then(() => close())
      .catch(() => {})
      .finally(() => {
        setLabel('Играть')
        busy.current = false
      })
  }

  const wanted = serverVersions(sv.versions)
  const serverVersion = wanted[0] || ''
  const hasBuildForServer = useProfiles.getState().profiles.some((p) => versionFits(p.version, wanted))

  const makeBuild = () => {
    setNewBuildPreset({ version: serverVersion, name: (sv.name || t('Сервер')).slice(0, 24) })
    close()
    openModal('nbModal')
  }

  return (
    <div
      className="modal-bg open vis"
      style={{ zIndex: 190 }}
      {...backdropClose(close)}
    >
      <div
        className="modal mw-md srv-detail"
        style={{ padding: 0, overflow: 'hidden' }}
        data-section="server_detail"
        data-kind="server"
        data-id={sv.slug || sv.ip || undefined}
      >
        <ModalX onClick={close} />
        <div className="srv-detail-banner">
          {sv.banner ? (
            <img src={sv.banner} alt="" onError={(e) => e.currentTarget.remove()} />
          ) : sv.motd ? (
            <span className="motd">
              {motdParts(sv.motd).map((p, i) => (
                <span key={i} style={{ color: p.color, ...(p.bold ? { fontWeight: 700 } : {}) }}>
                  {p.text}
                </span>
              ))}
            </span>
          ) : null}
          <button className="srv-detail-close" data-sound="close" data-track="close" onClick={close} aria-label={t('Закрыть')}>
            <Icon id="i-x" />
          </button>
        </div>

        <div className="srv-detail-body">
          <div className="srv-detail-head">
            <span className="srv-detail-logo">
              {sv.logo ? (
                <img src={sv.logo} alt="" onError={(e) => ((e.currentTarget.parentNode as HTMLElement).textContent = sv.name[0] || '?')} />
              ) : (
                sv.name[0] || '?'
              )}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h3 style={{ marginBottom: '4px' }}>{sv.name}</h3>
              <div className="srv-detail-tags">
                {sv.cat ? <span className="pill">{sv.cat}</span> : null}
                {sv.lic === 'CRACKED' ? <span className="pill">{t('Вход по нику')}</span> : null}
                {on ? (
                  <span className="pill acc">
                    <span className="dot"></span> {sv.onlineApprox ? '~' : ''}
                    {t('{n} онлайн', { n: fmtN(honestOnline(sv)) })}
                  </span>
                ) : (
                  <span className="pill">{t('офлайн')}</span>
                )}
              </div>
            </div>
          </div>

          {sv.desc ? <p className="srv-detail-desc">{sv.desc}</p> : null}

          <div className="srv-detail-facts">
            {sv.versions && sv.versions.length ? (
              <div className="srv-detail-fact">
                <Icon id="i-blocks" />
                <b>{versionRange(sv.versions)}</b>
              </div>
            ) : null}
            {sv.ip ? (
              <button className="srv-detail-fact as-btn" data-track="copy_ip" onClick={copyIp} aria-label={t('Скопировать адрес')}>
                <Icon id="i-link" />
                <b>{sv.ip}</b>
                <Icon id="i-copy" />
              </button>
            ) : null}
          </div>

          {wanted.length && !hasBuildForServer ? (
            <p className="cat-warn">
              <Icon id="i-alert" />
              {t('Нет сборки под {version}', { version: versionRange(wanted) })}
            </p>
          ) : null}

          <div style={{ display: 'flex', gap: '10px', marginTop: '18px', flexWrap: 'wrap' }}>
            {sv.ip ? (
              <button className="btn md primary" style={{ flex: 1 }} disabled={!on || busy.current} data-track="join" onClick={join}>
                <Icon id="i-play" /> {t(label)}
              </button>
            ) : (
              <span className="pill" style={{ flex: 1, justifyContent: 'center', display: 'flex', alignItems: 'center' }}>
                {t('Вход по заявке')}
              </span>
            )}
            <button className="btn md secondary" data-track="server_make_build" onClick={makeBuild}>
              <Icon id="i-plus" />
              {hasBuildForServer ? t('Ещё сборка') : serverVersion ? t('Сборка {version}', { version: serverVersion }) : t('Сборка под сервер')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
