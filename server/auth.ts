import { createCipheriv, createDecipheriv, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import type { Express, Request, Response } from 'express'
import { account, dev, demo, hash, one, rows, run, token, transaction } from './db.ts'
import { check } from './commerce.ts'
import { saveVerified } from './tiktok.ts'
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
// 이메일 계정 비밀번호: scrypt$소금$해시 형식으로만 저장합니다.
export const emailSchema = z.string().trim().toLowerCase().email('이메일 주소를 확인해 주세요.').max(120)
export const passwordSchema = z
  .string()
  .min(8, '비밀번호는 8자 이상 입력해 주세요.')
  .max(72)
  .regex(/[A-Za-z]/, '비밀번호에 영문을 포함해 주세요.')
  .regex(/\d/, '비밀번호에 숫자를 포함해 주세요.')
export function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  return 'scrypt$' + salt + '$' + scryptSync(password, salt, 64).toString('hex')
}
// 계정이 없을 때도 같은 계산을 해 응답 시간으로 가입 여부가 드러나지 않게 합니다.
const decoy = hashPassword(randomBytes(12).toString('hex'))
export function verifyPassword(password: string, stored?: string) {
  const [kind, salt, digest] = String(stored || decoy).split('$')
  if (kind !== 'scrypt' || !salt || !digest) return false
  const actual = scryptSync(password, salt, 64)
  const expected = Buffer.from(digest, 'hex')
  return expected.length === actual.length && timingSafeEqual(actual, expected)
}
export function login(req: Request, res: Response, uid: number) {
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
    // 틱톡으로 가입하면 공식 아이디(username)까지 받아 크리에이터 계정을 바로 연결합니다.
    env.TIKTOK_LOGIN_SCOPES || 'user.info.basic,user.info.profile',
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
// 계정 연결(link=1)에서만 숏폼 권한을 추가로 요청합니다. Developer Portal 앱 심사에 같은 권한이 필요합니다.
const tiktokLinkScope = env.TIKTOK_SCOPES || 'user.info.basic,user.info.profile,video.list'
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
/** 저장된 TikTok 토큰을 꺼내고, 만료되었으면 refresh_token으로 갱신합니다. */
export async function tiktokToken(uid: number) {
  const identity = one("SELECT * FROM identities WHERE provider='tiktok' AND uid=?", uid)
  check(identity?.secret, '먼저 TikTok 계정을 연결해 주세요.', 400)
  const data = open(identity.secret)
  if (identity.expires < Date.now() + 60000) {
    const fresh = await exchange(endpoints.tiktok[1], {
      client_key: appId('tiktok'),
      client_secret: secret('tiktok'),
      grant_type: 'refresh_token',
      refresh_token: data.refresh_token,
    })
    check(fresh.access_token, '다시 연결해 주세요.', 400)
    Object.assign(data, fresh)
    run(
      "UPDATE identities SET secret=?,expires=? WHERE uid=? AND provider='tiktok'",
      seal(data),
      Date.now() + Number(data.expires_in) * 1000,
      uid,
    )
  }
  return String(data.access_token)
}
/** 틱톡으로 가입한 크리에이터 신청서의 아이디 칸을 확인된 공식 아이디로 채웁니다. */
function fillSignupHandle(uid: number) {
  const verified = one('SELECT handle FROM tiktok_accounts WHERE uid=? AND verified=1', uid)
  if (!verified) return
  for (const r of rows("SELECT id,detail FROM requests WHERE uid=? AND kind='creator' AND status<>'승인'", uid)) {
    const d = JSON.parse(r.detail || '{}')
    if (!d.handle || d.tiktokSignup) run('UPDATE requests SET detail=? WHERE id=?', JSON.stringify({ ...d, handle: '@' + verified.handle, tiktokSignup: true }), r.id)
  }
}
/** user.info.profile 권한이 있으면 공식 아이디(username)로 크리에이터 계정을 확정합니다. */
async function verifyProfile(uid: number, accessToken: string, scope: string) {
  if (!scope.includes('user.info.profile')) return
  try {
    const r = await fetch(
      'https://open.tiktokapis.com/v2/user/info/?fields=open_id,username,display_name',
      { headers: { Authorization: 'Bearer ' + accessToken }, signal: AbortSignal.timeout(10000) },
    )
    const info = ((await r.json()) as Row).data?.user
    if (r.ok && info?.username) saveVerified(uid, info.username, String(info.display_name || ''))
  } catch {
    // 프로필 확인이 실패해도 로그인은 유지하고, 연동 메뉴에서 다시 연결하도록 안내합니다.
  }
}
export function auth(app: Express) {
  app.post('/api/logout', (req, res) => {
    logout(req, res)
    res.json({ ok: true })
  })
  app.post('/api/login/email', rateLimit({ windowMs: 60000, limit: dev ? 60 : 10 }), (req, res) => {
    const email = emailSchema.safeParse(req.body.email)
    const u = email.success ? one('SELECT id,password FROM users WHERE email=?', email.data) : undefined
    const verified = verifyPassword(String(req.body.password || ''), u?.password)
    check(u && verified, '이메일 또는 비밀번호가 맞지 않습니다.', 400)
    login(req, res, u.id)
    res.json({ ok: true })
  })
  if (demo) {
    // Demo only: the four role buttons use the seeded accounts; uid switches to any approved demo account.
    app.post('/api/demo', (req, res) => {
      const r =
        req.body.uid != null
          ? one("SELECT id FROM users WHERE id=? AND role NOT IN ('guest','left')", Number(req.body.uid) || 0)
          : one('SELECT id FROM users WHERE role=? AND id<=4', String(req.body.role))
      check(r)
      login(req, res, r.id)
      res.json({ ok: true })
    })
    app.get('/api/demo/accounts', (_req, res) => {
      res.json(rows("SELECT id,name,role FROM users WHERE role NOT IN ('guest','left') ORDER BY id"))
    })
  }
  app.get('/auth/:provider', (req, res) => {
    const p = req.params.provider
    check(providers.includes(p), '로그인 설정 대기 중입니다.', 404)
    const uid = req.query.link === '1' ? user(req)?.id : null
    if (req.query.link) check(p === 'tiktok' && uid)
    const [url, , , base] = endpoints[p],
      scope = p === 'tiktok' && uid ? tiktokLinkScope : base,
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
      const owner = transaction(() => {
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
        return uid
      })
      if (t) {
        await verifyProfile(owner, data.access_token, String(data.scope || ''))
        fillSignupHandle(owner)
      }
      res.redirect(record.uid ? '/dashboard#connect' : '/dashboard')
    } catch {
      res.redirect('/login?error=oauth')
    }
  })
  app.post('/api/unlink', async (req, res) => {
    const u = user(req)
    check(
      u && ((u.email && u.password) || rows('SELECT provider FROM identities WHERE uid=?', u.id).length > 1),
      '다른 로그인 수단이 필요합니다.',
      400,
    )
    const identity = one("SELECT * FROM identities WHERE provider='tiktok' AND uid=?", u.id)
    check(identity)
    const result = await exchange('https://open.tiktokapis.com/v2/oauth/revoke/', {
      client_key: appId('tiktok'),
      client_secret: secret('tiktok'),
      token: await tiktokToken(u.id),
    })
    check(!result.error, '철회에 실패했습니다.', 400)
    transaction(() => {
      run("DELETE FROM identities WHERE uid=? AND provider='tiktok' AND subject=?", u.id, identity.subject)
      run("UPDATE tiktok_accounts SET verified=0,name='',synced=NULL WHERE uid=?", u.id)
      run("UPDATE tiktok_clips SET visible=0 WHERE uid=? AND source='API'", u.id)
    })
    res.json({ ok: true })
  })
}
