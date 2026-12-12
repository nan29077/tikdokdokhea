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
  AudioLines,
  Building2,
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
import { Glyph, Logo } from './shared'
import { Inside, roomAlt, roomFile, interiors } from './spaces'
import { Live } from './Player'
export { Live }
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
            mobile = /^\/img\/(hero|s[2-9])\.webp$/.test(src)
              ? src.replace('.webp', '-m.webp')
              : src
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
      <Actions open={open} />
    </>
  )
}
function Actions({ open, tower = false }: { open: Props['open']; tower?: boolean }) {
  return (
    <div className="actions">
      {tower && <Logo href="/v2" />}
      <button
        className="liveButton"
        aria-label="LIVE"
        title="LIVE · 숏폼"
        aria-haspopup="dialog"
        onClick={() => open('LIVE')}
      >
        <Radio size={21} />
        <span>LIVE</span>
      </button>
      <button
        className="chat"
        aria-label="문의하기"
        title="문의하기"
        aria-haspopup="dialog"
        onClick={() => open('문의하기')}
      >
        <MessageCircle size={22} fill="currentColor" />
      </button>
    </div>
  )
}
const widths = [48, 50, 42, 47, 44, 43, 44, 39, 39, 39, 40, 39, 41, 43, 41]
// Keep the roof, entrance and all vertical hit areas in place. Only the side scenery expands.
function Facade({ src, width, name }: { src: string; width: number; name: string }) {
  const mid = width + 2,
    side = (100 - mid) / 2
  return (
    <div className="facade">
      {['left', 'center', 'right'].map((area, i) => (
        <div key={area}>
          <img
            className={i === 1 ? 'land' : 'street'}
            src={src}
            alt={i === 1 ? name : ''}
            style={{
              width: 10000 / (i === 1 ? mid : side) + '%',
              objectFit: 'fill',
              left: ['0', '50%', '100%'][i],
              transform: 'translateX(' + -50 * i + '%)',
            }}
          />
        </div>
      ))}
    </div>
  )
}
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
      style={
        {
          '--width': widths[t - 1] + '%',
          '--facadeRatio': (widths[t - 1] + 2) / widths[t - 1],
        } as CSSProperties
      }
    >
      <div className="scene">
        {narrow ? (
          <img className="land" src={'/img/t' + t + '-small.webp'} alt="" />
        ) : (
          <Facade
            width={widths[t - 1]}
            src={c.building || '/img/t' + t + '.webp'}
            name={themes[t - 1][0]}
          />
        )}
        {narrow && (
          <img
            className="portrait"
            src={c.mobile || '/img/t' + t + '-m.webp'}
            alt={themes[t - 1][0]}
          />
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
      <Actions tower open={open} />
    </main>
  )
}
const icons = [Mic, Store, Handshake, Sparkles, ShoppingBag, GraduationCap, Camera, Building2]
export function Floor({ index: i, d, open }: Props & { index: number }) {
  const [no, title, , head, desc, ...parts] = floors[i]
  const t = d.config.theme,
    name = themes[t - 1][0],
    Icon = icons[i]
  const photo = roomFile(t, i)
  const cta = [
    '',
    '',
    '',
    '파트너 만나기',
    '상품 둘러보기',
    '수업 미리보기',
    '방송 일정 보기',
    '파트너 모집',
  ][i]
  useEffect(() => {
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView()
    document.title = title + ' · ' + name + ' | TikTok똑해'
  }, [title, name])
  return (
    <main className={'floorPage space space' + i + ' theme' + t}>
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
        <section className="spaceHero">
          <div className="spaceIntro">
            <small>
              <Icon size={18} /> {no} <i /> {title}
            </small>
            <h1>{head}</h1>
            <p>{desc}</p>
            <div className="spaceLinks">
              {i < 3 ? (
                <Recruit only={parts[3]} open={open} />
              ) : i === 7 ? (
                <button className="btn" onClick={() => open('파트너 모집')}>
                  {cta}
                  <ArrowUpRight size={18} />
                </button>
              ) : (
                <a href="#visit" className="btn">
                  {cta}
                  <ArrowDown size={17} />
                </a>
              )}
              {i === 0 && (
                <a href="/floor/3?view=creators#visit">
                  크리에이터 보기 <ArrowUpRight size={16} />
                </a>
              )}
              {i === 6 && (
                <button onClick={() => open('LIVE')}>
                  LIVE · 숏폼 <Radio size={16} />
                </button>
              )}
            </div>
          </div>
          <figure className="roomArt">
            <img src={photo} alt={roomAlt(t, i)} fetchPriority="high" />
            <figcaption>
              <Glyph /> {name} · {interiors[i]}
            </figcaption>
          </figure>
        </section>
        <div id="visit">
          {i === 7 && <Stats d={d} />}
          <Inside index={i} d={d} open={open} />
        </div>
        <Guide index={i} open={open} />
        <div className="neighbors">
          {[(i + 7) % 8, (i + 1) % 8].map((other, j) => (
            <a key={other} href={'/floor/' + other}>
              <img src={roomFile(t, other)} loading="lazy" alt="" />
              <div>
                <small>
                  {j ? '다음 공간' : '이전 공간'} · {floors[other][0]}
                </small>
                <h3>{interiors[other]}</h3>
              </div>
              <ArrowUpRight size={23} />
            </a>
          ))}
        </div>
      </div>
      <Footer open={open} />
      <Actions open={open} />
    </main>
  )
}
