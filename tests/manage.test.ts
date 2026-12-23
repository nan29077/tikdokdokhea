import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/manage-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, account } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const admin = user(1),
  agency = user(2),
  creator = user(3),
  brand = user(4)
const act = (u: Row, a: string, b: Row) => transaction(() => change(u, a, b))
// 방송 편성은 지난 시각을 받지 않으므로 항상 7일 뒤로 잡습니다.
const planAt = new Date(Date.now() + 7 * 86400000 + 9 * 3600000).toISOString().slice(0, 10) + 'T20:00'
const plan = { title: '편성', at: planAt, image: '', link: '', post: '', priority: 1 }

test('creator plans start unpublished', () => {
  act(creator, 'live', { ...plan, campaign: 1, status: '방송 예정' })
  assert.ok(dashboard(admin).lives.some((l) => !l.visible))
})

test('partners submit only plans and highlights', () => {
  assert.throws(() => act(creator, 'live', { ...plan, campaign: 1, status: '종료' }), /방송 예정/)
  assert.throws(() => act(creator, 'live', { ...plan, campaign: 1, status: '방송 중', link: 'https://www.tiktok.com/@a/live' }))
})

test('agency invite candidates are public creators without an agency', () => {
  assert.deepEqual(dashboard(agency).candidates.map((x) => x.id), [5])
  act(agency, 'invite', { id: 5 })
  assert.equal(dashboard(agency).candidates.length, 0)
  assert.equal(dashboard(creator).candidates.length, 0)
})

test('deletion only while nothing depends on the row', () => {
  // Seeded product has campaigns and orders.
  assert.throws(() => act(admin, 'removeProduct', { id: 1 }), /삭제할 수 없습니다/)
  assert.throws(() => act(admin, 'removeSku', { id: 1 }), /삭제할 수 없습니다/)
  assert.throws(() => act(admin, 'removeCampaign', { id: 1 }), /삭제할 수 없습니다/)
  assert.throws(() => act(admin, 'removeShop', { id: 1 }), /삭제할 수 없습니다/)

  act(brand, 'product', { name: '삭제 후보', info: '설명', external: 'DEL-1' })
  const p = dashboard(brand).products.find((x) => x.name === '삭제 후보')!
  act(admin, 'sku', { product: p.id, name: '기본', stock: 3, cost: 1, price: 2, rate: 1 })
  act(admin, 'review', { id: p.id, status: '승인', visible: false })
  assert.throws(() => act(brand, 'removeProduct', { id: p.id }), /권한/)
  act(admin, 'offer', { id: p.id, creator: 3 })
  const c = dashboard(admin).campaigns.find((x) => x.product === p.id)!
  act(admin, 'removeCampaign', { id: c.id })
  const sku = dashboard(admin).skus.find((x) => x.product === p.id)!
  act(admin, 'removeSku', { id: sku.id })
  act(admin, 'removeProduct', { id: p.id })
  assert.equal(one('SELECT 1 FROM products WHERE id=?', p.id), undefined)

  act(brand, 'product', { name: '검토 중 상품', info: '설명', external: 'DEL-2' })
  const q = dashboard(brand).products.find((x) => x.name === '검토 중 상품')!
  act(brand, 'removeProduct', { id: q.id })
  assert.equal(one('SELECT 1 FROM evidence WHERE product=?', q.id), undefined)

  act(admin, 'shop', { brand: 4, name: '빈 상점', external: 'EMPTY' })
  const shop = one("SELECT id FROM shops WHERE external='EMPTY'")!
  act(admin, 'scope', { id: shop.id, grants: ['상품'] })
  act(admin, 'removeShop', { id: shop.id })
  assert.equal(one('SELECT 1 FROM shop_scopes WHERE shop=?', shop.id), undefined)
})

test('partners delete only their unpublished broadcasts', () => {
  const draft = dashboard(creator).lives.find((l) => !l.visible)!
  assert.throws(() => act(user(5), 'removeLive', { id: draft.id }))
  const published = dashboard(creator).lives.find((l) => l.visible)!
  assert.throws(() => act(creator, 'removeLive', { id: published.id }), /관리자/)
  act(agency, 'removeLive', { id: draft.id })
  assert.equal(one('SELECT 1 FROM lives WHERE id=?', draft.id), undefined)
  act(admin, 'removeLive', { id: published.id })
})

test('초대는 공개 크리에이터만, 소속되면 다른 초대를 마감하고 대기 초대는 취소할 수 있다', () => {
  const hidden = user(account('비공개 크리에이터', 'creator'))
  assert.throws(() => act(agency, 'invite', { id: hidden.id }), /쇼룸에 공개된/)
  const other = user(account('두 번째 MCN', 'agency'))
  act(other, 'invite', { id: 5 })
  const mine = () => dashboard(other).invites.find((i) => i.creator === 5)!
  assert.throws(() => act(agency, 'cancelInvite', { id: mine().id }), /대기 중인 초대/)
  act(other, 'cancelInvite', { id: mine().id })
  assert.equal(mine(), undefined)
  act(other, 'invite', { id: 5 })
  const first = dashboard(user(5)).invites.find((i) => i.agency === agency.id)!
  act(user(5), 'join', { id: first.id })
  assert.equal(mine().status, '다른 곳 소속')
  assert.throws(() => act(other, 'cancelInvite', { id: mine().id }), /대기 중인 초대/)
})

test('수동 주문은 옵션 불일치와 재고 부족을 구분해 알린다', () => {
  assert.throws(() => act(admin, 'order', { external: 'MSG-1', campaign: 1, sku: 999, qty: 1 }), /옵션이 아닙니다/)
  assert.throws(() => act(admin, 'order', { external: 'MSG-2', campaign: 1, sku: 1, qty: 9999 }), /재고가 부족/)
})

test('관리자가 추천 코드를 부여하고, 코드로 신청한 크리에이터는 승인 시 그 MCN 소속이 된다', () => {
  assert.throws(() => act(agency, 'agencyCode', { id: agency.id, code: 'MINE' }), /권한/)
  assert.throws(() => act(admin, 'agencyCode', { id: agency.id, code: 'a!' }), /4~12자/)
  act(admin, 'agencyCode', { id: agency.id, code: 'bricks7' })
  assert.equal(user(agency.id).code, 'BRICKS7')
  const other = one("SELECT id FROM users WHERE name='두 번째 MCN'")!
  assert.throws(() => act(admin, 'agencyCode', { id: other.id, code: 'BRICKS7' }), /이미 다른 곳/)
  act(admin, 'agencyCode', { id: other.id, code: '' })
  assert.match(user(other.id).code, /^[A-Z2-9]{6}$/)
  const guest = account('추천 신청자')
  const request = transaction(() =>
    one(
      "INSERT INTO requests(kind,uid,contact,detail) VALUES('creator',?,'01000000000',?) RETURNING id",
      guest,
      JSON.stringify({ handle: 'ref', agency: '브릭스 MCN', code: 'BRICKS7', agencyId: agency.id }),
    ),
  )!
  act(admin, 'request', { id: request.id, status: '승인' })
  assert.equal(user(guest).agency, agency.id)
  assert.ok(dashboard(agency).invites.some((i) => i.creator === guest && i.status === '추천 가입'))
})

test('MCN·에이전시는 관리자 승인과 함께 추천 코드를 자동으로 받는다', () => {
  const guest = account('새 MCN')
  const request = transaction(() =>
    one("INSERT INTO requests(kind,uid,contact,detail) VALUES('agency',?,'01000000000','{}') RETURNING id", guest),
  )!
  assert.equal(user(guest).code, null)
  act(admin, 'request', { id: request.id, status: '승인' })
  assert.match(user(guest).code, /^[A-Z2-9]{6}$/)
})
