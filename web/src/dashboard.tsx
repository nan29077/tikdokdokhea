import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Menu,
  X,
  ArrowUpRight,
  Home,
  LogOut,
  ChevronRight,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Search,
  LayoutDashboard,
  Settings,
  Package,
  Users,
  Radio,
  Wallet,
  ClipboardList,
  Truck,
  BookOpen,
  Link,
  UserCircle,
  History,
  Handshake,
  Inbox,
  Store,
  Megaphone,
  Upload,
  BadgeCheck,
  UserPlus,
  FileSignature,
  UserSearch,
  ShieldAlert,
  Percent,
  BarChart3,
  Trophy,
  CreditCard,
  MessageSquareText,
  ContactRound,
  Sparkles,
  SlidersHorizontal,
  DoorOpen,
  KeyRound,
  Receipt,
  Bell,
  Download,
  BellRing,
} from 'lucide-react'
import { api, ApiError, avatar, errorText, labels, Logo, logout, Modal, money, thumbnail } from './shared'
import { type PublicData, type Row, roles, statuses } from './catalog'
import { Editor, ImageField } from './editor'
import { SupportDesk } from './SupportDesk'
import { TikTokPanel } from './tiktok'
import './dashboard.css'
import './navigation.css'
import './dashboard-mobile.css'
import './referral.css'
import './extras.css'
import { Picker, noticeBox } from './ui'
import { AccountSecurity, AddCreator, ShareLink, TikTokAccount } from './account'
import { Badge, Creators, Imports, Shops, Tap, type Kit } from './partner'
import { Fees, Leads, Links, Violations } from './cap'
import { Billing, Board, BriefBlock, categoryOptions, pricingFields, pricingText, Ranking, Recommend, SampleRules, Templates, TemplateShare } from './growth'
import { FeeSettings } from './fees'
import { DashboardHome } from './AdminHome'
import { AccountOperations, accountHref } from './AccountOperations'
import { accountRoles, scopeAccount, scopePages } from './accountScope'
import { MatchDesk } from './MatchDesk'
import { partnerTasks } from './RolePanels'
import { AdCodes, OpenDeals } from './open'
import { Tax } from './tax'
import { LiveCalendar } from './LiveCalendar'
import { download } from './csv'
import { NoticeSettings, Notices } from './notices'
import { adminTasks, koreanTime, needsSettlement, orderDay, orderStages, periodItems } from './adminStats'
const pages: Record<string, [string, typeof Menu]> = {
  home: ['운영 현황', LayoutDashboard],
  operations: ['계정별 운영 현황', ContactRound],
  matches: ['추천·제휴 요청', Sparkles],
  apply: ['모집 신청', ClipboardList],
  ask: ['문의 관리', Inbox],
  people: ['파트너 관리', Users],
  team: ['소속 크리에이터·초대', Users],
  products: ['상품·옵션·재고', Package],
  offers: ['지정 제휴', Handshake],
  tap: ['TAP 캠페인', Megaphone],
  tapOffers: ['TAP 연결 제휴', Handshake],
  links: ['소속 계약 (CAP)', FileSignature],
  leads: ['영입 리드', UserSearch],
  violations: ['위반 기록', ShieldAlert],
  fees: ['관리 수수료 정산', Percent],
  board: ['소속 성과 보드', BarChart3],
  ranking: ['순위·챌린지', Trophy],
  billing: ['고정비 청구·결제', CreditCard],
  feeset: ['수수료 관리', SlidersHorizontal],
  templates: ['메시지 템플릿', MessageSquareText],
  open: ['오픈 제휴', DoorOpen],
  adcodes: ['광고 코드', KeyRound],
  tax: ['세금·정산 명세서', Receipt],
  notices: ['알림함', Bell],
  noticeset: ['알림 문구 관리', BellRing],
  creators: ['틱톡 인증·제휴 자격', BadgeCheck],
  shops: ['샵 위임·계약', Store],
  imports: ['주문 자료 업로드', Upload],
  training: ['샘플·교육·리허설', BookOpen],
  live: ['라이브·숏폼', Radio],
  orders: ['주문·배송·반품', Truck],
  money: ['판매 성과·정산', Wallet],
  connect: ['TikTok 연동', Link],
  site: ['사이트 관리', Settings],
  logs: ['운영 이력', History],
  profile: ['프로필·계정 설정', UserCircle],
}
// 왼쪽 메뉴는 1차 그룹 제목 아래 2차 메뉴를 둡니다. 제목이 빈 그룹은 제목 없이 표시합니다.
const groups: Record<string, [string, string[]][]> = {
  admin: [
    ['', ['home']],
    ['회원·상담', ['operations', 'apply', 'people', 'creators', 'ask', 'templates']],
    ['TSP · 상점 운영', ['shops', 'products', 'connect']],
    ['TAP · 파트너 캠페인', ['tap', 'tapOffers']],
    ['제휴·샘플 관리', ['matches','offers', 'open', 'adcodes', 'training']],
    ['CAP · 소속 관리', ['leads', 'links', 'board', 'violations']],
    ['방송·성장', ['live', 'ranking']],
    ['주문·배송', ['orders', 'imports']],
    ['매출·정산', ['money', 'fees', 'billing', 'tax', 'feeset']],
    ['사이트·운영', ['site', 'noticeset', 'logs']],
    ['내 계정', ['notices', 'profile']],
  ],
  brand: [
    ['', ['home']],
    ['상점·상품', ['shops','products']],
    ['셀러·제휴', ['matches','offers','open','adcodes','tap','training']],
    ['방송·성장', ['live','ranking']],
    ['주문·매출', ['orders', 'money', 'billing', 'tax']],
    ['내 계정', ['notices', 'profile']],
  ],
  agency: [
    ['', ['home']],
    ['셀러 영입·소통', ['team','leads','templates']],
    ['CAP · 계약·자격', ['links','creators','violations']],
    ['상품·제휴', ['matches','products','offers','open','adcodes','tap','training']],
    ['방송·성과', ['live','board','ranking']],
    ['매출·정산', ['money', 'fees', 'billing', 'tax', 'feeset']],
    ['내 계정', ['notices', 'profile']],
  ],
  creator: [
    ['', ['home']],
    ['상품·제휴', ['matches','offers','open','adcodes','tap','products']],
    ['콘텐츠·방송', ['training','live','ranking']],
    ['수익·정산', ['money', 'fees', 'billing', 'tax']],
    ['소속·계정', ['links','connect','notices','profile']],
  ],
}
const nav: Record<string, string[]> = Object.fromEntries(
  Object.entries(groups).map(([r, g]) => [r, g.flatMap(([, keys]) => keys)]),
)
// 화면 안에서 처리하는 기능도 메뉴 검색으로 찾을 수 있게 한다.
const keywords: Record<string, string> = {
  home: '대시보드 통계',
  operations: '통합 관리 계정별 셀러 에이전시 브랜드',
  matches: '셀러 추천 상품 매칭 제휴 신청 검토',
  team: '셀러 등록 초대',
  apply: '가입 승인 입점',
  people: '브랜드 MCN 에이전시 크리에이터 셀러 쇼룸 초대 직접 등록 비밀번호 재설정',
  creators: 'TikTok 계정 인증 팔로워',
  ask: 'FAQ 챗봇 답변 비밀번호 찾기',
  templates: '섭외 카카오톡 공유',
  shops: '브랜드 계약 권한 위임 TSP',
  products: 'SKU 검토 공급가 판매가',
  connect: '틱톡 게시물 로그인 동기화',
  tap: '상품 심사 승인',
  tapOffers: '콘텐츠 검수 브리프 Shop 확인',
  offers: '상품별 추천 크리에이터 제안 콘텐츠 검수 브리프 Shop 확인',
  training: 'TAP 샘플 자동 승인 규칙 발송',
  links: 'MCN 승인 일괄 연장 만료 직속 소속 해제 탈퇴 이적',
  board: 'MCN 매출',
  live: 'LIVE 방송 편성 공개 숏폼 커머스',
  imports: 'CSV TSP',
  fees: 'CAP CSV 정산 이상 알림 수령 확인 이의 제기',
  money: '커미션 판매액',
  billing: '환불 입금 지급',
  feeset: '결제사 PG 환불 규칙 기본값 셀러',
  site: '메인 디자인 테마 게시 약관 회사 정보',
  logs: '기록 로그',
  open: '공개 제휴 자유 신청 공개 수수료율 자동 승인',
  adcodes: '스파크 애즈 Spark Ads 광고 승인 코드 만료',
  tax: '세금계산서 원천징수 3.3% 사업자 정산 명세서 홈택스 지급',
  notices: '알림 카카오 알림톡 수신',
  noticeset: '알림톡 템플릿 문구 카카오',
}
const growthMenus = new Set(['matches','templates', 'offers', 'tapOffers', 'training', 'links', 'board', 'ranking', 'fees'])
const normalizeMenu = (value: string) => value.toLowerCase().replace(/[\s·()]/g, '')

function DashboardMenu({ role, page, tasks, item }: {
  role: string
  page: string
  tasks: ReturnType<typeof adminTasks>
  item: (key: string, count?: number) => ReactNode
}) {
  const [query, search] = useState('')
  const [folded, fold] = useState<string[]>([])
  const term = normalizeMenu(query)
  const titles = groups[role].map(([title]) => title).filter(Boolean)
  const counts: Record<string, number> = {}
  for (const task of tasks) counts[task.key] = (counts[task.key] || 0) + task.count
  useEffect(() => {
    search('')
    const active = groups[role].find(([, keys]) => keys.includes(page))
    if (active) fold((prev) => prev.filter((title) => title !== active[0]))
  }, [page, role])
  const matches = groups[role].map(([title, keys]) => ({
    title,
    keys: keys.filter((key) => {
      const growth = growthMenus.has(key) ? 'SaaS 성장 기능' : ''
      return normalizeMenu([title, pageName(key,role), keywords[key], growth].join(' ')).includes(term)
    }),
  })).filter(({ keys }) => keys.length)
  const allFolded = folded.length === titles.length
  return (
    <>
      <div className="menuTools">
        <label><Search size={16} /><input aria-label={role==='admin'?'관리 메뉴 검색':'메뉴 검색'} placeholder="메뉴·기능 검색" value={query}
          onChange={(e) => search(e.target.value)} onKeyDown={(e) => {
            if (e.key === 'Escape' && query) {
              e.stopPropagation()
              search('')
            }
          }} /></label>
        {query ? <button aria-label="검색 지우기" onClick={() => search('')}><X size={18} /></button> :
          <button aria-label={allFolded ? '메뉴 모두 펼치기' : '메뉴 모두 접기'} title={allFolded ? '모두 펼치기' : '모두 접기'}
            onClick={() => fold(allFolded ? [] : titles)}>
            {allFolded ? <ChevronsUpDown size={18} /> : <ChevronsDownUp size={18} />}
          </button>}
      </div>
      <nav className="adminMenu" aria-label="운영 메뉴" onClick={(e) => {
        if ((e.target as Element).closest('a')) search('')
      }}>
        {matches.map(({ title, keys }) => {
          const open = !!term || !folded.includes(title)
          const count = keys.reduce((sum, key) => sum + (counts[key] || 0), 0)
          return (
            <div key={title} className="menuGroup" role="group" aria-label={title || undefined}>
              {title && (term ? <h2>{title}</h2> :
                <button aria-expanded={open} className={keys.includes(page) ? 'currentGroup' : ''}
                  onClick={() => fold(open ? [...folded, title] : folded.filter((t) => t !== title))}>
                  {title}{!open && count > 0 && <span>{count}</span>}<ChevronDown size={15} />
                </button>)}
              {open && keys.map((k) => item(k, counts[k]))}
            </div>
          )
        })}
        {!matches.length && <p role="status">일치하는 메뉴가 없습니다.</p>}
      </nav>
    </>
  )
}
// MCN과 크리에이터는 상품을 조회만 하므로 이름을 따로 씁니다.
const pageName = (k: string, role: string) =>
  k === 'training' && role === 'brand' ? '샘플 발송·콘텐츠 검수'
    : k === 'matches' && role === 'creator' ? '추천 상품·제휴 요청'
    : k === 'offers' && ['agency','creator'].includes(role) ? '제휴 제안·브리프'
    : k === 'ranking' && role === 'brand' ? '셀러 순위·챌린지'
    : k === 'tax' && role === 'brand' ? '세금계산서 내역'
    : k === 'tax' && role !== 'admin' ? '정산 명세서·세금'
    : k === 'products' && ['agency', 'creator'].includes(role)
    ? '제휴 상품'
    : role === 'creator' && k === 'links'
      ? '소속 계약'
      : role === 'creator' && k === 'fees'
        ? '관리 수수료'
        : role === 'creator' && k === 'billing'
          ? '고정비 정산'
          : role === 'agency' && k === 'feeset'
            ? '소속 셀러 수수료'
            : pages[k][0]
type Options = (string | [string | number, string])[]
type Field = [string, string, (string | Options)?, any?]
type Task = { name: string; action: string; base: Row; fields: Field[] }
function DialogForm({
  task,
  close,
  submit,
}: {
  task: Task
  close: () => void
  submit: (b: Row) => Promise<void>
}) {
  const [img, set] = useState(task.base.image || ''),
    [busy, wait] = useState(false),
    [err, error] = useState('')
  const [choices, choose] = useState<Row>(() =>
    Object.fromEntries(task.fields.map(([key, , , value]) => [key, value ?? task.base[key]])),
  )
  const missing = task.fields.find(([, , type]) => Array.isArray(type) && !type.length)
  const business = task.action === 'taxProfile' && choices.kind !== '개인'
  return (
    <Modal title={task.name} close={close}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy || missing) return
          const data: Row = Object.fromEntries(new FormData(e.currentTarget))
          for (const [k, , t] of task.fields) {
            if (t === 'checkbox') data[k] = !!data[k]
            if (t === 'image') data[k] = img
          }
          wait(true)
          try {
            await submit({ ...task.base, ...data })
            close()
          } catch (e) {
            error(errorText(e))
          } finally {
            wait(false)
          }
        }}
      >
        {task.action==='onAir'&&task.base.status==='방송 중'&&<p>실제 방송을 시작한 뒤 링크를 확인하거나 공유 주소를 입력해 주세요. 확인을 누르면 메인에 방송 중으로 표시됩니다.</p>}
        {task.fields.map(([k, n, t = 'text', v]) => {
          const value = v ?? task.base[k] ?? ''
          const requiredForBusiness = business && ['biz_no', 'rep', 'address', 'email'].includes(k)
          const conditional = requiredForBusiness || (k === 'auth_expires' && choices.auth_status === '활성') ||
            (k === 'content' && task.action === 'sample' && choices.status === '콘텐츠 제출')
          const optional = !conditional && n.includes('선택')
          if (k === 'fixed_fee' && choices.pricing === '커미션형') return null
          return t === 'image' ? (
            <ImageField key={k} value={img} label={n} onChange={set} />
          ) : Array.isArray(t) ? (
            <div key={k} className="field">
              <span>{n}</span>
              <Picker
                name={k}
                required={!t.some(option=>Array.isArray(option) && option[0]==='')}
                label={n}
                options={t}
                onChange={(next) => choose((prev) => ({ ...prev, [k]: next }))}
                defaultValue={value === '' ? undefined : value}
                placeholder="먼저 연결할 자료를 등록하세요"
              />
            </div>
          ) : (
            <label key={k} className={t === 'checkbox' ? 'check' : ''}>
              {conditional ? n.split(' (')[0] + ' (필수)' : n}
              {t === 'checkbox' ? (
                <input name={k} type={t} defaultChecked={!!value} />
              ) : t === 'textarea' ? (
                <textarea name={k} required={!optional} rows={4} defaultValue={value} />
              ) : (
                <input
                  type={t}
                  required={!optional}
                  name={k}
                  min={t === 'number' ? (k === 'fixed_fee' || k === 'qty' ? 1 : 0) : undefined}
                  step={k !== 'fixed_fee' && /rate|fee/.test(k) ? 0.01 : undefined}
                  defaultValue={value}
                />
              )}
            </label>
          )
        })}
        {!task.fields.length && <p>{task.name} 작업을 진행하시겠어요?</p>}
        {err && <p role="alert">{err}</p>}
        {missing && <p role="alert">{missing[1]} 항목에서 선택할 자료가 없습니다. 먼저 관련 자료를 등록해 주세요.</p>}
        <button className="btn primary" disabled={busy || !!missing}>
          {busy ? '처리 중…' : '확인'}
        </button>
      </form>
    </Modal>
  )
}
function List({
  data,
  render,
  details,
  tag = 'status',
  tools,
}: {
  data: Row[]
  /** 검색·필터로 좁힌 목록 전체를 받아 목록 위에 표시할 버튼 */
  tools?: (rows: Row[]) => ReactNode
  render: (r: Row) => ReactNode
  details?: (r: Row) => ReactNode
  tag?: string
}) {
  const [q, search] = useState(''),
    [n, count] = useState(10),
    [filter, choose] = useState('')
  const opts = [...new Set(data.map((r) => r[tag]).filter(Boolean))]
  const active = opts.includes(filter) ? filter : ''
  useEffect(() => {
    if (filter && !active) choose('')
  }, [filter, active])
  const term = q.trim().toLowerCase()
  const filtered = data.filter(
    (r) => (!active || r[tag] === active) && (!term || JSON.stringify(r).toLowerCase().includes(term)),
  )
  return (
    <div className="records">
      <div className="toolbar">
        <Search size={17} />
        <input
          placeholder="목록 검색"
          aria-label="목록 검색"
          type="search"
          value={q}
          onChange={(e) => { search(e.target.value); count(10) }}
        />
        {!!opts.length && (
          <Picker
            className="compact listFilter"
            label="필터"
            value={active}
            onChange={(v) => { choose(v); count(10) }}
            options={[['', '전체'], ...opts.map((o): [string, string] => [o, (roles as Row)[o] || o])]}
          />
        )}
        <small aria-live="polite">{filtered.length}건</small>
        {tools?.(filtered)}
      </div>
      {filtered.slice(0, n).map((r) => (
        <details className="record" key={r.id}>
          <summary>
            {render(r)}
            <ChevronRight size={17} />
          </summary>
          <div className="recordBody">{details ? details(r) : '상세 정보 없음'}</div>
        </details>
      ))}
      {!filtered.length && (term || active ? (
        <div className="noData">
          <p>검색 조건에 맞는 내역이 없습니다.</p>
          <button onClick={() => { search(''); choose(''); count(10) }}>검색 조건 초기화</button>
        </div>
      ) : <p className="noData">표시할 내역이 없습니다.</p>)}
      {filtered.length > n && <button onClick={() => count(n + 10)}>더 보기</button>}
    </div>
  )
}
// MCN·에이전시 가입 링크: 추천 코드가 고정된 크리에이터 신청 주소를 복사하거나 공유합니다.
function JoinLink({ code, name }: { code?: string; name: string }) {
  const [status, say] = useState('')
  if (!code)
    return (
      <section className="joinLink">
        <h3>크리에이터 가입 링크</h3>
        <p>추천 코드가 아직 없습니다. 관리자 승인과 함께 자동으로 부여되며, 새로고침하면 가입 링크가 보입니다.</p>
      </section>
    )
  const url = location.origin + '/signup?join=' + encodeURIComponent(code)
  const text = name + '의 추천으로 TikTok똑해 크리에이터에 참여하세요.'
  const copy = async (done = '가입 링크를 복사했습니다.') => {
    try {
      await navigator.clipboard.writeText(url)
      say(done)
    } catch {
      say('복사하지 못했습니다. 주소를 길게 눌러 직접 복사해 주세요.')
    }
  }
  const native = async () => {
    try {
      await navigator.share({ title: 'TikTok똑해 크리에이터 가입', text, url })
      return true
    } catch (e) {
      return e instanceof DOMException && e.name === 'AbortError'
    }
  }
  return (
    <section className="joinLink">
      <h3>
        <Link size={18} /> 크리에이터 가입 링크
      </h3>
      <p>
        추천 코드 <span className="code">{code}</span> · 이 링크로 신청하면 코드가 고정되고, 승인과 함께 {name} 소속이 됩니다.
      </p>
      <input readOnly aria-label="가입 링크" value={url} onFocus={(e) => e.currentTarget.select()} />
      <div className="shareButtons">
        <button onClick={() => copy()}>링크 복사</button>
        <button
          className="kakao"
          onClick={async () => {
            // 카카오 앱 키 없이 쓰는 방식: 휴대폰은 공유 창에서 카카오톡을 고르고, PC는 링크를 복사해 붙여 넣습니다.
            if (typeof navigator.share === 'function' && (await native())) return
            await copy('링크를 복사했습니다. 카카오톡 대화방에 붙여 넣어 주세요.')
          }}
        >
          카카오톡 공유
        </button>
        <a href={'https://twitter.com/intent/tweet?' + new URLSearchParams({ text, url })} target="_blank" rel="noopener noreferrer">
          X
        </a>
        <a href={'https://www.facebook.com/sharer/sharer.php?' + new URLSearchParams({ u: url })} target="_blank" rel="noopener noreferrer">
          페이스북
        </a>
        <a href={'https://band.us/plugin/share?' + new URLSearchParams({ body: text + ' ' + url, route: location.host })} target="_blank" rel="noopener noreferrer">
          밴드
        </a>
        {typeof navigator.share === 'function' && <button onClick={native}>다른 앱으로 공유</button>}
      </div>
      <p role="status">{status}</p>
    </section>
  )
}
// Demo only: switch to any approved account, including approved applicants and 윤슬.
function DemoAccounts({ u }: { u: Row }) {
  const [list, set] = useState<Row[]>([])
  useEffect(() => {
    api('demo/accounts').then(set).catch(() => set([]))
  }, [])
  if (!list.length) return null
  return (
    <section className="stack demoAccounts">
      <h3>시연 계정 전환</h3>
      <p>승인된 신청자와 비교용 계정까지 바로 로그인해 확인할 수 있습니다.</p>
      <div className="demoAccountList">
        {list.map((x) => (
          <button
            key={x.id}
            disabled={x.id === u.id}
            onClick={async () => {
              await api('demo', { uid: x.id })
              location.assign('/dashboard')
            }}
          >
            #{x.id} {x.name} · {(roles as Row)[x.role] || x.role}
          </button>
        ))}
      </div>
    </section>
  )
}
function Profile({ u, run, demo, d, notify }: { u: Row; run: (a: string, b: Row) => void; demo?: boolean; d: PublicData; notify: (m: string) => void }) {
  const [custom, set] = useState(u.custom || ''),
    [uploading, upload] = useState(false),
    [name, rename] = useState(u.name),
    [bio, edit] = useState(u.bio || '')
  return (
    <section className="profile stack">
      {/* 캐릭터 목록은 보여 주지 않고, 가입 때 배정된 기본 이미지와 직접 올린 이미지만 씁니다. */}
      <div className="toolbar profilePhoto">
        <img src={avatar({ ...u, custom })} alt="프로필" />
        <div>
          <label className="uploadButton">
            {uploading ? '올리는 중…' : '내 이미지 올리기'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              disabled={uploading}
              onChange={async (e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                upload(true)
                try {
                  set((await api('upload', file)).url)
                } catch (err) {
                  void noticeBox(String(err).replace(/^Error: /, ''))
                } finally {
                  upload(false)
                }
              }}
            />
          </label>
          {custom && (
            <button type="button" disabled={uploading} onClick={() => set('')}>
              기본 이미지로 복원
            </button>
          )}
          <small>JPG·PNG·WebP, 5MB 이하. 저장을 눌러야 반영됩니다.</small>
        </div>
      </div>
      <label>
        표시 이름
        <input value={name} maxLength={40} required onChange={(e) => rename(e.target.value)} />
      </label>
      <label>
        소개
        <textarea value={bio} onChange={(e) => edit(e.target.value)} />
      </label>
      {['brand','creator'].includes(u.role) && <p>이름·소개·사진을 바꿔 저장하면 쇼룸에서 잠시 내려가고, 관리자가 확인한 뒤 다시 공개합니다.</p>}
      {!name.trim() && <p role="alert">표시 이름을 입력해 주세요.</p>}
      <button className="solid" disabled={uploading || !name.trim()} onClick={() => run('profile', { name, custom, bio })}>
        프로필 저장
      </button>
      {u.role === 'creator' && <TikTokAccount official={d.providers.includes('tiktok')} notify={notify} />}
      <AccountSecurity u={u} providers={d.providers} />
      {demo && <DemoAccounts u={u} />}
    </section>
  )
}
export default function Dashboard({ d }: { d: PublicData }) {
  const u = d.user!,
    role = u.role,
    admin = role === 'admin',
    brand = role === 'brand',
    creator = role === 'creator',
    agency = role === 'agency'
  const [snapshot, set] = useState<Row>(),
    [failed, setFailed] = useState(false),
    [calendar, showCalendar] = useState(false),
    [mobile, show] = useState(false),
    [task, ask] = useState<Task>(),
    [message, notify] = useState(''),
    [shared, share] = useState<{ title: string; url: string; note: string }>(),
    [adding, add] = useState(false)
  const current = () => {
    const hash = location.hash.slice(1)
    const key = hash.split('?')[0]
    return nav[role].includes(hash) || (admin && (key==='operations'||scopePages.includes(key))) ? hash : 'home'
  }
  const [route, go] = useState(current)
  const [page, query] = route.split('?')
  const accountId = Number(new URLSearchParams(query).get('account'))
  const focus = admin && page !== 'operations' && accountId ? snapshot?.people.find((p:Row)=>p.id===accountId && accountRoles.includes(p.role) && !p.left_at) : undefined
  const data: Row | undefined = snapshot && focus ? scopeAccount(snapshot, focus) : snapshot
  const selectedMenu = useRef<HTMLAnchorElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const latest = useRef(0)
  const refresh = useCallback(async () => {
    const request = ++latest.current
    try {
      const result = await api('dashboard')
      if (request !== latest.current) return
      if (result.viewer && (result.viewer.id !== u.id || result.viewer.role !== role)) {
        location.reload()
        return
      }
      set(result)
      setFailed(false)
    } catch (e) {
      if (request !== latest.current) return
      if (e instanceof ApiError && [401, 403].includes(e.status)) location.replace('/login')
      else setFailed(true)
    }
  }, [u.id, role])
  useEffect(() => {
    if (!mobile) return
    const desktop = matchMedia('(min-width: 941px)')
    const dismiss = () => show(false)
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss()
    }
    const button = menuButton.current
    selectedMenu.current?.focus({ preventScroll: true })
    desktop.addEventListener('change', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      desktop.removeEventListener('change', dismiss)
      document.removeEventListener('keydown', escape)
      button?.focus({ preventScroll: true })
    }
  }, [mobile])
  useEffect(() => {
    if (mobile || window.matchMedia('(min-width: 941px)').matches) {
      const frame = requestAnimationFrame(() => selectedMenu.current?.scrollIntoView({ block: 'nearest' }))
      return () => cancelAnimationFrame(frame)
    }
  }, [mobile, page, !!data])
  useEffect(() => {
    const change = (event: HashChangeEvent) => {
      if (['home', 'notices'].includes(current()) || (admin && new URL(event.oldURL).hash === '#ask'))
        void refresh()
      ask(undefined)
      go(current())
      show(false)
      window.scrollTo(0, 0)
    }
    addEventListener('hashchange', change)
    void refresh()
    return () => {
      latest.current++
      removeEventListener('hashchange', change)
    }
  }, [refresh])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => notify(''), 3800)
    return () => clearTimeout(timer)
  }, [message])
  if (!data) return failed ? (
    <main className="pending">
      <Logo />
      <h2>대시보드를 불러오지 못했습니다</h2>
      <p role="alert">연결을 확인한 뒤 다시 시도해 주세요.</p>
      <button className="btn primary" onClick={() => { setFailed(false); void refresh() }}>다시 불러오기</button>
    </main>
  ) : null
  const { items, products, skus, campaigns, lives, people, invites } = data as Record<string, Row[]>
  const run = async (a: string, b: Row) => {
    if (a === 'order' && b.pick) [b.campaign, b.sku] = String(b.pick).split(':')
    if (a === 'scope') b.grants = ['상품', '재고', '주문', '배송', '정산', '제휴'].filter((k) => b[k])
    const result = await api(a === 'unlink' ? 'unlink' : 'action/' + a, b)
    if (['profile', 'publish', 'restore'].includes(a)) {
      location.reload()
      return
    }
    await refresh()
    notify(result.duplicate ? '이미 등록된 주문입니다.' : '저장했습니다.')
  }
  const save = async (a: string, b: Row) => {
    try {
      await run(a, b)
    } catch (e) {
      notify(errorText(e))
    }
  }
  const action = (name: string, a: string, base: Row, fields: Field[] = []) => (
    <button onClick={() => ask({ name, action: a, base, fields })}>{name}</button>
  )
  const options = (arr: Row[], key = 'name'): Options =>
    arr.map((x) => [x.id, '#' + x.id + ' ' + x[key] + (x.person ? ' · ' + x.person : '')])
  const userOptions = (r: string) => options(people.filter((x) => {
    if (x.role !== r) return false
    if (focus?.role === r && page !== 'people') return x.id===focus.id
    if (page==='offers' && focus?.role==='agency' && r==='creator') return x.agency===focus.id
    return true
  }))
  const offerProducts:Row[] = focus && focus.role!=='brand' ? snapshot!.products : products
  const offerSkus:Row[] = focus && focus.role!=='brand' ? snapshot!.skus : skus
  const kit: Kit = {
    u,
    data,
    action,
    List,
    userOptions,
    notify,
    refresh,
  }
  // 일회용 링크(비밀번호 재설정·계정 전달)를 만들고 복사·카카오톡 공유 창을 띄웁니다.
  const makeLink = async (a: string, b: Row, title: string, note: string) => {
    try {
      const r = await api('action/' + a, b)
      share({ title, url: location.origin + r.path, note })
      await refresh()
    } catch (e) {
      notify(String((e as Error).message || e))
    }
  }
  const handovers: Row[] = data.handovers || []
  const terms: Field[] = [
    ['cost', '공급가', 'number'],
    ['price', '판매가', 'number'],
    ['rate', '판매 수수료율 (%)', 'number'],
  ]
  const ext: Field = ['external', '외부 ID (선택)']
  const offerTerms: Field[] = [
    ['rate', '지정 제휴 수수료율 % (1~80, 선택)', 'number'],
    ['starts', '시작일 (선택)', 'date'],
    ['ends', '종료일 (선택)', 'date'],
    ['format', '콘텐츠 형식', ['영상', 'LIVE', '영상+LIVE']],
    ['sample_rule', '샘플 조건', ['무료 샘플', '첫 판매 시 환급', '샘플 없음']],
  ]
  const liveFields: Field[] = [
    ['campaign', '제휴 상품 · 크리에이터', options(campaigns.filter((x) => x.accepted && x.stage !== '종료'))],
    ['title', '방송명'],
    ['at', '방송 시간 (한국)', 'datetime-local'],
    ['status', '상태', admin?statuses:['방송 예정','하이라이트']],
    ['image', '방송 썸네일', 'image'],
    ['link', '공식 TikTok LIVE URL (선택)', 'url'],
    ['post', '게시물 숫자 ID (선택)'],
    ...(admin ? [['stream','동시 송출 HLS 재생 URL (.m3u8, 선택)','url'],['priority','노출 순서','number'],['test','시연 방송','checkbox']] as Field[] : []),
  ]
  if (admin) liveFields.push(['visible', '공개', 'checkbox'])
  // Brand and creator profiles leave the showroom after an edit until the administrator republishes them.
  const allPending = admin ? people.filter((x) => ['brand', 'creator'].includes(x.role) && !x.visible) : []
  const pending = focus ? allPending.filter(x=>x.id===focus.id) : allPending
  const tasks = admin ? adminTasks(snapshot!, allPending.length) : partnerTasks(data, role, !!u.agency)
  const sum = (k: string) => items.reduce((s, x) => s + (x[k] || 0), 0)
  const sales = items.reduce(
    (s, x) => s + (['취소', '반품'].includes(x.status) ? 0 : x.price * x.qty),
    0,
  )
  const byProduct = Object.values(
    items.reduce((acc: Record<string, Row>, x) => {
      const r = (acc[x.product] ||= { id: x.product, name: x.name, count: 0, qty: 0, sales: 0, supply: 0, estimate: 0, actual: 0, cancelled: 0 })
      if (['취소', '반품'].includes(x.status)) r.cancelled++
      else {
        r.count++
        r.qty += x.qty
        r.sales += x.price * x.qty
        r.supply += x.supply || 0
        r.estimate += x.estimate || 0
        r.actual += x.actual || 0
      }
      return acc
    }, {}),
  )
  // 커미션 공제: 주문 시점에 기록된 TikTok똑해 중개 수수료율과 소속사 관리 수수료율로 계산합니다.
  const live = items.filter((x) => !['취소', '반품'].includes(x.status))
  const cut = (k: string) => live.reduce((s, x) => s + Math.round(((x.actual ?? x.estimate ?? 0) * (x[k] || 0)) / 100), 0)
  const deduction = brand ? null : { platform: cut('platform_rate'), mgmt: cut('mgmt_rate'), base: live.reduce((s, x) => s + (x.actual ?? x.estimate ?? 0), 0) }
  const stats = (
    <div className="metrics">
      {[
        ['판매액', money(sales)],
        ['상품 / SKU', products.length + ' / ' + skus.length],
        ...(brand
          ? [
              ['위탁 공급액', money(sum('supply'))],
              ['캠페인', campaigns.length],
            ]
          : [
              ['예상 수수료', money(sum('estimate'))],
              ['확정 수수료', money(sum('actual'))],
            ]),
      ].map(([label, v]) => (
        <article key={label}>
          <small>{label}</small>
          <h2>{v}</h2>
        </article>
      ))}
    </div>
  )
  const shipping: Record<string, string[]> = {
    주문: ['배송 중', '취소'],
    '배송 중': ['배송 완료', '반품'],
    '배송 완료': ['반품'],
  }
  const orderParams = new URLSearchParams(query)
  const view = orderParams.get('view') || ''
  const days = Number(orderParams.get('days'))
  const filteredOrders = orderStages.includes(view) || view === '확정 대기'
  const inPeriod = [1, 7, 30].includes(days)
  // 지금 검색·필터로 보고 있는 주문만 내려받습니다. 역할별로 화면에 보이는 금액만 넣습니다.
  const orderCsv = (list: Row[]) => {
    const cols: [string, (x: Row) => string | number][] = [
      ['주문번호', (x) => x.external],
      ['주문일', orderDay],
      ['상태', (x) => x.status],
      ['상품', (x) => x.name],
      ['옵션', (x) => x.optionName],
      ['수량', (x) => x.qty],
      ['판매가', (x) => x.price],
      ['판매액', (x) => x.price * x.qty],
      ...((admin || brand ? [['공급가', (x) => x.cost], ['위탁 공급액', (x) => x.supply]] : []) as [string, (x: Row) => number][]),
      ...((brand
        ? []
        : [
            ['크리에이터', (x) => x.creator],
            ['수수료율(%)', (x) => x.rate],
            ['예상 수수료', (x) => x.estimate],
            ['확정 수수료', (x) => x.actual ?? ''],
            ['지급 주체', (x) => x.payment ?? ''],
          ]) as [string, (x: Row) => string | number][]),
      ...((admin ? [['운송장', (x) => x.tracking ?? '']] : []) as [string, (x: Row) => string][]),
    ]
    const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
    download(`orders-${day}.csv`, [cols.map((c) => c[0]), ...list.map((x) => cols.map((c) => c[1](x)))])
    notify(`주문 ${list.length}건을 내려받았습니다.`)
  }
  const orderList = (
    <List
      data={filteredOrders ? periodItems(items, inPeriod ? days : 0, Date.now()).filter((x) =>
        view === '확정 대기' ? needsSettlement(x) : x.status === view) : items}
      tag={filteredOrders ? '' : 'status'}
      tools={(list) => (
        <button className="csvButton" disabled={!list.length} onClick={() => orderCsv(list)}>
          <Download size={15} aria-hidden /> CSV 내려받기
        </button>
      )}
      render={(x) => (
        <>
          <strong>{x.external}</strong>
          <span>{orderDay(x)}</span>
          <mark>{x.status}</mark>
          <b>{money(x.price * x.qty)}</b>
          {!brand && (
            <span>{x.actual != null ? '확정 ' + money(x.actual) : '예상 ' + money(x.estimate)}</span>
          )}
        </>
      )}
      details={(x) => (
        <>
          <p>
            {x.source} · {x.name} / {x.optionName} × {x.qty} · {x.creator} {x.tracking}
          </p>
          {!brand && (
            <p>
              {x.rate}% · 예상 {money(x.estimate)} / 확정 {x.actual == null ? '대기' : money(x.actual)}{' '}
              {x.payment} {x.actual != null ? ' · 차이 ' + money(x.actual - x.estimate) : ''}
            </p>
          )}
          {(admin || brand) && (
            <p>
              공급가 {money(x.cost)} · 위탁 공급액 {money(x.supply)}
            </p>
          )}
          {admin &&
            data.settlementLog
              .filter((l: Row) => l.item === x.id)
              .map((l: Row) => (
                <p key={l.id}>
                  {koreanTime(l.created)} · {l.method} {money(l.amount)}
                </p>
              ))}
          {admin &&
            shipping[x.status] &&
            action('배송·반품 처리', 'shipping', { id: x.id }, [
              ['status', '다음 상태', shipping[x.status]],
              ['tracking', '운송장 번호 (선택)'],
            ])}
          {admin &&
            x.status === '배송 완료' &&
            x.actual == null &&
            action('수수료 확정', 'settle', { id: x.id }, [
              ['actual', '정산 자료 대조 금액', 'number', x.estimate],
              ['payment', '지급 주체', ['플랫폼', '별도 계약']],
            ])}
        </>
      )}
    />
  )
  const tiktok = data.identities.find((x: Row) => x.provider === 'tiktok')
  const active = tiktok && tiktok.expires > Date.now()
  const productList = (
    <List
      data={products}
      render={(x) => {
        const variants = skus.filter((s) => s.product === x.id)
        return (
          <>
            <img loading="lazy" decoding="async" src={thumbnail(x.image || '/img/s2-m.webp')} alt="" />
            <strong>{x.name}</strong>
            <mark>
              {x.status}
              {x.visible ? ' · 공개' : ''}
              {x.edited ? ' · 수정 확인 대기' : ''}
            </mark>
            <b>{variants.length ? money(Math.min(...variants.map((s) => s.price))) : '가격 미설정'}</b>
            <span>
              재고 {variants.reduce((n, s) => n + s.stock, 0)} · {variants.length} SKU
            </span>
          </>
        )
      }}
      details={(x) => (
        <>
          <p>
            {x.info} {x.evidence && ' · 비공개 자료 ' + x.evidence} · 상점 #{x.shop} / 상품 #{x.id} ·{' '}
            {x.external}
          </p>
          <p>
            정산 방식 {pricingText(x)} · 분야 {x.category || '미지정'}
          </p>
          {(admin || brand) && x.review_note && <p className="reviewNote">{x.status} 사유 · {x.review_note}</p>}
          {brand && x.status === '보류' && <p className="hint">상품 정보 수정에서 내용을 고쳐 저장하면 관리자가 다시 검토합니다.</p>}
          {!!x.edited && (
            <p className="hint">
              {admin
                ? '브랜드가 공개 내용을 고쳐 편집숍에서 내려가 있습니다. 확인한 뒤 판매 권한·공개 검토에서 다시 공개해 주세요.'
                : '수정한 내용을 관리자가 확인하면 편집숍에 다시 공개됩니다. 진행 중인 제휴와 주문은 그대로 유지됩니다.'}
            </p>
          )}
          {(admin || brand) && (
            <div className="rowActions">
              {action('상품 정보 수정', 'productEdit', x, [
                ['name', '상품명'],
                ['info', '공개 상품 설명', 'textarea'],
                ['evidence', '판매 권한 · 자료 (비공개, 선택)', 'textarea'],
                // 승인된 상품의 외부 ID는 주문 자료를 맞추는 기준이라 관리자만 바꿉니다.
                ...(admin || x.status !== '승인' ? [ext] : []),
                ['link', 'TikTok Shop 링크 (선택)', 'url'],
                ['image', '상품 이미지', 'image'],
              ])}
              {action('정산 방식 변경', 'productPricing', { id: x.id }, pricingFields(x))}
              {action('분야 지정', 'productCategory', { id: x.id }, [['category', '상품 분야', categoryOptions, x.category || undefined]])}
            </div>
          )}
          {admin && (
            <>
              {action('판매 권한·공개 검토', 'review', x, [
                ['status', '자료 및 권한 검토', ['검토', '승인', '보류']],
                ['visible', '편집숍 공개', 'checkbox'],
                ['review_note', '브랜드에게 전할 사유 (보류·재검토일 때, 선택)', 'textarea'],
              ])}
              {action('SKU 추가', 'sku', { product: x.id }, [
                ['name', '옵션명'],
                ext,
                ['stock', '재고', 'number'],
                // 새 옵션의 판매 수수료율은 수수료 관리의 기본 판매 커미션율(브랜드 개별 지정 우선)로 채웁니다.
                ...terms.map((f): Field => (f[0] === 'rate' ? [f[0], f[1], f[2],
                  data.feeAdmin?.people.find((p: Row) => p.id === x.brand)?.fees.product_rate?.value ??
                  data.feeMine?.product_rate?.value ?? ''] : f)),
              ])}
              {action('지정 제휴 제안', 'offer', { id: x.id }, [
                ['creator', '크리에이터', userOptions('creator')],
              ])}
            </>
          )}
          {(admin || (brand && x.status === '검토')) && action('상품 삭제', 'removeProduct', { id: x.id })}
          {skus
            .filter((s) => s.product === x.id)
            .map((s) => (
              <div key={s.id} className="variant">
                #{s.id} {s.name} · {s.external} · {money(s.price)} · 재고 {s.stock}{' '}
                {s.rate != null && ' · ' + s.rate + '%'} {s.cost != null && ' · 공급가 ' + money(s.cost)}
                {(admin || brand) && action('재고 변경', 'stock', s, [['stock', '재고', 'number']])}
                {admin && action('조건 변경', 'terms', s, terms)}
                {admin && action('옵션 삭제', 'removeSku', { id: s.id })}
                {admin && (
                  <details>
                    <summary>조건 이력</summary>
                    {data.terms
                      .filter((t: Row) => t.sku === s.id)
                      .map((t: Row) => (
                        <p key={t.id}>
                          {koreanTime(t.created)} · 공급 {money(t.cost)} / 판매 {money(t.price)} / {t.rate}%
                        </p>
                      ))}
                  </details>
                )}
              </div>
            ))}
        </>
      )}
    />
  )
  // 고정비가 걸린 방송(하이라이트 제외)은 브랜드가 일정을 승인해야 청구됩니다.
  const fixedLive = (x: Row) => !!x.pricing && x.pricing !== '커미션형' && !!x.fixed_fee && x.status !== '하이라이트'
  // 목록 표시·필터용 상태: 고정비 방송은 승인 단계를, 관리자는 방송일이 지났는데 정리되지 않은 편성을 먼저 보여 줍니다.
  const cancelledNote = (x: Row) => String(x.brand_note || '').startsWith('고정비 청구 취소')
  const liveState = (x: Row) =>
    admin && x.overdue
      ? '정리 필요'
      : x.ended
        ? '제휴 종료'
        : fixedLive(x) && x.status === '방송 예정' && x.brand_ok !== 1
        ? x.brand_ok === -1
          ? cancelledNote(x) ? '청구 취소' : '반려'
          : '승인 대기'
        : x.status
  // 크리에이터·에이전시는 아직 공개되지 않은 예정 방송과 하이라이트만 고치거나 지웁니다(끝난 방송 기록은 관리자만).
  const editable = (x: Row) => (creator || agency) && !x.visible && ['방송 예정', '하이라이트'].includes(x.status)
  const liveRows = lives.map((x: Row): Row => ({ ...x, state: liveState(x) }))
  const liveList = (
    <List
      data={liveRows}
      tag="state"
      render={(x) => (
        <>
          <strong>{x.title}</strong>
          <span>{x.person}</span>
          <mark>{x.state}</mark>
          <span>{x.at.replace('T', ' ').slice(0, 16)}</span>
        </>
      )}
      details={(x) => (
        <>
          <p>
            {x.visible ? '공개' : '비공개'} · {x.test ? '시연' : '수동 편성'} · 순서 {x.priority}
            {x.link ? ' · ' + x.link : ''}
          </p>
          {x.ended === 1 && (
            <p className="hint">
              제휴가 끝났거나 크리에이터가 탈퇴해 열 수 없는 방송입니다{x.brand_note ? ` (${x.brand_note})` : ''}. 결제 전 청구는 취소되고 결제한 청구는 환불 규칙대로 처리됩니다.
            </p>
          )}
          {fixedLive(x) && !x.ended && (
            <p className="hint">
              고정비 방송 ({money(x.fixed_fee)} + 부가세) ·{' '}
              {x.brand_ok === 1
                ? `브랜드 승인 완료${x.chargeStatus ? ' · 청구 ' + x.chargeStatus : ''}`
                : x.brand_ok === -1
                  ? cancelledNote(x)
                    ? x.brand_note
                    : `브랜드 반려${x.brand_note ? ' · ' + x.brand_note : ''} · 일정을 고쳐 다시 내면 승인 대기로 돌아갑니다`
                  : '브랜드 승인 대기 · 승인되면 방송 1회 고정비가 청구됩니다. 승인 전에는 공개·방송할 수 없습니다'}
              {x.live_limit != null ? ` · 방송 횟수 상한 ${x.live_limit}회` : ''}
            </p>
          )}
          {admin && !!x.overdue && (
            <p className="inviteRow">
              방송일이 지났습니다. 실제 방송 여부에 맞게 정리해 주세요.{' '}
              {action('방송 종료로 처리', 'liveClose', { id: x.id, result: '종료' })}
              {action('노쇼 처리', 'liveClose', { id: x.id, result: '노쇼' })}
            </p>
          )}
          {(admin || brand) && fixedLive(x) && x.brand_ok !== 1 && x.status === '방송 예정' && !!x.overdue && (
            <p className="hint">방송 일정이 지나 승인할 수 없습니다. 크리에이터가 일정을 고쳐 다시 요청하면 승인할 수 있습니다.</p>
          )}
          {(admin || brand) && fixedLive(x) && x.brand_ok !== 1 && x.status === '방송 예정' && !x.overdue && !x.ended && (
            <>
              {action('방송 일정 승인', 'liveApprove', { id: x.id, approve: true })}
              {x.brand_ok !== -1 && action('반려', 'liveApprove', { id: x.id, approve: false }, [['note', '반려 사유 (일정 조정 요청 등)', 'textarea']])}
            </>
          )}
          {(admin || editable(x)) &&
            action('방송 수정', 'live', { ...x, at: x.at.replace(' ', 'T').slice(0, 16) }, [
              // 지난 기록을 고칠 때는 끝난 제휴라도 지금 연결된 제휴를 그대로 고를 수 있어야 합니다.
              ['campaign', '제휴 상품 · 크리에이터', options(campaigns.filter((c) => c.accepted && (c.stage !== '종료' || c.id === x.campaign)))],
              // 노쇼로 정리한 기록은 상태를 그대로 둔 채 제목 등을 고칠 수 있습니다.
              ...liveFields.slice(1).map((f): Field => (f[0] === 'status' && x.status === '노쇼' ? [f[0], f[1], ['노쇼', ...statuses]] : f)),
            ])}
          {(admin || editable(x)) &&
            x.status !== '방송 중' &&
            action('방송 삭제', 'removeLive', { id: x.id })}
        </>
      )}
    />
  )
  function content(): ReactNode {
    if (admin && page !== 'operations' && new URLSearchParams(query).has('account') && !focus)
      return <p>계정을 찾을 수 없습니다. <a href="#operations">계정 목록으로 이동</a></p>
    switch (page) {
      case 'home':
        return <>
          <DashboardHome data={data!} role={role} tasks={tasks} refresh={kit.refresh} notify={notify} />
          {orderList}
        </>
      case 'operations':
        return <AccountOperations kit={kit} id={accountId} />
      case 'matches':
        return <MatchDesk {...kit} />
      case 'ask':
        return <SupportDesk />
      case 'apply':
        return (
          <List
            data={data!.requests.filter((x: Row) => x.kind !== '문의')}
            render={(x) => (
              <>
                <strong>
                  #{x.id} {(roles as Row)[x.kind] || x.kind}
                </strong>
                <span>{x.contact}</span>
                <mark>{x.status}</mark>
                <span>{koreanTime(x.created)}</span>
              </>
            )}
            details={(x) => (
              <>
                {Object.entries(JSON.parse(x.detail))
                  .filter(([k]) => !['kind', 'agencyId'].includes(k))
                  .map(([k, v]) => (
                    <p key={k}>
                      {labels[k] || k} · {v === true ? '동의' : String(v)}
                    </p>
                  ))}
                <p>연결 계정 {x.uid || '로그인 대기'}</p>
                {action('상태 변경', 'request', { id: x.id }, [
                  [
                    'status',
                    '처리 상태',
                    ['접수', '검토', '보완 요청', '승인', '보류'],
                    x.status,
                  ],
                  ['note', '신청자 안내 (선택, 보완 요청·보류 사유)', 'textarea', x.note || ''],
                ])}
              </>
            )}
          />
        )
      case 'team':
      case 'people':
        return (
          <>
            {agency && <JoinLink code={u.code} name={u.name} />}
            {(agency || admin) && (
              <section className="partnerSection">
                <div className="sectionHead">
                  <div>
                    <h3>
                      <UserPlus size={18} /> 크리에이터 직접 등록
                    </h3>
                    <p>
                      {admin ? 'MCN·에이전시를 대신해' : '소속 크리에이터의'} 정보를 입력하면 계정 전달 링크가 만들어집니다. 링크를 복사하거나 카카오톡으로 보내면 크리에이터가
                      로그인 정보를 정하고 동의한 뒤 최고 관리자 승인으로 넘어갑니다.
                    </p>
                  </div>
                  <button onClick={() => add(true)}>크리에이터 등록</button>
                </div>
                {handovers.map((h) => (
                  <div key={h.id} className="inviteRow">
                    <strong>{h.name}</strong> {h.handle} {admin && '· ' + h.team} · <Badge s={h.status === '동의 대기' ? '대기' : h.status} /> {h.status}
                    {h.status === '동의 대기' && (
                      <>
                        {' '}
                        · 링크 {h.expires && h.expires > Date.now() ? new Date(h.expires).toLocaleDateString('ko-KR') + '까지' : '만료'}{' '}
                        <button onClick={() => makeLink('handoverLink', { id: h.id }, '계정 전달 링크', h.name + '님에게 보내 주세요. 새 링크를 만들면 이전 링크는 쓸 수 없습니다.')}>
                          전달 링크 다시 만들기
                        </button>{' '}
                        {action('등록 취소', 'removeHandover', { id: h.id })}
                      </>
                    )}
                  </div>
                ))}
              </section>
            )}
            {agency &&
              (data!.candidates?.length ? (
                action('크리에이터 초대', 'invite', {}, [
                  ['id', '쇼룸에 공개된 무소속 크리에이터', options(data!.candidates)],
                ])
              ) : (
                <p>초대할 수 있는 무소속 크리에이터가 없습니다. 쇼룸에 공개된 크리에이터만 초대할 수 있습니다.</p>
              ))}
            {admin && !!pending.length && (
              <p className="pendingNotice">
                쇼룸 공개 대기 {pending.length}건 · {pending.map((x) => x.name).join(', ')}. 프로필을
                확인하고 쇼룸 공개를 눌러 주세요.
              </p>
            )}
            <List
              data={focus ? [focus] : admin ? [...pending, ...people.filter((x) => !pending.includes(x))] : people}
              tag="role"
              render={(x) => (
                <>
                  <strong>
                    #{x.id} {x.name}
                  </strong>
                  <mark>{(roles as Row)[x.role]}</mark>
                  {admin && (
                    <span>
                      {['brand', 'creator'].includes(x.role) ? (x.visible ? '쇼룸 공개' : '쇼룸 공개 대기') : ''}
                    </span>
                  )}
                  <span>{x.agency ? '소속 #' + x.agency : x.role === 'agency' ? (x.code ? '코드 ' + x.code : '코드 미부여') : ''}</span>
                </>
              )}
              details={(x) => (
                <>
                  <p>{x.bio || '등록된 소개가 없습니다.'}</p>
                  {admin && accountRoles.includes(x.role) && <a href={accountHref(x.id)}>계정별 운영 현황 보기 <ArrowUpRight size={16}/></a>}
                  {admin && (
                    <p>
                      로그인 · {[x.email && '이메일 ' + x.email, ...(x.providers ? String(x.providers).split(',') : [])].filter(Boolean).join(' · ') || '없음'}
                      {x.left_at && ' · 탈퇴 ' + koreanTime(x.left_at)}
                      {x.role === 'creator' &&
                        (() => {
                          const t = (data!.accounts as Row[]).find((a) => a.uid === x.id)
                          return ' · TikTok ' + (t?.handle ? '@' + t.handle + (t.verified ? ' (인증)' : ' (미인증)') : '미등록')
                        })()}
                    </p>
                  )}
                  {admin && x.email && x.role !== 'admin' && !x.left_at && (
                    <button onClick={() => makeLink('resetLink', { id: x.id }, '비밀번호 재설정 링크', x.name + '님에게 보내 주세요. 24시간 동안 한 번 쓸 수 있습니다.')}>
                      비밀번호 재설정 링크
                    </button>
                  )}
                  {admin && x.role === 'agency' && (
                    <>
                      <JoinLink code={x.code} name={x.name} />
                      {action(x.code ? '추천 코드 변경' : '추천 코드 부여', 'agencyCode', { id: x.id, code: x.code || '' }, [
                        ['code', '추천 코드 (영문·숫자 4~12자, 비우면 자동 생성, 선택)'],
                      ])}
                    </>
                  )}
                  {admin &&
                    ['brand','creator'].includes(x.role) &&
                    action(x.visible ? '쇼룸 비공개' : '쇼룸 공개', 'brand', {
                      id: x.id,
                      visible: !x.visible,
                    })}
                </>
              )}
            />
            {agency && !!invites.length && <h3>초대·추천 가입 내역</h3>}
            {agency &&
              invites.map((i) => (
                <p key={i.id} className="inviteRow">
                  {i.person} · {i.status}{' '}
                  {i.status === '초대' && action('초대 취소', 'cancelInvite', { id: i.id })}
                </p>
              ))}
          </>
        )
      case 'products':
        return (
          <>
            {(brand || (admin && (!focus || focus.role==='brand'))) &&
              action('상품 제안', 'product', {}, [
                ...(admin
                  ? ([
                      ['brand', '브랜드', userOptions('brand')],
                      ['shop', '운영 상점', options(data!.shops)],
                    ] as Field[])
                  : []),
                ['name', '상품명'],
                ['info', '공개 상품 설명', 'textarea'],
                ['evidence', '판매 권한 · 자료 (비공개, 선택)', 'textarea'],
                ext,
                ['link', 'TikTok Shop 링크 (선택)', 'url'],
                ['image', '상품 이미지', 'image'],
                ['category', '상품 분야 (추천 크리에이터 계산용)', categoryOptions],
                ...pricingFields(),
              ])}
            {productList}
          </>
        )
      case 'tapOffers':
      case 'offers':
        return (
          <>
            {creator &&
              !u.agency &&
              invites
                .filter((i) => i.status === '초대')
                .map((i) => (
                  <p key={i.id} className="inviteNotice">
                    {i.team}에서 소속 초대를 보냈습니다. {action('소속 초대 수락', 'join', { id: i.id })} {action('소속 초대 거절', 'inviteDecline', { id: i.id })}
                  </p>
                ))}
            {admin && page === 'offers' &&
              action('지정 제휴 제안', 'offer', { format: '영상+LIVE', sample_rule: '무료 샘플' }, [
                [
                  'id',
                  '승인된 상품 (옵션 등록 완료)',
                  options(offerProducts.filter((p) => p.status === '승인' && offerSkus.some((s) => s.product === p.id)
                    && (focus?.role!=='creator' || !campaigns.some(c=>c.product===p.id)))),
                ],
                ['creator', '크리에이터', userOptions('creator')],
                ...offerTerms,
              ])}
            {admin && !focus && page === 'offers' && <Recommend {...kit} />}
            {page === 'tapOffers' ? <p className="hint">
              <a href="#tap">TAP 캠페인</a>에서 승인된 상품과 크리에이터가 연결된 목록입니다. 수락 상태와 Shop 확인, 콘텐츠 검수를 관리합니다.
            </p> : <p className="hint">
              지정 제휴는 브랜드가 고른 크리에이터만 초대하는 제휴입니다. 수수료율은 주문 금액의 1~80%이며, 같은 상품의 오픈 제휴보다 우선합니다. 비워 두면 상품
              옵션의 판매 수수료율을 씁니다.
              {admin && <a href="#tapOffers"> TAP 연결 제휴 보기</a>}
            </p>}
            <List
              data={campaigns.filter((c) => !admin || !!c.tap === (page === 'tapOffers')).map((c) => ({ ...c, status: c.stage }))}
              render={(x) => (
                <>
                  <strong>{x.name}</strong>
                  <span>{x.person}</span>
                  <Badge s={x.status} />
                  <span>
                    {x.tapName ? 'TAP · ' + x.tapName : x.origin || '지정 제휴'} · {x.pricing === '고정비형' ? '고정비형' : x.rate != null ? x.rate + '%' : '옵션 수수료'} · Shop {x.confirmed ? '확인' : '대기'}
                  </span>
                </>
              )}
              details={(x) => (
                <>
                  <p>
                    기간 {x.starts || '즉시'} ~ {x.ends || '종료일 없음'} · 콘텐츠 {x.format} · 샘플 조건 {x.sample_rule} · 샘플 진행 {x.sample}
                  </p>
                  <p>정산 방식 {pricingText(x)} · 사이트 수락과 TikTok Shop 확인은 별도로 기록됩니다. 샘플·교육 진행은 샘플·교육·리허설 메뉴에서 관리합니다.</p>
                  {!!x.declined && !!x.closed && <p className="hint">크리에이터가 제안을 거절했습니다.{admin && ' 조건을 바꿔 다시 제안하려면 제휴 조건 변경에서 제휴 종료를 해제해 주세요.'}</p>}
                  <BriefBlock {...kit} x={x} />
                  {admin &&
                    !x.tap &&
                    action('제휴 조건 변경', 'offerTerms', { id: x.id, rate: x.rate ?? '', starts: x.starts || '', ends: x.ends || '', format: x.format, sample_rule: x.sample_rule, closed: !!x.closed }, [
                      ...offerTerms,
                      ...pricingFields(x),
                      ['closed', '제휴 종료', 'checkbox'],
                    ])}
                  {(admin || brand) && x.pricing && x.pricing !== '커미션형' && x.stage !== '종료' && (
                    <>
                      <p className="hint">방송 횟수 상한 {x.live_limit != null ? x.live_limit + '회' : '제한 없음'} · 크리에이터가 등록한 방송 일정은 브랜드가 승인해야 고정비가 청구됩니다.</p>
                      {action('방송 횟수 상한', 'liveLimit', { id: x.id, live_limit: x.live_limit ?? '' }, [['live_limit', '방송 횟수 상한 (선택, 회, 비우면 제한 없음)', 'number']])}
                    </>
                  )}
                  {creator && !x.accepted && x.stage !== '종료' && action('제안 수락', 'accept', { campaign: x.id })}
                  {creator && !x.tap && !x.accepted && x.stage !== '종료' && action('제안 거절', 'offerDecline', { campaign: x.id }, [['note', '거절 사유 (선택, 브랜드와 관리자에게 전달돼요)', 'textarea']])}
                  {admin &&
                    action(x.confirmed ? 'Shop 확인 취소' : 'Shop 수동 확인', 'confirm', {
                      id: x.id,
                      confirmed: !x.confirmed,
                    })}
                  {admin && action('제휴 삭제', 'removeCampaign', { id: x.id })}
                  {admin && (
                    <TemplateShare
                      templates={data!.templates}
                      kind="제휴 제안"
                      vars={{ 이름: x.person, 상품: x.name, 수수료율: x.pricing === '고정비형' ? '고정비형' : x.rate != null ? x.rate + '%' : '옵션 수수료율', 형식: x.format, 링크: location.origin + '/dashboard#offers' }}
                    />
                  )}
                </>
              )}
            />
          </>
        )
      case 'training':
        return (
          <>
            <p>
              {brand ? '자사 지정 제휴에서 승인된 샘플의 발송을 기록하고 제출 콘텐츠를 검수합니다.' : agency
                ? '소속 크리에이터의 샘플을 대신 신청하고 수령·콘텐츠 제출을 기록할 수 있습니다. 샘플 승인은 최고 관리자가 담당합니다.'
                : '샘플은 신청 → 승인 → 발송 → 수령 → 콘텐츠 제출 순서로 진행합니다. 교육·리허설 진행도 함께 기록합니다.'}
            </p>
            {admin && !focus && <SampleRules {...kit} />}
            <List
              data={campaigns.filter((c) => c.accepted).map((c) => ({ ...c, status: brand ? c.content_review || c.sample : c.lesson }))}
              render={(x) => (
                <>
                  <strong>{x.name}</strong>
                  <span>{x.person}</span>
                  <mark>{x.status}</mark>
                  <span>{admin && (x.tap ? 'TAP · ' : '지정 제휴 · ')}샘플 {x.sample}</span>
                </>
              )}
              details={(x) => (
                <>
                  <p>
                    샘플 {x.sample} · {x.lesson} · Shop {x.confirmed ? '확인' : '대기'}
                    {x.sample_note && ' · ' + x.sample_note}
                    {x.content_review && ' · 콘텐츠 ' + x.content_review + (x.review_note ? ' (' + x.review_note + ')' : '')}
                  </p>
                  {x.tracking && <p>운송장 {x.tracking}</p>}
                  {x.content && (
                    <p>
                      제출 콘텐츠 <a href={x.content} target="_blank" rel="noreferrer">{x.content}</a>
                    </p>
                  )}
                  {x.stage === '종료' ? <p>종료된 제휴입니다.</p> : <div className="rowActions">
                    {admin &&
                      action('샘플 단계 변경', 'sample', { campaign: x.id, status: x.sample, tracking: x.tracking || '', content: x.content || '' }, [
                        ['status', '샘플 단계', ['준비', '신청', '승인', '발송', '수령', '콘텐츠 제출', '반려'], x.sample],
                        ['tracking', '운송장 번호 (선택)'],
                        ['content', 'TikTok 영상 주소 (선택, 콘텐츠 제출 시 필수)', 'url'],
                      ])}
                    {brand && x.sample==='승인' && x.sample_rule!=='샘플 없음' && x.stage!=='종료' && action('샘플 발송 기록','shipSample',{campaign:x.id},[['tracking','운송장 번호']])}
                    {!admin && !brand && ['준비', '반려'].includes(x.sample) && x.sample_rule !== '샘플 없음' && action('샘플 신청', 'sample', { campaign: x.id, status: '신청' })}
                    {!admin && !brand && x.sample === '발송' && action('샘플 수령 확인', 'sample', { campaign: x.id, status: '수령' })}
                    {!admin && !brand &&
                      (['수령', '콘텐츠 제출'].includes(x.sample) || (x.sample_rule==='샘플 없음' && x.sample==='준비')) &&
                      action('콘텐츠 제출', 'sample', { campaign: x.id, status: '콘텐츠 제출', content: x.content || '' }, [['content', 'TikTok 영상 주소', 'url']])}
                    {(admin || creator) &&
                      action('교육 진행 기록', 'training', { campaign: x.id, sample: x.sample, lesson: x.lesson }, [
                        ['lesson', '진행 상태', ['교육 전', '교육 중', '교육 완료', '리허설 완료'], x.lesson],
                      ])}
                  </div>}
                  {brand && <BriefBlock {...kit} x={x}/>}
                </>
              )}
            />
          </>
        )
      case 'live':
        return (
          <>
            {(admin || creator || agency) && <>
              <div className="broadcastDesk">
                <div><h3><Radio size={19}/> TikTok LIVE</h3>
                <p>틱톡 방송을 시작한 뒤 공개 편성에 LIVE 링크를 입력하고, 방송이 끝나면 종료를 눌러 주세요.</p>
                {admin&&<p>사이트 안에서 재생하려면 방송 등록·수정에서 송출 권한이 있는 공개 HLS 주소를 추가하세요. {data!.mediaOrigins?.length?'허용 도메인 '+data!.mediaOrigins.join(', '):'현재 허용된 송출 도메인이 없습니다.'}</p>}</div>
                <div>{action('방송 등록','live',{priority:1},liveFields)}
                 {action('숏폼 커머스 등록','commercePost',{},[
                   liveFields[0],['title','숏폼 제목'],['post','TikTok 동영상 주소 또는 게시물 숫자 ID'],
                   ...(admin?[['visible','공개','checkbox']] as Field[]:[])
                 ])}</div>
              </div>
              <div className="liveQueue">
                {lives.filter(x=>x.visible&&['방송 예정','방송 중'].includes(x.status)).map(x=><article key={x.id}>
                <img loading="lazy" decoding="async" src={thumbnail(x.image || '/img/hero-m.webp')} alt="" />
                <div><strong>{x.title}</strong><p>{x.person} · {x.status}{x.hasStream?' · HLS 준비됨':''}{x.test?' · 시연':''}</p></div>
                <div className="goLive">{campaigns.some(c => c.id === x.campaign && c.stage === '진행')
                  ? action(x.status==='방송 중'?'링크 변경':'LIVE 링크 입력','onAir',{id:x.id,status:'방송 중',link:x.link || x.suggestedLink || ''},[['link',x.hasStream?'TikTok LIVE 공유 링크 (선택)':'TikTok LIVE 공유 링크','url']])
                  : <span>제휴 기간을 확인해 주세요</span>}
                {x.status==='방송 중'&&action('방송 종료','onAir',{id:x.id,status:'종료'})}</div>
                </article>)}
              </div>
              {!admin&&<p>신규 편성은 관리자 공개 후 시작할 수 있습니다. {agency?'소속 크리에이터의 수락된 제휴만 선택할 수 있습니다.':''}</p>}
            </>}
            {creator&&<a className="shortConnect" href="#connect">일반 숏폼 등록 · TikTok 계정 연동 <ArrowUpRight size={16}/></a>}
            <div className="viewSwitch" role="group" aria-label="편성 보기 방식">
              <button aria-pressed={!calendar} onClick={() => showCalendar(false)}>목록</button>
              <button aria-pressed={calendar} onClick={() => showCalendar(true)}>달력</button>
            </div>
            {calendar ? <LiveCalendar lives={liveRows} notify={notify} /> : liveList}
          </>
        )
      case 'orders':
        return (
          <>
            {filteredOrders && <div className="orderScope">
              <span>{inPeriod ? (days === 1 ? '오늘' : '최근 ' + days + '일') : '전체 기간'} · {view}</span>
              <a href="#orders">전체 주문 보기 <X size={15} /></a>
            </div>}
            {admin &&
              action('수동 주문 등록', 'order', {}, [
                ['external', '외부 주문 ID'],
                // 제휴마다 그 상품의 옵션만 고를 수 있게 제휴와 옵션을 한 번에 선택합니다.
                [
                  'pick',
                  '제휴 · 옵션 (재고)',
                  campaigns
                    .filter((c) => c.accepted && c.confirmed && c.stage !== '종료')
                    .flatMap((c) =>
                      skus
                        .filter((s) => s.product === c.product)
                        .map((s): [string, string] => [
                          c.id + ':' + s.id,
                          '#' + c.id + ' ' + c.name + ' · ' + c.person + ' / ' + s.name + ' (재고 ' + s.stock + ')',
                        ]),
                    ),
                ],
                ['qty', '수량', 'number', 1],
                ['channel', '콘텐츠 유형 (관리 수수료 계산용)', ['영상', 'LIVE', '쇼케이스'], '영상'],
              ])}
            {orderList}
          </>
        )
      case 'money':
        return (
          <>
            {stats}
            <p>
              취소·반품 제외 ·{' '}
              {brand ? '주문 시점 공급가 기준' : '예상액은 확정 건 포함, 확정액은 대조 완료 건만 집계'}
            </p>
            {deduction && (deduction.platform > 0 || deduction.mgmt > 0) && (
              <div className="feeTotals">
                <span>TikTok똑해 중개 수수료 {money(deduction.platform)}</span>
                <span>소속사 관리 수수료 {money(deduction.mgmt)}</span>
                {u.role === 'creator' && <span>공제 후 예상 {money(deduction.base - deduction.platform - deduction.mgmt)}</span>}
              </div>
            )}
            {admin || brand ? (
              <>
                <h3>상품별 성과</h3>
                {/* 주문별 내역과 처리는 주문·배송·반품 메뉴에서 합니다. */}
                <List data={byProduct} tag="" render={(x) => (
                  <>
                    <strong>{x.name}</strong>
                    <span>{x.count}건 · {x.qty}개</span>
                    <b>{money(x.sales)}</b>
                    <span>{brand ? '공급액 ' + money(x.supply) : '확정 ' + money(x.actual) + ' / 예상 ' + money(x.estimate)}</span>
                  </>
                )} details={(x) => <p>취소·반품 {x.cancelled}건 제외 · <a href="#orders">주문별 내역 보기</a></p>} />
              </>
            ) : (
              orderList
            )}
          </>
        )
      case 'connect':
        return (
          <>
          <TikTokPanel d={d} notify={notify} />
          <section className="stack">
            <h3>로그인 연결 상태 · TikTok Login Kit</h3>
            <p>
              {active ? '연결됨' : tiktok ? '만료' : '연결 대기'} · 권한 {tiktok?.scope || '없음'} ·
              마지막 연결 {koreanTime(tiktok?.updated) || '없음'}
            </p>
            {d.providers.includes('tiktok') ? (
              <a href="/auth/tiktok?link=1">{tiktok ? '다시 연결' : 'TikTok 연결'}</a>
            ) : (
              <p>앱 키 설정 대기</p>
            )}
            {tiktok && action('연결 해제', 'unlink', {})}
            <h3>TikTok Shop Partner · 승인 대기</h3>
            <p>
              자동 동기화 권한 없음 · 마지막 동기화 없음 · {data!.sync?.status || '수동 등록만 가능'}{' '}
              {koreanTime(data!.sync?.updated)}
            </p>
            {admin && (
              <>
                <p>샵 위임 상태와 권한, 브랜드 계약은 샵 위임·계약 메뉴에서 관리합니다. 주문 자료는 주문 자료 업로드에서 CSV로 맞춥니다.</p>
                <div className="rowActions">
                  <a href="#shops">샵 위임·계약으로 이동</a>
                  <a href="#imports">주문 자료 업로드로 이동</a>
                  {action('연결 설정 점검', 'retry', {})}
                </div>
              </>
            )}
            <h3>LIVE · 게시물</h3>
            <p>관리자 상태 표시 · 공식 링크와 게시물 플레이어 사용</p>
          </section>
          </>
        )
      case 'tap':
        return <Tap {...kit} />
      case 'creators':
        return <Creators {...kit} />
      case 'shops':
        return <Shops {...kit} />
      case 'imports':
        return <Imports {...kit} />
      case 'links':
        return <Links {...kit} />
      case 'leads':
        return <Leads {...kit} />
      case 'violations':
        return <Violations {...kit} />
      case 'fees':
        return <Fees {...kit} />
      case 'board':
        return <Board {...kit} />
      case 'ranking':
        return <Ranking {...kit} />
      case 'feeset':
        return <FeeSettings {...kit} />
      case 'billing':
        return <Billing {...kit} />
      case 'templates':
        return <Templates {...kit} />
      case 'open':
        return <OpenDeals {...kit} />
      case 'adcodes':
        return <AdCodes {...kit} />
      case 'tax':
        return <Tax {...kit} />
      case 'notices':
        return <Notices {...kit} />
      case 'noticeset':
        return <NoticeSettings {...kit} />
      case 'logs':
        return (
          <List
            data={data!.logs}
            tag="action"
            render={(x) => (
              <>
                <strong>{x.name}</strong>
                <mark>{x.action}</mark>
                <span>{koreanTime(x.created)}</span>
              </>
            )}
            details={(x) => <p>대상 {x.target || '사이트'}</p>}
          />
        )
      case 'site':
        return <Editor initial={data!.draft || d.config} history={data!.history} run={save} />
      case 'profile':
        return <Profile u={u} run={save} demo={d.demo} d={d} notify={notify} />
    }
  }
  const menuItem = (key: string, count = 0) => {
    const Icon = pages[key][1]
    return (
      <a key={key} ref={key === page ? selectedMenu : undefined} href={'#' + key}
        className={key === page ? 'chosen' : ''} aria-current={key === page ? 'page' : undefined}
        onClick={() => show(false)}>
        <Icon size={18} />{pageName(key, role)}
        {count > 0 && <span aria-label={'확인할 업무 ' + count + '건'}>{count > 99 ? '99+' : count}</span>}
      </a>
    )
  }
  return (
    <main className="dash">
      {mobile && <button className="veil" aria-label="닫기" onClick={() => show(false)} />}
      <aside id="dashboard-menu" className={mobile ? 'open' : ''}>
        <Logo />
        <a href="#profile" className="identity" onClick={()=>show(false)}>
          <img src={avatar(u)} alt={u.name+' 프로필'} />
          <div>
            <strong>{u.name}</strong>
            <small>
              {(roles as Row)[role]} · #{u.id}
            </small>
          </div>
        </a>
        <DashboardMenu role={role} page={page} tasks={tasks} item={menuItem} />
        <div className="bottom">
          <a href="/">
            <Home size={17} />
            메인으로
          </a>
          <button onClick={logout}>
            <LogOut size={17} />
            로그아웃
          </button>
        </div>
      </aside>
      <div className="workspace" inert={mobile}>
        <div className="heading">
          <button ref={menuButton} aria-controls="dashboard-menu" aria-expanded={mobile} aria-label="대시보드 메뉴" onClick={() => show(!mobile)}>
            <Menu />
          </button>
          <h1>{pageName(page, role)}</h1>
          <a className="noticeBell" href="#notices" aria-label={'알림함' + (data?.unread ? ` · 읽지 않은 알림 ${data.unread}건` : '')}>
            <Bell size={19} />
            {data?.unread > 0 && <span>{data.unread > 99 ? '99+' : data.unread}</span>}
          </a>
          <mark>
            {d.demo ? '시연' : '수동'}<span className="roleName"> · {(roles as Row)[role]}</span>
          </mark>
        </div>
        {failed && <div className="syncError" role="alert">
          <span>최신 정보를 불러오지 못해 이전 내역을 표시하고 있습니다.</span>
          <button onClick={refresh}>다시 불러오기</button>
        </div>}
        <div key={route} className="area">
          {focus && <div className="orderScope focusBar">
            <a href={accountHref(focus.id)}>{focus.name} #{focus.id} · 계정 현황</a>
            <a href={'#'+page}>목록 필터 해제 <X size={14}/></a>
          </div>}
          {content()}
        </div>
      </div>
      {message && (
        <div role="status" className="toast">
          {message}
        </div>
      )}
      {shared && (
        <Modal title={shared.title} close={() => share(undefined)}>
          <ShareLink url={shared.url} title={shared.title} text={'TikTok똑해 ' + shared.title + '입니다.'} note={shared.note} />
        </Modal>
      )}
      {adding && (
        <Modal title="크리에이터 직접 등록" close={() => add(false)}>
          <AddCreator
            agencies={admin ? people.filter((p) => p.role === 'agency').map((p): [number, string] => [p.id, p.name]) : undefined}
            done={async (r) => {
              add(false)
              share({ title: '계정 전달 링크', url: location.origin + r.path, note: '크리에이터에게 보내 주세요. 7일 동안 한 번 쓸 수 있습니다.' })
              await refresh()
            }}
          />
        </Modal>
      )}
      {task && (
        <DialogForm task={task} close={() => ask(undefined)} submit={(b) => run(task.action, b)} />
      )}
    </main>
  )
}
