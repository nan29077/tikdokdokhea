// 8차 점검 반영: 탈퇴 뒤 남는 연결 정리, 없는 날짜 차단, 제안·초대 거절, 조건 변경 알림, 소속사 몫과 CSV 보호
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
import { waitForServer } from './waitForServer.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/audit8-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, run } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const { addDays, today, importCap } = await import('../server/cap.ts')
const { dropEndedLives } = await import('../server/billing.ts')
const { importOrders } = await import('../server/partner.ts')
const { draftStatements } = await import('../server/tax.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const [admin, agency, harin, brand, yunseul] = [1, 2, 3, 4, 5].map(user)
const act = (u: Row, a: string, b: Row) =>
  transaction(() => {
    const r = change(u, a, b)
    dropEndedLives(u.id)
    return r
  })
const image = '/img/hero-m.webp'
const lastNotice = (uid: number, kind: string) => one('SELECT * FROM notices WHERE uid=? AND kind=? ORDER BY id DESC LIMIT 1', uid, kind)

let n = 0
function makeProduct(extra: Row = {}) {
  const name = '8차 상품 ' + ++n
  act(brand, 'product', { name, info: '설명', external: 'A8-' + n, ...extra })
  const id = one('SELECT id FROM products WHERE name=?', name)!.id as number
  act(admin, 'review', { id, status: '승인', visible: true })
  act(admin, 'sku', { product: id, name: '기본', stock: 50, cost: 1000, price: 10000, rate: 10, external: 'A8-SKU' + n })
  return id
}
const camp = (product: number, creator: number) => one('SELECT * FROM campaigns WHERE product=? AND creator=?', product, creator)!
const fixed = { pricing: '고정비형', fixed_fee: 100000 }
const plan = (c: number, title: string, at = addDays(today(), 10) + 'T20:00') => {
  act(admin, 'live', { campaign: c, title, at, status: '방송 예정', image, priority: 1 })
  return one('SELECT * FROM lives WHERE title=?', title)!
}
const leave = (id: number) => transaction(() => {
  run("UPDATE users SET role='left',agency=NULL WHERE id=?", id)
  dropEndedLives(id)
})

test('없는 날짜·시각으로는 방송을 편성할 수 없다', () => {
  const p = makeProduct()
  act(admin, 'offer', { id: p, creator: 3 })
  act(harin, 'accept', { campaign: camp(p, 3).id })
  for (const at of ['2027-13-45T20:00', '2027-02-30T20:00', '2027-02-10T25:00'])
    assert.throws(() => plan(camp(p, 3).id, '없는 날짜', at))
  assert.ok(plan(camp(p, 3).id, '있는 날짜'))
})

test('크리에이터는 수락 전 제안을 거절할 수 있고 관리자가 다시 열 수 있다', () => {
  const p = makeProduct()
  act(admin, 'offer', { id: p, creator: 3 })
  const id = camp(p, 3).id
  assert.throws(() => act(yunseul, 'offerDecline', { campaign: id }))
  act(harin, 'offerDecline', { campaign: id, note: '일정이 맞지 않아요' })
  assert.deepEqual([camp(p, 3).closed, camp(p, 3).declined], [1, 1])
  for (const uid of [1, 4]) assert.match(lastNotice(uid, 'offer_declined')!.body, /일정이 맞지 않아요/)
  assert.throws(() => act(harin, 'accept', { campaign: id }), /종료/)
  const terms = { id, rate: 15, starts: '', ends: '', format: '영상+LIVE', sample_rule: '무료 샘플' }
  act(admin, 'offerTerms', terms)
  assert.deepEqual([camp(p, 3).closed, camp(p, 3).declined], [0, 0])
  assert.match(lastNotice(3, 'offer_changed')!.body, /재개/)
  act(harin, 'accept', { campaign: id })
  assert.throws(() => act(harin, 'offerDecline', { campaign: id }), /수락하지 않은/)
  // 수락한 제휴의 조건을 바꾸면 양쪽에 알리고, 그대로 저장하면 알리지 않는다
  act(admin, 'offerTerms', { ...terms, rate: 20 })
  for (const uid of [3, 4]) assert.match(lastNotice(uid, 'offer_changed')!.body, /조건 변경/)
  const before = lastNotice(3, 'offer_changed')!.id
  act(admin, 'offerTerms', { ...terms, rate: 20 })
  assert.equal(lastNotice(3, 'offer_changed')!.id, before)
})

test('소속 초대는 알림이 가고 거절할 수 있으며, 관리자가 거절 기록을 지우면 다시 초대할 수 있다', () => {
  run('UPDATE users SET agency=NULL,visible=1 WHERE id=5')
  run('DELETE FROM invites WHERE creator=5')
  act(agency, 'invite', { id: 5 })
  assert.ok(lastNotice(5, 'invite'))
  const invite = () => one('SELECT * FROM invites WHERE agency=2 AND creator=5')
  assert.throws(() => act(harin, 'inviteDecline', { id: invite()!.id }))
  act(user(5), 'inviteDecline', { id: invite()!.id })
  assert.equal(invite()!.status, '거절')
  assert.match(lastNotice(2, 'invite_result')!.body, /거절/)
  assert.throws(() => act(user(5), 'join', { id: invite()!.id }))
  assert.throws(() => act(agency, 'cancelInvite', { id: invite()!.id }))
  act(admin, 'cancelInvite', { id: invite()!.id })
  act(agency, 'invite', { id: 5 })
})

test('취소 전에 사유별 환불 금액을 보여 주고, 크리에이터에게는 보내지 않는다', () => {
  const p = makeProduct(fixed)
  act(admin, 'offer', { id: p, creator: 3 })
  act(harin, 'accept', { campaign: camp(p, 3).id })
  const live = plan(camp(p, 3).id, '환불 미리보기')
  act(brand, 'liveApprove', { id: live.id })
  const charge = () => one('SELECT * FROM charges WHERE live=?', live.id)!
  act(admin, 'chargeConfirm', { id: charge().id })
  const seen = (u: Row) => dashboard(u).charges.find((g: Row) => g.id === charge().id)!
  assert.equal(seen(admin).refundPreview['운영 사정 취소'], 110000)
  assert.deepEqual(Object.keys(seen(brand).refundPreview), ['브랜드 취소'])
  assert.equal(seen(harin).refundPreview, undefined)
  // 실제 취소 금액이 미리보기와 같다
  const expected = seen(brand).refundPreview['브랜드 취소']
  act(brand, 'chargeCancel', { id: charge().id, reason: '브랜드 취소' })
  assert.equal(charge().refund, expected)
})

test('소속사는 다른 소속사가 기록한 CAP 정산을 CSV로 덮어쓸 수 없다', () => {
  run("INSERT OR IGNORE INTO tiktok_accounts(uid,handle) VALUES(3,'harin8')")
  const handle = one('SELECT handle FROM tiktok_accounts WHERE uid=3')!.handle
  const other = run("INSERT INTO users(name,role) VALUES('다른 MCN','agency')")
  run("INSERT INTO cap_settlements(agency,creator,order_ext,month,amount) VALUES(?,3,'CAP-8',?,5000)", other, today().slice(0, 7))
  run("INSERT INTO agency_links(agency,creator,starts,expires,fee,status,responded) VALUES(2,3,?,?,10,'연결',?)", addDays(today(), -60), addDays(today(), 300), addDays(today(), -60))
  const table = [['주문번호', '크리에이터 아이디', '정산 금액'], ['CAP-8', '@' + handle, '1']]
  const skipped = importCap(agency, table, 'a.csv', true).results[0]
  assert.equal(skipped.result, '건너뜀')
  assert.match(skipped.note, /다른 소속사/)
  assert.equal(one("SELECT amount FROM cap_settlements WHERE order_ext='CAP-8'")!.amount, 5000)
  assert.equal(importCap(admin, table, 'a.csv', true).results[0].result, '갱신')
})

test('탈퇴한 크리에이터: 제휴·TAP 참여가 끝나고 신청 정보가 지워지며, 기존 주문은 CSV로 계속 갱신된다', () => {
  const p = makeProduct()
  act(admin, 'offer', { id: p, creator: 5 })
  act(yunseul, 'accept', { campaign: camp(p, 5).id })
  const handle = 'yunseul8'
  run('DELETE FROM tiktok_accounts WHERE uid=5')
  run('INSERT INTO tiktok_accounts(uid,handle) VALUES(5,?)', handle)
  const csv = (status: string, amount = '') =>
    `주문번호,SKU ID,상품 ID,크리에이터,수량,주문 상태,확정 수수료\nLEFT-8,A8-SKU${n},A8-${n},@${handle},1,${status},${amount}`
  const added = importOrders(admin, csv('주문'), 'a.csv', true).results[0]
  assert.equal(added.result, '추가', added.note)
  const tap = run("INSERT INTO tap_campaigns(name,share,status) VALUES('8차 TAP',50,'진행')")
  run("INSERT INTO tap_products(campaign,product,rate,status) VALUES(?,?,20,'승인')", tap, p)
  run("INSERT INTO tap_creators(campaign,creator,status) VALUES(?,5,'참여')", tap)
  run("INSERT INTO requests(kind,uid,contact,detail,status) VALUES('creator',5,'010-0000-0000',?,'승인')", JSON.stringify({ handle }))
  run('DELETE FROM tiktok_accounts WHERE uid=5')
  leave(5)
  assert.equal(one('SELECT count(*) n FROM campaigns WHERE creator=5 AND closed=0')!.n, 0)
  assert.equal(one('SELECT count(*) n FROM tap_creators WHERE creator=5')!.n, 0)
  act(admin, 'tapSync', { campaign: tap })
  assert.equal(one('SELECT count(*) n FROM campaigns WHERE creator=5 AND closed=0')!.n, 0)
  assert.equal(one("SELECT count(*) n FROM requests WHERE uid=5 AND kind<>'문의' AND (contact<>'' OR detail<>'{}')")!.n, 0)
  const updated = importOrders(admin, csv('배송 완료', '900'), 'a.csv', true).results[0]
  assert.equal(updated.result, '갱신', updated.note)
  assert.equal(one("SELECT i.actual FROM items i JOIN orders o ON o.id=i.oid WHERE o.external='LEFT-8'")!.actual, 900)
})

test('탈퇴한 소속사의 관리 수수료 몫도 명세서에 남고, 지급 정보가 없으면 확정하지 않는다', () => {
  const month = today().slice(0, 7)
  const item = one("SELECT i.id FROM items i JOIN orders o ON o.id=i.oid WHERE o.external='LEFT-8'")!.id
  const mcn = run("INSERT INTO users(name,role) VALUES('탈퇴할 MCN','agency')")
  run("UPDATE items SET payment='별도 계약',actual=10000,mgmt_agency=?,mgmt_rate=10,platform_rate=0 WHERE id=?", mcn, item)
  run("INSERT INTO settlement_log(item,amount,method) VALUES(?,10000,'별도 계약')", item)
  const share = () => draftStatements(month, mcn)[0]
  assert.equal(share().gross, 1000)
  leave(mcn)
  assert.equal(share().gross, 1000)
  assert.equal(dashboard(admin).statements.find((s: Row) => s.uid === mcn)!.needsProfile, true)
  act(admin, 'statementConfirm', { month, force: true })
  assert.ok(!one('SELECT 1 FROM statements WHERE uid=?', mcn))
})

test('브랜드 탈퇴: 환불 대기·결제한 예정 방송이 있으면 막고, 탈퇴하면 제휴와 TAP 상품이 끝난다', async () => {
  const p = makeProduct(fixed)
  act(admin, 'offer', { id: p, creator: 3 })
  act(harin, 'accept', { campaign: camp(p, 3).id })
  const live = plan(camp(p, 3).id, '브랜드 탈퇴 방송')
  act(brand, 'liveApprove', { id: live.id })
  run("UPDATE charges SET status='결제 완료',method='계좌 이체' WHERE live=?", live.id)
  const port = 13208
  const origin = 'http://localhost:' + port
  const server = spawn(process.execPath, ['server/index.ts', '--dev'], {
    env: { ...process.env, PORT: String(port), ORIGIN: origin },
    stdio: 'ignore',
  })
  try {
    await waitForServer(server, origin)
    const post = (path: string, body: Row, cookie = '') =>
      fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: cookie }, body: JSON.stringify(body) })
    const login = await post('/api/demo', { uid: 4 })
    const cookie = login.headers.getSetCookie().findLast((c) => c.startsWith('sid='))!.split(';')[0]
    // 사진 업로드: 검사값만 어긋난 PNG는 받고, 잘린 사진은 이유와 함께 거부한다
    const upload = async (body: Buffer, type: string) => {
      const r = await fetch(origin + '/api/upload', { method: 'POST', headers: { 'Content-Type': type, Origin: origin, Cookie: cookie }, body: new Uint8Array(body) })
      return [r.status, await r.json()] as const
    }
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==', 'base64')
    assert.match((await upload(png, 'image/png'))[1].url, /^\/uploads\//)
    const webp = readFileSync('web/public/img/hero-m.webp')
    const cut = await upload(webp.subarray(0, webp.length / 2), 'image/webp')
    assert.equal(cut[0], 400)
    assert.match(cut[1].error, /이미지/)
    const tryLeave = async () => {
      const r = await post('/api/leave', { confirm: '탈퇴' }, cookie)
      return [r.status, (await r.json()).error || ''] as const
    }
    const only = (status: string) => run("UPDATE charges SET status=CASE WHEN live=? THEN ? ELSE '취소' END WHERE brand=4", live.id, status)
    only('환불 대기')
    assert.match((await tryLeave())[1], /환불이 끝나지 않은/)
    only('결제 완료')
    assert.match((await tryLeave())[1], /예정 방송/)
  } finally {
    server.kill()
  }
  // 예전에 막지 않고 탈퇴한 브랜드도 정리되고, 결제한 예정 방송은 브랜드 취소 규칙으로 환불 대기가 된다
  leave(4)
  assert.equal(one('SELECT count(*) n FROM campaigns c JOIN products p ON p.id=c.product WHERE p.brand=4 AND c.closed=0')!.n, 0)
  assert.equal(one("SELECT count(*) n FROM tap_products t JOIN products p ON p.id=t.product WHERE p.brand=4 AND t.status<>'반려'")!.n, 0)
  const g = one('SELECT * FROM charges WHERE live=?', live.id)!
  assert.equal(g.status, '환불 대기')
  assert.equal(g.refund_reason, '브랜드 취소')
  assert.match(one('SELECT brand_note FROM lives WHERE id=?', live.id)!.brand_note, /브랜드 탈퇴/)
})
