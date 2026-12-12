import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync } from 'node:fs'
mkdirSync('tmp', { recursive: true })
process.env.DATA_DIR = mkdtempSync('tmp/tiktok-')
process.argv.push('--dev')
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
const { one, run } = await import('../server/db.ts')
const { normalizeHandle, parsePost, account, saveVerified, publicClips } = await import('../server/tiktok.ts')

test('handle normalization', () => {
  assert.equal(normalizeHandle('@Harin.Live'), 'harin.live')
  assert.equal(normalizeHandle('https://www.tiktok.com/@New_Star?lang=ko'), 'new_star')
  assert.equal(normalizeHandle('bad handle!'), '')
  assert.equal(normalizeHandle('a'), '')
  assert.equal(normalizeHandle('ends.'), '')
})
test('post URL parsing accepts only TikTok posts', () => {
  assert.deepEqual(parsePost('https://www.tiktok.com/@harin/video/7234567890123456789'), {
    handle: 'harin',
    post: '7234567890123456789',
  })
  assert.equal(parsePost('https://www.tiktok.com/player/v1/7234567890123456789')?.post, '7234567890123456789')
  assert.equal(parsePost('http://www.tiktok.com/@harin/video/7234567890123456789'), null)
  assert.equal(parsePost('https://evil.com/@harin/video/7234567890123456789'), null)
  assert.equal(parsePost('https://www.tiktok.com/@harin/live'), null)
})
test('signup handle becomes the suggested account and verification wins', () => {
  run(
    "INSERT INTO requests(kind,uid,contact,detail,status) VALUES('creator',3,'010','{\"handle\":\"harin\"}','승인')",
  )
  assert.equal(account(3)?.handle, 'harin')
  assert.equal(account(3)?.suggested, 1)
  run("INSERT INTO tiktok_accounts(uid,handle) VALUES(5,'harin_real')")
  saveVerified(3, 'harin_real', '하린')
  assert.equal(one('SELECT handle,verified FROM tiktok_accounts WHERE uid=3')?.verified, 1)
  assert.equal(one('SELECT handle FROM tiktok_accounts WHERE uid=5')?.handle, null)
})
test('크리에이터와 관리자의 공개 숏폼만 표시한다', () => {
  run("INSERT INTO tiktok_clips(uid,post,title,created,source) VALUES(3,'7234567890123456789','a','2026-12-12','링크')")
  run("INSERT INTO tiktok_clips(uid,post,title,created,source) VALUES(4,'7234567890123456780','b','2026-12-12','링크')")
  run("INSERT INTO tiktok_clips(uid,post,title,created,source,visible) VALUES(3,'7234567890123456781','c','2026-12-12','링크',0)")
  run("INSERT INTO tiktok_clips(uid,post,title,created,source) VALUES(1,'7234567890123456782','d','2026-12-13','링크')")
  assert.deepEqual(publicClips().map((x) => x.title), ['d','a'])
})
