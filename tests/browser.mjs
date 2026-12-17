import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { waitForServer } from './waitForServer.ts'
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
  await waitForServer(child, root)
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const errors = []
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  {
    const tunnel = 'studio-preview.trycloudflare.com'
    const preview = await page.request.get(root + '/v2?theme=17', {
      headers: { host: tunnel },
    })
    const html = await preview.text()
    assert.ok(html.includes('property="og:url" content="https://' + tunnel + '/v2?theme=17"'))
    assert.ok(html.includes('property="og:image" content="https://' + tunnel + '/share/tower-17.jpg"'))
    const img = await page.request.get(root + '/share/tower-17.jpg', { headers: { host: tunnel } })
    assert.equal(img.headers()['content-type'], 'image/jpeg')
    for (const [host, status] of [[tunnel, 404], ['other.trycloudflare.com', 403]]) {
      const result = await page.request.post(root + '/api/preview-origin-check', {
        headers: { host: tunnel, origin: 'https://' + host },
      })
      assert.equal(result.status(), status)
    }
  }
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
    await page.click('dialog form button.submit')
    await locator(k === '문의하기' ? '.chatHistory .mine' : '.done').waitFor()
    await close()
  }
  // 회원가입 페이지: 이메일 계정 만들기(약관 동의) → 신청 정보 → 완료. 끝나면 로그아웃해 다음 검사를 이어 갑니다.
  async function signup(kind, fields, choices = {}) {
    await goto('/signup?type=' + kind, '.joinMethod')
    assert.match(await page.locator('.joinMethod .social').first().textContent(), /TikTok/)
    await page.fill('.joinMethod [name=email]', kind + '-' + Date.now() + '@example.com')
    await page.fill('.joinMethod [name=password]', 'test1234')
    await page.fill('.joinMethod [name=confirm]', 'test1234')
    await page.locator('.joinMethod .emailState.ok').waitFor()
    await page.check('.joinMethod label.check.all input')
    // 계정이 먼저 만들어지고 로그인된 상태로 신청서 단계가 열립니다.
    await page.getByRole('button', { name: /계정 만들고 신청 정보 입력/ }).click()
    await locator('form [name=contact]').waitFor()
    for (const [key, val] of Object.entries(fields)) await page.fill('form [name="' + key + '"]', val)
    for (const [label, names] of Object.entries(choices))
      for (const name of names)
        await page.locator('.field', { hasText: label }).getByRole('button', { name, exact: true }).click()
    await page.fill('form [name=contact]', '00000000000')
    await page.check('form label.check input')
    await page.getByRole('button', { name: /신청서 제출하고 가입 마치기/ }).click()
    await locator('.done').waitFor()
    await post('logout', {})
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
  const brandPhoto = page.locator('.profileCard img[alt="로지랩 프로필"]')
  const brand = (await (await page.request.get(root + '/api/public')).json()).brands[0]
  const character = '/img/a' + brand.avatar + '.webp'
  const checkBrandPhoto = async (expected) => {
    await brandPhoto.evaluate((img) => img.decode())
    assert.equal(await brandPhoto.getAttribute('src'), expected)
  }
  await page.setViewportSize({ width: 320, height: 690 })
  await goto('/signup', '.typeTabs')
  await widthCheck()
  assert.ok(await page.locator('.typeTabs button').last().evaluate((el) => el.getBoundingClientRect().right <= innerWidth))
  await goto('/v1', '.slides')
  await button('메뉴').click()
  await locator('.dropdown').waitFor()
  await page.keyboard.press('Escape')
  await locator('.dropdown').waitFor({ state: 'hidden' })
  assert.equal(await button('메뉴').getAttribute('aria-expanded'), 'false')
  // 브라우저 도구 막대 때문에 세로 공간이 줄어도 왼쪽 하늘과 옥상은 같은 그림이어야 한다.
  await page.setViewportSize({ width: 393, height: 667 })
  await goto('/v2?theme=21', '.portrait')
  for (const [width, height] of [[393, 667], [390, 844], [768, 1024]]) {
    await page.setViewportSize({ width, height })
    await locator('.portrait').evaluate((img) => img.decode())
    await page.waitForFunction(() => {
      const frame = document.querySelector('.scene').getBoundingClientRect()
      const image = document.querySelector('.portrait').getBoundingClientRect()
      const edges = document.querySelector('.streetEdges')
      return (
        image.left === frame.left && image.top <= frame.top && image.bottom >= frame.bottom &&
        (image.right >= frame.right || edges.width >= frame.width)
      )
    })
  }
  await page.setViewportSize({ width: 740, height: 580 })
  await locator('.portrait[src="/img/t21.webp"]').waitFor()
  await widthCheck()
  // 울트라와이드에서는 좌우 끝만 채우고 중앙 건물은 원본 비율로 유지한다.
  await page.setViewportSize({ width: 3840, height: 1080 })
  await locator('.land').evaluate((img) => img.decode())
  await page.waitForFunction(() => document.querySelector('.streetEdges')?.width === innerWidth)
  assert.ok(await locator('.land').evaluate((img) =>
    Math.abs(img.clientWidth / img.clientHeight - img.naturalWidth / img.naturalHeight) < 0.002,
  ))
  assert.deepEqual(
    await locator('.streetEdges').evaluate((canvas) => {
      const ctx = canvas.getContext('2d')
      return [0, canvas.width / 2, canvas.width - 1].map(
        (x) => ctx.getImageData(x, canvas.height / 2, 1, 1).data[3] > 0,
      )
    }),
    [true, false, true],
  )
  for (const theme of [10, 14]) {
    await goto('/v2?theme=' + theme, '.land')
    await locator('.land[src="/img/t' + theme + '-street.webp"]').evaluate((img) => img.decode())
    const rooms = locator('.land[src="/img/t' + theme + '.webp"]')
    assert.notEqual(await rooms.evaluate((img) => getComputedStyle(img).clipPath), 'none')
    assert.equal(await page.locator('.floorCard').count(), 8)
  }
  for (const mobile of [false, true]) {
    await page.setViewportSize(mobile ? { width: 360, height: 800 } : { width: 1440, height: 900 })
    await goto('/', '.slides')
    await checkLogo()
    assert.equal(await page.locator('.rail button').count(), 9)
    const onSlide = (index) =>
      page.waitForFunction((i) => {
        const slide = document.querySelector('#slide' + i)
        return (
          document.querySelectorAll('.rail button')[i].matches('.current') &&
          Math.abs(slide.getBoundingClientRect().top) < 1 &&
          slide.clientHeight === innerHeight
        )
      }, index)
    if (mobile) {
      const input = await page.context().newCDPSession(page)
      for (const [from, to, index] of [[640, 100, 1], [100, 640, 0]]) {
        await input.send('Input.dispatchTouchEvent', {
          type: 'touchStart', touchPoints: [{ x: 160, y: from }],
        })
        await input.send('Input.dispatchTouchEvent', {
          type: 'touchMove', touchPoints: [{ x: 160, y: to }],
        })
        await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await onSlide(index)
      }
      await input.detach()
    } else {
      // Keep the momentum tail in one gesture even on a busy test runner.
      await page.evaluate(() => {
        for (const deltaY of [2400, 420, 125, 25]) {
          const event = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
          document.elementFromPoint(720, 440).dispatchEvent(event)
        }
      })
      await onSlide(1)
      await page.mouse.move(720, 440)
      await page.mouse.wheel(0, -1800)
      await onSlide(0)
    }
    assert.equal(await page.locator('header nav a').count(), 8)
    const menus = await page.locator('header nav a').allTextContents()
    const menuUrls = await page
      .locator('header nav a')
      .evaluateAll((links) => links.map((a) => a.pathname))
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
    // 로그인하지 않은 방문자의 파트너 신청 버튼은 회원가입 페이지로 이동합니다.
    await button('브랜드 입점 신청').click()
    await page.waitForURL(/\/signup\?type=brand/)
    await signup('brand', { company: '테스트', manager: 'test', quantity: '10', link: 'https://example.com' })
    await signup('agency', { company: '제휴', manager: 'test', size: '10', channel: '@test' })
    await signup('creator', { handle: '@test' }, { '활동 분야': ['뷰티'], '라이브 경험': ['처음이에요'] })
    await goto('/', '.slides')
    await page.keyboard.press('End')
    await page.waitForFunction(
      () => document.querySelector('.current')?.textContent === '라이브 스튜디오',
    )
    for (const href of menuUrls) {
      assert.match(href, /^\/v1\//)
      await goto(href, '.studioCover')
      await widthCheck()
      if (href.endsWith('/creators')) {
        await locator('.profileCard a[href^="https://www.tiktok.com/"]').waitFor()
        await button('라이브 셀러').click()
        await locator('.profileCard').waitFor()
      }
      if (href.endsWith('/brands')) {
        await checkBrandPhoto(character)
        await locator('.exhibits article').waitFor()
      }
      if (href.endsWith('/live')) {
        await page.locator('.channelShelf .roomOptions button').last().click()
        await page.locator('.channelGrid button').last().click()
        await locator('dialog video').waitFor()
        assert.match(await locator('.clipMeta h3').textContent(), /스튜디오/)
        if (mobile) {
          const bounds = await locator('.hubContent').boundingBox()
          const touch = await page.context().newCDPSession(page)
          for (const delta of [110, -110]) {
            const x = bounds.x + bounds.width * 0.5,
              y = bounds.y + bounds.height * 0.5
            for (const type of ['touchStart', 'touchMove', 'touchEnd']) {
              await touch.send('Input.dispatchTouchEvent', {
                type,
                touchPoints:
                  type === 'touchEnd' ? [] : [{ x, y: y + (type === 'touchStart' ? 0 : delta) }],
              })
            }
            await page
              .getByRole('heading', { name: delta > 0 ? '립 컬러 가이드' : '스튜디오의 하루' })
              .waitFor()
          }
          await touch.detach()
        }
        await close()
      }
    }
    await goto('/v2', '.floorCard')
    assert.deepEqual(
      (await page.locator('.floorCard strong').allTextContents()).sort(),
      menus.sort(),
    )
    assert.equal(await page.locator('.tower .actions .logo').count(), 0)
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
        await checkBrandPhoto(character)
        await page.locator('.directory .roomOptions button').last().click()
        await locator('.profileCard').waitFor()
      }
      await widthCheck()
      await goto('/v2', '.floorCard')
    }
    // A deep link should retain the chosen theme across menu changes and back to the main page.
    await goto('/v1/creators?design=2', '.look2 .studioCover')
    const html = await (await page.request.get(page.url())).text()
    assert.ok(html.includes('property="og:image" content="' + root + '/share/creators.jpg"'))
    assert.ok(html.includes('property="og:url" content="' + page.url() + '"'))
    if (mobile) await button('메뉴').click()
    await button('링크 공유').click()
    await locator('.sharePanel img').evaluate((img) => img.decode())
    assert.equal(await locator('.sharePanel input').inputValue(), page.url())
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (value) => (document.body.dataset.copied = value) },
      })
    })
    await button('링크 복사').click()
    await page.getByText('링크를 복사했습니다.').waitFor()
    assert.equal(await page.locator('body').getAttribute('data-copied'), page.url())
    await close()
    await page.locator('.studioLinks a').first().click()
    await locator('.look2 .notebook').waitFor()
    assert.ok(page.url().endsWith('/v1/academy?design=2'))
    await locator('.studioBack').click()
    await locator('.look2 .slides').waitFor()
    assert.ok(page.url().endsWith('/v1?design=2'))
    await goto('/floor/0?theme=17', '.theme17 .floorDirectory')
    await button('건물 전경 보기').click()
    assert.equal(await page.getAttribute('.exteriorPhoto', 'src'), '/img/t17.webp')
    await button('실내 보기').click()
    assert.equal(await page.locator('.exteriorPhoto').count(), 0)
    await page.locator('.liftPanel nav a').first().click()
    await locator('.theme17 .spaceIntro').waitFor()
    assert.ok(page.url().endsWith('/floor/1?theme=17'))
    assert.match(await locator('.liftPanel [aria-current]').textContent(), /브랜드/)
    await locator('.returnToStreet').click()
    await locator('.tower .floorCard').waitFor()
    assert.ok(page.url().endsWith('/v2?theme=17'))
    console.log('public pages passed', mobile)
  }
  const formerShortcuts = {
    브랜드: ['#home', '#products', '#orders', '#money'],
    에이전시: ['#home', '#team', '#live', '#money'],
    '틱톡 크리에이터': ['#home', '#offers', '#live', '#connect'],
    '최고 관리자': ['#home', '#apply', '#live', '#orders'],
  }
  for (const name of Object.keys(formerShortcuts)) {
    await demo(name)
    if (name === '브랜드') {
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 844 })
        const gate = Promise.withResolvers()
        const endpoint = root + '/api/dashboard'
        await page.route(endpoint, async (route) => {
          await gate.promise
          await route.continue()
        }, { times: 1 })
        const pending = page.waitForRequest(endpoint)
        await page.goto(root + '/dashboard', { waitUntil: 'domcontentloaded' })
        await pending
        const icon = page.locator('.dashboardLoader img')
        try {
          await icon.waitFor()
          await icon.evaluate((img) => img.decode())
          const box = await icon.boundingBox()
          assert.equal(box.width, width === 390 ? 60 : 84)
          assert.equal(box.x + box.width / 2, width / 2)
          assert.equal(box.y + box.height / 2, 422)
          assert.equal(await page.locator('body').innerText(), '')
          assert.equal(await icon.evaluate((img) => img.getAnimations().length), 0)
        } finally {
          gate.resolve()
        }
        await locator('.metrics').waitFor()
        await icon.waitFor({ state: 'hidden' })
      }
    }
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 390 })
      assert.equal(await page.locator('.dash > nav, .tabbar').count(), 0)
      if (width === 360) {
        await button('대시보드 메뉴').click()
        await locator('aside.open').waitFor()
      }
      for (const hash of formerShortcuts[name]) {
        const item = page.locator('aside nav a[href="' + hash + '"]')
        assert.equal(await item.count(), 1, name + ' ' + hash)
        assert.ok(await item.isVisible())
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
    const shortcuts = await page.locator('.opsHome a').evaluateAll((nodes) => nodes.map((n) => n.hash))
    for (const hash of shortcuts) assert.ok(menus.includes(hash.split('?')[0]), name + ' 메뉴 누락 ' + hash)
    assert.equal(new Set(menus).size, menus.length)
    assert.ok(menus.includes('#matches') && menus.includes('#ranking') && menus.includes('#training'))
    if (name !== '최고 관리자') {
      const bars = page.locator('.trendBars button')
      assert.equal(await bars.count(), 7)
      await bars.first().click()
      assert.equal(await bars.first().getAttribute('aria-pressed'), 'true')
      await bars.last().click()
    }
    for (const width of [320, 390, 768, 1024, 360]) {
      await page.setViewportSize({width, height:800})
      await widthCheck()
    }
    await page.screenshot({ path: folder + '/' + name + '-mobile.png', fullPage: true })
    await page.setViewportSize({width:1440,height:900})
    await widthCheck()
    await page.screenshot({ path: folder + '/' + name + '-desktop.png', fullPage: true })
    await page.setViewportSize({width:360,height:800})
    if (name === '최고 관리자') {
      await page.locator('.accountEntry').click()
      await locator('.accountDirectory').waitFor()
      await page.locator('.roleTabs button').filter({hasText:'에이전시'}).click()
      await page.getByLabel('계정 검색').fill('브릭스')
      await page.locator('.accountRow').first().click()
      await locator('.accountDetail').waitFor()
      assert.match(await page.locator('.accountDetail').textContent(), /고정비 중개 수수료/)
      await button('개별 지정').click()
      await page.getByText('고정비 중개 수수료 (%)', {exact:true}).first().waitFor()
      await close()
      await widthCheck()
      await page.screenshot({path:folder+'/agency-operations.png',fullPage:true})
      const paths = await page.locator('.accountShortcuts a').evaluateAll(links=>links.map(a=>a.hash))
      for (const path of paths) {
        await page.evaluate(hash=>{location.hash=hash},path)
        await page.locator('.focusBar a').last().filter({hasText:'목록 필터 해제'}).waitFor()
        await page.locator('.focusBar a[href="'+path.split('?')[0]+'"]').waitFor()
        await widthCheck()
      }
      await page.locator('.focusBar a').first().click()
      await locator('.accountDetail').waitFor()
      await page.locator('.accountShortcuts a[href^="#orders"]').click()
      await locator('.focusBar').waitFor()
      assert.equal(await page.locator('.record').count(), 2)
      assert.ok(!(await page.locator('.records').textContent()).includes('DEMO-1004'))
      await goto('/dashboard', '.opsQueue')
      assert.equal(await page.locator('.opsMetrics strong').first().textContent(), '95,000원')
      await button('7일').click()
      assert.equal(await button('7일').getAttribute('aria-pressed'), 'true')
      await widthCheck()
      await page.screenshot({ path: folder + '/overview-mobile.png', fullPage: true })
      await page.locator('.opsOrders a').filter({ hasText: '배송 완료' }).click()
      await locator('.orderScope').waitFor()
      assert.equal(await page.locator('.record').count(), 2)
      await page.locator('.orderScope a').click()
      await locator('.orderScope').waitFor({ state: 'detached' })
      assert.equal(await page.locator('.record').count(), 4)
      await goto('/dashboard', '.opsQueue')
      await page.locator('.opsQueue a').filter({ hasText: '수수료 확정' }).click()
      await locator('.orderScope').waitFor()
      assert.equal(await page.locator('.record').count(), 1)
      assert.match(await page.locator('.record').textContent(), /DEMO-1004/)
      await button('대시보드 메뉴').click()
      await button('메뉴 모두 접기').click()
      assert.equal(await page.locator('.adminMenu a').count(), 1)
      const search = page.getByLabel('관리 메뉴 검색')
      for (const term of ['saas', '성장 기능']) {
        await search.fill(term)
        const found = await page.locator('.adminMenu a').evaluateAll((nodes) => nodes.map((n) => n.hash))
        assert.deepEqual(found.sort(), ['#board', '#fees', '#links', '#matches', '#offers', '#ranking', '#tapOffers', '#templates', '#training'])
      }
      await search.fill('PG')
      assert.equal(await page.locator('.adminMenu a').getAttribute('href'), '#feeset')
      await search.fill('t a p')
      await page.locator('.adminMenu a[href="#tapOffers"]').click()
      await page.locator('aside.open').waitFor({ state: 'detached' })
      await locator('.heading h1').filter({ hasText: 'TAP 연결 제휴' }).waitFor()
      await button('대시보드 메뉴').click()
      assert.equal(await search.inputValue(), '')
      assert.ok(await page.locator('.adminMenu a.chosen').isVisible())
      await button('메뉴 모두 접기').click()
      await button('메뉴 모두 펼치기').click()
      assert.equal(await page.locator('.adminMenu a').count(), menus.length)
      await page.locator('.veil').click({ position: { x: 350, y: 120 } })
    } else {
      assert.ok(!menus.includes('#tapOffers'))
      assert.ok(!menus.includes('#operations'))
      assert.equal(await page.locator('.roleFocus').count(),1)
      await button('30일').click()
      assert.equal(await button('30일').getAttribute('aria-pressed'),'true')
      await button('대시보드 메뉴').click()
      await page.getByLabel('메뉴 검색').fill('추천')
      await page.locator('aside a[href="#matches"]').click()
      await locator('.heading h1').filter({hasText:'제휴 요청'}).waitFor()
      await page.evaluate(()=>location.hash='operations?account=3')
      await locator('.roleFocus').waitFor()
    }
    for (const hash of menus) {
      if (formerShortcuts[name].includes(hash)) {
        await button('대시보드 메뉴').click()
        await page.locator('aside.open nav a[href="' + hash + '"]').click()
        await page.locator('aside.open').waitFor({ state: 'detached' })
      } else {
        await page.evaluate((h) => (location.hash = h), hash)
      }
      await locator('aside nav .chosen[href="' + hash + '"]').waitFor({ state: 'attached' })
      await widthCheck()
      assert.ok(await locator('.heading h1').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), name + hash)
    }
    if (name !== '최고 관리자') await post('action/publish', {}, 403)
    {
      // 캐릭터 목록 없이 배정 이미지와 직접 올린 이미지만 씁니다.
      assert.equal(await page.locator('.avatars').count(), 0)
      const original = await page.getAttribute('.identity img', 'src')
      assert.match(original, /^\/img\/a([1-9]|[1-4]\d|50)\.webp$/)
      if (name === '브랜드') assert.equal(original, character)
      await page.setInputFiles('.uploadButton input', {
        name: 'me.png',
        mimeType: 'image/png',
        buffer: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==',
          'base64',
        ),
      })
      await page.waitForSelector('.profilePhoto img[src^="/uploads/"]')
      const posted = await page.getAttribute('.profilePhoto img', 'src')
      await button('프로필 저장').click()
      await page.waitForSelector('.identity img[src^="/uploads/"]', { state: 'attached' })
      await post('logout', {})
      await demo(name)
      assert.equal(await page.getAttribute('.identity img', 'src'), posted)
      if (name === '브랜드') {
        const admin = await browser.newContext()
        const headers = { origin: root }
        assert.ok((await admin.request.post(root + '/api/demo', { headers, data: { role: 'admin' } })).ok())
        const approve = async () => {
          const data = { id: brand.id, visible: true }
          assert.ok((await admin.request.post(root + '/api/action/brand', { headers, data })).ok())
        }
        await approve()
        for (const path of ['/v1/brands', '/floor/1', '/floor/3']) {
          await goto(path, '.profileCard')
          await checkBrandPhoto(posted)
        }
        await goto('/dashboard#profile', '.profilePhoto')
        await button('기본 이미지로 복원').click()
        await button('프로필 저장').click()
        await page.locator('.identity img[src="' + character + '"]').waitFor({ state: 'attached' })
        await approve()
        await admin.close()
        await goto('/floor/3', '.profileCard')
        await checkBrandPhoto(character)
      }
    }
    console.log('role pages passed', name)
  }
  const dashboard = async () => await (await page.request.get(root + '/api/dashboard')).json()
  const data = await dashboard()
  assert.equal(data.requests.length, 8)
  // 통신 장애가 계정 만료로 오인되거나 저장을 다시 시도하게 하지 않는다.
  const offlineOnce = () => page.route(root + '/api/dashboard', (route) =>
    route.fulfill({ status: 503, json: { error: '일시적 장애' } }), { times: 1 })
  await goto('/v1', '.slides')
  await offlineOnce()
  await goto('/dashboard#products', '.pending [role=alert]')
  await button('다시 불러오기').click()
  await button('상품 제안').click()
  const picker = (name) => page.locator(`dialog .picker:has([name="${name}"]) .pickerButton`)
  await picker('pricing').click()
  await page.getByRole('option', { name: '커미션형', exact: true }).waitFor()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await locator('dialog input[name=fixed_fee]').waitFor()
  assert.ok(await locator('dialog input[name=fixed_fee]').evaluate((el) => el.required && el.step !== '0.01'))
  await picker('pricing').click()
  await page.getByRole('option', { name: '커미션형', exact: true }).click()
  assert.equal(await page.locator('dialog input[name=fixed_fee]').count(), 0)
  await page.fill('dialog [name=name]', '재조회 검증 상품')
  await page.fill('dialog [name=info]', '커미션형 상품 등록')
  await offlineOnce()
  await button('확인').click()
  await locator('.syncError').waitFor()
  assert.equal(await page.locator('dialog').count(), 0)
  await button('다시 불러오기').click()
  await page.locator('.record').filter({ hasText: '재조회 검증 상품' }).waitFor()
  await page.getByLabel('목록 검색').fill('결과가 없는 검색어')
  await button('검색 조건 초기화').click()
  assert.equal(await page.locator('.record').filter({ hasText: '재조회 검증 상품' }).count(), 1)
  await page.setViewportSize({ width: 320, height: 690 })
  await button('대시보드 메뉴').click()
  await locator('aside.open').waitFor()
  await page.route(root + '/api/logout', (route) => route.abort(), { times: 1 })
  await button('로그아웃').click()
  await page.locator('dialog .boxMessage').filter({ hasText: '로그아웃하지 못했습니다' }).waitFor()
  await button('확인').click()
  await page.keyboard.press('Escape')
  await locator('aside.open').waitFor({ state: 'detached' })
  await goto('/dashboard#links', '.records')
  await button('소속 계약 요청').click()
  for (const key of ['fee', 'live_fee'])
    assert.ok(await page.locator(`dialog [name=${key}]`).evaluate((el) => !el.required))
  await close()
  await widthCheck()
  console.log('retry, filters, mobile menu and conditional fields passed')
  // 승인된 TAP 상품의 연결 제휴가 지정 제휴 목록에 중복 노출되지 않는지 확인한다.
  await post('action/tapCampaign', { name: '브라우저 캠페인', share: 60, status: '모집' })
  const campaign = (await dashboard()).tap[0].id
  await post('action/product', { brand: 4, name: 'TAP 전용 상품', info: '연결 제휴 검증' })
  const product = (await dashboard()).products.find((p) => p.name === 'TAP 전용 상품').id
  await post('action/review', { id: product, status: '승인' })
  await post('action/sku', { product, name: '기본', stock: 10, cost: 500, price: 1000, rate: 10 })
  await post('action/tapProduct', { campaign, product, rate: 20 })
  await post('action/tapCreator', { campaign, creator: 3 })
  // 관리자·MCN이 넣은 크리에이터는 본인이 동의해야 참여가 확정된다.
  const creatorSide = await page.context().browser().newContext()
  assert.ok((await creatorSide.request.post(root + '/api/demo', { data: { uid: 3 }, headers: { origin: root } })).ok())
  const consent = await creatorSide.request.post(root + '/api/action/tapConsent', { data: { campaign, accept: true }, headers: { origin: root } })
  assert.ok(consent.ok(), await consent.text())
  await creatorSide.close()
  // API로 추가한 시연 자료를 다시 받아 온 뒤 메뉴 사이를 이동한다.
  await page.reload()
  await goto('/dashboard#offers', '.record')
  assert.equal(await page.locator('.record').filter({ hasText: 'TAP 전용 상품' }).count(), 0)
  await page.locator('.hint a[href="#tapOffers"]').click()
  await locator('.heading h1').filter({ hasText: 'TAP 연결 제휴' }).waitFor()
  assert.equal(await page.locator('.record').count(), 1)
  assert.match(await page.locator('.record').textContent(), /TAP 전용 상품/)
  await page.locator('.record summary').click()
  assert.ok(await button('Shop 수동 확인').isVisible())
  await widthCheck()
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
      if (!settle) {
        await page.locator('dialog .picker:has([name=status]) .pickerButton').click()
        await page.getByRole('option', { name: status, exact: true }).click()
      }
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
  {
    const phone = await browser.newPage({
      viewport: { width: 375, height: 667 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    })
    phone.setDefaultTimeout(10000)
    phone.on('pageerror', (e) => errors.push(e.message))
    phone.on('crash', () => errors.push('모바일 사이트 관리 탭 종료'))
    const login = await phone.request.post(root + '/api/demo', {
      data: { role: 'admin' },
      headers: { origin: root },
    })
    assert.ok(login.ok())
    await phone.goto(root + '/dashboard#site')
    await phone.locator('.compactPreview').waitFor()
    assert.equal(await phone.locator('.editor iframe').count(), 0)
    const sample = phone.locator('.designGrid img').first()
    await sample.scrollIntoViewIfNeeded()
    await sample.evaluate((img) => img.decode())
    assert.ok(await sample.evaluate((img) => Math.max(img.naturalWidth, img.naturalHeight) <= 480))
    const touch = await phone.context().newCDPSession(phone)
    for (const pageScaleFactor of [3, 1]) {
      await touch.send('Emulation.setPageScaleFactor', { pageScaleFactor })
      await phone.waitForFunction((s) => Math.abs(visualViewport.scale - s) < 0.05, pageScaleFactor)
    }
    await phone.locator('.themeGrid button').nth(18).tap()
    await phone.getByRole('button', { name: '모바일', exact: true }).tap()
    const opening = phone.waitForEvent('popup')
    await phone.locator('.compactPreview').tap()
    const preview = await opening
    await preview.waitForURL('**/preview?device=mobile')
    const portrait = preview.locator('.portrait[src="/img/t19-m.webp"]')
    await portrait.evaluate((img) => img.decode())
    assert.equal(await preview.locator('.streetEdges').evaluate((el) => getComputedStyle(el).filter), 'none')
    assert.ok(await portrait.evaluate((img) => img.offsetHeight >= img.parentElement.clientHeight))
    assert.equal(await preview.evaluate(() => sessionStorage.getItem('site-preview')), null)
    await phone.context().close()
  }
  await goto('/dashboard#site', '.themeGrid')
  assert.equal(await page.locator('.designGrid button').count(), 10)
  for (let i = 1; i <= 10; i++) {
    await page
      .locator('.designGrid button')
      .nth(i - 1)
      .click()
    await page
      .frameLocator('iframe')
      .locator('.stage.look' + i + ' .slide.n0')
      .waitFor()
  }
  await page.locator('summary').filter({ hasText: '시안 수정' }).click()
  await page.locator('.editor details[open] input').first().fill('나의 라이브|시작하는 날')
  await page.frameLocator('iframe').locator('.n0 h1').filter({ hasText: '시작하는 날' }).waitFor()
  for (let i = 1; i <= 30; i++) {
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
  await page.frameLocator('iframe').locator('.portrait[src="/img/t30-m.webp"]').waitFor()
  await page.locator('.themeGrid button').nth(14).click()
  await page.frameLocator('iframe').locator('.portrait[src="/img/t15-m.webp"]').waitFor()
  await page.screenshot({ path: folder + '/editor.png' })
  await button('임시 저장').click()
  await locator('.toast').waitFor()
  assert.equal((await dashboard()).draft.theme, 15)
  assert.equal((await dashboard()).draft.studioEdits[9].heading, '나의 라이브|시작하는 날')
  // 게시하면 화면을 새로 불러오고, 게시 이력은 앱 선택창으로 고릅니다.
  await Promise.all([page.waitForEvent('load'), button('게시').click()])
  assert.ok((await dashboard()).history.length >= 2)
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
