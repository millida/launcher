import { ModalX } from '../components/ModalX'
import { useEffect, useMemo, useState } from 'react'
import { Icon } from '../components/Icon'
import { Select } from '../components/Select'
import { migrateProfile } from '../ipc/commands'
import { keyMigrate } from '../lib/installKeys'
import { useLoaderBlocks, type LoaderId } from '../lib/loaderSupport'
import { BUILD_NAME_MAX } from '../lib/format'
import { backdropClose } from '../lib/dismiss'
import { runInstall } from '../state/installs'
import { useMigrate } from '../state/migrate'
import { useProfiles } from '../state/profiles'
import { ensureMcVersionList, useMcVersionList, versionOptions } from '../state/mcVersionList'
import { closeModal, showToast, useUi } from '../state/ui'
import { t, tx, useT } from '../i18n'

const loaders = (): [string, string][] => [
  ['vanilla', t('Ванилла')],
  ['fabric', 'Fabric'],
  ['quilt', 'Quilt'],
  ['forge', 'Forge'],
  ['neoforge', 'NeoForge'],
]

function PlanSkeleton() {
  return (
    <div className="skel-rows" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="skel-row">
          <div className="skel" style={{ width: '18px', height: '18px', borderRadius: '6px' }}></div>
          <div className="skel skel-line" style={{ width: 40 + ((i * 17) % 45) + '%' }}></div>
        </div>
      ))}
    </div>
  )
}

export function MigrateBuildModal() {
  const t = useT()
  const modal = useUi((s) => s.modals.mgModal)
  const { profile, version, loader, plan, loading, error, set, load } = useMigrate()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const mcList = useMcVersionList((s) => s.list)
  const showSnapshots = useMcVersionList((s) => s.show)
  const verOpts = useMemo(() => versionOptions(mcList, showSnapshots, version), [mcList, showSnapshots, version])
  const verKind = mcList.find((v) => v.id === version)?.kind || 'release'
  const blocks = useLoaderBlocks(version, verKind, modal.open)
  const blockOf = (k: string): string | null => blocks[k as LoaderId] ?? null

  useEffect(() => {
    if (!modal.open) return
    setName('')
    setBusy(false)
    ensureMcVersionList().catch(() => {})
  }, [modal.open])

  useEffect(() => {
    if (!modal.open) return
    void load()
  }, [modal.open, profile, version, loader, load])

  if (!modal.open) return null
  const close = () => closeModal('mgModal')
  const target = name.trim() || (plan ? plan.suggested_name : '')

  const start = () => {
    if (!plan || busy || blockOf(loader)) return
    setBusy(true)
    const started = runInstall({
      key: keyMigrate(profile),
      title: target || profile,
      run: () => migrateProfile(profile, version, loader, null, name.trim() || null),
      onDone: (res) => {
        setBusy(false)
        close()
        useProfiles.getState().setSelected(res.profile.name)
        void useProfiles.getState().refresh()
        if (res.failed.length) {
          showToast(
            t('Сборка «{name}»: перенесли {moved}, не нашли {missing} — их придётся подобрать вручную', { name: res.profile.name, moved: res.moved, missing: res.failed.length }),
          )
        } else {
          showToast(t('Сборка «{name}» готова: перенесли модов — {n}', { name: res.profile.name, n: res.moved }), 'ok', 'achievement')
        }
      },
      onError: (e) => {
        setBusy(false)
        showToast(t('Перенести не вышло: {error}', { error: tx(e) }), 'error')
      },
    })
    if (!started) setBusy(false)
  }

  return (
    <div
      id="mgModal"
      className={'modal-bg' + (modal.open ? ' open' : '') + (modal.vis ? ' vis' : '')}
      {...backdropClose(close)}
    >
      <div className="modal mw-lg" style={{ maxHeight: '88%' }}>
        <ModalX onClick={close} />
        <h3>{t('Перенос сборки на другую версию')}</h3>
        <div className="sub">
          {t('Соберём копию «{name}» под другую версию Minecraft: миры, конфиги и настройки скопируем, а каждому моду подберём файл под новую версию. Исходная сборка останется как есть.', { name: profile ?? '' })}
        </div>
        <div style={{ display: 'flex', gap: '12px', margin: '16px 0 6px', flexWrap: 'wrap' }}>
          <div className="field" style={{ flex: '1 1 200px', margin: 0 }}>
            <label>{t('Новая версия Minecraft')}</label>
            <Select width="100%" value={version} options={verOpts} onChange={(v) => set({ version: v })} />
          </div>
          <div className="field" style={{ flex: '1 1 260px', margin: 0 }}>
            <label>{t('Название новой сборки')}</label>
            <div className="input">
              <input
                id="mgName"
                aria-label={t('Название новой сборки')}
                placeholder={plan ? plan.suggested_name : profile + ' ' + version}
                maxLength={BUILD_NAME_MAX}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          </div>
        </div>
        <div className="field" style={{ marginTop: '12px' }}>
          <label>{t('Загрузчик')}</label>
          <div className="segs">
            {loaders().map(([k, label]) => (
              <button
                key={k}
                className={'seg' + (loader === k ? ' on' : '')}
                data-mgl={k}
                disabled={!!blockOf(k)}
                title={blockOf(k) || undefined}
                onClick={() => set({ loader: k })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div style={{ maxHeight: '40vh', overflow: 'auto', margin: '14px 0' }}>
          {loading ? (
            <PlanSkeleton />
          ) : error ? (
            <p className="faint-note">{t('Не удалось проверить моды: {error}', { error: tx(error) })}</p>
          ) : plan ? (
            <>
              <div style={{ display: 'flex', gap: '8px', marginBottom: '10px', flexWrap: 'wrap' }}>
                <span className="pill acc">{t('переедут: {n}', { n: plan.ready })}</span>
                {plan.missing ? <span className="pill">{t('без версии: {n}', { n: plan.missing })}</span> : null}
                {plan.unlinked.length ? <span className="pill">{t('свои файлы: {n}', { n: plan.unlinked.length })}</span> : null}
              </div>
              {plan.items.map((it) => (
                <div key={it.file_name} className="mod-line">
                  <span
                    style={{
                      display: 'grid',
                      placeItems: 'center',
                      width: '18px',
                      height: '18px',
                      flex: 'none',
                      color: it.ok ? 'var(--m-accent)' : 'var(--m-fg-faint)',
                    }}
                  >
                    <Icon id={it.ok ? 'i-check' : 'i-alert'} />
                  </span>
                  <b>{it.title}</b>
                  {it.ok ? (
                    <span className="pill">{it.version_number || version}</span>
                  ) : (
                    <span style={{ fontSize: '12px', color: 'var(--m-fg-subtle)' }}>{tx(it.note)}</span>
                  )}
                </div>
              ))}
              {plan.unlinked.length ? (
                <p className="faint-note" style={{ marginTop: '10px' }}>
                  {t('Останутся в старой сборке — эти файлы не из каталога, подходящую версию для них взять неоткуда:')}{' '}
                  {plan.unlinked.join(', ')}
                </p>
              ) : null}
              {!plan.items.length && !plan.unlinked.length ? (
                <p className="faint-note">{t('В сборке нет модов — переедут миры, конфиги и ресурспаки.')}</p>
              ) : null}
            </>
          ) : null}
        </div>
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
          <button className="btn md secondary" id="mgCancel" data-sound="close" onClick={close}>
            {t('Отмена')}
          </button>
          <button className="btn md primary" id="mgGo" disabled={loading || busy || !plan || !!blockOf(loader)} onClick={start}>
            {busy ? t('Переносим…') : t('Перенести')}
          </button>
        </div>
      </div>
    </div>
  )
}
