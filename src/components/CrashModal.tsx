import { Overlay } from './v8/Overlay'
import { useEffect, useState } from 'react'
import { Icon } from './Icon'
import { hasTauri } from '../ipc/tauri'
import { applyCrashFix, listContent, listProfiles, openProfileFolder, openUrl, readLog, toggleContent } from '../ipc/commands'
import type { CrashInfo } from '../ipc/events'
import { copyText } from '../lib/clipboard'
import { showToast, type ToastAction } from '../state/ui'
import { filesDisabledBy, undoRestoreGood } from '../lib/crashUndo'
import { NOTHING_TO_REPAIR, markFixApplied, modFixOf, repairChangedFiles, runRepair } from '../lib/repair'
import { useCrash } from '../state/crash'
import { openBisect } from '../state/bisect'
import { autoSearch, canSearchAlone } from '../lib/bisectAuto'
import { buildCrashReport, LAUNCH_LOG, shareCrashLog } from '../lib/crashSupport'
import { siteUrl } from '../lib/siteUrl'
import { supportUrl } from '../lib/api'
import { crashAskBody, crashDisableOffers } from '../lib/crashAi'
import { milliCrash } from '../lib/milli'
import { useHasMillida } from '../state/auth'
import { Milli } from './milli/Milli'
import { PackStopped } from './PackStopped'
import { Ogonek } from './ogonek/Ogonek'
import { crashTitle, crashWhy, isModCrash } from '../lib/crashWhy'
import { exactCrashFix } from '../lib/liveLog'
import { crashTones, isUnknownKind, suspectsOf } from '../lib/crashCulprit'
import { t, tx, useT } from '../i18n'
import { explainFolderFailure } from '../lib/folderOpen'

const SUPPORT_ACT = 'support'
/** Строк «что вернём» в окне: дальше — числом, иначе кнопки уезжают за край. */
const WAY_BACK_SHOWN = 6
const AGAIN_ROW = 2

/** Починка из окна вылета — в телеметрию crash_guard (manual): видно, что лаунчер не смог сам. */
function manual(info: CrashInfo, fix: string, arg: string | undefined, ok: boolean) {
  void import('../lib/crashGuard').then((g) => g.guardManual(info.profile, info.kind, fix, arg, ok))
}

/** A fix that switched mods off is a guess the player may disagree with, so the toast offers to undo it. */
function undoDisable(profile: string, kind: string, arg: string | undefined): ToastAction | undefined {
  if (kind === 'restore-good') return undoRestoreGood(profile)
  const files = filesDisabledBy(kind, arg)
  if (!files.length) return undefined
  return {
    label: t('Вернуть'),
    run: () => {
      void Promise.all(files.map((f) => toggleContent(profile, 'mod', f, true)))
        .then(() => showToast(t('Моды снова включены'), 'ok'))
        .catch((e) => showToast(tx(e), 'error'))
    },
  }
}

export function CrashModal() {
  const t = useT()
  const { info, close } = useCrash()
  const [showTail, setShowTail] = useState(false)
  const [repairing, setRepairing] = useState(false)
  const [acting, setActing] = useState('')

  useEffect(() => {
    if (!info) return
    setShowTail(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [info, close])

  if (!info) return null
  if (info.kind === 'pack_stopped') return <PackStopped info={info} close={close} />
  const why = crashWhy(info)
  // Одна главная кнопка: если ядро нашло точную причину (выключить мод,
  // сменить Java), главное действие — её исправление; общая «Починить сборку»
  // тогда вторая. Раньше точный фикс был мелкой серой кнопкой, а зелёной —
  // общая починка, которая эту причину не лечит (аудит 22.09.2026).
  const fixes = (info.actions ?? []).filter((a) => a.kind !== 'repair' && a.kind !== 'fix-plan' && a.kind !== 'share-log')
  const planSteps = (info.actions ?? []).find((a) => a.kind === 'fix-plan')?.steps ?? []
  const addedMods = fixes.find((a) => a.kind === 'disable-added')?.steps ?? []
  const wayBack = fixes.find((a) => a.kind === 'restore-good')?.steps ?? []
  const mainFix = exactCrashFix(info.actions)
  const hasMainFix = !!mainFix
  const noCause = isUnknownKind(info.kind)
  // Поиск идёт без игрока, если сборка падает сама на старте. Со второго вылета подряд это главная кнопка:
  // после первого 42 % сборок просто запускаются снова.
  const alone = canSearchAlone(info.ranS)
  const again = alone && (info.row ?? 0) >= AGAIN_ROW
  const tone = crashTones({ noCause, mainFix: hasMainFix, again })
  // Окно про виновника: главная кнопка первой, сразу под строкой про него (штаб 15.12).
  const lead = (x: string) => ((noCause || again) && x === 'primary' ? { order: -1 } : undefined)
  const mainFixKey = mainFix ? mainFix.kind + (mainFix.arg ?? '') : ''
  const repairWithMilli = () => {
    void import('../lib/milliDoctor').then(async (d) => {
      d.startMilliDoctor()
      const { text, action } = d.crashAction(info)
      close()
      await d.openMilliInCatalog('crash')
      void d.pushMilliAction(text, action, [t('Почему так?'), t('Осмотри сборку')])
    })
  }
  return (
    <Overlay center size={480} label={crashTitle(info.kind)} onClose={close}>
      <div>
        <div className="crash-head">
          {/* Шапка — наш 3D-значок; Милли только на кнопке «Починить с Милли» (владелец 06.12, третий круг). */}
          <span className="crash-ic">
            <Icon id="i-alert" />
          </span>
          <div>
            <h3>{crashTitle(info.kind)}</h3>
            <div className="sub" style={{ marginTop: '2px' }}>
              {info.profile}
            </div>
          </div>
        </div>
        <p className={'crash-reason' + (noCause ? ' verdict' : '')}>{noCause ? t('Причину не нашли') : tx(info.reason)}</p>
        {why ? <p className="crash-plan">{why}</p> : null}
        {planSteps.length ? (
          <div className="crash-plan">
            <span>{t('Починка сделает:')}</span>
            <ul>
              {planSteps.map((s) => (
                <li key={s}>{tx(s)}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {addedMods.length ? (
          <div className="crash-plan">
            <span>{info.driverAgain ? t('Последние моды:') : t('Добавлены после последнего удачного запуска:')}</span>
            <ul>
              {addedMods.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {wayBack.length ? (
          <div className="crash-plan">
            <span>{t('Что вернём:')}</span>
            <ul>
              {wayBack.slice(0, WAY_BACK_SHOWN).map((f) => (
                <li key={f}>{f}</li>
              ))}
              {wayBack.length > WAY_BACK_SHOWN ? <li>{t('и ещё {n}', { n: wayBack.length - WAY_BACK_SHOWN })}</li> : null}
            </ul>
          </div>
        ) : null}

        {info.tail ? (
          <>
            <button className="crash-toggle" onClick={() => setShowTail((v) => !v)}>
              <Icon id={showTail ? 'i-chev-d' : 'i-chev-r'} /> {t('Подробности')}
              <span className="mk-px-ring" aria-hidden="true" />
            </button>
            {showTail ? <pre className="host-console crash-tail">{info.tail}</pre> : null}
          </>
        ) : null}

        {fixes.length ? (
          <div className={'crash-fixes' + (hasMainFix ? ' has-main' : '')}>
            {fixes.map((a) => (
                <button
                  key={a.kind + (a.arg ?? '')}
                  className={
                    a.kind + (a.arg ?? '') === mainFixKey
                      ? 'btn lg primary crash-main-fix'
                      : 'btn sm ' + (a.kind === 'share-log' ? 'ghost' : 'secondary')
                  }
                  disabled={acting !== ''}
                  onClick={() => {
                    if (!hasTauri()) return
                    const key = a.kind + (a.arg ?? '')
                    setActing(key)
                    const done = (msg: string, undo?: ToastAction) => {
                      showToast(msg, 'ok', undefined, undo)
                      setActing('')
                    }
                    const failed = (e: unknown) => {
                      showToast('' + e, 'error')
                      setActing('')
                    }
                    if (a.kind === 'open-url') {
                      openUrl(a.arg ?? '')
                      setActing('')
                      return
                    }
                    if (a.kind === 'open-folder') {
                      openProfileFolder(info.profile).catch(explainFolderFailure)
                      setActing('')
                      return
                    }
                    if (a.kind === 'share-log') {
                      shareCrashLog(info.profile, info.logFile)
                        .then((url) =>
                          copyText(url).then((copied) => {
                            if (copied) return done(t('Ссылка на лог скопирована'))
                            showToast(t('Не удалось скопировать ссылку: {error}', { error: url }), 'error')
                            setActing('')
                          }),
                        )
                        .catch(failed)
                      return
                    }
                    const main = key === mainFixKey
                    applyCrashFix(info.profile, a.kind, a.arg ?? '')
                      .then((msg) => {
                        manual(info, a.kind, a.arg, true)
                        done(msg, undoDisable(info.profile, a.kind, a.arg))
                        // The main fix is one action for one button: applied, the game starts again by itself.
                        // Файл подкачки включают в окне Windows, и нужна перезагрузка: игру сейчас не запускаем.
                        if ((!main && !info.driverAgain) || a.kind === 'page-file') return
                        markFixApplied(info.profile, 'crash:' + a.kind)
                        close()
                        void import('../lib/autoHeal').then((h) => h.relaunchAfterFix(info.profile))
                      })
                      .catch((e) => {
                        manual(info, a.kind, a.arg, false)
                        failed(e)
                      })
                  }}
                >
                  <Icon id={a.kind === 'share-log' ? 'i-link' : a.kind === 'open-url' ? 'i-ext' : 'i-wrench'} />
                  <span className="crash-fix-label">{acting === a.kind + (a.arg ?? '') ? t('Делаем…') : tx(a.label)}</span>
                </button>
              ))}
          </div>
        ) : null}

        <CrashAi info={info} />

        {/* Both ways out are full-width and equally loud. Support used to be no
            way out at all: the dialog offered a repair and a folder, and a
            player who could not fix it himself simply closed the window — he
            never guessed the chat on the site was an option. */}
        <div className="crash-acts">
          {/* «Починить» ниже ищет мод само: вторая кнопка с тем же словом рядом только путает. */}
          {again && !hasMainFix ? null : (
            <button
              className={'btn lg ' + tone.repair}
              style={lead(tone.repair)}
              data-enter
              disabled={repairing}
              onClick={() => {
                if (!hasTauri()) return
                setRepairing(true)
                const fix = modFixOf(info.actions)
                if (fix) {
                  applyCrashFix(info.profile, fix.kind, fix.arg ?? '')
                    .then((msg) => {
                      manual(info, fix.kind, fix.arg, true)
                      markFixApplied(info.profile, 'crash:' + fix.kind)
                      showToast(msg, 'ok', undefined, undoDisable(info.profile, fix.kind, fix.arg))
                      close()
                    })
                    .catch((e) => {
                      manual(info, fix.kind, fix.arg, false)
                      showToast('' + e, 'error')
                    })
                    .finally(() => setRepairing(false))
                  return
                }
                // The dialog closes only on a repair that actually changed files:
                // a clean re-check does not remove the cause of this crash. A mod
                // crash without a ready fix goes on to Milli, who reads the log and
                // the mod list; a dead-end toast there left the button doing nothing.
                runRepair(info.profile)
                  .then((r) => {
                    manual(info, 'repair', '', !!r && repairChangedFiles(r))
                    if (!r) return
                    if (repairChangedFiles(r)) close()
                    else if (isModCrash(info.kind)) repairWithMilli()
                    else showToast(NOTHING_TO_REPAIR, 'error')
                  })
                  .finally(() => setRepairing(false))
              }}
            >
              <Icon id="i-wrench" /> {repairing ? t('Чиним…') : t('Починить сборку')}
            </button>
          )}
          {/* Автопочинка через Милли (09.10.2026): она объясняет причину и сама применяет исправления ядра. */}
          <button
            className={'btn lg ' + tone.milli}
            style={lead(tone.milli)}
            data-track="crash_milli"
            onClick={repairWithMilli}
          >
            <Ogonek state="stand" cell={1} className="crash-btn-ogk" /> {t('Починить с Милли')}
          </button>
          {/* Лог не назвал мод: мастер найдёт виновника выключением половин (modals/BisectWizard). */}
          {(noCause || info.kind === 'mod_loading' || (again && isModCrash(info.kind))) && !hasMainFix && info.profile ? (
            <button
              className={'btn lg ' + tone.bisect}
            style={lead(tone.bisect)}
              data-track="crash_bisect"
              onClick={() => {
                manual(info, 'bisect', '', true)
                close()
                openBisect(info.profile, alone ? autoSearch(info.ranS ?? 0, suspectsOf(info)) : null)
              }}
            >
              <Icon id={again ? 'i-wrench' : 'i-search'} /> {again ? t('Починить') : t('Найти мод, из-за которого вылет')}
            </button>
          ) : null}
          <button
            className={'btn lg ' + tone.support}
            style={lead(tone.support)}
            disabled={acting === SUPPORT_ACT}
            onClick={() => {
              if (!hasTauri()) return
              setActing(SUPPORT_ACT)
              // The chat opens even when the report could not be built: getting
              // the player to support matters more than the attachment, and the
              // toast says plainly what he will have to describe himself.
              buildCrashReport(info)
                .then((text) =>
                  copyText(text).then((copied) => {
                    openUrl(supportUrl())
                    showToast(
                      copied
                        ? t('Данные о вылете скопированы — вставь их в чат поддержки')
                        : t('Чат открыт. Скопировать данные не вышло: «Настройки → О лаунчере → Данные для поддержки»'),
                      copied ? 'ok' : 'error',
                    )
                  }),
                )
                .catch((e) => {
                  openUrl(supportUrl())
                  showToast(t('Чат открыт, но данные о вылете собрать не вышло: {error}', { error: tx(e) }), 'error')
                })
                .finally(() => setActing(''))
            }}
          >
            <Icon id="i-headset" /> {acting === SUPPORT_ACT ? t('Собираем…') : noCause ? t('Отправить отчёт') : t('Поддержка')}
          </button>
          <div className="crash-acts-min">
            <button className="btn md ghost" onClick={() => hasTauri() && openProfileFolder(info.profile).catch(explainFolderFailure)}>
              <Icon id="i-folder" /> {t('Папка')}
            </button>
            <button
              className="btn md ghost"
              data-track="crash_live_log"
              onClick={() => {
                close()
                void import('./liveLogStore').then((m) => m.openLiveLog())
              }}
            >
              <Icon id="i-terminal" /> {t('Лог')}
            </button>
            <button
              className="btn md ghost"
              data-track="crash_log_site"
              onClick={() => {
                openUrl(siteUrl('/log'))
                void readLog(info.profile, info.logFile || LAUNCH_LOG)
                  .catch(() => '')
                  .then((log) => copyText(log || info.tail || info.reason))
                  .then((ok) => ok && showToast(t('Лог скопирован, вставь его на странице'), 'ok'))
              }}
            >
              <Icon id="i-search" /> {t('Разбор')}
            </button>
          </div>
        </div>
      </div>
    </Overlay>
  )
}

type CrashAiState =
  | { step: 'idle' }
  | { step: 'asking' }
  | { step: 'done'; explain: string; steps: string[]; offers: { file: string; title: string }[] }

/**
 * «Объяснить вылет»: Милли читает лог и список модов сборки, объясняет вылет
 * простыми словами и предлагает отключить виновный мод одной кнопкой. Нужен
 * аккаунт Millida — у Милли свой суточный лимит на игрока.
 */
function CrashAi({ info }: { info: CrashInfo }) {
  const t = useT()
  const hasMillida = useHasMillida()
  const [state, setState] = useState<CrashAiState>({ step: 'idle' })
  const [disabling, setDisabling] = useState('')

  useEffect(() => setState({ step: 'idle' }), [info])

  if (!hasMillida || !hasTauri()) return null

  const ask = async () => {
    setState({ step: 'asking' })
    try {
      const [mods, profiles] = await Promise.all([listContent(info.profile, 'mod'), listProfiles().catch(() => [])])
      const profile = profiles.find((p) => p.name === info.profile) ?? null
      const answer = await milliCrash(crashAskBody(info, mods, profile))
      setState({ step: 'done', explain: answer.explain, steps: answer.steps, offers: crashDisableOffers(answer, mods) })
    } catch (e) {
      showToast(t('Милли не смогла разобрать вылет: {error}', { error: tx(e) }), 'error')
      setState({ step: 'idle' })
    }
  }

  if (state.step !== 'done') {
    return (
      <div className="crash-acts">
        <button className="btn lg secondary" data-track="crash_ai" disabled={state.step === 'asking'} onClick={() => void ask()}>
          <Milli size={20} mode={state.step === 'asking' ? 'think' : 'idle'} /> {state.step === 'asking' ? t('Милли читает лог…') : t('Объяснить вылет')}
        </button>
      </div>
    )
  }

  return (
    <>
      <div className="crash-plan" aria-live="polite">
        <span>{t('Милли: {text}', { text: state.explain })}</span>
        {state.steps.length ? (
          <ul>
            {state.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        ) : null}
      </div>
      {state.offers.length ? (
        <div className="crash-fixes">
          {state.offers.map((o) => (
            <button
              key={o.file}
              className="btn sm secondary"
              data-track="crash_ai_disable"
              disabled={disabling !== ''}
              onClick={() => {
                setDisabling(o.file)
                applyCrashFix(info.profile, 'disable-mod', o.file)
                  .then((msg) => {
                    showToast(msg, 'ok')
                    setState({ ...state, offers: state.offers.filter((x) => x.file !== o.file) })
                  })
                  .catch((e) => showToast('' + e, 'error'))
                  .finally(() => setDisabling(''))
              }}
            >
              {disabling === o.file ? t('Отключаем…') : t('Отключить «{title}»', { title: o.title })}
            </button>
          ))}
        </div>
      ) : null}
    </>
  )
}
