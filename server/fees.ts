// 수수료 관리: 수수료 종류별 기본값(일괄) + 브랜드·에이전시·셀러별 개별 지정. 개별 지정이 기본값보다 먼저 적용됩니다.
// 적용 순서(위가 우선): 관리자가 셀러에게 지정 → 에이전시가 소속 셀러에게 지정 → 에이전시가 소속 셀러 전체에 지정
//                     → 관리자가 에이전시에 지정 → 관리자가 브랜드에 지정 → 관리자 기본값 → 코드 기본값
// 환불 규칙과 카드 결제사(PG) 선택도 여기서 관리자가 바꿉니다.
import { z } from 'zod'
import { db, one, rows, run } from './db.ts'
import { check } from './commerce.ts'
import type { Row } from '../web/src/catalog.ts'

type Kind = { label: string; def: number; min: number; max: number; agency: boolean; targets: string[]; help: string }
export const feeKinds: Record<string, Kind> = {
  fixed_platform: {
    label: '고정비 중개 수수료',
    def: 20,
    min: 0,
    max: 100,
    agency: false,
    targets: ['brand', 'agency', 'creator'],
    help: '고정비 방송 결제액 중 TikTok똑해 몫. 청구가 생길 때의 비율로 고정됩니다.',
  },
  commission_platform: {
    label: '커미션 중개 수수료',
    def: 10,
    min: 0,
    max: 100,
    agency: false,
    targets: ['brand', 'agency', 'creator'],
    help: '셀러 판매 커미션 중 TikTok똑해 몫. 주문이 들어올 때의 비율로 기록됩니다.',
  },
  mgmt_fee: {
    label: '관리 수수료',
    def: 20,
    min: 0,
    max: 100,
    agency: true,
    targets: ['agency', 'creator'],
    help: '셀러 커미션 중 소속 에이전시 몫. 소속 계약이 있으면 계약 비율이, 없으면 이 값이 적용되고 새 계약 요청의 기본값이 됩니다.',
  },
  mgmt_live_fee: {
    label: 'LIVE 관리 수수료',
    def: 20,
    min: 0,
    max: 100,
    agency: true,
    targets: ['agency', 'creator'],
    help: 'LIVE 판매 커미션과 고정비 방송 정산액 중 소속 에이전시 몫.',
  },
  product_rate: {
    label: '기본 판매 커미션율',
    def: 12,
    min: 1,
    max: 80,
    agency: false,
    targets: ['brand'],
    help: '브랜드가 상품 옵션을 등록할 때 처음 채워지는 판매 수수료율.',
  },
}
export const pgs = {
  toss: {
    name: '토스페이먼츠',
    ready: () => !!(process.env.TOSS_CLIENT_KEY && process.env.TOSS_SECRET_KEY),
    built: true,
    keys: 'TOSS_CLIENT_KEY, TOSS_SECRET_KEY',
  },
  cj: {
    name: 'CJ PG (CJ올리브네트웍스)',
    ready: () => !!(process.env.CJPG_MID && process.env.CJPG_KEY),
    // 가맹 계약 후 받은 연동 규격서로 server/billing.ts의 pgCall('cj')을 채우면 켜집니다.
    built: false,
    keys: 'CJPG_MID, CJPG_KEY, CJPG_URL',
  },
} as const
export type Pg = keyof typeof pgs
const defaultRefund = {
  brandCancel: [
    { days: 3, refund: 100 },
    { days: 1, refund: 50 },
    { days: 0, refund: 0 },
  ],
  creatorNoShow: 100,
  operatorCancel: 100,
}

db.exec(`CREATE TABLE IF NOT EXISTS fee_rules(id INTEGER PRIMARY KEY,kind TEXT,scope TEXT,owner INTEGER DEFAULT 0,target INTEGER DEFAULT 0,value REAL,memo TEXT DEFAULT '',by INTEGER,updated TEXT DEFAULT CURRENT_TIMESTAMP,UNIQUE(kind,scope,owner,target));
CREATE TABLE IF NOT EXISTS fee_settings(key TEXT PRIMARY KEY,value TEXT);`)

const setting = (key: string, fallback: any) => {
  const r = one('SELECT value FROM fee_settings WHERE key=?', key)
  try {
    return r ? JSON.parse(r.value) : fallback
  } catch {
    return fallback
  }
}
const save = (key: string, value: unknown) =>
  run('INSERT INTO fee_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value))

export const refundRules = (): typeof defaultRefund => setting('refund', defaultRefund)
export const refundLabels = () => {
  const r = refundRules()
  const [a, b, c] = r.brandCancel
  const pct = (n: number) => (n >= 100 ? '전액 환불' : n <= 0 ? '환불 없음' : n + '% 환불')
  return [
    `브랜드 취소 방송 ${a.days}일 전까지: ${pct(a.refund)}`,
    `브랜드 취소 방송 ${a.days - 1 > b.days ? `${a.days - 1}~${b.days}` : b.days}일 전: ${pct(b.refund)}`,
    `브랜드 취소 방송 ${c.days ? c.days + '일 전' : '당일'}: ${pct(c.refund)}`,
    `크리에이터 노쇼·크리에이터 사정 취소: ${pct(r.creatorNoShow)}`,
    `TikTok똑해 사정 취소: ${pct(r.operatorCancel)}`,
  ]
}
/** 카드 결제에 쓸 결제사. 관리자가 고른 결제사가 준비되지 않았으면 준비된 다른 결제사를 씁니다. */
export function activePg(): Pg | '' {
  const want = setting('pg', 'toss') as Pg
  const ok = (p: Pg) => pgs[p]?.built && pgs[p].ready()
  if (ok(want)) return want
  return (Object.keys(pgs) as Pg[]).find(ok) || ''
}

/** 셀러의 소속 에이전시: 진행 중 소속 계약의 소속사, 없으면 소속 등록 에이전시 */
export function agencyOf(creator?: number | null): number | null {
  if (!creator) return null
  const l = one("SELECT agency FROM agency_links WHERE creator=? AND status='연결' AND date('now','+9 hours') BETWEEN starts AND expires ORDER BY id DESC LIMIT 1", creator)
  if (l) return l.agency
  return one('SELECT agency FROM users WHERE id=?', creator)?.agency ?? null
}

/** 수수료 결정: 개별 지정이 일괄 기본값보다 우선합니다. */
export function feeFor(kind: string, ctx: { brand?: number | null; creator?: number | null; agency?: number | null } = {}) {
  const k = feeKinds[kind]
  const agency = ctx.agency ?? agencyOf(ctx.creator)
  const pick = (scope: string, owner: number, target: number) =>
    one('SELECT value FROM fee_rules WHERE kind=? AND scope=? AND owner=? AND target=?', kind, scope, owner, target)?.value as number | undefined
  const steps: [string, () => number | undefined][] = [
    ['셀러 개별 (관리자)', () => (ctx.creator ? pick('admin', 0, ctx.creator) : undefined)],
    ['셀러 개별 (에이전시)', () => (k.agency && agency && ctx.creator ? pick('agency', agency, ctx.creator) : undefined)],
    ['에이전시 일괄', () => (k.agency && agency ? pick('agency', agency, 0) : undefined)],
    ['에이전시 개별 (관리자)', () => (agency ? pick('admin', 0, agency) : undefined)],
    ['브랜드 개별', () => (ctx.brand ? pick('admin', 0, ctx.brand) : undefined)],
    ['관리자 일괄', () => pick('global', 0, 0)],
  ]
  for (const [source, get] of steps) {
    const v = get()
    if (v != null) return { value: v, source }
  }
  return { value: k?.def ?? 0, source: '기본값' }
}
export const fee = (kind: string, ctx: Parameters<typeof feeFor>[1] = {}) => feeFor(kind, ctx).value

/** 에이전시의 소속 셀러(소속 등록 + 진행 중 소속 계약) */
const teamIds = (agency: number) =>
  rows(
    "SELECT id FROM users WHERE role='creator' AND (agency=? OR id IN (SELECT creator FROM agency_links WHERE agency=? AND status='연결'))",
    agency,
    agency,
  ).map((r) => r.id as number)

export function feeData(u: Row) {
  const admin = u.role === 'admin',
    agency = u.role === 'agency'
  const kinds = Object.entries(feeKinds).map(([key, k]) => ({ key, ...k }))
  // 내게 적용되는 수수료(모든 역할)
  const ctx = u.role === 'brand' ? { brand: u.id } : u.role === 'creator' ? { creator: u.id } : u.role === 'agency' ? { agency: u.id } : {}
  const mine = Object.fromEntries(
    kinds.filter((k) => admin || k.targets.includes(u.role)).map((k) => [k.key, feeFor(k.key, ctx)]),
  )
  if (!admin && !agency) return { feeMine: mine, feeAdmin: null }
  const team = agency ? teamIds(u.id) : []
  const rules = rows(
    `SELECT r.*,t.name targetName,t.role targetRole,o.name ownerName FROM fee_rules r LEFT JOIN users t ON t.id=r.target LEFT JOIN users o ON o.id=r.owner
     WHERE ${admin ? '1' : "r.scope='agency' AND r.owner=?"} ORDER BY r.kind,r.scope,r.target`,
    ...(admin ? [] : [u.id]),
  )
  const people = rows(
    `SELECT id,name,role,agency FROM users WHERE role IN ('brand','agency','creator') ${admin ? '' : 'AND id IN (' + (team.join(',') || '0') + ')'} ORDER BY role,name`,
  )
  const effective = people.map((p) => {
    const c = p.role === 'brand' ? { brand: p.id } : p.role === 'creator' ? { creator: p.id } : { agency: p.id }
    return {
      id: p.id,
      name: p.name,
      role: p.role,
      fees: Object.fromEntries(kinds.filter((k) => k.targets.includes(p.role) && (admin || k.agency)).map((k) => [k.key, feeFor(k.key, c)])),
    }
  })
  return {
    feeMine: mine,
    feeAdmin: {
      kinds: admin ? kinds : kinds.filter((k) => k.agency),
      rules,
      people: effective,
      refund: admin ? refundRules() : null,
      refundLabels: refundLabels(),
      pg: admin
        ? {
            selected: setting('pg', 'toss'),
            active: activePg(),
            list: (Object.keys(pgs) as Pg[]).map((key) => ({ key, name: pgs[key].name, ready: pgs[key].ready(), built: pgs[key].built, keys: pgs[key].keys })),
          }
        : null,
    },
  }
}

function valid(test: unknown, msg = '입력값을 확인해 주세요.'): asserts test {
  check(test, msg, 400)
}
const id = z.coerce.number().int().min(0).max(1e9)
const pct = z.coerce.number().min(0, '0~100 사이로 입력해 주세요.').max(100, '0~100 사이로 입력해 주세요.')

export function feeChange(u: Row, action: string, b: Row): Row | undefined {
  const admin = u.role === 'admin',
    agency = u.role === 'agency'
  switch (action) {
    case 'feeRule': {
      // 대상 0(비움) = 일괄 기본값, 대상 지정 = 개별. 에이전시는 관리 수수료만 소속 셀러에게 지정합니다.
      check(admin || agency)
      const kind = z.enum(Object.keys(feeKinds) as [string, ...string[]]).parse(b.kind)
      const k = feeKinds[kind]
      valid(admin || k.agency, '에이전시는 관리 수수료만 정할 수 있습니다.')
      const target = id.parse(b.target || 0)
      const value = z.coerce.number().min(k.min, `${k.min}~${k.max} 사이로 입력해 주세요.`).max(k.max, `${k.min}~${k.max} 사이로 입력해 주세요.`).parse(b.rate ?? b.value)
      if (target) {
        const t = one('SELECT id,role FROM users WHERE id=?', target)
        valid(t && k.targets.includes(t.role), `${k.label}는 이 대상에게 지정할 수 없습니다.`)
        if (agency) valid(t.role === 'creator' && teamIds(u.id).includes(t.id), '소속 셀러에게만 지정할 수 있습니다.')
      }
      const scope = agency ? 'agency' : target ? 'admin' : 'global'
      const owner = agency ? u.id : 0
      run(
        `INSERT INTO fee_rules(kind,scope,owner,target,value,memo,by) VALUES(?,?,?,?,?,?,?)
         ON CONFLICT(kind,scope,owner,target) DO UPDATE SET value=excluded.value,memo=excluded.memo,by=excluded.by,updated=CURRENT_TIMESTAMP`,
        kind,
        scope,
        owner,
        target,
        value,
        z.string().trim().max(200).default('').parse(b.memo ?? ''),
        u.id,
      )
      return { ok: true }
    }
    case 'feeRuleRemove': {
      check(admin || agency)
      const r = one('SELECT * FROM fee_rules WHERE id=?', id.parse(b.id))
      check(r && (admin || (r.scope === 'agency' && r.owner === u.id)))
      run('DELETE FROM fee_rules WHERE id=?', r.id)
      return { ok: true }
    }
    case 'refundRules': {
      check(admin)
      const f = z
        .object({
          days1: z.coerce.number().int().min(2).max(60),
          refund1: pct,
          days2: z.coerce.number().int().min(1).max(59),
          refund2: pct,
          refund3: pct,
          creatorNoShow: pct,
          operatorCancel: pct,
        })
        .parse(b)
      valid(f.days1 > f.days2, '앞 구간의 날짜가 더 커야 합니다.')
      save('refund', {
        brandCancel: [
          { days: f.days1, refund: f.refund1 },
          { days: f.days2, refund: f.refund2 },
          { days: 0, refund: f.refund3 },
        ],
        creatorNoShow: f.creatorNoShow,
        operatorCancel: f.operatorCancel,
      })
      return { ok: true }
    }
    case 'pgSetting': {
      check(admin)
      save('pg', z.enum(Object.keys(pgs) as [Pg, ...Pg[]]).parse(b.pg))
      return { ok: true }
    }
  }
  return undefined
}
