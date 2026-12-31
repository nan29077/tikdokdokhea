import { z } from 'zod'
import { column, config, demo, newCode, one, rows, run } from './db.ts'
import { statuses, themes, type Row } from '../web/src/catalog.ts'
import { accountChange, handovers } from './account.ts'
import { affiliateOk, campaignStatus, partnerChange, partnerData, sampleSteps } from './partner.ts'
import { capChange, capData, stampItem } from './cap.ts'
import { growthChange, growthData, publicRanking } from './growth.ts'
import { matchData, matchChange } from './matches.ts'
import { ACTIVE, billingChange, chargeNotice, billingData, fixedLive, liveCharge, livePast, pricingOf } from './billing.ts'
import { feeChange, feeData } from './fees.ts'
import { normalizeHandle } from './tiktok.ts'
import { campaignNotice, notify, notifyAdmins, noticeChange, noticeData, todo } from './notify.ts'
import { openChange, openData } from './open.ts'
import { taxChange, taxData, withPayouts } from './tax.ts'
/** 승인된 크리에이터 신청서의 틱톡 아이디를 TikTok 연동 계정으로 등록합니다(이미 등록됐거나 다른 사람이 쓰는 아이디는 건드리지 않음). */
function registerHandle(uid: number, raw: unknown) {
  const handle = normalizeHandle(String(raw || ''))
  if (!handle || one('SELECT 1 FROM tiktok_accounts WHERE uid=?', uid) || one('SELECT 1 FROM tiktok_accounts WHERE handle=?', handle)) return
  run('INSERT INTO tiktok_accounts(uid,handle) VALUES(?,?)', uid, handle)
}
// 이전에 승인된 크리에이터도 한 번 채워 둡니다.
for (const r of rows("SELECT r.uid,r.detail FROM requests r JOIN users u ON u.id=r.uid WHERE r.kind='creator' AND r.status='승인' AND u.role='creator'"))
  registerHandle(r.uid, JSON.parse(r.detail || '{}').handle)
export function check(test: unknown, msg = '접근 권한이 없습니다.', code = 403): asserts test {
  if (!test) throw Object.assign(new Error(msg), { code })
}
const valid = (test: unknown, msg = '입력값을 확인해 주세요.') => check(test, msg, 400)
const id = z.coerce.number().int().positive().max(1e9)
const amount = z.coerce.number().int().min(0).max(1e9)
const str = z.string().trim().min(1).max(500)
const maybe = z.string().trim().max(500).default('')
const url = z.union([z.url({ protocol: /^https$/ }), z.literal('')]).default('')
const tik = url.refine((s) => !s || /(^|\.)tiktok\.com$/.test(new URL(s).hostname))
export const image = z.union([url, z.string().regex(/^\/(img|uploads)\/[\w-]+\.webp$/)])
const configSchema = z.object({
  theme: id.max(themes.length),
  studioTheme: id.max(10).default(1),
  studioEdits: z
    .array(
      z.object({
        heading: z.string().trim().max(54),
        desc: z.string().trim().max(160),
        photo: image,
        accent: z.string().regex(/^(#[0-9a-fA-F]{6})?$/),
      }),
    )
    .length(10)
    .optional(),
  version: z.enum(['v1', 'v2']),
  studio: z.enum(['준비 중', '이용 가능']),
  stats: z.array(str.max(15)).length(3),
  texts: z.array(str).length(9),
  images: z.array(image).length(9),
  building: image,
  mobile: image,
  link: tik,
  docs: z.array(z.string().min(1).max(30000)).length(4),
  positions: z
    .array(
      z
        .array(z.number().min(0).max(100))
        .length(9)
        .refine((a) => a.every((n, i) => !i || n > a[i - 1])),
    )
    .length(themes.length),
})
// Only public playback URLs from approved media origins. Never store an ingest key.
export const mediaOrigins = (process.env.LIVE_MEDIA_ORIGINS || '').split(',').flatMap((s) => {
  const u = URL.parse(s.trim())
  return u && u.protocol === 'https:' && u.origin === s.trim().replace(/\/$/, '') ? [u.origin] : []
})
function permittedStream(raw: string) {
  const u = URL.parse(raw)
  return (
    !!u &&
    mediaOrigins.includes(u.origin) &&
    !u.username &&
    !u.password &&
    !u.search &&
    !u.hash &&
    u.pathname.endsWith('.m3u8')
  )
}
export function publicLives() {
  return rows(`SELECT l.*,s.stream,u.id creatorId,u.name creator,p.id product,p.name productName,p.link productLink,coalesce(nullif(u.custom,''),'/img/a'||u.avatar||'.webp') portrait
   FROM lives l JOIN campaigns c ON l.campaign=c.id JOIN users u ON c.creator=u.id
   LEFT JOIN live_streams s ON s.live=l.id AND l.status='방송 중'
   LEFT JOIN products p ON p.id=c.product AND p.visible=1 AND p.status='승인'
   WHERE l.visible=1 AND u.role='creator' AND l.status<>'노쇼'
     -- 방송 시각이 3시간 넘게 지난 예정 방송은 '다음 방송'으로 보이지 않게 뺍니다(시연 방송은 그대로 표시).
     AND (l.status<>'방송 예정' OR l.test=1 OR replace(l.at,'T',' ')>=datetime('now','+6 hours'))
   ORDER BY CASE l.status WHEN '방송 중' THEN 0 WHEN '방송 예정' THEN 1 WHEN '하이라이트' THEN 2 ELSE 3 END,
   l.priority, CASE WHEN l.status='방송 예정' THEN replace(l.at,'T',' ') END, l.at DESC,l.id DESC`).map(
    // 승인 메모·반려 사유 같은 내부 값은 공개 응답에 넣지 않습니다.
    ({ brand_note, brand_ok, campaign, priority, ...row }): Row => {
      if (row.stream && !permittedStream(row.stream)) row.stream = null
      return row
    },
  )
}
function liveURL(raw: unknown) {
  const input = str.parse(raw)
  const parsed = URL.parse(input)
  check(
    parsed && parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.port,
    'TikTok LIVE의 HTTPS 공유 링크를 입력해 주세요.',
    400,
  )
  const { hostname, pathname } = parsed
  const direct =
    ['www.tiktok.com', 'tiktok.com', 'm.tiktok.com'].includes(hostname) &&
    /^\/@[\w.]+\/live\/?$/.test(pathname)
  const short =
    (['vt.tiktok.com', 'vm.tiktok.com'].includes(hostname) && /^\/[\w-]+\/?$/.test(pathname)) ||
    (hostname === 'www.tiktok.com' && /^\/t\/[\w-]+\/?$/.test(pathname))
  valid(direct || short, 'https://www.tiktok.com/@계정/live 또는 TikTok 공유 링크를 입력해 주세요.')
  return parsed.origin + pathname
}
export function publicData(u?: Row) {
  return {
    // 비밀번호 해시와 이메일 같은 계정 정보는 화면으로 보내지 않습니다.
    user: u
      ? (({ password, email, agreed, ...rest }) => ({
          ...rest,
          hasEmail: !!email,
          application: u.role === 'guest'
            ? one("SELECT kind,status,note FROM requests WHERE uid=? AND kind IN ('creator','brand','agency') ORDER BY id DESC LIMIT 1", u.id)
            : undefined,
          linked: rows('SELECT provider FROM identities WHERE uid=?', u.id).map((r) => r.provider),
        }))(u)
      : null,
    demo,
    config: config(),
    alerts: u
      ? rows('SELECT title FROM notices WHERE uid=? AND read=0 ORDER BY id DESC LIMIT 10', u.id)
          .map((r) => r.title as string)
          .concat(rows('SELECT kind,status FROM requests WHERE uid=? ORDER BY id DESC LIMIT 10', u.id).map((r) => r.kind + ' · ' + r.status))
          .concat(
            u.role === 'creator'
              ? rows(
                  'SELECT p.name,c.accepted,c.closed,c.starts,c.ends FROM campaigns c JOIN products p ON p.id=c.product WHERE c.creator=?',
                  u.id,
                )
                  .filter((c) => campaignStatus(c) !== '종료')
                  .map((r) => r.name + (r.accepted ? ' · 수락' : ' · 제휴 제안'))
              : [],
          )
      : [],
    brands: rows("SELECT id,name,bio,avatar,custom FROM users WHERE role='brand' AND visible=1"),
    products: rows(
      "SELECT p.id,p.brand,p.name,p.image,p.link,p.info,min(s.price) price FROM products p JOIN current_skus s ON s.product=p.id WHERE p.visible=1 AND p.status='승인' AND s.stock>0 GROUP BY p.id",
    ),
    creators: rows(
      "SELECT id,name,bio,avatar,custom FROM users WHERE role='creator' AND visible=1 ORDER BY name",
    ),
    lives: publicLives(),
    // 이달의 크리에이터 순위(쇼룸 공개 크리에이터, 금액 없음)
    ranking: publicRanking(),
  }
}
export function dashboard(u: Row) {
  const a = u.role === 'admin',
    brand = u.role === 'brand',
    agency = u.role === 'agency'
  check(a || brand || agency || u.role === 'creator')
  const who = agency ? 'c.creator IN (SELECT id FROM users WHERE agency=?)' : 'c.creator=?'
  const where = a ? '1' : brand ? 'p.brand=?' : who
  const args = a ? [] : [u.id]
  const scope = a
    ? '1'
    : brand
      ? 'p.brand=?'
      : 'p.id IN (SELECT c.product FROM campaigns c WHERE ' + who + ')'
  const joins =
    ' FROM campaigns c JOIN products p ON p.id=c.product JOIN users u ON u.id=c.creator '
  const items = rows(
    `SELECT i.id,o.external,o.created,o.source,i.status,i.qty,s.name optionName,p.name,p.id product,t.price,${agency ? 'coalesce(i.mgmt_agency=?,0) ownManagement,' : ''}${a ? 'i.tracking,p.brand,c.creator creatorId,' : ''}${brand ? 't.cost,t.cost*i.qty supply' : 'u.name creator,coalesce(i.rate,t.rate) rate,i.actual,i.payment,i.platform_rate,i.mgmt_rate,round(t.price*coalesce(i.rate,t.rate)*i.qty/100) estimate'}${a ? ',t.cost,t.cost*i.qty supply' : ''} FROM items i JOIN orders o ON o.id=i.oid JOIN terms t ON t.id=i.terms JOIN skus s ON s.id=i.sku JOIN campaigns c ON c.id=i.campaign JOIN users u ON u.id=c.creator JOIN products p ON p.id=c.product WHERE ${agency ? `(${where} OR i.mgmt_agency=?)` : where} ORDER BY i.id DESC`,
    ...(agency ? [u.id] : []),
    ...args,
    // 소속이 해제된 셀러라도 관리 수수료를 받는 지난 주문은 MCN이 계속 볼 수 있습니다.
    ...(agency ? [u.id] : []),
  )
  for (const item of items)
    if (['반품', '취소'].includes(item.status)) {
      if (!brand) item.estimate = 0
      if (a || brand) item.supply = 0
    }
  return {
    items,
    products: rows(
      'SELECT p.*' +
        (a || brand ? ',(SELECT description FROM evidence WHERE product=p.id) evidence' : '') +
        ' FROM products p WHERE ' +
        scope +
        ' ORDER BY id DESC',
      ...args,
    ).map(({ review_note, edited, ...p }): Row => (a || brand ? { ...p, review_note, edited } : p)),
    skus: rows(
      'SELECT s.id,s.product,s.name,s.price,s.stock,s.external' +
        (a || brand ? ',s.cost' : '') +
        (!brand ? ',s.rate' : '') +
        ' FROM current_skus s JOIN products p ON p.id=s.product WHERE ' +
        scope,
      ...args,
    ),
    // 브랜드는 TAP 파트너 캠페인의 크리에이터 명단을 보지 않습니다.
    campaigns: rows(
      'SELECT c.*,p.name,p.brand,u.name person,t.name tapName' + joins + 'LEFT JOIN tap_campaigns t ON t.id=c.tap WHERE (' + where + ')' + (brand ? ' AND c.tap IS NULL' : ''),
      ...args,
    ).map((c): Row => ({ ...c, stage: campaignStatus(c) })),
    lives: rows(
      'SELECT l.*,' + (brand ? "CASE WHEN c.tap IS NULL THEN u.name ELSE 'TAP 참여 셀러' END" : 'u.name') +
        ' person,c.pricing,c.fixed_fee,c.live_limit,(SELECT stream FROM live_streams WHERE live=l.id) stream' +
        ",(SELECT CASE WHEN cancelled_at IS NOT NULL AND status NOT IN ('취소','환불 대기','환불 완료','부분 환불') THEN '취소(환불 없음)' ELSE status END FROM charges WHERE live=l.id ORDER BY id DESC LIMIT 1) chargeStatus" +
        // 방송일이 지났는데 종료·노쇼 처리가 안 된 편성(방송 예정은 3시간, 방송 중은 12시간 여유)
        ",CASE WHEN (l.status='방송 예정' AND replace(l.at,'T',' ')<datetime('now','+6 hours')) OR (l.status='방송 중' AND replace(l.at,'T',' ')<datetime('now','-3 hours')) THEN 1 ELSE 0 END overdue" +
        // 제휴가 끝났거나(종료·종료일 뒤) 크리에이터가 탈퇴해 열 수 없는 예정 방송(dropEndedLives가 정리)
        ",CASE WHEN l.status='방송 예정' AND (c.closed=1 OR (coalesce(c.ends,'')<>'' AND c.ends<substr(l.at,1,10)) OR u.role<>'creator') THEN 1 ELSE 0 END ended" +
        joins +
        'JOIN lives l ON l.campaign=c.id WHERE ' +
        where +
        ' ORDER BY l.at DESC',
      ...args,
    ).map((row): Row => {
      // 제휴가 끝나 정리된 방송은 '방송일 지난 편성 정리' 대상이 아닙니다(청구는 이미 취소·환불 처리).
      if (row.ended) row.overdue = 0
      row.hasStream = !!row.stream && permittedStream(row.stream)
      if (!a) delete row.stream
      return row
    }),
    people: a
      ? rows(
          'SELECT id,name,role,agency,visible,bio,code,email,password IS NOT NULL hasPassword,left_at,(SELECT group_concat(provider) FROM identities WHERE uid=users.id) providers FROM users',
        )
      : agency
        ? rows('SELECT id,name,role,bio FROM users WHERE agency=?', u.id)
        : [],
    handovers: handovers(u),
    ...partnerData(u),
    ...capData(u),
    ...growthData(u),
    ...matchData(u),
    ...withPayouts(u, billingData(u)),
    ...feeData(u),
    ...openData(u),
    ...taxData(u),
    ...noticeData(u),
    invites: a ? rows('SELECT i.*,a.name team,c.name person FROM invites i JOIN users a ON a.id=i.agency JOIN users c ON c.id=i.creator ORDER BY i.id DESC') :
      agency || u.role === 'creator'
        ? rows(
            'SELECT i.*,a.name team,c.name person FROM invites i JOIN users a ON a.id=i.agency JOIN users c ON c.id=i.creator WHERE ' +
              (agency ? 'i.agency' : 'i.creator') +
              '=?',
            u.id,
          )
        : [],
    // Agencies pick from public creators who have no agency and no pending invite from them.
    candidates: agency
      ? rows(
          "SELECT id,name FROM users WHERE role='creator' AND visible=1 AND agency IS NULL AND id NOT IN (SELECT creator FROM invites WHERE agency=? AND status IN ('초대','거절','동의 대기','승인 대기')) ORDER BY name",
          u.id,
        )
      : [],
    identities: rows('SELECT provider,expires,scope,updated FROM identities WHERE uid=?', u.id),
    ...(a
      ? {
          requests: rows('SELECT * FROM requests ORDER BY id DESC').map(({ claim, ...r }) => r),
          logs: rows(
            'SELECT a.*,u.name FROM audit a JOIN users u ON u.id=a.uid ORDER BY a.id DESC LIMIT 500',
          ),
          draft: config(1),
          history: rows('SELECT id,created FROM revisions WHERE draft=0 ORDER BY id DESC'),
          settlementLog: rows('SELECT * FROM settlement_log ORDER BY id DESC'),
          terms: rows('SELECT * FROM terms ORDER BY id DESC'),
          sync: one('SELECT * FROM sync ORDER BY id DESC LIMIT 1'),
        }
      : {}),
  }
}
// 상품을 보류할 때 브랜드에게 보여 주는 사유
column('products', 'review_note', "TEXT DEFAULT ''")
// 1이면 승인된 상품의 공개 내용을 브랜드가 고쳐 편집숍에서 내려간 상태(관리자 확인 대기)
column('products', 'edited', 'INTEGER DEFAULT 0')
/** 크리에이터·에이전시가 직접 고치거나 지울 수 있는 편성 상태 */
const partnerEditable = ['방송 예정', '하이라이트']
const terms = z.object({
  cost: amount,
  price: amount.positive(),
  rate: z.coerce.number().min(0).max(100),
})
function newTerms(sku: number, b: Row) {
  const t = terms.parse(b)
  run('INSERT INTO terms(sku,cost,price,rate) VALUES(?,?,?,?)', sku, t.cost, t.price, t.rate)
}
/** 방송과 함께 없어지는 결제 전 청구를 지우고, 청구 알림을 받은 브랜드에게 취소를 알립니다. */
function dropUnpaid(live: number, why: string) {
  for (const g of rows("SELECT id FROM charges WHERE live=? AND status='결제 대기'", live)) {
    chargeNotice(g.id, 'charge_refund', '취소(' + why + ')')
    run('DELETE FROM charges WHERE id=?', g.id)
  }
}
export function change(u: Row, action: string, b: Row) {
  const admin = u.role === 'admin'
  const needAdmin = () => check(admin)
  const owner = (product: unknown) =>
    check(
      admin ||
        (u.role === 'brand' &&
          one('SELECT 1 FROM products WHERE id=? AND brand=?', id.parse(product), u.id)),
    )
  const key = () => id.parse(b.id)
  const campaign = () => {
    const c = one('SELECT * FROM campaigns WHERE id=?', id.parse(b.campaign))
    check(c && (admin || c.creator === u.id))
    return c
  }
  function checkAvailability(creator: number, live: number) {
    const other = one(
      "SELECT 1 FROM lives l JOIN campaigns c ON c.id=l.campaign WHERE c.creator=? AND l.status='방송 중' AND l.visible=1 AND l.id!=?",
      creator,
      live,
    )
    valid(!other, '현재 방송을 종료한 뒤 시작해 주세요.')
  }
  // Authorize both the existing and destination campaigns on edits.
  function broadcastCampaign(value: unknown) {
    const c = one(
      'SELECT c.*,u.agency FROM campaigns c JOIN users u ON u.id=c.creator WHERE c.id=?',
      id.parse(value),
    )
    check(
      c &&
        (admin ||
          (u.role === 'creator' && c.creator === u.id) ||
          (u.role === 'agency' && c.agency === u.id)),
    )
    return c
  }
  const extra = accountChange(u, action, b) ?? partnerChange(u, action, b) ?? capChange(u, action, b) ?? growthChange(u, action, b) ?? matchChange(u, action, b) ?? billingChange(u, action, b) ?? feeChange(u, action, b) ?? openChange(u, action, b) ?? taxChange(u, action, b) ?? noticeChange(u, action, b)
  if (extra) return extra
  switch (action) {
    case 'profile': {
      // Only an explicit empty string restores the assigned character.
      const custom = image.parse(b.custom === undefined ? u.custom ?? '' : b.custom)
      const [name, bio] = [str.max(40).parse(b.name), maybe.parse(b.bio)]
      const before = one('SELECT name,bio,custom,visible FROM users WHERE id=?', u.id)!
      // 바뀐 내용이 없으면 쇼룸 공개 상태를 건드리지 않습니다.
      if (before.name === name && (before.bio || '') === bio && (before.custom || '') === custom) break
      valid(!custom || /^\/(uploads\/[a-f0-9]+|img\/a([1-9]|[1-4]\d|50))\.webp$/.test(custom))
      run(
        "UPDATE users SET name=?,bio=?,custom=?,visible=CASE WHEN role IN ('brand','creator') THEN 0 ELSE visible END WHERE id=?",
        name,
        bio,
        custom,
        u.id,
      )
      if (before.visible && ['brand', 'creator'].includes(u.role)) todo('people', '쇼룸 공개 검토', `${name}님이 프로필을 수정해 쇼룸에서 잠시 내려갔습니다. 확인한 뒤 다시 공개해 주세요.`)
      break
    }
    case 'request': {
      needAdmin()
      const r = one('SELECT * FROM requests WHERE id=?', key())
      check(r)
      const status = z
        .enum(
          r.kind === '문의'
            ? ['접수', '검토', '답변 완료']
            : ['접수', '검토', '보완 요청', '승인', '보류'],
        )
        .parse(b.status)
      // 에이전시가 등록한 크리에이터는 본인이 링크로 동의해야 심사할 수 있습니다.
      valid(r.status !== '동의 대기', '크리에이터 본인의 동의를 기다리는 신청입니다. 계정 전달 링크를 다시 보내 주세요.')
      if (r.status === '승인' && status === '승인') break
      if (r.kind !== '문의' && status === '승인') {
        valid(r.uid, '신청자가 로그인으로 신청을 연결해야 합니다.')
        const person = one('SELECT role FROM users WHERE id=?', r.uid)
        valid(person?.role === 'guest' || person?.role === r.kind, '기존 권한과 일치하지 않습니다.')
        run('UPDATE users SET role=? WHERE id=?', r.kind, r.uid)
        // 같은 사람이 여러 번 낸 신청은 하나만 승인하고 나머지는 정리합니다(할 일에 계속 남지 않게).
        run(
          "UPDATE requests SET status='보류',note='다른 신청으로 가입이 승인되었습니다.' WHERE uid=? AND id<>? AND kind<>'문의' AND status IN ('접수','검토','보완 요청')",
          r.uid,
          r.id,
        )
        // MCN·에이전시는 승인과 함께 추천 코드와 가입 링크가 자동으로 생깁니다.
        if (r.kind === 'agency')
          run('UPDATE users SET code=? WHERE id=? AND code IS NULL', newCode(), r.uid)
        // 추천 코드로 신청한 크리에이터는 승인과 함께 해당 MCN·에이전시 소속이 됩니다.
        const detail = JSON.parse(r.detail)
        if (r.kind === 'creator') registerHandle(r.uid, detail.handle)
        const referral = r.kind === 'creator' ? Number(detail.agencyId) || 0 : 0
        if (referral && one("SELECT 1 FROM users WHERE id=? AND role='agency'", referral)) {
          const current = one('SELECT agency FROM users WHERE id=?', r.uid)?.agency
          valid(!current || current === referral, '이미 다른 에이전시 소속인 크리에이터입니다.')
          const how = detail.via === 'agency' ? '직접 등록' : '추천 가입'
          run('UPDATE users SET agency=? WHERE id=? AND agency IS NULL', referral, r.uid)
          run(
            'INSERT INTO invites(agency,creator,status) VALUES(?,?,?) ON CONFLICT(agency,creator) DO UPDATE SET status=excluded.status',
            referral,
            r.uid,
            how,
          )
          run(
            "UPDATE invites SET status='다른 곳 소속' WHERE creator=? AND status='초대' AND agency<>?",
            r.uid,
            referral,
          )
        }
      }
      valid(r.status !== '승인' || status === '승인', '승인된 내역은 변경할 수 없습니다.')
      if (r.kind !== '문의' && status === '승인' && r.status !== '승인') notify(r.uid, 'approved')
      // 보완 요청·보류 사유는 신청자의 승인 대기 화면에 보입니다. 안내를 보내지 않으면 기존 내용을 유지합니다.
      run('UPDATE requests SET status=?,note=? WHERE id=?', status, b.note === undefined ? r.note || '' : maybe.parse(b.note).slice(0, 300), key())
      break
    }
    case 'publish':
    case 'save':
    case 'restore': {
      needAdmin()
      const data =
        action === 'restore'
          ? one('SELECT settings FROM revisions WHERE draft=0 AND id=?', key())?.settings
          : JSON.stringify(configSchema.parse(b.config))
      valid(data)
      run('DELETE FROM revisions WHERE draft=1')
      run('INSERT INTO revisions(settings,draft) VALUES(?,?)', data, Number(action === 'save'))
      break
    }
    case 'brand': {
      needAdmin()
      const before = one("SELECT visible FROM users WHERE id=? AND role IN ('brand','creator')", key())
      check(before, '쇼룸에 공개할 브랜드나 크리에이터를 선택해 주세요.', 400)
      run('UPDATE users SET visible=? WHERE id=?', b.visible ? 1 : 0, key())
      if (!!before.visible !== !!b.visible) notify(key(), 'showroom', { 결과: b.visible ? '공개' : '비공개' })
      break
    }
    case 'invite': {
      const agency = admin ? id.parse(b.agency) : u.id
      check((admin || u.role === 'agency') && one("SELECT 1 FROM users WHERE id=? AND role='agency'", agency))
      // 화면과 같은 기준: 쇼룸에 공개된 무소속 크리에이터만 초대합니다.
      const c = one(
        "SELECT id FROM users WHERE id=? AND role='creator' AND agency IS NULL AND visible=1",
        key(),
      )
      valid(c, '쇼룸에 공개된 무소속 크리에이터만 초대할 수 있습니다.')
      // 소속이 해제되거나 다른 곳에 있던 크리에이터는 무소속이 되면 다시 초대할 수 있습니다.
      valid(
        !one("SELECT 1 FROM invites WHERE agency=? AND creator=? AND status IN ('초대','거절','동의 대기','승인 대기')", agency, key()),
        '이미 초대 내역이 있습니다.',
      )
      run("INSERT INTO invites(agency,creator) VALUES(?,?) ON CONFLICT(agency,creator) DO UPDATE SET status='초대'", agency, key())
      notify(key(), 'invite', { 소속사: one('SELECT name FROM users WHERE id=?', agency)?.name })
      break
    }
    case 'join': {
      check(u.role === 'creator' && !u.agency)
      const i = one("SELECT * FROM invites WHERE id=? AND creator=? AND status='초대'", key(), u.id)
      check(i)
      // 직속이나 다른 MCN과 맺은 소속 계약이 있으면 정산 주체가 둘이 되므로 먼저 정리합니다.
      valid(
        !one("SELECT 1 FROM agency_links WHERE creator=? AND agency<>? AND status IN ('승인 대기','연결')", u.id, i.agency),
        '진행 중인 다른 소속 계약이 있습니다. 소속 계약 메뉴에서 해지하거나 취소한 뒤 수락해 주세요.',
      )
      run('UPDATE users SET agency=? WHERE id=?', i.agency, u.id)
      run("UPDATE invites SET status='수락' WHERE id=?", key())
      notify(i.agency, 'invite_result', { 셀러: u.name, 결과: '수락' })
      // 한 곳에 소속되면 다른 MCN의 대기 중인 초대는 마감합니다.
      run(
        "UPDATE invites SET status='다른 곳 소속' WHERE creator=? AND status='초대' AND id<>?",
        u.id,
        key(),
      )
      break
    }
    case 'inviteDecline': {
      check(u.role === 'creator')
      const i = one("SELECT * FROM invites WHERE id=? AND creator=? AND status='초대'", key(), u.id)
      check(i, '대기 중인 초대만 거절할 수 있습니다.', 400)
      run("UPDATE invites SET status='거절' WHERE id=?", key())
      notify(i.agency, 'invite_result', { 셀러: u.name, 결과: '거절' })
      break
    }
    case 'agencyCode': {
      needAdmin()
      check(one("SELECT 1 FROM users WHERE id=? AND role='agency'", key()), 'MCN·에이전시 계정을 선택해 주세요.', 400)
      const typed = maybe.parse(b.code).toUpperCase()
      valid(!typed || /^[A-Z0-9]{4,12}$/.test(typed), '추천 코드는 영문 대문자와 숫자 4~12자로 입력해 주세요.')
      const code = typed || newCode()
      valid(!one('SELECT 1 FROM users WHERE code=? AND id<>?', code, key()), '이미 다른 곳에서 쓰는 추천 코드입니다.')
      run('UPDATE users SET code=? WHERE id=?', code, key())
      break
    }
    case 'cancelInvite': {
      check(admin || u.role === 'agency')
      // 거절된 초대는 관리자가 기록을 지우면 소속사가 다시 초대할 수 있습니다.
      const i = one("SELECT id FROM invites WHERE id=? AND ((agency=? AND status='초대') OR (?=1 AND status IN ('초대','거절')))", key(), u.id, Number(admin))
      valid(i, '대기 중인 초대만 취소할 수 있습니다.')
      run('DELETE FROM invites WHERE id=?', key())
      break
    }
    case 'scope': {
      needAdmin()
      const grants = z
        .array(z.enum(['상품', '재고', '주문', '배송', '정산', '제휴']))
        .parse(b.grants)
      run(
        'INSERT INTO shop_scopes(shop,market,grants) VALUES(?,?,?) ON CONFLICT(shop) DO UPDATE SET market=excluded.market,grants=excluded.grants,updated=CURRENT_TIMESTAMP',
        key(),
        'KR',
        grants.join(','),
      )
      break
    }
    case 'shop':
      needAdmin()
      run(
        'INSERT INTO shops(name,external,brand) VALUES(?,?,?)',
        str.parse(b.name),
        str.parse(b.external),
        id.parse(b.brand),
      )
      break
    case 'product': {
      check(admin || u.role === 'brand')
      const brand = admin ? id.parse(b.brand) : u.id
      const shop = admin ? id.parse(b.shop || 1) : 1
      check(
        one("SELECT 1 FROM users WHERE role='brand' AND id=?", brand) &&
          one('SELECT 1 FROM shops WHERE id=? AND (brand IS NULL OR brand=?)', shop, brand),
      )
      const product = run(
        'INSERT INTO products(shop,brand,name,image,link,external,info) VALUES(?,?,?,?,?,?,?)',
        shop,
        brand,
        str.parse(b.name),
        image.parse(b.image),
        tik.parse(b.link),
        maybe.parse(b.external) || null,
        str.parse(b.info),
      )
      run('INSERT INTO evidence VALUES(?,?)', product, maybe.parse(b.evidence))
      // 브랜드가 상품을 제공할 때 고르는 정산 방식(커미션형 / 고정비+커미션형 / 고정비형)과 분야
      const price = pricingOf(b)
      run('UPDATE products SET pricing=?,fixed_fee=?,category=? WHERE id=?', price.pricing, price.fixed_fee, maybe.parse(b.category).slice(0, 20), product)
      if (!admin) todo('products', '새 상품 검토', `${u.name} 브랜드가 ${str.parse(b.name)} 상품을 제안했습니다.`)
      break
    }
    case 'productEdit': {
      // 상품 기본 정보 수정. 브랜드가 공개 내용을 바꾸면 관리자가 다시 확인할 때까지 편집숍에서만 내리고, 진행 중인 제휴·주문은 그대로 둡니다.
      const p = one('SELECT * FROM products WHERE id=?', key())
      check(p && (admin || (u.role === 'brand' && p.brand === u.id)))
      const f = {
        name: str.parse(b.name),
        info: str.parse(b.info),
        image: image.parse(b.image ?? p.image),
        link: tik.parse(b.link ?? p.link ?? ''),
        // 외부 ID는 주문 자료를 맞추는 기준이라 승인된 뒤에는 관리자만 바꿉니다.
        external: admin || p.status !== '승인' ? maybe.parse(b.external ?? p.external ?? '') || null : p.external,
      }
      const changed = (['name', 'info', 'image', 'link', 'external'] as const).some((k) => (f[k] ?? '') !== (p[k] ?? ''))
      const evidence = maybe.parse(b.evidence ?? one('SELECT description FROM evidence WHERE product=?', p.id)?.description ?? '')
      const proof = evidence !== (one('SELECT description FROM evidence WHERE product=?', p.id)?.description ?? '')
      run('UPDATE products SET name=?,info=?,image=?,link=?,external=? WHERE id=?', f.name, f.info, f.image, f.link, f.external, p.id)
      run('INSERT INTO evidence VALUES(?,?) ON CONFLICT(product) DO UPDATE SET description=excluded.description', p.id, evidence)
      if (!admin && (changed || proof)) {
        if (changed) run('UPDATE products SET visible=0,edited=? WHERE id=?', p.status === '승인' ? 1 : 0, p.id)
        // 보류된 상품은 고쳐서 내면 다시 검토를 받습니다.
        if (p.status === '보류') run("UPDATE products SET status='검토' WHERE id=?", p.id)
        todo('products', '수정한 상품 검토', `${u.name} 브랜드가 ${f.name} 상품 정보를 고쳤습니다.${changed && p.visible ? ' 편집숍에서 잠시 내려갔으니 확인 후 다시 공개해 주세요.' : ''}`)
      }
      break
    }
    case 'review': {
      needAdmin()
      const p = one('SELECT * FROM products WHERE id=?', key())
      check(p, '상품을 찾을 수 없습니다.', 404)
      const status = z.enum(['검토', '승인', '보류']).parse(b.status)
      const note = status === '승인' ? '' : maybe.parse(b.review_note ?? '').slice(0, 300)
      run('UPDATE products SET status=?,visible=?,review_note=?,edited=0 WHERE id=?', status, b.visible ? 1 : 0, note, p.id)
      if (p.status !== status && status !== '검토') notify(p.brand, 'product_result', { 상품: p.name, 결과: status, 메모: note ? '사유: ' + note : '' })
      else if (status === '승인' && !p.visible && b.visible) notify(p.brand, 'product_result', { 상품: p.name, 결과: '편집숍 공개', 메모: '' })
      break
    }
    case 'sku':
      needAdmin()
      newTerms(
        run(
          'INSERT INTO skus(product,name,stock,external) VALUES(?,?,?,?)',
          id.parse(b.product),
          str.parse(b.name),
          amount.parse(b.stock),
          maybe.parse(b.external) || null,
        ),
        b,
      )
      break
    case 'terms':
      needAdmin()
      newTerms(key(), b)
      break
    case 'stock':
      owner(one('SELECT product FROM skus WHERE id=?', key())?.product)
      run('UPDATE skus SET stock=? WHERE id=?', amount.parse(b.stock), key())
      break
    case 'offer': {
      needAdmin()
      check(
        one(
          "SELECT 1 FROM products p JOIN current_skus s ON s.product=p.id WHERE p.status='승인' AND p.id=?",
          key(),
        ) && one("SELECT 1 FROM users WHERE role='creator' AND left_at IS NULL AND id=?", id.parse(b.creator)),
        '승인 및 SKU 설정 후 제안해 주세요.',
        400,
      )
      const exists = one('SELECT * FROM campaigns WHERE product=? AND creator=?', key(), id.parse(b.creator))
      valid(
        !exists || campaignStatus(exists) !== '종료',
        exists?.tap
          ? '이 크리에이터와는 끝난 TAP 제휴가 있습니다. TAP 캠페인에서 상품·참여 상태나 기간을 바꾸면 다시 연결됩니다.'
          : `이 크리에이터와는 ${exists?.declined ? '거절된' : '끝난'} 제휴가 있습니다. 지정 제휴의 제휴 조건 변경에서 '제휴 종료'를 해제하고 기간을 고치면 다시 시작됩니다.`,
      )
      valid(!exists, '이미 같은 상품으로 제휴 중인 크리에이터입니다.')
      affiliateOk(Number(b.creator))
      const cid = run(
        'INSERT INTO campaigns(product,creator,pricing,fixed_fee) SELECT ?,?,pricing,fixed_fee FROM products WHERE id=?',
        key(),
        b.creator,
        key(),
      )
      // 수수료율·기간·형식·샘플 조건을 함께 받으면 바로 저장합니다.
      if (b.rate || b.starts || b.ends || b.format || b.sample_rule)
        partnerChange(u, 'offerTerms', { ...b, id: cid, format: b.format || '영상+LIVE', sample_rule: b.sample_rule || '무료 샘플' })
      notify(id.parse(b.creator), 'offer', { 상품: one('SELECT name FROM products WHERE id=?', key())?.name })
      break
    }
    case 'accept': {
      const c = campaign()
      check(c.creator === u.id)
      valid(campaignStatus(c) !== '종료', '종료된 제휴는 수락할 수 없습니다.')
      if (!c.accepted) affiliateOk(c.creator)
      run('UPDATE campaigns SET accepted=1 WHERE id=?', b.campaign)
      if (!c.accepted) campaignNotice(c.id, ['brand'], 'offer_accepted', {})
      break
    }
    case 'offerDecline': {
      // 지정 제휴 제안 거절. TAP 제휴는 TAP 캠페인 참여 단계에서 정합니다.
      const c = campaign()
      check(c.creator === u.id)
      valid(!c.tap && !c.accepted && campaignStatus(c) !== '종료', '아직 수락하지 않은 지정 제휴 제안만 거절할 수 있습니다.')
      run('UPDATE campaigns SET closed=1,declined=1 WHERE id=?', c.id)
      const vars = { 메모: maybe.parse(b.note) }
      campaignNotice(c.id, ['brand'], 'offer_declined', vars)
      notifyAdmins('offer_declined', { ...vars, 상품: one('SELECT name FROM products WHERE id=?', c.product)?.name, 셀러: u.name })
      break
    }
    case 'confirm':
      needAdmin()
      run('UPDATE campaigns SET confirmed=? WHERE id=?', b.confirmed ? 1 : 0, key())
      break
    case 'training': {
      const c = campaign()
      valid(c.accepted)
      // 샘플 단계는 'sample' 작업에서 바꿉니다. 여기서는 같은 값이거나 예전 3단계 값만 받습니다.
      run(
        'UPDATE campaigns SET sample=?,lesson=? WHERE id=?',
        b.sample === undefined || (!admin && b.sample === c.sample) ? c.sample : (needAdmin(), z.enum(sampleSteps).parse(b.sample)),
        z.enum(['교육 전', '교육 중', '교육 완료', '리허설 완료']).parse(b.lesson),
        c.id,
      )
      break
    }
    case 'commercePost': {
      const c = broadcastCampaign(b.campaign)
      valid(c.accepted, '수락된 제휴 상품을 선택해 주세요.')
      valid(campaignStatus(c) !== '종료', '끝난 제휴에는 숏폼을 새로 등록할 수 없습니다. 진행 중인 제휴를 선택해 주세요.')
      const raw = str.parse(b.post)
      const post =
        raw.match(
          /^https:\/\/(?:www\.|m\.)?tiktok\.com\/@[\w.]+\/video\/(\d{10,24})\/?(?:\?.*)?$/,
        )?.[1] || raw
      valid(
        /^\d{10,24}$/.test(post),
        'TikTok 동영상 전체 주소 또는 게시물 숫자 ID를 입력해 주세요.',
      )
      valid(!one('SELECT 1 FROM lives WHERE post=?', post), '이미 연결된 게시물입니다.')
      run(
        "INSERT INTO lives(campaign,title,at,status,image,link,post,visible,priority,test) VALUES(?,?,datetime('now','+9 hours'),'하이라이트','','',?,?,1,?)",
        c.id,
        str.parse(b.title),
        post,
        admin && b.visible ? 1 : 0,
        demo ? 1 : 0,
      )
      if (!admin) todo('live', '숏폼 커머스 공개', `${u.name}님이 ${str.parse(b.title)} 숏폼을 등록했습니다.`)
      break
    }
    case 'onAir': {
      const live = one('SELECT * FROM lives WHERE id=?', key())
      check(live)
      const c = broadcastCampaign(live.campaign)
      const status = z.enum(['방송 중', '종료']).parse(b.status)
      if (status === '방송 중') {
        valid(live.visible && c.accepted, '관리자가 공개한 제휴 방송을 선택해 주세요.')
        valid(campaignStatus(c) === '진행', '진행 중인 제휴만 방송을 시작할 수 있습니다.')
        valid(['방송 예정', '방송 중'].includes(live.status), '예정된 방송을 선택해 주세요.')
        // 고정비 방송은 브랜드 승인과 살아 있는 청구가 있어야 시작할 수 있습니다(청구 없이 방송되는 일 방지).
        if (fixedLive(c))
          valid(
            live.brand_ok === 1 && one(`SELECT 1 FROM charges WHERE live=? AND ${ACTIVE}`, live.id),
            '브랜드가 승인하고 고정비가 청구된 방송만 시작할 수 있습니다. 라이브·숏폼에서 승인 상태를 확인해 주세요.',
          )
        const source = one('SELECT stream FROM live_streams WHERE live=?', live.id)
        const link = b.link ? liveURL(b.link) : ''
        valid(
          link || (source && permittedStream(source.stream)),
          '틱톡 LIVE 주소나 승인된 HLS 주소가 필요합니다.',
        )
        checkAvailability(c.creator, live.id)
        run(
          "UPDATE lives SET status=?,link=?,at=CASE WHEN status='방송 예정' THEN datetime('now','+9 hours') ELSE at END WHERE id=?",
          status,
          link,
          live.id,
        )
      } else {
        valid(live.status === '방송 중', '방송 중인 편성만 종료할 수 있습니다.')
        run('UPDATE lives SET status=? WHERE id=?', status, live.id)
      }
      break
    }
    case 'live': {
      const c = broadcastCampaign(b.campaign)
      valid(c.accepted, '수락한 제휴만 편성할 수 있습니다.')
      const l = z
        .object({
          title: str,
          at: str
            .regex(/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d)?$/)
            // 2027-13-45처럼 없는 날짜는 환불 규칙 계산을 망가뜨리므로 막습니다.
            .refine((s) => z.iso.date().safeParse(s.slice(0, 10)).success && z.iso.time().safeParse(s.slice(11)).success, '방송 날짜와 시각을 확인해 주세요.'),
          // 노쇼는 편성 정리에서만 붙입니다. 이미 노쇼인 기록의 제목 등을 고칠 때는 그대로 둘 수 있습니다.
          status: z.enum(b.id && one("SELECT 1 FROM lives WHERE id=? AND status='노쇼'", key()) ? [...statuses, '노쇼'] : statuses),
          image,
          link: tik,
          post: z
            .string()
            .regex(/^([0-9]{10,24})?$/)
            .default(''),
          priority: amount,
        })
        .parse(b)
      // Only administrators mark a broadcast live or ended; partners submit plans and highlights.
      if (!admin && l.status !== '방송 중')
        valid(
          ['방송 예정', '하이라이트'].includes(l.status),
          '방송 예정 또는 하이라이트로만 등록할 수 있습니다.',
        )
      if (l.status === '방송 예정') {
        // 끝난 제휴나 제휴 종료일 뒤로는 편성할 수 없습니다(열 수 없는 방송이 청구·공개되는 일 방지).
        valid(
          campaignStatus(c) !== '종료' && !(c.ends && c.ends < l.at.slice(0, 10)),
          c.ends ? `제휴 기간(${c.ends}까지) 안의 날짜로 편성해 주세요. 끝난 제휴에는 편성할 수 없습니다.` : '끝난 제휴에는 편성할 수 없습니다.',
        )
        // 크리에이터·에이전시는 새 일정이나 바꾼 일정을 지난 시각으로 낼 수 없습니다.
        if (!admin && (!b.id || one('SELECT at FROM lives WHERE id=?', key())?.at !== l.at))
          valid(!livePast(l.at), '이미 지난 시각으로는 편성할 수 없습니다. 방송 일정을 확인해 주세요.')
      }
      valid(
        !l.post || !one("SELECT 1 FROM lives WHERE post=? AND id<>?", l.post, b.id ? key() : 0),
        '이미 다른 방송·숏폼에 연결된 게시물입니다.',
      )
      const stream = z
        .string()
        .trim()
        .max(1500)
        .optional()
        .parse(b.stream ?? undefined)
      if (stream) {
        needAdmin()
        valid(
          permittedStream(stream),
          '허용된 송출 도메인의 공개 HTTPS .m3u8 주소만 입력해 주세요. 쿼리나 비밀키는 입력할 수 없습니다.',
        )
      }
      if (l.status === '방송 중') {
        needAdmin()
        valid(campaignStatus(c) === '진행', '진행 중인 제휴만 방송을 시작할 수 있습니다.')
        const source =
          stream ??
          (b.id ? one('SELECT stream FROM live_streams WHERE live=?', key())?.stream : null)
        valid(
          l.link || (source && permittedStream(source)),
          '틱톡 LIVE 주소나 승인된 HLS 주소가 필요합니다.',
        )
        if (b.visible) checkAvailability(c.creator, b.id ? key() : 0)
      }
      const fields = [
        c.id,
        l.title,
        l.at,
        l.status,
        l.image,
        l.link ? liveURL(l.link) : '',
        l.post,
        admin && b.visible ? 1 : 0,
        admin ? l.priority : 1,
        demo || b.test ? 1 : 0,
      ]
      let liveId: number
      // 고정비 제휴는 관리자가 편성한 방송도 브랜드(또는 관리자의 승인 처리)가 일정을 승인해야 청구됩니다(사용자 결정 2026-12-17).
      const fixed = fixedLive(c, l.status)
      let pending = false
      let original: Row | undefined
      if (b.id) {
        liveId = key()
        original = one('SELECT campaign,visible,status,at,brand_ok FROM lives WHERE id=?', key())
        check(original && (admin || !original.visible))
        // 끝났거나 노쇼로 정리된 기록을 크리에이터가 다시 예정으로 되살리지 못하게 합니다.
        valid(admin || partnerEditable.includes(original.status), '이미 진행했거나 정리된 방송은 고칠 수 없습니다. 새 편성을 등록해 주세요.')
        broadcastCampaign(original.campaign)
        // 편성 정리와 같은 기준: 승인·청구되지 않은 고정비 방송은 수정 화면에서도 종료로 바꿀 수 없습니다.
        if (fixed && l.status === '종료' && ['방송 예정', '방송 중'].includes(original.status)) {
          valid(original.status === '방송 중' || livePast(l.at), '방송 일정이 지난 뒤에 종료로 바꿀 수 있습니다.')
          valid(
            original.brand_ok === 1 && one(`SELECT 1 FROM charges WHERE live=? AND ${ACTIVE}`, liveId),
            '승인·청구되지 않은 고정비 방송은 종료로 처리할 수 없습니다. 노쇼로 처리하거나 삭제해 주세요.',
          )
        }
        if (admin && original.campaign !== c.id) {
          // 관리자가 다른 제휴로 옮기면 새 제휴의 브랜드 승인을 다시 받습니다.
          run('UPDATE lives SET brand_ok=0 WHERE id=?', liveId)
          pending = !!fixed
        } else if (
          fixed &&
          ((original.status === '하이라이트' && l.status !== '하이라이트') ||
            (['방송 예정', '방송 중'].includes(l.status) &&
              (original.status === '노쇼' ||
                (original.status === '종료' && !one(`SELECT 1 FROM charges WHERE live=? AND ${ACTIVE}`, liveId)))))
        ) {
          // 노쇼로 정리한 방송, 승인이 필요 없던 하이라이트, 청구 없이 끝난 방송을 다시 편성하면 이전 승인을 쓰지 않고 브랜드 승인부터 받습니다.
          run('UPDATE lives SET brand_ok=0 WHERE id=?', liveId)
          pending = ['방송 예정', '방송 중'].includes(l.status)
        } else if (!admin && (original.campaign !== c.id || original.at !== l.at)) {
          // 청구된 방송의 일정은 크리에이터가 바꿀 수 없습니다(환불 규칙이 방송일 기준). 청구 전이면 다시 승인을 받습니다.
          valid(
            !one(`SELECT 1 FROM charges WHERE live=? AND ${ACTIVE} AND status<>'환불 완료'`, liveId),
            '고정비가 청구된 방송은 일정·제휴를 바꿀 수 없습니다. 브랜드나 관리자에게 변경을 요청해 주세요.',
          )
          run('UPDATE lives SET brand_ok=0 WHERE id=?', liveId)
          pending = !!fixed
        } else if (admin && original.brand_ok === -1 && original.at !== l.at) {
          // 관리자가 반려·청구 취소된 일정을 새 날짜로 고치면 브랜드 승인을 다시 요청합니다.
          run('UPDATE lives SET brand_ok=0 WHERE id=?', liveId)
          pending = !!fixed
        } else if (!admin && original.brand_ok === -1) {
          // 반려된 일정을 고쳐 다시 내면 승인 대기로 돌아갑니다.
          run('UPDATE lives SET brand_ok=0 WHERE id=?', liveId)
          pending = !!fixed
        }
        if (original.campaign !== c.id || (l.status === '하이라이트' && original.status !== l.status)) {
          // 결제 전에는 기존 청구를 정리하고 새 편성으로 다시 계산한다. 완료 내역은 원래 제휴에 보존한다.
          valid(
            !one("SELECT 1 FROM charges WHERE live=? AND status NOT IN ('결제 대기','취소','환불 완료')", liveId),
            '결제 중이거나 결제된 방송입니다. 제휴 또는 하이라이트로 변경하기 전에 청구 내역을 확인해 주세요.',
          )
          dropUnpaid(liveId, '방송 변경')
          run('UPDATE charges SET live=NULL WHERE live=?', liveId)
        }
        run(
          'UPDATE lives SET campaign=?,title=?,at=?,status=?,image=?,link=?,post=?,visible=?,priority=?,test=? WHERE id=?',
          ...fields,
          key(),
        )
      } else {
        liveId = run(
          'INSERT INTO lives(campaign,title,at,status,image,link,post,visible,priority,test,brand_ok) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
          ...fields,
          admin && !fixed ? 1 : 0,
        )
        pending = !!fixed
      }
      if (fixed) {
        // 승인되지 않았거나 청구가 취소된 고정비 방송은 공개·방송 중으로 둘 수 없습니다.
        const now = one('SELECT brand_ok FROM lives WHERE id=?', liveId)!
        valid(!(admin && b.visible) || now.brand_ok === 1, '브랜드가 일정을 승인한 뒤 공개할 수 있습니다. 승인 전에는 비공개로 저장해 주세요.')
        valid(l.status !== '방송 중' || now.brand_ok === 1, '브랜드가 승인하고 고정비가 청구된 방송만 방송 중으로 바꿀 수 있습니다.')
      }
      // 종료로 정리하거나 하이라이트로 남긴 기록은 승인할 수 없으므로 예정 방송만 요청합니다.
      if (pending && l.status === '방송 예정') {
        const info = one('SELECT p.brand,p.name,u.name person,c.tap FROM campaigns c JOIN products p ON p.id=c.product JOIN users u ON u.id=c.creator WHERE c.id=?', c.id)
        notify(info?.brand, 'live_approval', { 셀러: info?.tap ? 'TAP 참여 셀러' : info?.person, 상품: info?.name, 일정: l.at.replace('T', ' ').slice(0, 16) })
      }
      // 고정비가 있는 제휴는 방송 편성 시 청구서를 만듭니다.
      liveCharge(liveId)
      const when = l.at.replace('T', ' ').slice(0, 16)
      if (admin && l.status === '방송 예정') {
        // 관리자가 방송을 공개하거나 날짜를 옮기면 크리에이터·소속사(날짜 변경은 브랜드도)에게 알립니다.
        const moved = !!original && original.campaign === c.id && String(original.at).replace('T', ' ').slice(0, 16) !== when
        if (moved) campaignNotice(c.id, ['creator', 'brand'], 'live_result', { 일정: when, 결과: '변경', 메모: '관리자가 방송 일정을 바꿨습니다. 새 일정을 확인해 주세요.' })
        else if (b.visible && !original?.visible) campaignNotice(c.id, ['creator'], 'live_result', { 일정: when, 결과: '공개', 메모: '방송을 시작하면 라이브·숏폼 메뉴에서 LIVE 링크를 입력해 주세요.' })
      } else if (!admin && !original && !fixed) todo('live', '새 방송 편성 공개', `${u.name}님이 ${l.title} 편성을 등록했습니다${l.status === '방송 예정' ? ` (${when})` : ''}.`)
      if (admin && stream !== undefined) {
        if (stream)
          run(
            'INSERT INTO live_streams(live,stream) VALUES(?,?) ON CONFLICT(live) DO UPDATE SET stream=excluded.stream',
            liveId,
            stream,
          )
        else run('DELETE FROM live_streams WHERE live=?', liveId)
      }
      break
    }
    case 'order': {
      needAdmin()
      const c = campaign(),
        ext = str.parse(b.external)
      valid(c.accepted && c.confirmed, '제휴 수락 및 Shop 확인이 필요합니다.')
      valid(campaignStatus(c) !== '종료', '끝난 제휴에는 새 주문을 등록할 수 없습니다. 제휴가 끝나기 전에 들어온 주문은 주문 자료 업로드(CSV)에 주문일을 넣어 올려 주세요.')
      const p = one('SELECT * FROM products WHERE id=?', c.product)!
      if (one('SELECT id FROM orders WHERE external=? AND shop=?', ext, p.shop))
        return { duplicate: true }
      const oid = run(
        'INSERT INTO orders(shop,external,source) VALUES(?,?,?)',
        p.shop,
        ext,
        demo ? '시연' : '수동',
      )
      for (const line of z
        .array(z.object({ sku: id, qty: id.max(9999) }))
        .min(1)
        .max(50)
        .parse(b.lines || [b])) {
        const s = one('SELECT * FROM current_skus WHERE id=? AND product=?', line.sku, c.product)
        check(s, '선택한 제휴 상품의 옵션이 아닙니다. 옵션을 다시 선택해 주세요.', 400)
        valid(s.stock >= line.qty, '재고가 부족합니다. 현재 재고 ' + s.stock + '개')
        run('UPDATE skus SET stock=stock-? WHERE id=?', line.qty, s.id)
        const item = run(
          'INSERT INTO items(oid,sku,terms,campaign,qty,rate) VALUES(?,?,?,?,?,?)',
          oid,
          s.id,
          s.term,
          c.id,
          line.qty,
          c.rate ?? s.rate,
        )
        // 콘텐츠 유형(영상·LIVE·쇼케이스)과 그때의 소속 계약 관리 수수료율을 남깁니다.
        stampItem(item, String(b.channel || ''))
      }
      break
    }
    case 'shipping': {
      needAdmin()
      const item = one('SELECT * FROM items WHERE id=?', key())
      check(item)
      const transitions: Record<string, string[]> = {
        주문: ['배송 중', '취소'],
        '배송 중': ['배송 완료', '반품'],
        '배송 완료': ['반품'],
      }
      if (item.status === b.status) break
      valid(transitions[item.status]?.includes(b.status), '주문 상태를 확인해 주세요.')
      if (['반품', '취소'].includes(b.status))
        run('UPDATE skus SET stock=stock+? WHERE id=?', item.qty, item.sku)
      if (item.actual != null)
        run(
          'INSERT INTO settlement_log(item,amount,method) VALUES(?,?,?)',
          item.id,
          -item.actual,
          item.payment + ' 반품 차감',
        )
      run(
        'UPDATE items SET status=?,tracking=?,actual=NULL,payment=NULL WHERE id=?',
        b.status,
        maybe.parse(b.tracking) || item.tracking,
        key(),
      )
      break
    }
    case 'settle': {
      needAdmin()
      const item = one(
        "SELECT * FROM items WHERE id=? AND status='배송 완료' AND actual IS NULL",
        key(),
      )
      valid(item, '배송 완료 후 한 번만 확정할 수 있습니다.')
      run(
        'UPDATE items SET payment=?,actual=? WHERE id=?',
        z.enum(['플랫폼', '별도 계약']).parse(b.payment),
        amount.parse(b.actual),
        key(),
      )
      run(
        'INSERT INTO settlement_log(item,amount,method) VALUES(?,?,?)',
        key(),
        amount.parse(b.actual),
        b.payment,
      )
      break
    }
    // Deletion is allowed only while nothing depends on the row; otherwise hold or hide it instead.
    case 'removeProduct': {
      const p = one('SELECT * FROM products WHERE id=?', key())
      check(p && (admin || (u.role === 'brand' && p.brand === u.id && p.status === '검토')))
      valid(
        !one('SELECT 1 FROM campaigns WHERE product=?', p.id) &&
          !one('SELECT 1 FROM items i JOIN skus s ON s.id=i.sku WHERE s.product=?', p.id),
        '제휴나 주문이 있는 상품은 삭제할 수 없습니다. 보류 또는 비공개로 바꿔 주세요.',
      )
      // 심사 중이거나 승인된 TAP 상품만 막습니다. 반려됐거나 끝난 캠페인의 기록은 상품과 함께 지웁니다.
      valid(
        !one(
          `SELECT 1 FROM tap_products x JOIN tap_campaigns t ON t.id=x.campaign WHERE x.product=? AND x.status<>'반려'
           AND t.status<>'종료' AND (coalesce(t.ends,'')='' OR t.ends>=date('now','+9 hours'))`,
          p.id,
        ),
        admin
          ? '진행 중인 TAP 캠페인에 등록된 상품입니다. 파트너 캠페인에서 심사 결과를 반려로 바꾼 뒤 삭제해 주세요.'
          : '진행 중인 TAP 캠페인에 등록된 상품입니다. 문의하기로 관리자에게 캠페인 상품 반려를 요청한 뒤 삭제해 주세요.',
      )
      run('DELETE FROM tap_products WHERE product=?', p.id)
      run('DELETE FROM sample_rules WHERE product=?', p.id)
      run('DELETE FROM terms WHERE sku IN (SELECT id FROM skus WHERE product=?)', p.id)
      run('DELETE FROM skus WHERE product=?', p.id)
      run('DELETE FROM evidence WHERE product=?', p.id)
      run('DELETE FROM products WHERE id=?', p.id)
      break
    }
    case 'removeSku': {
      needAdmin()
      check(one('SELECT 1 FROM skus WHERE id=?', key()))
      valid(
        !one('SELECT 1 FROM items WHERE sku=?', key()),
        '주문이 있는 옵션은 삭제할 수 없습니다. 재고를 0으로 바꿔 주세요.',
      )
      run('DELETE FROM terms WHERE sku=?', key())
      run('DELETE FROM skus WHERE id=?', key())
      break
    }
    case 'removeShop': {
      needAdmin()
      check(one('SELECT 1 FROM shops WHERE id=?', key()))
      valid(
        !one('SELECT 1 FROM products WHERE shop=?', key()) &&
          !one('SELECT 1 FROM orders WHERE shop=?', key()),
        '상품이나 주문이 연결된 상점은 삭제할 수 없습니다.',
      )
      run('DELETE FROM shop_scopes WHERE shop=?', key())
      run('DELETE FROM shops WHERE id=?', key())
      break
    }
    case 'removeCampaign': {
      needAdmin()
      check(one('SELECT 1 FROM campaigns WHERE id=?', key()))
      valid(
        !one('SELECT 1 FROM lives WHERE campaign=?', key()) &&
          !one('SELECT 1 FROM items WHERE campaign=?', key()),
        '방송이나 주문이 있는 제휴는 삭제할 수 없습니다.',
      )
      valid(!one('SELECT 1 FROM charges WHERE campaign=?', key()), '고정비 청구 이력이 있는 제휴는 삭제할 수 없습니다. 종료로 바꿔 주세요.')
      run('DELETE FROM briefs WHERE campaign=?', key())
      run('DELETE FROM campaigns WHERE id=?', key())
      break
    }
    case 'removeLive': {
      const live = one('SELECT * FROM lives WHERE id=?', key())
      check(live)
      broadcastCampaign(live.campaign)
      check(admin || !live.visible, '관리자가 공개한 편성은 관리자에게 삭제를 요청해 주세요.')
      valid(admin || partnerEditable.includes(live.status), '이미 진행했거나 정리된 방송 기록은 관리자만 삭제할 수 있습니다.')
      valid(live.status !== '방송 중', '방송을 종료한 뒤 삭제해 주세요.')
      // 취소 수수료가 남은 방송(부분 환불·환불 없음)은 그 금액이 정산 명세서에 쓰이므로 기록을 지우지 않습니다.
      valid(
        !one("SELECT 1 FROM charges WHERE live=? AND (status='부분 환불' OR (status='결제 완료' AND cancelled_at IS NOT NULL))", live.id),
        '취소 수수료가 정산에 남아 있는 방송이라 기록을 삭제할 수 없습니다. 더 처리할 일은 없으며, 비공개로 두면 공개 화면에는 나오지 않습니다.',
      )
      // 결제가 진행된 고정비 청구가 있으면 먼저 취소·환불합니다. 결제 전 청구는 방송과 함께 지우고, 취소·환불 이력은 남깁니다.
      valid(
        !one("SELECT 1 FROM charges WHERE live=? AND status NOT IN ('결제 대기','취소','환불 완료')", live.id),
        '결제가 진행된 고정비 청구가 있는 방송입니다. 고정비 청구·결제에서 취소·환불한 뒤 삭제해 주세요.',
      )
      dropUnpaid(live.id, '방송 삭제')
      run('UPDATE charges SET live=NULL WHERE live=?', live.id)
      run('DELETE FROM live_streams WHERE live=?', live.id)
      run('DELETE FROM lives WHERE id=?', live.id)
      break
    }
    case 'retry': {
      needAdmin()
      const scopes = one("SELECT count(*) n FROM shop_scopes WHERE grants<>''")!.n
      run(
        'INSERT INTO sync(status) VALUES(?)',
        (scopes ? '권한 기록 ' + scopes + '개 상점' : '승인 대기') +
          ' · Shop API 미연결, 기존 자료 유지',
      )
      break
    }
    default:
      check(false, '지원하지 않는 작업입니다.', 404)
  }
  return { ok: true }
}
