import type { Row } from './catalog.ts'

// orders.created는 SQLite의 UTC 시각이다. 오늘을 포함한 한국 날짜로 범위를 자른다.
export const koreanDay = (ms: number) => new Date(ms + 9 * 3600000).toISOString().slice(0, 10)
export const databaseDay = (utc: string) => koreanDay(Date.parse(utc.replace(' ', 'T') + 'Z'))
// SQLite가 UTC로 저장한 시각을 화면에는 한국 시간으로 보여 준다. 날짜만 있거나 형식이 다른 값은 그대로 둔다.
export const koreanTime = (utc?: string | null) =>
  /^\d{4}-\d\d-\d\d \d\d:\d\d/.test(utc || '')
    ? new Date(Date.parse(utc!.replace(' ', 'T') + 'Z') + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ')
    : utc || ''
export const orderDay = (item: Row) => databaseDay(item.created)

export function chargeSummary(charges: Row[]) {
  const totals = { pending: 0, paid: 0, refunded: 0, refundPending: 0, net: 0 }
  for (const g of charges) {
    if (['결제 대기', '입금 확인 중'].includes(g.status)) totals.pending += g.total
    if (['결제 완료', '부분 환불', '환불 대기', '환불 완료'].includes(g.status)) totals.paid += g.total
    if (['부분 환불', '환불 완료'].includes(g.status)) totals.refunded += g.refund
    if (g.status === '환불 대기') totals.refundPending += g.refund
  }
  totals.net = totals.paid - totals.refunded
  return totals
}
export const orderStages = ['주문', '배송 중', '배송 완료', '취소', '반품']
// 판매 커미션이 없는 고정비형 주문(rate=0)은 확정할 수수료가 없습니다.
export const needsSettlement = (item: Row) => item.status === '배송 완료' && item.actual == null && item.rate !== 0

export function periodItems(items: Row[], days: number, now: number) {
  if (!days) return items
  const first = koreanDay(now - (days - 1) * 86400000)
  const today = koreanDay(now)
  return items.filter((x) => {
    const date = orderDay(x)
    return first <= date && date <= today
  })
}

export function salesSummary(items: Row[], days: number, now: number) {
  const rows = periodItems(items, days, now)
  const amounts = { sales: 0, qty: 0, estimate: 0, actual: 0, settled: 0, supply: 0, net: 0, management: 0 }
  const stages = orderStages.map((label) => ({ label, count: 0, amount: 0 }))
  for (const x of rows) {
    const value = x.price * x.qty
    const stage = stages.find((s) => s.label === x.status)
    if (stage) {
      stage.count++
      stage.amount += value
    }
    if (x.status === '취소' || x.status === '반품') continue
    amounts.sales += value
    amounts.qty += x.qty
    amounts.estimate += x.estimate || 0
    amounts.supply += x.supply || 0
    const commission = x.actual ?? x.estimate ?? 0
    const management = Math.round((commission * (x.mgmt_rate || 0)) / 100)
    if (x.ownManagement !== 0) amounts.management += management
    amounts.net += commission - management - Math.round((commission * (x.platform_rate || 0)) / 100)
    if (x.actual != null) {
      amounts.actual += x.actual
      amounts.settled++
    }
  }
  return { ...amounts, stages, count: rows.length }
}

// 대시보드와 메뉴 배지에 같은 업무 기준을 적용한다. 한 주문에 여러 옵션이 있으면 항목별로 처리한다.
export type WorkItem = { key: string; label: string; count: number; view?: string }
export function adminTasks(data: Row, showroom: number): WorkItem[] {
  const { requests, products, campaigns, links, charges, items, lives, violations, tapProducts } = data as Record<
    string,
    Row[]
  >
  const checks = (tap: boolean) =>
    campaigns.filter(
      (x) =>
        !!x.tap === tap && x.stage !== '종료' && ((x.accepted && !x.confirmed) || x.content_review === '검토 대기'),
    ).length
  return [
    { key: 'fees', label: '정산 이상 알림', count: data.anomalies.length as number },
    {
      key: 'billing',
      label: '입금 확인·환불 대기',
      count: charges.filter((x) => ['입금 확인 중', '환불 대기'].includes(x.status)).length,
    },
    { key: 'ask', label: '문의 답변', count: requests.filter((x) => x.kind === '문의' && x.status === '접수').length },
    {
      key: 'apply',
      label: '모집 신청 검토',
      count: requests.filter((x) => x.kind !== '문의' && ['접수', '검토'].includes(x.status)).length,
    },
    { key: 'people', label: '쇼룸 공개 검토', count: showroom },
    {
      key: 'matches',
      label: '제휴 요청 검토',
      count: (data.matches || []).filter((x: Row) => x.status === '검토 대기').length,
    },
    { key: 'links', label: 'CAP 소속 계약 승인', count: links.filter((x) => x.status === '승인 대기').length },
    { key: 'links', label: '소속 해제 신청', count: (data.leaves || []).filter((x: Row) => x.status === '해제 신청').length },
    { key: 'products', label: '상품 검토', count: products.filter((x) => x.status === '검토' || x.edited).length },
    { key: 'tap', label: 'TAP 상품 심사', count: tapProducts.filter((x) => x.status === '심사' || x.next_rate != null).length },
    { key: 'tapOffers', label: 'TAP 제휴 · Shop 확인·검수', count: checks(true) },
    { key: 'offers', label: '지정 제휴 · Shop 확인·검수', count: checks(false) },
    {
      key: 'training',
      label: '샘플 승인·발송',
      count: campaigns.filter((x) => x.accepted && x.stage !== '종료' && ['신청', '승인'].includes(x.sample)).length,
    },
    { key: 'live', label: '방송일 지난 편성 정리(종료·노쇼)', count: lives.filter((x) => x.overdue).length },
    { key: 'billing', label: '카드 결제 상태 확인', count: charges.filter((x) => x.status === '카드 처리 중').length },
    {
      key: 'billing',
      label: '노쇼 방송 카드 환불',
      count: charges.filter((x) => x.liveStatus === '노쇼' && x.status === '결제 완료' && x.payment_key && !x.cancelled_at).length,
    },
    {
      key: 'billing',
      label: '끝난 제휴·탈퇴 크리에이터 방송 청구 환불',
      count: charges.filter((x) => x.liveDropped && !x.cancelled_at && ((x.status === '결제 완료' && x.payment_key) || x.status === '입금 확인 중')).length,
    },
    {
      key: 'live',
      label: '미공개 편성·숏폼',
      count: lives.filter((x) => !x.visible && !x.ended && ['방송 예정', '하이라이트'].includes(x.status)).length,
    },
    { key: 'violations', label: '처리 중인 위반 기록', count: violations.filter((x) => x.status === '처리 중').length },
    { key: 'open', label: '오픈 제휴 신청 검토', count: (data.openApps || []).filter((x: Row) => x.status === '대기').length },
    { key: 'adcodes', label: '광고 코드 확인', count: (data.adCodes || []).filter((x: Row) => x.eligible && x.status === '제출').length },
    { key: 'tax', label: '지급 대기 정산 명세서', count: (data.statements || []).filter((x: Row) => !x.draft && x.direction === '지급' && x.status === '확정').length },
    {
      key: 'tax',
      label: '환수 입금 확인·기한 지남',
      count: (data.statements || []).filter(
        (x: Row) => x.direction === '입금' && (x.status === '입금 확인 중' || (x.status === '입금 요청' && x.due && x.due.replace(' ', 'T') + 'Z' < new Date().toISOString())),
      ).length,
    },
    { key: 'orders', view: '주문', label: '발송 처리', count: items.filter((x) => x.status === '주문').length },
    {
      key: 'orders',
      view: '확정 대기',
      label: '배송 완료 후 수수료 확정',
      count: items.filter(needsSettlement).length,
    },
  ].filter((task) => task.count > 0)
}
