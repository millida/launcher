// Только dev: все состояния плиток «Мой сервер» и «Серверы» рядом. Подключается своим tiles-preview.html, в бандл не попадает.
import '../../preview'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../styles/01-base.css'
import '../../styles/02-kit.css'
import '../../styles/05-media.css'
import '../../styles/12-pixel.css'
import '../../styles/pixel/shell.css'
import type { HostServer } from '../../screens/Hosting'
import { initAccent } from '../../lib/accent'
import { SvgSprite } from '../SvgSprite'
import { HubTile } from './HubTile'
import { LiveTile } from './MyServerTile'
import { ServersTile, ServersTileView } from './ServersTile'

void initAccent()
// «Нет сервера» — только для этой страницы: сам лаунчер в том же браузере сервер видит.
localStorage.setItem('m-demo-noserver', '1')
addEventListener('pagehide', () => localStorage.removeItem('m-demo-noserver'))

const day = (n: number) => new Date(Date.now() + n * 86_400_000 - 3_600_000).toISOString()
const srv = (id: string, more: Partial<HostServer>): HostServer => ({ id, name: 'Мир Славы', status: 'SLEEPING', address: 'slava.millida.host', version: '1.21.4', core: 'paper', planPriceKopecks: 34900, expiresAt: day(20), ...more })

const MINE: [string, ReactNode][] = [
  ['Играют', <LiveTile key="a" on s={srv('demo-srv', { status: 'RUNNING', playersOnline: 5 })} />],
  ['Работает, пусто', <LiveTile key="b" on s={srv('b', { status: 'RUNNING', playersOnline: 0 })} />],
  ['Спит', <LiveTile key="c" on s={srv('c', {})} />],
  ['Просыпается', <LiveTile key="d" on s={srv('d', { status: 'STARTING' })} wakeAt={Date.now() - 24_000} />],
  ['Упал', <LiveTile key="e" on s={srv('e', { status: 'CRASHED' })} />],
  ['Кончается', <LiveTile key="f" on s={srv('f', { expiresAt: day(2) })} />],
  ['Срок вышел', <LiveTile key="g" on s={srv('g', { status: 'SUSPENDED', expiresAt: day(-1) })} />],
  ['Нет сервера', <HubTile key="h" kind="server" />],
]

const SV = { rank: 1, name: 'ReallyWorld', slug: 'reallyworld', desc: '', ip: 'mc.reallyworld.ru', online: 1840, isOnline: true, versions: ['1.21'], cat: '', motd: '', lic: '' }
const LISTS: [string, ReactNode][] = [
  ['Друг играет', <ServersTileView key="a" on list={[SV]} lead={{ kind: 'friend', nick: 'Kirpich', avatar: null, addr: 'mc.funnygame.su', server: 'FunnyGame' }} />],
  ['Был на днях', <ServersTileView key="b" on list={[SV]} lead={{ kind: 'last', addr: 'mc.reallyworld.ru', server: 'ReallyWorld' }} />],
  ['Вайп сегодня', <ServersTileView key="c" on list={[SV]} lead={{ kind: 'wipe', sv: SV, at: Date.now() - 3_600_000 }} />],
  ['Вайп скоро', <ServersTileView key="e" on list={[SV]} lead={{ kind: 'wipe', sv: { ...SV, name: 'MineBlaze' }, at: new Date().setHours(23, 30, 0, 0) }} />],
  ['Обычная', <ServersTileView key="d" on list={[SV, { ...SV, rank: 2, name: 'FunnyGame', slug: 'funnygame', online: 1310 }, { ...SV, rank: 3, name: 'MineBlaze', slug: 'mineblaze', online: 960 }]} lead={null} />],
  ['Как сейчас, вживую', <ServersTile key="f" on />],
]

function Row({ title, items }: { title: string; items: [string, ReactNode][] }) {
  return (
    <>
      <h2 style={{ font: '900 22px/1 var(--m-font)', margin: '0 0 26px' }}>{title}</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, 196px)', gap: '34px 40px', marginBottom: 48 }}>
        {items.map(([name, el]) => (
          <div key={name} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {el}
            <span style={{ font: '700 13px/1 var(--m-font)', opacity: 0.6 }}>{name}</span>
          </div>
        ))}
      </div>
    </>
  )
}

function Preview() {
  return (
    <div style={{ minHeight: '100vh', background: '#1a1f52', color: 'var(--m-fg)', padding: '40px 36px' }}>
      <SvgSprite />
      <Row title="Мой сервер" items={MINE} />
      <Row title="Серверы" items={LISTS} />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Preview />)
