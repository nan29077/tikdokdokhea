// 10차 점검 반영: 끝난 방송 되살리기 방지, 정산 방식 변경과 예정 방송, 끝난 TAP의 제휴 보존, 공개 정보 범위, 알림·할 일 정리
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/audit10-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, rows, run } = await import('../server/db.ts')
const { change, dashboard, publicData, publicLives } = await import('../server/commerce.ts')
const { addDays, today } = await import('../server/cap.ts')
const { dropEndedLives } = await import('../server/billing.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const [admin, harin, brand] = [1, 3, 4].map(user)
const act = (u: Row, a: string, b: Row) =>
  transaction(() => {
    const r = change(u, a, b)
    dropEndedLives(u.id)
    return r
  })
const image = '/img/hero-m.webp'
let n = 0
function campaign(pricing = '고정비형') {
  const name = '10차 상품 ' + ++n
  act(brand, 'product', { name, info: '설명', external: 'B-' + n, pricing, fixed_fee: pricing === '커미션형' ? '' : 100000 })
  const product = one('SELECT id FROM products WHERE name=?', name)!.id as number
  act(admin, 'review', { id: product, status: '승인', visible: true })
  act(admin, 'sku', { product, name: '기본', stock: 50, cost: 1000, price: 10000, rate: 10, external: 'B-SKU' + n })
  act(admin, 'offer', { id: product, creator: 3 })
  const id = one('SELECT id FROM campaigns WHERE product=? AND creator=3', product)!.id as number
  act(harin, 'accept', { campaign: id })
  return { id, product }
}
const plan = (u: Row, c: number, extra: Row = {}) => {
  const title = extra.title || '10차 방송 ' + ++n
  act(u, 'live', { campaign: c, title, at: addDays(today(), 10) + 'T20:00', status: '방송 예정', image, priority: 1, ...extra })
  return one('SELECT * FROM lives WHERE title=?', title)!
}
const live = (id: number) => one('SELECT * FROM lives WHERE id=?', id)!
const charges = (id: number) => rows('SELECT * FROM charges WHERE live=? ORDER BY id', id)
const terms = { rate: 10, starts: '', ends: '', format: '영상+LIVE', sample_rule: '무료 샘플' }

test('끝났거나 노쇼로 정리된 방송은 크리에이터가 다시 예정으로 바꿀 수 없다', () => {
  const c = campaign('커미션형')
  for (const status of ['종료', '노쇼', '방송 중']) {
    const l = plan(harin, c.id)
    run('UPDATE lives SET status=?,visible=0 WHERE id=?', status, l.id)
    assert.throws(() => plan(harin, c.id, { id: l.id, title: l.title }), /새 편성/)
    assert.throws(() => act(harin, 'removeLive', { id: l.id }), /관리자만|종료한 뒤/)
    assert.equal(live(l.id).status, status)
  }
})

test('노쇼로 정리한 고정비 방송을 관리자가 다시 편성하면 브랜드 승인부터 받는다', () => {
  const c = campaign()
  const l = plan(admin, c.id)
  act(brand, 'liveApprove', { id: l.id })
  run("UPDATE lives SET at='2026-01-05T20:00' WHERE id=?", l.id)
  act(admin, 'liveClose', { id: l.id, result: '노쇼' })
  assert.equal(charges(l.id)[0].status, '취소')
  plan(admin, c.id, { id: l.id, title: l.title })
  assert.equal(live(l.id).brand_ok, 0)
  assert.equal(charges(l.id).length, 1)
  act(brand, 'liveApprove', { id: l.id })
  assert.equal(charges(l.id).length, 2)
})

test('커미션형 제휴를 고정비로 바꾸면 예정 방송은 승인 대기로, 다시 커미션형으로 바꾸면 결제 전 청구는 취소된다', () => {
  const c = campaign('커미션형')
  const l = plan(admin, c.id, { visible: true })
  assert.equal(live(l.id).brand_ok, 1)
  act(admin, 'offerTerms', { id: c.id, ...terms, pricing: '고정비+커미션형', fixed_fee: 50000 })
  assert.deepEqual([live(l.id).brand_ok, live(l.id).visible], [0, 0])
  act(brand, 'liveApprove', { id: l.id })
  assert.equal(charges(l.id)[0].amount, 50000)
  act(admin, 'offerTerms', { id: c.id, ...terms, pricing: '커미션형' })
  assert.equal(charges(l.id)[0].status, '취소')
  assert.equal(live(l.id).brand_ok, 1)
  // 이미 결제한 청구는 관리자가 환불 여부를 정하도록 그대로 둔다
  const p = campaign()
  const paid = plan(admin, p.id)
  act(brand, 'liveApprove', { id: paid.id })
  act(admin, 'chargeConfirm', { id: charges(paid.id)[0].id })
  act(admin, 'offerTerms', { id: p.id, ...terms, pricing: '커미션형' })
  assert.equal(charges(paid.id)[0].status, '결제 완료')
})

test('종료일이 지난 TAP 캠페인은 상품을 승인할 수 없고 끝난 지정 제휴의 조건을 덮어쓰지 않는다', () => {
  const c = campaign('커미션형')
  const base = { name: '10차 TAP', starts: addDays(today(), -10), ends: addDays(today(), 10), share: 70, status: '진행' }
  act(admin, 'tapCampaign', base)
  const tap = one("SELECT id FROM tap_campaigns WHERE name='10차 TAP'")!.id
  act(admin, 'tapCreator', { campaign: tap, creator: 3 })
  act(harin, 'tapConsent', { campaign: tap, accept: true })
  act(brand, 'tapProduct', { campaign: tap, product: c.product, rate: 20 })
  const tp = one('SELECT id FROM tap_products WHERE campaign=? AND product=?', tap, c.product)!.id
  act(admin, 'offerTerms', { id: c.id, ...terms, closed: true })
  act(admin, 'tapCampaign', { ...base, id: tap, ends: addDays(today(), -1) })
  assert.throws(() => act(admin, 'tapReview', { id: tp, status: '승인' }), /종료된 캠페인/)
  act(admin, 'tapReview', { id: tp, status: '반려' })
  run("UPDATE tap_products SET status='승인' WHERE id=?", tp)
  act(admin, 'tapSync', { campaign: tap })
  const kept = one('SELECT tap,accepted,rate FROM campaigns WHERE id=?', c.id)!
  assert.deepEqual({ ...kept }, { tap: null, accepted: 1, rate: 10 })
})

test('TAP 조건이 바뀌거나 캠페인이 끝나면 수락한 크리에이터에게 알린다', () => {
  const c = campaign('커미션형')
  act(admin, 'offerTerms', { id: c.id, ...terms, closed: true })
  const base = { name: '10차 알림 TAP', starts: '', ends: '', share: 70, status: '진행' }
  act(admin, 'tapCampaign', base)
  const tap = one("SELECT id FROM tap_campaigns WHERE name='10차 알림 TAP'")!.id
  act(admin, 'tapProduct', { campaign: tap, product: c.product, rate: 20 })
  act(admin, 'tapCreator', { campaign: tap, creator: 3 })
  act(harin, 'tapConsent', { campaign: tap, accept: true })
  act(harin, 'accept', { campaign: c.id })
  const count = () => one("SELECT count(*) n FROM notices WHERE uid=3 AND kind='offer_changed'")!.n as number
  const before = count()
  act(admin, 'tapCampaign', { ...base, id: tap, memo: '메모만 변경' })
  assert.equal(count(), before)
  act(admin, 'tapCampaign', { ...base, id: tap, share: 60 })
  assert.equal(count(), before + 1)
  act(admin, 'tapCampaign', { ...base, id: tap, share: 60, status: '종료' })
  assert.equal(count(), before + 2)
})

test('공개 방송 정보에는 승인 메모 같은 내부 값이 없고, 방송 시각이 지난 예정 방송은 보이지 않는다', () => {
  const c = campaign()
  const l = plan(admin, c.id)
  act(brand, 'liveApprove', { id: l.id, note: '내부 메모' })
  plan(admin, c.id, { id: l.id, title: l.title, visible: true })
  const shown = () => publicLives().find((x) => x.id === l.id)
  assert.ok(shown())
  for (const k of ['brand_note', 'brand_ok', 'campaign', 'priority']) assert.equal(k in shown()!, false, k)
  run("UPDATE lives SET at=datetime('now','+4 hours'),test=0 WHERE id=?", l.id)
  assert.equal(shown(), undefined)
})

test('거절하거나 끝난 제휴는 새 제안 알림으로 남지 않고, 판매 커미션이 없는 주문은 이상 알림에서 빠진다', () => {
  const c = campaign()
  act(admin, 'confirm', { id: c.id, confirmed: true })
  const sku = one('SELECT id FROM skus WHERE product=?', c.product)!.id
  act(admin, 'order', { campaign: c.id, external: 'B-ORDER', sku, qty: 1 })
  const item = one("SELECT i.id FROM items i JOIN orders o ON o.id=i.oid WHERE o.external='B-ORDER'")!.id
  run("UPDATE orders SET created=datetime('now','-20 days') WHERE external='B-ORDER'")
  run("UPDATE items SET status='배송 완료' WHERE id=?", item)
  assert.equal((dashboard(admin).anomalies as Row[]).some((a) => a.key === 'nocommission:' + item), false)
  const name = one('SELECT name FROM products WHERE id=?', c.product)!.name
  assert.ok(publicData(user(3)).alerts.some((a) => a.startsWith(name + ' ·')))
  act(admin, 'offerTerms', { id: c.id, ...terms, closed: true })
  assert.equal(publicData(user(3)).alerts.some((a) => a.startsWith(name + ' ·')), false)
})

test('가입을 승인하면 같은 사람의 남은 신청은 정리되고, 탈퇴한 브랜드에는 청구할 수 없다', () => {
  const uid = run("INSERT INTO users(name,role) VALUES('중복 신청자','guest')")
  const [a, b] = [1, 2].map(() => run("INSERT INTO requests(kind,uid,contact,detail) VALUES('brand',?,'010','{}')", uid))
  act(admin, 'request', { id: b, status: '승인' })
  assert.equal(one('SELECT status FROM requests WHERE id=?', a)!.status, '보류')
  const c = campaign()
  run("UPDATE products SET brand=? WHERE id=?", uid, c.product)
  run("UPDATE users SET role='left',left_at=CURRENT_TIMESTAMP WHERE id=?", uid)
  assert.throws(() => act(admin, 'chargeCreate', { campaign: c.id, amount: 1000 }), /탈퇴한 브랜드/)
})
