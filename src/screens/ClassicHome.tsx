import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Icon } from '../components/Icon'
import { BuildCard } from '../components/BuildCard'
import { MusicControls } from '../components/MusicPop'
import { useHeroWallpaper } from '../components/HeroWallpaper'
import { LOADER_NAME } from '../lib/format'
import { VIDEOS } from '../lib/wallpaper'
import { hasTauri } from '../ipc/tauri'
import { convertFileSrc, fpsBoostState, pickWallpaper, setFpsBoost } from '../ipc/commands'
import { useProfiles } from '../state/profiles'
import { useWallpaper } from '../state/wallpaper'
import { useMusic } from '../state/music'
import { useMods } from '../state/mods'
import { openModal, setScreen, showToast } from '../state/ui'
import { openBuildSettings } from '../state/instance'
import { useModUpdates } from '../state/modUpdates'
import { usePlayStats } from '../state/playStats'
import { useHubTab } from '../components/playhub/hubTab'
import { realLaunch, startPrelaunch } from '../lib/launch'
import { stopRunningGame, useGame } from '../state/game'
import { tx, useT } from '../i18n'
import { activateOnKey } from '../lib/a11yActions'

/**
 * Home of the old layout: the screen the launcher had before 2.0 — a hero with the last build and
 * its play button over the live wallpaper and every build below it.
 */
export function ClassicHome({ on }: { on: boolean }) {
  const t = useT()
  const profiles = useProfiles((s) => s.profiles)
  const selected = useProfiles((s) => s.selected)
  const wp = useWallpaper()
  const hero = useHeroWallpaper(on)
  const setMusicOpen = useMusic((s) => s.setOpen)
  const updates = useModUpdates()
  const [boostOn, setBoostOn] = useState(false)
  const [boostBusy, setBoostBusy] = useState(false)
  const playStats = usePlayStats((s) => s.stats)
  const running = useGame((s) => s.list)
  const gameStopping = useGame((s) => s.stopping)
  const hoursOf = (name: string) => playStats.builds.find((b) => b.key === name) || null

  useEffect(() => {
    if (on && profiles.length && profiles.length !== updates.scannedCount && !updates.scanning) void updates.scan()
  }, [on, profiles.length])

  useEffect(() => {
    if (!hasTauri() || !selected) {
      setBoostOn(false)
      return
    }
    let alive = true
    fpsBoostState(selected)
      .then((st) => {
        if (alive) setBoostOn(st.enabled)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [selected, on])

  useEffect(() => {
    if (!wp.popOpen) return
    const onDoc = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('#wpPop')) return
      wp.setPopOpen(false)
    }
    document.addEventListener('click', onDoc)
    return () => document.removeEventListener('click', onDoc)
  }, [wp.popOpen])

  const toggleBoost = async (name: string) => {
    setBoostBusy(true)
    try {
      const next = await setFpsBoost(name, !boostOn)
      setBoostOn(next.enabled)
      void useMods.getState().load()
      showToast(
        next.enabled
          ? next.vanilla
            ? t('Буст FPS включён: профиль JVM и лёгкая графика')
            : t('Буст FPS включён: {n} мод(ов), профиль JVM и лёгкая графика', { n: next.mods.length })
          : t('Буст FPS выключен — вернули как было'),
      )
    } catch (e) {
      showToast(t('Не удалось переключить буст FPS: {error}', { error: tx(e) }), 'error')
    } finally {
      setBoostBusy(false)
    }
  }

  const openHub = (all: boolean) => {
    useHubTab.getState().setAll(all)
    setScreen('playhub')
  }

  const addWallpaper = () => {
    if (!hasTauri()) {
      showToast(t('Загрузка своего фона доступна в приложении'), 'error')
      return
    }
    void pickWallpaper()
      .then((w) => {
        if (w) wp.addCustom({ kind: w.kind, path: w.path, name: w.name })
      })
      .catch((e) => showToast(t('Не удалось загрузить фон: {error}', { error: tx(e) }), 'error'))
  }

  const sel = profiles.find((p) => p.name === selected) || profiles[0]
  const selRunning = !!sel && running.includes(sel.name)

  let heroName: string
  let heroMeta: ReactNode
  let heroEyebrow: string
  if (sel) {
    heroName = sel.name
    heroEyebrow = t('Продолжить')
    heroMeta = (
      <>
        <span className="pill">{LOADER_NAME(sel)}</span>
        <span className="pill">{sel.version}</span>
      </>
    )
  } else {
    heroName = t('Своя сборка за минуту')
    heroEyebrow = 'Millida Launcher'
    heroMeta = (
      <>
        <span className="pill">{t('Minecraft и Java поставим сами')}</span>
        <span className="pill">{t('Моды в один клик')}</span>
      </>
    )
  }

  const byRecent = profiles
    .map((p) => ({ p, at: Number(localStorage.getItem('m-last-' + p.name) || 0) }))
    .sort((a, b) => b.at - a.at)
    .map((x) => x.p)

  const fill = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' } as const

  return (
    <section className={'screen' + (on ? ' on' : '')} id="s-home">
      <div className="hero-live-wrap">
        <div className="hero-tools">
          <MusicControls />
          <button
            className="wp-btn"
            id="wpBtn"
            onClick={(e) => {
              e.stopPropagation()
              const next = !wp.popOpen
              if (next) setMusicOpen(false)
              wp.setPopOpen(next)
            }}
          >
            <Icon id="i-image" />
            {t('Фон')}
          </button>
        </div>
        <div className="hero-live" id="heroLive" ref={hero.wrapRef} onMouseMove={hero.onMouseMove} onMouseLeave={hero.onMouseLeave}>
          <img
            id="wpPoster"
            className={hero.posterReady || !hero.posterSrc ? 'ready' : undefined}
            alt=""
            src={hero.posterSrc || '/bg/bg1.jpg'}
            style={fill}
          />
          <video id="wpVideo" ref={hero.videoRef} className={hero.videoReady ? 'ready' : undefined} muted loop playsInline preload="auto" style={fill}></video>
          <canvas id="wpCanvas" ref={hero.canvasRef} className={hero.canvasReady ? 'ready' : undefined}></canvas>
          {wp.wpCur === 'custom' && wp.custom ? (
            wp.custom.kind === 'video' ? (
              <video key={wp.custom.path} className="ready" src={convertFileSrc(wp.custom.path)} muted loop playsInline autoPlay={wp.wpAnimOn} style={{ ...fill, zIndex: 1 }} />
            ) : (
              <img key={wp.custom.path} className="ready" alt="" src={convertFileSrc(wp.custom.path)} style={{ ...fill, zIndex: 1 }} />
            )
          ) : null}
          <div className="hero-scrim"></div>

          <div className="hero-overlay">
            <div className="hero-body">
              <span className="eyebrow">{heroEyebrow}</span>
              <h2 id="heroName">{heroName}</h2>
              <div className="hero-meta" id="heroMeta">
                {heroMeta}
              </div>
            </div>
            <div className="hero-cta cl-hero-cta">
              {sel ? (
                <button className="hero-gear" id="heroConfig" data-sound="open" title={t('Настроить сборку')} onClick={() => openBuildSettings(sel.name)}>
                  <Icon id="i-settings" />
                </button>
              ) : null}
              {sel && hasTauri() ? (
                <button
                  className={'btn lg glass' + (boostOn ? ' on' : '')}
                  id="fpsBoostBtn"
                  title={boostOn ? t('Буст FPS включён — нажми, чтобы вернуть обычные настройки') : t('Больше FPS: моды-ускорители, профиль JVM и лёгкая графика')}
                  disabled={boostBusy}
                  onClick={() => void toggleBoost(sel.name)}
                >
                  <span className="lbl">
                    <Icon id="i-zap" />
                    {boostBusy ? t('Меняем…') : t('Буст FPS')}
                  </span>
                </button>
              ) : null}
              <button
                className={'btn lg ' + (selRunning ? 'running' : 'primary')}
                id="playBtn"
                title={selRunning ? t('Игра идёт — нажми, чтобы запустить ещё одну копию') : undefined}
                onClick={() => {
                  if (!sel) {
                    openModal('nbModal')
                    return
                  }
                  if (hasTauri()) realLaunch(sel.name)
                  else startPrelaunch(sel.name)
                }}
              >
                <span className="fill"></span>
                <span className="lbl">
                  {selRunning ? <span className="run-dot"></span> : <Icon id={sel ? 'i-play' : 'i-plus'} />}
                  <span id="playLbl">{selRunning ? t('Запущено') : sel ? t('Играть') : t('Создать сборку')}</span>
                </span>
              </button>
              {running.length ? (
                <button className="btn lg danger" id="stopBtn" disabled={gameStopping} title={t('Остановить игру')} onClick={() => stopRunningGame()}>
                  <span className="lbl">
                    <Icon id="i-power" />
                    {gameStopping ? t('Останавливаем…') : t('Остановить')}
                  </span>
                </button>
              ) : null}
            </div>
          </div>
        </div>
        <div className={'wp-pop' + (wp.popOpen ? ' open' : '')} id="wpPop">
          <div className="cap">{t('Живые обои')}</div>
          <div className="wp-grid" id="wpGrid">
            {VIDEOS.map((v) => (
              <div
                key={v.id}
                className={'wp-item' + (v.id === wp.wpCur ? ' on' : '')}
                role="button"
                tabIndex={0}
                data-id={v.id}
                onClick={() => wp.pick(v.id, v.name)}
                onKeyDown={activateOnKey(() => wp.pick(v.id, v.name))}
              >
                <img src={v.poster} alt="" style={fill} />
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
                title={c.name || t('Свой фон')}
                role="button"
                tabIndex={0}
                onClick={() => wp.setCustom(c)}
                onKeyDown={activateOnKey(() => wp.setCustom(c))}
              >
                {c.kind === 'video' ? (
                  <span className="wp-item-ph">
                    <Icon id="i-play" flat />
                  </span>
                ) : (
                  <img src={convertFileSrc(c.path)} alt="" style={fill} />
                )}
                <span>{c.name || t('Свой фон')}</span>
                <button
                  className="wp-item-del"
                  title={t('Удалить фон')}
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
              title={t('Загрузить свой фон')}
              role="button"
              tabIndex={0}
              onClick={addWallpaper}
              onKeyDown={activateOnKey(addWallpaper)}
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
              role="switch"
              aria-checked={wp.wpAnimOn}
              aria-label={t('Анимация')}
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation()
                wp.toggleAnim()
              }}
              onKeyDown={(e) => {
                if (e.key !== ' ' && e.key !== 'Enter') return
                e.preventDefault()
                e.stopPropagation()
                wp.toggleAnim()
              }}
            ></span>
          </div>
        </div>
      </div>

      {profiles.length ? (
        <>
          <div className="sec-title sec-title-row">
            <span>{t('Сборки')}</span>
            <span className="cl-sec-acts">
              <button className="btn sm secondary" id="newBuild2" data-sound="open" onClick={() => openModal('nbModal')}>
                <Icon id="i-plus" />
                {t('Новая сборка')}
              </button>
              <button className="btn sm secondary" onClick={() => openHub(false)}>
                {t('Все сборки')}
                <Icon id="i-chev-r" />
              </button>
            </span>
          </div>
          <div className="build-grid" id="buildGrid">
            {byRecent.map((p) => (
              <BuildCard key={p.name} p={p} hours={hoursOf(p.name)} />
            ))}
          </div>
        </>
      ) : (
        <div className="card cl-first">
          <div className="cl-first-title">{t('Создай первую сборку')}</div>
          <p className="faint-note cl-first-text">
            {t('Выбери версию и загрузчик — Minecraft, Java и загрузчик поставим сами. Или импортируй сборку из другого лаунчера, или поставь готовую сборку.')}
          </p>
          <div className="cl-first-acts">
            <button className="btn md primary" id="obNew" data-sound="open" onClick={() => openModal('nbModal')}>
              <Icon id="i-plus" /> {t('Новая сборка')}
            </button>
            <button className="btn md secondary" id="obImport" data-sound="open" onClick={() => openModal('impModal')}>
              {t('Импорт из лаунчера')}
            </button>
            <button className="btn md secondary" id="obModpack" onClick={() => openHub(true)}>
              {t('Готовая сборка')}
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
