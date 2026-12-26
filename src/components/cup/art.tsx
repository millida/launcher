import { useT } from '../../i18n'
import type { House } from './types'
import armsHd0 from './heraldry/arms-hd-0.png'
import armsHd1 from './heraldry/arms-hd-1.png'
import armsHd2 from './heraldry/arms-hd-2.png'
import armsHd3 from './heraldry/arms-hd-3.png'
import shield0 from './heraldry/shield-0.png'
import shield1 from './heraldry/shield-1.png'
import shield2 from './heraldry/shield-2.png'
import shield3 from './heraldry/shield-3.png'

export const colors = ['#eb6263','#338ced','#d28e05','#00a888']
// Second house colour: gold, bronze, pale gold and silver. Used by crest rims and the round rewards.
export const accents = ['#ffd36b','#e2a35c','#fff0b8','#dfe9f0']
export const houses: House[] = [0,1,2,3]
export function useHouses() {
  const t=useT()
  return [
    [t('cup|Гриффердор'), t('cup|Отвага и честь: первыми встают за своих.')],
    [t('cup|Рейвенкрафт'), t('cup|Знание и зоркость: видят дальше других.')],
    [t('cup|Майнендуй'), t('cup|Труд и верность: стоят до конца.')],
    [t('cup|Криперин'), t('cup|Воля и расчёт: всегда на шаг впереди.')],
  ]
}
// House arms: a shield bearing the Millida mark in the house metal, with the house beast worked into the mark.
// Native pixel art drawn by the generator in the stand notes and scaled without smoothing: a detailed 50×52 shield
// for the large spots, a simpler 32×38 one for the smallest.
export const armsHd = [armsHd0, armsHd1, armsHd2, armsHd3]
const shields = [shield0, shield1, shield2, shield3]
// The shield alone, for small spots; an <svg> so it also fits inside the prize art.
export function Crest({house,size}:{house:House;size:number}) {
  return <svg width={size} height={size} viewBox="0 0 32 38" aria-hidden="true">
    <image href={shields[house]} width="32" height="38" style={{imageRendering:'pixelated'}}/>
  </svg>
}
// The detailed shield, where the house is shown large: at a whole scale (1×, 2×, 3×) so pixels stay square.
export function Banner({house,size=96}:{house:House;size?:number}) {
  const k=size>=192?3:size>=96?2:1
  return <img className="cup-arms" src={armsHd[house]} width={50*k} height={52*k} alt="" aria-hidden="true" draggable={false}/>
}
export function Coin() {
  return <svg width="18" height="18" viewBox="0 0 12 12" aria-hidden="true" shapeRendering="crispEdges"><path fill="#ffce64" d="M3 0h6v1h2v2h1v6h-1v2H9v1H3v-1H1V9H0V3h1V1h2z"/><path fill="#ad572d" d="M4 1h4v1h2v2h1v4h-1v2H8v1H4v-1H2V8H1V4h1V2h2z"/><path fill="#fff4b1" d="M5 2h2v2h1v1h2v2H8v1H7v2H5V8H4V7H2V5h2V4h1z"/></svg>
}
export function Trophy({size=38}:{size?:number}) {
  return <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" shapeRendering="crispEdges">
    <path fill="#502848" d="M6 2h20v2h6v10h-2v2h-3v2h-5v2h-3v3h2v2h4v6H7v-6h4v-2h2v-3h-3v-2H5v-2H2v-2H0V4h6z"/>
    <path fill="#ffc145" fillRule="evenodd" d="M1 5h30v8h-2v2h-3v2H6v-2H3v-2H1zM3 7v5h2v1h4V7zM29 7h-6v6h4v-1h2z"/>
    <path fill="#e88428" d="M7 3h18v10h-2v3h-2v2h-3v6h2v2h4v4H8v-4h4v-2h2v-6h-3v-2H9v-3H7z"/>
    <path fill="#ffcf5d" d="M8 3h15v9h-2v3h-2v2h-7v-2h-2v-3H8zM14 19h3v6h-3zM9 26h14v2H9z"/>
    <path fill="#fff4ba" d="M7 3h18v2H7zM9 6h2v6H9zM3 1h1v1H3zM27 21h1v1h-1zM4 20h1v4H4zM3 21h3v1H3z"/>
    <path fill="#612892" d="M15 6h2v2h2v2h2v2h-2v2h-2v2h-2v-2h-2v-2h-2v-2h2V8h2zM11 28h10v2H11z"/><path fill="#d5b6ff" d="M15 8h2v5h-2zM13 10h6v1h-6z"/>
  </svg>
}
