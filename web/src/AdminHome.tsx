import { useState } from 'react'
import {
  ArrowUpRight,
  CalendarClock,
  ChartColumn,
  CheckCheck,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  Coins,
  FileSignature,
  Handshake,
  Megaphone,
  Package,
  Radio,
  RefreshCw,
  ShoppingBag,
  Store,
  Users,
  Wallet,
} from 'lucide-react'
import type { Row } from './catalog'
import { koreanDay, orderDay, salesSummary, type WorkItem } from './adminStats'
import { RoleCalendar, RoleFocus } from './RolePanels'
import { money, thumbnail } from './shared'
import './admin-home.css'

type Tasks = WorkItem[]
const number = (n: number) => n.toLocaleString('ko-KR')
const periods = [
  [0, '전체'],
  [1, '오늘'],
  [7, '7일'],
  [30, '30일'],
] as const
const orderLink = (view: string, days = 0) => '#orders?' + new URLSearchParams({ view, days: String(days) })

function SalesTrend({ items, now }: { items: Row[]; now: number }) {
  const [selected, select] = useState(6)
  const dates = Array.from({ length: 7 }, (_, i) => koreanDay(now - (6 - i) * 86400000))
  const totals = dates.map(() => 0)
  for (const item of items) {
    if (['취소', '반품'].includes(item.status)) continue
    const index = dates.indexOf(orderDay(item))
    if (index >= 0) totals[index] += item.qty * item.price
  }
  const max = Math.max(1, ...totals)
  return (
    <div className="salesTrend">
      <div className="opsTitle">
        <h3>
          <ChartColumn />
          최근 7일 판매
        </h3>
        <small aria-live="polite">
          {dates[selected].slice(5).replace('-', '/')} · {money(totals[selected])}
        </small>
      </div>
      <div className="trendBars">
        {dates.map((day, i) => (
          <button
            key={day}
            aria-label={day + ' 판매 ' + money(totals[i])}
            aria-pressed={selected === i}
            onClick={() => select(i)}
          >
            <i style={{ height: totals[i] ? Math.max(4, Math.round((totals[i] / max) * 65)) : 2 }} />
            {i === 6 ? '오늘' : day.slice(5).replace('-', '/')}
          </button>
        ))}
      </div>
    </div>
  )
}

function WorkQueue({ tasks, items, now }: { tasks: Tasks; items?: Row[]; now: number }) {
  const [expanded, expand] = useState(false)
  return (
    <section className="opsPanel opsQueue">
      <div className="opsTitle">
        <h3>
          <ClipboardCheck />
          확인할 업무
        </h3>
        <strong>{number(tasks.reduce((sum, t) => sum + t.count, 0))}건</strong>
      </div>
      {tasks.slice(0, expanded ? undefined : 5).map(({ key, label, count, view }) => (
        <a key={label} href={view ? orderLink(view) : '#' + key}>
          <span>{label}</span>
          <b>{number(count)}</b>
          <ChevronRight size={16} />
        </a>
      ))}
      {!tasks.length && (
        <p className="opsEmpty">
          <CheckCheck size={20} />
          대기 중인 업무가 없습니다.
        </p>
      )}
      {tasks.length > 5 && (
        <button aria-expanded={expanded} onClick={() => expand(!expanded)}>
          {expanded ? '접기' : '업무 ' + (tasks.length - 5) + '종 더 보기'}
        </button>
      )}
      {items && <SalesTrend items={items} now={now} />}
    </section>
  )
}

function PartnerSummary({ data, today }: { data: Row; today: string }) {
  const { campaigns, shops, links, tap, products, people, skus, contracts } = data as Record<string, Row[]>
  const direct = campaigns.filter((x) => !x.tap)
  const channelCards = [
    {
      key: 'shops',
      title: 'TSP',
      subtitle: '샵 위임',
      Icon: Store,
      stats: [
        ['활성 샵', shops.filter((x) => x.auth_status === '활성' && x.auth_expires >= today).length],
        ['위임 대기', shops.filter((x) => x.auth_status === '대기').length],
        ['진행 계약', contracts.filter((x) => x.status === '진행').length],
      ],
    },
    {
      key: 'tap',
      title: 'TAP',
      subtitle: '캠페인',
      Icon: Megaphone,
      stats: [
        ['모집 중', tap.filter((x) => x.status === '모집').length],
        ['진행 중', tap.filter((x) => x.status === '진행').length],
        ['연결 제휴', campaigns.filter((x) => x.tap && x.stage !== '종료').length, 'tapOffers'],
      ],
    },
    {
      key: 'offers',
      title: '지정 제휴',
      subtitle: '',
      Icon: Handshake,
      stats: [
        ['제안 중', direct.filter((x) => x.stage === '제안').length],
        ['진행 중', direct.filter((x) => x.stage === '진행').length],
        ['수락 후 Shop 미확인', direct.filter((x) => x.stage !== '종료' && x.accepted && !x.confirmed).length],
      ],
    },
    {
      key: 'links',
      title: 'CAP',
      subtitle: '소속 계약',
      Icon: FileSignature,
      stats: [
        ['동의 요청', links.filter((x) => x.status === '요청').length],
        ['승인 대기', links.filter((x) => x.status === '승인 대기').length],
        ['연결 중', links.filter((x) => x.status === '연결').length],
      ],
    },
  ]
  const partners = (role: string) => number(people.filter((x) => x.role === role && !x.left_at).length)
  return (
    <section className="opsPanel">
      <div className="opsTitle">
        <h3>
          <Users />
          파트너·제휴 현황
        </h3>
        <a href="#people">
          파트너 관리 <ChevronRight />
        </a>
      </div>
      <div className="opsChannels">
        {channelCards.map(({ key, title, subtitle, Icon, stats }) => (
          <div key={key}>
            <a href={'#' + key}>
              <Icon size={18} />
              <strong>
                {title} {subtitle}
              </strong>
              <ArrowUpRight size={16} />
            </a>
            {stats.map(([label, count, target]) => (
              <a key={label} href={'#' + (target || key)}>
                {label}
                <b>{number(Number(count))}</b>
              </a>
            ))}
          </div>
        ))}
      </div>
      <div className="opsAssets">
        <a href="#people">
          <Users />
          브랜드 {partners('brand')} · 에이전시 {partners('agency')} · 크리에이터 {partners('creator')}
        </a>
        <a href="#products">
          <Package />
          상품 {number(products.length)} · SKU {number(skus.length)} · 품절{' '}
          {number(skus.filter((x) => !x.stock).length)}
        </a>
      </div>
    </section>
  )
}

function Schedule({ data, today, role }: { data: Row; today: string; role: string }) {
  const { lives, expiring, links, handovers } = data as Record<string, Row[]>
  const broadcasts = lives
    .filter((x) => x.status === '방송 중' || x.status === '방송 예정')
    .sort(
      (a, b) =>
        Number(b.status === '방송 중') - Number(a.status === '방송 중') ||
        a.at.replace('T', ' ').localeCompare(b.at.replace('T', ' ')),
    )
  const deadlines = [
    ...expiring.map((x) => ({ key: 'shops', id: x.id, label: '샵 위임 · ' + x.name, date: x.auth_expires })),
    ...links
      .filter((x) => x.status === '연결' && x.left <= 30)
      .map((x) => ({ key: 'links', id: x.id, label: 'CAP · ' + x.party + ' · ' + x.creatorName, date: x.expires })),
  ].sort((a, b) => a.date.localeCompare(b.date))
  const waiting = handovers.filter((x) => x.status === '동의 대기').length
  return (
    <div className="opsPair">
      <section className="opsPanel">
        <div className="opsTitle">
          <h3>
            <Radio />
            라이브 편성
          </h3>
          <a href="#live">
            방송 일정 <ChevronRight />
          </a>
        </div>
        {broadcasts.slice(0, 3).map((x) => (
          <a className="opsEvent" key={x.id} href="#live">
            <img src={thumbnail(x.image || '/img/hero-m.webp')} alt="" />
            <div>
              <b>{x.title}</b>
              <small>
                {x.person} · {x.at.replace('T', ' ').slice(0, 16)}
              </small>
            </div>
            <mark>{!x.visible ? '비공개' : x.status}</mark>
          </a>
        ))}
        {!broadcasts.length && <p className="opsEmpty">진행 중이거나 예정된 방송이 없습니다.</p>}
      </section>
      {role !== 'admin' ? (
        <RoleCalendar data={data} role={role} />
      ) : (
        <section className="opsPanel">
          <div className="opsTitle">
            <h3>
              <CalendarClock />
              계약 만료·동의 대기
            </h3>
          </div>
          {waiting > 0 && (
            <a className="opsEvent" href="#people">
              크리에이터 계정 전달 · 동의 대기 {waiting}건<ChevronRight size={16} />
            </a>
          )}
          {deadlines.map((x) => (
            <a className="opsEvent" key={x.key + x.id} href={'#' + x.key}>
              <div>{x.label}</div>
              <small>
                {x.date < today ? '기한 경과' : '만료'} {x.date}
              </small>
            </a>
          ))}
          {!deadlines.length && !waiting && (
            <p className="opsEmpty">15일 내 샵 위임 만료, 30일 내 소속 계약 만료 및 동의 대기 건이 없습니다.</p>
          )}
        </section>
      )}
    </div>
  )
}

export function DashboardHome({
  data,
  role,
  tasks,
  refresh,
  notify,
}: {
  data: Row
  role: string
  tasks: Tasks
  refresh: () => Promise<void>
  notify: (message: string) => void
}) {
  const [days, period] = useState(0)
  const [busy, loading] = useState(false)
  const now = Date.now()
  const summary = salesSummary(data.items, days, now)
  const admin = role === 'admin',
    brand = role === 'brand',
    agency = role === 'agency'
  const orders = admin || brand ? 'orders' : 'money'
  const metrics = [
    { label: '판매액', value: money(summary.sales), Icon: Wallet, key: 'money' },
    { label: '판매 수량', value: number(summary.qty) + '개', Icon: ShoppingBag, key: orders },
    {
      label: brand ? '위탁 공급액' : '예상 수수료',
      value: money(brand ? summary.supply : summary.estimate),
      Icon: Coins,
      key: 'money',
    },
    brand
      ? { label: '배송 완료', value: number(summary.stages[2].count) + '건', Icon: CircleCheck, key: 'orders' }
      : {
          label: agency ? '관리 수수료' : admin ? '확정 수수료' : '공제 후 예상',
          value: money(agency ? summary.management : admin ? summary.actual : summary.net),
          Icon: CircleCheck,
          key: 'money',
        },
  ]
  return (
    <div className="opsHome" data-role={role}>
      <div className="opsTitle opsControls">
        <h2>{admin ? '판매 요약' : agency ? '소속 판매' : brand ? '상품 판매' : '내 판매'}</h2>
        <div role="group" aria-label="판매 요약 및 주문 현황 기간">
          {periods.map(([value, label]) => (
            <button key={label} aria-pressed={days === value} onClick={() => period(value)}>
              {label}
            </button>
          ))}
        </div>
        <button
          disabled={busy}
          aria-label="운영 현황 새로고침"
          onClick={async () => {
            loading(true)
            try {
              await refresh()
              notify('운영 현황을 새로 불러왔습니다.')
            } catch {
              notify('운영 현황을 불러오지 못했습니다. 다시 시도해 주세요.')
            } finally {
              loading(false)
            }
          }}
        >
          <RefreshCw size={16} />
        </button>
      </div>
      <div className={'metrics opsMetrics' + (metrics.some((m) => m.value.length > 12) ? ' wideAmounts' : '')}>
        {metrics.map(({ label, value, Icon, key }) => (
          <a key={label} href={'#' + key}>
            <span>
              <Icon size={17} />
              {label}
              <ArrowUpRight size={15} />
            </span>
            <strong>{value}</strong>
          </a>
        ))}
      </div>
      <small>
        주문일(한국, CSV 주문일 또는 등록일) · 취소·반품 제외 ·{' '}
        {brand ? '공급가는 주문 당시 기준' : agency ? '관리 수수료는 주문별 예상·확정액 기준' : '예상액은 확정분 포함'}
      </small>
      {admin && (
        <a className="accountEntry" href="#operations">
          <Users size={19} />
          <strong>계정별 운영 현황</strong>
          <span>셀러 · 에이전시 · 브랜드</span>
          <ChevronRight size={17} />
        </a>
      )}
      <div className="opsPair">
        {!admin ? (
          <RoleFocus role={role} data={data} today={koreanDay(now)} />
        ) : (
          <section className="opsPanel opsOrders">
            <div className="opsTitle">
              <h3>
                <ChartColumn />
                주문 항목별 현황
              </h3>
              <a href="#orders">
                주문 관리 <ChevronRight />
              </a>
            </div>
            {summary.stages.map(({ label, count, amount }) => (
              <a href={orderLink(label, days)} key={label}>
                <span>{label}</span>
                <div>
                  <i style={{ width: (summary.count ? (count / summary.count) * 100 : 0) + '%' }} />
                </div>
                <b>{number(count)}건</b>
                <span>{money(amount)}</span>
              </a>
            ))}
            <small>
              전체 {number(summary.count)}건 중 수수료 확정 {number(summary.settled)}건
            </small>
          </section>
        )}
        <WorkQueue tasks={tasks} items={admin ? undefined : data.items} now={now} />
      </div>
      {admin && <PartnerSummary data={data} today={koreanDay(now)} />}
      <Schedule data={data} role={role} today={koreanDay(now)} />
      <div className="opsTitle">
        <h3>최근 판매 내역</h3>
        <a href={'#' + orders}>
          {admin || brand ? '주문 관리' : '판매 성과'} <ChevronRight />
        </a>
      </div>
    </div>
  )
}
