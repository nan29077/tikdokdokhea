// CAP·MCN 소속 계약: 요청·동의·승인, 기간 제한, 수수료 변경·연장, 관리 수수료 정산, CAP 정산 CSV, 영입 리드, 위반 기록
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/cap-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, run, account } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const { addDays, today, importCap, stampItem } = await import('../server/cap.ts')
const { parseCsv } = await import('../server/partner.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const admin = user(1),
  agency = user(2),
  harin = user(3),
  brand = user(4),
  yunseul = user(5)
const act = (u: Row, a: string, b: Row) => transaction(() => change(u, a, b))
const link = (creator: number) => one('SELECT * FROM agency_links WHERE creator=? ORDER BY id DESC', creator)!
run("INSERT OR IGNORE INTO tiktok_accounts(uid,handle) VALUES(3,'harin'),(5,'yunseul')")

test('MCN 계약: 첫 연결은 최대 2개월, 크리에이터 동의 후 최고 관리자 승인으로 연결된다', () => {
  assert.throws(() => act(brand, 'linkRequest', { creator: 3, expires: addDays(today(), 30), fee: 20 }), /권한/)
  assert.throws(() => act(agency, 'linkRequest', { creator: 3, expires: addDays(today(), 120), fee: 20 }), /2개월/)
  assert.throws(() => act(agency, 'linkRequest', { creator: 3, expires: addDays(today(), 30), fee: 120 }), /1~100/)
  act(agency, 'linkRequest', { creator: 3, expires: addDays(today(), 60), fee: 20, live_fee: 30 })
  assert.throws(() => act(agency, 'linkRequest', { creator: 3, expires: addDays(today(), 30), fee: 10 }), /진행 중/)
  const l = link(3)
  assert.equal(l.status, '요청')
  assert.throws(() => act(yunseul, 'linkRespond', { id: l.id, accept: true, agree: true }), /권한/)
  assert.throws(() => act(harin, 'linkRespond', { id: l.id, accept: true }), /동의/)
  assert.ok(dashboard(harin).capAlerts.some((a: Row) => a.text.includes('소속 계약 요청')))
  act(harin, 'linkRespond', { id: l.id, accept: true, agree: true })
  assert.equal(link(3).status, '승인 대기')
  assert.ok(dashboard(admin).capAlerts.some((a: Row) => a.text.includes('승인 대기')))
  assert.throws(() => act(agency, 'linkApprove', { id: l.id }), /권한/)
  act(admin, 'linkApprove', { id: l.id })
  assert.equal(link(3).status, '연결')
  act(agency, 'linkTiktok', { id: l.id, tiktok: '연결됨' })
  assert.equal(link(3).tiktok, '연결됨')
  // 다른 MCN은 보지 못하고 크리에이터 본인은 본다
  const other = user(account('다른 MCN', 'agency'))
  assert.equal(dashboard(other).links.length, 0)
  assert.equal(dashboard(harin).links.length, 1)
  assert.throws(() => act(other, 'linkTiktok', { id: l.id, tiktok: '해제' }), /권한/)
})

test('TikTok똑해 직속 계약은 크리에이터 수락으로 바로 연결되고, MCN 소속 크리에이터는 직속으로 요청할 수 없다', () => {
  assert.throws(() => act(admin, 'linkRequest', { creator: 3, expires: addDays(today(), 30), fee: 10 }), /MCN/)
  act(admin, 'linkRequest', { creator: 5, expires: addDays(today(), 20), fee: 15 })
  const l = link(5)
  act(yunseul, 'linkRespond', { id: l.id, accept: true, agree: true })
  assert.equal(link(5).status, '연결')
  assert.equal(user(5).agency, null, '직속 계약은 MCN 소속을 바꾸지 않습니다')
  assert.equal(dashboard(admin).links.find((x: Row) => x.id === l.id)!.party, 'TikTok똑해 직속')
})

test('수수료 변경은 크리에이터 동의로 반영되고 지난 주문은 당시 수수료율을 유지한다', () => {
  const l = link(3)
  act(admin, 'order', { external: 'CAP-1', campaign: 1, sku: 1, qty: 1, channel: 'LIVE' })
  act(admin, 'order', { external: 'CAP-2', campaign: 1, sku: 1, qty: 1, channel: '영상' })
  const item = (ext: string) => one('SELECT i.* FROM items i JOIN orders o ON o.id=i.oid WHERE o.external=?', ext)!
  assert.equal(item('CAP-1').mgmt_rate, 30, 'LIVE는 LIVE 전용 수수료율')
  assert.equal(item('CAP-2').mgmt_rate, 20)
  assert.throws(() => act(agency, 'linkChange', { id: l.id, kind: '수수료', fee: 20, live_fee: 30 }), /같은/)
  act(agency, 'linkChange', { id: l.id, kind: '수수료', fee: 25, live_fee: 30 })
  assert.throws(() => act(agency, 'linkChange', { id: l.id, kind: '수수료', fee: 26 }), /기다리는/)
  assert.equal(link(3).fee, 20, '동의 전에는 그대로')
  const g = one("SELECT * FROM agency_link_changes WHERE link=? AND kind='수수료'", l.id)!
  act(harin, 'changeRespond', { id: g.id, accept: true, agree: true })
  assert.equal(link(3).fee, 25)
  assert.equal(item('CAP-2').mgmt_rate, 20)
  // 정산: 크리에이터 커미션(19000 × 12%) × 관리 수수료율
  const fees = dashboard(agency).fees as Row[]
  const row = fees.find((f) => f.creator === 3)!
  assert.equal(row.base, 2280 * 2)
  assert.equal(row.fee, Math.round(2280 * 0.3) + Math.round(2280 * 0.2))
  assert.equal(row.live, Math.round(2280 * 0.3))
  assert.equal(row.status, '확정 전')
  assert.equal((dashboard(brand).fees as Row[]).length, 0)
  act(admin, 'feePaid', { agency: 2, creator: 3, month: row.month, amount: row.fee, method: 'TikTok 직접 지급' })
  assert.equal((dashboard(harin).fees as Row[]).find((f) => f.creator === 3)!.status, '정산 완료')
  assert.throws(() => act(agency, 'feePaid', { agency: 2, creator: 3, month: row.month, amount: 1 }), /권한/)
})

test('CAP 계약 시작일은 한국 시간 자정부터 적용된다', () => {
  const contract = link(3)
  const day = addDays(contract.starts, -1)
  for (const [time, expected] of [['14:59:59', null], ['15:00:00', contract.id]] as const) {
    const oid = run('INSERT INTO orders(shop,external,created) VALUES(1,?,?)', 'KST-' + time, day + ' ' + time)
    const item = run('INSERT INTO items(oid,sku,terms,campaign,qty) VALUES(?,1,1,1,1)', oid)
    stampItem(item, 'LIVE')
    assert.equal(one('SELECT link FROM items WHERE id=?', item)!.link, expected)
  }
})

test('연장은 만료 30일 전부터, 거절되면 다시 요청할 수 없다', () => {
  const far = link(3)
  assert.throws(() => act(agency, 'linkChange', { id: far.id, kind: '연장', expires: addDays(far.expires, 30) }), /30일 전/)
  const l = link(5) // 20일 남음
  assert.throws(() => act(admin, 'linkChange', { id: l.id, kind: '연장', expires: addDays(today(), 400) }), /1년/)
  act(admin, 'linkChange', { id: l.id, kind: '연장', expires: addDays(today(), 200) })
  assert.ok(dashboard(yunseul).capAlerts.some((a: Row) => a.text.includes('연장 요청')))
  const g = one("SELECT * FROM agency_link_changes WHERE link=? AND kind='연장'", l.id)!
  act(yunseul, 'changeRespond', { id: g.id, accept: false })
  assert.throws(() => act(admin, 'linkChange', { id: l.id, kind: '연장', expires: addDays(today(), 100) }), /거절/)
  assert.ok(dashboard(admin).capAlerts.some((a: Row) => a.text.includes('만료 D-')))
})

test('응답 없는 요청은 7일 뒤 만료되고, 해지 후 재연결은 1년까지 가능하다', () => {
  const l = link(5)
  act(yunseul, 'linkEnd', { id: l.id })
  assert.equal(link(5).status, '해지')
  act(admin, 'linkRequest', { creator: 5, expires: addDays(today(), 300), fee: 10 })
  const again = link(5)
  assert.equal(again.renewal, 1)
  run('UPDATE agency_links SET requested=? WHERE id=?', addDays(today(), -8), again.id)
  dashboard(admin)
  assert.equal(link(5).status, '만료')
  assert.equal(link(5).end_reason, '응답 없음')
})

test('최고 관리자는 계약을 직접 고칠 수 있고 MCN은 못 한다', () => {
  const l = link(3)
  const base = { id: l.id, starts: l.starts, expires: l.expires, fee: 22, live_fee: '', status: '연결', tiktok: '연결됨', memo: '오프라인 계약 반영' }
  assert.throws(() => act(agency, 'linkEdit', base), /권한/)
  act(admin, 'linkEdit', base)
  assert.equal(link(3).fee, 22)
  assert.equal(link(3).live_fee, null)
})

test('CAP 정산 CSV는 미리 보기 후 반영되고 MCN은 자기 계약분만 올린다', () => {
  const csv = '주문번호,크리에이터,관리 수수료,정산일\nCAP-1,@harin,684,' + today() + '\nX-9,@nobody,100,' + today() + '\n'
  const preview = importCap(agency, parseCsv(csv), 'cap.csv', false)
  assert.equal(preview.results[0].result, '추가')
  assert.equal(preview.results[1].result, '건너뜀')
  assert.equal(one('SELECT count(*) n FROM cap_settlements')!.n, 0, '미리 보기는 저장하지 않습니다')
  importCap(agency, parseCsv(csv), 'cap.csv', true)
  const row = (dashboard(admin).fees as Row[]).find((f) => f.creator === 3)!
  assert.equal(row.tiktok, 684)
  const other = user(account('세 번째 MCN', 'agency'))
  const r = importCap(other, parseCsv(csv), 'cap.csv', false)
  assert.match(r.results[0].note, /계약하지 않은/)
})

test('영입 리드와 위반 기록: MCN은 자기 것만, 재교육은 교육 상태를 되돌린다', () => {
  act(agency, 'lead', { handle: '@NewStar', name: '새별', stage: '연락', followers: 12000 })
  assert.throws(() => act(agency, 'lead', { handle: 'newstar' }), /이미/)
  act(admin, 'lead', { handle: 'harin', stage: '후보' })
  assert.equal((dashboard(agency).leads as Row[]).length, 1)
  assert.equal((dashboard(admin).leads as Row[]).length, 2)
  assert.ok((dashboard(admin).leads as Row[]).find((d) => d.handle === 'harin')!.joined, '가입한 크리에이터와 이어집니다')
  assert.throws(() => act(harin, 'lead', { handle: 'x' }), /권한/)
  assert.throws(() => act(agency, 'violation', { creator: 5, at: today(), kind: '기타', detail: '테스트' }), /권한/)
  act(agency, 'violation', { creator: 3, at: today(), kind: '라이브 운영', detail: '방송 중 가격 오안내', action: '경고', retrain: true })
  assert.equal(one('SELECT lesson FROM campaigns WHERE id=1')!.lesson, '교육 전')
  assert.equal((dashboard(harin).violations as Row[]).length, 1)
  assert.equal((dashboard(yunseul).violations as Row[]).length, 0)
  assert.throws(() => act(agency, 'removeViolation', { id: 1 }), /권한/)
})
