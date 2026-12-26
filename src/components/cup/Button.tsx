import { useT } from '../../i18n'
import { Trophy } from './art'
import { openCup } from './session'
import './cup.css'

export default function CupButton({classic=false}:{classic?:boolean}) {
  const t=useT()
  const name=t('cup|Кубок факультетов')
  return <button className={classic?'nav-item cup-entry':'lb-btn cup-entry'} aria-label={name} data-tip={name} onClick={()=>openCup()}><Trophy size={classic?24:38}/><span className={classic?'nav-label':undefined}>{name}</span></button>
}
