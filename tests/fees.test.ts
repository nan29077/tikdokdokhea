// 수수료 관리: 종류별 일괄 기본값, 브랜드·에이전시·셀러 개별 지정 우선, 에이전시의 소속 셀러 지정, 환불 규칙, 결제사 선택
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/fees-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
delete process.env.TOSS_CLIENT_KEY
delete process.env.TOSS_SECRET_KEY
const { transaction, one } = await import('../server/db.ts')
const { change, dashboard } = await import('../server/commerce.ts')
const { feeFor, activePg } = await import('../server/fees.ts')
const { refundRate } = await import('../server/billing.ts')
const { addDays, today } = await import('../server/cap.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const admin = user(1),
  agency = user(2),
  harin = user(3),
  brand = user(4),
  yunseul = user(5)
const act = (u: Row, a: string, b: Row) => transaction(() => change(u, a, b))

test('일괄 기본값이 적용되고, 개별 지정이 있으면 개별 값이 먼저 적용된다', () => {
  assert.equal(feeFor('fixed_platform', { brand: 4, creator: 5 }).value, 20)
  act(admin, 'feeRule', { kind: 'fixed_platform', target: 0, rate: 15 })
  assert.deepEqual(feeFor('fixed_platform', { brand: 4, creator: 5 }), { value: 15, source: '관리자 일괄' })
  act(admin, 'feeRule', { kind: 'fixed_platform', target: 4, rate: 12 })
  assert.equal(feeFor('fixed_platform', { brand: 4, creator: 5 }).value, 12, '브랜드 개별')
  act(admin, 'feeRule', { kind: 'fixed_platform', target: 2, rate: 10 })
  assert.equal(feeFor('fixed_platform', { brand: 4, creator: 3 }).value, 10, '에이전시 개별이 브랜드보다 우선')
  act(admin, 'feeRule', { kind: 'fixed_platform', target: 3, rate: 8 })
  assert.equal(feeFor('fixed_platform', { brand: 4, creator: 3 }).value, 8, '셀러 개별이 가장 우선')
  assert.throws(() => act(admin, 'feeRule', { kind: 'product_rate', target: 3, rate: 10 }), /지정할 수 없습니다/)
  assert.throws(() => act(admin, 'feeRule', { kind: 'fixed_platform', target: 0, rate: 120 }), /0~100/)
  const r = one("SELECT id FROM fee_rules WHERE kind='fixed_platform' AND target=3")!
  act(admin, 'feeRuleRemove', { id: r.id })
  assert.equal(feeFor('fixed_platform', { brand: 4, creator: 3 }).value, 10, '지우면 다음 순서 값')
})

test('에이전시는 소속 셀러에게만 관리 수수료를 일괄·개별로 정한다', () => {
  assert.throws(() => act(agency, 'feeRule', { kind: 'fixed_platform', target: 0, rate: 5 }), /관리 수수료만/)
  assert.throws(() => act(agency, 'feeRule', { kind: 'mgmt_fee', target: 5, rate: 30 }), /소속 셀러/)
  act(admin, 'feeRule', { kind: 'mgmt_fee', target: 0, rate: 25 })
  assert.equal(feeFor('mgmt_fee', { creator: 3 }).value, 25)
  act(agency, 'feeRule', { kind: 'mgmt_fee', target: 0, rate: 18 })
  assert.deepEqual(feeFor('mgmt_fee', { creator: 3 }), { value: 18, source: '에이전시 일괄' })
  act(agency, 'feeRule', { kind: 'mgmt_fee', target: 3, rate: 15 })
  assert.equal(feeFor('mgmt_fee', { creator: 3 }).value, 15)
  act(admin, 'feeRule', { kind: 'mgmt_fee', target: 3, rate: 12 })
  assert.equal(feeFor('mgmt_fee', { creator: 3 }).value, 12, '관리자 개별 지정이 에이전시보다 우선')
  const d = dashboard(agency)
  assert.ok(d.feeAdmin!.kinds.every((k: Row) => k.agency))
  assert.ok(d.feeAdmin!.people.every((p: Row) => p.role === 'creator'))
  assert.ok(d.feeAdmin!.rules.every((r: Row) => r.owner === 2))
  assert.equal(dashboard(brand).feeAdmin, null)
  assert.equal(dashboard(brand).feeMine.product_rate.value, 12)
})

test('주문과 고정비 청구에 그때의 수수료율이 기록된다', () => {
  act(admin, 'feeRule', { kind: 'commission_platform', target: 0, rate: 5 })
  act(admin, 'order', { campaign: 1, sku: 1, qty: 1, external: 'FEE-1', channel: 'LIVE' })
  const i = one("SELECT i.* FROM items i JOIN orders o ON o.id=i.oid WHERE o.external='FEE-1'")!
  assert.equal(i.platform_rate, 5)
  assert.equal(i.mgmt_agency, 2, '소속 등록 에이전시')
  assert.equal(i.mgmt_rate, 20, 'LIVE 관리 수수료 기본값')
  const fee = (dashboard(agency).fees as Row[]).find((f) => f.creator === 3)
  assert.ok(fee && fee.fee > 0, '소속 계약이 없어도 관리 수수료 정산에 잡힌다')
})

test('관리자가 환불 규칙을 바꾸면 바로 적용되고, 결제사는 준비된 곳만 쓴다', () => {
  assert.equal(refundRate('브랜드 취소', addDays(today(), 2) + 'T20:00'), 50)
  act(admin, 'refundRules', { days1: 7, refund1: 100, days2: 2, refund2: 70, refund3: 10, creatorNoShow: 100, operatorCancel: 90 })
  assert.equal(refundRate('브랜드 취소', addDays(today(), 3) + 'T20:00'), 70)
  assert.equal(refundRate('브랜드 취소', addDays(today(), 0) + 'T20:00'), 10)
  assert.equal(refundRate('운영 사정 취소'), 90)
  assert.throws(() => act(admin, 'refundRules', { days1: 2, refund1: 100, days2: 3, refund2: 50, refund3: 0, creatorNoShow: 100, operatorCancel: 100 }), /앞 구간/)
  assert.throws(() => act(brand, 'refundRules', { days1: 7, refund1: 100, days2: 2, refund2: 70, refund3: 10, creatorNoShow: 100, operatorCancel: 90 }), /권한/)
  act(admin, 'pgSetting', { pg: 'cj' })
  assert.equal(activePg(), '', 'CJ PG는 규격 적용 전, 토스는 키 없음')
  assert.equal(dashboard(admin).feeAdmin!.pg!.selected, 'cj')
  assert.throws(() => act(admin, 'pgSetting', { pg: 'nope' }))
})
