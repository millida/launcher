import { useT, intlTag } from '../../i18n'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useUi } from '../../state/ui'
import { ModalX } from '../ModalX'
import { Head } from '../Head'
import { Ruby } from '../Ruby'
import { Banner, Trophy, accents, colors, houses, useHouses } from './art'
import { scenario } from './entry'
import { liveInterval } from '../../lib/liveInterval'
import { Balances, Journey, Loading, Round, useSnapshot } from './Mini'
import { buy, closeCup, joinCup, openCup, refreshCup, switchHouse, useCup } from './session'
import { Prize, Rewards, useMonthLabel, usePrizeName } from './Rewards'
import { Tasks } from './Tasks'
import type { House, PurchaseError, Snapshot, Tab } from './types'

const Shop=lazy(()=>import('./Shop').then(m=>({default:m.Shop})))
function wardrobe() {
  closeCup()
  useUi.getState().setScreen('skins')
}
function Home({data, tab}:{data:Snapshot;tab:Tab}) {
  const t=useT(), names=useHouses(), prize=usePrizeName()
  const {house}=data
  const {joining,joinFailed}=useCup()
  const confirm=tab==='join'
  if(house===null) return <>
    <div className="cup-scene">
      <small>{span(data) + ' · ' + t('cup|МСК')}</small>
      <h1>{confirm?t('cup|Распределение'):t('cup|Академия Полуночи')}</h1>
      <p>{confirm?t('cup|Случайный выбор из самых малочисленных факультетов. Один раз на весь сезон.'):t('cup|Играй, зарабатывай очки и завоюй Кубок вместе со своим факультетом.')}</p>
      {joinFailed&&<p role="alert">{t('cup|Нет связи. Попробуй ещё раз.')}</p>}
      {scenario==='guest'?<b>{t('cup|Для участия войди в Millida')}</b>:<button className="btn primary" disabled={joining} onClick={confirm?joinCup:()=>openCup('join')}>{confirm?t('cup|Вступить в академию'):t('cup|Пройти распределение')}</button>}
    </div>
    <div className="cup-four">{houses.map(h=><div className="cup-card" key={h}><Banner house={h} size={96}/><b>{names[h][0]}</b><small>{names[h][1]}</small></div>)}</div>
  </>
  if(tab==='reveal') return <div className="cup-scene cup-reveal"><div className="cup-seal"><Banner size={192} house={house}/></div><small>{t('cup|Твой факультет')}</small><h1>{names[house][0]}</h1><p>{names[house][1]}</p><button className="btn primary" onClick={()=>openCup()}>{t('cup|К обзору')}</button></div>
  return <>
    <div className="cup-scene cup-own">
      <Banner house={house} size={96}/><div>
        <small>{data.finished?t('cup|Итоги сезона'):t('cup|Мой факультет')}</small>
        <h1>{names[house][0]}</h1><p>{names[house][1]}</p>
        <div className="cup-line"><button className="btn primary" onClick={()=>openCup(data.finished?'rewards':'tasks')}>{data.finished?t('cup|Мои награды'):t('cup|К заданиям')}</button>
          <button className="btn secondary" onClick={()=>openCup('houses')}>{t('cup|Мой факультет')}</button></div>
      </div>
    </div>
    <div className="cup-card cup-line cup-next"><Journey data={data}/><button className="btn secondary" onClick={()=>openCup('shop')}>{t('cup|В магазин')}</button></div>
    {data.finished ? <div className="cup-four cup-won">{data.prizes.map(id=><div key={id}><Prize id={id} size={64} house={house}/><b>{prize(id)}</b></div>)}</div> : <div className="cup-four cup-scores">{data.weekly.map(h=><div key={h.house} className={'cup-card'+(h.house===house?' is-own':'')}><Banner house={h.house} size={48}/><div><small>{names[h.house][0]}</small><b>{h.points} {t('cup|очк.')}</b></div></div>)}</div>}
  </>
}
function Houses({data}:{data:Snapshot}) {
  const [week,setWeek]=useState(true)
  const t=useT(), names=useHouses()
  return <div className="cup-houses">
    <div className="cup-line">{[t('cup|Неделя'),t('cup|Сезон')].map((s,i)=><button key={i} className={'btn '+(week===(i===0)?'primary':'secondary')} aria-pressed={week===(i===0)} onClick={()=>setWeek(i===0)}>{s}</button>)}<b>{t('cup|Твой вклад')}: {week?data.week:data.points}</b></div>
    <div className="cup-four cup-standings">{(week?data.weekly:data.monthly).map(h=><div key={h.house} className={'cup-card'+(h.house===data.house?' is-own':'')}>
      <Banner house={h.house}/><b>{names[h.house][0]} {h.house===data.house&&<small>· {t('cup|Ты')}</small>}</b><strong>{h.points} {t('cup|очк.')}</strong>
      <small>{t('cup|Участники')}: {h.members}</small><small>{t('cup|Активные')}: {h.active}</small>
    </div>)}</div>
    <div className="cup-line cup-results">
      {data.winners.map((h,i)=>h===null?null:<div key={i}>
        <small>{t('cup|Раунд {n}', { n: i + 1 })}</small>
        <b>{names[h][0]}</b>
      </div>)}
      {data.house!==null&&!data.finished&&!data.closed&&<button className="btn secondary cup-switch-open" disabled={data.switched} onClick={()=>openCup('switch')}>
        {data.switched?t('cup|Факультет уже сменён'):<>{t('cup|Сменить факультет')} · <Ruby size={14}/> {t('cup|от {price}', { price: Math.min(...houses.filter(h=>h!==data.house).map(h=>data.switchPrices[h]!)).toLocaleString(intlTag()) })}</>}</button>}</div>
  </div>
}
// Moving to another house for rubies, once a season: the player picks the house and confirms the price.
function Switch({data}:{data:Snapshot}) {
  const t=useT(), names=useHouses()
  const [target,setTarget]=useState<House|null>(null)
  const busy=useCup(s=>!!s.switching)
  const [error,setError]=useState<PurchaseError|null>(null)
  const messages:Record<PurchaseError,string>={
    funds:t('cup|Не хватает рубинов.'),
    limit:t('cup|Факультет можно сменить один раз за сезон.'),
    closed:t('cup|Сезон завершён, смена недоступна.'),
    changed:t('cup|Условия изменились. Открой окно ещё раз.'),
    wallet:t('cup|Кошелёк недоступен.'),
    network:t('cup|Нет связи. Попробуй ещё раз.'),
  }
  const own=data.house
  if(own===null) return null
  return <div className="cup-card cup-switch">
    <h2>{t('cup|Смена факультета')}</h2>
    <p>{t('cup|Один раз за сезон. Чем меньше игроков в факультете, тем дешевле в него перейти. Очки, которые ты уже принёс, остаются у прежнего факультета, новые пойдут в выбранный. Монеты, покупки и награды сохраняются.')}</p>
    <div className="cup-switch-pick" role="group" aria-label={t('cup|Новый факультет')}>
      {houses.filter(h=>h!==own).map(h=><button key={h} type="button" aria-pressed={target===h} className={'cup-card'+(target===h?' is-own':'')} onClick={()=>{setTarget(h);setError(null)}}>
        <Banner house={h} size={96}/><b>{names[h][0]}</b><small>{t('cup|Игроков')}: {data.monthly.find(s=>s.house===h)?.members}</small>
        <span className="cup-switch-price"><Ruby size={14}/> {data.switchPrices[h]}</span></button>)}
    </div>
    {error&&<p role="alert">{messages[error]}</p>}
    <div className="cup-line">
      <button className="btn primary" disabled={target===null||busy} onClick={async()=>{
        if(target===null) return
        setError(null)
        const failed=await switchHouse(target)
        if(failed!=='busy') setError(failed)
      }}>{target===null?t('cup|Выбери факультет'):<>{t('cup|Перейти в {house}', { house: names[target][0] })} · <Ruby size={14}/> {data.switchPrices[target]}</>}</button>
      <button className="btn secondary" onClick={()=>openCup('houses')}>{t('cup|Отмена')}</button>
    </div>
  </div>
}
function Rank({data}:{data:Snapshot}) {
  const t=useT(),names=useHouses(),month=useMonthLabel()
  const m=month(data.season.month,false)
  return <><h2>{t('cup|Личный зачёт · {month}', { month: m })}</h2>
    <p>{t('cup|Твоё место')}: {data.ranking.find(p=>p.me)?.place ?? t('cup|Пока без места')}</p>
    {!data.ranking.length&&<p>{t('cup|Пока нет результатов')}</p>}
    {data.ranking.map(p=><div key={p.nick} className={'cup-rank'+(p.me?' is-own':'')}><strong>{p.place}</strong><Head nick={p.nick} size={30}/><b>{p.nick}</b><span className="cup-rank-house" data-house={p.house}><span style={{backgroundColor:colors[p.house]}}><span>{names[p.house][0]}</span></span></span><b>{p.points}</b></div>)}
  </>
}
// The whole season span for the sorting screen, in Moscow time.
function span(data:Snapshot) {
  const tz='Europe/Moscow', rounds=data.season.rounds
  if(!rounds.length) return ''
  const a=rounds[0].start, b=rounds[rounds.length-1].end-1
  return new Intl.DateTimeFormat(intlTag(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: tz }).formatRange(a, b)
}
function Rules({data}:{data:Snapshot}) {
  const t=useT(), month=useMonthLabel(), prize=usePrizeName()
  const dates=new Intl.DateTimeFormat(intlTag(),{day:'numeric',month:'long',timeZone:'Europe/Moscow'})
  return <div className="cup-card cup-rules">
    <h2>{month(data.season.month,true)} · {t('cup|МСК')}</h2>
    {data.season.rounds.map((round,i)=><p key={round.start}>
      <strong>{t('cup|Раунд {n}', { n: i + 1 })}</strong> · {dates.formatRange(round.start,round.end-1)} — {prize(round.prize)}
    </p>)}
    {import.meta.env.DEV && (scenario === 'balance' || scenario === 'regular') && <>
      <h3>{t('cup|Монеты за игру')}</h3>
      <p>{t('cup|За каждый из первых 30 часов — 1 бонусная монета, с 31-го по 72-й — по 5. В день учитываются до 3 полных часов. Бонус не влияет на рейтинг.')}</p>
      <p>{t('cup|Первое обновление списка в каждом раунде бесплатно. Следующие — по 5 монет.')}</p>
    </>}
    <h3>{t('cup|После каждого раунда')}</h3>
    <p>{t('cup|В каждом раунде очки считают заново. Когда раунд закончится, приз получат игроки победившего факультета, которые набрали хотя бы 1 очко в этом раунде.')}</p>
    <h3>{t('cup|После последнего раунда')}</h3>
    <p>{t('cup|По итогам месяца каждый из 10 лучших игроков личного рейтинга получит плащ.')}</p>
  </div>
}
export default function Cup() {
  const t=useT(), data=useSnapshot(), tab=useCup(s=>s.tab)??'home'
  const body=useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (scenario !== 'live' || !data || data.finished || (tab !== 'home' && tab !== 'tasks')) return
    return liveInterval(() => refreshCup(), 30_000)
  }, [tab, !!data, data?.finished])
  useEffect(()=>{
    const modal=body.current?.closest('.cup-window')
    if (!data || !modal) return
    if (tab==='reveal'||tab==='join'||tab==='switch') body.current?.querySelector('button')?.focus({preventScroll:true})
    else if (!modal.contains(document.activeElement) || document.activeElement===modal) {
      modal.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({preventScroll:true})
    }
  },[tab,data?.house])
  const title=t('cup|Кубок факультетов')
  const labels={home:t('cup|Обзор'),tasks:t('cup|Задания'),houses:t('cup|Факультеты'),rank:t('cup|Рейтинг'),rewards:t('cup|Награды'),shop:t('cup|Магазин'),rules:t('cup|Правила')}
  return createPortal(<div className="modal-bg open vis cup-bg" data-house={data?.house}
    style={data?.house != null ? {'--cup-color':colors[data.house], '--cup-metal':accents[data.house]} as React.CSSProperties : undefined}
    onKeyDown={e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeCup()}
    if(e.key==='Tab' && e.shiftKey && (e.target as HTMLElement).closest('.mx-close')) {
      e.preventDefault()
      const buttons=e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
      buttons[buttons.length-1]?.focus()
    }
  }}>
    <div className="modal cup-ui cup-window" role="dialog" aria-modal="true" aria-label={title}>
      <div className="cup-line cup-header"><Trophy size={52}/><div><h2>{title}</h2><small>{data&&<Round data={data}/>}</small></div>
        {data&&data.house!==null&&<Balances data={data}/>}
        <ModalX onClick={closeCup} esc/>
      </div>
      <nav className="cup-nav v8-tabs-nav">{Object.entries(labels).map(([id,label])=><button key={id} className={'v8-tab'+(tab===id||(id==='houses'&&tab==='switch')?' on':'')} data-cup={id} disabled={!data || (data.house===null && !['rules','home'].includes(id))} aria-pressed={tab===id||(id==='houses'&&tab==='switch')} onClick={()=>openCup(id as Tab)}>{label}</button>)}</nav>
      <div className="cup-body" key={tab} ref={body}>
        {!data?<Loading/>:tab==='rules'?<Rules data={data}/>:tab==='tasks'?<Tasks data={data} go={openCup}/>:tab==='houses'?<Houses data={data}/>:tab==='switch'?<Switch data={data}/>:tab==='rank'?<Rank data={data}/>:tab==='rewards'?<Rewards data={data} go={openCup}/>:tab==='shop'?<Suspense fallback={<Loading/>}><Shop data={data} go={openCup} buy={buy} wardrobe={wardrobe}/></Suspense>:<Home data={data} tab={tab}/>}
      </div>
    </div>
  </div>,document.body)
}
