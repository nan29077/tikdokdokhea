// 일반 회원가입, 계정 전달(에이전시 등록 크리에이터), 비밀번호 재설정·변경, 탈퇴를 실제 서버로 확인합니다.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import test from 'node:test'
import { waitForServer } from './waitForServer.ts'
test('회원가입부터 계정 전달, 비밀번호 재설정, 탈퇴까지', async () => {
  const origin = 'http://127.0.0.1:13102'
  const child = spawn(process.execPath, ['server/index.ts', '--dev'], {
    env: { ...process.env, DATA_DIR: 'tmp/account-' + randomUUID(), ORIGIN: origin, PORT: '13102', NODE_ENV: 'test', DEMO: 'true' },
    windowsHide: true,
    stdio: 'inherit',
  })
  try {
    await waitForServer(child, origin)
    // 쿠키를 따로 들고 다니는 간단한 브라우저
    const browser = () => {
      let cookie = ''
      const call = async (path: string, body?: object) => {
        const r = await fetch(origin + '/api/' + path, {
          method: body ? 'POST' : 'GET',
          headers: { origin, 'content-type': 'application/json', cookie },
          body: body ? JSON.stringify(body) : undefined,
        })
        const sid = r.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => /^sid=.+/.test(c)).pop()
        if (sid) cookie = sid
        return { status: r.status, body: await r.json().catch(() => ({})) }
      }
      return call
    }
    const agree = { terms: true, privacy: true, age: true, marketing: true }
    const admin = browser(),
      agency = browser(),
      creator = browser(),
      member = browser()
    await admin('demo', { role: 'admin' })
    await agency('demo', { role: 'agency' })

    // 1) 일반 회원가입: 계정 먼저 → 신청서 → 관리자 승인
    assert.equal((await member('signup', { email: 'member@example.com', password: 'abc12345', confirm: 'abc12346', agree })).status, 400)
    assert.equal((await member('signup', { email: 'member@example.com', password: 'abc12345', confirm: 'abc12345', agree })).status, 200)
    assert.equal((await member('public')).body.user.role, 'guest')
    const applied = await member('apply', { kind: 'brand', consent: true, contact: '01000000000', company: '새 브랜드', manager: '담당', link: 'https://example.com', quantity: 5 })
    assert.equal(applied.status, 200)
    assert.equal((await admin('action/request', { id: applied.body.id, status: '승인' })).status, 200)
    assert.equal((await member('public')).body.user.role, 'brand')

    // 2) 비밀번호 찾기 → 관리자가 재설정 링크 → 새 비밀번호, 이전 비밀번호는 안 됨
    assert.equal((await browser()('forgot', { email: 'member@example.com' })).status, 200)
    const people = (await admin('dashboard')).body.people
    const memberId = people.find((p: any) => p.email === 'member@example.com').id
    const reset = await admin('action/resetLink', { id: memberId })
    const token = new URL(origin + reset.body.path).searchParams.get('token')!
    const stranger = browser()
    assert.equal((await stranger('reset?token=' + token)).status, 200)
    assert.equal((await stranger('reset', { token, password: 'new12345' })).status, 200)
    assert.equal((await stranger('reset', { token, password: 'new12345' })).status, 410)
    assert.equal((await browser()('login/email', { email: 'member@example.com', password: 'abc12345' })).status, 400)
    assert.equal((await member('dashboard')).status, 403, '재설정하면 다른 기기 로그인이 끊어집니다')
    assert.equal((await member('login/email', { email: 'member@example.com', password: 'new12345' })).status, 200)
    assert.equal((await member('password', { current: 'wrong', password: 'next12345' })).status, 400)
    assert.equal((await member('password', { current: 'new12345', password: 'next12345' })).status, 200)

    // 3) 에이전시 직접 등록 → 크리에이터가 링크로 동의 → 관리자 승인 → 소속 연결
    const added = await agency('action/addCreator', { name: '전달 크리에이터', handle: '@handover1', field: '뷰티', experience: '처음이에요', contact: '01022223333' })
    assert.equal(added.status, 200)
    const welcome = new URL(origin + added.body.path).searchParams.get('token')!
    const info = await creator('handover?token=' + welcome)
    assert.equal(info.body.agency, '브릭스 MCN')
    assert.equal(info.body.handle, '@handover1')
    const consent = { token: welcome, email: 'creator1@example.com', password: 'cre12345', handle: '@handover1', contact: '01022223333', agree }
    assert.equal((await creator('handover', { ...consent, affiliation: false })).status, 400)
    assert.equal((await creator('handover', { ...consent, affiliation: true })).status, 200)
    assert.equal((await creator('handover?token=' + welcome)).status, 410)
    const request = (await admin('dashboard')).body.requests.find((r: any) => r.uid === added.body.id)
    assert.equal(request.status, '접수')
    assert.equal((await admin('action/request', { id: request.id, status: '승인' })).status, 200)
    const me = (await creator('public')).body.user
    assert.equal(me.role, 'creator')
    assert.equal(me.agency, 2)
    const team = (await agency('dashboard')).body
    assert.ok(team.people.some((p: any) => p.id === added.body.id))
    assert.ok(team.invites.some((i: any) => i.creator === added.body.id && i.status === '직접 등록'))
    assert.equal((await creator('tiktok')).body.account.handle, 'handover1')

    // 4) 탈퇴: 비밀번호 확인 후 로그인 수단과 프로필이 지워집니다.
    assert.equal((await creator('leave', { password: 'wrong' })).status, 400)
    assert.equal((await creator('leave', { password: 'cre12345' })).status, 200)
    assert.equal((await browser()('login/email', { email: 'creator1@example.com', password: 'cre12345' })).status, 400)
    const left = (await admin('dashboard')).body.people.find((p: any) => p.id === added.body.id)
    assert.equal(left.role, 'left')
    assert.equal(left.email, null)
    assert.equal(left.agency, null)
    assert.ok(!(await agency('dashboard')).body.people.some((p: any) => p.id === left.id))
    assert.equal((await admin('leave', {})).status, 400, '최고 관리자는 탈퇴할 수 없습니다')
  } finally {
    child.kill()
  }
})
