import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
import { scopeAccount } from '../web/src/accountScope.ts'
import { salesSummary } from '../web/src/adminStats.ts'

mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/operations-')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
process.argv.push('--dev')
const { one, run, account, transaction } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const { today, addDays } = await import('../server/cap.ts')
const person = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const admin = person(1),
  agency = person(2),
  seller = person(3),
  brand = person(4),
  other = person(5)
const rival = person(account('다른 브랜드', 'brand')),
  team = person(account('다른 에이전시', 'agency'))
const act = (u: Row, action: string, b: Row) => transaction(() => change(u, action, b)) as Row
const product = () => {
  const id = run(
    "INSERT INTO products(shop,brand,name,status,visible,category) VALUES(1,4,'추가 상품','승인',1,'뷰티')",
  )
  act(admin, 'sku', { product: id, name: '기본', stock: 50, cost: 500, price: 1000, rate: 15 })
  return id
}
test('관리자 통합 현황은 동명이인·역할별 목록을 계정 번호로 구분하고 다른 역할에는 연결 정보를 추가하지 않는다', () => {
  const d = dashboard(admin)
  const s = scopeAccount(d, seller),
    a = scopeAccount(d, agency),
    b = scopeAccount(d, brand)
  assert.deepEqual(
    a.items.map((x) => x.id),
    [2, 1],
  )
  assert.equal(s.items.length, 2)
  assert.equal(b.items.length, 4)
  assert.equal(a.lives.length, 1)
  assert.equal(a.campaigns.length, 1)
  assert.equal(scopeAccount(d, rival).items.length, 0)
  assert.equal(scopeAccount(d, team).lives.length, 0)
  assert.equal(dashboard(brand).items[0].creatorId, undefined)
  assert.equal(dashboard(seller).items[0].brand, undefined)
  assert.equal(salesSummary(dashboard(brand).items, 0, Date.now()).supply, 45000)
  assert.equal(salesSummary(dashboard(seller).items, 0, Date.now()).net, 9120)
})
test('소속 변경 후에도 고정비 내역은 청구 당시 에이전시에만 보인다', () => {
  const id = run('INSERT INTO charges(campaign,brand,amount,mgmt_agency) VALUES(1,4,10000,?)', team.id)
  for (const owner of [agency, team]) {
    assert.equal(dashboard(owner).charges.some((g) => g.id === id), owner.id === team.id)
    assert.equal(scopeAccount(dashboard(admin), owner).charges.some((g) => g.id === id), owner.id === team.id)
  }
})
test('추천 후보는 소속과 쇼룸 공개 범위만 보이며 제휴 요청은 관리자 검토 후에도 셀러 수락이 필요하다', () => {
  const p = product()
  run('UPDATE users SET visible=0 WHERE id=5')
  const args = { product: p, creator: 3 }
  assert.throws(() => act(rival, 'matchCandidates', args), /권한/)
  assert.throws(() => act(seller, 'matchCandidates', args), /권한/)
  assert.deepEqual(act(team, 'matchCandidates', args).list, [])
  const picks = act(brand, 'matchCandidates', args).list
  assert.deepEqual(
    picks.map((x: Row) => x.id),
    [3],
  )
  assert.deepEqual(Object.keys(picks[0]).sort(), ['id', 'matched', 'name'])
  assert.throws(() => act(brand, 'matchRequest', { ...args, creator: 5 }), /권한/)
  assert.throws(() => act(agency, 'matchRequest', { ...args, creator: 5 }), /권한/)
  assert.throws(() => act(other, 'matchRequest', args), /권한/)
  act(agency, 'matchRequest', args)
  assert.throws(() => act(agency, 'matchRequest', args), /검토 중/)
  const id = dashboard(admin).matches[0].id
  assert.equal(dashboard(team).matches.length, 0)
  assert.equal(dashboard(seller).matches.length, 0)
  assert.throws(() => act(brand, 'matchCancel', { id }), /권한/)
  assert.throws(() => act(agency, 'matchReview', { id, status: '제안 완료' }), /권한/)
  act(seller, 'matchRequest', args)
  act(admin, 'matchReview', { id, status: '제안 완료' })
  assert.equal(dashboard(agency).matches[0].status, '제안 완료')
  assert.equal(dashboard(seller).matches[0].status, '검토 종료')
  const offer = dashboard(seller).campaigns.find((x) => x.product === p)!
  assert.equal(offer.accepted, 0)
  assert.equal(offer.confirmed, 0)
  assert.throws(() => act(admin, 'matchReview', { id, status: '제안 완료' }))
  const q = product()
  act(brand, 'matchRequest', { product: q, creator: 3 })
  const match = dashboard(brand).matches[0]
  assert.throws(() => act(admin, 'matchReview', { id: match.id, status: '반려', reply: ' ' }), /사유/)
  act(admin, 'matchReview', { id: match.id, status: '반려', reply: '조건 재확인' })
  assert.equal(dashboard(brand).matches[0].reply, '조건 재확인')
  act(brand, 'matchRequest', { product: q, creator: 3 })
  act(brand, 'matchCancel', { id: dashboard(brand).matches[0].id })
  assert.equal(dashboard(brand).matches[0].status, '취소')
  run('UPDATE users SET visible=1 WHERE id=5')
})
test('브랜드는 승인된 자사 지정 제휴 샘플만 발송하며 타사 및 TAP 제휴를 수정할 수 없다', () => {
  act(admin, 'sample', { campaign: 1, status: '승인' })
  const args = { campaign: 1, tracking: 'DEMO-NEW' }
  assert.throws(() => act(rival, 'shipSample', args), /권한/)
  assert.throws(() => act(agency, 'shipSample', args), /권한/)
  act(brand, 'shipSample', args)
  assert.equal(dashboard(seller).campaigns.find((c) => c.id === 1)?.tracking, 'DEMO-NEW')
  assert.throws(() => act(brand, 'shipSample', args), /승인/)
  const p = product()
  const tap = run("INSERT INTO tap_campaigns(name,share) VALUES('공동',70)")
  const campaign = run("INSERT INTO campaigns(product,creator,tap,accepted,sample) VALUES(?,3,?,1,'승인')", p, tap)
  assert.throws(() => act(brand, 'shipSample', { ...args, campaign }), /권한/)
  assert.throws(() => act(brand, 'brief', { campaign, must: '문구' }), /권한/)
  assert.throws(() => act(brand, 'contentReview', { campaign, status: '승인' }), /권한/)
  act(admin, 'brief', { campaign, must: '비공개' })
  assert.ok(!dashboard(brand).briefs.some((b) => b.campaign === campaign))
  run("INSERT INTO lives(campaign,title,at,status) VALUES(?,'방송',datetime('now'),'방송 예정')", campaign)
  run('INSERT INTO charges(campaign,brand,amount) VALUES(?,4,1000)', campaign)
  const d = dashboard(brand)
  assert.equal(d.lives.find((l) => l.campaign === campaign)?.person, 'TAP 참여 셀러')
  assert.equal(d.charges[0].creator, undefined)
  assert.equal(dashboard(admin).charges[0].creator, 3)
})
test('브랜드 순위·챌린지는 자사 지정 제휴 실적만 집계하며 다른 브랜드가 조회·수정하지 못한다', () => {
  const f = {
    title: '자사 챌린지',
    starts: addDays(today(), -1),
    ends: addDays(today(), 7),
    metric: '판매액',
    target: 100000,
  }
  act(brand, 'challenge', { ...f, brand: rival.id, agency: agency.id })
  const h = dashboard(brand).challenges[0]
  assert.equal(h.brand, 4)
  assert.equal(h.agency, null)
  assert.equal(h.progress.find((r: Row) => r.creator === 3).value, 76000)
  assert.equal(dashboard(seller).challenges[0].progress.length, 1)
  assert.equal(dashboard(rival).challenges.length, 0)
  assert.equal(dashboard(rival).brandRanking.length, 0)
  assert.equal(dashboard(agency).challenges.length, 0)
  assert.throws(() => act(rival, 'challenge', { ...f, id: h.id }), /권한/)
  assert.throws(() => act(agency, 'removeChallenge', { id: h.id }), /권한/)
  act(admin, 'removeChallenge', { id: h.id })
})
test('샘플 없는 제휴는 샘플 신청 없이 콘텐츠를 바로 제출할 수 있다', () => {
  const campaign = run(
    "INSERT INTO campaigns(product,creator,accepted,sample_rule) VALUES(?,3,1,'샘플 없음')",
    product(),
  )
  assert.throws(() => act(seller, 'sample', { campaign, status: '신청' }), /샘플/)
  act(seller, 'sample', { campaign, status: '콘텐츠 제출', content: 'https://www.tiktok.com/@demo/video/123' })
  assert.equal(dashboard(brand).campaigns.find((c) => c.id === campaign)?.content_review, '검토 대기')
})
test('관리자는 에이전시 전용 문구와 초대를 관리하고 다른 팀에게는 노출하지 않는다', () => {
  act(admin, 'template', { kind: '영입', owner: agency.id, title: '전용 인사말', body: '안녕하세요' })
  const t = dashboard(agency).templates.find((x) => x.title === '전용 인사말')!
  assert.equal(t.owner, agency.id)
  assert.ok(!dashboard(team).templates.some((x) => x.id === t.id))
  assert.throws(() => act(team, 'removeTemplate', { id: t.id }), /권한/)
  act(admin, 'removeTemplate', { id: t.id })
  act(admin, 'invite', { agency: agency.id, id: other.id })
  const i = dashboard(agency).invites[0]
  assert.equal(i.creator, other.id)
  assert.throws(() => act(admin, 'join', { id: i.id }), /권한/)
  act(admin, 'cancelInvite', { id: i.id })
  assert.equal(dashboard(agency).invites.length, 0)
})
