// Только dev: страница записи — то же, что увидит игрок, на весь экран.
import { Box3, type Mesh } from 'three'
import { launcherCoins, launcherHero, launcherSelf } from './actor'
import { Live, type Actor } from './live'
import type { Pack } from './pack'
import { openChest, preload, type Chest } from './chest'

const q = new URLSearchParams(location.search)
// Проверка запасного проигрывателя: будто машина не знает WebCodecs.
if (q.has('tape')) Object.assign(window, { VideoDecoder: undefined })
const PRIZE: Record<string, { code: string; slot?: string; paint?: string; tall: number; rar: string; name: string; bg: string; ink: string }> = {
  wither: { code: 'WARDEN_WINGS', tall: 3, rar: 'РЕЛИКВИЯ', name: 'Крылья хранителя', bg: '#241236', ink: '#ffd36a' },
  end: { code: 'MILLIDA_GREAT_DRAGON_WINGS', paint: '/kino-tex/dragon-wings-2.png', tall: 3, rar: 'МИФИЧЕСКИЙ', name: 'Крылья великого дракона', bg: '#d3122c', ink: '#fff' },
  newyear: { code: 'NY26_SNOWFLAKE_WINGS', tall: 3, rar: 'ЛЕГЕНДАРНЫЙ', name: 'Крылья из снежинок', bg: '#f59e0b', ink: '#201300' },
  wings: { code: 'FALLEN_ANGEL_WINGS', tall: 3, rar: 'МИФИЧЕСКИЙ', name: 'Крылья падшего ангела', bg: '#d3122c', ink: '#fff' },
  shards: { code: 'CRYSTAL_WINGS', tall: 3, rar: 'РЕДКИЙ', name: 'Кристальные крылья', bg: '#2f7bff', ink: '#fff' },
  capes: { code: 'MILLIDA_GOLD_DRAGON_CAPE', slot: 'CAPE', tall: 3, rar: 'МИФИЧЕСКИЙ', name: 'Золотой дракон', bg: '#d3122c', ink: '#fff' },
  effects: { code: 'LIGHTNING_CHARGED', slot: 'EFFECT', tall: 3, rar: 'МИФИЧЕСКИЙ', name: 'Энергия молний', bg: '#d3122c', ink: '#fff' },
  pets: { code: 'FOX', slot: 'PET', tall: 3, rar: 'ЛЕГЕНДАРНЫЙ', name: 'Лисёнок', bg: '#f59e0b', ink: '#201300' },
  starter: { code: 'MILLIDA_LEAF_CROWN', slot: 'HAT', tall: 3, rar: 'НЕОБЫЧНЫЙ', name: 'Венок из листьев', bg: '#2f9a3a', ink: '#fff' },
  emotes: { code: 'MANIAC_DANCE', slot: 'EMOTE', tall: 3, rar: 'РЕДКИЙ', name: 'Дикий танец', bg: '#2f7bff', ink: '#fff' },
  hats: { code: 'MILLIDA_COSMO_HAT', slot: 'HAT', tall: 3, rar: 'РЕДКИЙ', name: 'Звёздная шляпа', bg: '#2f7bff', ink: '#fff' },
  flight: { code: 'DOUBLE_ANGEL_WINGS', tall: 3, rar: 'МИФИЧЕСКИЙ', name: 'Двойные крылья ангела', bg: '#d3122c', ink: '#fff' },
  portal: { code: 'DOUBLE_DEMONIC_OVERLORD_WINGS', tall: 3, rar: 'РЕЛИКВИЯ', name: 'Двойные демонические крылья', bg: '#241236', ink: '#ffd36a' },
}
/** `?all` — все сундуки подряд: ролик, под ним плитки. Готовые перечислены в `__all`. */
const LINE: [string, string][] = [['end', 'Мифический'], ['newyear', 'Новогодний'], ['wings', 'Крылья'], ['pets', 'Питомцы'], ['effects', 'Эффекты'], ['capes', 'Плащи'], ['shards', 'Осколки'], ['emotes', 'Эмоции'], ['hats', 'Шапки'], ['starter', 'Входной']]
const all = q.has('all') || 'all' in document.documentElement.dataset, ready = (window as unknown as { __all?: string[] }).__all ?? LINE.map((x) => x[0])
const base = (window as unknown as { __reel?: string }).__reel ?? '/reel/'
const small = q.has('small') || innerWidth * Math.min(2, devicePixelRatio) < 1300 || matchMedia('(pointer:coarse)').matches
let id = all ? ready[0]! : (q.get('idea') ?? 'wither'), prize = PRIZE[id]!
// Another thing in the same chest: `?item=FOX&slot=PET`.
if (q.has('item')) prize = { ...prize, code: q.get('item')!, slot: q.get('slot') ?? 'HAT', paint: undefined, name: q.get('item')! }
document.documentElement.style.cssText = 'height:100%'
document.body.style.cssText = 'margin:0;height:100%;background:#000;overflow:hidden;position:relative;-webkit-tap-highlight-color:transparent;user-select:none'
const css = document.createElement('style')
css.textContent = `@font-face{font-family:Geist;src:url(/fonts/Geist-Variable.woff2) format('woff2');font-weight:100 900}
.nm{position:absolute;z-index:2;left:64%;top:50%;transform:translateY(-50%);max-width:34%;color:#fff;font:900 clamp(30px,4.6vw,76px)/.98 Geist,system-ui;letter-spacing:-.03em;text-shadow:0 .07em 0 #050608,0 0 .4em #0009;will-change:transform,opacity;transform-origin:0 50%;pointer-events:none;opacity:0}
.nm b{display:inline-block;font:800 clamp(14px,1.3vw,21px)/1 Geist,system-ui;letter-spacing:.02em;text-shadow:none;padding:.5em .8em;margin-bottom:.8em;clip-path:polygon(5px 0,calc(100% - 5px) 0,calc(100% - 5px) 5px,100% 5px,100% calc(100% - 5px),calc(100% - 5px) calc(100% - 5px),calc(100% - 5px) 100%,5px 100%,5px calc(100% - 5px),0 calc(100% - 5px),0 5px,5px 5px)}
.ask{position:absolute;z-index:2;left:0;right:0;bottom:6%;text-align:center;color:#fff;font:900 clamp(34px,4.4vw,64px)/1 Geist,system-ui;text-shadow:0 4px 0 #000a;opacity:0;pointer-events:none}
.st{position:absolute;inset:0;overflow:hidden}
.all .st{bottom:calc(var(--t) + 34px)}
.all{--t:clamp(74px,8.6vw,150px)}
.ln{position:absolute;left:0;right:0;bottom:0;height:calc(var(--t) + 34px);display:flex;justify-content:safe center;gap:8px;padding:8px 10px 0;box-sizing:border-box;background:#0b0c10;overflow-x:auto;scrollbar-width:none}
.tl{flex:0 1 calc(var(--t) * 1.6);min-width:calc(var(--t) * .94);cursor:pointer;color:#fff;font:800 13px/1 Geist,system-ui;text-align:center;white-space:nowrap}
.tl i{display:block;height:calc(var(--t) - 14px);background:#16181f center/cover;filter:brightness(.5) saturate(.8);clip-path:polygon(5px 0,calc(100% - 5px) 0,calc(100% - 5px) 5px,100% 5px,100% calc(100% - 5px),calc(100% - 5px) calc(100% - 5px),calc(100% - 5px) 100%,5px 100%,5px calc(100% - 5px),0 calc(100% - 5px),0 5px,5px 5px);transition:filter .15s}
.tl:hover i,.tl.on i{filter:none}.tl span{display:block;padding-top:9px;opacity:.6}.tl.on span,.tl:hover span{opacity:1}
.tl.on span{color:#5ec64d}
.go{position:absolute;z-index:3;left:50%;bottom:7%;transform:translateX(-50%);border:0;cursor:pointer;background:#5ec64d;color:#08210a;font:900 clamp(20px,2vw,30px)/1 Geist,system-ui;padding:.7em 1.5em .72em;box-shadow:inset 0 -5px 0 #3f9a31;clip-path:polygon(5px 0,calc(100% - 5px) 0,calc(100% - 5px) 5px,100% 5px,100% calc(100% - 5px),calc(100% - 5px) calc(100% - 5px),calc(100% - 5px) 100%,5px 100%,5px calc(100% - 5px),0 calc(100% - 5px),0 5px,5px 5px)}
.go[hidden]{display:none}.pst{position:absolute;inset:0;background:#000 center/cover}
@media (max-aspect-ratio:1/1){.nm{left:0;right:0;top:auto;bottom:9%;transform:none;max-width:none;text-align:center;transform-origin:50% 50%;font-size:clamp(28px,8.4vw,56px)}.all .nm{bottom:calc(7% + 86px)}}`
document.head.append(css)
const name = document.createElement('div'), ask = document.createElement('div')
name.className = 'nm'
const label = () => void (name.innerHTML = `<b style="background:${prize.bg};color:${prize.ink}">${prize.rar}</b><br>${prize.name}`)
label()
ask.className = 'ask'
ask.textContent = 'Жми!'
const stage = document.createElement('div')
stage.className = 'st'
stage.append(name, ask)
document.body.append(stage)

/** Широкие крылья входят в кадр целиком и не лезут под имя; в лаунчере то же самое делает filmActor. */
function whole(a: Actor): Actor {
  const box = new Box3(), out = a.update
  a.root.updateWorldMatrix(true, true)
  a.root.traverse((n) => {
    const m = n as Mesh
    if (!m.isMesh || m.userData.aura || !m.visible) return
    m.geometry.computeBoundingBox()
    box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld))
  })
  const side = box.isEmpty() ? 1 : Math.max(box.max.x, -box.min.x)
  if (side <= 1.5) return a
  const k = Math.max(0.5, Math.min(1, 2.2 / side, 2.05 / box.max.y))
  return { ...a, update: (dt) => (a.root.scale.multiplyScalar(k), (a.root.rotation.y += 0.15), (a.root.position.x += 0.52), out(dt)) }
}

let chest: Chest | null = null
/** `?row=FOX.PET.1,MILLIDA_COSMO_HAT.HAT.4` — the next chests of a row, one after another: thing, slot, level. */
const line10 = (q.get('row') ?? '').split(',').filter(Boolean)
let at10 = 0
function row() {
  const one = line10[at10++]
  if (!one) return
  const [code, slot, level] = one.split('.') as [string, string, string]
  setTimeout(() => {
    chest?.next({
      blows: { of: 2, brief: at10 < line10.length, rank: () => +level, thing: async () => (await import('../filmActor')).filmThing({ code, name: code, slot: slot as never, rarity: 'LEGENDARY', preview: null }), onWorn: () => void (log.push('надел'), row()) },
    })
  }, 100)
}
const log: string[] = []
function open() {
  chest?.dispose()
  name.style.opacity = ask.style.opacity = '0'
  log.length = 0
  chest = openChest(stage, {
    base: q.get('base') ?? base, id: q.get('stem') ?? id, small,
    ...(q.has('old') && { instead: () => void log.push('прежняя сцена') }), short: q.has('short'), bare: q.has('bare'), picture: q.has('nogl') ? '/kino-tex/MILLIDA_GREAT_DRAGON_WINGS.png' : undefined,
    volume: 0.8,
    hero: () => (q.has('coins') ? launcherCoins(q.get('coins') === 'shards' ? 'shards' : 'rubies', +(q.get('n') ?? 40), prize.tall) : launcherHero(prize.code, prize.slot ?? 'WINGS', prize.tall, prize.paint).then((a) => (id === 'flight' ? a : whole(a)))),
    self: () => launcherSelf(prize.tall),
    ...(q.has('hand') && {
      known: new Promise((ok) => setTimeout(ok, Number(q.get('answer') ?? 400))),
      blows: {
        of: Number(q.get('hand')) || 8, weak: q.has('weak'),
        rank: () => Number(q.get('rar') ?? 4),
        flies: () => !q.has('lands'),
        coins: () => (q.has('coins') ? 40 : 0),
        thing: async () => (q.has('nothing') || q.has('coins') || q.has('weak') ? null : (await import('../filmActor')).filmThing({ code: q.get('item') ?? prize.code, name: prize.name, slot: (prize.slot ?? 'WINGS') as never, rarity: 'LEGENDARY', preview: null })),
        onAsk: (on: boolean) => void (ask.style.opacity = on ? '1' : '0'),
        onWorn: () => void (log.push('надел'), row()),
      },
    }),
    onAsk: (on) => void (ask.style.opacity = on && !q.has('clean') ? '1' : '0'),
    onHit: (n) => void log.push('удар ' + n),
    // Подпись рисуется заранее почти невидимой: в свой миг ей остаётся только вспыхнуть.
    onReveal: () => void (log.push('развязка'), (name.style.opacity = '.004')),
    onNamed: () => {
      log.push('имя')
      if (all) named()
      name.style.opacity = '1'
      // Размах — сколько влезает: подпись не должна упереться в край даже на первом кадре.
      const r = name.getBoundingClientRect()
      const room = Math.min(1.35, r.left < 4 ? 1.12 : Math.max(1.05, (innerWidth - r.left - 12) / r.width))
      name.animate([{ scale: room, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.1,.8,.2,1)' })
    },
    onError: (e) => void (log.push('сбой ' + e), console.warn('сундук', e)),
  })
  Object.assign(window, { __chest: chest, __log: log })
}
const press = () => (chest?.named && !q.has('hand') ? (all ? void go.click() : open()) : chest?.hit())
const go = document.createElement('button')
let named = () => {}
window.addEventListener('keydown', (e) => (e.key === ' ' ? (e.preventDefault(), press()) : e.key === 'Escape' && chest?.skip()))
// Сверка живого героя с кадром: `?still` и `__at(номер кадра, картинка)`.
if (q.has('still')) {
  const pack = (await (await fetch(`${q.get('base') ?? base}${q.get('stem') ?? id}.json`)).json()) as Pack, live = new Live(pack), img = new Image()
  img.style.cssText = live.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%'
  stage.append(img, live.canvas)
  live.full = true
  live.fit(innerWidth, innerHeight, 0, 0, innerWidth, innerHeight)
  await live.wear(await (q.has('self') ? launcherSelf(prize.tall) : launcherHero(prize.code, prize.slot ?? 'WINGS', prize.tall)))
  live.canvas.style.visibility = ''
  Object.assign(window, { __at: async (f: number, src?: string) => (src && ((img.src = src), await img.decode()), live.at(f / 60, 0.016), live.at(f / 60, 0.016), f), __live: live })
} else if (!all) addEventListener('pointerdown', press), open()
else {
  document.body.classList.add('all')
  const line = document.createElement('div'), cover = document.createElement('div')
  line.className = 'ln'
  cover.className = 'pst'
  cover.style.backgroundImage = `url(${base}${id}-0.jpg)`
  go.className = 'go'
  go.textContent = 'Открыть'
  stage.append(cover, go)
  document.body.append(line)
  let timer = 0
  // На странице только то, что играет целиком.
  const line_ = LINE.filter(([k]) => ready.includes(k))
  const tiles = line_.map(([k, title]) => {
    const t = document.createElement('div')
    t.className = 'tl'
    t.innerHTML = `<i style="background-image:url(${base}${k}-t.jpg)"></i><span>${title}</span>`
    t.onclick = () => play(k)
    line.append(t)
    return t
  })
  const mark = () => tiles.forEach((t, i) => (t.classList.toggle('on', line_[i]![0] === id), line_[i]![0] === id && t.scrollIntoView({ block: 'nearest', inline: 'center' })))
  const next = () => ready[(ready.indexOf(id) + 1) % ready.length]!
  let first = true
  const play = (k: string) => {
    clearTimeout(timer)
    cover.remove()
    go.hidden = true
    first = false
    id = k
    prize = PRIZE[k]!
    label()
    mark()
    open()
  }
  go.onclick = (e) => (e.stopPropagation(), play(first ? id : next()))
  // Следующий ролик качается, пока смотрят развязку, а начинается только по нажатию.
  named = () => {
    void preload(base, next(), small).catch(() => {})
    timer = window.setTimeout(() => ((go.textContent = 'Дальше'), (go.hidden = false)), 1500)
  }
  stage.addEventListener('pointerdown', (e) => {
    if (e.target === go) return
    if (!go.hidden) return void go.click()
    if (!chest?.named) press()
  })
  mark()
}
Object.assign(window, { __open: open, __go: go })
