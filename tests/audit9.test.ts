// 9차 점검 반영: 재취소·브랜드 직접 환불 제한, 재승인 청구의 정산 월, 계정 변경 시 자격 재확인, 재초대, 소속 계약 충돌, 끝난 TAP 캠페인
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/audit9-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, run } = await import('../server/db.ts')
const { change, dashboard, publicData } = await import('../server/commerce.ts')
const { addDays, today } = await import('../server/cap.ts')
const { dropEndedLives } = await import('../server/billing.ts')
const { draftStatements } = await import('../server/tax.ts')
const { saveVerified } = await import('../server/tiktok.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const [admin, agency, harin, brand] = [1, 2, 3, 4].map(user)
const act = (u: Row, a: string, b: Row) =>
  transaction(() => {
    const r = change(u, a, b)
    dropEndedLives(u.id)
    return r
  })
const image = '/img/hero-m.webp'
const reason = '브랜드 취소'

let n = 0
/** 하린과 수락까지 끝난 고정비형 제휴 */
function fixedCampaign() {
  const name = '9차 상품 ' + ++n
  act(brand, 'product', { name, info: '설명', external: 'A9-' + n, pricing: '고정비형', fixed_fee: 100000 })
  const product = one('SELECT id FROM products WHERE name=?', name)!.id as number
  act(admin, 'review', { id: product, status: '승인', visible: true })
  act(admin, 'sku', { product, name: '기본', stock: 50, cost: 1000, price: 10000, rate: 10, external: 'A9-SKU' + n })
  act(admin, 'offer', { id: product, creator: 3 })
  const id = one('SELECT id FROM campaigns WHERE product=? AND creator=3', product)!.id as number
  act(harin, 'accept', { campaign: id })
  return { id, product }
}
/** 편성·승인·입금 확인까지 끝난 방송 */
function paidLive(campaign: number, days: number) {
  const title = '9차 방송 ' + ++n
  act(admin, 'live', { campaign, title, at: addDays(today(), days) + 'T23:59', status: '방송 예정', image, priority: 1 })
  const live = one('SELECT id,title FROM lives WHERE title=?', title)!
  act(brand, 'liveApprove', { id: live.id })
  const g = one('SELECT id FROM charges WHERE live=? ORDER BY id DESC', live.id)!.id as number
  act(admin, 'chargeConfirm', { id: g })
  return { live: live.id as number, title: live.title as string, g }
}
const charge = (id: number) => one('SELECT * FROM charges WHERE id=?', id)!
const seen = (u: Row, id: number) => (dashboard(u).charges as Row[]).find((g) => g.id === id)!

test('환불 없이 취소한 청구는 방송을 옮긴 뒤 다시 취소해 환불받을 수 없고, 크리에이터는 일정을 다시 낼 수 있다', () => {
  const c = fixedCampaign()
  const { live, title, g } = paidLive(c.id, 0)
  act(brand, 'chargeCancel', { id: g, reason })
  assert.equal(charge(g).status, '결제 완료')
  assert.ok(charge(g).cancelled_at)
  act(harin, 'live', { id: live, campaign: c.id, title, at: addDays(today(), 20) + 'T20:00', status: '방송 예정', image, priority: 1 })
  assert.throws(() => act(brand, 'chargeCancel', { id: g, reason }), /이미 취소/)
  assert.throws(() => act(admin, 'chargeCancel', { id: g, reason: '운영 사정 취소' }), /이미 취소/)
  act(brand, 'liveApprove', { id: live })
  assert.equal(one('SELECT count(*) n FROM charges WHERE live=?', live)!.n, 2)

  // 새 청구로 방송이 끝나도 이전 청구 몫은 취소한 달에 남는다
  const month = today().slice(0, 7)
  const amount = () =>
    draftStatements(month, undefined, false).find((s) => s.uid === 3)?.lines.filter((l: Row) => l.label === '고정비 방송 정산' && l.detail.includes(title)).length
  assert.equal(amount(), 1)
  run("UPDATE lives SET status='종료',at='2020-01-05T20:00' WHERE id=?", live)
  assert.equal(amount(), 1)
  assert.equal(draftStatements('2020-01', undefined, false).some((s) => s.uid === 3), false)
  run("UPDATE lives SET status='노쇼' WHERE id=?", live)
  assert.equal(amount(), 1)
})

test('방송과 무관하거나 이미 진행한 방송의 결제 완료 청구는 브랜드가 직접 취소할 수 없고 관리자는 할 수 있다', () => {
  const c = fixedCampaign()
  const { live, g } = paidLive(c.id, 10)
  assert.equal(seen(brand, g).refundPreview[reason], 110000)
  for (const status of ['방송 중', '종료', '노쇼']) {
    run('UPDATE lives SET status=? WHERE id=?', status, live)
    assert.throws(() => act(brand, 'chargeCancel', { id: g, reason }), /상담팀/)
  }
  assert.match(seen(brand, g).cancelBlock, /상담팀/)
  assert.equal(seen(brand, g).refundPreview, undefined)
  assert.equal(seen(admin, g).cancelBlock, undefined)
  assert.equal(seen(admin, g).refundPreview['운영 사정 취소'], 110000)
  act(admin, 'chargeCancel', { id: g, reason: '운영 사정 취소' })
  assert.equal(charge(g).status, '환불 대기')

  act(admin, 'chargeCreate', { campaign: c.id, amount: 50000 })
  const free = one('SELECT id FROM charges WHERE campaign=? AND live IS NULL ORDER BY id DESC', c.id)!.id
  act(admin, 'chargeConfirm', { id: free })
  assert.throws(() => act(brand, 'chargeCancel', { id: free, reason }), /방송과 무관한/)
})

test('틱톡 아이디를 다른 계정으로 바꾸면 확인된 팔로워와 제휴 자격을 다시 확인받는다', () => {
  saveVerified(3, 'first.seller', '하린')
  run("UPDATE tiktok_accounts SET followers=90000,followers_checked=1,affiliate='자격 있음',authorized=1 WHERE uid=3")
  saveVerified(3, 'first.seller', '하린')
  const account = () => one('SELECT followers_checked,affiliate,authorized FROM tiktok_accounts WHERE uid=3')!
  assert.deepEqual({ ...account() }, { followers_checked: 1, affiliate: '자격 있음', authorized: 1 })
  saveVerified(3, 'other.seller', '하린')
  assert.deepEqual({ ...account() }, { followers_checked: 0, affiliate: '확인 전', authorized: 0 })
})

test('소속이 해제된 크리에이터는 다시 초대할 수 있고, 다른 소속 계약이 있으면 수락할 수 없다', () => {
  run('UPDATE users SET agency=NULL,visible=1 WHERE id=5')
  run('DELETE FROM agency_links WHERE creator=5')
  run("INSERT INTO invites(agency,creator,status) VALUES(2,5,'해제') ON CONFLICT(agency,creator) DO UPDATE SET status='해제'")
  assert.ok((dashboard(agency).candidates as Row[]).some((c) => c.id === 5))
  act(agency, 'invite', { id: 5 })
  assert.throws(() => act(agency, 'invite', { id: 5 }), /이미 초대/)
  assert.ok(!(dashboard(agency).candidates as Row[]).some((c) => c.id === 5))
  const invite = one('SELECT * FROM invites WHERE agency=2 AND creator=5')!
  assert.equal(invite.status, '초대')

  // 직속 계약이 연결된 상태에서는 MCN 초대를 수락할 수 없다
  act(admin, 'linkRequest', { creator: 5, expires: addDays(today(), 20), fee: 10 })
  const direct = one('SELECT id FROM agency_links WHERE creator=5 ORDER BY id DESC')!.id
  act(user(5), 'linkRespond', { id: direct, accept: true, agree: true })
  assert.throws(() => act(user(5), 'join', { id: invite.id }), /다른 소속 계약/)
  act(user(5), 'linkEnd', { id: direct })

  // 요청을 받은 뒤 MCN에 들어갔으면 직속 계약은 수락할 수 없고 거절은 된다
  act(admin, 'linkRequest', { creator: 5, expires: addDays(today(), 20), fee: 10 })
  const later = one('SELECT id FROM agency_links WHERE creator=5 ORDER BY id DESC')!.id
  act(user(5), 'join', { id: invite.id })
  assert.throws(() => act(user(5), 'linkRespond', { id: later, accept: true, agree: true }), /다른 MCN에 소속/)
  act(user(5), 'linkRespond', { id: later, accept: false })
  assert.equal(one('SELECT status FROM agency_links WHERE id=?', later)!.status, '거절')
})

test('종료일이 지난 TAP 캠페인은 새 상품·참여를 받지 않고, 거절했던 제휴를 다시 열면 거절 표시가 풀린다', () => {
  const c = fixedCampaign()
  run('UPDATE campaigns SET closed=1,declined=1,accepted=0 WHERE id=?', c.id)
  const base = { name: '9차 TAP', starts: addDays(today(), -10), ends: addDays(today(), 10), share: 70, status: '진행' }
  act(admin, 'tapCampaign', base)
  const tap = one("SELECT id FROM tap_campaigns WHERE name='9차 TAP'")!.id
  act(admin, 'tapProduct', { campaign: tap, product: c.product, rate: 20 })
  act(admin, 'tapCreator', { campaign: tap, creator: 3 })
  act(harin, 'tapConsent', { campaign: tap, accept: true })
  const linked = one('SELECT tap,declined,closed FROM campaigns WHERE id=?', c.id)!
  assert.deepEqual({ ...linked }, { tap, declined: 0, closed: 0 })

  act(admin, 'tapCreator', { campaign: tap, creator: 5 })
  act(admin, 'tapCampaign', { ...base, id: tap, ends: addDays(today(), -1) })
  assert.throws(() => act(user(5), 'tapConsent', { campaign: tap, accept: true }), /종료된 캠페인/)
  act(user(5), 'tapConsent', { campaign: tap, accept: false })
  assert.throws(() => act(user(5), 'tapJoin', { campaign: tap }), /진행 중인 캠페인/)
  assert.throws(() => act(admin, 'tapCreator', { campaign: tap, creator: 5 }), /종료된 캠페인/)
  assert.throws(() => act(admin, 'tapProduct', { campaign: tap, product: c.product, rate: 20 }), /진행 중인 캠페인/)
})

test('보완 요청 안내는 신청자 화면에 전달된다', () => {
  const uid = run("INSERT INTO users(name,role) VALUES('보완 신청자','guest')")
  const id = run("INSERT INTO requests(kind,uid,contact,detail) VALUES('brand',?,'010','{}')", uid)
  act(admin, 'request', { id, status: '보완 요청', note: '사업자등록증을 다시 보내 주세요.' })
  assert.deepEqual({ ...(publicData(user(Number(uid))).user!.application as Row) }, { kind: 'brand', status: '보완 요청', note: '사업자등록증을 다시 보내 주세요.' })
})
