import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
import type { Row } from '../web/src/catalog.ts'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/broadcast-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
process.env.LIVE_MEDIA_ORIGINS = 'https://stream.example.test'
const { transaction, one, run } = await import('../server/db.ts')
const { change, dashboard, publicData, publicLives } = await import('../server/commerce.ts')
const user = (id: number) => one('SELECT * FROM users WHERE id=?', id)!
const act = (uid: number, action: string, body: Row) =>
  transaction(() => change(user(uid), action, body))

test('브랜드의 기본 캐릭터는 사진 등록과 소개 변경 후에도 유지되고 명시적으로 복원할 수 있다', () => {
  const brand = user(4)
  const entry = () => publicData().brands.find((x) => x.id === brand.id)
  assert.ok(brand.avatar >= 1 && brand.avatar <= 50)
  assert.equal(entry()?.avatar, brand.avatar)
  const photo = '/uploads/abcdef1234.webp'
  const profile = { name: brand.name, bio: brand.bio }
  act(4, 'profile', { ...profile, custom: photo })
  assert.equal(entry(), undefined)
  act(4, 'profile', profile)
  act(1, 'brand', { id: 4, visible: true })
  assert.equal(entry()?.custom, photo)
  act(4, 'profile', { ...profile, custom: '' })
  act(1, 'brand', { id: 4, visible: true })
  assert.equal(entry()?.custom, '')
  assert.equal(entry()?.avatar, brand.avatar)
})

test('쇼룸에는 승인된 프로필만 표시하고 수정하면 다시 검토한다', () => {
  assert.equal(publicData().creators.length, 2)
  act(3, 'profile', { name: '하린', bio: '메이크업', custom: '/img/a23.webp' })
  assert.equal(publicData().creators.length, 1)
  assert.throws(() => act(2, 'brand', { id: 3, visible: true }))
  act(1, 'brand', { id: 3, visible: true })
  assert.equal(publicData().creators.find((x) => x.id === 3)?.custom, '/img/a23.webp')
})

test('에이전시와 크리에이터는 배정된 공개 편성만 시작하고 종료한다', () => {
  const link = 'https://www.tiktok.com/@sample/live'
  const start = { id: 1, status: '방송 중', link }
  for (const uid of [4, 5]) assert.throws(() => act(uid, 'onAir', start))
  for (const url of [
    'https://example.com/@test/live',
    'https://www.tiktok.com/@test/video/1234567890',
    'https://user@www.tiktok.com/@user/live',
    'https://www.tiktok.com.evil.example/@test/live',
  ])
    assert.throws(() => act(2, 'onAir', { ...start, link: url }))
  const entry = {
    campaign: 1,
    // 크리에이터·에이전시는 지난 시각으로 편성할 수 없어 내일 날짜를 씁니다.
    at: new Date(Date.now() + 33 * 3600000).toISOString().slice(0, 10) + 'T20:00',
    title: '저녁 방송',
    status: '방송 예정',
    priority: 2,
    visible: true,
  }
  assert.throws(() => act(2, 'live', { ...entry, campaign: 2 }))
  act(2, 'live', entry)
  const row = dashboard(user(2)).lives.find((x) => x.title === entry.title)!
  assert.equal(row.visible, 0)
  assert.throws(() => act(3, 'onAir', { ...start, id: row.id }))
  act(1, 'live', { ...entry, id: row.id })
  act(2, 'onAir', { ...start, id: row.id, link: link + '?share=1' })
  assert.equal(publicLives()[0].id, row.id)
  assert.equal(publicLives()[0].link, link)
  assert.throws(() => act(3, 'onAir', start))
  act(3, 'onAir', { id: row.id, status: '종료' })
  assert.equal(publicLives()[0].status, '방송 예정')
  act(3, 'onAir', start)
  act(2, 'onAir', { id: 1, status: '종료' })
})

test('제휴 기간에만 방송을 시작하고 제휴가 끝난 뒤에도 방송은 종료할 수 있다', () => {
  const entry = { campaign: 1, title: '기간 검사', status: '방송 예정', at: '2026-12-13T20:00', priority: 1, visible: true }
  act(1, 'live', entry)
  const { id } = one('SELECT id FROM lives WHERE title=?', entry.title)!
  const start = { id, status: '방송 중', link: 'https://www.tiktok.com/@sample/live' }
  try {
    run("UPDATE campaigns SET starts='2099-12-31' WHERE id=1")
    assert.throws(() => act(3, 'onAir', start), /진행 중인 제휴/)
    assert.throws(() => act(1, 'live', { ...entry, ...start }), /진행 중인 제휴/)
    run('UPDATE campaigns SET starts=NULL WHERE id=1')
    act(3, 'onAir', start)
    run('UPDATE campaigns SET closed=1 WHERE id=1')
    assert.throws(() => act(2, 'onAir', start), /진행 중인 제휴/)
    act(3, 'onAir', { id, status: '종료' })
    assert.equal(one('SELECT status FROM lives WHERE id=?', id)!.status, '종료')
  } finally {
    run('UPDATE campaigns SET starts=NULL,closed=0 WHERE id=1')
  }
})

test('승인된 HTTPS 송출 주소만 방송 중에 공개한다', () => {
  const stream = 'https://stream.example.test/main.m3u8'
  const entry = {
    campaign: 1,
    at: '2026-12-13T20:00',
    title: '동시 송출',
    status: '방송 예정',
    image: '/img/hero-m.webp',
    visible: true,
    priority: 1,
    stream,
  }
  assert.throws(() => act(2, 'live', entry))
  assert.throws(() => act(1, 'live', { ...entry, stream: '', status: '방송 중' }))
  for (const invalid of [
    stream + '?secret=key',
    stream + '#fragment',
    stream.replace('https:', 'http:'),
    stream.replace('stream.', 'user@stream.'),
    stream.replace('stream.', 'untrusted.'),
  ]) {
    assert.throws(() => act(1, 'live', { ...entry, stream: invalid }))
  }
  act(1, 'live', entry)
  const { id } = dashboard(user(1)).lives.find((x) => x.title === entry.title)!
  const assigned = dashboard(user(3)).lives.find((x) => x.id === id)!
  assert.equal(assigned.stream, undefined)
  assert.equal(assigned.hasStream, true)
  const exposed = () => publicLives().find((x) => x.id === id)?.stream
  assert.equal(exposed(), null)
  act(3, 'onAir', { id, status: '방송 중' })
  assert.equal(exposed(), stream)
  act(2, 'onAir', { id, status: '종료' })
  assert.equal(exposed(), null)
})

test('숏폼 커머스의 중복, 소속, 공개 및 상품 권한을 검사한다', () => {
  const post = {
    campaign: 1,
    title: '체험 영상',
    post: 'https://www.tiktok.com/@sample/video/12345678901234567',
    visible: true,
  }
  assert.throws(() => act(2, 'commercePost', { ...post, campaign: 2 }))
  assert.throws(() => act(3, 'commercePost', { ...post, post: '1234' }))
  act(2, 'commercePost', post)
  assert.throws(() => act(3, 'commercePost', post))
  const item = dashboard(user(3)).lives.find((x) => x.post === '12345678901234567')!
  assert.equal(item.visible, 0)
  act(1, 'live', { ...item, visible: true })
  assert.equal(publicLives().find((l) => l.id === item.id)?.product, 1)
  act(1, 'review', { id: 1, status: '승인', visible: false })
  assert.equal(publicLives().find((l) => l.id === item.id)?.productName, null)
})
