import { z } from 'zod'
import type { Row } from '../web/src/catalog.ts'
import { check, change } from './commerce.ts'
import { db, one, rows, run } from './db.ts'
import { creatorFields, recommend } from './growth.ts'
import { notify, todo } from './notify.ts'
import { affiliateOk, campaignStatus } from './partner.ts'

// 제휴 요청은 관리자 검토와 셀러의 실제 제안 수락을 분리한다.
db.exec(`CREATE TABLE IF NOT EXISTS match_requests(
  id INTEGER PRIMARY KEY, owner INTEGER NOT NULL REFERENCES users,
  product INTEGER NOT NULL REFERENCES products ON DELETE CASCADE, creator INTEGER NOT NULL REFERENCES users,
  note TEXT NOT NULL, status TEXT NOT NULL DEFAULT '검토 대기', reply TEXT DEFAULT '',
  created TEXT DEFAULT CURRENT_TIMESTAMP, reviewed TEXT);
  CREATE UNIQUE INDEX IF NOT EXISTS match_pending ON match_requests(owner,product,creator) WHERE status='검토 대기';
  CREATE TRIGGER IF NOT EXISTS match_close AFTER INSERT ON campaigns BEGIN
    UPDATE match_requests SET status='검토 종료', reviewed=CURRENT_TIMESTAMP
    WHERE product=NEW.product AND creator=NEW.creator AND status='검토 대기';
  END;`)

const eligible = "p.status='승인' AND EXISTS(SELECT 1 FROM current_skus s WHERE s.product=p.id AND s.stock>0)"
const id = z.coerce.number().int().positive()
const note = z.string().trim().max(500).default('')

export function matchData(u: Row) {
  const admin = u.role === 'admin'
  const fields = u.role === 'creator' ? creatorFields(u.id) : []
  const matchProducts = admin
    ? []
    : rows(
        `SELECT p.id,p.name,p.category FROM products p WHERE ${eligible}
      AND ${u.role === 'brand' ? 'p.brand=?' : 'p.visible=1'}
      ${u.role === 'creator' ? 'AND NOT EXISTS(SELECT 1 FROM campaigns c WHERE c.creator=? AND c.product=p.id)' : ''}
      ORDER BY p.id DESC`,
        ...(['brand', 'creator'].includes(u.role) ? [u.id] : []),
      )
        .map((p) => ({ ...p, matched: fields.includes(p.category) }))
        .sort((a, b) => Number(b.matched) - Number(a.matched))
  const matches = rows(
    `SELECT r.*,p.name,p.brand,c.name person,a.name requester,a.role requesterRole
     FROM match_requests r JOIN products p ON p.id=r.product JOIN users c ON c.id=r.creator JOIN users a ON a.id=r.owner
     WHERE ${admin ? '1' : 'r.owner=?'} ORDER BY (r.status='검토 대기') DESC,r.id DESC`,
    ...(admin ? [] : [u.id]),
  )
  return { matchProducts, matches }
}

function pair(u: Row, product: number, creator?: number) {
  check(['brand', 'agency', 'creator'].includes(u.role))
  const p = one(`SELECT p.* FROM products p WHERE p.id=? AND ${eligible}`, product)
  check(p && (u.role === 'brand' ? p.brand === u.id : p.visible))
  if (creator != null) {
    const c = one("SELECT * FROM users WHERE id=? AND role='creator'", creator)
    check(c && (u.role === 'brand' ? c.visible : u.role === 'agency' ? c.agency === u.id : c.id === u.id))
    const linked = one('SELECT * FROM campaigns WHERE product=? AND creator=?', product, creator)
    check(
      !linked,
      linked && campaignStatus(linked) === '종료'
        ? '이 상품과 크리에이터의 끝난 제휴가 있습니다. 다시 시작하려면 문의하기로 관리자에게 제휴 재개를 요청해 주세요.'
        : '이미 연결된 제휴입니다.',
      400,
    )
    affiliateOk(creator)
  }
}

export function matchChange(u: Row, action: string, b: Row): Row | undefined {
  if (action === 'matchCandidates') {
    check(u.role === 'brand' || u.role === 'agency')
    const product = id.parse(b.product)
    pair(u, product)
    // 다른 브랜드의 판매 수치·위반 이력·연락처 등은 추천 응답에서 제외한다.
    const list = recommend(product, u).map((c) => ({ id: c.id, name: c.name, matched: c.matched }))
    return { ok: true, list }
  }
  if (action === 'matchRequest') {
    const product = id.parse(b.product),
      creator = id.parse(b.creator)
    pair(u, product, creator)
    check(
      !one(
        "SELECT 1 FROM match_requests WHERE owner=? AND product=? AND creator=? AND status='검토 대기'",
        u.id,
        product,
        creator,
      ),
      '검토 중인 요청이 있습니다.',
      400,
    )
    run(
      'INSERT INTO match_requests(owner,product,creator,note) VALUES(?,?,?,?)',
      u.id,
      product,
      creator,
      note.parse(b.note),
    )
    todo('matches', '제휴 요청 검토', `${u.name}님이 ${one('SELECT name FROM products WHERE id=?', product)?.name} · ${one('SELECT name FROM users WHERE id=?', creator)?.name} 제휴를 요청했습니다.`)
    return { ok: true }
  }
  if (action !== 'matchReview' && action !== 'matchCancel') return
  const r = one("SELECT * FROM match_requests WHERE id=? AND status='검토 대기'", id.parse(b.id))
  check(r && (action === 'matchCancel' ? r.owner === u.id : u.role === 'admin'))
  const status = action === 'matchCancel' ? '취소' : z.enum(['제안 완료', '반려']).parse(b.status)
  const reply = note.parse(b.reply)
  check(status !== '반려' || !!reply, '반려 사유를 입력해 주세요.', 400)
  if (status === '제안 완료') {
    const owner = one('SELECT id,role FROM users WHERE id=?', r.owner)
    // 요청 뒤 상품이 내려갔거나 품절·비공개가 되었거나, 셀러의 소속·공개 상태가 바뀌면 이유를 알려 줍니다.
    const c = one("SELECT * FROM users WHERE id=? AND role='creator'", r.creator)
    check(owner && c && (owner.role !== 'brand' || c.visible) && (owner.role !== 'agency' || c.agency === owner.id), '셀러가 비공개이거나 소속이 바뀌어 이 요청을 승인할 수 없습니다. 반려하거나 지정 제휴에서 직접 제안해 주세요.', 400)
    const p = one(`SELECT p.* FROM products p WHERE p.id=? AND ${eligible}`, r.product)
    check(p && (owner.role === 'brand' ? p.brand === owner.id : p.visible), '상품이 판매 승인·공개 상태가 아니거나 재고가 없어 승인할 수 없습니다. 상품을 확인하거나 반려해 주세요.', 400)
    pair(owner, r.product, r.creator)
    change(u, 'offer', { id: r.product, creator: r.creator, format: '영상+LIVE', sample_rule: '무료 샘플' })
  }
  run('UPDATE match_requests SET status=?,reply=?,reviewed=CURRENT_TIMESTAMP WHERE id=?', status, reply, r.id)
  if (action === 'matchReview')
    notify(r.owner, 'match_result', {
      상품: one('SELECT name FROM products WHERE id=?', r.product)?.name,
      셀러: one('SELECT name FROM users WHERE id=?', r.creator)?.name,
      결과: status === '제안 완료' ? '승인(크리에이터에게 제안 발송)' : '반려',
      메모: reply,
    })
  return { ok: true }
}
