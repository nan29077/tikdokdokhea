import React, { useEffect, useState, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { Share } from './Share'
import {
  Share2,
  Bell,
  Menu,
  X,
  ArrowUpRight,
  CheckCircle,
  ChevronDown,
  ArrowRight,
} from 'lucide-react'
import { api, Logo, Modal, labels } from './shared'
import { apply, roles, docs, themes, type PublicData, type Row } from './catalog'
import { navigation, pages, pageHref, studioStyle } from './studio'
import type { Selection } from './Player'
import { Help } from './Support'
import { Slides, Tower, Floor, Live, Recruit } from './public'
import '@fontsource-variable/noto-sans-kr'
import './style.css'
const Dashboard = lazy(() => import('./dashboard'))
const path = location.pathname
const query = new URLSearchParams(location.search)
export async function logout() {
  await api('logout', {})
  location.assign('/')
}
function Login({ data: d }: { data: PublicData }) {
  const [msg, set] = useState(
    query.has('error') ? '계정 인증에 실패했습니다. 기존 연동을 확인해 주세요.' : '',
  )
  return (
    <main className="login">
      <div className="loginArt">
        <Logo inverse />
        <div>
          <small>SELLERBRICKS</small>
          <h1>
            함께 만드는
            <br />
            라이브의 시작
          </h1>
        </div>
      </div>
      <div className="loginPanel">
        <Logo />
        <h2>로그인</h2>
        {['TikTok', '카카오', '네이버', 'Google'].map((s, i) => {
          const p = ['tiktok', 'kakao', 'naver', 'google'][i]
          return (
            <button
              key={s}
              className={'social provider' + i}
              onClick={() =>
                d.providers.includes(p)
                  ? location.assign('/auth/' + p)
                  : set(
                      s +
                        ' 로그인 설정 대기 중입니다.' +
                        (d.demo ? ' 아래에서 역할을 선택해 체험해 보세요.' : ''),
                    )
              }
            >
              <b>{['♪', '●', 'N', 'G'][i]}</b>
              {s}
              {i === 1 || i === 2 ? '로' : '으로'} 계속하기
            </button>
          )
        })}
        <p role="status">{msg}</p>
        {d.demo && (
          <>
            <h3>역할별 대시보드 체험</h3>
            <div className="demos">
              {Object.entries(roles)
                .slice(0, 4)
                .map(([r, name]) => (
                  <button
                    key={r}
                    onClick={async () => {
                      await api('demo', { role: r })
                      location.assign('/dashboard')
                    }}
                  >
                    {name} 체험 <ArrowUpRight size={15} />
                  </button>
                ))}
            </div>
            <p>시연 전용 공간입니다. 실제 개인정보는 입력하지 마세요.</p>
          </>
        )}
        <a href="/" className="back">
          메인으로 돌아가기
        </a>
      </div>
    </main>
  )
}
function Form({
  kind,
  d,
  onTicket,
}: {
  kind: string
  d: PublicData
  onTicket?: (id: number) => void
}) {
  const [done, setDone] = useState(0),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const ask = kind === '문의'
  if (done)
    return (
      <div className="done">
        <CheckCircle size={48} />
        <h2>접수가 완료되었습니다</h2>
        <p>접수 번호 #{done} · 입력한 연락처로 안내해 드릴게요.</p>
        {!ask && !d.user && (
          <>
            <p>
              {d.demo
                ? '최고 관리자 체험에서 접수를 확인하세요.'
                : '이 브라우저에서 7일 이내 로그인해 신청을 계정과 연결하세요.'}
            </p>
            <a className="btn primary" href="/login">
              로그인
            </a>
          </>
        )}
      </div>
    )
  const fields: Record<string, string[]> = {
    brand: ['company', 'manager', 'contact', 'link', 'quantity'],
    agency: ['company', 'manager', 'contact', 'size', 'channel'],
    creator: ['contact', 'handle', 'field', 'experience'],
    문의: ['category', 'contact', 'message'],
  }
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        try {
          const r = await api('apply', {
            ...Object.fromEntries(new FormData(e.currentTarget)),
            kind,
            consent: true,
          })
          if (onTicket) onTicket(r.id)
          else setDone(r.id)
        } catch (e) {
          setError(String(e))
        } finally {
          setBusy(false)
        }
      }}
    >
      {!ask && (
        <img
          className="formBanner"
          src={'/img/s' + ({ brand: 3, agency: 4, creator: 5 } as Row)[kind] + '-m.webp'}
          alt=""
        />
      )}
      {d.demo && <small>시연 전용 · 실제 개인정보는 입력하지 마세요.</small>}
      {fields[kind].map((k) => (
        <label key={k}>
          {labels[k]}
          {k === 'category' ? (
            <select name={k}>
              {['서비스 이용', '입점·제휴', '배송·반품', '기타'].map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          ) : k === 'message' ? (
            <textarea name={k} maxLength={2500} required />
          ) : (
            <input
              name={k}
              required
              minLength={k === 'contact' ? 5 : 1}
              maxLength={200}
              placeholder={
                k === 'link'
                  ? 'https://'
                  : k === 'contact'
                    ? '전화번호 또는 이메일'
                    : k === 'handle'
                      ? '@아이디'
                      : ''
              }
              type={k === 'link' ? 'url' : ['quantity', 'size'].includes(k) ? 'number' : 'text'}
              min={1}
            />
          )}
        </label>
      ))}
      <details>
        <summary>개인정보 수집·이용 안내</summary>
        <p>{d.config.docs[1]}</p>
      </details>
      <label className="check">
        <input required type="checkbox" />
        개인정보 수집 및 이용에 동의합니다 (필수)
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="btn primary" disabled={busy}>
        {ask ? '문의 접수하기' : '신청서 제출하기'}
        <ArrowRight size={18} />
      </button>
    </form>
  )
}
function App({ data: original }: { data: PublicData }) {
  const [state, update] = useState(original),
    [panel, set] = useState(''),
    [selected, select] = useState<Selection>(),
    [menu, toggle] = useState(false)
  const preview = path === '/preview' && original.user?.role === 'admin'
  useEffect(() => {
    if (!preview) return
    const block = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('a,button:not(.rail button):not(.scrollHint)')) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    document.addEventListener('click', block, true)
    const receive = (e: MessageEvent) => {
      if (e.origin === location.origin && e.source === window.parent && e.data?.preview)
        update({ ...original, config: e.data.preview })
    }
    addEventListener('message', receive)
    window.parent.postMessage('ready', location.origin)
    return () => {
      removeEventListener('message', receive)
      document.removeEventListener('click', block, true)
    }
  }, [])
  useEffect(() => {
    if (preview || path === '/dashboard' || path === '/login') return
    let disposed = false,
      pending = false
    const refresh = async () => {
      if (document.hidden || pending) return
      pending = true
      try {
        const { lives, clips } = await api('lives')
        if (!disposed && Array.isArray(lives) && Array.isArray(clips))
          update((old) => ({ ...old, lives, clips }))
      } catch {
        // Keep the last published schedule during connection interruptions.
      } finally {
        pending = false
      }
    }
    if (panel === 'LIVE') void refresh()
    const timer = setInterval(refresh, 15000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      disposed = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [preview, panel])
  let d = state
  const studioIndex = pages.findIndex(([slug]) => path === '/v1/' + slug)
  const floor = /^\/floor\/[0-7]$/.test(path) ? Number(path.split('/')[2]) : -1
  const requested = Number(query.get('theme'))
  const v2 = floor >= 0 || path === '/v2' || (!path.startsWith('/v1') && d.config.version === 'v2')
  if (v2 && !preview && themes[requested - 1])
    d = { ...d, config: { ...d.config, theme: requested, building: '', mobile: '' } }
  const c = d.config
  const [, , ink, bg] = themes[c.theme - 1]
  const design = studioStyle(c)
  const open = (p: string, selection?: Selection) => {
    toggle(false)
    select(selection)
    set(p)
  }
  const links = navigation.map((i) => (
    <a key={i} aria-current={i === studioIndex ? 'page' : undefined} href={pageHref(i, '', true)}>
      {pages[i][1]}
    </a>
  ))
  const u = d.user
  if (path === '/login' || (path === '/dashboard' && !u)) return <Login data={d} />
  if (path === '/dashboard' && u) {
    if (u.role === 'guest')
      return (
        <div className="pending">
          <Logo />
          <h2>파트너 승인 대기</h2>
          {d.alerts.map((a, i) => (
            <p key={i}>{a}</p>
          ))}
          <a className="btn primary" href="/">
            파트너 모집 보기
          </a>
          <button onClick={logout}>로그아웃</button>
        </div>
      )
    return (
      <Suspense fallback="운영 정보를 불러오는 중…">
        <Dashboard d={d} />
      </Suspense>
    )
  }
  const account = u ? (
    <>
      <a className="loginLink" href="/dashboard">
        대시보드
      </a>
      <button className="wide" aria-label="알림" onClick={() => open('알림')}>
        <Bell size={19} />
      </button>
      <button className="wide" onClick={logout}>
        로그아웃
      </button>
    </>
  ) : (
    <a className="loginLink" href="/login">
      로그인
    </a>
  )
  return (
    <div
      style={
        (v2
          ? { '--ink': ink, '--mist': bg }
          : {
              '--pink': design.accent,
              '--mint': design.secondary,
            }) as unknown as React.CSSProperties
      }
      className={v2 ? 'village' : 'stage look' + design.id + (studioIndex >= 0 ? ' subStage' : '')}
    >
      <header>
        <Logo href={pageHref(-1, '', !v2)} inverse={!v2} />
        {!v2 && <nav aria-label="주요 메뉴">{links}</nav>}
        <div className="links">
          {v2 && (
            <>
              <a className="wide" href={pageHref(7, '', false)}>
                서비스 소개
              </a>
              <button onClick={() => open('파트너 모집')}>
                파트너 모집 <ChevronDown size={15} />
              </button>
            </>
          )}
          {!preview && (
            <button
              className="shareLink"
              title="링크 공유"
              aria-label="링크 공유"
              onClick={() => open('링크 공유')}
            >
              <Share2 size={17} />
            </button>
          )}
          {account}
          <button className="hamb" aria-label="메뉴" onClick={() => toggle(!menu)}>
            {menu ? <X /> : <Menu />}
          </button>
        </div>
        {menu && (
          <div className="dropdown">
            {v2 && <a href={pageHref(7, '', false)}>서비스 소개</a>}
            <button onClick={() => open('파트너 모집')}>파트너 모집</button>
            {!v2 && links}
            {!preview && (
              <button className="shareLink" onClick={() => open('링크 공유')}>
                <Share2 size={16} />
                링크 공유
              </button>
            )}
            {u && (
              <>
                <button onClick={() => open('알림')}>알림</button>
                <button onClick={logout}>로그아웃</button>
              </>
            )}
          </div>
        )}
      </header>
      {studioIndex >= 0 ? (
        <Floor studio index={studioIndex} d={d} open={open} />
      ) : !v2 ? (
        <Slides d={d} open={open} />
      ) : floor >= 0 && floor <= 7 ? (
        <Floor d={d} index={floor} open={open} />
      ) : (
        <Tower d={d} open={open} />
      )}
      {panel === '문의하기' ? (
        <Help
          close={() => set('')}
          form={(onTicket) => <Form kind="문의" d={d} onTicket={onTicket} />}
        />
      ) : (
        panel && (
          <Modal
            title={panel === 'LIVE' ? 'LIVE · 숏폼' : (apply as Row)[panel] || panel}
            close={() => set('')}
          >
            {panel === '파트너 모집' ? (
              <Recruit open={open} />
            ) : panel === '링크 공유' ? (
              <Share config={c} />
            ) : panel === '알림' ? (
              d.alerts.length ? (
                d.alerts.map((s, i) => (
                  <p key={i}>{s.replace(/^(brand|agency|creator)/, (k) => (roles as Row)[k])}</p>
                ))
              ) : (
                <p>새 알림이 없습니다.</p>
              )
            ) : panel === 'LIVE' ? (
              <Live d={d} initialId={selected?.id} initialShort={selected?.short} />
            ) : docs.includes(panel) ? (
              <p className="document">{c.docs[docs.indexOf(panel)]}</p>
            ) : (
              <Form d={d} kind={panel} />
            )}
          </Modal>
        )
      )}
    </div>
  )
}
const root = createRoot(document.getElementById('root')!)
api('public')
  .then((data) => root.render(<App data={data} />))
  .catch(() => root.render(<button onClick={() => location.reload()}>다시 불러오기</button>))
import './media.css'
import './spaces.css'
import './studio.css'
import './subpages.css'
import './share.css'
