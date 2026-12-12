import { useEffect, useState, type ReactNode } from 'react'
import {
  Menu,
  X,
  ArrowUpRight,
  Home,
  LogOut,
  ChevronRight,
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
} from 'lucide-react'
import { api, avatar, labels, Logo, Modal, money } from './shared'
import { type PublicData, type Row, roles, statuses } from './catalog'
import { Editor, ImageField } from './editor'
import { SupportDesk } from './SupportDesk'
import { TikTokPanel } from './tiktok'
import './dashboard.css'
import './navigation.css'
import './dashboard-mobile.css'
const pages: Record<string, [string, typeof Menu]> = {
  home: ['운영 현황', LayoutDashboard],
  apply: ['모집 신청', ClipboardList],
  ask: ['문의 관리', Inbox],
  people: ['파트너 관리', Users],
  team: ['소속 크리에이터·초대', Users],
  products: ['상품·옵션·재고', Package],
  offers: ['지정 제휴', Handshake],
  training: ['샘플·교육·리허설', BookOpen],
  live: ['라이브·숏폼', Radio],
  orders: ['주문·배송·반품', Truck],
  money: ['판매 성과·정산', Wallet],
  connect: ['TikTok 연동', Link],
  site: ['사이트 관리', Settings],
  logs: ['운영 이력', History],
  profile: ['프로필·계정 설정', UserCircle],
}
const nav: Record<string, string[]> = {
  admin: Object.keys(pages).filter((k) => k !== 'team'),
  brand: ['home', 'products', 'live', 'orders', 'money', 'profile'],
  agency: ['home', 'team', 'training', 'offers', 'products', 'live', 'money', 'profile'],
  creator: ['home', 'offers', 'products', 'training', 'live', 'money', 'connect', 'profile'],
}
// 760px 이하 하단 탭. 역할별로 자주 쓰는 4개 메뉴만 둡니다.
const tabs: Record<string, string[]> = {
  admin: ['home', 'apply', 'live', 'orders'],
  brand: ['home', 'products', 'orders', 'money'],
  agency: ['home', 'team', 'live', 'money'],
  creator: ['home', 'offers', 'live', 'connect'],
}
const tabNames: Record<string, string> = {
  home: '현황', apply: '신청', live: '라이브', orders: '주문', products: '상품',
  money: '정산', team: '팀', offers: '제휴', connect: 'TikTok',
}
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
  return (
    <Modal title={task.name} close={close}>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault()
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
            error(String(e))
          } finally {
            wait(false)
          }
        }}
      >
        {task.action==='onAir'&&task.base.status==='방송 중'&&<p>실제 방송을 시작한 뒤 링크를 확인하거나 공유 주소를 입력해 주세요. 확인을 누르면 메인에 방송 중으로 표시됩니다.</p>}
        {task.fields.map(([k, n, t = 'text', v]) => {
          const value = v ?? task.base[k] ?? ''
          const optional = n.includes('선택')
          return t === 'image' ? (
            <ImageField key={k} value={img} label={n} onChange={set} />
          ) : (
            <label key={k} className={t === 'checkbox' ? 'check' : ''}>
              {n}
              {Array.isArray(t) ? (
                <select name={k} required defaultValue={value}>
                  {!t.length && <option value="">먼저 연결할 자료를 등록하세요</option>}
                  {t.map((o) =>
                    Array.isArray(o) ? (
                      <option key={o[0]} value={o[0]}>
                        {o[1]}
                      </option>
                    ) : (
                      <option key={o}>{o}</option>
                    ),
                  )}
                </select>
              ) : t === 'checkbox' ? (
                <input name={k} type={t} defaultChecked={!!value} />
              ) : (
                <input
                  type={t}
                  required={!optional}
                  name={k}
                  min={t === 'number' ? 0 : undefined}
                  step={k === 'rate' ? 0.01 : undefined}
                  defaultValue={value}
                />
              )}
            </label>
          )
        })}
        {!task.fields.length && <p>{task.name} 작업을 진행하시겠어요?</p>}
        {err && <p role="alert">{err}</p>}
        <button className="btn primary" disabled={busy}>
          확인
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
}: {
  data: Row[]
  render: (r: Row) => ReactNode
  details?: (r: Row) => ReactNode
  tag?: string
}) {
  const [q, search] = useState(''),
    [n, count] = useState(10),
    [filter, choose] = useState('')
  const filtered = data.filter(
    (r) => (!filter || r[tag] === filter) && JSON.stringify(r).toLowerCase().includes(q.toLowerCase()),
  )
  const opts = [...new Set(data.map((r) => r[tag]).filter(Boolean))]
  return (
    <div className="records">
      <div className="toolbar">
        <Search size={17} />
        <input
          placeholder="목록 검색"
          aria-label="목록 검색"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        {!!opts.length && (
          <select aria-label="필터" value={filter} onChange={(e) => choose(e.target.value)}>
            <option value="">전체</option>
            {opts.map((o) => (
              <option key={o} value={o}>{(roles as Row)[o] || o}</option>
            ))}
          </select>
        )}
        <small>{filtered.length}건</small>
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
      {!filtered.length && <p className="noData">표시할 내역이 없습니다.</p>}
      {filtered.length > n && <button onClick={() => count(n + 10)}>더 보기</button>}
    </div>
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
function Profile({ u, run, demo }: { u: Row; run: (a: string, b: Row) => void; demo?: boolean }) {
  const [custom, set] = useState(u.custom || ''),
    [name, rename] = useState(u.name),
    [bio, edit] = useState(u.bio || '')
  return (
    <section className="profile stack">
      <div className="toolbar">
        <img src={avatar({ ...u, custom })} alt="프로필" />
        <button onClick={() => set('')}>기본 이미지로 복원</button>
      </div>
      <div className="avatars">
        {Array.from({ length: 50 }, (_, i) => '/img/a' + (i + 1) + '.webp').map((src, i) => (
          <button key={src} onClick={() => set(src)}>
            <img src={src} alt={'캐릭터 ' + (i + 1)} />
          </button>
        ))}
      </div>
      <ImageField label="직접 업로드" value={custom} onChange={set} />
      <label>
        표시 이름
        <input value={name} onChange={(e) => rename(e.target.value)} />
      </label>
      <label>
        소개
        <textarea value={bio} onChange={(e) => edit(e.target.value)} />
      </label>
      {['brand','creator'].includes(u.role) && <p>수정 후 쇼룸에 다시 공개하려면 관리자 확인이 필요합니다.</p>}
      <button className="solid" onClick={() => run('profile', { name, custom, bio })}>
        프로필 저장
      </button>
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
  const [data, set] = useState<Row>(),
    [mobile, show] = useState(false),
    [task, ask] = useState<Task>(),
    [message, notify] = useState('')
  const current = () => (nav[role].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home')
  const [page, go] = useState(current)
  useEffect(() => {
    const change = () => {
      if(current()==='home' && admin)api('dashboard').then(set).catch(()=>location.assign('/login'))
      go(current())
      show(false)
      window.scrollTo(0, 0)
    }
    addEventListener('hashchange', change)
    api('dashboard')
      .then(set)
      .catch(() => location.assign('/login'))
    return () => removeEventListener('hashchange', change)
  }, [])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => notify(''), 3800)
    return () => clearTimeout(timer)
  }, [message])
  if (!data) return <p>운영 정보를 불러오는 중…</p>
  const { items, products, skus, campaigns, lives, people, invites } = data as Record<string, Row[]>
  const run = async (a: string, b: Row) => {
    if (a === 'scope') b.grants = ['상품', '재고', '주문', '배송', '정산', '제휴'].filter((k) => b[k])
    const result = await api(a === 'unlink' ? 'unlink' : 'action/' + a, b)
    if (['profile', 'publish', 'restore'].includes(a)) {
      location.reload()
      return
    }
    set(await api('dashboard'))
    notify(result.duplicate ? '이미 등록된 주문입니다.' : '저장했습니다.')
  }
  const save = async (a: string, b: Row) => {
    try {
      await run(a, b)
    } catch (e) {
      notify(String(e))
    }
  }
  const action = (name: string, a: string, base: Row, fields: Field[] = []) => (
    <button onClick={() => ask({ name, action: a, base, fields })}>{name}</button>
  )
  const options = (arr: Row[], key = 'name'): Options =>
    arr.map((x) => [x.id, '#' + x.id + ' ' + x[key] + (x.person ? ' · ' + x.person : '')])
  const userOptions = (r: string) => options(people.filter((x) => x.role === r))
  const terms: Field[] = [
    ['cost', '공급가', 'number'],
    ['price', '판매가', 'number'],
    ['rate', '판매 수수료율 (%)', 'number'],
  ]
  const ext: Field = ['external', '외부 ID (선택)']
  const liveFields: Field[] = [
    ['campaign', '제휴 상품 · 크리에이터', options(campaigns.filter((x) => x.accepted))],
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
  const pending = admin ? people.filter((x) => ['brand', 'creator'].includes(x.role) && !x.visible) : []
  const sum = (k: string) => items.reduce((s, x) => s + (x[k] || 0), 0)
  const sales = items.reduce(
    (s, x) => s + (['취소', '반품'].includes(x.status) ? 0 : x.price * x.qty),
    0,
  )
  const upcoming = lives.filter((x) => x.status === '방송 예정').sort((x, y) => x.at.localeCompare(y.at))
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
  const orderList = (
    <List
      data={items}
      render={(x) => (
        <>
          <strong>{x.external}</strong>
          <span>{x.created.slice(0, 10)}</span>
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
                  {l.created} UTC · {l.method} {money(l.amount)}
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
            <img src={x.image || '/img/s2-m.webp'} alt="" />
            <strong>{x.name}</strong>
            <mark>
              {x.status}
              {x.visible ? ' · 공개' : ''}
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
          {admin && (
            <>
              {action('판매 권한·공개 검토', 'review', x, [
                ['status', '자료 및 권한 검토', ['검토', '승인', '보류']],
                ['visible', '편집숍 공개', 'checkbox'],
              ])}
              {action('SKU 추가', 'sku', { product: x.id }, [
                ['name', '옵션명'],
                ext,
                ['stock', '재고', 'number'],
                ...terms,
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
                    <summary>조건 이력 (UTC)</summary>
                    {data.terms
                      .filter((t: Row) => t.sku === s.id)
                      .map((t: Row) => (
                        <p key={t.id}>
                          {t.created} · 공급 {money(t.cost)} / 판매 {money(t.price)} / {t.rate}%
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
  const liveList = (
    <List
      data={lives}
      render={(x) => (
        <>
          <strong>{x.title}</strong>
          <span>{x.person}</span>
          <mark>{x.status}</mark>
          <span>{x.at.replace('T', ' ')}</span>
        </>
      )}
      details={(x) => (
        <>
          <p>
            {x.visible ? '공개' : '비공개'} · {x.test ? '시연' : '수동 편성'} · 순서 {x.priority} ·{' '}
            {x.link}
          </p>
          {(admin || ((creator || agency) && !x.visible)) &&
            action('방송 수정', 'live', { ...x, at: x.at.replace(' ', 'T').slice(0, 16) }, liveFields)}
          {(admin || ((creator || agency) && !x.visible)) &&
            x.status !== '방송 중' &&
            action('방송 삭제', 'removeLive', { id: x.id })}
        </>
      )}
    />
  )
  function content(): ReactNode {
    switch (page) {
      case 'home':
        return (
          <>
            {stats}
            <div className="overview">
              <article>
                <Radio />
                <h3>다가오는 방송</h3>
                <h2>{upcoming[0]?.title || '편성 대기 중'}</h2>
                <p>{upcoming[0]?.at.replace('T', ' ')}</p>
                <a href="#live">
                  일정 확인 <ArrowUpRight size={16} />
                </a>
              </article>
              <article>
                <Handshake />
                <h3>{admin ? '신규 접수' : '제휴 캠페인'}</h3>
                <h2>
                  {admin
                    ? data!.requests.filter((x: Row) => x.kind !== '문의' && x.status === '접수').length
                    : campaigns.length}
                  건
                </h2>
                <a href={admin ? '#apply' : brand ? '#products' : '#offers'}>
                  내역 확인 <ArrowUpRight size={16} />
                </a>
              </article>
            </div>
            {admin && !!pending.length && <a className="supportSummary" href="#people"><Users size={18}/>쇼룸 공개 대기 {pending.length}건 <ChevronRight size={17}/></a>}
            {admin && <a className="supportSummary" href="#ask"><Inbox size={18}/>문의 관리 · 답변 대기 {data!.requests.filter((x:Row)=>x.kind==='문의' && x.status==='접수').length}건 <ChevronRight size={17}/></a>}
            <h3>최근 판매 내역</h3>
            {orderList}
          </>
        )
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
                <span>{x.created}</span>
              </>
            )}
            details={(x) => (
              <>
                {Object.entries(JSON.parse(x.detail)).map(([k, v]) => (
                  <p key={k}>
                    {labels[k]} · {String(v)}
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
                ])}
              </>
            )}
          />
        )
      case 'team':
      case 'people':
        return (
          <>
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
              data={admin ? [...pending, ...people.filter((x) => !pending.includes(x))] : people}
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
                  <span>{x.agency && '소속 #' + x.agency}</span>
                </>
              )}
              details={(x) => (
                <>
                  <p>{x.bio || '등록된 소개가 없습니다.'}</p>
                  {admin &&
                    ['brand','creator'].includes(x.role) &&
                    action(x.visible ? '쇼룸 비공개' : '쇼룸 공개', 'brand', {
                      id: x.id,
                      visible: !x.visible,
                    })}
                </>
              )}
            />
            {agency && !!invites.length && <h3>보낸 초대</h3>}
            {agency &&
              invites.map((i) => (
                <p key={i.id}>
                  {i.person} · {i.status}
                </p>
              ))}
          </>
        )
      case 'products':
        return (
          <>
            {(admin || brand) &&
              action('상품 제안', 'product', {}, [
                ...(admin
                  ? ([
                      ['brand', '브랜드', userOptions('brand')],
                      ['shop', '운영 상점', options(data!.shops)],
                    ] as Field[])
                  : []),
                ['name', '상품명'],
                ['info', '공개 상품 설명'],
                ['evidence', '판매 권한 · 자료 (비공개, 선택)'],
                ext,
                ['link', 'TikTok Shop 링크 (선택)', 'url'],
                ['image', '상품 이미지', 'image'],
              ])}
            {admin &&
              action('위임 상점 등록', 'shop', {}, [
                ['brand', '브랜드', userOptions('brand')],
                ['name', '상점명'],
                ['external', '외부 상점 ID'],
              ])}
            {productList}
          </>
        )
      case 'offers':
        return (
          <>
            {creator &&
              invites
                .filter((i) => i.status === '초대')
                .map((i) => (
                  <p key={i.id} className="inviteNotice">
                    {i.team}에서 소속 초대를 보냈습니다. {action('소속 초대 수락', 'join', { id: i.id })}
                  </p>
                ))}
            {admin && <p>상품·옵션·재고에서 승인한 상품을 열어 제안할 수 있습니다.</p>}
            <List
              data={campaigns.map((c) => ({ ...c, status: c.accepted ? '수락' : '제안 중' }))}
              render={(x) => (
                <>
                  <strong>{x.name}</strong>
                  <span>{x.person}</span>
                  <mark>{x.status}</mark>
                  <span>Shop {x.confirmed ? '확인' : '대기'}</span>
                </>
              )}
              details={(x) => (
                <>
                  <p>사이트 수락과 TikTok Shop 확인은 별도로 기록됩니다. 샘플·교육 진행은 샘플·교육·리허설 메뉴에서 관리합니다.</p>
                  {creator && !x.accepted && action('제안 수락', 'accept', { campaign: x.id })}
                  {admin &&
                    action(x.confirmed ? 'Shop 확인 취소' : 'Shop 수동 확인', 'confirm', {
                      id: x.id,
                      confirmed: !x.confirmed,
                    })}
                  {admin && action('제휴 삭제', 'removeCampaign', { id: x.id })}
                </>
              )}
            />
          </>
        )
      case 'training':
        return (
          <>
            <p>
              {agency
                ? '소속 크리에이터의 샘플 수령과 교육 진행을 확인합니다. 상태 변경은 크리에이터와 관리자가 합니다.'
                : '수락된 제휴의 샘플 발송과 교육·리허설 진행을 기록합니다.'}
            </p>
            <List
              data={campaigns.filter((c) => c.accepted).map((c) => ({ ...c, status: c.lesson }))}
              render={(x) => (
                <>
                  <strong>{x.name}</strong>
                  <span>{x.person}</span>
                  <mark>{x.status}</mark>
                  <span>샘플 {x.sample}</span>
                </>
              )}
              details={(x) => (
                <>
                  <p>
                    샘플 {x.sample} · {x.lesson} · Shop {x.confirmed ? '확인' : '대기'}
                  </p>
                  {!agency &&
                    action('샘플·교육 업데이트', 'training', { ...x, campaign: x.id }, [
                      ['sample', '샘플', ['준비', '발송', '수령']],
                      ['lesson', '진행 상태', ['교육 전', '교육 중', '교육 완료', '리허설 완료']],
                    ])}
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
                <img src={x.image||'/img/hero-m.webp'} alt=""/>
                <div><strong>{x.title}</strong><p>{x.person} · {x.status}{x.hasStream?' · HLS 준비됨':''}{x.test?' · 시연':''}</p></div>
                <div className="goLive">{action(x.status==='방송 중'?'링크 변경':'LIVE 링크 입력','onAir',{id:x.id,status:'방송 중',link:x.link || x.suggestedLink || ''},[['link',x.hasStream?'TikTok LIVE 공유 링크 (선택)':'TikTok LIVE 공유 링크','url']])}
                {x.status==='방송 중'&&action('방송 종료','onAir',{id:x.id,status:'종료'})}</div>
                </article>)}
              </div>
              {!admin&&<p>신규 편성은 관리자 공개 후 시작할 수 있습니다. {agency?'소속 크리에이터의 수락된 제휴만 선택할 수 있습니다.':''}</p>}
            </>}
            {creator&&<a className="shortConnect" href="#connect">일반 숏폼 등록 · TikTok 계정 연동 <ArrowUpRight size={16}/></a>}
            {liveList}
          </>
        )
      case 'orders':
        return (
          <>
            {admin &&
              action('수동 주문 등록', 'order', {}, [
                ['external', '외부 주문 ID'],
                ['campaign', '제휴', options(campaigns.filter((c) => c.accepted && c.confirmed))],
                [
                  'sku',
                  'SKU',
                  options(
                    skus.map((s) => ({
                      ...s,
                      name: products.find((x) => x.id === s.product)?.name + ' · ' + s.name,
                    })),
                  ),
                ],
                ['qty', '수량', 'number', 1],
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
            {orderList}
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
              마지막 연결 {tiktok?.updated || '없음'}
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
              {data!.sync?.updated}
            </p>
            {admin && (
              <>
                <p>
                  한국 상점의 승인 범위는 관리자가 확인해 기록합니다. 기록만으로 공식 API에 연결되지는
                  않습니다.
                </p>
                {data!.shops.map((s: Row) => (
                  <div key={s.id}>
                    {s.name} · KR · {s.grants || '권한 대기'}{' '}
                    {action(
                      '승인 범위 기록',
                      'scope',
                      { id: s.id },
                      ['상품', '재고', '주문', '배송', '정산', '제휴'].map((k) => [
                        k,
                        k,
                        'checkbox',
                        s.grants?.split(',').includes(k),
                      ]),
                    )}
                    {action('상점 삭제', 'removeShop', { id: s.id })}
                  </div>
                ))}
                {action('연결 설정 점검', 'retry', {})}
              </>
            )}
            <h3>LIVE · 게시물</h3>
            <p>관리자 상태 표시 · 공식 링크와 게시물 플레이어 사용</p>
          </section>
          </>
        )
      case 'logs':
        return (
          <List
            data={data!.logs}
            tag="action"
            render={(x) => (
              <>
                <strong>{x.name}</strong>
                <mark>{x.action}</mark>
                <span>{x.created}</span>
              </>
            )}
            details={(x) => <p>대상 {x.target || '사이트'}</p>}
          />
        )
      case 'site':
        return <Editor initial={data!.draft || d.config} history={data!.history} run={save} />
      case 'profile':
        return <Profile u={u} run={save} demo={d.demo} />
    }
  }
  return (
    <main className="dash">
      {mobile && <button className="veil" aria-label="닫기" onClick={() => show(false)} />}
      <aside className={mobile ? 'open' : ''}>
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
        <nav aria-label="운영 메뉴">
          {nav[role].map((k) => {
            const [name, Icon] = pages[k]
            return (
              <a
                key={k}
                href={'#' + k}
                className={k === page ? 'chosen' : ''}
                onClick={() => show(false)}
              >
                <Icon size={18} />
                {name}
              </a>
            )
          })}
        </nav>
        <div className="bottom">
          <a href="/">
            <Home size={17} />
            메인으로
          </a>
          <button
            onClick={async () => {
              await api('logout', {})
              location.assign('/')
            }}
          >
            <LogOut size={17} />
            로그아웃
          </button>
        </div>
      </aside>
      <div className="workspace">
        <div className="heading">
          <button aria-expanded={mobile} aria-label="대시보드 메뉴" onClick={() => show(!mobile)}>
            <Menu />
          </button>
          <h1>{pages[page][0]}</h1>
          <mark>
            {d.demo ? '시연' : '수동'} · {(roles as Row)[role]}
          </mark>
        </div>
        <div key={page} className="area">
          {content()}
        </div>
      </div>
      <nav className="tabbar" aria-label="빠른 메뉴">
        {tabs[role].filter((k) => nav[role].includes(k)).map((k) => {
          const Icon = pages[k][1]
          return (
            <a key={k} href={'#' + k} aria-label={pages[k][0]} className={page === k ? 'chosen' : ''} aria-current={page === k ? 'page' : undefined}>
              <Icon size={20} />
              <span>{tabNames[k]}</span>
            </a>
          )
        })}
        <button aria-expanded={mobile} onClick={() => show(true)}>
          <Menu size={20} />
          <span>전체 메뉴</span>
        </button>
      </nav>
      {message && (
        <div role="status" className="toast">
          {message}
        </div>
      )}
      {task && (
        <DialogForm task={task} close={() => ask(undefined)} submit={(b) => run(task.action, b)} />
      )}
    </main>
  )
}
