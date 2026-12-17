// 4차 점검 반영: 고정비 방송 승인·횟수 상한, 입금 확인 중 취소 제한, CSV 주문일, 방송 종료 달 정산,
// MCN 지급 정보, CAP 종료 후 TikTok 해제 할 일, MCN 지난 주문 보기, TAP 직접 참여·동의
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/audit4-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, run } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const { addDays, today } = await import('../server/cap.ts')
const { importOrders, orderTime } = await import('../server/partner.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const admin = user(1),
  agency = user(2),
  harin = user(3),
  brand = user(4),
  yunseul = user(5)
const act = (u: Row, a: string, b: Row) => transaction(() => change(u, a, b))
const live = (u: Row, campaign: number, day: string, title: string) =>
  act(u, 'live', { campaign, title, at: day + 'T20:00', status: '방송 예정', image: '/img/hero-m.webp', priority: 1 })

// 고정비형 제휴 하나(브랜드 4 → 하린 3, 하린은 MCN 2 소속)
act(brand, 'product', { name: '고정비 점검', info: '설명', pricing: '고정비형', fixed_fee: 300000, external: 'A4-1' })
const product = one("SELECT id FROM products WHERE name='고정비 점검'")!.id
act(admin, 'review', { id: product, status: '승인', visible: true })
act(admin, 'sku', { product, name: '기본', stock: 50, cost: 1000, price: 10000, rate: 10, external: 'A4-SKU' })
act(admin, 'offer', { id: product, creator: 3 })
const camp = one('SELECT id FROM campaigns WHERE product=? AND creator=3', product)!.id
act(harin, 'accept', { campaign: camp })

test('크리에이터가 등록한 고정비 방송은 브랜드가 승인해야 청구되고, 횟수 상한을 넘을 수 없다', () => {
  live(harin, camp, addDays(today(), 10), '첫 방송')
  live(agency, camp, addDays(today(), 12), '두 번째 방송')
  assert.equal(one('SELECT count(*) n FROM charges WHERE campaign=?', camp)!.n, 0, '승인 전에는 청구가 없다')
  assert.ok(one("SELECT 1 FROM notices WHERE uid=4 AND kind='live_approval'"), '브랜드에게 승인 요청 알림')
  const [first, second] = [one("SELECT id FROM lives WHERE title='첫 방송'")!.id, one("SELECT id FROM lives WHERE title='두 번째 방송'")!.id]
  // 다른 브랜드·크리에이터는 승인할 수 없다
  assert.throws(() => act(harin, 'liveApprove', { id: first }), /권한/)
  // 상한 1회
  act(brand, 'liveLimit', { id: camp, live_limit: 1 })
  act(brand, 'liveApprove', { id: first })
  assert.equal(one('SELECT count(*) n FROM charges WHERE campaign=?', camp)!.n, 1)
  assert.throws(() => act(brand, 'liveApprove', { id: second }), /상한/)
  assert.throws(() => act(brand, 'liveLimit', { id: camp, live_limit: 0 }), /1회 이상/)
  // 반려는 사유가 필요하고 크리에이터에게 알린다
  assert.throws(() => act(brand, 'liveApprove', { id: second, approve: false }), /사유/)
  act(brand, 'liveApprove', { id: second, approve: false, note: '날짜 조정 부탁' })
  assert.equal(one('SELECT brand_ok FROM lives WHERE id=?', second)!.brand_ok, -1)
  assert.ok(one("SELECT 1 FROM notices WHERE uid=3 AND kind='live_result'"))
  // 청구된 방송의 일정은 크리에이터가 바꿀 수 없다
  assert.throws(
    () => act(harin, 'live', { id: first, campaign: camp, title: '첫 방송', at: addDays(today(), 1) + 'T20:00', status: '방송 예정', image: '/img/hero-m.webp', priority: 1 }),
    /일정·제휴를 바꿀 수 없습니다/,
  )
  // 반려된 일정을 고쳐 내면 다시 승인 대기
  act(harin, 'live', { id: second, campaign: camp, title: '두 번째 방송', at: addDays(today(), 14) + 'T20:00', status: '방송 예정', image: '/img/hero-m.webp', priority: 1 })
  assert.equal(one('SELECT brand_ok FROM lives WHERE id=?', second)!.brand_ok, 0)
  // 상한을 비우면 제한 없음
  act(brand, 'liveLimit', { id: camp, live_limit: '' })
  act(brand, 'liveApprove', { id: second })
  assert.equal(one('SELECT count(*) n FROM charges WHERE campaign=?', camp)!.n, 2)
  // 관리자가 직접 편성해도 브랜드 승인 대기(사용자 결정 2026-12-17). 관리자가 대신 승인할 수 있다.
  live(admin, camp, addDays(today(), 20), '관리자 편성')
  assert.equal(one('SELECT count(*) n FROM charges WHERE campaign=?', camp)!.n, 2)
  const byAdmin = one("SELECT id,brand_ok FROM lives WHERE title='관리자 편성'")!
  assert.equal(byAdmin.brand_ok, 0)
  act(admin, 'liveApprove', { id: byAdmin.id })
  assert.equal(one('SELECT count(*) n FROM charges WHERE campaign=?', camp)!.n, 3)
})

test('입금 확인 중인 청구는 브랜드가 취소할 수 없고, 관리자는 입금 미확인으로 되돌릴 수 있다', () => {
  const g = one("SELECT g.id FROM charges g JOIN lives l ON l.id=g.live WHERE l.title='관리자 편성'")!.id
  act(brand, 'chargeTransfer', { id: g, depositor: '로지랩' })
  assert.throws(() => act(brand, 'chargeCancel', { id: g, reason: '브랜드 취소' }), /입금 확인 중/)
  assert.throws(() => act(admin, 'chargeCancel', { id: g, reason: '운영 사정 취소' }), /입금 확인/)
  assert.throws(() => act(brand, 'chargeTransferReject', { id: g }), /권한/)
  act(admin, 'chargeTransferReject', { id: g })
  const after = one('SELECT status,depositor FROM charges WHERE id=?', g)!
  assert.equal(after.status, '결제 대기')
  assert.equal(after.depositor, '')
  // 방송 3일 이상 전이면 결제 전 취소 가능
  act(brand, 'chargeCancel', { id: g, reason: '브랜드 취소' })
  assert.equal(one('SELECT status FROM charges WHERE id=?', g)!.status, '취소')
})

test('크리에이터·MCN 고정비 몫은 방송이 끝난 달에 정산되고, 지급 정보가 없는 MCN은 확정하지 않는다', () => {
  const g = one("SELECT g.id,g.live FROM charges g JOIN lives l ON l.id=g.live WHERE l.title='첫 방송'")!
  act(brand, 'chargeTransfer', { id: g.id, depositor: '로지랩' })
  act(admin, 'chargeConfirm', { id: g.id })
  const month = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 7)
  const drafts = () => (dashboard(admin).statements as Row[]).filter((s) => s.draft && s.month === month)
  assert.ok(drafts().some((s) => s.uid === 4), '브랜드 청구는 결제한 달')
  const fixedLine = (s?: Row) => !!s?.lines?.some((l: Row) => l.label === '고정비 방송 정산' && String(l.detail).startsWith('고정비 점검'))
  assert.equal(fixedLine(drafts().find((s) => s.uid === 3)), false, '방송 전에는 크리에이터 몫이 없다')
  run("UPDATE lives SET status='종료',at=? WHERE id=?", today() + 'T20:00', g.live)
  const creator = drafts().find((s) => s.uid === 3)
  assert.ok(fixedLine(creator) && creator!.gross > 0, '방송이 끝나면 그 달 지급분이 생긴다')
  // 하린의 관리 소속사(MCN 2)는 지급 정보가 없으면 확정 대상에서 빠진다
  const mcn = drafts().find((s) => s.uid === 2)
  assert.ok(mcn, '소속사 관리 수수료 몫이 있다')
  {
    assert.equal(mcn.needsProfile, true)
    act(admin, 'statementConfirm', { month, force: true })
    assert.equal(one('SELECT 1 FROM statements WHERE month=? AND uid=2', month), undefined, 'MCN은 지급 정보를 받은 뒤 확정')
    assert.ok(one('SELECT 1 FROM statements WHERE month=? AND uid=3', month))
    assert.ok(one("SELECT 1 FROM notices WHERE uid=2 AND kind='tax_profile'"))
  }
})

test('CSV 주문일 열이 있으면 그 날짜(한국 시간)로 기록하고, 없으면 경고한다', () => {
  assert.equal(orderTime('2026-12-01 20:15'), '2026-12-01 11:15:00')
  assert.equal(orderTime('2026/12/01'), '2026-11-30 15:00:00')
  assert.equal(orderTime('12/01/2026 1:20 PM'), '2026-12-01 04:20:00')
  assert.equal(orderTime('2026-02-30'), null)
  assert.equal(orderTime('2999-01-01'), null)
  run("INSERT OR IGNORE INTO tiktok_accounts(uid,handle) VALUES(3,'harin')")
  const old = addDays(today(), -40)
  const csv = ['주문번호,주문일,SKU ID,크리에이터,수량,상태', `A4-ORD-1,${old} 10:00,A4-SKU,@harin,1,주문`, 'A4-ORD-2,,A4-SKU,@harin,1,주문', 'A4-ORD-3,어제,A4-SKU,@harin,1,주문'].join('\n')
  const r = importOrders(admin, csv, 'a4.csv', true)
  assert.equal(r.results[0].result, '추가')
  assert.equal(one("SELECT date(created,'+9 hours') d FROM orders WHERE external='A4-ORD-1'")!.d, old)
  assert.match(r.results[1].note, /업로드한 날/)
  assert.equal(r.results[2].result, '건너뜀')
})

test('MCN은 소속이 해제된 셀러의 지난 주문 중 자기가 수수료를 받는 건을 계속 본다', () => {
  const item = one("SELECT i.id FROM items i JOIN orders o ON o.id=i.oid WHERE o.external='A4-ORD-2'")!.id
  run('UPDATE items SET mgmt_agency=2,mgmt_rate=10 WHERE id=?', item)
  run('UPDATE users SET agency=NULL WHERE id=3')
  try {
    assert.ok((dashboard(agency).items as Row[]).some((i) => i.id === item))
  } finally {
    run('UPDATE users SET agency=2 WHERE id=3')
  }
})

test('CAP 계약이 끝났는데 TikTok 쪽이 연결됨이면 해제 할 일을 띄운다', () => {
  const lid = run("INSERT INTO agency_links(agency,creator,starts,expires,fee,status,tiktok,by,requested,responded,ended) VALUES(2,5,?,?,10,'해지','연결됨',2,?,?,?)", addDays(today(), -30), addDays(today(), 30), addDays(today(), -30), addDays(today(), -29), today())
  assert.ok((dashboard(agency).capAlerts as Row[]).some((a) => a.key === 't' + lid))
  act(agency, 'linkTiktok', { id: lid, tiktok: '해제', external: 'BIND-123' })
  assert.equal(one('SELECT external FROM agency_links WHERE id=?', lid)!.external, 'BIND-123')
  assert.equal((dashboard(agency).capAlerts as Row[]).some((a) => a.key === 't' + lid), false)
})

test('TAP: 크리에이터 직접 참여 신청은 관리자 승인, MCN·관리자 요청은 크리에이터 동의로 확정된다', () => {
  act(admin, 'tapCampaign', { name: 'A4 TAP', share: 50, status: '모집', external: 'TAP-777' })
  const t = one("SELECT * FROM tap_campaigns WHERE name='A4 TAP'")!
  assert.equal(t.external, 'TAP-777')
  act(admin, 'tapProduct', { campaign: t.id, product, rate: 20 })
  // 모집 중인 캠페인은 크리에이터에게 보인다
  assert.ok((dashboard(yunseul).tap as Row[]).some((x) => x.id === t.id))
  run("INSERT OR IGNORE INTO tiktok_accounts(uid,handle) VALUES(5,'yunseul')")
  act(yunseul, 'tapJoin', { campaign: t.id })
  assert.throws(() => act(yunseul, 'tapJoin', { campaign: t.id }), /이미/)
  assert.ok(one("SELECT 1 FROM notices WHERE uid=1 AND kind='tap_join'"))
  assert.equal(one('SELECT 1 FROM campaigns WHERE product=? AND creator=5 AND tap=?', product, t.id), undefined)
  assert.throws(() => act(agency, 'tapCreatorDecide', { campaign: t.id, creator: 5 }), /권한/)
  act(admin, 'tapCreatorDecide', { campaign: t.id, creator: 5, approve: true })
  assert.ok(one('SELECT 1 FROM campaigns WHERE product=? AND creator=5 AND tap=?', product, t.id))
  // 크리에이터 본인이 참여를 취소할 수 있다
  act(yunseul, 'tapRemoveCreator', { campaign: t.id, creator: 5 })
  assert.equal(one('SELECT 1 FROM tap_creators WHERE campaign=? AND creator=5', t.id), undefined)
  // MCN 요청 → 거절하면 참여하지 않는다
  act(agency, 'tapCreator', { campaign: t.id, creator: 3 })
  assert.equal(one('SELECT status FROM tap_creators WHERE campaign=? AND creator=3', t.id)!.status, '동의 대기')
  act(harin, 'tapConsent', { campaign: t.id, accept: false })
  assert.equal(one('SELECT 1 FROM tap_creators WHERE campaign=? AND creator=3', t.id), undefined)
  // 관리자 화면에 연동 준비 표
  assert.ok((dashboard(admin).shopApi as Row).plan.length >= 5)
  assert.equal(dashboard(brand).shopApi, null)
})
