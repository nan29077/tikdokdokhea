import { useEffect, useRef, useState } from 'react'
import { designs, studioStyle } from './studio'
import { docs, themes, titles, initial as defaults, type Config, type Row } from './catalog'
import { Check, ExternalLink, Monitor, Smartphone } from 'lucide-react'
import { api, thumbnail } from './shared'
import { koreanTime } from './adminStats'
import { Picker, noticeBox } from './ui'
export function ImageField({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (s: string) => void
  label: string
}) {
  const [busy, set] = useState(false)
  return (
    <label>
      {label}
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="기본 이미지 또는 HTTPS 주소"
      />
      <input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        disabled={busy}
        onChange={async (e) => {
          if (!e.target.files?.length) return
          set(true)
          try {
            onChange((await api('upload', e.target.files[0])).url)
          } catch (e) {
            void noticeBox(String(e).replace(/^Error: /, ''))
          } finally {
            set(false)
          }
        }}
      />
      {busy && '업로드 중…'}
    </label>
  )
}
// Avoid rasterizing a scaled desktop iframe under a second layer of pinch zoom.
// The draft belongs only to the new same-origin tab, never to a shared URL.
function CompactPreview({ config, phone }: { config: Config; phone: boolean }) {
  const studio = studioStyle(config)
  const building = config.version === 'v2'
  const name = building ? themes[config.theme - 1][0] : studio.name
  const photo = !building
    ? thumbnail(studio.photo)
    : phone
      ? thumbnail(config.mobile || '/img/t' + config.theme + '-m.webp')
      : config.building
        ? thumbnail(config.building)
        : '/img/t' + config.theme + '-small.webp'
  function openPreview() {
    const tab = window.open('about:blank', '_blank')
    if (!tab) return void noticeBox('미리보기를 열려면 이 사이트의 팝업을 허용해 주세요.')
    try {
      tab.sessionStorage.setItem('site-preview', JSON.stringify(config))
      tab.opener = null
      tab.location.replace('/preview?device=' + (phone ? 'mobile' : 'pc'))
    } catch {
      tab.close()
      void noticeBox('미리보기를 열 수 없습니다. 브라우저의 사이트 저장소 설정을 확인해 주세요.')
    }
  }
  return (
    <button className="compactPreview" onClick={openPreview}>
      <img alt="" decoding="async" src={photo} />
      <span>
        <strong>{name}</strong>
        <span>
          {phone ? '모바일' : 'PC'} 미리보기 · 새 탭에서 열기 <ExternalLink size={15} />
        </span>
      </span>
    </button>
  )
}

const compactScreen = '(max-width: 940px), (pointer: coarse)'
export function Editor({
  initial,
  history,
  run,
}: {
  initial: Config
  history: Row[]
  run: (a: string, b: Row) => Promise<void>
}) {
  const [c, set] = useState(() => ({ ...defaults, ...initial })),
    [compact, setCompact] = useState(() => matchMedia(compactScreen).matches),
    [phone, toggle] = useState(compact),
    [rev, pick] = useState(''),
    [width, resize] = useState(0)
  const frame = useRef<HTMLIFrameElement>(null),
    box = useRef<HTMLDivElement>(null)
  const send = () => frame.current?.contentWindow?.postMessage({ preview: c }, location.origin)
  useEffect(() => {
    if (compact) return
    send()
    const ready = (e: MessageEvent) => {
      if (
        e.origin === location.origin &&
        e.source === frame.current?.contentWindow &&
        e.data === 'ready'
      )
        send()
    }
    addEventListener('message', ready)
    return () => removeEventListener('message', ready)
  }, [c, phone, compact])
  useEffect(() => {
    const media = matchMedia(compactScreen)
    const change = () => setCompact(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  useEffect(() => {
    if (!box.current) return
    const ob = new ResizeObserver(([entry]) => resize(Math.floor(entry.contentRect.width)))
    ob.observe(box.current)
    return () => ob.disconnect()
  }, [compact])
  function edit(p: Partial<Config>) {
    set((x) => ({ ...x, ...p }))
  }
  const list = (k: 'images' | 'docs' | 'texts' | 'stats', i: number, v: string) =>
    set((x) => ({ ...x, [k]: x[k].map((old, j) => (i === j ? v : old)) }))
  const di = (c.studioTheme || 1) - 1,
    overrides = c.studioEdits[di]
  const customize = (patch: Partial<typeof overrides>) =>
    set((prev) => ({
      ...prev,
      studioEdits: prev.studioEdits.map((e, i) => (i === di ? { ...e, ...patch } : e)),
    }))
  const view = phone ? 390 : 1440,
    scale = Math.min(phone ? 0.76 : 1, width / view)
  return (
    <div className="editor">
      <div className="toolbar">
        <h2>메인 페이지</h2>
        <button onClick={() => run('save', { config: c })}>임시 저장</button>
        <button className="solid" onClick={() => run('publish', { config: c })}>
          게시
        </button>
      </div>
      <div className="toolbar">
        {['v1', 'v2'].map((k, i) => (
          <button
            key={k}
            className={k === c.version ? 'solid' : ''}
            onClick={() => edit({ version: k })}
          >
            {i ? 'V2 건물형' : 'V1 풀스크린'}
          </button>
        ))}
        <button
          aria-label="PC 미리보기"
          className={!phone ? 'solid' : ''}
          onClick={() => toggle(false)}
        >
          <Monitor size={17} /> PC
        </button>
        <button className={phone ? 'solid' : ''} onClick={() => toggle(true)}>
          <Smartphone size={17} /> 모바일
        </button>
      </div>
      {compact ? (
        <CompactPreview config={c} phone={phone} />
      ) : (
        <div className="viewBox" ref={box} style={{ height: scale * (phone ? 844 : 840) }}>
          {width > 0 && (
            <iframe
              key={String(phone)}
              ref={frame}
              title="게시 전 미리보기"
              width={view}
              height={phone ? 844 : 840}
              style={{
                left: (width - view * scale) / 2,
                transform: 'scale(' + scale + ')',
                transformOrigin: 'left top',
                boxShadow: '0 8px 35px #21203530',
              }}
              src="/preview"
            />
          )}
        </div>
      )}
      <h3>V1 디자인 · {designs[di][0]}</h3>
      <div className="designGrid">
        {designs.map(([name, , heading, , color, , photoIndex], i) => (
          <button
            key={name}
            aria-pressed={c.version === 'v1' && di === i}
            onClick={() => edit({ studioTheme: i + 1, version: 'v1' })}
          >
            <img
              alt=""
              loading="lazy"
              decoding="async"
              src={thumbnail(c.studioEdits[i].photo || c.images[photoIndex])}
            />
            <span>
              <i style={{ background: c.studioEdits[i].accent || color }} />
              {i + 1}. {name}
            </span>
            <small>{(c.studioEdits[i].heading || heading).replaceAll('|', ' ')}</small>
          </button>
        ))}
      </div>
      <details key={di}>
        <summary>V1 · {designs[di][0]} 시안 수정</summary>
        <label>
          첫 화면 제목 (줄바꿈은 | 기호 사용)
          <input
            maxLength={54}
            placeholder={designs[di][2]}
            value={overrides.heading}
            onChange={(e) => customize({ heading: e.target.value })}
          />
        </label>
        <label>
          소개 문구
          <textarea
            maxLength={160}
            placeholder={designs[di][3] || c.texts[0]}
            value={overrides.desc}
            onChange={(e) => customize({ desc: e.target.value })}
          />
        </label>
        <label>
          강조색
          <input
            type="color"
            value={overrides.accent || designs[di][4]}
            onChange={(e) => customize({ accent: e.target.value })}
          />
        </label>
        <ImageField
          label="첫 화면 이미지"
          value={overrides.photo}
          onChange={(photo) => customize({ photo })}
        />
        <button onClick={() => customize(defaults.studioEdits[di])}>이 시안만 기본값으로</button>
      </details>
      <h3>건물 테마 · {themes[c.theme - 1][0]}</h3>
      <div className="themeGrid">
        {themes.map(([name, desc], i) => (
          <button
            className={c.theme === i + 1 ? 'selected' : ''}
            key={name}
            onClick={() => edit({ theme: i + 1, version: 'v2', building: '', mobile: '' })}
          >
            <img loading="lazy" decoding="async" src={'/img/t' + (i + 1) + '-small.webp'} alt="" />
            <span>{c.theme === i + 1 && <Check size={15} />}</span>
            <strong>{name}</strong>
            <small>{desc}</small>
          </button>
        ))}
      </div>
      <details>
        <summary>건물 이미지 및 층별 위치</summary>
        <ImageField label="PC" value={c.building} onChange={(building) => edit({ building })} />
        <ImageField label="모바일" value={c.mobile} onChange={(mobile) => edit({ mobile })} />
        <label>
          층 경계 9개 (%) · 옥상 위부터 1층 아래 순서
          <input
            key={c.theme}
            defaultValue={c.positions[c.theme - 1].join(',')}
            onChange={(e) =>
              edit({
                positions: c.positions.map((x, i) =>
                  i === c.theme - 1 ? e.target.value.split(',').map(Number) : x,
                ),
              })
            }
          />
        </label>
      </details>
      <details>
        <summary>V1 소개 문구와 배경 이미지</summary>
        {titles.map((t, i) => (
          <div key={t}>
            <label>
              {t}
              <textarea value={c.texts[i]} onChange={(e) => list('texts', i, e.target.value)} />
            </label>
            <ImageField
              label={t + ' 이미지'}
              value={c.images[i]}
              onChange={(v) => list('images', i, v)}
            />
          </div>
        ))}
      </details>
      <details>
        <summary>공개 수치 · 스튜디오 · TikTok 링크</summary>
        {['제휴 브랜드', '상품', '크리에이터'].map((s, i) => (
          <label key={s}>
            {s}
            <input value={c.stats[i]} onChange={(e) => list('stats', i, e.target.value)} />
          </label>
        ))}
        <div className="field">
          <span>스튜디오</span>
          <Picker
            label="스튜디오"
            value={c.studio}
            onChange={(v) => edit({ studio: v as Config['studio'] })}
            options={['준비 중', '이용 가능']}
          />
        </div>
        <label>
          공식 TikTok LIVE 링크
          <input value={c.link} onChange={(e) => edit({ link: e.target.value })} />
        </label>
      </details>
      <details>
        <summary>약관 및 사업자정보</summary>
        {docs.map((s, i) => (
          <label key={s}>
            {s}
            <textarea value={c.docs[i]} onChange={(e) => list('docs', i, e.target.value)} />
          </label>
        ))}
      </details>
      <div className="toolbar">
        <Picker
          className="compact"
          label="게시 이력"
          placeholder="게시 이력"
          value={rev}
          onChange={pick}
          options={history.map((r): [string, string] => [
            String(r.id),
            '#' + r.id + ' · ' + koreanTime(r.created),
          ])}
        />
        <button disabled={!rev} onClick={() => run('restore', { id: rev })}>
          선택 게시본 복원
        </button>
      </div>
    </div>
  )
}
