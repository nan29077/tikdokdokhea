// 성장 기능과 정산 방식·고정비 결제: 성과 보드, 추천, 샘플 자동 승인, 이상 알림, 순위·챌린지, 템플릿, 브리프, 일괄 처리, 청구·환불
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/growth-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, run, rows } = await import('../server/db.ts')
const { change, dashboard, publicData } = await import('../server/commerce.ts')
const { addDays, today } = await import('../server/cap.ts')
const { refundRate } = await import('../server/billing.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const admin = user(1),
  agency = user(2),
  harin = user(3),
  brand = user(4),
  yunseul = user(5)
const act = (u: Row, a: string, b: Row) => transaction(() => change(u, a, b))
run("INSERT OR IGNORE INTO tiktok_accounts(uid,handle,followers) VALUES(3,'harin',5000),(5,'yunseul',300)")
run(`INSERT INTO requests(kind,uid,claim,contact,detail,status) VALUES('creator',3,'하린','x','{"field":["뷰티","패션"]}','승인'),('creator',5,'윤슬','x','{"field":["푸드"]}','승인')`)

test('브랜드는 상품을 제공할 때 정산 방식 3가지 중 하나를 고르고, 제휴는 그 방식을 이어받는다', () => {
  assert.throws(() => act(brand, 'product', { name: '고정비 상품', info: '설명', pricing: '고정비형' }), /고정비/)
  for (const fixed_fee of [-500, '1.5', '1e3', '잘못된 금액 100원'])
    assert.throws(() => act(brand, 'product', { name: '고정비 상품', info: '설명', pricing: '고정비형', fixed_fee }), /고정비/)
  act(brand, 'product', { name: '고정비 상품', info: '설명', pricing: '고정비+커미션형', fixed_fee: 300000, category: '뷰티', external: 'FX-1' })
  const p = one("SELECT * FROM products WHERE name='고정비 상품'")!
  assert.equal(p.pricing, '고정비+커미션형')
  assert.equal(p.fixed_fee, 300000)
  act(brand, 'productPricing', { id: p.id, pricing: '고정비형', fixed_fee: 200000 })
  assert.equal(one('SELECT pricing FROM products WHERE id=?', p.id)!.pricing, '고정비형')
  assert.throws(() => act(user(5), 'productPricing', { id: p.id, pricing: '커미션형' }), /권한/)
  act(admin, 'review', { id: p.id, status: '승인', visible: true })
  act(admin, 'sku', { product: p.id, name: '기본', stock: 50, cost: 1000, price: 20000, rate: 10, external: 'FX-SKU' })
  act(admin, 'offer', { id: p.id, creator: 3 })
  const c = one('SELECT * FROM campaigns WHERE product=? AND creator=3', p.id)!
  assert.equal(c.pricing, '고정비형')
  assert.equal(c.fixed_fee, 200000)
})

test('고정비 제휴는 방송 편성 시 청구서가 생기고, 계좌 이체·입금 확인·환불 규칙이 적용된다', () => {
  const c = one("SELECT c.* FROM campaigns c JOIN products p ON p.id=c.product WHERE p.name='고정비 상품'")!
  act(harin, 'accept', { campaign: c.id })
  const at = addDays(today(), 10) + 'T20:00'
  act(admin, 'live', { campaign: c.id, title: '고정비 방송', at, status: '방송 예정', image: '/img/hero-m.webp', priority: 1 })
  act(admin, 'liveApprove', { id: one("SELECT id FROM lives WHERE title='고정비 방송'")!.id })
  const g = one('SELECT * FROM charges WHERE campaign=?', c.id)!
  assert.equal(g.amount, 200000)
  assert.equal(g.vat, 20000, '고정비는 부가세 별도')
  assert.equal(g.status, '결제 대기')
  assert.equal((dashboard(brand).charges as Row[]).length, 1)
  assert.equal((dashboard(user(5)).charges as Row[]).length, 0)
  assert.throws(() => act(brand, 'chargeConfirm', { id: g.id }), /권한/)
  act(brand, 'chargeTransfer', { id: g.id, depositor: '로지랩' })
  act(admin, 'chargeConfirm', { id: g.id })
  const paid = (dashboard(harin).charges as Row[])[0]
  assert.equal(paid.status, '결제 완료')
  assert.equal(paid.agencyShare, 32000, '소속 에이전시 LIVE 관리 수수료 20%')
  assert.equal(paid.creatorShare, 128000, '중개 수수료 20%와 관리 수수료를 뺀 금액')
  assert.equal(paid.depositor, undefined, '크리에이터는 입금자 정보를 보지 않습니다')
  assert.throws(() => act(brand, 'chargeCancel', { id: g.id, reason: '크리에이터 노쇼' }), /직접 취소/)
  act(brand, 'chargeCancel', { id: g.id, reason: '브랜드 취소' })
  assert.equal(one('SELECT refund FROM charges WHERE id=?', g.id)!.refund, 220000, '3일 전 취소는 결제 금액(부가세 포함) 전액 환불')
  act(admin, 'chargeRefunded', { id: g.id })
  assert.equal(one('SELECT status FROM charges WHERE id=?', g.id)!.status, '환불 완료')
  assert.equal(refundRate('브랜드 취소', addDays(today(), 1) + 'T10:00'), 50)
  assert.equal(refundRate('브랜드 취소', today() + 'T23:00'), 0)
  assert.equal(refundRate('크리에이터 노쇼', today() + 'T23:00'), 100)
  // 고정비형은 판매 커미션이 0
  act(admin, 'confirm', { id: c.id, confirmed: true })
  act(admin, 'order', { external: 'FX-ORDER', campaign: c.id, sku: one("SELECT id FROM skus WHERE external='FX-SKU'")!.id, qty: 1 })
  assert.equal(one("SELECT i.rate FROM items i JOIN orders o ON o.id=i.oid WHERE o.external='FX-ORDER'")!.rate, 0)
})

test('샘플 자동 승인: 기본 규칙(팔로워 1천 명 이상, 최근 90일 위반 없음)을 통과하면 바로 승인된다', () => {
  act(admin, 'sample', { campaign: 1, status: '준비' })
  act(harin, 'sample', { campaign: 1, status: '신청' })
  assert.equal(one('SELECT sample FROM campaigns WHERE id=1')!.sample, '승인')
  assert.equal(one('SELECT sample_note FROM campaigns WHERE id=1')!.sample_note, '자동 승인')
  act(admin, 'sample', { campaign: 2, status: '준비' })
  act(yunseul, 'sample', { campaign: 2, status: '신청' })
  const c2 = one('SELECT * FROM campaigns WHERE id=2')!
  assert.equal(c2.sample, '신청')
  assert.match(c2.sample_note, /팔로워 300명/)
  act(admin, 'sampleRule', { product: 1, enabled: false, min_followers: 0, no_violation_days: 0 })
  act(admin, 'sample', { campaign: 1, status: '준비' })
  act(harin, 'sample', { campaign: 1, status: '신청' })
  assert.equal(one('SELECT sample FROM campaigns WHERE id=1')!.sample, '신청', '상품별로 끌 수 있습니다')
  assert.throws(() => act(agency, 'sampleRule', { product: 0, enabled: true }), /권한/)
})

test('상품별 추천 크리에이터는 분야·실적·위반을 근거와 함께 보여 준다', () => {
  act(brand, 'product', { name: '추천 상품', info: '설명', category: '뷰티', external: 'RC-1' })
  const p = one("SELECT * FROM products WHERE name='추천 상품'")!
  const list = (act(admin, 'recommend', { product: p.id }) as Row).list as Row[]
  assert.equal(list[0].id, 3, '뷰티 분야 + 판매 실적이 있는 하린이 먼저')
  assert.ok(list[0].reasons.includes('뷰티 분야'))
  assert.throws(() => act(agency, 'recommend', { product: p.id }), /권한/)
})

test('순위는 메인에 금액 없이 공개되고, 대시보드에서는 역할별로 보인다', () => {
  const pub = publicData().ranking as Row
  assert.ok(pub.sales.length >= 1)
  assert.equal(pub.sales[0].sales, undefined, '공개 순위에는 금액이 없습니다')
  run('UPDATE users SET visible=0 WHERE id=5')
  assert.ok(!publicData().ranking!.sales.some((r: Row) => r.id === 5), '쇼룸 비공개는 제외')
  run('UPDATE users SET visible=1 WHERE id=5')
  assert.ok((dashboard(admin).ranking as Row).sales[0].sales > 0)
  assert.equal((dashboard(harin).ranking as Row).sales.find((r: Row) => r.id === 5)?.sales, undefined)
  assert.equal(dashboard(brand).ranking, null)
  act(admin, 'challenge', { title: '12월 판매 챌린지', starts: addDays(today(), -30), ends: addDays(today(), 30), metric: '판매 건수', target: 10, reward: '추가 샘플' })
  act(agency, 'challenge', { title: '브릭스 팀 챌린지', starts: addDays(today(), -1), ends: addDays(today(), 10), metric: '라이브 횟수', target: 3 })
  const mine = dashboard(harin).challenges as Row[]
  assert.equal(mine.length, 2)
  assert.ok(mine.find((h) => h.title === '12월 판매 챌린지')!.progress[0].value > 0)
  assert.equal((dashboard(yunseul).challenges as Row[]).length, 1, '다른 팀 챌린지는 보이지 않습니다')
})

test('성과 보드·정산 수령 확인·이의 제기·이상 알림·일괄 처리', () => {
  // 소속 계약 연결 후 주문
  act(agency, 'linkBulkRequest', { ids: [3], expires: addDays(today(), 25), fee: 20 })
  const l = one('SELECT * FROM agency_links WHERE creator=3')!
  act(harin, 'linkRespond', { id: l.id, accept: true, agree: true })
  act(admin, 'linkApprove', { id: l.id })
  act(admin, 'order', { external: 'G-1', campaign: 1, sku: 1, qty: 1, channel: 'LIVE' })
  const board = dashboard(agency).board as Row
  assert.ok(board.creators.some((c: Row) => c.id === 3))
  assert.ok(!board.creators.some((c: Row) => c.id === 5), '다른 소속은 보드에 없습니다')
  assert.ok(board.months.some((m: Row) => m.creator === 3 && m.fee > 0))
  const fee = (dashboard(agency).fees as Row[]).find((f) => f.creator === 3)!
  assert.throws(() => act(agency, 'feeReceived', { agency: 2, creator: 3, month: fee.month }), /정산 완료 기록/)
  act(admin, 'feePaid', { agency: 2, creator: 3, month: fee.month, amount: fee.fee })
  act(agency, 'feeDispute', { agency: 2, creator: 3, month: fee.month, dispute: '금액이 TikTok 리포트와 다릅니다' })
  assert.equal((dashboard(agency).fees as Row[]).find((f) => f.creator === 3)!.status, '이의 제기')
  const alert = (dashboard(admin).anomalies as Row[]).find((a) => a.kind === '정산 이의 제기')!
  assert.ok(alert)
  act(agency, 'feeReceived', { agency: 2, creator: 3, month: fee.month })
  assert.equal((dashboard(agency).fees as Row[]).find((f) => f.creator === 3)!.status, '수령 확인')
  // 오래된 배송 완료 주문에 확정 커미션이 없으면 알림
  run("UPDATE orders SET created=datetime('now','-20 days') WHERE external='DEMO-1004'")
  run("UPDATE items SET status='배송 완료',actual=NULL WHERE oid=(SELECT id FROM orders WHERE external='DEMO-1004')")
  const a = (dashboard(admin).anomalies as Row[]).find((x) => x.kind === '확정 커미션 없음')!
  assert.ok(a)
  assert.equal((dashboard(agency).anomalies as Row[]).filter((x) => x.kind === '확정 커미션 없음').length, 0, '윤슬은 브릭스 소속이 아닙니다')
  act(admin, 'anomalyDone', { key: a.key })
  assert.ok(!(dashboard(admin).anomalies as Row[]).some((x) => x.key === a.key))
  // 일괄 연장: 만료 30일 이내 계약
  const r = act(agency, 'linkBulkExtend', { ids: [l.id], expires: addDays(today(), 200) }) as Row
  assert.equal(r.results[0].ok, true)
})

test('메시지 템플릿과 콘텐츠 브리프·검토', () => {
  assert.ok((dashboard(agency).templates as Row[]).length >= 3, '기본 템플릿')
  act(agency, 'template', { kind: '영입', title: '우리 팀 영입', body: '{이름}님 안녕하세요 {링크}' })
  const teamTemplate = (dashboard(admin).templates as Row[]).find((t) => t.title === '우리 팀 영입')!
  assert.equal(teamTemplate.owner, agency.id)
  assert.equal(teamTemplate.ownerName, agency.name)
  assert.ok(!(dashboard(harin).templates as Row[]).some(t => t.id === teamTemplate.id))
  act(admin, 'template', { id: teamTemplate.id, kind: '영입', title: '팀 영입 수정', body: '변경된 문구' })
  assert.ok((dashboard(agency).templates as Row[]).some(t => t.title === '팀 영입 수정'))
  assert.throws(() => act(agency, 'removeTemplate', { id: rows('SELECT id FROM msg_templates WHERE owner IS NULL')[0].id }), /권한/)
  assert.throws(() => act(harin, 'brief', { campaign: 1, points: 'x' }), /권한/)
  act(brand, 'brief', { campaign: 1, points: '발색 클로즈업', must: '촉촉한 광택', banned: '효능 과장', hashtags: '#로지', copy: true })
  assert.equal(rows('SELECT * FROM briefs').length, 2, '같은 상품 제휴에 복사')
  assert.equal((dashboard(harin).briefs as Row[]).length, 1)
  run("UPDATE campaigns SET sample='수령' WHERE id=1")
  act(harin, 'sample', { campaign: 1, status: '콘텐츠 제출', content: 'https://www.tiktok.com/@harin/video/1234567890123' })
  assert.equal(one('SELECT content_review FROM campaigns WHERE id=1')!.content_review, '검토 대기')
  assert.throws(() => act(brand, 'contentReview', { campaign: 1, status: '수정 요청' }), /수정 요청 내용/)
  act(brand, 'contentReview', { campaign: 1, status: '수정 요청', note: '필수 문구 누락', checks: ['발색 클로즈업'] })
  const c = one('SELECT * FROM campaigns WHERE id=1')!
  assert.equal(c.content_review, '수정 요청')
  assert.equal(c.sample, '수령', '다시 제출할 수 있습니다')
})
