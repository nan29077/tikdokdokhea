// 일반 회원가입과 계정 관리.
// 계정을 먼저 만들고(약관 동의 + 이메일 중복 확인), 그다음 파트너 신청서를 받아 관리자가 승인합니다.
// 메일 발송은 쓰지 않습니다. 비밀번호 재설정과 에이전시가 만든 크리에이터 계정 전달은
// 일회용 링크를 만들어 복사하거나 카카오톡으로 보내는 방식입니다.
import { z } from 'zod'
import { rateLimit } from 'express-rate-limit'
import type { Express } from 'express'
import { account, column, db, dev, hash, one, rows, run, token, transaction } from './db.ts'
import { check } from './commerce.ts'
import { dropEndedLives } from './billing.ts'
import { todo } from './notify.ts'
import { normalizeHandle } from './tiktok.ts'
import { emailSchema, hashPassword, login, passwordSchema, user, verifyPassword } from './auth.ts'
import type { Row } from '../web/src/catalog.ts'

transaction(() => {
  column('users', 'agreed', 'TEXT')
  column('users', 'left_at', 'TEXT')
  // 일회용 링크. token에는 해시만 저장합니다. purpose: reset(비밀번호 재설정) | handover(계정 전달)
  db.exec(`CREATE TABLE IF NOT EXISTS links(token TEXT PRIMARY KEY,uid INTEGER REFERENCES users,purpose TEXT,agency INTEGER,expires INTEGER,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS links_uid ON links(uid,purpose);`)
})

function valid(test: unknown, msg = '입력값을 확인해 주세요.'): asserts test {
  check(test, msg, 400)
}
const DAY = 86400000
export const TERMS_VERSION = '2026-12-13'
// 필수: 이용약관, 개인정보 수집·이용, 만 14세 이상. 선택: 마케팅 정보 수신.
const agreeSchema = z.object({
  terms: z.literal(true, '이용약관에 동의해 주세요.'),
  privacy: z.literal(true, '개인정보 수집·이용에 동의해 주세요.'),
  age: z.literal(true, '만 14세 이상만 가입할 수 있습니다.'),
  marketing: z.coerce.boolean().default(false),
})
function readable<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value)
  check(r.success, r.error?.issues[0]?.message || '입력값을 확인해 주세요.', 400)
  return r.data as T
}
export const agreement = (raw: unknown) =>
  JSON.stringify({ ...readable(agreeSchema, raw), version: TERMS_VERSION, at: new Date().toISOString() })

/** 일회용 링크를 새로 만듭니다. 같은 사람·용도의 이전 링크는 무효가 됩니다. */
export function issueLink(uid: number, purpose: 'reset' | 'handover', days: number, agency: number | null = null) {
  const t = token()
  run('DELETE FROM links WHERE (uid=? AND purpose=?) OR expires<?', uid, purpose, Date.now())
  run('INSERT INTO links(token,uid,purpose,agency,expires) VALUES(?,?,?,?,?)', hash(t), uid, purpose, agency, Date.now() + days * DAY)
  return { path: (purpose === 'reset' ? '/reset?token=' : '/welcome?token=') + t, expires: Date.now() + days * DAY }
}
function readLink(raw: unknown, purpose: string) {
  const t = String(raw || '')
  const l = /^[a-f0-9]{64}$/.test(t)
    ? one('SELECT * FROM links WHERE token=? AND purpose=? AND expires>?', hash(t), purpose, Date.now())
    : undefined
  check(l, '링크가 만료되었거나 이미 사용되었습니다. 새 링크를 요청해 주세요.', 410)
  return l
}
/** 에이전시가 등록했지만 크리에이터가 동의하지 않은 채 링크가 만료된 지 7일이 지난 계정은 지웁니다. */
export function purgeUnclaimed() {
  for (const { uid } of rows(
    "SELECT l.uid FROM links l JOIN users u ON u.id=l.uid WHERE l.purpose='handover' AND l.expires<? AND u.role='guest' AND u.email IS NULL",
    Date.now() - 7 * DAY,
  ))
    removeUnclaimed(uid)
}
export function removeUnclaimed(uid: number) {
  run('DELETE FROM links WHERE uid=?', uid)
  run('DELETE FROM requests WHERE uid=?', uid)
  run('DELETE FROM invites WHERE creator=?', uid)
  run('DELETE FROM tiktok_accounts WHERE uid=?', uid)
  run('DELETE FROM sessions WHERE uid=?', uid)
  run("DELETE FROM users WHERE id=? AND role='guest' AND email IS NULL", uid)
}
const text = z.string().trim().min(1).max(200)
const creatorFields = z.object({
  name: text.max(40),
  handle: text.transform(normalizeHandle).refine(Boolean, '틱톡 아이디(@아이디)를 확인해 주세요.'),
  field: text,
  experience: text,
  contact: text.min(5),
})
/** 같은 틱톡 아이디로 이미 가입했거나 신청한 크리에이터가 있으면 막습니다. */
function handleTaken(handle: string, except = 0) {
  return (
    one('SELECT 1 FROM tiktok_accounts WHERE handle=? AND uid<>?', handle, except) ||
    rows("SELECT uid,detail FROM requests WHERE kind='creator' AND status<>'보류' AND (uid IS NULL OR uid<>?)", except).some(
      (r) => normalizeHandle(JSON.parse(r.detail || '{}').handle) === handle,
    )
  )
}

/** 대시보드 POST /api/action/:action 중 계정 관련 작업. 처리하지 않으면 undefined. */
export function accountChange(u: Row, action: string, b: Row): Row | undefined {
  const admin = u.role === 'admin'
  const id = () => z.coerce.number().int().positive().parse(b.id)
  switch (action) {
    case 'resetLink': {
      check(admin)
      const target = one("SELECT id,email FROM users WHERE id=? AND left_at IS NULL AND role<>'admin'", id())
      valid(target?.email, '이메일로 가입한 계정에만 비밀번호 재설정 링크를 만들 수 있습니다.')
      return issueLink(target.id, 'reset', 1)
    }
    case 'addCreator': {
      // 에이전시는 자기 소속으로, 최고 관리자는 고른 에이전시 소속으로 크리에이터를 등록합니다.
      const agency = admin ? z.coerce.number().int().positive().parse(b.agency) : u.id
      check(admin || u.role === 'agency')
      const team = one("SELECT id,name FROM users WHERE id=? AND role='agency'", agency)
      valid(team, 'MCN·에이전시를 선택해 주세요.')
      const f = readable(creatorFields, b)
      valid(!handleTaken(f.handle), '이미 가입했거나 신청한 틱톡 계정입니다. 기존 크리에이터라면 소속 초대를 이용해 주세요.')
      purgeUnclaimed()
      const uid = account(f.name)
      run('UPDATE users SET agency=? WHERE id=?', agency, uid)
      run('INSERT INTO tiktok_accounts(uid,handle) VALUES(?,?)', uid, f.handle)
      run(
        "INSERT INTO requests(kind,uid,contact,detail,status) VALUES('creator',?,?,?,'동의 대기')",
        uid,
        f.contact,
        JSON.stringify({ handle: '@' + f.handle, field: f.field, experience: f.experience, agency: team.name, agencyId: agency, via: 'agency', by: u.name }),
      )
      run("INSERT INTO invites(agency,creator,status) VALUES(?,?,'동의 대기')", agency, uid)
      return { ...issueLink(uid, 'handover', 7, agency), id: uid }
    }
    case 'handoverLink':
    case 'removeHandover': {
      const target = one(
        "SELECT u.id,u.agency FROM users u WHERE u.id=? AND u.role='guest' AND u.email IS NULL AND EXISTS(SELECT 1 FROM requests r WHERE r.uid=u.id AND r.status='동의 대기')",
        id(),
      )
      valid(target, '동의를 기다리는 크리에이터만 처리할 수 있습니다.')
      check(admin || target.agency === u.id)
      if (action === 'removeHandover') {
        removeUnclaimed(target.id)
        return { ok: true }
      }
      return issueLink(target.id, 'handover', 7, target.agency)
    }
  }
  return undefined
}
/** 대시보드에 보여 줄 계정 전달 현황. 에이전시는 자기 소속만, 관리자는 전체. */
export function handovers(u: Row) {
  if (!['admin', 'agency'].includes(u.role)) return []
  return rows(
    `SELECT u.id,u.name,u.agency,a.name team,r.id request,r.status,r.contact,r.detail,
      (SELECT max(expires) FROM links WHERE uid=u.id AND purpose='handover') expires
     FROM users u JOIN users a ON a.id=u.agency JOIN requests r ON r.uid=u.id AND r.kind='creator'
     WHERE json_extract(r.detail,'$.via')='agency' AND r.status<>'승인' ${u.role === 'agency' ? 'AND u.agency=?' : ''} ORDER BY u.id DESC`,
    ...(u.role === 'agency' ? [u.id] : []),
  ).map(({ detail, ...r }): Row => ({ ...r, handle: JSON.parse(detail).handle }))
}

export function accounts(app: Express) {
  const limit = (n: number) => rateLimit({ windowMs: 60000, limit: dev ? n * 10 : n })
  purgeUnclaimed()
  // 이메일 중복 확인 (가입 화면에서 입력하는 동안 확인)
  app.get('/api/signup/email', limit(30), (req, res) => {
    const email = emailSchema.safeParse(req.query.email)
    res.json({ valid: email.success, available: email.success && !one('SELECT 1 FROM users WHERE email=?', email.data) })
  })
  // 1단계: 계정 만들기. 만든 즉시 로그인되고, 신청서는 다음 단계에서 냅니다.
  app.post('/api/signup', limit(10), (req, res) => {
    check(!user(req) || user(req)!.role === 'guest' && !user(req)!.email, '이미 로그인되어 있습니다.', 400)
    const email = readable(emailSchema, req.body.email)
    const password = readable(passwordSchema, req.body.password)
    valid(req.body.confirm === undefined || req.body.confirm === password, '비밀번호 확인이 일치하지 않습니다.')
    const agreed = agreement(req.body.agree)
    valid(!one('SELECT 1 FROM users WHERE email=?', email), '이미 가입된 이메일입니다. 로그인해 주세요.')
    const uid = transaction(() => {
      const id = account(email.split('@')[0].slice(0, 40))
      run('UPDATE users SET email=?,password=?,agreed=? WHERE id=?', email, hashPassword(password), agreed, id)
      return id
    })
    login(req, res, uid)
    res.json({ ok: true, id: uid })
  })
  // 로그인한 사람의 비밀번호 변경. 소셜로만 가입한 계정은 이메일 로그인을 새로 추가합니다.
  app.post('/api/password', limit(10), (req, res) => {
    const u = user(req)
    check(u)
    const password = readable(passwordSchema, req.body.password)
    if (u.password) {
      valid(verifyPassword(String(req.body.current || ''), u.password), '현재 비밀번호가 맞지 않습니다.')
      run('UPDATE users SET password=? WHERE id=?', hashPassword(password), u.id)
    } else {
      const email = readable(emailSchema, req.body.email)
      valid(!one('SELECT 1 FROM users WHERE email=? AND id<>?', email, u.id), '이미 다른 계정에서 쓰는 이메일입니다.')
      run('UPDATE users SET email=?,password=? WHERE id=?', email, hashPassword(password), u.id)
    }
    // 다른 기기의 로그인은 끊고 지금 기기만 유지합니다.
    login(req, res, u.id)
    run('INSERT INTO audit(uid,action,target) VALUES(?,?,?)', u.id, 'password', '')
    res.json({ ok: true })
  })
  // 비밀번호 찾기: 메일을 보내지 않으므로 관리자 문의로 접수합니다. 가입 여부는 알려 주지 않습니다.
  app.post('/api/forgot', limit(5), (req, res) => {
    const email = readable(emailSchema, req.body.email)
    const target = one('SELECT id FROM users WHERE email=?', email)
    run(
      "INSERT INTO requests(kind,uid,contact,detail) VALUES('문의',?,?,?)",
      target?.id ?? null,
      email,
      JSON.stringify({ category: '비밀번호 재설정', message: '로그인 화면에서 비밀번호 재설정을 요청했습니다.' + (target ? ' 회원 #' + target.id : ' 가입되지 않은 이메일'), consent: true }),
    )
    todo('ask', '비밀번호 재설정', '로그인 화면에서 비밀번호 재설정 요청이 접수되었습니다.')
    res.json({ ok: true })
  })
  app.get('/api/reset', limit(30), (req, res) => {
    const l = readLink(req.query.token, 'reset')
    res.json({ name: one('SELECT name FROM users WHERE id=?', l.uid)?.name })
  })
  app.post('/api/reset', limit(10), (req, res) => {
    const l = readLink(req.body.token, 'reset')
    const password = readable(passwordSchema, req.body.password)
    transaction(() => {
      run('UPDATE users SET password=? WHERE id=?', hashPassword(password), l.uid)
      run('DELETE FROM links WHERE token=?', l.token)
      run('DELETE FROM sessions WHERE uid=?', l.uid)
      run('INSERT INTO audit(uid,action,target) VALUES(?,?,?)', l.uid, 'passwordReset', '')
    })
    login(req, res, l.uid)
    res.json({ ok: true })
  })
  // 에이전시가 등록한 크리에이터 계정 받기
  app.get('/api/handover', limit(30), (req, res) => {
    const l = readLink(req.query.token, 'handover')
    const r = one("SELECT contact,detail FROM requests WHERE uid=? AND kind='creator' ORDER BY id DESC LIMIT 1", l.uid)!
    const d = JSON.parse(r.detail)
    res.json({
      name: one('SELECT name FROM users WHERE id=?', l.uid)?.name,
      agency: one('SELECT name FROM users WHERE id=?', l.agency)?.name,
      handle: d.handle,
      field: d.field,
      experience: d.experience,
      contact: r.contact,
      expires: l.expires,
    })
  })
  app.post('/api/handover', limit(10), (req, res) => {
    const l = readLink(req.body.token, 'handover')
    const email = readable(emailSchema, req.body.email)
    const password = readable(passwordSchema, req.body.password)
    const agreed = agreement(req.body.agree)
    valid(req.body.affiliation === true, '소속 MCN·에이전시 등록에 동의해 주세요.')
    const handle = normalizeHandle(req.body.handle)
    valid(handle, '틱톡 아이디(@아이디)를 확인해 주세요.')
    valid(!handleTaken(handle, l.uid), '이미 가입했거나 신청한 틱톡 계정입니다.')
    const contact = readable(text.min(5), req.body.contact)
    valid(!one('SELECT 1 FROM users WHERE email=?', email), '이미 가입된 이메일입니다. 로그인한 뒤 소속 초대를 받아 주세요.')
    transaction(() => {
      run('UPDATE users SET email=?,password=?,agreed=? WHERE id=?', email, hashPassword(password), agreed, l.uid)
      run('UPDATE tiktok_accounts SET handle=?,updated=CURRENT_TIMESTAMP WHERE uid=? AND verified=0', handle, l.uid)
      const r = one("SELECT id,detail FROM requests WHERE uid=? AND kind='creator' ORDER BY id DESC LIMIT 1", l.uid)!
      run(
        "UPDATE requests SET status='접수',contact=?,detail=? WHERE id=?",
        contact,
        JSON.stringify({ ...JSON.parse(r.detail), handle: '@' + handle, consent: true, agreed: TERMS_VERSION }),
        r.id,
      )
      run("UPDATE invites SET status='승인 대기' WHERE creator=? AND agency=?", l.uid, l.agency)
      todo('apply', '새 모집 신청 검토', `${one('SELECT name FROM users WHERE id=?', l.agency)?.name}에서 등록한 크리에이터가 동의를 마쳤습니다.`)
      run('DELETE FROM links WHERE uid=?', l.uid)
      run('INSERT INTO audit(uid,action,target) VALUES(?,?,?)', l.uid, 'handover', String(l.agency))
    })
    login(req, res, l.uid)
    res.json({ ok: true })
  })
  // 회원 탈퇴: 주문·정산 기록이 이어져 있어 행은 남기고 개인정보와 로그인 수단을 지웁니다.
  app.post('/api/leave', limit(5), (req, res) => {
    const u = user(req)
    check(u && u.role !== 'admin', '최고 관리자 계정은 탈퇴할 수 없습니다.', 400)
    if (u.password) valid(verifyPassword(String(req.body.password || ''), u.password), '비밀번호가 맞지 않습니다.')
    else valid(req.body.confirm === '탈퇴', '확인 문구로 "탈퇴"를 입력해 주세요.')
    // 정리되지 않은 돈 거래가 남아 있으면 탈퇴 전에 마무리하게 합니다(탈퇴하면 알림과 대시보드에 들어올 수 없음).
    valid(
      !one("SELECT 1 FROM statements WHERE uid=? AND direction='입금' AND status IN ('입금 요청','입금 확인 중')", u.id),
      '아직 처리되지 않은 환수 입금 요청이 있어 탈퇴할 수 없습니다. 세금·정산 명세서에서 입금을 마친 뒤 탈퇴해 주세요.',
    )
    valid(
      u.role !== 'brand' || !one("SELECT 1 FROM charges WHERE brand=? AND status IN ('결제 대기','입금 확인 중')", u.id),
      '결제 대기·입금 확인 중인 고정비 청구가 있어 탈퇴할 수 없습니다. 고정비 청구·결제에서 정리한 뒤 탈퇴해 주세요.',
    )
    valid(
      u.role !== 'brand' || !one("SELECT 1 FROM charges WHERE brand=? AND status IN ('카드 처리 중','환불 대기')", u.id),
      '환불이 끝나지 않은 고정비 청구가 있어 탈퇴할 수 없습니다. 환불이 완료된 뒤 탈퇴해 주세요.',
    )
    valid(
      u.role !== 'brand' ||
        !one("SELECT 1 FROM charges g JOIN lives l ON l.id=g.live WHERE g.brand=? AND g.status='결제 완료' AND g.cancelled_at IS NULL AND l.status IN ('방송 예정','방송 중')", u.id),
      '고정비를 결제한 예정 방송이 있어 탈퇴할 수 없습니다. 방송이 끝난 뒤, 또는 고정비 청구·결제에서 취소한 뒤 탈퇴해 주세요.',
    )
    transaction(() => {
      run(
        "UPDATE users SET name='탈퇴한 회원',email=NULL,password=NULL,bio='',custom=NULL,visible=0,code=NULL,agreed=NULL,agency=NULL,role='left',left_at=CURRENT_TIMESTAMP WHERE id=?",
        u.id,
      )
      run('DELETE FROM identities WHERE uid=?', u.id)
      run('DELETE FROM links WHERE uid=?', u.id)
      run('DELETE FROM tiktok_accounts WHERE uid=?', u.id)
      run('UPDATE tiktok_clips SET visible=0 WHERE uid=?', u.id)
      run('DELETE FROM notice_prefs WHERE uid=?', u.id)
      run("UPDATE open_applications SET status='취소',decided=CURRENT_TIMESTAMP WHERE creator=? AND status='대기'", u.id)
      if (u.role === 'brand') {
        run('UPDATE products SET visible=0 WHERE brand=?', u.id)
        run("UPDATE open_offers SET status='마감' WHERE product IN (SELECT id FROM products WHERE brand=?)", u.id)
        run("UPDATE open_applications SET status='마감',decided=CURRENT_TIMESTAMP WHERE status='대기' AND product IN (SELECT id FROM products WHERE brand=?)", u.id)
      }
      run("UPDATE lives SET visible=0,status=CASE WHEN status='방송 중' THEN '종료' ELSE status END WHERE campaign IN (SELECT id FROM campaigns WHERE creator=?)", u.id)
      run("UPDATE invites SET status='탈퇴' WHERE creator=? OR agency=?", u.id, u.id)
      run('UPDATE users SET agency=NULL WHERE agency=?', u.id)
      // 탈퇴한 크리에이터·소속사의 진행 중인 소속 계약과 요청도 함께 끝냅니다.
      const day = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
      run(
        "UPDATE agency_link_changes SET status='취소',responded=? WHERE status='대기' AND link IN (SELECT id FROM agency_links WHERE (creator=? OR agency=?) AND status IN ('요청','승인 대기','연결'))",
        day,
        u.id,
        u.id,
      )
      run(
        "UPDATE agency_links SET status=CASE WHEN status='연결' THEN '해지' ELSE '취소' END,ended=?,end_reason='회원 탈퇴' WHERE (creator=? OR agency=?) AND status IN ('요청','승인 대기','연결')",
        day,
        u.id,
        u.id,
      )
      run("UPDATE agency_leaves SET status='취소',decided=CURRENT_TIMESTAMP WHERE (creator=? OR agency=?) AND status='해제 신청'", u.id, u.id)
      // 탈퇴한 크리에이터의 예정 방송은 내리고 결제 전 청구는 취소, 결제한 청구는 환불 규칙대로 돌립니다.
      dropEndedLives(u.id)
      run('INSERT INTO audit(uid,action,target) VALUES(?,?,?)', u.id, 'leave', '')
      run('DELETE FROM sessions WHERE uid=?', u.id)
    })
    res.clearCookie('sid', { path: '/' })
    res.json({ ok: true })
  })
}
