import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import type { Express, Request, Response } from 'express'
import { account, dev, demo, hash, one, rows, run, token, transaction } from './db.ts'
import { check } from './commerce.ts'
import type { Row } from '../web/src/catalog.ts'
const env = process.env
export const origin = env.ORIGIN || 'http://localhost:3098'
const secure = origin.startsWith('https://')
const opts = { httpOnly: true, sameSite: 'lax' as const, secure, path: '/' }
export const cookie = (req: Request, key: string) =>
  req.headers.cookie
    ?.split(/; */)
    .find((s) => s.startsWith(key + '='))
    ?.slice(key.length + 1) || ''
export function user(req: Request) {
  return one(
    'SELECT u.* FROM sessions s JOIN users u ON s.uid=u.id WHERE s.id=? AND s.expires>?',
    hash(cookie(req, 'sid')),
    Date.now(),
  )
}
function logout(req: Request, res: Response) {
  run('DELETE FROM sessions WHERE id=? OR expires<=?', hash(cookie(req, 'sid')), Date.now())
  res.clearCookie('sid', opts)
}
function login(req: Request, res: Response, uid: number) {
  logout(req, res)
  const sid = token(),
    maxAge = 86400000 * 7
  run('INSERT INTO sessions VALUES(?,?,?)', hash(sid), uid, Date.now() + maxAge)
  res.cookie('sid', sid, { ...opts, maxAge })
  const claim = cookie(req, 'claim')
  if (claim && !demo) {
    run('UPDATE requests SET uid=?,claim=NULL WHERE claim=? AND uid IS NULL', uid, hash(claim))
    res.clearCookie('claim', opts)
  }
}
export function claim(req: Request, res: Response) {
  const c = cookie(req, 'claim') || token()
  res.cookie('claim', c, { ...opts, maxAge: 604800000 })
  return hash(c)
}
const endpoints: Record<string, string[]> = {
  tiktok: [
    'https://www.tiktok.com/v2/auth/authorize/',
    'https://open.tiktokapis.com/v2/oauth/token/',
    '',
    'user.info.basic',
  ],
  google: [
    'https://accounts.google.com/o/oauth2/v2/auth',
    'https://oauth2.googleapis.com/token',
    'https://openidconnect.googleapis.com/v1/userinfo',
    'openid profile',
  ],
  kakao: [
    'https://kauth.kakao.com/oauth/authorize',
    'https://kauth.kakao.com/oauth/token',
    'https://kapi.kakao.com/v2/user/me',
    '',
  ],
  naver: [
    'https://nid.naver.com/oauth2.0/authorize',
    'https://nid.naver.com/oauth2.0/token',
    'https://openapi.naver.com/v1/nid/me',
    '',
  ],
}
const appId = (p: string) => env[p.toUpperCase() + '_ID'] || ''
const secret = (p: string) => env[p.toUpperCase() + '_SECRET'] || ''
export const providers = Object.keys(endpoints).filter(
  (p) => !demo && secure && appId(p) && secret(p) && /^[0-9a-f]{64}$/i.test(env.TOKEN_KEY || ''),
)
function seal(data: Row) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', Buffer.from(env.TOKEN_KEY!, 'hex'), iv)
  return Buffer.concat([
    iv,
    cipher.update(JSON.stringify(data)),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString('base64')
}
function open(value: string) {
  const buf = Buffer.from(value, 'base64'),
    d = createDecipheriv('aes-256-gcm', Buffer.from(env.TOKEN_KEY!, 'hex'), buf.subarray(0, 12))
  d.setAuthTag(buf.subarray(-16))
  return JSON.parse(Buffer.concat([d.update(buf.subarray(12, -16)), d.final()]).toString())
}
async function exchange(url: string, params: Record<string, string>) {
  const r = await fetch(url, {
    method: 'POST',
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(10000),
  })
  check(r.ok, '제공자 응답을 확인해 주세요.', 400)
  return (await r.json()) as Row
}
export function auth(app: Express) {
  app.post('/api/logout', (req, res) => {
    logout(req, res)
    res.json({ ok: true })
  })
  if (demo)
    app.post('/api/demo', (req, res) => {
      const r = one('SELECT id FROM users WHERE role=? AND id<=4', String(req.body.role))
      check(r)
      login(req, res, r.id)
      res.json({ ok: true })
    })
  app.get('/auth/:provider', (req, res) => {
    const p = req.params.provider
    check(providers.includes(p), '로그인 설정 대기 중입니다.', 404)
    const uid = req.query.link === '1' ? user(req)?.id : null
    if (req.query.link) check(p === 'tiktok' && uid)
    const [url, , , scope] = endpoints[p],
      state = token()
    run('DELETE FROM oauth WHERE expires<?', Date.now())
    run('INSERT INTO oauth VALUES(?,?,?,?)', hash(state), p, uid || null, Date.now() + 600000)
    res.cookie('oauth', state, { ...opts, maxAge: 600000 })
    res.redirect(
      url +
        '?' +
        new URLSearchParams({
          [p === 'tiktok' ? 'client_key' : 'client_id']: appId(p),
          response_type: 'code',
          redirect_uri: origin + '/auth/' + p + '/callback',
          state,
          ...(scope ? { scope } : {}),
        }),
    )
  })
  app.get('/auth/:provider/callback', async (req, res) => {
    const p = req.params.provider,
      state = cookie(req, 'oauth')
    const record = one(
      'SELECT * FROM oauth WHERE state=? AND provider=? AND expires>?',
      hash(state),
      p,
      Date.now(),
    )
    check(
      providers.includes(p) &&
        record &&
        state &&
        state === req.query.state &&
        typeof req.query.code === 'string' &&
        (!record.uid || record.uid === user(req)?.id),
    )
    run('DELETE FROM oauth WHERE state=?', hash(state))
    res.clearCookie('oauth', opts)
    try {
      const [, url, profile] = endpoints[p],
        t = p === 'tiktok'
      const data = await exchange(url, {
        [t ? 'client_key' : 'client_id']: appId(p),
        client_secret: secret(p),
        grant_type: 'authorization_code',
        code: req.query.code,
        redirect_uri: origin + '/auth/' + p + '/callback',
        ...(p === 'naver' ? { state } : {}),
      })
      check(data.access_token)
      let sub = data.open_id
      if (profile) {
        const r = await fetch(profile, {
          headers: { Authorization: 'Bearer ' + data.access_token },
          signal: AbortSignal.timeout(10000),
        })
        check(r.ok)
        const info = (await r.json()) as Row
        sub = info.sub || info.id || info.response?.id
      }
      check(sub)
      transaction(() => {
        const existing = one('SELECT uid FROM identities WHERE provider=? AND subject=?', p, String(sub))
        check(!record.uid || !existing || existing.uid === record.uid)
        const uid = existing?.uid || record.uid || account('파트너')
        run(
          `INSERT INTO identities(provider,subject,uid,secret,expires,scope) VALUES(?,?,?,?,?,?) ON CONFLICT(provider,subject) DO UPDATE SET secret=excluded.secret,expires=excluded.expires,scope=excluded.scope,updated=CURRENT_TIMESTAMP`,
          p,
          String(sub),
          uid,
          t ? seal(data) : null,
          Date.now() + Number(data.expires_in || 0) * 1000,
          data.scope || '',
        )
        login(req, res, uid)
      })
      res.redirect('/dashboard')
    } catch {
      res.redirect('/login?error=oauth')
    }
  })
  app.post('/api/unlink', async (req, res) => {
    const u = user(req)
    check(
      u && rows('SELECT provider FROM identities WHERE uid=?', u.id).length > 1,
      '다른 로그인 수단이 필요합니다.',
      400,
    )
    const identity = one("SELECT * FROM identities WHERE provider='tiktok' AND uid=?", u.id)
    check(identity)
    const data = open(identity.secret)
    const creds = { client_key: appId('tiktok'), client_secret: secret('tiktok') }
    if (identity.expires < Date.now()) {
      const fresh = await exchange(endpoints.tiktok[1], {
        ...creds,
        grant_type: 'refresh_token',
        refresh_token: data.refresh_token,
      })
      check(fresh.access_token, '다시 연결해 주세요.', 400)
      Object.assign(data, fresh)
      run(
        "UPDATE identities SET secret=?,expires=? WHERE uid=? AND provider='tiktok'",
        seal(data),
        Date.now() + Number(data.expires_in) * 1000,
        u.id,
      )
    }
    const result = await exchange('https://open.tiktokapis.com/v2/oauth/revoke/', {
      ...creds,
      token: data.access_token,
    })
    check(!result.error, '철회에 실패했습니다.', 400)
    run("DELETE FROM identities WHERE uid=? AND provider='tiktok' AND subject=?", u.id, identity.subject)
    res.json({ ok: true })
  })
}
