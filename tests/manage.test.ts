import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/manage-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const admin = user(1),
  agency = user(2),
  creator = user(3),
  brand = user(4)
const act = (u: Row, a: string, b: Row) => transaction(() => change(u, a, b))
const plan = { title: '편성', at: '2026-12-20T20:00', image: '', link: '', post: '', priority: 1 }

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
