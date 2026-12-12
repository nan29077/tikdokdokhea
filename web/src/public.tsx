import { useEffect, useState, useRef, type CSSProperties } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Mouse,
  Heart,
  MessageCircle,
  Radio,
  ArrowDown,
  CalendarDays,
  AudioLines,
  Building2,
  Clapperboard,
  GraduationCap,
  ShoppingBag,
  Mic,
  Store,
  Handshake,
  Camera,
  Sparkles,
} from 'lucide-react'
import { apply, floors, themes, titles, docs, type Row, type PublicData } from './catalog'
import { Guide } from './guide'
import { money, Glyph } from './shared'
type Props = { d: PublicData; open: (p: string) => void }
export function Recruit({ open, only }: { open: Props['open']; only?: string }) {
  return (
    <div className="recruit">
      {Object.entries(apply)
        .filter(([k]) => !only || k === only)
        .map(([k, v]) => (
          <button key={k} className={'btn ' + k} onClick={() => open(k)}>
            {v}
            <ArrowUpRight size={18} />
          </button>
        ))}
    </div>
  )
}
function Footer({ open }: { open: Props['open'] }) {
  return (
    <footer>
      {docs.map((n) => (
        <button key={n} aria-label={n} onClick={() => open(n)}>
          {n}
        </button>
      ))}
    </footer>
  )
}
function Stats({ d }: { d: PublicData }) {
  return (
    <div className="stats">
      {d.config.stats.map((n, i) => (
        <div key={i}>
          {['제휴 브랜드', '상품', '협업 크리에이터'][i]}
          <strong>
            {' '}
            약 <b>{n}</b>
            {['개', '종', '명'][i]}
          </strong>
        </div>
      ))}
    </div>
  )
}
const headline = [
  <>
    브랜드와 크리에이터가
    <br />
    함께 여는 <em>쇼핑 라이브</em>
  </>,
  <>
    숫자로 만나는
    <br />
    <em>셀러브릭스</em>
  </>,
  <>
    우리 브랜드를
    <br />
    <em>라이브 무대에</em>
  </>,
  <>
    팀과 함께 키우는
    <br />
    <em>라이브 채널</em>
  </>,
  <>
    내 취향으로 여는
    <br />
    <em>첫 라이브</em>
  </>,
  <>
    취향이 만나는
    <br />
    <em>브랜드 쇼룸</em>
  </>,
  <>
    오늘 라이브 속<br />
    <em>그 상품</em>
  </>,
  <>
    카메라와 친해지는
    <br />
    <em>세 가지 수업</em>
  </>,
  <>
    카메라가 켜지면
    <br />
    <em>쇼핑이 시작돼요</em>
  </>,
]
const tags = [
  'TikTok LIVE Commerce',
  'Our partners',
  'For brands',
  'For agencies',
  'For creators',
  'Brand showroom',
  'Product picks',
  'Creator academy',
  'Live studio',
]
const details = [
  '',
  '',
  '상품 매칭부터 실물 시연, 상품 링크 숏폼, 캠페인 성과 공유까지. 위탁 판매의 출고·CS·반품은 셀러브릭스가 맡습니다.',
  '상품과 샘플 공급, 대본 코칭과 리허설부터 첫 방송 편성, 판매 수수료 정산까지 함께합니다.',
  '상품과 샘플을 받고 아카데미에서 대본과 리허설을 준비하세요. 내 계정에서 라이브와 숏폼을 진행하고 판매 수수료를 받습니다.',
  '브랜드의 첫인상부터 실제 사용 장면까지, 라이브에서 시청자가 궁금해할 이야기를 골라 소개합니다.',
  '화면으로는 알기 힘든 색과 질감, 사용법까지 시연으로 확인하세요.',
  '01  상품 시연　 02  대본 코칭　 03  리허설',
  '다음 방송 시간을 확인하고 크리에이터의 공식 틱톡 채널에서 함께해 보세요.',
]
export function Slides({ d, open }: Props) {
  const [active, set] = useState(0),
    root = useRef<HTMLElement>(null)
  const go = (i: number) => document.getElementById('slide' + i)?.scrollIntoView({ block: 'start' })
  useEffect(() => {
    const el = root.current!
    const onscroll = () => {
      const nodes = [...el.querySelectorAll('section')]
      set(
        Math.max(
          0,
          nodes.findLastIndex((node) => node.getBoundingClientRect().top < el.clientHeight * 0.46),
        ),
      )
    }
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      const delta: Row = { ArrowDown: 1, ArrowUp: -1, PageDown: 1, PageUp: -1, Home: -9, End: 9 }
      if (e.key in delta) {
        e.preventDefault()
        go(Math.min(8, Math.max(0, active + delta[e.key])))
      }
    }
    el.addEventListener('scroll', onscroll)
    window.addEventListener('keydown', key)
    return () => {
      el.removeEventListener('scroll', onscroll)
      window.removeEventListener('keydown', key)
    }
  }, [active])
  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }, [])
  return (
    <>
      <main className="slides" ref={root}>
        {headline.map((head, i) => {
          const src = d.config.images[i],
            mobile = /^\/img\/(hero|s[2-9])\.webp$/.test(src) ? src.replace('.webp', '-m.webp') : src
          return (
            <section className={'slide n' + i} id={'slide' + i} key={i}>
              {Math.abs(active - i) <= 1 && (
                <picture>
                  <source media="(max-width:760px)" srcSet={mobile} />
                  <img src={src} alt="" fetchPriority={i === active ? 'high' : 'low'} />
                </picture>
              )}
              <div className="copy">
                <div className="kicker">
                  <AudioLines size={19} strokeWidth={2.7} />
                  {tags[i]}
                </div>
                <h1>{head}</h1>
                <p>{d.config.texts[i]}</p>
                {i === 1 && <Stats d={d} />}
                {details[i] && <p className="detail">{details[i]}</p>}
                {i === 8 && (
                  <button className="schedule" onClick={() => open('LIVE')}>
                    <Radio size={20} /> 방송 일정 · 창고형 스튜디오 {d.config.studio}
                    <ArrowRight size={17} />
                  </button>
                )}
                {(i === 0 || i === 2 || i === 3 || i === 4 || i === 8) && (
                  <Recruit open={open} only={['', '', 'brand', 'agency', 'creator', ''][i]} />
                )}
                {i > 0 && (
                  <a
                    className={'explore ' + ([1, 5, 6, 7].includes(i) ? 'btn brand' : '')}
                    href={'/floor/' + [0, 7, 1, 2, 0, 3, 4, 5, 6][i]}
                  >
                    {floors[[0, 7, 1, 2, 0, 3, 4, 5, 6][i]][1]} <ArrowUpRight size={17} />
                  </a>
                )}
              </div>
              {i === 0 && (
                <div className="hearts" aria-hidden>
                  <Heart />
                  <Heart />
                  <Heart />
                </div>
              )}
              {i === 8 && <Footer open={open} />}
            </section>
          )
        })}
      </main>
      <div className="rail">
        {titles.map((v, i) => (
          <button
            key={v}
            className={active === i ? 'current' : ''}
            aria-current={active === i ? 'step' : undefined}
            aria-label={v}
            onClick={() => go(i)}
          >
            <span>{v}</span>
          </button>
        ))}
      </div>
      <div className="counter">
        <b>0{active + 1}</b>
        <span>
          <i style={{ width: ((active + 1) * 100) / 9 + '%' }} />
        </span>
        09
      </div>
      {active < 8 && (
        <button className="scrollHint" onClick={() => go(active + 1)}>
          <Mouse size={22} />
          SCROLL
          <ArrowDown size={14} />
        </button>
      )}
      <button className="chat" onClick={() => open('문의하기')}>
        <MessageCircle size={19} fill="currentColor" />
        문의하기
      </button>
    </>
  )
}
export function Live({ d }: { d: PublicData }) {
  const [j, select] = useState(0),
    l = d.lives[j]
  if (!l)
    return (
      <div className="emptyLive">
        <Radio />
        다음 방송을 준비 중입니다.
      </div>
    )
  const post = l.post && ['종료', '하이라이트'].includes(l.status)
  const url = post ? 'https://www.tiktok.com/player/v1/' + l.post : l.link || d.config.link
  return (
    <article className="player">
      {post ? (
        <iframe loading="lazy" title={l.title} src={url + '?autoplay=0&muted=1'} allowFullScreen />
      ) : (
        <>
          <img src={l.image || '/img/hero-m.webp'} alt="" />
          <div className="playerInfo">
            <small>@{l.creator}</small>
            <h3>{l.title}</h3>
            <span>
              <CalendarDays size={15} />
              {l.at.replace('T', ' ').slice(0, 16)}
            </span>
            {url ? (
              <a target="_blank" rel="noreferrer" href={url}>
                {l.status === '종료' ? 'TikTok 채널 보기' : '틱톡에서 라이브 보기'}
                <ArrowUpRight size={16} />
              </a>
            ) : (
              <p>{l.status === '종료' ? '다음 방송을 확인해 주세요' : '공식 링크 등록 대기'}</p>
            )}
          </div>
        </>
      )}
      <div className="liveTag">
        <b>
          <AudioLines size={15} />
          LIVE
        </b>
        {l.status}
        {l.test ? ' · 시연' : ''}
      </div>
      {d.lives.length > 1 && (
        <div className="playerNav">
          <button
            aria-label="이전 방송"
            onClick={() => select((j + d.lives.length - 1) % d.lives.length)}
          >
            <ChevronLeft size={17} />
          </button>
          {j + 1} / {d.lives.length}
          <button aria-label="다음 방송" onClick={() => select((j + 1) % d.lives.length)}>
            <ChevronRight size={17} />
          </button>
        </div>
      )}
    </article>
  )
}
function Actions({ open }: { open: Props['open'] }) {
  return (
    <div className="actions">
      <button className="liveButton" onClick={() => open('LIVE')}>
        <Radio size={17} /> LIVE
      </button>
      <button className="chat" onClick={() => open('문의하기')}>
        <MessageCircle size={18} />
        문의하기
      </button>
    </div>
  )
}
const widths = [48, 50, 42, 47, 44, 43, 44, 39, 39, 39, 40, 39, 41, 43, 41]
export function Tower({ d, open }: Props) {
  const [focus, hover] = useState(-1)
  const [narrow, resize] = useState(() => matchMedia('(max-width:760px)').matches)
  useEffect(() => {
    const media = matchMedia('(max-width:760px)')
    const change = () => resize(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  const c = d.config,
    t = c.theme,
    pos = c.positions[t - 1]
  return (
    <main
      className={'tower ' + (t > 12 ? 'animated' : '')}
      style={{ '--width': widths[t - 1] + '%' } as CSSProperties}
    >
      <div className="scene">
        <img
          className="land"
          src={narrow ? '/img/t' + t + '-small.webp' : c.building || '/img/t' + t + '.webp'}
          alt={narrow ? '' : themes[t - 1][0]}
        />
        {narrow && (
          <img className="portrait" src={c.mobile || '/img/t' + t + '-m.webp'} alt={themes[t - 1][0]} />
        )}
        <div className="glints" aria-hidden>
          {Array.from({ length: 15 }, (_, i) => (
            <i
              key={i}
              style={{
                top: ((i * 23) % 92) + '%',
                left: ((i * 37) % 97) + '%',
                animationDelay: i * 0.38 + 's',
              }}
            >
              ✦
            </i>
          ))}
        </div>
        {floors.map(([no, name, short], i) => {
          const props = {
            onMouseEnter: () => hover(i),
            onMouseLeave: () => hover(-1),
            onFocus: () => hover(i),
            onBlur: () => hover(-1),
            href: '/floor/' + i,
          }
          return (
            <div
              key={no}
              className={'level ' + (focus === i ? 'lit' : '')}
              style={{ top: pos[i] + '%', height: pos[i + 1] - pos[i] + '%' }}
            >
              <a className="room" tabIndex={-1} aria-label={no + ' ' + name} {...props} />
              <a className="floorCard" {...props}>
                <b>{no}</b>
                <strong>{name}</strong>
                <span>{short}</span>
                <ChevronRight size={17} />
              </a>
            </div>
          )
        })}
        {!narrow && (
          <div className="mini">
            <Live d={d} />
          </div>
        )}
      </div>
      <Footer open={open} />
      <Actions open={open} />
    </main>
  )
}
const icons = [Mic, Store, Handshake, Sparkles, ShoppingBag, GraduationCap, Camera, Building2]
export function Floor({ index: i, d, open }: Props & { index: number }) {
  const [no, title, , head, desc, ...parts] = floors[i]
  const t = d.config.theme,
    [name, , , bg, street] = themes[t - 1],
    Icon = icons[i]
  const pos = d.config.positions[t - 1]
  const photo = d.config.building || '/img/t' + t + '.webp'
  return (
    <main className="floorPage">
      <div className="floorInner">
        <div className="between breadcrumb">
          <a href="/v2">
            <ChevronLeft size={17} />
            {name} 돌아가기
          </a>
          <div>
            {floors.map(([num, n], j) => (
              <a href={'/floor/' + j} key={j} title={n} className={i === j ? 'here' : ''}>
                {num}
              </a>
            ))}
          </div>
        </div>
        <div className="floorHero">
          <div>
            <small>
              <Icon size={18} /> {no} &nbsp; {title}
            </small>
            <h1>{head}</h1>
            <p>{desc}</p>
            <Recruit only={parts[3]} open={open} />
          </div>
          <figure>
            <img src={photo} alt={name} />
            <span
              aria-hidden
              className="floorHighlight"
              style={{ top: pos[i] + '%', height: pos[i + 1] - pos[i] + '%' }}
            />
            <figcaption>
              <Glyph />
              {street} · {no}
            </figcaption>
          </figure>
        </div>
        {i === 7 && <Stats d={d} />}
        {i === 6 && (
          <div className="listings">
            {d.lives.length ? (
              d.lives.map((l) => (
                <article key={l.id}>
                  <img src={l.image || '/img/hero-m.webp'} alt="" />
                  <div>
                    <small>
                      {l.status} {l.test ? ' · 시연' : ''}
                    </small>
                    <h3>{l.title}</h3>
                    <p>
                      {l.at.replace('T', ' ')} · {l.creator}
                    </p>
                    {l.post ? (
                      <a href={'https://www.tiktok.com/player/v1/' + l.post}>하이라이트 보기 ↗</a>
                    ) : (
                      l.link && <a href={l.link}>라이브 보기 ↗</a>
                    )}
                  </div>
                </article>
              ))
            ) : (
              <p>방송을 준비 중입니다.</p>
            )}
          </div>
        )}
        {[3, 4].includes(i) && (
          <div className="listings">
            {(i === 3 ? d.brands : d.products).map((x) => (
              <article key={x.id}>
                <img src={x.image || photo} alt="" />
                <div>
                  <h3>{x.name}</h3>
                  <p>{x.bio || x.info}</p>
                  {x.price && <b>{money(x.price)}</b>} {x.link && <a href={x.link}>TikTok Shop ↗</a>}
                </div>
              </article>
            ))}
            {!(i === 3 ? d.brands : d.products).length && <p>공개 준비 중입니다.</p>}
          </div>
        )}
        <div
          className="roomStrip"
          style={{
            backgroundImage: 'url("' + photo + '")',
            backgroundPosition: 'center ' + (pos[i] + pos[i + 1]) / 2 + '%',
          }}
        />
        <div className="guides">
          {parts.slice(0, 3).map((p, j) => (
            <article key={p}>
              <small>
                0{j + 1} <Sparkles size={16} />
              </small>
              <h3>
                {p.split('|')[0]} {i === 6 && j === 2 && d.config.studio}
              </h3>
              <p>{p.split('|')[1]}</p>
            </article>
          ))}
        </div>
        <Guide index={i} open={open} />
        <a className="nextFloor" href={'/floor/' + ((i + 1) % 8)}>
          <Glyph /> 다음 공간 &nbsp; {floors[(i + 1) % 8][0]} · {floors[(i + 1) % 8][1]}{' '}
          <ArrowRight size={20} />
        </a>
      </div>
      <Footer open={open} />
      <Actions open={open} />
    </main>
  )
}
