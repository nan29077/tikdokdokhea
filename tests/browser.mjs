import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
const root = 'http://127.0.0.1:13098'
const folder = 'tmp/browser-' + Date.now()
mkdirSync(folder, { recursive: true })
const child = spawn(process.execPath, ['server/index.ts', '--dev'], {
  env: {
    ...process.env,
    DEMO: 'true',
    NODE_ENV: 'test',
    PORT: '13098',
    ORIGIN: root,
    DATA_DIR: folder,
  },
  stdio: 'inherit',
  windowsHide: true,
})
let browser
try {
  for (let i = 0; i < 100; i++) {
    if (
      await fetch(root + '/api/public')
        .then((r) => r.ok)
        .catch(() => false)
    )
      break
    await new Promise((r) => setTimeout(r, 150))
  }
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const errors = []
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(7000)
  page.on('pageerror', (e) => errors.push(e.message))
  const locator = (s) => page.locator(s).first()
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  const goto = async (p, s) => {
    await page.goto(root + p)
    await locator(s).waitFor()
  }
  async function widthCheck() {
    await page.evaluate(() => document.fonts.ready)
    const w = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(w <= 1, page.url() + ' overflow ' + w)
  }
  const post = async (p, b, code = 200) => {
    const r = await page.request.post(root + '/api/' + p, { data: b, headers: { origin: root } })
    assert.equal(r.status(), code, p + ' ' + (await r.text()))
    return r.json()
  }
  const close = () => button('닫기').click()
  async function form(k, fields) {
    await button(k).click()
    if (k === '문의하기') {
      await page.getByRole('button', { name: /1:1 채팅 상담/ }).click()
      const more = button('새 문의 남기기')
      if (await more.isVisible()) await more.click()
    }
    for (const [key, val] of Object.entries(fields))
      await page.fill('dialog [name="' + key + '"]', val)
    await page.fill('dialog [name=contact]', '00000000000')
    await page.check('dialog input[type=checkbox]')
    await page.click('dialog form button')
    await locator(k === '문의하기' ? '.chatHistory .mine' : '.done').waitFor()
    await close()
  }
  async function checkLogo() {
    await page.waitForFunction(() => {
      const logo = document.querySelector('.logo[aria-label="TikTok똑해"] use')
      const icons = [...document.querySelectorAll('.logo img')]
      return (
        icons.length > 0 &&
        icons.every((img) => {
          const inverse = img.closest('.stage, .loginArt')
          return (
            img.naturalWidth > 0 &&
            img.getAttribute('src') === (inverse ? '/mark.svg#inverse' : '/mark.svg')
          )
        }) &&
        logo?.getBBox().width > 0
      )
    })
  }
  async function demo(name) {
    await goto('/login', '.demos')
    await checkLogo()
    await button(name + ' 체험').click()
    await locator('.metrics').waitFor()
    await checkLogo()
    await widthCheck()
  }
  for (const mobile of [false, true]) {
    await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 900 })
    await goto('/', '.slides')
    await checkLogo()
    assert.equal(await page.locator('.rail button').count(), 9)
    assert.equal(await page.getByText('공간 둘러보기').count(), 0)
    await button('LIVE').click()
    await button('예고편 재생').click()
    await page.waitForFunction(() => document.querySelector('dialog video')?.currentTime > 0)
    await button('숏폼').click()
    await page.locator('dialog .demoStory').evaluate((v) => v.play())
    await page.waitForFunction(() => document.querySelector('dialog video')?.currentTime > 0)
    await close()
    await button('문의하기').click()
    await page.getByRole('button', { name: /챗봇 FAQ/ }).click()
    await page.getByRole('button', { name: /브랜드 입점은/ }).click()
    await page.locator('.faqBot strong').waitFor()
    await close()
    await widthCheck()
    await form('브랜드 입점 신청', {
      company: '테스트',
      manager: 'test',
      quantity: '10',
      link: 'https://example.com',
    })
    await form('MCN·에이전시 제휴 신청', {
      company: '제휴',
      manager: 'test',
      size: '10',
      channel: '@test',
    })
    await form('크리에이터 참여 신청', { handle: '@test', field: '뷰티', experience: '처음' })
    await page.keyboard.press('End')
    await page.waitForFunction(
      () => document.querySelector('.current')?.textContent === '라이브 스튜디오',
    )
    await goto('/v2', '.floorCard')
    await checkLogo()
    await widthCheck()
    if (mobile) {
      await button('LIVE').click()
      await locator('dialog .player').waitFor()
    }
    await page.locator('.playerTabs button').last().click()
    await locator('.demoStory').waitFor()
    await button('다음 숏폼').click()
    assert.match(await locator('.clipMeta h3').textContent(), /스튜디오/)
    await button('이전 숏폼').click()
    await locator('.clipMeta a').waitFor()
    if (mobile) {
      await close()
    }
    await form('문의하기', { message: '테스트 문의' })
    const support = await (await page.request.get(root + '/api/support')).json()
    assert.ok(support.tickets.length > 0)
    const other = await browser.newPage()
    assert.equal(
      (await other.request.get(root + '/api/support/thread/' + support.tickets[0].id)).status(),
      404,
    )
    assert.equal((await other.request.get(root + '/api/support/manage')).status(), 403)
    await other.close()
    for (const name of ['이용약관', '개인정보처리방침', '배송·반품 안내', '사업자정보']) {
      await button(name).click()
      await locator('.document').waitFor()
      await close()
    }
    for (let i = 0; i < 8; i++) {
      await page.locator('.floorCard').nth(i).click()
      await locator('.chapter').waitFor()
      assert.ok(page.url().endsWith('/floor/' + i))
      assert.ok((await page.getAttribute('.roomArt img', 'src')).endsWith('-' + i + '.webp'))
      if (i === 3) {
        await page.locator('.directory .roomOptions button').last().click()
        await locator('.profileCard').waitFor()
      }
      await widthCheck()
      await goto('/v2', '.floorCard')
    }
    console.log('public pages passed', mobile)
  }
  for (const name of ['브랜드', '에이전시', '틱톡 크리에이터', '최고 관리자']) {
    await demo(name)
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 390 })
      if (width === 360) {
        await page.locator('.heading button').click()
        await locator('aside.open').waitFor()
      }
      const fixed = await page.evaluate(() => {
        const box = (s) => document.querySelector(s).getBoundingClientRect()
        const nav = document.querySelector('aside nav')
        const positions = () => [box('.identity img').top, box('aside .bottom').bottom]
        const before = positions()
        nav.scrollTop = nav.scrollHeight
        const after = positions()
        return { before, after, scrolled: nav.scrollTop > 0 }
      })
      assert.deepEqual(fixed.before, fixed.after)
      assert.ok(fixed.scrolled && fixed.after[0] >= 0 && fixed.after[1] <= 390)
    }
    await page.setViewportSize({ width: 360, height: 800 })
    await goto('/dashboard', '.metrics')
    const menus = await page.locator('aside nav a').evaluateAll((nodes) => nodes.map((n) => n.hash))
    for (const hash of menus) {
      await page.evaluate((h) => (location.hash = h), hash)
      await locator('aside nav .chosen[href="' + hash + '"]').waitFor({ state: 'attached' })
      await widthCheck()
    }
    if (name !== '최고 관리자') await post('action/publish', {}, 403)
    if (name === '틱톡 크리에이터') {
      await page.click('.avatars button:nth-child(20)')
      await button('프로필 저장').click()
      await page.waitForSelector('.identity img[src="/img/a20.webp"]', { state: 'attached' })
      await post('logout', {})
      await demo(name)
      assert.match(await page.getAttribute('.identity img', 'src'), /a20.webp/)
    }
    console.log('role pages passed', name)
  }
  const dashboard = async () => await (await page.request.get(root + '/api/dashboard')).json()
  const data = await dashboard()
  assert.equal(data.requests.length, 8)
  const guest = await browser.newPage()
  const ticket = await (
    await guest.request.post(root + '/api/apply', {
      headers: { origin: root },
      data: {
        kind: '문의',
        category: '입점',
        contact: 'demo@example.com',
        message: '입점 일정 문의',
        consent: true,
      },
    })
  ).json()
  const thread = root + '/api/support/thread/' + ticket.id
  await goto('/dashboard#ask', '.deskList button')
  await page.locator('.deskList button').filter({ hasText: '입점 일정 문의' }).click()
  await page.fill('.compose textarea', '내일부터 가능합니다.')
  await button('답변 보내기').click()
  await locator('.chatHistory .mine').waitFor()
  const answer = await (await guest.request.get(thread)).json()
  assert.equal(answer.status, '답변 완료')
  assert.equal(answer.messages[0].message, '내일부터 가능합니다.')
  assert.equal(
    (
      await guest.request.post(thread, {
        headers: { origin: root },
        data: { message: '추가 서류가 필요할까요?' },
      })
    ).status(),
    200,
  )
  assert.equal((await (await guest.request.get(thread)).json()).status, '접수')
  await post('support/manage/faq', {
    question: '테스트 문항',
    answer: '비공개 답변',
    visible: false,
  })
  const help = await (await guest.request.get(root + '/api/support')).json()
  assert.ok(!help.faq.some((f) => f.question === '테스트 문항'))
  await guest.close()
  await post('action/request', {
    id: data.requests.find((r) => r.kind === 'creator').id,
    status: '승인',
  })
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await goto('/dashboard#orders', '.records')
    await button('수동 주문 등록').click()
    const order = 'UI-' + width
    await page.fill('dialog input[name="external"]', order)
    await button('확인').click()
    const record = page.locator('.record').filter({ hasText: order })
    await record.locator('summary').click()
    for (const status of ['배송 중', '배송 완료', '확정', '반품']) {
      const settle = status === '확정'
      await record.getByRole('button', { name: settle ? '수수료 확정' : '배송·반품 처리' }).click()
      if (!settle) await page.selectOption('dialog select[name=status]', status)
      await button('확인').click()
      await page.waitForSelector('dialog', { state: 'detached' })
      const item = (await dashboard()).items.find((x) => x.external === order)
      if (settle) assert.equal(item.actual, item.estimate)
      else assert.equal(item.status, status)
      if (status === '반품') {
        assert.equal(item.actual, null)
        assert.equal(item.estimate, 0)
      }
    }
    await widthCheck()
    console.log('order UI passed', width)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await goto('/dashboard', '.metrics')
  await page.screenshot({ path: folder + '/overview.png' })
  await goto('/dashboard#site', '.themeGrid')
  for (let i = 1; i <= 15; i++) {
    await page
      .locator('.themeGrid button')
      .nth(i - 1)
      .click()
    await page
      .frameLocator('iframe')
      .locator('.land[src="/img/t' + i + '.webp"]')
      .waitFor()
  }
  await button('모바일').click()
  await page.frameLocator('iframe').locator('.portrait[src="/img/t15-m.webp"]').waitFor()
  await page.screenshot({ path: folder + '/editor.png' })
  await button('임시 저장').click()
  await locator('.toast').waitFor()
  assert.equal((await dashboard()).draft.theme, 15)
  await button('게시').click()
  await page.waitForSelector('[aria-label="게시 이력"] option:nth-child(3)', { state: 'attached' })
  await goto('/', '.tower')
  assert.equal(await page.getAttribute('.land', 'src'), '/img/t15.webp')
  await post('action/restore', { id: 1 })
  await goto('/', '.slides')
  for (const status of ['방송 중', '종료', '하이라이트', '방송 예정']) {
    const l = data.lives[0]
    await post('action/live', { ...l, status, link: 'https://www.tiktok.com/@demo/live' })
    const updated = await (await page.request.get(root + '/api/public')).json()
    assert.equal(updated.lives.find((x) => x.id === l.id).status, status)
  }
  assert.deepEqual(errors, [])
  console.log('themes, restore and LIVE passed')
} finally {
  if (browser) await browser.close()
  child.kill()
}
