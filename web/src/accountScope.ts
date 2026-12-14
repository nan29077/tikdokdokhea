import type { Row } from './catalog.ts'

export const accountRoles = ['creator', 'agency', 'brand']
export const scopePages = [
  'people',
  'products',
  'orders',
  'money',
  'board',
  'offers',
  'tapOffers',
  'training',
  'live',
  'billing',
  'fees',
  'links',
  'logs',
  'templates',
  'ranking',
  'matches',
  'shops',
  'violations',
  'leads',
  'creators',
]

// 관리자가 이미 조회할 수 있는 자료에만 적용하는 목록 필터. 이름이 같은 계정도 ID로 구별한다.
export function scopeAccount(data: Row, account: Row) {
  const {
    people,
    campaigns,
    links,
    products,
    items,
    lives,
    fees,
    charges,
    templates,
    matches,
    logs,
    contracts,
    shops,
    skus,
    handovers,
    violations,
    leads,
    accounts,
    linkCandidates,
    invites,
    challenges,
  } = data as Record<string, Row[]>
  const { id, role } = account
  const brand = role === 'brand',
    agency = role === 'agency'
  const team = new Set(
    agency ? people.filter((p) => p.role === 'creator' && p.agency === id).map((p) => p.id) : brand ? [] : [id],
  )
  const includes = (x: Row) => (brand ? x.brand === id : team.has(x.creator))
  const offers = campaigns.filter(includes)
  const offerIds = new Set(offers.map((x) => x.id))
  const productIds = new Set(offers.map((x) => x.product))
  const goods = products.filter((p) => (brand ? p.brand === id : productIds.has(p.id)))
  const ids = new Set(goods.map((x) => x.id))
  const lines = items.filter((x) => (brand ? x.brand === id : team.has(x.creatorId)))
  return {
    ...data,
    focus: account,
    team,
    board: {
      creators: data.board.creators.filter((x: Row) => team.has(x.id)),
      months: data.board.months.filter((x: Row) => team.has(x.creator)),
      lives: data.board.lives.filter((x: Row) => team.has(x.creator)),
    },
    linkCandidates: linkCandidates.filter((x) => team.has(x.id) || (agency && !x.agency)),
    products: goods,
    skus: skus.filter((x) => ids.has(x.product)),
    campaigns: offers,
    items: lines,
    lives: lives.filter((x) => offerIds.has(x.campaign)),
    charges: charges.filter((x) => agency ? x.mgmt_agency === id : includes(x)),
    fees: fees.filter((x) => (agency ? x.agency === id : x.creator === id)),
    links: links.filter((x) => (agency ? x.agency === id : x.creator === id)),
    challenges: challenges.filter((x) => (brand ? x.brand === id : agency && x.agency === id)),
    templates: templates.filter((x) => x.owner === id),
    matches: matches.filter(
      (x) => x.owner === id || (role === 'creator' && x.creator === id) || (brand && x.brand === id),
    ),
    shops: shops.filter((x) => x.brand === id),
    contracts: contracts.filter((x) => x.brand === id),
    logs: logs.filter((x) => x.uid === id),
    handovers: handovers.filter((x) => (agency ? x.agency === id : x.id === id)),
    invites: invites.filter((x) => (agency ? x.agency === id : x.creator === id)),
    violations: violations.filter((x) => x.agency === id || team.has(x.creator)),
    leads: leads.filter((x) => x.owner === id),
    accounts: accounts.filter((x) => team.has(x.uid)),
  }
}
