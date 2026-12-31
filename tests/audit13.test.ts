// 13차 점검 반영: 노쇼 입금 미확인, 오픈 제휴 조건 변경, 제휴 자격, CAP 정산 합산, 별도 계약 관리 수수료 이중 지급 방지
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/audit13-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, rows, run } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const { addDays, importCap, today } = await import('../server/cap.ts')
const { koreanTime } = await import('../web/src/adminStats.ts')
const { dropEndedLives } = await import('../server/billing.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const [admin, agency, harin, brand, yun] = [1, 2, 3, 4, 5].map(user)
const act = (u: Row, a: string, b: Row) =>
  transaction(() => {
    const r = change(u, a, b)
    dropEndedLives(u.id)
    return r
  })
const notices = (uid: number, kind: string, like = '') =>
  rows('SELECT * FROM notices WHERE uid=? AND kind=? AND (title LIKE ? OR body LIKE ?)', uid, kind, `%${like}%`, `%${like}%`)
const image = '/img/hero-m.webp'
let n = 0
function product(pricing = '커미션형', approve = true) {
  const name = '13차 상품 ' + ++n
  act(brand, 'product', { name, info: '설명', external: 'E-' + n, pricing, fixed_fee: pricing === '커미션형' ? '' : 100000 })
  const id = one('SELECT id FROM products WHERE name=?', name)!.id as number
  if (approve) act(admin, 'review', { id, status: '승인', visible: true })
  return { id, name }
}
function campaign(pricing = '커미션형') {
  const p = product(pricing)
  act(admin, 'sku', { product: p.id, name: '기본', stock: 50, cost: 1000, price: 10000, rate: 10, external: 'E-SKU' + n })
  act(admin, 'offer', { id: p.id, creator: 3 })
  const id = one('SELECT id FROM campaigns WHERE product=? AND creator=3', p.id)!.id as number
  act(harin, 'accept', { campaign: id })
  return { id, product: p.id, name: p.name }
}
const plan = (u: Row, c: number, extra: Row = {}) => {
  const title = extra.title || '13차 방송 ' + ++n
  act(u, 'live', { campaign: c, title, at: addDays(today(), 10) + 'T20:00', status: '방송 예정', image, priority: 1, ...extra })
  return one('SELECT * FROM lives WHERE title=?', title)!
}


const live = (id: number) => one('SELECT * FROM lives WHERE id=?', id)!
const charge = (l: number) => one('SELECT * FROM charges WHERE live=? ORDER BY id DESC', l)!

test('노쇼로 정리한 방송의 입금이 확인되지 않으면 청구가 결제 대기로 돌아가지 않고 취소된다', () => {
  const c = campaign('고정비형')
  const l = plan(admin, c.id)
  act(brand, 'liveApprove', { id: l.id, approve: true })
  act(brand, 'chargeTransfer', { id: charge(l.id).id, depositor: '로지랩' })
  // 방송 전에 미확인으로 돌리면 예전처럼 결제 대기
  act(admin, 'chargeTransferReject', { id: charge(l.id).id })
  assert.equal(charge(l.id).status, '결제 대기')
  act(brand, 'chargeTransfer', { id: charge(l.id).id, depositor: '로지랩' })
  run('UPDATE lives SET at=? WHERE id=?', addDays(today(), -1) + 'T20:00', l.id)
  act(admin, 'liveClose', { id: l.id, result: '노쇼' })
  act(admin, 'chargeTransferReject', { id: charge(l.id).id })
  assert.equal(charge(l.id).status, '취소')
  assert.ok(charge(l.id).cancelled_at)
  assert.throws(() => act(brand, 'chargeTransfer', { id: charge(l.id).id, depositor: '로지랩' }))
  // 노쇼 기록은 상태를 유지한 채 제목만 고칠 수 있다
  const x = live(l.id)
  act(admin, 'live', { ...x, at: x.at.slice(0, 16), title: '노쇼 메모', visible: false })
  assert.equal(live(l.id).status, '노쇼')
  assert.equal(live(l.id).title, '노쇼 메모')
  assert.equal(charge(l.id).status, '취소')
})

test('수정 화면에서도 승인·청구되지 않은 고정비 방송은 종료로 바꿀 수 없고, 노쇼는 새 편성에 쓸 수 없다', () => {
  const c = campaign('고정비형')
  const l = plan(admin, c.id)
  assert.throws(() => act(admin, 'live', { ...l, at: addDays(today(), -1) + 'T20:00', status: '종료' }), /승인·청구되지 않은/)
  assert.throws(() => act(admin, 'live', { ...l, status: '노쇼' }))
  act(brand, 'liveApprove', { id: l.id, approve: true })
  assert.throws(() => act(admin, 'live', { ...live(l.id), status: '종료' }), /지난 뒤/)
  run('UPDATE lives SET at=? WHERE id=?', addDays(today(), -1) + 'T20:00', l.id)
  act(admin, 'live', { ...live(l.id), status: '종료' })
  assert.equal(live(l.id).status, '종료')
  // 끝난 방송의 청구를 취소한 뒤 기록만 고쳐도 새 청구가 생기지 않는다
  act(admin, 'chargeCancel', { id: charge(l.id).id, reason: '운영 사정 취소' })
  act(admin, 'live', { ...live(l.id), title: '끝난 방송 메모' })
  assert.equal(charge(l.id).status, '취소')
})

test('같은 게시물을 두 편성에 연결할 수 없다', () => {
  const c = campaign()
  const post = '7300000000000000001'
  const l = plan(harin, c.id, { status: '하이라이트', post })
  assert.throws(() => plan(harin, c.id, { status: '하이라이트', post }), /연결된 게시물/)
  act(harin, 'live', { ...l, title: '제목만 변경' })
})

test('오픈 제휴 신청 뒤 조건이 바뀌면 승인해도 셀러가 새 조건을 수락해야 시작된다', () => {
  const open = (changed: boolean) => {
    const p = product()
    act(admin, 'sku', { product: p.id, name: '기본', stock: 50, cost: 1000, price: 10000, rate: 10, external: 'E-SKU' + n })
    const offer = { product: p.id, rate: 20, approval: '검토 후 승인', min_followers: 0, format: '영상+LIVE', sample_rule: '무료 샘플' }
    act(brand, 'openOffer', offer)
    act(yun, 'openApply', { product: p.id })
    if (changed) act(brand, 'openOffer', { ...offer, rate: 5 })
    const a = one('SELECT id FROM open_applications WHERE product=?', p.id)!
    act(brand, 'openDecide', { id: a.id, approve: true })
    return one('SELECT * FROM campaigns WHERE product=?', p.id)!
  }
  assert.equal(open(false).accepted, 1)
  const c = open(true)
  assert.deepEqual([c.accepted, c.rate], [0, 5])
  assert.ok(notices(5, 'open_result', '새 조건').length)
  act(yun, 'accept', { campaign: c.id })
  assert.equal(one('SELECT accepted FROM campaigns WHERE id=?', c.id)!.accepted, 1)
})

test('제휴 자격이 없다고 확인된 크리에이터는 지정 제휴 제안·요청·수락과 추천에서 빠진다', () => {
  const p = product()
  act(admin, 'sku', { product: p.id, name: '기본', stock: 50, cost: 1000, price: 10000, rate: 10, external: 'E-SKU' + n })
  act(admin, 'offer', { id: p.id, creator: 5 })
  const c = one('SELECT id FROM campaigns WHERE product=?', p.id)!.id
  const before = one('SELECT affiliate FROM tiktok_accounts WHERE uid=5')
  if (!before) run("INSERT INTO tiktok_accounts(uid,handle) VALUES(5,'yun_audit13')")
  run("UPDATE tiktok_accounts SET affiliate='자격 없음' WHERE uid=5")
  assert.throws(() => act(yun, 'accept', { campaign: c }), /제휴 자격/)
  const q = product()
  act(admin, 'sku', { product: q.id, name: '기본', stock: 50, cost: 1000, price: 10000, rate: 10, external: 'E-SKU' + n })
  assert.throws(() => act(admin, 'offer', { id: q.id, creator: 5 }), /제휴 자격/)
  assert.throws(() => act(yun, 'matchRequest', { product: q.id, creator: 5 }), /제휴 자격/)
  assert.ok(!act(admin, 'recommend', { product: q.id })!.list.some((x: Row) => x.id === 5))
  run("UPDATE tiktok_accounts SET affiliate='확인 전' WHERE uid=5")
  act(yun, 'accept', { campaign: c })
})

const order = (c: number, external: string, sku: number) => {
  act(admin, 'order', { external, campaign: c, sku, qty: 1, channel: '영상' })
  return one('SELECT i.* FROM items i JOIN orders o ON o.id=i.oid WHERE o.external=?', external)!
}

test('별도 계약 커미션의 관리 수수료는 정산 명세서로만 지급하고 관리 수수료 정산에서는 뺀다', () => {
  const c = campaign()
  act(admin, 'confirm', { id: c.id, confirmed: true })
  const sku = one('SELECT id FROM skus WHERE product=?', c.product)!.id
  const month = today().slice(0, 7)
  const fee = () => dashboard(admin).fees.find((f: Row) => f.month === month && f.creator === 3 && f.agency === 2)
  const start = fee()?.due ?? 0
  const [a, b] = [order(c.id, 'E-ORD-1', sku), order(c.id, 'E-ORD-2', sku)]
  for (const [i, payment] of [[a, '플랫폼'], [b, '별도 계약']] as [Row, string][]) {
    act(admin, 'shipping', { id: i.id, status: '배송 중' })
    act(admin, 'shipping', { id: i.id, status: '배송 완료' })
    act(admin, 'settle', { id: i.id, actual: 1000, payment })
  }
  const share = Math.round((1000 * a.mgmt_rate) / 100)
  assert.ok(share > 0)
  assert.equal(fee()!.statement, share)
  assert.equal(fee()!.due - start, share)
  const line = dashboard(agency).statements.find((s: Row) => s.uid === 2 && s.month === month)?.lines.find((x: Row) => x.label === '별도 계약 관리 수수료')
  assert.equal(line.amount, share)
  // 여기서 정산할 금액만 기록하면 이상 알림이 생기지 않는다
  act(admin, 'feePaid', { agency: 2, creator: 3, month, amount: fee()!.due, method: '계좌 이체' })
  assert.equal(fee()!.extra, 0)
  assert.ok(!dashboard(admin).anomalies.some((x: Row) => x.kind === '지급 후 금액 변동'))
})

test('CAP 정산 리포트는 한 주문의 여러 줄을 더하고, 등록된 주문의 달과 소속사를 따른다', () => {
  const handle = 'harin_audit13'
  run('INSERT INTO tiktok_accounts(uid,handle) VALUES(3,?) ON CONFLICT(uid) DO UPDATE SET handle=excluded.handle', handle)
  const head = ['주문번호', '크리에이터', '관리 수수료', '정산일']
  const table = [head, ['E-ORD-1', '@' + handle, '100', '2027-03-31'], ['E-ORD-1', '@' + handle, '50', '2027-03-31']]
  const saved = () => one("SELECT * FROM cap_settlements WHERE order_ext='E-ORD-1'")
  const r = importCap(admin, table, 'cap.csv', false)
  assert.deepEqual(r.results.map((x) => x.result), ['추가', '합산'])
  assert.equal(saved(), undefined)
  importCap(admin, table, 'cap.csv', true)
  assert.deepEqual([saved()!.amount, saved()!.month, saved()!.agency], [150, today().slice(0, 7), 2])
  assert.equal(importCap(admin, table, 'cap.csv', true).results[0].result, '변경 없음')
  assert.equal(saved()!.amount, 150)
})

test('계약이 끝나면 응답을 기다리던 수수료 변경 요청도 함께 끝난다', () => {
  act(agency, 'linkRequest', { creator: 3, expires: addDays(today(), 50), fee: 10 })
  const l = one("SELECT id FROM agency_links WHERE creator=3 AND status='요청'")!.id
  act(harin, 'linkRespond', { id: l, accept: true, agree: true })
  if (one('SELECT status FROM agency_links WHERE id=?', l)!.status === '승인 대기') act(admin, 'linkApprove', { id: l, approve: true })
  act(agency, 'linkChange', { id: l, kind: '수수료', fee: 15, live_fee: '' })
  assert.ok(dashboard(harin).capAlerts.some((x: Row) => x.text.includes('변경 요청')))
  run('UPDATE agency_links SET starts=?,expires=? WHERE id=?', addDays(today(), -40), addDays(today(), -1), l)
  const d = dashboard(harin)
  assert.ok(!d.capAlerts.some((x: Row) => x.text.includes('변경 요청')))
  assert.equal(d.linkChanges.find((g: Row) => g.link === l)!.status, '취소')
})

test('UTC로 저장한 시각은 한국 시간으로 보여 준다', () => {
  assert.equal(koreanTime('2026-12-30 16:05:09'), '2026-12-31 01:05')
  assert.equal(koreanTime('2026-12-31'), '2026-12-31')
  assert.equal(koreanTime(null), '')
})
