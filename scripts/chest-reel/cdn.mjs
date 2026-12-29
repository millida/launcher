// Папка роликов для cdn.millida.net: node cdn.mjs <готовое: папка/ролик/файлы> <куда> <ролики…>; REELS=src/components/chest/reel/reels.json — имена для плеера
// В имени каждого файла — отпечаток содержимого: новая запись получает новый адрес, кэш старое не покажет, залитое не меняется.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const [from, out, ...ids] = process.argv.slice(2)
const sha = (b) => createHash('sha256').update(b).digest('hex')
const TYPE = { '.json': 'application/json', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4' }
const list = [], names = {}
fs.mkdirSync(out, { recursive: true })
const put = (name, body) => {
  const to = path.join(out, name)
  if (!fs.existsSync(to) || sha(fs.readFileSync(to)) !== sha(body)) fs.writeFileSync(to, body)
  list.push({ path: name, size: body.length, type: TYPE[path.extname(name)], sha256: sha(body) })
}
for (const id of ids) {
  const at = (x) => path.join(from, id, id + x), read = (x) => fs.readFileSync(at(x))
  const pack = JSON.parse(read('.json')), parts = ['.mp4', '-h.mp4', '-a.mp4', '-s.mp4', '-m.mp4', '.jpg', '-0.jpg', '.ogg', '.m4a'].filter((x) => fs.existsSync(at(x))).map((x) => [x, read(x)])
  // Из чего сведён звук и сколько весит кадр по отдельности, плееру не нужно.
  delete pack.cues
  const bare = JSON.stringify({ ...pack, id: '', poster: '', sound: { ...pack.sound, src: '' }, cuts: pack.cuts.map((c) => ({ ...c, src: '' })) })
  const stem = `${id}.${sha(Buffer.concat([Buffer.from(bare), ...parts.map((p) => p[1])])).slice(0, 10)}`
  pack.id = pack.sound.src = stem
  pack.poster = stem + '.jpg'
  for (const c of pack.cuts) {
    const x = c.src.slice(id.length), body = parts.find((p) => p[0] === x)?.[1]
    // Указатель обязан сходиться с файлом: последний кадр — внутри ролика.
    if (!body || Math.max(...c.off.map((o, i) => o + c.len[i])) > body.length) throw new Error('указатель не от этого ролика: ' + c.src)
    c.src = stem + x
  }
  put(stem + '.json', Buffer.from(JSON.stringify(pack)))
  for (const [x, b] of parts) put(stem + x, b)
  names[id] = stem
}
list.sort((a, b) => a.path.localeCompare(b.path))
fs.writeFileSync(path.join(out, '..', 'manifest.json'), JSON.stringify({ prefix: 'chest-reels/', files: list, reels: names }, null, 1))
if (process.env.REELS) fs.writeFileSync(process.env.REELS, JSON.stringify(names, null, 2) + '\n')
console.log(names, 'файлов', list.length, (list.reduce((s, f) => s + f.size, 0) / 1e6).toFixed(1), 'МБ')
