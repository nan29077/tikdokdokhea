import { useState, type CSSProperties } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  ChevronLeft,
  MapPin,
  Building2,
  Images,
  Layers3,
} from 'lucide-react'
import { floors, themes, type Config } from './catalog'
import { walls } from './panoramas'
import { interiors, roomAlt, roomFile } from './spaces'
import { pages, pageHref, studioStyle } from './studio'

// The last two fields give each building its own interior finish and contrasting trim.
const finishes = [
  ['garden', '#fff6f8', '#d45881'],
  ['shore', '#f2fdff', '#00999a'],
  ['timber', '#fff5e5', '#c06b23'],
  ['frost', '#f4f8ff', '#729bcb'],
  ['gallery', '#f2f2f2', '#394551'],
  ['garden', '#ffeff3', '#f25c6e'],
  ['palace', '#f9f3e7', '#90543e'],
  ['garden', '#f1f8ef', '#68a364'],
  ['night', '#12122d', '#f3c581'],
  ['gallery', '#eef4ff', '#0a64bb'],
  ['timber', '#fcf5ed', '#c05332'],
  ['sunset', '#fff1eb', '#ce6077'],
  ['play', '#fff4fc', '#a26ee7'],
  ['paper', '#fffbef', '#df7633'],
  ['play', '#f4f0ff', '#8562df'],
  ['garden', '#fff1f6', '#cd4676'],
  ['palace', '#f1f6ed', '#b64732'],
  ['shore', '#ecfcff', '#f07458'],
  ['night', '#131023', '#60f9fa'],
  ['timber', '#fff3e6', '#ba4f1f'],
  ['frost', '#eff6ff', '#bf474c'],
  ['palace', '#fff8ed', '#c68476'],
  ['night', '#101936', '#ffd58a'],
  ['shore', '#eefbfe', '#00a9b9'],
  ['night', '#101c36', '#ffc979'],
  ['night', '#170f32', '#9af6f8'],
  ['timber', '#faf1e8', '#c14c2b'],
  ['shore', '#f4f8ed', '#68a53b'],
  ['frost', '#f7f4f0', '#9b593d'],
  ['sunset', '#fff0e9', '#d45c4f'],
] as const
export function buildingFinish(c: Config) {
  const [name, base, trim] = finishes[c.theme - 1]
  return { 'data-finish': name, style: { '--base': base, '--trim': trim } as CSSProperties }
}

const chapters = [
  'Creators',
  'Brands',
  'Agency',
  'Showroom',
  'Shop',
  'Academy',
  'Live & Short',
  'About',
]
const breaks = [
  '방송이 되는 곳',
  '브랜드 이야기',
  '라이브',
  '파트너들',
  '한눈에',
  '세 수업',
  '만나는 시간',
  'TikTok똑해',
]
export function PageTitle({ index }: { index: number }) {
  const title = floors[index][3],
    tail = breaks[index]
  return (
    <h1>
      {title.endsWith(tail) ? (
        <>
          {title.slice(0, -tail.length)}
          <em>{tail}</em>
        </>
      ) : (
        title
      )}
    </h1>
  )
}

export function StudioTrail({ index, config }: { index: number; config: Config }) {
  const design = studioStyle(config)
  return (
    <div className="studioTrail">
      <a className="studioBack" href={pageHref(-1)}>
        <ChevronLeft size={16} />
        메인으로
      </a>
      <span>
        {design.name}
        <i /> {chapters[index]}
      </span>
    </div>
  )
}

export function StudioArt({ index, config }: { index: number; config: Config }) {
  const style = studioStyle(config)
  const photo = config.images[pages[index][2]]
  const extra = style.photo !== photo ? style.photo : config.images[[8, 6, 4, 2, 5, 3, 4, 0][index]]
  const number = String(pages[index][2]).padStart(2, '0')
  return (
    <>
      <figure className="studioPhoto">
        <img src={photo} alt={pages[index][1]} fetchPriority="high" />
      </figure>
      <div aria-hidden className="chapterMark">
        {[4, 6, 8, 10].includes(style.id) && <img src={extra} alt="" />}
        <b>{number}</b>
        <span>{chapters[index]}</span>
      </div>
    </>
  )
}

// The same exterior artwork anchors both the room and its floor selector.
function exterior(config: Config) {
  return config.building || '/img/t' + config.theme + '.webp'
}
export function Streetscape({ config }: { config: Config }) {
  return (
    <div className="streetscape" aria-hidden>
      <img src={exterior(config)} alt="" />
      <img src={exterior(config)} alt="" />
    </div>
  )
}
export function RoomWindow({ index, config }: { index: number; config: Config }) {
  const [outside, show] = useState(false)
  const t = config.theme
  return (
    <figure className={'roomArt' + (outside ? ' outside' : '')}>
      <img src={roomFile(t, index)} alt={roomAlt(t, index)} fetchPriority="high" />
      {outside && (
        <img
          className="exteriorPhoto"
          src={exterior(config)}
          alt={themes[t - 1][0] + ' 건물 전경'}
        />
      )}
      <figcaption>
        <button type="button" aria-pressed={outside} onClick={() => show(!outside)}>
          {outside ? <Images size={16} /> : <Building2 size={16} />}
          {outside ? '실내 보기' : '건물 전경 보기'}
        </button>
      </figcaption>
    </figure>
  )
}
export function RoomLabel({ index, config }: { index: number; config: Config }) {
  return (
    <div className="roomAddress">
      <MapPin size={15} />
      {themes[config.theme - 1][4]} <i /> {interiors[index]}
    </div>
  )
}

export function FloorDetail({ index, config }: { index: number; config: Config }) {
  const [left, right] = walls(config.theme)
  const levels = config.positions[config.theme - 1]
  const top = levels[index],
    height = levels[index + 1] - top
  return (
    <div
      className="floorDetail"
      aria-hidden="true"
      style={{ aspectRatio: ((config.theme > 15 ? 2.8 : 1.777) * (right - left)) / height }}
    >
      <img
        alt=""
        loading="lazy"
        src={exterior(config)}
        style={{
          width: 10000 / (right - left) + '%',
          transform: 'translate(-' + left + '%,-' + top + '%)',
        }}
        onLoad={({ currentTarget: img }) => {
          if (img.parentElement && img.naturalHeight)
            img.parentElement.style.aspectRatio = String(
              ((img.naturalWidth / img.naturalHeight) * (right - left)) / height,
            )
        }}
      />
    </div>
  )
}
export function FloorDirectory({ index, config }: { index: number; config: Config }) {
  const [hovered, set] = useState<number | null>(null)
  const floor = hovered ?? index
  const levels = config.positions[config.theme - 1]
  return (
    <section className="floorDirectory" aria-label="층별 안내">
      <div className="cutaway">
        <img
          src={exterior(config)}
          loading="lazy"
          alt={themes[config.theme - 1][0] + ' 층별 전경'}
        />
        <div
          style={{ top: levels[floor] + '%', height: levels[floor + 1] - levels[floor] + '%' }}
        />
      </div>
      <div className="liftPanel">
        <small>
          <Layers3 size={16} />
          {themes[config.theme - 1][0]}
        </small>
        <h2>층별 안내</h2>
        <nav aria-label="다른 층으로 이동">
          {pages.map((page, j) => {
            const content = (
              <>
                <b>{floors[j][0]}</b>
                {page[1]}
                {index !== j && <ArrowUpRight size={15} />}
              </>
            )
            return index === j ? (
              <span key={j} aria-current="page">
                {content}
              </span>
            ) : (
              <a
                key={j}
                href={pageHref(j, '', false)}
                onMouseEnter={() => set(j)}
                onMouseLeave={() => set(null)}
                onFocus={() => set(j)}
                onBlur={() => set(null)}
              >
                {content}
              </a>
            )
          })}
        </nav>
        <a className="returnToStreet" href={pageHref(-1, '', false)}>
          건물 메인으로 <ArrowRight size={16} />
        </a>
      </div>
    </section>
  )
}

const related = [
  [
    [5, '첫 방송 연습하기'],
    [6, '다른 셀러의 방송 보기'],
  ],
  [
    [4, '판매 중인 상품 보기'],
    [0, '함께할 크리에이터 찾기'],
  ],
  [
    [3, '협업할 브랜드 찾기'],
    [5, '소속 크리에이터 교육 보기'],
  ],
  [
    [4, '브랜드별 상품 탐색하기'],
    [6, '영상으로 상품 만나기'],
  ],
  [
    [1, '입점 브랜드 보기'],
    [6, '상품 시연 영상 보기'],
  ],
  [
    [0, '크리에이터로 시작하기'],
    [6, '실제 방송 살펴보기'],
  ],
  [
    [0, '방송한 크리에이터 찾기'],
    [4, '영상 속 상품 둘러보기'],
  ],
  [
    [1, '브랜드 입점 알아보기'],
    [2, '에이전시 제휴 알아보기'],
  ],
] as const
export function StudioLinks({ index, config }: { index: number; config: Config }) {
  return (
    <nav className="studioLinks" aria-label="관련 메뉴">
      {related[index].map(([j, label]) => (
        <a key={j} href={pageHref(j, '', true)}>
          <img src={config.images[pages[j][2]]} loading="lazy" alt="" />
          <div>
            <small>{chapters[j]}</small>
            <h3>
              {label} <ArrowUpRight size={20} />
            </h3>
          </div>
        </a>
      ))}
    </nav>
  )
}
