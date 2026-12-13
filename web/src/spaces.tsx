import { panorama } from './panoramas'
import { useState } from 'react'
import {
  ArrowUpRight,
  BadgeCheck,
  CirclePlay,
  ClipboardCheck,
  Clapperboard,
  Heart,
  LampDesk,
  Lightbulb,
  Mic,
  MonitorPlay,
  PackageOpen,
  Radio,
  ShoppingBag,
  Sparkles,
  Store,
  Users,
  Video,
  type LucideIcon,
} from 'lucide-react'
import { floors, themes, type PublicData } from './catalog'
import { money, avatar } from './shared'
import { rankBadge } from './ranking'
import { pageHref } from './studio'
import { channels, type OpenPanel } from './Player'

export const interiors = [
  '크리에이터 테라스',
  '브랜드 상담실',
  '파트너 기획실',
  '컬렉션 갤러리',
  '뷰티 부티크',
  '라이브 클래스',
  '온에어 스튜디오',
  '셀러브릭스 라운지',
]
// The open terrace and window seats show the weather outside the themed building.
function roomTheme(t: number, i: number) {
  if (t === 29 && [0, 1, 3, 5].includes(i)) return 4
  if (t === 23 && i === 0) return 9
  return panorama(t)?.room ?? t
}
export const roomFile = (t: number, i: number) => '/rooms/' + roomTheme(t, i) + '-' + i + '.webp'
const motifs = [
  '벚꽃이 흩날리는',
  '푸른 바다가 펼쳐지는',
  '가을빛이 물드는',
  '눈 내리는 저녁의',
  '빛과 유리가 어우러지는',
  '딸기 향 가득한',
  '한지 등불이 켜진',
  '초록 잎으로 둘러싸인',
  '별빛이 내려앉은',
  '푸른 도자기가 놓인',
  '붉은 벽돌로 지은',
  '서울의 노을이 번지는',
  '찰흙으로 빚은',
  '색종이로 접은',
  '장난감 별이 반짝이는',
]
export function roomAlt(t: number, i: number) {
  return themes[t - 1][0] + ' · ' + motifs[roomTheme(t, i) - 1] + ' ' + interiors[i]
}

const exercises = [
  [
    '첫 방송에서 무엇을 보여 줄까요?',
    '관심 분야를 고르면 첫 방송의 시작 장면을 제안해 드려요.',
    [
      '뷰티',
      '손등 위에 나란히 놓인 두 가지 컬러',
      '같은 조명에서 두 색을 한 번씩 발라 보세요. “어느 쪽이 오늘 입은 옷과 더 어울릴까요?”라고 시청자에게 물어보세요.',
    ],
    [
      '패션',
      '같은 셔츠로 만드는 두 가지 룩',
      '단추를 채운 모습과 가볍게 걸친 모습을 차례로 보여 주세요. 움직일 때 소매와 어깨가 어떻게 달라지는지 짚어 주세요.',
    ],
    [
      '리빙',
      '내 책상 한 칸 정리하기',
      '정리 전 책상을 먼저 보여 준 뒤 수납함 안에 자주 쓰는 물건을 넣어 보세요. 손에 든 물건과 비교하면 크기가 잘 전달돼요.',
    ],
  ],
  [
    '판매 방식은 어떻게 정하나요?',
    '상점 운영 방식에 따라 준비할 자료와 역할이 달라집니다.',
    [
      '위탁 판매',
      '셀러브릭스 상점에서 판매',
      '상품 링크와 공급 수량, 공급 조건을 알려 주세요. 판매가 설정부터 주문·출고와 고객 응대, 반품까지 셀러브릭스가 담당합니다.',
    ],
    [
      '자체 상점',
      '브랜드가 운영하는 상점에서 판매',
      '상점 정보와 운영을 맡길 업무를 알려 주세요. 위임한 범위 안에서 상품 등록과 크리에이터 매칭, 방송 제작을 지원합니다.',
    ],
  ],
  [
    '우리 팀의 첫 캠페인',
    '파트너 미팅에서 방송까지, 단계별로 팀이 할 일을 확인하세요.',
    [
      '채널 분석',
      '대표 채널과 주력 분야를 정리해요',
      '소속 인원과 활동 분야, 시청자 반응이 좋았던 영상 링크를 준비하세요. 상품을 고를 때 팀의 강점을 반영합니다.',
    ],
    [
      '상품 배정',
      '크리에이터마다 다른 시연 포인트',
      '같은 상품도 한 명은 첫인상을, 다른 한 명은 사용법을 보여 주면 서로 다른 시청자에게 다가갈 수 있어요.',
    ],
    [
      '공동 편성',
      '팀의 방송 일정을 한곳에서',
      '소속 크리에이터가 제안을 수락하면 방송을 등록하세요. 관리자가 공개한 뒤 실제 방송을 시작할 때 LIVE 링크를 연결할 수 있어요.',
    ],
  ],
]
const tools = [Sparkles, Store, Users]
function Workshop({ index: i }: { index: number }) {
  const [selected, pick] = useState(0)
  const [heading, intro, ...topics] = exercises[i]
  const [label, title, desc] = topics[selected] as string[]
  const Icon = tools[i]
  return (
    <section className="workshop">
      <div>
        <h2>{heading}</h2>
        <p>{intro}</p>
        <div className="roomOptions">
          {topics.map((row, j) => (
            <button key={j} aria-pressed={selected === j} onClick={() => pick(j)}>
              {row[0]}
            </button>
          ))}
        </div>
      </div>
      <article key={selected}>
        <small>
          <Icon size={18} /> {label}
        </small>
        <h3>{title}</h3>
        <p>{desc}</p>
      </article>
    </section>
  )
}
function Directory({ d, only }: { d: PublicData; only?: 'creators' | 'brands' }) {
  const [creator, choose] = useState(() =>
    only ? only === 'creators' : new URLSearchParams(location.search).get('view') === 'creators',
  )
  const [query, search] = useState('')
  const [seller, filterSeller] = useState(false)
  const selling = new Set(d.lives.map((l) => l.creatorId))
  const list = (creator ? d.creators.filter((x) => !seller || selling.has(x.id)) : d.brands).filter(
    (x) => [x.name, x.handle, x.bio].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <section className="collection directory">
      <div className="between">
        {only ? (
          <h2>
            {creator ? '셀러 · 크리에이터' : '브랜드'} <small>{list.length}</small>
          </h2>
        ) : (
          <div className="roomOptions">
            {['브랜드', '크리에이터'].map((label, i) => (
              <button
                key={label}
                aria-pressed={creator === !!i}
                onClick={() => {
                  choose(!!i)
                  search('')
                  const url = new URL(location.href)
                  url.searchParams.set('view', i ? 'creators' : 'brands')
                  url.hash = 'visit'
                  history.replaceState(null, '', url)
                }}
              >
                {label} · {(i ? d.creators : d.brands).length}
              </button>
            ))}
          </div>
        )}
        <input
          type="search"
          aria-label="쇼룸 검색"
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder={creator ? '이름, 틱톡 계정, 소개 검색' : '브랜드, 소개 검색'}
        />
      </div>
      {only === 'creators' && (
        <div className="roomOptions sellerOptions">
          <button aria-pressed={!seller} onClick={() => filterSeller(false)}>
            전체 크리에이터
          </button>
          <button aria-pressed={seller} onClick={() => filterSeller(true)}>
            라이브 셀러
          </button>
        </div>
      )}
      <div className="peopleGrid">
        {list.map((item) => (
          <article className="profileCard" key={item.id}>
            {creator || item.custom ? (
              <img src={avatar(item)} alt={item.name + ' 프로필'} />
            ) : (
              <div className="brandArt">{item.name.slice(0, 1)}</div>
            )}
            <div>
              <small>
                {creator
                  ? d.lives.some((l) => l.creatorId === item.id && l.status === '방송 중')
                    ? '● LIVE'
                    : selling.has(item.id)
                      ? 'LIVE SELLER'
                      : 'CREATOR'
                  : 'BRAND · ' + d.products.filter((p) => p.brand === item.id).length + '개 상품'}
              </small>
              <h3>{item.name}</h3>
              {creator && rankBadge(d, item.id) && <em className="rankBadge">🏆 {rankBadge(d, item.id)}</em>}
              <p>{item.bio}</p>
              {creator ? (
                item.handle ? (
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={'https://www.tiktok.com/@' + item.handle}
                  >
                    @{item.handle} {item.verified ? <BadgeCheck size={16} /> : null}
                    <ArrowUpRight size={16} />
                  </a>
                ) : (
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={'https://www.tiktok.com/search/user?q=' + encodeURIComponent(item.name)}
                  >
                    TikTok에서 이름 검색 <ArrowUpRight size={16} />
                  </a>
                )
              ) : (
                <a href={pageHref(4, '?brand=' + item.id + '#visit')}>
                  브랜드 상품 <ArrowUpRight size={16} />
                </a>
              )}
            </div>
          </article>
        ))}
      </div>
      {!list.length && <p>{query ? '검색 결과가 없습니다.' : '공개를 준비 중입니다.'}</p>}
    </section>
  )
}
function Collection({ d }: { d: PublicData }) {
  const brand = d.brands.find(
    (x) => String(x.id) === new URLSearchParams(location.search).get('brand'),
  )
  const list = d.products.filter((x) => !brand || x.brand === brand.id)
  return (
    <section className="collection">
      <div className="between">
        <h2>{brand ? brand.name + '의 상품' : '방송에서 만난 상품'}</h2>
        <a href={pageHref(brand ? 4 : 6, '#visit')}>
          {brand ? '전체 상품' : '방송 일정'} <ArrowUpRight size={17} />
        </a>
      </div>
      <div className="exhibits">
        {list.map((item, i) => (
          <article key={item.id} id={'item-' + item.id}>
            <img src={item.image || roomFile(d.config.theme, 4)} alt={item.name} />
            <div>
              <small>
                {d.brands.find((b) => b.id === item.brand)?.name || 'PRODUCT'} &nbsp; / &nbsp;{' '}
                {String(i + 1).padStart(2, '0')}
              </small>
              <h3>{item.name}</h3>
              <p>{item.info}</p>
              <strong>{money(item.price)}</strong>
              {item.link ? (
                <a target="_blank" rel="noreferrer" href={item.link}>
                  TikTok Shop <ArrowUpRight size={16} />
                </a>
              ) : (
                <small>판매 링크 준비 중</small>
              )}
            </div>
          </article>
        ))}
        {!list.length && <p>공개할 상품을 준비하고 있어요.</p>}
      </div>
    </section>
  )
}
function ClassNotes() {
  const lessons = [
    '손에 든 제품이 가려지지 않게 구도를 맞췄어요.',
    '첫 인사와 제품 특징을 내 말로 적었어요.',
    '촬영한 영상을 다시 보며 빛과 소리를 확인했어요.',
  ]
  const [done, mark] = useState<boolean[]>(lessons.map(() => false))
  const count = done.filter(Boolean).length
  return (
    <section className="workshop notebook">
      <div>
        <h2>오늘의 연습 노트</h2>
        <p>카메라 앞에서 끝낸 연습을 하나씩 체크해 보세요.</p>
        <progress value={count} max="3" />
        <strong aria-live="polite">
          {count === 3 ? '첫 리허설 준비 완료' : count + ' / 3 완료'}
        </strong>
      </div>
      <article>
        {lessons.map((lesson, j) => (
          <label key={lesson}>
            <input
              type="checkbox"
              checked={done[j]}
              onChange={() => mark(done.map((x, n) => (n === j ? !x : x)))}
            />
            {lesson}
          </label>
        ))}
      </article>
    </section>
  )
}
function Schedule({ d, open }: { d: PublicData; open: OpenPanel }) {
  const [short, set] = useState(false)
  const [query, search] = useState('')
  const { current, clips, broadcasts } = channels(d)
  const list = (short ? clips : broadcasts).filter((l) =>
    [l.title, l.creator, l.productName, l.handle]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  )
  return (
    <section className="collection channelShelf">
      <div className="between">
        <h2>크리에이터 채널</h2>
        <input
          type="search"
          value={query}
          onChange={(e) => search(e.target.value)}
          aria-label="영상 검색"
          placeholder="크리에이터, 영상, 상품 검색"
        />
      </div>
      <div className="roomOptions">
        <button
          aria-pressed={!short}
          onClick={() => {
            set(false)
            search('')
          }}
        >
          <Radio size={16} /> 라이브 · {current.length}
        </button>
        <button
          aria-pressed={short}
          onClick={() => {
            set(true)
            search('')
          }}
        >
          <Clapperboard size={16} /> 숏폼 · {clips.length}
        </button>
      </div>
      {!short && !current.length && (
        <p className="offAir">
          현재 방송 중인 채널이 없습니다.{' '}
          {broadcasts.some((l) => l.status === '방송 예정') ? '다음 편성을 확인하세요.' : ''}
        </p>
      )}
      <div className="channelGrid">
        {list.map((l) => {
          const fallback =
            l.portrait || d.creators.find((x) => x.name === l.creator)?.custom || '/img/hero-m.webp'
          const src = l.sample
            ? l.sample === 1
              ? '/img/s2-m.webp'
              : '/img/s6-m.webp'
            : l.cover || l.image || fallback
          return (
            <button
              key={l.id}
              className="channelCard"
              onClick={() => open('LIVE', { short, id: l.id })}
            >
              <div>
                <img
                  src={src}
                  loading="lazy"
                  alt=""
                  onError={(e) => {
                    if (e.currentTarget.getAttribute('src') !== fallback)
                      e.currentTarget.src = fallback
                  }}
                />
                <small>
                  {l.test ? '시연 · ' : ''}
                  {short ? (l.commerce ? '숏폼 커머스' : '숏폼') : l.status}
                </small>
                <CirclePlay size={34} />
              </div>
              <strong>{l.title}</strong>
              <span>{l.creator}</span>
              {short ? (
                l.productName && (
                  <span>
                    <ShoppingBag size={14} /> {l.productName}
                  </span>
                )
              ) : (
                <span>{l.at.replace('T', ' ').slice(0, 16)} · 한국 시간</span>
              )}
            </button>
          )
        })}
      </div>
      {!list.length && (query || short) && (
        <p className="offAir">{query ? '검색 결과가 없습니다.' : '공개된 숏폼이 없습니다.'}</p>
      )}
    </section>
  )
}
const features = [
  ['첫 라이브까지', PackageOpen, Video, Heart],
  ['입점 후 지원하는 일', Store, Clapperboard, ClipboardCheck],
  ['소속 크리에이터를 위한 지원', Users, LampDesk, BadgeCheck],
  ['쇼룸에서 만나는 이야기', Lightbulb, ShoppingBag, Heart],
  ['상품을 만나는 순서', ShoppingBag, Store, PackageOpen],
  ['세 단계 실전 수업', Sparkles, LampDesk, Mic],
  ['스튜디오 이용 안내', Radio, CirclePlay, MonitorPlay],
  ['함께 일하는 방식', Store, Users, Clapperboard],
] as const
export function Inside({ index: i, d, open }: { index: number; d: PublicData; open: OpenPanel }) {
  const [heading, ...icons] = features[i]
  const activity =
    i < 3 ? (
      <Workshop index={i} />
    ) : i === 3 ? (
      <Directory d={d} />
    ) : i === 4 ? (
      <Collection d={d} />
    ) : i === 5 ? (
      <ClassNotes />
    ) : i === 6 ? (
      <Schedule d={d} open={open} />
    ) : null
  return (
    <>
      {i === 0 && <Directory d={d} only="creators" />}
      {i === 1 && (
        <>
          <Directory d={d} only="brands" />
          <Collection d={d} />
        </>
      )}
      {i !== 5 && activity}
      <section className="services">
        <h2>{heading}</h2>
        <div className="benefits">
          {floors[i].slice(5, 8).map((text, j) => {
            const Icon = icons[j] as LucideIcon
            const [title, body] = text.split('|')
            return (
              <article key={j}>
                <div>
                  <Icon size={24} strokeWidth={1.7} />
                  <small>0{j + 1}</small>
                </div>
                <h3>
                  {title}
                  {i === 6 && j === 2 && <em>{d.config.studio}</em>}
                </h3>
                <p>{body}</p>
              </article>
            )
          })}
        </div>
      </section>
      {i === 5 && activity}
    </>
  )
}
