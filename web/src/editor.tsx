import { useEffect, useRef, useState } from 'react'
import { docs, themes, titles, type Config, type Row } from './catalog'
import { Check, Monitor, Smartphone } from 'lucide-react'
import { api } from './shared'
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
            alert(String(e))
          } finally {
            set(false)
          }
        }}
      />
      {busy && '업로드 중…'}
    </label>
  )
}
export function Editor({
  initial,
  history,
  run,
}: {
  initial: Config
  history: Row[]
  run: (a: string, b: Row) => Promise<void>
}) {
  const [c, set] = useState(initial),
    [phone, toggle] = useState(false),
    [rev, pick] = useState(''),
    [width, resize] = useState(0)
  const frame = useRef<HTMLIFrameElement>(null),
    box = useRef<HTMLDivElement>(null)
  const send = () => frame.current?.contentWindow?.postMessage({ preview: c }, location.origin)
  useEffect(() => {
    send()
    const ready = (e: MessageEvent) => {
      if (e.data === 'ready') send()
    }
    addEventListener('message', ready)
    return () => removeEventListener('message', ready)
  }, [c, phone])
  useEffect(() => {
    const ob = new ResizeObserver((entries) => resize(entries[0].contentRect.width))
    ob.observe(box.current!)
    return () => ob.disconnect()
  }, [])
  function edit(p: Partial<Config>) {
    set((x) => ({ ...x, ...p }))
  }
  const list = (k: 'images' | 'docs' | 'texts' | 'stats', i: number, v: string) =>
    set((x) => ({ ...x, [k]: x[k].map((old, j) => (i === j ? v : old)) }))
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
        <button aria-label="PC 미리보기" className={!phone ? 'solid' : ''} onClick={() => toggle(false)}>
          <Monitor size={17} /> PC
        </button>
        <button className={phone ? 'solid' : ''} onClick={() => toggle(true)}>
          <Smartphone size={17} /> 모바일
        </button>
      </div>
      <div className="viewBox" ref={box} style={{ height: scale * (phone ? 844 : 840) }}>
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
      </div>
      <h3>건물 테마 · {themes[c.theme - 1][0]}</h3>
      <div className="themeGrid">
        {themes.map(([name, desc], i) => (
          <button
            className={c.theme === i + 1 ? 'selected' : ''}
            key={name}
            onClick={() => edit({ theme: i + 1, version: 'v2', building: '', mobile: '' })}
          >
            <img loading="lazy" src={'/img/t' + (i + 1) + '-small.webp'} alt="" />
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
        <label>
          스튜디오
          <select value={c.studio} onChange={(e) => edit({ studio: e.target.value })}>
            <option>준비 중</option>
            <option>이용 가능</option>
          </select>
        </label>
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
        <select aria-label="게시 이력" value={rev} onChange={(e) => pick(e.target.value)}>
          <option value="">게시 이력 (UTC)</option>
          {history.map((r) => (
            <option key={r.id} value={r.id}>
              #{r.id} · {r.created}
            </option>
          ))}
        </select>
        <button disabled={!rev} onClick={() => run('restore', { id: rev })}>
          선택 게시본 복원
        </button>
      </div>
    </div>
  )
}
