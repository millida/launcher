// Только dev: одна кнопка на каждый случай открытия сундука. Подключается своим demo.html, в релиз не входит.
// Вещи — настоящие из каталога, награды выдуманы здесь: ничего не списывается, в службу открытие не ходит.
import { t } from '../../../i18n'
import '../../../preview'
import { useEffect, useState, type CSSProperties } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../styles/01-base.css'
import '../../../styles/02-kit.css'
import '../../../styles/12-pixel.css'
import '../../../styles/pixel/shell.css'
import '../../../styles/pixel/shop.css'
import './demo.css'
import { SvgSprite } from '../../SvgSprite'
import { initAccent } from '../../../lib/accent'
import { loadCosmeticCatalog } from '../../../lib/gameProfile'
import type { SoundEvent } from '../../../lib/sound'
import type { CaseOpenView, CaseReward, ChestTier, ItemRef, Rarity } from '../../../lib/rubies'
import type { RevealData } from '../revealData'
import { CaseStage, forgetPlayed } from '../CaseStage'
import { devVoice } from '../caseSound'
import { RewardHost } from '../../reward/RewardReveal'
import { showReward, type RewardCall, type RewardEntry } from '../../reward/rewardBus'
import { chestShot } from '../../daily/ChestArt'
import { isTheme, type Theme } from '../../daily/chestThemes'

void initAccent()

const q = new URLSearchParams(location.search)

/* ── Звуки Minecraft: копии рядом со страницей показа ── */
const GAIN: Partial<Record<SoundEvent, number>> = { achievement: 0.6, chest_hit: 0.7, chest_crack: 0.55, chest_open: 0.7, chest_card: 0.55, chest_rare: 0.6, chest_epic: 0.6, chest_gold: 0.6, case_burst: 0.7 }
let ac: AudioContext | null = null
const samples = new Map<string, AudioBuffer>()
async function loadSounds() {
  if (ac) return
  ac = new AudioContext()
  await Promise.all(
    Object.keys(GAIN).map(async (ev) => {
      const r = await fetch('/__dev/sounds/' + ev + '.ogg').catch(() => null)
      if (r?.ok) samples.set(ev, await ac!.decodeAudioData(await r.arrayBuffer()))
    }),
  )
}
let mute = q.has('mute')
devVoice.mute = mute
devVoice.play = (ev, rate) => {
  const buf = samples.get(ev)
  if (!ac || !buf || mute) return
  const node = ac.createBufferSource()
  const gain = ac.createGain()
  node.buffer = buf
  node.playbackRate.value = rate
  gain.gain.value = 0.5 * (GAIN[ev] ?? 0.5)
  node.connect(gain).connect(ac.destination)
  node.start()
}

/* ── Случаи ── */
type Pick = (code: string, rarity: Rarity, name: string) => ItemRef
interface Case {
  id: string
  name: string
  c: string
  ink?: string
  tier: ChestTier
  tint?: string
  color: string
  /** Варианты по кругу: «Открыть ещё» показывает следующую вещь. */
  sets: ((p: Pick) => CaseReward[] | CaseOpenView[])[]
}
const item = (i: ItemRef): CaseReward => ({ kind: 'item', item: i })
const open = (rewards: CaseReward[]): CaseOpenView => ({ kind: rewards[0]!.item ? 'item' : (rewards[0]!.kind as 'rubies'), rarity: rewards[0]!.item?.rarity, top: false, rewards })
const dup = (i: ItemRef, n: number): CaseReward[] => [{ kind: 'item', item: i, dup: true, amount: n }, { kind: 'shards', amount: n }]

const EMOTES: [string, Rarity, string][] = [['GUITAR_SHRED', 'EPIC', 'Гитарное соло'], ['GRIDDY', 'RARE', 'Гридди'], ['BOBA_SIP', 'RARE', 'Глоток бабл-ти'], ['BREAKDANCE', 'EPIC', 'Брейк-данс'], ['DUO_HUG', 'RARE', 'Обнять']]

const CASES: Case[] = [
  { id: 'common', name: 'Обычная', c: '#9da3aa', tier: 'COMMON', color: '#d98a52', sets: [(p) => [item(p('MILLIDA_BAMBOO_HAT', 'COMMON', 'Бамбуковая шляпа'))], (p) => [item(p('RGB_KEYBOARD', 'COMMON', 'RGB-клавиатура'))]] },
  { id: 'rare', name: 'Редкая', c: '#2f8cff', tier: 'COMMON', color: '#d98a52', sets: [(p) => [item(p('CAPYBARA', 'RARE', 'Капибара'))], (p) => [item(p('KING_CROWN', 'RARE', 'Большая корона'))]] },
  { id: 'epic', name: 'Эпик', c: '#a447ff', tier: 'RARE', color: '#4fd6e8', sets: [(p) => [item(p('GAMER_CAT', 'EPIC', 'Кот-геймер'))], (p) => [item(p('MILLIDA_BUTTERFLY_WINGS', 'EPIC', 'Крылья бабочки'))]] },
  { id: 'legendary', name: 'Легендарная', c: '#ffb020', tier: 'RARE', color: '#ffc93d', tint: '#ffc93d', sets: [(p) => [item(p('AXOLOTL', 'LEGENDARY', 'Аксолотль'))], (p) => [item(p('MILLIDA_ANGELIC_WINGS', 'LEGENDARY', 'Ангельские крылья'))]] },
  { id: 'mythic', name: 'Мифика', c: '#ff3b3b', tier: 'EPIC', color: '#8a5cff', sets: [(p) => [item(p('MILLIDA_GREAT_DRAGON_WINGS', 'MYTHIC', 'Крылья великого дракона'))], (p) => [item(p('MILLIDA_LUNAR_DRAGON_HEAD', 'MYTHIC', 'Голова лунного дракона'))]] },
  { id: 'relic', name: 'Реликвия', c: '#241236', ink: '#ffd36a', tier: 'EPIC', color: '#8a5cff', sets: [(p) => [item(p('DEEP_DARK_DRAGON', 'RELIC', 'Дракон Глубинной тьмы'))], (p) => [item(p('ASTRAL_WINGS', 'RELIC', 'Астральные крылья'))]] },
  { id: 'rubies', name: 'Рубины', c: '#f23a54', tier: 'COMMON', color: '#d98a52', sets: [() => [{ kind: 'rubies', amount: 150 }], () => [{ kind: 'shards', amount: 240 }]] },
  {
    id: 'fragment', name: 'Фрагмент', c: '#5bcb3f', tier: 'COMMON', color: '#d98a52',
    sets: [
      (p) => [{ kind: 'fragments', amount: 3, item: p('MILLIDA_ANGELIC_WINGS', 'LEGENDARY', 'Ангельские крылья'), frag: { have: 7, need: 10 } }],
      (p) => [{ kind: 'fragments', amount: 3, item: p('MILLIDA_ANGELIC_WINGS', 'LEGENDARY', 'Ангельские крылья'), frag: { have: 10, need: 10, done: true } }],
    ],
  },
  { id: 'dup', name: 'Дубликат', c: '#3fb0ff', tier: 'RARE', color: '#4fd6e8', sets: [(p) => dup(p('DEMONIC_OVERLORD_WINGS', 'EPIC', 'Демонические крылья'), 120)] },
  {
    id: 'mix', name: 'Три награды', c: '#d5dae2', tier: 'COMMON', color: '#d98a52',
    sets: [
      (p) => [item(p('MILLIDA_GREAT_DRAGON_WINGS', 'MYTHIC', 'Крылья великого дракона')), { kind: 'rubies', amount: 320 }, { kind: 'shards', amount: 240 }],
      (p) => [item(p('FOX', 'LEGENDARY', 'Лисёнок')), { kind: 'fragments', amount: 2, item: p('DOUBLE_KATANA', 'EPIC', 'Две катаны'), frag: { have: 5, need: 8 } }, { kind: 'rubies', amount: 60 }],
      () => [{ kind: 'rubies', amount: 60 }, { kind: 'shards', amount: 240 }],
    ],
  },
  {
    id: 'fx', name: 'Эффект', c: '#b14dff', tier: 'EPIC', color: '#8a5cff',
    sets: [
      (p) => [item(p('BUTTERFLIES', 'EPIC', 'Бабочки'))],
      (p) => [item(p('FLAME_AURA', 'LEGENDARY', 'Огненная аура'))],
      (p) => [item(p('GLITCH_AURA', 'RARE', 'Глитч'))],
      (p) => [item(p('HEART_PARTICLES', 'RARE', 'Сердечки'))],
      (p) => [item(p('SHIELD_AURA', 'EPIC', 'Щиты'))],
      (p) => [item(p('NY26_BLIZZARD_AURA', 'MYTHIC', 'Метель'))],
      (p) => [item(p('FLAME_AURA', 'LEGENDARY', 'Огненная аура')), { kind: 'rubies', amount: 60 }, { kind: 'shards', amount: 240 }],
    ],
  },
  {
    id: 'emote', name: 'Эмоция', c: '#ff5fa8', tier: 'EPIC', color: '#ff5fa8',
    sets: EMOTES.map(([code, rarity, name]) => (p: Pick) => [item(p(code, rarity, name))]),
  },
  {
    id: 'ten', name: '×10', c: '#ffd36a', tier: 'RARE', color: '#ffc93d', tint: '#ffc93d',
    sets: [
      (p) => [
        open([item(p('MILLIDA_BASEBALL_CAP', 'COMMON', 'Бейсболка'))]),
        open([item(p('KING_CROWN', 'RARE', 'Большая корона'))]),
        open(dup(p('CAPYBARA', 'RARE', 'Капибара'), 60)),
        open([item(p('MILLIDA_ANGELIC_WINGS', 'LEGENDARY', 'Ангельские крылья'))]),
        open([{ kind: 'shards', amount: 80 }]),
        open([item(p('GOTHIC_HORNS', 'UNCOMMON', 'Готические рога'))]),
        open([item(p('GAMER_CAT', 'EPIC', 'Кот-геймер'))]),
        open([item(p('MILLIDA_AXOLOTL_HAT', 'UNCOMMON', 'Аксолотль на голове'))]),
        open([{ kind: 'rubies', amount: 40 }]),
        open([item(p('BOOMBOX', 'RARE', 'Бумбокс'))]),
      ],
    ],
  },
]

/* ── Сундук подарили ── */
const GIFTS: { tier: ChestTier; name: string; c: string; get: (p: Pick) => CaseReward[] }[] = [
  { tier: 'COMMON', name: 'Обычный', c: '#46d6ac', get: (p) => [item(p('CAPYBARA', 'RARE', 'Капибара'))] },
  { tier: 'RARE', name: 'Редкий', c: '#2f8cff', get: (p) => [item(p('GAMER_CAT', 'EPIC', 'Кот-геймер'))] },
  { tier: 'EPIC', name: 'Эпический', c: '#a447ff', get: (p) => [item(p('AXOLOTL', 'LEGENDARY', 'Аксолотль'))] },
  { tier: 'LEGEND', name: 'Легендарный', c: '#ffb020', get: (p) => [item(p('DEEP_DARK_DRAGON', 'RELIC', 'Дракон Глубинной тьмы'))] },
]
/* ── Награды без сундука ── */
const entry = (i: ItemRef): RewardEntry => ({ name: i.name, preview: i.preview, rarity: i.rarity })
const REWARDS: { id: string; name: string; c: string; call: (p: Pick) => RewardCall }[] = [
  { id: 'r-rubies', name: 'Рубины', c: '#f23a54', call: () => ({ items: [{ name: 'Рубины', rubies: 60 }], kicker: 'Бонус за вход' }) },
  { id: 'r-shards', name: 'Осколки', c: '#3fb0ff', call: () => ({ items: [{ name: 'Осколки', shards: 120 }], kicker: 'Бонус за вход' }) },
  { id: 'r-item', name: 'Вещь', c: '#ffb020', call: (p) => ({ items: [entry(p('MILLIDA_ANGELIC_WINGS', 'LEGENDARY', 'Ангельские крылья'))], onWear: () => {} }) },
  { id: 'r-set', name: 'Набор', c: '#a447ff', call: (p) => ({ title: 'Сет собран', items: [entry(p('KING_CROWN', 'RARE', 'Большая корона')), entry(p('GAMER_CAT', 'EPIC', 'Кот-геймер')), entry(p('FOX', 'LEGENDARY', 'Лисёнок'))], onWear: () => {} }) },
  { id: 'r-icon', name: 'Значок', c: '#5bcb3f', call: () => ({ items: [{ name: 'PLUS', icon: 'crown' }], tone: 'var(--m-rarity-legendary)', title: 'PLUS открыт' }) },
]

/* ── Сундуки ── */
const CHESTS: { id: Theme | 'tier'; name: string; c: string; tier: ChestTier }[] = [
  { id: 'flame', name: 'Пламя', c: '#ff6a1a', tier: 'RARE' },
  { id: 'dark', name: 'Тьма', c: '#8b46ff', tier: 'EPIC' },
  { id: 'mythic', name: 'Мифический', c: '#ff2d55', tier: 'RARE' },
  { id: 'wings', name: 'Крылья', c: '#f2f5ff', tier: 'COMMON' },
  { id: 'future', name: 'Будущее', c: '#1fb6ff', tier: 'RARE' },
  { id: 'pets', name: 'Питомцы', c: '#ffc93d', tier: 'RARE' },
  { id: 'emotes', name: 'Эмоции', c: '#ff5fa8', tier: 'EPIC' },
  { id: 'effects', name: 'Эффекты', c: '#b14dff', tier: 'EPIC' },
  { id: 'capes', name: 'Плащи', c: '#e8344e', tier: 'RARE' },
  { id: 'hats', name: 'Шапки', c: '#4ade80', tier: 'COMMON' },
  { id: 'shards', name: 'Осколочный', c: '#7fe7d6', tier: 'COMMON' },
  { id: 'newyear', name: 'Новогодний', c: '#ff5c5c', tier: 'COMMON' },
  { id: 'banners', name: 'Баннеры', c: '#5a94ff', tier: 'RARE' },
  { id: 'starter', name: 'Стартовый', c: '#c7ccd6', tier: 'COMMON' },
  { id: 'cozy', name: 'Уют', c: '#7bd94a', tier: 'COMMON' },
  { id: 'tier', name: 'Уровневый', c: '#d98a52', tier: 'COMMON' },
]
const RARE_LIST = ['common', 'rare', 'epic', 'legendary', 'mythic', 'relic', 'rubies', 'fragment', 'dup', 'fx', 'emote']

const wait = <T,>(v: T, ms: number) => new Promise<T>((ok) => window.setTimeout(() => ok(v), ms))

function Demo() {
  const [pick, setPick] = useState<Pick | null>(null)
  const [gift, setGift] = useState<{ n: number; at: number } | null>(null)
  const [run, setRun] = useState<{ n: number; case: Case; at: number } | null>(null)
  const [link, setLink] = useState<'ok' | 'slow' | 'lost'>((q.get('link') as 'slow') ?? 'ok')
  const [quiet, setQuiet] = useState(mute)
  const [short, setShort] = useState(q.has('short'))
  const [chest, setChest] = useState<Theme | 'tier'>(() => (isTheme(q.get('theme') ?? undefined) ? (q.get('theme') as Theme) : q.has('case') ? 'tier' : 'flame'))
  const [want, setWant] = useState('epic')
  const theme = isTheme(chest) ? chest : undefined
  const box = CHESTS.find((x) => x.id === chest)!

  useEffect(() => {
    void loadCosmeticCatalog()
      .catch(() => ({ items: [] }))
      .then(({ items }) => {
        const by = new Map(items.map((i) => [i.id, i]))
        setPick(() => (code: string, rarity: Rarity, name: string) => {
          const hit = by.get(code) ?? items.find((i) => i.id.startsWith(code + '~'))
          return { code, name, rarity, slot: hit?.slot ?? 'WINGS', preview: hit?.preview ?? null }
        })
      })
  }, [])
  const start = (c: Case, at = 0) => {
    void loadSounds()
    if (!short) forgetPlayed()
    setRun((was) => ({ n: (was?.n ?? 0) + 1, case: c, at: at % c.sets.length }))
  }
  useEffect(() => {
    const c = CASES.find((x) => x.id === q.get('case'))
    if (pick && c) start(c, Number(q.get('set')) || 0)
    const g = GIFTS.findIndex((x) => 'g-' + x.tier.toLowerCase() === q.get('case'))
    if (pick && g >= 0) give(g)
    const w = REWARDS.find((x) => x.id === q.get('case'))
    if (pick && w) showReward(w.call(pick))
  }, [pick])

  const give = (at: number) => {
    void loadSounds()
    if (!short) forgetPlayed()
    setGift((was) => ({ n: (was?.n ?? 0) + 1, at }))
  }
  const request = (attempt: number): Promise<RevealData> => {
    const got = run!.case.sets[run!.at]!(pick!)
    const data: RevealData = 'rewards' in got[0]! ? ({ opens: got } as RevealData) : (got as CaseReward[])
    if (link === 'lost' && attempt === 0) return new Promise(() => {})
    return wait(data, link === 'slow' ? 6000 : 180)
  }
  return (
    <div className="cfd">
      <SvgSprite />
      <div className="cfd-chests">
        {CHESTS.map((x) => (
          <button key={x.id} className="cfd-chest" data-chest={x.id} aria-pressed={chest === x.id} style={{ ['--c' as string]: x.c } as CSSProperties} onClick={() => setChest(x.id)}>
            <img src={x.id === 'tier' ? chestShot('COMMON') : chestShot(x.tier, undefined, x.id)} alt="" draggable={false} />
            <b>{t(x.name)}</b>
            <i className="mk-px-ring" aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="cfd-rars">
        {CASES.filter((c) => RARE_LIST.includes(c.id)).map((c) => (
          <button key={c.id} className="cfd-rar" data-want={c.id} aria-pressed={want === c.id} style={{ ['--c' as string]: c.c, ['--i' as string]: c.ink } as CSSProperties} onClick={() => setWant(c.id)}>
            {c.name}
          </button>
        ))}
      </div>
      <div className="cfd-go">
        <button className="btn lg primary" data-case="go" disabled={!pick} onClick={() => start(CASES.find((c) => c.id === want)!)}>
          Открыть
        </button>
        <button className="btn lg secondary" data-case="ten" disabled={!pick} onClick={() => start(CASES.find((c) => c.id === 'ten')!)}>
          10 штук
        </button>
        <button className="btn lg secondary" data-case="mix" disabled={!pick} onClick={() => start(CASES.find((c) => c.id === 'mix')!)}>
          Три награды
        </button>
      </div>
      <div className="cfd-row">
        {([['ok', 'Ответ сразу'], ['slow', 'Ответ через 6 с'], ['lost', 'Ответ потерян']] as const).map(([k, n]) => (
          <button key={k} className="cfd-t" aria-pressed={link === k} onClick={() => setLink(k)}>
            {n}
          </button>
        ))}
        <button className="cfd-t" aria-pressed={short} onClick={() => setShort(!short)}>
          Повтор короче
        </button>
        <button className="cfd-t" aria-pressed={!quiet} onClick={() => ((mute = devVoice.mute = !quiet), setQuiet(!quiet))}>
          Звук
        </button>
      </div>
      <h1>Подарили сундук</h1>
      <div className="cfd-grid">
        {GIFTS.map((g, i) => (
          <button key={g.tier} className="cfd-b" data-case={'g-' + g.tier.toLowerCase()} disabled={!pick} style={{ ['--c' as string]: g.c } as CSSProperties} onClick={() => give(i)}>
            {g.name}
          </button>
        ))}
      </div>
      <h1>Награда</h1>
      <div className="cfd-grid">
        {REWARDS.map((w) => (
          <button key={w.id} className="cfd-b" data-case={w.id} disabled={!pick} style={{ ['--c' as string]: w.c } as CSSProperties} onClick={() => (void loadSounds(), showReward(w.call(pick!)))}>
            {w.name}
          </button>
        ))}
      </div>
      <RewardHost />
      {gift && pick ? (
        <CaseStage
          key={'g' + gift.n}
          title={GIFTS[gift.at]!.name + ' сундук'}
          gift={{ from: 'Бонус за вход' }}
          tier={GIFTS[gift.at]!.tier}
          color={GIFTS[gift.at]!.c}
          request={() => wait(GIFTS[gift.at]!.get(pick), 180)}
          onFail={() => setGift(null)}
          onDone={() => {}}
          onClose={() => setGift(null)}
          onWear={() => {}}
        />
      ) : null}
      {run && pick ? (
        <CaseStage
          key={run.n}
          title={run.case.name}
          tier={theme ? box.tier : run.case.tier}
          tint={theme ? undefined : run.case.tint}
          theme={theme}
          color={theme ? box.c : run.case.color}
          request={request}
          onFail={() => setRun(null)}
          onDone={() => {}}
          onClose={() => setRun(null)}
          onWear={() => {}}
          again={{ primary: true, node: 'Открыть ещё', onClick: () => start(run.case, run.at + 1) }}
        />
      ) : null}
    </div>
  )
}

/** Снимок сундука для public/chests: зовёт scripts/chest-shots.mjs. */
;(window as unknown as { __chestShot: (tier: ChestTier, tint?: string, theme?: Theme) => Promise<string> }).__chestShot = async (tier, tint, theme) => {
  const { createChestScene } = await import('../../daily/chestScene')
  const c = document.createElement('canvas')
  c.width = c.height = 256
  c.style.cssText = 'position:fixed;left:0;top:0;width:256px;height:256px'
  document.body.appendChild(c)
  const s = createChestScene(c, { tier, tint, theme, mode: 'closed', reduced: true, look: 'model', framing: 'hero', preserve: true })
  if (!s) throw new Error('no WebGL')
  s.resize(256, 256)
  await wait(0, 1500)
  const url = c.toDataURL('image/png')
  s.dispose()
  c.remove()
  return url
}

createRoot(document.getElementById('root')!).render(<Demo />)
