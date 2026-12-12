import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  AudioLines,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Pause,
  Play,
  Radio,
  ShoppingBag,
} from 'lucide-react'
import { type PublicData, type Row } from './catalog'
import './player.css'

// These two short storyboards live only in the demo DB. No simulated metrics.
const storyboards = [
  [
    ['s2', '빛을 머금은 컬러'],
    ['s3', '피부 위에 한 방울'],
    ['s8', '로지 글로우 립 틴트'],
  ],
  [
    ['s6', '첫 라이브를 준비해요'],
    ['s9', '조명과 구도를 확인하고'],
    ['s5', '카메라 앞에서 리허설!'],
  ],
]
function DemoShort({ sample }: { sample: number }) {
  const scenes = storyboards[sample - 1]
  const [tick, step] = useState(0)
  const [playing, play] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => step((x) => (x + 1) % 90), 100)
    return () => clearInterval(timer)
  }, [playing])
  const [asset, title] = scenes[Math.floor(tick / 30)]
  return (
    <button
      className="demoStory"
      aria-label={playing ? '시연 일시정지' : '시연 재생'}
      onClick={() => play(!playing)}
    >
      <img key={asset} src={'/img/' + asset + '-m.webp'} alt="" />
      <span>{playing ? <Pause size={18} /> : <Play size={18} />}</span>
      <strong>{title}</strong>
      <i style={{ width: ((tick + 1) / 90) * 100 + '%' }} />
    </button>
  )
}

function Short({ clip }: { clip: Row }) {
  return (
    <>
      <div className="shortFrame">
        {clip.sample ? (
          <DemoShort sample={clip.sample} />
        ) : (
          <iframe
            title={clip.title}
            src={'https://www.tiktok.com/player/v1/' + clip.post + '?autoplay=0&muted=1'}
            allowFullScreen
          />
        )}
      </div>
      <div className="clipMeta">
        <small>
          {clip.test ? '시연 · ' : ''}
          {clip.commerce ? '숏폼 커머스' : '숏폼'} · {clip.creator}
        </small>
        <h3>{clip.title}</h3>
        {clip.commerce && clip.productName && (
          <a
            href={clip.productLink || '/floor/4#item-' + clip.product}
            target={clip.productLink ? '_blank' : undefined}
            rel="noreferrer"
          >
            <ShoppingBag size={15} />
            {clip.productName}
            <ArrowUpRight size={15} />
          </a>
        )}
      </div>
    </>
  )
}
function Broadcast({ l, d }: { l: Row; d: PublicData }) {
  const url = l.link || d.config.link
  const onAir = l.status === '방송 중'
  return (
    <>
      <img src={l.image || '/img/hero-m.webp'} alt="" />
      <div className="liveTag">
        <b>
          <AudioLines size={15} />
          {l.status}
        </b>
        {l.test ? '시연' : ''}
      </div>
      <div className="playerInfo">
        <div className="byline">
          {l.portrait && <img src={l.portrait} alt="" />}
          {l.creator}
        </div>
        <h3>{l.title}</h3>
        <span>
          <CalendarDays size={15} />
          {l.at.replace('T', ' ').slice(0, 16)}
        </span>
        {url ? (
          <a href={url} target="_blank" rel="noreferrer">
            {onAir ? '틱톡에서 라이브 보기' : 'TikTok 채널 열기'} <ArrowUpRight size={16} />
          </a>
        ) : (
          <p>{l.status === '종료' ? '다음 방송 준비 중' : '공식 링크 등록 대기'}</p>
        )}
      </div>
    </>
  )
}

export function Live({ d, initialShort = false }: { d: PublicData; initialShort?: boolean }) {
  const [short, mode] = useState(initialShort)
  const [choice, select] = useState<number | string | null>(null)
  const start = useRef<number | null>(null)
  const current = d.lives.filter((x) => x.status === '방송 중')
  const soon = d.lives.filter((x) => x.status === '방송 예정')
  const broadcasts = current.length
    ? current
    : soon.length
      ? soon
      : d.lives.filter((x) => x.status === '종료')
  const offers = d.lives
    .filter((x) => x.post && ['하이라이트', '종료'].includes(x.status))
    .map((x) => ({ ...x, id: -x.id, commerce: !!x.productName }) as Row)
  const clips: Row[] = [
    ...offers,
    ...(d.clips || []).filter((x) => !offers.some((y) => y.post === x.post)),
  ]
  if (d.demo) {
    const product = d.products.find((x) => x.id === 1)
    if (product)
      clips.push({
        id: 'product',
        sample: 1,
        commerce: true,
        product: product.id,
        productName: product.name,
        productLink: product.link,
        creator: '하린',
        title: '립 컬러 가이드',
        test: true,
      })
    clips.push({ id: 'rehearsal', sample: 2, creator: '윤슬', title: '스튜디오의 하루', test: true })
  }
  const list = short ? clips : broadcasts
  const j = Math.max(
      0,
      list.findIndex((x) => x.id === choice),
    ),
    item = list[j]
  function move(n: number) {
    if (list.length) select(list[(j + n + list.length) % list.length].id)
  }
  function switchTab(value: boolean) {
    mode(value)
    select(null)
  }
  return (
    <article
      className={'player hub ' + (short ? 'shorts' : 'broadcast')}
      aria-label="영상 플레이어"
      onKeyDown={(e) => {
        if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
          e.preventDefault()
          move(e.key === 'ArrowLeft' ? -1 : 1)
        }
      }}
    >
      <div className="playerTabs">
        <button aria-pressed={!short} onClick={() => switchTab(false)}>
          <Radio size={16} /> LIVE{current.length > 0 && <i />}
        </button>
        <button aria-pressed={short} onClick={() => switchTab(true)}>
          <Clapperboard size={16} /> 숏폼
        </button>
      </div>
      <div
        className="hubContent"
        onTouchStart={(e) => {
          start.current = e.touches[0].clientX
        }}
        onTouchEnd={(e) => {
          if (start.current === null) return
          const dx = e.changedTouches[0].clientX - start.current
          start.current = null
          if (Math.abs(dx) > 45) move(dx < 0 ? 1 : -1)
        }}
      >
        {item ? (
          short ? (
            <Short key={item.id} clip={item} />
          ) : (
            <Broadcast l={item} d={d} />
          )
        ) : (
          <div className="emptyChannel">
            {short ? '등록된 숏폼이 없습니다.' : '다음 방송을 준비 중입니다.'}
          </div>
        )}
      </div>
      {list.length > 0 && (
        <div className="playerNav">
          <button
            aria-label={short ? '이전 숏폼' : '이전 방송'}
            disabled={list.length < 2}
            onClick={() => move(-1)}
          >
            <ChevronLeft size={18} />
          </button>
          <span aria-live="polite">
            {j + 1} / {list.length}
          </span>
          <button
            aria-label={short ? '다음 숏폼' : '다음 방송'}
            disabled={list.length < 2}
            onClick={() => move(1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      )}
    </article>
  )
}
