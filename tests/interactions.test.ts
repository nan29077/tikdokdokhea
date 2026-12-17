// 계정 간 상호 작용: 상대편 알림, 직접 입력한 팔로워 수와 자동 승인, 결제 전 고정비 취소 제한, 브랜드 감액 명세서 문구
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/interactions-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, run } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const { addDays, today } = await import('../server/cap.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const admin = user(1),
  agency = user(2),
  harin = user(3),
  brand = user(4),
  yunseul = user(5)
const act = (u: Row, a: string, b: Row) => transaction(() => change(u, a, b))
const last = (uid: number, kind: string) => one('SELECT * FROM notices WHERE uid=? AND kind=? ORDER BY id DESC', uid, kind)
run("INSERT OR IGNORE INTO tiktok_accounts(uid,handle) VALUES(3,'harin'),(5,'yunseul')")

test('직접 입력한 팔로워 수는 관리자 확인 전까지 오픈 제휴 자동 승인에 쓰지 않는다', () => {
  act(brand, 'product', { name: '팔로워 상품', info: '설명', category: '뷰티', external: 'FW-1' })
  const product = one("SELECT id FROM products WHERE name='팔로워 상품'")!.id
  act(admin, 'review', { id: product, status: '승인', visible: true })
  act(admin, 'sku', { product, name: '기본', stock: 30, cost: 1000, price: 20000, rate: 10, external: 'FW-SKU' })
  act(brand, 'openOffer', { product, rate: 15, approval: '자동 승인', min_followers: 1000, format: '영상', sample_rule: '샘플 없음' })
  act(yunseul, 'affiliate', { uid: 5, followers: 999999, showcase: true })
  assert.equal(one('SELECT followers_checked FROM tiktok_accounts WHERE uid=5')!.followers_checked, 0)
  const r = act(yunseul, 'openApply', { product }) as Row
  assert.equal(r.approved, false, '직접 입력한 값으로는 자동 승인되지 않는다')
  assert.match(one('SELECT reply FROM open_applications WHERE creator=5')!.reply, /관리자 확인 전/)
  assert.ok(last(4, 'open_apply'), '브랜드에게 검토 알림')
  act(yunseul, 'openCancel', { id: one('SELECT id FROM open_applications WHERE creator=5')!.id })
  // 관리자가 확인해 기록하면 자동 승인 기준으로 쓴다
  act(admin, 'affiliate', { uid: 5, followers: 5000, showcase: true, affiliate: '자격 있음' })
  assert.equal(one('SELECT followers_checked FROM tiktok_accounts WHERE uid=5')!.followers_checked, 1)
  assert.equal((act(yunseul, 'openApply', { product }) as Row).approved, true)
  // 같은 값을 다시 저장하면 확인 상태를 유지한다
  act(yunseul, 'affiliate', { uid: 5, followers: 5000, showcase: false })
  assert.equal(one('SELECT followers_checked FROM tiktok_accounts WHERE uid=5')!.followers_checked, 1)
})

test('고정비 청구는 브랜드에게 알리고, 방송이 임박한 미결제 청구는 브랜드가 지울 수 없다', () => {
  const c = one("SELECT c.* FROM campaigns c WHERE c.creator=3 AND c.accepted=1 ORDER BY id LIMIT 1")!
  run("UPDATE campaigns SET pricing='고정비형',fixed_fee=100000 WHERE id=?", c.id)
  act(admin, 'live', { campaign: c.id, title: '임박 방송', at: addDays(today(), 1) + 'T22:00', status: '방송 예정', image: '', priority: 1 })
  act(brand, 'liveApprove', { id: one("SELECT id FROM lives WHERE title='임박 방송'")!.id })
  const g = one("SELECT g.* FROM charges g JOIN lives l ON l.id=g.live WHERE l.title='임박 방송'")!
  assert.match(last(4, 'charge_request')!.body, /110,000원/)
  assert.throws(() => act(brand, 'chargeCancel', { id: g.id, reason: '브랜드 취소' }), /결제 전에 취소할 수 없습니다/)
  act(admin, 'live', { campaign: c.id, title: '여유 방송', at: addDays(today(), 10) + 'T20:00', status: '방송 예정', image: '', priority: 1 })
  act(brand, 'liveApprove', { id: one("SELECT id FROM lives WHERE title='여유 방송'")!.id })
  const far = one("SELECT g.* FROM charges g JOIN lives l ON l.id=g.live WHERE l.title='여유 방송'")!
  act(brand, 'chargeCancel', { id: far.id, reason: '브랜드 취소' })
  assert.equal(one('SELECT status FROM charges WHERE id=?', far.id)!.status, '취소')
  // 결제 뒤 관리자가 노쇼로 취소하면 브랜드와 크리에이터에게 알린다
  act(admin, 'chargeConfirm', { id: g.id })
  act(admin, 'chargeCancel', { id: g.id, reason: '크리에이터 노쇼' })
  assert.match(last(4, 'charge_refund')!.body, /환불 대기/)
  assert.ok(last(3, 'charge_refund'))
  // 환불 대기 청구도 정산 명세서와 같은 기준으로 지급 몫이 보인다
  assert.equal((dashboard(admin).charges as Row[]).find((x) => x.id === g.id)!.creatorShare, 0, '전액 환불이면 지급 몫 0')
})

test('소속 계약 변경 요청·응답, 소속 해제 신청·결과가 상대편에게 알려진다', () => {
  act(agency, 'linkRequest', { creator: 3, expires: addDays(today(), 20), fee: 20, live_fee: 30 })
  const l = one('SELECT * FROM agency_links WHERE creator=3 ORDER BY id DESC')!
  act(harin, 'linkRespond', { id: l.id, accept: true, agree: true })
  assert.match(last(2, 'link_result')!.body, /승인 대기/)
  assert.ok(last(1, 'link_result'), '관리자에게 승인 요청 알림')
  act(admin, 'linkApprove', { id: l.id })
  assert.match(last(3, 'link_result')!.body, /연결 완료/)
  act(agency, 'linkChange', { id: l.id, kind: '수수료', fee: 25, live_fee: 30 })
  assert.match(last(3, 'link_change')!.body, /수수료 25%/)
  const g = one("SELECT id FROM agency_link_changes WHERE link=? AND status='대기'", l.id)!
  act(harin, 'changeRespond', { id: g.id, accept: false })
  assert.match(last(2, 'link_result')!.body, /수수료 변경 거절/)
  act(harin, 'leaveRequest', { reason: '활동 방향 변경' })
  assert.match(last(1, 'leave_request')!.body, /활동 방향 변경/)
  assert.ok(last(2, 'leave_request'))
  const r = one("SELECT id FROM agency_leaves WHERE creator=3 AND status='해제 신청'")!
  act(admin, 'leaveDecide', { id: r.id, approve: true, reply: '확인' })
  assert.match(last(3, 'leave_result')!.body, /소속 해제 완료/)
  assert.ok(last(2, 'leave_result'))
})

test('제휴 수락·샘플·콘텐츠 검수 단계가 다음 담당자에게 알려진다', () => {
  act(brand, 'product', { name: '샘플 상품', info: '설명', category: '뷰티', external: 'SP-1' })
  const product = one("SELECT id FROM products WHERE name='샘플 상품'")!.id
  act(admin, 'review', { id: product, status: '승인', visible: true })
  act(admin, 'sku', { product, name: '기본', stock: 30, cost: 1000, price: 20000, rate: 10, external: 'SP-SKU' })
  act(admin, 'offer', { id: product, creator: 5, format: '영상+LIVE', sample_rule: '무료 샘플' })
  const c = one('SELECT * FROM campaigns WHERE product=? AND creator=5', product)!
  act(yunseul, 'accept', { campaign: c.id })
  assert.match(last(4, 'offer_accepted')!.body, /윤슬|수락/)
  act(yunseul, 'sample', { campaign: c.id, status: '신청' })
  const s = one('SELECT sample FROM campaigns WHERE id=?', c.id)!.sample
  if (s !== '승인') act(admin, 'sample', { campaign: c.id, status: '승인' })
  assert.match(last(4, 'sample_update')!.body, /발송 필요/)
  act(brand, 'shipSample', { campaign: c.id, tracking: 'CJ123' })
  assert.match(last(5, 'sample_update')!.body, /CJ123/)
  act(yunseul, 'sample', { campaign: c.id, status: '수령' })
  act(yunseul, 'sample', { campaign: c.id, status: '콘텐츠 제출', content: 'https://www.tiktok.com/@yunseul/video/1234567890123' })
  assert.match(last(4, 'sample_update')!.body, /검수 필요/)
  act(brand, 'contentReview', { campaign: c.id, status: '수정 요청', note: '제품을 더 크게' })
  assert.match(last(5, 'sample_update')!.body, /제품을 더 크게/)
})

test('확정 뒤 환불로 줄어든 브랜드 명세서는 청구가 아니라 감액으로 알린다', () => {
  const ago = (n: number) => {
    const d = new Date(Date.now() + 9 * 3600000)
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() - n)
    return d.toISOString().slice(0, 7)
  }
  const camp = one('SELECT id FROM campaigns WHERE creator=5 ORDER BY id LIMIT 1')!.id
  const g = run("INSERT INTO charges(campaign,brand,amount,vat,status,paid_at,platform_rate) VALUES(?,4,50000,5000,'결제 완료',?,20)", camp, ago(1) + '-10 03:00:00')
  act(admin, 'statementConfirm', { month: ago(1), uid: 4 })
  run("UPDATE charges SET refund=55000,status='환불 완료',refunded_at=CURRENT_TIMESTAMP WHERE id=?", g)
  act(admin, 'statementConfirm', { month: ago(0), uid: 4, force: true })
  const n = last(4, 'statement')!.body
  assert.match(n, /줄어든 금액/)
  assert.doesNotMatch(n, /청구 금액/)
  assert.doesNotMatch(n, / -\d/)
})

test('기한 안에 입금하지 않은 환수 금액은 다음 정산금을 지급할 때 자동으로 뺀다', () => {
  const ago = (n: number) => {
    const d = new Date(Date.now() + 9 * 3600000)
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() - n)
    return d.toISOString().slice(0, 7)
  }
  const uid = run("INSERT INTO users(name,role) VALUES('상계 셀러','creator')")
  // 지급 완료는 관리자가 확인한 지급 계좌가 있어야 한다
  run("INSERT INTO tax_profiles(uid,kind,name,bank,account,holder,verified) VALUES(?,'개인','상계 셀러','국민은행','123-456','상계 셀러',1)", uid)
  const who = user(uid)
  const product = one('SELECT id FROM products ORDER BY id LIMIT 1')!.id
  const camp = run('INSERT INTO campaigns(product,creator,accepted) VALUES(?,?,1)', product, uid)
  const pay = (month: string, amount: number) =>
    run("INSERT INTO charges(campaign,brand,amount,vat,status,paid_at,platform_rate) VALUES(?,4,?,?,'결제 완료',?,20)", camp, amount, amount / 10, month + '-15 03:00:00')
  const a = pay(ago(2), 100000)
  act(admin, 'statementConfirm', { month: ago(2), uid })
  act(admin, 'statementPaid', { id: one('SELECT id FROM statements WHERE uid=? AND month=?', uid, ago(2))!.id })
  run("UPDATE charges SET refund=110000,status='환불 완료',refunded_at=CURRENT_TIMESTAMP WHERE id=?", a)
  act(admin, 'statementConfirm', { month: ago(1), uid })
  const owe = one("SELECT * FROM statements WHERE uid=? AND direction='입금'", uid)!
  assert.equal(owe.net, 77360, '개인은 실수령액(80,000 - 3.3%)을 요청')
  // 기한 전에는 상계하지 않는다
  pay(ago(0), 50000)
  act(admin, 'statementConfirm', { month: ago(0), uid, force: true })
  const s0 = one("SELECT * FROM statements WHERE uid=? AND month=? AND direction='지급'", uid, ago(0))!
  assert.equal(s0.net, 38680)
  assert.equal((dashboard(who).statements as Row[]).find((x) => x.id === s0.id)!.pendingOffset, 0)
  // 기한이 지나면 지급 완료 때 정산금에서 뺀다(정산금보다 크면 남은 금액은 계속 입금 요청)
  run("UPDATE statements SET due=datetime('now','-1 hours') WHERE id=?", owe.id)
  assert.equal((dashboard(admin).statements as Row[]).find((x) => x.id === s0.id)!.pendingOffset, 77360)
  const r = act(admin, 'statementPaid', { id: s0.id }) as Row
  assert.equal(r.offset, 38680)
  const paid = one('SELECT * FROM statements WHERE id=?', s0.id)!
  assert.equal(paid.net, 0)
  assert.equal(paid.gross, 40000, '공급가액·원천세는 그대로')
  assert.equal(paid.income_tax, 1200)
  const rest = one('SELECT * FROM statements WHERE id=?', owe.id)!
  assert.equal(rest.net, 38680)
  assert.equal(rest.status, '입금 요청')
  assert.match(last(uid, 'paid')!.body, /환수 금액 38,680원 상계/)
  assert.throws(() => act(admin, 'statementReopen', { id: owe.id }), /되돌릴 수 없습니다/)
  // 다시 계산해도 상계 줄 때문에 조정이 새로 생기지 않는다
  assert.equal((dashboard(admin).statements as Row[]).some((x) => x.draft && x.uid === uid && x.gross), false)
  // 남은 금액도 다음 지급 때 모두 상계되면 입금 완료
  const n = run("INSERT INTO statements(month,uid,direction,gross,supply,vat,income_tax,local_tax,net,lines,status) VALUES('2099-01',?,'지급',50000,50000,0,1500,150,48350,'[]','확정')", uid)
  act(admin, 'statementPaid', { id: n })
  assert.equal(one('SELECT net FROM statements WHERE id=?', n)!.net, 48350 - 38680)
  const done = one('SELECT * FROM statements WHERE id=?', owe.id)!
  assert.equal(done.status, '입금 완료')
  assert.equal(done.net, 0)
})
