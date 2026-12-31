// 15차 점검 반영: 환수 입금 미확인, 종료 방송 승인 알림, 위반 기록 수정, 만료된 계약, 계약 직접 수정 알림, 콘텐츠 확인 기록
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/audit15-')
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
  const name = '15차 상품 ' + ++n
  act(brand, 'product', { name, info: '설명', external: 'F-' + n, pricing, fixed_fee: pricing === '커미션형' ? '' : 100000 })
  const id = one('SELECT id FROM products WHERE name=?', name)!.id as number
  if (approve) act(admin, 'review', { id, status: '승인', visible: true })
  return { id, name }
}
function campaign(pricing = '커미션형') {
  const p = product(pricing)
  act(admin, 'sku', { product: p.id, name: '기본', stock: 50, cost: 1000, price: 10000, rate: 10, external: 'F-SKU' + n })
  act(admin, 'offer', { id: p.id, creator: 3 })
  const id = one('SELECT id FROM campaigns WHERE product=? AND creator=3', p.id)!.id as number
  act(harin, 'accept', { campaign: id })
  return { id, product: p.id, name: p.name }
}
const plan = (u: Row, c: number, extra: Row = {}) => {
  const title = extra.title || '15차 방송 ' + ++n
  act(u, 'live', { campaign: c, title, at: addDays(today(), 10) + 'T20:00', status: '방송 예정', image, priority: 1, ...extra })
  return one('SELECT * FROM lives WHERE title=?', title)!
}

const terms = (id: number) => one('SELECT * FROM agency_links WHERE id=?', id)!
const newLink = (starts: string, expires: string, status = '요청') =>
  run("INSERT INTO agency_links(agency,creator,starts,expires,fee,status,by,requested) VALUES(2,5,?,?,10,?,2,?)", starts, expires, status, today())
const clear = () => {
  run("UPDATE agency_links SET status='취소' WHERE creator=5")
  run('UPDATE users SET agency=NULL WHERE id=5')
}

test('입금했다고 알렸지만 돈이 없으면 입금 요청으로 되돌리고, 취소한 요청도 알린다', () => {
  const s = run("INSERT INTO statements(month,uid,direction,gross,supply,vat,income_tax,local_tax,net,lines,status,due) VALUES('2026-03',5,'입금',-1000,-1000,0,0,0,1000,'[]','입금 요청',datetime('now','-1 day'))")
  const status = () => one('SELECT status,depositor FROM statements WHERE id=?', s)!
  assert.throws(() => act(admin, 'statementDepositReject', { id: s }), /입금 확인 중/)
  act(yun, 'statementDeposit', { id: s, depositor: '윤슬' })
  assert.equal(status().status, '입금 확인 중')
  assert.throws(() => act(yun, 'statementDepositReject', { id: s }), /권한/)
  act(admin, 'statementDepositReject', { id: s })
  assert.deepEqual({ ...status() }, { status: '입금 요청', depositor: '' })
  assert.equal(notices(5, 'repay_update', '입금 미확인').length, 1)
  act(admin, 'statementReopen', { id: s })
  assert.equal(notices(5, 'repay_update', '취소').length, 1)
})

test('처음부터 종료로 남긴 고정비 방송은 승인할 수 없으므로 승인 요청 알림을 보내지 않는다', () => {
  const c = campaign('고정비형')
  const l = plan(admin, c.id, { status: '종료', at: addDays(today(), -3) + 'T20:00' })
  assert.equal(notices(4, 'live_approval', c.name).length, 0)
  assert.equal(rows('SELECT * FROM charges WHERE live=?', l.id).length, 0)
  plan(admin, c.id)
  assert.equal(notices(4, 'live_approval', c.name).length, 1)
})

test('위반 기록을 고쳐도 다시 한 교육과 당시 소속사가 그대로 남는다', () => {
  const c = campaign()
  const lesson = () => one('SELECT lesson FROM campaigns WHERE id=?', c.id)!.lesson
  const v = { creator: 3, at: today(), kind: '기타', detail: '15차 위반', retrain: true }
  act(harin, 'training', { campaign: c.id, lesson: '교육 완료' })
  act(admin, 'violation', v)
  assert.equal(lesson(), '교육 전')
  const id = one("SELECT id FROM violations WHERE detail='15차 위반'")!.id
  act(harin, 'training', { campaign: c.id, lesson: '교육 완료' })
  run('UPDATE users SET agency=NULL WHERE id=3')
  act(admin, 'violation', { ...v, id, status: '완료' })
  assert.equal(lesson(), '교육 완료')
  assert.deepEqual({ ...one('SELECT agency,status FROM violations WHERE id=?', id) }, { agency: 2, status: '완료' })
  // 체크를 풀었다가 다시 켜면 새로 교육을 시작합니다.
  act(admin, 'violation', { ...v, id, retrain: false })
  act(admin, 'violation', { ...v, id })
  assert.equal(lesson(), '교육 전')
  run('UPDATE users SET agency=2 WHERE id=3')
})

test('만료일이 지난 소속 계약은 요청·수락·승인·연결할 수 없다', () => {
  const past = [addDays(today(), -40), addDays(today(), -1)] as const
  assert.throws(() => act(admin, 'linkRequest', { agency: 2, creator: 5, starts: past[0], expires: past[1], fee: 10 }), /이미 지났습니다/)
  const asked = newLink(...past)
  assert.throws(() => act(yun, 'linkRespond', { id: asked, accept: true, agree: true }), /이미 지났습니다/)
  act(yun, 'linkRespond', { id: asked, accept: false })
  const waiting = newLink(...past, '승인 대기')
  assert.throws(() => act(admin, 'linkApprove', { id: waiting }), /이미 지났습니다/)
  const edit = { id: waiting, starts: past[0], fee: 10, status: '연결', tiktok: '미요청' }
  assert.throws(() => act(admin, 'linkEdit', { ...edit, expires: past[1] }), /이미 지났습니다/)
  act(admin, 'linkEdit', { ...edit, expires: today() })
  assert.equal(terms(waiting).status, '연결')
  clear()
})

test('최고 관리자가 계약의 수수료·기간·상태를 고치면 두 당사자에게 알린다', () => {
  const id = newLink(today(), addDays(today(), 30))
  const edit = { id, starts: today(), expires: addDays(today(), 30), fee: 10, status: '요청', tiktok: '미요청' }
  const count = (uid: number) => notices(uid, 'link_result', '최고 관리자 수정').length
  const before = [count(5), count(2)]
  act(admin, 'linkEdit', { ...edit, memo: '메모만', tiktok: '요청함' })
  assert.deepEqual([count(5), count(2)], before)
  act(admin, 'linkEdit', { ...edit, fee: 12 })
  assert.deepEqual([count(5), count(2)], before.map((n) => n + 1))
  assert.equal(notices(5, 'link_result', '10% → 12%').length, 1)
  clear()
})

test('긴 필수 문구가 있어도 콘텐츠를 승인할 수 있고, 체크를 푼 항목은 확인 기록에서 빠진다', () => {
  const c = campaign()
  run("UPDATE campaigns SET content='https://www.tiktok.com/@harin/video/7300000000000000001',content_review='검토 대기' WHERE id=?", c.id)
  const long = '긴 문구 '.repeat(40).trim()
  act(brand, 'contentReview', { campaign: c.id, status: '승인', checks: [long, '두 번째'], c0: true, c1: false })
  assert.deepEqual({ ...one('SELECT content_review r,review_checks k FROM campaigns WHERE id=?', c.id) }, { r: '승인', k: long })
})
