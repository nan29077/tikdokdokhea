import React, { useEffect, useRef, useState, lazy, Suspense } from 'react'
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
  Store,
  Users,
  Video,
} from 'lucide-react'
import { api, Logo, Modal, labels, logout } from './shared'
import { Chips, Picker, noticeBox } from './ui'
import { EmailSignup, Forgot, Reset, Terms, Welcome, readAgree } from './account'
import { apply, roles, docs, themes, type PublicData, type Row } from './catalog'
import { isPage, navigation, pages, pageHref, studioStyle } from './studio'
import type { Selection } from './Player'
import { Help } from './Support'
import { Slides, Tower, Floor, Live, Recruit } from './public'
import { PublicRanking } from './ranking'
import '@fontsource-variable/noto-sans-kr'
import './style.css'
import './referral.css'
const Dashboard = lazy(() => import('./dashboard'))
const path = location.pathname.replace(/\/+$/, '') || '/'
// MCN·에이전시 가입 링크(/signup?join=코드)는 크리에이터 회원가입을 열고 코드를 고정합니다.
const joinCode = (new URLSearchParams(location.search).get('join') || '').trim().toUpperCase()
// 예전 주소(/?join=, /?apply=)는 회원가입 페이지로 옮깁니다.
const applyKind = new URLSearchParams(location.search).get('apply') || ''
if (path !== '/signup' && (joinCode || Object.keys(apply).includes(applyKind)))
  location.replace(
    joinCode ? '/signup?type=creator&join=' + encodeURIComponent(joinCode) : '/signup?type=' + applyKind,
  )
const query = new URLSearchParams(location.search)
const standalonePreview = path === '/preview' && window.parent === window && query.has('device')
if (standalonePreview && query.get('device') === 'pc') {
  document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=1440')
  document.documentElement.classList.add('desktopProof')
}
const providerList = [
  ['tiktok', 'TikTok', '♪'],
  ['kakao', '카카오', '●'],
  ['naver', '네이버', 'N'],
  ['google', 'Google', 'G'],
] as const
// 소셜 버튼. 로그인과 회원가입 모두 TikTok을 맨 위에 둡니다.
function Socials({ verb, onPick }: { verb: string; onPick: (p: string, name: string) => void }) {
  return (
    <div className="socials">
      {providerList.map(([p, s, mark], i) => (
        <button type="button" key={p} className={'social provider' + i} onClick={() => onPick(p, s)}>
          <b>{mark}</b>
          {s}
          {i === 1 || i === 2 ? '로' : '으로'} {verb}
        </button>
      ))}
    </div>
  )
}
function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="login">
      <div className="loginArt">
        <Logo inverse />
        <div>
          <small>TIKTOK LIVE COMMERCE</small>
          <h1>
            함께 만드는
            <br />
            라이브의 시작
          </h1>
        </div>
      </div>
      <div className="loginPanel">
        <Logo />
        {children}
        <a href="/" className="back">
          메인으로 돌아가기
        </a>
      </div>
    </main>
  )
}
const signupTypes = [
  ['creator', Video, '크리에이터', '라이브·숏폼으로 제휴 상품 판매 · MCN 추천 코드 입력 가능'],
  ['brand', Store, '브랜드', '상품 입점과 크리에이터 라이브 판매'],
  ['agency', Users, 'MCN·에이전시', '소속 크리에이터 관리와 추천 가입 링크 발급'],
] as const
function Login({ data: d }: { data: PublicData }) {
  const [msg, set] = useState(
    query.has('error') ? '계정 인증에 실패했습니다. 기존 연동을 확인해 주세요.' : '',
  )
  const [busy, wait] = useState(false)
  return (
    <AuthLayout>
      <h2>로그인</h2>
      <Socials
        verb="계속하기"
        onPick={(p, s) =>
          d.providers.includes(p)
            ? location.assign('/auth/' + p)
            : set(s + ' 로그인 설정 대기 중입니다.' + (d.demo ? ' 이메일로 로그인하거나 아래에서 역할을 선택해 체험해 보세요.' : ' 이메일로 로그인해 주세요.'))
        }
      />
      <div className="or">
        <span>또는 이메일로 로그인</span>
      </div>
      <form
        className="emailLogin"
        onSubmit={async (e) => {
          e.preventDefault()
          wait(true)
          try {
            await api('login/email', Object.fromEntries(new FormData(e.currentTarget)))
            location.assign('/dashboard')
          } catch (err) {
            set(String(err).replace(/^Error: /, ''))
          } finally {
            wait(false)
          }
        }}
      >
        <input name="email" type="email" required autoComplete="email" placeholder="이메일" aria-label="이메일" />
        <input name="password" type="password" required autoComplete="current-password" placeholder="비밀번호" aria-label="비밀번호" />
        <button className="btn primary" disabled={busy}>
          이메일로 로그인
        </button>
      </form>
      <Forgot />
      <p role="status">{msg}</p>
      <section className="signup" aria-labelledby="signup-title">
        <h3 id="signup-title">회원가입</h3>
        <p>가입 유형을 고르면 회원가입 페이지로 이동합니다. TikTok 등 간편 가입과 이메일 가입을 모두 쓸 수 있어요.</p>
        <div>
          {signupTypes.map(([k, Icon, title, desc]) => (
            <a key={k} href={'/signup?type=' + k} className={'signup-' + k}>
              <Icon size={20} />
              <span>
                <strong>{title} 회원가입</strong>
                <small>{desc}</small>
              </span>
              <ArrowRight size={16} />
            </a>
          ))}
        </div>
      </section>
      {d.demo && (
        <>
          <h3>역할별 대시보드 체험</h3>
          <div className="demos">
            {Object.entries(roles)
              .slice(0, 4)
              .map(([r, name]) => (
                <button
                  key={r}
                  disabled={busy}
                  onClick={async () => {
                    wait(true)
                    try {
                      await api('demo', { role: r })
                      location.assign('/dashboard')
                    } catch (e) {
                      wait(false)
                      await noticeBox(e instanceof Error ? e.message : '체험을 시작할 수 없습니다.')
                    }
                  }}
                >
                  {name} 체험 <ArrowUpRight size={15} />
                </button>
              ))}
          </div>
          <p>시연 전용 공간입니다. 실제 개인정보는 입력하지 마세요.</p>
        </>
      )}
    </AuthLayout>
  )
}
// 회원가입 페이지: 유형 선택 → 가입 방법(TikTok 등 간편 가입 또는 이메일) → 신청 정보
function Signup({ data: d }: { data: PublicData }) {
  const requested = query.get('type') || ''
  const [kind, choose] = useState(joinCode ? 'creator' : Object.keys(apply).includes(requested) ? requested : 'creator')
  return (
    <AuthLayout>
      <h2>회원가입</h2>
      {!joinCode && (
        <div className="typeTabs" role="tablist" aria-label="가입 유형">
          {signupTypes.map(([k, Icon, title]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={kind === k}
              onClick={() => {
                choose(k)
                history.replaceState(null, '', '/signup?type=' + k)
              }}
            >
              <Icon size={17} />
              {title}
            </button>
          ))}
        </div>
      )}
      <p className="typeDesc">{signupTypes.find(([k]) => k === kind)?.[3]}</p>
      <Form key={kind} d={d} kind={kind} join={kind === 'creator' ? joinCode : ''} signup />
      {!d.user && <p className="toLogin">이미 계정이 있으신가요? <a href="/login">로그인</a></p>}
    </AuthLayout>
  )
}
// 크리에이터 신청서의 선택 항목: MCN·에이전시 추천 코드.
// 코드를 입력하면 바로 어느 MCN인지 확인하고, 가입 링크로 들어오면 코드를 잠가 수정할 수 없게 합니다.
function Referral({ join }: { join: string }) {
  const [code, type] = useState(join),
    [found, setFound] = useState<Row>(),
    [checked, setChecked] = useState(false),
    [failed, setFailed] = useState(false)
  useEffect(() => {
    const value = code.trim().toUpperCase()
    setFound(undefined)
    setChecked(false)
    setFailed(false)
    if (!/^[A-Z0-9]{4,12}$/.test(value)) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      fetch('/api/referral?code=' + encodeURIComponent(value), { signal: controller.signal })
        .then((r) => {
          if (!r.ok) throw Error()
          return r.json()
        })
        .then((x) => {
          if (controller.signal.aborted) return
          setFound(x.id ? x : undefined)
          setChecked(true)
        })
        .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    }, 300)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [code])
  const locked = !!join && code === join && !!found
  return (
    <fieldset className={'referral' + (locked ? ' locked' : '')}>
      <legend>{locked ? '추천 MCN·에이전시' : 'MCN·에이전시 추천 코드 (선택)'}</legend>
      <label>
        추천 코드
        <input
          name="code"
          value={code}
          readOnly={locked}
          aria-readonly={locked || undefined}
          maxLength={12}
          pattern="[A-Za-z0-9]{4,12}"
          title="영문과 숫자 4~12자를 입력해 주세요."
          autoCapitalize="characters"
          placeholder="소속 MCN·에이전시에서 받은 코드"
          onChange={(e) => type(e.target.value.trim().toUpperCase())}
        />
      </label>
      {found ? (
        <small className="referralOk">
          {found.name} · 승인되면 이 MCN·에이전시 소속으로 등록됩니다.
          {locked && ' 가입 링크에 적용된 코드라 바꿀 수 없습니다.'}
        </small>
      ) : failed ? (
        <small className="referralBad" role="alert">코드를 확인할 수 없습니다. 신청할 때 다시 확인합니다.</small>
      ) : checked ? (
        <small className="referralBad">확인되지 않는 코드입니다. 코드를 다시 확인하거나 비워 두세요.</small>
      ) : code ? (
        <small role="status">{/^[A-Z0-9]{4,12}$/.test(code) ? '추천 코드를 확인하고 있습니다.' : '영문과 숫자 4~12자를 입력해 주세요.'}</small>
      ) : (
        <small>소속이 없다면 비워 두셔도 됩니다.</small>
      )}
    </fieldset>
  )
}
const fieldChoices: Record<string, string[]> = {
  field: ['뷰티', '패션', '푸드', '리빙·인테리어', '육아·키즈', '테크·가전', '건강·운동', '여행', '반려동물', '게임·엔터'],
  experience: ['처음이에요', '1년 미만', '1~3년', '3년 이상'],
}
type Method = { kind: 'social'; provider: string; name: string }
function Form({
  kind,
  d,
  onTicket,
  join = '',
  signup = false,
}: {
  kind: string
  d: PublicData
  onTicket?: (id: number) => void
  join?: string
  signup?: boolean
}) {
  const [done, setDone] = useState<{ id: number; account?: boolean }>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [method, setMethod] = useState<Method>()
  const ask = kind === '문의'
  const needAccount = signup && !d.user && !ask
  if (done)
    return (
      <div className="done">
        <CheckCircle size={48} />
        <h2>{done.account ? '회원가입과 신청이 완료되었습니다' : '접수가 완료되었습니다'}</h2>
        <p>
          접수 번호 #{done.id} ·{' '}
          {done.account ? '관리자가 승인하면 대시보드를 바로 이용할 수 있어요.' : '입력한 연락처로 안내해 드릴게요.'}
        </p>
        {done.account ? (
          <a className="btn primary" href="/dashboard">
            내 계정 보기
          </a>
        ) : (
          !ask &&
          !d.user && (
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
          )
        )}
      </div>
    )
  // 1단계: 가입 방법 고르기
  if (needAccount && !method)
    return (
      <div className="stack joinMethod">
        <h3>가입 방법</h3>
        <Socials
          verb="가입하기"
          onPick={(p, name) =>
            d.providers.includes(p)
              ? setMethod({ kind: 'social', provider: p, name })
              : void noticeBox(name + ' 간편 가입은 설정 대기 중입니다.\n이메일로 가입해 주세요.')
          }
        />
        <div className="or">
          <span>또는 이메일로 가입</span>
        </div>
        {/* 이메일 가입은 계정을 먼저 만들고 로그인한 상태로 신청서 단계로 넘어갑니다. */}
        <EmailSignup d={d} done={() => location.assign(location.pathname + location.search)} />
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
        setError('')
        setBusy(true)
        try {
          const r = await api('apply', {
            ...Object.fromEntries(new FormData(e.currentTarget)),
            // 로그인 전 소셜 가입은 약관 동의를 함께 보내고, TikTok 가입이면 아이디를 TikTok 로그인으로 채웁니다.
            ...(method ? { agree: readAgree(e.currentTarget) } : {}),
            ...(method?.provider === 'tiktok' && kind === 'creator' ? { tiktokSignup: true, handle: '' } : {}),
            kind,
            consent: true,
          })
          if (method?.kind === 'social') {
            // 신청서를 이 브라우저에 연결해 두고 소셜 계정 인증으로 이동합니다.
            location.assign('/auth/' + method.provider)
            return
          }
          if (onTicket) onTicket(r.id)
          else setDone({ id: r.id, account: signup && !!d.user })
        } catch (e) {
          setError(String(e).replace(/^Error: /, ''))
        } finally {
          setBusy(false)
        }
      }}
    >
      {method && (
        <p className="methodLine">
          가입 방법 · {method.name} 간편 가입{' '}
          <button type="button" onClick={() => setMethod(undefined)}>
            변경
          </button>
        </p>
      )}
      {!ask && !signup && (
        <img
          className="formBanner"
          src={'/img/s' + ({ brand: 3, agency: 4, creator: 5 } as Row)[kind] + '-m.webp'}
          alt=""
        />
      )}
      {d.demo && <small>시연 전용 · 실제 개인정보는 입력하지 마세요.</small>}
      {method?.provider === 'tiktok' && kind === 'creator' && (
        <p className="hint">TikTok으로 가입하면 틱톡 계정이 자동으로 연결되어 아이디를 따로 입력하지 않아도 됩니다.</p>
      )}
      {fields[kind]
        .filter((k) => !(k === 'handle' && method?.provider === 'tiktok' && kind === 'creator'))
        .map((k) =>
        k === 'category' ? (
          <div key={k} className="field">
            <span>{labels[k]}</span>
            <Picker name={k} required label={labels[k]} options={['서비스 이용', '입점·제휴', '배송·반품', '기타']} />
          </div>
        ) : fieldChoices[k] ? (
          <div key={k} className="field">
            <span>
              {labels[k]}
              {k === 'field' && <small> · 여러 개 선택 가능</small>}
            </span>
            <Chips name={k} required label={labels[k]} options={fieldChoices[k]} multiple={k === 'field'} />
          </div>
        ) : (
          <label key={k}>
            {labels[k]}
            {k === 'message' ? (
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
        ),
      )}
      {kind === 'creator' && <Referral join={join} />}
      {method ? (
        <Terms d={d} />
      ) : (
        <>
          <details>
            <summary>개인정보 수집·이용 안내</summary>
            <p>{d.config.docs[1]}</p>
          </details>
          <label className="check">
            <input required type="checkbox" />
            {signup && d.user ? '신청 정보를 심사에 쓰는 데 동의합니다 (필수)' : '개인정보 수집 및 이용에 동의합니다 (필수)'}
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="btn primary submit" disabled={busy}>
        {ask
          ? '문의 접수하기'
          : method
            ? method.name + '으로 가입 계속하기'
            : signup && d.user
              ? '신청서 제출하고 가입 마치기'
              : '신청서 제출하기'}
        <ArrowRight size={18} />
      </button>
    </form>
  )
}
function App({ data: original }: { data: PublicData }) {
  const [state, update] = useState(original),
    // 알림의 '상담 답변'에서 /?help=list로 들어오면 문의하기의 내 상담 목록을 바로 엽니다.
    [panel, set] = useState(query.get('help') === 'list' ? '문의하기' : ''),
    [selected, select] = useState<Selection>(),
    [menu, toggle] = useState(false)
  const preview = path === '/preview' && original.user?.role === 'admin'
  const menuButton = useRef<HTMLButtonElement>(null)
  const dropdown = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const outside = (event: Event) => {
      const target = event.target as Node
      if (!menuButton.current?.contains(target) && !dropdown.current?.contains(target)) toggle(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        toggle(false)
        menuButton.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [menu])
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
    if (!standalonePreview) {
      addEventListener('message', receive)
      window.parent.postMessage('ready', location.origin)
    }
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
    // 로그인하지 않은 방문자의 파트너 신청은 회원가입 페이지에서 진행합니다.
    if (!d.user && Object.keys(apply).includes(p)) {
      location.assign('/signup?type=' + p)
      return
    }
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
  if (!isPage(path))
    return (
      <AuthLayout>
        <h2>페이지를 찾을 수 없습니다</h2>
        <p>주소가 바뀌었거나 잘못 입력되었습니다. 주소를 다시 확인해 주세요.</p>
        <a className="btn primary" href="/dashboard">{u ? '대시보드로 가기' : '로그인하기'}</a>
      </AuthLayout>
    )
  if (path === '/signup') return <Signup data={d} />
  if (path === '/reset')
    return (
      <AuthLayout>
        <Reset />
      </AuthLayout>
    )
  if (path === '/welcome')
    return (
      <AuthLayout>
        <Welcome d={d} />
      </AuthLayout>
    )
  if (path === '/login' || (path === '/dashboard' && !u)) return <Login data={d} />
  if (path === '/dashboard' && u) {
    if (u.role === 'guest') {
      const pending = u.application
      const retry = pending && ['보완 요청', '보류'].includes(pending.status)
      return (
        <div className="pending">
          <Logo />
          <h2>{!pending ? '파트너 신청' : retry ? '신청 정보 확인' : '파트너 승인 대기'}</h2>
          {d.alerts.map((a, i) => (
            <p key={i}>{a.replace(/^(brand|agency|creator)/, (k) => (roles as Row)[k])}</p>
          ))}
          {retry && pending.note && <p>관리자 안내: {pending.note}</p>}
          {/* 계정만 만들고 신청서를 내지 않은 경우 이어서 작성합니다. */}
          {retry && <a className="btn" href={'/signup?type=' + pending.kind}>신청서 다시 작성</a>}
          {!pending && (
            <div className="stack">
              <p>계정은 만들어졌습니다. 파트너 신청서를 내면 최고 관리자가 확인한 뒤 승인합니다.</p>
              {signupTypes.map(([k, , title]) => (
                <a key={k} className="btn" href={'/signup?type=' + k}>
                  {title} 신청서 작성
                </a>
              ))}
            </div>
          )}
          <a className="btn primary" href="/">
            파트너 모집 보기
          </a>
          <button onClick={logout}>로그아웃</button>
        </div>
      )
    }
    return (
      <Suspense fallback={null}>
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
          <button ref={menuButton} className="hamb" aria-label="메뉴" aria-expanded={menu} aria-controls={menu ? 'public-menu' : undefined} onClick={() => toggle(!menu)}>
            {menu ? <X /> : <Menu />}
          </button>
        </div>
        {menu && (
          <div className="dropdown" ref={dropdown} id="public-menu">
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
          initial={query.get('help') === 'list' ? 'list' : 'menu'}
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
            ) : panel === '크리에이터 순위' ? (
              <PublicRanking d={d} />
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
  .then((data) => {
    if (standalonePreview) {
      const draft = sessionStorage.getItem('site-preview')
      sessionStorage.removeItem('site-preview')
      if (!draft || data.user?.role !== 'admin') {
        root.render(<p role="alert">사이트 관리에서 미리보기를 다시 열어 주세요.</p>)
        return
      }
      data.config = JSON.parse(draft)
    }
    root.render(<App data={data} />)
  })
  .catch(() => root.render(
    <main className="pending">
      <Logo />
      <h2>페이지를 불러오지 못했습니다</h2>
      <p role="alert">연결을 확인한 뒤 다시 시도해 주세요.</p>
      <button className="btn primary" onClick={() => location.reload()}>다시 불러오기</button>
    </main>,
  ))
import './media.css'
import './spaces.css'
import './studio.css'
import './subpages.css'
import './share.css'
