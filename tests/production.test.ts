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
  } finally {
    child.kill()
  }
})
