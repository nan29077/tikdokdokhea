import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/sales-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { transaction, one, account } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const admin = user(1),
  agency = user(2),
  creator = user(3),
  brand = user(4),
  other = user(5)
const act = (u: Row, a: string, b: Row) => transaction(() => change(u, a, b))
const save = (a: string, b: Row) => act(admin, a, b)
test('role boundaries', () => {
  assert.throws(() => act(brand, 'review', { id: 1, status: '승인' }))
  assert.throws(() => act(creator, 'training', { campaign: 2 }))
  assert.throws(() => act(agency, 'publish', {}))
  assert.throws(() => act(other, 'accept', { campaign: 1 }))
  assert.throws(() => dashboard(user(account('승인 대기'))))
  assert.equal(dashboard(agency).campaigns.length, 1)
  assert.equal(dashboard(other).campaigns.length, 1)
  assert.equal(dashboard(user(account('다른 브랜드', 'brand'))).items.length, 0)
  assert.equal(dashboard(creator).skus[0].cost, undefined)
  assert.equal(dashboard(brand).items[0].actual, undefined)
  assert.equal(dashboard(agency).items[0].cost, undefined)
})
test('proposal, two creators, production and reconciliation', () => {
  act(brand, 'product', { name: '시연 제품', info: '판매 위임 확인', external: 'P2' })
  save('review', { id: 2, status: '승인', visible: true })
  save('sku', { product: 2, stock: 10, name: '소형', cost: 1000, price: 2500, rate: 10 })
  for (const u of [creator, other]) {
    const campaign = u.id === 3 ? 3 : 4
    save('offer', { id: 2, creator: u.id })
    act(u, 'accept', { campaign })
    assert.equal(one('SELECT confirmed FROM campaigns WHERE id=?', campaign)?.confirmed, 0)
    save('confirm', { id: campaign, confirmed: true })
    save('training', { campaign, lesson: '리허설 완료', sample: '수령' })
    save('live', {
      campaign,
      at: '2026-12-15T15:00',
      title: '상품 방송',
      priority: 5,
      status: '방송 예정',
    })
    const order = { campaign, external: 'QA-' + campaign, sku: 3, qty: 2 }
    save('order', order)
    assert.ok(save('order', order).duplicate)
  }
  assert.equal(dashboard(brand).lives.filter((x) => x.campaign > 2).length, 2)
  save('terms', { id: 3, price: 3000, cost: 900, rate: 8 })
  assert.equal(dashboard(creator).items[0].estimate, 500)
  assert.throws(() =>
    save('order', {
      external: 'err',
      campaign: 3,
      lines: [
        { sku: 3, qty: 1 },
        { sku: 3, qty: 20 },
      ],
    }),
  )
  assert.equal(one("SELECT * FROM orders WHERE external='err'"), undefined)
  assert.equal(one('SELECT stock FROM skus WHERE id=3')?.stock, 6)
  for (const id of [5, 6]) {
    save('shipping', { id, status: '배송 중' })
    save('shipping', { id, status: '배송 완료' })
  }
  save('shipping', { id: 6, status: '반품' })
  save('shipping', { id: 6, status: '반품' })
  assert.equal(one('SELECT stock FROM skus WHERE id=3')?.stock, 8)
  assert.equal(dashboard(other).items[0].estimate, 0)
  save('settle', { id: 5, payment: '플랫폼', actual: 490 })
  assert.throws(() => save('settle', { id: 5, payment: '별도 계약', actual: 490 }))
  assert.equal(dashboard(creator).items[0].actual, 490)
})
