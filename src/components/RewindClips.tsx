import { useCallback, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Icon } from './Icon'
import { EmptyState } from './v8/EmptyState'
import { Section } from './v8/Section'
import { Tile } from './v8/Tile'
import { TileGrid } from './v8/TileGrid'
import { StagePage } from '../stage/StagePage'
import { PageMenu } from '../stage/PageMenu'
import { versionScene } from '../lib/sceneArt'
import { Block, Group, Row, Segs, Toggle } from './SetKit'
import { agoText, fmtSize } from '../lib/format'
import { hasTauri, tauri } from '../ipc/tauri'
import { uiConfirm } from '../state/confirm'
import { showToast } from '../state/ui'
import {
  rewindClips,
  rewindDeleteClip,
  rewindOpenFolder,
  rewindRevealClip,
  rewindSetSettings,
  rewindState,
  type ClipFile,
  type RewindQuality,
  type RewindSettings,
  type RewindState,
} from '../ipc/commands'
import { listenRewindClip, listenRewindState } from '../ipc/events'
import { hotkeyFromEvent } from '../lib/rewindHotkey'
import { t, tx, useT } from '../i18n'

const seconds = (): [number, string][] => [
  [15, t('{n} с', { n: 15 })],
  [30, t('{n} с', { n: 30 })],
  [60, t('{n} мин', { n: 1 })],
  [120, t('{n} мин', { n: 2 })],
]

const quality = (): [RewindQuality, string][] => [
  ['720p', '720p'],
  ['1080p', '1080p'],
  ['native', t('Как в игре')],
]

const FPS: [number, string][] = [
  [30, '30'],
  [60, '60'],
]

const clock = (ms: number) => {
  const s = Math.round(ms / 1000)
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

function HotkeyButton({ value, onPick }: { value: string; onPick: (combo: string) => void }) {
  const t = useT()
  const [listening, setListening] = useState(false)
  const onKey = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!listening) return
    e.preventDefault()
    if (e.key === 'Escape') {
      setListening(false)
      return
    }
    const combo = hotkeyFromEvent(e.nativeEvent)
    if (!combo) return
    setListening(false)
    onPick(combo)
  }
  return (
    <button
      className="btn sm ghost"
      aria-label={t('Сменить клавишу клипа')}
      onClick={() => setListening(true)}
      onBlur={() => setListening(false)}
      onKeyDown={onKey}
    >
      {listening ? t('Нажми сочетание') : <kbd className="s2-kbd">{value}</kbd>}
    </button>
  )
}

export function RewindClips() {
  const t = useT()
  const [state, setState] = useState<RewindState | null>(null)
  const [clips, setClips] = useState<ClipFile[]>([])
  const [loading, setLoading] = useState(hasTauri)
  const [open, setOpen] = useState<ClipFile | null>(null)
  const [all, setAll] = useState(false)
  const [over, setOver] = useState(false)
  const seq = useRef(0)
  const saveSeq = useRef(0)

  const loadClips = useCallback(() => {
    if (!hasTauri()) {
      setLoading(false)
      return
    }
    const mine = ++seq.current
    rewindClips()
      .then((list) => mine === seq.current && setClips(list))
      .catch((e) => showToast('' + e, 'error'))
      .finally(() => mine === seq.current && setLoading(false))
  }, [])

  useEffect(() => {
    if (!hasTauri()) return
    rewindState()
      .then(setState)
      .catch((e) => showToast('' + e, 'error'))
    loadClips()
    const offState = listenRewindState(setState)
    const offClip = listenRewindClip((c) => {
      if (c.ok) loadClips()
    })
    return () => {
      void offState.then((off) => off?.())
      void offClip.then((off) => off?.())
    }
  }, [loadClips])

  const save = (patch: Partial<RewindSettings>) => {
    if (!state) return
    const before = state
    const mine = ++saveSeq.current
    setState({ ...state, settings: { ...state.settings, ...patch } })
    rewindSetSettings({ ...state.settings, ...patch })
      .then((next) => mine === saveSeq.current && setState(next))
      .catch((e) => {
        if (mine === saveSeq.current) setState(before)
        showToast('' + e, 'error')
      })
  }

  const src = (clip: ClipFile) => tauri()?.core.convertFileSrc?.(clip.path) ?? ''

  const s = state?.settings
  const supported = state?.supported ?? false
  const status = state?.status
  const rawProblem = status?.hotkeyProblem || status?.videoProblem || null
  const problem = rawProblem ? tx(rawProblem) : null

  return (
    <>
      <Group title={t('clips|Запись')}>
        <Row
          title={t('Запись последних секунд')}
          hint={supported ? (problem ?? <kbd className="s2-kbd">{s?.hotkey ?? 'Alt+F10'}</kbd>) : t('Только Windows')}
          keys="rewind клипы запись повтор видео"
        >
          <Toggle
            label={t('Запись последних секунд')}
            on={!!s?.enabled}
            disabled={!supported || !s}
            onChange={() => supported && s && save({ enabled: !s.enabled })}
          />
        </Row>
        <Row title={t('Папка клипов')} hint={clips.length ? t('{n} в папке', { n: clips.length }) : undefined} keys="клипы видео папка">
          <button className="btn sm ghost" onClick={() => rewindOpenFolder().catch((e) => showToast('' + e, 'error'))}>
            <Icon id="i-folder" /> {t('Папка')}
          </button>
        </Row>
        {s && supported ? (
          <>
            <Row title={t('Длина клипа')} keys="длительность секунды">
              <Segs<number> value={s.seconds} options={seconds()} onPick={(v) => save({ seconds: v })} />
            </Row>
            <Row title={t('Качество')} keys="разрешение 720 1080">
              <Segs<RewindQuality> value={s.quality} options={quality()} onPick={(v) => save({ quality: v })} />
            </Row>
            <Row title={t('Кадров в секунду')} keys="fps частота">
              <Segs<number> value={s.fps} options={FPS} onPick={(v) => save({ fps: v })} />
            </Row>
            <Row title={t('Звук игры')} hint={status?.audioProblem ? tx(status.audioProblem) : undefined} keys="звук аудио">
              <Toggle label={t('Звук игры')} on={s.gameAudio} onChange={() => save({ gameAudio: !s.gameAudio })} />
            </Row>
            <Row title={t('Микрофон')} keys="микрофон голос">
              <Toggle label={t('Микрофон')} on={s.mic} onChange={() => save({ mic: !s.mic })} />
            </Row>
            <Row title={t('Сохранить клип')} keys="клавиша горячая сочетание">
              <HotkeyButton value={s.hotkey} onPick={(hotkey) => save({ hotkey })} />
            </Row>
          </>
        ) : null}
      </Group>

      <Block keys="клипы видео папка">
        <Section title={t('Папка клипов')} onAll={over ? () => setAll(true) : undefined} track="clips_all">
          {loading || clips.length ? (
            <TileGrid
              all={all}
              loading={loading}
              onOverflow={setOver}
              data="clips"
              items={clips.map((clip) => (
                <Tile
                  key={clip.path}
                  title={clip.name.replace(/\.mp4$/i, '')}
                  sub={[agoText(clip.createdAt), clip.durationMs ? clock(clip.durationMs) : ''].filter(Boolean).join(' · ')}
                  art={<video className="clip-thumb" src={src(clip) + '#t=0.1'} preload="metadata" muted playsInline />}
                  fallback="i-play"
                  action={t('Смотреть')}
                  track="clip_open"
                  onClick={() => setOpen(clip)}
                />
              ))}
            />
          ) : (
            <EmptyState icon="i-play" title={t('Клипов пока нет')}>
              <span>
                {t('В игре жми')} <kbd className="bx-kbd">{s?.hotkey ?? 'Alt+F10'}</kbd>
              </span>
            </EmptyState>
          )}
        </Section>
      </Block>
      {open ? (
        <StagePage
          portal
          key={open.path}
          scene={versionScene('26.2')}
          title={open.name.replace(/\.mp4$/i, '')}
          line={[agoText(open.createdAt), open.durationMs ? clock(open.durationMs) : '', fmtSize(open.sizeBytes)].filter(Boolean).map((x) => <span key={x}>{x}</span>)}
          section="clip"
          onClose={() => setOpen(null)}
          acts={
            <>
              <button className="btn lg secondary" onClick={() => rewindRevealClip(open.name).catch((e) => showToast('' + e, 'error'))}>
                <Icon id="i-folder" /> {t('В папке')}
              </button>
              <PageMenu
                items={[
                  {
                    icon: 'i-trash',
                    label: t('Удалить'),
                    
                    run: () => {
                      const clip = open
                      void uiConfirm(t('Удалить клип «{name}»?', { name: clip.name }), { confirmLabel: t('Удалить') }).then((ok) => {
                        if (!ok) return
                        rewindDeleteClip(clip.name)
                          .then(() => {
                            setOpen(null)
                            loadClips()
                          })
                          .catch((e) => showToast('' + e, 'error'))
                      })
                    },
                  },
                ]}
              />
            </>
          }
        >
          <video className="clip-player" src={src(open)} controls autoPlay />
        </StagePage>
      ) : null}
    </>
  )
}
