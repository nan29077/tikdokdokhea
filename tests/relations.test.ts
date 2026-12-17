// 회원 관계·정산 보완: 소속 해제(신청→승인, 계약 종료 시 자동), CAP 정산 중복 집계, 지급 후 차액, 청구가 걸린 방송 삭제,
// 승인 시 틱톡 아이디 등록, TAP 정산 방식, 탈퇴 시 계약 종료, 커미션 중개 수수료 기본값
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/relations-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, run, account } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const { addDays, today, importCap, sweepLinks } = await import('../server/cap.ts')
const { parseCsv } = await import('../server/partner.ts')
const { fee } = await import('../server/fees.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const admin = user(1),
  agency = user(2),
  harin = user(3),
  brand = user(4)
const act = (u: Row, a: string, b: Row) => transaction(() => change(u, a, b))
const link = (creator: number) => one('SELECT * FROM agency_links WHERE creator=? ORDER BY id DESC', creator)!
run("INSERT OR IGNORE INTO tiktok_accounts(uid,handle) VALUES(3,'harin')")
function connect(creator: Row, days = 60, fee = 10) {
  act(agency, 'linkRequest', { creator: creator.id, expires: addDays(today(), days), fee })
  const l = link(creator.id)
  act(user(creator.id), 'linkRespond', { id: l.id, accept: true, agree: true })
  act(admin, 'linkApprove', { id: l.id })
  return link(creator.id)
}

test('커미션 중개 수수료 기본값은 10%이고 관리자가 바꾸고 되돌릴 수 있다', () => {
  assert.equal(fee('commission_platform'), 10)
  act(admin, 'feeRule', { kind: 'commission_platform', target: 0, rate: 7 })
  assert.equal(fee('commission_platform'), 7)
  const rule = one("SELECT id FROM fee_rules WHERE kind='commission_platform' AND scope='global'")!
  act(admin, 'feeRuleRemove', { id: rule.id })
  assert.equal(fee('commission_platform'), 10)
})

test('재계약해도 CAP 정산 CSV 금액은 한 번만 집계된다', () => {
  const first = connect(harin, 30)
  act(harin, 'linkEnd', { id: first.id })
  // 계약 종료로 소속이 자동 해제되지만, 이전에 계약한 MCN은 다시 요청할 수 있다
  assert.equal(user(3).agency, null)
  run('UPDATE users SET visible=0 WHERE id=3')
  connect(harin, 200)
  assert.equal(user(3).agency, 2)
  run('UPDATE users SET visible=1 WHERE id=3')
  const csv = `order id,creator username,agency commission,settlement date\nCAPX-1,harin,1000,${today()}`
  importCap(admin, parseCsv(csv), 'cap.csv', true)
  const row = dashboard(admin).capSettlements.find((s: Row) => s.creator === 3)!
  assert.equal(row.amount, 1000)
})

test('지급 기록 뒤 주문이 늘면 추가 정산 필요로 바뀌고 이상 알림이 뜬다', () => {
  act(admin, 'order', { campaign: 1, external: 'REL-1', sku: 1, qty: 1, channel: '영상' })
  const f0 = dashboard(admin).fees.find((f: Row) => f.creator === 3 && f.agency === 2)!
  act(admin, 'feePaid', { agency: 2, creator: 3, month: f0.month, amount: f0.fee })
  act(agency, 'feeReceived', { agency: 2, creator: 3, month: f0.month })
  assert.equal(dashboard(agency).fees.find((f: Row) => f.id === f0.id)!.status, '수령 확인')
  act(admin, 'order', { campaign: 1, external: 'REL-2', sku: 1, qty: 2, channel: '영상' })
  const f1 = dashboard(agency).fees.find((f: Row) => f.id === f0.id)!
  assert.equal(f1.status, '추가 정산 필요')
  assert.ok(f1.extra > 0)
  assert.ok(dashboard(admin).anomalies.some((a: Row) => a.kind === '지급 후 금액 변동'))
  // 새 금액으로 다시 기록하면 수령 확인은 다시 받아야 한다
  act(admin, 'feePaid', { agency: 2, creator: 3, month: f0.month, amount: f1.fee })
  const f2 = dashboard(agency).fees.find((f: Row) => f.id === f0.id)!
  assert.equal(f2.status, '정산 완료')
  assert.equal(f2.received, null)
})

test('소속 해제: 크리에이터 신청 → 관리자 승인, 반려와 직접 해제', () => {
  assert.equal(user(3).agency, 2)
  assert.throws(() => act(brand, 'leaveRequest', {}), /권한/)
  act(harin, 'leaveRequest', { reason: '개인 활동' })
  assert.throws(() => act(harin, 'leaveRequest', {}), /이미/)
  const r = one("SELECT * FROM agency_leaves WHERE creator=3 AND status='해제 신청'")!
  assert.ok(dashboard(admin).capAlerts.some((a: Row) => a.text.includes('소속 해제 신청')))
  assert.equal(dashboard(agency).leaves.length, 1)
  assert.throws(() => act(agency, 'leaveDecide', { id: r.id }), /권한/)
  act(admin, 'leaveDecide', { id: r.id, approve: false, reply: '계약 기간 중' })
  assert.equal(user(3).agency, 2)
  act(user(3), 'leaveRequest', {})
  const r2 = one("SELECT * FROM agency_leaves WHERE creator=3 AND status='해제 신청'")!
  act(admin, 'leaveDecide', { id: r2.id, approve: true })
  assert.equal(user(3).agency, null)
  assert.equal(link(3).status, '해지')
  assert.ok(!dashboard(agency).people.some((p: Row) => p.id === 3))
  // 해제 다음 날부터의 주문에는 관리 수수료가 붙지 않는다(해지일 당일 주문은 계약 기간에 포함)
  run('UPDATE agency_links SET ended=? WHERE creator=3', addDays(today(), -1))
  act(admin, 'order', { campaign: 1, external: 'REL-3', sku: 1, qty: 1 })
  assert.equal(one("SELECT i.mgmt_rate FROM items i JOIN orders o ON o.id=i.oid WHERE o.external='REL-3'")!.mgmt_rate, null)
  // 관리자 직접 해제
  const c = account('직접해제', 'creator')
  run('UPDATE users SET agency=2 WHERE id=?', c)
  act(admin, 'agencyRelease', { creator: c })
  assert.equal(user(c).agency, null)
})

test('소속 계약이 기간 만료되면 소속도 자동 해제된다', () => {
  const c = account('만료셀러', 'creator')
  run('UPDATE users SET agency=2,visible=1 WHERE id=?', c)
  const l = connect(user(c), 30)
  run('UPDATE agency_links SET expires=? WHERE id=?', addDays(today(), -1), l.id)
  sweepLinks()
  assert.equal(link(c).status, '만료')
  assert.equal(user(c).agency, null)
})

test('고정비 청구가 걸린 방송: 결제 전이면 함께 지우고, 결제됐으면 안내 후 막는다', () => {
  const plan = (title: string) => {
    act(admin, 'live', { campaign: 2, title, at: addDays(today(), 3) + 'T20:00', status: '방송 예정', image: '', link: '', post: '', priority: 1 })
    const id = one('SELECT id FROM lives WHERE title=?', title)!.id as number
    act(admin, 'liveApprove', { id })
    return id
  }
  run("UPDATE campaigns SET pricing='고정비형',fixed_fee=100000 WHERE id=2")
  const a = plan('삭제 시험 A')
  assert.ok(one('SELECT 1 FROM charges WHERE live=?', a))
  act(admin, 'removeLive', { id: a })
  assert.equal(one('SELECT 1 FROM charges WHERE live=?', a), undefined)
  const b = plan('삭제 시험 B')
  const g = one('SELECT id FROM charges WHERE live=?', b)!
  act(admin, 'chargeConfirm', { id: g.id })
  assert.throws(() => act(admin, 'removeLive', { id: b }), /취소·환불/)
})

test('승인된 크리에이터 신청서의 틱톡 아이디가 TikTok 연동 계정으로 등록된다', () => {
  const g = account('새 크리에이터')
  run("INSERT INTO requests(kind,uid,contact,detail) VALUES('creator',?,'010-0000-0000',?)", g, JSON.stringify({ handle: '@new_creator', field: '뷰티', experience: '없음' }))
  const r = one('SELECT id FROM requests WHERE uid=?', g)!
  act(admin, 'request', { id: r.id, status: '승인' })
  assert.equal(one('SELECT handle FROM tiktok_accounts WHERE uid=?', g)!.handle, 'new_creator')
})

test('방송 변경은 결제 대기 청구만 옮기고 취소된 청구를 되살리지 않는다', () => {
  const plan = { campaign: 2, title: '편성 변경', at: addDays(today(), 1) + 'T20:00', status: '방송 예정', priority: 1, image: '' }
  run("UPDATE campaigns SET pricing='고정비형',fixed_fee=100000 WHERE id=2")
  act(admin, 'live', plan)
  const id = one('SELECT id FROM lives WHERE title=?', plan.title)!.id
  const approve = () => act(admin, 'liveApprove', { id })
  approve()
  const charge = () => one('SELECT * FROM charges WHERE live=? ORDER BY id DESC', id)
  assert.equal(charge()?.campaign, 2)
  act(admin, 'live', { ...plan, id, campaign: 1 })
  assert.equal(charge(), undefined)
  // 다른 제휴로 옮겼다 돌아오면 다시 브랜드 승인을 받아야 청구된다
  act(admin, 'live', { ...plan, id })
  assert.equal(charge(), undefined)
  approve()
  const first = charge()!
  // 당일 방송은 브랜드가 결제 전에 취소할 수 없고(취소 수수료 구간), 관리자는 취소할 수 있다.
  assert.throws(() => act(brand, 'chargeCancel', { id: first.id, reason: '브랜드 취소' }), /결제 전에 취소할 수 없습니다/)
  act(admin, 'chargeCancel', { id: first.id, reason: '브랜드 취소' })
  // 청구가 취소되면 방송은 다시 승인받기 전까지 공개·방송할 수 없다
  assert.equal(one('SELECT brand_ok FROM lives WHERE id=?', id)!.brand_ok, -1)
  act(admin, 'live', { ...plan, id, title: '제목 수정' })
  assert.equal(charge()?.status, '취소')
  assert.equal(charge()?.id, first.id)
  act(admin, 'live', { ...plan, id, campaign: 1 })
  act(admin, 'live', { ...plan, id })
  approve()
  assert.notEqual(charge()!.id, first.id, '다시 승인하면 새 청구가 생긴다')
  assert.equal(one('SELECT status FROM charges WHERE id=?', first.id)!.status, '취소', '취소된 청구는 되살리지 않는다')
  act(admin, 'chargeConfirm', { id: charge()!.id })
  assert.throws(() => act(admin, 'live', { ...plan, id, campaign: 1 }), /결제/)
  assert.throws(() => act(admin, 'live', { ...plan, id, status: '하이라이트' }), /결제/)
  assert.equal(charge()?.status, '결제 완료')
  assert.equal(one('SELECT campaign FROM lives WHERE id=?', id)!.campaign, 2)
})

test('소속을 해제한 뒤 이미 승인된 신청을 다시 처리해도 예전 소속이 복구되지 않는다', () => {
  const uid = account('재승인 확인')
  const id = run("INSERT INTO requests(kind,uid,detail) VALUES('creator',?,?)", uid, JSON.stringify({ agencyId: 2 }))
  act(admin, 'request', { id, status: '승인' })
  assert.equal(user(uid).agency, 2)
  act(admin, 'agencyRelease', { creator: uid })
  act(admin, 'request', { id, status: '승인' })
  assert.equal(user(uid).agency, null)
})

test('TAP 캠페인 제휴는 상품의 정산 방식을 이어 받는다', () => {
  act(brand, 'product', { name: 'TAP 고정비 상품', image: '', link: '', info: '정보', pricing: '고정비형', fixed_fee: '50000' })
  const p = one("SELECT id FROM products WHERE name='TAP 고정비 상품'")!.id
  act(admin, 'review', { id: p, status: '승인', visible: true })
  act(admin, 'sku', { product: p, name: '기본', stock: 10, cost: 1000, price: 10000, rate: 10 })
  act(admin, 'tapCampaign', { name: 'TAP 시험', starts: today(), ends: addDays(today(), 30), share: 50, status: '모집' })
  const t = one("SELECT id FROM tap_campaigns WHERE name='TAP 시험'")!.id
  act(brand, 'tapProduct', { campaign: t, product: p, rate: 20, samples: false })
  const tp = one('SELECT id FROM tap_products WHERE campaign=? AND product=?', t, p)!.id
  act(admin, 'tapReview', { id: tp, status: '승인' })
  act(admin, 'tapCreator', { campaign: t, creator: 5 })
  act(user(5), 'tapConsent', { campaign: t, accept: true })
  const c = one('SELECT pricing,fixed_fee FROM campaigns WHERE product=? AND creator=5', p)!
  assert.equal(c.pricing, '고정비형')
  assert.equal(c.fixed_fee, 50000)
})
