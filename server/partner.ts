// TSP·TAP·지정 제휴 1단계: TikTok Shop API 키 없이 운영 자료를 관리합니다.
// 필드 이름은 TikTok Shop Partner Center 문서의 개념(샵 위임, 지정 제휴, 파트너 캠페인, 제휴 주문)에 맞춰
// 2단계에서 API 호출로 바꾸기만 하면 되도록 둡니다.
import { z } from 'zod'
import { rateLimit } from 'express-rate-limit'
import type { Express } from 'express'
import { column, db, dev, one, rows, run, transaction } from './db.ts'
import { check } from './commerce.ts'
import { normalizeHandle } from './tiktok.ts'
import { channelOf, importCap, stampItem } from './cap.ts'
import { afterSample } from './growth.ts'
import { campaignNotice, notify, notifyAdmins, todo } from './notify.ts'
import { pricings, pricingOf, repriceLives } from './billing.ts'
import { shopApiStatus } from './tiktokShop.ts'
import type { Row } from '../web/src/catalog.ts'

transaction(() => {
  // 샵 위임(TSP): 브랜드가 Seller Center에서 승인 링크로 위임. 최대 1년, 만료 시 재승인.
  column('shops', 'region', "TEXT DEFAULT 'KR'")
  column('shops', 'auth_status', "TEXT DEFAULT '대기'")
  column('shops', 'auth_expires', 'TEXT')
  column('shops', 'memo', "TEXT DEFAULT ''")
  // 지정 제휴(Target Collaboration) 조건과 샘플 진행
  column('campaigns', 'rate', 'REAL')
  // 크리에이터가 제안을 거절한 제휴(closed=1과 함께 기록). 관리자가 다시 열면 0으로 돌립니다.
  column('campaigns', 'declined', 'INTEGER DEFAULT 0')
  column('campaigns', 'starts', 'TEXT')
  column('campaigns', 'ends', 'TEXT')
  column('campaigns', 'format', "TEXT DEFAULT '영상+LIVE'")
  column('campaigns', 'sample_rule', "TEXT DEFAULT '무료 샘플'")
  column('campaigns', 'closed', 'INTEGER DEFAULT 0')
  column('campaigns', 'tracking', "TEXT DEFAULT ''")
  column('campaigns', 'content', "TEXT DEFAULT ''")
  column('campaigns', 'tap', 'INTEGER')
  // 판매 항목마다 그때의 수수료율을 남깁니다. 나중에 제휴 조건을 바꿔도 지난 주문 계산은 그대로입니다.
  column('items', 'rate', 'REAL')
  // 크리에이터의 TikTok Shop 제휴 자격(쇼케이스·팔로워·우리 앱 승인)
  column('tiktok_accounts', 'affiliate', "TEXT DEFAULT '확인 전'")
  column('tiktok_accounts', 'showcase', 'INTEGER DEFAULT 0')
  column('tiktok_accounts', 'followers', 'INTEGER')
  // 크리에이터·에이전시가 직접 고친 팔로워 수는 최고 관리자가 확인하기 전까지 자동 승인(오픈 제휴·샘플)에 쓰지 않습니다.
  column('tiktok_accounts', 'followers_checked', 'INTEGER DEFAULT 1')
  column('tiktok_accounts', 'authorized', 'INTEGER DEFAULT 0')
  db.exec(`CREATE TABLE IF NOT EXISTS contracts(id INTEGER PRIMARY KEY,brand INTEGER REFERENCES users,title TEXT,scope TEXT,fee_type TEXT,fee REAL,starts TEXT,ends TEXT,status TEXT DEFAULT '협의',memo TEXT DEFAULT '',created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS tap_campaigns(id INTEGER PRIMARY KEY,name TEXT,starts TEXT,ends TEXT,share REAL,status TEXT DEFAULT '모집',memo TEXT DEFAULT '',created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS tap_products(id INTEGER PRIMARY KEY,campaign INTEGER REFERENCES tap_campaigns,product INTEGER REFERENCES products,rate REAL,samples INTEGER DEFAULT 0,status TEXT DEFAULT '심사',UNIQUE(campaign,product));
CREATE TABLE IF NOT EXISTS tap_creators(campaign INTEGER REFERENCES tap_campaigns,creator INTEGER REFERENCES users,added TEXT DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(campaign,creator));
CREATE TABLE IF NOT EXISTS imports(id INTEGER PRIMARY KEY,uid INTEGER REFERENCES users,name TEXT,total INTEGER,added INTEGER,updated INTEGER,skipped INTEGER,created TEXT DEFAULT CURRENT_TIMESTAMP);`)

  // TAP 참여 상태: 참여(확정) / 동의 대기(관리자·MCN이 넣어 크리에이터 동의 필요) / 신청(크리에이터 직접 신청, 관리자 승인 필요)
  column('tap_creators', 'status', "TEXT DEFAULT '참여'")
  column('tap_creators', 'by', 'INTEGER')
  // TikTok 연동 준비: 2단계에서 Partner Center API가 돌려주는 ID와 마지막 동기화 시각을 담습니다.
  column('tap_campaigns', 'external', "TEXT DEFAULT ''")
  column('tap_campaigns', 'synced', 'TEXT')
  column('tap_products', 'external', "TEXT DEFAULT ''")
  // 승인된 상품의 조건 변경 요청(심사 뒤 rate·samples에 반영). 비어 있으면 요청 없음.
  column('tap_products', 'next_rate', 'REAL')
  column('tap_products', 'next_samples', 'INTEGER')
  column('shops', 'synced', 'TEXT')
  // 주문일을 CSV에서 받은 주문인지(아니면 업로드한 날로 기록된 주문: 나중에 주문일이 있는 파일로 보정)
  column('orders', 'dated', 'INTEGER DEFAULT 0')
  // 기존 제휴를 한 번만 보정한다. 재시작 때마다 나중에 변경한 상품 조건을 덮어쓰지 않는다.
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY,applied TEXT DEFAULT CURRENT_TIMESTAMP)')
  if (!one("SELECT 1 FROM schema_migrations WHERE name='tap_pricing_v1'")) {
    run(`UPDATE campaigns SET pricing=(SELECT pricing FROM products WHERE id=campaigns.product),fixed_fee=(SELECT fixed_fee FROM products WHERE id=campaigns.product)
         WHERE tap IS NOT NULL AND coalesce(pricing,'커미션형')='커미션형' AND (SELECT pricing FROM products WHERE id=campaigns.product)<>'커미션형'`)
    run("INSERT INTO schema_migrations(name) VALUES('tap_pricing_v1')")
  }
})

export const shopStatuses = ['대기', '활성', '만료', '취소'] as const
export const contractStatuses = ['협의', '진행', '종료'] as const
export const sampleSteps = ['준비', '신청', '승인', '발송', '수령', '콘텐츠 제출', '반려'] as const
export const formats = ['영상', 'LIVE', '영상+LIVE'] as const
export const sampleRules = ['무료 샘플', '첫 판매 시 환급', '샘플 없음'] as const
export const tapStatuses = ['모집', '진행', '종료'] as const

function valid(test: unknown, msg = '입력값을 확인해 주세요.'): asserts test {
  check(test, msg, 400)
}
const id = z.coerce.number().int().positive().max(1e9)
const str = z.string().trim().min(1).max(500)
const maybe = z.string().trim().max(1000).default('')
const date = z.union([z.iso.date(), z.literal('')]).default('')
const rate = z.coerce.number().min(1, '수수료율은 1~80%입니다.').max(80, '수수료율은 1~80%입니다.')
const optionalRate = z.union([z.literal(''), z.null(), z.undefined()]).transform(() => null).or(rate).optional().transform((v) => v ?? null)
const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)

/** 크리에이터가 받는 TAP 수수료율 = 상품 총수수료율 × 크리에이터 몫 */
const tapRate = (total: number, share: number) => Math.round(total * share) / 100
/** 종료했거나 종료일이 지난 TAP 캠페인. 새 상품·크리에이터를 받지 않습니다. */
const tapOver = (t: Row) => t.status === '종료' || (!!t.ends && t.ends < today())
/** TAP 캠페인에 승인된 상품과 참여 크리에이터를 사이트 제휴(campaigns)로 이어 줍니다. 주문·샘플·방송이 같은 흐름을 탑니다. 이미 수락한 제휴의 조건이 바뀌면 알립니다. */
function syncTap(campaign: number) {
  const before = rows('SELECT * FROM campaigns WHERE tap=? AND accepted=1', campaign)
  linkTap(campaign)
  for (const c of before) {
    const now = one('SELECT * FROM campaigns WHERE id=?', c.id)
    if (!now) continue
    const [was, is] = [campaignStatus(c) === '종료', campaignStatus(now) === '종료']
    if (was !== is) campaignNotice(c.id, ['creator'], 'offer_changed', { 결과: is ? '종료' : '재개', 메모: is ? 'TAP 캠페인 또는 상품 참여가 끝났습니다. 예정된 방송은 내려갑니다.' : '' })
    else if (!is && ['rate', 'starts', 'ends'].some((k) => (c[k] ?? '') !== (now[k] ?? '')))
      campaignNotice(c.id, ['creator'], 'offer_changed', { 결과: '조건 변경', 메모: '바뀐 TAP 조건을 확인해 주세요.' })
  }
}
function linkTap(campaign: number) {
  const t = one('SELECT * FROM tap_campaigns WHERE id=?', campaign)
  if (!t) return
  // 주문·방송 이력은 남기고, 참여 또는 상품 승인이 끝난 연결 제휴만 닫는다.
  run(`UPDATE campaigns SET closed=1 WHERE tap=? AND (
    ?='종료' OR NOT EXISTS(SELECT 1 FROM tap_products tp WHERE tp.campaign=campaigns.tap AND tp.product=campaigns.product AND tp.status='승인')
    OR NOT EXISTS(SELECT 1 FROM tap_creators tc WHERE tc.campaign=campaigns.tap AND tc.creator=campaigns.creator AND tc.status='참여'))`, campaign, t.status)
  if (t.status === '종료') return
  for (const p of rows("SELECT * FROM tap_products WHERE campaign=? AND status='승인'", campaign))
    for (const c of rows("SELECT creator FROM tap_creators WHERE campaign=? AND status='참여'", campaign)) {
      // 같은 상품·크리에이터의 제휴는 하나뿐입니다(제휴 표의 고유 조건).
      // 끝난 제휴(다른 TAP·지정 제휴)는 이 캠페인 조건으로 새로 시작하고, 진행 중인 다른 제휴가 있으면 건드리지 않습니다(tapConflicts로 안내).
      const old = one('SELECT * FROM campaigns WHERE product=? AND creator=?', p.product, c.creator)
      // 종료일이 지난 캠페인은 이미 연결된 제휴의 날짜만 맞추고, 새 제휴를 만들거나 끝난 제휴를 덮어쓰지 않습니다.
      if (tapOver(t) && old?.tap !== campaign) continue
      if (old && old.tap !== campaign) {
        if (campaignStatus(old) !== '종료') continue
        run(
          `UPDATE campaigns SET tap=?,rate=?,starts=?,ends=?,sample_rule=?,pricing=(SELECT pricing FROM products WHERE id=?),fixed_fee=(SELECT fixed_fee FROM products WHERE id=?),
           closed=0,accepted=0,confirmed=0,declined=0,sample='준비',lesson='교육 전',sample_note='',content_review='',review_note='',review_checks='',content='',tracking='',origin='',live_limit=NULL WHERE id=?`,
          campaign, tapRate(p.rate, t.share), t.starts || null, t.ends || null, p.samples ? '무료 샘플' : '샘플 없음', p.product, p.product, old.id,
        )
        repriceLives(old.id, undefined, !!(old.pricing && old.pricing !== '커미션형' && old.fixed_fee))
        continue
      }
      run(
        // 상품의 정산 방식(커미션형 / 고정비+커미션형 / 고정비형)과 고정비도 함께 이어 받습니다.
        `INSERT INTO campaigns(product,creator,rate,starts,ends,tap,sample_rule,pricing,fixed_fee)
         SELECT ?,?,?,?,?,?,?,pricing,fixed_fee FROM products WHERE id=?
         ON CONFLICT(product,creator) DO UPDATE SET rate=excluded.rate,starts=excluded.starts,ends=excluded.ends,closed=0 WHERE campaigns.tap=excluded.tap`,
        p.product,
        c.creator,
        tapRate(p.rate, t.share),
        t.starts || null,
        t.ends || null,
        campaign,
        p.samples ? '무료 샘플' : '샘플 없음',
        p.product,
      )
    }
}
/** 제휴 상태: 제안 → 수락 → 진행 → 종료 */
export function campaignStatus(c: Row) {
  if (c.closed || (c.ends && c.ends < today())) return '종료'
  if (!c.accepted) return '제안'
  if (c.starts && c.starts > today()) return '수락'
  return '진행'
}

export function partnerData(u: Row) {
  const admin = u.role === 'admin',
    brand = u.role === 'brand',
    agency = u.role === 'agency',
    creator = u.role === 'creator'
  const mine = agency ? 'SELECT id FROM users WHERE agency=?' : 'SELECT ?'
  const tapScope = admin
    ? '1'
    : brand
      ? "t.status<>'종료' OR t.id IN (SELECT campaign FROM tap_products tp JOIN products p ON p.id=tp.product WHERE p.brand=?)"
      : agency
        ? "t.status<>'종료' OR t.id IN (SELECT campaign FROM tap_creators WHERE creator IN (" + mine + '))'
        : // 크리에이터는 모집·진행 중인 캠페인에 직접 참여를 신청할 수 있습니다.
          "t.status<>'종료' OR t.id IN (SELECT campaign FROM tap_creators WHERE creator=?)"
  return {
    shops:
      admin || brand
        ? rows(
            'SELECT s.*,u.name brandName,g.grants,g.updated FROM shops s LEFT JOIN users u ON u.id=s.brand LEFT JOIN shop_scopes g ON g.shop=s.id WHERE ' +
              (admin ? '1' : 's.brand=?') +
              ' ORDER BY s.id',
            ...(admin ? [] : [u.id]),
          ).map((s): Row => s.auth_status === '활성' && s.auth_expires && s.auth_expires < today()
            ? { ...s, auth_status: '만료' } : s)
        : [],
    contracts:
      admin || brand
        ? rows(
            'SELECT k.*,u.name brandName FROM contracts k JOIN users u ON u.id=k.brand WHERE ' + (admin ? '1' : 'k.brand=?') + ' ORDER BY k.id DESC',
            ...(admin ? [] : [u.id]),
          )
        : [],
    tap: rows(
      `SELECT t.*,(SELECT count(*) FROM tap_creators WHERE campaign=t.id AND status='참여') creators,(SELECT count(*) FROM tap_products WHERE campaign=t.id AND status='승인') products
       FROM tap_campaigns t WHERE ${tapScope} ORDER BY t.id DESC`,
      ...(admin ? [] : [u.id]),
    ),
    tapProducts: rows(
      `SELECT tp.*,p.name,p.brand,b.name brandName,t.share FROM tap_products tp JOIN products p ON p.id=tp.product JOIN users b ON b.id=p.brand JOIN tap_campaigns t ON t.id=tp.campaign
       WHERE ${admin ? '1' : brand ? 'p.brand=?' : "tp.status='승인' AND t.status<>'종료'"}`,
      ...(brand ? [u.id] : []),
    ).map((x): Row => {
      // 심사 중인 조건 변경은 관리자와 그 브랜드만 봅니다.
      if (!admin && !brand) for (const k of ['next_rate', 'next_samples']) delete x[k]
      return x
    }),
    // 브랜드는 파트너 캠페인에서 상품별 성과만 보고 크리에이터 명단은 보지 않습니다(TikTok 파트너 캠페인과 같은 기준).
    tapCreators:
      admin || agency || creator
        ? rows(
            `SELECT tc.*,u.name,u.agency FROM tap_creators tc JOIN users u ON u.id=tc.creator ${admin ? '' : 'WHERE tc.creator IN (' + mine + ')'}`,
            ...(admin ? [] : [u.id]),
          )
        : [],
    // TAP 참여가 확정됐지만 같은 상품의 다른 제휴가 진행 중이라 TAP 조건으로 연결되지 않은 경우(기존 제휴 조건으로 판매)
    tapConflicts:
      admin || agency || creator
        ? rows(
            `SELECT tc.campaign,tc.creator,tp.product,p.name productName,c.id existing,coalesce(c.origin,'') origin,c.tap existingTap FROM tap_creators tc
             JOIN tap_products tp ON tp.campaign=tc.campaign AND tp.status='승인' JOIN products p ON p.id=tp.product
             JOIN campaigns c ON c.product=tp.product AND c.creator=tc.creator AND coalesce(c.tap,0)<>tc.campaign
             WHERE tc.status='참여' ${admin ? '' : 'AND tc.creator IN (' + mine + ')'}`,
            ...(admin ? [] : [u.id]),
          )
        : [],
    // 크리에이터 TikTok 계정과 TikTok Shop 제휴 자격
    accounts:
      admin || agency || creator
        ? rows(
            `SELECT t.uid,t.handle,t.verified,t.affiliate,t.showcase,t.followers,t.followers_checked,t.authorized,t.updated,u.name,u.agency,
              EXISTS(SELECT 1 FROM identities i WHERE i.uid=t.uid AND i.provider='tiktok') linked
             FROM tiktok_accounts t JOIN users u ON u.id=t.uid WHERE ${admin ? "u.role<>'left'" : 't.uid IN (' + mine + ')'} ORDER BY u.name`,
            ...(admin ? [] : [u.id]),
          )
        : [],
    shopApi: admin ? shopApiStatus() : null,
    imports: admin ? rows('SELECT m.*,u.name person FROM imports m JOIN users u ON u.id=m.uid ORDER BY m.id DESC LIMIT 30') : [],
    expiring: admin || brand
      ? rows(
          `SELECT id,name,auth_expires FROM shops WHERE auth_status='활성' AND auth_expires IS NOT NULL AND auth_expires<>'' AND auth_expires<=date('now','+9 hours','+15 days') ${admin ? '' : 'AND brand=?'}`,
          ...(admin ? [] : [u.id]),
        )
      : [],
  }
}

/** TikTok Shop 제휴 자격이 없다고 확인된 크리에이터는 신청·참여 요청·동의·승인 모두 막습니다. */
export const affiliateOk = (creator: number) =>
  valid(one('SELECT affiliate FROM tiktok_accounts WHERE uid=?', creator)?.affiliate !== '자격 없음', 'TikTok Shop 제휴 자격이 없다고 확인된 크리에이터입니다. 틱톡 인증·제휴 자격에서 자격을 확인한 뒤 진행해 주세요.')

/** 대시보드 POST /api/action/:action 중 TSP·TAP 작업. 처리하지 않으면 undefined. */
export function partnerChange(u: Row, action: string, b: Row): Row | undefined {
  const admin = u.role === 'admin'
  const needAdmin = () => check(admin)
  const key = () => id.parse(b.id)
  // 소속 크리에이터인지(에이전시) 또는 본인인지(크리에이터)
  const manages = (creator: number) =>
    admin ||
    (u.role === 'creator' && creator === u.id) ||
    (u.role === 'agency' && !!one('SELECT 1 FROM users WHERE id=? AND agency=?', creator, u.id))
  switch (action) {
    case 'shopAuth': {
      needAdmin()
      check(one('SELECT 1 FROM shops WHERE id=?', key()))
      const f = z
        .object({
          name: str.max(80),
          external: maybe,
          brand: z.union([z.literal(''), id]).default(''),
          region: z.enum(['KR', 'US', 'SEA', 'JP', '기타']).default('KR'),
          auth_status: z.enum(shopStatuses),
          auth_expires: date,
          memo: maybe,
        })
        .parse(b)
      if (f.brand) valid(one("SELECT 1 FROM users WHERE id=? AND role='brand'", f.brand), '브랜드를 선택해 주세요.')
      if (f.auth_status === '활성') {
        const limit = one("SELECT date('now','+9 hours','+1 year') day")!.day
        valid(f.auth_expires >= today() && f.auth_expires <= limit, '활성 위임의 만료일은 오늘부터 1년 이내여야 합니다.')
      }
      run(
        'UPDATE shops SET name=?,external=?,brand=?,region=?,auth_status=?,auth_expires=?,memo=? WHERE id=?',
        f.name,
        f.external || null,
        f.brand || null,
        f.region,
        f.auth_status,
        f.auth_expires || null,
        f.memo,
        key(),
      )
      return { ok: true }
    }
    case 'contract': {
      needAdmin()
      const f = z
        .object({
          brand: id,
          title: str.max(80),
          scope: str,
          fee_type: z.enum(['매출 비율', '월 정액', '건당']),
          fee: z.coerce.number().min(0).max(1e10),
          starts: date,
          ends: date,
          status: z.enum(contractStatuses),
          memo: maybe,
        })
        .parse(b)
      valid(one("SELECT 1 FROM users WHERE id=? AND role='brand'", f.brand), '브랜드를 선택해 주세요.')
      valid(!f.starts || !f.ends || f.starts <= f.ends, '종료일이 시작일보다 빠릅니다.')
      const values = [f.brand, f.title, f.scope, f.fee_type, f.fee, f.starts, f.ends, f.status, f.memo]
      if (b.id) {
        check(one('SELECT 1 FROM contracts WHERE id=?', key()))
        run('UPDATE contracts SET brand=?,title=?,scope=?,fee_type=?,fee=?,starts=?,ends=?,status=?,memo=? WHERE id=?', ...values, key())
      } else run('INSERT INTO contracts(brand,title,scope,fee_type,fee,starts,ends,status,memo) VALUES(?,?,?,?,?,?,?,?,?)', ...values)
      return { ok: true }
    }
    case 'removeContract':
      needAdmin()
      run('DELETE FROM contracts WHERE id=?', key())
      return { ok: true }
    case 'offerTerms': {
      // 지정 제휴 조건: 수수료율(1~80%), 기간, 콘텐츠 형식, 샘플 조건
      needAdmin()
      const c = one('SELECT * FROM campaigns WHERE id=?', key())
      check(c)
      const f = z
        .object({ rate: optionalRate, starts: date, ends: date, format: z.enum(formats), sample_rule: z.enum(sampleRules) })
        .parse(b)
      valid(!f.starts || !f.ends || f.starts <= f.ends, '종료일이 시작일보다 빠릅니다.')
      run(
        'UPDATE campaigns SET rate=?,starts=?,ends=?,format=?,sample_rule=?,closed=? WHERE id=?',
        f.rate,
        f.starts || null,
        f.ends || null,
        f.format,
        f.sample_rule,
        b.closed ? 1 : 0,
        c.id,
      )
      // 정산 방식을 함께 보내면 이 제휴에만 적용합니다(상품 기본값 덮어쓰기).
      if (b.pricing && (pricings as readonly string[]).includes(b.pricing)) {
        const price = pricingOf(b)
        run('UPDATE campaigns SET pricing=?,fixed_fee=? WHERE id=?', price.pricing, price.fixed_fee, c.id)
      }
      if (!b.closed) run('UPDATE campaigns SET declined=0 WHERE id=?', c.id)
      repriceLives(c.id, u.id, !!(c.pricing && c.pricing !== '커미션형' && c.fixed_fee))
      // 이미 수락한 제휴의 조건이 바뀌거나 종료·재개되면 크리에이터(소속사 포함)와 브랜드에게 알립니다.
      const now = one('SELECT * FROM campaigns WHERE id=?', c.id)!
      const changed = (k: string) => (c[k] ?? '') !== (now[k] ?? '')
      if (changed('closed')) campaignNotice(c.id, ['creator', 'brand'], 'offer_changed', { 결과: now.closed ? '종료' : '재개', 메모: now.closed ? '예정된 방송은 내려가고 청구는 규칙대로 정리됩니다.' : '' })
      else if (c.accepted && ['rate', 'starts', 'ends', 'format', 'sample_rule', 'pricing', 'fixed_fee'].some(changed))
        campaignNotice(c.id, ['creator', 'brand'], 'offer_changed', { 결과: '조건 변경', 메모: '바뀐 조건을 확인해 주세요.' })
      return { ok: true }
    }
    case 'shipSample': {
      const c = one('SELECT c.*,p.brand FROM campaigns c JOIN products p ON p.id=c.product WHERE c.id=?', id.parse(b.campaign))
      check(c && u.role === 'brand' && c.brand === u.id && !c.tap)
      valid(c.accepted && c.sample === '승인' && c.sample_rule !== '샘플 없음' && campaignStatus(c) !== '종료', '승인된 샘플만 발송할 수 있습니다.')
      const tracking = z.string().trim().min(1).max(100).parse(b.tracking)
      run("UPDATE campaigns SET sample='발송',tracking=? WHERE id=?", tracking, c.id)
      campaignNotice(c.id, ['creator'], 'sample_update', { 결과: '샘플 발송', 메모: '송장 ' + tracking + ' · 받으면 샘플·교육·리허설 메뉴에서 수령 확인을 눌러 주세요.' })
      return { ok: true }
    }
    case 'sample': {
      const c = one('SELECT * FROM campaigns WHERE id=?', id.parse(b.campaign))
      check(c && manages(c.creator))
      valid(c.accepted, '제휴를 수락한 뒤 샘플을 진행할 수 있습니다.')
      valid(campaignStatus(c) !== '종료', '종료된 제휴의 샘플 단계는 변경할 수 없습니다.')
      const next = z.enum(sampleSteps).parse(b.status)
      // 크리에이터·소속 에이전시: 신청, 수령 확인, 콘텐츠 제출. 승인·발송·반려는 최고 관리자.
      const partnerSteps: Record<string, string[]> = { 준비: ['신청'], 반려: ['신청'], 발송: ['수령'], 수령: ['콘텐츠 제출'], '콘텐츠 제출': ['콘텐츠 제출'] }
      if (c.sample_rule === '샘플 없음') {
        partnerSteps.준비 = ['콘텐츠 제출']
        valid(next !== '신청', '샘플 없는 제휴는 콘텐츠를 바로 제출하세요.')
      }
      valid(admin || partnerSteps[c.sample]?.includes(next), '지금 단계에서 할 수 있는 처리가 아닙니다.')
      const content = maybe.parse(b.content)
      if (next === '콘텐츠 제출')
        valid(/^https:\/\/(www\.|m\.|vt\.|vm\.)?tiktok\.com\//.test(content), '제출할 TikTok 영상 주소를 입력해 주세요.')
      run(
        'UPDATE campaigns SET sample=?,tracking=CASE WHEN ?<>\'\' THEN ? ELSE tracking END,content=CASE WHEN ?<>\'\' THEN ? ELSE content END WHERE id=?',
        next,
        maybe.parse(b.tracking),
        maybe.parse(b.tracking),
        content,
        content,
        c.id,
      )
      afterSample(c.id, next)
      // 다음 단계를 맡은 쪽에 알립니다.
      const now = one('SELECT sample,sample_note FROM campaigns WHERE id=?', c.id)!
      if (!admin && now.sample === '신청')
        todo('training', '샘플 승인', `${one('SELECT name FROM users WHERE id=?', c.creator)?.name}님의 ${one('SELECT name FROM products WHERE id=?', c.product)?.name} 샘플 신청 · ${now.sample_note || '검토 필요'}`)
      if (now.sample === '승인' && (admin || next === '신청')) {
        campaignNotice(c.id, ['brand'], 'sample_update', { 결과: '샘플 승인 · 발송 필요', 메모: '샘플·교육·리허설 메뉴에서 송장 번호를 입력해 주세요.' }, u.id)
        campaignNotice(c.id, ['creator'], 'sample_update', { 결과: '샘플 승인', 메모: now.sample_note === '자동 승인' ? '자동 승인 기준을 충족했어요.' : '' }, u.id)
      } else if (next === '반려') campaignNotice(c.id, ['creator'], 'sample_update', { 결과: '샘플 반려', 메모: maybe.parse(b.reason) }, u.id)
      else if (next === '발송' && admin) campaignNotice(c.id, ['creator'], 'sample_update', { 결과: '샘플 발송', 메모: maybe.parse(b.tracking) }, u.id)
      else if (next === '콘텐츠 제출') campaignNotice(c.id, ['brand'], 'sample_update', { 결과: '콘텐츠 제출 · 검수 필요', 메모: content }, u.id)
      return { ok: true }
    }
    case 'tapCampaign': {
      needAdmin()
      const f = z
        .object({
          name: str.max(80),
          starts: date,
          ends: date,
          share: z.coerce.number().min(1).max(100),
          status: z.enum(tapStatuses),
          memo: maybe,
          // Partner Center 캠페인 ID(선택). 2단계 API 연동 때 이 값으로 맞춥니다.
          external: z.string().trim().max(64).regex(/^[\w-]*$/, 'TikTok 캠페인 ID는 영문·숫자만 입력해 주세요.').default(''),
        })
        .parse(b)
      valid(!f.starts || !f.ends || f.starts <= f.ends, '종료일이 시작일보다 빠릅니다.')
      const values = [f.name, f.starts, f.ends, f.share, f.status, f.memo, f.external]
      if (b.id) {
        check(one('SELECT 1 FROM tap_campaigns WHERE id=?', key()))
        run('UPDATE tap_campaigns SET name=?,starts=?,ends=?,share=?,status=?,memo=?,external=? WHERE id=?', ...values, key())
        syncTap(key())
      } else run('INSERT INTO tap_campaigns(name,starts,ends,share,status,memo,external) VALUES(?,?,?,?,?,?,?)', ...values)
      return { ok: true }
    }
    case 'tapProduct': {
      // 브랜드(자기 상품) 또는 관리자가 TAP 캠페인에 상품을 등록합니다. 총수수료율은 브랜드가 정합니다.
      check(admin || u.role === 'brand')
      const campaign = one("SELECT * FROM tap_campaigns WHERE id=? AND status<>'종료'", id.parse(b.campaign))
      valid(campaign && !tapOver(campaign), '모집 중이거나 진행 중인 캠페인을 선택해 주세요.')
      const p = one(
        "SELECT p.* FROM products p WHERE p.id=? AND p.status='승인' AND EXISTS(SELECT 1 FROM skus WHERE product=p.id)",
        id.parse(b.product),
      )
      valid(p && (admin || p.brand === u.id), '승인되고 옵션이 등록된 내 상품만 등록할 수 있습니다.')
      const [nextRate, nextSamples] = [rate.parse(b.rate), z.coerce.number().int().min(0).max(100000).parse(b.samples || 0)]
      const registered = one('SELECT * FROM tap_products WHERE campaign=? AND product=?', campaign.id, p.id)
      if (!admin && registered?.status === '승인') {
        // 이미 승인된 상품의 조건 변경은 심사 뒤에 적용합니다. 심사하는 동안 연결된 제휴·방송·청구는 지금 조건으로 유지합니다.
        const same = registered.rate === nextRate && registered.samples === nextSamples
        valid(!same || registered.next_rate != null, '이미 같은 조건으로 승인된 상품입니다.')
        run('UPDATE tap_products SET next_rate=?,next_samples=? WHERE id=?', same ? null : nextRate, same ? null : nextSamples, registered.id)
        if (!same) todo('tap', 'TAP 상품 조건 변경 심사', `${u.name} 브랜드가 ${campaign.name} 캠페인의 ${p.name} 조건을 총수수료 ${registered.rate}% → ${nextRate}%, 샘플 ${registered.samples}개 → ${nextSamples}개로 바꿔 달라고 요청했습니다.`)
        return { ok: true, pending: !same }
      }
      run(
        `INSERT INTO tap_products(campaign,product,rate,samples,status,external) VALUES(?,?,?,?,?,?)
         ON CONFLICT(campaign,product) DO UPDATE SET rate=excluded.rate,samples=excluded.samples,status=excluded.status,next_rate=NULL,next_samples=NULL,external=CASE WHEN ?7 THEN excluded.external ELSE tap_products.external END`,
        campaign.id,
        p.id,
        nextRate,
        nextSamples,
        admin ? '승인' : '심사',
        // TikTok 캠페인 상품 ID는 관리자만 기록합니다(2단계 연동 대응).
        admin ? z.string().trim().max(64).regex(/^[\w-]*$/, 'TikTok 상품 ID는 영문·숫자만 입력해 주세요.').default('').parse(b.external ?? '') : '',
        admin ? 1 : 0,
      )
      if (!admin) todo('tap', 'TAP 상품 심사', `${u.name} 브랜드가 ${campaign.name} 캠페인에 ${p.name} 상품을 냈습니다.`)
      syncTap(campaign.id)
      return { ok: true }
    }
    case 'tapChangeReview': {
      // 관리자: 승인된 상품의 조건 변경 심사. 반려해도 지금 조건과 제휴는 그대로입니다.
      needAdmin()
      const tp = one('SELECT tp.*,p.brand,p.name,t.name campaignName FROM tap_products tp JOIN products p ON p.id=tp.product JOIN tap_campaigns t ON t.id=tp.campaign WHERE tp.id=?', key())
      valid(tp && tp.next_rate != null, '심사할 조건 변경이 없습니다.')
      const approve = b.approve !== false
      if (approve) {
        valid(!tapOver(one('SELECT * FROM tap_campaigns WHERE id=?', tp.campaign)!), '종료된 캠페인입니다. 캠페인 기간을 늘린 뒤 승인해 주세요.')
        run('UPDATE tap_products SET rate=next_rate,samples=next_samples,next_rate=NULL,next_samples=NULL WHERE id=?', tp.id)
        syncTap(tp.campaign)
      } else run('UPDATE tap_products SET next_rate=NULL,next_samples=NULL WHERE id=?', tp.id)
      notify(tp.brand, 'tap_product', { 상품: tp.name, 캠페인: tp.campaignName, 결과: approve ? '조건 변경 승인' : '조건 변경 반려(기존 조건 유지)' })
      return { ok: true }
    }
    case 'tapReview': {
      needAdmin()
      const tp = one('SELECT * FROM tap_products WHERE id=?', key())
      check(tp)
      valid(b.status !== '승인' || !tapOver(one('SELECT * FROM tap_campaigns WHERE id=?', tp.campaign)!), '종료된 캠페인입니다. 캠페인 기간을 늘린 뒤 승인해 주세요.')
      run('UPDATE tap_products SET status=?1,next_rate=CASE WHEN ?1=\'승인\' THEN next_rate END,next_samples=CASE WHEN ?1=\'승인\' THEN next_samples END WHERE id=?2', z.enum(['심사', '승인', '반려']).parse(b.status), tp.id)
      if (b.status !== tp.status && b.status !== '심사') {
        const p = one('SELECT brand,name FROM products WHERE id=?', tp.product)
        notify(p?.brand, 'tap_product', { 상품: p?.name, 캠페인: one('SELECT name FROM tap_campaigns WHERE id=?', tp.campaign)?.name, 결과: b.status })
      }
      syncTap(tp.campaign)
      return { ok: true }
    }
    case 'tapSync': {
      // 관리자: 참여·상품 승인 상태로 연결 제휴를 다시 맞춥니다(기존 제휴가 끝난 뒤 TAP 조건 적용).
      needAdmin()
      const t = one('SELECT id FROM tap_campaigns WHERE id=?', id.parse(b.campaign))
      valid(t, '캠페인을 찾을 수 없습니다.')
      syncTap(t.id)
      return { ok: true }
    }
    case 'tapJoin': {
      // 크리에이터 직접 참여 신청 → 최고 관리자 승인(tapCreatorDecide)
      check(u.role === 'creator')
      const campaign = one("SELECT * FROM tap_campaigns WHERE id=? AND status<>'종료'", id.parse(b.campaign))
      valid(campaign && !tapOver(campaign), '모집 중이거나 진행 중인 캠페인을 선택해 주세요.')
      const account = one('SELECT * FROM tiktok_accounts WHERE uid=? AND handle IS NOT NULL', u.id)
      valid(account, '먼저 TikTok 연동 메뉴에서 틱톡 아이디를 등록해 주세요.')
      // TikTok Shop 제휴 자격이 없다고 확인된 계정은 신청할 수 없습니다(확인 전이면 관리자가 승인할 때 자격을 봅니다).
      valid(account.affiliate !== '자격 없음', 'TikTok Shop 제휴 자격이 확인되지 않아 신청할 수 없습니다. TikTok 연동 메뉴에서 자격과 팔로워 수를 확인해 주세요.')
      valid(!one('SELECT 1 FROM tap_creators WHERE campaign=? AND creator=?', campaign.id, u.id), '이미 신청했거나 참여 중인 캠페인입니다.')
      run("INSERT INTO tap_creators(campaign,creator,status,by) VALUES(?,?,'신청',?)", campaign.id, u.id, u.id)
      notifyAdmins('tap_join', { 셀러: u.name, 캠페인: campaign.name })
      return { ok: true }
    }
    case 'tapCreatorDecide': {
      // 관리자: 직접 신청 승인·거절
      needAdmin()
      const tc = one("SELECT tc.*,t.name,t.status campaignStatus,t.ends FROM tap_creators tc JOIN tap_campaigns t ON t.id=tc.campaign WHERE tc.campaign=? AND tc.creator=? AND tc.status='신청'", id.parse(b.campaign), id.parse(b.creator))
      valid(tc, '처리할 참여 신청이 없습니다.')
      if (b.approve === false) run('DELETE FROM tap_creators WHERE campaign=? AND creator=?', tc.campaign, tc.creator)
      else {
        valid(!tapOver({ ...tc, status: tc.campaignStatus }), '종료된 캠페인입니다.')
        affiliateOk(tc.creator)
        run("UPDATE tap_creators SET status='참여' WHERE campaign=? AND creator=?", tc.campaign, tc.creator)
        syncTap(tc.campaign)
      }
      notify(tc.creator, 'tap_result', { 캠페인: tc.name, 결과: b.approve === false ? '거절' : '승인', 메모: b.approve === false ? '' : '제휴 메뉴에서 연결된 상품을 확인하고 수락해 주세요.' })
      return { ok: true }
    }
    case 'tapConsent': {
      // 크리에이터: 관리자·MCN이 넣은 참여 요청에 동의하거나 거절
      check(u.role === 'creator')
      const tc = one("SELECT tc.*,t.status campaignStatus,t.ends FROM tap_creators tc JOIN tap_campaigns t ON t.id=tc.campaign WHERE tc.campaign=? AND tc.creator=? AND tc.status='동의 대기'", id.parse(b.campaign), u.id)
      valid(tc, '동의를 기다리는 참여 요청이 없습니다.')
      if (b.accept === false) run('DELETE FROM tap_creators WHERE campaign=? AND creator=?', tc.campaign, u.id)
      else {
        valid(!tapOver({ ...tc, status: tc.campaignStatus }), '종료된 캠페인입니다.')
        affiliateOk(u.id)
        run("UPDATE tap_creators SET status='참여' WHERE campaign=? AND creator=?", tc.campaign, u.id)
        syncTap(tc.campaign)
      }
      // 참여를 요청한 관리자·MCN에게 결과를 알립니다(관리자가 요청했으면 관리자 전원).
      const vars = { 셀러: u.name, 캠페인: one('SELECT name FROM tap_campaigns WHERE id=?', tc.campaign)?.name, 결과: b.accept === false ? '거절' : '동의' }
      const by = tc.by && one('SELECT id,role FROM users WHERE id=?', tc.by)
      if (by?.role === 'agency') notify(by.id, 'tap_consent', vars)
      else notifyAdmins('tap_consent', vars)
      return { ok: true }
    }
    case 'tapCreator':
    case 'tapRemoveCreator': {
      const campaign = one('SELECT * FROM tap_campaigns WHERE id=?', id.parse(b.campaign))
      const creator = id.parse(b.creator)
      // 참여 취소는 크리에이터 본인도 할 수 있습니다.
      check(campaign && one("SELECT 1 FROM users WHERE id=? AND role='creator'", creator) && (admin || (u.role === 'agency' && manages(creator)) || (action === 'tapRemoveCreator' && u.role === 'creator' && creator === u.id)))
      if (action === 'tapRemoveCreator') {
        run('DELETE FROM tap_creators WHERE campaign=? AND creator=?', campaign.id, creator)
        // 진행하던 제휴가 함께 끝나므로 처리한 본인을 뺀 크리에이터·소속사에 알립니다.
        for (const c of rows('SELECT * FROM campaigns WHERE tap=? AND creator=? AND accepted=1', campaign.id, creator).filter((c) => campaignStatus(c) !== '종료'))
          campaignNotice(c.id, ['creator'], 'offer_changed', { 결과: '종료', 메모: 'TAP 캠페인 참여가 끝났습니다. 예정된 방송은 내려갑니다.' }, u.id)
        // 주문·방송이 없는 제휴만 정리합니다.
        const unused = 'tap=? AND creator=? AND id NOT IN (SELECT campaign FROM items) AND id NOT IN (SELECT campaign FROM lives) AND id NOT IN (SELECT campaign FROM charges)'
        run(`DELETE FROM briefs WHERE campaign IN (SELECT id FROM campaigns WHERE ${unused})`, campaign.id, creator)
        run(`DELETE FROM campaigns WHERE ${unused}`, campaign.id, creator)
        run('UPDATE campaigns SET closed=1 WHERE tap=? AND creator=?', campaign.id, creator)
      } else {
        valid(!tapOver(campaign), '종료된 캠페인입니다.')
        affiliateOk(creator)
        const before = one('SELECT status FROM tap_creators WHERE campaign=? AND creator=?', campaign.id, creator)
        if (before?.status === '신청' && admin) {
          // 크리에이터가 이미 신청한 경우 관리자가 넣으면 바로 참여로 확정합니다.
          run("UPDATE tap_creators SET status='참여' WHERE campaign=? AND creator=?", campaign.id, creator)
          syncTap(campaign.id)
          notify(creator, 'tap_result', { 캠페인: campaign.name, 결과: '승인', 메모: '제휴 메뉴에서 연결된 상품을 확인하고 수락해 주세요.' })
        } else if (!before) {
          // 관리자·MCN이 넣으면 크리에이터 동의 후 참여가 확정됩니다.
          run("INSERT INTO tap_creators(campaign,creator,status,by) VALUES(?,?,'동의 대기',?)", campaign.id, creator, u.id)
          notify(creator, 'tap_invite', { 캠페인: campaign.name, 요청: admin ? 'TikTok똑해' : u.name })
        }
      }
      return { ok: true }
    }
    case 'affiliate': {
      // 제휴 자격: 관리자는 전부, 크리에이터·에이전시는 팔로워 수와 쇼케이스 보유만 직접 적습니다.
      const uid = id.parse(b.uid)
      check(manages(uid))
      const a = one('SELECT * FROM tiktok_accounts WHERE uid=?', uid)
      valid(a?.handle, '먼저 틱톡 아이디를 등록해 주세요.')
      const followers = z.union([z.literal(''), z.coerce.number().int().min(0).max(1e9)]).default('').parse(b.followers)
      const count = followers === '' ? null : followers
      // 관리자가 기록하면 확인된 값, 본인·소속사가 바꾸면 관리자 확인 전 값이 됩니다.
      const checked = admin ? 1 : count === a.followers ? (a.followers_checked ?? 1) : 0
      run(
        'UPDATE tiktok_accounts SET followers=?,followers_checked=?,showcase=?,affiliate=?,authorized=?,updated=CURRENT_TIMESTAMP WHERE uid=?',
        count,
        checked,
        b.showcase ? 1 : 0,
        admin ? z.enum(['확인 전', '자격 있음', '자격 없음']).parse(b.affiliate) : a.affiliate,
        admin ? (b.authorized ? 1 : 0) : a.authorized,
        uid,
      )
      return { ok: true }
    }
    case 'tiktokConfirm': {
      // 최고 관리자가 프로필을 직접 확인한 계정은 '확인'으로 표시합니다. TikTok 연결과 같은 효과입니다.
      needAdmin()
      const a = one('SELECT * FROM tiktok_accounts WHERE uid=?', id.parse(b.uid))
      valid(a?.handle, '틱톡 아이디가 등록된 계정만 확인할 수 있습니다.')
      run('UPDATE tiktok_accounts SET verified=?,updated=CURRENT_TIMESTAMP WHERE uid=?', b.verified === false ? 0 : 1, a.uid)
      return { ok: true }
    }
  }
  return undefined
}

// ---- CSV 업로드: Seller Center·Partner Center에서 내려받은 주문·수수료 자료를 맞춥니다. ----
// 열 이름은 한글 양식과 TikTok 영문 내보내기 이름을 함께 받습니다(영문 이름은 공개 문서 기준 추정).
const headers: Record<string, string[]> = {
  order: ['주문번호', '주문 번호', 'order id', 'order_id', 'orderid'],
  sku: ['sku id', 'sku_id', 'sku', '옵션 id', '옵션id', 'seller sku'],
  product: ['상품 id', '상품id', 'product id', 'product_id'],
  creator: ['크리에이터', '크리에이터 아이디', 'creator username', 'creator', 'creator_username', 'username'],
  qty: ['수량', 'quantity', 'qty'],
  status: ['상태', '주문 상태', 'order status', 'status'],
  commission: ['확정 수수료', 'actual commission', 'actual_commission', '수수료', 'commission'],
  // 주문일: 관리 수수료 월·소속 계약 적용·정산 월을 실제 주문 날짜로 계산합니다. 한국 시간으로 봅니다.
  date: ['주문일', '주문 일시', '주문일시', '결제일', '결제 일시', 'created time', 'create time', 'order create time', 'order created time', 'order date', 'paid time', 'order paid time'],
  channel: ['콘텐츠 유형', '유형', 'content type', 'content_type', 'source type', 'content source', 'attribution type'],
}
const statusMap: Record<string, string> = {
  주문: '주문', 결제: '주문', unpaid: '주문', 'awaiting shipment': '주문', 'to ship': '주문', paid: '주문',
  '배송 중': '배송 중', 배송중: '배송 중', shipped: '배송 중', 'in transit': '배송 중',
  '배송 완료': '배송 완료', 배송완료: '배송 완료', delivered: '배송 완료', completed: '배송 완료', 완료: '배송 완료',
  취소: '취소', cancelled: '취소', canceled: '취소',
  반품: '반품', returned: '반품', refunded: '반품',
}
export function parseCsv(textIn: string) {
  const out: string[][] = []
  let row: string[] = [],
    cell = '',
    quoted = false
  const s = textIn.replace(/^﻿/, '')
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') (cell += '"'), i++
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') row.push(cell), (cell = '')
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++
      row.push(cell)
      if (row.some((c) => c.trim())) out.push(row)
      ;(row = []), (cell = '')
    } else cell += ch
  }
  valid(!quoted, 'CSV에서 닫히지 않은 따옴표를 확인해 주세요.')
  row.push(cell)
  if (row.some((c) => c.trim())) out.push(row)
  return out
}
type Line = { line: number; order: string; result: string; note: string }
const monthNames = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** 시간대 표기 → 한국 시간과의 차이(시간). 표기가 없으면 한국 시간으로 봅니다. 알 수 없는 표기면 NaN. */
function zoneOffset(rest: string): number {
  const z = rest.trim().replace(/^\(|\)$/g, '').toUpperCase()
  if (!z || z === 'KST' || z === 'UTC+9' || z === 'GMT+9' || z === 'UTC+09:00') return 9
  if (z === 'Z' || z === 'UTC' || z === 'GMT') return 0
  const named: Record<string, number> = { PST: -8, PDT: -7, MST: -7, MDT: -6, CST: -6, CDT: -5, EST: -5, EDT: -4, SGT: 8, JST: 9, BST: 1, CET: 1 }
  if (z in named) return named[z]
  const m = z.match(/^(?:UTC|GMT)?\s*([+-])(\d{1,2})(?::?(\d{2}))?$/)
  if (m) return (m[1] === '-' ? -1 : 1) * (Number(m[2]) + Number(m[3] || 0) / 60)
  return NaN
}
/**
 * CSV 주문일 → DB 저장 형식(UTC 'YYYY-MM-DD HH:MM:SS'). 시간대 표기(Z, +09:00, UTC, PST 등)가 있으면 그 시간대로, 없으면 한국 시간으로 봅니다.
 * 받는 형식: 2026-12-01 13:20(:05)(.000), 2026/12/01 오후 1:20, 2026년 12월 1일 13시 20분, 12/01/2026 1:20 PM(dmy=true면 01/12/2026),
 * Dec 1, 2026 / 1 Dec 2026, 유닉스 시간(초·밀리초).
 */
export function orderTime(raw: string, dmy = false) {
  const s = raw.trim()
  if (!s) return null
  let y: number, mo: number, d: number, h = 0, mi = 0, sec = 0
  let rest = ''
  let ampm = ''
  const T = String.raw`(?:[ T]+(오전|오후|AM|PM)?\s*(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(AM|PM|오전|오후)?)?`
  let m: RegExpMatchArray | null
  if (/^\d{10}(\d{3})?$/.test(s)) {
    // 유닉스 시간(API·일부 내보내기)
    const t = Number(s.length === 13 ? s : s + '000')
    if (t > Date.now() + 86400000) return null
    return new Date(t).toISOString().slice(0, 19).replace('T', ' ')
  }
  if ((m = s.match(new RegExp(String.raw`^(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})\.?` + T, 'i')))) {
    ;[y, mo, d] = [+m[1], +m[2], +m[3]]
    ;[ampm, h, mi, sec] = [m[4] || m[8] || '', +(m[5] || 0), +(m[6] || 0), +(m[7] || 0)]
  } else if ((m = s.match(/^(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일(?:\s*\([^)]*\))?(?:\s*(오전|오후))?(?:\s*(\d{1,2})\s*(?:시|:)\s*(?:(\d{1,2})\s*분?)?(?::(\d{2}))?\s*(?:초)?)?/))) {
    ;[y, mo, d] = [+m[1], +m[2], +m[3]]
    ;[ampm, h, mi, sec] = [m[4] || '', +(m[5] || 0), +(m[6] || 0), +(m[7] || 0)]
  } else if ((m = s.match(new RegExp(String.raw`^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})` + T, 'i')))) {
    ;[mo, d, y] = dmy ? [+m[2], +m[1], +m[3]] : [+m[1], +m[2], +m[3]]
    ;[ampm, h, mi, sec] = [m[4] || m[8] || '', +(m[5] || 0), +(m[6] || 0), +(m[7] || 0)]
  } else if ((m = s.match(new RegExp(String.raw`^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})` + T.replace('[ T]+', '[ T,]+'), 'i')))) {
    ;[mo, d, y] = [monthNames.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2], +m[3]]
    ;[ampm, h, mi, sec] = [m[4] || m[8] || '', +(m[5] || 0), +(m[6] || 0), +(m[7] || 0)]
  } else if ((m = s.match(new RegExp(String.raw`^(\d{1,2})[ -]([A-Za-z]{3,9})\.?[ -](\d{4})` + T, 'i')))) {
    ;[d, mo, y] = [+m[1], monthNames.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[3]]
    ;[ampm, h, mi, sec] = [m[4] || m[8] || '', +(m[5] || 0), +(m[6] || 0), +(m[7] || 0)]
  } else return null
  rest = s.slice(m[0].length)
  if (!mo) return null
  ampm = ampm.toUpperCase()
  if (ampm === 'PM' || ampm === '오후') {
    if (h < 12) h += 12
  } else if ((ampm === 'AM' || ampm === '오전') && h === 12) h = 0
  const offset = zoneOffset(rest)
  if (Number.isNaN(offset)) return null
  const local = Date.UTC(y, mo - 1, d, h, mi, sec)
  const check = new Date(local)
  if (Number.isNaN(local) || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d || h > 23 || mi > 59 || sec > 59) return null
  const t = local - offset * 3600000
  // 미래 날짜는 받지 않습니다(하루 여유).
  if (t > Date.now() + 86400000) return null
  return new Date(t).toISOString().slice(0, 19).replace('T', ' ')
}
/** 파일의 '12/01/2026'처럼 앞뒤가 모두 12 이하인 날짜를 어떻게 읽을지: 어느 줄이든 앞자리가 12를 넘으면 일/월/연, 아니면 월/일/연(TikTok 미국식). */
function slashOrder(values: string[]) {
  let dmy = false,
    mdy = false
  for (const v of values) {
    const m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-]\d{4}/)
    if (!m) continue
    if (+m[1] > 12) dmy = true
    if (+m[2] > 12) mdy = true
  }
  return { dmy: dmy && !mdy, ambiguous: !dmy && !mdy && values.some((v) => /^\d{1,2}[/.-]\d{1,2}[/.-]\d{4}/.test(v.trim())), conflict: dmy && mdy }
}
/** 탈퇴한 크리에이터는 틱톡 계정 연결이 지워지므로, 이미 등록된 주문이면 그 주문의 제휴로 찾습니다(배송 상태·확정 수수료 갱신용). */
function leftCreatorOf(order: string, sku: string, product: string) {
  if (!sku && !product) return undefined
  const found = rows(
    `SELECT DISTINCT c.creator uid FROM items i JOIN orders o ON o.id=i.oid JOIN campaigns c ON c.id=i.campaign JOIN users u ON u.id=c.creator
     JOIN skus s ON s.id=i.sku JOIN products p ON p.id=s.product
     WHERE u.role='left' AND o.external=? AND (?='' OR s.external=?) AND (?='' OR p.external=?) LIMIT 2`,
    order, sku, sku, product, product,
  )
  return found.length === 1 ? found[0] : undefined
}
export function importOrders(u: Row, csv: string, name: string, apply: boolean) {
  const table = parseCsv(csv)
  valid(table.length > 1, '머리글과 자료가 있는 CSV 파일을 올려 주세요.')
  valid(table.length <= 5001, '한 번에 5,000줄까지 올릴 수 있습니다.')
  const head = table[0].map((h) => h.trim().toLowerCase())
  const col = Object.fromEntries(
    Object.entries(headers).map(([k, names]) => [k, names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1]),
  ) as Record<string, number>
  valid(col.order >= 0 && (col.sku >= 0 || col.product >= 0) && col.creator >= 0, '주문번호, SKU ID(또는 상품 ID), 크리에이터 열이 필요합니다. 양식을 내려받아 확인해 주세요.')
  const results: Line[] = []
  // 날짜 순서(월/일 또는 일/월)는 파일 전체를 보고 한 번만 정합니다.
  const dateOrder = col.date >= 0 ? slashOrder(table.slice(1).map((r) => String(r[col.date] ?? ''))) : { dmy: false, ambiguous: false, conflict: false }
  valid(!dateOrder.conflict, '주문일 열에 월/일과 일/월 순서가 섞여 있습니다. 날짜를 2026-12-01처럼 연-월-일로 바꿔 올려 주세요.')
  const work = () => {
    for (let i = 1; i < table.length; i++) {
      const r = table[i]
      const get = (k: string) => (col[k] >= 0 ? String(r[col[k]] ?? '').trim() : '')
      const order = get('order')
      const push = (result: string, note = '') => results.push({ line: i + 1, order, result, note })
      if (!order) {
        push('건너뜀', '주문번호 없음')
        continue
      }
      const handle = normalizeHandle(get('creator'))
      const creator =
        (handle && one('SELECT uid FROM tiktok_accounts WHERE handle=?', handle)) ||
        leftCreatorOf(order, get('sku'), get('product'))
      if (!creator) {
        push('건너뜀', '등록되지 않은 크리에이터 ' + get('creator'))
        continue
      }
      if (!get('sku') && !get('product')) {
        push('건너뜀', 'SKU ID 또는 상품 ID가 필요합니다.')
        continue
      }
      // SKU ID는 상품 안에서만 고유하다. 같은 번호가 여러 상품에 있으면 임의로 고르지 않는다.
      const matches = rows(
        `SELECT s.*,p.shop,c.id campaign,c.rate campaignRate FROM current_skus s
         JOIN products p ON p.id=s.product JOIN campaigns c ON c.product=p.id AND c.creator=?
         WHERE (?='' OR s.external=?) AND (?='' OR p.external=?) LIMIT 2`,
        creator.uid, get('sku'), get('sku'), get('product'), get('product'),
      )
      if (matches.length !== 1) {
        push('건너뜀', matches.length ? '옵션이 여러 개입니다. 상품 ID와 SKU ID를 함께 확인해 주세요.' : '일치하는 제휴 상품과 옵션이 없습니다.')
        continue
      }
      const [sku] = matches
      const when = orderTime(get('date'), dateOrder.dmy)
      const ord = one('SELECT * FROM orders WHERE shop=? AND external=?', sku.shop, order)
      if (get('date') && !when && !ord) {
        push('건너뜀', '주문일을 확인해 주세요 ' + get('date'))
        continue
      }
      // 주문일 없이 올라갔던(업로드한 날로 기록된) 주문은 주문일이 있는 파일을 다시 올리면 날짜를 바로잡고 관리 수수료·소속 계약을 다시 계산합니다.
      let fixed = ''
      if (ord && when && !ord.dated && ord.created !== when) {
        run('UPDATE orders SET created=?,dated=1 WHERE id=?', when, ord.id)
        for (const it of rows('SELECT id,channel FROM items WHERE oid=?', ord.id)) stampItem(it.id, it.channel || '')
        fixed = ' · 주문일 보정 ' + when.slice(0, 10)
      } else if (ord && when && !ord.dated) run('UPDATE orders SET dated=1 WHERE id=?', ord.id)
      const lines = rows(
        'SELECT i.* FROM items i JOIN orders o ON o.id=i.oid WHERE o.shop=? AND o.external=? AND i.sku=? LIMIT 2',
        sku.shop, order, sku.id,
      )
      const [existing] = lines
      if (lines.length > 1 || (existing && existing.campaign !== sku.campaign)) {
        push('건너뜀', '기존 주문의 제휴 또는 중복 옵션을 확인해 주세요.')
        continue
      }
      const status = get('status') ? statusMap[get('status').toLowerCase()] : existing?.status ?? '주문'
      if (typeof status !== 'string') {
        push('건너뜀', '알 수 없는 주문 상태 ' + get('status'))
        continue
      }
      const qty = get('qty') ? Number(get('qty')) : existing?.qty ?? 1
      if ((get('qty') && !/^\d+$/.test(get('qty'))) || !Number.isInteger(qty) || qty < 1 || qty > 9999 || (existing && qty !== existing.qty)) {
        push('건너뜀', '수량은 1~9,999개이며 기존 주문과 같아야 합니다.')
        continue
      }
      const raw = status === '배송 완료' ? get('commission') : ''
      const commission = raw ? Math.round(Number(raw.replace(/[₩,원]/g, ''))) : null
      if (commission != null && (!/^₩?\s*(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?\s*원?$/.test(raw) || commission > 1e9)) {
        push('건너뜀', '확정 수수료 금액을 확인해 주세요.')
        continue
      }
      const restock = ['반품', '취소'].includes(status)
      if (existing) {
        const stages = ['주문', '배송 중', '배송 완료']
        if (existing.status !== status && (['취소', '반품'].includes(existing.status) ||
          (!restock && stages.indexOf(status) < stages.indexOf(existing.status)))) {
          push('건너뜀', '이미 처리된 주문입니다. 현재 상태 ' + existing.status)
          continue
        }
        if (commission != null && existing.actual != null && existing.actual !== commission) {
          push('건너뜀', '이미 확정된 수수료와 금액이 다릅니다.')
          continue
        }
        if (existing.status === status && (commission == null || existing.actual != null)) {
          push(fixed ? '갱신' : '변경 없음', fixed.replace(' · ', ''))
          continue
        }
        if (restock) {
          run('UPDATE skus SET stock=stock+? WHERE id=?', existing.qty, existing.sku)
          if (existing.actual != null)
            run('INSERT INTO settlement_log(item,amount,method) VALUES(?,?,?)', existing.id, -existing.actual, existing.payment + ' ' + status + ' 차감 (CSV)')
          run('UPDATE items SET status=?,actual=NULL,payment=NULL WHERE id=?', status, existing.id)
        } else {
          run('UPDATE items SET status=? WHERE id=?', status, existing.id)
          if (status === '배송 완료' && commission != null && existing.actual == null) {
            run("UPDATE items SET actual=?,payment='플랫폼' WHERE id=?", commission, existing.id)
            run('INSERT INTO settlement_log(item,amount,method) VALUES(?,?,?)', existing.id, commission, '플랫폼 (CSV)')
          }
        }
        push('갱신', status + fixed)
        continue
      }
      if (!restock && sku.stock < qty) {
        push('건너뜀', '재고가 부족합니다. 현재 재고 ' + sku.stock + '개')
        continue
      }
      const oid =
        ord?.id ??
        (when
          ? run('INSERT INTO orders(shop,external,source,created,dated) VALUES(?,?,?,?,1)', sku.shop, order, 'CSV', when)
          : run('INSERT INTO orders(shop,external,source) VALUES(?,?,?)', sku.shop, order, 'CSV'))
      if (!restock) run('UPDATE skus SET stock=stock-? WHERE id=?', qty, sku.id)
      const item = run(
        'INSERT INTO items(oid,sku,terms,campaign,qty,status,rate) VALUES(?,?,?,?,?,?,?)',
        oid,
        sku.id,
        sku.term,
        sku.campaign,
        qty,
        status,
        sku.campaignRate ?? sku.rate,
      )
      stampItem(item, channelOf(get('channel')))
      if (status === '배송 완료' && commission != null) {
        run("UPDATE items SET actual=?,payment='플랫폼' WHERE id=?", commission, item)
        run('INSERT INTO settlement_log(item,amount,method) VALUES(?,?,?)', item, commission, '플랫폼 (CSV)')
      }
      push('추가', status + fixed + (when || ord ? '' : ' · 주문일 열이 없어 업로드한 날로 기록') + (when && dateOrder.ambiguous ? ' · 날짜를 월/일/연 순서로 읽음' : ''))
    }
    const count = (k: string) => results.filter((r) => r.result === k).length
    if (apply)
      run(
        'INSERT INTO imports(uid,name,total,added,updated,skipped) VALUES(?,?,?,?,?,?)',
        u.id,
        name.slice(0, 120),
        results.length,
        count('추가'),
        count('갱신'),
        count('건너뜀'),
      )
    // 미리 보기는 저장하지 않고 되돌립니다.
    if (!apply) throw Object.assign(new Error('preview'), { preview: true })
  }
  try {
    transaction(work)
  } catch (e) {
    if (!(e as Row).preview) throw e
  }
  return { results, apply }
}
export function partner(app: Express, current: (req: any) => Row | undefined) {
  app.post(
    '/api/import',
    rateLimit({ windowMs: 60000, limit: dev ? 100 : 20 }),
    (req, res) => {
      const u = current(req)
      // 주문 자료는 최고 관리자, CAP 정산 리포트는 최고 관리자와 자기 계약분을 올리는 MCN
      check(u?.role === 'admin' || (u?.role === 'agency' && req.body.kind === 'cap'))
      const csv = z.string().min(1).max(3_000_000).parse(req.body.csv)
      const name = String(req.body.name || 'CSV')
      const result =
        req.body.kind === 'cap' ? importCap(u, parseCsv(csv), name, req.body.apply === true) : importOrders(u, csv, name, req.body.apply === true)
      if (result.apply) run('INSERT INTO audit(uid,action,target) VALUES(?,?,?)', u.id, 'import', String(req.body.name || '').slice(0, 100))
      res.json(result)
    },
  )
}
