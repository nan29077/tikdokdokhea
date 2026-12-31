// 세금·정산 명세서: 사업자·지급 정보, 월별 정산 명세서(확정 시 금액 고정), 크리에이터 3.3% 원천징수 계산,
// 홈택스 일괄 발행용·원천징수 신고용 자료(화면에서 CSV로 내려받기).
// 금액 기준(기본값, 운영자가 바꿀 수 있게 상수로 둠):
//  - TikTok똑해가 지급하는 돈만 명세서에 넣습니다: 결제 완료된 고정비 방송의 크리에이터·에이전시 몫, '별도 계약'으로 확정된 커미션.
//    TikTok이 직접 지급하는 커미션(플랫폼 지급)은 참고로만 보여 줍니다.
//  - 개인(사업자 아님) 수취인: 사업소득 3%(10원 미만 버림) + 지방소득세 = 소득세의 10%(10원 미만 버림). 업종코드 940306(1인 미디어 창작자).
//  - 금액은 모두 부가세 별도입니다(사용자 결정 2026-12-14: 1만 원이면 부가세 1천 원 추가).
//  - 사업자 수취인: 원천징수 없음. 지급 대상 금액이 공급가액이고 부가세 10%를 더해 지급합니다(면세사업자는 세액 0). 사업자가 TikTok똑해에 세금계산서를 발행합니다.
//  - 브랜드: 결제 완료된 고정비(환불 차감)가 공급가액이고, 청구 때 받은 부가세가 세액입니다. TikTok똑해가 세금계산서를 발행합니다.
// 자동 전자 발행은 발행 대행사 키(TAX_INVOICE_API_KEY)가 있어야 하며, 지금은 '발행 완료'를 승인번호와 함께 직접 기록합니다.
import { z } from 'zod'
import { column, db, one, rows, run } from './db.ts'
import { check } from './commerce.ts'
import { fee as feeOf } from './fees.ts'
import { refundSupply } from './billing.ts'
import { notify, notifyAdmins, todo } from './notify.ts'
import type { Row } from '../web/src/catalog.ts'

export const TAX = { income: 3, local: 10, industry: '940306', vat: 10 } as const
export const taxKinds = ['개인', '개인사업자', '법인'] as const
export const vatTypes = ['일반과세', '간이과세', '면세'] as const
export const invoiceReady = () => !!process.env.TAX_INVOICE_API_KEY

db.exec(`CREATE TABLE IF NOT EXISTS tax_profiles(uid INTEGER PRIMARY KEY REFERENCES users,kind TEXT DEFAULT '개인',name TEXT DEFAULT '',biz_no TEXT DEFAULT '',rep TEXT DEFAULT '',birth TEXT DEFAULT '',address TEXT DEFAULT '',biz_type TEXT DEFAULT '',biz_item TEXT DEFAULT '',email TEXT DEFAULT '',vat TEXT DEFAULT '일반과세',bank TEXT DEFAULT '',account TEXT DEFAULT '',holder TEXT DEFAULT '',verified INTEGER DEFAULT 0,updated TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS statements(id INTEGER PRIMARY KEY,month TEXT NOT NULL,uid INTEGER NOT NULL REFERENCES users,direction TEXT NOT NULL,gross INTEGER,supply INTEGER,vat INTEGER,income_tax INTEGER,local_tax INTEGER,net INTEGER,lines TEXT,profile TEXT,status TEXT DEFAULT '확정',invoice TEXT DEFAULT '',invoice_no TEXT DEFAULT '',memo TEXT DEFAULT '',confirmed TEXT DEFAULT CURRENT_TIMESTAMP,paid TEXT,UNIQUE(month,uid));`)
// 환수 입금 요청(direction='입금'): 확정 뒤 환불로 돌려받을 금액이 다음 지급액보다 크면 남은 금액을 입금 요청합니다(사용자 결정 2026-12-15: 기한 1일).
column('statements', 'due', 'TEXT')
column('statements', 'depositor', "TEXT DEFAULT ''")
export const REPAY_DAYS = 1

function valid(test: unknown, msg = '입력값을 확인해 주세요.'): asserts test {
  check(test, msg, 400)
}
const id = z.coerce.number().int().positive().max(1e9)
const monthOf = z.string().regex(/^\d{4}-\d\d$/, '월을 선택해 주세요.')
const kstMonth = (offset = 0) => {
  const d = new Date(Date.now() + 9 * 3600000)
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + offset)
  return d.toISOString().slice(0, 7)
}
const floor10 = (n: number) => Math.floor(n / 10) * 10
const isBusiness = (p?: Row | null) => !!p && p.kind !== '개인'

/** 수취인 정보에 따라 원천징수·부가세를 나눕니다. */
export function taxSplit(gross: number, p?: Row | null, direction: '지급' | '청구' = '지급', billedVat?: number) {
  if (direction === '청구' || isBusiness(p)) {
    const vat = direction === '청구' ? (billedVat ?? Math.round((gross * TAX.vat) / 100)) : p?.vat === '면세' ? 0 : Math.round((gross * TAX.vat) / 100)
    return { gross, supply: gross, vat, income_tax: 0, local_tax: 0, net: gross + vat }
  }
  const income = floor10((gross * TAX.income) / 100)
  const local = floor10((income * TAX.local) / 100)
  return { gross, supply: gross, vat: 0, income_tax: income, local_tax: local, net: gross - income - local }
}

// 환불 대기는 환불액이 정해졌으므로 환불분을 빼고 계산합니다(결제 완료 후 명세서에서 빠졌다가 다시 생기지 않게).
const PAID = "g.status IN ('결제 완료','부분 환불','환불 대기')"
const PM = "substr(datetime(g.paid_at,'+9 hours'),1,7)"
const KM = "substr(datetime(o.created,'+9 hours'),1,7)"
/** 크리에이터·소속사 고정비 몫의 정산 월: 방송이 '종료'된 방송일의 달(방송 시간은 한국 시간으로 저장). 방송과 무관한 청구는 결제한 달, 방송 전에 취소된 청구는 취소한 달(결제보다 앞서면 결제한 달). */
const CM = "substr(datetime(g.cancelled_at,'+9 hours'),1,7)"
/** 방송 전에 취소돼 남은 금액(취소 수수료)의 몫은 취소한 달에 넣습니다. 같은 방송을 다시 승인해 새 청구가 생겼으면, 이전 청구는 새 방송 결과와 관계없이 취소한 달에 둡니다. */
const LM = `CASE WHEN g.live IS NULL THEN ${PM} WHEN g.cancelled_at IS NOT NULL AND EXISTS(SELECT 1 FROM charges n WHERE n.live=g.live AND n.id>g.id) THEN max(${CM},${PM}) WHEN l.status='노쇼' THEN NULL WHEN l.status='종료' THEN substr(replace(l.at,'T',' '),1,7) WHEN g.cancelled_at IS NOT NULL THEN (CASE WHEN ${CM}>${PM} THEN ${CM} ELSE ${PM} END) END`
let paidMoved = false
/**
 * 예전에 고정비 화면에서 '크리에이터 지급 완료'로 기록한 청구를 한 번만 정리합니다: 그 달 명세서가 아직 확정되지 않았으면
 * 이미 지급한 금액으로 보고 명세서 지급액에서 뺍니다. 확정된 명세서에 들어간 금액은 명세서 기록을 따릅니다.
 */
function movePaidMarks() {
  if (paidMoved) return
  if (!one("SELECT 1 FROM schema_migrations WHERE name='creator_paid_v1'")) {
    run(`UPDATE charges SET paid_outside=1 WHERE creator_paid IS NOT NULL AND id NOT IN (
      SELECT g.id FROM charges g JOIN campaigns c ON c.id=g.campaign LEFT JOIN lives l ON l.id=g.live JOIN statements s ON s.uid=c.creator AND s.month=${LM})`)
    run("INSERT INTO schema_migrations(name) VALUES('creator_paid_v1')")
  }
  paidMoved = true
}
/** 한 달의 정산 명세서 초안(확정 전 계산값). uid를 주면 그 계정만 계산합니다. */
// 관리 수수료를 받을 소속사(직속 관리자 몫은 지급 대상이 아님). 탈퇴한 소속사도 탈퇴 전 거래의 몫은 지급합니다.
const PAYEE_AGENCY = "SELECT id FROM users WHERE id=? AND role IN ('agency','left')"
/** 소속사 몫 지급인지. 소속사는 사업자라 지급 정보 없이 개인 원천징수로 확정하면 안 됩니다(탈퇴한 소속사 포함). */
const agencyPayout = (d: Row, role?: string) =>
  d.direction !== '청구' && (role === 'agency' || (role === 'left' && d.lines.some((l: Row) => String(l.label).includes('관리 수수료'))))
export function draftStatements(month: string, uid?: number, carry = true): Row[] {
  movePaidMarks()
  const out: Record<number, Row> = {}
  const add = (who: number, direction: '지급' | '청구', line: Row) => {
    const s = (out[who] ||= { month, uid: who, direction, lines: [], gross: 0, reference: 0, billedVat: 0 })
    if (line.reference) s.reference += line.amount
    else s.gross += line.amount
    s.billedVat += line.vat || 0
    s.lines.push(line)
  }
  const charges = rows(
    `SELECT g.*,c.creator,p.name productName,l.title liveTitle,b.name brandName,${PM} payMonth,${LM} workMonth FROM charges g JOIN campaigns c ON c.id=g.campaign JOIN products p ON p.id=c.product
     JOIN users b ON b.id=g.brand LEFT JOIN lives l ON l.id=g.live WHERE ${PAID} AND (${PM}=?1 OR ${LM}=?1)`,
    month,
  )
  for (const g of charges) {
    const net = g.amount - refundSupply(g)
    // 이전 청구에 기록된 세액 0원도 결제 당시 금액 그대로 보존한다.
    const vat = (g.vat ?? 0) - ((g.refund || 0) - refundSupply(g))
    const rate = g.platform_rate ?? feeOf('fixed_platform', { brand: g.brand, creator: g.creator })
    const platform = Math.round((net * rate) / 100)
    const agencyShare = g.mgmt_rate ? Math.round(((net - platform) * g.mgmt_rate) / 100) : 0
    const what = `${g.productName} · ${g.liveTitle || '방송'}`
    // 브랜드 세금계산서는 결제한 달, 크리에이터·소속사 몫은 방송이 끝난 달(방송과 무관한 청구는 결제한 달)에 넣습니다.
    if (g.payMonth === month) add(g.brand, '청구', { label: '고정비 방송', detail: what, amount: net, vat })
    if (g.workMonth !== month) continue
    // 예전에 고정비 화면에서 이미 지급으로 기록한 금액은 다시 지급하지 않도록 참고 줄로만 둡니다.
    add(g.creator, '지급', { label: g.paid_outside ? '고정비 방송 정산(이미 지급 · 참고)' : '고정비 방송 정산', detail: what, amount: net - platform - agencyShare, ...(g.paid_outside ? { reference: true } : {}) })
    const agency = g.mgmt_agency && one(PAYEE_AGENCY, g.mgmt_agency)
    if (agency && agencyShare) add(g.mgmt_agency, '지급', { label: '고정비 방송 관리 수수료', detail: what, amount: agencyShare })
  }
  const items = rows(
    `SELECT i.*,c.creator,p.name productName,o.external FROM items i JOIN orders o ON o.id=i.oid JOIN campaigns c ON c.id=i.campaign JOIN products p ON p.id=c.product
     WHERE i.status NOT IN ('취소','반품') AND i.actual IS NOT NULL AND ${KM}=?`,
    month,
  )
  for (const i of items) {
    const what = `${i.productName} · 주문 ${i.external}`
    if (i.payment !== '별도 계약') {
      add(i.creator, '지급', { label: 'TikTok 직접 지급 커미션(참고)', detail: what, amount: i.actual, reference: true })
      continue
    }
    const platform = Math.round((i.actual * (i.platform_rate || 0)) / 100)
    const mgmt = i.mgmt_rate ? Math.round((i.actual * i.mgmt_rate) / 100) : 0
    add(i.creator, '지급', { label: '별도 계약 커미션', detail: what, amount: i.actual - platform - mgmt })
    const agency = i.mgmt_agency && one(PAYEE_AGENCY, i.mgmt_agency)
    if (agency && mgmt) add(i.mgmt_agency, '지급', { label: '별도 계약 관리 수수료', detail: what, amount: mgmt })
  }
  // 확정한 뒤에 생긴 환불·반품·늦게 확정된 수수료는 지난 명세서를 바꾸지 않고 이번 달 명세서에 조정 줄로 넣습니다.
  if (carry && month >= kstMonth(-1))
    for (const a of carried(uid).filter((a) => a.target === month))
      add(a.uid, a.direction, { label: '지난 정산 조정', detail: `${a.month} 확정 후 변동(환불·반품·수수료 확정)`, amount: a.amount, vat: a.vat, adjust: a.month, when: a.when })
  return Object.values(out)
    .filter((s) => !uid || s.uid === uid)
    .map((s) => {
      const p = one('SELECT * FROM tax_profiles WHERE uid=?', s.uid)
      // 지급할 금액보다 돌려받을 금액이 크면 확정할 때 환수 입금 요청이 됩니다.
      if (s.direction === '지급' && s.gross < 0) return { ...s, direction: '입금', ...owedSplit(s.gross, p) } as Row
      return { ...s, ...taxSplit(s.gross, p, s.direction, s.billedVat) } as Row
    })
}

const kstDay = (t?: string | null) => (t ? new Date(new Date(t.replace(' ', 'T') + 'Z').getTime() + 9 * 3600000).toISOString().slice(0, 10) : '')
/** 조정이 생긴 날(수정세금계산서 작성일): 그 달 거래의 마지막 환불·반품 기록일, 없으면 오늘. */
function changedOn(uid: number, month: string, direction: string) {
  const charge = one(
    `SELECT max(g.refunded_at) t FROM charges g JOIN campaigns c ON c.id=g.campaign WHERE g.refund>0 AND ${PM}=?1
     AND ${direction === '청구' ? 'g.brand=?2' : '(c.creator=?2 OR g.mgmt_agency=?2)'}`,
    month,
    uid,
  )?.t
  const item = direction === '청구' ? null : one(
    `SELECT max(l.created) t FROM settlement_log l JOIN items i ON i.id=l.item JOIN orders o ON o.id=i.oid JOIN campaigns c ON c.id=i.campaign
     WHERE l.amount<0 AND ${KM}=?1 AND (c.creator=?2 OR i.mgmt_agency=?2)`,
    month,
    uid,
  )?.t
  const last = [kstDay(charge), kstDay(item)].sort().pop()
  return last || new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
}
const confirmedFor = (uid: number, month: string) => !!one('SELECT 1 FROM statements WHERE uid=? AND month=?', uid, month)
/** 화면 조회(taxData) 한 번 동안만 쓰는 계산 캐시. 쓰기 작업 중에는 쓰지 않습니다. */
let memo: { drafts: Map<string, Row[]>; carried: Map<string, Row[]> } | null = null
/** 확정된 지난 명세서와 지금 다시 계산한 금액의 차이(이미 다른 명세서로 넘긴 조정은 뺌). */
function carried(uid?: number): Row[] {
  if (memo) {
    const key = String(uid ?? 'all')
    const hit = memo.carried.get(key) ?? memo.carried.get('all')?.filter((a) => uid == null || a.uid === uid)
    if (hit) return hit
    const out = carriedNow(uid)
    memo.carried.set(key, out)
    return out
  }
  return carriedNow(uid)
}
function carriedNow(uid?: number) {
  const done = rows(`SELECT * FROM statements WHERE month<? ${uid ? 'AND uid=?' : ''}`, kstMonth(), ...(uid ? [uid] : []))
  const recalc: Record<string, Row[]> = {}
  const moved: Record<string, { amount: number; vat: number }> = {}
  for (const s of rows(`SELECT uid,lines FROM statements ${uid ? 'WHERE uid=?' : ''}`, ...(uid ? [uid] : [])))
    for (const l of JSON.parse(s.lines || '[]') as Row[])
      if (l.adjust) {
        const m = (moved[s.uid + '|' + l.adjust] ||= { amount: 0, vat: 0 })
        m.amount += l.amount
        m.vat += l.vat || 0
      }
  const out: Row[] = []
  for (const s of done) {
    const all = memo?.drafts.get(s.month) ?? (recalc[s.month] ||= draftStatements(s.month, undefined, false))
    memo?.drafts.set(s.month, all)
    const now = all.find((d) => d.uid === s.uid)
    // 확정 금액에는 그 달에 넘겨받은 조정 줄도 들어 있으므로 다시 계산한 값과 비교할 때 뺍니다.
    // 환수 상계 줄(offset)은 공급가액이 아니라 지급할 현금에서 뺀 것이므로 비교에서 제외합니다.
    const own = (JSON.parse(s.lines || '[]') as Row[]).filter((l) => !l.adjust && !l.reference && !l.offset).reduce((a, l) => a + l.amount, 0)
    const ownVat = s.direction === '청구' ? s.vat - (JSON.parse(s.lines || '[]') as Row[]).filter((l) => l.adjust).reduce((a, l) => a + (l.vat || 0), 0) : 0
    const m = moved[s.uid + '|' + s.month] || { amount: 0, vat: 0 }
    const amount = (now?.gross || 0) - own - m.amount
    const vat = s.direction === '청구' ? (now?.billedVat || 0) - ownVat - m.vat : 0
    // 지난달과 이번 달 중 아직 확정하지 않은 가장 이른 달 명세서에 넣습니다.
    const target = [kstMonth(-1), kstMonth()].find((m) => m > s.month && !confirmedFor(s.uid, m)) ?? kstMonth(1)
    if (amount || vat)
      out.push({ uid: s.uid, direction: s.direction === '청구' ? '청구' : '지급', month: s.month, amount, vat, target, when: changedOn(s.uid, s.month, s.direction) })
  }
  return out
}

/**
 * 환수 입금 요청 금액(사용자 결정 2026-12-15): 실제로 받은 금액만 돌려받습니다.
 *  - 개인: 원천징수(3.3%)를 떼고 지급했으므로 그 금액을 뺀 실수령액만 요청합니다(예: 10,000원 → 9,670원).
 *    이미 신고한 원천세 차액(income_tax·local_tax에 음수로 기록)은 원천세 신고에서 조정하며, 처리 방법은 세무사 확인이 필요합니다.
 *  - 사업자: 부가세를 더해 지급했으므로 부가세까지 돌려받습니다.
 */
function owedSplit(gross: number, p?: Row | null) {
  const amount = -gross
  if (!isBusiness(p)) {
    const income = floor10((amount * TAX.income) / 100)
    const local = floor10((income * TAX.local) / 100)
    return { gross, supply: gross, vat: 0, income_tax: -income, local_tax: -local, net: amount - income - local }
  }
  const vat = p?.vat !== '면세' ? Math.round((amount * TAX.vat) / 100) : 0
  return { gross, supply: gross, vat: -vat, income_tax: 0, local_tax: 0, net: amount + vat }
}
/**
 * 확정 뒤 줄어든 지급액(환불·반품)을 아직 지급하지 않은 확정 명세서에서 먼저 뺍니다(사용자 결정 2026-12-15).
 * 세금계산서를 이미 받은 명세서는 금액을 바꾸지 않습니다. 남은 금액은 다음 명세서에서 빼고, 그래도 남으면 입금 요청이 됩니다.
 */
export function deductCarry(uid?: number) {
  let total = 0
  for (const c of carried(uid).filter((c) => c.direction === '지급' && c.amount < 0)) {
    let left = -c.amount
    for (const t of rows("SELECT * FROM statements WHERE uid=? AND direction='지급' AND status='확정' AND invoice='' AND gross>0 ORDER BY month,id", c.uid)) {
      if (!left) break
      const x = Math.min(left, t.gross)
      const lines = [...(JSON.parse(t.lines || '[]') as Row[]), { label: '지난 정산 조정(차감)', detail: `${c.month} 확정 후 환불·반품 차감`, amount: -x, vat: 0, adjust: c.month, when: c.when }]
      const split = taxSplit(t.gross - x, JSON.parse(t.profile || 'null'), '지급')
      run(
        'UPDATE statements SET gross=?,supply=?,vat=?,income_tax=?,local_tax=?,net=?,lines=? WHERE id=?',
        split.gross, split.supply, split.vat, split.income_tax, split.local_tax, split.net, JSON.stringify(lines), t.id,
      )
      left -= x
      total += x
    }
  }
  return total
}
/** 기한이 지났는데 아직 입금하지 않은 환수 입금 요청(오래된 것부터). */
const overdueRepays = (uid: number) =>
  rows("SELECT * FROM statements WHERE uid=? AND direction='입금' AND status='입금 요청' AND due<datetime('now') AND net>0 ORDER BY month,id", uid)
/**
 * 기한 안에 입금하지 않은 환수 금액은 다음 정산금을 지급할 때 자동으로 뺍니다(사용자 결정 2026-12-15).
 * 실제로 주고받는 현금끼리 상계하므로 두 명세서의 공급가액·원천세는 그대로 두고 net(실지급액·입금 요청액)만 줄입니다.
 */
function offsetRepay(payout: Row) {
  let left = Number(payout.net)
  let total = 0
  const lines = JSON.parse(payout.lines || '[]') as Row[]
  for (const r of overdueRepays(payout.uid)) {
    if (left <= 0) break
    const x = Math.min(left, Number(r.net))
    lines.push({ label: '환수 금액 상계', detail: `${r.month} 환수 입금 요청(기한 지남)에서 차감`, amount: -x, offset: r.id })
    const rl = [...(JSON.parse(r.lines || '[]') as Row[]), { label: '정산금에서 상계', detail: `${payout.month} 정산금 지급 때 차감`, amount: x, offset: payout.id }]
    const done = x >= Number(r.net)
    run(
      `UPDATE statements SET net=net-?,lines=?,status=?,paid=CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE paid END,memo=trim(memo||' '||?) WHERE id=?`,
      x, JSON.stringify(rl), done ? '입금 완료' : '입금 요청', done ? 1 : 0, `${payout.month} 정산금에서 ${x.toLocaleString('ko-KR')}원 상계`, r.id,
    )
    left -= x
    total += x
  }
  if (total) run('UPDATE statements SET net=?,lines=? WHERE id=?', left, JSON.stringify(lines), payout.id)
  return total
}
const repayUpdate = (s: Row, 결과: string, 메모: string) =>
  notify(s.uid, 'repay_update', { 월: s.month, 금액: Number(s.net).toLocaleString('ko-KR') + '원', 결과, 메모 })
const dueText = (t: string) => new Date(new Date(t.replace(' ', 'T') + 'Z').getTime() + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ')
/** 기한이 지난 입금 요청을 최고 관리자에게 한 번 알립니다. */
export function overdueRepay() {
  for (const s of rows("SELECT s.*,u.name FROM statements s JOIN users u ON u.id=s.uid WHERE s.direction='입금' AND s.status='입금 요청' AND s.due<datetime('now')"))
    notifyAdmins('repay_overdue', { 셀러: s.name, 월: s.month, 금액: Number(s.net).toLocaleString('ko-KR') + '원', 기한: dueText(s.due) }, 'repay-overdue-' + s.id)
}

const profileFields = (p?: Row) =>
  p ? { kind: p.kind, name: p.name, biz_no: p.biz_no, rep: p.rep, address: p.address, biz_type: p.biz_type, biz_item: p.biz_item, email: p.email, vat: p.vat } : null
function parseStatement(s: Row): Row {
  const lines: Row[] = JSON.parse(s.lines || '[]')
  const reference = lines.reduce((sum, line) => sum + (line.reference ? line.amount : 0), 0)
  return { ...s, lines, reference, profile: JSON.parse(s.profile || 'null') }
}

export function taxData(u: Row) {
  if (!['admin', 'brand', 'agency', 'creator'].includes(u.role)) return { taxProfile: null, statements: [] }
  overdueRepay()
  // 지난 달 재계산을 한 번만 하도록 조회하는 동안 계산 결과를 재사용합니다.
  memo = { drafts: new Map(), carried: new Map() }
  try {
    return taxView(u)
  } finally {
    memo = null
  }
}
/** 지급·청구할 금액이 있는데 아직 명세서를 확정하지 않은 달(이번 달 이전). uid를 주면 그 계정만 봅니다. */
function openMonths(uid?: number): string[] {
  const from = 'FROM charges g JOIN campaigns c ON c.id=g.campaign LEFT JOIN lives l ON l.id=g.live WHERE ' + PAID
  const item = `FROM items i JOIN orders o ON o.id=i.oid JOIN campaigns c ON c.id=i.campaign WHERE i.status NOT IN ('취소','반품') AND i.actual>0 AND i.payment='별도 계약'`
  return rows(
    `SELECT DISTINCT x.month FROM (
       SELECT ${PM} month,g.brand uid ${from} UNION SELECT ${LM},c.creator ${from} UNION SELECT ${LM},g.mgmt_agency ${from} AND g.mgmt_rate>0
       UNION SELECT ${KM},c.creator ${item} UNION SELECT ${KM},i.mgmt_agency ${item} AND i.mgmt_rate>0
     ) x JOIN users u ON u.id=x.uid WHERE x.month<? AND u.role<>'admin' ${uid ? 'AND x.uid=?' : ''}
     AND NOT EXISTS(SELECT 1 FROM statements s WHERE s.uid=x.uid AND s.month=x.month) ORDER BY x.month DESC`,
    kstMonth(),
    ...(uid ? [uid] : []),
  ).map((r) => r.month as string)
}
/** 고정비 청구 화면에 크리에이터 몫이 어느 달 명세서로 지급됐는지 붙입니다(브랜드에게는 보내지 않음). */
export function withPayouts<T extends { charges: Row[] }>(u: Row, data: T): T {
  if (u.role === 'brand' || !data.charges.length) return data
  const by = new Map(
    rows(
      `SELECT g.id,s.month,s.status FROM charges g JOIN campaigns c ON c.id=g.campaign LEFT JOIN lives l ON l.id=g.live
       JOIN statements s ON s.uid=c.creator AND s.month=${LM} WHERE ${PAID}`,
    ).map((r) => [r.id, r]),
  )
  for (const g of data.charges) {
    const s = by.get(g.id)
    if (s) g.payout = { month: s.month, status: s.status }
  }
  return data
}
function taxView(u: Row) {
  const admin = u.role === 'admin'
  const mine = one('SELECT * FROM tax_profiles WHERE uid=?', u.id) || null
  const confirmed = rows(
    `SELECT s.*,u.name,u.role FROM statements s JOIN users u ON u.id=s.uid WHERE ${admin ? '1' : 's.uid=?'} ORDER BY s.month DESC,s.id DESC`,
    ...(admin ? [] : [u.id]),
  )
    .map(parseStatement)
    // 지급 완료 때 상계될 기한 지난 환수 금액을 미리 보여 줍니다.
    .map((s) => (s.direction === '지급' && s.status === '확정' ? { ...s, pendingOffset: overdueRepays(s.uid).reduce((a, r) => a + Number(r.net), 0),
      payeeReady: !!one("SELECT 1 FROM tax_profiles WHERE uid=? AND verified=1 AND account<>'' AND bank<>''", s.uid) } : s))
  const months = [...new Set([kstMonth(), kstMonth(-1), kstMonth(-2), ...confirmed.map((s) => s.month as string)])].sort().reverse()
  // 뒤늦게 종료 처리한 방송이나 늦게 확정한 수수료처럼, 오래된 달에 아직 명세서로 확정하지 않은 금액이 있으면 그 달도 보여 줍니다.
  const shown = new Set(months.slice(0, admin ? 6 : 3))
  const late = openMonths(admin ? undefined : u.id).filter((m) => !shown.has(m))
  // 확정 전 금액도 미리 보여 줍니다.
  const drafts = [...shown, ...late]
    .flatMap((m) => draftStatements(m, admin ? undefined : u.id))
    .filter((d) => d.gross || (d.reference && shown.has(d.month)))
    .filter((d) => !confirmed.some((s) => s.month === d.month && s.uid === d.uid))
    .map((d): Row => {
      const who = one('SELECT name,role FROM users WHERE id=?', d.uid)
      return { ...d, id: 'd' + d.month + '-' + d.uid, name: who?.name, role: who?.role, status: '확정 전', draft: true,
        needsProfile: agencyPayout(d, who?.role) && !one('SELECT 1 FROM tax_profiles WHERE uid=?', d.uid) }
    })
  return {
    taxProfile: mine,
    statements: [...drafts, ...confirmed],
    taxMonths: [...new Set([...months, ...drafts.map((d) => d.month as string)])].sort().reverse(),
    taxSetup: {
      rates: TAX,
      invoiceReady: invoiceReady(),
      // TikTok똑해(공급자) 정보 = 최고 관리자 계정의 사업자 정보
      company: profileFields(one("SELECT t.* FROM tax_profiles t JOIN users u ON u.id=t.uid WHERE u.role='admin' AND t.kind<>'개인' ORDER BY t.updated DESC LIMIT 1")),
      // 환수 입금 요청을 받은 사람에게 보여 줄 입금 계좌(관리자 사업자 정보의 계좌)
      repayAccount: (() => {
        const a = one("SELECT t.name,t.bank,t.account,t.holder FROM tax_profiles t JOIN users u ON u.id=t.uid WHERE u.role='admin' AND t.account<>'' ORDER BY (t.kind<>'개인') DESC,t.updated DESC LIMIT 1")
        return a ? { bank: a.bank, account: a.account, holder: a.holder || a.name } : null
      })(),
      repayDays: REPAY_DAYS,
    },
    taxProfiles: admin ? rows("SELECT t.*,u.name userName,u.role FROM tax_profiles t JOIN users u ON u.id=t.uid ORDER BY t.updated DESC") : [],
  }
}

const bizNo = z
  .string()
  .trim()
  .transform((s) => s.replace(/[^\d]/g, ''))
  .refine((s) => s === '' || /^\d{10}$/.test(s), '사업자등록번호 10자리를 확인해 주세요.')
const text = (max = 100) => z.string().trim().max(max).default('')

export function taxChange(u: Row, action: string, b: Row): Row | undefined {
  const admin = u.role === 'admin'
  switch (action) {
    case 'taxProfile': {
      check(['admin', 'brand', 'agency', 'creator'].includes(u.role))
      const target = admin && b.uid ? id.parse(b.uid) : u.id
      const f = z
        .object({
          kind: z.enum(taxKinds),
          name: z.string().trim().min(1, '성명 또는 상호를 입력해 주세요.').max(60),
          biz_no: bizNo,
          rep: text(40),
          birth: z.union([z.literal(''), z.iso.date('생년월일을 확인해 주세요.')]).default(''),
          address: text(200),
          biz_type: text(60),
          biz_item: text(60),
          email: z.union([z.literal(''), z.email('이메일 주소를 확인해 주세요.')]).default(''),
          vat: z.enum(vatTypes).default('일반과세'),
          bank: text(30),
          account: z.string().trim().max(40).regex(/^[\d-]*$/, '계좌번호는 숫자와 -만 입력해 주세요.').default(''),
          holder: text(40),
        })
        .parse({ ...b, biz_no: String(b.biz_no ?? '') })
      if (f.kind !== '개인') valid(f.biz_no && f.rep && f.address && f.email, '사업자는 등록번호, 대표자, 사업장 주소, 세금계산서 받을 이메일을 모두 입력해 주세요.')
      // 내용을 바꾸면 관리자 확인을 다시 받습니다.
      run(
        `INSERT INTO tax_profiles(uid,kind,name,biz_no,rep,birth,address,biz_type,biz_item,email,vat,bank,account,holder,verified) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(uid) DO UPDATE SET kind=excluded.kind,name=excluded.name,biz_no=excluded.biz_no,rep=excluded.rep,birth=excluded.birth,address=excluded.address,
         biz_type=excluded.biz_type,biz_item=excluded.biz_item,email=excluded.email,vat=excluded.vat,bank=excluded.bank,account=excluded.account,holder=excluded.holder,
         verified=excluded.verified,updated=CURRENT_TIMESTAMP`,
        target, f.kind, f.name, f.biz_no, f.rep, f.birth, f.address, f.biz_type, f.biz_item, f.email, f.vat, f.bank, f.account, f.holder, admin ? 1 : 0,
      )
      if (!admin) todo('tax', '사업자·지급 정보 확인', `${u.name}님이 사업자·지급 정보를 제출했습니다. 확인해야 정산금을 지급할 수 있습니다.`)
      return { ok: true }
    }
    case 'taxVerify': {
      check(admin)
      const uid = id.parse(b.uid)
      check(one('SELECT 1 FROM tax_profiles WHERE uid=?', uid))
      run('UPDATE tax_profiles SET verified=? WHERE uid=?', b.verified ? 1 : 0, uid)
      return { ok: true }
    }
    case 'taxRemind': {
      check(admin)
      const uid = id.parse(b.uid)
      notify(uid, 'tax_profile', {}, 'tax-remind-' + kstMonth())
      return { ok: true }
    }
    case 'statementConfirm': {
      check(admin)
      const month = monthOf.parse(b.month)
      valid(month <= kstMonth(), '미래의 명세서는 확정할 수 없습니다.')
      valid(month < kstMonth() || b.force === true, '이번 달은 아직 끝나지 않았어요. 그래도 확정하려면 다시 눌러 주세요.')
      const only = b.uid ? id.parse(b.uid) : undefined
      // 1) 돌려받을 금액은 아직 지급하지 않은 확정 명세서에서 먼저 뺍니다.
      deductCarry(only)
      // 2) 남은 조정은 이 달 명세서에 들어가 지급액에서 빠지고, 지급액보다 크면 3) 남는 금액을 입금 요청합니다.
      const targets = draftStatements(month, only).filter((d) => d.gross > 0 || (d.gross < 0 && d.lines.some((l: Row) => l.adjust)))
      valid(targets.length, '확정할 정산 금액이 없습니다.')
      let done = 0
      const waiting: string[] = []
      for (const d of targets) {
        if (one('SELECT 1 FROM statements WHERE month=? AND uid=?', month, d.uid)) continue
        const p = one('SELECT * FROM tax_profiles WHERE uid=?', d.uid)
        // MCN·에이전시는 사업자라 지급 정보가 없으면 개인 3.3%로 잘못 계산됩니다. 정보를 받은 뒤 확정합니다.
        const who = one('SELECT name,role FROM users WHERE id=?', d.uid)
        if (!p && agencyPayout(d, who?.role)) {
          waiting.push(who!.name)
          notify(d.uid, 'tax_profile', {}, 'tax-profile-' + month)
          continue
        }
        const owed = d.direction === '입금'
        const amounts = d
        run(
          `INSERT INTO statements(month,uid,direction,gross,supply,vat,income_tax,local_tax,net,lines,profile,status,due)
           VALUES(?,?,?,?,?,?,?,?,?,?,?,?,${owed ? `datetime('now','+${REPAY_DAYS} days')` : 'NULL'})`,
          month, d.uid, d.direction, amounts.gross, amounts.supply, amounts.vat, amounts.income_tax, amounts.local_tax, amounts.net,
          JSON.stringify(d.lines), JSON.stringify(p ? { ...profileFields(p), birth: p.birth, bank: p.bank, account: p.account, holder: p.holder } : null),
          owed ? '입금 요청' : '확정',
        )
        if (owed) {
          const due = one("SELECT due FROM statements WHERE month=? AND uid=?", month, d.uid)!.due
          notify(d.uid, 'repay_request', { 월: month, 금액: amounts.net.toLocaleString('ko-KR') + '원', 기한: dueText(due) })
        } else {
          // 브랜드 명세서가 마이너스면 이미 환불한 금액을 줄이는 수정세금계산서 기록이므로 '청구'라고 쓰지 않습니다.
          const minus = d.direction === '청구' && d.net < 0
          notify(d.uid, 'statement', {
            월: month,
            구분: d.direction === '청구' ? (minus ? '확정 뒤 환불로 줄어든 금액(부가세 포함, 환불 완료분 · 추가 결제 없음)' : '청구 금액(부가세 포함)') : '지급 예정액',
            금액: Math.abs(d.net).toLocaleString('ko-KR') + '원',
          })
        }
        done++
      }
      valid(done || !waiting.length, `지급 정보가 없는 MCN·에이전시(${waiting.join(', ')})는 확정하지 않았습니다. 사업자·지급 정보를 받은 뒤 다시 확정해 주세요.`)
      return { ok: true, done, waiting }
    }
    case 'statementReopen': {
      check(admin)
      const s = one('SELECT * FROM statements WHERE id=?', id.parse(b.id))
      check(s)
      valid(['확정', '입금 요청'].includes(s.status) && !s.invoice, '지급·입금이 끝났거나 세금계산서를 발행한 명세서는 되돌릴 수 없습니다.')
      valid(!(JSON.parse(s.lines || '[]') as Row[]).some((l) => l.offset), '정산금에서 일부 상계한 환수 요청은 되돌릴 수 없습니다. 남은 금액은 입금 확인으로 정리해 주세요.')
      // 되돌리면 이 명세서로 넘긴 조정·차감도 함께 풀리고, 다음 확정 때 다시 계산됩니다.
      run('DELETE FROM statements WHERE id=?', s.id)
      // 입금 요청을 받은 사람이 없어진 요청에 돈을 보내지 않도록 알립니다.
      if (s.direction === '입금') repayUpdate(s, '취소', '정산을 다시 계산하느라 이 요청을 취소했습니다. 새 요청이 오기 전에는 입금하지 마세요.')
      return { ok: true }
    }
    case 'statementPaid': {
      check(admin)
      const s = one('SELECT * FROM statements WHERE id=?', id.parse(b.id))
      check(s)
      valid(s.direction === '지급' && s.status === '확정', '확정된 지급 명세서만 지급 완료로 바꿀 수 있습니다.')
      // 관리자가 확인한 지급 계좌가 있어야 지급 완료로 바꿀 수 있습니다.
      const payee = one('SELECT * FROM tax_profiles WHERE uid=?', s.uid)
      valid(payee?.verified && payee.account && payee.bank, '받는 분의 지급 정보(은행·계좌)를 관리자가 확인한 뒤 지급 완료로 바꿀 수 있습니다. 사업자·지급 정보에서 확인해 주세요.')
      // 확정 뒤 받는 분이 계좌를 바꿨다면(관리자 확인 완료) 실제로 보낸 계좌를 명세서에 남깁니다. 세금 정보(상호·번호)는 확정 때 그대로입니다.
      const snapshot = JSON.parse(s.profile || 'null')
      if (!snapshot) {
        // 지급 정보 없이 개인 3.3%로 확정한 명세서입니다. 뒤늦게 등록한 정보가 사업자면 세액이 달라 다시 확정해야 하고, 개인이면 신고에 쓸 정보를 남깁니다.
        valid(payee.kind === '개인', '개인 3.3% 기준으로 확정한 뒤 받는 분이 사업자로 등록했습니다. 확정을 되돌리고 다시 확정하면 사업자 기준(부가세·세금계산서)으로 계산됩니다.')
        run('UPDATE statements SET profile=? WHERE id=?', JSON.stringify({ ...profileFields(payee), birth: payee.birth, bank: payee.bank, account: payee.account, holder: payee.holder }), s.id)
      } else if (snapshot.bank !== payee.bank || snapshot.account !== payee.account || snapshot.holder !== payee.holder)
        run('UPDATE statements SET profile=? WHERE id=?', JSON.stringify({ ...snapshot, bank: payee.bank, account: payee.account, holder: payee.holder }), s.id)
      // 지급 직전에 확정 뒤 생긴 환불·반품을 먼저 뺍니다.
      const deducted = deductCarry(s.uid)
      // 기한 지난 환수 입금 요청이 있으면 이번 지급액에서 먼저 뺍니다.
      const offset = offsetRepay(one('SELECT * FROM statements WHERE id=?', s.id)!)
      const after = one('SELECT gross,net FROM statements WHERE id=?', s.id)!
      run("UPDATE statements SET status='지급 완료',paid=CURRENT_TIMESTAMP,memo=? WHERE id=?", text(200).parse(b.memo), s.id)
      const cut = s.gross - after.gross
      const notes = [cut > 0 ? `확정 뒤 환불·반품 ${cut.toLocaleString('ko-KR')}원 차감` : '', offset ? `기한 지난 환수 금액 ${offset.toLocaleString('ko-KR')}원 상계` : ''].filter(Boolean)
      notify(s.uid, 'paid', { 월: s.month, 금액: Number(after.net).toLocaleString('ko-KR') + '원' + (notes.length ? `(${notes.join(', ')})` : '') })
      return { ok: true, deducted, offset }
    }
    case 'statementDeposit': {
      // 입금 요청을 받은 사람(또는 관리자 대신)이 입금 후 입금자명을 남깁니다.
      const s = one('SELECT * FROM statements WHERE id=?', id.parse(b.id))
      check(s && (admin || s.uid === u.id))
      valid(s.direction === '입금' && s.status === '입금 요청', '입금을 기다리는 요청이 아닙니다.')
      run("UPDATE statements SET status='입금 확인 중',depositor=? WHERE id=?", z.string().trim().min(1, '입금자명을 입력해 주세요.').max(40).parse(b.depositor), s.id)
      notifyAdmins('repay_sent', { 셀러: one('SELECT name FROM users WHERE id=?', s.uid)?.name, 월: s.month, 금액: Number(s.net).toLocaleString('ko-KR') + '원' })
      return { ok: true }
    }
    case 'statementReceived': {
      check(admin)
      const s = one('SELECT * FROM statements WHERE id=?', id.parse(b.id))
      check(s)
      valid(s.direction === '입금' && ['입금 요청', '입금 확인 중'].includes(s.status), '입금 확인할 수 있는 요청이 아닙니다.')
      run("UPDATE statements SET status='입금 완료',paid=CURRENT_TIMESTAMP,memo=? WHERE id=?", text(200).parse(b.memo), s.id)
      notify(s.uid, 'repay_done', { 월: s.month, 금액: Number(s.net).toLocaleString('ko-KR') + '원' })
      return { ok: true }
    }
    case 'statementDepositReject': {
      // 입금했다고 알렸지만 실제 입금이 없으면 입금 요청으로 되돌립니다. 기한은 그대로라 지났으면 다음 정산금에서 상계됩니다.
      check(admin)
      const s = one('SELECT * FROM statements WHERE id=?', id.parse(b.id))
      check(s)
      valid(s.direction === '입금' && s.status === '입금 확인 중', '입금 확인 중인 요청이 아닙니다.')
      run("UPDATE statements SET status='입금 요청',depositor='' WHERE id=?", s.id)
      repayUpdate(s, '입금 미확인', '입금 내역을 찾지 못해 입금 요청으로 되돌렸습니다. 입금 여부와 입금자명을 확인해 주세요.')
      return { ok: true }
    }
    case 'statementInvoice': {
      check(admin)
      const s = one('SELECT * FROM statements WHERE id=?', id.parse(b.id))
      check(s)
      const kind = JSON.parse(s.profile || 'null')?.kind
      valid(s.direction === '청구' || (kind && kind !== '개인'), '개인 수취인은 세금계산서 대신 원천징수 신고 대상입니다.')
      const no = text(40).parse(b.invoice_no)
      // 브랜드 청구분은 TikTok똑해가 발행하고, 사업자 지급분은 상대가 발행한 세금계산서를 받습니다.
      run('UPDATE statements SET invoice=?,invoice_no=? WHERE id=?', no ? (s.direction === '청구' ? '발행 완료' : '수취 완료') : '', no, s.id)
      return { ok: true }
    }
  }
  return undefined
}
