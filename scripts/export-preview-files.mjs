// Показ собранного черновика без dev-сервера (`vite build --mode development` + любая статика):
// кладёт в папку сборки то, что при `vite` отдаёт scripts/dev-cosmetic-models.mjs, — модели вещей
// каталога и свои эмоции. Без них вещи в ?preview не рисуются, а каждая промашка уходит запросом на прод.
//   node scripts/export-preview-files.mjs <папка сборки>
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { authoredCatalog, authoredDirs, resolveDevModel } from './dev-cosmetic-models.mjs'

const out = process.argv[2]
if (!out || !existsSync(join(out, 'index.html'))) {
  console.error('usage: node scripts/export-preview-files.mjs <dist>')
  process.exit(1)
}
const models = join(out, '__dev', 'cosmetic-models')
const emotes = join(out, '__dev', 'emote-files')
mkdirSync(models, { recursive: true })
mkdirSync(emotes, { recursive: true })

const own = authoredCatalog()
writeFileSync(join(out, '__dev', 'emote-catalog'), JSON.stringify({ items: own }))
for (const dir of authoredDirs()) cpSync(dir, emotes, { recursive: true, filter: (f) => !/\.(json|md|mjs)$/.test(f) })

const catalog = await fetch('https://api.millida.net/v2/cosmetics/catalog').then((r) => r.json())
const ids = new Set([...catalog.items, ...own].map((x) => x.model).filter(Boolean))
const missing = []
for (const id of ids) {
  const { path } = resolveDevModel(id)
  if (path) cpSync(path, join(models, id))
  else missing.push(id)
}
console.log(`models: ${ids.size - missing.length}/${ids.size}`, missing.length ? 'missing: ' + missing.join(', ') : '')
