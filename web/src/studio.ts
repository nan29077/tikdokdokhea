import type { Config } from './catalog'

export const pages = [
  ['creators', '크리에이터', 4],
  ['brands', '브랜드', 2],
  ['agency', 'MCN·에이전시', 3],
  ['partners', '파트너 쇼룸', 5],
  ['shop', '상품 편집숍', 6],
  ['academy', '아카데미', 7],
  ['live', '라이브·숏폼', 8],
  ['about', '서비스 소개', 1],
] as const
/** 화면이 있는 주소인지(끝의 / 제외). 그 밖의 주소는 '페이지를 찾을 수 없습니다'를 보여 줍니다. */
export const isPage = (path: string) =>
  ['/', '/index.html', '/v1', '/v2', '/signup', '/login', '/reset', '/welcome', '/dashboard', '/preview'].includes(path) ||
  /^\/floor\/[0-7]$/.test(path) ||
  pages.some(([slug]) => path === '/v1/' + slug)
export const navigation = [7, 1, 2, 0, 3, 4, 5, 6]
export const designs = [
  [
    '네온 스튜디오',
    'TikTok Live Commerce',
    '브랜드와 크리에이터가|함께 여는 쇼핑 라이브',
    '',
    '#ff2858',
    '#25f4ee',
    0,
    6,
  ],
  [
    '로즈 매거진',
    'Beauty Edit',
    '빛을 담은 컬러|오늘의 뷰티 라이브',
    '손등 위 발색부터 실제 메이크업까지, 브랜드의 시연을 가까이에서 만나세요.',
    '#e94475',
    '#ffc1d3',
    2,
    1,
  ],
  [
    '미드나잇 온에어',
    'On Air',
    '지금, 카메라 앞에|펼쳐지는 쇼핑',
    '방송 중인 크리에이터와 다음 라이브 일정을 한눈에 확인해 보세요.',
    '#7959ef',
    '#68f4ff',
    8,
    6,
  ],
  [
    '민트 랩',
    'Creator Lab',
    '첫 시연부터|나만의 방송까지',
    '관심 분야를 고르고 샘플 시연과 대본 코칭으로 첫 방송을 준비하세요.',
    '#008c83',
    '#48ffcf',
    7,
    5,
  ],
  [
    '시티 런웨이',
    'Style Select',
    '나의 취향이|브랜드가 되는 순간',
    '스타일을 제안하는 크리에이터와 라이브로 선보이는 브랜드를 만나세요.',
    '#ed343e',
    '#ffed9e',
    5,
    3,
  ],
  [
    '프리즘 쇼케이스',
    'Product Spotlight',
    '한 번 더 보고 싶은|라이브 속 그 상품',
    '눈길을 끈 제품의 특징과 가격, 공식 판매처를 한곳에 모았어요.',
    '#bf35e7',
    '#f9abff',
    6,
    4,
  ],
  [
    '블루 컨트롤룸',
    'Partner Network',
    '팀의 다음 무대는|라이브 커머스',
    '소속 크리에이터별 상품 매칭부터 공동 편성까지, 파트너와 함께 기획해요.',
    '#3465fe',
    '#92dfff',
    3,
    2,
  ],
  [
    '선셋 라운지',
    'Meet the Creators',
    '화면 너머의 사람들|크리에이터를 만나다',
    '관심사가 닮은 크리에이터를 찾고 TikTok에서 다음 방송을 함께하세요.',
    '#e15028',
    '#ffcf79',
    4,
    0,
  ],
  [
    '실버 에디션',
    'Brand Focus',
    '제품이 주인공이 되는|브랜드 라이브',
    '제품을 가장 잘 보여 줄 창작자를 만나고 판매 방식을 비교해 보세요.',
    '#43609b',
    '#dcf4ff',
    1,
    1,
  ],
  [
    '애프터 파티',
    'Live & Short',
    '라이브가 끝나도|이야기는 계속돼요',
    '크리에이터의 숏폼으로 오늘의 장면을 다시 보고 마음에 드는 상품을 찾아보세요.',
    '#e42086',
    '#bcff67',
    0,
    6,
  ],
] as const

export function studioStyle(config: Config) {
  const requested = Number(new URLSearchParams(location.search).get('design'))
  const id =
    location.pathname.startsWith('/v1') && designs[requested - 1]
      ? requested
      : config.studioTheme || 1
  const [name, tag, heading, desc, accent, secondary, photoIndex, destination] = designs[id - 1]
  const edit = config.studioEdits?.[id - 1]
  return {
    id,
    name,
    tag,
    heading: edit?.heading || heading,
    desc: edit?.desc || desc || config.texts[0],
    accent: edit?.accent || accent,
    secondary,
    photo: edit?.photo || config.images[photoIndex],
    destination,
  }
}
export function pageHref(
  index: number,
  suffix = '',
  studio = location.pathname.startsWith('/v1') || location.pathname === '/',
) {
  if (!studio) {
    const url = new URL((index === -1 ? '/v2' : '/floor/' + index) + suffix, location.origin)
    const theme = new URLSearchParams(location.search).get('theme')
    if (theme && /^\d+$/.test(theme)) url.searchParams.set('theme', theme)
    return url.pathname + url.search + url.hash
  }
  const url = new URL('/v1' + (index < 0 ? '' : '/' + pages[index][0]) + suffix, location.origin)
  const design = new URLSearchParams(location.search).get('design')
  if (design && designs[Number(design) - 1]) url.searchParams.set('design', design)
  return url.pathname + url.search + url.hash
}
