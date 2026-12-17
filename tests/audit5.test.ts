// 5차 점검 반영: 취소 후 재승인 청구, 미승인 고정비 방송 차단, 지난 방송 정리(종료·노쇼), 관리자 편성 승인,
// TAP 제휴 충돌·자격·동의 알림, 주문일 시간대·형식·보정, 카드 처리 잠금 복구, 방송 횟수 상한, 주문 당시 소속사
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/audit5-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, run } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const { addDays, today, memberAt } = await import('../server/cap.ts')
const { importOrders, orderTime } = await import('../server/partner.ts')
const { reconcileCard } = await import('../server/billing.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const admin = user(1),
  agency = user(2),
  harin = user(3),
  brand = user(4),
  yunseul = user(5)
const act = (u: Row, a: string, b: Row) => transaction(() => change(u, a, b))
const plan = (u: Row, campaign: number, at: string, title: string, extra: Row = {}) => {
  act(u, 'live', { campaign, title, at, status: '방송 예정', image: '/img/hero-m.webp', priority: 1, ...extra })
  return one('SELECT id FROM lives WHERE title=?', title)!.id as number
}
const charges = (live: number) => one('SELECT count(*) n FROM charges WHERE live=?', live)!.n

// 고정비형 상품과 하린(3, MCN 2 소속)의 지정 제휴
act(brand, 'product', { name: '5차 고정비', info: '설명', pricing: '고정비형', fixed_fee: 100000, external: 'A5-1' })
const product = one("SELECT id FROM products WHERE name='5차 고정비'")!.id
act(admin, 'review', { id: product, status: '승인', visible: true })
act(admin, 'sku', { product, name: '기본', stock: 50, cost: 1000, price: 10000, rate: 10, external: 'A5-SKU' })
act(admin, 'offer', { id: product, creator: 3 })
const camp = one('SELECT id FROM campaigns WHERE product=? AND creator=3', product)!.id
act(harin, 'accept', { campaign: camp })

test('청구를 취소한 방송은 승인이 풀리고, 다시 승인하면 새 청구가 생기며 횟수 상한에서 빠진다', () => {
  const id = plan(harin, camp, addDays(today(), 20) + 'T20:00', '재승인 방송')
  act(brand, 'liveLimit', { id: camp, live_limit: 1 })
  act(brand, 'liveApprove', { id })
  const first = one('SELECT id FROM charges WHERE live=?', id)!.id
  act(brand, 'chargeCancel', { id: first, reason: '브랜드 취소' })
  const l = one('SELECT brand_ok,brand_note FROM lives WHERE id=?', id)!
  assert.equal(l.brand_ok, -1)
  assert.match(l.brand_note, /고정비 청구 취소/)
  // 취소된 방송은 상한에서 빠지므로 다른 방송을 승인할 수 있다
  const other = plan(harin, camp, addDays(today(), 25) + 'T20:00', '다른 방송')
  act(brand, 'liveApprove', { id: other })
  act(brand, 'liveLimit', { id: camp, live_limit: 2 })
  // 일정을 고쳐 다시 내고 승인하면 새 청구
  act(harin, 'live', { id, campaign: camp, title: '재승인 방송', at: addDays(today(), 22) + 'T20:00', status: '방송 예정', image: '/img/hero-m.webp', priority: 1 })
  act(brand, 'liveApprove', { id })
  assert.equal(charges(id), 2)
  assert.equal(one("SELECT count(*) n FROM charges WHERE live=? AND status='결제 대기'", id)!.n, 1)
  act(brand, 'liveLimit', { id: camp, live_limit: '' })
})

test('승인되지 않은 고정비 방송은 공개·방송 시작을 할 수 없고, 관리자 편성도 브랜드 승인을 받는다', () => {
  const id = plan(admin, camp, addDays(today(), 30) + 'T20:00', '관리자 편성 5')
  assert.equal(one('SELECT brand_ok FROM lives WHERE id=?', id)!.brand_ok, 0)
  assert.equal(charges(id), 0)
  assert.ok(one("SELECT 1 FROM notices WHERE uid=4 AND kind='live_approval' AND body LIKE '%5차 고정비%'"))
  const edit = { id, campaign: camp, title: '관리자 편성 5', at: addDays(today(), 30) + 'T20:00', status: '방송 예정', image: '/img/hero-m.webp', priority: 1 }
  assert.throws(() => act(admin, 'live', { ...edit, visible: true }), /승인한 뒤 공개/)
  assert.throws(() => act(admin, 'live', { ...edit, status: '방송 중', link: 'https://www.tiktok.com/@harin/live', visible: true }), /승인/)
  // 승인 전에는 방송 시작 불가(공개 상태를 직접 만들어도 막힌다)
  run('UPDATE lives SET visible=1 WHERE id=?', id)
  assert.throws(() => act(admin, 'onAir', { id, status: '방송 중', link: 'https://www.tiktok.com/@harin/live' }), /승인하고 고정비가 청구된/)
  act(brand, 'liveApprove', { id })
  assert.equal(charges(id), 1)
  act(admin, 'live', { ...edit, visible: true })
})

test('지난 일정은 승인할 수 없고, 관리자는 방송일이 지난 편성을 종료·노쇼로 정리한다', () => {
  // 승인 대기 일정이 지나면 승인 불가 + 브랜드 할 일에서 빠진다
  const late = plan(harin, camp, addDays(today(), 40) + 'T20:00', '지난 대기')
  run('UPDATE lives SET at=? WHERE id=?', addDays(today(), -2) + 'T20:00', late)
  assert.throws(() => act(brand, 'liveApprove', { id: late }), /지났습니다/)
  const lives = dashboard(admin).lives as Row[]
  assert.equal(lives.find((l) => l.id === late)!.overdue, 1)
  // 승인·결제된 방송: 일정이 지나면 관리자 할 일. 종료 → 그 달 크리에이터 몫
  const done = plan(harin, camp, addDays(today(), 41) + 'T20:00', '지난 방송 종료')
  act(brand, 'liveApprove', { id: done })
  const g = one('SELECT id FROM charges WHERE live=?', done)!.id
  act(admin, 'chargeConfirm', { id: g })
  run('UPDATE lives SET at=? WHERE id=?', addDays(today(), -1) + 'T20:00', done)
  act(admin, 'liveClose', { id: done, result: '종료' })
  assert.equal(one('SELECT status FROM lives WHERE id=?', done)!.status, '종료')
  // 승인·청구되지 않은 방송은 종료로 처리할 수 없다
  assert.throws(() => act(admin, 'liveClose', { id: late, result: '종료' }), /노쇼로 처리하거나 삭제/)
  // 노쇼: 계좌 이체로 결제된 청구는 노쇼 환불 규칙대로 환불 대기, 크리에이터 몫 없음
  const noShow = plan(harin, camp, addDays(today(), 42) + 'T20:00', '노쇼 방송')
  act(brand, 'liveApprove', { id: noShow })
  const n = one('SELECT id FROM charges WHERE live=?', noShow)!.id
  act(admin, 'chargeConfirm', { id: n })
  assert.throws(() => act(admin, 'liveClose', { id: noShow, result: '노쇼' }), /지난 뒤/)
  run('UPDATE lives SET at=? WHERE id=?', addDays(today(), -1) + 'T21:00', noShow)
  act(admin, 'liveClose', { id: noShow, result: '노쇼' })
  assert.equal(one('SELECT status FROM lives WHERE id=?', noShow)!.status, '노쇼')
  const after = one('SELECT status,refund,cancelled_at FROM charges WHERE id=?', n)!
  assert.equal(after.status, '환불 대기')
  assert.ok(after.cancelled_at)
  // 승인 대기 상태의 지난 편성은 노쇼로 정리(청구 없음)
  act(admin, 'liveClose', { id: late, result: '노쇼' })
  assert.equal(charges(late), 0)
  const month = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 7)
  const lastMonth = addDays(today(), -1).slice(0, 7)
  const lines = (dashboard(admin).statements as Row[])
    .filter((s) => s.draft && [month, lastMonth].includes(s.month) && s.uid === 3)
    .flatMap((s) => s.lines as Row[])
  assert.ok(lines.some((l) => String(l.detail).includes('지난 방송 종료')), '종료된 방송 몫')
  assert.ok(!lines.some((l) => String(l.detail).includes('노쇼 방송')), '노쇼 방송 몫 없음')
})

test('TAP: 진행 중인 다른 제휴가 있으면 안내하고, 끝난 제휴는 TAP 조건으로 다시 연결한다', () => {
  act(admin, 'tapCampaign', { name: 'A5 TAP', starts: '', ends: '', share: 50, status: '진행', memo: '' })
  const tap = one("SELECT id FROM tap_campaigns WHERE name='A5 TAP'")!.id
  act(admin, 'tapProduct', { campaign: tap, product, rate: 20, samples: 0, external: 'TAPP-1' })
  assert.equal(one('SELECT external FROM tap_products WHERE campaign=?', tap)!.external, 'TAPP-1')
  // 하린은 같은 상품의 지정 제휴가 진행 중 → 연결되지 않고 안내
  act(agency, 'tapCreator', { campaign: tap, creator: 3 })
  act(harin, 'tapConsent', { campaign: tap })
  assert.ok(one("SELECT 1 FROM notices WHERE uid=2 AND kind='tap_consent'"), '요청한 MCN에게 동의 결과 알림')
  assert.equal(one('SELECT tap FROM campaigns WHERE id=?', camp)!.tap, null)
  const conflicts = dashboard(admin).tapConflicts as Row[]
  assert.ok(conflicts.some((c) => c.campaign === tap && c.creator === 3))
  // 지정 제휴가 끝나면 '연결 다시 확인'으로 TAP 조건이 적용된다
  run('UPDATE campaigns SET closed=1 WHERE id=?', camp)
  act(admin, 'tapSync', { campaign: tap })
  const c = one('SELECT tap,accepted,closed,rate FROM campaigns WHERE id=?', camp)!
  assert.equal(c.tap, tap)
  assert.equal(c.accepted, 0)
  assert.equal(c.closed, 0)
  assert.equal(c.rate, 10)
  assert.equal((dashboard(admin).tapConflicts as Row[]).filter((x) => x.campaign === tap).length, 0)
  // 원래 상태로 되돌린다(다른 테스트용)
  run('UPDATE campaigns SET tap=NULL,accepted=1,closed=0 WHERE id=?', camp)
  // 제휴 자격이 없다고 확인된 크리에이터는 직접 신청할 수 없다
  run("INSERT OR IGNORE INTO tiktok_accounts(uid,handle) VALUES(5,'yunseul')")
  run("UPDATE tiktok_accounts SET affiliate='자격 없음' WHERE uid=5")
  assert.throws(() => act(yunseul, 'tapJoin', { campaign: tap }), /제휴 자격/)
  run("UPDATE tiktok_accounts SET affiliate='확인 전' WHERE uid=5")
  act(yunseul, 'tapJoin', { campaign: tap })
})

test('주문일: 시간대 표기·한국어·유닉스 시간·일/월 순서를 읽는다', () => {
  assert.equal(orderTime('2026-11-30T16:00:00Z'), '2026-11-30 16:00:00')
  assert.equal(orderTime('2026-12-01 00:30:00 +0900'), '2026-11-30 15:30:00')
  assert.equal(orderTime('2026-11-30T23:59:59.000+09:00'), '2026-11-30 14:59:59')
  assert.equal(orderTime('2026-11-30 13:00:00 PST'), '2026-11-30 21:00:00')
  assert.equal(orderTime('2026. 12. 1. 오후 1:20:00'), '2026-12-01 04:20:00')
  assert.equal(orderTime('2026-12-01 오전 12:10'), '2026-11-30 15:10:00')
  assert.equal(orderTime('2026년 12월 1일 13시 20분'), '2026-12-01 04:20:00')
  assert.equal(orderTime('Dec 1, 2026 1:20 PM'), '2026-12-01 04:20:00')
  assert.equal(orderTime('1 Dec 2026'), '2026-11-30 15:00:00')
  assert.equal(orderTime('1764547200'), '2025-12-01 00:00:00')
  assert.equal(orderTime('03/04/2026'), '2026-03-03 15:00:00')
  assert.equal(orderTime('03/04/2026', true), '2026-04-02 15:00:00')
  assert.equal(orderTime('2026-12-01 13:20 (월)'), null)
  assert.equal(orderTime('2026/12/01 25:00'), null)
})

test('CSV: 일/월 순서는 파일 전체로 정하고, 주문일 없이 올린 주문은 다시 올리면 날짜를 바로잡는다', () => {
  run("INSERT OR IGNORE INTO tiktok_accounts(uid,handle) VALUES(3,'harin')")
  const head = '주문번호,주문일,SKU ID,크리에이터,수량,상태'
  const d1 = addDays(today(), -20),
    d2 = addDays(today(), -15)
  const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`
  // 한 줄이라도 앞자리가 12를 넘으면 일/월/연으로 읽는다
  const r = importOrders(admin, [head, `A5-D1,${dmy('2026-11-13')},A5-SKU,@harin,1,주문`, `A5-D2,${dmy('2026-11-03')},A5-SKU,@harin,1,주문`].join('\n'), 'dmy.csv', true)
  assert.deepEqual(r.results.map((x) => x.result), ['추가', '추가'])
  assert.equal(one("SELECT date(created,'+9 hours') d FROM orders WHERE external='A5-D2'")!.d, '2026-11-03')
  // 주문일 열 없이 올린 주문 → 날짜가 있는 파일을 다시 올리면 보정
  importOrders(admin, ['주문번호,SKU ID,크리에이터,수량,상태', 'A5-FIX,A5-SKU,@harin,1,주문'].join('\n'), 'nodate.csv', true)
  const again = importOrders(admin, [head, `A5-FIX,${d1} 10:00,A5-SKU,@harin,1,주문`].join('\n'), 'fix.csv', true)
  assert.equal(again.results[0].result, '갱신')
  assert.match(again.results[0].note, /주문일 보정/)
  assert.equal(one("SELECT date(created,'+9 hours') d,dated FROM orders WHERE external='A5-FIX'")!.d, d1)
  // 한 번 보정한 주문일은 다시 바꾸지 않는다
  importOrders(admin, [head, `A5-FIX,${d2} 10:00,A5-SKU,@harin,1,주문`].join('\n'), 'fix2.csv', true)
  assert.equal(one("SELECT date(created,'+9 hours') d FROM orders WHERE external='A5-FIX'")!.d, d1)
  assert.throws(() => importOrders(admin, [head, 'A5-X1,13/11/2026,A5-SKU,@harin,1,주문', 'A5-X2,11/13/2026,A5-SKU,@harin,1,주문'].join('\n'), 'mixed.csv', false), /섞여/)
})

test('소속 계약 없이 소속사만 있는 셀러의 지난 주문은 주문 당시 소속사의 관리 수수료를 쓴다', () => {
  // 윤슬(5)을 MCN 2에 소속시킨 뒤, 소속 전 날짜의 주문은 소속사가 없다
  const at = (shift: string) => one(`SELECT datetime('now','${shift}') t`)!.t as string
  run('UPDATE users SET agency=2 WHERE id=5')
  run("UPDATE agency_members SET joined=datetime('now','-5 days') WHERE creator=5 AND left_at IS NULL")
  assert.equal(memberAt(5, at('-10 days')), null, '소속 전 주문')
  assert.equal(memberAt(5, at('-1 day')), 2)
  run('UPDATE users SET agency=NULL WHERE id=5')
  // 해제 뒤에도 소속 기간 안의 주문이면 그 소속사, 해제 뒤 주문은 없음
  assert.equal(memberAt(5, at('-1 day')), 2)
  assert.equal(memberAt(5, at('+1 minute')), null)
  // CSV로 올린 소속 전 날짜 주문에는 관리 수수료가 붙지 않는다
  run("INSERT OR IGNORE INTO tiktok_accounts(uid,handle) VALUES(5,'yunseul')")
  run('UPDATE users SET agency=2 WHERE id=5')
  act(admin, 'offer', { id: product, creator: 5 })
  act(yunseul, 'accept', { campaign: one('SELECT id FROM campaigns WHERE product=? AND creator=5', product)!.id })
  importOrders(admin, ['주문번호,주문일,SKU ID,크리에이터,수량,상태', `A5-M1,${addDays(today(), -30)} 10:00,A5-SKU,@yunseul,1,주문`, `A5-M2,${today()} 00:00,A5-SKU,@yunseul,1,주문`].join('\n'), 'm.csv', true)
  const agencyOf = (ext: string) => one('SELECT i.mgmt_agency a FROM items i JOIN orders o ON o.id=i.oid WHERE o.external=?', ext)!.a
  assert.equal(agencyOf('A5-M1'), null)
})

test('카드 처리 중에 멈춘 청구는 카드사 상태를 조회해 결제 완료·결제 대기·취소로 맞춘다', async () => {
  const id = plan(harin, camp, addDays(today(), 50) + 'T20:00', '카드 방송')
  act(brand, 'liveApprove', { id })
  const g = one('SELECT * FROM charges WHERE live=?', id)!
  const real = globalThis.fetch
  let reply: Row = {}
  globalThis.fetch = (async () => new Response(JSON.stringify(reply), { status: reply.status === 'NOT_FOUND' ? 404 : 200 })) as typeof fetch
  try {
    // 승인 중 서버가 멈춤 → 카드사에 결제 완료
    run(`UPDATE charges SET status='카드 처리 중',pg='toss',pending='{"step":"confirm","paymentKey":"pk_1"}' WHERE id=?`, g.id)
    reply = { status: 'DONE', paymentKey: 'pk_1', totalAmount: g.amount + g.vat }
    assert.match(await reconcileCard(g.id), /완료/)
    assert.equal(one('SELECT status,payment_key FROM charges WHERE id=?', g.id)!.payment_key, 'pk_1')
    // 취소 중 멈춤 → 카드사에서 전액 취소됨
    run(`UPDATE charges SET status='카드 처리 중',pending='{"step":"cancel","reason":"브랜드 취소","refund":110000}' WHERE id=?`, g.id)
    reply = { status: 'CANCELED', balanceAmount: 0 }
    await reconcileCard(g.id)
    const c = one('SELECT status,refund,cancelled_at FROM charges WHERE id=?', g.id)!
    assert.equal(c.status, '환불 완료')
    assert.equal(c.refund, g.amount + g.vat)
    assert.ok(c.cancelled_at)
    assert.equal(one('SELECT brand_ok FROM lives WHERE id=?', id)!.brand_ok, -1)
    // 결제가 없으면 결제 대기로
    act(harin, 'live', { id, campaign: camp, title: '카드 방송', at: addDays(today(), 51) + 'T20:00', status: '방송 예정', image: '/img/hero-m.webp', priority: 1 })
    act(brand, 'liveApprove', { id })
    const g2 = one("SELECT id FROM charges WHERE live=? AND status='결제 대기'", id)!.id
    run(`UPDATE charges SET status='카드 처리 중',pg='toss',pending='{"step":"confirm"}' WHERE id=?`, g2)
    reply = { status: 'NOT_FOUND' }
    await reconcileCard(g2)
    assert.equal(one('SELECT status FROM charges WHERE id=?', g2)!.status, '결제 대기')
    // 카드사에 물을 수 없으면 잠금 유지
    run(`UPDATE charges SET status='카드 처리 중' WHERE id=?`, g2)
    globalThis.fetch = (async () => { throw new Error('network') }) as typeof fetch
    assert.match(await reconcileCard(g2), /확인하지 못했습니다/)
    assert.equal(one('SELECT status FROM charges WHERE id=?', g2)!.status, '카드 처리 중')
  } finally {
    globalThis.fetch = real
  }
})

test('쓰이지 않는 업로드 이미지는 하루가 지나면 정리하고, 쓰이는 이미지와 새 이미지는 남긴다', async () => {
  const { writeFileSync, existsSync, utimesSync } = await import('node:fs')
  const { sweepUploads } = await import('../server/uploads.ts')
  const { folder } = await import('../server/db.ts')
  const up = folder + '/uploads/'
  for (const f of ['used1.webp', 'orphan1.webp', 'fresh1.webp']) writeFileSync(up + f, 'x')
  const old = (Date.now() - 2 * 86400000) / 1000
  utimesSync(up + 'used1.webp', old, old)
  utimesSync(up + 'orphan1.webp', old, old)
  run("UPDATE products SET image='/uploads/used1.webp' WHERE id=?", product)
  assert.equal(sweepUploads(), 1)
  assert.ok(existsSync(up + 'used1.webp'))
  assert.ok(existsSync(up + 'fresh1.webp'))
  assert.ok(!existsSync(up + 'orphan1.webp'))
})
