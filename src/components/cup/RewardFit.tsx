import { useT } from '../../i18n'
import { useState } from 'react'
import { ShopStage } from '../shop/ShopStage'
import { armsHd, houses, useHouses } from './art'
import { Prize, usePrizeName } from './Rewards'
import type { House } from './types'
import '../../styles/pixel/shop2.css'
import './shop.css'

const variants = ['GRIEFFINDOR', 'RAVENCRAFT', 'MINENDUI', 'CREEPERIN']
const slots: Record<string, string> = { scarf: 'ACCESSORY', hat: 'HAT', book: 'SHOULDER', aura: 'AURA', cape: 'BACK' }

export default function RewardFit({ id, initial, back }: { id: string; initial: House; back: () => void }) {
  const [house, select] = useState(initial)
  const t = useT()
  const labels = useHouses()
  const name = usePrizeName()(id)
  const slot = slots[id]
  const code = `CUP27_${id}_${variants[house]}`.toUpperCase()
  const art = <Prize id={id} house={house} size={128} />
  return <section className="cup-shop cup-card cup-shop-detail" aria-label={name} onKeyDown={e => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); back() }
  }}>
    <div className="cup-shop-display">
      <ShopStage on loader cape={null} className="cup-shop-stage" still={art} placeholder={art}
        items={[{ code, name, slot, rarity: 'RARE', preview: null }]} />
    </div>
    <div className="cup-shop-summary">
      <h2>{name}</h2>
      {houses.map(h => <button type="button" key={h} className={'btn ' + (h === house ? 'primary' : 'secondary')}
        aria-pressed={h === house} onClick={() => select(h)}><img src={armsHd[h]} alt="" width={26} height={27} style={{imageRendering: 'pixelated'}} />{labels[h][0]}</button>)}
      <button type="button" autoFocus className="btn secondary" onClick={back}>{t('cup|К наградам')}</button>
    </div>
  </section>
}
