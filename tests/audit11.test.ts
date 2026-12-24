// 11차 점검 반영: 상품 정보 수정·보류 사유, 빠져 있던 알림, 일정 알림(방송·결제·계약·제휴·마감), 방송 캘린더 파일과 CSV
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/audit11-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, rows, run } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const { addDays, today } = await import('../server/cap.ts')
const { dropEndedLives } = await import('../server/billing.ts')
const { runReminders } = await import('../server/reminders.ts')
const { liveCalendar } = await import('../web/src/ics.ts')
const { csvText } = await import('../web/src/csv.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const [admin, agency, harin, brand] = [1, 2, 3, 4].map(user)
const act = (u: Row, a: string, b: Row) =>
  transaction(() => {
    const r = change(u, a, b)
    dropEndedLives(u.id)
    return r
  })
const remind = () => transaction(() => runReminders())
const kst = (h: number) => new Date(Date.now() + (9 + h) * 3600000).toISOString().slice(0, 16)
const notices = (uid: number, kind: string, like = '') =>
  rows('SELECT * FROM notices WHERE uid=? AND kind=? AND (title LIKE ? OR body LIKE ?)', uid, kind, `%${like}%`, `%${like}%`)
const image = '/img/hero-m.webp'
let n = 0
function product(pricing = '커미션형', approve = true) {
  const name = '11차 상품 ' + ++n
  act(brand, 'product', { name, info: '설명', external: 'C-' + n, pricing, fixed_fee: pricing === '커미션형' ? '' : 100000 })
  const id = one('SELECT id FROM products WHERE name=?', name)!.id as number
  if (approve) act(admin, 'review', { id, status: '승인', visible: true })
  return { id, name }
}
function campaign(pricing = '커미션형') {
  const p = product(pricing)
  act(admin, 'sku', { product: p.id, name: '기본', stock: 50, cost: 1000, price: 10000, rate: 10, external: 'C-SKU' + n })
  act(admin, 'offer', { id: p.id, creator: 3 })
  const id = one('SELECT id FROM campaigns WHERE product=? AND creator=3', p.id)!.id as number
  act(harin, 'accept', { campaign: id })
  return { id, product: p.id, name: p.name }
}
const plan = (u: Row, c: number, extra: Row = {}) => {
  const title = extra.title || '11차 방송 ' + ++n
  act(u, 'live', { campaign: c, title, at: addDays(today(), 10) + 'T20:00', status: '방송 예정', image, priority: 1, ...extra })
  return one('SELECT * FROM lives WHERE title=?', title)!
}
const get = (id: number) => one('SELECT * FROM products WHERE id=?', id)!

test('보류 사유가 브랜드에 전달되고, 고쳐서 내면 다시 검토를 받는다', () => {
  const p = product('커미션형', false)
  assert.equal(notices(1, 'admin_todo', p.name).length, 1)
  act(admin, 'review', { id: p.id, status: '보류', visible: true, review_note: '판매 권한 서류가 필요합니다' })
  assert.equal(notices(4, 'product_result', '판매 권한 서류').length, 1)
  assert.equal(dashboard(brand).products.find((x: Row) => x.id === p.id)!.review_note, '판매 권한 서류가 필요합니다')
  act(brand, 'productEdit', { id: p.id, name: p.name, info: '고친 설명', evidence: '유통 계약서' })
  assert.deepEqual([get(p.id).status, get(p.id).visible, get(p.id).edited], ['검토', 0, 0])
  assert.equal(one('SELECT description FROM evidence WHERE product=?', p.id)!.description, '유통 계약서')
  act(admin, 'review', { id: p.id, status: '승인', visible: true })
  assert.equal(get(p.id).review_note, '')
  assert.equal(notices(4, 'product_result', '승인').filter((x) => x.title.includes(p.name)).length, 1)
})

test('승인 상품을 브랜드가 고치면 편집숍에서만 내려가고 제휴는 유지되며, 외부 ID와 남의 상품은 바꿀 수 없다', () => {
  const c = campaign()
  const p = get(c.product)
  // 바뀐 내용이 없으면 공개 상태를 건드리지 않습니다.
  act(brand, 'productEdit', { ...p, evidence: '' })
  assert.equal(get(p.id).visible, 1)
  act(brand, 'productEdit', { ...p, info: '새 설명', external: '바꾼 ID' })
  const next = get(p.id)
  assert.deepEqual([next.status, next.visible, next.edited, next.info, next.external], ['승인', 0, 1, '새 설명', p.external])
  assert.equal(one('SELECT accepted FROM campaigns WHERE id=?', c.id)!.accepted, 1)
  assert.equal('edited' in dashboard(harin).products.find((x: Row) => x.id === p.id)!, false)
  act(admin, 'review', { id: p.id, status: '승인', visible: true })
  assert.deepEqual([get(p.id).visible, get(p.id).edited], [1, 0])
  act(admin, 'productEdit', { ...p, name: p.name + ' 수정', external: 'NEW-' + n })
  assert.deepEqual([get(p.id).visible, get(p.id).external], [1, 'NEW-' + n])
  assert.throws(() => act(harin, 'productEdit', { ...p, name: '도용' }))
  assert.throws(() => act({ ...brand, id: 999 }, 'productEdit', { ...p, name: '도용' }))
  assert.throws(() => act(brand, 'productEdit', { ...p, image: 'javascript:alert(1)' }))
})

test('관리자가 방송을 공개하거나 날짜를 바꾸면 크리에이터와 소속사에 알린다', () => {
  const c = campaign()
  const l = plan(harin, c.id)
  assert.equal(notices(1, 'admin_todo', l.title).length, 1)
  assert.equal(notices(1, 'admin_todo', l.title)[0].link, 'live')
  act(admin, 'live', { ...l, visible: true })
  for (const id of [2, 3]) assert.equal(notices(id, 'live_result', c.name).filter((x) => /공개/.test(x.title + x.body)).length, 1)
  act(admin, 'live', { ...l, visible: true })
  assert.equal(notices(3, 'live_result', c.name).length, 1)
  act(admin, 'live', { ...l, visible: true, at: addDays(today(), 12) + 'T21:00' })
  assert.equal(notices(3, 'live_result', '변경').filter((x) => (x.title + x.body).includes('21:00')).length, 1)
  assert.ok(notices(4, 'live_result', '변경').length >= 1)
})

test('입금 신청은 관리자에게, 입금 확인과 방송 삭제로 없어진 청구는 브랜드에게 알린다', () => {
  const c = campaign('고정비형')
  const l = plan(admin, c.id)
  act(brand, 'liveApprove', { id: l.id, approve: true })
  const g = one('SELECT * FROM charges WHERE live=?', l.id)!
  const before = notices(1, 'admin_todo', '입금').length
  act(brand, 'chargeTransfer', { id: g.id, depositor: '로지랩' })
  assert.equal(notices(1, 'admin_todo', '입금').length, before + 1)
  act(admin, 'chargeConfirm', { id: g.id })
  assert.equal(notices(4, 'charge_refund', '입금 확인 완료').length, 1)
  const l2 = plan(admin, c.id)
  act(brand, 'liveApprove', { id: l2.id, approve: true })
  act(admin, 'removeLive', { id: l2.id })
  assert.equal(one('SELECT 1 FROM charges WHERE live=?', l2.id), undefined)
  assert.equal(notices(4, 'charge_refund', '방송 삭제').length, 1)
})

test('일정 알림: 방송 하루 전·결제 기한·장시간 방송 중·제휴 종료를 한 번씩만 알린다', () => {
  const c = campaign()
  const soon = plan(admin, c.id, { at: kst(20), visible: true })
  const hidden = plan(harin, c.id, { at: kst(21) })
  const later = plan(admin, c.id, { at: kst(60), visible: true })
  const stuck = plan(admin, c.id, { visible: true })
  run("UPDATE lives SET status='방송 중',at=? WHERE id=?", kst(-13), stuck.id)
  const f = campaign('고정비형')
  const fixed = plan(admin, f.id, { at: kst(48) })
  act(brand, 'liveApprove', { id: fixed.id, approve: true })
  run('UPDATE campaigns SET ends=? WHERE id=?', addDays(today(), 5), c.id)
  remind()
  remind()
  for (const id of [2, 3, 4]) assert.equal(notices(id, 'live_remind', c.name).length, 1)
  assert.ok(notices(3, 'live_remind', c.name)[0].body.includes(soon.at.replace('T', ' ')))
  assert.equal(notices(3, 'live_remind', later.at.replace('T', ' ')).length, 0)
  assert.equal(notices(1, 'admin_todo', hidden.title).filter((x) => x.body.includes('비공개')).length, 1)
  assert.equal(notices(3, 'live_end', c.name).length, 1)
  assert.equal(notices(4, 'charge_due', f.name).length, 1)
  assert.ok(notices(4, 'charge_due', f.name)[0].body.includes('110,000원'))
  for (const id of [2, 3, 4]) assert.equal(notices(id, 'offer_ending', c.name).length, 1)
  // 방송 날짜가 바뀌면 새 일정으로 다시 알립니다.
  run('UPDATE lives SET at=? WHERE id=?', kst(10), soon.id)
  remind()
  assert.equal(notices(3, 'live_remind', c.name).length, 2)
})

test('소속 계약은 만료 전 단계별로 알리고, 기간이 끝나 자동 해제되면 양쪽에 알린다', () => {
  const link = (expires: string) => run('UPDATE agency_links SET expires=? WHERE id=?', expires, id)
  let id = one("SELECT id FROM agency_links WHERE creator=3 AND agency=2 AND status='연결'")?.id as number
  if (!id) id = Number(run("INSERT INTO agency_links(creator,agency,status,starts,expires,fee) VALUES(3,2,'연결',?,?,10)", today(), addDays(today(), 20)))
  link(addDays(today(), 20))
  remind()
  remind()
  assert.deepEqual([2, 3].map((x) => notices(x, 'link_expiring').length), [1, 1])
  link(addDays(today(), 1))
  remind()
  assert.equal(notices(3, 'link_expiring').length, 2)
  link(addDays(today(), -1))
  remind()
  assert.notEqual(one('SELECT status FROM agency_links WHERE id=?', id)!.status, '연결')
  assert.deepEqual([2, 3].map((x) => notices(x, 'link_result', '만료').length), [1, 1])
})

test('알림 문구 관리의 시험 발송은 모든 종류에서 빈칸이나 {변수}를 남기지 않는다', () => {
  for (const t of rows('SELECT kind FROM notice_templates')) {
    act(admin, 'noticeTest', { kind: t.kind })
    const sent = one('SELECT title,body FROM notices WHERE uid=1 AND kind=? ORDER BY id DESC', t.kind)!
    assert.doesNotMatch(sent.title + sent.body, /[{}]/, t.kind)
    assert.doesNotMatch(sent.title, /^\s|\s\s/, t.kind)
  }
})

test('캘린더 파일은 한국 시각을 UTC로 바꾸고, 특수문자와 긴 제목을 안전하게 담는다', () => {
  const ics = liveCalendar([{ id: 7, title: '여름, 특가; 방송\n' + '가'.repeat(60), at: '2027-01-02T08:30', person: '하린', visible: 1, link: 'https://a.b/c\r\nX:1' }])
  assert.match(ics, /DTSTART:20270101T233000Z\r\n/)
  assert.match(ics, /DTEND:20270102T003000Z\r\n/)
  assert.ok(ics.includes('여름\\, 특가\\; 방송\\n'))
  assert.ok(!ics.includes('X:1'))
  for (const line of ics.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75)
  assert.equal(liveCalendar([{ id: 1, at: '' }]).includes('VEVENT'), false)
})

test('CSV는 한글 깨짐과 엑셀 수식 실행을 막는다', () => {
  assert.equal(csvText([['=1+1', 'a"b', -3]]), '\ufeff"\'=1+1","a""b","-3"')
})
