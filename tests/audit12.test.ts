// 12차 점검 반영: 고정비 지급 기록 일원화, 하이라이트·정산 방식 변경 승인, TAP 조건 변경 심사, 오래된 달 명세서, 알림·소속·제휴 보완
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/audit12-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, rows, run } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const { addDays, today } = await import('../server/cap.ts')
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
  const name = '12차 상품 ' + ++n
  act(brand, 'product', { name, info: '설명', external: 'D-' + n, pricing, fixed_fee: pricing === '커미션형' ? '' : 100000 })
  const id = one('SELECT id FROM products WHERE name=?', name)!.id as number
  if (approve) act(admin, 'review', { id, status: '승인', visible: true })
  return { id, name }
}
function campaign(pricing = '커미션형') {
  const p = product(pricing)
  act(admin, 'sku', { product: p.id, name: '기본', stock: 50, cost: 1000, price: 10000, rate: 10, external: 'D-SKU' + n })
  act(admin, 'offer', { id: p.id, creator: 3 })
  const id = one('SELECT id FROM campaigns WHERE product=? AND creator=3', p.id)!.id as number
  act(harin, 'accept', { campaign: id })
  return { id, product: p.id, name: p.name }
}
const plan = (u: Row, c: number, extra: Row = {}) => {
  const title = extra.title || '12차 방송 ' + ++n
  act(u, 'live', { campaign: c, title, at: addDays(today(), 10) + 'T20:00', status: '방송 예정', image, priority: 1, ...extra })
  return one('SELECT * FROM lives WHERE title=?', title)!
}

const live = (id: number) => one('SELECT status,visible,brand_ok FROM lives WHERE id=?', id)!
const charges = (l: number) => rows('SELECT * FROM charges WHERE live=?', l)
const terms = { rate: 10, starts: '', ends: '', format: '영상+LIVE', sample_rule: '무료 샘플' }
/** 고정비 방송을 편성·승인·입금 확인까지 진행합니다. */
function paidLive(u: Row = harin) {
  const c = campaign('고정비형')
  const l = plan(admin, c.id)
  act(brand, 'liveApprove', { id: l.id, approve: true })
  const g = charges(l.id)[0]
  act(brand, 'chargeTransfer', { id: g.id, depositor: '로지랩' })
  act(admin, 'chargeConfirm', { id: g.id })
  return { c, l, g: g.id as number, u }
}
const endLive = (l: number, day: string) => {
  // 매달 1일에 돌려도 이미 지난 시각이 되도록 0시로 둡니다.
  run("UPDATE lives SET at=?,status='방송 예정' WHERE id=?", day + 'T00:00', l)
  act(admin, 'liveClose', { id: l, result: '종료' })
}

test('고정비 지급은 정산 명세서 한 곳에서만 기록하고, 예전 지급 기록은 두 번 지급되지 않는다', () => {
  const { l, g, c } = paidLive()
  assert.throws(() => act(admin, 'creatorPaid', { id: g }), /명세서/)
  endLive(l.id, today().slice(0, 7) + '-01')
  const line = () => dashboard(admin).statements.find((s: Row) => s.uid === 3 && s.month === today().slice(0, 7))?.lines.find((x: Row) => x.detail.startsWith(c.name))
  assert.equal(line().reference, undefined)
  // 예전에 고정비 화면에서 지급 완료로 기록한 청구(이전 버전에서 넘어온 상태)
  run('UPDATE charges SET creator_paid=CURRENT_TIMESTAMP,paid_outside=1 WHERE id=?', g)
  assert.equal(line().reference, true)
  act(admin, 'creatorPaid', { id: g })
  assert.equal(line().reference, undefined)
  act(admin, 'statementConfirm', { month: today().slice(0, 7), uid: 3, force: true })
  assert.deepEqual(dashboard(admin).charges.find((x: Row) => x.id === g)!.payout, { month: today().slice(0, 7), status: '확정' })
  const seen = dashboard(brand).charges.find((x: Row) => x.id === g)!
  assert.equal('payout' in seen, false)
  for (const u of [harin, brand]) for (const x of dashboard(u).charges) assert.equal('pending' in x || 'locked_at' in x, false)
  assert.equal('pending' in dashboard(admin).charges[0], true)
})

test('하이라이트를 방송 예정으로 바꾸면 관리자·크리에이터 모두 브랜드 승인부터 받는다', () => {
  const c = campaign('고정비형')
  for (const u of [admin, harin]) {
    const l = plan(u, c.id, { status: '하이라이트' })
    const before = notices(4, 'live_approval', c.name).length
    if (u === admin) assert.throws(() => act(u, 'live', { ...l, status: '방송 예정', visible: true }), /승인한 뒤 공개/)
    act(u, 'live', { ...l, status: '방송 예정', visible: false })
    assert.deepEqual([live(l.id).brand_ok, charges(l.id).length], [0, 0])
    assert.equal(notices(4, 'live_approval', c.name).length, before + 1)
    act(brand, 'liveApprove', { id: l.id, approve: true })
    assert.equal(charges(l.id).length, 1)
    // 제목만 고치면 승인과 청구가 그대로입니다.
    act(admin, 'live', { ...l, status: '방송 예정', title: l.title + ' 수정', visible: true })
    assert.deepEqual([live(l.id).brand_ok, live(l.id).visible, charges(l.id).length], [1, 1, 1])
  }
  const l = plan(admin, c.id, { status: '하이라이트' })
  act(admin, 'live', { ...l, status: '종료' })
  assert.equal(charges(l.id).length, 0)
  // 커미션형은 승인 없이 그대로 바꿀 수 있습니다.
  const free = campaign()
  const h = plan(admin, free.id, { status: '하이라이트' })
  act(admin, 'live', { ...h, status: '방송 예정', visible: true })
  assert.deepEqual([live(h.id).visible, charges(h.id).length], [1, 0])
})

test('커미션형에서 고정비형으로 바꾸면 이미 공개된 방송도 내리고 승인을 요청한다', () => {
  const c = campaign()
  const shown = plan(harin, c.id)
  const hidden = plan(harin, c.id)
  act(admin, 'live', { ...shown, visible: true })
  act(admin, 'offerTerms', { id: c.id, ...terms, pricing: '고정비형', fixed_fee: 100000 })
  assert.deepEqual([live(shown.id).visible, live(shown.id).brand_ok], [0, 0])
  assert.equal(notices(4, 'live_approval', c.name).length, 2)
  // 고정비 방식 그대로 다른 조건만 고치면 같은 승인 요청을 다시 보내지 않습니다.
  act(admin, 'offerTerms', { id: c.id, ...terms, rate: 12 })
  assert.equal(notices(4, 'live_approval', c.name).length, 2)
  act(brand, 'liveApprove', { id: hidden.id, approve: true })
  assert.equal(charges(hidden.id).length, 1)
})

test('승인된 TAP 상품의 조건 변경은 심사 뒤에 적용하고, 그동안 제휴·방송·청구는 유지한다', () => {
  act(admin, 'tapCampaign', { name: '12차 TAP', share: 70, status: '진행', starts: '', ends: '' })
  const t = one("SELECT id FROM tap_campaigns WHERE name='12차 TAP'")!.id
  const p = product('고정비형')
  act(admin, 'sku', { product: p.id, name: '기본', stock: 50, cost: 1000, price: 10000, rate: 10, external: 'D-T' })
  act(brand, 'tapProduct', { campaign: t, product: p.id, rate: 20, samples: 1 })
  const tp = () => one('SELECT * FROM tap_products WHERE campaign=? AND product=?', t, p.id)!
  // 심사 전에는 바로 고칩니다.
  act(brand, 'tapProduct', { campaign: t, product: p.id, rate: 22, samples: 1 })
  assert.deepEqual([tp().rate, tp().status, tp().next_rate], [22, '심사', null])
  act(admin, 'tapReview', { id: tp().id, status: '승인' })
  run("INSERT OR REPLACE INTO tiktok_accounts(uid,handle) VALUES(5,'yunseul12')")
  act(yun, 'tapJoin', { campaign: t })
  act(admin, 'tapCreator', { campaign: t, creator: 5 })
  assert.equal(notices(5, 'tap_result', '12차 TAP').length, 1)
  const c = () => one('SELECT * FROM campaigns WHERE tap=?', t)!
  act(yun, 'accept', { campaign: c().id })
  const l = plan(admin, c().id)
  act(brand, 'liveApprove', { id: l.id, approve: true })
  act(admin, 'live', { ...l, visible: true })
  assert.throws(() => act(brand, 'tapProduct', { campaign: t, product: p.id, rate: 22, samples: 1 }), /같은 조건/)
  const same = () => assert.deepEqual([c().closed, c().accepted, c().rate, live(l.id).visible, charges(l.id)[0].status], [0, 1, 15.4, 1, '결제 대기'])
  act(brand, 'tapProduct', { campaign: t, product: p.id, rate: 30, samples: 2 })
  same()
  assert.equal(notices(1, 'admin_todo', '조건 변경').length, 1)
  assert.equal(dashboard(brand).tapProducts.find((x: Row) => x.id === tp().id)!.next_rate, 30)
  for (const u of [yun, agency]) assert.equal(dashboard(u).tapProducts.some((x: Row) => 'next_rate' in x), false)
  assert.throws(() => act(brand, 'tapChangeReview', { id: tp().id, approve: true }))
  act(admin, 'tapChangeReview', { id: tp().id, approve: false })
  same()
  act(brand, 'tapProduct', { campaign: t, product: p.id, rate: 30, samples: 2 })
  act(admin, 'tapChangeReview', { id: tp().id, approve: true })
  assert.deepEqual([tp().rate, tp().samples, tp().next_rate, c().rate, c().closed, live(l.id).visible, charges(l.id)[0].status], [30, 2, null, 21, 0, 1, '결제 대기'])
  assert.equal(notices(5, 'offer_changed', '조건 변경').length, 1)
})

test('에이전시가 처리한 정산 이상 알림은 관리자에게 남고, 이의 제기는 관리자에게 알린다', () => {
  run("INSERT INTO agency_payouts(month,agency,creator,amount) VALUES('2026-11',2,3,12345)")
  act(agency, 'feeDispute', { agency: 2, creator: 3, month: '2026-11', dispute: '금액이 다릅니다' })
  assert.equal(notices(1, 'admin_todo', '금액이 다릅니다').length, 1)
  const has = (u: Row, k: string) => dashboard(u).anomalies.some((a: Row) => a.key === k)
  const keys = dashboard(agency).anomalies.map((a: Row) => a.key)
  assert.ok(keys.length >= 2)
  act(agency, 'anomalyDone', { key: keys[0] })
  assert.deepEqual([has(agency, keys[0]), has(admin, keys[0])], [false, true])
  act(admin, 'anomalyDone', { key: keys[0] })
  act(admin, 'anomalyDone', { key: keys[1] })
  assert.deepEqual([has(admin, keys[0]), has(admin, keys[1]), has(agency, keys[1])], [false, false, false])
})

test('오래된 방송을 늦게 종료해도 그 달 정산 명세서가 나오고 확정할 수 있다', () => {
  const { l, g, c } = paidLive()
  const day = addDays(today(), -240)
  const month = day.slice(0, 7)
  run('UPDATE charges SET paid_at=? WHERE id=?', day + ' 01:00:00', g)
  endLive(l.id, day)
  const found = (u: Row, uid: number) => dashboard(u).statements.find((s: Row) => s.uid === uid && s.month === month)
  assert.ok((dashboard(admin) as Row).taxMonths.includes(month))
  for (const [u, uid] of [[admin, 3], [admin, 4], [harin, 3], [brand, 4]] as const)
    assert.ok(found(u, uid)?.lines.some((x: Row) => x.detail.startsWith(c.name)), `${u.role} ${uid}`)
  act(admin, 'statementConfirm', { month, uid: 3, force: true })
  assert.equal(found(harin, 3)!.status, '확정')
  assert.equal(dashboard(admin).statements.filter((s: Row) => s.uid === 3 && s.month === month).length, 1)
})

test('연결된 계약을 취소로 고치면 소속도 풀리고, 자격 없음 크리에이터는 모든 경로로 TAP에 참여할 수 없다', () => {
  const l = run("INSERT INTO agency_links(agency,creator,starts,expires,fee,status) VALUES(2,3,?,?,10,'연결')", addDays(today(), -5), addDays(today(), 300))
  act(admin, 'linkEdit', { id: l, starts: addDays(today(), -5), expires: addDays(today(), 300), fee: 10, status: '연결', tiktok: '미요청' })
  assert.equal(user(3).agency, 2)
  act(admin, 'linkEdit', { id: l, starts: addDays(today(), -5), expires: addDays(today(), 300), fee: 10, status: '취소', tiktok: '미요청' })
  assert.equal(user(3).agency, null)
  act(admin, 'tapCampaign', { name: '12차 자격', share: 70, status: '진행', starts: '', ends: '' })
  const t = one("SELECT id FROM tap_campaigns WHERE name='12차 자격'")!.id
  act(admin, 'tapCreator', { campaign: t, creator: 5 })
  run("UPDATE tiktok_accounts SET affiliate='자격 없음' WHERE uid=5")
  assert.throws(() => act(yun, 'tapConsent', { campaign: t, accept: true }), /자격/)
  act(yun, 'tapConsent', { campaign: t, accept: false })
  assert.throws(() => act(admin, 'tapCreator', { campaign: t, creator: 5 }), /자격/)
  run("INSERT INTO tap_creators(campaign,creator,status,by) VALUES(?,5,'신청',5)", t)
  assert.throws(() => act(admin, 'tapCreatorDecide', { campaign: t, creator: 5, approve: true }), /자격/)
  act(admin, 'tapCreatorDecide', { campaign: t, creator: 5, approve: false })
  run("UPDATE tiktok_accounts SET affiliate='확인 전' WHERE uid=5")
  act(admin, 'tapCreator', { campaign: t, creator: 5 })
})

test('프로필은 바뀐 내용이 있을 때만 쇼룸에서 내려가고, 사업자 정보 제출과 함께 관리자에게 알린다', () => {
  run('UPDATE users SET visible=1 WHERE id=3')
  const u = user(3)
  act(u, 'profile', { name: u.name, bio: u.bio || '', custom: u.custom || '' })
  assert.deepEqual([user(3).visible, notices(1, 'admin_todo', '쇼룸').length], [1, 0])
  act(u, 'profile', { name: u.name, bio: '새 소개', custom: u.custom || '' })
  assert.deepEqual([user(3).visible, user(3).bio, notices(1, 'admin_todo', '쇼룸').length], [0, '새 소개', 1])
  act(harin, 'taxProfile', { kind: '개인', name: '하린', bank: '국민', account: '123-45', holder: '하린' })
  assert.equal(notices(1, 'admin_todo', '사업자').length, 1)
})

test('끝난 제휴에는 주문·숏폼을 새로 등록할 수 없고, 다시 제안하면 재개 방법을 안내한다', () => {
  const c = campaign()
  const sku = one('SELECT id FROM skus WHERE product=?', c.product)!.id
  act(admin, 'confirm', { id: c.id, confirmed: true })
  const post = '7300000000000000012'
  act(admin, 'order', { campaign: c.id, sku, qty: 1, external: 'D-1' })
  assert.throws(() => act(admin, 'offer', { id: c.product, creator: 3 }), /이미 같은 상품으로 제휴 중/)
  act(admin, 'offerTerms', { id: c.id, ...terms, closed: true })
  assert.throws(() => act(admin, 'order', { campaign: c.id, sku, qty: 1, external: 'D-2' }), /끝난 제휴/)
  assert.throws(() => act(harin, 'commercePost', { campaign: c.id, title: '숏폼', post }), /끝난 제휴/)
  assert.throws(() => act(admin, 'offer', { id: c.product, creator: 3 }), /제휴 종료/)
  // 끝나기 전에 들어온 주문의 배송·반품 처리는 계속됩니다.
  const item = one("SELECT i.id FROM items i JOIN orders o ON o.id=i.oid WHERE o.external='D-1'")!.id
  act(admin, 'shipping', { id: item, status: '배송 중' })
  act(admin, 'offerTerms', { id: c.id, ...terms })
  act(harin, 'commercePost', { campaign: c.id, title: '숏폼', post })
  act(admin, 'order', { campaign: c.id, sku, qty: 1, external: 'D-2' })
})

test('취소 수수료가 남은 방송은 이유를 알려 주고, 전액 환불된 방송은 삭제할 수 있다', () => {
  const a = paidLive()
  run('UPDATE lives SET at=? WHERE id=?', addDays(today(), 2) + 'T20:00', a.l.id)
  act(admin, 'chargeCancel', { id: a.g, reason: '브랜드 취소' })
  act(admin, 'chargeRefunded', { id: a.g })
  assert.equal(charges(a.l.id)[0].status, '부분 환불')
  assert.throws(() => act(admin, 'removeLive', { id: a.l.id }), /취소 수수료가 정산에 남아/)
  const b = paidLive()
  act(admin, 'chargeCancel', { id: b.g, reason: '운영 사정 취소' })
  assert.throws(() => act(admin, 'removeLive', { id: b.l.id }), /취소·환불한 뒤/)
  act(admin, 'chargeRefunded', { id: b.g })
  act(admin, 'removeLive', { id: b.l.id })
  assert.equal(one('SELECT 1 FROM lives WHERE id=?', b.l.id), undefined)
})

test('이메일로 가입한 계정도 첫 관리자로 지정할 수 있고, 관리자가 있으면 거부한다', () => {
  const env = { ...process.env, DEMO: 'false', NODE_ENV: 'production', ORIGIN: 'https://example.test', TOKEN_KEY: 'ab'.repeat(32), DATA_DIR: mkdtempSync('tmp/audit12-admin-') }
  const node = (...args: string[]) => execFileSync(process.execPath, args, { env, encoding: 'utf8', stdio: 'pipe' })
  node('--input-type=module', '-e', "const {run,account}=await import('./server/db.ts');run('UPDATE users SET email=?,password=? WHERE id=?','first@example.com','x',account('첫 관리자'))")
  assert.throws(() => node('server/admin.ts', 'email', 'none@example.com'))
  assert.match(node('server/admin.ts', 'email', ' First@Example.com '), /지정 완료/)
  assert.throws(() => node('server/admin.ts', 'email', 'first@example.com'))
})
