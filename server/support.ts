import type { Express, Request } from 'express'
import { z } from 'zod'
import { cookie, user } from './auth.ts'
import { db, hash, one, rows, run, transaction } from './db.ts'
import { check } from './commerce.ts'
import { notify, todo } from './notify.ts'

db.exec(`
CREATE TABLE IF NOT EXISTS support_messages(
  id INTEGER PRIMARY KEY, ticket INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  staff INTEGER NOT NULL, message TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS support_thread ON support_messages(ticket,id);
CREATE TABLE IF NOT EXISTS support_faq(
  id INTEGER PRIMARY KEY, question TEXT NOT NULL, answer TEXT NOT NULL, visible INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS support_settings(id INTEGER PRIMARY KEY, hours TEXT NOT NULL);
`)
if (!one('SELECT id FROM support_settings WHERE id=1'))
  transaction(() => {
    run("INSERT INTO support_settings VALUES(1,'평일 09:00 ~ 18:00')")
    for (const [q, a] of [
      [
        '브랜드 입점은 어떻게 신청하나요?',
        '브랜드 입점 신청에서 회사와 상품 정보를 남겨 주세요. 담당자가 상품군과 판매 조건을 확인한 뒤 연락드립니다.',
      ],
      [
        '크리에이터로 참여하고 싶어요.',
        '크리에이터 참여 신청에서 틱톡 아이디와 활동 분야를 알려 주세요. 승인 후 대시보드에서 제휴 제안을 확인할 수 있어요.',
      ],
      [
        '에이전시 제휴도 가능한가요?',
        'MCN·에이전시 제휴 신청에서 팀 규모와 대표 채널을 남겨 주세요. 소속 크리에이터별로 캠페인을 진행할 수 있어요.',
      ],
      [
        '라이브 방송과 숏폼은 어디서 보나요?',
        'LIVE 버튼을 눌러 방송과 숏폼 탭을 전환하세요. 틱톡에서 진행되는 방송은 연결된 공식 링크로 시청할 수 있습니다.',
      ],
      [
        '주문·배송·반품은 어떻게 확인하나요?',
        '구매하신 상점의 주문 내역에서 배송 상태와 반품 접수를 확인해 주세요. 추가 도움이 필요하면 1:1 상담을 남겨 주세요.',
      ],
    ])
      run('INSERT INTO support_faq(question,answer,visible) VALUES(?,?,1)', q, a)
  })
const id = z.coerce.number().int().positive()
const bodyText = z.string().trim().min(1).max(2500)
function desk(req: Request) {
  const u = user(req)
  check(u?.role === 'admin')
  return u!
}
// A public chat is owned by the account or the anonymous browser that opened it.
function scope(req: Request) {
  const u = user(req)
  const claim = cookie(req, 'claim')
  if (u) return { sql: 'uid=?', value: u.id }
  return { sql: 'uid IS NULL AND claim=?', value: claim ? hash(claim) : null }
}
const recent = `SELECT r.id,r.status,r.created,r.contact,json_extract(r.detail,'$.category') category,
 json_extract(r.detail,'$.message') message,
 coalesce((SELECT created FROM support_messages WHERE ticket=r.id ORDER BY id DESC LIMIT 1),r.created) updated,
 (SELECT message FROM support_messages WHERE ticket=r.id ORDER BY id DESC LIMIT 1) latest
 FROM requests r WHERE kind='문의'`
function tickets(req: Request, admin: boolean) {
  if (admin) {
    desk(req)
    return rows(recent + " ORDER BY (r.status='접수') DESC,updated DESC,r.id DESC")
  }
  const { sql, value } = scope(req)
  return rows(recent + ' AND ' + sql + ' ORDER BY r.id DESC', value).map(({ contact, ...r }) => r)
}
function ticket(req: Request, admin: boolean) {
  const key = id.parse(req.params.id)
  const { sql, value } = scope(req)
  if (admin) desk(req)
  const row = one(
    "SELECT id,status,created,json_extract(detail,'$.message') message FROM requests WHERE kind='문의' AND id=? AND " +
      (admin ? '1' : sql),
    key,
    ...(admin ? [] : [value]),
  )
  check(row, '상담 내역을 찾을 수 없습니다.', 404)
  return row
}
const settings = () => one('SELECT hours FROM support_settings WHERE id=1')!
export function support(app: Express) {
  for (const admin of [false, true]) {
    const path = admin ? '/api/support/manage' : '/api/support'
    app.get(path, (req, res) => {
      const list = tickets(req, admin)
      res.json({
        ...settings(),
        tickets: list,
        faq: rows('SELECT * FROM support_faq ' + (admin ? '' : 'WHERE visible=1 ') + 'ORDER BY id'),
      })
    })
    app.get(path + '/thread/:id', (req, res) => {
      const row = ticket(req, admin)
      res.json({
        ...row,
        messages: rows(
          'SELECT id,staff,message,created FROM support_messages WHERE ticket=? ORDER BY id',
          row.id,
        ),
      })
    })
    app.post(path + '/thread/:id', (req, res) => {
      const row = ticket(req, admin)
      const message = bodyText.parse(req.body.message)
      transaction(() => {
        run(
          'INSERT INTO support_messages(ticket,staff,message) VALUES(?,?,?)',
          row.id,
          Number(admin),
          message,
        )
        run('UPDATE requests SET status=? WHERE id=?', admin ? '답변 완료' : '접수', row.id)
        if (admin) {
          run(
            "INSERT INTO audit(uid,action,target) VALUES(?,'상담 답변',?)",
            desk(req).id,
            String(row.id),
          )
          // 로그인해 문의한 회원에게는 알림함으로 답변 도착을 알립니다(비회원은 문의하기 화면에서 확인).
          const owner = one("SELECT uid,json_extract(detail,'$.category') category FROM requests WHERE id=?", row.id)
          if (owner?.uid) notify(owner.uid, 'support_reply', { 분류: owner.category || '1:1' })
        } else if (row.status !== '접수') todo('ask', '상담 추가 문의', `상담 #${row.id}에 새 메시지가 도착했습니다.`)
      })
      res.json({ ok: true })
    })
  }
  app.post('/api/support/manage/:action', (req, res) => {
    const u = desk(req),
      b = req.body
    transaction(() => {
      switch (req.params.action) {
        case 'hours':
          run('UPDATE support_settings SET hours=? WHERE id=1', bodyText.max(60).parse(b.hours))
          break
        case 'faq': {
          const q = bodyText.max(120).parse(b.question),
            a = bodyText.parse(b.answer),
            visible = Number(z.boolean().parse(b.visible))
          if (b.id)
            check(
              db
                .prepare('UPDATE support_faq SET question=?,answer=?,visible=? WHERE id=?')
                .run(q, a, visible, id.parse(b.id)).changes,
            )
          else run('INSERT INTO support_faq(question,answer,visible) VALUES(?,?,?)', q, a, visible)
          break
        }
        case 'remove':
          check(db.prepare('DELETE FROM support_faq WHERE id=?').run(id.parse(b.id)).changes)
          break
        default:
          check(false, '경로가 없습니다.', 404)
      }
      run(
        'INSERT INTO audit(uid,action,target) VALUES(?,?,?)',
        u.id,
        '문의 관리 ' + req.params.action,
        String(b.id || '').slice(0, 20),
      )
    })
    res.json({ ok: true })
  })
}
