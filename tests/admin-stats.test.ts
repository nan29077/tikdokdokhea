import test from 'node:test'
import assert from 'node:assert/strict'
import { adminTasks, chargeSummary, databaseDay, salesSummary } from '../web/src/adminStats.ts'

test('실결제액은 취소·미입금을 제외하고 완료된 환불만 차감하며 지급일은 한국 날짜를 쓴다', () => {
  assert.equal(databaseDay('2026-12-31 15:00:00'), '2027-01-01')
  const rows = ['결제 대기', '입금 확인 중', '취소', '결제 완료', '부분 환불', '환불 대기', '환불 완료'].map((status) => ({
    status, total: 11000, refund: status === '환불 완료' ? 11000 : status.includes('환불') ? 5500 : 0,
  }))
  assert.deepEqual(chargeSummary(rows), {
    pending: 22000, paid: 44000, refunded: 16500, refundPending: 5500, net: 27500,
  })
})

test('관리자 판매 요약은 한국 날짜로 집계하고 취소·반품과 확정액 0원을 구분한다', () => {
  const now = Date.parse('2026-12-14T00:05:00+09:00')
  const line = { created: '2026-12-13 15:00:00', price: 1000, qty: 2, estimate: 200, status: '배송 완료' }
  const items = [
    { ...line, actual: 0 },
    { ...line, actual: 150 },
    { ...line, status: '반품', actual: 50 },
    { ...line, status: '취소' },
    { ...line, created: '2026-12-13 14:59:59' },
    { ...line, created: '2026-12-07 15:00:00' },
    { ...line, created: '2026-12-07 14:59:59' },
  ]
  const today = salesSummary(items, 1, now)
  assert.equal(today.sales, 4000)
  assert.equal(today.qty, 4)
  assert.equal(today.actual, 150)
  assert.equal(today.estimate, 400)
  assert.equal(today.settled, 2)
  assert.equal(today.count, 4)
  assert.equal(today.stages.find((x) => x.label === '반품')?.amount, 2000)
  assert.equal(salesSummary(items, 7, now).count, 6)
  assert.equal(salesSummary(items, 0, now).count, 7)
  assert.equal(salesSummary([], 30, now).sales, 0)
})

test('관리자 확인 업무는 TAP과 지정 제휴를 분리하고 종료된 제휴와 확정된 항목을 제외한다', () => {
  const data = {
    campaigns: [
      { tap: 3, stage: '진행', accepted: 1, confirmed: 0, content_review: '검토 대기' },
      { stage: '진행', accepted: 1, confirmed: 1, content_review: '검토 대기' },
      { stage: '종료', accepted: 1, confirmed: 0, sample: '신청' },
    ],
    requests: [
      { kind: '문의', status: '접수' },
      { kind: 'creator', status: '검토' },
    ],
    links: [{ status: '승인 대기' }],
    items: [
      { status: '배송 완료', actual: 0 },
      { status: '배송 완료', actual: null },
    ],
    products: [],
    charges: [],
    anomalies: [],
    tapProducts: [],
    lives: [],
    violations: [],
  }
  assert.deepEqual(
    adminTasks(data, 0).map((t) => [t.key, t.count]),
    [
      ['ask', 1],
      ['apply', 1],
      ['links', 1],
      ['tapOffers', 1],
      ['offers', 1],
      ['orders', 1],
    ],
  )
})
