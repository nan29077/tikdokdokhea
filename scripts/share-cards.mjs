// Render local layouts once. No browser or image server is needed at runtime.
import { chromium } from 'playwright-core'
import { mkdirSync, readFileSync } from 'node:fs'
import { initial, themes } from '../web/src/catalog.ts'
import { designs, pages } from '../web/src/studio.ts'
import { menuCards, studioCard, towerCard } from '../web/src/shareCards.ts'

const browser = await chromium.launch({ channel: 'chrome' })
const output = new URL('../web/public/share/', import.meta.url)
mkdirSync(output, { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await page.goto(new URL('share-card.html', import.meta.url).href)
  await page
    .locator('header')
    .evaluate(
      (el, svg) => el.insertAdjacentHTML('beforeend', svg),
      readFileSync(new URL('../web/public/wordmark.svg', import.meta.url), 'utf8'),
    )
  async function render(key, src, copy, style = '', pink = '#ff2858', mint = '#25f4ee') {
    await page.evaluate(
      async ({ src, copy, style, pink, mint }) => {
        const el = document.querySelector('main'),
          art = document.querySelector('#art')
        el.className = style
        el.style.setProperty('--pink', pink)
        el.style.setProperty('--mint', mint)
        art.src = '../web/public' + src
        document.querySelector('h1 span').textContent = copy[0]
        document.querySelector('h1 strong').textContent = copy[1]
        const title = document.querySelector('h1')
        let size = 92
        title.style.fontSize = size + 'px'
        await art.decode()
        await document.fonts.ready
        while (title.offsetWidth > 558 && size > 50) title.style.fontSize = --size + 'px'
        if (
          title.offsetWidth > 558 ||
          !document.fonts.check('900 92px "Noto Sans KR Variable"', '라이브 쇼핑')
        )
          throw Error('Check font or copy')
      },
      { src, copy, style, pink, mint },
    )
    await page.screenshot({ type: 'jpeg', quality: 92, path: 'web/public/share/' + key + '.jpg' })
  }
  for (const [i, design] of designs.entries()) {
    const style = ['', 'serif', '', '', '', '', '', 'serif', 'silver', 'party'][i]
    await render(
      'studio-' + (i + 1),
      initial.images[design[6]],
      studioCard,
      style,
      design[4],
      design[5],
    )
  }
  for (const [i, [slug, , image]] of pages.entries())
    await render(slug, initial.images[image], menuCards[i])
  for (const i of themes.keys())
    await render('tower-' + (i + 1), '/img/t' + (i + 1) + '.webp', towerCard, 'tower')
  console.log('공유 이미지 ' + (designs.length + pages.length + themes.length) + '장 생성 완료')
} finally {
  await browser.close()
}
