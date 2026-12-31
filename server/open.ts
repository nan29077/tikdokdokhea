// 오픈 제휴와 광고 코드.
// 오픈 제휴: 브랜드(또는 최고 관리자)가 상품을 공개 수수료율로 열어 두면 크리에이터·소속 에이전시가 자유롭게 신청합니다.
//   자동 승인이면 팔로워 기준을 넘는 신청은 바로 제휴(campaigns, origin='오픈 제휴', 수락 상태)가 되고,
//   검토 후 승인이면 브랜드나 관리자가 승인할 때 만들어집니다. Shop 확인(confirmed)은 지정 제휴와 같이 관리자가 따로 합니다.
// 광고 코드: 브랜드가 수락된 제휴 영상의 광고 승인 코드(TikTok Spark Ads 코드)를 요청하면 크리에이터가 코드와 만료일을 붙여 넣고,
//   브랜드가 사용 시작 또는 반려로 확인합니다. 만료 3일 전에는 양쪽에 알림을 남깁니다.
import { z } from 'zod'
import { column, db, one, rows, run, transaction } from './db.ts'
import { check } from './commerce.ts'
import { affiliateOk, campaignStatus, formats, sampleRules } from './partner.ts'
import { notify, notifyMany } from './notify.ts'
import type { Row } from '../web/src/catalog.ts'

export const approvals = ['자동 승인', '검토 후 승인'] as const
export const adDays = [7, 30, 60, 365] as const
transaction(() => {
  column('campaigns', 'origin', "TEXT DEFAULT ''")
  db.exec(`CREATE TABLE IF NOT EXISTS open_offers(product INTEGER PRIMARY KEY REFERENCES products ON DELETE CASCADE,rate REAL NOT NULL,starts TEXT,ends TEXT,approval TEXT DEFAULT '자동 승인',min_followers INTEGER DEFAULT 0,format TEXT DEFAULT '영상+LIVE',sample_rule TEXT DEFAULT '무료 샘플',note TEXT DEFAULT '',status TEXT DEFAULT '모집 중',by INTEGER REFERENCES users,created TEXT DEFAULT CURRENT_TIMESTAMP,updated TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS open_applications(id INTEGER PRIMARY KEY,product INTEGER NOT NULL REFERENCES products ON DELETE CASCADE,creator INTEGER NOT NULL REFERENCES users,by INTEGER REFERENCES users,note TEXT DEFAULT '',status TEXT DEFAULT '대기',reply TEXT DEFAULT '',campaign INTEGER REFERENCES campaigns ON DELETE SET NULL,created TEXT DEFAULT CURRENT_TIMESTAMP,decided TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS open_pending ON open_applications(product,creator) WHERE status='대기';
CREATE TABLE IF NOT EXISTS ad_codes(id INTEGER PRIMARY KEY,campaign INTEGER NOT NULL REFERENCES campaigns ON DELETE CASCADE,by INTEGER REFERENCES users,days INTEGER DEFAULT 30,note TEXT DEFAULT '',post TEXT DEFAULT '',code TEXT DEFAULT '',expires TEXT,status TEXT DEFAULT '요청',reply TEXT DEFAULT '',created TEXT DEFAULT CURRENT_TIMESTAMP,submitted TEXT,decided TEXT);`)
  // 신청할 때 본 조건. 승인 전에 조건이 바뀌었는지 비교합니다.
  column('open_applications', 'terms', "TEXT DEFAULT ''")
})

function valid(test: unknown, msg = '입력값을 확인해 주세요.'): asserts test {
  check(test, msg, 400)
}
const id = z.coerce.number().int().positive().max(1e9)
const maybe = z.string().trim().max(500).default('')
const optionalDate = z.union([z.literal(''), z.iso.date()]).default('')
const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)
const plusDays = (n: number) => new Date(Date.now() + 9 * 3600000 + n * 86400000).toISOString().slice(0, 10)
const eligible = `p.status='승인' AND EXISTS(SELECT 1 FROM users WHERE id=p.brand AND role='brand')
  AND EXISTS(SELECT 1 FROM current_skus s WHERE s.product=p.id AND s.stock>0)`
/** 에이전시가 관리하는 크리에이터: 소속 등록 + 소속 계약 연결 */
const teamOf = (agency: number) =>
  rows(
    "SELECT id FROM users WHERE role='creator' AND left_at IS NULL AND (agency=? OR id IN (SELECT creator FROM agency_links WHERE agency=? AND status='연결'))",
    agency,
    agency,
  ).map((r) => r.id as number)
/** 지금 신청을 받는 오픈 제휴인지(모집 중 + 기간 안 + 상품 승인·재고) */
export function offerOpen(o: Row | undefined) {
  if (!o || o.status !== '모집 중') return false
  if (o.starts && o.starts > today()) return false
  if (o.ends && o.ends < today()) return false
  return !!one(`SELECT 1 FROM products p WHERE p.id=? AND ${eligible}`, o.product)
}
const agencyOf = (creator: number) => one('SELECT agency FROM users WHERE id=?', creator)?.agency as number | undefined

/** 셀러가 신청할 때 동의한 조건(수수료율·기간·형식·샘플·정산 방식) */
const offerTerms = (o: Row) => {
  const p = one('SELECT pricing,fixed_fee FROM products WHERE id=?', o.product)
  return JSON.stringify([o.rate, o.ends || '', o.format, o.sample_rule, p?.pricing || '커미션형', p?.fixed_fee || 0])
}
function makeCampaign(o: Row, creator: number, accepted = true) {
  const before = one('SELECT closed FROM campaigns WHERE product=? AND creator=?', o.product, creator)
  valid(!before, before?.closed ? '이 상품으로 이미 제휴했다가 종료된 크리에이터입니다. 다시 진행하려면 최고 관리자에게 문의해 주세요.' : '이미 이 상품으로 제휴 중인 크리에이터입니다.')
  return run(
    `INSERT INTO campaigns(product,creator,accepted,rate,starts,ends,format,sample_rule,pricing,fixed_fee,origin)
     SELECT ?,?,?,?,?,?,?,?,pricing,fixed_fee,'오픈 제휴' FROM products WHERE id=?`,
    o.product,
    creator,
    accepted ? 1 : 0,
    o.rate,
    o.starts || today(),
    o.ends || null,
    o.format,
    o.sample_rule,
    o.product,
  )
}

export function openData(u: Row) {
  const admin = u.role === 'admin',
    brand = u.role === 'brand',
    agency = u.role === 'agency',
    creator = u.role === 'creator'
  const team = agency ? teamOf(u.id) : creator ? [u.id] : []
  const list = rows(
    `SELECT o.*,p.name,p.image,p.brand,p.category,p.pricing,p.fixed_fee,b.name brandName,(SELECT min(price) FROM current_skus WHERE product=p.id AND stock>0) price,
      (SELECT count(*) FROM campaigns WHERE product=p.id AND origin='오픈 제휴') joined,
      (SELECT count(*) FROM open_applications WHERE product=p.id AND status='대기') waiting
     FROM open_offers o JOIN products p ON p.id=o.product JOIN users b ON b.id=p.brand
     WHERE ${admin ? '1' : brand ? 'p.brand=?' : "o.status='모집 중'"} ORDER BY o.updated DESC`,
    ...(brand ? [u.id] : []),
  )
    .map((o): Row => ({ ...o, open: offerOpen(o) }))
    .filter((o) => admin || brand || o.open)
    .map((o) => {
      if (!admin && !brand) {
        delete o.waiting
        // 크리에이터·에이전시는 이미 제휴 중인 크리에이터를 표시합니다.
        const taken = rows('SELECT * FROM campaigns WHERE product=?', o.product).filter((c) => team.includes(c.creator))
        o.taken = taken.map((c) => c.creator)
        o.takenOver = taken.filter((c) => campaignStatus(c) === '종료').map((c) => c.creator)
      }
      return o
    })
  const apps = rows(
    `SELECT a.*,p.name,p.brand,c.name person,c.agency,t.handle,t.followers,t.followers_checked,o.approval,o.min_followers,r.name requester
     FROM open_applications a JOIN products p ON p.id=a.product JOIN users c ON c.id=a.creator LEFT JOIN users r ON r.id=a.by
     LEFT JOIN tiktok_accounts t ON t.uid=a.creator LEFT JOIN open_offers o ON o.product=a.product
     WHERE ${admin ? '1' : brand ? 'p.brand=?' : `a.creator IN (${team.map(() => '?').join(',') || 'NULL'})`}
     ORDER BY (a.status='대기') DESC,a.id DESC LIMIT 1000`,
    ...(admin ? [] : brand ? [u.id] : team),
  )
  return {
    openOffers: list,
    openApps: apps,
    openTeam: agency
      ? rows(`SELECT u.id,u.name,t.followers FROM users u LEFT JOIN tiktok_accounts t ON t.uid=u.id WHERE u.id IN (${team.map(() => '?').join(',') || 'NULL'}) ORDER BY u.name`, ...team)
      : [],
    ...adData(u),
  }
}

// 목록과 상태 변경에 동일한 제휴 기간·계정 조건을 적용한다.
const adEligible = `c.accepted=1 AND c.closed=0 AND (c.starts IS NULL OR c.starts<=date('now','+9 hours'))
  AND (coalesce(c.ends,'')='' OR c.ends>=date('now','+9 hours'))
  AND EXISTS(SELECT 1 FROM users WHERE id=c.creator AND role='creator')
  AND EXISTS(SELECT 1 FROM users WHERE id=p.brand AND role='brand')`
export function adData(u: Row) {
  const admin = u.role === 'admin',
    brand = u.role === 'brand',
    agency = u.role === 'agency'
  // 에이전시는 오픈 제휴·코드 제출과 같은 범위(소속 등록 + 소속 계약 연결)의 크리에이터를 봅니다.
  const scope = admin
    ? '1'
    : brand
      ? 'p.brand=? AND c.tap IS NULL'
      : agency
        ? "c.creator IN (SELECT id FROM users WHERE role='creator' AND left_at IS NULL AND (agency=?1 OR id IN (SELECT creator FROM agency_links WHERE agency=?1 AND status='연결')))"
        : 'c.creator=?'
  const codes = rows(
    `SELECT a.*,c.creator,c.product,c.tap,(${adEligible}) eligible,p.name productName,p.brand,b.name brandName,u.name creatorName,r.name requester
     FROM ad_codes a JOIN campaigns c ON c.id=a.campaign JOIN products p ON p.id=c.product JOIN users b ON b.id=p.brand JOIN users u ON u.id=c.creator LEFT JOIN users r ON r.id=a.by
     WHERE ${scope} ORDER BY a.id DESC`,
    ...(admin ? [] : [u.id]),
  ).map((a): Row => {
    const live = ['제출', '사용 중'].includes(a.status)
    const expired = live && a.expires && a.expires < today()
    const left = a.expires ? Math.round((new Date(a.expires + 'T00:00:00Z').getTime() - new Date(today() + 'T00:00:00Z').getTime()) / 86400000) : null
    // 만료 3일 전부터 크리에이터와 브랜드에게 한 번씩 알립니다.
    if (live && !expired && left != null && left <= 3) {
      const vars = { 상품: a.productName, 만료일: a.expires }
      notifyMany([a.creator, a.tap ? null : a.brand], 'ad_expiring', vars, `ad-exp-${a.id}-${a.expires}`)
    }
    return { ...a, status: expired ? '만료' : a.status, left }
  })
  // 광고 코드를 요청할 수 있는 제휴: 수락된 제휴(브랜드는 지정·오픈 제휴만)
  const adCampaigns = rows(
    `SELECT c.id,p.name,u.name person FROM campaigns c JOIN products p ON p.id=c.product JOIN users u ON u.id=c.creator
     WHERE ${adEligible} AND ${scope} ORDER BY c.id DESC`,
    ...(admin ? [] : [u.id]),
  )
  return { adCodes: codes, adCampaigns }
}

const offerForm = z.object({
  rate: z.coerce.number().min(1, '수수료율은 1~80%입니다.').max(80, '수수료율은 1~80%입니다.'),
  starts: optionalDate,
  ends: optionalDate,
  approval: z.enum(approvals),
  min_followers: z.coerce.number().int().min(0).max(1e9).default(0),
  format: z.enum(formats),
  sample_rule: z.enum(sampleRules),
  note: maybe,
})

export function openChange(u: Row, action: string, b: Row): Row | undefined {
  const admin = u.role === 'admin',
    brand = u.role === 'brand',
    agency = u.role === 'agency',
    creator = u.role === 'creator'
  const owns = (product: number) => {
    const p = one('SELECT * FROM products WHERE id=?', product)
    check(p && (admin || (brand && p.brand === u.id)))
    return p
  }
  const manages = (c: number) => admin || (creator && c === u.id) || (agency && teamOf(u.id).includes(c))
  switch (action) {
    case 'openOffer': {
      const p = owns(id.parse(b.product))
      valid(one(`SELECT 1 FROM products p WHERE p.id=? AND ${eligible}`, p.id), '승인되고 재고가 있는 상품만 오픈 제휴로 열 수 있습니다.')
      const f = offerForm.parse({ ...b, min_followers: b.min_followers || 0 })
      valid(!f.starts || !f.ends || f.starts <= f.ends, '종료일이 시작일보다 빠릅니다.')
      valid(!f.ends || f.ends >= today(), '종료일이 이미 지났습니다.')
      run(
        `INSERT INTO open_offers(product,rate,starts,ends,approval,min_followers,format,sample_rule,note,status,by) VALUES(?,?,?,?,?,?,?,?,?,'모집 중',?)
         ON CONFLICT(product) DO UPDATE SET rate=excluded.rate,starts=excluded.starts,ends=excluded.ends,approval=excluded.approval,min_followers=excluded.min_followers,
         format=excluded.format,sample_rule=excluded.sample_rule,note=excluded.note,status='모집 중',updated=CURRENT_TIMESTAMP`,
        p.id, f.rate, f.starts || null, f.ends || null, f.approval, f.min_followers, f.format, f.sample_rule, f.note, u.id,
      )
      return { ok: true }
    }
    case 'openClose': {
      const p = owns(id.parse(b.product))
      check(one('SELECT 1 FROM open_offers WHERE product=?', p.id))
      run("UPDATE open_offers SET status='마감',updated=CURRENT_TIMESTAMP WHERE product=?", p.id)
      // 마감하면 기다리던 신청은 마감 처리하고 신청자에게 알립니다.
      for (const a of rows("SELECT * FROM open_applications WHERE product=? AND status='대기'", p.id)) {
        run("UPDATE open_applications SET status='마감',decided=CURRENT_TIMESTAMP WHERE id=?", a.id)
        notifyMany([a.creator, a.by], 'open_result', { 상품: p.name, 결과: '모집 마감', 메모: '' })
      }
      return { ok: true }
    }
    case 'openRemove': {
      const p = owns(id.parse(b.product))
      valid(!one("SELECT 1 FROM open_applications WHERE product=? AND status='대기'", p.id), '기다리는 신청을 먼저 처리하거나 모집을 마감해 주세요.')
      run('DELETE FROM open_offers WHERE product=?', p.id)
      return { ok: true }
    }
    case 'openApply': {
      check(admin || agency || creator)
      const product = id.parse(b.product)
      const o = one('SELECT o.*,p.name,p.brand FROM open_offers o JOIN products p ON p.id=o.product WHERE o.product=?', product)
      valid(o && offerOpen(o), '지금은 신청을 받지 않는 오픈 제휴입니다.')
      const who = creator ? u.id : id.parse(b.creator)
      check(one("SELECT 1 FROM users WHERE id=? AND role='creator' AND left_at IS NULL", who) && manages(who))
      const before = one('SELECT * FROM campaigns WHERE product=? AND creator=?', product, who)
      valid(!before, before && campaignStatus(before) === '종료' ? '이 상품의 제휴가 이미 종료되었습니다. 다시 진행하려면 최고 관리자에게 문의해 주세요.' : '이미 이 상품으로 제휴 중입니다.')
      valid(!one("SELECT 1 FROM open_applications WHERE product=? AND creator=? AND status='대기'", product, who), '이미 신청해서 결과를 기다리고 있어요.')
      // TikTok Shop 제휴 자격이 없다고 확인된 계정은 TAP과 같이 신청할 수 없습니다(확인 전이면 신청 가능).
      valid(
        one('SELECT affiliate FROM tiktok_accounts WHERE uid=?', who)?.affiliate !== '자격 없음',
        'TikTok Shop 제휴 자격이 없다고 확인된 계정은 오픈 제휴를 신청할 수 없습니다. TikTok 연동 메뉴에서 자격을 확인해 주세요.',
      )
      const person = one('SELECT u.name,t.followers,t.followers_checked FROM users u LEFT JOIN tiktok_accounts t ON t.uid=u.id WHERE u.id=?', who)!
      const note = maybe.parse(b.note)
      // 직접 입력해 아직 확인하지 않은 팔로워 수로는 자동 승인하지 않고 브랜드 검토로 넘깁니다.
      const unchecked = !!o.min_followers && person.followers != null && !person.followers_checked
      const meets = !o.min_followers || (!unchecked && (person.followers ?? -1) >= o.min_followers)
      if (o.approval === '자동 승인' && meets) {
        const cid = makeCampaign(o, who)
        run("INSERT INTO open_applications(product,creator,by,note,status,reply,campaign,decided) VALUES(?,?,?,?,'승인','자동 승인',?,CURRENT_TIMESTAMP)", product, who, u.id, note, cid)
        notifyMany([who, agencyOf(who), u.id === who ? null : u.id], 'open_result', { 상품: o.name, 결과: '승인', 메모: '바로 제휴가 시작되었습니다. 제휴 제안·브리프 메뉴에서 샘플과 브리프를 확인하세요.' })
        return { ok: true, approved: true, campaign: cid }
      }
      const reason = o.approval === '자동 승인' ? `팔로워 기준(${Number(o.min_followers).toLocaleString('ko-KR')}명) 확인 필요${unchecked ? ' · 직접 입력한 팔로워 수(관리자 확인 전)' : ''}` : ''
      run("INSERT INTO open_applications(product,creator,by,note,reply,terms) VALUES(?,?,?,?,?,?)", product, who, u.id, note, reason, offerTerms(o))
      notify(o.brand, 'open_apply', { 셀러: person.name, 상품: o.name })
      return { ok: true, approved: false }
    }
    case 'openCancel': {
      const a = one('SELECT * FROM open_applications WHERE id=?', id.parse(b.id))
      check(a && manages(a.creator))
      valid(a.status === '대기', '이미 처리된 신청입니다.')
      run("UPDATE open_applications SET status='취소',decided=CURRENT_TIMESTAMP WHERE id=?", a.id)
      return { ok: true }
    }
    case 'openDecide': {
      const a = one('SELECT a.*,p.name,p.brand FROM open_applications a JOIN products p ON p.id=a.product WHERE a.id=?', id.parse(b.id))
      check(a)
      owns(a.product)
      valid(a.status === '대기', '이미 처리된 신청입니다.')
      const ok = !!b.approve
      const reply = maybe.parse(b.reply)
      let cid: number | null = null
      let changed = false
      if (ok) {
        const o = one('SELECT * FROM open_offers WHERE product=?', a.product)
        valid(o && offerOpen(o), '모집 기간과 상품 승인 상태, 재고를 확인해 주세요.')
        valid(one("SELECT 1 FROM users WHERE id=? AND role='creator' AND left_at IS NULL", a.creator), '현재 활동하는 크리에이터가 아닙니다.')
        affiliateOk(a.creator)
        // 신청한 뒤 조건이 바뀌었으면 셀러가 새 조건을 보고 직접 수락해야 제휴가 시작됩니다.
        changed = !!a.terms && a.terms !== offerTerms(o)
        cid = makeCampaign(o, a.creator, !changed)
      }
      run('UPDATE open_applications SET status=?,reply=?,campaign=?,decided=CURRENT_TIMESTAMP WHERE id=?', ok ? '승인' : '거절', reply, cid, a.id)
      notifyMany([a.creator, agencyOf(a.creator), a.by], 'open_result', { 상품: a.name, 결과: ok ? '승인' : '거절', 메모: [reply, changed && '신청한 뒤 조건이 바뀌었습니다. 제휴 제안·브리프 메뉴에서 새 조건을 확인하고 수락해야 제휴가 시작됩니다.'].filter(Boolean).join(' ') })
      return { ok: true, changed }
    }
    // ---- 광고 코드 ----
    case 'adRequest': {
      check(admin || brand)
      const c = one(`SELECT c.*,p.brand,p.name,(${adEligible}) eligible FROM campaigns c JOIN products p ON p.id=c.product WHERE c.id=?`, id.parse(b.campaign))
      check(c && (admin || (c.brand === u.id && !c.tap)))
      valid(c.eligible, '수락된 진행 중 제휴에만 광고 코드를 요청할 수 있습니다.')
      const days = z.coerce.number().refine((d) => (adDays as readonly number[]).includes(d), '광고 기간을 골라 주세요.').parse(b.days)
      const post = maybe.parse(b.post)
      valid(!post || /^https:\/\/(www\.|m\.|vt\.|vm\.)?tiktok\.com\//.test(post), 'TikTok 영상 주소를 입력해 주세요.')
      valid(!one("SELECT 1 FROM ad_codes WHERE campaign=? AND status='요청'", c.id), '이미 요청한 코드가 있어요. 크리에이터의 제출을 기다려 주세요.')
      const aid = run('INSERT INTO ad_codes(campaign,by,days,note,post) VALUES(?,?,?,?,?)', c.id, u.id, days, maybe.parse(b.note), post)
      const brandName = one('SELECT name FROM users WHERE id=?', c.brand)?.name
      notifyMany([c.creator, agencyOf(c.creator)], 'ad_request', { 브랜드: brandName, 상품: c.name, 기간: days })
      return { ok: true, id: aid }
    }
    case 'adSubmit': {
      // 요청에 답하거나(id), 요청 없이 먼저 보낼 수 있습니다(campaign).
      const a = b.id ? one('SELECT * FROM ad_codes WHERE id=?', id.parse(b.id)) : null
      if (b.id) check(a)
      const c = one(`SELECT c.*,p.brand,p.name,(${adEligible}) eligible FROM campaigns c JOIN products p ON p.id=c.product WHERE c.id=?`, a ? a.campaign : id.parse(b.campaign))
      check(c && manages(c.creator))
      valid(c.eligible, '수락된 진행 중 제휴를 선택해 주세요.')
      if (a) valid(['요청', '반려'].includes(a.status), '지금은 코드를 보낼 수 없는 상태입니다.')
      const code = z
        .string()
        .trim()
        .min(8, '광고 승인 코드를 붙여 넣어 주세요.')
        .max(400)
        .refine((s) => !/\s/.test(s), '코드에 공백이 들어갔어요. TikTok에서 복사한 코드를 그대로 붙여 넣어 주세요.')
        .parse(b.code)
      const post = z.string().trim().regex(/^https:\/\/(www\.|m\.|vt\.|vm\.)?tiktok\.com\//, '광고에 쓸 TikTok 영상 주소를 입력해 주세요.').parse(b.post || a?.post || '')
      const expires = z.iso.date('코드 만료일을 확인해 주세요.').parse(b.expires)
      valid(expires >= today(), '만료일이 이미 지났습니다.')
      valid(expires <= plusDays(366), '만료일은 1년 이내로 입력해 주세요.')
      const aid = a
        ? (run("UPDATE ad_codes SET code=?,post=?,expires=?,status='제출',reply='',decided=NULL,submitted=CURRENT_TIMESTAMP WHERE id=?", code, post, expires, a.id), a.id)
        : run("INSERT INTO ad_codes(campaign,by,days,post,code,expires,status,submitted) VALUES(?,?,0,?,?,?,'제출',CURRENT_TIMESTAMP)", c.id, u.id, post, code, expires)
      const person = one('SELECT name FROM users WHERE id=?', c.creator)?.name
      if (!c.tap) notify(c.brand, 'ad_submit', { 셀러: person, 상품: c.name, 만료일: expires })
      return { ok: true, id: aid }
    }
    case 'adDecide': {
      const a = one(`SELECT a.*,c.creator,c.tap,p.brand,p.name,(${adEligible}) eligible FROM ad_codes a JOIN campaigns c ON c.id=a.campaign JOIN products p ON p.id=c.product WHERE a.id=?`, id.parse(b.id))
      check(a && (admin || (brand && a.brand === u.id && !a.tap)))
      const next = z.enum(['사용 중', '반려', '종료', '취소']).parse(b.status)
      const from: Record<string, string[]> = { '사용 중': ['제출'], 반려: ['제출'], 종료: ['제출', '사용 중'], 취소: ['요청', '반려'] }
      valid(from[next].includes(a.status), '지금 단계에서 할 수 있는 처리가 아닙니다.')
      if (next === '사용 중') valid(a.eligible && a.expires >= today(), '진행 중인 제휴와 광고 코드 만료일을 확인해 주세요.')
      const reply = maybe.parse(b.reply)
      if (next === '반려') valid(reply, '반려 사유를 적어 주세요.')
      run('UPDATE ad_codes SET status=?,reply=?,decided=CURRENT_TIMESTAMP WHERE id=?', next, reply, a.id)
      if (next !== '취소') {
        const brandName = one('SELECT name FROM users WHERE id=?', a.brand)?.name
        notifyMany([a.creator, agencyOf(a.creator)], 'ad_result', { 브랜드: brandName, 상품: a.name, 결과: next === '사용 중' ? '사용 시작' : next, 메모: reply })
      }
      return { ok: true }
    }
  }
  return undefined
}
