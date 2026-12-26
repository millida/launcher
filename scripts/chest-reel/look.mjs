// Живой показ записи: node play.mjs <url> <WxH> <dpr> <куда> [кадры мс через запятую] [cpu=5] — нажимает сам, снимает экран, меряет кадры.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'
const [url, size, dpr, out, at = '', ...rest] = process.argv.slice(2); const [W, H] = size.split('x').map(Number); const o = Object.fromEntries(rest.map((x) => x.split('=')))
fs.mkdirSync(out, { recursive: true }); const prof = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'play-'))
const c = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--remote-debugging-port=0', '--user-data-dir=' + prof, '--no-first-run', o.soft ? '--use-angle=swiftshader' : '--use-angle=metal', ...(o.soft ? ['--enable-unsafe-swiftshader', '--disable-accelerated-video-decode'] : []), `--window-size=${W},${H}`, '--autoplay-policy=no-user-gesture-required', ...(process.env.NOGL ? ['--disable-3d-apis'] : []), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
const ws = await new Promise((ok) => { let b = ''; c.stderr.on('data', (d) => { b += d; const m = /ws:\/\/\S+/.exec(b); if (m) ok(m[0]) }) })
const bye = () => { c.kill('SIGKILL'); try { fs.rmSync(prof, { recursive: true, force: true }) } catch {} }; process.on('exit', bye)
const p = (await (await fetch(`http://127.0.0.1:${new URL(ws).port}/json`)).json()).find((t) => t.type === 'page')
const s = new WebSocket(p.webSocketDebuggerUrl); await new Promise((ok) => (s.onopen = ok)); let id = 0; const w = new Map()
s.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) w.get(d.id)?.(d); else if (d.method === 'Runtime.exceptionThrown') console.log('EXC', d.params.exceptionDetails.exception?.description?.slice(0, 400)); else if (d.method === 'Runtime.consoleAPICalled' && /error|warn/.test(d.params.type)) console.log(d.params.type, d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 1200)) }
const cdp = (method, params = {}) => new Promise((ok) => { const n = ++id; w.set(n, ok); s.send(JSON.stringify({ id: n, method, params })) })
const js = async (e) => { const r = (await cdp('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result; if (r?.exceptionDetails) console.log('ERR', r.exceptionDetails.exception?.description?.slice(0, 300)); return r?.result?.value }
await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: +dpr, mobile: !!o.touch })
if (o.cpu) await cdp('Emulation.setCPUThrottlingRate', { rate: +o.cpu })
await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `{const R=requestAnimationFrame.bind(window);let off=false,q=[];window.__jam=0;window.requestAnimationFrame=(f)=>off?(q.push(f),0):R((t)=>{if(window.__jam){const e=performance.now()+55;while(performance.now()<e);}f(t)});window.__hide=(v)=>{off=v;Object.defineProperty(document,'hidden',{get:()=>v,configurable:true});document.dispatchEvent(new Event('visibilitychange'));if(!v){const z=q;q=[];z.forEach((f)=>R(f))}}}` })
await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `{const C=AudioNode.prototype.connect;window.__ear=[];AudioNode.prototype.connect=function(t,...r){if(t instanceof AudioDestinationNode){const ac=this.context;if(!ac.__an){const an=ac.__an=ac.createAnalyser();an.fftSize=4096;C.call(an,t);const b=new Float32Array(4096);let last=0;const loop=()=>{const n=performance.now();if(n-last>95){last=n;an.getFloatTimeDomainData(b);let s=0;for(const x of b)s+=x*x;__ear.push([n,10*Math.log10(s/4096+1e-12),ac.state])}setTimeout(loop,20)};loop()}return C.call(this,ac.__an)}return C.call(this,t,...r)}}` })
await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.__f=[];window.__long=[];new PerformanceObserver(l=>l.getEntries().forEach(e=>__long.push([Math.round(e.startTime),Math.round(e.duration)]))).observe({type:'longtask',buffered:true});{let l=0;const q=t=>{l&&__f.push([t,t-l]);l=t;requestAnimationFrame(q)};requestAnimationFrame(q)}` })
await cdp('Page.navigate', { url })
for (let i = 0; i < 100 && !(await js("!!document.querySelector('canvas,video')?.style.width")); i++) await new Promise((r) => setTimeout(r, 100))
if (o.prof) { await cdp('Profiler.enable'); await cdp('Profiler.setSamplingInterval', { interval: 500 }); await cdp('Profiler.start') }

const nap = (ms) => new Promise((r) => setTimeout(r, ms)); const T0 = Date.now()
const shot = async (n) => { const r = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 86 }); fs.writeFileSync(path.join(out, n + '.jpg'), Buffer.from(r.result.data, 'base64')) }

// look.mjs: по каждому сундуку снимки: сундук закрыт, после каждого удара, взрыв, герой, имя, спустя 3 с
const ids=process.env.IDS.split(',')
for (const one of ids){
  await js(`[...document.querySelectorAll('.tl')].find(t=>t.textContent==='${one}').click()`); await js("window.__t=performance.now()")
  let n=0
  for(let k=0;k<600;k++){
    const st=await js("({a:getComputedStyle(document.querySelector('.ask')).opacity,n:__chest?.named,l:(window.__log||[]).join(', '),t:performance.now()-__t})")
    if(st.a==='1'){ await nap(250); if(!n) await shot(one+'-0'); await js("__chest.hit()"); n++; await nap(180); await shot(one+'-удар'+n); if(n===3){ for(const [d,x] of [[500,'взрыв1'],[500,'взрыв2'],[700,'взрыв3'],[900,'взрыв4'],[900,'герой']]){await nap(d); await shot(one+'-'+x)} } }
    if(st.n){ await nap(500); await shot(one+'-имя'); await nap(2500); await shot(one+'-конец'); console.log(one, (st.t/1000).toFixed(1), st.l); break }
    await nap(60)
  }
}
bye(); process.exit(0)
