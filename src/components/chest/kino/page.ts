// Только dev: показ трёх идей. Собирается отдельно, в релиз не входит.
import type { Show } from './end'

const q = new URLSearchParams(location.search)
const canvas = document.createElement('canvas')
canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block;background:#000'
document.body.style.cssText = 'margin:0;background:#000;overflow:hidden'
document.body.append(canvas)

const IDEAS: Record<string, () => Promise<(c: HTMLCanvasElement) => Show>> = { end: async () => (await import('./end')).endShow, wither: async () => (await import('./wither')).witherShow, portal: async () => (await import('./portal')).portalShow, newyear: async () => (await import('./newyear')).newyearShow, wings: async () => (await import('./wings')).wingsShow, pets: async () => (await import('./pets')).petsShow, effects: async () => (await import('./effects')).effectsShow, capes: async () => (await import('./capes')).capesShow, shards: async () => (await import('./shards')).shardsShow, starter: async () => (await import('./start')).startShow, emotes: async () => (await import('./party')).partyShow, hats: async () => (await import('./magic')).magicShow }

const TITLES: Record<string, { rar: string; name: string; bg: string; ink: string }> = {
  emotes: { rar: 'РЕДКИЙ', name: 'Дикий танец', bg: '#2f7bff', ink: '#fff' },
  hats: { rar: 'РЕДКИЙ', name: 'Звёздная шляпа', bg: '#2f7bff', ink: '#fff' },
  starter: { rar: 'НЕОБЫЧНЫЙ', name: 'Венок из листьев', bg: '#3aa53a', ink: '#fff' },
  end: { rar: 'МИФИЧЕСКИЙ', name: 'Крылья великого дракона', bg: '#d3122c', ink: '#fff' },
  wither: { rar: 'РЕЛИКВИЯ', name: 'Крылья хранителя', bg: '#241236', ink: '#ffd36a' },
  shards: { rar: 'РЕДКИЙ', name: 'Кристальные крылья', bg: '#2f7bff', ink: '#fff' },
  capes: { rar: 'МИФИЧЕСКИЙ', name: 'Золотой дракон', bg: '#d3122c', ink: '#fff' },
  effects: { rar: 'МИФИЧЕСКИЙ', name: 'Энергия молний', bg: '#d3122c', ink: '#fff' },
  pets: { rar: 'ЛЕГЕНДАРНЫЙ', name: 'Лисёнок', bg: '#f59e0b', ink: '#201300' },
  wings: { rar: 'МИФИЧЕСКИЙ', name: 'Крылья падшего ангела', bg: '#d3122c', ink: '#fff' },
  newyear: { rar: 'ЛЕГЕНДАРНЫЙ', name: 'Крылья из снежинок', bg: '#f59e0b', ink: '#201300' },
  portal: { rar: 'РЕЛИКВИЯ', name: 'Двойные демонические крылья', bg: '#241236', ink: '#ffd36a' },
}

async function run(id: string) {
  const show = (await IDEAS[id]!())(canvas)
  // Как на записи: камера не дышит, петли стоят. Смотреть перед съёмкой.
  if (q.has('still') && show.stage) show.stage.rig.still = true
  if (q.has('rec')) return void (await import('./rec')).record(show, canvas, q)
  if (q.has('shots')) {
    // Одиночные кадры: ?shots=мс,мс&auto=…&size=1280x800 — остальное время сцена считается без видеокарты.
    const [w, h] = (q.get('size') ?? '1280x800').split('x').map(Number), wait = (q.get('auto') || '0.35,0.3,0.3,0.12').split(',').map(Number), out: [number, string][] = []
    await show.ready
    show.resize(w!, h!, 1)
    const S = show.stage!
    let n = 0, asked = 0
    for (const ms of q.get('shots')!.split(',').map(Number)) {
      S.blind = true
      while (show.time() * 1000 < ms) {
        asked = show.asks() ? asked + 1 / 60 : 0
        if (asked > (wait[n] ?? 0.3)) show.hit(), n++, (asked = 0)
        show.step(1 / 60)
      }
      S.blind = false
      show.step(1 / 600)
      out.push([ms, canvas.toDataURL('image/jpeg', 0.9)])
      await new Promise((ok) => setTimeout(ok, 30))
    }
    return void Object.assign(window, { __shots: out })
  }
  const size = () => show.resize(innerWidth, innerHeight, Math.min(devicePixelRatio, 1.5))
  size()
  addEventListener('resize', size)
  const css = document.createElement('style')
  css.textContent = "@font-face{font-family:Geist;src:url(/fonts/Geist-Variable.woff2) format('woff2');font-weight:100 900}"
  document.head.append(css)
  const t = TITLES[id]!
  const name = document.createElement('div')
  // Тень одна на весь блок: построчная подрезалась следующей строкой.
  name.style.cssText = "position:fixed;left:64%;top:50%;translate:0 -50%;color:#fff;font:900 clamp(30px,4.6vw,76px)/.98 Geist,system-ui;letter-spacing:-.03em;max-width:34%;opacity:0;transform-origin:0 50%;filter:drop-shadow(0 .07em 0 #050608) drop-shadow(0 0 .35em #0009)"
  name.innerHTML = `<span style="display:inline-block;background:${t.bg};color:${t.ink};font-size:clamp(18px,1.75vw,28px);letter-spacing:.01em;line-height:1;padding:.42em .7em .4em;margin-bottom:.62em;clip-path:polygon(5px 0,calc(100% - 5px) 0,100% 5px,100% calc(100% - 5px),calc(100% - 5px) 100%,5px 100%,0 calc(100% - 5px),0 5px)">${t.rar}</span><br>${t.name}`
  const ask = document.createElement('div')
  ask.textContent = 'Жми!'
  ask.style.cssText = 'position:fixed;left:0;right:0;bottom:6%;text-align:center;color:#fff;font:900 clamp(34px,4.4vw,64px)/1 Geist,system-ui;text-shadow:0 4px 0 #000a;opacity:0'
  document.body.append(name, ask)
  await show.ready
  const auto = q.has('auto') ? (q.get('auto') || '').split(',').map(Number) : null
  let last = 0, asked = 0, n = 0
  addEventListener('pointerdown', () => (show.over() ? show.restart() : show.hit()))
  window.addEventListener('keydown', (e) => e.key === ' ' && (show.over() ? show.restart() : show.hit()))
  ;(window as unknown as { __show: Show }).__show = show
  const loop = (now: number) => {
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 1 / 60)
    last = now
    asked = show.asks() ? asked + dt : 0
    // Не бьёт никто — через полторы секунды бьёт само; в записи — по списку.
    if (asked > (auto ? (auto[n] ?? 0.4) : 1.6)) show.hit(), n++, (asked = 0)
    if (show.time() < 0.1) n = 0
    show.step(dt)
    ask.style.opacity = show.asks() && !q.has('clean') ? '1' : '0'
    // Имя бьёт в кадр: крупнее, чем нужно, и садится на место.
    const k = show.named()
    name.style.opacity = k > 0 ? '1' : '0'
    name.style.transform = `scale(${1 + (1 - k) ** 3 * 0.32})`
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}

if (q.has('see')) void import('./bench').then((m) => m.bench(canvas, q.get('see')!))
else void run(q.get('idea') || 'end')
