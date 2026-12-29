import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Icon } from '../Icon'
import { ShopSkinCatalog, SkinCard, type CatalogPick } from './ShopSkinCatalog'
import { WearBtn } from './WearBtn'
import { SkinAdd, SkinImport, type SkinArms, type StagedSkin } from '../skins/SkinAdd'
import { useT } from '../../i18n'
import { LOOK_EVENT, addToWardrobe, applyWardrobeItem, loadWardrobe, type WardrobeItem } from '../../lib/gameProfile'
import { hasMillidaAccount, openExt } from '../../lib/api'
import { siteUrl } from '../../lib/siteUrl'
import { showLogin } from '../../lib/session'
import { hoverSkin } from '../../lib/shopTry'
import { detectSlimFromUrl } from '../../lib/skinArms'
import { lastWins } from '../../lib/lastWins'
import { scrollRoot } from '../../lib/scrollRoot'
import { syncLocalLook } from '../../lib/localLook'
import { toPngBase64 } from '../../lib/localLook'
import { nickSkinUrl } from '../../lib/characterStage'
import { hasTauri } from '../../ipc/tauri'
import { fetchTexture, pickTexture } from '../../ipc/commands'
import { showToast } from '../../state/ui'
import { draftPngOk, draftUrl, useSkinDraft } from '../../state/skinDraft'
import { WardrobeSearch } from './WardrobeBar'
import '../../styles/pixel/character.css'

const ok64 = (im: HTMLImageElement) => im.naturalWidth === 64 && (im.naturalHeight === 64 || im.naturalHeight === 32)
/** Модель рук текущего скина (Steve — широкие, Alex — тонкие): выбор игрока помнится по адресу скина. */
const modelKey = (url: string) => 'm-skin-model:' + url
const readModel = (it: { url: string; model: string }): boolean => {
  try {
    const v = localStorage.getItem(modelKey(it.url))
    if (v) return v === 'slim'
  } catch {}
  return it.model === 'slim'
}
/** Подборки каталога: якорь тот же, что у кнопки полосы (wardrobeLayout.SKIN_ANCHORS). */
const SHELVES = [
  { id: 'shop-skin-catalog', kind: 'new', title: 'Новые' },
  { id: 'shop-skins-top', kind: 'top', title: 'Топ' },
  { id: 'shop-skins-random', kind: 'random', title: 'Случайные' },
] as const
const NICK_RE = /^[A-Za-z0-9_]{3,16}$/

/** Картинка по адресу → data URL (скин игрока по нику или ссылке). */
async function dataUrlOf(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob()
  return await new Promise<string>((ok, bad) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result))
    r.onerror = () => bad(r.error)
    r.readAsDataURL(blob)
  })
}

/**
 * Скины внутри магазина (владелец 18.12.2026): мои скины, смена одним нажатием, «Загрузить».
 * Нажатие на карточку надевает скин на фигуру справа. Пункт меню «Скины» ведёт сюда (id shop-skins).
 */
export function ShopSkins() {
  const t = useT()
  const [sq, setSq] = useState('')
  const [list, setList] = useState<WardrobeItem[] | null>(null)
  const [active, setActive] = useState('')
  const [wornId, setWornId] = useState('')
  const [busy, setBusy] = useState('')
  const [source, setSource] = useState<'mine' | 'search'>('mine')
  const pickerOpen = useRef(false)
  const [staged, setStaged] = useState<StagedSkin | null>(null)
  const [arms, setArms] = useState<SkinArms | null>(null)
  const [text, setText] = useState('')
  const [work, setWork] = useState(false)
  const [over, setOver] = useState(false)
  /** Скин на фигуре справа: нажали карточку — он и рамка на ней одно и то же. null — то, что надето. */
  const [pick3d, setPick3d] = useState<CatalogPick | null>(null)
  const show = useCallback((p: CatalogPick | null) => {
    setPick3d(p)
    hoverSkin(p && { url: p.url, slim: p.slim })
  }, [])
  const picked = useRef(pick3d)
  picked.current = pick3d
  /** Скин из подборок, надетый последним. «Надето» встаёт в миг нажатия, сервер догоняет: раньше, пока он отвечал, не нажималась ни одна кнопка. */
  const [wornCat, setWornCat] = useState('')
  /** Сервер ещё не ответил: прежний свой скин уже снят. */
  const [putting, setPutting] = useState(false)
  const alive = useRef(true)
  const own = useRef<HTMLElement>(null)
  const [modelTick, setModelTick] = useState(0)
  const setModel = (it: WardrobeItem, slim: boolean) => {
    try {
      localStorage.setItem(modelKey(it.url), slim ? 'slim' : 'classic')
    } catch {}
    setModelTick((n) => n + 1)
    show({ name: it.name, url: it.url, slim })
    void syncLocalLook(it.url, null, slim).catch(() => {})
  }

  const load = () =>
    loadWardrobe()
      .then((w) => {
        if (!alive.current) return
        // Надел скин из подборки — «Мои скины» выше выросли на карточку, и лента уезжала из-под руки на целый ряд.
        const next = own.current?.nextElementSibling
        const was = next?.getBoundingClientRect().top
        flushSync(() => {
          setList(w.items.filter((i) => i.kind === 'skin'))
          setActive(w.active.skinUrl || '')
        })
        const box = next && scrollRoot(next)
        if (!box || was === undefined || was > box.getBoundingClientRect().bottom) return
        const moved = next.getBoundingClientRect().top - was
        if (moved && box.scrollTop > 0) box.scrollTop += moved
      })
      .catch(() => alive.current && setList((was) => was ?? []))
  useEffect(() => {
    alive.current = true
    void load()
    const again = () => void load()
    window.addEventListener(LOOK_EVENT, again)
    return () => {
      alive.current = false
      window.removeEventListener(LOOK_EVENT, again)
      hoverSkin(null)
    }
  }, [])

  const wear = async (it: WardrobeItem) => {
    show({ name: it.name, url: it.url, slim: readModel(it) })
    setBusy(it.id)
    try {
      await applyWardrobeItem(it.id)
      setWornId(it.id)
      setWornCat('')
      good.current = ''
    } catch {
      showToast(t('Не удалось загрузить'), 'error')
    } finally {
      setBusy('')
    }
  }

  const stage = async (name: string, data: string, from: typeof source) => {
    const ok = await new Promise<boolean>((done) => {
      const im = new Image()
      im.onload = () => done(/^data:image\/png/i.test(data) || !data.startsWith('data:') ? ok64(im) : false)
      im.onerror = () => done(false)
      im.src = data
    })
    if (!ok) return showToast(t('Нужен PNG 64×64 или 64×32'), 'error')
    let slim = false
    try {
      slim = await detectSlimFromUrl(data)
    } catch {}
    if (!alive.current) return
    setSource(from)
    setStaged({ name, data, slim })
    setArms(null)
  }
  // Скин из редактора сайта: показываем его тем же окном, что и загрузку, — без нажатия ничего не меняется.
  const draft = useSkinDraft((s) => s.draft)
  useEffect(() => {
    if (!draft) return
    useSkinDraft.setState({ draft: null })
    void (hasTauri() ? fetchTexture(draftUrl(draft.id)) : dataUrlOf(draftUrl(draft.id)))
      .then(async (data) => {
        if (!draftPngOk(data)) throw new Error('not a draft')
        await stage(t('Мой скин'), data, 'mine')
        if (!alive.current) return
        setArms(draft.arms)
        document.getElementById('shop-skins')?.scrollIntoView({ block: 'start' })
      })
      .catch(() => alive.current && showToast(t('Скин не найден, загрузи PNG'), 'error'))
  }, [draft])
  // Новый скин сразу виден и на большой фигуре: выбор рук меняет её же.
  useEffect(() => {
    if (!staged) return
    hoverSkin({ url: staged.data, slim: arms ? arms === 'slim' : staged.slim })
    return () => hoverSkin(picked.current && { url: picked.current.url, slim: picked.current.slim })
  }, [staged, arms])
  const pick = () => {
    if (!hasTauri()) return showToast(t('Загрузка скина доступна в приложении'), 'error')
    if (pickerOpen.current) return
    pickerOpen.current = true
    void pickTexture()
      .then((p) => (p ? stage(p.name, p.data, 'mine') : undefined))
      .catch(() => showToast(t('Не удалось загрузить'), 'error'))
      .finally(() => { pickerOpen.current = false })
  }
  const find = async () => {
    const q = text.trim()
    setWork(true)
    try {
      const url = NICK_RE.test(q) ? nickSkinUrl(q) : /^https?:\/\//i.test(q) ? q : ''
      if (!url) return showToast(t('Ник — 3–16 символов: буквы, цифры и подчёркивание'), 'error')
      await stage(NICK_RE.test(q) ? q : 'skin', await dataUrlOf(url), 'search')
      setText('')
    } catch {
      showToast(t('Не удалось загрузить'), 'error')
    } finally {
      setWork(false)
    }
  }
  const drop = (e: React.DragEvent) => {
    e.preventDefault()
    setOver(false)
    const f = e.dataTransfer.files?.[0]
    if (!f) return
    if (f.type !== 'image/png' && !(f.type === '' && /\.png$/i.test(f.name))) return showToast(t('Нужен PNG 64×64 или 64×32'), 'error')
    const r = new FileReader()
    r.onerror = () => showToast(t('Не удалось загрузить'), 'error')
    r.onload = () => void stage(f.name, String(r.result), 'mine')
    r.readAsDataURL(f)
  }
  // Нажимают один скин за другим: сервер получает их по одному, а из накопившихся — только последний.
  const good = useRef('')
  const [putCat] = useState(() =>
    lastWins<CatalogPick>(async (p, more) => {
      try {
        const slim = p.slim || (await detectSlimFromUrl(p.url).catch(() => false))
        const made = await addToWardrobe({ kind: 'skin', name: p.name, pngBase64: await toPngBase64(await dataUrlOf(p.url)), slim })
        // Список перечитает LOOK_EVENT, который шлёт сама смена скина.
        await applyWardrobeItem(made.id)
        good.current = p.url
        setWornId(made.id)
      } catch {
        showToast(t('Не удалось загрузить'), 'error')
        if (more()) return
        setWornCat(good.current)
        show(null)
      }
    }),
  )
  const wearCat = async (p: CatalogPick) => {
    if (!hasMillidaAccount()) return showLogin()
    setWornCat(p.url)
    setPutting(true)
    if (await putCat(p)) setPutting(false)
  }
  const confirm = async () => {
    const s = staged
    if (!s) return
    if (!hasMillidaAccount()) return showLogin()
    setWork(true)
    try {
      const slim = arms ? arms === 'slim' : s.slim
      const made = await addToWardrobe({ kind: 'skin', name: s.name.replace(/\.png$/i, ''), pngBase64: await toPngBase64(s.data), slim })
      await applyWardrobeItem(made.id)
      setStaged(null)
      setArms(null)
      await load()
    } catch {
      showToast(t('Не удалось загрузить'), 'error')
    } finally {
      setWork(false)
    }
  }

  // Надет ровно один скин: первый с адресом активного; остальные выбираются кликом (QA-1 п.3).
  const byUrl = active ? list?.find((i) => i.url === active)?.id ?? '' : ''
  const activeId = putting ? '' : wornId && list?.some((i) => i.id === wornId && i.url === active) ? wornId : byUrl
  // Первым стоит скин, надетый при открытии, и место за ним: карточки не меняются местами под рукой.
  const first = useRef('')
  if (!first.current) first.current = activeId
  const add = (from: typeof source) =>
    staged && source === from ? (
      <SkinAdd
        staged={staged}
        arms={arms}
        onArms={setArms}
        busy={work}
        confirm={t('Надеть')}
        onConfirm={() => void confirm()}
        onCancel={() => {
          setStaged(null)
          setArms(null)
        }}
      />
    ) : null
  const shelf = { pick: pick3d, worn: wornCat, onPick: show, onWear: (p: CatalogPick) => void wearCat(p) }
  // Разделы скинов идут одной лентой, как вещи: свои, подборки каталога, поиск (владелец 23.12.2026).
  return (
    <>
      <section
        ref={own}
        id="shop-skins"
        className="sv-sec"
        data-section="skins"
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={(e) => e.currentTarget.contains(e.relatedTarget as Node) || setOver(false)}
        onDrop={drop}
      >
        <div className="sh-head pk-head">
          <h2>{t('Мои скины')}</h2>
        </div>
        {over ? (
          <div className="ssk-drop over">
            <Icon id="i-upload" />
            <b>PNG 64×64</b>
            <span className="mk-px-ring" aria-hidden="true" />
          </div>
        ) : null}
        {add('mine')}
        <div className={'ssk-mine' + (list?.length === 0 ? ' is-empty' : '')} role="list">
          <button className="ssk-up" role="listitem" data-track="shop_skin_upload" aria-label={t('Загрузить свой')} onClick={pick}>
            <Icon id="i-upload" />
            <b>{t('Загрузить свой')}</b>
            <span className="mk-px-ring" aria-hidden="true" />
          </button>
          {/* The finished skin comes back by itself: the editor opens millida://skins?draft=… */}
          <button className="ssk-up draw" role="listitem" data-track="skin_draw" aria-label={t('Нарисовать скин')} onClick={() => openExt(siteUrl('/skins/editor'))}>
            <Icon id="i-edit" />
            <b>{t('Нарисовать скин')}</b>
            <span className="mk-px-ring" aria-hidden="true" />
          </button>
          {list === null
            ? Array.from({ length: 4 }, (_, i) => <span key={i} className="skel ssk-skel" aria-hidden="true" />)
            : [...list].sort((a, b) => Number(b.id === first.current) - Number(a.id === first.current)).map((it) => {
                const worn = it.id === activeId
                const on = pick3d ? it.url === pick3d.url : worn
                void modelTick
                const slim = readModel(it)
                return (
                  <SkinCard
                    key={it.id}
                    url={it.url}
                    slim={slim}
                    name={it.name}
                    on={on}
                    worn={worn}
                    track="shop_skin_own"
                    dataId={it.id}
                    onPick={() => show({ name: it.name, url: it.url, slim })}
                    act={<WearBtn worn={worn} fixed busy={busy === it.id} track="shop_skin_wear" onClick={() => void wear(it)} />}
                    extra={
                      worn ? (
                        <span className="ssk-model" role="radiogroup" aria-label={t('Модель')}>
                          <button role="radio" aria-checked={!slim} className={'ssk-m' + (!slim ? ' on' : '')} data-track="shop_skin_model_steve" onClick={() => setModel(it, false)}>Steve</button>
                          <button role="radio" aria-checked={slim} className={'ssk-m' + (slim ? ' on' : '')} data-track="shop_skin_model_alex" onClick={() => setModel(it, true)}>Alex</button>
                        </span>
                      ) : null
                    }
                  />
                )
              })}
        </div>
      </section>
      {SHELVES.map(({ id, kind, title }) => (
        <section key={id} id={id} className="sv-sec" data-section="skins">
          <div className="sh-head pk-head">
            <h2>{t(title)}</h2>
          </div>
          <ShopSkinCatalog kind={kind} q="" {...shelf} />
        </section>
      ))}
      <section id="shop-skins-search" className="sv-sec" data-section="skins">
        <div className="sh-head pk-head">
          <h2>{t('Поиск')}</h2>
        </div>
        <div className="ssk-find">
          <WardrobeSearch value={sq} onChange={setSq} label={t('Имя скина')} track="wardrobe_search_clear" />
          <SkinImport text={text} onText={setText} busy={work} onFind={() => void find()} />
        </div>
        {add('search')}
        <ShopSkinCatalog kind="search" q={sq} {...shelf} />
      </section>
    </>
  )
}
