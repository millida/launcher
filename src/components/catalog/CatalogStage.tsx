import { HubStage } from '../../stage/HubStage'
import { softCover, useCoverScene } from '../../stage/scenes'
import { useStage } from '../../stage/store'
import { stripEmoji } from '../../lib/serverName'
import { Icon } from '../Icon'
import { ARCANIA_POSTER, ARCANIA_VERSION } from '../arcania/content'
import { isArcania2, useArcania2Live } from '../../lib/arcaniaRelease'
import { useT } from '../../i18n'
import { PriceMark } from './PaidActs'
import { shortAuthor, stageKey } from './SiteRow'
import { capFirst, displayName, fmtNum, loaderLabel, ownDownloads, versionRange, type SiteCard } from './site'

/** Первое предложение: описание донора обрывалось на полуслове. Короткое («Мод.») ничего не говорит — тогда целиком. */
const firstWords = (s: string): string => {
  const one = /^.{30,}?[.!?](?=\s|$)/.exec(s)?.[0]
  return one ?? s
}

/**
 * Сцена каталога: карточка, на которой стоит рамка, — крупно над лентой, её обложка — во всё окно. Нажатие на сцену
 * открывает то же, что нажатие на карточку. Пока лента грузится, место под сцену уже занято.
 */
export function CatalogStage({ cards, art, pack }: { cards: SiteCard[]; pack: boolean; /** Обложки раздела — картинки (сборки, шейдеры, карты). У модов это рекламная плашка: фон — арт версии. */ art: boolean }) {
  const t = useT()
  const cur = useStage((s) => s.cur)
  const card = cards.find((c) => stageKey(c) === cur) ?? cards[0] ?? null
  const arc = isArcania2(card?.slug ?? '', useArcania2Live())
  const picture = useCoverScene(arc ? ARCANIA_POSTER : art && card && card.cover !== card.icon ? card.cover : null, card?.versions[0], true)
  if (!card) return <HubStage on pick={null} />
  const scene = pack && !arc ? softCover(picture, card.cover) : picture
  const id = stageKey(card)
  const logo = card.icon || card.cover
  const dl = Math.max(ownDownloads(card) || 0, card.sourceDownloads || 0, card.mrHit?.dl || 0)
  const loaders = card.loaders.filter((l) => l !== 'minecraft').slice(0, 2)
  const range = versionRange(card.versions)
  return (
    <HubStage
      on
      pick={{
        id,
        item: {
          title: arc ? 'Arcania ' + ARCANIA_VERSION : displayName(card.title),
          object: logo ? <img src={logo} alt="" draggable={false} /> : undefined,
          meta: (
            <>
              <PriceMark card={card} />
              {card.author ? <span>{t('от {author}', { author: shortAuthor(card.author) })}</span> : null}
              {dl ? (
                <span>
                  <Icon id="i-download" /> {fmtNum(dl)}
                </span>
              ) : null}
              {loaders.length ? <span>{loaders.map((l) => capFirst(loaderLabel(l))).join(', ')}</span> : null}
              {range ? <span>{range}</span> : null}
            </>
          ),
          text: card.summary ? firstWords(stripEmoji(card.summary)) : undefined,
          scene: scene && { ...scene, dim: true },
          enter: () => document.querySelector<HTMLElement>(`#s-mods [data-stage="${CSS.escape(id)}"]`)?.click(),
        },
      }}
    />
  )
}
