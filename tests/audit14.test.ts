// 14차 점검 반영: 상품 삭제, CAP 정산 차이, 지급 정보 없는 명세서, 브리프·취소·환수·이의 알림, 탈퇴 회원 제휴 요청
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/audit14-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, rows, run } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const { dropEndedLives } = await import('../server/billing.ts')
const { addDays, importCap, today } = await import('../server/cap.ts')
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
let n = 0
function product(pricing = '커미션형', approve = true) {
  const name = '14차 상품 ' + ++n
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


const month = today().slice(0, 7)
const link = (creator = 5) => one('SELECT * FROM agency_links WHERE creator=? ORDER BY id DESC', creator)!

test('심사·승인 중인 TAP 상품은 지울 수 없고, 반려했거나 끝난 캠페인이면 지울 수 있다', () => {
  const p = product()
  act(admin, 'sku', { product: p.id, name: '기본', stock: 5, cost: 1000, price: 10000, rate: 10, external: 'E-SKU' + n })
  act(admin, 'tapCampaign', { name: '14차 캠페인', starts: '', ends: '', share: 70, status: '모집', memo: '' })
  const t = one("SELECT id FROM tap_campaigns WHERE name='14차 캠페인'")!.id
  act(brand, 'tapProduct', { campaign: t, product: p.id, rate: 20, samples: 0 })
  assert.throws(() => act(admin, 'removeProduct', { id: p.id }), /심사 결과를 반려/)
  act(admin, 'tapReview', { id: one('SELECT id FROM tap_products WHERE product=?', p.id)!.id, status: '반려' })
  act(admin, 'removeProduct', { id: p.id })
  assert.equal(one('SELECT 1 FROM products WHERE id=?', p.id), undefined)
  assert.equal(one('SELECT 1 FROM tap_products WHERE product=?', p.id), undefined)
})

test('계약이 연결되지 않은 소속 셀러의 주문도 TikTok 정산액 차이 계산에 들어간다', () => {
  const c = campaign()
  run('UPDATE campaigns SET confirmed=1 WHERE id=?', c.id)
  const sku = one('SELECT id FROM skus WHERE product=?', c.product)!.id
  act(admin, 'order', { campaign: c.id, sku, external: 'E-ORD-14', qty: 1 })
  const i = one("SELECT i.* FROM items i JOIN orders o ON o.id=i.oid WHERE o.external='E-ORD-14'")!
  assert.equal(i.mgmt_agency, 2)
  run('UPDATE items SET link=NULL WHERE id=?', i.id)
  const ours = dashboard(admin).fees.find((f: Row) => f.agency === 2 && f.creator === 3 && f.month === month)!.due
  assert.ok(ours > 0)
  run('INSERT INTO tiktok_accounts(uid,handle) VALUES(3,?) ON CONFLICT(uid) DO UPDATE SET handle=excluded.handle', 'harin_audit14')
  importCap(admin, [['주문번호', '크리에이터', '관리 수수료', '정산일'], ['E-ORD-14', '@harin_audit14', String(ours), today()]], 'cap.csv', true)
  assert.ok(!dashboard(admin).anomalies.some((x: Row) => x.kind === 'TikTok 정산액 차이'))
})

test('지급 정보 없이 확정한 명세서는 개인이면 지급 때 신고 정보를 남기고, 사업자면 다시 확정하게 한다', () => {
  const add = (m: string) =>
    run("INSERT INTO statements(month,uid,direction,gross,supply,vat,income_tax,local_tax,net,lines,profile,status) VALUES(?,5,'지급',100000,100000,0,3000,300,96700,'[]','null','확정')", m)
  const biz = add('2026-01'),
    person = add('2026-02')
  const profile = { name: '윤슬', bank: '국민', account: '123-45', holder: '윤슬' }
  act(yun, 'taxProfile', { ...profile, kind: '개인사업자', biz_no: '123-45-67890', rep: '윤슬', address: '서울', email: 'tax@example.com', vat: '일반과세' })
  act(admin, 'taxVerify', { uid: 5, verified: true })
  assert.throws(() => act(admin, 'statementPaid', { id: biz }), /다시 확정/)
  act(yun, 'taxProfile', { ...profile, kind: '개인', birth: '1990-01-01' })
  act(admin, 'taxVerify', { uid: 5, verified: true })
  act(admin, 'statementPaid', { id: person })
  const saved = JSON.parse(one('SELECT profile FROM statements WHERE id=?', person)!.profile)
  assert.deepEqual([saved.kind, saved.name, saved.birth, saved.account], ['개인', '윤슬', '1990-01-01', '123-45'])
})

test('브리프를 쓰거나 바꾸면 크리에이터에게 알리고, 끝난 제휴에는 수정 요청을 할 수 없다', () => {
  const c = campaign()
  const brief = { campaign: c.id, points: '제형 보여 주기', must: '', banned: '', hashtags: '', due: '' }
  act(brand, 'brief', brief)
  assert.equal(notices(3, 'brief', c.name).length, 1)
  act(brand, 'brief', brief)
  assert.equal(notices(3, 'brief', c.name).length, 1)
  act(brand, 'brief', { ...brief, points: '사용 전후' })
  assert.equal(notices(3, 'brief', c.name).length, 2)
  assert.equal(notices(4, 'brief').length, 0)
  run("UPDATE campaigns SET content='https://www.tiktok.com/@h/video/1',sample='콘텐츠 제출',closed=1 WHERE id=?", c.id)
  assert.throws(() => act(brand, 'contentReview', { campaign: c.id, status: '수정 요청', note: '다시' }), /끝난 제휴/)
  act(brand, 'contentReview', { campaign: c.id, status: '승인' })
})

test('연결 전 계약 요청 취소, 환수 입금 확인, 이의 처리도 상대에게 알린다', () => {
  act(admin, 'linkRequest', { agency: 1, creator: 5, expires: addDays(today(), 30), fee: 10 })
  act(admin, 'linkCancel', { id: link().id })
  assert.equal(notices(5, 'link_result', '요청 취소').length, 1)
  const s = run("INSERT INTO statements(month,uid,direction,gross,supply,vat,income_tax,local_tax,net,lines,status) VALUES('2026-03',5,'입금',-1000,-1000,0,0,0,1000,'[]','입금 요청')")
  act(admin, 'statementReceived', { id: s })
  assert.equal(notices(5, 'repay_done', '1,000원').length, 1)
  const key = { agency: 2, creator: 3, month }
  act(admin, 'feePaid', { ...key, amount: 100, method: '' })
  act(agency, 'feeDispute', { ...key, dispute: '금액이 달라요' })
  act(admin, 'feeResolve', key)
  act(admin, 'feeResolve', key)
  assert.equal(notices(2, 'fee_resolved').length, 1)
})

test('제휴 요청: 승인할 수 없으면 이유를 알려 주고, 탈퇴 회원이 낀 요청은 검토를 끝낸다', () => {
  const p = product()
  act(admin, 'sku', { product: p.id, name: '기본', stock: 5, cost: 1000, price: 10000, rate: 10, external: 'E-SKU' + n })
  act(yun, 'matchRequest', { product: p.id, creator: 5 })
  const id = one('SELECT id FROM match_requests WHERE product=?', p.id)!.id
  run('UPDATE products SET visible=0 WHERE id=?', p.id)
  assert.throws(() => act(admin, 'matchReview', { id, status: '제안 완료' }), /상품을 확인하거나 반려/)
  run("UPDATE users SET role='left' WHERE id=5")
  dropEndedLives()
  assert.equal(one('SELECT status FROM match_requests WHERE id=?', id)!.status, '검토 종료')
})
