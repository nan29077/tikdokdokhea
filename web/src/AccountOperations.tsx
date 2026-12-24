import { useState } from 'react'
import { ArrowUpRight, ChevronRight, Search, Users, Store, UserCircle } from 'lucide-react'
import type { Row } from './catalog'
import type { Kit } from './partner'
import { money } from './shared'
import { accountRoles, scopeAccount } from './accountScope'
import { periodItems } from './adminStats'

const names: Record<string, string> = { creator: '셀러', agency: '에이전시', brand: '브랜드' }
const icons = [UserCircle, Users, Store]
export const accountHref = (id: number, page = 'operations') => '#' + page + '?account=' + id

function AccountDetail({ kit, person }: { kit: Kit; person: Row }) {
  const d = scopeAccount(kit.data, person)
  const agency = person.role === 'agency',
    brand = person.role === 'brand'
  const sum = d.items.reduce((s, i) => (['취소', '반품'].includes(i.status) ? s : s + i.price * i.qty), 0)
  const team = (kit.data.people as Row[]).filter((p) => d.team.has(p.id))
  const available = (kit.data.people as Row[]).filter(
    (p) => p.role === 'creator' && p.visible && !p.agency && !d.invites.some((x) => x.creator === p.id && ['초대', '거절', '동의 대기', '승인 대기'].includes(x.status)),
  )
  const groups: [string, string, number][] = [
    ['people', '파트너 관리', 1],
    ['matches', '제휴 요청', d.matches.length],
    ['products', '상품', d.products.length],
    ['offers', '지정 제휴', d.campaigns.filter((x) => !x.tap).length],
    ['tapOffers', 'TAP 연결 제휴', d.campaigns.filter((x) => x.tap).length],
    ['training', '샘플·교육', d.campaigns.filter((x) => x.accepted).length],
    ['live', '라이브·숏폼', d.lives.length],
    ['orders', '주문 항목', d.items.length],
    ['money', '판매 수량', d.items.reduce((s, x) => (['취소', '반품'].includes(x.status) ? s : s + x.qty), 0)],
    ['billing', '고정비 청구', d.charges.length],
    ['logs', '최근 운영 이력', d.logs.length],
  ]
  if (brand || agency) groups.push(['ranking', '전용 챌린지', d.challenges.length])
  if (brand) groups.push(['shops', '위임 샵', d.shops.length])
  else
    groups.push(
      ['creators', '틱톡 계정', d.accounts.length],
      ['board', '셀러 성과 보드', d.board.creators.length],
      ['links', '소속 계약', d.links.length],
      ['violations', '위반 기록', d.violations.length],
      ['fees', '관리 수수료 정산', d.fees.length],
    )
  if (agency) groups.push(['templates', '전용 템플릿', d.templates.length], ['leads', '영입 리드', d.leads.length])
  const fee = kit.data.feeAdmin.people.find((x: Row) => x.id === person.id)
  return (
    <div className="opsHome accountDetail">
      <section className="opsPanel">
        <div className="opsTitle">
          <h3>
            {person.name} · {names[person.role]} #{person.id}
          </h3>
          <a href="#operations">
            계정 목록
            <ChevronRight />
          </a>
        </div>
        <p>
          {agency ? '현재 등록된 소속 셀러 ' + team.length + '명 기준' : person.visible ? '쇼룸 공개' : '쇼룸 비공개'} ·
          누적 판매 {money(sum)} · 진행 제휴 {d.campaigns.filter((x) => x.stage === '진행').length}건
        </p>
        <div className="roleShortcuts accountShortcuts">
          {groups.map(([key, label, n]) => (
            <a key={key} href={accountHref(person.id, key)}>
              <small>
                {label}
                <ArrowUpRight size={15} />
              </small>
              <b>{n.toLocaleString('ko-KR')}</b>
            </a>
          ))}
        </div>
      </section>
      <section className="opsPanel">
        <div className="opsTitle">
          <h3>수수료 설정</h3>
          <a href="#feeset">
            전체 수수료 관리
            <ChevronRight />
          </a>
        </div>
        {fee &&
          Object.entries(fee.fees as Record<string, Row>).map(([kind, rule]) => {
            const label = kit.data.feeAdmin.kinds.find((x: Row) => x.key === kind)?.label
            return (
              <div key={kind} className="opsEvent">
                <div>
                  {label} · {rule.value}%<small>{rule.source}</small>
                </div>
                {kit.action('개별 지정', 'feeRule', { kind, target: person.id }, [
                  ['rate', label + ' (%)', 'number', rule.value],
                  ['memo', '메모 (선택)'],
                ])}
              </div>
            )
          })}
        <small>판매 시점의 계약 조건에 따라 실제 적용률이 달라질 수 있습니다.</small>
      </section>
      {!brand && (
        <section className="opsPanel">
          <div className="opsTitle">
            <h3>{agency ? '소속 셀러·초대' : '에이전시 초대'}</h3>
            {agency &&
              !!available.length &&
              kit.action('셀러 초대', 'invite', { agency: person.id }, [
                ['id', '공개 무소속 셀러', available.map((p) => [p.id, p.name + ' #' + p.id])],
              ])}
          </div>
          {agency &&
            team.map((p) => (
              <a key={p.id} className="opsEvent" href={accountHref(p.id)}>
                {p.name} #{p.id}
                <ChevronRight />
              </a>
            ))}
          {d.invites.map((x) => (
            <div key={x.id} className="opsEvent">
              {agency ? x.person : x.team} · {x.status}
              {x.status === '초대' && kit.action('초대 취소', 'cancelInvite', { id: x.id })}
              {x.status === '거절' && kit.action('거절 기록 지우기 (다시 초대 가능)', 'cancelInvite', { id: x.id })}
            </div>
          ))}
          {!d.invites.length && (!agency || !team.length) && <p>표시할 내역이 없습니다.</p>}
        </section>
      )}
    </div>
  )
}

export function AccountOperations({ kit, id }: { kit: Kit; id: number }) {
  const [role, pick] = useState('creator')
  const [q, search] = useState('')
  const [days, period] = useState(0)
  const [limit, show] = useState(15)
  const data = kit.data
  const people = (data.people as Row[]).filter((p) => accountRoles.includes(p.role) && !p.left_at)
  const selected = people.find((p) => p.id === id)
  if (selected) return <AccountDetail person={selected} kit={kit} />
  const rows = new Map(
    people.map((p) => [
      p.id,
      { ...p, id: p.id, role: p.role, name: p.name, agency: p.agency, sales: 0, qty: 0, active: 0, live: 0 },
    ]),
  )
  const recipients = (seller: number, brand: number) => [
    rows.get(seller),
    rows.get(rows.get(seller)?.agency),
    rows.get(brand),
  ]
  for (const x of periodItems(data.items, days, Date.now())) {
    if (['취소', '반품'].includes(x.status)) continue
    for (const r of recipients(x.creatorId, x.brand))
      if (r) {
        r.sales += x.price * x.qty
        r.qty += x.qty
      }
  }
  const campaigns = new Map<number, Row>()
  for (const c of data.campaigns) {
    campaigns.set(c.id, c)
    if (c.stage === '진행') for (const r of recipients(c.creator, c.brand)) if (r) r.active++
  }
  for (const l of data.lives) {
    const c = campaigns.get(l.campaign)
    if (c && ['방송 중', '방송 예정'].includes(l.status))
      for (const r of recipients(c.creator, c.brand)) if (r) r.live++
  }
  const list = [...rows.values()]
    .filter((p) => p.role === role && (p.name + ' #' + p.id).toLowerCase().includes(q.toLowerCase().trim()))
    .sort((a, b) => b.sales - a.sales || b.active - a.active || a.id - b.id)
  return (
    <div className="opsHome accountDirectory">
      <div className="roleTabs">
        {accountRoles.map((key, i) => {
          const Icon = icons[i]
          return (
            <button
              key={key}
              aria-pressed={role === key}
              onClick={() => {
                pick(key)
                search('')
                show(15)
              }}
            >
              <Icon size={20} />
              {names[key]} <b>{people.filter((p) => p.role === key).length}</b>
            </button>
          )
        })}
      </div>
      <section className="opsPanel">
        <div className="opsTitle opsControls">
          <label className="accountQuery">
            <Search size={17} />
            <input
              aria-label="계정 검색"
              placeholder="이름 또는 계정 번호"
              value={q}
              onChange={(e) => {
                search(e.target.value)
                show(15)
              }}
            />
          </label>
          <div role="group" aria-label="계정별 판매 기간">
            {[0, 1, 7, 30].map((x) => (
              <button key={x} aria-pressed={days === x} onClick={() => period(x)}>
                {!x ? '전체' : x === 1 ? '오늘' : x + '일'}
              </button>
            ))}
          </div>
        </div>
        <small>
          검색 결과 {list.length}명 · 기간 내 판매액순 · 취소·반품 제외
          {role === 'agency' ? ' · 현재 등록 소속 기준' : ''} · 제휴와 방송은 현재 상태
        </small>
        {list.slice(0, limit).map((p) => (
          <a className="accountRow" key={p.id} href={accountHref(p.id)}>
            <div>
              <strong>{p.name}</strong>
              <small>
                #{p.id} {p.agency && rows.get(p.agency)?.name}
              </small>
            </div>
            <span>
              진행 제휴 <b>{p.active}</b>
            </span>
            <span>
              진행·예정 방송 <b>{p.live}</b>
            </span>
            <div>
              <b>{money(p.sales)}</b>
              <small>판매 {p.qty.toLocaleString('ko-KR')}개</small>
            </div>
            <ChevronRight size={18} />
          </a>
        ))}
        {!list.length && <p className="opsEmpty">표시할 계정이 없습니다.</p>}
        {list.length > limit && <button onClick={() => show(limit + 15)}>더 보기</button>}
      </section>
    </div>
  )
}
