// 정산 방식 3종(커미션형 / 고정비+커미션형 / 고정비형)과 고정비 결제(계좌 이체·카드), 취소·노쇼 환불 규칙.
// 카드 결제는 토스페이먼츠 결제창(SDK v2)을 씁니다. TOSS_CLIENT_KEY·TOSS_SECRET_KEY가 없으면 카드 결제는
// '준비 중'으로 보이고, 시연 모드에서만 시연 결제로 대신합니다.
// 환불 규칙은 운영 정책이 정해질 때까지의 추천값입니다. BILLING 상수만 바꾸면 됩니다.
import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import type { Express } from 'express'
import { db, demo, one, rows, run, transaction } from './db.ts'
import { check } from './commerce.ts'
import type { Row } from '../web/src/catalog.ts'

export const pricings = ['커미션형', '고정비+커미션형', '고정비형'] as const
export const BILLING = {
  platformShare: 20, // 고정비 중 셀러브릭스 중개 수수료 %
  // 취소 시점별 환불 비율(브랜드 사정). 방송까지 남은 날 수 기준.
  brandCancel: [
    { days: 3, refund: 100, label: '방송 3일 전까지 취소: 전액 환불' },
    { days: 1, refund: 50, label: '방송 2~1일 전 취소: 50% 환불' },
    { days: 0, refund: 0, label: '방송 당일 취소: 환불 없음' },
  ],
  creatorNoShow: 100, // 크리에이터 노쇼·크리에이터 사정 취소: 전액 환불
  operatorCancel: 100, // 셀러브릭스 사정 취소: 전액 환불
}
export const cancelReasons = ['브랜드 취소', '크리에이터 노쇼', '크리에이터 사정 취소', '운영 사정 취소'] as const
const toss = { client: process.env.TOSS_CLIENT_KEY || '', secret: process.env.TOSS_SECRET_KEY || '' }
export const cardReady = () => !!(toss.client && toss.secret)

const column = (table: string, name: string, type: string) => {
  if (!one(`SELECT 1 FROM pragma_table_info('${table}') WHERE name=?`, name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`)
}
column('products', 'pricing', "TEXT DEFAULT '커미션형'")
column('products', 'fixed_fee', 'INTEGER')
column('campaigns', 'pricing', "TEXT DEFAULT '커미션형'")
column('campaigns', 'fixed_fee', 'INTEGER')
db.exec(`CREATE TABLE IF NOT EXISTS charges(id INTEGER PRIMARY KEY,campaign INTEGER REFERENCES campaigns,live INTEGER REFERENCES lives,brand INTEGER REFERENCES users,amount INTEGER,status TEXT DEFAULT '결제 대기',method TEXT DEFAULT '',order_id TEXT UNIQUE,payment_key TEXT,depositor TEXT DEFAULT '',paid_at TEXT,refund INTEGER DEFAULT 0,refund_reason TEXT DEFAULT '',refunded_at TEXT,creator_paid TEXT,memo TEXT DEFAULT '',created TEXT DEFAULT CURRENT_TIMESTAMP);`)

function valid(test: unknown, msg = '입력값을 확인해 주세요.'): asserts test {
  check(test, msg, 400)
}
const id = z.coerce.number().int().positive().max(1e9)
const fee = z.coerce.number().int().min(0).max(1e9)
const maybe = z.string().trim().max(500).default('')
/** 정산 방식과 고정비 입력 검사. 고정비가 들어가는 방식은 1원 이상이어야 합니다. */
export function pricingOf(b: Row) {
  const pricing = z.enum(pricings).default('커미션형').parse(b.pricing || '커미션형')
  const fixed = pricing === '커미션형' ? null : Number(String(b.fixed_fee ?? '').replace(/[^\d]/g, '')) || 0
  valid(fixed == null || fixed <= 1e9, '고정비를 확인해 주세요.')
  valid(pricing === '커미션형' || (fixed && fixed > 0), '고정비를 입력해 주세요.')
  return { pricing, fixed_fee: fixed }
}
const orderId = () => 'TTD-' + randomUUID().replaceAll('-', '').slice(0, 24)
const kstDay = (s: string) => s.slice(0, 10)
const todayKst = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
const daysUntil = (day: string) => Math.round((new Date(day + 'T00:00:00Z').getTime() - new Date(todayKst() + 'T00:00:00Z').getTime()) / 86400000)

/** 방송이 편성되면 고정비 청구서를 만듭니다(하이라이트·커미션형 제외, 방송당 1건). */
export function liveCharge(live: number) {
  const l = one(
    'SELECT l.id,l.status,c.id campaign,c.pricing,c.fixed_fee,p.brand FROM lives l JOIN campaigns c ON c.id=l.campaign JOIN products p ON p.id=c.product WHERE l.id=?',
    live,
  )
  if (!l || l.pricing === '커미션형' || !l.fixed_fee || l.status === '하이라이트') return
  if (one("SELECT 1 FROM charges WHERE live=? AND status NOT IN ('취소','환불 완료')", live)) return
  run('INSERT INTO charges(campaign,live,brand,amount,order_id) VALUES(?,?,?,?,?)', l.campaign, l.id, l.brand, l.fixed_fee, orderId())
}
/** 환불 규칙: 사유와 방송까지 남은 날 수로 환불 비율을 정합니다. */
export function refundRate(reason: string, liveAt?: string | null) {
  if (reason === '크리에이터 노쇼' || reason === '크리에이터 사정 취소') return BILLING.creatorNoShow
  if (reason === '운영 사정 취소') return BILLING.operatorCancel
  const left = liveAt ? daysUntil(kstDay(liveAt)) : 99
  return (BILLING.brandCancel.find((r) => left >= r.days) || BILLING.brandCancel.at(-1)!).refund
}

export function billingData(u: Row) {
  const admin = u.role === 'admin',
    brand = u.role === 'brand',
    agency = u.role === 'agency',
    creator = u.role === 'creator'
  if (!admin && !brand && !agency && !creator) return { charges: [], billing: null }
  const scope = admin ? '1' : brand ? 'g.brand=?' : agency ? 'c.creator IN (SELECT id FROM users WHERE agency=?)' : 'c.creator=?'
  const charges = rows(
    `SELECT g.*,c.creator,c.pricing,p.name productName,b.name brandName,u.name creatorName,l.title liveTitle,l.at liveAt,l.status liveStatus
     FROM charges g JOIN campaigns c ON c.id=g.campaign JOIN products p ON p.id=c.product JOIN users b ON b.id=g.brand JOIN users u ON u.id=c.creator LEFT JOIN lives l ON l.id=g.live
     WHERE ${scope} ORDER BY g.id DESC`,
    ...(admin ? [] : [u.id]),
  ).map((g): Row => {
    const net = g.amount - (g.refund || 0)
    const platform = Math.round((net * BILLING.platformShare) / 100)
    const row: Row = { ...g, net, platform, creatorShare: ['결제 완료', '부분 환불'].includes(g.status) ? net - platform : 0 }
    // 크리에이터·에이전시에게는 결제 키와 입금자 정보를 보내지 않습니다.
    if (!admin && !brand) {
      delete row.payment_key
      delete row.depositor
      delete row.order_id
    }
    if (brand) delete row.payment_key
    return row
  })
  return {
    charges,
    billing: {
      card: cardReady(),
      demoCard: !cardReady() && demo,
      platformShare: BILLING.platformShare,
      rules: [...BILLING.brandCancel.map((r) => r.label), '크리에이터 노쇼·크리에이터 사정 취소: 전액 환불', '셀러브릭스 사정 취소: 전액 환불'],
    },
  }
}

async function tossCall(path: string, body: Row) {
  const r = await fetch('https://api.tosspayments.com/v1/' + path, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(toss.secret + ':').toString('base64'), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = (await r.json().catch(() => ({}))) as Row
  if (!r.ok) throw Object.assign(new Error(data.message || '카드사 처리에 실패했습니다.'), { code: 400 })
  return data
}

/** 대시보드 POST /api/action/:action 중 청구·결제 작업(동기). 카드 승인·취소는 아래 라우트에서 처리합니다. */
export function billingChange(u: Row, action: string, b: Row): Row | undefined {
  const admin = u.role === 'admin',
    brand = u.role === 'brand'
  const actions = ['productPricing', 'chargeCreate', 'chargeTransfer', 'chargeConfirm', 'chargeCancel', 'chargeRefunded', 'creatorPaid', 'demoCardPay']
  if (!actions.includes(action)) return undefined
  const charge = () => {
    const g = one('SELECT g.*,l.at liveAt FROM charges g LEFT JOIN lives l ON l.id=g.live WHERE g.id=?', id.parse(b.id))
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
      const amount = fee.parse(b.amount)
      valid(amount > 0, '금액을 입력해 주세요.')
      run('INSERT INTO charges(campaign,brand,amount,order_id,memo) VALUES(?,?,?,?,?)', c.id, c.brand, amount, orderId(), maybe.parse(b.memo))
      return { ok: true }
    }
    case 'chargeTransfer': {
      // 브랜드: 계좌 이체 후 입금자명을 남기면 최고 관리자가 입금을 확인합니다.
      const g = charge()
      valid(g.status === '결제 대기', '결제할 수 있는 청구가 아닙니다.')
      run("UPDATE charges SET status='입금 확인 중',method='계좌 이체',depositor=? WHERE id=?", z.string().trim().min(1, '입금자명을 입력해 주세요.').max(40).parse(b.depositor), g.id)
      return { ok: true }
    }
    case 'chargeConfirm': {
      check(admin)
      const g = charge()
      valid(['결제 대기', '입금 확인 중'].includes(g.status), '입금 확인할 수 있는 청구가 아닙니다.')
      run("UPDATE charges SET status='결제 완료',method=CASE WHEN method='' THEN '계좌 이체' ELSE method END,paid_at=CURRENT_TIMESTAMP WHERE id=?", g.id)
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
      valid(!['취소', '환불 완료', '부분 환불', '환불 대기'].includes(g.status), '이미 취소되었거나 환불 중인 청구입니다.')
      if (['결제 대기', '입금 확인 중'].includes(g.status)) {
        run("UPDATE charges SET status='취소',refund_reason=? WHERE id=?", reason, g.id)
        return { ok: true, refund: 0 }
      }
      const refund = Math.round((g.amount * refundRate(reason, g.liveAt)) / 100)
      if (!refund) {
        run("UPDATE charges SET refund_reason=?,memo=trim(memo||' 환불 없음') WHERE id=?", reason + ' (환불 없음)', g.id)
        return { ok: true, refund: 0 }
      }
      // 카드 결제는 아래 /api/pay/cancel 라우트에서 카드사 취소 후 반영합니다. 여기서는 계좌 이체 환불을 대기로 둡니다.
      valid(!g.payment_key, '카드 결제는 카드 취소 버튼으로 환불합니다.')
      run("UPDATE charges SET status='환불 대기',refund=?,refund_reason=? WHERE id=?", refund, reason, g.id)
      return { ok: true, refund }
    }
    case 'chargeRefunded': {
      check(admin)
      const g = charge()
      valid(g.status === '환불 대기', '환불 대기 중인 청구가 아닙니다.')
      run('UPDATE charges SET status=?,refunded_at=CURRENT_TIMESTAMP WHERE id=?', g.refund >= g.amount ? '환불 완료' : '부분 환불', g.id)
      return { ok: true }
    }
    case 'creatorPaid': {
      check(admin)
      const g = charge()
      valid(['결제 완료', '부분 환불'].includes(g.status), '결제가 끝난 청구만 지급 처리할 수 있습니다.')
      run('UPDATE charges SET creator_paid=CASE WHEN creator_paid IS NULL THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id=?', g.id)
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
    valid(cardReady(), '카드 결제 키가 설정되지 않았습니다. 계좌 이체를 이용해 주세요.')
    const g = one('SELECT g.*,p.name FROM charges g JOIN campaigns c ON c.id=g.campaign JOIN products p ON p.id=c.product WHERE g.id=?', id.parse(req.body.id))
    check(g && (u.role === 'admin' || g.brand === u.id))
    valid(g.status === '결제 대기', '결제할 수 있는 청구가 아닙니다.')
    res.json({
      clientKey: toss.client,
      customerKey: 'brand-' + String(g.brand).padStart(20, '0'),
      orderId: g.order_id,
      amount: g.amount,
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
    if (!g || g.amount !== q.data.amount || g.status !== '결제 대기') return back('청구 금액이 맞지 않거나 이미 처리된 결제입니다.')
    try {
      await tossCall('payments/confirm', { paymentKey: q.data.paymentKey, orderId: q.data.orderId, amount: q.data.amount })
      transaction(() =>
        run("UPDATE charges SET status='결제 완료',method='카드',payment_key=?,paid_at=CURRENT_TIMESTAMP WHERE id=? AND status='결제 대기'", q.data.paymentKey, g.id),
      )
      back('카드 결제가 완료되었습니다.')
    } catch (e) {
      back(String((e as Error).message))
    }
  })
  app.get('/pay/fail', (req, res) => {
    res.redirect('/dashboard?pay=' + encodeURIComponent(String(req.query.message || '결제를 취소했습니다.').slice(0, 200)) + '#billing')
  })
  // 카드 결제 환불: 사유·시점으로 환불액을 계산해 카드사에 부분·전액 취소를 요청합니다.
  app.post('/api/pay/cancel', async (req, res) => {
    const u = current(req)
    check(u?.role === 'brand' || u?.role === 'admin')
    const g = one('SELECT g.*,l.at liveAt FROM charges g LEFT JOIN lives l ON l.id=g.live WHERE g.id=?', id.parse(req.body.id))
    check(g && (u.role === 'admin' || g.brand === u.id))
    const reason = z.enum(cancelReasons).parse(req.body.reason)
    valid(u.role === 'admin' || reason === '브랜드 취소', '브랜드는 직접 취소만 신청할 수 있습니다.')
    valid(g.payment_key && g.status === '결제 완료', '카드로 결제된 청구만 카드 취소할 수 있습니다.')
    const refund = Math.round((g.amount * refundRate(reason, g.liveAt)) / 100)
    valid(refund > 0, '환불 규칙상 환불 금액이 없습니다.')
    await tossCall('payments/' + encodeURIComponent(g.payment_key) + '/cancel', { cancelReason: reason, ...(refund < g.amount ? { cancelAmount: refund } : {}) })
    transaction(() =>
      run('UPDATE charges SET status=?,refund=?,refund_reason=?,refunded_at=CURRENT_TIMESTAMP WHERE id=?', refund >= g.amount ? '환불 완료' : '부분 환불', refund, reason, g.id),
    )
    res.json({ ok: true, refund })
  })
}
