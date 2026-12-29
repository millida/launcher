// Запись сцены: node rec.mjs <идея> <папка> [w=2560 h=1600 sub=12 frames=…] — Chrome считает кадры по 10 бит, петли смыкаются на лету, ffmpeg складывает почти без потерь.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path'
const [idea, out, ...rest] = process.argv.slice(2); const o = Object.fromEntries(rest.map((x) => x.split('='))); const W = +(o.w ?? 2560), H = +(o.h ?? 1600)
fs.mkdirSync(out, { recursive: true })
const ff = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'x2bgr10le', '-s', `${W}x${H}`, '-r', '60', '-i', '-', '-vf', 'vflip,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p10le', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '7', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', path.join(out, 'joined.mkv')], { stdio: ['pipe', 'inherit', 'inherit'] })
let n = 0, t0 = Date.now(), done; const end = new Promise((ok) => (done = ok))
// Петля: последние 30 кадров перетекают в те 30, что были перед её началом, — стык не виден.
const X = 30, ring = []; let before = []
const blend = (b, u) => {
  const m = +(u.get('m') ?? 0); if (u.get('s')) before = ring.slice()
  if (m > 0 && before[m - 1]) { const g = m / (X + 1), k = g * g * (3 - 2 * g), a = new Uint32Array(b.buffer, b.byteOffset, b.length >> 2), c = new Uint32Array(before[m - 1].buffer, before[m - 1].byteOffset, a.length); for (let i = 0; i < a.length; i++) { const p = a[i], q = c[i], r = p & 1023, g1 = (p >>> 10) & 1023, l = (p >>> 20) & 1023; a[i] = ((r + ((q & 1023) - r) * k + 0.5) | 0) | (((g1 + (((q >>> 10) & 1023) - g1) * k + 0.5) | 0) << 10) | (((l + (((q >>> 20) & 1023) - l) * k + 0.5) | 0) << 20) } }
  if (u.has('m')) { if (m === X) before = []; ring.length = 0 } else { ring.push(b); if (ring.length > X) ring.shift() }
  return b
}
const srv = http.createServer((q, r) => { const parts = []; q.on('data', (d) => parts.push(d)); q.on('end', async () => { const u = new URL(q.url, 'http://x'); let b = Buffer.concat(parts); if (u.pathname === '/frame') { if (b.byteOffset % 4) b = Buffer.from(b); if (!ff.stdin.write(blend(b, u.searchParams))) await new Promise((ok) => ff.stdin.once('drain', ok)); if (++n % 120 === 0) console.log(n, 'кадров', ((Date.now() - t0) / n).toFixed(0), 'мс/кадр') } else if (u.pathname === '/info') { fs.writeFileSync(path.join(out, 'info.json'), b); done() } r.writeHead(204, { 'access-control-allow-origin': '*' }); r.end() }) }).listen(0, '127.0.0.1')
await new Promise((ok) => srv.once('listening', ok)); const port = srv.address().port
const prof = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'rec-'))
const c = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=0', '--user-data-dir=' + prof, '--no-first-run', '--use-angle=metal', '--disable-background-timer-throttling', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
const ws = await new Promise((ok) => { let b = ''; c.stderr.on('data', (d) => { b += d; const m = /ws:\/\/\S+/.exec(b); if (m) ok(m[0]) }) })
const bye = () => { c.kill('SIGKILL'); try { fs.rmSync(prof, { recursive: true, force: true }) } catch {} }; process.on('exit', bye)
const p = (await (await fetch(`http://127.0.0.1:${new URL(ws).port}/json`)).json()).find((t) => t.type === 'page')
const s = new WebSocket(p.webSocketDebuggerUrl); await new Promise((ok) => (s.onopen = ok)); let id = 0
s.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === 'Runtime.exceptionThrown') { console.log('EXC', d.params.exceptionDetails.exception?.description?.slice(0, 500)); process.exitCode = 1; done() } }
const cdp = (method, params = {}) => s.send(JSON.stringify({ id: ++id, method, params }))
cdp('Runtime.enable'); cdp('Page.enable'); cdp('Page.navigate', { url: `http://127.0.0.1:5241/${o.page ?? "kino"}.html?preview&clean&rec=1&idea=${idea}&port=${port}&` + rest.join('&') })
await end; ff.stdin.end(); await new Promise((ok) => ff.once('close', ok)); console.log('готово', n, 'кадров', ((Date.now() - t0) / 1000).toFixed(0), 'с', (fs.statSync(path.join(out, 'joined.mkv')).size / 1e6).toFixed(0), 'МБ'); bye(); process.exit()
