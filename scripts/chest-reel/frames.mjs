// Одиночные кадры сцены: node frames.mjs <url> <куда> — без видеокарты между кадрами
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'
const [url, out] = process.argv.slice(2); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true }); const prof = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'fr-'))
const c = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=0', '--user-data-dir=' + prof, '--no-first-run', '--use-angle=metal', '--window-size=1280,800', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
const ws = await new Promise((ok) => { let b = ''; c.stderr.on('data', (d) => { b += d; const m = /ws:\/\/\S+/.exec(b); if (m) ok(m[0]) }) })
const bye = () => { c.kill('SIGKILL'); try { fs.rmSync(prof, { recursive: true, force: true }) } catch {} }; process.on('exit', bye)
const p = (await (await fetch(`http://127.0.0.1:${new URL(ws).port}/json`)).json()).find((t) => t.type === 'page')
const s = new WebSocket(p.webSocketDebuggerUrl); await new Promise((ok) => (s.onopen = ok)); let id = 0; const w = new Map()
s.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) w.get(d.id)?.(d); else if (d.method === 'Runtime.exceptionThrown') console.log('EXC', d.params.exceptionDetails.exception?.description?.slice(0, 600)); else if (d.method === 'Runtime.consoleAPICalled' && /error|warn/.test(d.params.type)) console.log(d.params.type, d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 900)) }
const cdp = (method, params = {}) => new Promise((ok) => { const n = ++id; w.set(n, ok); s.send(JSON.stringify({ id: n, method, params })) })
const js = async (e) => (await cdp('Runtime.evaluate', { expression: e, returnByValue: true })).result?.result?.value
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Page.navigate', { url }); const T0 = Date.now()
while (!(await js('!!window.__shots')) && Date.now() - T0 < 90000) await new Promise((r) => setTimeout(r, 250))
const n = (await js('window.__shots?.length')) ?? 0
for (let i = 0; i < n; i++) { const [ms, d] = await js(`window.__shots[${i}]`); fs.writeFileSync(path.join(out, String(ms).padStart(5, '0') + '.jpg'), Buffer.from(d.slice(d.indexOf(',') + 1), 'base64')) }
console.log('кадров', n, 'за', ((Date.now() - T0) / 1000).toFixed(1), 'с'); bye(); process.exit(0)
