import { detectSlimFromUrl } from './skinArms'

const ok64 = (im: HTMLImageElement) => im.naturalWidth === 64 && (im.naturalHeight === 64 || im.naturalHeight === 32)

/** Картинка по адресу → data URL (скин игрока по нику или ссылке). */
export async function dataUrlOf(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob()
  return await new Promise<string>((ok, bad) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result))
    r.onerror = () => bad(r.error)
    r.readAsDataURL(blob)
  })
}

/** Годится ли картинка в скины (PNG 64×64 или 64×32) и какие у неё руки. null — не скин. */
export async function readSkin(data: string): Promise<{ slim: boolean } | null> {
  const ok = await new Promise<boolean>((done) => {
    const im = new Image()
    im.onload = () => done(/^data:image\/png/i.test(data) || !data.startsWith('data:') ? ok64(im) : false)
    im.onerror = () => done(false)
    im.src = data
  })
  return ok ? { slim: await detectSlimFromUrl(data).catch(() => false) } : null
}
