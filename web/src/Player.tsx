import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  AudioLines,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Play,
  Radio,
  ShoppingBag,
} from 'lucide-react'
import { type PublicData, type Row } from './catalog'
import './player.css'

function TikTokPost({ clip }: { clip: Row }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [error, fail] = useState(''),
    [attempt, retry] = useState(0)
  const src = 'https://www.tiktok.com/player/v1/' + clip.post + '?autoplay=0&muted=1&controls=1'
  const original = clip.handle
    ? 'https://www.tiktok.com/@' + clip.handle + '/video/' + clip.post
    : src
  useEffect(() => {
    const timeout = setTimeout(() => fail('연결이 지연되고 있어요.'), 15000)
    const receive = (e: MessageEvent) => {
      if (
        e.origin !== 'https://www.tiktok.com' ||
        e.source !== frame.current?.contentWindow ||
        !e.data?.['x-tiktok-player']
      )
        return
      if (['onPlayerReady', 'onStateChange', 'onPlayerError'].includes(e.data.type))
        clearTimeout(timeout)
      if (e.data.type === 'onPlayerError')
        fail(
          e.data.value?.errorCode === 2005
            ? 'TikTok 요청이 많아요. 잠시 후 다시 시도해 주세요.'
            : 'TikTok 영상을 재생할 수 없어요.',
        )
      if (
        e.data.type === 'onPlayerReady' ||
        (e.data.type === 'onStateChange' && e.data.value === 1)
      )
        fail('')
    }
    window.addEventListener('message', receive)
    return () => {
      clearTimeout(timeout)
      window.removeEventListener('message', receive)
    }
  }, [attempt])
  return (
    <>
      <iframe
        key={attempt}
        ref={frame}
        title={clip.title}
        src={src}
        allow="fullscreen; picture-in-picture"
        allowFullScreen
      />
      {error && (
        <div className="playerIssue">
          <span>{error}</span>
          <button
            onClick={() => {
              fail('')
              retry((n) => n + 1)
            }}
          >
            다시 시도
          </button>
          <a href={original} target="_blank" rel="noreferrer">
            TikTok에서 열기 <ArrowUpRight size={14} />
          </a>
        </div>
      )}
    </>
  )
}

function Stream({
  url,
  title,
  poster,
  fallback,
}: {
  url: string
  title: string
  poster: string
  fallback?: string
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const [error, fail] = useState(false),
    [attempt, retry] = useState(0)
  useEffect(() => {
    const video = ref.current!
    let stopped = false,
      dispose = () => {}
    const failed = () => {
      if (!stopped) fail(true)
    }
    const timer = setTimeout(failed, 18000)
    const ready = () => {
      clearTimeout(timer)
      fail(false)
    }
    video.addEventListener('error', failed)
    video.addEventListener('loadeddata', ready)
    const native = () => {
      if (video.canPlayType('application/vnd.apple.mpegurl')) video.src = url
      else failed()
    }
    if (!window.MediaSource) native()
    else
      import('hls.js')
        .then(({ default: Hls }) => {
          if (stopped) return
          if (!Hls.isSupported()) return native()
          const hls = new Hls({ enableWorker: false, maxBufferLength: 18 })
          dispose = () => hls.destroy()
          hls.on(Hls.Events.ERROR, (_, event) => {
            if (event.fatal) failed()
          })
          hls.loadSource(url)
          hls.attachMedia(video)
        })
        .catch(failed)
    return () => {
      stopped = true
      clearTimeout(timer)
      dispose()
      video.removeEventListener('error', failed)
      video.removeEventListener('loadeddata', ready)
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [url, attempt])
  return (
    <div className="shortFrame">
      <video ref={ref} aria-label={title} controls autoPlay playsInline muted poster={poster} />
      {error && (
        <div className="playerIssue">
          <span>방송을 불러오지 못했어요.</span>
          <button
            onClick={() => {
              fail(false)
              retry((n) => n + 1)
            }}
          >
            다시 시도
          </button>
          {fallback && (
            <a href={fallback} target="_blank" rel="noreferrer">
              TikTok에서 보기 <ArrowUpRight size={14} />
            </a>
          )}
        </div>
      )}
    </div>
  )
}

function DemoShort({ sample }: { sample: number }) {
  return (
    <video
      className="demoStory"
      aria-label="시연용 숏폼"
      controls
      muted
      playsInline
      loop
      autoPlay={!matchMedia('(prefers-reduced-motion: reduce)').matches}
      poster={sample === 1 ? '/img/s2-m.webp' : '/img/s6-m.webp'}
      src={'/samples/' + (sample === 1 ? 'lip' : 'studio') + '.mp4'}
    />
  )
}

function Short({ clip }: { clip: Row }) {
  return (
    <>
      <div className="shortFrame">
        {clip.sample ? (
          <DemoShort sample={clip.sample} />
        ) : (
          <TikTokPost key={clip.post} clip={clip} />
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
  const [preview, setPreview] = useState(false)
  const teaser = d.demo && l.test && !url && !onAir && l.id === 1 && l.status === '방송 예정'
  if ((onAir && l.stream) || (preview && teaser))
    return (
      <>
        {onAir ? (
          <Stream key={l.stream} url={l.stream} title={l.title} poster={l.image} fallback={url} />
        ) : (
          <div className="shortFrame">
            <video
              aria-label="시연용 예고편"
              src="/samples/teaser.mp4"
              playsInline
              autoPlay
              controls
              muted
              onEnded={() => setPreview(false)}
            />
          </div>
        )}
        <div className="clipMeta">
          <small>
            {l.test ? '시연 · ' : ''}
            {onAir ? 'LIVE' : '방송 예고편'} · {l.creator}
          </small>
          <h3>{l.title}</h3>
          {onAir && url && (
            <a target="_blank" rel="noreferrer" href={url}>
              TikTok에서 보기 <ArrowUpRight size={15} />
            </a>
          )}
          {!onAir && <button onClick={() => setPreview(false)}>편성으로 돌아가기</button>}
        </div>
      </>
    )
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
        {teaser ? (
          <button className="previewPlay" onClick={() => setPreview(true)}>
            <Play fill="currentColor" size={13} />
            예고편 재생
          </button>
        ) : url ? (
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
  const clips: Row[] = [...offers, ...(d.clips || [])].filter(
    (clip, i, all) => all.findIndex((other) => other.post === clip.post) === i,
  )
  if (d.demo && !clips.length) {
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
    clips.push({
      id: 'rehearsal',
      sample: 2,
      creator: '윤슬',
      title: '스튜디오의 하루',
      test: true,
    })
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
            <Broadcast key={item.id} l={item} d={d} />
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
