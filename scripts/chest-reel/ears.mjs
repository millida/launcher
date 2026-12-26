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

const mode=process.env.MODE||'обычный', runs=+(process.env.RUNS||2), ids=process.env.IDS?process.env.IDS.split(','):[null]
await js("{const K=HTMLElement.prototype;window.__ev=[]}")
for (const one of ids) for (let r=0;r<runs;r++){
  if(one&&r===0) await js(`[...document.querySelectorAll('.tl')].find(t=>t.textContent==='${one}').click()`); else await js(one?"__go.click&&__open()":"__open()")
  await js("window.__t=performance.now();__ear.length=0;__ev.length=0")
  let hid=false
  for(let k=0;k<700;k++){
    const st=await js("({a:getComputedStyle(document.querySelector('.ask')).opacity,n:__chest?.named,l:(window.__log||[]).join(', '),t:performance.now()-__t})")
    if(st.a==='1'||(mode==='быстро'&&k%3===0&&!st.n)){ if(mode!=='быстро') await nap(300); await js("__ev.push([performance.now()-__t,'удар']);__chest.hit()"); await nap(120)}
    if(mode==='свернул'&&!hid&&/удар 1/.test(st.l)){hid=true;await js("__hide(true)");await nap(3000);await js("__hide(false)")}
    if(mode==='отстаёт'&&!hid&&/удар 3/.test(st.l)){hid=true;await js("__jam=1")}
    if(st.n){await js("__ev.push([performance.now()-__t,'имя'])");await nap(4200);break}
    await nap(60)
  }
  const d=await js("({e:__ear.map(x=>[Math.round(x[0]-__t),Math.round(x[1]),x[2]]).filter(x=>x[0]>=0),v:__ev,l:(window.__log||[]).join(', ')})")
  // Строка: по полсекунды, громкость; тишина ниже -55 дБ.
  const row=[];const end=d.e.at(-1)?.[0]??0;for(let t=0;t<end;t+=500){const z=d.e.filter(x=>x[0]>=t&&x[0]<t+500).map(x=>x[1]);row.push(z.length?Math.max(...z):'?')}
  let run=0,gaps=[];d.e.forEach((x,i)=>{if(x[1]<-55)run++;else{if(run>=4)gaps.push(((x[0]-run*100)/1000).toFixed(1)+'–'+(x[0]/1000).toFixed(1));run=0}});if(run>=4)gaps.push(((end-run*100)/1000).toFixed(1)+'–конец')
  console.log(`${one??''} ${mode}, заход ${r+1}: ${row.join(' ')}\n   удары ${d.v.map(x=>x[1]+' '+(x[0]/1000).toFixed(1)).join(', ')}; тишина: ${gaps.join(', ')||'нет'}; контекст ${[...new Set(d.e.map(x=>x[2]))]}; ${/сбой/.test(d.l)?d.l:''}`)
}
bye(); process.exit(0)
