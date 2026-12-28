import { Overlay } from '../components/v8/Overlay'
import { useEffect, useState } from 'react'
import { Icon } from '../components/Icon'
import { hasTauri } from '../ipc/tauri'
import { closeMoveSources, importExtras, importInstance, importPackFile, importPackwiz, moveBlockers, moveInstance, pickImportDir } from '../ipc/commands'
import { apiErrorText } from '../lib/apiError'
import '../styles/pixel/build-extras.css'
import { FtbBrowser } from '../components/build/FtbBrowser'
import type { FoundInstance, ImportExtra } from '../ipc/commands'
import { useProfiles } from '../state/profiles'
import { closeModal, showToast, useUi } from '../state/ui'
import { uiConfirm } from '../state/confirm'
import { addFound, freshFound, scanFound, useFoundBuilds } from '../state/foundBuilds'
import { batchSummary, errorText, launchersText, type RowResult } from '../lib/moves'
import { versionCover } from '../components/playhub/HubTiles'
import '../styles/pixel/import-found.css'
import { track } from '../lib/telemetry'
import { foundKey, leftBehindNote } from '../lib/imports'
import { fmtSize, LOADER_NAME } from '../lib/format'
import { usePackCode } from '../state/packCode'
import { millidaPackCode } from '../lib/packLink'
import { showReward } from '../components/reward/RewardReveal'
import { BuildIcon } from '../components/playhub/BuildIcon'
import { trackImportFailure } from '../lib/importTrack'
import { t, tx, useT } from '../i18n'
import { isPickCancelled } from '../lib/coreErrors'

const imported = (p: { name: string; icon?: string | null }) =>
  showReward({ level: 'mid', items: [{ name: p.name, art: <BuildIcon icon={p.icon} name={p.name} size={60} /> }], title: t('Сборка импортирована'), sub: p.name })

/// Где ищем сборки — показываем значками вместо абзаца со списком.
const SOURCES = ['Prism', 'MultiMC', 'CurseForge', 'GDLauncher', 'ATLauncher', 'Modrinth App', 'TLauncher']

/** С десяти сборок над списком появляется поиск. */
const SEARCH_FROM = 10

interface ExtrasPick {
  extras: ImportExtra[]
  chosen: Record<string, boolean>
}

export function ImportModal() {
  const t = useT()
  const modal = useUi((s) => s.modals.impModal)
  const close = () => closeModal('impModal')
  const profiles = useProfiles((s) => s.profiles)
  const { list, failed } = useFoundBuilds()
  const [off, setOff] = useState<Record<string, boolean>>({})
  const [picks, setPicks] = useState<Record<string, ExtrasPick>>({})
  const [openPick, setOpenPick] = useState('')
  /** Пока идёт перенос, строки стоят на месте: перенесённая уже есть в «Моих сборках» и из свежих выпала бы. */
  const [batch, setBatch] = useState<FoundInstance[] | null>(null)
  const [busy, setBusy] = useState('')
  const [results, setResults] = useState<Record<string, RowResult>>({})
  const [query, setQuery] = useState('')
  const [fileBusy, setFileBusy] = useState(false)
  const [linkOpen, setLinkOpen] = useState(false)
  const [link, setLink] = useState('')
  const [linkBusy, setLinkBusy] = useState(false)
  const [ftbOpen, setFtbOpen] = useState(false)

  const fromLink = () => {
    const url = link.trim()
    if (!url || linkBusy) return
    // A friend's millida.net/p/<code> link is a page of the site, not a pack.toml: it opens "by code".
    const code = millidaPackCode(url)
    if (code) {
      close()
      usePackCode.getState().show(code)
      return
    }
    if (!hasTauri()) {
      showToast(t('Доступно в приложении'), 'error')
      return
    }
    setLinkBusy(true)
    importPackwiz(url)
      .then((r) => {
        track('build_import', { source: 'packwiz' })
        useProfiles.getState().setSelected(r.profile)
        void useProfiles.getState().refresh()
        imported({ name: r.profile })
        if (r.skipped.length) showToast(t('Не скачались: {list}', { list: r.skipped.join(', ') }), 'error')
        close()
      })
      .catch((e) => {
        trackImportFailure('packwiz', e)
        showToast(apiErrorText(e, t('Не удалось поставить пак по ссылке')), 'error')
      })
      .finally(() => setLinkBusy(false))
  }

  const fromFile = () => {
    if (fileBusy) return
    if (!hasTauri()) {
      showToast(t('Импорт файлом доступен в приложении лаунчера'), 'error')
      return
    }
    setFileBusy(true)
    importPackFile()
      .then((p) => {
        track('build_import', { source: 'file', mc: p.version, loader: p.loader || (p.fabric ? 'fabric' : 'vanilla') })
        useProfiles.getState().setSelected(p.name)
        void useProfiles.getState().refresh()
        imported(p)
        close()
      })
      .catch((err) => {
        if (isPickCancelled(err)) return
        trackImportFailure('file', err)
        showToast('' + err, 'error')
      })
      .finally(() => setFileBusy(false))
  }

  // Сам ничего не нашёл — человек показывает папку (правка владельца 22:03):
  // .minecraft, папка экземпляров другого лаунчера или одна сборка.
  const fromDir = () => {
    if (!hasTauri()) {
      showToast(t('Доступно в приложении лаунчера'), 'error')
      return
    }
    pickImportDir()
      .then((l) => {
        if (!l) return
        if (!l.length) {
          showToast(t('В этой папке сборок нет'), 'error')
          return
        }
        addFound(l)
      })
      .catch((e) => showToast(t('Папка не открылась: {error}', { error: tx(e) }), 'error'))
  }

  useEffect(() => {
    if (!modal.open) return
    setOff({})
    setPicks({})
    setResults({})
    setBatch(null)
    setQuery('')
    void scanFound()
  }, [modal.open])

  const rows = batch ?? freshFound(list, profiles)
  const chosen = rows.filter((it) => !off[foundKey(it)] && results[foundKey(it)]?.kind !== 'ok')
  const want = query.trim().toLowerCase()
  const shown = want ? rows.filter((it) => (it.name + ' ' + it.version + ' ' + it.source).toLowerCase().includes(want)) : rows
  // «Выбрать все» касается того, что на виду: нашёл поиском — отметил или снял найденное.
  const free = shown.filter((it) => results[foundKey(it)]?.kind !== 'ok')
  const picked = free.filter((it) => !off[foundKey(it)])

  // В общей .minecraft рядом с игрой лежат чужие папки: предложенные отмечены сами, остальные человек отметит в строке.
  const copies = rows.filter((it) => !it.movable).map(foundKey).join('\n')
  useEffect(() => {
    if (!modal.open || !hasTauri()) return
    for (const it of rows) {
      const key = foundKey(it)
      if (it.movable || picks[key]) continue
      importExtras(it.path)
        .then((extras) => extras.length && setPicks((cur) => ({ ...cur, [key]: { extras, chosen: Object.fromEntries(extras.map((x) => [x.name, x.suggested])) } })))
        .catch((e) => console.warn('[import-extras]', it.name, e))
    }
  }, [modal.open, copies])

  /** Prism, MultiMC и Modrinth App держат файлы открытыми: их закрываем с согласия, игру — никогда. */
  const freeSources = async (paths: string[]): Promise<boolean> => {
    if (!paths.length || !hasTauri()) return true
    const held = await moveBlockers(paths)
    const names = (l: typeof held) => launchersText(l.map((b) => ({ launcher: tx(b.label) })))
    const games = held.filter((b) => b.game)
    if (games.length) {
      showToast(t('Закрой {where} перед переносом', { where: names(games) }), 'error')
      return false
    }
    if (!held.length) return true
    if (!(await uiConfirm(t('Закрыть {where} перед переносом', { where: names(held) }), { title: t('Перенести'), confirmLabel: t('Перенести'), danger: false }))) return false
    const left = await closeMoveSources(paths)
    if (left.length) showToast(t('Не получилось закрыть {where} — закрой вручную', { where: launchersText(left.map((l) => ({ launcher: tx(l) }))) }), 'error')
    return !left.length
  }

  const run = async () => {
    if (busy || !chosen.length) return
    const take = chosen
    setBatch(rows)
    setBusy(foundKey(take[0]!))
    try {
      if (!(await freeSources(take.filter((x) => x.movable).map((x) => x.path)))) return setBatch(null)
      const done: RowResult[] = []
      const leftBehind: string[] = []
      let one: { name: string; icon?: string | null } | null = null
      for (const it of take) {
        const key = foundKey(it)
        setBusy(key)
        let r: RowResult
        try {
          let profile
          if (!hasTauri()) {
            await new Promise((ok) => setTimeout(ok, 900))
            profile = { name: it.name, version: it.version, fabric: it.loader === 'fabric', loader: it.loader, icon: null }
            useProfiles.setState((s) => ({ profiles: [...s.profiles, profile!] }))
          } else if (it.movable) profile = (await moveInstance(it.path)).profile
          else {
            const pick = picks[key]
            const got = await importInstance(it.path, it.name, it.version, it.loader, pick?.extras.filter((x) => pick.chosen[x.name]).map((x) => x.name))
            leftBehind.push(...got.left_behind)
            profile = got.profile
          }
          track('build_import', { source: it.source, mc: it.version, loader: it.loader })
          useProfiles.getState().setSelected(profile.name)
          one = profile
          r = { kind: 'ok', outcome: { profile } }
        } catch (e) {
          console.error('[import]', it.name, e)
          trackImportFailure(it.source, e, it)
          r = { kind: 'error', text: errorText(e) }
        }
        done.push(r)
        setResults((m) => ({ ...m, [key]: r }))
      }
      if (hasTauri()) await useProfiles.getState().refresh()
      const note = leftBehindNote(leftBehind)
      if (note) showToast(note, 'error')
      const sum = batchSummary(done)
      if (sum.kind !== 'ok') return showToast(sum.text, 'error')
      close()
      if (take.length === 1 && one) imported(one)
      else showToast(sum.text, 'ok', 'achievement')
    } catch (e) {
      console.error('[import]', e)
      showToast(errorText(e), 'error')
    } finally {
      setBusy('')
    }
  }

  if (!modal.open) return null
  return (
    <Overlay center size={680} id="impModal" title={t('Импорт сборок')} onClose={close}>
      <div>
        {/* Другие входы — сверху одной строкой, под ними найденные сборки, снизу всегда видна «Перенести» (владелец 26.12.2026). */}
        <div className="imf-ways">
          <button data-track="import_way_folder" onClick={fromDir}>
            <Icon id="i-folder" />
            <b>{t('Из папки')}</b>
          </button>
          <button data-track="import_way_file" onClick={fromFile} disabled={fileBusy}>
            <Icon id="i-upload" />
            <b>{t('Из файла')}</b>
          </button>
          <button
            data-sound="open"
            data-track="import_way_code"
            onClick={() => {
              close()
              usePackCode.getState().show()
            }}
          >
            <Icon id="i-link" />
            <b>{t('По коду')}</b>
          </button>
          <button className={linkOpen ? 'on' : ''} data-track="import_way_link" aria-expanded={linkOpen} onClick={() => setLinkOpen((v) => !v)}>
            <Icon id="i-globe" />
            <b>{t('По ссылке')}</b>
          </button>
          <button data-track="import_way_ftb" onClick={() => setFtbOpen(true)}>
            <Icon id="i-box" />
            <b>FTB</b>
          </button>
        </div>
        {linkOpen ? (
          <div className="bx-link-row">
            <div className="input sm" style={{ flex: 1 }}>
              <input
                autoFocus
                value={link}
                spellCheck={false}
                placeholder="https://…/pack.toml"
                onChange={(e) => setLink(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && fromLink()}
              />
            </div>
            <button className="btn sm primary" disabled={!link.trim() || linkBusy} onClick={fromLink}>
              {linkBusy ? t('Ставим…') : t('Поставить')}
            </button>
          </div>
        ) : null}
        {list === null && !failed ? (
          <div className="bx-skel-list" aria-busy="true">
            <span className="skel" />
            <span className="skel" />
          </div>
        ) : rows.length ? (
          <>
            <div className="imf-tools">
              <label>
                <input
                  type="checkbox"
                  checked={free.length > 0 && picked.length === free.length}
                  disabled={!!busy || !free.length}
                  onChange={(e) => setOff((m) => ({ ...m, ...Object.fromEntries(free.map((it) => [foundKey(it), !e.target.checked])) }))}
                />
                <b>{t('Выбрать все')}</b>
              </label>
              {rows.length >= SEARCH_FROM ? (
                <div className="input sm">
                  <Icon id="i-search" />
                  <input value={query} spellCheck={false} placeholder={t('Поиск')} aria-label={t('Поиск')} onChange={(e) => setQuery(e.target.value)} />
                </div>
              ) : null}
            </div>
            <div id="impList" className="imf-list">
              {shown.map((it) => {
                const key = foundKey(it)
                const r = results[key]
                const pick = picks[key]
                const on = r?.kind === 'ok' || !off[key]
                return (
                  <div className={'imf-row' + (on ? ' is-on' : '')} key={key}>
                    <label className="imf-main">
                      <span className="imf-art">
                        <img src={versionCover(it.version)} alt="" draggable={false} onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
                      </span>
                      <span className="imf-text">
                        <b>{it.name}</b>
                        <span>{LOADER_NAME({ name: '', version: it.version, fabric: it.loader === 'fabric', loader: it.loader }) + ' ' + it.version}</span>
                        {r?.kind === 'error' ? <small>{r.text}</small> : null}
                      </span>
                      <span className="pill">{it.source}</span>
                      {busy === key ? (
                        <span className="spin" />
                      ) : r?.kind === 'ok' ? (
                        <Icon id="i-check" />
                      ) : (
                        <input type="checkbox" checked={on} disabled={!!busy} onChange={(e) => setOff((m) => ({ ...m, [key]: !e.target.checked }))} />
                      )}
                    </label>
                    {pick ? (
                      <button type="button" className="imf-more" aria-expanded={openPick === key} disabled={!!busy} onClick={() => setOpenPick(openPick === key ? '' : key)}>
                        + {pick.extras.filter((x) => pick.chosen[x.name]).map((x) => x.name).join(', ') || pick.extras.length}
                      </button>
                    ) : null}
                    {pick && openPick === key ? (
                      <div className="imf-extras">
                        <div className="faint-note">{t('Папки модов в общей .minecraft. Отметь, какие перенести в сборку')}</div>
                        {pick.extras.map((x) => (
                          <label key={x.name}>
                            <input
                              type="checkbox"
                              checked={!!pick.chosen[x.name]}
                              onChange={(e) => setPicks((cur) => ({ ...cur, [key]: { ...pick, chosen: { ...pick.chosen, [x.name]: e.target.checked } } }))}
                            />
                            <b>{x.name}</b>
                            {x.bytes ? <small>{fmtSize(x.bytes)}</small> : null}
                          </label>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
            <button className="btn lg primary imf-go" data-track="import_take" disabled={!!busy || !chosen.length} onClick={() => void run()}>
              {busy ? t('Переносим…') : t('Перенести') + ' ' + chosen.length}
            </button>
          </>
        ) : (
          <div className="imf-none">
            <b>{failed ? t('Не получилось поискать') : t('Других лаунчеров не нашли')}</b>
            <button className="btn lg primary imf-go" data-track="import_folder" onClick={fromDir}>
              <Icon id="i-folder" /> {t('Выбрать папку')}
            </button>
            <div className="bx-chips">
              {SOURCES.map((x) => (
                <span className="pill" key={x}>
                  {x}
                </span>
              ))}
            </div>
          </div>
        )}
        {ftbOpen ? (
          <FtbBrowser
            onClose={() => setFtbOpen(false)}
            onInstalled={(p) => {
              track('build_import', { source: 'ftb', mc: p.version, loader: p.loader || 'vanilla' })
              useProfiles.getState().setSelected(p.name)
              void useProfiles.getState().refresh()
              imported(p)
              setFtbOpen(false)
              close()
            }}
          />
        ) : null}
      </div>
    </Overlay>
  )
}
