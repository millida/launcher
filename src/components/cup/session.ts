import { create } from 'zustand'
import { useAccounts, isMillidaKind, type Account } from '../../state/accounts'
import { useAuth } from '../../state/auth'
import { desktopCup, scenario } from './entry'
import { createRemote, readFailure, type ReadFailure } from './remote'
import { createWriter } from './writer'
import { openChestFlow, useChestOpen } from '../daily/ChestOpen'
import { loadChests } from '../../lib/rubies'
import { chestTier } from './types'
import type { CupService, House, Product, PurchaseError, Snapshot, Tab } from './types'

interface Session { data?: Snapshot; tab?: Tab; failed?: ReadFailure; joining?: boolean; joinFailed?: boolean; switching?: boolean }
export const useCup = create<Session>(()=>({}))
const set=useCup.setState
export const openCup=(tab:Tab='home')=>{
  const previous = useCup.getState().tab
  set({tab})
  refreshCup(!previous || (tab === 'tasks' && previous !== tab))
}
export const closeCup=()=>set({tab:undefined})
let service: CupService | undefined
let generation=0
let pending: Promise<void> | undefined
let busy=false
let readAt=0
// Закрытие окна сундука — повод перечитать счёт, но не подтверждение награды.
useChestOpen.subscribe((next, prev) => {
  if (scenario !== 'live' || !prev.queue.length || next.queue.length) return
  readAt = 0
  if (useCup.getState().tab) refreshCup(true)
})
function reset() {
  generation++
  service=undefined
  pending=undefined
  busy=false
  readAt=0
  writer.forget()
  set({},true)
}
// Answers can arrive out of order: within a season an older revision never replaces a newer one, and of two equal
// revisions the later server time wins. Of two seasons the later one wins: a late answer of the old season never
// covers the new one.
const newest=(data:Snapshot)=>{
  const shown=useCup.getState().data
  if (!shown) return data
  if (shown.season.id!==data.season.id) return data.seasonEnd>=shown.seasonEnd ? data : shown
  return shown.revision>data.revision || (shown.revision===data.revision && shown.now>data.now) ? shown : data
}
// A game profile is not the owner of the Millida wallet.
const owner=(list:Account[])=>list.find(a=>isMillidaKind(a.kind))?.id
useAccounts.subscribe((next, prev)=>{ if(owner(next.list)!==owner(prev.list)) reset() })
useAuth.subscribe((next, prev)=>{ if(next.millida!==prev.millida) reset() })
export function loadCup() {
  if (!scenario || useCup.getState().data || pending) return
  const key=generation
  if (desktopCup && !useAuth.getState().millida) { set({failed:'auth'}); return }
  set({failed:undefined})
  pending=(async()=>{
    if (!service) {
      // `?cup=live`: the real service through the authenticated API; any other scenario: the stand behind the same contract.
      if (scenario==='live') {
        const { api }=await import('../../lib/api')
        if (key!==generation) return
        service=createRemote((path,init)=>api(path,init))
      } else if (import.meta.env.DEV) {
        const [{rotationPool,createDemo},{createDemoServer},{getLocale},{demoSpendRubies,demoGrantCupChest}]=await Promise.all([import('./demoCup'),import('./demoServer'),import('../../i18n'),import('../../lib/demo')])
        if (scenario==='loading') await new Promise(resolve=>setTimeout(resolve,4500))
        const products=await rotationPool(getLocale())
        if (key!==generation) return
        const seed = Math.floor(Math.random() * 2 ** 32)
        service=createRemote(createDemoServer(createDemo(scenario,products,Math.random,demoSpendRubies,seed,demoGrantCupChest)))
      } else return
    }
    const data=await service.read()
    if (key===generation) { readAt=Date.now(); set({data:newest(data)}) }
  })().catch(error=>{ if (key===generation) set({failed:readFailure(error)}) }).finally(()=>{ if (key===generation) pending=undefined })
}
// Один запрос на все открытые представления. При сетевой ошибке оставляем последний снимок.
export function refreshCup(immediate = false) {
  const current = service
  const state = useCup.getState()
  if (scenario !== 'live' || !current || !state.data || pending || busy || state.joining) return
  if (!immediate && Date.now() - readAt < 15_000) return
  const key = generation
  readAt = Date.now()
  pending = current.read().then(data => {
    if (key === generation && current === service) set({data: newest(data)})
  }).catch(() => {}).finally(() => { if (key === generation) pending = undefined })
}
export async function joinCup() {
  const current=service
  if(!current || useCup.getState().joining || scenario==='guest') return
  set({joining:true,joinFailed:false})
  try {
    const data=await current.join()
    if(current===service) set({data:newest(data),joining:false,tab:useCup.getState().tab==='join'?'reveal':useCup.getState().tab})
  } catch { if(current===service) set({joining:false,joinFailed:true}) }
}
const writer=createWriter()
const write=(current:CupService,what:string,send:(requestId:string)=>Promise<Snapshot>)=>writer.write(current,what,send,()=>current===service)
export async function buy(item:Product):Promise<PurchaseError|'opening'|null> {
  const current=service
  if(!current || busy) return 'network'
  busy=true
  const {code,price}=item
  try {
    const tier = chestTier(code)
    const before = tier ? await loadChests().then(r => new Set(r.pending.map(c => c.id))).catch(() => null) : null
    if (current!==service) return 'changed'
    const data=await write(current,`buy:${code}:${price}`,requestId=>current.buy({code,price,requestId}))
    if (current!==service) return 'changed'
    set({data:newest(data)})
    // Сбой чтения кошелька после оплаты не повод повторять покупку.
    if (tier && before) {
      const added = await loadChests().then(r => r.pending.filter(c => c.tier === tier && !before.has(c.id))).catch(() => [])
      const chest = added.length === 1 ? added[0] : undefined
      if (chest && current === service && !useChestOpen.getState().queue.length) {
        openChestFlow([chest])
        return 'opening'
      }
    }
    return null
  } catch(error) {
    if (error==='changed'||error==='limit'||error==='funds'||error==='closed'||error==='wallet') return error
    return 'network'
  } finally { if(current===service) busy=false }
}
// A new branch list for a few coins; an unknown result is reconciled by the receipt, never sent twice.
export async function rerollCup():Promise<PurchaseError|null> {
  const current=service
  if(!current || busy) return 'network'
  const state=useCup.getState().data
  const price=state?.rerollPrice
  if(price===undefined) return 'changed'
  busy=true
  try {
    // The list number keeps a retry of this draw apart from the next one.
    const data=await write(current,`reroll:${state!.draw}:${price}`,requestId=>current.reroll({price,requestId}))
    if (current!==service) return 'changed'
    set({data:newest(data)})
    return null
  } catch(error) {
    if (error==='changed'||error==='funds'||error==='closed'||error==='limit'||error==='wallet') return error
    return 'network'
  } finally { if(current===service) busy=false }
}
// Moves the player to another house for rubies; an unknown result is reconciled by the receipt, never sent twice.
// 'busy': another request is in flight, nothing was sent; the panel keeps its state.
export async function switchHouse(house:House):Promise<PurchaseError|'busy'|null> {
  const current=service
  if(!current) return 'network'
  if(busy) return 'busy'
  const price=useCup.getState().data?.switchPrices[house]
  if(price===undefined) return 'changed'
  busy=true
  set({switching:true})
  try {
    // A retry of the same move reuses its key; a move to another house gets its own, and the service's once-a-season
    // rule (SWITCH_USED) keeps a late first request and the new one from both taking rubies.
    const data=await write(current,`switch:${house}:${price}`,requestId=>current.switchHouse({house,price,requestId}))
    if (current!==service) return 'changed'
    // The reveal opens only if the player is still on the switch panel; a closed window stays closed.
    set({data:newest(data),...(useCup.getState().tab==='switch'?{tab:'reveal' as Tab}:{})})
    return null
  } catch(error) {
    if (error==='changed'||error==='funds'||error==='closed'||error==='limit'||error==='wallet') return error
    return 'network'
  } finally { if(current===service) { busy=false; set({switching:false}) } }
}
