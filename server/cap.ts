// CAP(Creator Agency Partner)·MCN 소속 계약 1단계: TikTok Shop API 키 없이 운영 자료를 관리합니다.
// TikTok Partner Center(미국 CAP 문서 기준)의 흐름을 따릅니다.
// - 소속사가 크리에이터 아이디·연결 기간·관리 수수료율(크리에이터 커미션의 %)로 연결을 요청하고, 크리에이터가 7일 안에 수락합니다.
// - 첫 연결은 최대 2개월, 재연결·연장은 최대 1년. 만료 30·15·1일 전 알림. 수수료 변경은 크리에이터 동의가 있어야 반영됩니다.
// - LIVE 매출에만 적용하는 별도 수수료율을 둘 수 있습니다.
// TikTok똑해 직속(계약 주체가 최고 관리자 계정)과 각 MCN·에이전시가 같은 구조를 씁니다.
// TikTok의 연결 요청은 API로 보낼 수 없어 Partner Center에서 직접 보내고, 여기에는 TikTok 쪽 상태만 기록합니다.
// 한국 조건이 발표되면 CAP 상수만 바꾸면 됩니다.
import { z } from 'zod'
import { column, db, one, rows, run, transaction } from './db.ts'
import { check } from './commerce.ts'
import { normalizeHandle } from './tiktok.ts'
import { fee as feeOf } from './fees.ts'
import { notify, notifyAdmins, notifyMany, todo } from './notify.ts'
import type { Row } from '../web/src/catalog.ts'

export const CAP = {
  requestDays: 7, // 연결·변경 요청 응답 기한
  firstMaxDays: 62, // 첫 연결 최대 기간(2개월)
  renewMaxDays: 366, // 재연결·연장 최대 기간(1년)
  alertDays: 30, // 만료 알림을 시작하는 날
  extendTries: 2, // 응답이 없을 때 연장 요청을 다시 보낼 수 있는 횟수 포함 최대 횟수
  dailyRequests: 100, // 하루 연결 요청 수(TikTok 기준)
}
export const linkStatuses = ['요청', '승인 대기', '연결', '거절', '만료', '해지', '취소'] as const
export const tiktokStates = ['미요청', '요청함', '연결됨', '해제'] as const
export const leadStages = ['후보', '연락', '제안', '연결', '보류'] as const
export const violationKinds = ['상품 정보', '지식재산권', '라이브 운영', '콘텐츠 정책', '배송·고객 응대', '기타'] as const
export const channels = ['영상', 'LIVE', '쇼케이스'] as const
const open = "('요청','승인 대기','연결')"

transaction(() => {
  db.exec(`CREATE TABLE IF NOT EXISTS agency_links(id INTEGER PRIMARY KEY,agency INTEGER REFERENCES users,creator INTEGER REFERENCES users,starts TEXT,expires TEXT,fee REAL,live_fee REAL,status TEXT DEFAULT '요청',tiktok TEXT DEFAULT '미요청',renewal INTEGER DEFAULT 0,by INTEGER REFERENCES users,memo TEXT DEFAULT '',requested TEXT,responded TEXT,ended TEXT,end_reason TEXT DEFAULT '',created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS agency_link_changes(id INTEGER PRIMARY KEY,link INTEGER REFERENCES agency_links,kind TEXT,fee REAL,live_fee REAL,expires TEXT,base TEXT,status TEXT DEFAULT '대기',by INTEGER REFERENCES users,requested TEXT,responded TEXT);
CREATE TABLE IF NOT EXISTS agency_payouts(id INTEGER PRIMARY KEY,agency INTEGER REFERENCES users,creator INTEGER REFERENCES users,month TEXT,amount INTEGER,method TEXT DEFAULT '',by INTEGER REFERENCES users,created TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(agency,creator,month));
CREATE TABLE IF NOT EXISTS cap_settlements(id INTEGER PRIMARY KEY,agency INTEGER REFERENCES users,creator INTEGER REFERENCES users,order_ext TEXT,month TEXT,base INTEGER,amount INTEGER,created TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(creator,order_ext));
CREATE TABLE IF NOT EXISTS creator_leads(id INTEGER PRIMARY KEY,owner INTEGER REFERENCES users,handle TEXT,name TEXT DEFAULT '',contact TEXT DEFAULT '',followers INTEGER,category TEXT DEFAULT '',stage TEXT DEFAULT '후보',memo TEXT DEFAULT '',created TEXT DEFAULT CURRENT_TIMESTAMP,updated TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(owner,handle));
CREATE TABLE IF NOT EXISTS violations(id INTEGER PRIMARY KEY,creator INTEGER REFERENCES users,agency INTEGER REFERENCES users,at TEXT,kind TEXT,detail TEXT,action TEXT DEFAULT '',retrain INTEGER DEFAULT 0,status TEXT DEFAULT '처리 중',by INTEGER REFERENCES users,created TEXT DEFAULT CURRENT_TIMESTAMP);`)
  // 소속 이력: 주문일 기준으로 그때 소속사의 관리 수수료를 붙이기 위해 users.agency 변경을 기록합니다(트리거).
  // 기록이 생기기 전부터 소속이던 셀러는 처음부터 그 소속이었던 것으로 봅니다.
  db.exec(`CREATE TABLE IF NOT EXISTS agency_members(id INTEGER PRIMARY KEY,creator INTEGER,agency INTEGER,joined TEXT,left_at TEXT);
CREATE INDEX IF NOT EXISTS agency_members_creator ON agency_members(creator,joined);
CREATE TRIGGER IF NOT EXISTS agency_members_change AFTER UPDATE OF agency ON users WHEN coalesce(old.agency,0)<>coalesce(new.agency,0) BEGIN
  UPDATE agency_members SET left_at=CURRENT_TIMESTAMP WHERE creator=new.id AND left_at IS NULL;
  INSERT INTO agency_members(creator,agency,joined) SELECT new.id,new.agency,CURRENT_TIMESTAMP WHERE new.agency IS NOT NULL;
END;`)
  run(`INSERT INTO agency_members(creator,agency,joined) SELECT id,agency,'0000-01-01 00:00:00' FROM users u WHERE agency IS NOT NULL
       AND NOT EXISTS(SELECT 1 FROM agency_members m WHERE m.creator=u.id AND m.left_at IS NULL)`)
  // 소속 해제: 크리에이터 신청 → 최고 관리자 승인. 최고 관리자는 바로 해제할 수도 있습니다.
  db.exec(`CREATE TABLE IF NOT EXISTS agency_leaves(id INTEGER PRIMARY KEY,creator INTEGER REFERENCES users,agency INTEGER REFERENCES users,reason TEXT DEFAULT '',status TEXT DEFAULT '해제 신청',reply TEXT DEFAULT '',created TEXT DEFAULT CURRENT_TIMESTAMP,decided TEXT,by INTEGER REFERENCES users)`)
  // 판매 항목마다 콘텐츠 유형과 그때의 소속 계약·관리 수수료율을 남깁니다. 나중에 수수료율을 바꿔도 지난 주문은 그대로입니다.
  column('items', 'channel', "TEXT DEFAULT ''")
  column('items', 'link', 'INTEGER')
  column('items', 'mgmt_rate', 'REAL')
  // 관리 수수료를 받는 소속사(소속 계약 또는 소속 등록 에이전시)와 TikTok똑해 커미션 중개 수수료율
  column('items', 'mgmt_agency', 'INTEGER')
  column('items', 'platform_rate', 'REAL')
  run('UPDATE items SET mgmt_agency=(SELECT agency FROM agency_links WHERE id=items.link) WHERE link IS NOT NULL AND mgmt_agency IS NULL')
  // 관리 수수료 정산: 에이전시 수령 확인과 이의 제기
  column('agency_payouts', 'received', 'TEXT')
  column('agency_payouts', 'dispute', "TEXT DEFAULT ''")
  // TikTok 연동 준비: Partner Center 연결(바인딩) ID와 마지막 동기화 시각
  column('agency_links', 'external', "TEXT DEFAULT ''")
  column('agency_links', 'synced', 'TEXT')
})

function valid(test: unknown, msg = '입력값을 확인해 주세요.'): asserts test {
  check(test, msg, 400)
}
const id = z.coerce.number().int().positive().max(1e9)
const maybe = z.string().trim().max(1000).default('')
const date = z.iso.date('날짜를 확인해 주세요.')
const fee = z.coerce.number().min(1, '관리 수수료율은 1~100%입니다.').max(100, '관리 수수료율은 1~100%입니다.')
const liveFee = z.any().transform((v, ctx) => {
  if (v === '' || v == null) return null
  const n = Number(v)
  if (!(n >= 0 && n <= 100)) {
    ctx.addIssue({ code: 'custom', message: 'LIVE 수수료율은 0~100%입니다.' })
    return z.NEVER
  }
  return n
}).optional()
export const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
export const addDays = (d: string, n: number) => new Date(new Date(d + 'T00:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10)
const days = (a: string, b: string) => Math.round((new Date(b + 'T00:00:00Z').getTime() - new Date(a + 'T00:00:00Z').getTime()) / 86400000)

/** 기한이 지난 요청과 계약을 정리합니다. 읽고 쓰기 전에 매번 부릅니다. */
export function sweepLinks() {
  const limit = addDays(today(), -CAP.requestDays)
  run("UPDATE agency_links SET status='만료',ended=?,end_reason='응답 없음' WHERE status='요청' AND requested<?", today(), limit)
  const expiring = rows("SELECT * FROM agency_links WHERE status='연결' AND expires<?", today())
  run("UPDATE agency_links SET status='만료',ended=expires,end_reason='기간 종료' WHERE status='연결' AND expires<?", today())
  for (const l of expiring) {
    linkClosed(l)
    // 기간이 끝나 소속이 자동으로 풀린 사실을 양쪽에 알립니다.
    const owner = name(l.agency)
    notifyMany([l.creator, l.agency], 'link_result', { 셀러: name(l.creator)?.name, 소속사: owner?.role === 'admin' ? 'TikTok똑해' : owner?.name, 결과: '계약 기간 만료', 메모: `${l.expires}에 끝났습니다. 계속하려면 새 소속 계약을 요청해 주세요.` })
  }
  run("UPDATE agency_link_changes SET status='만료',responded=? WHERE status='대기' AND requested<?", today(), limit)
  // 만료·해지된 계약에 남은 수수료 변경·연장 요청은 응답할 수 없으므로 함께 끝냅니다.
  run("UPDATE agency_link_changes SET status='취소',responded=? WHERE status='대기' AND link IN (SELECT id FROM agency_links WHERE status<>'연결')", today())
}
/** 주문 날짜에 유효한 소속 계약 */
export function linkFor(creator: number, day = today()) {
  return one(
    `SELECT * FROM agency_links WHERE creator=? AND responded IS NOT NULL AND starts<=?
      AND ((status='연결' AND ?<=expires) OR (status IN ('만료','해지') AND ?<=coalesce(ended,expires))) ORDER BY id DESC LIMIT 1`,
    creator,
    day,
    day,
    day,
  )
}
/** 판매 항목에 소속 계약과 관리 수수료율을 기록합니다(주문 등록·CSV 반영 시). */
/** 그 시각(UTC 저장 형식)에 셀러가 소속돼 있던 에이전시 */
export function memberAt(creator: number, at?: string | null) {
  if (!at) return one('SELECT agency FROM users WHERE id=?', creator)?.agency ?? null
  return (
    one('SELECT agency FROM agency_members WHERE creator=? AND joined<=? AND (left_at IS NULL OR left_at>?) ORDER BY joined DESC,id DESC LIMIT 1', creator, at, at)?.agency ?? null
  )
}
export function stampItem(item: number, channel = '') {
  // 계약 시작·종료일은 한국 날짜이고 주문 등록 시각은 UTC로 저장된다.
  const i = one("SELECT i.id,c.creator,p.brand,date(o.created,'+9 hours') orderDay,o.created orderAt FROM items i JOIN campaigns c ON c.id=i.campaign JOIN products p ON p.id=c.product JOIN orders o ON o.id=i.oid WHERE i.id=?", item)
  if (!i) return
  const ch = (channels as readonly string[]).includes(channel) ? channel : ''
  const l = linkFor(i.creator, i.orderDay || today())
  // 소속 계약이 있으면 계약 비율, 없으면 주문 당시 소속 에이전시(소속 이력)의 관리 수수료를 씁니다.
  const member = l ? null : memberAt(i.creator, i.orderAt)
  const rate = l
    ? ch === 'LIVE' && l.live_fee != null ? l.live_fee : l.fee
    : member ? feeOf(ch === 'LIVE' ? 'mgmt_live_fee' : 'mgmt_fee', { creator: i.creator, agency: member }) : null
  run(
    'UPDATE items SET channel=?,link=?,mgmt_rate=?,mgmt_agency=?,platform_rate=? WHERE id=?',
    ch,
    l?.id ?? null,
    rate,
    l?.agency ?? member,
    feeOf('commission_platform', { brand: i.brand, creator: i.creator }),
    item,
  )
  // 고정비형 제휴는 판매 커미션이 없습니다.
  run("UPDATE items SET rate=0 WHERE id=? AND campaign IN (SELECT id FROM campaigns WHERE pricing='고정비형')", item)
}
export const channelOf = (raw: string) => {
  const s = raw.trim().toLowerCase()
  if (!s) return ''
  if (/live|라이브/.test(s)) return 'LIVE'
  if (/showcase|쇼케이스|product card|상품/.test(s)) return '쇼케이스'
  if (/video|영상|숏폼/.test(s)) return '영상'
  return ''
}

const name = (uid: number) => one('SELECT name,role FROM users WHERE id=?', uid)

export function capData(u: Row) {
  sweepLinks()
  const admin = u.role === 'admin',
    agency = u.role === 'agency',
    creator = u.role === 'creator'
  if (!admin && !agency && !creator) return { links: [], linkChanges: [], leads: [], violations: [], fees: [], capSettlements: [], linkCandidates: [], capAlerts: [], leaves: [], membership: null }
  const scope = admin ? '1' : agency ? 'l.agency=?' : 'l.creator=?'
  const args = admin ? [] : [u.id]
  const links = rows(
    `SELECT l.*,a.name agencyName,a.role agencyRole,c.name creatorName,t.handle,
      (SELECT count(*) FROM agency_links p WHERE p.agency=l.agency AND p.creator=l.creator AND p.id<l.id AND p.responded IS NOT NULL AND p.status IN ('연결','만료','해지')) previous
     FROM agency_links l JOIN users a ON a.id=l.agency JOIN users c ON c.id=l.creator LEFT JOIN tiktok_accounts t ON t.uid=l.creator
     WHERE ${scope} ORDER BY CASE l.status WHEN '요청' THEN 0 WHEN '승인 대기' THEN 1 WHEN '연결' THEN 2 ELSE 3 END,l.id DESC`,
    ...args,
  ).map((l): Row => ({ ...l, party: l.agencyRole === 'admin' ? 'TikTok똑해 직속' : l.agencyName, left: l.status === '연결' ? days(today(), l.expires) : null }))
  const linkChanges = rows(
    `SELECT g.*,l.creator,l.agency FROM agency_link_changes g JOIN agency_links l ON l.id=g.link WHERE ${scope} ORDER BY g.id DESC`,
    ...args,
  )
  // 연결을 요청할 수 있는 크리에이터: 관리자는 소속이 없거나 해당 MCN 소속인 크리에이터, MCN은 자기 소속과 소속 없는 공개 크리에이터
  const linkCandidates = creator
    ? []
    : rows(
        `SELECT u.id,u.name,u.agency,t.handle FROM users u LEFT JOIN tiktok_accounts t ON t.uid=u.id WHERE u.role='creator' AND u.id NOT IN (SELECT creator FROM agency_links WHERE status IN ${open})
         ${admin ? '' : 'AND (u.agency=? OR (u.agency IS NULL AND u.visible=1))'} ORDER BY u.name`,
        ...args,
      )
  const leads = creator
    ? []
    : rows(
        `SELECT d.*,o.name ownerName,o.role ownerRole,t.uid joined FROM creator_leads d JOIN users o ON o.id=d.owner LEFT JOIN tiktok_accounts t ON t.handle=d.handle
         WHERE ${admin ? '1' : 'd.owner=?'} ORDER BY d.updated DESC,d.id DESC`,
        ...args,
      )
  const violations = rows(
    `SELECT v.*,c.name creatorName,a.name agencyName FROM violations v JOIN users c ON c.id=v.creator LEFT JOIN users a ON a.id=v.agency
     WHERE ${admin ? '1' : agency ? 'v.agency=? OR v.creator IN (SELECT id FROM users WHERE agency=?)' : 'v.creator=?'} ORDER BY v.at DESC,v.id DESC`,
    ...(admin ? [] : agency ? [u.id, u.id] : [u.id]),
  )
  const leaves = rows(
    `SELECT r.*,c.name creatorName,a.name agencyName FROM agency_leaves r JOIN users c ON c.id=r.creator JOIN users a ON a.id=r.agency
     WHERE ${admin ? '1' : agency ? 'r.agency=?' : 'r.creator=?'} ORDER BY r.status='해제 신청' DESC,r.id DESC LIMIT 200`,
    ...args,
  )
  const membership = creator && u.agency ? one('SELECT id,name FROM users WHERE id=?', u.agency) ?? null : null
  const capAlerts = alerts(u, links, linkChanges)
  // 사이트에서 계약이 끝났는데 TikTok Partner Center 쪽은 아직 연결된 경우, 계약 당사자에게 해제할 일을 띄웁니다.
  if (admin || agency)
    for (const l of links.filter((l) => ['만료', '해지'].includes(l.status) && l.tiktok === '연결됨'))
      capAlerts.push({ key: 't' + l.id, text: `Partner Center 연결 해제 필요 · ${l.party} · ${l.creatorName} (사이트 계약 ${l.status}) · 해제 후 TikTok 상태를 '해제'로 바꿔 주세요` })
  if (admin) for (const r of leaves.filter((r) => r.status === '해제 신청')) capAlerts.push({ key: 'l' + r.id, text: `소속 해제 신청 · ${r.agencyName} · ${r.creatorName}` })
  return { links, linkChanges, linkCandidates, leads, violations, leaves, membership, ...feeData(u), capAlerts }
}

function alerts(u: Row, links: Row[], changes: Row[]) {
  const out: Row[] = []
  for (const l of links) {
    if (l.status === '연결' && l.left <= CAP.alertDays)
      out.push({ key: 'e' + l.id, text: `소속 계약 만료 D-${l.left} · ${l.party} · ${l.creatorName} (${l.expires})` })
    if (l.status === '요청' && u.role === 'creator') out.push({ key: 'r' + l.id, text: `소속 계약 요청 · ${l.party} · 관리 수수료 ${l.fee}% · 수락 기한 ${addDays(l.requested, CAP.requestDays)}` })
    if (l.status === '승인 대기' && u.role === 'admin') out.push({ key: 'a' + l.id, text: `소속 계약 승인 대기 · ${l.party} · ${l.creatorName}` })
  }
  if (u.role === 'creator')
    for (const g of changes.filter((g) => g.status === '대기'))
      out.push({ key: 'c' + g.id, text: g.kind === '연장' ? `소속 계약 연장 요청 · ${g.expires}까지` : `관리 수수료 변경 요청 · ${g.fee}%` })
  return out
}

/** 관리 수수료 정산: 월·소속사·크리에이터별로 크리에이터 커미션 × 관리 수수료율을 계산합니다. */
function feeData(u: Row) {
  const admin = u.role === 'admin',
    agency = u.role === 'agency'
  const args = admin ? [] : [u.id]
  // 소속 계약 건과 소속 등록(계약 없음) 건을 함께 계산합니다. 받는 곳은 items.mgmt_agency입니다.
  const lineScope = admin ? '1' : agency ? 'i.mgmt_agency=?' : 'cp.creator=?'
  const lines = rows(
    `SELECT substr(datetime(o.created,'+9 hours'),1,7) month,i.mgmt_agency agency,cp.creator,a.name agencyName,a.role agencyRole,c.name creatorName,i.channel,i.mgmt_rate,i.actual,i.payment,
       round(t.price*coalesce(i.rate,t.rate)*i.qty/100) estimate
     FROM items i JOIN orders o ON o.id=i.oid JOIN terms t ON t.id=i.terms JOIN campaigns cp ON cp.id=i.campaign JOIN users a ON a.id=i.mgmt_agency JOIN users c ON c.id=cp.creator
     WHERE i.status NOT IN ('취소','반품') AND i.mgmt_rate IS NOT NULL AND ${lineScope}`,
    ...args,
  )
  const groups: Record<string, Row> = {}
  for (const x of lines) {
    const key = [x.month, x.agency, x.creator].join(':')
    const g = (groups[key] ||= {
      id: key,
      month: x.month,
      agency: x.agency,
      creator: x.creator,
      party: x.agencyRole === 'admin' ? 'TikTok똑해 직속' : x.agencyName,
      creatorName: x.creatorName,
      count: 0,
      base: 0,
      fee: 0,
      live: 0,
      statement: 0,
      confirmed: true,
    })
    const base = x.actual ?? x.estimate ?? 0
    const amount = Math.round((base * x.mgmt_rate) / 100)
    g.count++
    g.base += base
    g.fee += amount
    if (x.channel === 'LIVE') g.live += amount
    // 별도 계약 커미션의 관리 수수료는 월별 정산 명세서로 지급하므로 여기서 다시 지급하지 않게 따로 셉니다.
    if (x.actual != null && x.payment === '별도 계약') g.statement += amount
    if (x.actual == null) g.confirmed = false
  }
  const capSettlements = rows(
    // 같은 소속사·크리에이터의 계약이 여러 건(재계약)이어도 정산 금액은 한 번만 더합니다.
    `SELECT s.month,s.agency,s.creator,sum(s.amount) amount,count(*) count FROM cap_settlements s WHERE ${admin ? '1' : agency ? 's.agency=?' : 's.creator=?'} GROUP BY s.month,s.agency,s.creator`,
    ...args,
  )
  const paid = rows(`SELECT p.* FROM agency_payouts p JOIN users c ON c.id=p.creator WHERE ${admin ? '1' : agency ? 'p.agency=?' : 'p.creator=?'}`, ...args)
  const fees = Object.values(groups)
    .map((g): Row => {
      const due = g.fee - g.statement
      const tiktok = capSettlements.find((s) => s.month === g.month && s.agency === g.agency && s.creator === g.creator)
      const p = paid.find((s) => s.month === g.month && s.agency === g.agency && s.creator === g.creator)
      return {
        ...g,
        due,
        tiktok: tiktok?.amount ?? null,
        paid: p?.amount ?? null,
        paidAt: p?.created ?? null,
        method: p?.method ?? '',
        received: p?.received ?? null,
        dispute: p?.dispute ?? '',
        // 지급 기록 뒤에 주문·반품이 생겨 금액이 달라지면 수령 확인 여부와 관계없이 차액을 표시합니다.
        extra: p ? due - p.amount : 0,
        status: p
          ? p.dispute
            ? '이의 제기'
            : due > p.amount
              ? '추가 정산 필요'
              : due < p.amount
                ? '과지급 확인'
                : p.received
                  ? '수령 확인'
                  : '정산 완료'
          : g.confirmed
            ? due || !g.statement ? '정산 대기' : '명세서 지급'
            : '확정 전',
      }
    })
    .sort((a, b) => (a.month < b.month ? 1 : a.month > b.month ? -1 : String(a.creatorName).localeCompare(String(b.creatorName))))
  return { fees, capSettlements }
}

/** 대시보드 POST /api/action/:action 중 소속 계약 작업. 처리하지 않으면 undefined. */
export function capChange(u: Row, action: string, b: Row): Row | undefined {
  const admin = u.role === 'admin',
    agency = u.role === 'agency',
    creator = u.role === 'creator'
  const actions = [
    'linkRequest', 'linkRespond', 'linkApprove', 'linkCancel', 'linkEnd', 'linkTiktok', 'linkChange', 'changeRespond', 'changeCancel', 'linkEdit',
    'lead', 'removeLead', 'violation', 'removeViolation', 'feePaid', 'feeUnpaid', 'feeReceived', 'feeDispute', 'feeResolve',
    'leaveRequest', 'leaveCancel', 'leaveDecide', 'agencyRelease',
  ]
  if (!actions.includes(action)) return undefined
  sweepLinks()
  const link = () => {
    const l = one('SELECT * FROM agency_links WHERE id=?', id.parse(b.id))
    check(l)
    return l
  }
  // 계약 당사자(소속사 쪽): 최고 관리자 또는 계약 주체 MCN
  const party = (l: Row) => admin || (agency && l.agency === u.id)
  // 알림에 쓰는 이름: 직속 계약은 TikTok똑해로 표시합니다.
  const partyName = (owner: number) => {
    const o = name(owner)
    return o?.role === 'admin' ? 'TikTok똑해' : o?.name
  }
  const linkVars = (l: Row, 결과: string, 메모 = '') => ({ 셀러: name(l.creator)?.name, 소속사: partyName(l.agency), 결과, 메모 })
  // 상대편에게만 알립니다(본인이 한 처리는 알리지 않음).
  const tell = (uids: (number | null | undefined)[], kind: 'link_result' | 'leave_result', vars: Row) => notifyMany(uids.filter((x) => x !== u.id), kind, vars)
  const log = (what: string, target: unknown) => run('INSERT INTO audit(uid,action,target) VALUES(?,?,?)', u.id, what, String(target))
  switch (action) {
    case 'linkRequest': {
      check(admin || agency)
      const owner = admin ? (b.agency ? id.parse(b.agency) : u.id) : u.id
      const ownerRow = name(owner)
      valid(ownerRow && (ownerRow.role === 'agency' || (admin && owner === u.id) || ownerRow.role === 'admin'), '계약 주체를 선택해 주세요.')
      const target = one("SELECT * FROM users WHERE id=? AND role='creator'", id.parse(b.creator))
      valid(target, '크리에이터를 선택해 주세요.')
      if (ownerRow.role === 'agency') valid(!target.agency || target.agency === owner, '다른 MCN 소속 크리에이터입니다.')
      else valid(!target.agency, 'MCN 소속 크리에이터는 해당 MCN을 계약 주체로 선택해 주세요.')
      if (agency)
        valid(
          target.agency === u.id || target.visible || one("SELECT 1 FROM agency_links WHERE agency=? AND creator=? AND status IN ('연결','만료','해지') AND responded IS NOT NULL", u.id, target.id),
          '소속 크리에이터, 공개된 크리에이터 또는 이전에 계약한 크리에이터만 요청할 수 있습니다.',
        )
      valid(!one(`SELECT 1 FROM agency_links WHERE creator=? AND status IN ${open}`, target.id), '이미 진행 중인 소속 계약이 있습니다.')
      valid(
        one('SELECT count(*) n FROM agency_links WHERE by=? AND requested=?', u.id, today())!.n < CAP.dailyRequests,
        `연결 요청은 하루 ${CAP.dailyRequests}건까지 보낼 수 있습니다.`,
      )
      const f = z.object({ starts: date.default(today()), expires: date, fee, live_fee: liveFee, memo: maybe }).parse({
        ...b,
        starts: b.starts || today(),
        // 비워 두면 수수료 관리의 관리 수수료(개별 지정 우선)를 씁니다.
        fee: b.fee === '' || b.fee == null ? feeOf('mgmt_fee', { creator: target.id, agency: owner }) || 1 : b.fee,
        live_fee: b.live_fee === '' || b.live_fee == null ? (ownerRow.role === 'agency' || ownerRow.role === 'admin' ? feeOf('mgmt_live_fee', { creator: target.id, agency: owner }) : null) : b.live_fee,
      })
      valid(f.starts >= today() || admin, '시작일은 오늘 이후로 정해 주세요.')
      valid(f.expires > f.starts, '만료일은 시작일보다 늦어야 합니다.')
      valid(f.expires >= today(), '만료일이 이미 지났습니다. 오늘 이후로 정해 주세요.')
      const renewal = !!one(
        "SELECT 1 FROM agency_links WHERE agency=? AND creator=? AND responded IS NOT NULL AND status IN ('연결','만료','해지')",
        owner,
        target.id,
      )
      const max = renewal ? CAP.renewMaxDays : CAP.firstMaxDays
      valid(days(f.starts, f.expires) <= max, renewal ? '재연결 기간은 최대 1년입니다.' : '첫 연결 기간은 최대 2개월입니다. 다음 계약부터 1년까지 정할 수 있어요.')
      const lid = run(
        'INSERT INTO agency_links(agency,creator,starts,expires,fee,live_fee,renewal,by,memo,requested) VALUES(?,?,?,?,?,?,?,?,?,?)',
        owner,
        target.id,
        f.starts,
        f.expires,
        f.fee,
        (f.live_fee ?? null),
        renewal ? 1 : 0,
        u.id,
        f.memo,
        today(),
      )
      log('linkRequest', lid)
      notify(target.id, 'link_request', { 소속사: one('SELECT role,name FROM users WHERE id=?', owner)?.role === 'admin' ? 'TikTok똑해' : one('SELECT name FROM users WHERE id=?', owner)?.name })
      return { ok: true, id: lid }
    }
    case 'linkRespond': {
      // 크리에이터가 데이터 공유·관리 수수료에 동의하고 수락합니다. MCN 계약은 최고 관리자 승인 후 연결됩니다.
      const l = link()
      check(creator && l.creator === u.id)
      valid(l.status === '요청', '응답할 수 있는 요청이 아닙니다.')
      if (b.accept) {
        valid(b.agree === true, '성과 데이터 공유와 관리 수수료에 동의해 주세요.')
        fits(l)
        const direct = name(l.agency)?.role === 'admin' || name(l.by)?.role === 'admin'
        run('UPDATE agency_links SET status=?,responded=? WHERE id=?', direct ? '연결' : '승인 대기', today(), l.id)
        if (direct) connected(l)
        tell([l.agency, l.by], 'link_result', linkVars(l, direct ? '수락 · 연결 완료' : '수락 · 최고 관리자 승인 대기'))
        if (!direct) notifyAdmins('link_result', linkVars(l, '크리에이터 수락 · 승인 대기', '소속 계약 메뉴에서 승인해 주세요.'))
      } else {
        run("UPDATE agency_links SET status='거절',responded=?,ended=?,end_reason='크리에이터 거절' WHERE id=?", today(), today(), l.id)
        tell([l.agency, l.by], 'link_result', linkVars(l, '크리에이터 거절'))
      }
      return { ok: true }
    }
    case 'linkApprove': {
      check(admin)
      const l = link()
      valid(l.status === '승인 대기', '승인 대기 중인 계약이 아닙니다.')
      if (b.approve === false) run("UPDATE agency_links SET status='거절',ended=?,end_reason='관리자 반려' WHERE id=?", today(), l.id)
      else {
        fits(l)
        run("UPDATE agency_links SET status='연결' WHERE id=?", l.id)
        connected(l)
      }
      tell([l.creator, l.agency, l.by], 'link_result', linkVars(l, b.approve === false ? '최고 관리자 반려' : '최고 관리자 승인 · 연결 완료'))
      log('linkApprove', l.id)
      return { ok: true }
    }
    case 'linkCancel': {
      const l = link()
      check(party(l))
      valid(['요청', '승인 대기'].includes(l.status), '연결 전 요청만 취소할 수 있습니다.')
      run("UPDATE agency_links SET status='취소',ended=?,end_reason='요청 취소' WHERE id=?", today(), l.id)
      // 요청 알림을 받은 크리에이터에게(관리자가 대신 취소하면 소속사에도) 더 답할 필요가 없음을 알립니다.
      tell([l.creator, l.agency], 'link_result', linkVars(l, '연결 전 요청 취소'))
      return { ok: true }
    }
    case 'linkEnd': {
      const l = link()
      check(party(l) || (creator && l.creator === u.id))
      valid(l.status === '연결', '연결된 계약만 해지할 수 있습니다.')
      const reason = maybe.parse(b.reason) || (creator ? '크리에이터 해지' : '소속사 해지')
      run("UPDATE agency_links SET status='해지',ended=?,end_reason=? WHERE id=?", today(), reason.slice(0, 200), l.id)
      run("UPDATE agency_link_changes SET status='취소',responded=? WHERE link=? AND status='대기'", today(), l.id)
      linkClosed(l)
      tell([l.creator, l.agency, l.by], 'link_result', linkVars(l, '계약 해지', reason.slice(0, 200)))
      log('linkEnd', l.id)
      return { ok: true }
    }
    case 'linkTiktok': {
      // Partner Center에서 보낸 연결 요청의 TikTok 쪽 상태
      const l = link()
      check(party(l))
      const external = b.external === undefined ? l.external : z.string().trim().max(64).regex(/^[\w-]*$/, 'TikTok 연결 ID는 영문·숫자만 입력해 주세요.').parse(b.external)
      run('UPDATE agency_links SET tiktok=?,external=? WHERE id=?', z.enum(tiktokStates).parse(b.tiktok), external, l.id)
      return { ok: true }
    }
    case 'linkChange': {
      const l = link()
      check(party(l))
      valid(l.status === '연결', '연결된 계약에서만 변경을 요청할 수 있습니다.')
      const kind = z.enum(['수수료', '연장']).parse(b.kind)
      valid(!one("SELECT 1 FROM agency_link_changes WHERE link=? AND kind=? AND status='대기'", l.id, kind), '응답을 기다리는 같은 요청이 있습니다.')
      if (kind === '수수료') {
        const f = z.object({ fee, live_fee: liveFee }).parse(b)
        valid(f.fee !== l.fee || (f.live_fee ?? null) !== l.live_fee, '지금과 같은 수수료율입니다.')
        run("INSERT INTO agency_link_changes(link,kind,fee,live_fee,by,requested) VALUES(?,'수수료',?,?,?,?)", l.id, f.fee, (f.live_fee ?? null), u.id, today())
        notify(l.creator, 'link_change', { 소속사: partyName(l.agency), 내용: `관리 수수료 ${f.fee}% 변경` })
      } else {
        const expires = date.parse(b.expires)
        valid(admin || days(today(), l.expires) <= CAP.alertDays, `만료 ${CAP.alertDays}일 전부터 연장을 요청할 수 있습니다.`)
        valid(expires > l.expires, '지금 만료일보다 늦은 날짜를 정해 주세요.')
        valid(days(today(), expires) <= CAP.renewMaxDays, '연장 기간은 오늘부터 최대 1년입니다.')
        const tries = rows("SELECT status FROM agency_link_changes WHERE link=? AND kind='연장' AND base=?", l.id, l.expires)
        valid(!tries.some((t) => t.status === '거절'), '크리에이터가 연장을 거절해 다시 요청할 수 없습니다.')
        valid(tries.length < CAP.extendTries, '연장 요청은 응답이 없을 때 한 번만 다시 보낼 수 있습니다.')
        run("INSERT INTO agency_link_changes(link,kind,expires,base,by,requested) VALUES(?,'연장',?,?,?,?)", l.id, expires, l.expires, u.id, today())
        notify(l.creator, 'link_change', { 소속사: partyName(l.agency), 내용: `기간 연장(${expires}까지)` })
      }
      return { ok: true }
    }
    case 'changeRespond': {
      const g = one('SELECT g.*,l.creator,l.agency,l.status linkStatus FROM agency_link_changes g JOIN agency_links l ON l.id=g.link WHERE g.id=?', id.parse(b.id))
      check(g && creator && g.creator === u.id)
      valid(g.status === '대기' && g.linkStatus === '연결', '응답할 수 있는 요청이 아닙니다.')
      if (b.accept) {
        valid(b.agree === true, '변경 내용에 동의해 주세요.')
        if (g.kind === '수수료') run('UPDATE agency_links SET fee=?,live_fee=? WHERE id=?', g.fee, g.live_fee, g.link)
        else run('UPDATE agency_links SET expires=? WHERE id=?', g.expires, g.link)
      }
      run('UPDATE agency_link_changes SET status=?,responded=? WHERE id=?', b.accept ? '수락' : '거절', today(), g.id)
      tell([g.agency, g.by], 'link_result', linkVars(g, `${g.kind === '수수료' ? '수수료 변경' : '기간 연장'} ${b.accept ? '수락' : '거절'}`))
      return { ok: true }
    }
    case 'changeCancel': {
      const g = one('SELECT g.*,l.agency FROM agency_link_changes g JOIN agency_links l ON l.id=g.link WHERE g.id=?', id.parse(b.id))
      check(g && (admin || (agency && g.agency === u.id)))
      valid(g.status === '대기', '응답 전 요청만 취소할 수 있습니다.')
      run("UPDATE agency_link_changes SET status='취소',responded=? WHERE id=?", today(), g.id)
      return { ok: true }
    }
    case 'linkEdit': {
      // 최고 관리자 직접 수정(오입력 정정·오프라인 계약 반영). 이력에 남깁니다.
      check(admin)
      const l = link()
      const f = z
        .object({ starts: date, expires: date, fee, live_fee: liveFee, status: z.enum(linkStatuses), tiktok: z.enum(tiktokStates), memo: maybe })
        .parse(b)
      valid(f.expires > f.starts, '만료일은 시작일보다 늦어야 합니다.')
      if (f.status !== l.status && ['요청', '승인 대기', '연결'].includes(f.status))
        valid(!one(`SELECT 1 FROM agency_links WHERE creator=? AND id<>? AND status IN ${open}`, l.creator, l.id), '이 크리에이터에게 진행 중인 다른 계약이 있습니다.')
      if (f.status === '연결' && l.status !== '연결') fits({ ...l, expires: f.expires })
      const ending = !['요청', '승인 대기', '연결'].includes(f.status)
      run(
        `UPDATE agency_links SET starts=?,expires=?,fee=?,live_fee=?,status=?,tiktok=?,memo=?,responded=coalesce(responded,CASE WHEN ?='연결' THEN ? END),
         ended=CASE WHEN ? THEN coalesce(ended,?) ELSE NULL END,end_reason=CASE WHEN ? AND end_reason='' THEN '관리자 처리' WHEN ? THEN end_reason ELSE '' END WHERE id=?`,
        f.starts, f.expires, f.fee, (f.live_fee ?? null), f.status, f.tiktok, f.memo, f.status, today(), ending ? 1 : 0, today(), ending ? 1 : 0, ending ? 1 : 0, l.id,
      )
      if (f.status === '연결' && l.status !== '연결') connected(l)
      if (l.status === '연결' && ending) linkClosed(l)
      // 수수료·기간·상태는 두 당사자의 정산에 바로 영향을 주므로 바뀐 내용을 알립니다(메모·TikTok 상태만 바꾸면 알리지 않음).
      const live = f.live_fee ?? null
      const changed = [
        f.status !== l.status && `상태 ${l.status} → ${f.status}`,
        f.fee !== l.fee && `관리 수수료 ${l.fee}% → ${f.fee}%`,
        live !== l.live_fee && `LIVE 수수료 ${l.live_fee == null ? '없음' : l.live_fee + '%'} → ${live == null ? '없음' : live + '%'}`,
        (f.starts !== l.starts || f.expires !== l.expires) && `기간 ${f.starts} ~ ${f.expires}`,
      ].filter(Boolean)
      if (changed.length) tell([l.creator, l.agency], 'link_result', linkVars(l, '최고 관리자 수정', changed.join(', ')))
      log('linkEdit', l.id)
      return { ok: true }
    }
    case 'lead': {
      check(admin || agency)
      const f = z
        .object({
          handle: z.string().trim().min(1, '틱톡 아이디를 입력해 주세요.').max(60),
          name: maybe,
          contact: maybe,
          followers: z.union([z.literal(''), z.coerce.number().int().min(0).max(1e9)]).default(''),
          category: maybe,
          stage: z.enum(leadStages).default('후보'),
          memo: maybe,
        })
        .parse(b)
      const handle = normalizeHandle(f.handle)
      valid(handle, '틱톡 아이디를 확인해 주세요.')
      const values = [handle, f.name, f.contact, f.followers === '' ? null : f.followers, f.category, f.stage, f.memo]
      if (b.id) {
        const d = one('SELECT * FROM creator_leads WHERE id=?', id.parse(b.id))
        check(d && (admin || d.owner === u.id))
        valid(!one('SELECT 1 FROM creator_leads WHERE owner=? AND handle=? AND id<>?', d.owner, handle, d.id), '이미 등록된 아이디입니다.')
        run('UPDATE creator_leads SET handle=?,name=?,contact=?,followers=?,category=?,stage=?,memo=?,updated=CURRENT_TIMESTAMP WHERE id=?', ...values, d.id)
      } else {
        valid(!one('SELECT 1 FROM creator_leads WHERE owner=? AND handle=?', u.id, handle), '이미 등록된 아이디입니다.')
        run('INSERT INTO creator_leads(handle,name,contact,followers,category,stage,memo,owner) VALUES(?,?,?,?,?,?,?,?)', ...values, u.id)
      }
      return { ok: true }
    }
    case 'removeLead': {
      const d = one('SELECT * FROM creator_leads WHERE id=?', id.parse(b.id))
      check(d && (admin || d.owner === u.id))
      run('DELETE FROM creator_leads WHERE id=?', d.id)
      return { ok: true }
    }
    case 'violation': {
      check(admin || agency)
      const f = z
        .object({
          creator: id,
          at: date,
          kind: z.enum(violationKinds),
          detail: z.string().trim().min(1, '위반 내용을 입력해 주세요.').max(1000),
          action: maybe,
          retrain: z.boolean().default(false),
          status: z.enum(['처리 중', '완료']).default('처리 중'),
        })
        .parse({ ...b, retrain: !!b.retrain })
      const target = one("SELECT * FROM users WHERE id=? AND role='creator'", f.creator)
      valid(target, '크리에이터를 선택해 주세요.')
      check(admin || target.agency === u.id || one("SELECT 1 FROM agency_links WHERE agency=? AND creator=? AND status='연결'", u.id, target.id))
      const owner = linkFor(target.id)?.agency ?? target.agency ?? null
      const old = b.id ? one('SELECT * FROM violations WHERE id=?', id.parse(b.id)) : undefined
      const tellViolation = (결과: string) =>
        notifyMany([target.id, owner].filter((x) => x !== u.id), 'violation', { 셀러: target.name, 종류: f.kind, 결과, 메모: f.retrain && 결과 === '등록' ? '재교육이 필요합니다. 샘플·교육·리허설 메뉴를 확인해 주세요.' : '' })
      const values = [f.creator, old && old.creator === target.id ? old.agency : owner, f.at, f.kind, f.detail, f.action, f.retrain ? 1 : 0, f.status]
      if (b.id) {
        const v = old
        check(v && (admin || v.by === u.id))
        // 크리에이터가 그대로면 발생 당시 소속사를 유지합니다(나중에 소속이 바뀐 뒤 고쳐도 기록이 옮겨 가지 않음).
        run('UPDATE violations SET creator=?,agency=?,at=?,kind=?,detail=?,action=?,retrain=?,status=? WHERE id=?', ...values, v.id)
        if (v.status !== '완료' && f.status === '완료') tellViolation('처리 완료')
      } else {
        tellViolation('등록')
        run('INSERT INTO violations(creator,agency,at,kind,detail,action,retrain,status,by) VALUES(?,?,?,?,?,?,?,?,?)', ...values, u.id)
      }
      // 재교육이 필요하면 진행 중인 제휴의 교육 상태를 '교육 전'으로 되돌려 샘플·교육 메뉴에서 다시 진행합니다.
      // 기록을 고치거나 완료로 바꿀 때마다 다시 되돌리지 않도록, 새로 체크했을 때만 적용합니다.
      if (f.retrain && (!old?.retrain || old.creator !== target.id)) run("UPDATE campaigns SET lesson='교육 전' WHERE creator=? AND accepted=1 AND lesson<>'교육 전'", target.id)
      return { ok: true }
    }
    case 'removeViolation': {
      check(admin)
      run('DELETE FROM violations WHERE id=?', id.parse(b.id))
      return { ok: true }
    }
    case 'feePaid': {
      // 관리 수수료 정산 완료 기록(최고 관리자). TikTok이 직접 지급한 경우에도 대사 결과를 남깁니다.
      check(admin)
      const f = z
        .object({ agency: id, creator: id, month: z.string().regex(/^\d{4}-\d\d$/), amount: z.coerce.number().int().min(0).max(1e10), method: maybe })
        .parse(b)
      run(
        'INSERT INTO agency_payouts(agency,creator,month,amount,method,by) VALUES(?,?,?,?,?,?) ON CONFLICT(agency,creator,month) DO UPDATE SET received=CASE WHEN agency_payouts.amount=excluded.amount THEN agency_payouts.received END,amount=excluded.amount,method=excluded.method,by=excluded.by,created=CURRENT_TIMESTAMP',
        f.agency, f.creator, f.month, f.amount, f.method, u.id,
      )
      notify(f.agency, 'fee_paid', { 월: f.month, 셀러: name(f.creator)?.name, 금액: f.amount.toLocaleString('ko-KR') + '원' })
      log('feePaid', `${f.agency}:${f.creator}:${f.month}`)
      return { ok: true }
    }
    case 'feeReceived':
    case 'feeDispute':
    case 'feeResolve': {
      // 에이전시: 정산 수령 확인 또는 이의 제기(메모). 최고 관리자: 이의 처리 완료.
      const p = one('SELECT * FROM agency_payouts WHERE agency=? AND creator=? AND month=?', id.parse(b.agency), id.parse(b.creator), String(b.month))
      valid(p, '정산 완료 기록이 없습니다.')
      if (action === 'feeResolve') {
        check(admin)
        run("UPDATE agency_payouts SET dispute='' WHERE id=?", p.id)
        if (p.dispute && p.agency !== u.id)
          notify(p.agency, 'fee_resolved', { 월: p.month, 셀러: name(p.creator)?.name, 금액: Number(p.amount).toLocaleString('ko-KR') + '원' })
      } else {
        check(admin || (agency && p.agency === u.id))
        if (action === 'feeReceived') run("UPDATE agency_payouts SET received=CURRENT_TIMESTAMP,dispute='' WHERE id=?", p.id)
        else {
          const text = z.string().trim().min(1, '이의 내용을 적어 주세요.').max(300).parse(b.dispute)
          run('UPDATE agency_payouts SET dispute=?,received=NULL WHERE id=?', text, p.id)
          if (!admin && text !== p.dispute) todo('fees', '관리 수수료 이의 확인', `${u.name}님이 ${p.month} ${name(p.creator)?.name || ''} 정산에 이의를 제기했습니다: ${text}`)
        }
      }
      return { ok: true }
    }
    case 'leaveRequest': {
      check(creator)
      valid(u.agency, '소속된 MCN·에이전시가 없습니다.')
      valid(!one("SELECT 1 FROM agency_leaves WHERE creator=? AND status='해제 신청'", u.id), '이미 소속 해제를 신청했습니다.')
      const why = maybe.parse(b.reason).slice(0, 300)
      run('INSERT INTO agency_leaves(creator,agency,reason) VALUES(?,?,?)', u.id, u.agency, why)
      log('leaveRequest', u.agency)
      const leaveVars = { 셀러: u.name, 소속사: partyName(u.agency), 메모: why ? '사유: ' + why : '' }
      notifyAdmins('leave_request', { ...leaveVars, 메모: (why ? '사유: ' + why + ' ' : '') + '소속 계약 메뉴에서 승인 여부를 정해 주세요.' })
      notify(u.agency, 'leave_request', leaveVars)
      return { ok: true }
    }
    case 'leaveCancel': {
      const r = one("SELECT * FROM agency_leaves WHERE id=? AND status='해제 신청'", id.parse(b.id))
      check(r && creator && r.creator === u.id)
      run("UPDATE agency_leaves SET status='취소',decided=CURRENT_TIMESTAMP WHERE id=?", r.id)
      return { ok: true }
    }
    case 'leaveDecide': {
      check(admin)
      const r = one("SELECT * FROM agency_leaves WHERE id=? AND status='해제 신청'", id.parse(b.id))
      valid(r, '처리할 수 있는 해제 신청이 아닙니다.')
      const approve = b.approve !== false
      const reply = maybe.parse(b.reply).slice(0, 300)
      if (approve) releaseAgency(r.creator, '소속 해제 승인')
      run('UPDATE agency_leaves SET status=?,reply=?,decided=CURRENT_TIMESTAMP,by=? WHERE id=?', approve ? '승인' : '반려', reply, u.id, r.id)
      log('leaveDecide', r.id)
      tell([r.creator, r.agency], 'leave_result', { 셀러: name(r.creator)?.name, 소속사: partyName(r.agency), 결과: approve ? '승인 · 소속 해제 완료' : '반려', 메모: reply })
      return { ok: true }
    }
    case 'agencyRelease': {
      // 최고 관리자 직접 해제(분쟁·오등록 정정)
      check(admin)
      const c = one("SELECT id,agency FROM users WHERE id=? AND role='creator'", id.parse(b.creator))
      valid(c?.agency, '소속이 있는 크리에이터를 선택해 주세요.')
      const why = maybe.parse(b.reason).slice(0, 200) || '관리자 소속 해제'
      releaseAgency(c.id, why)
      tell([c.id, c.agency], 'leave_result', { 셀러: name(c.id)?.name, 소속사: partyName(c.agency), 결과: '최고 관리자 직접 해제', 메모: why })
      run("UPDATE agency_leaves SET status='승인',reply='관리자 직접 해제',decided=CURRENT_TIMESTAMP,by=? WHERE creator=? AND status='해제 신청'", u.id, c.id)
      log('agencyRelease', c.id)
      return { ok: true }
    }
    case 'feeUnpaid': {
      check(admin)
      run('DELETE FROM agency_payouts WHERE agency=? AND creator=? AND month=?', id.parse(b.agency), id.parse(b.creator), String(b.month))
      return { ok: true }
    }
  }
  return undefined
}
/** 소속 계약이 끝나면(해지·만료) 그 소속사와 진행 중인 다른 계약이 없을 때 소속도 함께 해제합니다. */
export function linkClosed(l: Row) {
  if (one(`SELECT 1 FROM agency_links WHERE agency=? AND creator=? AND id<>? AND status IN ${open}`, l.agency, l.creator, l.id)) return
  if (!one('SELECT 1 FROM users WHERE id=? AND agency=?', l.creator, l.agency)) return
  run('UPDATE users SET agency=NULL WHERE id=? AND agency=?', l.creator, l.agency)
  run("UPDATE invites SET status='계약 종료' WHERE creator=? AND agency=? AND status NOT IN ('탈퇴')", l.creator, l.agency)
  run("UPDATE agency_leaves SET status='승인',reply='소속 계약 종료로 자동 해제',decided=CURRENT_TIMESTAMP WHERE creator=? AND status='해제 신청'", l.creator)
}
/** 소속 해제: 소속 등록을 지우고 그 소속사와 진행 중인 계약 요청·계약을 끝냅니다. 지난 주문의 수수료 기록은 그대로입니다. */
export function releaseAgency(creator: number, reason: string) {
  const c = one("SELECT id,agency FROM users WHERE id=? AND role='creator'", creator)
  if (!c?.agency) return
  const day = today()
  const ending = rows(`SELECT id FROM agency_links WHERE creator=? AND agency=? AND status IN ${open}`, creator, c.agency)
  run(`UPDATE agency_links SET status=CASE WHEN status='연결' THEN '해지' ELSE '취소' END,ended=?,end_reason=? WHERE creator=? AND agency=? AND status IN ${open}`, day, reason, creator, c.agency)
  for (const l of ending) run("UPDATE agency_link_changes SET status='취소',responded=? WHERE link=? AND status='대기'", day, l.id)
  run('UPDATE users SET agency=NULL WHERE id=?', creator)
  run("UPDATE invites SET status='해제' WHERE creator=? AND agency=? AND status NOT IN ('탈퇴')", creator, c.agency)
}
/** 요청을 보낸 뒤 크리에이터의 소속이 바뀌었으면 계약을 연결하지 않습니다(MCN 계약은 무소속이거나 그 MCN 소속, 직속 계약은 무소속일 때만). */
function fits(l: Row) {
  const now = one('SELECT agency FROM users WHERE id=?', l.creator)?.agency
  valid(l.expires >= today(), `계약 만료일(${l.expires})이 이미 지났습니다. 이 요청을 거절·취소하고 새 기간으로 다시 요청해 주세요.`)
  valid(!now || now === l.agency, '크리에이터가 다른 MCN에 소속되어 있어 이 계약을 연결할 수 없습니다. 지금 소속을 해제하거나 이 요청을 거절·취소해 주세요.')
}
/** 연결이 확정되면 MCN 계약은 크리에이터를 그 MCN 소속으로 이어 줍니다(팀·제휴·정산 메뉴가 같은 기준을 씀). */
function connected(l: Row) {
  const owner = name(l.agency)
  if (owner?.role !== 'agency') return
  run('UPDATE users SET agency=? WHERE id=? AND agency IS NULL', l.agency, l.creator)
  run(
    "INSERT INTO invites(agency,creator,status) VALUES(?,?,'소속 계약') ON CONFLICT(agency,creator) DO UPDATE SET status=CASE WHEN invites.status='초대' THEN '소속 계약' ELSE invites.status END",
    l.agency,
    l.creator,
  )
  run("UPDATE invites SET status='다른 곳 소속' WHERE creator=? AND status='초대' AND agency<>?", l.creator, l.agency)
}

// ---- CAP 정산 리포트 CSV: Partner Center의 Creator Service(CAP) Settlement report를 올려 우리 계산과 대사합니다. ----
const capHeaders: Record<string, string[]> = {
  order: ['주문번호', '주문 번호', 'order id', 'order_id', 'orderid'],
  creator: ['크리에이터', '크리에이터 아이디', 'creator username', 'creator', 'creator_username', 'username', 'creator name'],
  amount: ['관리 수수료', '정산 금액', '소속사 수수료', 'agency commission', 'commission share', 'fee amount', 'settlement amount', 'agency fee', 'management fee'],
  base: ['크리에이터 수수료', '크리에이터 커미션', 'creator commission', 'commission base', 'commission'],
  date: ['정산일', '정산월', '날짜', 'settlement time', 'settlement date', 'date', 'month'],
}
export function importCap(u: Row, table: string[][], name: string, apply: boolean) {
  valid(table.length > 1, '머리글과 자료가 있는 CSV 파일을 올려 주세요.')
  valid(table.length <= 5001, '한 번에 5,000줄까지 올릴 수 있습니다.')
  const head = table[0].map((h) => h.trim().toLowerCase())
  const col = Object.fromEntries(Object.entries(capHeaders).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))])) as Record<string, number>
  valid(col.order >= 0 && col.creator >= 0 && col.amount >= 0, '주문번호, 크리에이터 아이디, 관리 수수료(정산 금액) 열이 필요합니다. 양식을 내려받아 확인해 주세요.')
  const results: Row[] = []
  // 한 주문에 옵션이 여러 개면 TikTok 자료에 줄이 나뉘므로 같은 주문·크리에이터의 금액을 더해 한 건으로 기록합니다.
  const groups = new Map<string, Row>()
  const work = () => {
    for (let i = 1; i < table.length; i++) {
      const r = table[i]
      const get = (k: string) => (col[k] >= 0 ? String(r[col[k]] ?? '').trim() : '')
      const order = get('order')
      const push = (result: string, note = '') => {
        const row: Row = { line: i + 1, order, result, note }
        results.push(row)
        return row
      }
      if (!order) {
        push('건너뜀', '주문번호 없음')
        continue
      }
      const handle = normalizeHandle(get('creator'))
      const acc = handle && one('SELECT uid FROM tiktok_accounts WHERE handle=?', handle)
      if (!acc) {
        push('건너뜀', '등록되지 않은 크리에이터 ' + get('creator'))
        continue
      }
      const raw = get('date').replace(/[./]/g, '-')
      const parts = raw.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?/)
      // 등록된 주문이면 그 주문의 달과 주문 때 기록한 소속사를 그대로 씁니다(월중에 계약이 바뀌거나 정산일이 다음 달이어도 우리 계산과 같은 줄에 놓입니다).
      const known = one(
        `SELECT substr(datetime(o.created,'+9 hours'),1,7) month,i.mgmt_agency agency FROM orders o JOIN items i ON i.oid=o.id JOIN campaigns c ON c.id=i.campaign
         WHERE o.external=? AND c.creator=? ORDER BY i.mgmt_agency IS NULL,i.id LIMIT 1`,
        order,
        acc.uid,
      )
      const month = known?.month || (parts ? parts[1] + '-' + parts[2].padStart(2, '0') : today().slice(0, 7))
      const day = parts?.[3] && parts[1] + '-' + parts[2].padStart(2, '0') === month ? month + '-' + parts[3].padStart(2, '0') : month + '-28'
      const l = (known?.agency ? { agency: known.agency } : undefined) || linkFor(acc.uid, day) || one("SELECT * FROM agency_links WHERE creator=? AND responded IS NOT NULL AND status IN ('연결','만료','해지') ORDER BY id DESC LIMIT 1", acc.uid)
      if (!l) {
        push('건너뜀', '소속 계약이 없는 크리에이터 ' + get('creator'))
        continue
      }
      if (u.role === 'agency' && l.agency !== u.id) {
        push('건너뜀', '우리 MCN과 계약하지 않은 크리에이터')
        continue
      }
      const money = (s: string) => (s ? Math.round(Number(s.replace(/[^\d.-]/g, ''))) : null)
      const amount = money(get('amount'))
      if (amount == null || Number.isNaN(amount)) {
        push('건너뜀', '금액 없음')
        continue
      }
      const before = one('SELECT agency,amount FROM cap_settlements WHERE creator=? AND order_ext=?', acc.uid, order)
      if (before && u.role === 'agency' && before.agency !== u.id) {
        push('건너뜀', '다른 소속사가 이미 기록한 주문입니다. TikTok똑해 상담팀에 문의해 주세요.')
        continue
      }
      const base = money(get('base'))
      const key = acc.uid + ':' + order
      const same = groups.get(key)
      if (same) {
        same.amount += amount
        same.base = same.base == null && base == null ? null : (same.base || 0) + (base || 0)
        same.lines++
        push('합산', `${same.row.line}번 줄과 같은 주문 · ${amount.toLocaleString('ko-KR')}원 더함`)
      } else groups.set(key, { agency: l.agency, creator: acc.uid, order, month, base, amount, before, lines: 1, row: push('추가') })
    }
    for (const g of groups.values()) {
      run(
        'INSERT INTO cap_settlements(agency,creator,order_ext,month,base,amount) VALUES(?,?,?,?,?,?) ON CONFLICT(creator,order_ext) DO UPDATE SET agency=excluded.agency,month=excluded.month,base=excluded.base,amount=excluded.amount',
        g.agency, g.creator, g.order, g.month, g.base, g.amount,
      )
      if (g.before) g.row.result = g.before.amount === g.amount ? '변경 없음' : '갱신'
      g.row.note = g.month + ' · ' + g.amount.toLocaleString('ko-KR') + '원' + (g.lines > 1 ? ` (${g.lines}줄 합계)` : '')
    }
    const count = (k: string) => results.filter((r) => r.result === k).length
    if (apply)
      run('INSERT INTO imports(uid,name,total,added,updated,skipped) VALUES(?,?,?,?,?,?)', u.id, ('[CAP 정산] ' + name).slice(0, 120), results.length, count('추가'), count('갱신'), count('건너뜀'))
    if (!apply) throw Object.assign(new Error('preview'), { preview: true })
  }
  try {
    transaction(work)
  } catch (e) {
    if (!(e as Row).preview) throw e
  }
  return { results, apply }
}
