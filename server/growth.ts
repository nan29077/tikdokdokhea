// 운영 성장 기능: 소속 크리에이터 성과 보드, 상품별 추천 크리에이터, 샘플 자동 승인 규칙, 정산 이상 알림,
// 크리에이터 순위·챌린지, 섭외 메시지 템플릿, 콘텐츠 브리프, 소속 계약 일괄 처리.
// 해외 TikTok Shop SaaS(AfterShip·Reacher·Cruva·HiveHQ·SFN 등)의 기능을 우리 데이터로 직접 구현합니다.
import { z } from 'zod'
import { column, db, one, rows, run, transaction } from './db.ts'
import { check } from './commerce.ts'
import { capChange } from './cap.ts'
import { campaignNotice } from './notify.ts'
import type { Row } from '../web/src/catalog.ts'

export const categories = ['뷰티', '패션', '푸드', '리빙·인테리어', '육아·키즈', '테크·가전', '건강·운동', '여행', '반려동물', '게임·엔터'] as const
export const metrics = ['판매 건수', '판매액', '라이브 횟수'] as const
export const templateKinds = ['영입', '계약 요청', '제휴 제안'] as const
// 끝나지 않은 제휴(campaigns) 조건. partner.ts의 campaignStatus가 '종료'가 아닌 것과 같습니다.
const LIVE_DEAL = "(coalesce(closed,0)=0 AND (coalesce(ends,'')='' OR ends>=date('now','+9 hours')))"
export const reviewStates = ['검토 대기', '승인', '수정 요청'] as const

transaction(() => {
  column('products', 'category', "TEXT DEFAULT ''")
  column('campaigns', 'sample_note', "TEXT DEFAULT ''")
  column('campaigns', 'content_review', "TEXT DEFAULT ''")
  column('campaigns', 'review_note', "TEXT DEFAULT ''")
  column('campaigns', 'review_checks', "TEXT DEFAULT ''")
  db.exec(`CREATE TABLE IF NOT EXISTS sample_rules(product INTEGER PRIMARY KEY,enabled INTEGER DEFAULT 1,min_followers INTEGER DEFAULT 1000,no_violation_days INTEGER DEFAULT 90,need_content INTEGER DEFAULT 0,updated TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS anomaly_done(key TEXT PRIMARY KEY,by INTEGER REFERENCES users,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS challenges(id INTEGER PRIMARY KEY,title TEXT,starts TEXT,ends TEXT,metric TEXT,target INTEGER,reward TEXT DEFAULT '',agency INTEGER REFERENCES users,by INTEGER REFERENCES users,created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS msg_templates(id INTEGER PRIMARY KEY,owner INTEGER REFERENCES users,kind TEXT,title TEXT,body TEXT,updated TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS briefs(campaign INTEGER PRIMARY KEY REFERENCES campaigns,points TEXT DEFAULT '',must TEXT DEFAULT '',banned TEXT DEFAULT '',hashtags TEXT DEFAULT '',due TEXT DEFAULT '',by INTEGER REFERENCES users,updated TEXT DEFAULT CURRENT_TIMESTAMP);`)
  column('challenges', 'brand', 'INTEGER REFERENCES users')
  // 샘플 자동 승인 기본 규칙(전체 상품, product=0): 팔로워 1천 명 이상 + 최근 90일 위반 없음
  run('INSERT OR IGNORE INTO sample_rules(product,enabled,min_followers,no_violation_days,need_content) VALUES(0,1,1000,90,0)')
  if (!one('SELECT 1 FROM msg_templates WHERE owner IS NULL'))
    for (const [kind, title, body] of [
      ['영입', '첫 영입 제안', '안녕하세요 {이름}님, 틱톡 라이브커머스 파트너 TikTok똑해입니다. {이름}님의 콘텐츠를 인상 깊게 봤어요. 상품·샘플 공급부터 방송 준비, 정산까지 함께하는 소속 크리에이터로 모시고 싶습니다. 아래 링크에서 간단히 신청해 주세요.\n{링크}'],
      ['계약 요청', '소속 계약 안내', '{이름}님, {소속사} 소속 계약 요청을 보냈어요. 계약 기간 {기간}, 관리 수수료 {수수료율}입니다. 7일 안에 대시보드의 소속 계약 메뉴에서 확인 후 수락해 주세요.\n{링크}'],
      ['제휴 제안', '지정 제휴 제안', '{이름}님께 {상품} 지정 제휴를 제안드려요. 수수료율 {수수료율}, 콘텐츠 형식 {형식}입니다. 대시보드 지정 제휴 메뉴에서 브리프를 확인하고 수락해 주세요.\n{링크}'],
    ])
      run('INSERT INTO msg_templates(owner,kind,title,body) VALUES(NULL,?,?,?)', kind, title, body)
  // 예전 운영사 이름으로 저장된 기본 템플릿도 서비스 이름 'TikTok똑해'로 바꿉니다.
  run("UPDATE msg_templates SET body=REPLACE(body,'셀러브릭스','TikTok똑해') WHERE owner IS NULL AND body LIKE '%셀러브릭스%'")
  run("UPDATE msg_templates SET body=REPLACE(body,'파트너 똑해입니다','파트너 TikTok똑해입니다') WHERE owner IS NULL AND instr(body,'파트너 똑해입니다')>0")
})

function valid(test: unknown, msg = '입력값을 확인해 주세요.'): asserts test {
  check(test, msg, 400)
}
const id = z.coerce.number().int().positive().max(1e9)
const maybe = z.string().trim().max(1000).default('')
const date = z.iso.date('날짜를 확인해 주세요.')
const kst = () => new Date(Date.now() + 9 * 3600000)
const month = (offset = 0) => {
  const d = kst()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + offset)
  return d.toISOString().slice(0, 7)
}
const OK = "i.status NOT IN ('취소','반품')"
const KM = "substr(datetime(o.created,'+9 hours'),1,7)"

/** 크리에이터 신청서의 활동 분야 */
export function creatorFields(uid: number): string[] {
  const r = one("SELECT detail FROM requests WHERE uid=? AND kind='creator' ORDER BY id DESC LIMIT 1", uid)
  try {
    const f = JSON.parse(r?.detail || '{}').field
    return (Array.isArray(f) ? f : String(f || '').split(',')).map((s: string) => s.trim()).filter(Boolean)
  } catch {
    return []
  }
}
const teamOf = (agency: number) =>
  rows(
    "SELECT id FROM users WHERE role='creator' AND (agency=? OR id IN (SELECT creator FROM agency_links WHERE agency=? AND status='연결'))",
    agency,
    agency,
  ).map((r) => r.id as number)

// ---- 순위: 월간 판매·라이브·신인 ----
export function rankings(target = month(), limit = 10) {
  const sales = rows(
    `SELECT c.creator id,sum(t.price*i.qty) sales,sum(i.qty) orders,sum(CASE WHEN i.channel='LIVE' THEN t.price*i.qty ELSE 0 END) liveSales
     FROM items i JOIN orders o ON o.id=i.oid JOIN terms t ON t.id=i.terms JOIN campaigns c ON c.id=i.campaign WHERE ${OK} AND ${KM}=? GROUP BY c.creator`,
    target,
  )
  const lives = rows(
    "SELECT c.creator id,count(*) n FROM lives l JOIN campaigns c ON c.id=l.campaign WHERE l.status IN ('방송 중','종료') AND substr(l.at,1,7)=? GROUP BY c.creator",
    target,
  )
  const first = rows(
    `SELECT c.creator id,min(o.created) first FROM items i JOIN orders o ON o.id=i.oid JOIN campaigns c ON c.id=i.campaign GROUP BY c.creator`,
  )
  const people = Object.fromEntries(
    rows("SELECT u.id,u.name,u.avatar,u.custom,u.visible,u.agency,t.handle FROM users u LEFT JOIN tiktok_accounts t ON t.uid=u.id WHERE u.role='creator'").map((p) => [p.id, p]),
  )
  const rookieSince = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 19).replace('T', ' ')
  const merged = new Map<number, Row>()
  for (const s of sales) merged.set(s.id, { ...s, lives: 0 })
  for (const l of lives) merged.set(l.id, { ...(merged.get(l.id) || { id: l.id, sales: 0, orders: 0, liveSales: 0 }), lives: l.n })
  const all = [...merged.values()].filter((r) => people[r.id]).map((r) => ({ ...people[r.id], ...r }))
  const rank = (list: Row[], key: (r: Row) => number[]) =>
    list
      .sort((a, b) => {
        const x = key(a),
          y = key(b)
        return y[0] - x[0] || y[1] - x[1] || String(a.name).localeCompare(String(b.name))
      })
      .slice(0, limit)
      .map((r, i): Row => ({ ...r, rank: i + 1 }))
  return {
    month: target,
    sales: rank(all.filter((r) => r.sales > 0), (r) => [r.sales, r.orders]),
    live: rank(all.filter((r) => r.liveSales > 0 || r.lives > 0), (r) => [r.liveSales, r.lives]),
    rookie: rank(
      all.filter((r) => r.sales > 0 && (first.find((f) => f.id === r.id)?.first || '') >= rookieSince),
      (r) => [r.sales, r.orders],
    ),
  }
}
/** 메인 사이트용 순위: 쇼룸 공개 크리에이터만, 금액 없이 순위와 이름만. 이번 달 기록이 없으면 지난달을 보여 줍니다. */
export function publicRanking() {
  // 비공개 크리에이터를 뺀 뒤 10명을 채우도록 전체에서 고릅니다.
  let r = rankings(month(), Infinity)
  if (!r.sales.length) r = rankings(month(-1), Infinity)
  const strip = (list: Row[]) =>
    list
      .filter((x) => x.visible)
      .slice(0, 10)
      .map((x, i) => ({ id: x.id, name: x.name, avatar: x.avatar, custom: x.custom, handle: x.handle, rank: i + 1 }))
  return { month: r.month, sales: strip(r.sales), live: strip(r.live), rookie: strip(r.rookie) }
}

// ---- 챌린지 진행률 ----
function progress(ch: Row, creator: number) {
  const ends = ch.ends + ' 23:59:59'
  const scope = ch.brand ? ' AND c.tap IS NULL AND c.accepted=1 AND c.product IN (SELECT id FROM products WHERE brand=?)' : ''
  const args = ch.brand ? [ch.brand] : []
  if (ch.metric === '라이브 횟수')
    return one(
      "SELECT count(*) n FROM lives l JOIN campaigns c ON c.id=l.campaign WHERE c.creator=? AND l.status IN ('방송 중','종료') AND replace(l.at,'T',' ')>=? AND replace(l.at,'T',' ')<=?" + scope,
      creator,
      ch.starts,
      ends,
      ...args,
    )!.n as number
  return (one(
    `SELECT ${ch.metric === '판매액' ? 'coalesce(sum(t.price*i.qty),0)' : 'coalesce(sum(i.qty),0)'} n FROM items i JOIN orders o ON o.id=i.oid JOIN terms t ON t.id=i.terms JOIN campaigns c ON c.id=i.campaign
     WHERE c.creator=? AND ${OK} AND datetime(o.created,'+9 hours')>=? AND datetime(o.created,'+9 hours')<=?` + scope,
    creator,
    ch.starts,
    ends,
    ...args,
  )!.n || 0) as number
}

// ---- 정산 이상 알림 ----
function anomalies(u: Row) {
  const admin = u.role === 'admin'
  if (!admin && u.role !== 'agency') return []
  const team = admin ? null : teamOf(u.id)
  const mine = (creator: number) => !team || team.includes(creator)
  const out: Row[] = []
  for (const x of rows(
    `SELECT i.id,o.external,c.creator,u.name FROM items i JOIN orders o ON o.id=i.oid JOIN campaigns c ON c.id=i.campaign JOIN users u ON u.id=c.creator
     WHERE i.status='배송 완료' AND i.actual IS NULL AND coalesce(i.rate,(SELECT rate FROM terms WHERE id=i.terms))>0 AND o.created<datetime('now','-14 days')`,
  ))
    if (mine(x.creator)) out.push({ key: 'nocommission:' + x.id, kind: '확정 커미션 없음', text: `주문 ${x.external} · ${x.name}: 배송 완료 후 14일이 지났지만 확정 커미션이 없습니다.`, href: '#orders' })
  for (const x of rows(
    `SELECT i.id,o.external,c.creator,u.name,(SELECT sum(amount) FROM settlement_log WHERE item=i.id) remain FROM items i JOIN orders o ON o.id=i.oid JOIN campaigns c ON c.id=i.campaign JOIN users u ON u.id=c.creator
     WHERE i.status IN ('반품','취소') AND (SELECT coalesce(sum(amount),0) FROM settlement_log WHERE item=i.id)>0`,
  ))
    if (mine(x.creator)) out.push({ key: 'refundleft:' + x.id, kind: '반품 후 정산 남음', text: `주문 ${x.external} · ${x.name}: ${x.remain.toLocaleString('ko-KR')}원 정산 기록이 반품 후에도 남아 있습니다.`, href: '#money' })
  for (const x of rows(
    `SELECT i.id,o.external,c.creator,u.name,l.ended FROM items i JOIN orders o ON o.id=i.oid JOIN campaigns c ON c.id=i.campaign JOIN users u ON u.id=c.creator JOIN agency_links l ON l.id=i.link
     WHERE l.ended IS NOT NULL AND date(datetime(o.created,'+9 hours'))>l.ended`,
  ))
    if (mine(x.creator)) out.push({ key: 'afterlink:' + x.id, kind: '계약 종료 후 수수료', text: `주문 ${x.external} · ${x.name}: 소속 계약 종료(${x.ended}) 뒤 주문인데 관리 수수료가 계산되었습니다.`, href: '#fees' })
  for (const x of rows(
    `SELECT p.id,p.month,p.dispute,c.name,a.name agencyName,p.creator,p.agency FROM agency_payouts p JOIN users c ON c.id=p.creator JOIN users a ON a.id=p.agency WHERE p.dispute<>'' AND p.dispute IS NOT NULL`,
  ))
    if (admin || x.agency === u.id) out.push({ key: 'dispute:' + x.id + ':' + x.dispute, kind: '정산 이의 제기', text: `${x.month} · ${x.agencyName} · ${x.name}: ${x.dispute}`, href: '#fees' })
  for (const x of rows(
    `SELECT g.id,g.amount+coalesce(g.vat,0) amount,b.name brandName,c.creator,l.at FROM charges g JOIN users b ON b.id=g.brand JOIN campaigns c ON c.id=g.campaign JOIN lives l ON l.id=g.live
     WHERE g.status IN ('결제 대기','입금 확인 중') AND replace(l.at,'T',' ')<datetime('now','+9 hours')`,
  ))
    if (admin) out.push({ key: 'unpaid:' + x.id, kind: '고정비 미결제', text: `${x.brandName}: 방송(${x.at.slice(0, 16).replace('T', ' ')})이 지났지만 고정비 ${x.amount.toLocaleString('ko-KR')}원(부가세 포함)이 결제되지 않았습니다.`, href: '#billing' })
  // TikTok CAP 정산액과 우리 계산 차이
  for (const x of rows(
    `SELECT s.month,s.agency,s.creator,sum(s.amount) tiktok,u.name FROM cap_settlements s JOIN users u ON u.id=s.creator GROUP BY s.month,s.agency,s.creator`,
  )) {
    if (!admin && x.agency !== u.id) continue
    const ours = one(
      `SELECT coalesce(sum(round(coalesce(i.actual,round(t.price*coalesce(i.rate,t.rate)*i.qty/100))*i.mgmt_rate/100)),0) fee FROM items i JOIN orders o ON o.id=i.oid JOIN terms t ON t.id=i.terms JOIN campaigns c ON c.id=i.campaign
       WHERE ${OK} AND NOT (i.actual IS NOT NULL AND coalesce(i.payment,'')='별도 계약') AND i.mgmt_rate IS NOT NULL AND i.mgmt_agency=? AND c.creator=? AND ${KM}=?`,
      x.agency,
      x.creator,
      x.month,
    )!.fee
    const gap = x.tiktok - ours
    if (Math.abs(gap) > Math.max(100, Math.abs(ours) * 0.01))
      out.push({ key: `capdiff:${x.month}:${x.agency}:${x.creator}:${x.tiktok}`, kind: 'TikTok 정산액 차이', text: `${x.month} · ${x.name}: TikTok 정산 ${x.tiktok.toLocaleString('ko-KR')}원, 우리 계산 ${ours.toLocaleString('ko-KR')}원 (차이 ${gap.toLocaleString('ko-KR')}원)`, href: '#fees' })
  }
  // 별도 계약 커미션의 관리 수수료는 월별 정산 명세서로 지급하므로 뺍니다.
  // 관리 수수료 지급 기록 뒤에 주문·반품이 생겨 지급액과 계산이 달라진 달
  for (const p of rows(
    `SELECT p.id,p.month,p.amount,p.agency,p.creator,c.name,a.name agencyName FROM agency_payouts p JOIN users c ON c.id=p.creator JOIN users a ON a.id=p.agency`,
  )) {
    if (!admin && p.agency !== u.id) continue
    const ours = one(
      `SELECT coalesce(sum(round(coalesce(i.actual,round(t.price*coalesce(i.rate,t.rate)*i.qty/100))*i.mgmt_rate/100)),0) fee FROM items i JOIN orders o ON o.id=i.oid JOIN terms t ON t.id=i.terms JOIN campaigns c ON c.id=i.campaign
       WHERE ${OK} AND NOT (i.actual IS NOT NULL AND coalesce(i.payment,'')='별도 계약') AND i.mgmt_rate IS NOT NULL AND i.mgmt_agency=? AND c.creator=? AND ${KM}=?`,
      p.agency,
      p.creator,
      p.month,
    )!.fee
    if (ours !== p.amount)
      out.push({ key: `payoutgap:${p.id}:${p.amount}:${ours}`, kind: '지급 후 금액 변동', text: `${p.month} · ${p.agencyName} · ${p.name}: 지급 기록 ${p.amount.toLocaleString('ko-KR')}원, 현재 계산 ${ours.toLocaleString('ko-KR')}원 (차이 ${(ours - p.amount).toLocaleString('ko-KR')}원)`, href: '#fees' })
  }
  // 관리자가 처리한 알림은 모두에게서, 에이전시가 처리한 알림은 그 에이전시 화면에서만 사라집니다.
  const done = new Set(
    rows("SELECT d.key FROM anomaly_done d LEFT JOIN users b ON b.id=d.by WHERE coalesce(b.role,'admin')='admin' OR d.by=?", u.id).map((r) => String(r.key).replace(/^agency\d+\|/, '')),
  )
  return out.filter((a) => !done.has(a.key))
}

export function growthData(u: Row) {
  const admin = u.role === 'admin',
    agency = u.role === 'agency',
    creator = u.role === 'creator',
    brand = u.role === 'brand'
  const team = admin ? null : agency ? teamOf(u.id) : creator ? [u.id] : []
  const inTeam = (cid: number) => !team || team.includes(cid)
  // A1 소속 크리에이터 성과 보드(최근 6개월)
  const since = month(-5)
  const board =
    admin || agency
      ? {
          creators: rows(
            `SELECT u.id,u.name,u.agency,a.name agencyName,t.handle,t.followers,
              (SELECT status FROM agency_links WHERE creator=u.id ORDER BY id DESC LIMIT 1) linkStatus,
              (SELECT expires FROM agency_links WHERE creator=u.id AND status='연결' ORDER BY id DESC LIMIT 1) expires,
              (SELECT count(*) FROM violations WHERE creator=u.id) violations,
              (SELECT count(*) FROM campaigns WHERE creator=u.id AND accepted=1 AND sample NOT IN ('준비','콘텐츠 제출','반려')) samples
             FROM users u LEFT JOIN users a ON a.id=u.agency LEFT JOIN tiktok_accounts t ON t.uid=u.id WHERE u.role='creator' ORDER BY u.name`,
          ).filter((c) => inTeam(c.id)),
          months: rows(
            `SELECT c.creator,${KM} month,count(*) orders,sum(t.price*i.qty) sales,sum(coalesce(i.actual,round(t.price*coalesce(i.rate,t.rate)*i.qty/100))) commission,
              sum(CASE WHEN i.mgmt_rate IS NULL THEN 0 ELSE round(coalesce(i.actual,round(t.price*coalesce(i.rate,t.rate)*i.qty/100))*i.mgmt_rate/100) END) fee
             FROM items i JOIN orders o ON o.id=i.oid JOIN terms t ON t.id=i.terms JOIN campaigns c ON c.id=i.campaign WHERE ${OK} AND ${KM}>=? GROUP BY c.creator,${KM}`,
            since,
          ).filter((m) => inTeam(m.creator)),
          lives: rows(
            "SELECT c.creator,substr(l.at,1,7) month,count(*) n FROM lives l JOIN campaigns c ON c.id=l.campaign WHERE l.status IN ('방송 중','종료','방송 예정') AND substr(l.at,1,7)>=? GROUP BY c.creator,substr(l.at,1,7)",
            since,
          ).filter((m) => inTeam(m.creator)),
        }
      : null
  // B4 순위(대시보드: 관리자는 금액 포함 전체, 에이전시는 소속 표시, 크리에이터는 내 순위)
  const ranks = rankings()
  const ranking = brand
    ? null
    : {
        month: ranks.month,
        sales: ranks.sales.map((r) => ({ id: r.id, name: r.name, rank: r.rank, mine: inTeam(r.id), ...(admin || (agency && inTeam(r.id)) ? { sales: r.sales, orders: r.orders } : {}) })),
        live: ranks.live.map((r) => ({ id: r.id, name: r.name, rank: r.rank, mine: inTeam(r.id), ...(admin || (agency && inTeam(r.id)) ? { liveSales: r.liveSales, lives: r.lives } : {}) })),
        rookie: ranks.rookie.map((r) => ({ id: r.id, name: r.name, rank: r.rank, mine: inTeam(r.id) })),
      }
  // 브랜드는 자사 지정 제휴를 수락한 셀러와 그 제휴의 실적만 조회한다.
  const direct = 'SELECT DISTINCT c.creator FROM campaigns c JOIN products p ON p.id=c.product WHERE c.tap IS NULL AND c.accepted=1 AND p.brand='
  const challengeScope = admin ? '1' : brand ? 'h.brand=?' : agency
    ? 'h.brand IS NULL AND (h.agency IS NULL OR h.agency=?)'
    : `(h.brand IS NULL AND (h.agency IS NULL OR h.agency=(SELECT agency FROM users WHERE id=?))) OR ? IN (${direct}h.brand)`
  const challenges = rows(
        `SELECT h.*,a.name agencyName,b.name brandName FROM challenges h LEFT JOIN users a ON a.id=h.agency LEFT JOIN users b ON b.id=h.brand WHERE ${challengeScope} ORDER BY h.ends DESC`,
        ...(admin ? [] : creator ? [u.id, u.id] : [u.id]),
      ).map((h): Row => {
        const who = creator ? [u.id] : h.brand ? rows(direct + '?', h.brand).map((r) => r.creator as number)
          : h.agency ? teamOf(h.agency) : (team ?? rows("SELECT id FROM users WHERE role='creator'").map((r) => r.id as number))
        const list = who
          .map((c) => ({ creator: c, name: one('SELECT name FROM users WHERE id=?', c)?.name, value: progress(h, c) }))
          .filter((p) => creator || p.value > 0)
          .sort((a, b) => b.value - a.value)
        return { ...h, progress: list.slice(0, 50) }
      })
  return {
    board,
    ranking,
    brandRanking: brand ? rows(`SELECT u.id,u.name,sum(i.qty*t.price) sales,sum(i.qty) orders
      FROM items i JOIN orders o ON o.id=i.oid JOIN terms t ON t.id=i.terms JOIN campaigns c ON c.id=i.campaign
      JOIN users u ON u.id=c.creator JOIN products p ON p.id=c.product
      WHERE p.brand=? AND c.tap IS NULL AND c.accepted=1 AND ${KM}=? AND ${OK}
      GROUP BY u.id ORDER BY sales DESC,orders DESC,u.id LIMIT 10`, u.id, month()) : [],
    challenges,
    anomalies: anomalies(u),
    sampleRules: admin ? rows('SELECT r.*,p.name FROM sample_rules r LEFT JOIN products p ON p.id=r.product ORDER BY r.product') : [],
    templates: brand ? [] : rows(`SELECT t.*,a.name ownerName FROM msg_templates t LEFT JOIN users a ON a.id=t.owner
      WHERE ${admin ? '1' : 't.owner IS NULL OR t.owner=?'} ORDER BY t.owner IS NOT NULL,t.kind,t.id`, ...(admin ? [] : [u.id])),
    briefs: rows(
      `SELECT b.* FROM briefs b JOIN campaigns c ON c.id=b.campaign JOIN products p ON p.id=c.product WHERE ${admin ? '1' : brand ? 'p.brand=? AND c.tap IS NULL' : agency ? 'c.creator IN (SELECT id FROM users WHERE agency=?)' : 'c.creator=?'}`,
      ...(admin ? [] : [u.id]),
    ),
    categories,
    myFields: creator ? creatorFields(u.id) : [],
  }
}

/** 샘플 신청 직후 자동 승인 규칙을 적용하고, 콘텐츠 제출 시 브리프 검토 대기로 바꿉니다. */
export function afterSample(campaign: number, next: string) {
  const c = one('SELECT c.*,t.followers,t.followers_checked FROM campaigns c LEFT JOIN tiktok_accounts t ON t.uid=c.creator WHERE c.id=?', campaign)
  if (!c) return
  if (next === '콘텐츠 제출') {
    run("UPDATE campaigns SET content_review='검토 대기',review_note='' WHERE id=?", campaign)
    return
  }
  if (next !== '신청' || c.sample_rule === '샘플 없음') return
  const rule = one('SELECT * FROM sample_rules WHERE product=?', c.product) || one('SELECT * FROM sample_rules WHERE product=0')
  if (!rule?.enabled) {
    run("UPDATE campaigns SET sample_note='검토 필요 · 자동 승인 꺼짐' WHERE id=?", campaign)
    return
  }
  const why: string[] = []
  if (rule.min_followers && (c.followers == null || c.followers < rule.min_followers))
    why.push(c.followers == null ? '팔로워 수 미입력' : `팔로워 ${Number(c.followers).toLocaleString('ko-KR')}명 (기준 ${Number(rule.min_followers).toLocaleString('ko-KR')}명)`)
  // 본인·소속사가 직접 입력한 팔로워 수는 최고 관리자가 확인한 뒤에만 자동 승인 기준으로 씁니다.
  else if (rule.min_followers && !c.followers_checked) why.push('직접 입력한 팔로워 수(관리자 확인 전)')
  if (rule.no_violation_days && one(`SELECT 1 FROM violations WHERE creator=? AND at>=date('now','+9 hours','-${Number(rule.no_violation_days)} days')`, c.creator))
    why.push(`최근 ${rule.no_violation_days}일 안에 위반 기록 있음`)
  if (rule.need_content && !one("SELECT 1 FROM campaigns WHERE creator=? AND content<>'' AND id<>?", c.creator, c.id)) why.push('이전 콘텐츠 제출 이력 없음')
  if (why.length) run('UPDATE campaigns SET sample_note=? WHERE id=?', '검토 필요 · ' + why.join(', '), campaign)
  else run("UPDATE campaigns SET sample='승인',sample_note='자동 승인' WHERE id=?", campaign)
}

/** B1 상품별 추천 크리에이터 */
export function recommend(product: number, scope?: Row) {
  const p = one('SELECT * FROM products WHERE id=?', product)
  valid(p, '상품을 선택해 주세요.')
  const sameCat = p.category
    ? rows(
        `SELECT c.creator,sum(i.qty) qty FROM items i JOIN campaigns c ON c.id=i.campaign JOIN products q ON q.id=c.product WHERE ${OK} AND q.category=? GROUP BY c.creator`,
        p.category,
      )
    : []
  const total = rows(`SELECT c.creator,sum(i.qty) qty FROM items i JOIN campaigns c ON c.id=i.campaign WHERE ${OK} GROUP BY c.creator`)
  const max = (list: Row[]) => Math.max(1, ...list.map((r) => r.qty))
  const list = rows(
    `SELECT u.id,u.name,u.agency,t.handle,t.followers,
      (SELECT count(*) FROM campaigns WHERE creator=u.id AND accepted=1) accepted,
      (SELECT count(*) FROM campaigns WHERE creator=u.id AND content<>'') contents,
      (SELECT count(*) FROM violations WHERE creator=u.id AND at>=date('now','+9 hours','-90 days')) violations
     FROM users u LEFT JOIN tiktok_accounts t ON t.uid=u.id WHERE u.role='creator' AND u.id NOT IN (SELECT creator FROM campaigns WHERE product=?)
       AND coalesce(t.affiliate,'')<>'자격 없음'
       ${scope?.role === 'brand' ? 'AND u.visible=1' : scope?.role === 'agency' ? 'AND u.agency=?' : ''}`,
    product,
    ...(scope?.role === 'agency' ? [scope.id] : []),
  ).map((c): Row => {
    const fields = creatorFields(c.id)
    const reasons: string[] = []
    let score = 0
    if (p.category && fields.includes(p.category)) (score += 30), reasons.push(p.category + ' 분야')
    const cat = sameCat.find((r) => r.creator === c.id)?.qty || 0
    if (cat) (score += Math.round((30 * cat) / max(sameCat))), reasons.push(`${p.category} 판매 ${cat}개`)
    const all = total.find((r) => r.creator === c.id)?.qty || 0
    if (all) (score += Math.round((15 * all) / max(total))), reasons.push(`전체 판매 ${all}개`)
    if (c.followers) (score += Math.min(10, Math.round(Math.log10(c.followers + 1) * 2))), reasons.push(`팔로워 ${Number(c.followers).toLocaleString('ko-KR')}명`)
    if (c.accepted) {
      const rate = Math.min(1, c.contents / c.accepted)
      score += Math.round(rate * 10)
      if (rate >= 0.5) reasons.push(`콘텐츠 제출률 ${Math.round(rate * 100)}%`)
    }
    if (c.violations) (score -= 20 * c.violations), reasons.push(`최근 위반 ${c.violations}건`)
    else reasons.push('최근 위반 없음')
    return { ...c, fields, score, reasons, matched: !!p.category && fields.includes(p.category) }
  })
  return list.sort((a, b) => b.score - a.score || String(a.name).localeCompare(String(b.name))).slice(0, 10)
}

export function growthChange(u: Row, action: string, b: Row): Row | undefined {
  const admin = u.role === 'admin',
    agency = u.role === 'agency',
    brand = u.role === 'brand'
  const actions = [
    'recommend', 'productCategory', 'sampleRule', 'removeSampleRule', 'anomalyDone', 'challenge', 'removeChallenge',
    'template', 'removeTemplate', 'brief', 'contentReview', 'linkBulkRequest', 'linkBulkExtend',
  ]
  if (!actions.includes(action)) return undefined
  switch (action) {
    case 'recommend':
      check(admin)
      return { ok: true, list: recommend(id.parse(b.product)) }
    case 'productCategory': {
      const p = one('SELECT * FROM products WHERE id=?', id.parse(b.id))
      check(p && (admin || (brand && p.brand === u.id)))
      run('UPDATE products SET category=? WHERE id=?', z.enum(['', ...categories]).parse(b.category || ''), p.id)
      return { ok: true }
    }
    case 'sampleRule': {
      check(admin)
      const product = b.product ? id.parse(b.product) : 0
      if (product) valid(one('SELECT 1 FROM products WHERE id=?', product), '상품을 선택해 주세요.')
      const f = z
        .object({
          enabled: z.boolean(),
          min_followers: z.coerce.number().int().min(0).max(1e9),
          no_violation_days: z.coerce.number().int().min(0).max(3650),
          need_content: z.boolean(),
        })
        .parse({ ...b, enabled: !!b.enabled, need_content: !!b.need_content, min_followers: b.min_followers || 0, no_violation_days: b.no_violation_days || 0 })
      run(
        `INSERT INTO sample_rules(product,enabled,min_followers,no_violation_days,need_content) VALUES(?,?,?,?,?)
         ON CONFLICT(product) DO UPDATE SET enabled=excluded.enabled,min_followers=excluded.min_followers,no_violation_days=excluded.no_violation_days,need_content=excluded.need_content,updated=CURRENT_TIMESTAMP`,
        product, f.enabled ? 1 : 0, f.min_followers, f.no_violation_days, f.need_content ? 1 : 0,
      )
      return { ok: true }
    }
    case 'removeSampleRule':
      check(admin)
      valid(id.parse(b.product), '기본 규칙은 지울 수 없습니다.')
      run('DELETE FROM sample_rules WHERE product=?', id.parse(b.product))
      return { ok: true }
    case 'anomalyDone': {
      check(admin || agency)
      const key = z.string().min(3).max(200).parse(b.key)
      valid(anomalies(u).some((a) => a.key === key), '이미 처리했거나 볼 수 없는 알림입니다.')
      run('INSERT OR REPLACE INTO anomaly_done(key,by) VALUES(?,?)', admin ? key : `agency${u.id}|${key}`, u.id)
      return { ok: true }
    }
    case 'challenge': {
      check(admin || agency || brand)
      const f = z
        .object({ title: z.string().trim().min(1).max(80), starts: date, ends: date, metric: z.enum(metrics), target: z.coerce.number().int().min(1).max(1e10), reward: maybe })
        .parse(b)
      valid(f.starts <= f.ends, '종료일이 시작일보다 빠릅니다.')
      const scope = agency ? u.id : admin && b.agency ? id.parse(b.agency) : null
      const owner = brand ? u.id : admin && b.brand ? id.parse(b.brand) : null
      valid(!(scope && owner), '브랜드 또는 에이전시 중 한 곳만 선택해 주세요.')
      if (scope) check(one("SELECT id FROM users WHERE id=? AND role='agency'", scope))
      if (owner) check(one("SELECT id FROM users WHERE id=? AND role='brand'", owner))
      if (b.id) {
        const h = one('SELECT * FROM challenges WHERE id=?', id.parse(b.id))
        check(h && (admin || (agency && h.agency === u.id) || (brand && h.brand === u.id)))
        run('UPDATE challenges SET title=?,starts=?,ends=?,metric=?,target=?,reward=?,agency=?,brand=? WHERE id=?', f.title, f.starts, f.ends, f.metric, f.target, f.reward, scope, owner, h.id)
      } else run('INSERT INTO challenges(title,starts,ends,metric,target,reward,agency,brand,by) VALUES(?,?,?,?,?,?,?,?,?)', f.title, f.starts, f.ends, f.metric, f.target, f.reward, scope, owner, u.id)
      return { ok: true }
    }
    case 'removeChallenge': {
      const h = one('SELECT * FROM challenges WHERE id=?', id.parse(b.id))
      check(h && (admin || (agency && h.agency === u.id) || (brand && h.brand === u.id)))
      run('DELETE FROM challenges WHERE id=?', h.id)
      return { ok: true }
    }
    case 'template': {
      check(admin || agency)
      const f = z.object({ kind: z.enum(templateKinds), title: z.string().trim().min(1).max(60), body: z.string().trim().min(1).max(2000) }).parse(b)
      if (b.id) {
        const t = one('SELECT * FROM msg_templates WHERE id=?', id.parse(b.id))
        check(t && (admin || t.owner === u.id))
        run('UPDATE msg_templates SET kind=?,title=?,body=?,updated=CURRENT_TIMESTAMP WHERE id=?', f.kind, f.title, f.body, t.id)
      } else {
        const owner = admin ? (b.owner ? id.parse(b.owner) : null) : u.id
        if (owner) check(one("SELECT id FROM users WHERE id=? AND role='agency'", owner))
        run('INSERT INTO msg_templates(owner,kind,title,body) VALUES(?,?,?,?)', owner, f.kind, f.title, f.body)
      }
      return { ok: true }
    }
    case 'removeTemplate': {
      const t = one('SELECT * FROM msg_templates WHERE id=?', id.parse(b.id))
      check(t && (admin || (agency && t.owner === u.id)))
      run('DELETE FROM msg_templates WHERE id=?', t.id)
      return { ok: true }
    }
    case 'brief': {
      // 브랜드(자기 상품) 또는 최고 관리자가 제휴별 콘텐츠 브리프를 씁니다. 같은 상품의 다른 제휴에 복사할 수 있습니다.
      const c = one('SELECT c.*,p.brand FROM campaigns c JOIN products p ON p.id=c.product WHERE c.id=?', id.parse(b.campaign))
      check(c && (admin || (brand && c.brand === u.id && !c.tap)))
      const f = z.object({ points: maybe, must: maybe, banned: maybe, hashtags: maybe, due: z.union([z.literal(''), date]).default('') }).parse(b)
      valid(f.points || f.must, '촬영 포인트나 필수 문구를 입력해 주세요.')
      // 복사는 끝나지 않은 제휴에만 합니다.
      const targets: number[] = b.copy
        ? rows(`SELECT id FROM campaigns WHERE product=? AND (id=? OR ${LIVE_DEAL})` + (brand ? ' AND tap IS NULL' : ''), c.product, c.id).map((r) => r.id)
        : [c.id]
      for (const t of targets) {
        const old = one('SELECT * FROM briefs WHERE campaign=?', t)
        run(
          `INSERT INTO briefs(campaign,points,must,banned,hashtags,due,by) VALUES(?,?,?,?,?,?,?)
           ON CONFLICT(campaign) DO UPDATE SET points=excluded.points,must=excluded.must,banned=excluded.banned,hashtags=excluded.hashtags,due=excluded.due,by=excluded.by,updated=CURRENT_TIMESTAMP`,
          t, f.points, f.must, f.banned, f.hashtags, f.due, u.id,
        )
        // 내용이 달라졌을 때만 크리에이터(와 소속사)에게 알립니다.
        if ((!old || (['points', 'must', 'banned', 'hashtags', 'due'] as const).some((k) => (old[k] || '') !== f[k])) && one(`SELECT 1 FROM campaigns WHERE id=? AND ${LIVE_DEAL}`, t))
          campaignNotice(t, ['creator'], 'brief', { 결과: old ? '변경' : '도착', 마감일: f.due || '없음' })
      }
      return { ok: true }
    }
    case 'contentReview': {
      const c = one('SELECT c.*,p.brand FROM campaigns c JOIN products p ON p.id=c.product WHERE c.id=?', id.parse(b.campaign))
      check(c && (admin || (brand && c.brand === u.id && !c.tap)))
      valid(c.content, '제출된 콘텐츠가 없습니다.')
      const status = z.enum(['승인', '수정 요청']).parse(b.status)
      const note = maybe.parse(b.note)
      valid(status === '승인' || note, '수정 요청 내용을 적어 주세요.')
      // 끝난 제휴에서는 크리에이터가 다시 제출할 수 없으므로 수정 요청을 막습니다.
      valid(status === '승인' || one(`SELECT 1 FROM campaigns WHERE id=? AND ${LIVE_DEAL}`, c.id), '끝난 제휴라 크리에이터가 다시 제출할 수 없습니다. 제휴 기간을 늘린 뒤 수정 요청해 주세요.')
      // 확인 칸(c0, c1…)에서 체크를 푼 항목은 확인한 것으로 기록하지 않습니다.
      const checks = z.array(z.string().max(1000)).max(2000).default([]).parse(b.checks || []).filter((_, i) => b['c' + i] !== false)
      run('UPDATE campaigns SET content_review=?,review_note=?,review_checks=? WHERE id=?', status, note, checks.join('|'), c.id)
      // 수정 요청이면 크리에이터가 다시 제출할 수 있도록 샘플 단계는 '수령'으로 돌립니다.
      if (status === '수정 요청') run("UPDATE campaigns SET sample='수령' WHERE id=?", c.id)
      campaignNotice(c.id, ['creator'], 'sample_update', { 결과: status === '승인' ? '콘텐츠 승인' : '콘텐츠 수정 요청', 메모: note })
      return { ok: true }
    }
    case 'linkBulkRequest':
    case 'linkBulkExtend': {
      check(admin || agency)
      const ids = z.array(id).min(1, '대상을 하나 이상 골라 주세요.').max(100).parse(b.ids)
      const results: Row[] = []
      for (const target of ids) {
        try {
          if (action === 'linkBulkRequest') capChange(u, 'linkRequest', { ...b, creator: target })
          else capChange(u, 'linkChange', { id: target, kind: '연장', expires: b.expires })
          results.push({ id: target, ok: true })
        } catch (e) {
          results.push({ id: target, ok: false, error: (e as Error).message })
        }
      }
      return { ok: true, results }
    }
  }
  return undefined
}
