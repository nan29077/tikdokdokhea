import { ArrowUpRight, ChevronRight, Package, Trophy, Users, CalendarDays } from 'lucide-react'
import { chargeSummary, koreanDay, type WorkItem } from './adminStats'
import type { Row } from './catalog'
import { money } from './shared'

export function partnerTasks(data: Row, role: string, inAgency = false): WorkItem[] {
  const { campaigns, invites, links, handovers, charges, fees, tapProducts, products, skus, violations, lives, linkChanges } =
    data as Record<string, Row[]>
  const open = campaigns.filter((c) => c.stage !== '종료')
  const accepted = open.filter((c) => c.accepted)
  const count = (rows: Row[], status: string) => rows.filter((x) => x.status === status).length
  const tasks: WorkItem[] = []
  const add = (key: string, label: string, count: number) => {
    if (count) tasks.push({ key, label, count })
  }
  if (role === 'brand') {
    add('billing', '결제 대기 고정비', count(charges, '결제 대기'))
    add(
      'live',
      '방송 일정 승인',
      lives.filter((l) => l.pricing && l.pricing !== '커미션형' && l.fixed_fee && l.status === '방송 예정' && l.brand_ok === 0 && !l.overdue).length,
    )
    add(
      'training',
      '샘플 발송 대기',
      accepted.filter((c) => c.sample === '승인' && c.sample_rule !== '샘플 없음').length,
    )
    add('training', '제출 콘텐츠 검수', accepted.filter((c) => c.content_review === '검토 대기').length)
    add('products', '보류된 상품 확인', count(products, '보류'))
    add('products', '품절 옵션', skus.filter((s) => !s.stock).length)
    add('shops', '샵 위임 만료 확인', data.expiring.length)
    // 끝난 캠페인의 반려 상품은 다시 낼 수 없으므로 할 일에서 뺍니다.
    const day = koreanDay(Date.now())
    const tapOpen = new Set((data.tap as Row[]).filter((t) => t.status !== '종료' && !(t.ends && t.ends < day)).map((t) => t.id))
    add('tap', '반려된 캠페인 상품', count(tapProducts.filter((x) => tapOpen.has(x.campaign)), '반려'))
    add('open', '오픈 제휴 신청 검토', count(data.openApps || [], '대기'))
    add('adcodes', '제출된 광고 코드 확인', (data.adCodes || []).filter((x: Row) => x.eligible && x.status === '제출').length)
  } else {
    add('tax', '환수 금액 입금 요청', (data.statements || []).filter((x: Row) => x.direction === '입금' && x.status === '입금 요청').length)
    add('adcodes', '광고 코드 요청', (data.adCodes || []).filter((x: Row) => x.eligible && ['요청', '반려'].includes(x.status)).length)
    if (role === 'creator') {
      add('offers', '수락 전 제휴 제안', open.filter((c) => !c.accepted).length)
      // 이미 소속이 있으면 초대 수락 버튼이 보이지 않으므로 할 일에서도 뺍니다.
      if (!inAgency) add('offers', '에이전시 초대', count(invites, '초대'))
      add('links', '소속·조건 변경 동의', count(links, '요청') + count(linkChanges, '대기'))
    } else {
      add('fees', '정산 이상 알림', data.anomalies.length)
      add('fees', '관리 수수료 수령 확인', count(fees, '정산 완료'))
      add('team', '계정 전달 동의 대기', count(handovers, '동의 대기'))
      add('violations', '처리 중인 위반 기록', count(violations, '처리 중'))
    }
    add('training', '콘텐츠 수정 요청', accepted.filter((c) => c.content_review === '수정 요청').length)
    add('training', '샘플 수령 확인', accepted.filter((c) => c.sample === '발송').length)
    add(
      'training',
      '콘텐츠 제출 대기',
      accepted.filter(
        (c) =>
          (c.sample === '수령' || (c.sample_rule === '샘플 없음' && c.sample === '준비')) &&
          c.content_review !== '수정 요청',
      ).length,
    )
    add('links', '30일 내 계약 만료', links.filter((l) => l.status === '연결' && l.left <= 30).length)
    add(
      'live',
      '공개 대기 편성',
      lives.filter((l) => !l.visible && !l.ended && ['방송 예정', '하이라이트'].includes(l.status)).length,
    )
  }
  return tasks
}

export function RoleFocus({ role, data, today }: { role: string; data: Row; today: string }) {
  const agency = role === 'agency'
  const brand = role === 'brand'
  const { campaigns, products, skus, links, challenges, matches } = data as Record<string, Row[]>
  const active = campaigns.filter((c) => c.stage === '진행')
  const shortcuts: [string, string, string][] = [
    ...((agency
      ? [
          ['team', '소속 셀러', data.people.filter((p: Row) => p.role === 'creator').length + '명'],
          ['links', '연결 계약', links.filter((x) => x.status === '연결').length + '건'],
        ]
      : brand
        ? [
            ['products', '승인 상품', products.filter((p) => p.status === '승인').length + '개'],
            ['tap', 'TAP 등록 상품', data.tapProducts.length + '건'],
          ]
        : [
            ['products', '제휴 상품', products.length + '개'],
            ['links', '소속 계약', links.find((l) => l.status === '연결')?.party || '계약 확인'],
          ]) as [string, string, string][]),
    ['offers', brand ? '진행 지정 제휴' : '진행 제휴', active.length + '건'],
    ['matches', '제휴 요청', '검토 중 ' + matches.filter((x) => x.status === '검토 대기').length + '건'],
  ]
  const monthly =
    data.board?.months.filter((x: Row) => x.month === today.slice(0, 7)).sort((a: Row, b: Row) => b.sales - a.sales) ||
    []
  const mine = data.ranking?.sales.find((x: Row) => x.mine)
  const current = challenges.filter((h) => h.starts <= today && h.ends >= today)
  const low = skus.filter((x) => x.stock <= 5).sort((a, b) => a.stock - b.stock)
  return (
    <section className="opsPanel roleFocus">
      <div className="opsTitle">
        <h3>
          {agency ? <Users /> : brand ? <Package /> : <Trophy />}
          {agency ? '이달의 소속 셀러' : brand ? '재고 확인' : '내 순위와 챌린지'}
        </h3>
        <a href={agency ? '#board' : brand ? '#products' : '#ranking'}>
          {agency ? '성과 보드' : brand ? '재고 관리' : '전체 순위'}
          <ChevronRight />
        </a>
      </div>
      {agency ? (
        <>
          {monthly.slice(0, 4).map((x: Row, i: number) => (
            <a className="opsEvent" key={x.creator} href="#board">
              <mark>{i + 1}</mark>
              <div>
                {data.board.creators.find((c: Row) => c.id === x.creator)?.name}
                <small>관리 수수료 {money(x.fee)}</small>
              </div>
              <b>{money(x.sales)}</b>
            </a>
          ))}
          {!monthly.length && <p className="opsEmpty">이달 판매 기록이 없습니다.</p>}
        </>
      ) : brand ? (
        <>
          <small>
            재고 5개 이하 {low.length}개 옵션 · 총 재고 {skus.reduce((s, x) => s + x.stock, 0).toLocaleString('ko-KR')}
            개
          </small>
          {low.slice(0, 4).map((s) => (
            <a key={s.id} className="opsEvent" href="#products">
              <div>
                {products.find((p) => p.id === s.product)?.name} · {s.name}
              </div>
              <mark>{s.stock ? s.stock + '개' : '품절'}</mark>
            </a>
          ))}
          {!low.length && (
            <p className="opsEmpty">
              {skus.length ? '부족한 옵션이 없습니다.' : '상품을 제안하고 판매 옵션을 등록하세요.'}
            </p>
          )}
        </>
      ) : (
        <>
          <a href="#ranking" className="opsEvent">
            이달 판매 순위 <mark>{mine ? mine.rank + '위' : 'TOP 10 밖'}</mark>
          </a>
          {current.slice(0, 3).map((h) => (
            <a className="opsEvent" key={h.id} href="#ranking">
              <div>
                <b>{h.title}</b>
                <small>
                  {h.metric} · {h.progress[0]?.value ?? 0} / {h.target}
                </small>
                <progress value={h.progress[0]?.value ?? 0} max={h.target} />
              </div>
              <ChevronRight size={16} />
            </a>
          ))}
          {!current.length && <small>진행 중인 챌린지가 없습니다.</small>}
        </>
      )}
      <div className="roleShortcuts">
        {shortcuts.map(([key, label, value]) => (
          <a key={key} href={'#' + key}>
            <small>
              {label}
              <ArrowUpRight size={14} />
            </small>
            <b>{value}</b>
          </a>
        ))}
      </div>
    </section>
  )
}

export function RoleCalendar({ data, role }: { data: Row; role: string }) {
  const { briefs, campaigns, capAlerts, expiring, charges, challenges } = data as Record<string, Row[]>
  const today = koreanDay(Date.now())
  const events: [string, string][] = []
  for (const x of capAlerts) events.push(['links', x.text])
    // 브랜드는 '확인할 업무'에서 보고, 관리자는 대신 처리할 수 있도록 일정에 함께 둡니다.
  if (role === 'admin')
    for (const l of ((data.lives as Row[]) || []).filter((l) => l.pricing && l.pricing !== '커미션형' && l.fixed_fee && l.status === '방송 예정' && l.brand_ok === 0 && !l.overdue))
      events.push(['live', '방송 일정 승인 대기 · ' + String(l.at).replace('T', ' ').slice(0, 16) + ' · ' + l.title])
  for (const x of expiring) events.push(['shops', '샵 위임 · ' + x.name + ' · ' + x.auth_expires])
  for (const b of briefs.filter((b) => b.due).sort((a, b) => a.due.localeCompare(b.due))) {
    const c = campaigns.find((c) => c.id === b.campaign && c.stage !== '종료' && c.content_review !== '승인')
    if (c) events.push(['offers', (b.due < today ? '기한 경과' : '콘텐츠 마감') + ' · ' + b.due + ' · ' + c.name])
  }
  for (const h of challenges.filter((x) => x.starts >= today))
    events.push(['ranking', h.starts + ' · ' + h.title + ' 시작'])
  const paid = charges.filter(
    (x) => ['결제 완료', '부분 환불'].includes(x.status) && (role !== 'agency' || x.ownManagement),
  )
  const key = role === 'creator' ? 'creatorShare' : 'agencyShare'
  const total = role === 'brand' ? chargeSummary(charges).net : paid.reduce((s, x) => s + x[key], 0)
  return (
    <section className="opsPanel">
      <div className="opsTitle">
        <h3>
          <CalendarDays />
          계약·마감 일정
        </h3>
        <a href="#billing">
          고정비 내역
          <ChevronRight />
        </a>
      </div>
      <a className="opsEvent" href="#billing">
        {role === 'brand' ? '누적 결제액 · 환불 차감' : '결제된 고정비 중 내 몫'}
        <b>{money(total)}</b>
      </a>
      {events.slice(0, 5).map(([to, text], i) => (
        <a className="opsEvent" key={i} href={'#' + to}>
          <div>{text}</div>
          <ChevronRight size={16} />
        </a>
      ))}
      {!events.length && <p className="opsEmpty">예정된 마감이나 계약 알림이 없습니다.</p>}
    </section>
  )
}
