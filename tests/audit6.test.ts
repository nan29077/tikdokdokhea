// 6차 점검 반영: 끝난 제휴·탈퇴한 크리에이터의 예정 방송과 고정비 청구 정리, 제휴 기간 밖·지난 시각 편성 차단
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/audit6-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, run } = await import('../server/db.ts')
const { change } = await import('../server/commerce.ts')
const { addDays, today } = await import('../server/cap.ts')
const { dropEndedLives } = await import('../server/billing.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const admin = user(1),
  harin = user(3),
  brand = user(4),
  yunseul = user(5)
// 실제 요청과 같이 작업 뒤에 끝난 제휴의 방송을 정리합니다.
const act = (u: Row, a: string, b: Row) =>
  transaction(() => {
    const r = change(u, a, b)
    dropEndedLives(u.id)
    return r
  })
const image = '/img/hero-m.webp'
const plan = (u: Row, campaign: number, at: string, title: string) => {
  act(u, 'live', { campaign, title, at, status: '방송 예정', image, priority: 1 })
  return one('SELECT id FROM lives WHERE title=?', title)!.id as number
}
const chargeOf = (live: number) => one('SELECT * FROM charges WHERE live=? ORDER BY id DESC LIMIT 1', live)!

act(brand, 'product', { name: '6차 고정비', info: '설명', pricing: '고정비형', fixed_fee: 100000, external: 'A6-1' })
const product = one("SELECT id FROM products WHERE name='6차 고정비'")!.id
act(admin, 'review', { id: product, status: '승인', visible: true })
act(admin, 'sku', { product, name: '기본', stock: 50, cost: 1000, price: 10000, rate: 10, external: 'A6-SKU' })
for (const creator of [3, 5]) act(admin, 'offer', { id: product, creator })
const camp = (creator: number) => one('SELECT id FROM campaigns WHERE product=? AND creator=?', product, creator)!.id as number
act(harin, 'accept', { campaign: camp(3) })
act(yunseul, 'accept', { campaign: camp(5) })
const terms = (id: number, extra: Row) => act(admin, 'offerTerms', { id, rate: 10, starts: '', ends: '', format: '영상+LIVE', sample_rule: '무료 샘플', ...extra })

test('끝난 제휴나 제휴 종료일 뒤, 지난 시각으로는 편성할 수 없다', () => {
  terms(camp(3), { ends: addDays(today(), 10) })
  assert.throws(() => plan(harin, camp(3), addDays(today(), 15) + 'T20:00', '기간 밖'), /제휴 기간/)
  assert.throws(() => plan(harin, camp(3), addDays(today(), -1) + 'T20:00', '지난 시각'), /지난 시각/)
  plan(harin, camp(3), addDays(today(), 5) + 'T20:00', '기간 안')
  terms(camp(3), {})
})

test('제휴를 종료하면 예정 방송을 내리고 결제 전 청구는 취소, 계좌 이체로 결제한 청구는 환불 대기가 된다', () => {
  const unpaid = plan(harin, camp(3), addDays(today(), 7) + 'T20:00', '결제 전 방송')
  const paid = plan(harin, camp(3), addDays(today(), 8) + 'T20:00', '결제한 방송')
  const waiting = plan(harin, camp(3), addDays(today(), 9) + 'T20:00', '승인 대기 방송')
  for (const id of [unpaid, paid]) act(brand, 'liveApprove', { id })
  act(admin, 'live', { id: paid, campaign: camp(3), title: '결제한 방송', at: addDays(today(), 8) + 'T20:00', status: '방송 예정', image, priority: 1, visible: true })
  act(admin, 'chargeConfirm', { id: chargeOf(paid).id })
  assert.equal(chargeOf(paid).status, '결제 완료')
  // 종료일을 방송일 앞으로 당기면 그 뒤 방송만 정리된다
  terms(camp(3), { ends: addDays(today(), 7) })
  assert.equal(chargeOf(unpaid).status, '결제 대기')
  const p = chargeOf(paid)
  assert.equal(p.status, '환불 대기')
  assert.equal(p.refund, 110000)
  assert.ok(p.cancelled_at)
  assert.equal(one('SELECT visible FROM lives WHERE id=?', paid)!.visible, 0)
  assert.equal(one('SELECT brand_ok FROM lives WHERE id=?', waiting)!.brand_ok, -1)
  // 브랜드가 끝난 기간의 방송을 다시 승인할 수 없다
  assert.throws(() => act(brand, 'liveApprove', { id: waiting }), /제휴 기간/)
  // 제휴 종료 처리하면 남은 방송도 정리
  terms(camp(3), { closed: true })
  assert.equal(chargeOf(unpaid).status, '취소')
  assert.ok(one("SELECT 1 FROM notices WHERE uid=4 AND kind='charge_refund' AND body LIKE '%제휴 종료%'"))
})

test('탈퇴한 크리에이터의 예정 방송은 승인할 수 없고 청구가 취소된다', () => {
  const id = plan(yunseul, camp(5), addDays(today(), 6) + 'T20:00', '탈퇴 전 방송')
  const later = plan(yunseul, camp(5), addDays(today(), 7) + 'T20:00', '탈퇴 전 대기')
  act(brand, 'liveApprove', { id })
  assert.equal(chargeOf(id).status, '결제 대기')
  run("UPDATE users SET role='left' WHERE id=5")
  transaction(() => dropEndedLives(5))
  assert.equal(chargeOf(id).status, '취소')
  assert.equal(chargeOf(id).refund_reason, '크리에이터 사정 취소')
  assert.throws(() => act(brand, 'liveApprove', { id: later }), /탈퇴/)
  run("UPDATE users SET role='creator' WHERE id=5")
})
