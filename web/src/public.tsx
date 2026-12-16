import { useEffect, useState, type CSSProperties } from 'react'
import { useSlidePaging } from './useSlidePaging'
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
  Trophy,
} from 'lucide-react'
import { apply, floors, themes, titles, docs, type PublicData } from './catalog'
import { Guide } from './guide'
import {
  buildingFinish,
  StudioTrail,
  StudioArt,
  PageTitle,
  Streetscape,
  RoomWindow,
  RoomLabel,
  FloorDirectory,
  FloorDetail,
  StudioLinks,
} from './subpages'
import { Inside } from './spaces'
import { Live, type OpenPanel } from './Player'
import { panorama, phoneLayouts, streetMargins, walls } from './panoramas'
import { StreetArt } from './StreetArt'
import { pageHref, pages, studioStyle } from './studio'
export { Live }
type Props = { d: PublicData; open: OpenPanel }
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
    <em>TikTok똑해</em>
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
  '상품 매칭부터 실물 시연, 상품 링크 숏폼, 캠페인 성과 공유까지. 위탁 판매의 출고·CS·반품은 TikTok똑해가 맡습니다.',
  '상품과 샘플 공급, 대본 코칭과 리허설부터 첫 방송 편성, 판매 수수료 정산까지 함께합니다.',
  '상품과 샘플을 받고 아카데미에서 대본과 리허설을 준비하세요. 내 계정에서 라이브와 숏폼을 진행하고 판매 수수료를 받습니다.',
  '브랜드의 첫인상부터 실제 사용 장면까지, 라이브에서 시청자가 궁금해할 이야기를 골라 소개합니다.',
  '화면으로는 알기 힘든 색과 질감, 사용법까지 시연으로 확인하세요.',
  '01  상품 시연　 02  대본 코칭　 03  리허설',
  '다음 방송 시간을 확인하고 크리에이터의 공식 틱톡 채널에서 함께해 보세요.',
]
export function Slides({ d, open }: Props) {
  const design = studioStyle(d.config)
  const { active, root, go } = useSlidePaging()
  return (
    <>
      <main className="slides" ref={root}>
        {headline.map((head, i) => {
          const src = i === 0 ? design.photo : d.config.images[i],
            mobile = /^\/img\/(hero|s[2-9])\.webp$/.test(src)
              ? src.replace('.webp', '-m.webp')
              : src
          return (
            <section className={'slide n' + i} id={'slide' + i} key={i}>
              {Math.abs(active - i) <= 1 && (
                <picture
                  style={{ '--backdrop': 'url(' + JSON.stringify(src) + ')' } as CSSProperties}
                >
                  <source media="(max-width:760px)" srcSet={mobile} />
                  <img src={src} alt="" fetchPriority={i === active ? 'high' : 'low'} />
                </picture>
              )}
              <div className="copy">
                <div className="kicker">
                  <AudioLines size={19} strokeWidth={2.7} />
                  {i ? tags[i] : design.tag}
                </div>
                <h1>
                  {i || (design.id === 1 && !d.config.studioEdits?.[0]?.heading)
                    ? head
                    : design.heading.split('|').map((line, j) =>
                        j ? (
                          <em key={j}>
                            <br />
                            {line}
                          </em>
                        ) : (
                          line
                        ),
                      )}
                </h1>
                <p>{i ? d.config.texts[i] : design.desc}</p>
                {i === 0 && design.id !== 1 && (
                  <a className="designLink" href={pageHref(design.destination, '', true)}>
                    {pages[design.destination][1]} 보기 <ArrowUpRight size={18} />
                  </a>
                )}
                {i === 1 && <Stats d={d} />}
                {details[i] && <p className="detail">{details[i]}</p>}
                {i === 8 && (
                  <button className="schedule" onClick={() => open('LIVE')}>
                    <Radio size={20} /> 방송 일정 · 창고형 스튜디오 {d.config.studio}
                    <ArrowRight size={17} />
                  </button>
                )}
                {((i === 0 && design.id === 1) || i === 2 || i === 3 || i === 4 || i === 8) && (
                  <Recruit open={open} only={['', '', 'brand', 'agency', 'creator', ''][i]} />
                )}
                {i > 0 && (
                  <a
                    className={'explore ' + ([1, 5, 6, 7].includes(i) ? 'btn brand' : '')}
                    href={pageHref([0, 7, 1, 2, 0, 3, 4, 5, 6][i], '', true)}
                  >
                    {floors[[0, 7, 1, 2, 0, 3, 4, 5, 6][i]][1]} <ArrowUpRight size={17} />
                  </a>
                )}
              </div>
              {i === 0 && design.id > 1 && (
                <aside className="designAccent" aria-hidden>
                  <span>{design.tag}</span>
                  <b>0{design.id - 1}</b>
                  {[4, 6, 8, 10].includes(design.id) && (
                    <img
                      src={
                        d.config.images[
                          design.id === 10 ? 8 : design.id === 4 ? 4 : design.id === 8 ? 2 : 5
                        ]
                      }
                      alt=""
                    />
                  )}
                </aside>
              )}
              {i === 0 && design.id === 1 && (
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
function Actions({ open }: { open: Props['open'] }) {
  return (
    <div className="actions">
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
        className="rankButton"
        aria-label="크리에이터 순위"
        title="이달의 크리에이터 TOP 10"
        aria-haspopup="dialog"
        onClick={() => open('크리에이터 순위')}
      >
        <Trophy size={20} />
        <span>TOP 10</span>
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
function useScreen(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    const change = () => setMatches(media.matches)
    change()
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [query])
  return matches
}

export function Tower({ d, open }: Props) {
  const [focus, hover] = useState(-1)
  const narrow = useScreen('(max-width:760px), (max-width:1100px) and (aspect-ratio < 11/10)')
  const landscape = useScreen('(min-width:540px) and (min-aspect-ratio:9/10)')
  const c = d.config,
    t = c.theme,
    art = panorama(t),
    [left, right] = walls(t),
    wide = narrow && landscape && !c.mobile,
    [phoneLeft, phoneRight, ...mobileLevels] = wide ? [left, right] : phoneLayouts[t - 16] || [0, 100],
    pos = narrow && !wide && art ? mobileLevels : c.positions[t - 1] || art.levels,
    building = '/img/t' + t + '.webp',
    // These two eight-storey cutaways have an extra or missing row in the
    // scenery. Use their original streets up to the columns on either side.
    column = t === 10 ? { pc: '31.2%', phone: '4.6%' } : t === 14 ? { pc: '28.4%', phone: '3%' } : null,
    street = column ? '/img/t' + t + '-street.webp' : building,
    portrait = c.mobile || '/img/t' + t + '-m.webp',
    margins = streetMargins[t - 1],
    name = themes[t - 1][0],
    // Keep projecting eaves, lamps and planters with the fixed facade.
    trim = art ? 0.016 : 0.026
  const rooms = column && (wide || !c.building) && (
    <img
      className={wide ? 'portrait' : 'land'}
      src={building}
      alt=""
      style={{ clipPath: 'inset(0 ' + column.pc + ')' }}
    />
  )
  return (
    <main
      className={'tower ' + (art ? 'panorama' : t > 12 ? 'animated' : '')}
      style={
        {
          '--wall-fraction': (right - left) / 100,
          '--wall-offset': (50 - (right + left) / 2) / 100,
          '--phone-left': phoneLeft / 100,
          '--phone-right': phoneRight / 100,
        } as CSSProperties
      }
    >
      <div className={wide ? 'scene wideStreet' : 'scene'} key={t}>
        {!narrow ? (
          <div className="facade">
            <div className="sky">
              <img src={c.building || street} alt="" />
            </div>
            <StreetArt
              src={c.building || street}
              name={name}
              left={left / 100 - trim}
              right={right / 100 + trim}
            />
            {rooms}
          </div>
        ) : wide ? (
          <>
            <img className="portrait" src={street} alt={name} />
            {rooms}
          </>
        ) : art && !c.mobile ? (
          <StreetArt portrait src={portrait} name={name} left={0} right={0.68} />
        ) : (
          <>
            <div
              className={c.mobile ? 'mobileBack custom' : 'mobileBack'}
              aria-hidden
              style={
                {
                  '--street': 'url("' + (c.mobile || street) + '")',
                  '--crop-left': margins?.[0],
                  '--crop-right': margins?.[1],
                } as CSSProperties
              }
            />
            <img
              className="portrait"
              src={portrait}
              alt={name}
              style={column && !c.mobile ? { clipPath: 'inset(0 ' + column.phone + ')' } : undefined}
            />
          </>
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
        <div className="storeys">
          {floors.map(([no, name], i) => {
            const props = {
              onPointerDown: () => hover(i),
              onPointerCancel: () => hover(-1),
              onMouseEnter: () => hover(i),
              onMouseLeave: () => hover(-1),
              onFocus: () => hover(i),
              onBlur: () => hover(-1),
              href: pageHref(i, '', false),
            }
            return (
              <div
                key={no}
                className={'level ' + (focus === i ? 'lit' : '')}
                style={
                  {
                    top: pos[i] + '%',
                    height: pos[i + 1] - pos[i] + '%',
                    '--mid': (pos[i + 1] + pos[i]) / 200,
                  } as CSSProperties
                }
              >
                <a className="room" tabIndex={-1} aria-label={no + ' ' + name} {...props} />
                <a className="floorCard" {...props}>
                  <b>{no}</b>
                  <strong>{pages[i][1]}</strong>
                  <span>{pages[i][1]}</span>
                  <ChevronRight size={17} />
                </a>
              </div>
            )
          })}
        </div>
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
export function Floor({
  index: i,
  d,
  open,
  studio = false,
}: Props & { index: number; studio?: boolean }) {
  const [no, title, , , desc, ...parts] = floors[i]
  const t = d.config.theme,
    name = studio ? studioStyle(d.config).name : themes[t - 1][0],
    Icon = icons[i]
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
    <main
      className={'floorPage space edition space' + i + (studio ? ' studioPage' : ' theme' + t)}
      {...(studio ? {} : buildingFinish(d.config))}
    >
      {!studio && <Streetscape config={d.config} />}
      <div className="floorInner">
        {!studio && (
          <div className="between breadcrumb">
            <a href={pageHref(-1, '', false)}>
              <ChevronLeft size={17} />
              {name} 돌아가기
            </a>
            <div>
              {floors.map(([num, n], j) => (
                <a
                  href={pageHref(j, '', false)}
                  key={j}
                  title={n}
                  aria-label={num + ' ' + pages[j][1]}
                  aria-current={i === j ? 'page' : undefined}
                  className={i === j ? 'here' : ''}
                >
                  {num}
                </a>
              ))}
            </div>
          </div>
        )}
        {studio && <StudioTrail index={i} config={d.config} />}
        <section className={studio ? 'studioCover' : 'spaceHero'}>
          <div className="spaceIntro">
            <small>
              <Icon size={18} /> {studio ? tags[pages[i][2]] : no} <i /> {title}
            </small>
            <PageTitle index={i} />
            {!studio && <RoomLabel index={i} config={d.config} />}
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
                <a href="#visit">
                  크리에이터 보기 <ArrowUpRight size={16} />
                </a>
              )}
              {i === 1 && (
                <a href="#visit">
                  판매 상품·브랜드 보기 <ArrowDown size={16} />
                </a>
              )}
              {i === 6 && (
                <button onClick={() => open('LIVE')}>
                  LIVE · 숏폼 <Radio size={16} />
                </button>
              )}
            </div>
          </div>
          {studio ? (
            <StudioArt index={i} config={d.config} />
          ) : (
            <RoomWindow index={i} config={d.config} />
          )}
        </section>
        <div id="visit">
          {i === 7 && <Stats d={d} />}
          <Inside index={i} d={d} open={open} />
        </div>
        <Guide index={i} open={open}>
          {!studio && <FloorDetail index={i} config={d.config} />}
        </Guide>
        {studio ? (
          <StudioLinks index={i} config={d.config} />
        ) : (
          <FloorDirectory index={i} config={d.config} />
        )}
      </div>
      <Footer open={open} />
      <Actions open={open} />
    </main>
  )
}
