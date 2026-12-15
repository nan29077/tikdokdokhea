// 회원가입·계정 관리 화면 조각: 약관 동의, 이메일 가입, 비밀번호 재설정, 계정 전달(에이전시 등록 크리에이터),
// 링크 복사·카카오톡 공유, 계정 설정(비밀번호, 로그인 수단, TikTok 연동, 탈퇴).
import { useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, BadgeCheck, CheckCircle, Link2, Link as LinkIcon } from 'lucide-react'
import { api } from './shared'
import type { PublicData, Row } from './catalog'
import { Chips, Picker, confirmBox } from './ui'
import './account.css'

const message = (e: unknown) => String((e as Error)?.message || e).replace(/^Error: /, '')
const passwordProblem = (p: string, confirm?: string) =>
  p.length < 8 || !/[A-Za-z]/.test(p) || !/\d/.test(p)
    ? '비밀번호는 영문과 숫자를 포함해 8자 이상 입력해 주세요.'
    : confirm !== undefined && p !== confirm
      ? '비밀번호 확인이 일치하지 않습니다.'
      : ''

/** 링크 복사와 카카오톡 공유. 카카오 앱 키 없이 휴대폰은 공유 창에서 카카오톡을 고르고, PC는 복사해 붙여 넣습니다. */
export function ShareLink({ url, title, text, note }: { url: string; title: string; text: string; note?: ReactNode }) {
  const [status, say] = useState('')
  const copy = async (done = '링크를 복사했습니다.') => {
    try {
      await navigator.clipboard.writeText(url)
      say(done)
    } catch {
      say('복사하지 못했습니다. 주소를 길게 눌러 직접 복사해 주세요.')
    }
  }
  const native = async () => {
    try {
      await navigator.share({ title, text, url })
      return true
    } catch (e) {
      return e instanceof DOMException && e.name === 'AbortError'
    }
  }
  return (
    <div className="shareLink joinLink">
      {note && <p>{note}</p>}
      <input readOnly aria-label={title} value={url} onFocus={(e) => e.currentTarget.select()} />
      <div className="shareButtons">
        <button type="button" onClick={() => copy()}>
          링크 복사
        </button>
        <button
          type="button"
          className="kakao"
          onClick={async () => {
            if (typeof navigator.share === 'function' && (await native())) return
            await copy('링크를 복사했습니다. 카카오톡 대화방에 붙여 넣어 주세요.')
          }}
        >
          카카오톡 공유
        </button>
      </div>
      <p role="status">{status}</p>
    </div>
  )
}

/** 약관 동의. 필수 3개와 선택 1개, 전체 동의. 이름은 agree.terms 처럼 폼에 실립니다. */
export function Terms({ d, onChange }: { d: PublicData; onChange?: (all: boolean) => void }) {
  const items: [string, string, boolean, string?][] = [
    ['terms', '이용약관 동의', true, d.config.docs[0]],
    ['privacy', '개인정보 수집·이용 동의', true, d.config.docs[1]],
    ['age', '만 14세 이상입니다', true],
    ['marketing', '이벤트·혜택 알림 수신 동의', false],
  ]
  const [checked, set] = useState<Record<string, boolean>>({})
  const all = items.every(([k]) => checked[k])
  const update = (next: Record<string, boolean>) => {
    set(next)
    onChange?.(items.filter(([, , req]) => req).every(([k]) => next[k]))
  }
  return (
    <fieldset className="terms">
      <legend>약관 동의</legend>
      <label className="check all">
        <input type="checkbox" checked={all} onChange={(e) => update(Object.fromEntries(items.map(([k]) => [k, e.target.checked])))} />
        전체 동의 <small>(선택 항목 포함)</small>
      </label>
      {items.map(([k, label, required, doc]) => (
        <div key={k} className="termRow">
          <label className="check">
            <input
              type="checkbox"
              name={'agree.' + k}
              required={required}
              checked={!!checked[k]}
              onChange={(e) => update({ ...checked, [k]: e.target.checked })}
            />
            {label} <small>({required ? '필수' : '선택'})</small>
          </label>
          {doc && (
            <details>
              <summary>보기</summary>
              <p className="document">{doc}</p>
            </details>
          )}
        </div>
      ))}
    </fieldset>
  )
}
/** 폼 값에서 agree.* 항목을 묶습니다. */
export function readAgree(form: HTMLFormElement) {
  const f = new FormData(form)
  return Object.fromEntries(['terms', 'privacy', 'age', 'marketing'].map((k) => [k, f.get('agree.' + k) === 'on']))
}

/** 회원가입 1단계: 이메일 계정 만들기. 성공하면 로그인된 상태로 신청서 단계로 넘어갑니다. */
export function EmailSignup({ d, done }: { d: PublicData; done: () => void }) {
  const [email, type] = useState(''),
    [state, setState] = useState<'' | 'checking' | 'ok' | 'taken' | 'invalid'>(''),
    [error, setError] = useState(''),
    [busy, wait] = useState(false)
  useEffect(() => {
    setState('')
    if (!email.includes('@')) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setState('checking')
      fetch('/api/signup/email?email=' + encodeURIComponent(email.trim()), { signal: controller.signal })
        .then((r) => {
          if (!r.ok) throw Error()
          return r.json()
        })
        .then((x) => {
          if (!controller.signal.aborted) setState(!x.valid ? 'invalid' : x.available ? 'ok' : 'taken')
        })
        .catch(() => { if (!controller.signal.aborted) setState('') })
    }, 350)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [email])
  return (
    <form
      className="stack emailSignup"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
        const problem = state === 'taken' ? '이미 가입된 이메일입니다. 로그인해 주세요.' : passwordProblem(f.password, f.confirm)
        setError(problem)
        if (problem) return
        wait(true)
        try {
          await api('signup', { email: email.trim(), password: f.password, confirm: f.confirm, agree: readAgree(e.currentTarget) })
          done()
        } catch (err) {
          setError(message(err))
        } finally {
          wait(false)
        }
      }}
    >
      <label>
        이메일
        <input name="email" type="email" required autoComplete="email" maxLength={120} placeholder="name@example.com" value={email} onChange={(e) => type(e.target.value)} />
        <small className={'emailState ' + state}>
          {state === 'checking'
            ? '확인 중…'
            : state === 'ok'
              ? '사용할 수 있는 이메일입니다.'
              : state === 'taken'
                ? '이미 가입된 이메일입니다. 로그인하거나 비밀번호 찾기를 이용해 주세요.'
                : state === 'invalid'
                  ? '이메일 형식을 확인해 주세요.'
                  : ''}
        </small>
      </label>
      <label>
        비밀번호
        <input name="password" type="password" required autoComplete="new-password" minLength={8} maxLength={72} placeholder="영문·숫자 포함 8자 이상" />
      </label>
      <label>
        비밀번호 확인
        <input name="confirm" type="password" required autoComplete="new-password" maxLength={72} />
      </label>
      <Terms d={d} />
      {error && <p role="alert">{error}</p>}
      <button className="btn primary" disabled={busy || state === 'taken'}>
        계정 만들고 신청 정보 입력
        <ArrowRight size={18} />
      </button>
    </form>
  )
}

/** 로그인 화면의 비밀번호 찾기. 메일을 보내지 않으므로 관리자에게 재설정 링크를 요청합니다. */
export function Forgot() {
  const [open, toggle] = useState(false),
    [sent, send] = useState(false),
    [error, setError] = useState('')
  if (!open)
    return (
      <button type="button" className="textButton" onClick={() => toggle(true)}>
        비밀번호를 잊으셨나요?
      </button>
    )
  if (sent)
    return <p className="forgotDone">요청을 접수했습니다. 관리자가 확인한 뒤 연락처로 재설정 링크를 보내 드립니다.</p>
  return (
    <form
      className="stack forgot"
      onSubmit={async (e) => {
        e.preventDefault()
        try {
          await api('forgot', Object.fromEntries(new FormData(e.currentTarget)))
          send(true)
        } catch (err) {
          setError(message(err))
        }
      }}
    >
      <p>가입한 이메일을 입력하면 관리자에게 재설정 요청이 전달됩니다. 관리자가 만든 재설정 링크를 카카오톡이나 문자로 받게 됩니다.</p>
      <input name="email" type="email" required placeholder="가입한 이메일" aria-label="가입한 이메일" />
      {error && <p role="alert">{error}</p>}
      <button className="btn">재설정 요청</button>
    </form>
  )
}

/** /reset?token= 비밀번호 재설정 */
export function Reset() {
  const t = new URLSearchParams(location.search).get('token') || ''
  const [info, set] = useState<Row>(),
    [error, setError] = useState(''),
    [done, finish] = useState(false)
  useEffect(() => {
    fetch('/api/reset?token=' + encodeURIComponent(t))
      .then(async (r) => (r.ok ? set(await r.json()) : setError((await r.json()).error)))
      .catch(() => setError('잠시 후 다시 시도해 주세요.'))
  }, [])
  if (done)
    return (
      <div className="done">
        <CheckCircle size={48} />
        <h2>비밀번호를 바꿨습니다</h2>
        <a className="btn primary" href="/dashboard">
          대시보드로 가기
        </a>
      </div>
    )
  if (!info) return <p role={error ? 'alert' : 'status'}>{error || '링크를 확인하는 중…'}</p>
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
        const problem = passwordProblem(f.password, f.confirm)
        setError(problem)
        if (problem) return
        try {
          await api('reset', { token: t, password: f.password })
          finish(true)
        } catch (err) {
          setError(message(err))
        }
      }}
    >
      <h2>새 비밀번호 설정</h2>
      <p>{info.name}님의 새 비밀번호를 입력해 주세요. 다른 기기의 로그인은 모두 끊어집니다.</p>
      <label>
        새 비밀번호
        <input name="password" type="password" required autoComplete="new-password" minLength={8} maxLength={72} />
      </label>
      <label>
        새 비밀번호 확인
        <input name="confirm" type="password" required autoComplete="new-password" maxLength={72} />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="btn primary">비밀번호 바꾸기</button>
    </form>
  )
}

const choices: Record<string, string[]> = {
  field: ['뷰티', '패션', '푸드', '리빙·인테리어', '육아·키즈', '테크·가전', '건강·운동', '여행', '반려동물', '게임·엔터'],
  experience: ['처음이에요', '1년 미만', '1~3년', '3년 이상'],
}
/** /welcome?token= 에이전시가 등록한 크리에이터 계정 받기: 정보 확인, 로그인 정보 설정, 약관·소속 동의 */
export function Welcome({ d }: { d: PublicData }) {
  const t = new URLSearchParams(location.search).get('token') || ''
  const [info, set] = useState<Row>(),
    [error, setError] = useState(''),
    [done, finish] = useState(false),
    [busy, wait] = useState(false)
  useEffect(() => {
    if (!t) return setError('계정 전달 링크가 올바르지 않아요. 에이전시에게 새 링크를 받아 주세요.')
    fetch('/api/handover?token=' + encodeURIComponent(t))
      .then(async (r) => (r.ok ? set(await r.json()) : setError((await r.json()).error)))
      .catch(() => setError('잠시 후 다시 시도해 주세요.'))
  }, [])
  if (done)
    return (
      <div className="done">
        <CheckCircle size={48} />
        <h2>계정을 받았습니다</h2>
        <p>최고 관리자가 확인하면 {info?.agency} 소속 크리에이터로 활동을 시작할 수 있어요.</p>
        <a className="btn primary" href="/dashboard">
          내 계정 보기
        </a>
      </div>
    )
  if (!info) return <p role={error ? 'alert' : 'status'}>{error || '초대 링크를 확인하는 중…'}</p>
  return (
    <form
      className="stack welcome"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
        const problem = passwordProblem(f.password, f.confirm)
        setError(problem)
        if (problem) return
        wait(true)
        try {
          await api('handover', {
            token: t,
            email: f.email,
            password: f.password,
            handle: f.handle,
            contact: f.contact,
            affiliation: f.affiliation === 'on',
            agree: readAgree(e.currentTarget),
          })
          finish(true)
        } catch (err) {
          setError(message(err))
        } finally {
          wait(false)
        }
      }}
    >
      <h2>크리에이터 계정 받기</h2>
      <p className="welcomeLead">
        <strong>{info.agency}</strong>에서 {info.name}님의 크리에이터 계정을 만들었습니다. 정보를 확인하고 로그인에 쓸 이메일과 비밀번호를
        정해 주세요.
      </p>
      <dl className="handoverInfo">
        <dt>활동명</dt>
        <dd>{info.name}</dd>
        <dt>활동 분야</dt>
        <dd>{info.field}</dd>
        <dt>라이브 경험</dt>
        <dd>{info.experience}</dd>
      </dl>
      <label>
        틱톡 계정 (@아이디)
        <input name="handle" required defaultValue={info.handle} />
      </label>
      <label>
        연락처
        <input name="contact" required minLength={5} maxLength={200} defaultValue={info.contact} />
      </label>
      <label>
        로그인 이메일
        <input name="email" type="email" required autoComplete="email" maxLength={120} />
      </label>
      <label>
        비밀번호
        <input name="password" type="password" required autoComplete="new-password" minLength={8} maxLength={72} placeholder="영문·숫자 포함 8자 이상" />
      </label>
      <label>
        비밀번호 확인
        <input name="confirm" type="password" required autoComplete="new-password" maxLength={72} />
      </label>
      <Terms d={d} />
      <label className="check">
        <input type="checkbox" name="affiliation" required />
        {info.agency} 소속으로 등록하고, 위 정보가 {info.agency}에 공유되는 데 동의합니다 (필수)
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="btn primary" disabled={busy}>
        동의하고 계정 받기
        <ArrowRight size={18} />
      </button>
      <small>링크는 {new Date(info.expires).toLocaleDateString('ko-KR')}까지 한 번만 쓸 수 있습니다.</small>
    </form>
  )
}

/** 에이전시(또는 관리자)가 하위 크리에이터를 직접 등록하는 양식. 크리에이터 신청서와 같은 항목입니다. */
export function AddCreator({ agencies, done }: { agencies?: [number, string][]; done: (link: Row) => void }) {
  const [error, setError] = useState(''),
    [busy, wait] = useState(false)
  return (
    <form
      className="stack addCreator"
      onSubmit={async (e) => {
        e.preventDefault()
        wait(true)
        try {
          done(await api('action/addCreator', Object.fromEntries(new FormData(e.currentTarget))))
        } catch (err) {
          setError(message(err))
        } finally {
          wait(false)
        }
      }}
    >
      {agencies && (
        <div className="field">
          <span>소속 MCN·에이전시</span>
          <Picker name="agency" required label="소속 MCN·에이전시" options={agencies} />
        </div>
      )}
      <label>
        활동명
        <input name="name" required maxLength={40} />
      </label>
      <label>
        틱톡 계정 (@아이디)
        <input name="handle" required placeholder="@아이디" />
      </label>
      <div className="field">
        <span>
          활동 분야 <small>· 여러 개 선택 가능</small>
        </span>
        <Chips name="field" required label="활동 분야" options={choices.field} multiple />
      </div>
      <div className="field">
        <span>라이브 경험</span>
        <Chips name="experience" required label="라이브 경험" options={choices.experience} />
      </div>
      <label>
        크리에이터 연락처
        <input name="contact" required minLength={5} maxLength={200} placeholder="전화번호 또는 이메일" />
      </label>
      <p className="hint">
        등록하면 계정 전달 링크가 만들어집니다. 크리에이터가 링크에서 로그인 정보를 정하고 약관·소속에 동의해야 최고 관리자 승인 단계로
        넘어갑니다. 링크는 7일 동안 한 번 쓸 수 있습니다.
      </p>
      {error && <p role="alert">{error}</p>}
      <button className="btn primary" disabled={busy}>
        등록하고 전달 링크 만들기
      </button>
    </form>
  )
}

/** 프로필·계정 설정 중 로그인과 보안 */
export function AccountSecurity({ u, providers }: { u: Row; providers: string[] }) {
  const [error, setError] = useState(''),
    [ok, say] = useState('')
  const linked: string[] = u.linked || []
  const names: Record<string, string> = { tiktok: 'TikTok', kakao: '카카오', naver: '네이버', google: 'Google' }
  return (
    <section className="stack accountSecurity">
      <h3>로그인·보안</h3>
      <p>
        로그인 수단 · {u.hasEmail ? '이메일' : ''}
        {linked.map((p) => ' · ' + (names[p] || p)).join('')}
        {!u.hasEmail && !linked.length && '없음'}
      </p>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          const form = e.currentTarget
          const f = Object.fromEntries(new FormData(form)) as Record<string, string>
          const problem = passwordProblem(f.password, f.confirm)
          setError(problem)
          say('')
          if (problem) return
          try {
            await api('password', f)
            form.reset()
            say(u.hasEmail ? '비밀번호를 바꿨습니다. 다른 기기의 로그인은 끊어졌습니다.' : '이메일 로그인을 추가했습니다.')
          } catch (err) {
            setError(message(err))
          }
        }}
      >
        <strong>{u.hasEmail ? '비밀번호 변경' : '이메일 로그인 추가'}</strong>
        {u.hasEmail ? (
          <label>
            현재 비밀번호
            <input name="current" type="password" required autoComplete="current-password" />
          </label>
        ) : (
          <label>
            로그인 이메일
            <input name="email" type="email" required autoComplete="email" />
          </label>
        )}
        <label>
          새 비밀번호
          <input name="password" type="password" required autoComplete="new-password" minLength={8} maxLength={72} />
        </label>
        <label>
          새 비밀번호 확인
          <input name="confirm" type="password" required autoComplete="new-password" maxLength={72} />
        </label>
        {error && <p role="alert">{error}</p>}
        {ok && <p role="status">{ok}</p>}
        <button className="solid">{u.hasEmail ? '비밀번호 변경' : '이메일 로그인 추가'}</button>
      </form>
      {providers.length > 0 && <p className="hint">소셜 로그인 연결 상태는 위에 표시됩니다. TikTok 연결은 아래 TikTok 계정에서 합니다.</p>}
      {u.role !== 'admin' && <Leave u={u} />}
    </section>
  )
}
function Leave({ u }: { u: Row }) {
  const [open, toggle] = useState(false),
    [error, setError] = useState('')
  if (!open)
    return (
      <button type="button" className="textButton danger" onClick={() => toggle(true)}>
        회원 탈퇴
      </button>
    )
  return (
    <form
      className="stack leave"
      onSubmit={async (e) => {
        e.preventDefault()
        const f = Object.fromEntries(new FormData(e.currentTarget))
        if (!(await confirmBox('탈퇴하면 로그인 수단과 프로필이 지워지고 되돌릴 수 없습니다. 주문·정산 기록은 법정 보관을 위해 이름 없이 남습니다.', '탈퇴하기', true)))
          return
        try {
          await api('leave', f)
          location.assign('/')
        } catch (err) {
          setError(message(err))
        }
      }}
    >
      <strong>회원 탈퇴</strong>
      {u.hasEmail ? (
        <label>
          비밀번호 확인
          <input name="password" type="password" required autoComplete="current-password" />
        </label>
      ) : (
        <label>
          확인을 위해 "탈퇴"를 입력해 주세요
          <input name="confirm" required />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="danger">탈퇴하기</button>
    </form>
  )
}

/** 설정 화면의 TikTok 계정: 아이디 직접 입력 또는 자동 연동(TikTok Login Kit). */
export function TikTokAccount({ official, notify }: { official?: boolean; notify: (m: string) => void }) {
  const [data, set] = useState<Row>(),
    [handle, edit] = useState('')
  const load = (r: Row) => {
    set(r)
    edit(r.account?.handle ? '@' + r.account.handle : '')
  }
  useEffect(() => {
    api('tiktok').then(load).catch((e) => notify(message(e)))
  }, [])
  if (!data) return null
  const a = data.account
  const live = official ?? data.official
  return (
    <section className="stack tiktokAccount">
      <h3>
        TikTok 계정{' '}
        {a?.verified ? (
          <mark className="ok">
            <BadgeCheck size={14} /> 연동됨
          </mark>
        ) : a?.handle && !a.suggested ? (
          <mark>아이디 등록 · 미인증</mark>
        ) : (
          <mark>미연동</mark>
        )}
      </h3>
      <div className="linkWays">
        <div>
          <strong>
            <Link2 size={16} /> 자동 연동
          </strong>
          <p>TikTok에 로그인해 허용하면 공식 아이디가 확인되고 최근 숏폼을 불러올 수 있습니다.</p>
          {live ? (
            <a className="btn primary" href="/auth/tiktok?link=1">
              {data.identity ? 'TikTok 다시 연동' : 'TikTok 자동 연동'}
            </a>
          ) : (
            <>
              <button type="button" className="btn" disabled>
                TikTok 자동 연동
              </button>
              <small>TikTok 개발자 앱 심사가 끝나면 켜집니다. 지금은 아이디를 직접 입력해 주세요.</small>
            </>
          )}
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            try {
              load(await api('tiktok/handle', { handle }))
              notify('틱톡 아이디를 저장했습니다. 최고 관리자 확인 후 인증으로 표시됩니다.')
            } catch (err) {
              notify(message(err))
            }
          }}
        >
          <strong>
            <LinkIcon size={16} /> 아이디 직접 입력
          </strong>
          <p>{a?.verified ? '연동된 계정입니다. 바꾸려면 자동 연동을 다시 해 주세요.' : '저장하면 미인증으로 표시되고, 최고 관리자가 확인하거나 자동 연동하면 인증으로 바뀝니다.'}</p>
          <div className="tkRow">
            <input aria-label="틱톡 아이디" placeholder="@아이디" value={handle} onChange={(e) => edit(e.target.value)} disabled={!!a?.verified} required />
            {!a?.verified && <button className="solid">저장</button>}
          </div>
        </form>
      </div>
    </section>
  )
}
