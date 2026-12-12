import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { initial, themes } from '../web/src/catalog.ts'
import { designs, pages } from '../web/src/studio.ts'
import { shareCard } from '../web/src/shareCards.ts'
import { shareHtml, tunnelOrigin } from '../server/share.ts'

test('개발용 임시 주소만 공유 카드에 반영하고 운영 주소는 고정한다', () => {
  const host = 'studio-morning-12.trycloudflare.com'
  assert.equal(tunnelOrigin(true, host), 'https://' + host)
  assert.equal(tunnelOrigin(true, host.toUpperCase() + ':443'), 'https://' + host)
  assert.equal(tunnelOrigin(false, host), undefined)
  for (const value of [
    undefined,
    'localhost:3098',
    'trycloudflare.com',
    'a.' + host,
    host + '.example.com',
    host + ':3098',
    host + '@example.com',
    'https://' + host,
  ])
    assert.equal(tunnelOrigin(true, value), undefined)
})

test('공개 주소와 표시 옵션만 공유하며 게시된 메인 버전과 테마를 따른다', () => {
  assert.equal(shareCard('/', '', initial).image, '/share/studio-1.jpg')
  assert.equal(shareCard('/', '?design=5', initial).image, '/share/studio-1.jpg')
  assert.equal(shareCard('/', '?theme=17', { ...initial, version: 'v2' }).path, '/?theme=17')
  assert.equal(
    shareCard('/', '', { ...initial, version: 'v2', theme: 17 }).image,
    '/share/tower-17.jpg',
  )
  assert.equal(
    shareCard('/v1', '?design=99', { ...initial, studioTheme: 4 }).image,
    '/share/studio-4.jpg',
  )
  assert.equal(
    shareCard('/v1/brands', '?design=2&token=secret&brand=1', initial).path,
    '/v1/brands?design=2',
  )
  assert.equal(
    shareCard('/floor/4', '?brand=33&theme=25&view=creators', initial).path,
    '/floor/4?theme=25&brand=33',
  )
  assert.equal(shareCard('/dashboard', '?token=abc', initial).path, '/')
  assert.equal(shareCard('//other.site', '?design=7', initial).path, '/')
  const html = shareHtml(
    '<html><head><title>기본</title></head></html>',
    'https://example.com',
    '/floor/3',
    '?view=creators&theme=17&code=abc',
    initial,
  )
  assert.match(
    html,
    /og:url" content="https:\/\/example.com\/floor\/3\?theme=17&amp;view=creators"/,
  )
  assert.match(html, /og:image" content="https:\/\/example.com\/share\/tower-17.jpg"/)
  assert.doesNotMatch(html, /code=|abc|기본/)
  assert.equal(html.match(/<title>/g)?.length, 1)
})
test('공유 카드 파일과 메뉴별 미리보기 정보를 검증한다', async () => {
  const images = new Set<string>()
  for (const [n] of designs.entries())
    images.add(shareCard('/v1', '?design=' + (n + 1), initial).image)
  for (const [n] of themes.entries())
    images.add(shareCard('/v2', '?theme=' + (n + 1), initial).image)
  for (const [n, [slug, title]] of pages.entries()) {
    const card = shareCard('/v1/' + slug, '', initial)
    const floor = shareCard('/floor/' + n, '?theme=23', initial)
    images.add(card.image)
    assert.ok(card.title.includes(title))
    assert.equal(floor.title, card.title)
    assert.equal(floor.description, card.description)
    assert.equal(floor.image, '/share/tower-23.jpg')
  }
  assert.equal(images.size, designs.length + themes.length + pages.length)
  for (const file of images) {
    const { format, width, height } = await sharp('web/public' + file).metadata()
    assert.deepEqual([format, width, height], ['jpeg', 1200, 630], file)
  }
})
