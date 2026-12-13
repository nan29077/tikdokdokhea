import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import test from 'node:test'
test('production isolates data and disables demo', async () => {
  const origin = 'http://127.0.0.1:13099'
  const child = spawn(process.execPath, ['server/index.ts'], {
    env: {
      ...process.env,
      DATA_DIR: 'tmp/prod-' + randomUUID(),
      ORIGIN: origin,
      PORT: '13099',
      NODE_ENV: 'production',
      DEMO: 'true',
    },
    windowsHide: true,
    stdio: 'inherit',
  })
  try {
    for (let i = 0; i < 80; i++) {
      if (
        await fetch(origin + '/api/public')
          .then((r) => r.ok)
          .catch(() => false)
      )
        break
      await new Promise((r) => setTimeout(r, 150))
    }
    const get = async (p: string) => fetch(origin + '/api/' + p)
    const send = async (path: string, body: object, source = origin) =>
      fetch(origin + '/api/' + path, {
        method: 'POST',
        headers: { origin: source, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    const d = await (await get('public')).json()
    assert.equal(d.demo, false)
    assert.deepEqual(d.products, [])
    assert.deepEqual(d.lives, [])
    assert.equal((await send('demo', { role: 'admin' })).status, 404)
    assert.equal((await get('dashboard')).status, 403)
    assert.equal((await send('action/publish', {})).status, 403)
    const request = { kind: '문의', category: '서비스', message: '테스트', contact: '0000000' }
    assert.equal((await send('apply', request)).status, 400)
    assert.equal((await send('apply', { ...request, consent: true }, 'https://example.com')).status, 403)
    const response = await send('apply', { ...request, consent: true })
    assert.equal(response.status, 200)
    const { id } = await response.json()
    const cookie = response.headers.get('set-cookie')!.split(';')[0]
    const path = 'support/thread/' + id
    assert.equal((await get(path)).status, 404)
    assert.equal((await send(path, { message: '허용되지 않은 답변' })).status, 404)
    assert.equal((await get('support/manage')).status, 403)
    const own = await fetch(origin + '/api/' + path, { headers: { cookie } })
    assert.equal(own.status, 200)
    assert.equal((await own.json()).message, request.message)

    // 운영 모드 일반 회원가입: 약관 동의와 이메일 중복 확인 후 계정을 먼저 만들고, 신청서는 로그인한 상태로 냅니다.
    const agree = { terms: true, privacy: true, age: true, marketing: false }
    const join = { email: 'Join@Example.com', password: 'prod1234', confirm: 'prod1234', agree }
    assert.equal((await (await get('signup/email?email=join@example.com')).json()).available, true)
    assert.equal((await send('signup', { ...join, password: 'short', confirm: 'short' })).status, 400)
    assert.equal((await send('signup', { ...join, agree: { ...agree, terms: false } })).status, 400)
    const joined = await send('signup', join)
    assert.equal(joined.status, 200)
    const sid = joined.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => /^sid=.+/.test(c))!
    const me = await (await fetch(origin + '/api/public', { headers: { cookie: sid } })).json()
    assert.equal(me.user.role, 'guest')
    assert.equal(me.user.password, undefined)
    assert.equal(me.user.email, undefined)
    assert.equal((await (await get('signup/email?email=join@example.com')).json()).available, false)
    assert.equal((await send('signup', join)).status, 400)
    const application = await fetch(origin + '/api/apply', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', cookie: sid },
      body: JSON.stringify({ kind: 'creator', consent: true, contact: '01000000000', handle: '@prodjoin', field: '뷰티', experience: '처음이에요' }),
    })
    assert.equal(application.status, 200)
    assert.equal((await send('login/email', { email: 'join@example.com', password: 'wrong123' })).status, 400)
    assert.equal((await send('login/email', { email: 'nobody@example.com', password: 'prod1234' })).status, 400)
    const signedIn = await send('login/email', { email: 'join@example.com', password: 'prod1234' })
    assert.equal(signedIn.status, 200)
    assert.ok(signedIn.headers.getSetCookie().some((c) => /^sid=[^;]+/.test(c)))
    // 로그인하지 않은 소셜 가입 신청은 약관 동의가 없으면 받지 않습니다.
    const social = { kind: 'brand', consent: true, contact: '01000000000', company: '회사', manager: '담당', link: 'https://example.com', quantity: 1 }
    assert.equal((await send('apply', social)).status, 400)
    assert.equal((await send('apply', { ...social, agree })).status, 200)
  } finally {
    child.kill()
  }
})
