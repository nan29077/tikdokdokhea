// 정산 방식 3종(커미션형 / 고정비+커미션형 / 고정비형)과 고정비 결제(계좌 이체·카드), 취소·노쇼 환불 규칙.
// 카드 결제는 결제사(PG)를 골라 씁니다. 지금은 토스페이먼츠 결제창(SDK v2)이 연결되어 있고, CJ PG는 가맹 계약 후
// 받은 연동 규격으로 pgCall('cj')을 채우면 켜집니다. 준비된 결제사가 없으면 카드 결제는 '준비 중'이고 시연 모드에서만 시연 결제로 대신합니다.
// 중개 수수료·관리 수수료·환불 규칙은 관리자가 수수료 관리 메뉴에서 정합니다(server/fees.ts).
import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import type { Express } from 'express'
import { changes, column, db, demo, one, rows, run, transaction } from './db.ts'
import { check } from './commerce.ts'
import type { Row } from '../web/src/catalog.ts'
import { activePg, agencyOf, fee as feeOf, pgs, refundLabels, refundRules, type Pg } from './fees.ts'
import { notify, notifyMany, todo } from './notify.ts'

export const pricings = ['커미션형', '고정비+커미션형', '고정비형'] as const
export const cancelReasons = ['브랜드 취소', '크리에이터 노쇼', '크리에이터 사정 취소', '운영 사정 취소'] as const
const toss = { client: process.env.TOSS_CLIENT_KEY || '', secret: process.env.TOSS_SECRET_KEY || '' }
export const cardReady = () => !!activePg()
/** 취소되지 않은(살아 있는) 청구 조건 */
export const ACTIVE = "cancelled_at IS NULL AND status<>'취소'"
/** 고정비가 걸린 방송(하이라이트 제외)인지 */
export const fixedLive = (c: Row, status?: string) => !!(c.pricing && c.pricing !== '커미션형' && c.fixed_fee && status !== '하이라이트')
const kstNow = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ')
/** 방송 일정이 지났는지(방송 시간은 한국 시간 문자열) */
export const livePast = (at: string) => String(at).replace('T', ' ').slice(0, 16) < kstNow()

transaction(() => {
  column('products', 'pricing', "TEXT DEFAULT '커미션형'")
  column('products', 'fixed_fee', 'INTEGER')
  column('campaigns', 'pricing', "TEXT DEFAULT '커미션형'")
  column('campaigns', 'fixed_fee', 'INTEGER')
  db.exec(`CREATE TABLE IF NOT EXISTS charges(id INTEGER PRIMARY KEY,campaign INTEGER REFERENCES campaigns,live INTEGER REFERENCES lives,brand INTEGER REFERENCES users,amount INTEGER,status TEXT DEFAULT '결제 대기',method TEXT DEFAULT '',order_id TEXT UNIQUE,payment_key TEXT,depositor TEXT DEFAULT '',paid_at TEXT,refund INTEGER DEFAULT 0,refund_reason TEXT DEFAULT '',refunded_at TEXT,creator_paid TEXT,memo TEXT DEFAULT '',created TEXT DEFAULT CURRENT_TIMESTAMP);`)
  // 청구가 생길 때의 중개 수수료율과 소속 에이전시 관리 수수료율을 고정해 둡니다.
  column('charges', 'pg', "TEXT DEFAULT ''")
  column('charges', 'platform_rate', 'REAL')
  column('charges', 'mgmt_agency', 'INTEGER')
  column('charges', 'mgmt_rate', 'REAL')
  // 고정비는 부가세 별도입니다. 청구가 생길 때 부가세(기본 10%)를 따로 기록하고 브랜드는 고정비+부가세를 결제합니다.
  // 부가세 칸이 생기기 전의 청구는 결제 대기 건만 부가세를 채우고, 이미 결제·취소된 건은 0으로 둡니다.
  if (!one("SELECT 1 FROM pragma_table_info('charges') WHERE name='vat'")) {
    db.exec('ALTER TABLE charges ADD COLUMN vat INTEGER')
    db.exec("UPDATE charges SET vat=CASE WHEN status='결제 대기' THEN CAST(round(amount*0.1) AS INTEGER) ELSE 0 END")
  }
  // 고정비 방송은 브랜드(또는 관리자)가 일정을 승인해야 청구서가 생깁니다. 0 승인 대기, 1 승인, -1 반려.
  // 이 칸이 생기기 전의 방송은 이미 청구가 만들어졌으므로 승인된 것으로 둡니다.
  if (!one("SELECT 1 FROM pragma_table_info('lives') WHERE name='brand_ok'")) {
    db.exec('ALTER TABLE lives ADD COLUMN brand_ok INTEGER DEFAULT 0')
    db.exec('UPDATE lives SET brand_ok=1')
  }
  column('lives', 'brand_note', "TEXT DEFAULT ''")
  // 제휴별 방송 횟수 상한(비우면 제한 없음). 브랜드 승인 수가 상한을 넘지 못합니다.
  column('campaigns', 'live_limit', 'INTEGER')
  // 취소·환불(환불 없음 포함)된 청구의 취소 시각. 취소된 청구는 방송 승인과 청구에서 '살아 있는 청구'로 보지 않습니다.
  column('charges', 'cancelled_at', 'TEXT')
  // 카드사 처리 잠금: 잠근 시각과 처리 중인 작업(승인/취소 사유·환불액). 서버가 멈춰도 카드사 조회로 되살립니다.
  column('charges', 'locked_at', 'TEXT')
  column('charges', 'pending', "TEXT DEFAULT ''")
  // 월 정산 명세서를 쓰기 전에 고정비 화면에서 '크리에이터 지급 완료'로 기록한 청구(1이면 명세서 지급액에서 뺌). server/tax.ts에서 옮깁니다.
  column('charges', 'paid_outside', 'INTEGER DEFAULT 0')
  db.exec('CREATE INDEX IF NOT EXISTS charges_live ON charges(live); CREATE INDEX IF NOT EXISTS charges_campaign ON charges(campaign);')
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY,applied TEXT DEFAULT CURRENT_TIMESTAMP)')
  if (!one("SELECT 1 FROM schema_migrations WHERE name='charge_cancel_v1'")) {
    // 예전 취소 기록에 취소 시각을 채우고, 청구가 취소된 채 남아 있는 방송 예정 일정은 다시 승인을 받게 합니다.
    run(`UPDATE charges SET cancelled_at=coalesce(refunded_at,created) WHERE cancelled_at IS NULL AND (status IN ('취소','환불 완료','부분 환불','환불 대기') OR refund_reason<>'')`)
    run(`UPDATE lives SET brand_ok=-1,brand_note='고정비 청구 취소 · 일정을 다시 승인받아야 방송할 수 있습니다'
         WHERE status='방송 예정' AND brand_ok=1 AND EXISTS(SELECT 1 FROM charges WHERE live=lives.id)
         AND NOT EXISTS(SELECT 1 FROM charges WHERE live=lives.id AND ${ACTIVE})`)
    run("INSERT INTO schema_migrations(name) VALUES('charge_cancel_v1')")
  }
})

export const VAT_RATE = 10
export const vatOf = (amount: number) => Math.round((amount * VAT_RATE) / 100)
/** 브랜드가 내는 금액(고정비 + 부가세) */
export const chargeTotal = (g: Row) => Number(g.amount) + Number(g.vat || 0)
/** 고정비 청구·환불을 상대편에게 알립니다. 청구는 브랜드에게, 결제 뒤 취소·환불은 브랜드와 크리에이터·관리 소속사에게 갑니다. */
export function chargeNotice(charge: number, kind: 'charge_request' | 'charge_refund', 결과 = '', skip?: number) {
  const g = one('SELECT g.*,c.creator,c.tap,p.name FROM charges g JOIN campaigns c ON c.id=g.campaign JOIN products p ON p.id=c.product WHERE g.id=?', charge)
  if (!g) return
  if (kind === 'charge_request') return notify(g.brand, kind, { 상품: g.name, 금액: chargeTotal(g).toLocaleString('ko-KR') + '원' })
  const 금액 = g.refund ? `환불 금액 ${Number(g.refund).toLocaleString('ko-KR')}원(부가세 포함)` : ''
  notifyMany([g.brand, ...(g.refund ? [g.creator, g.mgmt_agency] : [])].filter((x) => x !== skip), kind, { 상품: g.name, 결과, 금액 })
}
/** 환불액(결제 금액 기준) 중 고정비 몫 */
export const refundSupply = (g: Row) => (g.refund ? Math.round((g.refund * g.amount) / chargeTotal(g)) : 0)

function valid(test: unknown, msg = '입력값을 확인해 주세요.'): asserts test {
  check(test, msg, 400)
}
const id = z.coerce.number().int().positive().max(1e9)
const fee = z.coerce.number().int().min(0).max(1e9)
const maybe = z.string().trim().max(500).default('')
/** 정산 방식과 고정비 입력 검사. 고정비가 들어가는 방식은 1원 이상이어야 합니다. */
export function pricingOf(b: Row) {
  const pricing = z.enum(pricings).default('커미션형').parse(b.pricing || '커미션형')
  if (pricing === '커미션형') return { pricing, fixed_fee: null }
  const raw = String(b.fixed_fee ?? '').trim()
  valid(/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw), '고정비를 원 단위 정수로 입력해 주세요.')
  const fixed = Number(raw.replaceAll(',', ''))
  valid(fixed > 0 && fixed <= 1e9, '고정비를 확인해 주세요.')
  return { pricing, fixed_fee: fixed }
}
const orderId = () => 'TTD-' + randomUUID().replaceAll('-', '').slice(0, 24)
const kstDay = (s: string) => s.slice(0, 10)
const todayKst = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
const daysUntil = (day: string) => Math.round((new Date(day + 'T00:00:00Z').getTime() - new Date(todayKst() + 'T00:00:00Z').getTime()) / 86400000)

/** 방송이 편성되면 고정비 청구서를 만듭니다(커미션형 제외, 방송당 1건). 하이라이트와 이미 끝났거나 노쇼로 정리한 방송은 기록을 고쳐도 새로 청구하지 않습니다. */
export function liveCharge(live: number) {
  const l = one(
    'SELECT l.id,l.status,l.brand_ok,c.id campaign,c.pricing,c.fixed_fee,p.brand FROM lives l JOIN campaigns c ON c.id=l.campaign JOIN products p ON p.id=c.product WHERE l.id=?',
    live,
  )
  if (!l || l.pricing === '커미션형' || !l.fixed_fee || !['방송 예정', '방송 중'].includes(l.status)) return
  // 브랜드가 승인하지 않은 일정은 청구하지 않습니다.
  if (l.brand_ok !== 1) return
  // 살아 있는 청구가 이미 있으면 다시 만들지 않습니다. 취소된 청구만 있으면(다시 승인한 일정) 새로 청구합니다.
  if (one(`SELECT 1 FROM charges WHERE live=? AND ${ACTIVE}`, live)) return
  const cid = run('INSERT INTO charges(campaign,live,brand,amount,vat,order_id) VALUES(?,?,?,?,?,?)', l.campaign, l.id, l.brand, l.fixed_fee, vatOf(l.fixed_fee), orderId())
  stampCharge(cid)
  chargeNotice(cid, 'charge_request')
}
/** 방송 횟수 상한에 드는 방송 수: 승인된 방송 중 하이라이트·노쇼를 뺀 것(청구가 취소된 방송은 승인이 풀려 빠집니다). */
export const liveUsed = (campaign: number, except = 0) =>
  Number(one("SELECT count(*) n FROM lives WHERE campaign=? AND brand_ok=1 AND status NOT IN ('하이라이트','노쇼') AND id<>?", campaign, except)!.n)
/** 고정비 청구가 취소되면 그 방송은 다시 승인받기 전까지 방송할 수 없습니다(노쇼·종료된 방송은 그대로 둡니다). */
function cancelCharge(chargeId: number, reason: string) {
  run('UPDATE charges SET cancelled_at=coalesce(cancelled_at,CURRENT_TIMESTAMP) WHERE id=?', chargeId)
  const g = one('SELECT live FROM charges WHERE id=?', chargeId)
  if (g?.live)
    run(
      "UPDATE lives SET brand_ok=-1,brand_note=? WHERE id=? AND status='방송 예정'",
      `고정비 청구 취소(${reason}) · 일정을 다시 승인받아야 방송할 수 있습니다`,
      g.live,
    )
}
/**
 * 탈퇴한 회원에게 남은 연결을 끝냅니다. 여러 번 실행해도 결과가 같고, 예전에 탈퇴한 회원도 함께 정리합니다.
 * 크리에이터: TAP 참여와 제휴 종료. 브랜드: TAP 상품과 제휴 종료. 공통: 가입 신청에 남은 연락처·신청 내용 삭제.
 * 주문·정산·청구 기록은 그대로 둡니다. 1:1 문의는 상담 기록이라 여기서 지우지 않습니다.
 */
function closeLeftMembers() {
  const left = "SELECT id FROM users WHERE role='left'"
  run(`DELETE FROM tap_creators WHERE creator IN (${left})`)
  run(`UPDATE tap_products SET status='반려' WHERE status<>'반려' AND product IN (SELECT id FROM products WHERE brand IN (${left}))`)
  run(`UPDATE campaigns SET closed=1 WHERE closed=0 AND (creator IN (${left}) OR product IN (SELECT id FROM products WHERE brand IN (${left})))`)
  run(
    `UPDATE requests SET contact='',detail='{}',note='',status=CASE WHEN status='승인' THEN status ELSE '보류' END
     WHERE kind<>'문의' AND uid IN (${left}) AND (contact<>'' OR detail<>'{}')`,
  )
  // 탈퇴 회원이 낀 제휴 요청은 승인할 수 없으므로 검토를 끝냅니다(표는 matches.ts가 만듭니다).
  if (one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='match_requests'"))
    run(
      `UPDATE match_requests SET status='검토 종료',reviewed=CURRENT_TIMESTAMP WHERE status='검토 대기'
       AND (owner IN (${left}) OR creator IN (${left}) OR product IN (SELECT id FROM products WHERE brand IN (${left})))`,
    )
}
/**
 * 제휴가 끝났거나(종료 처리, 종료일을 방송일보다 앞당김, TAP 참여 종료) 크리에이터가 탈퇴해 열 수 없게 된 예정 방송을 정리합니다.
 * 공개를 내리고 승인 대기는 반려로 바꿉니다. 결제 전 청구는 취소, 계좌 이체로 결제한 청구는 환불 규칙(크리에이터 탈퇴는
 * 크리에이터 사정, 브랜드 탈퇴는 브랜드 취소, 그 밖에는 운영 사정)대로 환불 대기로 돌립니다. 카드 결제·입금 확인 중·카드 처리 중 청구는 관리자 할 일로 남깁니다.
 */
export function dropEndedLives(by: number | null = null) {
  closeLeftMembers()
  const list = rows(
    `SELECT l.id,l.at,l.brand_ok,u.role creatorRole,b.role brandRole FROM lives l JOIN campaigns c ON c.id=l.campaign JOIN users u ON u.id=c.creator
     JOIN products p ON p.id=c.product JOIN users b ON b.id=p.brand
     WHERE l.status='방송 예정' AND (c.closed=1 OR (coalesce(c.ends,'')<>'' AND c.ends<substr(l.at,1,10)) OR u.role<>'creator')
       AND (l.visible=1 OR l.brand_ok=0 OR EXISTS(SELECT 1 FROM charges g WHERE g.live=l.id AND ${ACTIVE} AND g.status IN ('결제 대기','결제 완료')))`,
  )
  for (const l of list) {
    const left = l.creatorRole !== 'creator'
    const brandLeft = l.brandRole === 'left'
    const reason = left ? '크리에이터 사정 취소' : brandLeft ? '브랜드 취소' : '운영 사정 취소'
    const note = left ? '크리에이터 탈퇴로 방송 취소' : brandLeft ? '브랜드 탈퇴로 방송 취소' : '제휴 종료로 방송 취소'
    // 청구 정리 뒤에 방송 메모를 남겨, 화면에 '다시 승인받으면 방송' 대신 취소 사유가 보이게 합니다.
    const mark = () => run('UPDATE lives SET visible=0,brand_ok=CASE WHEN brand_ok=1 THEN 1 ELSE -1 END,brand_note=? WHERE id=?', note, l.id)
    const g = one(`SELECT * FROM charges WHERE live=? AND ${ACTIVE} ORDER BY id DESC LIMIT 1`, l.id)
    if (!g) {
      mark()
      continue
    }
    if (g.status === '결제 대기') {
      run("UPDATE charges SET status='취소',refund_reason=? WHERE id=?", reason, g.id)
      cancelCharge(g.id, reason)
      chargeNotice(g.id, 'charge_refund', '취소(' + note + ')', by ?? undefined)
    } else if (g.status === '결제 완료' && !g.payment_key) {
      const refund = Math.round((chargeTotal(g) * refundRate(reason, l.at)) / 100)
      if (refund) run("UPDATE charges SET status='환불 대기',refund=?,refund_reason=? WHERE id=?", refund, reason, g.id)
      else run('UPDATE charges SET refund_reason=? WHERE id=?', reason + ' (환불 없음)', g.id)
      cancelCharge(g.id, reason)
      chargeNotice(g.id, 'charge_refund', (refund ? '취소 · 환불 대기(' : '취소 · 환불 없음(') + note + ')', by ?? undefined)
    }
    mark()
  }
  return list.length
}
/**
 * 제휴의 정산 방식을 바꾼 뒤 예정 방송을 새 방식에 맞춥니다.
 *  - 고정비가 생기면: 승인·청구 없이 승인된 것으로 남은 방송(관리자 편성)을 비공개·브랜드 승인 대기로 돌립니다.
 *  - 커미션형이 되면: 결제 전 청구를 취소합니다. 결제했거나 입금 확인 중인 청구는 관리자가 환불 여부를 정하도록 그대로 둡니다.
 */
export function repriceLives(campaign: number, by?: number, wasFixed = true) {
  const c = one('SELECT c.*,p.brand,p.name,u.name person FROM campaigns c JOIN products p ON p.id=c.product JOIN users u ON u.id=c.creator WHERE c.id=?', campaign)
  if (!c || c.closed) return
  if (fixedLive(c)) {
    for (const l of rows(`SELECT id,at FROM lives WHERE campaign=? AND status='방송 예정' AND (brand_ok=1 OR (brand_ok=0 AND (visible=1 OR ?))) AND NOT EXISTS(SELECT 1 FROM charges WHERE live=lives.id AND ${ACTIVE})`, c.id, wasFixed ? 0 : 1)) {
      // 커미션형일 때 크리에이터가 올린 방송(승인 0)도 이미 공개됐을 수 있어 함께 내리고 브랜드에게 승인을 요청합니다.
      run('UPDATE lives SET brand_ok=0,visible=0 WHERE id=?', l.id)
      notify(c.brand, 'live_approval', { 셀러: c.tap ? 'TAP 참여 셀러' : c.person, 상품: c.name, 일정: String(l.at).replace('T', ' ').slice(0, 16) })
    }
    return
  }
  for (const g of rows(`SELECT g.id FROM charges g JOIN lives l ON l.id=g.live WHERE g.campaign=? AND l.status='방송 예정' AND g.status='결제 대기' AND g.cancelled_at IS NULL`, c.id)) {
    // 커미션형 방송은 승인이 필요 없으므로 방송 일정은 그대로 둡니다.
    run("UPDATE charges SET status='취소',refund_reason='운영 사정 취소',cancelled_at=CURRENT_TIMESTAMP WHERE id=?", g.id)
    chargeNotice(g.id, 'charge_refund', '취소(커미션형으로 변경)', by)
  }
}
/** 고정비 청구에 그때의 중개 수수료율과 관리 수수료율(소속 계약 LIVE 비율 우선)을 기록합니다. */
export function stampCharge(charge: number) {
  const g = one('SELECT g.id,g.brand,c.creator FROM charges g JOIN campaigns c ON c.id=g.campaign WHERE g.id=?', charge)
  if (!g) return
  const link = one("SELECT * FROM agency_links WHERE creator=? AND status='연결' AND ? BETWEEN starts AND expires ORDER BY id DESC LIMIT 1", g.creator, todayKst())
  const agency = link ? link.agency : agencyOf(g.creator)
  const mgmt = link ? (link.live_fee ?? link.fee) : agency ? feeOf('mgmt_live_fee', { creator: g.creator, agency }) : null
  run(
    'UPDATE charges SET platform_rate=?,mgmt_agency=?,mgmt_rate=? WHERE id=?',
    feeOf('fixed_platform', { brand: g.brand, creator: g.creator }),
    agency,
    mgmt,
    g.id,
  )
}
/** 환불 규칙: 사유와 방송까지 남은 날 수로 환불 비율을 정합니다. */
export function refundRate(reason: string, liveAt?: string | null) {
  const r = refundRules()
  if (reason === '크리에이터 노쇼' || reason === '크리에이터 사정 취소') return r.creatorNoShow
  if (reason === '운영 사정 취소') return r.operatorCancel
  const left = liveAt ? daysUntil(kstDay(liveAt)) : 99
  return (r.brandCancel.find((x) => left >= x.days) || r.brandCancel.at(-1)!).refund
}

/** 브랜드가 직접 취소할 수 없는 청구면 이유를, 취소할 수 있으면 빈 글자를 돌려줍니다. 관리자는 사유를 골라 항상 처리할 수 있습니다. */
export function brandCancelBlock(g: Row) {
  if (!g.live) return '방송과 무관한 청구는 TikTok똑해 상담팀에 취소를 요청해 주세요.'
  const over = ['방송 중', '종료', '노쇼'].includes(g.liveStatus) || (!!g.liveAt && daysUntil(kstDay(g.liveAt)) < 0)
  if (g.status === '결제 대기' && (over || refundRate('브랜드 취소', g.liveAt) < 100))
    return '방송이 임박했거나 끝난 청구는 결제 전에 취소할 수 없습니다. TikTok똑해 상담팀에 문의해 주세요.'
  if (over) return '방송이 시작됐거나 방송일이 지난 청구는 직접 취소할 수 없습니다. TikTok똑해 상담팀에 문의해 주세요.'
  return ''
}

export function billingData(u: Row) {
  const admin = u.role === 'admin',
    brand = u.role === 'brand',
    agency = u.role === 'agency',
    creator = u.role === 'creator'
  if (!admin && !brand && !agency && !creator) return { charges: [], billing: null }
  const scope = admin ? '1' : brand ? 'g.brand=?' : agency ? 'g.mgmt_agency=?' : 'c.creator=?'
  const charges = rows(
    `SELECT g.*,c.creator,c.pricing,c.tap,ma.name mgmtName,ma.role mgmtRole,p.name productName,b.name brandName,u.name creatorName,l.title liveTitle,l.at liveAt,l.status liveStatus,
      CASE WHEN l.status='방송 예정' AND (c.closed=1 OR (coalesce(c.ends,'')<>'' AND c.ends<substr(l.at,1,10)) OR u.role<>'creator') THEN 1 ELSE 0 END liveDropped
     FROM charges g JOIN campaigns c ON c.id=g.campaign JOIN products p ON p.id=c.product JOIN users b ON b.id=g.brand JOIN users u ON u.id=c.creator LEFT JOIN lives l ON l.id=g.live LEFT JOIN users ma ON ma.id=g.mgmt_agency
     WHERE ${scope} ORDER BY g.id DESC`,
    ...(admin ? [] : [u.id]),
  ).map((g): Row => {
    // 수수료와 지급액은 부가세를 뺀 고정비(환불분 차감) 기준입니다.
    const net = g.amount - refundSupply(g)
    const rate = g.platform_rate ?? feeOf('fixed_platform', { brand: g.brand, creator: g.creator })
    const platform = Math.round((net * rate) / 100)
    // 소속 에이전시 몫은 TikTok똑해 중개 수수료를 뺀 금액에 관리 수수료율을 곱합니다.
    const agencyShare = g.mgmt_rate ? Math.round(((net - platform) * g.mgmt_rate) / 100) : 0
    // 환불 대기도 환불액이 정해져 있어 정산 명세서와 같은 기준으로 지급 몫을 보여 줍니다.
    const paid = ['결제 완료', '부분 환불', '환불 대기'].includes(g.status)
    const row: Row = {
      ...g,
      vat: g.vat || 0,
      total: chargeTotal(g),
      net,
      platform,
      platformRate: rate,
      agencyShare: paid ? agencyShare : 0,
      agencyName: g.mgmtRole === 'admin' ? 'TikTok똑해 직속' : g.mgmtName || '',
      creatorShare: paid ? net - platform - agencyShare : 0,
    }
    // 취소하기 전에 사유별로 얼마가 환불되는지 보여 줍니다(결제 완료된 청구만).
    const block = brand && !g.cancelled_at && ['결제 대기', '결제 완료'].includes(g.status) ? brandCancelBlock(g) : ''
    if (block) row.cancelBlock = block
    if ((admin || brand) && !block && g.status === '결제 완료' && !g.cancelled_at)
      row.refundPreview = Object.fromEntries(
        (admin ? cancelReasons : (['브랜드 취소'] as const)).map((r) => [r, Math.round((chargeTotal(g) * refundRate(r, g.liveAt)) / 100)]),
      )
    // 카드사 처리 작업 내용(결제 키·사유가 들어갈 수 있음)은 관리자에게만 보냅니다.
    if (!admin) for (const key of ['pending', 'locked_at']) delete row[key]
    // 크리에이터·에이전시에게는 결제 키와 입금자 정보를 보내지 않습니다.
    if (!admin && !brand) {
      delete row.payment_key
      delete row.depositor
      delete row.order_id
    }
    if (brand) {
      delete row.payment_key
      if (g.tap) {
        row.creatorName = 'TAP 참여 셀러'
        for (const key of ['creator', 'mgmt_agency', 'mgmtName', 'agencyName', 'mgmtRole']) delete row[key]
      }
    }
    delete row.tap
    if (agency) row.ownManagement = g.mgmt_agency === u.id
    return row
  })
  return {
    charges,
    billing: {
      card: cardReady(),
      demoCard: !cardReady() && demo,
      pg: activePg() ? pgs[activePg() as Pg].name : '',
      platformShare: feeOf('fixed_platform', u.role === 'brand' ? { brand: u.id } : u.role === 'creator' ? { creator: u.id } : {}),
      rules: refundLabels(),
    },
  }
}

/** 결제사별 승인·취소·조회. CJ PG는 가맹 계약 후 받은 규격(승인·취소 URL, 서명 방식)으로 채웁니다. */
async function pgCall(pg: string, step: 'confirm' | 'cancel', body: Row) {
  if (pg === 'toss') {
    // 같은 요청을 다시 보내도 한 번만 처리되도록 멱등 키를 붙입니다(응답을 못 받고 재시도하는 경우의 이중 승인·이중 취소 방지).
    if (step === 'confirm')
      return tossCall('payments/confirm', { paymentKey: body.paymentKey, orderId: body.orderId, amount: body.amount }, 'confirm-' + body.orderId)
    return tossCall(
      'payments/' + encodeURIComponent(body.paymentKey) + '/cancel',
      { cancelReason: body.reason, ...(body.amount ? { cancelAmount: body.amount } : {}) },
      'cancel-' + body.orderId + '-' + (body.amount || 'all'),
    )
  }
  throw Object.assign(new Error(`${pgs[pg as Pg]?.name || pg} 연동 규격 적용 전입니다. 관리자에게 문의해 주세요.`), { code: 400 })
}
/** 카드사에 실제 결제 상태를 묻습니다. 응답: 상태(DONE·CANCELED·PARTIAL_CANCELED 등), 결제 키, 남은 금액. 조회할 수 없으면 null. */
async function pgStatus(pg: string, orderId: string): Promise<Row | null> {
  if (pg !== 'toss') return null
  return tossCall('payments/orders/' + encodeURIComponent(orderId)).catch((e) => ((e as Row).status === 404 ? { status: 'NOT_FOUND' } : null))
}
async function tossCall(path: string, body?: Row, idempotency?: string) {
  const r = await fetch('https://api.tosspayments.com/v1/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: 'Basic ' + Buffer.from(toss.secret + ':').toString('base64'),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(idempotency ? { 'Idempotency-Key': idempotency } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20000),
  })
  const data = (await r.json().catch(() => ({}))) as Row
  if (!r.ok) throw Object.assign(new Error(data.message || '카드사 처리에 실패했습니다.'), { code: 400, status: r.status })
  return data
}
/**
 * '카드 처리 중'으로 잠긴 청구를 카드사 실제 상태에 맞춥니다.
 *  - 승인 중이었는데 카드사에 결제 완료(DONE)면 결제 완료로, 결제가 없으면 결제 대기로 되돌립니다.
 *  - 취소 중이었는데 카드사에서 취소됐으면(CANCELED·PARTIAL_CANCELED) 취소·환불로, 아니면 결제 완료로 되돌립니다.
 * 카드사에 물을 수 없으면(통신 오류) 잠금을 그대로 두고 관리자 할 일에 남깁니다.
 */
export async function reconcileCard(chargeId: number): Promise<string> {
  const g = one('SELECT g.*,l.at liveAt FROM charges g LEFT JOIN lives l ON l.id=g.live WHERE g.id=?', chargeId)
  if (!g || g.status !== '카드 처리 중') return '처리 중인 카드 결제가 아닙니다.'
  const job = JSON.parse(g.pending || '{}') as Row
  const p = await pgStatus(g.pg || 'toss', g.order_id)
  if (!p) return '카드사 상태를 확인하지 못했습니다. 잠시 뒤 다시 확인해 주세요.'
  const total = chargeTotal(g)
  if (job.step === 'cancel') {
    if (['CANCELED', 'PARTIAL_CANCELED'].includes(p.status)) {
      const refund = Math.min(total, total - Number(p.balanceAmount ?? 0))
      transaction(() => {
        run("UPDATE charges SET status=?,refund=?,refund_reason=?,refunded_at=CURRENT_TIMESTAMP,pending='',locked_at=NULL WHERE id=?", refund >= total ? '환불 완료' : '부분 환불', refund, job.reason || '', g.id)
        cancelCharge(g.id, job.reason || '취소')
        chargeNotice(g.id, 'charge_refund', (refund >= total ? '카드 환불 완료' : '카드 부분 환불') + '(' + (job.reason || '') + ')')
      })
      return '카드사에서 취소된 것을 확인해 반영했습니다.'
    }
    run("UPDATE charges SET status='결제 완료',pending='',locked_at=NULL WHERE id=?", g.id)
    return '카드사에서 취소되지 않아 결제 완료로 되돌렸습니다. 다시 취소해 주세요.'
  }
  if (p.status === 'DONE' && Number(p.totalAmount ?? total) === total) {
    run("UPDATE charges SET status='결제 완료',method='카드',payment_key=?,paid_at=CURRENT_TIMESTAMP,pending='',locked_at=NULL WHERE id=?", p.paymentKey || job.paymentKey || '', g.id)
    return '카드 결제가 완료된 것을 확인해 반영했습니다.'
  }
  if (['CANCELED', 'PARTIAL_CANCELED', 'DONE'].includes(p.status)) {
    // 금액이 다르거나 이미 취소된 결제는 자동으로 맞추지 않습니다.
    return '카드사 상태(' + p.status + ')가 청구와 맞지 않습니다. 토스페이먼츠 상점관리자에서 확인해 주세요.'
  }
  run("UPDATE charges SET status='결제 대기',pending='',locked_at=NULL WHERE id=?", g.id)
  return '카드 결제가 완료되지 않아 결제 대기로 되돌렸습니다.'
}

export function billingChange(u: Row, action: string, b: Row): Row | undefined {
  const admin = u.role === 'admin',
    brand = u.role === 'brand'
  const actions = ['productPricing', 'chargeCreate', 'chargeTransfer', 'chargeConfirm', 'chargeTransferReject', 'chargeCancel', 'chargeRefunded', 'creatorPaid', 'demoCardPay', 'liveApprove', 'liveLimit', 'liveClose']
  if (!actions.includes(action)) return undefined
  const charge = () => {
    const g = one('SELECT g.*,l.at liveAt,l.status liveStatus FROM charges g LEFT JOIN lives l ON l.id=g.live WHERE g.id=?', id.parse(b.id))
    check(g && (admin || (brand && g.brand === u.id)))
    return g
  }
  switch (action) {
    case 'productPricing': {
      // 브랜드가 상품을 제공할 때 정산 방식을 고릅니다. 이후 새 제휴부터 적용되고 진행 중인 제휴는 그대로입니다.
      const p = one('SELECT * FROM products WHERE id=?', id.parse(b.id))
      check(p && (admin || (brand && p.brand === u.id)))
      const f = pricingOf(b)
      run('UPDATE products SET pricing=?,fixed_fee=? WHERE id=?', f.pricing, f.fixed_fee, p.id)
      return { ok: true }
    }
    case 'chargeCreate': {
      // 최고 관리자가 방송과 무관한 고정비(예: 숏폼 제작)를 직접 청구할 때
      check(admin)
      const c = one('SELECT c.*,p.brand FROM campaigns c JOIN products p ON p.id=c.product WHERE c.id=?', id.parse(b.campaign))
      valid(c, '제휴를 선택해 주세요.')
      valid(one("SELECT 1 FROM users WHERE id=? AND role='brand'", c.brand), '탈퇴한 브랜드에는 새로 청구할 수 없습니다.')
      const amount = fee.parse(b.amount)
      valid(amount > 0, '금액을 입력해 주세요.')
      const cid = run('INSERT INTO charges(campaign,brand,amount,vat,order_id,memo) VALUES(?,?,?,?,?,?)', c.id, c.brand, amount, vatOf(amount), orderId(), maybe.parse(b.memo))
      stampCharge(cid)
      chargeNotice(cid, 'charge_request')
      return { ok: true }
    }
    case 'chargeTransfer': {
      // 브랜드: 계좌 이체 후 입금자명을 남기면 최고 관리자가 입금을 확인합니다.
      const g = charge()
      valid(g.status === '결제 대기', '결제할 수 있는 청구가 아닙니다.')
      run("UPDATE charges SET status='입금 확인 중',method='계좌 이체',depositor=? WHERE id=?", z.string().trim().min(1, '입금자명을 입력해 주세요.').max(40).parse(b.depositor), g.id)
      if (!admin) todo('billing', '고정비 입금 확인', `${u.name} 브랜드가 고정비 ${chargeTotal(g).toLocaleString('ko-KR')}원을 입금했다고 알렸습니다.`)
      return { ok: true }
    }
    case 'chargeConfirm': {
      check(admin)
      const g = charge()
      valid(['결제 대기', '입금 확인 중'].includes(g.status), '입금 확인할 수 있는 청구가 아닙니다.')
      run("UPDATE charges SET status='결제 완료',method=CASE WHEN method='' THEN '계좌 이체' ELSE method END,paid_at=CURRENT_TIMESTAMP WHERE id=?", g.id)
      chargeNotice(g.id, 'charge_refund', '입금 확인 완료', u.id)
      return { ok: true }
    }
    case 'chargeTransferReject': {
      // 입금자명을 남겼지만 실제 입금이 확인되지 않으면 결제 대기로 되돌립니다.
      check(admin)
      const g = charge()
      valid(g.status === '입금 확인 중', '입금 확인 중인 청구가 아닙니다.')
      if (g.liveStatus === '노쇼') {
        // 이미 노쇼로 정리한 방송이면 다시 결제를 기다리지 않고 청구를 끝냅니다.
        const reason = '크리에이터 노쇼'
        run("UPDATE charges SET status='취소',method='',depositor='',refund_reason=? WHERE id=?", reason, g.id)
        cancelCharge(g.id, reason)
        chargeNotice(g.id, 'charge_refund', '입금 미확인 · 취소(' + reason + ')', u.id)
        return { ok: true }
      }
      run("UPDATE charges SET status='결제 대기',method='',depositor='' WHERE id=?", g.id)
      chargeNotice(g.id, 'charge_refund', '입금 미확인 · 결제 대기로 되돌림', u.id)
      return { ok: true }
    }
    case 'liveApprove': {
      // 고정비 방송 일정 승인(브랜드·관리자). 승인하면 방송 1회 고정비가 청구됩니다.
      const l = one(
        'SELECT l.*,c.pricing,c.fixed_fee,c.live_limit,c.creator,c.closed,c.ends,c.accepted,p.brand,p.name productName,u.name person,u.role creatorRole,c.tap FROM lives l JOIN campaigns c ON c.id=l.campaign JOIN products p ON p.id=c.product JOIN users u ON u.id=c.creator WHERE l.id=?',
        id.parse(b.id),
      )
      check(l && (admin || (brand && l.brand === u.id)))
      valid(l.pricing !== '커미션형' && l.fixed_fee, '고정비가 없는 방송은 승인할 필요가 없습니다.')
      valid(l.status === '방송 예정', '방송 예정인 일정만 승인할 수 있습니다.')
      valid(l.brand_ok !== 1, '이미 승인한 일정입니다.')
      const approve = b.approve !== false
      const note = maybe.parse(b.note).slice(0, 200)
      if (approve) {
        // 끝난 제휴나 지난 일정은 승인하지 않습니다(크리에이터가 일정을 고쳐 다시 요청).
        valid(l.creatorRole === 'creator', '탈퇴했거나 활동하지 않는 크리에이터의 방송은 승인할 수 없습니다.')
        valid(l.accepted && !l.closed && !(l.ends && l.ends < todayKst()) && !(l.ends && l.ends < String(l.at).slice(0, 10)), '종료된 제휴이거나 제휴 기간이 끝난 뒤의 방송은 승인할 수 없습니다.')
        valid(!livePast(l.at), '방송 일정이 이미 지났습니다. 크리에이터가 일정을 고쳐 다시 요청하면 승인할 수 있습니다.')
        if (l.live_limit != null) {
          const used = liveUsed(l.campaign, l.id)
          valid(used < l.live_limit, `이 제휴의 방송 횟수 상한(${l.live_limit}회)을 모두 사용했습니다. 상한을 늘린 뒤 승인해 주세요.`)
        }
        run("UPDATE lives SET brand_ok=1,brand_note=? WHERE id=?", note, l.id)
        liveCharge(l.id)
      } else {
        valid(note, '반려 사유를 적어 주세요.')
        run("UPDATE lives SET brand_ok=-1,brand_note=? WHERE id=?", note, l.id)
      }
      const 일정 = String(l.at).replace('T', ' ').slice(0, 16)
      notifyMany([l.creator, one('SELECT agency FROM users WHERE id=?', l.creator)?.agency].filter((x) => x && x !== u.id), 'live_result', {
        상품: l.productName,
        일정,
        결과: approve ? '승인' : '반려',
        메모: approve ? '' : note,
      })
      return { ok: true }
    }
    case 'liveClose': {
      // 방송일이 지난 편성 정리(관리자): 실제로 방송했으면 '종료', 하지 않았으면 '노쇼'(고정비는 노쇼 환불 규칙).
      check(admin)
      const l = one(
        'SELECT l.*,c.pricing,c.fixed_fee FROM lives l JOIN campaigns c ON c.id=l.campaign WHERE l.id=?',
        id.parse(b.id),
      )
      valid(l, '편성을 찾을 수 없습니다.')
      valid(['방송 예정', '방송 중'].includes(l.status), '방송 예정이거나 방송 중인 편성만 정리할 수 있습니다.')
      valid(l.status === '방송 중' || livePast(l.at), '방송 일정이 지난 뒤에 정리할 수 있습니다.')
      const result = z.enum(['종료', '노쇼']).parse(b.result)
      const g = one(`SELECT * FROM charges WHERE live=? AND ${ACTIVE} ORDER BY id DESC LIMIT 1`, l.id)
      if (result === '종료') {
        valid(!fixedLive(l) || (l.brand_ok === 1 && g), '승인·청구되지 않은 고정비 방송은 종료로 처리할 수 없습니다. 노쇼로 처리하거나 삭제해 주세요.')
        run("UPDATE lives SET status='종료' WHERE id=?", l.id)
        return { ok: true }
      }
      run("UPDATE lives SET status='노쇼',visible=0 WHERE id=?", l.id)
      if (!g) return { ok: true }
      const reason = '크리에이터 노쇼'
      if (g.status === '결제 대기') {
        run("UPDATE charges SET status='취소',refund_reason=? WHERE id=?", reason, g.id)
        cancelCharge(g.id, reason)
        chargeNotice(g.id, 'charge_refund', '취소(' + reason + ')', u.id)
        return { ok: true, refund: 0 }
      }
      if (g.status === '결제 완료' && !g.payment_key) {
        const refund = Math.round((chargeTotal(g) * refundRate(reason, l.at)) / 100)
        if (refund) run("UPDATE charges SET status='환불 대기',refund=?,refund_reason=? WHERE id=?", refund, reason, g.id)
        else run("UPDATE charges SET refund_reason=? WHERE id=?", reason + ' (환불 없음)', g.id)
        cancelCharge(g.id, reason)
        chargeNotice(g.id, 'charge_refund', refund ? '취소 · 환불 대기(' + reason + ')' : '취소 · 환불 없음(' + reason + ')', u.id)
        return { ok: true, refund }
      }
      // 카드 결제·입금 확인 중인 청구는 고정비 청구·결제에서 카드 취소 또는 입금 확인 후 노쇼 취소를 합니다(관리자 할 일에 표시).
      return { ok: true, refund: 0, next: g.payment_key ? '카드 결제 청구입니다. 고정비 청구·결제에서 노쇼 사유로 카드 취소해 주세요.' : '입금 확인 중인 청구입니다. 입금 확인 후 노쇼 사유로 취소해 주세요.' }
    }
    case 'liveLimit': {
      // 제휴별 방송 횟수 상한(브랜드·관리자). 비우면 제한 없음.
      const c = one('SELECT c.*,p.brand FROM campaigns c JOIN products p ON p.id=c.product WHERE c.id=?', id.parse(b.id))
      check(c && (admin || (brand && c.brand === u.id)))
      const raw = String(b.live_limit ?? '').trim()
      const limit = raw === '' ? null : z.coerce.number().int().min(1, '방송 횟수 상한은 1회 이상입니다.').max(1000).parse(raw)
      if (limit != null) {
        const used = liveUsed(c.id)
        valid(limit >= used, `이미 승인한 방송이 ${used}회입니다. 그보다 작게 정할 수 없습니다.`)
      }
      run('UPDATE campaigns SET live_limit=? WHERE id=?', limit, c.id)
      return { ok: true }
    }
    case 'demoCardPay': {
      // 카드 키가 없을 때 시연 모드에서만 결제 흐름을 보여 줍니다.
      valid(demo && !cardReady(), '시연 모드에서만 쓸 수 있습니다.')
      const g = charge()
      valid(g.status === '결제 대기', '결제할 수 있는 청구가 아닙니다.')
      run("UPDATE charges SET status='결제 완료',method='카드 (시연)',paid_at=CURRENT_TIMESTAMP WHERE id=?", g.id)
      return { ok: true }
    }
    case 'chargeCancel': {
      // 취소·노쇼: 사유와 시점으로 환불액을 계산합니다. 브랜드는 '브랜드 취소'만 신청할 수 있습니다.
      const g = charge()
      const reason = z.enum(cancelReasons).parse(b.reason)
      valid(admin || reason === '브랜드 취소', '브랜드는 직접 취소만 신청할 수 있습니다. 노쇼는 문의해 주세요.')
      // '환불 없음'으로 취소한 청구는 결제 완료 상태로 남으므로 취소 시각도 함께 봅니다(방송을 옮긴 뒤 다시 환불받는 것 방지).
      valid(!g.cancelled_at && !['취소', '환불 완료', '부분 환불', '환불 대기', '카드 처리 중'].includes(g.status), '이미 취소되었거나 환불 중인 청구입니다.')
      // 입금했다고 알린 청구는 실제 입금 여부를 관리자가 먼저 확인합니다(입금 확인 → 환불 규칙대로 취소, 또는 입금 미확인 → 결제 대기).
      valid(g.status !== '입금 확인 중', admin ? '입금 확인 중인 청구입니다. 먼저 입금 확인 또는 입금 미확인 처리를 해 주세요.' : '입금 확인 중에는 취소할 수 없습니다. 입금 확인이 끝나면 환불 규칙에 따라 취소하거나 상담팀에 문의해 주세요.')
      // 브랜드는 방송과 무관한 청구, 이미 진행한 방송, 결제 전 취소 수수료 구간의 청구를 직접 취소할 수 없습니다.
      const block = admin ? '' : brandCancelBlock(g)
      valid(!block, block)
      if (g.status === '결제 대기') {
        run("UPDATE charges SET status='취소',refund_reason=? WHERE id=?", reason, g.id)
        cancelCharge(g.id, reason)
        chargeNotice(g.id, 'charge_refund', '취소(' + reason + ')', u.id)
        return { ok: true, refund: 0 }
      }
      const refund = Math.round((chargeTotal(g) * refundRate(reason, g.liveAt)) / 100)
      if (!refund) {
        run("UPDATE charges SET refund_reason=?,memo=trim(memo||' 환불 없음') WHERE id=?", reason + ' (환불 없음)', g.id)
        cancelCharge(g.id, reason)
        chargeNotice(g.id, 'charge_refund', '취소 · 환불 없음(' + reason + ')', u.id)
        return { ok: true, refund: 0 }
      }
      // 카드 결제는 아래 /api/pay/cancel 라우트에서 카드사 취소 후 반영합니다. 여기서는 계좌 이체 환불을 대기로 둡니다.
      valid(!g.payment_key, '카드 결제는 카드 취소 버튼으로 환불합니다.')
      run("UPDATE charges SET status='환불 대기',refund=?,refund_reason=? WHERE id=?", refund, reason, g.id)
      cancelCharge(g.id, reason)
      chargeNotice(g.id, 'charge_refund', '취소 · 환불 대기(' + reason + ')', u.id)
      return { ok: true, refund }
    }
    case 'chargeRefunded': {
      check(admin)
      const g = charge()
      valid(g.status === '환불 대기', '환불 대기 중인 청구가 아닙니다.')
      run('UPDATE charges SET status=?,refunded_at=CURRENT_TIMESTAMP WHERE id=?', g.refund >= chargeTotal(g) ? '환불 완료' : '부분 환불', g.id)
      chargeNotice(g.id, 'charge_refund', g.refund >= chargeTotal(g) ? '환불 완료' : '부분 환불 완료', u.id)
      return { ok: true }
    }
    case 'creatorPaid': {
      check(admin)
      const g = charge()
      // 지급 기록은 월 정산 명세서 한 곳에만 남깁니다(두 화면에 따로 기록하면 같은 금액을 두 번 지급할 수 있음). 여기서는 예전 기록만 취소합니다.
      valid(g.creator_paid, '크리에이터 지급은 세금·정산 명세서에서 명세서를 확정한 뒤 지급 완료로 기록해 주세요. 이중 지급을 막기 위해 한 곳에서만 처리합니다.')
      run('UPDATE charges SET creator_paid=NULL,paid_outside=0 WHERE id=?', g.id)
      return { ok: true }
    }
  }
  return undefined
}

/** 카드 결제: 준비(주문번호·금액) → 토스 결제창 → /pay/success에서 금액 확인 후 승인 → 청구 반영 */
export function billing(app: Express, current: (req: any) => Row | undefined, origin: string) {
  app.post('/api/pay/card', (req, res) => {
    const u = current(req)
    check(u?.role === 'brand' || u?.role === 'admin')
    const pg = activePg()
    valid(pg, '카드 결제가 아직 준비되지 않았습니다. 계좌 이체를 이용해 주세요.')
    const g = one('SELECT g.*,p.name FROM charges g JOIN campaigns c ON c.id=g.campaign JOIN products p ON p.id=c.product WHERE g.id=?', id.parse(req.body.id))
    check(g && (u.role === 'admin' || g.brand === u.id))
    valid(g.status === '결제 대기', '결제할 수 있는 청구가 아닙니다.')
    run('UPDATE charges SET pg=? WHERE id=?', pg, g.id)
    res.json({
      pg,
      clientKey: toss.client,
      customerKey: 'brand-' + String(g.brand).padStart(20, '0'),
      orderId: g.order_id,
      amount: chargeTotal(g),
      orderName: ('방송 고정비 · ' + g.name).slice(0, 90),
      successUrl: origin + '/pay/success',
      failUrl: origin + '/pay/fail',
    })
  })
  app.get('/pay/success', async (req, res) => {
    const q = z.object({ paymentKey: z.string().min(1).max(200), orderId: z.string().min(6).max(64), amount: z.coerce.number().int() }).safeParse(req.query)
    const back = (msg: string) => res.redirect('/dashboard?pay=' + encodeURIComponent(msg) + '#billing')
    if (!q.success) return back('결제 정보가 올바르지 않습니다.')
    const g = one('SELECT * FROM charges WHERE order_id=?', q.data.orderId)
    // 결제창에서 돌아온 금액이 청구 금액과 같은지 먼저 확인합니다.
    if (!g || chargeTotal(g) !== q.data.amount || g.status !== '결제 대기') return back('청구 금액이 맞지 않거나 이미 처리된 결제입니다.')
    // 카드사 승인을 기다리는 동안 다른 처리(계좌 이체 신청·취소·중복 승인)가 끼어들지 않게 잠급니다.
    const job = JSON.stringify({ step: 'confirm', paymentKey: q.data.paymentKey })
    if (!changes("UPDATE charges SET status='카드 처리 중',locked_at=CURRENT_TIMESTAMP,pending=? WHERE id=? AND status='결제 대기'", job, g.id))
      return back('이미 처리 중이거나 처리된 결제입니다.')
    try {
      await pgCall(g.pg || 'toss', 'confirm', { paymentKey: q.data.paymentKey, orderId: q.data.orderId, amount: q.data.amount })
      transaction(() =>
        run("UPDATE charges SET status='결제 완료',method='카드',payment_key=?,paid_at=CURRENT_TIMESTAMP,pending='',locked_at=NULL WHERE id=?", q.data.paymentKey, g.id),
      )
      back('카드 결제가 완료되었습니다.')
    } catch (e) {
      // 실패 응답이라도 실제로는 승인됐을 수 있으므로(시간 초과 등) 카드사 상태를 확인한 뒤 되돌립니다.
      const msg = await reconcileCard(g.id).catch(() => '')
      const now = one('SELECT status FROM charges WHERE id=?', g.id)?.status
      back(now === '결제 완료' ? '카드 결제가 완료되었습니다.' : now === '카드 처리 중' ? '카드사 응답을 확인하지 못했습니다. 잠시 뒤 다시 확인해 주세요.' : String((e as Error).message) || msg)
    }
  })
  app.get('/pay/fail', (req, res) => {
    res.redirect('/dashboard?pay=' + encodeURIComponent(String(req.query.message || '결제를 취소했습니다.').slice(0, 200)) + '#billing')
  })
  // 카드 결제 환불: 사유·시점으로 환불액을 계산해 카드사에 부분·전액 취소를 요청합니다.
  app.post('/api/pay/cancel', async (req, res) => {
    const u = current(req)
    check(u?.role === 'brand' || u?.role === 'admin')
    const g = one('SELECT g.*,l.at liveAt,l.status liveStatus FROM charges g LEFT JOIN lives l ON l.id=g.live WHERE g.id=?', id.parse(req.body.id))
    check(g && (u.role === 'admin' || g.brand === u.id))
    const reason = z.enum(cancelReasons).parse(req.body.reason)
    valid(u.role === 'admin' || reason === '브랜드 취소', '브랜드는 직접 취소만 신청할 수 있습니다.')
    valid(g.payment_key && g.status === '결제 완료' && !g.cancelled_at, '카드로 결제된 청구만 카드 취소할 수 있습니다.')
    const block = u.role === 'admin' ? '' : brandCancelBlock(g)
    valid(!block, block)
    const refund = Math.round((chargeTotal(g) * refundRate(reason, g.liveAt)) / 100)
    valid(refund > 0, '환불 규칙상 환불 금액이 없습니다.')
    // 카드사 취소를 기다리는 동안 같은 청구를 다시 취소하지 못하게 잠급니다(부분 환불 중복 방지).
    const job = JSON.stringify({ step: 'cancel', reason, refund })
    valid(
      changes("UPDATE charges SET status='카드 처리 중',locked_at=CURRENT_TIMESTAMP,pending=? WHERE id=? AND status='결제 완료' AND cancelled_at IS NULL", job, g.id),
      '이미 취소를 처리하고 있습니다.',
    )
    try {
      await pgCall(g.pg || 'toss', 'cancel', { paymentKey: g.payment_key, orderId: g.order_id, reason, amount: refund < chargeTotal(g) ? refund : 0 })
    } catch (e) {
      // 실패 응답이라도 카드사에서 이미 취소됐을 수 있으므로 상태를 확인해 맞춥니다.
      await reconcileCard(g.id).catch(() => '')
      if (one('SELECT status FROM charges WHERE id=?', g.id)?.status !== '결제 완료') return res.json({ ok: true, refund, checked: true })
      throw e
    }
    transaction(() => {
      run("UPDATE charges SET status=?,refund=?,refund_reason=?,refunded_at=CURRENT_TIMESTAMP,pending='',locked_at=NULL WHERE id=?", refund >= chargeTotal(g) ? '환불 완료' : '부분 환불', refund, reason, g.id)
      cancelCharge(g.id, reason)
      chargeNotice(g.id, 'charge_refund', (refund >= chargeTotal(g) ? '카드 환불 완료' : '카드 부분 환불') + '(' + reason + ')', u.id)
    })
    res.json({ ok: true, refund })
  })
  // 관리자: '카드 처리 중'에 멈춘 청구를 카드사 상태로 확인해 맞춥니다(서버 재시작·응답 시간 초과 복구).
  app.post('/api/pay/check', async (req, res) => {
    const u = current(req)
    check(u?.role === 'admin')
    res.json({ ok: true, message: await reconcileCard(id.parse(req.body.id)) })
  })
}
