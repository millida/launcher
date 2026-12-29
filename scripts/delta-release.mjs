#!/usr/bin/env bun
// Patch updates of the launcher (Windows). Makes, for a new release, a small patch from each of the last few releases'
// executables to the new one, signs the new executable, and adds an offer to latest.json next to the installer.
// The client side is src-tauri/src/engine/core/selfdelta.rs; the description for CI is docs/DELTA-UPDATE.md.
//
//   bun scripts/delta-release.mjs build --new <new-setup.exe> --version 2.0.280 \
//        --prev 2.0.279=<old-setup.exe> --prev 2.0.278=<old-setup.exe> ... \
//        --out artifacts/bundle-x86_64-pc-windows-msvc/delta --url-base https://launcher-storage.millida.net/2.0.280/x86_64-pc-windows-msvc/delta/ \
//        [--mirror-base https://github.com/millida/launcher/releases/download/v2.0.280/] [--sign-cmd 'npx @tauri-apps/cli@2.11.4 signer sign {file}']
//   bun scripts/delta-release.mjs merge --manifest v2-latest.json --offer <out>/offer.json [--platform windows-x86_64]
//   bun scripts/delta-release.mjs previous --version 2.0.280 --cdn https://launcher-storage.millida.net   (the versions worth a patch, one per line)
//
// Needs 7z (to take millida-launcher.exe out of an NSIS installer) and zstd (>= 1.5) on the machine. The signing command
// is the one the release already uses for the installer, run on the new executable; it must write <file>.sig.
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { spawnSync } from 'node:child_process'

export const EXE_NAME = 'millida-launcher.exe'
/// A patch bigger than this share of the executable saves too little to be worth a second road.
export const MAX_PATCH_SHARE = 0.6
/// The exe is 139 MB (27.12.2026): the patch has to see all of the old one, the client allows the same window (WINDOW_LOG_MAX).
const WINDOW_LOG = 28
/// 2.29.7 -> 2.29.8 took 8.7 MB at 12; higher levels cost minutes of the release and win little.
const LEVEL = 12
/// Files that are rewritten by every NSIS build and say nothing about what the release changed.
const NOISE = [/^uninstall\.exe(\.nsis)?$/i, /^\$PLUGINSDIR\//i, /^\[NSIS\]/i, /^\$\d+\//i, /\.millida-setup$/i]

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')

/// name -> sha256 of every file of an extracted installer, noise and the executable itself left out.
export function companions(files, exeRel) {
  const out = {}
  for (const [rel, hash] of Object.entries(files)) {
    if (rel === exeRel || NOISE.some((re) => re.test(rel))) continue
    out[rel] = hash
  }
  return out
}

/// A patch replaces only the executable. If the release also changed another file the installer lays down (a DLL, a
/// resource), the installer has to run, so no patch is offered from that older release.
export function sameCompanions(a, b) {
  const ka = Object.keys(a).sort()
  const kb = Object.keys(b).sort()
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k])
}

/// The `delta` object of the manifest entry (selfdelta.rs `parse_offer` reads exactly this).
export function buildOffer({ exe, signature, patches, urlBase, mirrorBase }) {
  const slash = (b) => (b.endsWith('/') ? b : b + '/')
  return {
    // 1 was read by launchers with no way back from a bad exe (up to 2.29.8): they must not see this offer.
    v: 2,
    exe: { size: exe.length, sha256: sha256(exe), signature },
    patches: patches.map((p) => ({
      from: p.from,
      version: p.version,
      url: slash(urlBase) + p.file,
      size: p.size,
      sha256: p.sha256,
      ...(mirrorBase ? { mirror: slash(mirrorBase) + p.file } : {}),
    })),
  }
}

/// Puts the offer into a platform entry of latest.json; the installer fields stay as they are.
export function mergeOffer(manifest, platform, offer) {
  const entry = manifest.platforms?.[platform]
  if (!entry) throw new Error(`the manifest has no ${platform} entry`)
  return { ...manifest, platforms: { ...manifest.platforms, [platform]: { ...entry, delta: offer } } }
}

/// Which older versions get a patch: what everybody has, what the testers have, then the newest releases. Most players
/// come from these; the rest take the installer.
export function previousVersions({ version, live, releases, max = 4 }) {
  const all = [...live, ...releases].map((v) => String(v || '').replace(/^v/, '')).filter((v) => /^\d+\.\d+\.\d+$/.test(v) && v !== version)
  return [...new Set(all)].slice(0, max)
}

async function previous({ version, cdn, repo = 'millida/launcher' }) {
  const get = async (url) => {
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(30_000), headers: process.env.GH_TOKEN && url.startsWith('https://api.github.com/') ? { authorization: `Bearer ${process.env.GH_TOKEN}` } : {} })
    if (!res.ok) throw new Error(`${url} answered ${res.status}`)
    return res.json()
  }
  const base = cdn.replace(/\/+$/, '')
  const live = await Promise.all(['latest', 'beta'].map((name) => get(`${base}/v2/${name}.json?_=${Date.now()}`).then((m) => m.version, () => null)))
  const releases = await get(`https://api.github.com/repos/${repo}/releases?per_page=10`).then((list) => list.filter((r) => !r.draft).map((r) => r.tag_name), () => [])
  return previousVersions({ version, live, releases })
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', ...opts })
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`)
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (${r.status}): ${r.stderr || r.stdout}`)
  return r.stdout
}

function* walk(dir) {
  for (const e of readdirSync(dir).sort()) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) yield* walk(p)
    else yield p
  }
}

/// Unpacks an NSIS installer with 7z and returns the executable's path and the hashes of everything else.
export function unpackInstaller(setup, workDir) {
  mkdirSync(workDir, { recursive: true })
  run('7z', ['x', '-y', `-o${workDir}`, setup])
  const files = {}
  let exe = null
  for (const p of walk(workDir)) {
    const rel = relative(workDir, p).replaceAll('\\', '/')
    if (rel.split('/').pop().toLowerCase() === EXE_NAME) exe = { path: p, rel }
    files[rel] = sha256(readFileSync(p))
  }
  if (!exe) throw new Error(`${EXE_NAME} is not inside ${setup}`)
  return { exePath: exe.path, exeRel: exe.rel, companions: companions(files, exe.rel) }
}

export function build(opts) {
  const { newSetup, version, prev, out, urlBase, mirrorBase, signCmd } = opts
  const work = mkdtempSync(join(tmpdir(), 'delta-'))
  try {
    mkdirSync(out, { recursive: true })
    const fresh = unpackInstaller(newSetup, join(work, 'new'))
    const exe = readFileSync(fresh.exePath)
    // The signature of the finished executable: same key, same command as the installer.
    const signed = join(work, `millida-launcher_${version}.exe`)
    copyFileSync(fresh.exePath, signed)
    run('sh', ['-c', signCmd.replaceAll('{file}', `'${signed}'`)])
    const signature = readFileSync(`${signed}.sig`, 'utf8').trim()

    const patches = []
    const skipped = []
    for (const { version: from, setup } of prev) {
      const old = unpackInstaller(setup, join(work, `old-${from}`))
      if (!sameCompanions(old.companions, fresh.companions)) {
        skipped.push(`${from}: the release also changed other installed files`)
        continue
      }
      const oldExe = readFileSync(old.exePath)
      const file = `${sha256(oldExe)}-to-${version}.zst`
      const target = join(out, file)
      run('zstd', [`-${LEVEL}`, `--long=${WINDOW_LOG}`, '-T0', `--patch-from=${old.exePath}`, fresh.exePath, '-o', target, '-f', '-q'])
      const data = readFileSync(target)
      if (data.length > exe.length * MAX_PATCH_SHARE) {
        rmSync(target)
        skipped.push(`${from}: the patch is ${data.length} of ${exe.length} bytes, not worth it`)
        continue
      }
      patches.push({ from: sha256(oldExe), version: from, file, size: data.length, sha256: sha256(data) })
    }
    if (!patches.length) throw new Error(`no patch was made${skipped.length ? ': ' + skipped.join('; ') : ''}`)
    const offer = buildOffer({ exe, signature, patches, urlBase, mirrorBase })
    writeFileSync(join(out, 'offer.json'), JSON.stringify(offer, null, 2) + '\n')
    return { offer, skipped }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

function args(argv) {
  const o = { prev: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => argv[++i]
    if (a === '--new') o.newSetup = next()
    else if (a === '--version') o.version = next()
    else if (a === '--prev') {
      const [version, setup] = next().split('=')
      o.prev.push({ version, setup })
    } else if (a === '--out') o.out = next()
    else if (a === '--url-base') o.urlBase = next()
    else if (a === '--mirror-base') o.mirrorBase = next()
    else if (a === '--sign-cmd') o.signCmd = next()
    else if (a === '--manifest') o.manifest = next()
    else if (a === '--offer') o.offer = next()
    else if (a === '--platform') o.platform = next()
    else if (a === '--cdn') o.cdn = next()
    else throw new Error(`unknown argument ${a}`)
  }
  return o
}

if (import.meta.main ?? process.argv[1]?.endsWith('delta-release.mjs')) {
  const [cmd, ...rest] = process.argv.slice(2)
  try {
    const o = args(rest)
    if (cmd === 'build') {
      for (const k of ['newSetup', 'version', 'out', 'urlBase', 'signCmd']) if (!o[k]) throw new Error(`--${k} is required`)
      const { offer, skipped } = build(o)
      for (const p of offer.patches) console.log(`patch from ${p.version}: ${p.size} bytes (exe ${offer.exe.size})`)
      for (const s of skipped) console.log(`skipped ${s}`)
    } else if (cmd === 'merge') {
      if (!o.manifest || !o.offer) throw new Error('--manifest and --offer are required')
      const merged = mergeOffer(JSON.parse(readFileSync(o.manifest, 'utf8')), o.platform || 'windows-x86_64', JSON.parse(readFileSync(o.offer, 'utf8')))
      writeFileSync(o.manifest, JSON.stringify(merged, null, 2) + '\n')
      console.log(`${o.manifest}: delta offer added to ${o.platform || 'windows-x86_64'}`)
    } else if (cmd === 'previous') {
      if (!o.version || !o.cdn) throw new Error('--version and --cdn are required')
      for (const v of await previous(o)) console.log(v)
    } else {
      console.error('usage: bun scripts/delta-release.mjs build|merge|previous ... (see the header of the file)')
      process.exit(2)
    }
  } catch (e) {
    console.error(String(e.message || e))
    process.exit(1)
  }
}
