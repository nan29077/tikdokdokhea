// TSP·TAP·지정 제휴 1단계와 관리자·계정 간 연동 시나리오
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/partner-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, account, run } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const { importOrders } = await import('../server/partner.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const admin = user(1),
  agency = user(2),
  creator = user(3),
  brand = user(4),
  other = user(5)
const act = (u: Row, a: string, b: Row) => transaction(() => change(u, a, b))

test('샵 위임은 최고 관리자만 바꾸고, 브랜드는 자기 샵과 계약만 본다', () => {
  act(admin, 'shop', { brand: 4, name: '로지랩 공식몰', external: 'TTS-ROSY' })
  const shop = one("SELECT id FROM shops WHERE external='TTS-ROSY'")!
  assert.throws(() => act(brand, 'shopAuth', { id: shop.id, name: 'x', auth_status: '활성' }), /권한/)
  assert.throws(() => act(admin, 'shopAuth', { id: shop.id, name: '로지랩 공식몰', brand: 4, auth_status: '활성' }), /만료일/)
  for (const auth_expires of ['2000-01-01', '2099-12-31'])
    assert.throws(() => act(admin, 'shopAuth', { id: shop.id, name: '로지랩 공식몰', brand: 4, auth_status: '활성', auth_expires }), /만료일/)
  const soon = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)
  act(admin, 'shopAuth', { id: shop.id, name: '로지랩 공식몰', brand: 4, region: 'KR', auth_status: '활성', auth_expires: soon, external: 'TTS-ROSY' })
  act(admin, 'contract', { brand: 4, title: '운영 대행', scope: '상품 등록, LIVE', fee_type: '매출 비율', fee: 10, status: '진행' })
  const mine = dashboard(brand)
  assert.ok(mine.shops.every((s) => s.brand === 4))
  assert.ok(mine.expiring.some((s) => s.id === shop.id))
  assert.equal(mine.contracts.length, 1)
  const otherBrand = user(account('다른 브랜드', 'brand'))
  assert.equal(dashboard(otherBrand).contracts.length, 0)
  assert.equal(dashboard(creator).shops.length, 0)
})

test('지정 제휴 조건: 수수료율 범위, 주문 시점 수수료율 보존', () => {
  assert.throws(() => act(admin, 'offerTerms', { id: 1, rate: 90, format: '영상', sample_rule: '무료 샘플' }), /1~80/)
  act(admin, 'offerTerms', { id: 1, rate: 20, format: 'LIVE', sample_rule: '무료 샘플', starts: '', ends: '' })
  act(admin, 'order', { external: 'RATE-1', campaign: 1, sku: 1, qty: 1 })
  const item = () => dashboard(admin).items.find((i) => i.external === 'RATE-1')!
  assert.equal(item().rate, 20)
  act(admin, 'offerTerms', { id: 1, rate: 30, format: 'LIVE', sample_rule: '무료 샘플' })
  assert.equal(item().rate, 20, '이미 들어온 주문은 당시 수수료율을 유지합니다')
  assert.equal(dashboard(creator).campaigns.find((c) => c.id === 1)!.stage, '진행')
})

test('샘플: 크리에이터는 신청·수령·콘텐츠 제출, 승인·발송은 관리자', () => {
  act(admin, 'sample', { campaign: 1, status: '준비' })
  assert.throws(() => act(creator, 'sample', { campaign: 1, status: '승인' }), /단계/)
  act(creator, 'sample', { campaign: 1, status: '신청' })
  assert.throws(() => act(other, 'sample', { campaign: 1, status: '신청' }), /권한/)
  act(admin, 'sample', { campaign: 1, status: '발송', tracking: 'CJ123' })
  act(agency, 'sample', { campaign: 1, status: '수령' })
  assert.throws(() => act(creator, 'sample', { campaign: 1, status: '콘텐츠 제출', content: 'https://example.com' }), /TikTok/)
  act(creator, 'sample', { campaign: 1, status: '콘텐츠 제출', content: 'https://www.tiktok.com/@harin/video/1234567890123' })
  assert.throws(() => act(creator, 'training', { campaign: 1, sample: '승인', lesson: '교육 중' }), /권한/)
  const c = dashboard(admin).campaigns.find((x) => x.id === 1)!
  assert.equal(c.sample, '콘텐츠 제출')
  assert.equal(c.tracking, 'CJ123')
})

test('TAP 캠페인: 브랜드 상품 심사, 에이전시는 소속만 참여, 승인되면 제휴로 이어지고 브랜드는 크리에이터를 보지 않는다', () => {
  act(admin, 'tapCampaign', { name: '겨울 뷰티 캠페인', share: 50, status: '모집' })
  const tap = one("SELECT * FROM tap_campaigns WHERE name='겨울 뷰티 캠페인'")!
  act(brand, 'product', { name: 'TAP 상품', info: '설명', external: 'TAP-1' })
  const p = dashboard(brand).products.find((x) => x.name === 'TAP 상품')!
  assert.throws(() => act(brand, 'tapProduct', { campaign: tap.id, product: p.id, rate: 20 }), /승인/)
  act(admin, 'review', { id: p.id, status: '승인', visible: true })
  act(admin, 'sku', { product: p.id, name: '기본', stock: 20, cost: 1000, price: 10000, rate: 5, external: 'TAP-SKU' })
  act(brand, 'tapProduct', { campaign: tap.id, product: p.id, rate: 20, samples: 3 })
  assert.throws(() => act(agency, 'tapCreator', { campaign: tap.id, creator: 5 }), /권한/)
  act(agency, 'tapCreator', { campaign: tap.id, creator: 3 })
  assert.equal(one('SELECT 1 FROM campaigns WHERE product=? AND creator=3', p.id), undefined, '심사 전에는 제휴가 생기지 않습니다')
  act(admin, 'tapReview', { id: one('SELECT id FROM tap_products WHERE product=?', p.id)!.id, status: '승인' })
  // MCN이 넣은 크리에이터는 본인이 동의해야 참여가 확정되고 제휴가 생긴다
  assert.equal(one('SELECT 1 FROM campaigns WHERE product=? AND creator=3', p.id), undefined, '동의 전에는 제휴가 생기지 않습니다')
  assert.ok(one("SELECT 1 FROM notices WHERE uid=3 AND kind='tap_invite'"))
  act(creator, 'tapConsent', { campaign: tap.id, accept: true })
  const c = one('SELECT * FROM campaigns WHERE product=? AND creator=3', p.id)!
  assert.equal(c.tap, tap.id)
  assert.equal(c.rate, 10, '총수수료 20% × 크리에이터 몫 50%')
  assert.ok(dashboard(creator).tap.some((t) => t.id === tap.id))
  assert.ok(dashboard(agency).tapCreators.some((t) => t.creator === 3))
  assert.equal(dashboard(brand).tapCreators.length, 0)
  assert.ok(!dashboard(brand).campaigns.some((x) => x.tap === tap.id))
  assert.ok(dashboard(admin).campaigns.some((x) => x.tap === tap.id))
  act(admin, 'tapCampaign', { ...tap, status: '종료' })
  assert.equal(dashboard(creator).campaigns.find((x) => x.id === c.id)?.stage, '종료')
  assert.throws(() => act(creator, 'accept', { campaign: c.id }), /종료/)
  act(admin, 'tapCampaign', { ...tap, status: '진행' })
  assert.equal(dashboard(creator).campaigns.find((x) => x.id === c.id)?.stage, '제안')
  act(agency, 'tapRemoveCreator', { campaign: tap.id, creator: 3 })
  assert.equal(one('SELECT 1 FROM campaigns WHERE product=? AND creator=3', p.id), undefined)
})

test('제휴 자격: 크리에이터는 팔로워만, 판정과 인증은 관리자', () => {
  one("INSERT INTO tiktok_accounts(uid,handle) VALUES(3,'harin') ON CONFLICT(uid) DO UPDATE SET handle='harin' RETURNING uid")
  act(creator, 'affiliate', { uid: 3, followers: 12000, showcase: true, affiliate: '자격 있음', authorized: true })
  let a = one('SELECT * FROM tiktok_accounts WHERE uid=3')!
  assert.equal(a.followers, 12000)
  assert.equal(a.affiliate, '확인 전')
  assert.equal(a.authorized, 0)
  assert.throws(() => act(other, 'affiliate', { uid: 3, followers: 1 }), /권한/)
  act(admin, 'affiliate', { uid: 3, followers: 12000, showcase: true, affiliate: '자격 있음', authorized: true })
  act(admin, 'tiktokConfirm', { uid: 3 })
  a = one('SELECT * FROM tiktok_accounts WHERE uid=3')!
  assert.equal(a.affiliate, '자격 있음')
  assert.equal(a.verified, 1)
  assert.ok(dashboard(agency).accounts.some((x) => x.uid === 3))
  assert.ok(!dashboard(agency).accounts.some((x) => x.uid === 5))
})

test('CSV 업로드: 미리 보기는 저장하지 않고, 반영하면 주문·상태·수수료를 맞춘다', () => {
  const csv = 'Order ID,SKU ID,Creator Username,Quantity,Order Status,Actual Commission\nTT-9001,R01,@harin,2,Delivered,4000\nTT-9002,R01,@nobody,1,Delivered,\nTT-9003,ZZZ,@harin,1,,\n'
  const preview = importOrders(admin, csv, 'test.csv', false)
  assert.deepEqual(preview.results.map((r) => r.result), ['추가', '건너뜀', '건너뜀'])
  assert.equal(one("SELECT 1 FROM orders WHERE external='TT-9001'"), undefined)
  importOrders(admin, csv, 'test.csv', true)
  const item = dashboard(admin).items.find((i) => i.external === 'TT-9001')!
  assert.equal(item.status, '배송 완료')
  assert.equal(item.actual, 4000)
  const again = importOrders(admin, 'Order ID,SKU ID,Creator Username,Order Status\nTT-9001,R01,@harin,Returned\n', 'return.csv', true)
  assert.equal(again.results[0]!.result, '갱신')
  assert.equal(dashboard(admin).items.find((i) => i.external === 'TT-9001')!.status, '반품')
  assert.ok(dashboard(admin).settlementLog!.some((l) => l.amount === -4000))
  assert.equal(dashboard(admin).imports.length, 2)
})

test('CSV가 과거 상태·중복 옵션·잘못된 수량이나 금액으로 재고와 확정액을 바꾸지 않는다', () => {
  run("INSERT INTO tiktok_accounts(uid,handle) VALUES(5,'yunseul') ON CONFLICT(uid) DO UPDATE SET handle='yunseul'")
  const stock = () => one('SELECT stock FROM skus WHERE id=1')!.stock
  const before = stock()
  const upload = (rows: string[], apply = true) => importOrders(admin,
    ['주문번호,상품 ID,SKU ID,크리에이터,수량,상태,Estimated Commission,Actual Commission', ...rows].join('\n'),
    '검사.csv', apply).results.map((r) => r.result)
  const bad = [
    '수량0,,R01,harin,0,배송 완료,,10',
    '수량음수,,R01,harin,-3,주문,,',
    '재고초과,,R01,harin,9999,주문,,',
    '금액오류,,R01,harin,2,배송 완료,,정산대기',
    '금액음수,,R01,harin,2,배송 완료,,-300',
    '옵션불명,P-01,,harin,1,주문,,',
    '다른상품,P-WRONG,R01,harin,1,주문,,',
  ]
  assert.deepEqual(upload(bad), bad.map(() => '건너뜀'))
  assert.equal(stock(), before)
  assert.throws(() => upload(['미완성,,R01,harin,1,주문,,"']), /따옴표/)
  const lines = [
    '검사주문,P-01,R01,harin,2,배송 완료,900,',
    '검사주문,,R01,harin,,,900,"1,100"',
    '검사주문,,R01,harin,2,배송 중,,',
    '검사주문,,R01,harin,3,반품,,',
    '검사주문,,R01,yunseul,2,반품,,',
    '검사주문,,R01,harin,2,배송 완료,,999',
  ]
  const expected = ['추가', '갱신', '건너뜀', '건너뜀', '건너뜀', '건너뜀']
  assert.deepEqual(upload(lines, false), expected)
  assert.equal(stock(), before)
  assert.deepEqual(upload(lines), expected)
  assert.equal(stock(), before - 2)
  const line = () => dashboard(admin).items.find((i) => i.external === '검사주문')!
  assert.equal(line().actual, 1100)
  assert.equal(line().status, '배송 완료')
  assert.deepEqual(upload(['검사주문,,R01,harin,,반품,,', '검사주문,,R01,harin,,반품,,', lines[0]]), ['갱신', '변경 없음', '건너뜀'])
  assert.equal(line().actual, null)
  assert.equal(stock(), before)
})

test('에이전시 직접 등록: 동의 전에는 승인할 수 없고, 관리자는 어느 에이전시로든 등록할 수 있다', () => {
  const r = act(agency, 'addCreator', { name: '새 크리에이터', handle: '@newbie', field: '뷰티', experience: '처음이에요', contact: '01012345678' })
  assert.match(r.path, /^\/welcome\?token=[a-f0-9]{64}$/)
  assert.throws(() => act(agency, 'addCreator', { name: '중복', handle: '@newbie', field: '뷰티', experience: '처음이에요', contact: '01012345678' }), /이미/)
  const h = dashboard(agency).handovers.find((x) => x.id === r.id)!
  assert.equal(h.status, '동의 대기')
  assert.ok(dashboard(admin).handovers.some((x) => x.id === r.id))
  const request = one('SELECT id FROM requests WHERE uid=?', r.id)!
  assert.throws(() => act(admin, 'request', { id: request.id, status: '승인' }), /동의/)
  const otherAgency = user(account('다른 MCN', 'agency'))
  assert.throws(() => act(otherAgency, 'handoverLink', { id: r.id }), /권한/)
  const byAdmin = act(admin, 'addCreator', { agency: otherAgency.id, name: '관리자 등록', handle: '@byadmin', field: '푸드', experience: '1년 미만', contact: '01000001111' })
  assert.equal(user(byAdmin.id).agency, otherAgency.id)
  act(otherAgency, 'removeHandover', { id: byAdmin.id })
  assert.equal(one('SELECT 1 FROM users WHERE id=?', byAdmin.id), undefined)
  assert.throws(() => act(agency, 'resetLink', { id: 3 }), /권한/)
})
