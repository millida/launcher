import { useT, intlTag } from '../../i18n'
import { visibleQuests } from './quests'
import { useEffect } from 'react'
import { Banner, Coin, Crest, houses, Trophy, useHouses } from './art'
import { loadCup, openCup, useCup } from './session'
import { useQuestLabel } from './Tasks'
import { Prize, usePrizeName } from './Rewards'
import type { Snapshot } from './types'
import './cup.css'

export function useSnapshot() {
  const {data,failed}=useCup()
  useEffect(()=>{ if(!data&&!failed) loadCup() },[data,failed])
  return data
}
export function Loading() {
  const t=useT()
  const failed=useCup(s=>s.failed)
  if (failed==='auth') return <div role="alert">{t('cup|Войди в Millida, чтобы открыть Кубок')}</div>
  const message=failed==='off' ? t('cup|Сейчас нет активного Кубка')
    : failed==='invalid' ? t('cup|Не удалось прочитать данные Кубка')
    : t('cup|Нет связи с академией')
  return failed ? <div role="alert">{message} <button className="btn secondary" onClick={loadCup}>{t('cup|Повторить')}</button></div> : <div className="cup-card cup-placeholder" aria-busy="true"/>
}
export function Balances({data}:{data:Snapshot}) {
  const t=useT()
  return <div className="cup-balances">
    <div>{t('cup|Вклад за месяц')}<b>{data.points}</b></div>
    <div>{t('cup|Доступно в магазине')}<b><Coin/>{data.coins}</b></div>
  </div>
}
// The shop close as the service sets it, told in Moscow time.
function shopUntil(time: number) {
  return new Intl.DateTimeFormat(intlTag(), {
    day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Moscow',
  }).format(time)
}
export function Round({data}:{data:Snapshot}) {
  const t=useT()
  const hours=Math.max(0, Math.floor((data.ends-data.now)/3600000))
  if(data.finished) return <strong>{data.closed?t('cup|Лавка закрыта'):t('cup|Покупки до {date} МСК', { date: shopUntil(data.shopEnd) })}</strong>
  return <strong>{t('cup|Раунд')} {data.round}/{data.season.rounds.length} · {Math.floor(hours/24)}{t('cup|д')} {hours%24}{t('cup|ч')}</strong>
}
export function Journey({data}:{data:Snapshot}) {
  const t=useT(), label=useQuestLabel(), prize=usePrizeName(), names=useHouses()
  const task=visibleQuests(data.tasks).find(q=>!q.pending && !q.repeat && q.progress<q.target)
  const reward=data.season.rounds[data.round-1]?.prize ?? ''
  return <div className="cup-journey">
    <div className="cup-line"><Prize id={data.finished?data.season.champion:reward} house={data.house??0} size={56}/>
      <div><small>{data.finished?t('cup|Победитель сезона'):t('cup|Награда раунда')}</small><b>{data.finished ? (data.champion===null?'—':names[data.champion][0]) : prize(reward)}</b></div>
    </div>
    {task && !data.finished && <div><small>{label(task)}</small><b>{task.progress} / {task.target} {task.minutes?t('cup|мин'):''}</b></div>}
  </div>
}
export default function Mini() {
  const data=useSnapshot(), t=useT(), names=useHouses()
  if (!data) return <Loading/>
  const {house}=data
  return <div className="cup-ui cup-mini cup-card" id="shop-cup">
    <div className="cup-line"><Trophy size={48}/><div><h2>{t('cup|Кубок факультетов')}</h2><Round data={data}/></div>
      {house===null?<div className="cup-line">{houses.map(h=><Banner key={h} house={h} size={44}/>)}</div>:<><Crest house={house} size={56}/><b>{names[house][0]}</b><Balances data={data}/></>}
    </div>
    <div className="cup-line">{house!==null&&<Journey data={data}/>}
      {house!==null&&<button className="btn secondary" onClick={()=>openCup('shop')}>{t('cup|В магазин')}</button>}
      <button className="btn primary" onClick={()=>openCup(house===null?'join':'home')}>{house===null?t('cup|Пройти распределение'):t('cup|Открыть Кубок')}</button>
    </div>
  </div>
}
