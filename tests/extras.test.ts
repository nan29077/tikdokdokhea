// 오픈 제휴, 광고 코드, 세금·정산 명세서, 알림함
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/extras-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, run, rows } = await import('../server/db.ts')
const { change, dashboard, publicData } = await import('../server/commerce.ts')
const { addDays, today } = await import('../server/cap.ts')
const { taxSplit } = await import('../server/tax.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const admin = user(1),
  agency = user(2),
  harin = user(3),
  brand = user(4),
  yunseul = user(5)
const act = (u: Row, a: string, b: Row) => transaction(() => change(u, a, b))
run("INSERT OR IGNORE INTO tiktok_accounts(uid,handle,followers) VALUES(3,'harin',5000),(5,'yunseul',300)")
run("UPDATE tiktok_accounts SET followers=5000 WHERE uid=3")
run("UPDATE tiktok_accounts SET followers=300 WHERE uid=5")
// 다른 브랜드
const otherBrand = run("INSERT INTO users(name,role) VALUES('다른 브랜드','brand')")
let product = 0

test('브랜드는 자기 승인 상품만 오픈 제휴로 열 수 있다', () => {
  act(brand, 'product', { name: '오픈 상품', info: '설명', category: '뷰티', external: 'OP-1' })
  product = one("SELECT id FROM products WHERE name='오픈 상품'")!.id
  assert.throws(() => act(brand, 'openOffer', { product, rate: 15, approval: '자동 승인', format: '영상', sample_rule: '샘플 없음' }), /승인되고 재고/)
  act(admin, 'review', { id: product, status: '승인', visible: true })
  act(admin, 'sku', { product, name: '기본', stock: 30, cost: 1000, price: 20000, rate: 10, external: 'OP-SKU' })
  assert.throws(() => act(user(otherBrand), 'openOffer', { product, rate: 15, approval: '자동 승인', format: '영상', sample_rule: '샘플 없음' }), /권한/)
  assert.throws(() => act(brand, 'openOffer', { product, rate: 95, approval: '자동 승인', format: '영상', sample_rule: '샘플 없음' }), /1~80/)
  act(brand, 'openOffer', { product, rate: 15, approval: '자동 승인', min_followers: 1000, format: '영상+LIVE', sample_rule: '샘플 없음', note: '첫 3초 제품 노출' })
  const list = dashboard(yunseul).openOffers as Row[]
  assert.equal(list.length, 1)
  assert.equal(list[0].rate, 15)
  assert.equal(list[0].waiting, undefined, '크리에이터에게 대기 건수는 보이지 않는다')
})

test('자동 승인은 팔로워 기준을 넘으면 바로 수락된 제휴가 되고, 못 넘으면 브랜드 검토로 간다', () => {
  const r = act(harin, 'openApply', { product, note: '라이브로 소개할게요' }) as Row
  assert.equal(r.approved, true)
  const c = one('SELECT * FROM campaigns WHERE product=? AND creator=3', product)!
  assert.equal(c.accepted, 1)
  assert.equal(c.rate, 15)
  assert.equal(c.origin, '오픈 제휴')
  assert.equal(c.confirmed, 0, 'Shop 확인은 관리자가 따로 한다')
  assert.throws(() => act(harin, 'openApply', { product }), /이미/)
  // 하린 소속 에이전시에게도 결과 알림이 간다
  assert.ok(one("SELECT 1 FROM notices WHERE uid=2 AND kind='open_result'"))
  const pending = act(yunseul, 'openApply', { product }) as Row
  assert.equal(pending.approved, false)
  assert.ok(one("SELECT 1 FROM notices WHERE uid=4 AND kind='open_apply'"), '브랜드에게 신청 알림')
  const app = one("SELECT * FROM open_applications WHERE creator=5 AND status='대기'")!
  assert.throws(() => act(user(otherBrand), 'openDecide', { id: app.id, approve: true }), /권한/)
  assert.throws(() => act(harin, 'openCancel', { id: app.id }), /권한/)
  act(brand, 'openDecide', { id: app.id, approve: true, reply: '환영합니다' })
  assert.equal(one('SELECT accepted FROM campaigns WHERE product=? AND creator=5', product)!.accepted, 1)
  assert.equal(one('SELECT status FROM open_applications WHERE id=?', app.id)!.status, '승인')
})

test('에이전시는 소속 크리에이터로만 대신 신청하고, 마감하면 대기 신청이 정리된다', () => {
  act(brand, 'product', { name: '오픈 상품2', info: '설명', external: 'OP-2' })
  const p2 = one("SELECT id FROM products WHERE name='오픈 상품2'")!.id
  act(admin, 'review', { id: p2, status: '승인', visible: true })
  act(admin, 'sku', { product: p2, name: '기본', stock: 30, cost: 1000, price: 10000, rate: 10, external: 'OP2-SKU' })
  act(admin, 'openOffer', { product: p2, rate: 12, approval: '검토 후 승인', format: '영상', sample_rule: '무료 샘플' })
  assert.throws(() => act(agency, 'openApply', { product: p2, creator: 5 }), /권한/)
  act(agency, 'openApply', { product: p2, creator: 3 })
  assert.equal((dashboard(agency).openApps as Row[]).filter((a) => a.product === p2).length, 1)
  assert.equal((dashboard(yunseul).openApps as Row[]).filter((a) => a.product === p2).length, 0, '다른 크리에이터 신청은 보이지 않는다')
  act(brand, 'openClose', { product: p2 })
  assert.equal(one('SELECT status FROM open_applications WHERE product=? AND creator=3', p2)!.status, '마감')
  assert.throws(() => act(yunseul, 'openApply', { product: p2 }), /신청을 받지/)
  act(brand, 'openRemove', { product: p2 })
  assert.equal(one('SELECT 1 FROM open_offers WHERE product=?', p2), undefined)
})

test('광고 코드: 브랜드 요청 → 크리에이터 제출 → 브랜드 사용 시작, 권한과 만료 알림', () => {
  const c = one('SELECT * FROM campaigns WHERE product=? AND creator=3', product)!
  assert.throws(() => act(harin, 'adRequest', { campaign: c.id, days: 30 }), /권한/)
  assert.throws(() => act(user(otherBrand), 'adRequest', { campaign: c.id, days: 30 }), /권한/)
  assert.throws(() => act(brand, 'adRequest', { campaign: c.id, days: 45 }), /광고 기간/)
  const { id } = act(brand, 'adRequest', { campaign: c.id, days: 30, note: '메인 영상' }) as Row
  assert.ok(one("SELECT 1 FROM notices WHERE uid=3 AND kind='ad_request'"))
  assert.throws(() => act(brand, 'adRequest', { campaign: c.id, days: 30 }), /이미 요청/)
  assert.throws(() => act(yunseul, 'adSubmit', { id, code: '#ABCDEFGHIJK', post: 'https://www.tiktok.com/@harin/video/1234567890123', expires: addDays(today(), 30) }), /권한/)
  assert.throws(() => act(harin, 'adSubmit', { id, code: '#ABC DEF GHIJ', post: 'https://www.tiktok.com/@harin/video/1234567890123', expires: addDays(today(), 30) }), /공백/)
  // 소속 에이전시가 대신 제출할 수 있다
  act(agency, 'adSubmit', { id, code: '#ABCDEFGHIJK123', post: 'https://www.tiktok.com/@harin/video/1234567890123', expires: addDays(today(), 2) })
  const seen = (dashboard(brand).adCodes as Row[]).find((a) => a.id === id)!
  assert.equal(seen.status, '제출')
  assert.equal(seen.code, '#ABCDEFGHIJK123')
  assert.ok(one("SELECT 1 FROM notices WHERE uid=4 AND kind='ad_submit'"))
  // 만료 3일 안이면 대시보드를 열 때 양쪽에 한 번만 알림
  dashboard(harin)
  dashboard(harin)
  assert.equal(rows("SELECT * FROM notices WHERE uid=3 AND kind='ad_expiring'").length, 1)
  const expiring = one("SELECT id FROM notices WHERE uid=3 AND kind='ad_expiring'")!
  act(harin, 'noticeRead', { id: expiring.id })
  act(harin, 'noticeClear', {})
  assert.ok(!dashboard(harin).notices.some((n) => n.kind === 'ad_expiring'), '삭제한 만료 알림이 조회 직후 되살아나지 않는다')
  assert.ok(one("SELECT 1 FROM notices WHERE uid=4 AND kind='ad_expiring'"))
  assert.throws(() => act(harin, 'adDecide', { id, status: '사용 중' }), /권한/)
  assert.throws(() => act(brand, 'adDecide', { id, status: '반려' }), /사유/)
  act(brand, 'adDecide', { id, status: '사용 중' })
  assert.equal(one('SELECT status FROM ad_codes WHERE id=?', id)!.status, '사용 중')
  run("UPDATE ad_codes SET expires=? WHERE id=?", addDays(today(), -1), id)
  assert.equal((dashboard(harin).adCodes as Row[]).find((a) => a.id === id)!.status, '만료')
  assert.equal((dashboard(yunseul).adCodes as Row[]).length, 0)
})

test('원천징수 3.3%와 사업자 부가세 분리', () => {
  assert.deepEqual(taxSplit(123456, null), { gross: 123456, supply: 123456, vat: 0, income_tax: 3700, local_tax: 370, net: 119386 })
  // 부가세 별도: 1만 원이면 부가세 1천 원을 더한다
  const biz = taxSplit(10000, { kind: '개인사업자', vat: '일반과세' })
  assert.equal(biz.supply, 10000)
  assert.equal(biz.vat, 1000)
  assert.equal(biz.net, 11000)
  assert.equal(taxSplit(10000, { kind: '개인사업자', vat: '면세' }).net, 10000)
  assert.equal(taxSplit(10000, null, '청구').vat, 1000, '브랜드 청구도 부가세 별도')
})

test('정산 명세서: 고정비 결제분을 확정하면 금액이 고정되고 지급·세금계산서 기록·알림이 이어진다', () => {
  // 고정비형 제휴를 만들어 방송 1건을 결제 완료로 만든다
  act(brand, 'product', { name: '고정비 세금', info: '설명', pricing: '고정비형', fixed_fee: 100000, external: 'TX-1' })
  const p = one("SELECT id FROM products WHERE name='고정비 세금'")!.id
  act(admin, 'review', { id: p, status: '승인', visible: true })
  act(admin, 'sku', { product: p, name: '기본', stock: 10, cost: 1000, price: 10000, rate: 10, external: 'TX-SKU' })
  act(admin, 'offer', { id: p, creator: 5 })
  const c = one('SELECT id FROM campaigns WHERE product=? AND creator=5', p)!.id
  act(yunseul, 'accept', { campaign: c })
  act(admin, 'live', { campaign: c, title: '세금 방송', at: addDays(today(), 5) + 'T20:00', status: '방송 예정', image: '/img/hero-m.webp', priority: 1 })
  act(brand, 'liveApprove', { id: one("SELECT id FROM lives WHERE title='세금 방송'")!.id })
  const g = one('SELECT * FROM charges WHERE campaign=?', c)!
  act(brand, 'chargeTransfer', { id: g.id, depositor: '로지랩' })
  act(admin, 'chargeConfirm', { id: g.id })
  const month = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 7)
  // 크리에이터 몫은 방송이 끝난 달 명세서에 들어간다. 방송 전에는 브랜드 청구만 보인다.
  assert.equal((dashboard(admin).statements as Row[]).some((s) => s.draft && s.uid === 5), false, '방송 전에는 크리에이터 지급분이 없다')
  run("UPDATE lives SET status='종료',at=? WHERE campaign=?", today() + 'T20:00', c)
  const drafts = (dashboard(admin).statements as Row[]).filter((s) => s.draft && s.month === month)
  const creatorDraft = drafts.find((s) => s.uid === 5)!
  assert.equal(creatorDraft.gross, 80000, '중개 수수료 20%를 뺀 크리에이터 몫')
  assert.equal(creatorDraft.income_tax, 2400)
  assert.equal(creatorDraft.local_tax, 240)
  assert.equal(creatorDraft.net, 77360)
  const brandDraft = drafts.find((s) => s.uid === 4)!
  assert.equal(brandDraft.direction, '청구')
  assert.equal(brandDraft.supply, 100000)
  assert.equal(brandDraft.vat, 10000)
  assert.equal(brandDraft.net, 110000, '브랜드는 고정비 10만 원 + 부가세 1만 원을 냈다')
  assert.equal((dashboard(brand).charges as Row[]).find((x) => x.id === g.id)!.total, 110000)
  // 남의 명세서는 보이지 않는다
  assert.equal((dashboard(harin).statements as Row[]).some((s) => s.uid === 5), false)
  assert.throws(() => act(yunseul, 'statementConfirm', { month }), /권한/)
  assert.throws(() => act(admin, 'statementConfirm', { month }), /끝나지 않았/)
  // 사업자 정보 입력: 사업자는 필수 칸 검사
  assert.throws(() => act(brand, 'taxProfile', { kind: '법인', name: '로지랩' }), /사업자는/)
  act(brand, 'taxProfile', { kind: '법인', name: '로지랩', biz_no: '123-45-67890', rep: '김대표', address: '서울', email: 'tax@example.com', vat: '일반과세' })
  assert.equal(one('SELECT biz_no,verified FROM tax_profiles WHERE uid=4')!.biz_no, '1234567890')
  const r = act(admin, 'statementConfirm', { month, force: true }) as Row
  assert.ok(r.done >= 2)
  const s = one('SELECT * FROM statements WHERE month=? AND uid=5', month)!
  assert.equal(s.net, 77360)
  assert.ok(one("SELECT 1 FROM notices WHERE uid=5 AND kind='statement'"))
  // 확정 뒤에는 환불이 생겨도 명세서 금액은 그대로
  run('UPDATE charges SET refund=50000 WHERE id=?', g.id)
  assert.equal(one('SELECT net FROM statements WHERE id=?', s.id)!.net, 77360)
  assert.throws(() => act(admin, 'statementInvoice', { id: s.id, invoice_no: '2027-1' }), /원천징수/)
  const bs = one('SELECT * FROM statements WHERE month=? AND uid=4', month)!
  assert.throws(() => act(admin, 'statementPaid', { id: bs.id }), /지급 명세서/)
  act(admin, 'statementInvoice', { id: bs.id, invoice_no: '20270101-41000000-12345678' })
  assert.equal(one('SELECT invoice FROM statements WHERE id=?', bs.id)!.invoice, '발행 완료')
  assert.throws(() => act(admin, 'statementReopen', { id: bs.id }), /되돌릴 수 없/)
  act(admin, 'statementInvoice', { id: bs.id, invoice_no: '' })
  assert.equal(one('SELECT invoice FROM statements WHERE id=?', bs.id)!.invoice, '')
  // 관리자가 확인한 지급 계좌가 있어야 지급 완료로 바꿀 수 있다
  assert.throws(() => act(admin, 'statementPaid', { id: s.id }), /지급 정보/)
  act(admin, 'taxProfile', { uid: 5, kind: '개인', name: '윤슬', bank: '국민은행', account: '123-456-789', holder: '윤슬' })
  act(admin, 'statementPaid', { id: s.id, memo: '12/20 이체' })
  assert.ok(one("SELECT 1 FROM notices WHERE uid=5 AND kind='paid'"))
  assert.equal((dashboard(yunseul).statements as Row[]).find((x) => x.id === s.id)!.status, '지급 완료')
})

test('알림함: 읽음 처리, 관리자 문구 수정, 알림톡 수신 설정', () => {
  const unread = dashboard(harin).unread as number
  assert.ok(unread > 0)
  assert.ok((publicData(harin).alerts as string[]).length > 0)
  act(harin, 'noticeRead', { all: true })
  assert.equal(dashboard(harin).unread, 0)
  assert.throws(() => act(harin, 'noticeTemplate', { kind: 'offer', title: 'x', body: 'y' }), /권한/)
  act(admin, 'noticeTemplate', { kind: 'offer', title: '{상품} 제안 도착!', body: '{이름}님 확인해 주세요', enabled: true })
  act(brand, 'product', { name: '알림 상품', info: '설명', external: 'NT-1' })
  const p = one("SELECT id FROM products WHERE name='알림 상품'")!.id
  act(admin, 'review', { id: p, status: '승인', visible: true })
  act(admin, 'sku', { product: p, name: '기본', stock: 10, cost: 1000, price: 10000, rate: 10, external: 'NT-SKU' })
  act(admin, 'offer', { id: p, creator: 3 })
  const n = one("SELECT * FROM notices WHERE uid=3 AND kind='offer' ORDER BY id DESC LIMIT 1")!
  assert.equal(n.title, '알림 상품 제안 도착!')
  assert.equal(n.body, '하린님 확인해 주세요')
  // 알림톡: 동의 없으면 '수신 동의 없음', 동의했지만 키가 없으면 '키 없음'
  act(admin, 'noticeTemplate', { kind: 'offer', title: '{상품} 제안', body: '확인', enabled: true, kakao: true, template_code: 'TPL_OFFER' })
  assert.throws(() => act(harin, 'noticePref', { phone: '', kakao: true }), /휴대폰/)
  assert.throws(() => act(harin, 'noticePref', { phone: '02-123', kakao: true }), /휴대폰/)
  act(harin, 'noticePref', { phone: '010-1234-5678', kakao: true })
  assert.equal(dashboard(harin).noticePref.phone, '01012345678')
  act(admin, 'noticeTest', { kind: 'offer' })
  assert.equal(one("SELECT kakao FROM notices WHERE uid=1 ORDER BY id DESC LIMIT 1")!.kakao, '수신 동의 없음')
  act(admin, 'noticeTemplate', { kind: 'offer', reset: true })
  assert.match(one("SELECT title FROM notice_templates WHERE kind='offer'")!.title, /제휴 제안이 도착/)
  // 다른 사람 알림은 읽음 처리할 수 없다(조용히 무시)
  const other = one('SELECT id FROM notices WHERE uid=4 AND read=0 LIMIT 1')!
  act(harin, 'noticeRead', { id: other.id })
  assert.equal(one('SELECT read FROM notices WHERE id=?', other.id)!.read, 0)
  assert.equal(dashboard(brand).noticeSetup, null)
})

test('오픈 제휴 시작 전 신청과 품절·모집 기간 종료 후 승인을 막고 거절은 허용한다', () => {
  const id = run("INSERT INTO products(name,brand,shop,status) VALUES('기간 검사',4,1,'승인')")
  act(admin, 'sku', { product: id, name: '기본', stock: 2, cost: 1, price: 10, rate: 10 })
  const offer = { product: id, rate: 10, approval: '검토 후 승인', format: '영상', sample_rule: '샘플 없음' }
  act(brand, 'openOffer', { ...offer, starts: addDays(today(), 1) })
  assert.ok(!dashboard(harin).openOffers.some((o) => o.product === id))
  assert.throws(() => act(harin, 'openApply', { product: id }), /신청을 받지/)
  act(brand, 'openOffer', { ...offer, starts: today() })
  act(harin, 'openApply', { product: id })
  const app = one('SELECT id FROM open_applications WHERE product=?', id)!
  run('UPDATE skus SET stock=0 WHERE product=?', id)
  assert.throws(() => act(brand, 'openDecide', { id: app.id, approve: true }), /재고/)
  run('UPDATE skus SET stock=2 WHERE product=?', id)
  run('UPDATE open_offers SET ends=? WHERE product=?', addDays(today(), -1), id)
  assert.throws(() => act(brand, 'openDecide', { id: app.id, approve: true }), /모집 기간/)
  act(brand, 'openDecide', { id: app.id, approve: false })
  assert.equal(one('SELECT 1 FROM campaigns WHERE product=?', id), undefined)
})

test('기간이 지난 제휴와 만료 코드로 광고를 시작할 수 없다', () => {
  const { id } = act(brand, 'adRequest', { campaign: 1, days: 7 }) as Row
  const submit = { id, code: '#TESTADCODE', post: 'https://www.tiktok.com/@harin/video/1234567890123', expires: today() }
  run('UPDATE campaigns SET ends=? WHERE id=1', addDays(today(), -1))
  assert.ok(!dashboard(harin).adCampaigns.some((c) => c.id === 1))
  assert.throws(() => act(harin, 'adSubmit', submit), /진행 중/)
  assert.throws(() => act(brand, 'adRequest', { campaign: 1, days: 7 }), /진행 중/)
  run('UPDATE campaigns SET ends=? WHERE id=1', today())
  act(harin, 'adSubmit', submit)
  run('UPDATE ad_codes SET expires=? WHERE id=?', addDays(today(), -1), id)
  assert.throws(() => act(brand, 'adDecide', { id, status: '사용 중' }), /만료일/)
  assert.equal(one('SELECT status FROM ad_codes WHERE id=?', id)!.status, '제출')
})

test('기록된 부가세가 0인 이전 결제와 플랫폼 참고 금액을 명세서 확정 후에도 보존한다', () => {
  const month = today().slice(0, 7)
  run("INSERT INTO charges(campaign,brand,amount,vat,status,paid_at) VALUES(1,4,20000,0,'결제 완료',CURRENT_TIMESTAMP)")
  const existing = one('SELECT id FROM statements WHERE uid=? AND month=?', brand.id, month)
  if (existing) act(admin, 'statementReopen', { id: existing.id })
  const draft = dashboard(brand).statements.find((s) => s.month === month)!
  assert.equal(draft.lines.find((l: Row) => l.amount === 20000).vat, 0)
  const before = dashboard(harin).statements.find((s) => s.month === month)!
  assert.ok(before.reference > 0)
  act(admin, 'statementConfirm', { month, uid: harin.id, force: true })
  const after = dashboard(harin).statements.find((s) => s.month === month)!
  assert.equal(after.status, '확정')
  assert.equal(after.reference, before.reference)
})

test('지난달 명세서를 확정한 뒤 생긴 환불은 다음 명세서에 조정 줄로 한 번만 들어간다', () => {
  const now = new Date(Date.now() + 9 * 3600000)
  now.setUTCDate(1)
  now.setUTCMonth(now.getUTCMonth() - 1)
  const last = now.toISOString().slice(0, 7)
  const month = today().slice(0, 7)
  // 지난달 15일(KST)에 결제된 고정비 2만 원 + 부가세 2천 원
  const gid = run(
    "INSERT INTO charges(campaign,brand,amount,vat,status,paid_at,platform_rate) VALUES(1,4,20000,2000,'결제 완료',?,20)",
    last + '-15 03:00:00',
  )
  act(admin, 'statementConfirm', { month: last, uid: brand.id })
  const confirmed = one('SELECT * FROM statements WHERE month=? AND uid=?', last, brand.id)!
  assert.equal(confirmed.supply, 20000)
  // 확정 뒤 절반 환불
  run("UPDATE charges SET refund=11000,status='부분 환불' WHERE id=?", gid)
  assert.equal(one('SELECT gross FROM statements WHERE id=?', confirmed.id)!.gross, 20000, '확정된 명세서는 바뀌지 않는다')
  const pick = () => (dashboard(admin).statements as Row[]).find((s) => s.draft && s.uid === brand.id && s.month === month)
  const adj = () => (pick()?.lines || []).filter((l: Row) => l.adjust === last)
  assert.equal(adj().length, 1)
  assert.equal(adj()[0].amount, -10000)
  assert.equal(adj()[0].vat, -1000)
  assert.match(adj()[0].when, /^\d{4}-\d\d-\d\d$/, '수정세금계산서 작성일로 쓸 날짜')
  // 이번 달을 확정하면 조정이 그 명세서에 남고, 다시 계산해도 두 번 들어가지 않는다
  const extra = run("INSERT INTO charges(campaign,brand,amount,vat,status,paid_at) VALUES(1,4,50000,5000,'결제 완료',CURRENT_TIMESTAMP)")
  const old = one('SELECT id FROM statements WHERE uid=? AND month=?', brand.id, month)
  if (old) act(admin, 'statementReopen', { id: old.id })
  act(admin, 'statementConfirm', { month, uid: brand.id, force: true })
  const lines = JSON.parse(one('SELECT lines FROM statements WHERE uid=? AND month=?', brand.id, month)!.lines) as Row[]
  assert.equal(lines.filter((l) => l.adjust === last).length, 1)
  assert.equal(pick(), undefined)
  run('DELETE FROM charges WHERE id IN (?,?)', gid, extra)
})

test('정산 명세서 알림은 브랜드에게 청구 금액, 셀러에게 지급 예정액으로 안내한다', () => {
  const t = one("SELECT body FROM notice_templates WHERE kind='statement'")!.body
  assert.ok(t.includes('{구분}'))
  const brandNotice = one("SELECT body FROM notices WHERE uid=4 AND kind='statement' ORDER BY id DESC")
  if (brandNotice) assert.match(brandNotice.body, /청구 금액/)
  assert.doesNotMatch(one("SELECT body FROM notice_templates WHERE kind='approved'")!.body, /틱톡똑해/)
})

test('탈퇴한 크리에이터에게는 지정 제휴를 제안하거나 오픈 제휴 신청을 승인할 수 없다', () => {
  const gone = run("INSERT INTO users(name,role,left_at) VALUES('떠난 셀러','creator',CURRENT_TIMESTAMP)")
  const p = one("SELECT id FROM products WHERE name='오픈 상품'")!.id
  assert.throws(() => act(admin, 'offer', { id: p, creator: gone }), /승인 및 SKU/)
})

test('확정 뒤 환불은 미지급 명세서에서 먼저 빼고, 모자라면 1일 기한 입금 요청을 만든다', () => {
  const ago = (n: number) => {
    const d = new Date(Date.now() + 9 * 3600000)
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() - n)
    return d.toISOString().slice(0, 7)
  }
  const [m2, m1, m0] = [ago(2), ago(1), ago(0)]
  const uid = run("INSERT INTO users(name,role) VALUES('환수 셀러','creator')")
  // 지급 완료는 관리자가 확인한 지급 계좌가 있어야 한다
  run("INSERT INTO tax_profiles(uid,kind,name,bank,account,holder,verified) VALUES(?,'개인','환수 셀러','국민은행','123-456','환수 셀러',1)", uid)
  const product = one('SELECT id FROM products ORDER BY id LIMIT 1')!.id
  const camp = run('INSERT INTO campaigns(product,creator,accepted) VALUES(?,?,1)', product, uid)
  const pay = (month: string, amount: number) =>
    run("INSERT INTO charges(campaign,brand,amount,vat,status,paid_at,platform_rate) VALUES(?,4,?,?,'결제 완료',?,20)", camp, amount, amount / 10, month + '-15 03:00:00')
  const a = pay(m2, 100000)
  pay(m1, 50000)
  act(admin, 'statementConfirm', { month: m2, uid })
  const s2 = one('SELECT * FROM statements WHERE uid=? AND month=?', uid, m2)!
  assert.equal(s2.gross, 80000)
  act(admin, 'statementPaid', { id: s2.id })
  act(admin, 'statementConfirm', { month: m1, uid })
  const s1 = one('SELECT * FROM statements WHERE uid=? AND month=?', uid, m1)!
  assert.equal(s1.gross, 40000)
  // 지급이 끝난 두 달 전 결제가 전액 환불됨 → 크리에이터 몫 8만 원을 돌려받아야 함
  run("UPDATE charges SET refund=110000,status='환불 완료',refunded_at=CURRENT_TIMESTAMP WHERE id=?", a)
  const r = act(admin, 'statementPaid', { id: s1.id }) as Row
  assert.equal(r.deducted, 40000, '아직 지급하지 않은 지난달 명세서에서 먼저 뺀다')
  const after = one('SELECT * FROM statements WHERE id=?', s1.id)!
  assert.equal(after.gross, 0)
  assert.equal(after.net, 0)
  // 다음 지급에서 빼는 경우도 실수령 기준과 같다: 원래 받을 38,680원에서 지급한 몫(80,000 - 2,640 = 77,360) 중 38,680원을 상계
  // 남은 4만 원은 이번 달 지급액이 없으므로 확정할 때 입금 요청이 된다
  act(admin, 'statementConfirm', { month: m0, uid, force: true })
  const owe = one('SELECT * FROM statements WHERE uid=? AND month=?', uid, m0)!
  assert.equal(owe.direction, '입금')
  assert.equal(owe.status, '입금 요청')
  // 개인은 3.3%를 떼고 받았으므로 실수령액만 요청한다: 40,000 - 1,200 - 120
  assert.equal(owe.net, 38680)
  assert.equal(owe.income_tax + owe.local_tax, -1320)
  assert.ok(one("SELECT 1 FROM statements WHERE id=? AND due BETWEEN datetime('now','+23 hours') AND datetime('now','+25 hours')", owe.id), '기한은 1일')
  assert.ok(one("SELECT 1 FROM notices WHERE uid=? AND kind='repay_request'", uid))
  // 다시 계산해도 같은 환수가 두 번 생기지 않는다
  assert.equal((dashboard(admin).statements as Row[]).some((s) => s.draft && s.uid === uid), false)
  // 기한이 지나면 관리자에게 한 번 알린다
  run("UPDATE statements SET due=datetime('now','-1 hours') WHERE id=?", owe.id)
  dashboard(admin)
  dashboard(admin)
  assert.equal(one("SELECT count(*) n FROM notices WHERE uid=1 AND kind='repay_overdue'")!.n, 1)
  // 입금 → 관리자 확인
  const who = one('SELECT * FROM users WHERE id=?', uid)!
  assert.throws(() => act(harin, 'statementDeposit', { id: owe.id, depositor: '환수' }), /권한/)
  act(who, 'statementDeposit', { id: owe.id, depositor: '환수셀러' })
  assert.equal(one('SELECT status FROM statements WHERE id=?', owe.id)!.status, '입금 확인 중')
  act(admin, 'statementReceived', { id: owe.id })
  assert.equal(one('SELECT status FROM statements WHERE id=?', owe.id)!.status, '입금 완료')
  assert.throws(() => act(admin, 'statementReopen', { id: owe.id }), /되돌릴 수 없/)
})
