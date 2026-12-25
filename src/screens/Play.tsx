import { Suspense, useEffect, useLayoutEffect, useState } from 'react'
import { MilliRunner } from '../components/ogonek/MilliRunner'
import { Icon } from '../components/Icon'
import { PxIcon } from '../components/PxIcon'
import { VISUALS_PRESET_ON, chosenPreset, openVisualsPicker, presetTitle, setVisualsTarget, useVisuals, visualsTarget } from '../lib/visualsPreset'
import { tx, useLocale, useMarketOffers, useT } from '../i18n'
import { Installs } from '../components/Installs'
import { RunningGames } from '../components/lobby/RunningGames'
import { LobbyFigure } from '../components/lobby/LobbyFigure'
import { EmoteBubble } from '../components/lobby/EmoteBubble'
import { FirstSteps, NewbieCard } from '../components/hosts'
import { SkinCta } from '../components/lobby/SkinCta'
import { ModOffNote } from '../components/ModOffNote'
import { useFirstSteps } from '../state/firstSteps'
import { PartyBar } from '../components/lobby/PartyBar'
import { PartyPanel } from '../components/lobby/PartyPanel'
import { isLeader, leaveParty, loadParty, partyWithOthers, usePartyStore } from '../state/party'
import { stopMateSearch, useMateSearch } from '../state/mateSearch'
import { partyPlayPressed } from '../lib/partyPlay'
import { Recommend } from '../components/lobby/Recommend'
import { targetsAnarchy } from '../lib/ownServer'
import { LobbyAmbience } from '../components/lobby/LobbyAmbience'
import { HubTile } from '../components/lobby/HubTile'
import { LobbyStrip, ModeArt } from '../components/lobby/LobbyStrip'
import { useScene } from '../stage/scenes'
import { ServersTile } from '../components/lobby/ServersTile'
import { useHeroWallpaper } from '../components/HeroWallpaper'
import { LOADER_NAME, fmtN, fmtPlaytime } from '../lib/format'
import { VIDEOS } from '../lib/wallpaper'
import { loaderTitle } from '../lib/versionBuild'
import { hasTauri } from '../ipc/tauri'
import { useProfiles } from '../state/profiles'
import { useLobby } from '../state/lobbyMode'
import { openBuildSettings } from '../state/instance'
import type { LobbyMode } from '../state/lobbyMode'
import { playMode } from '../lib/lobbyPlay'
import { usePackUpdateHint } from '../lib/packUpdateHint'
import { backdropOf, useWallpaper } from '../state/wallpaper'
import { convertFileSrc, pickWallpaper } from '../ipc/commands'
import { setScreen, showToast, useUi } from '../state/ui'
import { cancelPrelaunch, launchInProgress } from '../lib/launch'
import { scheduleLaunchWarm } from '../lib/launchWarm'
import { playButtonState } from '../lib/launchView'
import { isDayZero } from '../lib/retention'
import { DockBuild, DockChest, ModePicker, Plate, PlayArrow } from '../components/lobby/Dock'
import { DockTop } from '../components/lobby/DockTop'
import { DailyPassModal } from '../components/daily/DailyPassModal'
import { useDailyModalHost } from '../components/daily/DailyChest'
import { useCalendarAutoOpen } from '../components/daily/calendarAuto'
import { useDaily } from '../state/daily'
import { usePromo } from '../state/promo'
import { ANARCHY, anarchyMode, anarchyServer } from '../lib/ownServer'
import { useFirstHourChest } from '../lib/firstHourChest'
import { useModUpdates } from '../state/modUpdates'
import { usePlayStats } from '../state/playStats'
import { stopRunningGame, useGame } from '../state/game'
// Пиксельный слой главного экрана. Пока файл не подключён в main.tsx,
// импорт стоит здесь — иначе полки стоят без своих правил.
import '../styles/pixel/play.css'
import '../styles/pixel/lobby.css'
import '../styles/pixel/retention.css'
import '../styles/pixel/party.css'
import '../stage/lobby-stage.css'

/* Разделы на лобби, как в Brawl Stars: у каждого ровно один вход (владелец
   23.09.2026: «всё дублируется»). Режимы и каталог открывает название
   выбранного и «Все» в ряду недавнего, гардероб — кнопка под персонажем, друзей — список справа,
   настройки — шестерёнка в углу. Слева под сундуком — плитки «Магазин» и
   «Свой сервер» (HubTile). */

export function Play({ on }: { on: boolean }) {
  const t = useT()
  const profiles = useProfiles((s) => s.profiles)
  const picked = useLobby((s) => s.picked)
  const lobbyServers = useLobby((s) => s.servers)
  const loadLobby = useLobby((s) => s.load)
  const locale = useLocale()
  const wp = useWallpaper()
  const steps = useFirstSteps((s) => s.phase)
  // На время первых шагов в лобби остаются сцена и герой: плитки, док и верхние кнопки прячет класс (pixel/lobby.css).
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('fs-on', on && steps === 'on')
    return () => document.documentElement.classList.remove('fs-on')
  }, [on, steps])
  // Обои убраны (владелец 23.09.2026): фон — только цветная сцена PixelField.
  const hero = useHeroWallpaper(false)
  const updates = useModUpdates()
  const playStats = usePlayStats((s) => s.stats)
  const statsLoaded = usePlayStats((s) => s.loaded)
  const passOpen = useDaily((s) => s.modal)
  const modalHost = useDailyModalHost()
  useCalendarAutoOpen()
  const anarchyLobby = usePromo((s) => s.promo.lobby === ANARCHY.mode)
  const anarchyPromo = useMarketOffers('partners') && anarchyLobby
  const running = useGame((s) => s.list)
  const gameStopping = useGame((s) => s.stopping)
  // Ход подготовки к запуску — прямо на кнопке: скачиваем → запускаем → в игре.
  const prelaunch = useUi((s) => s.prelaunch)
  // Only the facts the lobby shows: a chat line, a voice change or a poll must not re-render the whole screen.
  const inParty = usePartyStore((s) => partyWithOthers(s.party))
  const partyMember = usePartyStore((s) => partyWithOthers(s.party) && !isLeader(s.party, s.me))
  const meReady = usePartyStore((s) => !!s.party?.members.find((m) => m.userId === s.me)?.ready)
  const partyReady = partyMember && meReady
  const roomOpen = usePartyStore((s) => !!s.party?.room?.open)
  const partyTarget = usePartyStore((s) => (s.party?.target ? s.party.target.title : null))
  const searching = useMateSearch((s) => s.searching)
  // Лобби в режиме пати (владелец 12.10.2026): идёт поиск или пати собрана —
  // баннер, плитки и сундук уходят, на их месте состав, голос и чат.
  const social = inParty || searching || roomOpen
  // Пати договорилась о другом, чем стоит у меня: плашка показывает общий выбор.
  const partyGoes = (inParty || roomOpen) && partyTarget !== null ? partyTarget : null
  const hoursOf = (name: string) => playStats.builds.find((b) => b.key === name) || null

  useEffect(() => {
    if (on && profiles.length && profiles.length !== updates.scannedCount && !updates.scanning)
      void updates.scan()
  }, [on, profiles.length])

  useEffect(() => {
    if (on) void loadLobby()
  }, [on, locale])

  // Re-sync the party on every return to the lobby: a realtime «party» push can
  // be missed while another screen is open, and a stale figure left standing
  // from a party we were already removed from must not linger.
  useEffect(() => {
    if (on) void loadParty().catch(() => {})
  }, [on])

  // Часы на «Играть»: статистику лобби грузит само, не ждёт «Во что играем».
  useEffect(() => {
    if (on) void usePlayStats.getState().refresh()
  }, [on])


  useEffect(() => {
    if (!wp.popOpen) return
    const onDoc = (e: MouseEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('#wpPop')) return
      wp.setPopOpen(false)
    }
    document.addEventListener('click', onDoc)
    return () => document.removeEventListener('click', onDoc)
  }, [wp.popOpen])

  // «Что играем сегодня» — только то, что человек выбрал сам (в каталоге
  // режимов или запуском). Ничего не подставляем: «Играть» без выбора ведёт
  // в каталог, а не молча запускает сборку дня (владелец 23.09.2026).
  // Первый день (игра ни разу не запускалась): одна сборка и одна «Играть»
  // вместо каталога — сразу наш сервер или свежая ванилла (ресёрч 06.10.2026:
  // половина ушедших в день установки так и не запустила игру).
  const dayZero = isDayZero({ ...playStats, loaded: statsLoaded }, running.length > 0 || prelaunch.open)
  const chosen: LobbyMode | null =
    picked && (picked.kind !== 'build' || profiles.some((p) => p.name === picked.name)) ? picked : null
  const mode: LobbyMode | null =
    chosen ?? (dayZero ? (anarchyPromo ? anarchyMode() : { kind: 'version', version: '1.21.11' }) : null)
  useFirstHourChest(on, playStats.total_seconds)
  const sel = mode && mode.kind === 'build' ? profiles.find((p) => p.name === mode.name) || null : null
  // Сборку «Сегодня играем» ядро готовит, пока на неё смотрят (2 с без касаний): «Играть» потом
  // сразу запускает игру (lib/launchWarm.ts).
  const warmTarget = on && sel ? sel.name : null
  useEffect(() => scheduleLaunchWarm(warmTarget, launchInProgress), [warmTarget])
  const packUpdate = usePackUpdateHint(mode, profiles, on)
  // Фон лобби — выбранный человеком (Настройки → Вид), у всех остальных одна и та же волна. Сборка его не меняет (владелец 24.12.2026).
  const backdrop = useWallpaper(backdropOf)
  useScene('play', backdrop ? { src: backdrop } : null)
  const btn = playButtonState({ modeKind: mode ? mode.kind : null, selected: sel ? sel.name : null, running, prelaunch })
  const selHours = sel ? hoursOf(sel.name) : null
  const liveServer = mode && mode.kind === 'server' ? lobbyServers.find((s) => s.slug === mode.slug) || null : null

  // Для аналитики: что стоит в «Сегодня играем» (имя своей сборки — только как id сборки).
  const modeId =
    mode?.kind === 'build'
      ? mode.name
      : mode?.kind === 'version'
        ? mode.version
        : mode?.kind === 'premium'
          ? mode.slug || mode.id
          : mode?.kind === 'server'
            ? mode.slug
            : undefined

  const modeTitle =
    mode?.kind === 'build' ? mode.name : mode?.kind === 'version' ? 'Minecraft ' + mode.version : mode?.kind === 'premium' ? mode.title : mode?.kind === 'server' ? mode.name : t('Ещё не выбрано')
  const nowTitle = partyGoes || modeTitle
  const partyOther = !!partyGoes && partyGoes !== modeTitle
  // Набор визуалов мода — у сборки, которую запустит «Играть»: своя, сборка версии или сборка
  // версии анархии (lib/anarchy.ts готовит «Minecraft <версия>» и заходит ею).
  const vTarget = partyOther
    ? null
    : visualsTarget(targetsAnarchy(mode) ? { kind: 'version', version: anarchyServer().version } : mode, profiles)
  const vChosen = useVisuals((s) => chosenPreset(s, vTarget?.profile))
  useEffect(() => setVisualsTarget(vTarget), [vTarget?.profile, vTarget?.mc])
  // Загрузчик и версия, а часы — только если в сборку играли.
  const modeMeta =
    mode?.kind === 'build' && sel ? (
      <>
        <span>{LOADER_NAME(sel) + ' · ' + sel.version}</span>
        {selHours && selHours.seconds >= 60 ? <strong>{fmtPlaytime(selHours.seconds)}</strong> : null}
      </>
    ) : mode?.kind === 'version' ? (
      <span>{loaderTitle(mode.version)}</span>
    ) : mode?.kind === 'premium' ? (
      <span>{mode.meta || t('Премиум')}</span>
    ) : mode?.kind === 'server' ? (
      <>
        <span>{t('Сервер')}</span>
        {liveServer ? <strong>{t('{n} играют', { n: fmtN(liveServer.online) })}</strong> : null}
      </>
    ) : null
  /** Нажали на плиту — выбирают, во что играть. Своих сборок ещё нет — сразу «Сборки»: в списке было бы нечего выбирать. */
  const [pickAt, setPickAt] = useState<DOMRect | null>(null)
  const openPicker = (at: DOMRect) => (profiles.length ? setPickAt(at) : setScreen('playhub'))
  const play = (m: LobbyMode) => (inParty ? void partyPlayPressed(m) : void playMode(m, profiles))

  return (
    <section className={'screen lobby' + (social ? ' lobby-social' : '') + (on ? ' on' : '')} id="s-play">
      <div className="hero-live-wrap lobby-wrap">
      <div
        className="hero-live"
        id="heroLive"
        ref={hero.wrapRef}
        onMouseMove={hero.onMouseMove}
        onMouseLeave={hero.onMouseLeave}
      >
        <LobbyAmbience on={on} />

      </div>
      <LobbyFigure />
      <PartyBar on={on} />
      <FirstSteps />
      <EmoteBubble />
      {/* Баннер справа виден всем, и новичкам тоже: реклама на самом видном месте (владелец 11.10.2026). */}
      {social ? <PartyPanel on={on} mode={mode} modeTitle={modeTitle} /> : <Recommend on={on} />}
      {/* Левый край — как в Brawl Stars: крупный сундук и под ним разделы.
          Боковой полосы на главной нет (владелец 23.09.2026). */}
      {/* Плитки остаются и в пати (владелец 12.10.2026: «не убирай элементы, вместо баннера — виджет пати»). */}
      <div className="lobby-left">
        <nav className="lobby-nav" aria-label={t('Разделы')}>
          <HubTile kind="shop" />
          <HubTile kind="server" />
          <ServersTile on={!!on} />
        </nav>
      </div>
      {/* Прерванные первые шаги — хотбаром над полкой: герой в них стоит выше. */}
      <div className="lobby-who">
        <NewbieCard />
      </div>
      {/* Всё, что приходит само, — справа под верхними кнопками. На героя не ложится ничего (владелец 25.12.2026). */}
      <div className="lobby-notes">
        <ModOffNote profile={vTarget?.profile} on={!!on} />
        {steps === 'off' ? <SkinCta /> : null}
        <RunningGames />
        <Installs inLobby />
      </div>

      <div className={'lobby-side' + (dayZero ? ' day0' : '') + (btn.kind === 'installing' ? ' busy' : '')}>
        {btn.kind === 'installing' ? <MilliRunner pct={btn.pct} /> : null}
        <DockTop on={!!on} />
        <div className="lobby-row">
          <DockBuild
            label={partyGoes ? t('Пати идёт') : dayZero && !chosen ? t('Начни отсюда') : t('Сегодня играем')}
            title={nowTitle}
            art={partyOther ? null : mode ? <ModeArt m={mode} p={sel ?? undefined} size={152} /> : <Icon id="i-grid" />}
            meta={
              <>
                {partyOther ? null : modeMeta}
                {VISUALS_PRESET_ON && vTarget ? (
                  <button className={'lnow-pvp' + (vChosen ? ' on' : '')} data-track="visuals_open" data-id={vChosen || undefined} data-sound="open" onClick={() => openVisualsPicker(vTarget)}>
                    <PxIcon name="swords" size={12} />
                    {vChosen ? presetTitle(vChosen) : t('Под PvP')}
                  </button>
                ) : null}
              </>
            }
            note={
              packUpdate && !partyOther ? (
                <span className="dk-note" id="lobbyPackUpdate">
                  <Icon id="i-download" />
                  {t('Доступно обновление сборки')}
                </span>
              ) : undefined
            }
            strip={social ? null : <LobbyStrip mode={mode} profiles={profiles} />}
            onOpen={openPicker}
            onSettings={sel && !partyOther ? () => openBuildSettings(sel.name, 'content') : undefined}
            track={{ 'data-track': 'today', 'data-kind': mode?.kind, 'data-id': modeId, 'data-private': mode?.kind === 'build' ? '' : undefined }}
          />
          {pickAt && on ? (
            <Suspense fallback={null}>
              <ModePicker
                at={pickAt}
                mode={mode}
                profiles={profiles}
                busy={btn.kind === 'installing'}
                onPlay={(m) => {
                  useLobby.getState().pick(m)
                  play(m)
                }}
                onClose={() => setPickAt(null)}
              />
            </Suspense>
          ) : null}
          {/* Кнопка запуска стоит на постоянном месте и видна на первом кадре:
              наведение её не вызывает и не прячет (антипаттерн Modrinth). */}
          <div className="play-col">
          {btn.kind === 'stop' ? (
            <button
              className="btn lg stop"
              id="playBtn"
              data-track="stop_game"
              data-kind={mode?.kind}
              data-id={modeId}
              data-private={mode?.kind === 'build' ? '' : undefined}
              disabled={gameStopping}
              onClick={() => stopRunningGame(btn.profile)}
            >
              <Plate />
              <span className="lbl">
                <Icon id="i-power" />
                <span id="playLbl">{gameStopping ? t('Останавливаем…') : t('Остановить')}</span>
              </span>
            </button>
          ) : (
            <button
              className={'btn lg primary' + (btn.kind === 'installing' ? ' loading' : '')}
              id="playBtn"
              data-track="play"
              data-src="lobby_play"
              data-kind={mode?.kind}
              data-id={modeId}
              data-private={mode?.kind === 'build' ? '' : undefined}
              data-sound={mode ? undefined : 'open'}
              onClick={() => {
                // Второе нажатие во время подготовки — отмена запуска
                // (владелец 24.09.2026, 17:26).
                if (btn.kind === 'installing') {
                  cancelPrelaunch()
                  return
                }
                if (inParty) {
                  void partyPlayPressed(mode)
                  return
                }
                if (!mode) {
                  setScreen('playhub')
                  return
                }
                if (!chosen) useLobby.getState().pick(mode)
                play(mode)
              }}
            >
              <Plate />
              <span className="fill" style={btn.kind === 'installing' ? { transform: `scaleX(${btn.pct / 100})` } : undefined}></span>
              <span className="lbl">
                {btn.kind === 'installing' ? null : <PlayArrow />}
                <span id="playLbl">
                  {btn.kind === 'installing' ? (
                    <>
                      {/* Счётчик файлов — в строке этапа: рядом с процентом его конец закрывал крестик. */}
                      <span className="play-stage">
                        <span>{tx(btn.stage)}</span>
                        {btn.count ? <b>{btn.count}</b> : null}
                      </span>
                      <span className="play-pct">
                        <span className="spin" aria-hidden="true"></span>
                        {btn.pct + '%'}
                      </span>
                    </>
                  ) : inParty ? (
                    <>
                      {/* Готовность в комнате ставится сама: кнопка говорит, чего ждём, а не «Не готов». */}
                      {partyMember ? (partyReady ? <span className="play-sm">{t('Ждём лидера')}</span> : t('Готов')) : t('Играть')}
                      {/* В пати кнопка говорит, что запустит (владелец 12.10.2026). */}
                      <span className="play-what">{partyTarget !== null ? partyTarget : mode ? modeTitle : t('Куда идём?')}</span>
                    </>
                  ) : (
                    t('Играть')
                  )}
                </span>
              </span>
            </button>
          )}
          {/* В пати — выход вместо сундука (владелец 11.10.2026): без него, когда
              зашли незнакомцы и не жмут «Готов», уйти можно было только из меню на
              фигурке, которое не находят. Соло — на том же месте сундук. */}
          {searching && !inParty ? null : inParty ? (
            <button
              className="party-leave"
              data-sound="nav"
              data-track="party_leave"
              onClick={() =>
                void leaveParty().then(() => {
                  // A running «Найти напарника» would let the next request in and
                  // rebuild a party around us — leaving ends the search too.
                  if (!usePartyStore.getState().party && useMateSearch.getState().searching) void stopMateSearch()
                })
              }
            >
              <Icon id="i-logout" />
              {t('Выйти из пати')}
            </button>
          ) : (
            <DockChest on={on} />
          )}
          </div>
          {btn.kind === 'installing' ? (
            <button className="play-cancel" aria-label={t('Отменить запуск')} data-track="cancel_launch" onClick={cancelPrelaunch}>
              <Icon id="i-x" />
            </button>
          ) : null}
        </div>
      </div>
        <div className={'wp-pop' + (wp.popOpen ? ' open' : '')} id="wpPop">
          <div className="cap">{t('Живые обои')}</div>
          <div className="wp-grid" id="wpGrid">
            <div
              className={'wp-item wp-item-pixels' + (wp.wpCur === 'pixels' ? ' on' : '')}
              data-id="pixels"
              onClick={() => wp.pick('pixels', t('Сцена'))}
            >
              <span className="wp-item-ph" aria-hidden="true">
                <Icon id="i-grid" />
              </span>
              <span>{t('Сцена')}</span>
            </div>
            {VIDEOS.map((v) => (
              <div
                key={v.id}
                className={'wp-item' + (v.id === wp.wpCur ? ' on' : '')}
                data-id={v.id}
                onClick={() => wp.pick(v.id, v.name)}
              >
                <img
                  src={v.poster}
                  alt=""
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
                />
                <span>{v.name}</span>
              </div>
            ))}
          </div>
          {wp.gallery.length ? <div className="cap">{t('Мои фоны')}</div> : null}
          <div className="wp-grid">
            {wp.gallery.map((c) => (
              <div
                key={c.path}
                className={'wp-item' + (wp.wpCur === 'custom' && wp.custom && wp.custom.path === c.path ? ' on' : '')}
                onClick={() => wp.setCustom(c)}
              >
                {c.kind === 'video' ? (
                  <span className="wp-item-ph">
                    <Icon id="i-play" flat />
                  </span>
                ) : (
                  <img
                    src={convertFileSrc(c.path)}
                    alt=""
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                )}
                <span>{c.name || t('Свой фон')}</span>
                <button
                  className="wp-item-del"
                  aria-label={t('Удалить фон')}
                  onClick={(e) => {
                    e.stopPropagation()
                    wp.removeCustom(c.path)
                  }}
                >
                  <Icon id="i-trash" />
                </button>
              </div>
            ))}
            <div
              className="wp-item wp-item-add"
              onClick={() => {
                if (!hasTauri()) {
                  showToast(t('Загрузка своего фона доступна в приложении'), 'error')
                  return
                }
                void pickWallpaper()
                  .then((w) => {
                    if (w) wp.addCustom({ kind: w.kind, path: w.path, name: w.name })
                  })
                  .catch((e) => {
                    console.error('[wallpaper]', e)
                    showToast(t('Не удалось загрузить фон'), 'error')
                  })
              }}
            >
              <span className="wp-item-ph">
                <Icon id="i-upload" />
              </span>
              <span>{t('Загрузить')}</span>
            </div>
          </div>
          <div className="wp-row">
            <span className="lab">{t('Анимация')}</span>
            <span
              className={'tgl' + (wp.wpAnimOn ? ' on' : '')}
              id="wpAnim"
              onClick={(e) => {
                e.stopPropagation()
                wp.toggleAnim()
              }}
            ></span>
          </div>
        </div>
      </div>

      {modalHost ? <DailyPassModal open={passOpen} onClose={() => useDaily.getState().setModal(false)} /> : null}
    </section>
  )
}
