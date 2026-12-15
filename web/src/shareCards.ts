import { type Config, themes } from './catalog.ts'
import { designs, pages } from './studio.ts'

// The same copy is used for the JPEG artwork, the share dialog and the crawler response.
export const menuCards = [
  [
    '내 취향을 닮은',
    '크리에이터',
    '라이브 셀러와 크리에이터를 만나고, 마음에 드는 채널을 TikTok에서 팔로우하세요.',
  ],
  [
    '라이브로 만나는',
    '브랜드 이야기',
    '크리에이터와 함께하는 브랜드, 방송에서 소개한 상품과 입점 방법을 확인하세요.',
  ],
  [
    '함께 키우는',
    '크리에이터 팀',
    '소속 크리에이터의 상품 매칭부터 교육과 공동 편성까지, 에이전시 제휴 방법을 소개합니다.',
  ],
  [
    '브랜드와 만나는',
    '파트너 쇼룸',
    '브랜드와 크리에이터의 프로필을 둘러보고 다음 라이브를 함께할 파트너를 찾아보세요.',
  ],
  [
    '방송 속 그 상품',
    '한곳에서',
    '라이브에서 눈여겨본 상품의 가격과 특징을 비교하고 공식 판매처에서 확인하세요.',
  ],
  [
    '첫 방송을 위한',
    '실전 수업',
    '시연 구도부터 첫인사와 리허설까지, 카메라 앞에서 하나씩 연습해 보세요.',
  ],
  [
    '지금 만나는',
    '라이브와 숏폼',
    '크리에이터의 라이브 일정과 다시 보고 싶은 쇼핑 숏폼을 한곳에서 만나세요.',
  ],
  [
    '사람과 상품을',
    '잇는 라이브',
    'TikTok똑해가 브랜드와 크리에이터를 연결하고 방송부터 판매 이후까지 함께합니다.',
  ],
] as const
export const studioCard = [
  '내 취향을 찾는',
  '라이브 쇼핑',
  '크리에이터의 라이브와 숏폼으로 나에게 꼭 맞는 브랜드와 상품을 발견하세요.',
] as const
export const towerCard = [
  '층마다 새로운',
  '라이브 쇼핑',
  '옥상 테라스부터 1층 라운지까지, 브랜드와 크리에이터를 만나고 방송 속 상품을 둘러보세요.',
] as const
const validId = (value: string | null, limit: number) =>
  value && /^[1-9]\d*$/.test(value) && +value <= limit ? +value : 0

export function shareCard(
  path: string,
  search: string,
  config: Pick<Config, 'version' | 'theme' | 'studioTheme'>,
) {
  const query = new URLSearchParams(search)
  const menu = pages.findIndex(([slug]) => path === '/v1/' + slug)
  const floor = /^\/floor\/[0-7]$/.test(path) ? Number(path.slice(-1)) : -1
  const section = Math.max(menu, floor)
  if (section < 0 && path !== '/v1' && path !== '/v2') path = '/'
  const building = floor >= 0 || path === '/v2' || (path === '/' && config.version === 'v2')
  const variant = building ? 'theme' : 'design'
  const chosen =
    path === '/' && !building
      ? 0
      : validId(query.get(variant), building ? themes.length : designs.length)
  const id = chosen || (building ? config.theme : config.studioTheme)
  const params = new URLSearchParams()
  if (chosen) params.set(variant, String(chosen))
  if (section === 3 && query.get('view') === 'creators') params.set('view', 'creators')
  const brand = query.get('brand')
  if (section === 4 && brand && /^[1-9]\d{0,14}$/.test(brand)) params.set('brand', brand)
  const key = building ? 'tower-' + id : menu >= 0 ? pages[menu][0] : 'studio-' + id
  const copy = section >= 0 ? menuCards[section] : building ? towerCard : studioCard
  const label = section >= 0 ? pages[section][1] : copy[0] + ' ' + copy[1]
  const alt = building
    ? themes[id - 1][0] + ' · ' + towerCard.slice(0, 2).join(' ')
    : copy.slice(0, 2).join(' ')
  return {
    path: path + (params.size ? '?' + params : ''),
    title: 'TikTok똑해 | ' + label,
    description: copy[2],
    image: '/share/' + key + '.jpg',
    alt: 'TikTok똑해 · ' + alt,
  }
}
