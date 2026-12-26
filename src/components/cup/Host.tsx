import { lazy, Suspense } from 'react'
import { useCup } from './session'
const Cup=lazy(()=>import('./Cup'))
export default function Host() {
  const open=useCup(s=>!!s.tab)
  return open?<Suspense fallback={null}><Cup/></Suspense>:null
}
