// 크리에이터 TikTok 계정 등록과 숏폼(게시물) 연결.
// 공식 경로: Login Kit(user.info.basic·user.info.profile) + Display API(video.list) + Embed Player.
// TikTok LIVE는 공식 링크로 이동합니다. 별도 동시 송출은 commerce.ts에서 관리합니다.
import type { Express } from 'express'
import { z } from 'zod'
import { db, demo, one, rows, run, transaction } from './db.ts'
import { check } from './commerce.ts'
import type { Row } from '../web/src/catalog.ts'

// tiktok_accounts·tiktok_clips 표는 다른 모듈도 쓰므로 server/db.ts에서 만듭니다.

function valid(test: unknown, msg = '입력값을 확인해 주세요.'): asserts test { check(test, msg, 400) }
const handlePattern = /^[A-Za-z0-9_.]{2,24}$/
/** '@id', 'id', 'https://www.tiktok.com/@id' 모두 받아 소문자 아이디로 정리합니다. */
export function normalizeHandle(raw: unknown) {
  let s = String(raw ?? '').trim()
  const m = s.match(/^https:\/\/(?:www\.|m\.)?tiktok\.com\/@([A-Za-z0-9_.]+)/)
  if (m) s = m[1]
  s = s.replace(/^@/, '')
  return handlePattern.test(s) && !s.endsWith('.') ? s.toLowerCase() : ''
}
const tiktokHosts = ['www.tiktok.com', 'tiktok.com', 'm.tiktok.com']
/** 게시물 URL에서 작성자 아이디와 숫자 게시물 ID를 꺼냅니다. */
export function parsePost(raw: string) {
  const u = URL.parse(raw.trim())
  if (!u || u.protocol !== 'https:' || !tiktokHosts.includes(u.hostname)) return null
  const m = u.pathname.match(/^\/@([A-Za-z0-9_.]+)\/(?:video|photo)\/(\d{8,25})\/?$/)
  if (m) return { handle: m[1].toLowerCase(), post: m[2] }
  const p = u.pathname.match(/^\/player\/v1\/(\d{8,25})\/?$/)
  return p ? { handle: '', post: p[1] } : null
}
async function resolveShort(raw: string) {
  const u = URL.parse(raw.trim())
  if (!u || u.protocol !== 'https:' || !['vt.tiktok.com', 'vm.tiktok.com'].includes(u.hostname)) return raw
  const r = await fetch(u, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(6000) })
  return r.headers.get('location') || raw
}
/** 공개 oEmbed로 게시물 제목·썸네일·작성자를 확인합니다. 키가 필요 없습니다. */
async function oembed(post: string, handle: string) {
  try {
    const r = await fetch(
      'https://www.tiktok.com/oembed?url=' +
        encodeURIComponent(`https://www.tiktok.com/@${handle || 'tiktok'}/video/${post}`),
      { signal: AbortSignal.timeout(6000) },
    )
    if (!r.ok) return null
    const j = (await r.json()) as Row
    return {
      author: normalizeHandle(j.author_unique_id || j.author_url),
      title: String(j.title || '').slice(0, 150),
      cover: /^https:\/\//.test(j.thumbnail_url || '') ? String(j.thumbnail_url) : '',
    }
  } catch {
    return null
  }
}
export function account(uid: number) {
  const a = one('SELECT * FROM tiktok_accounts WHERE uid=?', uid)
  if (a) return a
  // 가입 신청서의 틱톡 계정을 기본값으로 씁니다. 저장은 크리에이터가 확인할 때 합니다.
  const r = one(
    "SELECT detail FROM requests WHERE uid=? AND kind='creator' ORDER BY status='승인' DESC,id DESC LIMIT 1",
    uid,
  )
  const handle = r ? normalizeHandle(JSON.parse(r.detail || '{}').handle) : ''
  return handle ? { uid, handle, name: '', verified: 0, suggested: 1 } : null
}
// 관리자가 확인한 팔로워 수·제휴 자격은 그 아이디에만 유효합니다. 다른 아이디로 바꾸면 다시 확인받습니다(자동 승인 우회 방지).
const recheck = `followers_checked=CASE WHEN tiktok_accounts.handle IS excluded.handle THEN followers_checked ELSE 0 END,
       affiliate=CASE WHEN tiktok_accounts.handle IS excluded.handle THEN affiliate ELSE '확인 전' END,
       authorized=CASE WHEN tiktok_accounts.handle IS excluded.handle THEN authorized ELSE 0 END`
/** Login Kit 콜백 뒤 공식 프로필로 계정을 확정합니다. */
export function saveVerified(uid: number, handle: string, name: string) {
  const h = normalizeHandle(handle)
  if (!h) return
  transaction(() => {
    run("UPDATE tiktok_accounts SET handle=NULL,followers_checked=0,affiliate='확인 전',authorized=0 WHERE handle=? AND uid!=? AND verified=0", h, uid)
    run(
      `INSERT INTO tiktok_accounts(uid,handle,name,verified) VALUES(?,?,?,1)
       ON CONFLICT(uid) DO UPDATE SET handle=excluded.handle,name=excluded.name,verified=1,${recheck},updated=CURRENT_TIMESTAMP`,
      uid,
      h,
      name.slice(0, 60),
    )
  })
}
export function publicClips() {
  // id는 다른 숏폼 목록과 섞여도 겹치지 않도록 'tk-' 접두어를 붙입니다.
  return rows(`SELECT 'tk-'||k.id id,k.post,k.title,k.cover,k.created,u.id creatorId,u.name creator,t.handle,t.verified,
     coalesce(nullif(u.custom,''),'/img/a'||u.avatar||'.webp') portrait
    FROM tiktok_clips k JOIN users u ON u.id=k.uid LEFT JOIN tiktok_accounts t ON t.uid=k.uid
    WHERE k.visible=1 AND u.role IN ('creator','admin') ORDER BY k.created DESC,k.id DESC`)
}
function mine(u: Row) {
  const admin = u.role === 'admin'
  return {
    account: account(u.id),
    identity: one("SELECT expires,scope,updated FROM identities WHERE provider='tiktok' AND uid=?", u.id) || null,
    clips: rows(
      'SELECT k.*,u.name person FROM tiktok_clips k JOIN users u ON u.id=k.uid WHERE ' +
        (admin ? '1' : 'k.uid=?') +
        ' ORDER BY k.created DESC,k.id DESC',
      ...(admin ? [] : [u.id]),
    ),
    accounts: admin
      ? rows("SELECT t.*,u.name FROM tiktok_accounts t JOIN users u ON u.id=t.uid WHERE t.handle IS NOT NULL ORDER BY t.updated DESC")
      : [],
  }
}
type Token = (uid: number) => Promise<string>
export function tiktok(app: Express, current: (req: any) => Row | undefined, accessToken: Token, live: boolean) {
  app.get('/api/tiktok/clips', (_req, res) => res.json(publicClips()))
  app.get('/api/tiktok', (req, res) => {
    const u = current(req)
    check(u && u.role !== 'guest')
    res.json({ ...mine(u), official: live })
  })
  app.post('/api/tiktok/:action', async (req, res) => {
    const u = current(req)
    check(u && ['creator', 'admin'].includes(u.role))
    const b = req.body as Row
    const admin = u.role === 'admin'
    switch (req.params.action) {
      case 'handle': {
        const h = normalizeHandle(b.handle)
        valid(h, '틱톡 아이디는 영문·숫자·밑줄·마침표 2~24자입니다.')
        const a = one('SELECT * FROM tiktok_accounts WHERE uid=?', u.id)
        valid(!a?.verified || a.handle === h, 'Login Kit으로 확인된 계정입니다. 바꾸려면 다시 연결해 주세요.')
        const taken = one('SELECT uid,verified FROM tiktok_accounts WHERE handle=? AND uid!=?', h, u.id)
        valid(!taken, '다른 파트너가 등록한 계정입니다. 본인 계정이면 TikTok 연결로 확인해 주세요.')
        run(
          `INSERT INTO tiktok_accounts(uid,handle) VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET handle=excluded.handle,${recheck},updated=CURRENT_TIMESTAMP`,
          u.id,
          h,
        )
        break
      }
      case 'clip': {
        const a = one('SELECT * FROM tiktok_accounts WHERE uid=?', u.id)
        valid(a?.handle || admin, '먼저 틱톡 계정을 등록해 주세요.')
        const p = parsePost(await resolveShort(z.string().max(300).parse(b.url)))
        valid(p, 'https://www.tiktok.com/@아이디/video/숫자 형식의 게시물 링크를 입력해 주세요.')
        valid(admin || !p.handle || p.handle === a!.handle, `@${a?.handle} 계정의 게시물만 등록할 수 있습니다.`)
        const meta = await oembed(p.post, p.handle || a?.handle || '')
        // 운영에서는 TikTok이 확인한 작성자만 받습니다. 오프라인 시연에서는 링크 형식만 확인합니다.
        valid(meta || demo, 'TikTok에서 게시물을 확인하지 못했습니다. 공개 게시물인지 확인해 주세요.')
        valid(admin || (demo && !meta?.author) || meta?.author === a!.handle, `@${a?.handle} 계정의 게시물만 등록할 수 있습니다.`)
        run(
          `INSERT INTO tiktok_clips(uid,post,title,cover,created,source) VALUES(?,?,?,?,datetime('now','+9 hours'),'링크')
           ON CONFLICT(uid,post) DO UPDATE SET title=excluded.title,cover=excluded.cover,visible=1`,
          u.id,
          p.post,
          meta?.title || String(b.title || '').trim().slice(0, 150) || 'TikTok 숏폼',
          meta?.cover || '',
        )
        break
      }
      case 'visible':
      case 'remove': {
        const k = one('SELECT * FROM tiktok_clips WHERE id=?', z.coerce.number().int().positive().parse(b.id))
        check(k && (admin || k.uid === u.id))
        if (req.params.action === 'remove') run('DELETE FROM tiktok_clips WHERE id=?', k.id)
        else run('UPDATE tiktok_clips SET visible=? WHERE id=?', b.visible ? 1 : 0, k.id)
        break
      }
      case 'sync': {
        check(live, 'TikTok 앱 키가 설정된 운영 환경에서만 불러올 수 있습니다.', 400)
        const identity = one("SELECT scope FROM identities WHERE provider='tiktok' AND uid=?", u.id)
        valid(identity, '먼저 TikTok 계정을 연결해 주세요.')
        valid(String(identity.scope).includes('video.list'), '숏폼 불러오기 권한(video.list)을 허용하도록 다시 연결해 주세요.')
        const token = await accessToken(u.id)
        const r = await fetch(
          'https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,cover_image_url,create_time',
          {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            body: JSON.stringify({ max_count: 20 }),
            signal: AbortSignal.timeout(10000),
          },
        )
        const j = (await r.json().catch(() => ({}))) as Row
        valid(r.ok && j.error?.code === 'ok', 'TikTok에서 영상 목록을 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.')
        const videos: Row[] = j.data?.videos || []
        transaction(() => {
          for (const v of videos) {
            if (!/^\d{8,25}$/.test(String(v.id))) continue
            run(
              `INSERT INTO tiktok_clips(uid,post,title,cover,created,source) VALUES(?,?,?,?,datetime(?,'unixepoch','+9 hours'),'API')
               ON CONFLICT(uid,post) DO UPDATE SET title=excluded.title,cover=excluded.cover`,
              u.id,
              String(v.id),
              String(v.title || v.video_description || 'TikTok 숏폼').slice(0, 150),
              /^https:\/\//.test(v.cover_image_url || '') ? v.cover_image_url : '',
              Number(v.create_time) || Math.floor(Date.now() / 1000),
            )
          }
          run("UPDATE tiktok_accounts SET synced=datetime('now','+9 hours') WHERE uid=?", u.id)
        })
        run('INSERT INTO audit(uid,action,target) VALUES(?,?,?)', u.id, 'tiktokSync', String(videos.length))
        return res.json({ ...mine(u), official: live, added: videos.length })
      }
      default:
        check(false, '경로가 없습니다.', 404)
    }
    run('INSERT INTO audit(uid,action,target) VALUES(?,?,?)', u.id, 'tiktok:' + req.params.action, String(b.id || b.handle || '').slice(0, 100))
    res.json({ ...mine(u), official: live })
  })
}
